import { Buffer } from 'node:buffer';

/**
 * PostgreSQL-backed VOIN testnet ledger.
 * Requires migrations/001_testnet_transactional_ledger.sql and 002_postgres_ledger_adapter.sql.
 * This adapter is testnet-only and is not a production consensus implementation.
 */
export class VoinPostgresTestnetLedger {
  #pool;
  #chainId;

  static async connect({ connectionString, chainId = 'voin-testnet-1', Pool }) {
    if (chainId !== 'voin-testnet-1') throw new Error('PostgreSQL PQC ledger is testnet-only');
    if (typeof connectionString !== 'string' || !connectionString.trim()) throw new TypeError('PostgreSQL connection string required');
    const PoolCtor = Pool ?? (await import('pg')).Pool;
    const pool = new PoolCtor({
      connectionString,
      max: 4,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
      application_name: 'voin-pqc-testnet'
    });
    const ledger = new VoinPostgresTestnetLedger(pool, chainId);
    try { await ledger.initialize(); }
    catch (error) { await pool.end().catch(() => {}); throw error; }
    return ledger;
  }

  constructor(pool, chainId) {
    if (!pool || typeof pool.connect !== 'function') throw new TypeError('PostgreSQL pool required');
    this.#pool = pool;
    this.#chainId = chainId;
  }

  async initialize() {
    await this.#pool.query(
      'INSERT INTO voin_chain_meta (chain_id, committed_height, latest_block_hash) VALUES ($1, 0, NULL) ON CONFLICT (chain_id) DO NOTHING',
      [this.#chainId]
    );
    const result = await this.#pool.query('SELECT chain_id FROM voin_chain_meta WHERE chain_id = $1', [this.#chainId]);
    if (result.rowCount !== 1) throw new Error('Unable to initialize VOIN testnet ledger');
  }

  async bindValidatorSet(validatorSetHash) {
    if (typeof validatorSetHash !== 'string' || !/^[a-f0-9]{64}$/.test(validatorSetHash)) throw new TypeError('Invalid validator-set hash');
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      const result = await client.query('SELECT validator_set_hash FROM voin_chain_meta WHERE chain_id = $1 FOR UPDATE', [this.#chainId]);
      if (result.rowCount !== 1) throw new Error('Testnet chain metadata missing');
      const existing = result.rows[0].validator_set_hash;
      if (existing && existing !== validatorSetHash) throw new Error('PostgreSQL validator-set profile mismatch');
      if (!existing) await client.query('UPDATE voin_chain_meta SET validator_set_hash = $2 WHERE chain_id = $1', [this.#chainId, validatorSetHash]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
    finally { client.release(); }
  }

  async loadState() {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const meta = await client.query('SELECT committed_height, latest_block_hash FROM voin_chain_meta WHERE chain_id = $1', [this.#chainId]);
      if (meta.rowCount !== 1) throw new Error('Testnet chain metadata missing');
      const [accounts, blocks, pending] = await Promise.all([
        client.query('SELECT address, balance::text AS balance, nonce::text AS nonce FROM voin_accounts WHERE chain_id = $1', [this.#chainId]),
        client.query('SELECT block_payload FROM voin_blocks WHERE chain_id = $1 ORDER BY height ASC', [this.#chainId]),
        client.query(`SELECT t.tx_hash, t.payload
          FROM voin_transactions t
          WHERE t.chain_id = $1
            AND NOT EXISTS (SELECT 1 FROM voin_block_transactions bt WHERE bt.tx_hash = t.tx_hash)
          ORDER BY t.admitted_at ASC, t.tx_hash ASC`, [this.#chainId])
      ]);
      await client.query('COMMIT');
      const parsedBlocks = blocks.rows.map(row => {
        if (!row.block_payload) throw new Error('Ledger contains a block without its canonical payload; refusing unsafe state reconstruction');
        return typeof row.block_payload === 'string' ? JSON.parse(row.block_payload) : row.block_payload;
      });
      const committedHeight = Number(meta.rows[0].committed_height);
      const latestHash = meta.rows[0].latest_block_hash;
      if (committedHeight !== parsedBlocks.length || (committedHeight === 0 ? latestHash !== null : parsedBlocks.at(-1)?.hash !== latestHash)) {
        throw new Error('PostgreSQL ledger metadata does not match the stored block history');
      }
      const mempool = pending.rows.map(row => {
        const envelope = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
        return { id: row.tx_hash, envelope, txData: envelope.txData };
      });
      return {
        balances: accounts.rows.map(row => [row.address, row.balance]),
        nonces: accounts.rows.map(row => [row.address, row.nonce]),
        blocks: parsedBlocks,
        mempool
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { client.release(); }
  }

  async setTestnetAccount({ address, balance, nonce = 0n }) {
    await this.#pool.query(
      `INSERT INTO voin_accounts (chain_id, address, balance, nonce)
       VALUES ($1, $2, $3::numeric, $4::bigint)
       ON CONFLICT (chain_id, address) DO UPDATE
       SET balance = EXCLUDED.balance, nonce = EXCLUDED.nonce, updated_at = now()`,
      [this.#chainId, address, balance.toString(), nonce.toString()]
    );
  }

  async admitTransaction({ id, envelope, txData }) {
    const signature = Buffer.from(envelope.signature, 'base64url');
    await this.#pool.query(
      `INSERT INTO voin_transactions (tx_hash, chain_id, sender, sender_nonce, payload, signature)
       VALUES ($1, $2, $3, $4::bigint, $5::jsonb, $6)
       ON CONFLICT (tx_hash) DO NOTHING`,
      [id, this.#chainId, txData.sender, txData.nonce, JSON.stringify(envelope), signature]
    );
    const check = await this.#pool.query('SELECT sender, sender_nonce::text FROM voin_transactions WHERE tx_hash = $1 AND chain_id = $2', [id, this.#chainId]);
    if (check.rowCount !== 1 || check.rows[0].sender !== txData.sender || check.rows[0].sender_nonce !== String(txData.nonce)) {
      throw new Error('Transaction hash collision or ledger admission mismatch');
    }
  }

  async commitBlock({ block, proposal, transactions, balances, nonces, mempoolIds, certificate }) {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      const meta = await client.query(
        'SELECT committed_height, latest_block_hash FROM voin_chain_meta WHERE chain_id = $1 FOR UPDATE',
        [this.#chainId]
      );
      if (meta.rowCount !== 1) throw new Error('Testnet chain metadata missing');
      const expectedHeight = Number(meta.rows[0].committed_height) + 1;
      const expectedParent = meta.rows[0].latest_block_hash ?? '0'.repeat(64);
      if (proposal.height !== expectedHeight || proposal.previousHash !== expectedParent) {
        throw new Error('PostgreSQL ledger height or parent hash conflict');
      }

      await client.query(
        `INSERT INTO voin_blocks
          (height, chain_id, round, block_hash, parent_hash, proposal_hash, finality_certificate, block_payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
        [block.height, this.#chainId, certificate.round, block.hash, proposal.previousHash, block.hash,
          JSON.stringify(certificate), JSON.stringify(block)]
      );

      for (let index = 0; index < transactions.length; index++) {
        const item = transactions[index];
        const envelope = item.envelope;
        const signature = Buffer.from(envelope.signature, 'base64url');
        await client.query(
          `INSERT INTO voin_transactions (tx_hash, chain_id, sender, sender_nonce, payload, signature)
           VALUES ($1, $2, $3, $4::bigint, $5::jsonb, $6)
           ON CONFLICT (tx_hash) DO NOTHING`,
          [item.id, this.#chainId, item.txData.sender, item.txData.nonce, JSON.stringify(envelope), signature]
        );
        await client.query(
          'INSERT INTO voin_block_transactions (height, tx_index, tx_hash) VALUES ($1, $2, $3)',
          [block.height, index, item.id]
        );
      }

      const addresses = new Set([...balances.keys(), ...nonces.keys()]);
      for (const address of addresses) {
        await client.query(
          `INSERT INTO voin_accounts (chain_id, address, balance, nonce)
           VALUES ($1, $2, $3::numeric, $4::bigint)
           ON CONFLICT (chain_id, address) DO UPDATE
           SET balance = EXCLUDED.balance, nonce = EXCLUDED.nonce, updated_at = now()`,
          [this.#chainId, address, (balances.get(address) ?? 0n).toString(), (nonces.get(address) ?? 0n).toString()]
        );
      }

      await client.query(
        'UPDATE voin_chain_meta SET committed_height = $2, latest_block_hash = $3, updated_at = now() WHERE chain_id = $1',
        [this.#chainId, block.height, block.hash]
      );
      await client.query('COMMIT');
      return { height: block.height, hash: block.hash, committedTransactions: mempoolIds.length };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error.code === '40001' || error.code === '40P01') error.retryable = true;
      throw error;
    } finally { client.release(); }
  }

  async close() { await this.#pool.end(); }
}
