import { useRef, useState } from 'react';

const DISCORD_CLIENT_ID = (import.meta.env.VITE_DISCORD_CLIENT_ID as string | undefined)?.trim() || '';
const DISCORD_REDIRECT_URI = (import.meta.env.VITE_DISCORD_REDIRECT_URI as string | undefined)?.trim() || '';
const DISCORD_SCOPE = 'identify email';

interface DiscordAuthButtonProps {
  disabled?: boolean;
  label?: string;
  onCode: (code: string, redirectUri: string) => Promise<void>;
}

function generateAuthState(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `discord_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function resolveRedirectUri(): string {
  if (typeof window === 'undefined') return DISCORD_REDIRECT_URI;
  const runtimeRedirectUri = `${window.location.origin}/auth/discord-callback.html`;
  if (!DISCORD_REDIRECT_URI) return runtimeRedirectUri;

  try {
    const envOrigin = new URL(DISCORD_REDIRECT_URI).origin;
    if (envOrigin !== window.location.origin) {
      return runtimeRedirectUri;
    }
  } catch {
    return runtimeRedirectUri;
  }
  return DISCORD_REDIRECT_URI;
}

function openDiscordPopup(state: string): Promise<{ code: string; redirectUri: string }> {
  return new Promise((resolve, reject) => {
    const redirectUri = resolveRedirectUri();
    const authUrl = new URL('https://discord.com/oauth2/authorize');
    authUrl.searchParams.set('client_id', DISCORD_CLIENT_ID);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', DISCORD_SCOPE);
    authUrl.searchParams.set('prompt', 'consent');
    authUrl.searchParams.set('state', state);

    const popup = window.open(
      authUrl.toString(),
      'arena-discord-auth',
      'width=520,height=700,menubar=no,toolbar=no,status=no,resizable=yes,scrollbars=yes',
    );

    if (!popup) {
      reject(new Error('Popup blocked. Please allow popups and try again.'));
      return;
    }

    const expectedOrigin = new URL(redirectUri).origin;
    let closedPollId: number | null = null;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      if (closedPollId !== null) window.clearInterval(closedPollId);
      try {
        popup.close();
      } catch {
        // no-op
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== expectedOrigin) return;
      const payload = event.data as
        | { source?: string; code?: string; state?: string; error?: string; error_description?: string }
        | undefined;
      if (!payload || payload.source !== 'arena-discord-auth') return;
      if (payload.state !== state) {
        cleanup();
        reject(new Error('Discord auth state mismatch. Please retry.'));
        return;
      }
      if (payload.error) {
        cleanup();
        reject(new Error(payload.error_description || payload.error || 'Discord login was cancelled or failed.'));
        return;
      }
      if (!payload.code) {
        cleanup();
        reject(new Error('Discord authorization code is missing.'));
        return;
      }
      cleanup();
      resolve({ code: payload.code, redirectUri });
    };

    window.addEventListener('message', onMessage);

    closedPollId = window.setInterval(() => {
      if (!popup.closed) return;
      cleanup();
      reject(new Error('Discord login popup was closed before completion.'));
    }, 300);
  });
}

export function DiscordAuthButton({ disabled = false, label = 'Continue with Discord', onCode }: DiscordAuthButtonProps) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const activeAuthStateRef = useRef<string | null>(null);

  const handleClick = async () => {
    if (!DISCORD_CLIENT_ID) {
      setError('Discord sign-in is not configured. Set VITE_DISCORD_CLIENT_ID.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const state = generateAuthState();
      activeAuthStateRef.current = state;
      const { code, redirectUri } = await openDiscordPopup(state);
      if (activeAuthStateRef.current !== state) return;
      await onCode(code, redirectUri);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Discord authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled || loading}
        className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-full border border-surface-600 bg-surface-800 hover:bg-surface-700 text-white text-sm font-medium transition-colors disabled:opacity-60 disabled:pointer-events-none"
      >
        <svg className="w-5 h-5 shrink-0" viewBox="0 0 127.14 96.36" aria-hidden="true" fill="#5865F2">
          <path d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,33.12-1.72,57.54.53,81.61A105.73,105.73,0,0,0,32.71,96.36a77.7,77.7,0,0,0,6.89-11.17A68.42,68.42,0,0,1,28.77,80.08c.91-.66,1.8-1.34,2.66-2,20.8,9.5,43.35,9.5,63.9,0,.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.84,5.13,77,77,0,0,0,6.89,11.16A105.25,105.25,0,0,0,126.2,81.61C128.8,53.72,121.76,29.52,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.4-12.74S54,46,53.88,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.26,60,73.26,53s5-12.74,11.43-12.74S96.28,46,96.17,53,91.14,65.69,84.69,65.69Z" />
        </svg>
        {loading ? 'Signing in…' : label}
      </button>
      {error ? <p className="text-xs text-danger-400 text-center">{error}</p> : null}
    </div>
  );
}
