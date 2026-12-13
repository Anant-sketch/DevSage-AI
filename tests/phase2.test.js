const test = require('node:test');
const assert = require('node:assert/strict');
const AdmZip = require('adm-zip');

const {
  sanitizeZipPath,
  extractRepoFilesFromZip,
} = require('../src/ingestion/zipIngestor');
const { chunkSourceFile } = require('../src/chunking/codeChunker');

test('sanitizeZipPath rejects path traversal, absolute paths, and null bytes', () => {
  assert.throws(() => sanitizeZipPath('../etc/passwd'), /traversal/i);
  assert.throws(() => sanitizeZipPath('src/../../secret.py'), /traversal/i);
  assert.throws(() => sanitizeZipPath('/etc/passwd'), /absolute/i);
  assert.throws(() => sanitizeZipPath('C:\\windows\\system32\\cmd.exe'), /absolute/i);
  assert.throws(() => sanitizeZipPath('src/app.py\0.txt'), /null byte/i);
  assert.equal(sanitizeZipPath('src\\app.py'), 'src/app.py');
});

test('extractRepoFilesFromZip filters ignored folders, secrets, non-py/js files and strips common root', () => {
  const zip = new AdmZip();
  zip.addFile('myrepo-main/src/app.py', Buffer.from('def hello():\n    return "hi"\n'));
  zip.addFile('myrepo-main/src/utils.js', Buffer.from('function add(a, b) {\n  return a + b;\n}\n'));
  zip.addFile('myrepo-main/node_modules/pkg/index.js', Buffer.from('module.exports = {};'));
  zip.addFile('myrepo-main/venv/lib/site.py', Buffer.from('x = 1'));
  zip.addFile('myrepo-main/dist/bundle.js', Buffer.from('console.log(1);'));
  zip.addFile('myrepo-main/.env', Buffer.from('API_KEY=secret'));
  zip.addFile('myrepo-main/README.md', Buffer.from('# My Repo'));

  const { files, skipped } = extractRepoFilesFromZip(zip.toBuffer());

  assert.equal(files.length, 2);
  assert.deepEqual(
    files.map((f) => [f.filePath, f.language, f.lineCount]),
    [
      ['src/app.py', 'python', 3],
      ['src/utils.js', 'javascript', 4],
    ]
  );
  assert.ok(skipped.includes('node_modules/pkg/index.js'));
  assert.ok(skipped.includes('venv/lib/site.py'));
  assert.ok(skipped.includes('.env'));
  assert.ok(skipped.includes('README.md'));
});

test('extractRepoFilesFromZip rejects oversized ZIP files', () => {
  const zip = new AdmZip();
  zip.addFile('app.py', Buffer.from('print("ok")\n'));
  const buf = zip.toBuffer();

  assert.throws(
    () => extractRepoFilesFromZip(buf, { maxBytes: 10 }),
    /exceeds size limit/i
  );
});

test('chunkSourceFile extracts Python functions, classes, methods, and window fallbacks', () => {
  const pyCode = [
    'import os',
    'DEFAULT_PORT = 8000',
    '',
    '@staticmethod',
    'def helper(x):',
    '    return x + 1',
    '',
    'class UserService:',
    '    role = "member"',
    '    def get_user(self, user_id):',
    '        return {"id": user_id}',
    '',
    '    def delete_user(self, user_id):',
    '        return True',
  ].join('\n');

  const chunks = chunkSourceFile({
    filePath: 'services/user.py',
    language: 'python',
    content: pyCode,
  });

  const summary = chunks.map((c) => `${c.chunkType}:${c.symbolName}:${c.startLine}-${c.endLine}`);
  assert.deepEqual(summary, [
    'window:null:1-2',
    'function:helper:4-6',
    'class:UserService:8-9',
    'method:UserService.get_user:10-11',
    'method:UserService.delete_user:13-14',
  ]);
  assert.match(chunks[1].content, /^@staticmethod/);
});

test('chunkSourceFile extracts JavaScript functions, arrow functions, classes, methods, and windows', () => {
  const jsCode = [
    'const TIMEOUT = 5000;',
    '',
    'function parseId(raw) {',
    '  return Number(raw);',
    '}',
    '',
    'const formatName = (name) => {',
    '  return name.trim();',
    '};',
    '',
    'class AuthClient {',
    '  constructor(token) {',
    '    this.token = token;',
    '  }',
    '  verify() {',
    '    return Boolean(this.token);',
    '  }',
    '}',
  ].join('\n');

  const chunks = chunkSourceFile({
    filePath: 'src/auth.js',
    language: 'javascript',
    content: jsCode,
  });

  const summary = chunks.map((c) => `${c.chunkType}:${c.symbolName}:${c.startLine}-${c.endLine}`);
  assert.deepEqual(summary, [
    'window:null:1-1',
    'function:parseId:3-5',
    'function:formatName:7-9',
    'class:AuthClient:11-11',
    'method:AuthClient.constructor:12-14',
    'method:AuthClient.verify:15-17',
  ]);
});
