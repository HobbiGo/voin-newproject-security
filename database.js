'use strict';

const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

function createDatabase({ filePath = path.resolve(process.cwd(), 'voin.db') } = {}) {
  let db = null;
  let SQL = null;
  let initPromise = null;
  let unhealthy = false;

  async function initDB() {
    if (db) return;
    if (initPromise) return initPromise;
    initPromise = (async () => {
      SQL = await initSqlJs();
      if (fs.existsSync(filePath)) {
        db = new SQL.Database(fs.readFileSync(filePath));
      } else {
        db = new SQL.Database();
      }
      db.run('PRAGMA foreign_keys = ON');
      db.run('CREATE TABLE IF NOT EXISTS accounts (publicKey TEXT PRIMARY KEY, balance TEXT NOT NULL, nonce TEXT NOT NULL)');
      saveToFile();
    })();
    try { await initPromise; } catch (error) { initPromise = null; throw error; }
  }

  function assertReady() {
    if (!db || unhealthy) throw new Error('[Database] Database belum siap atau ditandai tidak sehat.');
  }

  function saveToFile() {
    assertReady();
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tempPath = filePath + '.tmp';
    fs.writeFileSync(tempPath, Buffer.from(db.export()), { mode: 0o600 });
    fs.renameSync(tempPath, filePath);
  }

  function getRow(query, params) {
    assertReady();
    const stmt = db.prepare(query);
    try {
      stmt.bind(params);
      if (stmt.step()) return stmt.getAsObject();
      return null;
    } finally {
      stmt.free();
    }
  }

  async function saveAccount(publicKey, balance, nonce) {
    await initDB();
    db.run(`
      INSERT INTO accounts (publicKey, balance, nonce) VALUES (?, ?, ?)
      ON CONFLICT(publicKey) DO UPDATE SET balance=excluded.balance, nonce=excluded.nonce
    `, [publicKey, BigInt(balance).toString(), BigInt(nonce).toString()]);
    saveToFile();
    return true;
  }

  async function getAccount(publicKey) {
    await initDB();
    const row = getRow('SELECT * FROM accounts WHERE publicKey = ?', [publicKey]);
    if (!row) return undefined;
    return { balance: BigInt(row.balance), nonce: BigInt(row.nonce) };
  }

  async function applyTransfer({ sender, recipient, amount, fee, nonce }) {
    await initDB();
    assertReady();
    const value = BigInt(amount);
    const charge = BigInt(fee);
    const nextNonce = BigInt(nonce);
    if (value <= 0n || charge <= 0n || nextNonce <= 0n || sender === recipient) {
      throw new Error('[Ledger Reject] Parameter transfer tidak valid.');
    }

    db.run('BEGIN IMMEDIATE TRANSACTION');
    try {
      const senderRow = getRow('SELECT balance, nonce FROM accounts WHERE publicKey = ?', [sender]);
      if (!senderRow) throw new Error('[Ledger Reject] Akun pengirim tidak terdaftar.');
      const senderBalance = BigInt(senderRow.balance);
      const senderNonce = BigInt(senderRow.nonce);
      if (nextNonce !== senderNonce + 1n) throw new Error('[Ledger Reject] Nonce tidak valid.');
      if (senderBalance < value + charge) throw new Error('[Ledger Reject] Saldo tidak cukup.');

      const recipientRow = getRow('SELECT balance, nonce FROM accounts WHERE publicKey = ?', [recipient]);
      const recipientBalance = recipientRow ? BigInt(recipientRow.balance) : 0n;
      const recipientNonce = recipientRow ? BigInt(recipientRow.nonce) : 0n;

      db.run('UPDATE accounts SET balance = ?, nonce = ? WHERE publicKey = ?',
        [(senderBalance - value - charge).toString(), (senderNonce + 1n).toString(), sender]);
      db.run(`
        INSERT INTO accounts (publicKey, balance, nonce) VALUES (?, ?, ?)
        ON CONFLICT(publicKey) DO UPDATE SET balance=excluded.balance
      `, [recipient, (recipientBalance + value).toString(), recipientNonce.toString()]);
      db.run('COMMIT');
    } catch (error) {
      try { db.run('ROLLBACK'); } catch {}
      throw error;
    }

    try {
      saveToFile();
    } catch (error) {
      unhealthy = true;
      throw new Error('[Database] Commit terjadi di memori tetapi persistensi disk gagal; database dikunci untuk mencegah transaksi lanjutan.', { cause: error });
    }
    return { senderBalance: (BigInt((await getAccount(sender)).balance)).toString(), recipientBalance: (BigInt((await getAccount(recipient)).balance)).toString() };
  }

  return { initDB, saveAccount, getAccount, applyTransfer };
}

const defaultDatabase = createDatabase();
module.exports = { ...defaultDatabase, createDatabase };
