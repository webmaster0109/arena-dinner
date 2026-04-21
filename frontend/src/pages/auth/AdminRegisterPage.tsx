import { Link } from 'react-router-dom';
import { ShieldCheck, Swords } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { PageShell } from '../../components/layout/PageShell';
import { useSiteSettings } from '../../context/SiteSettingsContext';

export function AdminRegisterPage() {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const websiteLogo = settings.website_logo;

  return (
    <PageShell variant="public">
      <div className="min-h-[calc(100vh-64px)] app-page-bg arena-app flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
        <div className="flex items-center gap-2.5 mb-8 justify-center">
          {websiteLogo ? (
            <img src={websiteLogo} alt={websiteName} className="w-9 h-9 rounded-lg object-cover border border-arena-border" />
          ) : (
            <div className="w-9 h-9 rounded-lg bg-gold-500 flex items-center justify-center">
              <Swords size={18} className="text-arena-bg" />
            </div>
          )}
          <span className="font-display text-2xl font-bold text-white">{websiteName}</span>
        </div>

          <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-cyan-400" />
              <h1 className="font-display text-2xl font-bold text-white">Admin Registration</h1>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            <p className="text-sm text-slate-300">
              Admin accounts cannot be self-registered. They are provisioned by platform owners only.
            </p>

            <Link to="/auth/admin/login" className="block">
              <Button fullWidth>Go to Admin Login</Button>
            </Link>

            <div className="text-center text-xs text-slate-500">
              Need a regular account?{' '}
              <Link to="/auth/player/register" className="text-gold-400 hover:text-gold-300 font-semibold">
                Player Register
              </Link>{' '}
              or{' '}
              <Link to="/auth/organizer/register" className="text-gold-400 hover:text-gold-300 font-semibold">
                Organizer Register
              </Link>
            </div>
          </CardBody>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
