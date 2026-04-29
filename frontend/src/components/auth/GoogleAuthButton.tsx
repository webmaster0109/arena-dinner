import { useEffect, useRef, useState } from 'react';

const GOOGLE_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || '';

let googleScriptPromise: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();
  if (googleScriptPromise) return googleScriptPromise;

  googleScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GOOGLE_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity script.')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = GOOGLE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Identity script.'));
    document.head.appendChild(script);
  });

  return googleScriptPromise;
}

interface GoogleAuthButtonProps {
  disabled?: boolean;
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  onCredential: (credential: string) => Promise<void>;
}

export function GoogleAuthButton({ disabled = false, text = 'continue_with', onCredential }: GoogleAuthButtonProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    let resizeObserver: ResizeObserver | null = null;
    let lastWidth = 0;

    if (!GOOGLE_CLIENT_ID) {
      setError('Google sign-in is not configured. Set VITE_GOOGLE_CLIENT_ID.');
      return;
    }
    if (!mountRef.current) return;

    const renderGoogleButton = () => {
      if (!active || !mountRef.current || !window.google?.accounts?.id) return;

      const measuredWidth = Math.max(220, Math.floor(mountRef.current.clientWidth));
      if (measuredWidth === lastWidth && mountRef.current.childElementCount > 0) return;
      lastWidth = measuredWidth;

      mountRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(mountRef.current, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text,
        logo_alignment: 'left',
        width: String(measuredWidth),
      });
    };

    const render = async () => {
      try {
        await loadGoogleScript();
        if (!active || !mountRef.current || !window.google?.accounts?.id) return;

        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: async (response: GoogleCredentialResponse) => {
            if (!response.credential) {
              if (active) setError('Google authentication failed. Missing credential.');
              return;
            }
            if (!active) return;
            setError('');
            setLoading(true);
            try {
              await onCredential(response.credential);
            } catch (credentialError) {
              const message = credentialError instanceof Error ? credentialError.message : 'Google authentication failed.';
              if (active) setError(message);
            } finally {
              if (active) setLoading(false);
            }
          },
        });

        renderGoogleButton();
        if (typeof ResizeObserver !== 'undefined' && mountRef.current) {
          resizeObserver = new ResizeObserver(() => renderGoogleButton());
          resizeObserver.observe(mountRef.current);
        }
      } catch (scriptError) {
        if (!active) return;
        const message = scriptError instanceof Error ? scriptError.message : 'Unable to start Google sign-in.';
        setError(message);
      }
    };

    void render();

    return () => {
      active = false;
      resizeObserver?.disconnect();
      window.google?.accounts?.id?.cancel();
    };
  }, [onCredential, text]);

  return (
    <div className="space-y-2">
      <div
        ref={mountRef}
        className={`w-full flex justify-center ${disabled || loading ? 'opacity-60 pointer-events-none' : ''}`}
      />
      {error ? <p className="text-xs text-danger-400 text-center">{error}</p> : null}
    </div>
  );
}
