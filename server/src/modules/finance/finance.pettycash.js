'use strict';

/**
 * Petty cash: small site expenses (tea, auto fare, nails, a hired ladder)
 * entered by site staff on the projects they are assigned to. Each entry is a
 * normal project expense flagged `pettyCash`, paid from the petty cash account,
 * so it shows in every finance report. Accounts staff are notified and tick it
 * as checked; until then the person who entered it may correct or delete it.
 */
const { z } = require('zod');
const { Prisma } = require('@prisma/client');
const prisma = require('../../config/prisma');
const AppError = require('../../core/errors/AppError');
const activity = require('../../core/services/activityLog');
const asyncHandler = require('../../core/http/asyncHandler');
const authorize = require('../../core/middleware/authorize');
const validate = require('../../core/middleware/validate');
const { ok, created } = require('../../core/http/response');
const { notifyMany } = require('../../core/services/notify');
const { hasPerm, assertProjectAccess, accessibleProjectIds, usersWithPermission } = require('../../core/services/access');

const id = z.coerce.number().int().positive();
const entrySchema = z.object({
  projectId: id,
  category: z.string().min(1).max(100),
  amount: z.coerce.number().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paidTo: z.string().max(150).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});
const updateSchema = entrySchema.partial().refine((d) => Object.keys(d).length, { message: 'No fields to update' });
const listQuery = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  projectId: id.optional(),
  status: z.enum(['pending', 'checked']).optional(),
});

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const setting = async (key) => (await prisma.setting.findUnique({ where: { group_key: { group: 'finance', key } } }))?.value;

async function config() {
  const [limit, account, accounts, methods, projCats, cats] = await Promise.all([
    setting('petty_cash_limit'), setting('petty_cash_account'), setting('accounts'),
    setting('payment_methods'), setting('project_expense_categories'), setting('expense_categories'),
  ]);
  const accs = (accounts || []).map((a) => (typeof a === 'string' ? { key: a, name: a } : a));
  const acc = accs.find((a) => a.key === account) || accs.find((a) => a.type === 'cash') || accs[0];
  const meths = methods || [];
  return {
    limit: Number(limit ?? 5000) || 0,
    account: acc ? acc.key : 'cash',
    accountName: acc ? acc.name : 'Cash',
    method: meths.includes('Cash') ? 'Cash' : meths[0] || 'Cash',
    categories: (projCats && projCats.length ? projCats : cats) || [],
  };
}

// Checks shared by create and edit.
async function checkEntry(cfg, body, actor) {
  if (body.projectId != null) await assertProjectAccess(actor, body.projectId);
  if (body.category != null && !cfg.categories.includes(body.category)) {
    throw AppError.badRequest(`Unknown category "${body.category}"`);
  }
  if (body.date != null && body.date > todayStr()) throw AppError.badRequest('A site expense cannot be dated in the future');
  // The limit applies to site staff; accounts staff can enter any amount.
  if (body.amount != null && cfg.limit > 0 && body.amount > cfg.limit && !hasPerm(actor, 'finance.create')) {
    throw AppError.badRequest(`Site expenses above ${cfg.limit} need the accounts team. Ask them to enter this one.`);
  }
}

const shape = (e, names, projects) => ({
  id: e.id,
  projectId: e.projectId,
  projectName: projects.get(e.projectId) || null,
  category: e.category,
  amount: e.amount,
  date: e.date,
  paidTo: e.paidTo,
  notes: e.notes,
  account: e.account,
  createdById: e.createdById,
  createdByName: names.get(e.createdById) || e.expenseBy || null,
  reviewedAt: e.reviewedAt,
  reviewedByName: e.reviewedById ? names.get(e.reviewedById) || null : null,
});

async function editable(entryId, actor) {
  const e = await prisma.expense.findUnique({ where: { id: entryId } });
  if (!e || !e.pettyCash) throw AppError.notFound('Site expense not found');
  if (hasPerm(actor, 'finance.update')) return e;
  if (e.createdById !== actor.id) throw AppError.forbidden('You can only change site expenses you entered');
  if (e.reviewedAt) throw AppError.badRequest('Accounts have already checked this entry. Ask them to change it.');
  return e;
}

function registerPettyCash(router) {
  const enter = authorize('finance.petty_cash', 'finance.create');
  const read = authorize('finance.petty_cash', 'finance.read');

  router.get('/petty-cash', read, validate({ query: listQuery }), asyncHandler(async (req, res) => {
    const actor = req.user;
    const where = { pettyCash: true };
    // Site staff see their own entries; accounts see everyone's.
    if (!hasPerm(actor, 'finance.read')) where.createdById = actor.id;
    if (req.query.projectId) where.projectId = req.query.projectId;
    if (req.query.status) where.reviewedAt = req.query.status === 'checked' ? { not: null } : null;
    const month = req.query.month || todayStr().slice(0, 7);
    const [y, m] = month.split('-').map(Number);
    where.date = { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) };

    const [rows, cfg] = await Promise.all([prisma.expense.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'desc' }], take: 500 }), config()]);
    const userIds = [...new Set(rows.flatMap((r) => [r.createdById, r.reviewedById]).filter(Boolean))];
    const projectIds = [...new Set(rows.map((r) => r.projectId).filter(Boolean))];
    const [users, projects] = await Promise.all([
      prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
      prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true } }),
    ]);
    const names = new Map(users.map((u) => [u.id, u.name]));
    const pnames = new Map(projects.map((p) => [p.id, p.name]));
    const total = rows.reduce((s, r) => s.plus(r.amount), new Prisma.Decimal(0));
    const pending = rows.filter((r) => !r.reviewedAt).reduce((s, r) => s.plus(r.amount), new Prisma.Decimal(0));
    return ok(res, {
      month,
      limit: cfg.limit,
      account: cfg.accountName,
      categories: cfg.categories,
      total: total.toFixed(2),
      pendingTotal: pending.toFixed(2),
      items: rows.map((r) => shape(r, names, pnames)),
    });
  }));

  // Projects the person may book a site expense against.
  router.get('/petty-cash/projects', enter, asyncHandler(async (req, res) => {
    const ids = await accessibleProjectIds(req.user);
    const rows = await prisma.project.findMany({
      where: { deletedAt: null, status: { notIn: ['completed', 'cancelled'] }, ...(ids === null ? {} : { id: { in: ids } }) },
      select: { id: true, name: true, referenceNumber: true },
      orderBy: { name: 'asc' },
    });
    return ok(res, rows);
  }));

  router.post('/petty-cash', enter, validate({ body: entrySchema }), asyncHandler(async (req, res) => {
    const actor = req.user;
    const cfg = await config();
    await checkEntry(cfg, req.body, actor);
    const project = await prisma.project.findFirst({ where: { id: req.body.projectId, deletedAt: null }, select: { id: true, name: true } });
    if (!project) throw AppError.badRequest('Project does not exist');
    const amount = new Prisma.Decimal(req.body.amount);
    const row = await prisma.expense.create({
      data: {
        scope: 'PROJECT',
        projectId: project.id,
        category: req.body.category,
        amount,
        amountPaid: amount,
        paymentStatus: 'PAID',
        date: new Date(`${req.body.date}T00:00:00`),
        method: cfg.method,
        account: cfg.account,
        expenseBy: actor.name || null,
        paidTo: req.body.paidTo || null,
        notes: req.body.notes || null,
        createdById: actor.id,
        pettyCash: true,
      },
    });
    activity.record({ userId: actor.id, action: 'expense.petty_cash', entityType: 'expense', entityId: row.id, req });
    // Tell the accounts team, unless they entered it themselves.
    if (!hasPerm(actor, 'finance.update')) {
      const to = (await usersWithPermission('finance.update')).filter((u) => u !== actor.id);
      notifyMany(to, {
        type: 'expense.petty_cash',
        title: 'Site expense to check',
        message: `${actor.name || 'Site staff'} spent ${amount.toFixed(2)} on ${req.body.category} at ${project.name}.`,
        entityType: 'expense',
        entityId: row.id,
      });
    }
    return created(res, row);
  }));

  router.patch('/petty-cash/:id', enter, validate({ params: z.object({ id }), body: updateSchema }), asyncHandler(async (req, res) => {
    const e = await editable(req.params.id, req.user);
    const cfg = await config();
    await checkEntry(cfg, req.body, req.user);
    const data = { ...req.body };
    if (data.date) data.date = new Date(`${data.date}T00:00:00`);
    if (data.amount != null) {
      data.amount = new Prisma.Decimal(data.amount);
      data.amountPaid = data.amount;
    }
    const row = await prisma.expense.update({ where: { id: e.id }, data });
    activity.record({ userId: req.user.id, action: 'expense.updated', entityType: 'expense', entityId: e.id, req });
    return ok(res, row);
  }));

  router.delete('/petty-cash/:id', enter, validate({ params: z.object({ id }) }), asyncHandler(async (req, res) => {
    const e = await editable(req.params.id, req.user);
    await prisma.expense.delete({ where: { id: e.id } });
    activity.record({ userId: req.user.id, action: 'expense.deleted', entityType: 'expense', entityId: e.id, req });
    return ok(res, { success: true });
  }));

  // Accounts tick an entry as checked (or undo it).
  router.post('/petty-cash/:id/check', authorize('finance.update'), validate({ params: z.object({ id }), body: z.object({ checked: z.boolean() }) }), asyncHandler(async (req, res) => {
    const e = await prisma.expense.findUnique({ where: { id: req.params.id } });
    if (!e || !e.pettyCash) throw AppError.notFound('Site expense not found');
    const row = await prisma.expense.update({
      where: { id: e.id },
      data: req.body.checked ? { reviewedAt: new Date(), reviewedById: req.user.id } : { reviewedAt: null, reviewedById: null },
    });
    return ok(res, row);
  }));
}

module.exports = { registerPettyCash };
