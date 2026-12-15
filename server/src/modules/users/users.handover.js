'use strict';

/**
 * Hand-over: when someone leaves (deactivated, suspended or deleted), their
 * open work must not silently stay assigned to an account nobody watches.
 * `openWork` counts what is still assigned to them; `transfer` moves it to a
 * colleague. Finished work keeps the original name for the record.
 */
const prisma = require('../../config/prisma');
const AppError = require('../../core/errors/AppError');
const { notify } = require('../../core/services/notify');

const DONE_PROJECT = ['completed', 'cancelled'];
const DONE_QUERY = ['resolved', 'closed'];
const DONE_ISSUE = ['resolved', 'verified'];
// Only inspections not yet carried out move; finished ones keep their inspector.
const OPEN_INSPECTION = ['pending', 'assigned', 'in_progress', 'open'];

const idsOf = (v) => (Array.isArray(v) ? v.map(Number) : []);

async function openQueries(userId) {
  const rows = await prisma.query.findMany({
    where: { deletedAt: null, status: { notIn: DONE_QUERY } },
    select: { id: true, assigneeIds: true },
  });
  return rows.filter((q) => idsOf(q.assigneeIds).includes(userId));
}

function openWhere(userId) {
  const liveProject = { deletedAt: null, status: { notIn: DONE_PROJECT } };
  return {
    tasks: { userId, task: { status: { not: 'completed' }, phase: { project: liveProject } } },
    stages: { userId, phase: { status: { not: 'completed' }, project: liveProject } },
    projects: { userId, project: liveProject },
    issues: { assignedToId: userId, status: { notIn: DONE_ISSUE } },
    inspections: { inspectorId: userId, status: { in: OPEN_INSPECTION } },
  };
}

async function openWork(userId) {
  const w = openWhere(userId);
  const [tasks, stages, projects, issues, inspections, queries] = await Promise.all([
    prisma.taskAssignee.count({ where: w.tasks }),
    prisma.phaseAssignee.count({ where: w.stages }),
    prisma.projectAssignee.count({ where: w.projects }),
    prisma.inspectionIssue.count({ where: w.issues }),
    prisma.inspection.count({ where: w.inspections }),
    openQueries(userId).then((r) => r.length),
  ]);
  const total = tasks + stages + projects + issues + inspections + queries;
  return { tasks, stages, projects, issues, inspections, queries, total };
}

async function transfer(fromId, toId, actor) {
  if (fromId === toId) throw AppError.badRequest('Choose a different person to hand the work over to');
  const to = await prisma.user.findFirst({ where: { id: toId, deletedAt: null, status: 'ACTIVE' }, select: { id: true, name: true } });
  if (!to) throw AppError.badRequest('The person taking over must be an active user');
  const w = openWhere(fromId);

  const [tasks, stages, projects, queries] = await Promise.all([
    prisma.taskAssignee.findMany({ where: w.tasks, select: { taskId: true } }),
    prisma.phaseAssignee.findMany({ where: w.stages, select: { phaseId: true } }),
    prisma.projectAssignee.findMany({ where: w.projects, select: { projectId: true } }),
    openQueries(fromId),
  ]);
  const taskIds = tasks.map((t) => t.taskId);
  const phaseIds = stages.map((s) => s.phaseId);
  const projectIds = projects.map((p) => p.projectId);

  const [, , , issues, inspections] = await prisma.$transaction([
    prisma.taskAssignee.createMany({ data: taskIds.map((taskId) => ({ taskId, userId: toId })), skipDuplicates: true }),
    prisma.phaseAssignee.createMany({ data: phaseIds.map((phaseId) => ({ phaseId, userId: toId })), skipDuplicates: true }),
    prisma.projectAssignee.createMany({ data: projectIds.map((projectId) => ({ projectId, userId: toId })), skipDuplicates: true }),
    prisma.inspectionIssue.updateMany({ where: w.issues, data: { assignedToId: toId } }),
    prisma.inspection.updateMany({ where: w.inspections, data: { inspectorId: toId } }),
    prisma.taskAssignee.deleteMany({ where: { userId: fromId, taskId: { in: taskIds } } }),
    prisma.phaseAssignee.deleteMany({ where: { userId: fromId, phaseId: { in: phaseIds } } }),
    prisma.projectAssignee.deleteMany({ where: { userId: fromId, projectId: { in: projectIds } } }),
    ...queries.map((q) => prisma.query.update({
      where: { id: q.id },
      data: { assigneeIds: [...new Set(idsOf(q.assigneeIds).map((u) => (u === fromId ? toId : u)))] },
    })),
  ]);

  const moved = { tasks: taskIds.length, stages: phaseIds.length, projects: projectIds.length, issues: issues.count, inspections: inspections.count, queries: queries.length };
  const total = Object.values(moved).reduce((a, b) => a + b, 0);
  if (total && toId !== actor.id) {
    const from = await prisma.user.findUnique({ where: { id: fromId }, select: { name: true } });
    notify({
      userId: toId,
      type: 'user.handover',
      title: 'Work handed over to you',
      message: `${actor.name || 'An administrator'} moved ${from?.name || 'a colleague'}'s open work to you: ${describe(moved)}.`,
      entityType: 'user',
      entityId: fromId,
    });
  }
  return { ...moved, total, toName: to.name };
}

function describe(c) {
  const parts = [
    [c.tasks, 'task'], [c.stages, 'stage'], [c.projects, 'project'],
    [c.queries, 'query', 'queries'], [c.issues, 'inspection issue'], [c.inspections, 'inspection'],
  ].filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many || `${one}s`}`);
  return parts.join(', ');
}

module.exports = { openWork, transfer, describe };
