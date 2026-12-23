-- Idempotent upgrade for the PostgreSQL-backed VOIN PQC TESTNET ledger.
-- Apply only to a dedicated testnet database. Existing blocks without block_payload
-- cannot be reconstructed by the adapter and must be migrated from a trusted snapshot.

ALTER TABLE voin_blocks
  ADD COLUMN IF NOT EXISTS block_payload jsonb;

CREATE TABLE IF NOT EXISTS voin_accounts (
  chain_id text NOT NULL REFERENCES voin_chain_meta(chain_id),
  address text NOT NULL,
  balance numeric(78, 0) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  nonce bigint NOT NULL DEFAULT 0 CHECK (nonce >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chain_id, address)
);

CREATE INDEX IF NOT EXISTS voin_transactions_pending_idx
  ON voin_transactions(chain_id, admitted_at, tx_hash);

ALTER TABLE voin_chain_meta
  ADD COLUMN IF NOT EXISTS validator_set_hash text;
