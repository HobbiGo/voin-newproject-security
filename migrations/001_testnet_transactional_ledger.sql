-- VOIN testnet transactional ledger schema (PostgreSQL 15+)
-- Apply only to a dedicated TESTNET database. Never point this at mainnet.
CREATE TABLE IF NOT EXISTS voin_chain_meta (
  chain_id text PRIMARY KEY,
  committed_height bigint NOT NULL DEFAULT 0 CHECK (committed_height >= 0),
  latest_block_hash text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS voin_blocks (
  height bigint PRIMARY KEY CHECK (height > 0),
  chain_id text NOT NULL REFERENCES voin_chain_meta(chain_id),
  round integer NOT NULL CHECK (round >= 0),
  block_hash text NOT NULL UNIQUE,
  parent_hash text,
  proposal_hash text NOT NULL,
  finality_certificate jsonb NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS voin_transactions (
  tx_hash text PRIMARY KEY,
  chain_id text NOT NULL REFERENCES voin_chain_meta(chain_id),
  sender text NOT NULL,
  sender_nonce bigint NOT NULL CHECK (sender_nonce >= 0),
  payload jsonb NOT NULL,
  signature bytea NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (chain_id, sender, sender_nonce)
);

CREATE TABLE IF NOT EXISTS voin_block_transactions (
  height bigint NOT NULL REFERENCES voin_blocks(height),
  tx_index integer NOT NULL CHECK (tx_index >= 0),
  tx_hash text NOT NULL REFERENCES voin_transactions(tx_hash),
  PRIMARY KEY (height, tx_index),
  UNIQUE (tx_hash)
);

CREATE TABLE IF NOT EXISTS voin_validator_keys (
  validator_id text NOT NULL,
  key_version integer NOT NULL CHECK (key_version > 0),
  algorithm text NOT NULL CHECK (algorithm IN ('ML-DSA-65')),
  public_key bytea NOT NULL,
  valid_from_height bigint NOT NULL CHECK (valid_from_height >= 0),
  revoked_at_height bigint,
  kms_key_reference text NOT NULL,
  PRIMARY KEY (validator_id, key_version),
  CHECK (revoked_at_height IS NULL OR revoked_at_height > valid_from_height)
);

CREATE TABLE IF NOT EXISTS voin_consensus_signing_journal (
  validator_id text NOT NULL,
  height bigint NOT NULL CHECK (height > 0),
  round integer NOT NULL CHECK (round >= 0),
  step text NOT NULL CHECK (step IN ('PROPOSAL','PREVOTE','PRECOMMIT','ROUND_CHANGE')),
  message_digest text NOT NULL,
  signature bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (validator_id, height, round, step)
);

CREATE INDEX IF NOT EXISTS voin_transactions_admitted_idx ON voin_transactions(admitted_at);
CREATE INDEX IF NOT EXISTS voin_blocks_chain_height_idx ON voin_blocks(chain_id, height DESC);
