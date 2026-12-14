'use strict';

const { registerClientExtras } = require('./clients.extra');

const service = require('./clients.service');
const { created } = require('../../core/http/response');
const controller = require('./clients.controller');
const asyncHandler = require('../../core/http/asyncHandler');
const authenticate = require('../../core/middleware/authenticate');
const authorize = require('../../core/middleware/authorize');
const validate = require('../../core/middleware/validate');
const { createClientSchema, updateClientSchema, listQuery, idParam } = require('./clients.validation');

function registerRoutes(router) {
  router.use(authenticate);
  router.get('/', authorize('clients.read'), validate({ query: listQuery }), asyncHandler(controller.list));
  router.get('/:id', authorize('clients.read'), validate({ params: idParam }), asyncHandler(controller.get));
  registerClientExtras(router);
  router.post('/', authorize('clients.update'), validate({ body: createClientSchema }), asyncHandler(async (req, res) => created(res, await service.create(req.body, req.user, req))));
  router.patch('/:id', authorize('clients.update'), validate({ params: idParam, body: updateClientSchema }), asyncHandler(controller.update));
  router.delete('/:id', authorize('clients.delete'), validate({ params: idParam }), asyncHandler(controller.remove));
}

module.exports = { registerRoutes };
