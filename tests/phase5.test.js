const test = require('node:test');
const assert = require('node:assert/strict');
const AdmZip = require('adm-zip');

const { createApp } = require('../src/app');

async function withServer(app, fn) {
  const server = app.listen(0);
  try {
    const { port } = server.address();
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('GET / renders the EJS UI page with repository options', async () => {
  const app = createApp({
    listRepositoriesFn: async () => [
      { id: 3, name: 'demo-repo', fileCount: 4, chunkCount: 12 },
    ],
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /DevSage AI/);
    assert.match(html, /#3 — demo-repo/);
  });
});

test('POST /api/repositories accepts multipart ZIP upload and validates missing files', async () => {
  const app = createApp({
    indexZipFn: async ({ name, zipBuffer }) => ({
      repositoryId: 9,
      name,
      fileCount: 2,
      chunkCount: 5,
      skippedCount: 1,
      size: zipBuffer.length,
    }),
  });

  await withServer(app, async (baseUrl) => {
    const emptyForm = new FormData();
    const badRes = await fetch(`${baseUrl}/api/repositories`, { method: 'POST', body: emptyForm });
    assert.equal(badRes.status, 400);

    const zip = new AdmZip();
    zip.addFile('app.py', Buffer.from('def f():\n    return 1\n'));
    const form = new FormData();
    form.append('name', 'my-app');
    form.append('repoZip', new Blob([zip.toBuffer()], { type: 'application/zip' }), 'my-app.zip');

    const okRes = await fetch(`${baseUrl}/api/repositories`, { method: 'POST', body: form });
    const body = await okRes.json();
    assert.equal(okRes.status, 201);
    assert.equal(body.repositoryId, 9);
    assert.equal(body.name, 'my-app');
  });
});

test('POST /api/investigate validates input and returns structured diagnosis', async () => {
  const app = createApp({
    investigateBugFn: async ({ repositoryId, queryText }) => ({
      repository: { id: repositoryId, name: 'demo' },
      retrievedChunks: [],
      answer: {
        supported: true,
        likelyRootCause: `Analyzed: ${queryText}`,
        evidence: [{ filePath: 'app.js', startLine: 1, endLine: 3, reason: 'null check missing' }],
        suggestedFixDiff: '--- a/app.js\n+++ b/app.js',
        confidence: 'medium',
        whatElseToCheck: [],
      },
      verification: { verifiedCount: 1, rejectedCount: 0, rejectedCitations: [] },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const badRes = await fetch(`${baseUrl}/api/investigate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repositoryId: 1, queryText: '   ' }),
    });
    assert.equal(badRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/investigate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repositoryId: 1, queryText: 'TypeError in app.js:2' }),
    });
    const body = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(body.answer.supported, true);
    assert.equal(body.answer.evidence[0].filePath, 'app.js');
  });
});
