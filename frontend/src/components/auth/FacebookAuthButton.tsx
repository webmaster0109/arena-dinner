import { useEffect, useRef, useState } from 'react';

const FB_APP_ID = (import.meta.env.VITE_FACEBOOK_APP_ID as string | undefined)?.trim() || '';
const FB_SDK_SRC = 'https://connect.facebook.net/en_US/sdk.js';

let fbSdkPromise: Promise<void> | null = null;

function loadFbSdk(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.FB) return Promise.resolve();
  if (fbSdkPromise) return fbSdkPromise;

  fbSdkPromise = new Promise((resolve, reject) => {
    window.fbAsyncInit = () => {
      window.FB.init({ appId: FB_APP_ID, cookie: true, xfbml: false, version: 'v21.0' });
      resolve();
    };

    const script = document.createElement('script');
    script.src = FB_SDK_SRC;
    script.async = true;
    script.defer = true;
    script.onerror = () => reject(new Error('Failed to load Facebook SDK.'));
    document.head.appendChild(script);
  });

  return fbSdkPromise;
}

interface FacebookAuthButtonProps {
  disabled?: boolean;
  label?: string;
  onAccessToken: (accessToken: string) => Promise<void>;
}

export function FacebookAuthButton({ disabled = false, label = 'Continue with Facebook', onAccessToken }: FacebookAuthButtonProps) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const activeRef = useRef(true);

  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);

  const handleClick = async () => {
    if (!FB_APP_ID) {
      setError('Facebook sign-in is not configured. Set VITE_FACEBOOK_APP_ID.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await loadFbSdk();
      const response = await new Promise<fb.StatusResponse>((resolve) => {
        window.FB.login((res) => resolve(res), { scope: 'email,public_profile' });
      });
      if (response.status !== 'connected' || !response.authResponse?.accessToken) {
        if (activeRef.current) setError('Facebook login was cancelled or failed.');
        return;
      }
      await onAccessToken(response.authResponse.accessToken);
    } catch (err) {
      if (!activeRef.current) return;
      setError(err instanceof Error ? err.message : 'Facebook authentication failed.');
    } finally {
      if (activeRef.current) setLoading(false);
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
        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="#1877F2" aria-hidden="true">
          <path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.413c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z" />
        </svg>
        {loading ? 'Signing in…' : label}
      </button>
      {error ? <p className="text-xs text-danger-400 text-center">{error}</p> : null}
    </div>
  );
}
