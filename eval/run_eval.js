const fs = require('node:fs');
const path = require('node:path');

const { config } = require('../src/config/env');
const { pool } = require('../src/db/pool');
const { runMigrations } = require('../src/db/migrate');
const {
  saveIndexedRepository,
  getChunksByRepository,
  searchChunksFulltext,
  deleteRepository,
} = require('../src/db/repositoryStore');
const { chunkSourceFile } = require('../src/chunking/codeChunker');
const { formatChunkForEmbedding } = require('../src/ingestion/indexService');
const { createProvider } = require('../src/ai/provider');
const { fuseAndRankChunks } = require('../src/retrieval/hybridRetriever');
const {
  computeRecallAtK,
  computeReciprocalRank,
  summarizeResults,
} = require('./metrics');

const CORPUS_DIR = path.resolve(__dirname, 'corpus');
const CASES_PATH = path.resolve(__dirname, 'cases.json');

function loadCorpusFiles(dir = CORPUS_DIR, baseDir = CORPUS_DIR) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...loadCorpusFiles(fullPath, baseDir));
      continue;
    }

    const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
    const ext = path.extname(entry.name).toLowerCase();
    if (ext !== '.py' && ext !== '.js') continue;

    const content = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');
    files.push({
      filePath: relPath,
      language: ext === '.py' ? 'python' : 'javascript',
      content,
      lineCount: content.split('\n').length,
    });
  }

  return files;
}

async function runEvaluation() {
  const cases = JSON.parse(fs.readFileSync(CASES_PATH, 'utf8'));
  const files = loadCorpusFiles();
  const provider = createProvider(config.ai);

  // Ensure schema exists before inserting temporary evaluation corpus.
  await runMigrations(config.db);

  const rawChunks = [];
  for (const file of files) {
    rawChunks.push(
      ...chunkSourceFile({
        filePath: file.filePath,
        language: file.language,
        content: file.content,
      })
    );
  }

  console.log(`Loaded ${files.length} corpus files -> ${rawChunks.length} tree-sitter chunks.`);
  console.log(`Generating embeddings using model "${config.ai.embeddingModel}"...`);

  const chunkEmbeddings = await provider.embedTexts(rawChunks.map(formatChunkForEmbedding));
  const chunksWithEmbeddings = rawChunks.map((chunk, i) => ({
    ...chunk,
    embedding: chunkEmbeddings[i],
  }));

  const savedRepo = await saveIndexedRepository({
    name: '__devsage_eval_corpus__',
    files,
    chunks: chunksWithEmbeddings,
  });

  try {
    const storedChunks = await getChunksByRepository(savedRepo.repositoryId);
    const queryTexts = cases.map((c) => c.query);
    const queryEmbeddings = await provider.embedTexts(queryTexts);

    const modes = ['vector', 'keyword', 'hybrid'];
    const summaryByMode = {};

    for (const mode of modes) {
      const perCase = [];

      for (let i = 0; i < cases.length; i += 1) {
        const testCase = cases[i];
        const keywordResults =
          mode === 'vector'
            ? []
            : await searchChunksFulltext(savedRepo.repositoryId, testCase.query, 30);

        const ranked = fuseAndRankChunks({
          chunks: storedChunks,
          queryText: testCase.query,
          queryEmbedding: queryEmbeddings[i],
          keywordResults,
          topK: 10,
          mode,
        }).map((entry) => entry.chunk);

        perCase.push({
          id: testCase.id,
          recallAtK: computeRecallAtK(ranked, testCase, 5),
          reciprocalRank: computeReciprocalRank(ranked, testCase),
        });
      }

      summaryByMode[mode] = {
        ...summarizeResults(perCase, 5),
        perCase,
      };
    }

    console.log('\n=== DevSage AI Retrieval Evaluation (Real MySQL + Embeddings) ===');
    console.log(`Test cases: ${cases.length} (${cases.filter((c) => c.language === 'python').length} Python, ${cases.filter((c) => c.language === 'javascript').length} JS)\n`);
    console.table(
      modes.map((mode) => ({
        Mode: mode,
        Cases: summaryByMode[mode].count,
        'Recall@5': summaryByMode[mode].recallAtK,
        MRR: summaryByMode[mode].mrr,
      }))
    );

    const hybridMisses = summaryByMode.hybrid.perCase.filter((c) => c.recallAtK === 0);
    if (hybridMisses.length > 0) {
      console.log('Hybrid Recall@5 misses:', hybridMisses.map((m) => m.id).join(', '));
    }
  } finally {
    await deleteRepository(savedRepo.repositoryId);
    await pool.end();
  }
}

if (require.main === module) {
  runEvaluation().catch(async (error) => {
    console.error('Evaluation failed:', error.message);
    try {
      await pool.end();
    } catch {
      // Ignore pool close error on exit.
    }
    process.exitCode = 1;
  });
}

module.exports = {
  loadCorpusFiles,
  runEvaluation,
};
