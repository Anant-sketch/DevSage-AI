const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadConfig } = require('../src/config/env');
const { parseSqlStatements } = require('../src/db/migrate');
const { createApp } = require('../src/app');

test('loadConfig uses sensible defaults and parses numeric values', () => {
  const cfg = loadConfig({
    PORT: '4100',
    DB_PORT: '3307',
    MAX_UPLOAD_MB: '5',
    TOP_K_CHUNKS: '12',
    AI_BASE_URL: 'https://example.com/v1/',
  });

  assert.equal(cfg.port, 4100);
  assert.equal(cfg.db.host, '127.0.0.1');
  assert.equal(cfg.db.port, 3307);
  assert.equal(cfg.db.database, 'devsage_ai');
  assert.equal(cfg.db.allowPublicKeyRetrieval, true);
  assert.equal(cfg.upload.maxBytes, 5 * 1024 * 1024);
  assert.equal(cfg.retrieval.topK, 12);
  assert.equal(cfg.ai.baseUrl, 'https://example.com/v1');

  const remoteCfg = loadConfig({ DB_HOST: 'db.internal.example' });
  assert.equal(remoteCfg.db.allowPublicKeyRetrieval, false);
});

test('schema.sql defines repositories, files, and chunks with FULLTEXT and JSON embedding', () => {
  const schemaPath = path.resolve(__dirname, '../src/db/schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const statements = parseSqlStatements(schemaSql);

  assert.equal(statements.length, 5);
  assert.match(statements[0], /CREATE TABLE IF NOT EXISTS repositories/i);
  assert.match(statements[1], /CREATE TABLE IF NOT EXISTS files/i);
  assert.match(statements[2], /CREATE TABLE IF NOT EXISTS chunks/i);
  assert.match(statements[2], /embedding\s+JSON\s+NULL/i);
  assert.match(statements[2], /FULLTEXT INDEX idx_chunks_fulltext\s*\(symbol_name,\s*content\)/i);
  assert.match(statements[2], /ON DELETE CASCADE/i);
});

test('GET /health returns 200 when DB is healthy and 503 when DB is unreachable', async () => {
  const healthyApp = createApp({ dbHealthFn: async () => ({ ok: true }) });
  const healthyServer = healthyApp.listen(0);

  try {
    const { port } = healthyServer.address();
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.status, 'ok');
    assert.equal(body.db.ok, true);
  } finally {
    await new Promise((resolve) => healthyServer.close(resolve));
  }

  const unhealthyApp = createApp({
    dbHealthFn: async () => ({ ok: false, error: 'Connection refused' }),
  });
  const unhealthyServer = unhealthyApp.listen(0);

  try {
    const { port } = unhealthyServer.address();
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.equal(body.status, 'degraded');
    assert.equal(body.db.ok, false);
  } finally {
    await new Promise((resolve) => unhealthyServer.close(resolve));
  }
});
