import test from 'node:test';
import assert from 'node:assert/strict';
import { VoinPostgresTestnetLedger } from '../pqc/postgres-ledger.mjs';

class FakePool {
  constructor({ currentHeight = 0 } = {}) {
    this.currentHeight = currentHeight;
    this.calls = [];
    this.clientCalls = [];
  }
  async query(sql) {
    this.calls.push(sql);
    if (sql.includes('SELECT chain_id')) return { rowCount: 1, rows: [{ chain_id: 'voin-testnet-1' }] };
    return { rowCount: 1, rows: [] };
  }
  async connect() {
    return {
      query: async (sql) => {
        this.clientCalls.push(sql);
        if (sql.includes('SELECT committed_height')) {
          return { rowCount: 1, rows: [{ committed_height: String(this.currentHeight), latest_block_hash: null }] };
        }
        return { rowCount: 1, rows: [] };
      },
      release: () => {}
    };
  }
  async end() {}
}

test('PostgreSQL adapter refuses non-testnet chain IDs', async () => {
  await assert.rejects(
    VoinPostgresTestnetLedger.connect({ connectionString: 'postgres://test', chainId: 'voin-mainnet-1', Pool: FakePool }),
    /testnet-only/
  );
});

test('block commit uses serializable transaction and locks chain metadata', async () => {
  const pool = new FakePool();
  const ledger = await VoinPostgresTestnetLedger.connect({
    connectionString: 'postgres://test-only',
    chainId: 'voin-testnet-1',
    Pool: class extends FakePool { constructor() { super(pool); return pool; } }
  });
  const result = await ledger.commitBlock({
    block: { height: 1, hash: 'a'.repeat(64) },
    proposal: { height: 1, previousHash: '0'.repeat(64) },
    transactions: [],
    balances: new Map(),
    nonces: new Map(),
    mempoolIds: [],
    certificate: { round: 0, votes: [] }
  });
  assert.equal(result.height, 1);
  assert.ok(pool.clientCalls.some(sql => sql.includes('BEGIN ISOLATION LEVEL SERIALIZABLE')));
  assert.ok(pool.clientCalls.some(sql => sql.includes('FOR UPDATE')));
  assert.equal(pool.clientCalls.at(-1), 'COMMIT');
});

test('height conflict rolls back without committing', async () => {
  const pool = new FakePool({ currentHeight: 1 });
  const ledger = await VoinPostgresTestnetLedger.connect({
    connectionString: 'postgres://test-only',
    chainId: 'voin-testnet-1',
    Pool: class extends FakePool { constructor() { super({ currentHeight: 1 }); return pool; } }
  });
  await assert.rejects(ledger.commitBlock({
    block: { height: 1, hash: 'b'.repeat(64) },
    proposal: { height: 1, previousHash: '0'.repeat(64) },
    transactions: [],
    balances: new Map(),
    nonces: new Map(),
    mempoolIds: [],
    certificate: { round: 0, votes: [] }
  }), /height or parent hash conflict/);
  assert.ok(pool.clientCalls.includes('ROLLBACK'));
  assert.ok(!pool.clientCalls.includes('COMMIT'));
});
