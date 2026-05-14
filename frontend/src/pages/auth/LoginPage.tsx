import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Mail, Lock } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { GoogleAuthButton } from '../../components/auth/GoogleAuthButton';
import { FacebookAuthButton } from '../../components/auth/FacebookAuthButton';
import { DiscordAuthButton } from '../../components/auth/DiscordAuthButton';
import { PageShell } from '../../components/layout/PageShell';
import { BrandLockup } from '../../components/layout/BrandLockup';
import { useNotification } from '../../context/NotificationContext';
import { useAuth } from '../../context/AuthContext';
import { useSiteSettings } from '../../context/SiteSettingsContext';

type AuthRole = 'player' | 'organizer' | 'admin';

interface LoginPageProps {
  intendedRole?: AuthRole;
}

function roleMatches(intendedRole: AuthRole, actualRole: string) {
  if (intendedRole === 'player') {
    return actualRole === 'player' || actualRole === 'captain';
  }
  return actualRole === intendedRole;
}

export function LoginPage({ intendedRole }: LoginPageProps) {
  const navigate = useNavigate();
  const { notify } = useNotification();
  const { signIn, signInWithGoogle, signInWithFacebook, signInWithDiscord, signOut } = useAuth();
  const { settings } = useSiteSettings();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const content = useMemo(() => {
    if (intendedRole === 'player') {
      return {
        title: 'Player Login',
        subtitle: 'Sign in to join tournaments and manage your team',
        registerPath: '/auth/player/register',
        registerLabel: 'Create player account',
      };
    }
    if (intendedRole === 'organizer') {
      return {
        title: 'Organizer Login',
        subtitle: 'Sign in to manage tournaments and live operations',
        registerPath: '/auth/organizer/register',
        registerLabel: 'Create organizer account',
      };
    }
    if (intendedRole === 'admin') {
      return {
        title: 'Admin Login',
        subtitle: 'Sign in to access platform administration',
        registerPath: '',
        registerLabel: '',
      };
    }
    return {
      title: 'Welcome back',
      subtitle: 'Sign in to your account to continue',
      registerPath: '/register',
      registerLabel: 'Create one',
    };
  }, [intendedRole]);
  const websiteName = settings.website_name || 'ArenaDinner';
  const websiteLogo = settings.website_logo;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const session = await signIn(email, password);

      if (intendedRole && !roleMatches(intendedRole, session.profile.role)) {
        await signOut();
        const expected = intendedRole === 'player' ? 'player/captain' : intendedRole;
        setError(`This account does not have ${expected} access. Please use the correct login page.`);
        return;
      }

      notify('success', 'Welcome back!', 'Successfully signed in.');

      if (session.profile.role === 'admin') navigate('/admin');
      else if (session.profile.role === 'organizer') navigate('/org/dashboard');
      else navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async (credential: string) => {
    setError('');
    const requestedRole = intendedRole === 'admin' ? undefined : intendedRole;
    const session = await signInWithGoogle({
      credential,
      role: requestedRole,
    });

    if (intendedRole && !roleMatches(intendedRole, session.profile.role)) {
      await signOut();
      const expected = intendedRole === 'player' ? 'player/captain' : intendedRole;
      throw new Error(`This account does not have ${expected} access. Please use the correct login page.`);
    }

    notify('success', 'Welcome back!', 'Successfully signed in with Google.');
    if (session.profile.role === 'admin') navigate('/admin');
    else if (session.profile.role === 'organizer') navigate('/org/dashboard');
    else navigate('/dashboard');
  };

  const handleFacebookLogin = async (accessToken: string) => {
    setError('');
    const requestedRole = intendedRole === 'admin' ? undefined : intendedRole;
    const session = await signInWithFacebook({ access_token: accessToken, role: requestedRole });

    if (intendedRole && !roleMatches(intendedRole, session.profile.role)) {
      await signOut();
      const expected = intendedRole === 'player' ? 'player/captain' : intendedRole;
      throw new Error(`This account does not have ${expected} access. Please use the correct login page.`);
    }

    notify('success', 'Welcome back!', 'Successfully signed in with Facebook.');
    if (session.profile.role === 'admin') navigate('/admin');
    else if (session.profile.role === 'organizer') navigate('/org/dashboard');
    else navigate('/dashboard');
  };

  const handleDiscordLogin = async (code: string, redirectUri: string) => {
    setError('');
    const requestedRole = intendedRole === 'admin' ? undefined : intendedRole;
    const session = await signInWithDiscord({
      code,
      redirect_uri: redirectUri,
      role: requestedRole,
    });

    if (intendedRole && !roleMatches(intendedRole, session.profile.role)) {
      await signOut();
      const expected = intendedRole === 'player' ? 'player/captain' : intendedRole;
      throw new Error(`This account does not have ${expected} access. Please use the correct login page.`);
    }

    notify('success', 'Welcome back!', 'Successfully signed in with Discord.');
    if (session.profile.role === 'admin') navigate('/admin');
    else if (session.profile.role === 'organizer') navigate('/org/dashboard');
    else navigate('/dashboard');
  };

  return (
    <PageShell variant="public">
      <div className="min-h-[calc(100vh-64px)] arena-app flex">
        <div className="hidden lg:flex flex-1 on-dark relative overflow-hidden bg-[radial-gradient(circle_at_8%_12%,rgba(212,255,58,0.22),transparent_36%),linear-gradient(145deg,#070d1b,#0b1731_52%,#101f3e)]">
          <img
            src="https://images.pexels.com/photos/7915310/pexels-photo-7915310.jpeg"
            alt="Esports"
            width={1600}
            height={1200}
            className="absolute inset-0 w-full h-full object-cover opacity-45"
            loading="eager"
            fetchPriority="high"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#050a16]/95 via-[#071326]/86 to-[#09162f]/68" />
          <div className="relative z-10 flex flex-col justify-center px-16 max-w-xl">
            <BrandLockup
              websiteName={websiteName}
              websiteLogo={websiteLogo}
              className="mb-8"
              logoContainerClassName="h-[3rem] w-[11rem] sm:w-[13rem] md:w-[14.5rem]"
              textClassName="font-display text-3xl font-bold text-white"
            />
            <h2 className="font-display text-4xl font-bold text-white mb-4 leading-tight">
              Your Gateway to<br />
              <span className="text-gold-400">Esports Glory</span>
            </h2>
            <p className="text-slate-400 text-lg leading-relaxed">
              Join thousands of BGMI and Free Fire players competing in premium tournaments with real prize pools.
            </p>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center px-6 py-12">
          <div className="w-full max-w-sm arena-card p-6 sm:p-8">
            <BrandLockup
              websiteName={websiteName}
              websiteLogo={websiteLogo}
              className="lg:hidden mb-8 justify-center"
              logoContainerClassName="h-[2.45rem] w-[9.25rem] sm:w-[10.75rem]"
              textClassName="font-display text-2xl font-bold text-white"
            />

            <h1 className="font-display text-3xl font-bold text-white mb-1">{content.title}</h1>
            <p className="text-slate-400 text-sm mb-8">{content.subtitle}</p>

            {intendedRole !== 'admin' ? (
              <>
                <div className="space-y-3">
                  <GoogleAuthButton text="signin_with" onCredential={handleGoogleLogin} disabled={loading} />
                  {settings.facebook_auth_enabled && (
                    <FacebookAuthButton label="Sign in with Facebook" onAccessToken={handleFacebookLogin} disabled={loading} />
                  )}
                  {settings.discord_auth_enabled && (
                    <DiscordAuthButton label="Sign in with Discord" onCode={handleDiscordLogin} disabled={loading} />
                  )}
                </div>
                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-arena-border" />
                  <span className="text-[11px] uppercase tracking-[0.12em] text-slate-500">or continue with email</span>
                  <div className="h-px flex-1 bg-arena-border" />
                </div>
              </>
            ) : null}

            <form onSubmit={handleLogin} className="space-y-4">
              <Input
                label="Email"
                id="login-email"
                type="email"
                placeholder="you@example.com"
                name="email"
                autoComplete="email"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                icon={<Mail size={16} />}
                required
              />
              <Input
                label="Password"
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                icon={<Lock size={16} />}
                endAdornment={(
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="rounded text-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500/70"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                )}
                required
              />

              {error && (
                <div className="bg-danger-500/10 border border-danger-500/30 rounded-lg p-3">
                  <p className="text-sm text-danger-400">{error}</p>
                </div>
              )}

              <Button type="submit" fullWidth loading={loading} size="lg">
                Sign In
              </Button>
            </form>

            <p className="text-right text-xs text-slate-500 mt-3">
              <Link to="/auth/forgot-password" className="text-cyan-400 hover:text-cyan-300 font-semibold">
                Forgot password?
              </Link>
            </p>

            {content.registerPath ? (
              <p className="text-center text-sm text-slate-500 mt-6">
                Don't have an account?{' '}
                <Link to={content.registerPath} className="text-gold-400 hover:text-gold-300 font-semibold">
                  {content.registerLabel}
                </Link>
              </p>
            ) : (
              <p className="text-center text-sm text-slate-500 mt-6">
                Admin accounts are managed internally.
              </p>
            )}
          </div>
        </div>
      </div>
    </PageShell>
  );
}
