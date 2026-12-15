'use strict';

const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const createApp = require('./app');
const env = require('./config/env');
const prisma = require('./config/prisma');
const { startReminders } = require('./core/services/reminders');

// Development: run the React app through Vite on this same port, with hot
// reload over this server's own HTTP connection.
async function attachWebDev(app, server) {
  const clientDir = path.join(__dirname, '..', '..', 'client');
  // Vite's ES module entry (its CommonJS build is deprecated).
  const pkgFile = require.resolve('vite/package.json', { paths: [clientDir] });
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  const entry = pkg.exports?.['.']?.import?.default || pkg.exports?.['.']?.import || 'dist/node/index.js';
  const { createServer } = await import(pathToFileURL(path.join(path.dirname(pkgFile), entry)).href);
  const vite = await createServer({
    root: clientDir,
    configFile: path.join(clientDir, 'vite.config.js'),
    appType: 'spa',
    server: { middlewareMode: true, hmr: { server } },
  });
  app.locals.webDev = vite.middlewares;
}

async function start() {
  const app = await createApp();

  const server = app.listen(env.port, () => {
    const hasWeb = process.env.WEB_DEV === '1' || fs.existsSync(path.join(__dirname, '..', 'public', 'index.html'));
    // eslint-disable-next-line no-console
    console.log(hasWeb
      ? `reyOne web app + API on http://localhost:${env.port} (API at ${env.apiPrefix})`
      : `reyOne API listening on http://localhost:${env.port}${env.apiPrefix} — run "npm run build" in the project root to serve the web app here too`);
    // Background reminders (overdue installments, issues, stale requests).
    startReminders();
  });

  const shutdown = async (signal) => {
    // eslint-disable-next-line no-console
    console.log(`\n${signal} received, shutting down...`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  if (process.env.WEB_DEV === '1') await attachWebDev(app, server);

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Failed to start server:', err);
  process.exit(1);
});
