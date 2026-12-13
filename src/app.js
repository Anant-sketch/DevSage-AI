const path = require('node:path');
const express = require('express');
const multer = require('multer');

const { config } = require('./config/env');
const { checkDbHealth } = require('./db/pool');
const {
  listRepositories,
  getRepositoryById,
  getRepositoryFiles,
  getRepositoryFileContent,
  deleteRepository,
  listInvestigationsByRepository,
  getInvestigationById,
  saveInvestigationFeedback,
} = require('./db/repositoryStore');
const { createProvider } = require('./ai/provider');
const { indexZipRepository } = require('./ingestion/indexService');
const { investigateBug } = require('./generation/investigator');
const { formatInvestigationMarkdown } = require('./generation/reportFormatter');

function createApp({
  dbHealthFn = checkDbHealth,
  listRepositoriesFn = listRepositories,
  getRepositoryByIdFn = getRepositoryById,
  getRepositoryFilesFn = getRepositoryFiles,
  getRepositoryFileContentFn = getRepositoryFileContent,
  deleteRepositoryFn = deleteRepository,
  listInvestigationsByRepositoryFn = listInvestigationsByRepository,
  getInvestigationByIdFn = getInvestigationById,
  saveInvestigationFeedbackFn = saveInvestigationFeedback,
  indexZipFn = indexZipRepository,
  investigateBugFn = investigateBug,
  provider = createProvider(),
  maxUploadBytes = config.upload.maxBytes,
} = {}) {
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(express.static(path.join(__dirname, 'public')));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes },
  });

  app.get('/health', async (req, res) => {
    const db = await dbHealthFn();
    const statusCode = db.ok ? 200 : 503;

    res.status(statusCode).json({
      status: db.ok ? 'ok' : 'degraded',
      db,
    });
  });

  app.get('/', async (req, res) => {
    let repositories = [];
    let dbError = null;
    try {
      repositories = await listRepositoriesFn();
    } catch (error) {
      dbError = error.message;
    }

    res.render('index', {
      repositories,
      dbError,
      maxUploadMb: Math.round(maxUploadBytes / (1024 * 1024)),
    });
  });

  app.get('/api/repositories', async (req, res, next) => {
    try {
      const repositories = await listRepositoriesFn();
      res.json({ repositories });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/repositories', (req, res, next) => {
    upload.single('repoZip')(req, res, async (uploadErr) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            error: `ZIP file exceeds the ${Math.round(maxUploadBytes / (1024 * 1024))} MB upload limit.`,
          });
        }
        return res.status(400).json({ error: uploadErr.message });
      }

      if (!req.file) {
        return res.status(400).json({ error: 'Please select a .zip file to upload.' });
      }

      try {
        const repoName =
          (req.body && typeof req.body.name === 'string' && req.body.name.trim()) ||
          req.file.originalname ||
          'uploaded-repo.zip';

        const result = await indexZipFn({
          name: repoName,
          zipBuffer: req.file.buffer,
          provider,
          maxBytes: maxUploadBytes,
        });

        return res.status(201).json(result);
      } catch (error) {
        const isClientInputError =
          /ZIP|No supported|No indexable|exceeds/i.test(error.message);
        if (isClientInputError) {
          return res.status(400).json({ error: error.message });
        }
        return next(error);
      }
    });
  });

  app.delete('/api/repositories/:id', async (req, res, next) => {
    try {
      const repoId = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(repoId) || repoId <= 0) {
        return res.status(400).json({ error: 'Invalid repository ID.' });
      }
      const deleted = await deleteRepositoryFn(repoId);
      if (!deleted) {
        return res.status(404).json({ error: 'Repository not found.' });
      }
      return res.json({ deleted: true, repositoryId: repoId });
    } catch (error) {
      return next(error);
    }
  });

  // Feature 5: File tree + language stats for a repository.
  app.get('/api/repositories/:id/files', async (req, res, next) => {
    try {
      const repoId = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(repoId) || repoId <= 0) {
        return res.status(400).json({ error: 'Invalid repository ID.' });
      }
      const repository = await getRepositoryByIdFn(repoId);
      if (!repository) {
        return res.status(404).json({ error: 'Repository not found.' });
      }
      const files = await getRepositoryFilesFn(repoId);
      const languages = { python: 0, javascript: 0 };
      for (const f of files) {
        if (f.language === 'python') languages.python += 1;
        if (f.language === 'javascript') languages.javascript += 1;
      }

      return res.json({
        repository,
        files,
        stats: {
          fileCount: repository.fileCount,
          chunkCount: repository.chunkCount,
          languages,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  // Feature 1: Safe file content endpoint for code viewer & clickable citations.
  app.get('/api/repositories/:id/file', async (req, res, next) => {
    try {
      const repoId = Number.parseInt(req.params.id, 10);
      const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
      if (!Number.isInteger(repoId) || repoId <= 0) {
        return res.status(400).json({ error: 'Invalid repository ID.' });
      }
      if (!rawPath.trim()) {
        return res.status(400).json({ error: 'Missing file path query parameter.' });
      }

      const fileRecord = await getRepositoryFileContentFn(repoId, rawPath);
      if (!fileRecord) {
        return res.status(404).json({ error: 'File not found in this repository.' });
      }

      return res.json({
        repositoryId: repoId,
        filePath: fileRecord.filePath,
        language: fileRecord.language,
        lineCount: fileRecord.lineCount,
        content: fileRecord.content,
      });
    } catch (error) {
      if (/Unsafe|empty path|traversal/i.test(error.message)) {
        return res.status(400).json({ error: error.message });
      }
      return next(error);
    }
  });

  // Feature 6: List saved investigations for a repository.
  app.get('/api/repositories/:id/investigations', async (req, res, next) => {
    try {
      const repoId = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(repoId) || repoId <= 0) {
        return res.status(400).json({ error: 'Invalid repository ID.' });
      }
      const investigations = await listInvestigationsByRepositoryFn(repoId);
      return res.json({ investigations });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/api/investigate', async (req, res, next) => {
    try {
      const repositoryId = Number.parseInt(req.body?.repositoryId, 10);
      const queryText = typeof req.body?.queryText === 'string' ? req.body.queryText : '';

      if (!Number.isInteger(repositoryId) || repositoryId <= 0) {
        return res.status(400).json({ error: 'Please select a valid indexed repository.' });
      }
      if (!queryText.trim()) {
        return res.status(400).json({ error: 'Please paste an error message, stack trace, or bug description.' });
      }

      const result = await investigateBugFn({
        repositoryId,
        queryText,
        provider,
      });

      return res.json(result);
    } catch (error) {
      if (/not found/i.test(error.message)) {
        return res.status(404).json({ error: error.message });
      }
      return next(error);
    }
  });

  // Feature 4: SSE progress & token streaming for bug investigation.
  app.post('/api/investigate/stream', async (req, res) => {
    const repositoryId = Number.parseInt(req.body?.repositoryId, 10);
    const queryText = typeof req.body?.queryText === 'string' ? req.body.queryText : '';

    if (!Number.isInteger(repositoryId) || repositoryId <= 0) {
      return res.status(400).json({ error: 'Please select a valid indexed repository.' });
    }
    if (!queryText.trim()) {
      return res.status(400).json({ error: 'Please paste an error message, stack trace, or bug description.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event, data) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await investigateBugFn({
        repositoryId,
        queryText,
        provider,
        onStage: (stage, message) => sendEvent('stage', { stage, message }),
        onToken: (delta) => sendEvent('token', { delta }),
      });

      sendEvent('result', result);
    } catch (error) {
      sendEvent('error', { error: error.message || 'Investigation failed.' });
    } finally {
      res.end();
    }
  });

  // Feature 6: Load a saved investigation without calling the LLM again.
  app.get('/api/investigations/:id', async (req, res, next) => {
    try {
      const invId = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(invId) || invId <= 0) {
        return res.status(400).json({ error: 'Invalid investigation ID.' });
      }
      const record = await getInvestigationByIdFn(invId);
      if (!record) {
        return res.status(404).json({ error: 'Investigation not found.' });
      }
      return res.json(record);
    } catch (error) {
      return next(error);
    }
  });

  // Feature 7: Save thumbs up/down feedback on an investigation.
  app.post('/api/investigations/:id/feedback', async (req, res, next) => {
    try {
      const invId = Number.parseInt(req.params.id, 10);
      const rating = req.body?.rating;
      const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim().slice(0, 1000) : '';

      if (!Number.isInteger(invId) || invId <= 0) {
        return res.status(400).json({ error: 'Invalid investigation ID.' });
      }
      if (rating !== 'up' && rating !== 'down') {
        return res.status(400).json({ error: 'Rating must be "up" or "down".' });
      }

      const existing = await getInvestigationByIdFn(invId);
      if (!existing) {
        return res.status(404).json({ error: 'Investigation not found.' });
      }

      const saved = await saveInvestigationFeedbackFn({ investigationId: invId, rating, comment });
      return res.json(saved);
    } catch (error) {
      return next(error);
    }
  });

  // Feature 7: Export an investigation as a Markdown report.
  app.get('/api/investigations/:id/export', async (req, res, next) => {
    try {
      const invId = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(invId) || invId <= 0) {
        return res.status(400).json({ error: 'Invalid investigation ID.' });
      }
      const record = await getInvestigationByIdFn(invId);
      if (!record) {
        return res.status(404).json({ error: 'Investigation not found.' });
      }

      const markdown = formatInvestigationMarkdown(record);
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="devsage-investigation-${invId}.md"`);
      return res.send(markdown);
    } catch (error) {
      return next(error);
    }
  });

  app.use((err, req, res, _next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ error: err.message || 'Internal server error.' });
  });

  return app;
}

module.exports = {
  createApp,
};
