const { pool } = require('./pool');
const { buildFulltextQuery } = require('../retrieval/stackTraceParser');
const { sanitizeZipPath } = require('../ingestion/zipIngestor');

function parseJsonColumn(value, fallback = null) {
  if (value !== null && value !== undefined && typeof value === 'object') {
    return value;
  }
  if (typeof value === 'string' && value.length > 0) {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function mapChunkRow(row) {
  const parsedEmbedding = parseJsonColumn(row.embedding, null);
  return {
    id: row.id,
    repositoryId: row.repository_id,
    fileId: row.file_id,
    filePath: row.file_path,
    language: row.language,
    symbolName: row.symbol_name,
    chunkType: row.chunk_type,
    startLine: row.start_line,
    endLine: row.end_line,
    content: row.content,
    embedding: Array.isArray(parsedEmbedding) ? parsedEmbedding : null,
  };
}

async function saveIndexedRepository({ name, files, chunks }, dbPool = pool) {
  const connection = await dbPool.getConnection();
  try {
    await connection.beginTransaction();

    const [repoResult] = await connection.query(
      'INSERT INTO repositories (name, file_count, chunk_count) VALUES (?, ?, ?)',
      [name, files.length, chunks.length]
    );
    const repositoryId = repoResult.insertId;

    const fileIdByPath = new Map();
    for (const file of files) {
      const [fileResult] = await connection.query(
        'INSERT INTO files (repository_id, file_path, language, line_count, content) VALUES (?, ?, ?, ?, ?)',
        [repositoryId, file.filePath, file.language, file.lineCount, file.content || null]
      );
      fileIdByPath.set(file.filePath, fileResult.insertId);
    }

    for (const chunk of chunks) {
      const fileId = fileIdByPath.get(chunk.filePath);
      const embeddingJson = Array.isArray(chunk.embedding) ? JSON.stringify(chunk.embedding) : null;
      await connection.query(
        `INSERT INTO chunks
          (repository_id, file_id, file_path, language, symbol_name, chunk_type, start_line, end_line, content, embedding)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          repositoryId,
          fileId,
          chunk.filePath,
          chunk.language,
          chunk.symbolName,
          chunk.chunkType,
          chunk.startLine,
          chunk.endLine,
          chunk.content,
          embeddingJson,
        ]
      );
    }

    await connection.commit();
    return {
      repositoryId,
      name,
      fileCount: files.length,
      chunkCount: chunks.length,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function listRepositories(dbPool = pool) {
  const [rows] = await dbPool.query(
    'SELECT id, name, file_count AS fileCount, chunk_count AS chunkCount, created_at AS createdAt FROM repositories ORDER BY id DESC'
  );
  return rows;
}

async function getRepositoryById(repositoryId, dbPool = pool) {
  const [rows] = await dbPool.query(
    'SELECT id, name, file_count AS fileCount, chunk_count AS chunkCount, created_at AS createdAt FROM repositories WHERE id = ?',
    [repositoryId]
  );
  return rows[0] || null;
}

async function getRepositoryFiles(repositoryId, dbPool = pool) {
  const [rows] = await dbPool.query(
    `SELECT f.id, f.file_path AS filePath, f.language, f.line_count AS lineCount,
            COUNT(c.id) AS chunkCount
     FROM files f
     LEFT JOIN chunks c ON c.file_id = f.id
     WHERE f.repository_id = ?
     GROUP BY f.id, f.file_path, f.language, f.line_count
     ORDER BY f.file_path ASC`,
    [repositoryId]
  );
  return rows.map((r) => ({ ...r, chunkCount: Number(r.chunkCount) || 0 }));
}

async function getRepositoryFileContent(repositoryId, rawFilePath, dbPool = pool) {
  const filePath = sanitizeZipPath(rawFilePath);

  const [rows] = await dbPool.query(
    `SELECT id, repository_id AS repositoryId, file_path AS filePath, language, line_count AS lineCount, content
     FROM files
     WHERE repository_id = ? AND file_path = ?`,
    [repositoryId, filePath]
  );

  if (rows.length === 0) {
    return null;
  }

  const fileRow = rows[0];
  if (typeof fileRow.content === 'string') {
    return fileRow;
  }

  // Fallback for repositories indexed before `files.content` was added: reconstruct lines from chunks.
  const [chunkRows] = await dbPool.query(
    'SELECT start_line, end_line, content FROM chunks WHERE file_id = ? ORDER BY start_line ASC',
    [fileRow.id]
  );

  const lines = new Array(fileRow.lineCount).fill('');
  for (const chunk of chunkRows) {
    const chunkLines = String(chunk.content || '').split('\n');
    for (let i = 0; i < chunkLines.length; i += 1) {
      const lineIdx = chunk.start_line - 1 + i;
      if (lineIdx >= 0 && lineIdx < lines.length) {
        lines[lineIdx] = chunkLines[i];
      }
    }
  }

  return {
    ...fileRow,
    content: lines.join('\n'),
  };
}

async function getChunksByRepository(repositoryId, dbPool = pool) {
  const [rows] = await dbPool.query(
    `SELECT id, repository_id, file_id, file_path, language, symbol_name, chunk_type, start_line, end_line, content, embedding
     FROM chunks
     WHERE repository_id = ?`,
    [repositoryId]
  );
  return rows.map(mapChunkRow);
}

async function searchChunksFulltext(repositoryId, queryText, limit = 20, dbPool = pool) {
  const ftQuery = buildFulltextQuery(queryText);
  if (!ftQuery) {
    return [];
  }

  const [rows] = await dbPool.query(
    `SELECT id, repository_id, file_id, file_path, language, symbol_name, chunk_type, start_line, end_line, content, embedding,
            MATCH(symbol_name, content) AGAINST(? IN NATURAL LANGUAGE MODE) AS keywordScore
     FROM chunks
     WHERE repository_id = ?
       AND MATCH(symbol_name, content) AGAINST(? IN NATURAL LANGUAGE MODE)
     ORDER BY keywordScore DESC
     LIMIT ?`,
    [ftQuery, repositoryId, ftQuery, limit]
  );

  return rows.map((row) => ({
    chunk: mapChunkRow(row),
    score: Number(row.keywordScore) || 0,
  }));
}

async function deleteRepository(repositoryId, dbPool = pool) {
  const [result] = await dbPool.query('DELETE FROM repositories WHERE id = ?', [repositoryId]);
  return result.affectedRows > 0;
}

async function saveInvestigation(
  { repositoryId, queryText, answer, retrievedChunks, verification },
  dbPool = pool
) {
  const [result] = await dbPool.query(
    `INSERT INTO investigations
      (repository_id, query_text, supported, confidence, answer_json, retrieved_chunks_json, verification_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      repositoryId,
      queryText,
      answer.supported ? 1 : 0,
      answer.confidence || 'low',
      JSON.stringify(answer),
      JSON.stringify(retrievedChunks || []),
      JSON.stringify(verification || {}),
    ]
  );
  return result.insertId;
}

async function listInvestigationsByRepository(repositoryId, limit = 30, dbPool = pool) {
  const [rows] = await dbPool.query(
    `SELECT i.id, i.repository_id AS repositoryId, i.query_text AS queryText,
            i.supported, i.confidence, i.created_at AS createdAt,
            f.rating AS feedbackRating
     FROM investigations i
     LEFT JOIN investigation_feedback f ON f.investigation_id = i.id
     WHERE i.repository_id = ?
     ORDER BY i.id DESC
     LIMIT ?`,
    [repositoryId, limit]
  );
  return rows.map((r) => ({ ...r, supported: Boolean(r.supported) }));
}

async function getInvestigationById(investigationId, dbPool = pool) {
  const [rows] = await dbPool.query(
    `SELECT i.id, i.repository_id AS repositoryId, i.query_text AS queryText,
            i.supported, i.confidence, i.answer_json AS answerJson,
            i.retrieved_chunks_json AS retrievedChunksJson, i.verification_json AS verificationJson,
            i.created_at AS createdAt,
            r.name AS repositoryName, r.file_count AS fileCount, r.chunk_count AS chunkCount,
            f.rating AS feedbackRating, f.comment AS feedbackComment
     FROM investigations i
     JOIN repositories r ON r.id = i.repository_id
     LEFT JOIN investigation_feedback f ON f.investigation_id = i.id
     WHERE i.id = ?`,
    [investigationId]
  );

  if (rows.length === 0) return null;
  const row = rows[0];

  return {
    investigationId: row.id,
    repository: {
      id: row.repositoryId,
      name: row.repositoryName,
      fileCount: row.fileCount,
      chunkCount: row.chunkCount,
    },
    queryText: row.queryText,
    answer: parseJsonColumn(row.answerJson, {}),
    retrievedChunks: parseJsonColumn(row.retrievedChunksJson, []),
    verification: parseJsonColumn(row.verificationJson, {}),
    feedback: row.feedbackRating
      ? { rating: row.feedbackRating, comment: row.feedbackComment || '' }
      : null,
    createdAt: row.createdAt,
  };
}

async function saveInvestigationFeedback({ investigationId, rating, comment = '' }, dbPool = pool) {
  await dbPool.query(
    `INSERT INTO investigation_feedback (investigation_id, rating, comment)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE rating = VALUES(rating), comment = VALUES(comment)`,
    [investigationId, rating, comment || null]
  );
  return { investigationId, rating, comment: comment || '' };
}

module.exports = {
  saveIndexedRepository,
  listRepositories,
  getRepositoryById,
  getRepositoryFiles,
  getRepositoryFileContent,
  getChunksByRepository,
  searchChunksFulltext,
  deleteRepository,
  saveInvestigation,
  listInvestigationsByRepository,
  getInvestigationById,
  saveInvestigationFeedback,
};
