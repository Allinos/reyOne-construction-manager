'use strict';

const { z } = require('zod');

const service = require('./documents.service');
const { ok } = require('../../core/http/response');
const controller = require('./documents.controller');
const asyncHandler = require('../../core/http/asyncHandler');
const authenticate = require('../../core/middleware/authenticate');
const authorize = require('../../core/middleware/authorize');
const validate = require('../../core/middleware/validate');
const {
  createDocumentSchema,
  updateDocumentSchema,
  previewSchema,
  listQuery,
  idParam,
  keyParam,
} = require('./documents.validation');

function registerRoutes(router) {
  router.use(authenticate);

  // Template library (static paths before "/:id").
  router.get('/designs', authorize('documents.read'), asyncHandler(controller.designs));
  router.get('/templates', authorize('documents.read'), asyncHandler(controller.catalog));
  // Next document number for a template, e.g. INV/2026-27/004 (per financial year).
  router.get('/next-number', authorize('documents.create'), validate({ query: z.object({ templateKey: z.string().min(1).max(60) }) }), asyncHandler(async (req, res) => ok(res, await service.nextNumber(req.query.templateKey))));
  router.get('/templates/:key', authorize('documents.read'), validate({ params: keyParam }), asyncHandler(controller.template));

  // Live preview of arbitrary data (create flow / gallery).
  router.post('/preview', authorize('documents.read'), validate({ body: previewSchema }), asyncHandler(controller.preview));

  // Saved documents.
  router.get('/', authorize('documents.read'), validate({ query: listQuery }), asyncHandler(controller.list));
  router.post('/', authorize('documents.create'), validate({ body: createDocumentSchema }), asyncHandler(controller.create));
  router.get('/:id', authorize('documents.read'), validate({ params: idParam }), asyncHandler(controller.get));
  router.post('/:id/share', authorize('documents.read'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await service.share(req.params.id, req.user, req))));
  router.delete('/:id/share', authorize('documents.update', 'documents.create'), validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await service.unshare(req.params.id, req.user, req))));
  router.get('/:id/render', authorize('documents.read'), validate({ params: idParam }), asyncHandler(controller.render));
  router.patch('/:id', authorize('documents.update'), validate({ params: idParam, body: updateDocumentSchema }), asyncHandler(controller.update));
  router.delete('/:id', authorize('documents.delete'), validate({ params: idParam }), asyncHandler(controller.remove));
}

module.exports = { registerRoutes };
