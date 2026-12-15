'use strict';

const prisma = require('../../config/prisma');

const vendorsRepository = {
  async list({ where, skip, take }) {
    const [rows, total] = await Promise.all([
      prisma.vendor.findMany({ where, skip, take, orderBy: { name: 'asc' } }),
      prisma.vendor.count({ where }),
    ]);
    return { rows, total };
  },
  findById(id) {
    return prisma.vendor.findFirst({ where: { id, deletedAt: null } });
  },
  create(data) {
    return prisma.vendor.create({ data });
  },
  update(id, data) {
    return prisma.vendor.update({ where: { id }, data });
  },
  softDelete(id) {
    return prisma.vendor.update({ where: { id }, data: { deletedAt: new Date() } });
  },

};

module.exports = vendorsRepository;
