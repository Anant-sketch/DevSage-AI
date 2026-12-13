const path = require('node:path');

function normalizeTracePath(rawPath) {
  return String(rawPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^[A-Za-z]:/, '')
    .replace(/^\/+/, '');
}

/**
 * Extracts file path and line number hints from Python and JavaScript stack traces,
 * plus tokenized search keywords for MySQL FULLTEXT search.
 */
function parseStackTrace(queryText) {
  const text = String(queryText || '');
  const hints = [];
  const seen = new Set();

  function addHint(rawFile, rawLine) {
    const normalized = normalizeTracePath(rawFile);
    if (!normalized) return;
    const line = rawLine ? Number.parseInt(rawLine, 10) : null;
    const key = `${normalized}:${line || ''}`;
    if (seen.has(key)) return;
    seen.add(key);

    hints.push({
      filePath: normalized,
      basename: path.posix.basename(normalized),
      line: Number.isNaN(line) ? null : line,
    });
  }

  // Python tracebacks: File "/app/src/orders.py", line 42, in checkout
  const pyRegex = /File\s+"([^"]+\.(?:py|js))",\s*line\s*(\d+)/gi;
  let match;
  while ((match = pyRegex.exec(text)) !== null) {
    addHint(match[1], match[2]);
  }

  // JS/Node stack traces or file:line references:
  // e.g. at parseUser (/app/src/auth.js:27:15) or src/auth.js:27
  const genericFileLineRegex = /([A-Za-z0-9_./\\-]+\.(?:py|js)):(\d+)(?::\d+)?/gi;
  while ((match = genericFileLineRegex.exec(text)) !== null) {
    addHint(match[1], match[2]);
  }

  // Bare filenames mentioned in bug descriptions (e.g. "bug in auth.js")
  const bareFileRegex = /\b([A-Za-z0-9_./-]+\.(?:py|js))\b/gi;
  while ((match = bareFileRegex.exec(text)) !== null) {
    const normalized = normalizeTracePath(match[1]);
    const alreadyHasFile = hints.some((h) => h.filePath === normalized);
    if (!alreadyHasFile) {
      addHint(normalized, null);
    }
  }

  return hints;
}

/**
 * Expands camelCase and snake_case identifiers into space-separated tokens
 * alongside raw tokens so MySQL InnoDB FULLTEXT matches partial symbol names.
 */
function buildFulltextQuery(queryText) {
  const raw = String(queryText || '');
  const splitCamelAndSnake = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ');

  const combined = `${raw} ${splitCamelAndSnake}`;
  const tokens = combined
    .toLowerCase()
    .match(/[a-z0-9]{3,}/g) || [];

  const unique = [];
  const seen = new Set();
  for (const token of tokens) {
    if (!seen.has(token)) {
      seen.add(token);
      unique.push(token);
    }
    if (unique.length >= 30) break;
  }

  return unique.join(' ');
}

module.exports = {
  normalizeTracePath,
  parseStackTrace,
  buildFulltextQuery,
};
