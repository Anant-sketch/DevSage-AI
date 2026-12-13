const mysql = require('mysql2/promise');
const { config } = require('../config/env');

function createPool(dbConfig = config.db) {
  return mysql.createPool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database,
    allowPublicKeyRetrieval: Boolean(dbConfig.allowPublicKeyRetrieval),
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  });
}

const pool = createPool();

async function checkDbHealth(dbPool = pool) {
  try {
    await dbPool.query('SELECT 1');
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

module.exports = {
  createPool,
  pool,
  checkDbHealth,
};
