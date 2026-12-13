const test = require('node:test');
const assert = require('node:assert/strict');
const AdmZip = require('adm-zip');

const { cosineSimilarity, rankByVectorSimilarity } = require('../src/retrieval/similarity');
const { parseStackTrace, buildFulltextQuery } = require('../src/retrieval/stackTraceParser');
const { fuseAndRankChunks } = require('../src/retrieval/hybridRetriever');
const { createProvider } = require('../src/ai/provider');
const { indexZipRepository } = require('../src/ingestion/indexService');

test('cosineSimilarity handles identical, orthogonal, opposite, and invalid vectors', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 1000) / 1000, 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(Math.round(cosineSimilarity([1, 0], [-1, 0]) * 1000) / 1000, -1);
  assert.equal(cosineSimilarity([1, 2], [1]), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 2]), 0);
});

test('parseStackTrace extracts Python and JS file paths and line numbers', () => {
  const pyTrace = `Traceback (most recent call last):
  File "/app/src/billing/invoice.py", line 42, in calculate_total
    return subtotal + tax
TypeError: unsupported operand type(s)`;

  const pyHints = parseStackTrace(pyTrace);
  assert.equal(pyHints[0].filePath, 'app/src/billing/invoice.py');
  assert.equal(pyHints[0].basename, 'invoice.py');
  assert.equal(pyHints[0].line, 42);

  const jsTrace = `TypeError: Cannot read properties of undefined (reading 'id')
    at getOrder (src/orders/service.js:88:14)
    at processRequest (src/server.js:19:5)`;

  const jsHints = parseStackTrace(jsTrace);
  assert.equal(jsHints[0].filePath, 'src/orders/service.js');
  assert.equal(jsHints[0].line, 88);
  assert.equal(jsHints[1].filePath, 'src/server.js');
  assert.equal(jsHints[1].line, 19);
});

test('buildFulltextQuery expands camelCase and snake_case identifiers', () => {
  const q = buildFulltextQuery('TypeError in calculate_tax_total inside getUserProfile');
  assert.match(q, /\bcalculate\b/);
  assert.match(q, /\btax\b/);
  assert.match(q, /\btotal\b/);
  assert.match(q, /\buser\b/);
  assert.match(q, /\bprofile\b/);
});

test('fuseAndRankChunks combines RRF and boosts chunks matching stack trace file and line', () => {
  const chunks = [
    {
      id: 1,
      filePath: 'src/utils.js',
      symbolName: 'formatCurrency',
      startLine: 1,
      endLine: 10,
      content: 'function formatCurrency(n) { return "$" + n; }',
      embedding: [1, 0],
    },
    {
      id: 2,
      filePath: 'src/orders.js',
      symbolName: 'calculateTotal',
      startLine: 20,
      endLine: 35,
      content: 'function calculateTotal(items) { return items.reduce((a, b) => a + b.price, 0); }',
      embedding: [0.6, 0.8],
    },
    {
      id: 3,
      filePath: 'src/orders.js',
      symbolName: 'createOrder',
      startLine: 5,
      endLine: 15,
      content: 'function createOrder() {}',
      embedding: [0.2, 0.9],
    },
  ];

  const queryText = 'TypeError at calculateTotal (src/orders.js:24:5)';
  const queryEmbedding = [0.9, 0.4];

  const results = fuseAndRankChunks({
    chunks,
    queryText,
    queryEmbedding,
    topK: 3,
    mode: 'hybrid',
  });

  assert.equal(results[0].chunk.id, 2);
  assert.ok(results[0].stackBoost > 0);
});

test('createProvider calls embeddings and chat completions endpoints cleanly', async () => {
  const calls = [];
  const mockFetch = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    if (url.endsWith('/embeddings')) {
      return {
        ok: true,
        json: async () => ({
          data: [
            { index: 1, embedding: [0.2, 0.3] },
            { index: 0, embedding: [0.1, 0.4] },
          ],
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '```json\n{"ok":true}\n```' } }],
      }),
    };
  };

  const provider = createProvider(
    { baseUrl: 'https://api.example.com/v1', apiKey: 'test-key', embeddingModel: 'emb', llmModel: 'llm' },
    mockFetch
  );

  const vectors = await provider.embedTexts(['first', 'second']);
  assert.deepEqual(vectors, [
    [0.1, 0.4],
    [0.2, 0.3],
  ]);

  const json = await provider.generateStructuredJson({
    systemPrompt: 'sys',
    userPrompt: 'usr',
  });
  assert.deepEqual(json, { ok: true });
  assert.equal(calls.length, 2);
});

test('indexZipRepository wires ZIP ingestion, tree-sitter chunking, embeddings, and store', async () => {
  const zip = new AdmZip();
  zip.addFile('app.py', Buffer.from('def add(a, b):\n    return a + b\n'));
  let storedPayload = null;

  const mockProvider = {
    embedTexts: async (texts) => texts.map(() => [0.5, 0.5]),
  };

  const result = await indexZipRepository({
    name: 'sample.zip',
    zipBuffer: zip.toBuffer(),
    provider: mockProvider,
    storeFn: async (payload) => {
      storedPayload = payload;
      return { repositoryId: 7, name: payload.name, fileCount: payload.files.length, chunkCount: payload.chunks.length };
    },
  });

  assert.equal(result.repositoryId, 7);
  assert.equal(result.fileCount, 1);
  assert.equal(result.chunkCount, 1);
  assert.deepEqual(storedPayload.chunks[0].embedding, [0.5, 0.5]);
});
