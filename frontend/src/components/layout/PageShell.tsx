import { useEffect, useState, type ReactNode } from 'react';
import { Navbar } from './Navbar';
import { Sidebar } from './Sidebar';
import { AppFooter } from './AppFooter';

interface PageShellProps {
  children: ReactNode;
  variant?: 'public' | 'dashboard';
  showFooter?: boolean;
}

export function PageShell({ children, variant = 'public', showFooter = true }: PageShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('arena:sidebar-collapsed') === '1';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('arena:sidebar-collapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);

  if (variant === 'dashboard') {
    return (
      <div className="min-h-screen app-page-bg arena-app flex flex-col">
        <Navbar />
        <div className="flex flex-1 pt-16 overflow-hidden" style={{ height: 'calc(100vh - 0px)' }}>
          <div className="hidden lg:flex">
            <Sidebar
              collapsed={sidebarCollapsed}
              onToggle={() => setSidebarCollapsed((prev) => !prev)}
            />
          </div>
          <main className="flex-1 overflow-y-auto">
            <div className="p-6 max-w-7xl mx-auto app-shell-content">{children}</div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen app-page-bg arena-app">
      <Navbar />
      <main className="pt-16 app-shell-public">
        {children}
      </main>
      {showFooter ? <AppFooter /> : null}
    </div>
  );
}
