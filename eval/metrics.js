function isMatchingChunk(chunk, testCase) {
  return (
    chunk.filePath === testCase.expectedFilePath &&
    testCase.expectedLine >= chunk.startLine &&
    testCase.expectedLine <= chunk.endLine
  );
}

function computeRecallAtK(rankedChunks, testCase, k = 5) {
  const topK = rankedChunks.slice(0, k);
  return topK.some((chunk) => isMatchingChunk(chunk, testCase)) ? 1 : 0;
}

function computeReciprocalRank(rankedChunks, testCase) {
  for (let idx = 0; idx < rankedChunks.length; idx += 1) {
    if (isMatchingChunk(rankedChunks[idx], testCase)) {
      return 1 / (idx + 1);
    }
  }
  return 0;
}

function summarizeResults(caseResults, k = 5) {
  if (caseResults.length === 0) {
    return { count: 0, recallAtK: 0, mrr: 0 };
  }

  let recallSum = 0;
  let mrrSum = 0;
  for (const item of caseResults) {
    recallSum += item.recallAtK;
    mrrSum += item.reciprocalRank;
  }

  return {
    count: caseResults.length,
    recallAtK: Number((recallSum / caseResults.length).toFixed(4)),
    mrr: Number((mrrSum / caseResults.length).toFixed(4)),
  };
}

module.exports = {
  isMatchingChunk,
  computeRecallAtK,
  computeReciprocalRank,
  summarizeResults,
};
