import { useEffect, useState } from 'react';
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import CollectionsPage from './CollectionsPage';
import ReportsPage from './ReportsPage';
import PaymentsPage from './PaymentsPage';
import ProjectFinancePage from './ProjectFinancePage';
import { getOverview } from './api';
import { FinanceAnalytics } from './analytics';
import { useAuth } from '../../context/AuthContext';
import { formatMoney } from '../../lib/format';
import { PageHeader, SearchInput, Stat, Tabs } from '../../components/ui';
import { AnalyticsButton } from '../../components/AnalyticsModal';
import AnalyticsModal from '../../components/AnalyticsModal';

function OverviewBar() {
  const { bootstrap } = useAuth();
  const currency = bootstrap?.company?.currency || 'INR';
  const [o, setO] = useState(null);

  useEffect(() => {
    getOverview({}).then(setO).catch(() => {});
  }, []);

  const accountBalance = o ? o.accounts.reduce((sum, a) => sum + Number(a.balance || 0), 0) : 0;
  const v = (x) => (o ? formatMoney(x, currency) : null);
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat label="Total project value" value={v(o?.totalProjectValue)} />
      <Stat label="Total received" value={v(o?.totalReceived)} tone="success" />
      <Stat label="Total expenses" value={v(o?.totalExpenses)} tone="danger" />
      <Stat label="Account balance" value={v(accountBalance)} />
    </div>
  );
}

const TABS = [
  { to: '/finance', label: 'Payments', end: true },
  { to: '/finance/project', label: 'Project Finance' },
  { to: '/finance/collections', label: 'Collections' },
  { to: '/finance/reports', label: 'Expense Reports' },
];

export default function FinanceModule() {
  const [analytics, setAnalytics] = useState(false);
  const [search, setSearch] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const activeTab = [...TABS].reverse().find((t) => (t.end ? location.pathname.replace(/\/$/, '') === t.to : location.pathname.startsWith(t.to)))?.to || '/finance';
  const onPayments = location.pathname === '/finance' || location.pathname === '/finance/';

  return (
    <div>
      <PageHeader
        title="Finance"
        subtitle="Payments & balances"
        actions={
          <div className="flex items-center gap-2">
            {onPayments && (
              <SearchInput className="w-44 sm:w-64" placeholder="Search payments…" value={search} onChange={(e) => setSearch(e.target.value)} />
            )}
            <AnalyticsButton onClick={() => setAnalytics(true)} />
          </div>
        }
      />
      <OverviewBar />

      <Tabs className="mb-5" tabs={TABS.map((t) => ({ key: t.to, label: t.label }))} value={activeTab} onChange={(k) => navigate(k)} />

      <Routes>
        <Route index element={<PaymentsPage search={search} />} />
        <Route path="project" element={<ProjectFinancePage />} />
        <Route path="collections" element={<CollectionsPage />} />
        <Route path="reports" element={<ReportsPage />} />
      </Routes>

      <AnalyticsModal open={analytics} onClose={() => setAnalytics(false)} title="Financial Analytics">
        <FinanceAnalytics open={analytics} />
      </AnalyticsModal>
    </div>
  );
}
