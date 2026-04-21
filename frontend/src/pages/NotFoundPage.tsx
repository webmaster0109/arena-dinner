import { Link } from 'react-router-dom';
import { Swords, ArrowLeft } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';

export function NotFoundPage() {
  return (
    <PageShell variant="public">
      <div className="min-h-[calc(100vh-64px)] app-page-bg arena-app flex items-center justify-center px-6 py-12">
        <div className="text-center max-w-md arena-card p-10">
          <div className="w-20 h-20 arena-chamfer bg-gold-500/10 border border-gold-500/30 flex items-center justify-center mx-auto mb-6">
            <Swords size={36} className="text-gold-500" />
          </div>
          <h1 className="font-display text-8xl text-gold-500 mb-4">404</h1>
          <h2 className="font-display text-2xl text-white mb-3">Page Not Found</h2>
          <p className="text-slate-400 mb-8">This zone doesn&apos;t exist. Head back to the arena.</p>
          <Link
            to="/"
            className="inline-flex items-center gap-2 px-6 py-3 bg-gold-500 hover:bg-gold-400 text-arena-bg font-bold arena-chamfer transition-colors uppercase tracking-[0.08em]"
          >
            <ArrowLeft size={18} />
            Back to Home
          </Link>
        </div>
      </div>
    </PageShell>
  );
}
