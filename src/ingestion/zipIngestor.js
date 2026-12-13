const path = require('node:path');
const AdmZip = require('adm-zip');

const IGNORED_DIRS = new Set([
  'node_modules',
  'venv',
  '.venv',
  'env',
  '__pycache__',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  'coverage',
  '.pytest_cache',
  '.mypy_cache',
  'vendor',
]);

const SECRET_FILE_PATTERNS = [
  /^\.env(\..+)?$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.crt$/i,
  /^id_rsa(\..+)?$/i,
  /^id_ed25519(\..+)?$/i,
  /^secrets?\./i,
  /^credentials?\./i,
];

const SUPPORTED_EXTENSIONS = {
  '.py': 'python',
  '.js': 'javascript',
};

/**
 * Validates and normalizes a ZIP entry path to prevent path traversal attacks.
 * Returns normalized POSIX relative path, or throws an Error if unsafe.
 */
function sanitizeZipPath(rawName) {
  if (typeof rawName !== 'string' || rawName.length === 0) {
    throw new Error('ZIP entry has an empty path.');
  }
  if (rawName.includes('\0')) {
    throw new Error(`Unsafe ZIP entry path (null byte): ${rawName}`);
  }

  const slashNormalized = rawName.replace(/\\/g, '/');

  if (slashNormalized.startsWith('/') || /^[A-Za-z]:/.test(slashNormalized)) {
    throw new Error(`Unsafe absolute ZIP entry path: ${rawName}`);
  }

  const parts = slashNormalized.split('/').filter((part) => part.length > 0 && part !== '.');
  if (parts.some((part) => part === '..')) {
    throw new Error(`Unsafe ZIP path traversal detected: ${rawName}`);
  }

  return parts.join('/');
}

function shouldSkipPath(normalizedPath) {
  if (!normalizedPath) return true;

  const parts = normalizedPath.split('/');
  const fileName = parts[parts.length - 1];

  // Skip ignored directories anywhere in the path.
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (IGNORED_DIRS.has(parts[i])) {
      return true;
    }
  }

  // Skip secret files and minified JS bundles.
  if (SECRET_FILE_PATTERNS.some((pattern) => pattern.test(fileName))) {
    return true;
  }
  if (/\.min\.js$/i.test(fileName)) {
    return true;
  }

  const ext = path.posix.extname(fileName).toLowerCase();
  return !Object.prototype.hasOwnProperty.call(SUPPORTED_EXTENSIONS, ext);
}

/**
 * If every file inside the ZIP shares a single top-level directory
 * (typical for GitHub ZIP exports like `repo-main/src/app.py`), strip it.
 */
function stripCommonRootDir(paths) {
  if (paths.length === 0) return paths;
  const splitPaths = paths.map((p) => p.split('/'));
  if (splitPaths.some((parts) => parts.length < 2)) {
    return paths;
  }

  const firstRoot = splitPaths[0][0];
  const allShareRoot = splitPaths.every((parts) => parts[0] === firstRoot);
  if (!allShareRoot) {
    return paths;
  }

  return splitPaths.map((parts) => parts.slice(1).join('/'));
}

function isLikelyBinary(buffer) {
  const sampleLen = Math.min(buffer.length, 4096);
  for (let i = 0; i < sampleLen; i += 1) {
    if (buffer[i] === 0) return true;
  }
  return false;
}

/**
 * Extracts and validates .py and .js source files from an uploaded ZIP buffer.
 * Never executes uploaded code and never writes extracted files to disk.
 */
function extractRepoFilesFromZip(zipBuffer, { maxBytes = 10 * 1024 * 1024, maxUncompressedBytes = 50 * 1024 * 1024 } = {}) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length === 0) {
    throw new Error('Uploaded ZIP file is empty.');
  }
  if (zipBuffer.length > maxBytes) {
    throw new Error(`ZIP file exceeds size limit of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }

  let zip;
  try {
    zip = new AdmZip(zipBuffer);
  } catch (error) {
    throw new Error(`Invalid ZIP archive: ${error.message}`);
  }

  const entries = zip.getEntries();
  const rawFileEntries = [];
  let totalUncompressed = 0;

  for (const entry of entries) {
    const cleanPath = sanitizeZipPath(entry.entryName);
    if (entry.isDirectory || !cleanPath) {
      continue;
    }

    const declaredSize = entry.header && typeof entry.header.size === 'number' ? entry.header.size : 0;
    totalUncompressed += declaredSize;
    if (totalUncompressed > maxUncompressedBytes) {
      throw new Error('ZIP uncompressed size exceeds safety limit.');
    }

    rawFileEntries.push({ entry, cleanPath });
  }

  const normalizedPaths = stripCommonRootDir(rawFileEntries.map((item) => item.cleanPath));
  const files = [];
  const skipped = [];

  for (let i = 0; i < rawFileEntries.length; i += 1) {
    const filePath = normalizedPaths[i];
    const { entry } = rawFileEntries[i];

    if (shouldSkipPath(filePath)) {
      skipped.push(filePath);
      continue;
    }

    const data = entry.getData();
    if (data.length === 0 || isLikelyBinary(data)) {
      skipped.push(filePath);
      continue;
    }

    const content = data.toString('utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = content.split('\n');
    const lineCount = lines.length;
    const ext = path.posix.extname(filePath).toLowerCase();

    files.push({
      filePath,
      language: SUPPORTED_EXTENSIONS[ext],
      content,
      lineCount,
    });
  }

  return { files, skipped };
}

module.exports = {
  IGNORED_DIRS,
  sanitizeZipPath,
  shouldSkipPath,
  stripCommonRootDir,
  extractRepoFilesFromZip,
};
