'use strict';

const controller = require('./projects.controller');
const asyncHandler = require('../../core/http/asyncHandler');
const authenticate = require('../../core/middleware/authenticate');
const authorize = require('../../core/middleware/authorize');
const validate = require('../../core/middleware/validate');
const {
  createProjectSchema,
  updateProjectSchema,
  listProjectsQuery,
  addPhaseSchema,
  updatePhaseSchema,
  addTaskSchema,
  updateTaskSchema,
  assignEmployeesSchema,
  createApprovalSchema,
  decideApprovalSchema,
  approvalParams,
  idParam,
  phaseParams,
  taskParams,
  myTasksQuery,
} = require('./projects.validation');

function registerRoutes(router) {
  router.use(authenticate);

  // Projects
  router.get('/', authorize('projects.read'), validate({ query: listProjectsQuery }), asyncHandler(controller.list));
  // Static sub-routes declared before "/:id" so they aren't captured by it.
  router.get('/clients', authorize('projects.read'), asyncHandler(controller.clients));
  router.get('/last-reference', authorize('projects.read'), asyncHandler(controller.lastReference));
  router.get('/my-tasks', authorize('projects.read'), validate({ query: myTasksQuery }), asyncHandler(controller.myTasks));
  router.get('/analytics', authorize('projects.read'), asyncHandler(controller.analytics));
  router.get('/:id', authorize('projects.read'), validate({ params: idParam }), asyncHandler(controller.get));
  router.post('/', authorize('projects.create'), validate({ body: createProjectSchema }), asyncHandler(controller.create));
  router.patch(
    '/:id',
    authorize('projects.update'),
    validate({ params: idParam, body: updateProjectSchema }),
    asyncHandler(controller.update),
  );
  router.delete('/:id', authorize('projects.delete'), validate({ params: idParam }), asyncHandler(controller.remove));

  // Employee assignment
  router.post(
    '/:id/assignees',
    authorize('projects.update'),
    validate({ params: idParam, body: assignEmployeesSchema }),
    asyncHandler(controller.assignEmployees),
  );

  // Phases
  router.post(
    '/:id/phases',
    authorize('projects.update'),
    validate({ params: idParam, body: addPhaseSchema }),
    asyncHandler(controller.addPhase),
  );
  router.patch(
    '/:id/phases/:phaseId',
    authorize('projects.update'),
    validate({ params: phaseParams, body: updatePhaseSchema }),
    asyncHandler(controller.updatePhase),
  );
  router.delete(
    '/:id/phases/:phaseId',
    authorize('projects.update'),
    validate({ params: phaseParams }),
    asyncHandler(controller.removePhase),
  );

  // Tasks
  router.post(
    '/:id/phases/:phaseId/tasks',
    authorize('projects.update'),
    validate({ params: phaseParams, body: addTaskSchema }),
    asyncHandler(controller.addTask),
  );
  // Task assignees may tick their own task; the service limits them to status.
  router.patch(
    '/:id/phases/:phaseId/tasks/:taskId',
    authorize('projects.read'),
    validate({ params: taskParams, body: updateTaskSchema }),
    asyncHandler(controller.updateTask),
  );
  router.delete(
    '/:id/phases/:phaseId/tasks/:taskId',
    authorize('projects.update'),
    validate({ params: taskParams }),
    asyncHandler(controller.removeTask),
  );

  // Approvals / requests
  router.get(
    '/:id/approvals',
    authorize('projects.read'),
    validate({ params: idParam }),
    asyncHandler(controller.listApprovals),
  );
  // Any project member can raise a request (gated by read access).
  router.post(
    '/:id/approvals',
    authorize('projects.read'),
    validate({ params: idParam, body: createApprovalSchema }),
    asyncHandler(controller.createApproval),
  );
  // Only approvers can decide.
  router.patch(
    '/:id/approvals/:approvalId',
    authorize('projects.approve'),
    validate({ params: approvalParams, body: decideApprovalSchema }),
    asyncHandler(controller.decideApproval),
  );
}

module.exports = { registerRoutes };
