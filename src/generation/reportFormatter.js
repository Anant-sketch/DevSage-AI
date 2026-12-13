function formatInvestigationMarkdown(record) {
  const { investigationId, repository, queryText, answer, retrievedChunks, createdAt } = record;
  const lines = [
    `# DevSage AI Investigation Report #${investigationId || 'N/A'}`,
    '',
    `- **Repository:** ${repository?.name || 'Unknown'}`,
    `- **Supported:** ${answer?.supported ? 'Yes' : 'No (Insufficient Evidence)'}`,
    `- **Confidence:** ${answer?.confidence || 'low'}`,
  ];

  if (createdAt) {
    lines.push(`- **Timestamp:** ${new Date(createdAt).toISOString()}`);
  }

  lines.push('', '## Query / Stack Trace', '', '```text', String(queryText || '').trim(), '```');

  lines.push('', '## Likely Root Cause', '', String(answer?.likelyRootCause || 'N/A'));

  lines.push('', '## Verified Evidence', '');
  if (!answer?.evidence || answer.evidence.length === 0) {
    lines.push('- No verified file/line citations.');
  } else {
    for (const ev of answer.evidence) {
      lines.push(`- \`${ev.filePath}:${ev.startLine}-${ev.endLine}\`${ev.reason ? ` — ${ev.reason}` : ''}`);
    }
  }

  lines.push('', '## Suggested Fix', '');
  if (answer?.suggestedFixDiff) {
    lines.push('```diff', answer.suggestedFixDiff, '```');
  } else {
    lines.push('_No fix suggested._');
  }

  lines.push('', '## What Else to Check', '');
  if (!answer?.whatElseToCheck || answer.whatElseToCheck.length === 0) {
    lines.push('- None specified.');
  } else {
    for (const item of answer.whatElseToCheck) {
      lines.push(`- ${item}`);
    }
  }

  if (Array.isArray(retrievedChunks) && retrievedChunks.length > 0) {
    lines.push('', '## Retrieved Chunks ("How I Found This")', '');
    lines.push('| Rank | File | Symbol | Lines | Vector | Keyword | Stack Boost | Final |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const c of retrievedChunks) {
      lines.push(
        `| ${c.fusedRank || '-'} | \`${c.filePath}\` | \`${c.symbolName || 'top-level'}\` | ${c.startLine}-${c.endLine} | ${c.vectorScore ?? 0} | ${c.keywordScore ?? 0} | ${c.stackBoosted ? `Yes (+${c.stackBoost})` : 'No'} | ${c.finalScore} |`
      );
    }
  }

  lines.push('');
  return lines.join('\n');
}

module.exports = {
  formatInvestigationMarkdown,
};
