'use strict';

const controller = require('./settings.controller');
const asyncHandler = require('../../core/http/asyncHandler');
const authenticate = require('../../core/middleware/authenticate');
const authorize = require('../../core/middleware/authorize');
const validate = require('../../core/middleware/validate');
const {
  updateCompanySchema,
  upsertSettingSchema,
  groupKeyParams,
  groupParam,
  createFieldDefSchema,
  updateFieldDefSchema,
  idParam,
  entityTypeQuery,
} = require('./settings.validation');

const READ = authorize('settings.read');
const WRITE = authorize('settings.update');

function registerRoutes(router) {
  router.use(authenticate);

  // --- Security: active sessions and "sign out everyone" ---
  router.get('/security/sessions', WRITE, asyncHandler(async (req, res) => {
    const prisma = require('../../config/prisma');
    const rows = await prisma.refreshToken.groupBy({ by: ['userId'], where: { revokedAt: null, expiresAt: { gt: new Date() } }, _count: { _all: true }, _max: { createdAt: true } });
    const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, name: true, email: true, lastLoginAt: true, role: { select: { name: true } } } });
    const um = new Map(users.map((u) => [u.id, u]));
    res.json({ success: true, data: rows.map((r) => ({ userId: r.userId, name: um.get(r.userId)?.name, email: um.get(r.userId)?.email, role: um.get(r.userId)?.role?.name, sessions: r._count._all, lastLoginAt: um.get(r.userId)?.lastLoginAt })).sort((a, b) => b.sessions - a.sessions) });
  }));
  router.post('/security/sign-out-all', WRITE, asyncHandler(async (req, res) => {
    const prisma = require('../../config/prisma');
    const activity = require('../../core/services/activityLog');
    // Everyone except the admin doing it must sign in again.
    const r = await prisma.refreshToken.updateMany({ where: { revokedAt: null, userId: { not: req.user.id } }, data: { revokedAt: new Date() } });
    activity.record({ userId: req.user.id, action: 'security.sign_out_all', entityType: 'setting', entityId: 'security', req });
    res.json({ success: true, data: { revoked: r.count } });
  }));

  // --- Google Drive backup (credentials live in `integrations`, never in settings) ---
  const gdrive = require('../../core/services/googleDrive');
  const { z } = require('zod');
  const CALLBACK = '/api/v1/public/drive/callback';
  router.get('/drive', WRITE, asyncHandler(async (req, res) => res.json({ success: true, data: await gdrive.status() })));
  router.put('/drive/config', WRITE, validate({ body: z.object({
    clientId: z.string().trim().max(200).optional(),
    clientSecret: z.string().trim().max(200).optional(), // empty = keep the saved one
    auto: z.boolean().optional(),
    hour: z.coerce.number().int().min(0).max(23).optional(),
    keep: z.coerce.number().int().min(3).max(365).optional(),
    syncFiles: z.boolean().optional(),
    syncDocuments: z.boolean().optional(),
  }) }), asyncHandler(async (req, res) => {
    const { clientSecret, ...rest } = req.body;
    await gdrive.save({ ...rest, ...(clientSecret ? { clientSecret } : {}) });
    res.json({ success: true, data: await gdrive.status() });
  }));
  router.post('/drive/connect', WRITE, validate({ body: z.object({ redirectUri: z.string().url().max(300) }) }), asyncHandler(async (req, res) => {
    const s = await gdrive.state();
    if (!s.clientId || !s.clientSecret) return res.status(400).json({ success: false, error: { message: 'Save the Google Client ID and Client Secret first' } });
    if (!req.body.redirectUri.endsWith(CALLBACK)) return res.status(400).json({ success: false, error: { message: 'Invalid redirect address' } });
    res.json({ success: true, data: { url: gdrive.authUrl({ clientId: s.clientId, redirectUri: req.body.redirectUri, userId: req.user.id }) } });
  }));
  router.post('/drive/run', WRITE, asyncHandler(async (req, res) => {
    const r = await gdrive.runNow('manual');
    res.json({ success: true, data: { result: r, status: await gdrive.status() } });
  }));
  router.post('/drive/disconnect', WRITE, asyncHandler(async (req, res) => {
    await gdrive.disconnect();
    res.json({ success: true, data: await gdrive.status() });
  }));

  // Database backup download (declared before "/:group").
  router.get('/backup', WRITE, asyncHandler(controller.backup));

  // Company (declared before "/:group" so it isn't treated as a group).
  router.get('/company', READ, asyncHandler(controller.getCompany));
  router.put('/company', WRITE, validate({ body: updateCompanySchema }), asyncHandler(controller.updateCompany));

  // Field definitions (form customizer)
  // Any signed-in user may read field definitions — project pages need them
  // to show custom fields; editing still requires settings.update.
  router.get('/field-definitions', validate({ query: entityTypeQuery }), asyncHandler(controller.listFieldDefs));
  router.post('/field-definitions', WRITE, validate({ body: createFieldDefSchema }), asyncHandler(controller.createFieldDef));
  router.patch(
    '/field-definitions/:id',
    WRITE,
    validate({ params: idParam, body: updateFieldDefSchema }),
    asyncHandler(controller.updateFieldDef),
  );
  router.delete('/field-definitions/:id', WRITE, validate({ params: idParam }), asyncHandler(controller.deleteFieldDef));

  // Generic key/value settings
  router.get('/', READ, asyncHandler(controller.list));
  router.get('/:group', READ, validate({ params: groupParam }), asyncHandler(controller.getGroup));
  router.put(
    '/:group/:key',
    WRITE,
    validate({ params: groupKeyParams, body: upsertSettingSchema }),
    asyncHandler(controller.upsert),
  );
}

module.exports = { registerRoutes };
