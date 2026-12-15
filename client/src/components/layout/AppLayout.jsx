import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { PageLoader } from '../ui';
import { prefetchModules } from '../../app/modules';
import Sidebar from './Sidebar';
import TopNav from './TopNav';

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();
  const section = pathname.split('/')[1] || 'home';
  // Download every section in the background once the app is idle, so menu
  // changes never wait for code.
  useEffect(() => prefetchModules(), []);

  return (
    <div className="flex h-full bg-cream dark:bg-slate-900">
      {/* Sidebar — static on md+, drawer on mobile */}
      <div className="hidden md:block">
        <Sidebar />
      </div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setMobileOpen(false)} />
          <div className="absolute left-0 top-0 h-full">
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <TopNav onMenu={() => setMobileOpen(true)} />
        <main className="flex-1 overflow-y-auto bg-cream px-4 py-5 md:px-7 md:py-6 dark:bg-slate-900">
          <div key={section} className="page-enter mx-auto max-w-[1440px]">
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}
