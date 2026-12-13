const { extractRepoFilesFromZip } = require('./zipIngestor');
const { chunkSourceFile } = require('../chunking/codeChunker');
const { saveIndexedRepository } = require('../db/repositoryStore');

function formatChunkForEmbedding(chunk) {
  return [
    `File: ${chunk.filePath} (${chunk.language})`,
    `Symbol: ${chunk.symbolName || 'top-level'} (${chunk.chunkType})`,
    `Lines: ${chunk.startLine}-${chunk.endLine}`,
    chunk.content,
  ].join('\n');
}

/**
 * Full ingestion pipeline:
 * ZIP buffer -> validated .py/.js files -> tree-sitter chunks -> embeddings -> MySQL.
 */
async function indexZipRepository({
  name,
  zipBuffer,
  provider,
  maxBytes,
  storeFn = saveIndexedRepository,
}) {
  const { files, skipped } = extractRepoFilesFromZip(zipBuffer, { maxBytes });
  if (files.length === 0) {
    throw new Error('No supported .py or .js source files found in the uploaded ZIP.');
  }

  const allChunks = [];
  for (const file of files) {
    const fileChunks = chunkSourceFile({
      filePath: file.filePath,
      language: file.language,
      content: file.content,
    });
    allChunks.push(...fileChunks);
  }

  if (allChunks.length === 0) {
    throw new Error('Uploaded source files produced no indexable code chunks.');
  }

  const textsToEmbed = allChunks.map(formatChunkForEmbedding);
  const embeddings = await provider.embedTexts(textsToEmbed);

  if (embeddings.length !== allChunks.length) {
    throw new Error(
      `Embedding count mismatch: expected ${allChunks.length}, got ${embeddings.length}.`
    );
  }

  const chunksWithEmbeddings = allChunks.map((chunk, idx) => ({
    ...chunk,
    embedding: embeddings[idx],
  }));

  const saved = await storeFn({
    name,
    files,
    chunks: chunksWithEmbeddings,
  });

  return {
    ...saved,
    skippedCount: skipped.length,
  };
}

module.exports = {
  formatChunkForEmbedding,
  indexZipRepository,
};
