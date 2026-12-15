'use strict';

const service = require('./projects.service');
const { ok, created } = require('../../core/http/response');

const projectsController = {
  async list(req, res) {
    const { data, meta } = await service.list(req.query, req.user);
    return ok(res, data, meta);
  },
  async assignEmployees(req, res) {
    return ok(res, await service.assignEmployees(req.params.id, req.body.userIds, req.user, req));
  },
  async get(req, res) {
    return ok(res, await service.get(req.params.id, req.user));
  },
  async clients(req, res) {
    return ok(res, await service.listClients());
  },
  async lastReference(req, res) {
    return ok(res, await service.lastReference());
  },
  async myTasks(req, res) {
    return ok(res, await service.myTasks(req.user, req.query));
  },
  async analytics(req, res) {
    return ok(res, await service.analytics());
  },
  async create(req, res) {
    return created(res, await service.create(req.body, req.user, req));
  },
  async update(req, res) {
    return ok(res, await service.update(req.params.id, req.body, req.user, req));
  },
  async remove(req, res) {
    return ok(res, await service.remove(req.params.id, req.user, req));
  },

  // Phases
  async addPhase(req, res) {
    return created(res, await service.addPhase(req.params.id, req.body, req.user, req));
  },
  async updatePhase(req, res) {
    return ok(res, await service.updatePhase(req.params.id, req.params.phaseId, req.body, req.user, req));
  },
  async removePhase(req, res) {
    return ok(res, await service.removePhase(req.params.id, req.params.phaseId, req.user, req));
  },

  // Tasks
  async addTask(req, res) {
    return created(res, await service.addTask(req.params.id, req.params.phaseId, req.body, req.user, req));
  },
  async updateTask(req, res) {
    return ok(res, await service.updateTask(req.params.id, req.params.phaseId, req.params.taskId, req.body, req.user, req));
  },
  async removeTask(req, res) {
    return ok(res, await service.removeTask(req.params.id, req.params.phaseId, req.params.taskId, req.user, req));
  },

  // Approvals / requests
  async listApprovals(req, res) {
    return ok(res, await service.listApprovals(req.params.id, req.user));
  },
  async createApproval(req, res) {
    return created(res, await service.createApproval(req.params.id, req.body, req.user, req));
  },
  async decideApproval(req, res) {
    return ok(res, await service.decideApproval(req.params.id, req.params.approvalId, req.body, req.user, req));
  },
};

module.exports = projectsController;
