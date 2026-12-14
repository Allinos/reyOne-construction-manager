// What each list exports to Excel and accepts on import.
import api from './api';

// Every page of a paginated list endpoint.
export async function fetchAll(url, params = {}) {
  const out = [];
  for (let page = 1; page < 200; page += 1) {
    const r = await api.get(url, { params: { ...params, page, limit: 100 } });
    const rows = r.data.data || [];
    out.push(...rows);
    const meta = r.data.meta;
    if (!meta || page >= (meta.totalPages || 1) || !rows.length) break;
  }
  return out;
}

const projectNameMap = async () => new Map((await fetchAll('/projects')).map((p) => [p.id, p.name]));

export const DATASETS = {
  clients: {
    title: 'Clients',
    file: 'clients',
    columns: [
      { key: 'name', label: 'Client name', required: true, example: 'Sharma Residency', width: 28 },
      { key: 'contactPerson', label: 'Contact person', example: 'Anil Sharma', width: 20 },
      { key: 'phone', label: 'Phone', example: '9876543210', width: 16 },
      { key: 'email', label: 'Email', type: 'email', example: 'anil@example.com', width: 26 },
      { key: 'gstNumber', label: 'GSTIN', aliases: ['GST', 'GST number'], example: '', width: 18 },
      { key: 'address', label: 'Address', example: 'Boring Road, Patna', width: 36 },
    ],
    load: () => fetchAll('/clients'),
    create: (v) => api.post('/clients', v),
    perm: 'clients.update',
  },
  vendors: {
    title: 'Vendors',
    file: 'vendors',
    columns: [
      { key: 'name', label: 'Vendor name', required: true, example: 'BuildMart Traders', width: 28 },
      { key: 'category', label: 'Category', example: 'Cement & steel', width: 18 },
      { key: 'contactPerson', label: 'Contact person', example: 'Ravi', width: 18 },
      { key: 'phone', label: 'Phone', example: '9876500000', width: 16 },
      { key: 'email', label: 'Email', type: 'email', width: 24 },
      { key: 'gstNumber', label: 'GSTIN', aliases: ['GST', 'GST number'], width: 18 },
      { key: 'creditDays', label: 'Credit days', type: 'number', example: '30' },
      { key: 'address', label: 'Address', width: 32 },
      { key: 'notes', label: 'Notes', width: 30 },
    ],
    load: () => fetchAll('/vendors'),
    create: (v) => api.post('/vendors', v),
    perm: 'vendors.create',
  },
  workforce: {
    title: 'Workforce',
    file: 'workforce',
    columns: [
      { key: 'name', label: 'Name', required: true, example: 'Ramesh Kumar', width: 22 },
      { key: 'category', label: 'Category / trade', aliases: ['Category', 'Trade'], required: true, example: 'Mason', width: 18 },
      { key: 'workerType', label: 'Type', options: ['Labour', 'Labour contractor', 'Subcontractor'], optionMap: { labour: 'LABOUR', labourcontractor: 'CONTRACTOR', contractor: 'CONTRACTOR', subcontractor: 'SUBCONTRACTOR' }, example: 'Labour', value: (r) => ({ LABOUR: 'Labour', CONTRACTOR: 'Labour contractor', SUBCONTRACTOR: 'Subcontractor' }[r.workerType] || 'Labour') },
      { key: 'phone', label: 'Phone', example: '9876543210', width: 16 },
      { key: 'firmName', label: 'Firm / team name', width: 22 },
      { key: 'trackAttendance', label: 'Take attendance', options: ['Yes', 'No'], optionMap: { yes: true, no: false, y: true, n: false }, example: 'Yes', value: (r) => (r.trackAttendance === false ? 'No' : 'Yes') },
      { key: 'joiningDate', label: 'Joining date', type: 'date' },
      { key: 'siteName', label: 'Current site', hint: 'Shown on export only', exportOnly: true, width: 24 },
      { key: 'address', label: 'Address', width: 30 },
      { key: 'notes', label: 'Notes', width: 30 },
    ],
    load: () => fetchAll('/workforce'),
    create: (v) => api.post('/workforce', v),
    perm: 'workforce.create',
  },
  materials: {
    title: 'Materials',
    file: 'materials',
    columns: [
      { key: 'name', label: 'Material', required: true, example: 'OPC Cement 53 grade', width: 28 },
      { key: 'unit', label: 'Unit', example: 'bags' },
      { key: 'category', label: 'Category', example: 'Cement', width: 16 },
      { key: 'reorderLevel', label: 'Reorder level', type: 'number', example: '50' },
      { key: 'openingStock', label: 'Opening stock (store)', type: 'number', example: '120', hint: 'Added to the store stock on import', value: (r) => r.inStore },
      { key: 'atSites', label: 'At sites', type: 'number', exportOnly: true },
      { key: 'notes', label: 'Notes', width: 30 },
    ],
    load: () => api.get('/materials/items').then((r) => r.data.data || []),
    create: async ({ openingStock, ...v }) => {
      const r = await api.post('/materials/items', v);
      const id = r.data.data?.id;
      if (id && Number(openingStock) > 0) await api.post('/materials/adjust', { materialId: id, quantity: Number(openingStock), notes: 'Opening stock (Excel import)' });
      return r;
    },
    perm: 'materials.manage',
  },
  expenses: {
    title: 'Expenses',
    file: 'expenses',
    columns: [
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'projectName', label: 'Project', width: 26 },
      { key: 'category', label: 'Category', width: 18 },
      { key: 'amount', label: 'Amount', type: 'money', width: 14 },
      { key: 'paymentStatus', label: 'Status' },
      { key: 'amountPaid', label: 'Paid', type: 'money', width: 14 },
      { key: 'method', label: 'Method' },
      { key: 'account', label: 'Account' },
      { key: 'billNumber', label: 'Bill no.' },
      { key: 'expenseBy', label: 'Spent by' },
      { key: 'notes', label: 'Notes', width: 32 },
    ],
    load: async (params) => {
      const [rows, names] = await Promise.all([fetchAll('/finance/expenses', params), projectNameMap()]);
      return rows.map((r) => ({ ...r, projectName: r.projectId ? names.get(r.projectId) || '' : 'Company' }));
    },
  },
  payments: {
    title: 'Payments received',
    file: 'payments-received',
    columns: [
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'projectName', label: 'Project', width: 26 },
      { key: 'amount', label: 'Amount', type: 'money', width: 14 },
      { key: 'method', label: 'Method' },
      { key: 'account', label: 'Account' },
      { key: 'notes', label: 'Notes', width: 32 },
    ],
    load: async (params) => {
      const [rows, names] = await Promise.all([fetchAll('/finance/payments', params), projectNameMap()]);
      return rows.map((r) => ({ ...r, projectName: names.get(r.projectId) || '' }));
    },
  },
  projects: {
    title: 'Projects',
    file: 'projects',
    columns: [
      { key: 'referenceNumber', label: 'Reference' },
      { key: 'name', label: 'Project', width: 28 },
      { key: 'clientName', label: 'Client', width: 22 },
      { key: 'status', label: 'Status' },
      { key: 'stage', label: 'Current stage', width: 18, value: (r) => r.stage || '' },
      { key: 'progress', label: 'Progress %', type: 'number' },
      { key: 'startDate', label: 'Start', type: 'date' },
      { key: 'endDate', label: 'Target completion', type: 'date' },
      { key: 'projectAmount', label: 'Contract value', type: 'money', width: 16 },
      { key: 'spent', label: 'Spent', type: 'money', width: 14 },
    ],
    load: () => fetchAll('/projects'),
  },
};
