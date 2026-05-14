import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Lock, User, Gamepad2, Gift, ShieldCheck, Calendar, Eye, EyeOff } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { GoogleAuthButton } from '../../components/auth/GoogleAuthButton';
import { FacebookAuthButton } from '../../components/auth/FacebookAuthButton';
import { DiscordAuthButton } from '../../components/auth/DiscordAuthButton';
import { PageShell } from '../../components/layout/PageShell';
import { BrandLockup } from '../../components/layout/BrandLockup';
import { useNotification } from '../../context/NotificationContext';
import { useAuth } from '../../context/AuthContext';
import { useSiteSettings } from '../../context/SiteSettingsContext';
import { authApi } from '../../lib/api';
import type { UserRole } from '../../types/database';

type RegisterAuthRole = 'player' | 'organizer';

interface RegisterPageProps {
  intendedRole?: RegisterAuthRole;
}

export function RegisterPage({ intendedRole }: RegisterPageProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { notify } = useNotification();
  const { signIn, signInWithGoogle, signInWithFacebook, signInWithDiscord, signOut } = useAuth();
  const { settings } = useSiteSettings();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpStep, setOtpStep] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpExpiresInMinutes, setOtpExpiresInMinutes] = useState<number | null>(null);
  const [refCode, setRefCode] = useState('');
  const [form, setForm] = useState({
    email: '',
    password: '',
    username: '',
    role: (intendedRole ?? 'player') as UserRole,
    full_name: '',
    dob: '',
    gender: '' as '' | 'male' | 'female' | 'other' | 'prefer_not_to_say',
    bgmi_uid: '',
    ff_uid: '',
  });

  useEffect(() => {
    const ref = searchParams.get('ref');
    if (ref) setRefCode(ref.toUpperCase());
  }, [searchParams]);

  useEffect(() => {
    if (intendedRole) {
      setForm((prev) => ({ ...prev, role: intendedRole }));
    }
  }, [intendedRole]);

  const updateForm = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (form.password.length < 8) {
      setError('Password must be at least 8 characters.');
      setLoading(false);
      return;
    }

    if (form.password !== confirmPassword) {
      setError('Passwords do not match.');
      setLoading(false);
      return;
    }

    try {
      const selectedRole = intendedRole ?? (form.role === 'organizer' ? 'organizer' : 'player');

      if (selectedRole === 'player') {
        if (!otpStep) {
          const otpResponse = await authApi.requestRegisterOtp({
            email: form.email,
            password: form.password,
            username: form.username,
            role: selectedRole,
            full_name: form.full_name.trim() || undefined,
            dob: form.dob || undefined,
            gender: form.gender || undefined,
            bgmi_uid: form.bgmi_uid || undefined,
            ff_uid: form.ff_uid || undefined,
            referral_code: refCode.trim() || undefined,
          });
          setOtpStep(true);
          setOtpExpiresInMinutes(otpResponse.expires_in_minutes);
          notify('success', 'OTP sent', `Verification OTP sent to ${form.email}`);
          return;
        }

        if (!otp.trim()) {
          setError('Enter the OTP sent to your email.');
          return;
        }

        await authApi.verifyRegisterOtp({ email: form.email, otp: otp.trim() });
      } else {
        await authApi.register({
          email: form.email,
          password: form.password,
          username: form.username,
          role: selectedRole,
          full_name: form.full_name.trim() || undefined,
          dob: form.dob || undefined,
          gender: form.gender || undefined,
          bgmi_uid: form.bgmi_uid || undefined,
          ff_uid: form.ff_uid || undefined,
          referral_code: refCode.trim() || undefined,
        });
      }

      const session = await signIn(form.email, form.password);

      if (intendedRole && session.profile.role !== intendedRole) {
        await signOut();
        setError('Account role mismatch. Please use the correct registration page.');
        return;
      }

      notify('success', 'Account created!', `Welcome to ${websiteName}.`);
      if (session.profile.role === 'organizer') navigate('/org/dashboard');
      else navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setError('');
    setLoading(true);
    try {
      const selectedRole = intendedRole ?? (form.role === 'organizer' ? 'organizer' : 'player');
      if (selectedRole !== 'player') return;
      const otpResponse = await authApi.requestRegisterOtp({
        email: form.email,
        password: form.password,
        username: form.username,
        role: selectedRole,
        full_name: form.full_name.trim() || undefined,
        dob: form.dob || undefined,
        gender: form.gender || undefined,
        bgmi_uid: form.bgmi_uid || undefined,
        ff_uid: form.ff_uid || undefined,
        referral_code: refCode.trim() || undefined,
      });
      setOtpExpiresInMinutes(otpResponse.expires_in_minutes);
      notify('success', 'OTP resent', `A new OTP was sent to ${form.email}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend OTP');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleRegister = async (credential: string) => {
    setError('');
    setLoading(true);
    try {
      const selectedRole = intendedRole ?? (form.role === 'organizer' ? 'organizer' : 'player');
      const session = await signInWithGoogle({
        credential,
        role: selectedRole,
        username: form.username || undefined,
        referral_code: refCode.trim() || undefined,
      });

      if (intendedRole && session.profile.role !== intendedRole) {
        await signOut();
        throw new Error('Account role mismatch. Please use the correct registration page.');
      }

      notify('success', 'Account created!', `Welcome to ${websiteName} via Google.`);
      if (session.profile.role === 'organizer') navigate('/org/dashboard');
      else navigate('/dashboard');
    } finally {
      setLoading(false);
    }
  };

  const handleFacebookRegister = async (accessToken: string) => {
    setError('');
    setLoading(true);
    try {
      const selectedRole = intendedRole ?? (form.role === 'organizer' ? 'organizer' : 'player');
      const session = await signInWithFacebook({
        access_token: accessToken,
        role: selectedRole,
        referral_code: refCode.trim() || undefined,
      });

      if (intendedRole && session.profile.role !== intendedRole) {
        await signOut();
        throw new Error('Account role mismatch. Please use the correct registration page.');
      }

      notify('success', 'Account created!', `Welcome to ${websiteName} via Facebook.`);
      if (session.profile.role === 'organizer') navigate('/org/dashboard');
      else navigate('/dashboard');
    } finally {
      setLoading(false);
    }
  };

  const handleDiscordRegister = async (code: string, redirectUri: string) => {
    setError('');
    setLoading(true);
    try {
      const selectedRole = intendedRole ?? (form.role === 'organizer' ? 'organizer' : 'player');
      const session = await signInWithDiscord({
        code,
        redirect_uri: redirectUri,
        role: selectedRole,
        referral_code: refCode.trim() || undefined,
      });

      if (intendedRole && session.profile.role !== intendedRole) {
        await signOut();
        throw new Error('Account role mismatch. Please use the correct registration page.');
      }

      notify('success', 'Account created!', `Welcome to ${websiteName} via Discord.`);
      if (session.profile.role === 'organizer') navigate('/org/dashboard');
      else navigate('/dashboard');
    } finally {
      setLoading(false);
    }
  };

  const title = intendedRole === 'organizer' ? 'Create organizer account' : intendedRole === 'player' ? 'Create player account' : 'Create account';
  const subtitle = intendedRole === 'organizer'
    ? 'Register as tournament organizer'
    : intendedRole === 'player'
      ? 'Join the platform and start competing'
      : 'Join the platform and start competing';
  const loginPath = intendedRole ? `/auth/${intendedRole}/login` : '/login';
  const websiteName = settings.website_name || 'ArenaDinner';
  const websiteLogo = settings.website_logo;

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
          <h1 className="font-display text-3xl font-bold text-white mb-1">{title}</h1>
          <p className="text-slate-400 text-sm mb-6">{subtitle}</p>

          <div className="space-y-3">
            <GoogleAuthButton text="signup_with" onCredential={handleGoogleRegister} disabled={loading} />
            {settings.facebook_auth_enabled && (
              <FacebookAuthButton label="Sign up with Facebook" onAccessToken={handleFacebookRegister} disabled={loading} />
            )}
            {settings.discord_auth_enabled && (
              <DiscordAuthButton label="Sign up with Discord" onCode={handleDiscordRegister} disabled={loading} />
            )}
          </div>
          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-arena-border" />
            <span className="text-[11px] uppercase tracking-[0.12em] text-slate-500">or register with email</span>
            <div className="h-px flex-1 bg-arena-border" />
          </div>

          {refCode && (
            <div className="flex items-center gap-3 bg-gold-500/10 border border-gold-500/20 rounded-xl px-4 py-3 mb-5">
              <Gift size={16} className="text-gold-400 flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gold-300">You were invited!</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Referral code <span className="font-mono font-bold text-gold-400">{refCode}</span> will be applied on registration.
                </p>
              </div>
            </div>
          )}

          <form onSubmit={handleRegister} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Input
                label="Username"
                placeholder="ProPlayer99"
                value={form.username}
                onChange={(e) => updateForm('username', e.target.value)}
                icon={<User size={16} />}
                required
              />
              {intendedRole ? (
                <Input
                  label="Account Type"
                  value={intendedRole === 'organizer' ? 'Organizer' : 'Player'}
                  readOnly
                />
              ) : (
                <Select
                  label="Account Type"
                  value={form.role}
                  onChange={(e) => updateForm('role', e.target.value)}
                  options={[
                    { value: 'player', label: 'Player' },
                    { value: 'organizer', label: 'Organizer' },
                  ]}
                />
              )}
            </div>

            <Input
              label="Email"
              type="email"
              placeholder="you@example.com"
              value={form.email}
              onChange={(e) => updateForm('email', e.target.value)}
              icon={<Mail size={16} />}
              required
            />

            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Min. 8 characters"
              value={form.password}
              onChange={(e) => updateForm('password', e.target.value)}
              icon={<Lock size={16} />}
              endAdornment={(
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="rounded text-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500/70"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              )}
              required
            />

            <Input
              label="Confirm Password"
              type={showConfirmPassword ? 'text' : 'password'}
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              icon={<Lock size={16} />}
              endAdornment={(
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((p) => !p)}
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  className="rounded text-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500/70"
                >
                  {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              )}
              required
            />

            <div className="border-t border-arena-border pt-4 space-y-4">
              <p className="arena-label">Personal Info</p>
              <Input
                label="Full Name"
                placeholder="Your legal / real name"
                value={form.full_name}
                onChange={(e) => updateForm('full_name', e.target.value)}
                icon={<User size={16} />}
              />
              <div className="grid grid-cols-2 gap-4">
                <Input
                  label="Date of Birth"
                  type="date"
                  value={form.dob}
                  onChange={(e) => updateForm('dob', e.target.value)}
                  icon={<Calendar size={16} />}
                />
                <Select
                  label="Gender"
                  value={form.gender}
                  onChange={(e) => updateForm('gender', e.target.value)}
                  options={[
                    { value: '', label: 'Prefer not to say' },
                    { value: 'male', label: 'Male' },
                    { value: 'female', label: 'Female' },
                    { value: 'other', label: 'Other' },
                  ]}
                />
              </div>
            </div>

            <div className="border-t border-arena-border pt-4">
              <p className="arena-label mb-3">Game UIDs (optional)</p>
              <div className="grid grid-cols-2 gap-4">
                <Input
                  label="BGMI UID"
                  placeholder="5123456789"
                  value={form.bgmi_uid}
                  onChange={(e) => updateForm('bgmi_uid', e.target.value)}
                  icon={<Gamepad2 size={16} />}
                  fullWidth
                />
                <Input
                  label="Free Fire UID"
                  placeholder="123456789"
                  value={form.ff_uid}
                  onChange={(e) => updateForm('ff_uid', e.target.value)}
                  icon={<Gamepad2 size={16} />}
                  fullWidth
                />
              </div>
            </div>

            <div className="border-t border-arena-border pt-4">
              <Input
                label="Invite Code (optional)"
                placeholder="XXXXXXXX"
                value={refCode}
                onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                icon={<Gift size={16} />}
                fullWidth
              />
            </div>

            {((intendedRole ?? form.role) === 'player') && otpStep && (
              <div className="border-t border-arena-border pt-4 space-y-3">
                <Input
                  label="Verification OTP"
                  placeholder="Enter 6-digit OTP"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  icon={<ShieldCheck size={16} />}
                  required
                  fullWidth
                />
                <p className="text-xs text-slate-500">
                  OTP is required to verify your account
                  {otpExpiresInMinutes ? ` (expires in ${otpExpiresInMinutes} minutes).` : '.'}
                </p>
                <button
                  type="button"
                  onClick={handleResendOtp}
                  className="text-xs text-cyan-400 hover:text-cyan-300 font-semibold"
                  disabled={loading}
                >
                  Resend OTP
                </button>
              </div>
            )}

            {error && (
              <div className="bg-danger-500/10 border border-danger-500/30 rounded-lg p-3">
                <p className="text-sm text-danger-400">{error}</p>
              </div>
            )}

            <Button type="submit" fullWidth loading={loading} size="lg">
              {((intendedRole ?? form.role) === 'player') ? (otpStep ? 'Verify OTP & Create Account' : 'Send OTP') : 'Create Account'}
            </Button>
          </form>

          <p className="text-center text-sm text-slate-500 mt-6">
            Already have an account?{' '}
            <Link to={loginPath} className="text-gold-400 hover:text-gold-300 font-semibold">
              Sign in
            </Link>
          </p>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
