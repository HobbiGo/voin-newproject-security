'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LocalBftNetwork, VALIDATORS, QUORUM } = require('./local-bft-simulator');

function fixture() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voin-bft-'));
  const network = new LocalBftNetwork({ dataDir });
  return { network, dataDir };
}

test('four validators commit only with 3-of-4 quorum and converge', () => {
  const { network } = fixture();
  assert.equal(VALIDATORS.length, 4);
  assert.equal(QUORUM, 3);
  network.commit({ tx: 'test-001', amount: '10' });
  assert.equal(network.allOnlineHistoriesEqual(), true);
});

test('partition below quorum refuses commit', () => {
  const { network } = fixture();
  network.setOnline('v4', false);
  assert.throws(() => network.commit({ tx: 'must-not-commit' }), /fewer than 3/);
});

test('view change requires quorum and advances view', () => {
  const { network } = fixture();
  network.setOnline('v4', false);
  assert.equal(network.changeView().view, 1);
  network.setOnline('v3', false);
  assert.throws(() => network.changeView(), /requires a quorum/);
});

test('offline validator recovers from matching quorum history', () => {
  const { network } = fixture();
  network.setOnline('v4', false);
  network.commit({ tx: 'while-v4-offline' });
  assert.equal(network.nodes.get('v4').ledger.length, 1);
  assert.equal(network.recover('v4'), 1);
  assert.equal(network.allOnlineHistoriesEqual(), true);
});

test('restart reloads persisted commit history', () => {
  const { network } = fixture();
  network.commit({ tx: 'durable-commit' });
  network.setOnline('v2', false);
  const node = network.restart('v2');
  assert.equal(node.ledger.length, 2);
  assert.equal(network.allOnlineHistoriesEqual(), true);
});
