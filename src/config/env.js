const path = require('node:path');
const dotenv = require('dotenv');

// Load environment variables from .env in the project root if present.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function toInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function toBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return String(value).toLowerCase() === 'true';
}

function loadConfig(env = process.env) {
  const dbHost = env.DB_HOST || '127.0.0.1';
  const isLoopback = dbHost === '127.0.0.1' || dbHost === 'localhost' || dbHost === '::1';

  return {
    port: toInt(env.PORT, 3000),
    db: {
      host: dbHost,
      port: toInt(env.DB_PORT, 3306),
      user: env.DB_USER || 'root',
      password: env.DB_PASSWORD || '',
      database: env.DB_NAME || 'devsage_ai',
      allowPublicKeyRetrieval: toBool(env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL, isLoopback),
    },
    ai: {
      baseUrl: (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      apiKey: env.AI_API_KEY || '',
      embeddingModel: env.EMBEDDING_MODEL || 'text-embedding-3-small',
      llmModel: env.LLM_MODEL || 'gpt-4o-mini',
    },
    upload: {
      maxBytes: toInt(env.MAX_UPLOAD_MB, 10) * 1024 * 1024,
    },
    retrieval: {
      topK: toInt(env.TOP_K_CHUNKS, 8),
    },
  };
}

module.exports = {
  loadConfig,
  config: loadConfig(),
};
