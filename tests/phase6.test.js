const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { chunkSourceFile } = require('../src/chunking/codeChunker');
const { loadCorpusFiles } = require('../eval/run_eval');
const {
  isMatchingChunk,
  computeRecallAtK,
  computeReciprocalRank,
  summarizeResults,
} = require('../eval/metrics');

test('eval/cases.json has >= 15 cases across Python and JS matching real corpus lines', () => {
  const casesPath = path.resolve(__dirname, '../eval/cases.json');
  const cases = JSON.parse(fs.readFileSync(casesPath, 'utf8'));

  assert.ok(cases.length >= 15, `Expected at least 15 eval cases, got ${cases.length}`);
  const pyCount = cases.filter((c) => c.language === 'python').length;
  const jsCount = cases.filter((c) => c.language === 'javascript').length;
  assert.ok(pyCount >= 6, 'Expected substantial Python coverage');
  assert.ok(jsCount >= 6, 'Expected substantial JavaScript coverage');

  const files = loadCorpusFiles();
  const chunks = files.flatMap((file) =>
    chunkSourceFile({
      filePath: file.filePath,
      language: file.language,
      content: file.content,
    })
  );

  for (const testCase of cases) {
    const match = chunks.find((chunk) => isMatchingChunk(chunk, testCase));
    assert.ok(
      match,
      `Eval case ${testCase.id} (${testCase.expectedFilePath}:${testCase.expectedLine}) did not map to any chunk`
    );
    if (testCase.expectedSymbol) {
      assert.equal(match.symbolName, testCase.expectedSymbol);
    }
  }
});

test('evaluation metrics compute Recall@5 and MRR accurately', () => {
  const testCase = { expectedFilePath: 'src/a.py', expectedLine: 12 };
  const miss = { filePath: 'src/b.py', startLine: 1, endLine: 5 };
  const hit = { filePath: 'src/a.py', startLine: 10, endLine: 20 };

  assert.equal(computeRecallAtK([miss, hit, miss], testCase, 5), 1);
  assert.equal(computeReciprocalRank([miss, hit, miss], testCase), 0.5);

  assert.equal(computeRecallAtK([miss, miss, miss, miss, miss, hit], testCase, 5), 0);
  assert.equal(computeReciprocalRank([miss, miss, miss, miss, miss, hit], testCase), 0.16666666666666666);

  const summary = summarizeResults([
    { recallAtK: 1, reciprocalRank: 1 },
    { recallAtK: 0, reciprocalRank: 0.16666666666666666 },
  ]);
  assert.equal(summary.count, 2);
  assert.equal(summary.recallAtK, 0.5);
  assert.equal(summary.mrr, 0.5833);
});
