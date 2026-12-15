'use strict';

const { z } = require('zod');

const statusEnum = z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']);
const staffTypeEnum = z.enum(['EMPLOYEE', 'APP_USER']);

const createUserSchema = z.object({
  name: z.string().min(1).max(150),
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  phone: z.string().max(30).optional(),
  designation: z.string().max(100).optional(),
  salary: z.coerce.number().nonnegative().optional(),
  staffType: staffTypeEnum.optional(),
  joiningDate: z.coerce.date().nullable().optional(),
  mobileAccess: z.boolean().optional(),
  roleId: z.coerce.number().int().positive(),
  status: statusEnum.optional(),
});

const updateUserSchema = z
  .object({
    name: z.string().min(1).max(150).optional(),
    email: z.string().email().optional(),
    phone: z.string().max(30).nullable().optional(),
    designation: z.string().max(100).nullable().optional(),
    salary: z.coerce.number().nonnegative().nullable().optional(),
    staffType: staffTypeEnum.optional(),
    joiningDate: z.coerce.date().nullable().optional(),
    mobileAccess: z.boolean().optional(),
    roleId: z.coerce.number().int().positive().optional(),
    status: statusEnum.optional(),
    // When deactivating: who takes over their open work (null = leave it).
    handoverToId: z.coerce.number().int().positive().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'No fields to update' });

const resetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

const listUsersQuery = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().optional(),
  search: z.string().trim().optional(),
  roleId: z.coerce.number().int().positive().optional(),
  status: statusEnum.optional(),
  staffType: staffTypeEnum.optional(),
});

const idParam = z.object({ id: z.coerce.number().int().positive() });

// Deleting someone: `handoverTo` is a user id, or "none" to leave the work.
const removeUserQuery = z.object({
  handoverTo: z.union([z.literal('none'), z.coerce.number().int().positive()]).optional(),
});

module.exports = {
  removeUserQuery,
  createUserSchema,
  updateUserSchema,
  resetPasswordSchema,
  listUsersQuery,
  idParam,
};
