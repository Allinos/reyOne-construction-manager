import { lazy } from 'react';

// Every code-split section registers its loader so the app can fetch them
// all in the background after the first page has shown.
const loaders = [];
const section = (load) => {
  loaders.push(load);
  return lazy(load);
};
let prefetched = false;
export function prefetchModules() {
  if (prefetched) return undefined;
  prefetched = true;
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
  const run = () => loaders.reduce((p, load) => p.then(() => load().catch(() => {})), Promise.resolve());
  idle(run);
  return undefined;
}

// Each section is its own download (except the dashboard, the first page),
// so the app opens fast and loads a module when it is first visited.
import DashboardPage from '../modules/dashboard/DashboardPage';
const ProjectsModule = section(() => import('../modules/projects/ProjectsModule'));
const FinanceModule = section(() => import('../modules/finance/FinanceModule'));
const ExpensesPage = section(() => import('../modules/finance/ExpensesPage'));
const SiteExpensesPage = section(() => import('../modules/finance/SiteExpensesPage'));
const MyTasksPage = section(() => import('../modules/projects/MyTasksPage'));
const UsersPage = section(() => import('../modules/users/UsersPage'));
const RolesPage = section(() => import('../modules/roles/RolesPage'));
const SettingsModule = section(() => import('../modules/settings/SettingsModule'));
const ModuleManagerPage = section(() => import('../modules/modulemanager/ModuleManagerPage'));
const ActivityPage = section(() => import('../modules/activity/ActivityPage'));
const DocumentsModule = section(() => import('../modules/documents/DocumentsModule'));
const VendorsModule = section(() => import('../modules/vendors/VendorsModule'));
const ClientsModule = section(() => import('../modules/clients/ClientsModule'));
const WorkforcePage = section(() => import('../modules/workforce/WorkforcePage'));
const CustomModulePage = section(() => import('../modules/custom_module/CustomModulePage'));
const AttendancePage = section(() => import('../modules/attendance/AttendancePage'));
const PayrollPage = section(() => import('../modules/payroll/PayrollPage'));
const MaterialsPage = section(() => import('../modules/materials/MaterialsPage'));
const InspectionsModule = section(() => import('../modules/inspections/InspectionsModule'));
const QueriesPage = section(() => import('../modules/queries/QueriesPage'));

// Frontend module registry — mirrors the backend modules. `section` groups the
// item in the sidebar; `hidden` keeps a routed module out of the nav (used for
// admin screens that live inside Settings). The sidebar shows an item only when
// the backend reports its module enabled AND the user holds the permission.
export const MODULE_DEFS = [
  { key: 'dashboard', section: 'main', label: 'Dashboard', path: '/', icon: 'dashboard', permission: 'dashboard.read', element: <DashboardPage /> },
  { key: 'projects', section: 'main', label: 'Projects', path: '/projects', icon: 'projects', permission: 'projects.read', element: <ProjectsModule /> },
  { key: 'my_tasks', section: 'main', label: 'My tasks', path: '/my-tasks', icon: 'tasks', permission: 'projects.read', element: <MyTasksPage />, moduleKey: 'projects' },
  { key: 'clients', section: 'main', label: 'Clients', path: '/clients', icon: 'clients', permission: 'clients.read', element: <ClientsModule /> },
  { key: 'documents', section: 'main', label: 'Documents', path: '/documents', icon: 'documents', permission: 'documents.read', element: <DocumentsModule /> },
  { key: 'attendance', section: 'operations', label: 'Attendance', path: '/attendance', icon: 'attendance', permission: 'attendance.read', element: <AttendancePage /> },
  { key: 'materials', section: 'operations', label: 'Materials', path: '/materials', icon: 'materials', permission: 'materials.read', element: <MaterialsPage /> },
  { key: 'inspections', section: 'operations', label: 'Site Inspection', path: '/inspections', icon: 'inspection', element: <InspectionsModule /> },
  { key: 'queries', section: 'operations', label: 'Queries', path: '/queries', icon: 'queries', permission: 'queries.read', element: <QueriesPage /> },
  // Petty cash: site staff enter, accounts check. `permission` may list alternatives.
  { key: 'site_expenses', section: 'operations', label: 'Site expenses', path: '/site-expenses', icon: 'wallet', permission: ['finance.petty_cash', 'finance.read'], element: <SiteExpensesPage />, moduleKey: 'finance' },
  { key: 'finance', section: 'finance', label: 'Finance', path: '/finance', icon: 'finance', permission: 'finance.read', element: <FinanceModule /> },
  { key: 'expenses', section: 'finance', label: 'Expenses', path: '/expenses', icon: 'expenses', permission: 'finance.read', element: <ExpensesPage />, moduleKey: 'finance' },
  { key: 'vendors', section: 'finance', label: 'Vendors', path: '/vendors', icon: 'vendors', permission: 'vendors.read', element: <VendorsModule /> },
  { key: 'payroll', section: 'finance', label: 'Salary & Payroll', path: '/payroll', icon: 'payroll', permission: 'payroll.read', element: <PayrollPage /> },
  { key: 'workforce', section: 'finance', label: 'Workforce', path: '/workforce', icon: 'workforce', permission: 'workforce.read', element: <WorkforcePage /> },
  { key: 'custom_module', section: 'finance', label: 'Custom Module', path: '/custom-module', icon: 'modules', permission: 'custom_module.read', element: <CustomModulePage /> },
  { key: 'users', section: 'bottom', label: 'User Management', path: '/users', icon: 'users', permission: 'users.read', element: <UsersPage /> },
  { key: 'settings', section: 'bottom', label: 'Settings', path: '/settings', icon: 'settings', permission: 'settings.read', element: <SettingsModule /> },

  // Admin screens — routed but hidden from the sidebar (reachable via Settings).
  { key: 'roles', section: null, hidden: true, label: 'Roles', path: '/roles', icon: 'roles', permission: 'roles.read', element: <RolesPage /> },
  { key: 'activity', section: null, hidden: true, label: 'Activity', path: '/activity', icon: 'activity', permission: 'activity.read', element: <ActivityPage /> },
  { key: 'modules', section: null, hidden: true, label: 'Modules', path: '/modules', icon: 'modules', permission: 'modules.read', element: <ModuleManagerPage /> },
];

// Nav-only links (not routed modules of their own).
const EXTRA_NAV = [];

export const SECTIONS = [
  { key: 'main', label: 'Overview' },
  { key: 'operations', label: 'Site Operations' },
  { key: 'finance', label: 'Finance' },
  { key: 'bottom', label: null },
];

// Builds the grouped, filtered nav for the sidebar. `labels` optionally overrides
// a module's display label by key (used for the configurable Custom Module name).
export function buildNav(enabledKeys, can, labels = {}) {
  const enabled = new Set(enabledKeys);
  const navItems = [
    ...MODULE_DEFS.filter((m) => !m.hidden && m.section).map((m) => ({ ...m, moduleKey: m.moduleKey || m.key, label: labels[m.key] || m.label })),
    ...EXTRA_NAV,
  ].filter((m) => enabled.has(m.moduleKey) && (!m.permission || [].concat(m.permission).some(can)));

  return SECTIONS.map((s) => ({
    ...s,
    items: navItems.filter((i) => i.section === s.key),
  })).filter((s) => s.items.length > 0);
}
