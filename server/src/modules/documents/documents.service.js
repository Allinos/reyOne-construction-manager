'use strict';

const { catalog: designCatalog } = require('../../core/constants/documentDesign');

const prisma = require('../../config/prisma');

const repo = require('./documents.repository');
const AppError = require('../../core/errors/AppError');
const activity = require('../../core/services/activityLog');
const { getPagination, buildMeta } = require('../../core/utils/pagination');
const { CATEGORIES, listTemplates, getTemplate, renderDocument } = require('../../core/constants/documentTemplates');

// Template metadata exposed to the client for the create form (fields only —
// bodies stay server-side and are merged at render time).
function templateDetail(tpl) {
  return {
    key: tpl.key,
    name: tpl.name,
    category: tpl.category,
    description: tpl.description,
    fields: tpl.fields,
    signatures: tpl.signatures || ['Authorized Signatory'],
    hideTotals: !!tpl.hideTotals,
    billing: !!tpl.billing,
  };
}

async function brandingContext() {
  const [company, branding] = await Promise.all([repo.company(), repo.branding()]);
  return { company: company || {}, branding: branding || {} };
}

// Short prefix for a template's numbers: from its "… No." label (Invoice No. →
// INV) or, for generic labels, the template name's initials (Work Order → WO).
const PREFIX = { invoice: 'INV', quotation: 'QTN', proforma_invoice: 'PI', receipt: 'RCPT', credit_note: 'CN', purchase_order: 'PO', work_order: 'WO', delivery_challan: 'DC', goods_received_note: 'GRN', daily_progress_report: 'DPR', ra_bill: 'RA' };
function prefixFor(tpl) {
  if (PREFIX[tpl.key]) return PREFIX[tpl.key];
  const words = tpl.name.replace(/\([^)]*\)/g, ' ').split(/[^A-Za-z]+/).filter((w) => w && !/^(of|and|the|for|to)$/i.test(w));
  return words.map((w) => w[0].toUpperCase()).join('').slice(0, 4) || 'DOC';
}
// Indian financial year (April–March), e.g. 2026-27.
function financialYear(d = new Date()) {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

const documentsService = {
  // Next free number for this template in the current financial year.
  async nextNumber(templateKey) {
    const tpl = getTemplate(templateKey);
    if (!tpl) throw AppError.notFound('Template not found');
    const base = `${prefixFor(tpl)}/${financialYear()}/`;
    const rows = await prisma.generatedDocument.findMany({ where: { reference: { startsWith: base } }, select: { reference: true } });
    const max = rows.reduce((m, r) => Math.max(m, Number(String(r.reference).slice(base.length)) || 0), 0);
    return { reference: `${base}${String(max + 1).padStart(3, '0')}` };
  },

  catalog() {
    return { categories: CATEGORIES, templates: listTemplates() };
  },

  template(key) {
    const tpl = getTemplate(key);
    if (!tpl) throw AppError.notFound('Template not found');
    return templateDetail(tpl);
  },

  async list(query) {
    const { page, limit, skip, take } = getPagination(query);
    const where = { deletedAt: null };
    if (query.templateKey) where.templateKey = query.templateKey;
    if (query.category) where.category = query.category;
    if (query.projectId) where.projectId = Number(query.projectId);
    if (query.clientId) where.clientId = Number(query.clientId);
    if (query.vendorId) where.vendorId = Number(query.vendorId);
    if (query.search) {
      where.OR = [
        { title: { contains: query.search } },
        { reference: { contains: query.search } },
      ];
    }
    const { rows, total } = await repo.list({ where, skip, take });
    // Attach linked project / client names for display.
    const pIds = [...new Set(rows.map((r) => r.projectId).filter(Boolean))];
    const cIds = [...new Set(rows.map((r) => r.clientId).filter(Boolean))];
    const vIds = [...new Set(rows.map((r) => r.vendorId).filter(Boolean))];
    const vendors = vIds.length ? await prisma.vendor.findMany({ where: { id: { in: vIds } }, select: { id: true, name: true } }) : [];
    const vm = new Map(vendors.map((v) => [v.id, v.name]));
    const [projects, clients] = await Promise.all([
      pIds.length ? prisma.project.findMany({ where: { id: { in: pIds } }, select: { id: true, name: true, clientName: true } }) : [],
      cIds.length ? prisma.client.findMany({ where: { id: { in: cIds } }, select: { id: true, name: true } }) : [],
    ]);
    const pm = new Map(projects.map((p) => [p.id, p]));
    const cm = new Map(clients.map((c) => [c.id, c.name]));
    const data = rows.map((r) => ({
      ...r,
      projectName: pm.get(r.projectId)?.name || null,
      clientName: cm.get(r.clientId) || pm.get(r.projectId)?.clientName || null,
      vendorName: vm.get(r.vendorId) || null,
    }));
    return { data, meta: buildMeta(page, limit, total) };
  },

  async get(id) {
    const doc = await repo.findById(id);
    if (!doc) throw AppError.notFound('Document not found');
    return doc;
  },

  async create(payload, actor, req) {
    const tpl = getTemplate(payload.templateKey);
    if (!tpl) throw AppError.badRequest('Unknown template');
    const doc = await repo.create({
      templateKey: tpl.key,
      title: payload.title || tpl.name,
      category: tpl.category,
      projectId: payload.projectId ?? null,
      clientId: payload.clientId ?? null,
      vendorId: payload.vendorId ?? null,
      reference: payload.reference ?? (payload.data && payload.data.reference) ?? null,
      data: payload.data ?? {},
      status: payload.status || 'final',
      createdById: actor.id,
    });
    activity.record({ userId: actor.id, action: 'document.created', entityType: 'document', entityId: doc.id, req });
    return doc;
  },

  async update(id, payload, actor, req) {
    const existing = await repo.findById(id);
    if (!existing) throw AppError.notFound('Document not found');
    const data = {};
    if (payload.title !== undefined) data.title = payload.title;
    if (payload.data !== undefined) data.data = payload.data;
    if (payload.reference !== undefined) data.reference = payload.reference;
    if (payload.status !== undefined) data.status = payload.status;
    if (payload.projectId !== undefined) data.projectId = payload.projectId;
    if (payload.clientId !== undefined) data.clientId = payload.clientId;
    if (payload.vendorId !== undefined) data.vendorId = payload.vendorId;
    const doc = await repo.update(id, data);
    activity.record({ userId: actor.id, action: 'document.updated', entityType: 'document', entityId: id, req });
    return doc;
  },

  async remove(id, actor, req) {
    const existing = await repo.findById(id);
    if (!existing) throw AppError.notFound('Document not found');
    await repo.softDelete(id);
    activity.record({ userId: actor.id, action: 'document.deleted', entityType: 'document', entityId: id, req });
    return { success: true };
  },

  // Render a saved document to print-ready HTML.
  async render(id) {
    const doc = await repo.findById(id);
    if (!doc) throw AppError.notFound('Document not found');
    const tpl = getTemplate(doc.templateKey);
    if (!tpl) throw AppError.badRequest('Template no longer available');
    const { company, branding } = await brandingContext();
    return { html: renderDocument(tpl, doc.data || {}, company, branding) };
  },

  // Render arbitrary (unsaved) data — used for live preview in the create flow
  // and the template gallery.
  async preview(templateKey, data, design) {
    const tpl = getTemplate(templateKey);
    if (!tpl) throw AppError.notFound('Template not found');
    const { company, branding } = await brandingContext();
    return { html: renderDocument(tpl, data || {}, company, design ? { ...branding, ...design } : branding) };
  },

  // Public read-only link (for WhatsApp / email). Same token on repeat calls.
  async share(id, actor, req) {
    const doc = await repo.findById(id);
    if (!doc) throw AppError.notFound('Document not found');
    let token = doc.shareToken;
    if (!token) {
      token = require('crypto').randomBytes(18).toString('base64url');
      await prisma.generatedDocument.update({ where: { id }, data: { shareToken: token } });
      activity.record({ userId: actor.id, action: 'document.shared', entityType: 'document', entityId: id, req });
    }
    const [client, vendor] = await Promise.all([
      doc.clientId ? prisma.client.findUnique({ where: { id: doc.clientId }, select: { name: true, phone: true } }).catch(() => null) : null,
      doc.vendorId ? prisma.vendor.findUnique({ where: { id: doc.vendorId }, select: { name: true, phone: true } }).catch(() => null) : null,
    ]);
    const to = client || vendor || null;
    return { token, path: `/api/v1/public/documents/${token}`, recipient: to ? { name: to.name, phone: to.phone || null } : null };
  },

  async unshare(id, actor, req) {
    await prisma.generatedDocument.update({ where: { id }, data: { shareToken: null } });
    activity.record({ userId: actor.id, action: 'document.unshared', entityType: 'document', entityId: id, req });
    return { success: true };
  },

  // Rendered HTML for a public link (no login), with a small print bar.
  async renderShared(token) {
    const doc = await prisma.generatedDocument.findFirst({ where: { shareToken: token, deletedAt: null } });
    if (!doc) return null;
    const tpl = getTemplate(doc.templateKey);
    if (!tpl) return null;
    const { company, branding } = await brandingContext();
    const html = renderDocument(tpl, doc.data || {}, company, branding);
    const bar = '<div class="sharebar" style="position:sticky;top:0;z-index:5;display:flex;justify-content:flex-end;gap:8px;padding:8px 12px;background:#ffffffee;border-bottom:1px solid #eee;font:13px system-ui"><button onclick="window.print()" style="padding:6px 12px;border:1px solid #ccc;border-radius:8px;background:#fff;cursor:pointer">Print / Save as PDF</button></div><style>@media print{.sharebar{display:none!important}}</style>';
    return html.replace('<body', '<body data-shared="1"').replace(/(<body[^>]*>)/, `$1${bar}`).replace('<head>', '<head><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">');
  },

  // Layouts, colour presets and fonts for Settings → Document design.
  designs() {
    return designCatalog();
  },
};

module.exports = documentsService;
