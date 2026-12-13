const { config } = require('./config/env');
const { createApp } = require('./app');
const { pool } = require('./db/pool');

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`DevSage AI listening on http://localhost:${config.port}`);
});

async function shutdown() {
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
