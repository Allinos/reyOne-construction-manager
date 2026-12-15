'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');

const env = require('./config/env');
const { mountModules } = require('./core/modules/registry');
const { ok } = require('./core/http/response');
const notFound = require('./core/middleware/notFound');
const errorHandler = require('./core/middleware/errorHandler');
const AppError = require('./core/errors/AppError');
const { mobileEnabled } = require('./core/services/push');

/**
 * Builds the Express app. Async because modules are mounted dynamically from
 * the database (enabled modules only).
 */
async function createApp() {
  const app = express();

  // One-port development (npm run dev at the project root) serves the React
  // app through Vite inside this server; Vite's hot-reload script is inline.
  const webDev = process.env.WEB_DEV === '1';
  // Security headers. The app is often opened over plain HTTP (http://IP:4000
  // on a VPS), so it must not tell browsers to switch to HTTPS: helmet's
  // default `upgrade-insecure-requests` makes the browser fetch the CSS and
  // JS from https://IP:4000, which fails and leaves an unstyled page. Set
  // HTTPS_ONLY=true once the site is served over HTTPS (e.g. behind Nginx with
  // a certificate) to turn those protections back on.
  const httpsOnly = process.env.HTTPS_ONLY === 'true';
  app.use(helmet({
    contentSecurityPolicy: webDev ? false : { directives: { upgradeInsecureRequests: httpsOnly ? [] : null } },
    strictTransportSecurity: httpsOnly,
    // These two only work on HTTPS pages; on HTTP browsers ignore them with a console warning.
    crossOriginOpenerPolicy: httpsOnly,
    originAgentCluster: httpsOnly,
  }));
  app.use(cors({ origin: env.clientOrigin, credentials: true, allowedHeaders: ['Content-Type', 'Authorization', 'X-Client'] }));
  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  if (!env.isProd) app.use(morgan('dev'));
  app.set('trust proxy', 1);

  // Health check (always available, unversioned + versioned).
  const health = (_req, res) => ok(res, { status: 'ok', uptime: process.uptime() });
  app.get('/health', health);
  app.get(`${env.apiPrefix}/health`, health);

  // Public instance info — lets the mobile app confirm a connection code/QR
  // points at a real reyOne instance (and whether the app is activated) before
  // the user signs in. Exposes nothing beyond name/logo.
  app.get(`${env.apiPrefix}/public/instance`, async (_req, res, next) => {
    try {
      const prisma = require('./config/prisma');
      const company = await prisma.company.findFirst({ select: { name: true, logoUrl: true } });
      ok(res, { app: 'reyone', name: company?.name || 'reyOne', logoUrl: company?.logoUrl || null, mobileEnabled: await mobileEnabled() });
    } catch (err) {
      next(err);
    }
  });

  // Shared documents (WhatsApp / email links): read-only HTML, token in the URL.
  app.get(`${env.apiPrefix}/public/documents/:token`, async (req, res, next) => {
    try {
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(req.params.token)) return res.status(404).send('Not found');
      const html = await require('./modules/documents/documents.service').renderShared(req.params.token);
      if (!html) return res.status(404).send('This link is no longer available.');
      // The document carries its own inline styles; allow them and images (logo/signature).
      res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src * data:; script-src 'unsafe-inline'");
      res.set('Cache-Control', 'no-store');
      return res.type('html').send(html);
    } catch (err) {
      return next(err);
    }
  });

  // Google Drive sign-in returns here (opened in the admin's browser).
  app.get(`${env.apiPrefix}/public/drive/callback`, async (req, res) => {
    const back = (q) => res.redirect(`/settings/backup?${new URLSearchParams(q)}`);
    if (req.query.error) return back({ drive: 'error', message: String(req.query.error) });
    try {
      await require('./core/services/googleDrive').finishAuth(String(req.query.code || ''), String(req.query.state || ''));
      return back({ drive: 'connected' });
    } catch (err) {
      return back({ drive: 'error', message: err.message });
    }
  });
  require('./core/services/googleDrive').startScheduler();

  // The Flutter app identifies itself with "X-Client: mobile". It only works
  // for companies where the Mobile App module is enabled.
  app.use(env.apiPrefix, async (req, _res, next) => {
    if (String(req.get('x-client') || '').toLowerCase() !== 'mobile') return next();
    try {
      if (await mobileEnabled()) return next();
      return next(AppError.forbidden('The mobile app is not activated for this company. Ask your administrator to enable it in Settings → Modules.'));
    } catch (err) {
      return next(err);
    }
  });

  // Mount enabled modules under the API prefix.
  await mountModules(app, env.apiPrefix);

  // Website and API on one port.
  // - Development: Vite middleware (attached in index.js once the HTTP
  //   server exists, so hot reload shares this port).
  // - Production: the built app in server/public (`npm run build` at the root).
  app.use((req, res, next) => (app.locals.webDev ? app.locals.webDev(req, res, next) : next()));
  const publicDir = path.join(__dirname, '..', 'public');
  if (!webDev && fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
    // SPA fallback: non-API GET requests return index.html when present.
    app.get('*', (req, res, next) => {
      if (req.path.startsWith(env.apiPrefix) || req.path === '/health') return next();
      const indexFile = path.join(publicDir, 'index.html');
      if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
      return next();
    });
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
