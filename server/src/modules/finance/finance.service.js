'use strict';

const { Prisma } = require('@prisma/client');
const repo = require('./finance.repository');
const AppError = require('../../core/errors/AppError');
const activity = require('../../core/services/activityLog');
const { notifyMany } = require('../../core/services/notify');
const { getPagination, buildMeta } = require('../../core/utils/pagination');

// Exact decimal arithmetic — never floats for money.
const D = (v) => new Prisma.Decimal(v ?? 0);
const money = (d) => D(d).toFixed(2);

// --- config & validation -------------------------------------------------

async function loadConfig() {
  const [methods, categories, accounts, projCats, compCats] = await Promise.all([
    repo.getSetting('finance', 'payment_methods'),
    repo.getSetting('finance', 'expense_categories'),
    repo.getSetting('finance', 'accounts'),
    repo.getSetting('finance', 'project_expense_categories'),
    repo.getSetting('finance', 'company_expense_categories'),
  ]);
  return {
    methods: methods?.value || [],
    categories: categories?.value || [],
    projectCategories: projCats?.value || [],
    companyCategories: compCats?.value || [],
    accounts: (accounts?.value || []).map((a) => (typeof a === 'string' ? { key: a, name: a } : a)),
  };
}

// Categories valid for a given expense scope (falls back to the legacy list).
function categoriesForScope(config, scope) {
  const scoped = scope === 'PROJECT' ? config.projectCategories : config.companyCategories;
  return scoped && scoped.length ? scoped : config.categories;
}

function assertIn(value, list, label) {
  if (!list.includes(value)) {
    throw AppError.badRequest(`Invalid ${label}: "${value}". Configure it in Settings first.`);
  }
}

async function validateProject(projectId) {
  const project = await repo.findProject(projectId);
  if (!project) throw AppError.badRequest('Project does not exist');
  return project;
}

async function validatePhase(projectId, phaseId) {
  if (phaseId == null) return;
  const phase = await repo.findPhase(phaseId);
  if (!phase || phase.projectId !== projectId) throw AppError.badRequest('Phase does not belong to this project');
}

// Stops a client payment that would take the total received past the contract
// value (usually a typo, an extra zero, or a payment booked on the wrong
// project) unless the user confirms it — e.g. extra work billed separately.
async function checkOverpayment(projectId, amount, { excludeId, confirm } = {}) {
  if (confirm) return;
  const prismaClient = require('../../config/prisma');
  const project = await prismaClient.project.findUnique({ where: { id: projectId }, select: { projectAmount: true } });
  const contract = D(project?.projectAmount);
  if (contract.lte(0)) return;
  const agg = await prismaClient.payment.aggregate({
    where: { projectId, ...(excludeId ? { id: { not: excludeId } } : {}) },
    _sum: { amount: true },
  });
  const received = D(agg._sum.amount);
  const after = received.plus(D(amount));
  if (after.lte(contract)) return;
  throw new AppError(409, `This takes payments received to ${money(after)}, more than the contract value of ${money(contract)}. Check the amount and project, or confirm to save anyway.`, {
    code: 'OVERPAYMENT',
    contract: money(contract),
    received: money(received),
    after: money(after),
    excess: money(after.minus(contract)),
  });
}

// Derives amountPaid from payment status (PAID = full, CREDIT = 0, PARTIAL = given).
function normalizePayment(status, amount, amountPaid) {
  const amt = D(amount);
  if (status === 'CREDIT') return { paymentStatus: 'CREDIT', amountPaid: '0.00' };
  if (status === 'PARTIAL') {
    let paid = D(amountPaid || 0);
    if (paid.gt(amt)) paid = amt;
    return { paymentStatus: 'PARTIAL', amountPaid: paid.toFixed(2) };
  }
  return { paymentStatus: 'PAID', amountPaid: amt.toFixed(2) };
}

function dateWhere(query) {
  if (!query.from && !query.to) return undefined;
  const range = {};
  if (query.from) range.gte = query.from;
  if (query.to) range.lte = query.to;
  return range;
}

// Last-N-months labels (YYYY-MM) and gap-filling for time-series charts.
function monthLabels(count) {
  const labels = [];
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - (count - 1));
  for (let i = 0; i < count; i += 1) {
    labels.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    d.setMonth(d.getMonth() + 1);
  }
  return labels;
}

function alignSeries(labels, rows) {
  const map = new Map(rows.map((r) => [String(r.period), Number(r.total || 0)]));
  return labels.map((l) => Number((map.get(l) || 0).toFixed(2)));
}

// --- service -------------------------------------------------------------

const financeService = {
  // ===== Payments =====
  async listPayments(query) {
    const { page, limit, skip, take } = getPagination(query);
    const where = {};
    if (query.projectId) where.projectId = query.projectId;
    if (query.account) where.account = query.account;
    if (query.method) where.method = query.method;
    const d = dateWhere(query);
    if (d) where.date = d;
    if (query.search) {
      const projectIds = await repo.searchProjectIds(query.search);
      where.OR = [{ notes: { contains: query.search } }, { projectId: { in: projectIds } }];
    }
    const { rows, total } = await repo.listPayments({ where, skip, take });
    return { data: rows, meta: buildMeta(page, limit, total) };
  },

  async createPayment(payload, actor, req) {
    const config = await loadConfig();
    assertIn(payload.method, config.methods, 'payment method');
    assertIn(payload.account, config.accounts.map((a) => a.key), 'account');
    await validateProject(payload.projectId);
    await validatePhase(payload.projectId, payload.phaseId);
    await checkOverpayment(payload.projectId, payload.amount, { confirm: payload.confirmOverpay });

    const payment = await repo.createPayment({
      projectId: payload.projectId,
      phaseId: payload.phaseId ?? null,
      amount: payload.amount,
      date: payload.date,
      method: payload.method,
      account: payload.account,
      notes: payload.notes,
      createdById: actor.id,
    });
    activity.record({ userId: actor.id, action: 'payment.created', entityType: 'payment', entityId: payment.id, req });

    // Notify assigned employees that a payment was received.
    const assignees = await repo.projectAssigneeUserIds(payload.projectId);
    notifyMany(assignees, {
      type: 'payment.received',
      title: 'Payment received',
      message: `A payment of ${money(payload.amount)} was recorded.`,
      entityType: 'project',
      entityId: payload.projectId,
    });
    return payment;
  },

  async updatePayment(id, payload, actor, req) {
    const existing = await repo.findPayment(id);
    if (!existing) throw AppError.notFound('Payment not found');
    const config = await loadConfig();
    if (payload.method) assertIn(payload.method, config.methods, 'payment method');
    if (payload.account) assertIn(payload.account, config.accounts.map((a) => a.key), 'account');
    if (payload.phaseId !== undefined) await validatePhase(existing.projectId, payload.phaseId);
    const { confirmOverpay, ...changes } = payload;
    if (changes.amount != null && D(changes.amount).gt(D(existing.amount))) {
      await checkOverpayment(existing.projectId, changes.amount, { excludeId: id, confirm: confirmOverpay });
    }

    const payment = await repo.updatePayment(id, changes);
    activity.record({ userId: actor.id, action: 'payment.updated', entityType: 'payment', entityId: id, req });
    return payment;
  },

  async deletePayment(id, actor, req) {
    const existing = await repo.findPayment(id);
    if (!existing) throw AppError.notFound('Payment not found');
    await repo.deletePayment(id);
    activity.record({ userId: actor.id, action: 'payment.deleted', entityType: 'payment', entityId: id, req });
    return { success: true };
  },

  // ===== Expenses =====
  async listExpenses(query) {
    const { page, limit, skip, take } = getPagination(query);
    const where = {};
    if (query.scope) where.scope = query.scope;
    if (query.projectId) where.projectId = query.projectId;
    if (query.category) where.category = query.category;
    if (query.account) where.account = query.account;
    if (/^\d{4}-\d{2}$/.test(query.month || '')) {
      const [y, m] = query.month.split('-').map(Number);
      where.date = { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) };
    } else {
      const d = dateWhere(query);
      if (d) where.date = d;
    }
    const { rows, total } = await repo.listExpenses({ where, skip, take });
    return { data: rows, meta: buildMeta(page, limit, total) };
  },

  async createExpense(payload, actor, req) {
    const config = await loadConfig();
    assertIn(payload.category, categoriesForScope(config, payload.scope), 'expense category');
    // Method/account default to the first configured option when omitted.
    const method = payload.method || config.methods[0] || 'Cash';
    const account = payload.account || (config.accounts[0] && config.accounts[0].key) || 'cash';
    assertIn(method, config.methods, 'payment method');
    assertIn(account, config.accounts.map((a) => a.key), 'account');
    if (payload.scope === 'PROJECT') await validateProject(payload.projectId);

    const pay = normalizePayment(payload.paymentStatus, payload.amount, payload.amountPaid);
    const expense = await repo.createExpense({
      scope: payload.scope,
      projectId: payload.scope === 'PROJECT' ? payload.projectId : null,
      vendorId: payload.vendorId ?? null,
      billNumber: payload.billNumber || null,
      dueDate: payload.dueDate || null,
      workforceId: payload.workforceId ?? null,
      workContractId: payload.workContractId ?? null,
      category: payload.category,
      amount: payload.amount,
      date: payload.date,
      method,
      account,
      paymentStatus: pay.paymentStatus,
      amountPaid: pay.amountPaid,
      expenseBy: payload.expenseBy,
      paidTo: payload.paidTo,
      notes: payload.notes,
      createdById: actor.id,
    });
    activity.record({ userId: actor.id, action: 'expense.created', entityType: 'expense', entityId: expense.id, req });
    return expense;
  },

  async updateExpense(id, payload, actor, req) {
    const existing = await repo.findExpense(id);
    if (!existing) throw AppError.notFound('Expense not found');
    const config = await loadConfig();
    if (payload.category) assertIn(payload.category, categoriesForScope(config, existing.scope), 'expense category');
    if (payload.method) assertIn(payload.method, config.methods, 'payment method');
    if (payload.account) assertIn(payload.account, config.accounts.map((a) => a.key), 'account');

    const data = { ...payload };
    // Bills settled through Vendor Payments keep their paid amount in sync with
    // those payments — don't let a manual edit contradict them.
    const prismaClient = require('../../config/prisma');
    const allocated = await prismaClient.vendorPaymentAllocation.aggregate({ where: { expenseId: id, payment: { deletedAt: null } }, _sum: { amount: true } });
    if (D(allocated._sum.amount).gt(0)) {
      if (payload.paymentStatus || payload.amountPaid != null) {
        delete data.paymentStatus;
        delete data.amountPaid;
      }
      if (payload.amount != null) {
        if (D(payload.amount).lt(D(existing.amountPaid))) throw AppError.badRequest('This bill already has payments larger than the new amount');
        const paid = D(existing.amountPaid);
        data.paymentStatus = paid.gte(D(payload.amount)) ? 'PAID' : paid.gt(0) ? 'PARTIAL' : 'CREDIT';
      }
    } else if (payload.paymentStatus || payload.amount != null || payload.amountPaid != null) {
      const pay = normalizePayment(
        payload.paymentStatus || existing.paymentStatus,
        payload.amount != null ? payload.amount : existing.amount,
        payload.amountPaid != null ? payload.amountPaid : existing.amountPaid,
      );
      data.paymentStatus = pay.paymentStatus;
      data.amountPaid = pay.amountPaid;
    }

    const expense = await repo.updateExpense(id, data);
    activity.record({ userId: actor.id, action: 'expense.updated', entityType: 'expense', entityId: id, req });
    return expense;
  },

  async deleteExpense(id, actor, req) {
    const existing = await repo.findExpense(id);
    if (!existing) throw AppError.notFound('Expense not found');
    await repo.deleteExpense(id);
    activity.record({ userId: actor.id, action: 'expense.deleted', entityType: 'expense', entityId: id, req });
    return { success: true };
  },

  // ===== Derived views =====

  // Per-account balances derived from the ledger + configured opening balances.
  async accounts() {
    const config = await loadConfig();
    // Cash basis: money actually paid out of each account — the part of each
    // expense paid at entry, plus vendor payments (by the payment's account).
    // Unpaid (credit) bills don't reduce a balance until they're paid.
    const prisma = require('../../config/prisma');
    const [payAgg, expAgg, allocs, vpays] = await Promise.all([
      repo.paymentsByAccount(),
      prisma.expense.groupBy({ by: ['account'], _sum: { amountPaid: true } }),
      prisma.vendorPaymentAllocation.findMany({ where: { payment: { deletedAt: null } }, select: { amount: true, expense: { select: { account: true } } } }),
      prisma.vendorPayment.groupBy({ by: ['account'], where: { deletedAt: null }, _sum: { amount: true } }),
    ]);
    const inByAccount = new Map(payAgg.map((r) => [r.account, D(r._sum.amount)]));
    const outByAccount = new Map(expAgg.map((r) => [r.account, D(r._sum.amountPaid)]));
    for (const a of allocs) outByAccount.set(a.expense.account, (outByAccount.get(a.expense.account) || D(0)).minus(D(a.amount)));
    for (const v of vpays) outByAccount.set(v.account, (outByAccount.get(v.account) || D(0)).plus(D(v._sum.amount)));

    const byType = {};
    const accounts = config.accounts.map((a) => {
      const received = inByAccount.get(a.key) || D(0);
      const spent = outByAccount.get(a.key) || D(0);
      const balance = D(a.openingBalance).plus(received).minus(spent);
      const type = a.type || 'other';
      byType[type] = D(byType[type]).plus(balance).toFixed(2);
      return {
        key: a.key,
        name: a.name,
        type,
        openingBalance: money(a.openingBalance),
        received: money(received),
        spent: money(spent),
        balance: money(balance),
      };
    });
    return { accounts, byType };
  },

  // All projects with a financial rollup (drives the Project Finance list).
  async projectsFinance() {
    const [projects, payAgg] = await Promise.all([repo.listProjectsBasic(), repo.paymentsByProject()]);
    const received = new Map(payAgg.map((r) => [r.projectId, D(r._sum.amount)]));
    return projects.map((p) => {
      const total = D(p.projectAmount);
      const recv = received.get(p.id) || D(0);
      return {
        id: p.id,
        referenceNumber: p.referenceNumber,
        name: p.name,
        clientName: p.clientName,
        status: p.status,
        totalAmount: money(total),
        receivedAmount: money(recv),
        balanceAmount: money(total.minus(recv)),
      };
    });
  },

  // Full project finance detail.
  async projectSummary(projectId) {
    const project = await repo.findProject(projectId);
    if (!project) throw AppError.notFound('Project not found');

    const [receivedAgg, projectExpAgg, payments, phaseGroups, phases, expenses] = await Promise.all([
      repo.sumPayments({ projectId }),
      repo.sumExpenses({ scope: 'PROJECT', projectId }),
      repo.listPayments({ where: { projectId }, skip: 0, take: 500 }),
      repo.paymentsByPhase(projectId),
      repo.projectPhases(projectId),
      repo.projectExpenses(projectId),
    ]);

    const total = D(project.projectAmount);
    const received = D(receivedAgg._sum.amount);
    const phaseNames = new Map(phases.map((p) => [p.id, p.name]));
    const phaseWise = phaseGroups.map((g) => ({
      phaseId: g.phaseId,
      phaseName: g.phaseId ? phaseNames.get(g.phaseId) || 'Unknown phase' : 'Unassigned',
      received: money(g._sum.amount),
    }));

    return {
      projectId,
      referenceNumber: project.referenceNumber,
      totalAmount: money(total),
      advanceAmount: money(project.advanceAmount),
      receivedAmount: money(received),
      balanceAmount: money(total.minus(received)),
      projectExpenses: money(projectExpAgg._sum.amount),
      phaseWise,
      payments: payments.rows,
      expenses,
    };
  },

  // Analytics payload for the Finance and Expenses analytics popups.
  async analytics() {
    const labels = monthLabels(12);
    const from = new Date(`${labels[0]}-01T00:00:00`);
    const fmt = '%Y-%m';
    const [revRows, expRows, overview, projAgg] = await Promise.all([
      repo.revenueSeries(from, fmt),
      repo.expenseSeries(from, fmt),
      this.overview({}),
      repo.sumProjectAmount(),
    ]);

    const received = D(overview.totalReceived);
    const pendingRaw = D(projAgg._sum.projectAmount).minus(received);
    const pending = pendingRaw.isNegative() ? D(0) : pendingRaw;

    return {
      monthly: {
        labels,
        revenue: alignSeries(labels, revRows),
        expenses: alignSeries(labels, expRows),
      },
      byCategory: overview.expenseByCategory,
      totals: {
        received: overview.totalReceived,
        expenses: overview.totalExpenses,
        profit: overview.profit,
        pending: pending.toFixed(2),
      },
    };
  },

  // Expense totals (project / company / all) for a given month (YYYY-MM).
  async expenseStats(month) {
    let where = {};
    if (/^\d{4}-\d{2}$/.test(month || '')) {
      const [y, m] = month.split('-').map(Number);
      where = { date: { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) } };
    }
    const [proj, comp] = await Promise.all([
      repo.sumExpenses({ ...where, scope: 'PROJECT' }),
      repo.sumExpenses({ ...where, scope: 'COMPANY' }),
    ]);
    const p = D(proj._sum.amount);
    const c = D(comp._sum.amount);
    return { project: money(p), company: money(c), total: money(p.plus(c)) };
  },

  // Company-wide finance overview.
  async overview(query) {
    const d = dateWhere(query);
    const txWhere = d ? { date: d } : {};

    const [received, companyExp, projectExp, byCategory, accounts, projAgg] = await Promise.all([
      repo.sumPayments(txWhere),
      repo.sumExpenses({ ...txWhere, scope: 'COMPANY' }),
      repo.sumExpenses({ ...txWhere, scope: 'PROJECT' }),
      repo.expensesByCategory(txWhere),
      this.accounts(),
      repo.sumProjectAmount(),
    ]);

    const totalReceived = D(received._sum.amount);
    const companyExpenses = D(companyExp._sum.amount);
    const projectExpenses = D(projectExp._sum.amount);
    const totalExpenses = companyExpenses.plus(projectExpenses);

    return {
      totalProjectValue: money(D(projAgg._sum.projectAmount)),
      totalReceived: money(totalReceived),
      companyExpenses: money(companyExpenses),
      projectExpenses: money(projectExpenses),
      totalExpenses: money(totalExpenses),
      profit: money(totalReceived.minus(totalExpenses)),
      expenseByCategory: byCategory
        .map((c) => ({ category: c.category, amount: money(c._sum.amount) }))
        .sort((a, b) => Number(b.amount) - Number(a.amount)),
      accounts: accounts.accounts,
      byType: accounts.byType,
    };
  },
};

module.exports = financeService;
