const path = require('node:path');
const { rankByVectorSimilarity } = require('./similarity');
const { parseStackTrace, buildFulltextQuery } = require('./stackTraceParser');

const RRF_K = 60;
const FILE_MATCH_BOOST = 0.015;
const BASENAME_MATCH_BOOST = 0.008;
const LINE_MATCH_BOOST = 0.025;

/**
 * Pure-JS fallback keyword scorer (useful in unit tests or when MySQL FULLTEXT
 * is not queried directly). Counts distinct query token hits in symbolName + content.
 */
function rankByKeywordsInMemory(queryText, chunks, limit = 20) {
  const ftQuery = buildFulltextQuery(queryText);
  if (!ftQuery) return [];
  const tokens = ftQuery.split(/\s+/).filter(Boolean);

  const scored = [];
  for (const chunk of chunks) {
    const haystack = `${chunk.symbolName || ''}\n${chunk.filePath}\n${chunk.content}`.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) {
        // Weight symbol-name matches higher than body matches.
        const inSymbol = (chunk.symbolName || '').toLowerCase().includes(token);
        score += inSymbol ? 2 : 1;
      }
    }
    if (score > 0) {
      scored.push({ chunk, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

function computeStackTraceBoost(chunk, traceHints) {
  if (!traceHints || traceHints.length === 0) {
    return 0;
  }

  const chunkPath = chunk.filePath.replace(/\\/g, '/');
  const chunkBase = path.posix.basename(chunkPath);
  let bestBoost = 0;

  for (const hint of traceHints) {
    const exactOrSuffixMatch =
      chunkPath === hint.filePath ||
      hint.filePath.endsWith(`/${chunkPath}`) ||
      chunkPath.endsWith(`/${hint.filePath}`);

    const basenameMatch = !exactOrSuffixMatch && chunkBase === hint.basename;

    if (!exactOrSuffixMatch && !basenameMatch) {
      continue;
    }

    let boost = exactOrSuffixMatch ? FILE_MATCH_BOOST : BASENAME_MATCH_BOOST;

    if (hint.line !== null && exactOrSuffixMatch) {
      const inRange = hint.line >= chunk.startLine && hint.line <= chunk.endLine;
      const nearRange = hint.line >= chunk.startLine - 5 && hint.line <= chunk.endLine + 5;
      if (inRange) {
        boost += LINE_MATCH_BOOST;
      } else if (nearRange) {
        boost += LINE_MATCH_BOOST * 0.5;
      }
    }

    if (boost > bestBoost) {
      bestBoost = boost;
    }
  }

  return bestBoost;
}

function getChunkKey(chunk) {
  if (chunk.id !== undefined && chunk.id !== null) {
    return `id:${chunk.id}`;
  }
  return `${chunk.filePath}:${chunk.startLine}-${chunk.endLine}`;
}

/**
 * Combines vector similarity and keyword search via Reciprocal Rank Fusion (RRF),
 * plus stack-trace file and line boosts. Supports mode = 'hybrid' | 'vector' | 'keyword'.
 */
function fuseAndRankChunks({
  chunks,
  queryText,
  queryEmbedding = null,
  keywordResults = null,
  topK = 8,
  mode = 'hybrid',
  candidateLimit = 30,
}) {
  const useVector = mode === 'hybrid' || mode === 'vector';
  const useKeyword = mode === 'hybrid' || mode === 'keyword';

  const vectorRanked =
    useVector && Array.isArray(queryEmbedding)
      ? rankByVectorSimilarity(queryEmbedding, chunks, candidateLimit)
      : [];

  const keywordRanked = useKeyword
    ? Array.isArray(keywordResults)
      ? keywordResults.slice(0, candidateLimit)
      : rankByKeywordsInMemory(queryText, chunks, candidateLimit)
    : [];

  const traceHints = parseStackTrace(queryText);
  const candidates = new Map();

  function ensureEntry(chunk) {
    const key = getChunkKey(chunk);
    if (!candidates.has(key)) {
      candidates.set(key, {
        chunk,
        vectorRank: null,
        vectorScore: 0,
        keywordRank: null,
        keywordScore: 0,
        rrfScore: 0,
        stackBoost: 0,
        finalScore: 0,
      });
    }
    return candidates.get(key);
  }

  // Ensure chunks named in stack trace are considered even if vector/keyword missed them.
  if (mode === 'hybrid' && traceHints.length > 0) {
    for (const chunk of chunks) {
      if (computeStackTraceBoost(chunk, traceHints) > 0) {
        ensureEntry(chunk);
      }
    }
  }

  vectorRanked.forEach((item, idx) => {
    const entry = ensureEntry(item.chunk);
    entry.vectorRank = idx + 1;
    entry.vectorScore = item.score;
  });

  keywordRanked.forEach((item, idx) => {
    const entry = ensureEntry(item.chunk);
    entry.keywordRank = idx + 1;
    entry.keywordScore = item.score;
  });

  for (const entry of candidates.values()) {
    let rrf = 0;
    if (entry.vectorRank !== null) {
      rrf += 1 / (RRF_K + entry.vectorRank);
    }
    if (entry.keywordRank !== null) {
      rrf += 1 / (RRF_K + entry.keywordRank);
    }

    const boost = mode === 'hybrid' ? computeStackTraceBoost(entry.chunk, traceHints) : 0;
    entry.rrfScore = rrf;
    entry.stackBoost = boost;
    entry.finalScore = rrf + boost;
  }

  const ranked = [...candidates.values()].sort((a, b) => b.finalScore - a.finalScore);
  return ranked.slice(0, topK);
}

module.exports = {
  RRF_K,
  computeStackTraceBoost,
  rankByKeywordsInMemory,
  fuseAndRankChunks,
};
