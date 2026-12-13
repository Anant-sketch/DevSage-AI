const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createApp } = require('../src/app');
const { sanitizeZipPath } = require('../src/ingestion/zipIngestor');
const { serializeRetrievedChunks } = require('../src/generation/investigator');
const { formatInvestigationMarkdown } = require('../src/generation/reportFormatter');

async function withServer(app, fn) {
  const server = app.listen(0);
  try {
    const { port } = server.address();
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('schema.sql includes files.content, investigations, and investigation_feedback tables', () => {
  const schemaSql = fs.readFileSync(path.resolve(__dirname, '../src/db/schema.sql'), 'utf8');
  assert.match(schemaSql, /content\s+MEDIUMTEXT\s+NULL/i);
  assert.match(schemaSql, /CREATE TABLE IF NOT EXISTS investigations/i);
  assert.match(schemaSql, /CREATE TABLE IF NOT EXISTS investigation_feedback/i);
});

test('GET /api/repositories/:id/file serves repo file and blocks path traversal', async () => {
  const app = createApp({
    getRepositoryFileContentFn: async (repoId, rawPath) => {
      const clean = sanitizeZipPath(rawPath);
      if (repoId === 1 && clean === 'src/app.py') {
        return {
          repositoryId: 1,
          filePath: 'src/app.py',
          language: 'python',
          lineCount: 2,
          content: 'def f():\n    return 1',
        };
      }
      return null;
    },
  });

  await withServer(app, async (baseUrl) => {
    const okRes = await fetch(`${baseUrl}/api/repositories/1/file?path=src/app.py`);
    const okBody = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okBody.filePath, 'src/app.py');
    assert.match(okBody.content, /def f/);

    const travRes = await fetch(`${baseUrl}/api/repositories/1/file?path=../../etc/passwd`);
    assert.equal(travRes.status, 400);

    const missingRes = await fetch(`${baseUrl}/api/repositories/1/file?path=src/other.py`);
    assert.equal(missingRes.status, 404);
  });
});

test('GET /api/repositories/:id/files returns file tree and language stats', async () => {
  const app = createApp({
    getRepositoryByIdFn: async (id) => ({ id, name: 'repo-1', fileCount: 2, chunkCount: 5 }),
    getRepositoryFilesFn: async () => [
      { id: 1, filePath: 'a.py', language: 'python', lineCount: 10, chunkCount: 3 },
      { id: 2, filePath: 'b.js', language: 'javascript', lineCount: 12, chunkCount: 2 },
    ],
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/repositories/1/files`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.files.length, 2);
    assert.deepEqual(body.stats.languages, { python: 1, javascript: 1 });
  });
});

test('serializeRetrievedChunks preserves vectorScore, keywordScore, fusedRank, and stackBoosted', () => {
  const serialized = serializeRetrievedChunks([
    {
      chunk: {
        filePath: 'src/a.py',
        language: 'python',
        symbolName: 'fn',
        chunkType: 'function',
        startLine: 1,
        endLine: 5,
      },
      vectorScore: 0.81234,
      keywordScore: 1.5,
      vectorRank: 1,
      keywordRank: 2,
      rrfScore: 0.032,
      stackBoost: 0.04,
      finalScore: 0.072,
    },
  ]);

  assert.equal(serialized[0].fusedRank, 1);
  assert.equal(serialized[0].vectorScore, 0.8123);
  assert.equal(serialized[0].keywordScore, 1.5);
  assert.equal(serialized[0].stackBoosted, true);
});

test('POST /api/investigate/stream emits SSE stage, token, and result events', async () => {
  const app = createApp({
    investigateBugFn: async ({ onStage, onToken }) => {
      onStage('retrieving', 'Searching...');
      onStage('analyzing', 'Analyzing...');
      onToken('{"supported":true}');
      return {
        investigationId: 10,
        repository: { id: 1, name: 'demo' },
        retrievedChunks: [],
        answer: {
          supported: true,
          likelyRootCause: 'Bug',
          evidence: [],
          suggestedFixDiff: '',
          confidence: 'medium',
          whatElseToCheck: [],
        },
        verification: { verifiedCount: 0, rejectedCount: 0, rejectedCitations: [] },
      };
    },
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/investigate/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repositoryId: 1, queryText: 'KeyError' }),
    });
    const text = await res.text();
    assert.equal(res.status, 200);
    assert.match(text, /event: stage/);
    assert.match(text, /event: token/);
    assert.match(text, /event: result/);
    assert.match(text, /"investigationId":10/);
  });
});

test('history, feedback, and markdown export endpoints work cleanly', async () => {
  const savedRecord = {
    investigationId: 5,
    repository: { id: 1, name: 'demo-repo' },
    queryText: 'KeyError: "x"',
    answer: {
      supported: true,
      likelyRootCause: 'Missing key check',
      evidence: [{ filePath: 'app.py', startLine: 3, endLine: 4, reason: 'Direct dict lookup' }],
      suggestedFixDiff: '--- a/app.py\n+++ b/app.py\n@@ -3,1 +3,1 @@\n-d[k]\n+d.get(k)',
      confidence: 'high',
      whatElseToCheck: ['Check callers'],
    },
    retrievedChunks: [
      {
        fusedRank: 1,
        filePath: 'app.py',
        symbolName: 'lookup',
        startLine: 1,
        endLine: 5,
        vectorScore: 0.9,
        keywordScore: 2,
        stackBoost: 0.04,
        stackBoosted: true,
        finalScore: 0.07,
      },
    ],
    verification: { verifiedCount: 1, rejectedCount: 0, rejectedCitations: [] },
    feedback: null,
    createdAt: '2026-12-12T10:00:00Z',
  };

  const app = createApp({
    listInvestigationsByRepositoryFn: async () => [
      { id: 5, repositoryId: 1, queryText: 'KeyError: "x"', supported: true, confidence: 'high' },
    ],
    getInvestigationByIdFn: async (id) => (id === 5 ? savedRecord : null),
    saveInvestigationFeedbackFn: async ({ investigationId, rating, comment }) => ({
      investigationId,
      rating,
      comment,
    }),
  });

  await withServer(app, async (baseUrl) => {
    const listRes = await fetch(`${baseUrl}/api/repositories/1/investigations`);
    const listBody = await listRes.json();
    assert.equal(listRes.status, 200);
    assert.equal(listBody.investigations[0].id, 5);

    const getRes = await fetch(`${baseUrl}/api/investigations/5`);
    assert.equal(getRes.status, 200);

    const badFb = await fetch(`${baseUrl}/api/investigations/5/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 'invalid' }),
    });
    assert.equal(badFb.status, 400);

    const okFb = await fetch(`${baseUrl}/api/investigations/5/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 'up', comment: 'Spot on' }),
    });
    const fbBody = await okFb.json();
    assert.equal(okFb.status, 200);
    assert.equal(fbBody.rating, 'up');

    const expRes = await fetch(`${baseUrl}/api/investigations/5/export`);
    const md = await expRes.text();
    assert.equal(expRes.status, 200);
    assert.match(expRes.headers.get('content-disposition'), /devsage-investigation-5\.md/);
    assert.match(md, /# DevSage AI Investigation Report #5/);
    assert.match(md, /`app\.py:3-4`/);
  });

  const mdDirect = formatInvestigationMarkdown(savedRecord);
  assert.match(mdDirect, /## Retrieved Chunks/);
});
