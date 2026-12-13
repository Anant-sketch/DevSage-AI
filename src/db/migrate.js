const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { config } = require('../config/env');

const SCHEMA_PATH = path.resolve(__dirname, 'schema.sql');

function parseSqlStatements(sqlText) {
  // Strip single-line SQL comments, then split on semicolons.
  const withoutComments = sqlText
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  return withoutComments
    .split(';')
    .map((stmt) => stmt.trim())
    .filter(Boolean);
}

async function ensureFilesContentColumn(connection, dbName) {
  const [rows] = await connection.query(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'files' AND COLUMN_NAME = 'content'`,
    [dbName]
  );
  if (rows[0].cnt === 0) {
    await connection.query('ALTER TABLE files ADD COLUMN content MEDIUMTEXT NULL AFTER line_count');
  }
}

async function runMigrations(dbConfig = config.db) {
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  const statements = parseSqlStatements(schemaSql);

  const connection = await mysql.createConnection({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    allowPublicKeyRetrieval: Boolean(dbConfig.allowPublicKeyRetrieval),
  });

  try {
    await connection.query(
      'CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
      [dbConfig.database]
    );
    await connection.changeUser({ database: dbConfig.database });

    for (const statement of statements) {
      await connection.query(statement);
    }

    // Upgrade existing installations where `files` was created before `content` existed.
    await ensureFilesContentColumn(connection, dbConfig.database);

    return { database: dbConfig.database, statementsExecuted: statements.length };
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  runMigrations()
    .then((result) => {
      console.log(
        `Migration complete for database "${result.database}" (${result.statementsExecuted} statements).`
      );
    })
    .catch((error) => {
      console.error('Migration failed:', error.message);
      process.exitCode = 1;
    });
}

module.exports = {
  parseSqlStatements,
  runMigrations,
};
