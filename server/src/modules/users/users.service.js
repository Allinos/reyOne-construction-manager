'use strict';

const prisma = require('../../config/prisma');
const { assertPasswordPolicy } = require('../../core/services/policy');
const { usersRepository: repo } = require('./users.repository');
const AppError = require('../../core/errors/AppError');
const activity = require('../../core/services/activityLog');
const { hashPassword } = require('../../core/utils/password');
const { getPagination, buildMeta } = require('../../core/utils/pagination');
const handover = require('./users.handover');

// Before someone leaves, their open work is handed to a colleague
// (`handoverToId`) or knowingly left where it is (`handoverToId: null`).
// Without either choice the request stops with a list of what is still open.
async function settleHandover(userId, handoverToId, actor) {
  if (handoverToId === undefined) {
    const open = await handover.openWork(userId);
    if (open.total) {
      throw new AppError(409, `This person still has open work: ${handover.describe(open)}. Hand it over to someone first.`, { code: 'HANDOVER', ...open });
    }
    return null;
  }
  if (handoverToId === null) return null;
  return handover.transfer(userId, handoverToId, actor);
}

async function assertRoleExists(roleId) {
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) throw AppError.badRequest('Selected role does not exist');
  return role;
}

// The salary entered in User Management is the employee's monthly salary in
// Payroll — keep the payroll profile in step so both screens agree.
async function syncSalaryProfile(userId, payload) {
  if (payload.salary === undefined) return;
  const ref = { personType: 'USER', personId: userId };
  if (payload.salary === null) {
    await prisma.salaryProfile.updateMany({ where: ref, data: { active: false } });
    return;
  }
  await prisma.salaryProfile.upsert({
    where: { personType_personId: ref },
    update: { rate: payload.salary, payType: 'monthly', active: true },
    create: { ...ref, rate: payload.salary, payType: 'monthly' },
  });
}

const usersService = {
  async list(query) {
    const { page, limit, skip, take } = getPagination(query);
    const where = { deletedAt: null };
    if (query.status) where.status = query.status;
    if (query.roleId) where.roleId = query.roleId;
    if (query.staffType) where.staffType = query.staffType;
    if (query.search) {
      where.OR = [
        { name: { contains: query.search } },
        { email: { contains: query.search } },
        { phone: { contains: query.search } },
      ];
    }
    const { rows, total } = await repo.findMany({ where, skip, take });
    return { data: rows, meta: buildMeta(page, limit, total) };
  },

  async get(id) {
    const user = await repo.findById(id);
    if (!user) throw AppError.notFound('User not found');
    return user;
  },

  async create(payload, actor, req) {
    await assertRoleExists(payload.roleId);
    await assertPasswordPolicy(payload.password);
    const { password, ...rest } = payload;
    const user = await repo.create({
      ...rest,
      passwordHash: await hashPassword(password),
    });
    await syncSalaryProfile(user.id, payload);
    activity.record({ userId: actor.id, action: 'user.created', entityType: 'user', entityId: user.id, req });
    return user;
  },

  async update(id, payload, actor, req) {
    const existing = await repo.findRawById(id);
    if (!existing) throw AppError.notFound('User not found');
    if (payload.roleId) await assertRoleExists(payload.roleId);

    // Don't let someone lock themselves out by deactivating their own account.
    if (id === actor.id && payload.status && payload.status !== 'ACTIVE') {
      throw AppError.badRequest('You cannot deactivate your own account');
    }

    const { handoverToId, ...changes } = payload;
    const leaving = changes.status && changes.status !== 'ACTIVE' && existing.status === 'ACTIVE';
    const handedOver = leaving ? await settleHandover(id, handoverToId, actor) : null;
    if (!Object.keys(changes).length) throw AppError.badRequest('No fields to update');

    const user = await repo.update(id, changes);
    await syncSalaryProfile(id, changes);
    // Turning mobile access off (or deactivating) signs the user out everywhere.
    if (payload.mobileAccess === false || (payload.status && payload.status !== 'ACTIVE')) {
      await prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    activity.record({ userId: actor.id, action: 'user.updated', entityType: 'user', entityId: id, req });
    if (handedOver?.total) activity.record({ userId: actor.id, action: 'user.handover', entityType: 'user', entityId: id, req });
    return handedOver ? { ...user, handedOver } : user;
  },

  // What is still assigned to this person (shown before deactivating).
  async openWork(id) {
    const existing = await repo.findRawById(id);
    if (!existing) throw AppError.notFound('User not found');
    return handover.openWork(id);
  },

  async remove(id, actor, req, handoverToId) {
    const existing = await repo.findRawById(id);
    if (!existing) throw AppError.notFound('User not found');
    if (id === actor.id) throw AppError.badRequest('You cannot delete your own account');
    await settleHandover(id, handoverToId, actor);

    await repo.softDelete(id);
    activity.record({ userId: actor.id, action: 'user.deleted', entityType: 'user', entityId: id, req });
    return { success: true };
  },

  async resetPassword(id, newPassword, actor, req) {
    await assertPasswordPolicy(newPassword);
    const existing = await repo.findRawById(id);
    if (!existing) throw AppError.notFound('User not found');
    await repo.updatePassword(id, await hashPassword(newPassword));
    // Invalidate the target user's existing sessions.
    await prisma.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    activity.record({ userId: actor.id, action: 'user.password_reset', entityType: 'user', entityId: id, req });
    return { success: true };
  },
};

module.exports = usersService;
