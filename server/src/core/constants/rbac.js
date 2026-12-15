'use strict';

/**
 * Canonical permission catalog. Keys are "<module>.<action>". The seed script
 * writes these into the permissions table and wires them to default roles.
 * Adding a permission here + reseeding is all it takes to introduce one.
 */
const PERMISSIONS = [
  // Users
  { key: 'users.read', module: 'users', action: 'read', description: 'View users' },
  { key: 'users.create', module: 'users', action: 'create', description: 'Create users' },
  { key: 'users.update', module: 'users', action: 'update', description: 'Edit users' },
  { key: 'users.delete', module: 'users', action: 'delete', description: 'Delete users' },

  // Roles & permissions
  { key: 'roles.read', module: 'roles', action: 'read', description: 'View roles' },
  { key: 'roles.create', module: 'roles', action: 'create', description: 'Create roles' },
  { key: 'roles.update', module: 'roles', action: 'update', description: 'Edit roles & assign permissions' },
  { key: 'roles.delete', module: 'roles', action: 'delete', description: 'Delete roles' },

  // Settings (company, categories, phases, payment methods, ...)
  { key: 'settings.read', module: 'settings', action: 'read', description: 'View settings' },
  { key: 'settings.update', module: 'settings', action: 'update', description: 'Edit settings' },

  // Module manager
  { key: 'modules.read', module: 'modules', action: 'read', description: 'View modules' },
  { key: 'modules.update', module: 'modules', action: 'update', description: 'Enable/disable modules' },

  // Activity logs
  { key: 'activity.read', module: 'activity', action: 'read', description: 'View activity logs' },

  // Dashboard
  { key: 'dashboard.read', module: 'dashboard', action: 'read', description: 'View dashboard' },

  // Projects
  { key: 'projects.read', module: 'projects', action: 'read', description: 'View projects' },
  { key: 'projects.create', module: 'projects', action: 'create', description: 'Create projects' },
  { key: 'projects.update', module: 'projects', action: 'update', description: 'Edit projects' },
  { key: 'projects.delete', module: 'projects', action: 'delete', description: 'Delete projects' },
  { key: 'projects.approve', module: 'projects', action: 'approve', description: 'Approve or reject project requests' },
  { key: 'projects.view_all', module: 'projects', action: 'view_all', description: 'See all projects (otherwise only assigned ones)' },

  // Attendance
  { key: 'attendance.read', module: 'attendance', action: 'read', description: 'View attendance' },
  { key: 'attendance.mark', module: 'attendance', action: 'mark', description: 'Mark attendance' },

  // Payroll (salary data is restricted to these permissions)
  { key: 'payroll.read', module: 'payroll', action: 'read', description: 'View salaries, payments & advances' },
  { key: 'payroll.manage', module: 'payroll', action: 'manage', description: 'Configure salaries, record payments & advances' },

  // Materials & Inventory
  { key: 'materials.read', module: 'materials', action: 'read', description: 'View materials & stock' },
  { key: 'materials.request', module: 'materials', action: 'request', description: 'Raise material requests & record site consumption' },
  { key: 'materials.approve', module: 'materials', action: 'approve', description: 'Approve / reject material requests' },
  { key: 'materials.manage', module: 'materials', action: 'manage', description: 'Manage materials, purchases, transfers & stock' },

  // Site Inspection
  { key: 'inspections.read', module: 'inspections', action: 'read', description: 'View inspections' },
  { key: 'inspections.manage', module: 'inspections', action: 'manage', description: 'Create inspections & manage issues' },

  // Queries
  { key: 'queries.read', module: 'queries', action: 'read', description: 'View & reply to queries' },
  { key: 'queries.create', module: 'queries', action: 'create', description: 'Raise queries' },
  { key: 'queries.manage', module: 'queries', action: 'manage', description: 'See all queries, assign & close' },

  // Finance
  { key: 'finance.read', module: 'finance', action: 'read', description: 'View finance' },
  { key: 'finance.create', module: 'finance', action: 'create', description: 'Record payments/expenses' },
  { key: 'finance.update', module: 'finance', action: 'update', description: 'Edit finance records' },
  { key: 'finance.delete', module: 'finance', action: 'delete', description: 'Delete finance records' },
  { key: 'finance.petty_cash', module: 'finance', action: 'petty_cash', description: 'Record small site expenses (petty cash) on assigned projects' },

  // Invoices & Quotations (legacy — superseded by Documents)

  // Documents (template library)
  { key: 'documents.read', module: 'documents', action: 'read', description: 'View & download documents' },
  { key: 'documents.create', module: 'documents', action: 'create', description: 'Create documents from templates' },
  { key: 'documents.update', module: 'documents', action: 'update', description: 'Edit documents' },
  { key: 'documents.delete', module: 'documents', action: 'delete', description: 'Delete documents' },

  // Clients
  { key: 'clients.read', module: 'clients', action: 'read', description: 'View clients' },
  { key: 'clients.update', module: 'clients', action: 'update', description: 'Edit client details' },
  { key: 'clients.delete', module: 'clients', action: 'delete', description: 'Delete clients' },

  // Vendors
  { key: 'vendors.read', module: 'vendors', action: 'read', description: 'View vendors & ledgers' },
  { key: 'vendors.create', module: 'vendors', action: 'create', description: 'Create vendors' },
  { key: 'vendors.update', module: 'vendors', action: 'update', description: 'Edit vendors' },
  { key: 'vendors.delete', module: 'vendors', action: 'delete', description: 'Delete vendors' },
  { key: 'vendors.pay', module: 'vendors', action: 'pay', description: 'Record vendor bills & payments' },

  // Workforce
  { key: 'workforce.read', module: 'workforce', action: 'read', description: 'View workforce' },
  { key: 'workforce.create', module: 'workforce', action: 'create', description: 'Create workforce members' },
  { key: 'workforce.update', module: 'workforce', action: 'update', description: 'Edit workforce members' },
  { key: 'workforce.delete', module: 'workforce', action: 'delete', description: 'Delete workforce members' },

  // Project Requirements & Details
  { key: 'requirements.read', module: 'requirements', action: 'read', description: 'View project requirements' },
  { key: 'requirements.update', module: 'requirements', action: 'update', description: 'Edit project requirements & photos' },

  // Custom Module (fully configurable page)
  { key: 'custom_module.read', module: 'custom_module', action: 'read', description: 'View custom module data' },
  { key: 'custom_module.create', module: 'custom_module', action: 'create', description: 'Add custom module records' },
  { key: 'custom_module.update', module: 'custom_module', action: 'update', description: 'Edit custom module records' },
  { key: 'custom_module.delete', module: 'custom_module', action: 'delete', description: 'Delete custom module records' },
  { key: 'custom_module.configure', module: 'custom_module', action: 'configure', description: 'Configure the custom module form & fields' },
];

const WILDCARD = '*';

/**
 * Eight default roles. `permissions: '*'` = wildcard (Owner). Others list the
 * permission keys they receive. Roles are seeded as system roles (undeletable)
 * but more roles can be created at runtime.
 */
const DEFAULT_ROLES = [
  {
    key: 'owner',
    name: 'Owner',
    description: 'Full access to everything',
    permissions: WILDCARD,
  },
  {
    key: 'admin',
    name: 'Admin',
    description: 'Administrative access to all modules',
    permissions: PERMISSIONS.map((p) => p.key),
  },
  {
    key: 'project_manager',
    name: 'Project Manager',
    description: 'Manages projects and their teams',
    permissions: [
      'dashboard.read',
      'projects.read', 'projects.create', 'projects.update', 'projects.approve', 'projects.view_all',
      'attendance.read', 'attendance.mark',
      'materials.read', 'materials.request', 'materials.approve', 'materials.manage',
      'inspections.read', 'inspections.manage',
      'queries.read', 'queries.create', 'queries.manage',
      'finance.read', 'finance.petty_cash',
      'clients.read',
      'vendors.read',
      'workforce.read', 'workforce.create', 'workforce.update',
      'requirements.read', 'requirements.update',
      'documents.read', 'documents.create', 'documents.update',
      'users.read',
      'activity.read',
    ],
  },
  {
    key: 'site_engineer',
    name: 'Site Incharge',
    description: 'Runs assigned sites: attendance, materials, inspections, queries',
    permissions: [
      'dashboard.read', 'projects.read', 'projects.update', 'requirements.read', 'requirements.update', 'workforce.read',
      'attendance.read', 'attendance.mark',
      'materials.read', 'materials.request',
      'inspections.read', 'inspections.manage',
      'queries.read', 'queries.create',
      'documents.read', 'documents.create',
      'finance.petty_cash',
    ],
  },
  {
    key: 'accountant',
    name: 'Accountant / CA',
    description: 'Manages finance, payroll and procurement accounting',
    permissions: [
      'dashboard.read', 'projects.view_all',
      'attendance.read', 'payroll.read', 'payroll.manage',
      'materials.read', 'materials.manage',
      'queries.read', 'queries.create',
      'finance.read', 'finance.create', 'finance.update', 'finance.delete',
      'projects.read',
      'documents.read', 'documents.create', 'documents.update', 'documents.delete',
      'clients.read', 'clients.update',
      'vendors.read', 'vendors.create', 'vendors.update', 'vendors.delete', 'vendors.pay',
      'workforce.read', 'workforce.create', 'workforce.update', 'workforce.delete',
      'requirements.read', 'requirements.update',
      'activity.read',
    ],
  },
  {
    key: 'store_manager',
    name: 'Store Manager',
    description: 'Manages materials, stock, procurement and transfers',
    permissions: ['dashboard.read', 'projects.read', 'projects.view_all', 'vendors.read', 'materials.read', 'materials.request', 'materials.manage', 'queries.read', 'queries.create'],
  },
  {
    key: 'inspector',
    name: 'Quality / Safety Inspector',
    description: 'Runs site inspections on any project, records issues and follows them up',
    permissions: [
      'dashboard.read', 'projects.read', 'projects.view_all',
      'inspections.read', 'inspections.manage',
      'queries.read', 'queries.create',
      'documents.read', 'documents.create',
      'requirements.read',
    ],
  },
  {
    key: 'employee',
    name: 'Employee',
    description: 'Basic access to assigned projects',
    permissions: ['dashboard.read', 'projects.read', 'queries.read', 'queries.create'],
  },
];

module.exports = { PERMISSIONS, DEFAULT_ROLES, WILDCARD };
