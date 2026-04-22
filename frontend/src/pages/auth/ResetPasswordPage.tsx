import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Lock } from 'lucide-react';

import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { PageShell } from '../../components/layout/PageShell';
import { BrandLockup } from '../../components/layout/BrandLockup';
import { useSiteSettings } from '../../context/SiteSettingsContext';
import { authApi } from '../../lib/api';

export function ResetPasswordPage() {
  const { settings } = useSiteSettings();
  const [searchParams] = useSearchParams();
  const token = useMemo(() => searchParams.get('token') ?? '', [searchParams]);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const websiteName = settings.website_name || 'ArenaDinner';
  const websiteLogo = settings.website_logo;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token) {
      setError('Missing or invalid reset token.');
      return;
    }

    setLoading(true);
    setError('');
    setMessage('');

    try {
      const response = await authApi.confirmPasswordReset({ token, password });
      setMessage(response.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <PageShell variant="public">
      <div className="min-h-[calc(100vh-64px)] app-page-bg arena-app flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <BrandLockup
            websiteName={websiteName}
            websiteLogo={websiteLogo}
            className="mb-8 justify-center"
            logoContainerClassName="h-[2.45rem] w-[9.25rem] sm:w-[10.75rem]"
            textClassName="font-display text-2xl font-bold text-white"
          />

          <div className="arena-card p-8">
          <h1 className="font-display text-3xl font-bold text-white mb-1">Set New Password</h1>
          <p className="text-slate-400 text-sm mb-6">Enter a strong password for your account.</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="New Password"
              type="password"
              placeholder="Min. 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              icon={<Lock size={16} />}
              required
            />

            {message && (
              <div className="bg-success-500/10 border border-success-500/30 rounded-lg p-3">
                <p className="text-sm text-success-400">{message}</p>
              </div>
            )}
            {error && (
              <div className="bg-danger-500/10 border border-danger-500/30 rounded-lg p-3">
                <p className="text-sm text-danger-400">{error}</p>
              </div>
            )}

            <Button type="submit" fullWidth loading={loading} size="lg">
              Update Password
            </Button>
          </form>

          <p className="text-center text-sm text-slate-500 mt-6">
            Back to{' '}
            <Link to="/auth/player/login" className="text-gold-400 hover:text-gold-300 font-semibold">
              Sign in
            </Link>
          </p>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
