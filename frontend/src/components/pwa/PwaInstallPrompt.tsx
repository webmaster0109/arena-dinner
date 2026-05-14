import { useEffect, useMemo, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { useSiteSettings } from '../../context/SiteSettingsContext';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function isStandaloneMode() {
  const isDisplayStandalone = window.matchMedia('(display-mode: standalone)').matches;
  const isIosStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return isDisplayStandalone || isIosStandalone;
}

export function PwaInstallPrompt() {
  const { settings } = useSiteSettings();
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(() => isStandaloneMode());
  const [dismissed, setDismissed] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [refreshAvailable, setRefreshAvailable] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const dismissKey = 'pwa-install-dismissed';
    const wasDismissed = localStorage.getItem(dismissKey);
    if (wasDismissed === '1') setDismissed(true);

    const onBeforeInstallPrompt = (event: Event) => {
      const installPrompt = event as BeforeInstallPromptEvent;
      installPrompt.preventDefault();
      setInstallEvent(installPrompt);
    };

    const onAppInstalled = () => {
      setInstalled(true);
      setInstallEvent(null);
      setDismissed(true);
      localStorage.setItem(dismissKey, '1');
    };

    const onOfflineReady = () => setOfflineReady(true);
    const onNeedRefresh = () => setRefreshAvailable(true);

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('pwa:offline-ready', onOfflineReady);
    window.addEventListener('pwa:need-refresh', onNeedRefresh);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('pwa:offline-ready', onOfflineReady);
      window.removeEventListener('pwa:need-refresh', onNeedRefresh);
    };
  }, []);

  const appName = settings.website_name?.trim() || 'ArenaDinner';
  const appIcon = settings.favicon_icon?.trim() || '/vite.svg';
  const shouldShowInstall = useMemo(
    () => !installed && !dismissed && Boolean(installEvent),
    [dismissed, installEvent, installed]
  );

  const dismissInstallPrompt = () => {
    localStorage.setItem('pwa-install-dismissed', '1');
    setDismissed(true);
  };

  const installApp = async () => {
    if (!installEvent) return;
    setInstalling(true);
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === 'accepted') {
        localStorage.setItem('pwa-install-dismissed', '1');
      }
      setInstallEvent(null);
    } finally {
      setInstalling(false);
    }
  };

  const refreshApp = async () => {
    if (!window.__ARENA_UPDATE_SW__) return;
    setRefreshing(true);
    try {
      await window.__ARENA_UPDATE_SW__(true);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      {shouldShowInstall && (
        <div className="fixed bottom-4 left-4 right-4 z-[140] md:right-auto md:max-w-sm">
          <div className="arena-card p-3.5 border border-cyan-500/40 shadow-glow-cyan/20">
            <div className="flex items-start gap-3">
              <img
                src={appIcon}
                alt={`${appName} app icon`}
                className="h-10 w-10 rounded-lg border border-arena-border/70 object-cover bg-arena-surface"
                loading="lazy"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white">Install {appName}</p>
                <p className="text-2xs text-slate-400 mt-0.5">
                  Add to home screen for fast mobile access with app-like experience.
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={installApp}
                    disabled={installing}
                    className="inline-flex items-center gap-1.5 rounded-md bg-gold-400 px-2.5 py-1.5 text-xs font-semibold text-arena-bg disabled:opacity-60"
                  >
                    <Download size={13} />
                    {installing ? 'Installing...' : 'Install'}
                  </button>
                  <button
                    type="button"
                    onClick={dismissInstallPrompt}
                    className="inline-flex items-center gap-1.5 rounded-md border border-arena-border px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                  >
                    Later
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissInstallPrompt}
                className="rounded p-1 text-slate-500 hover:text-slate-300"
                aria-label="Dismiss install prompt"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {offlineReady && (
        <div className="fixed bottom-4 left-4 right-4 z-[130] md:left-auto md:max-w-xs">
          <div className="arena-card p-3 border border-success-500/35">
            <div className="flex items-start gap-2">
              <Smartphone size={15} className="mt-0.5 text-success-400" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-success-300">Offline ready</p>
                <p className="text-2xs text-slate-400 mt-0.5">
                  Core app screens are cached for lightweight mobile usage.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOfflineReady(false)}
                className="rounded p-1 text-slate-500 hover:text-slate-300"
                aria-label="Dismiss offline-ready message"
              >
                <X size={13} />
              </button>
            </div>
          </div>
        </div>
      )}

      {refreshAvailable && (
        <div className="fixed bottom-4 left-4 right-4 z-[135] md:left-auto md:max-w-sm">
          <div className="arena-card p-3 border border-gold-400/35">
            <div className="flex items-start gap-2">
              <Download size={15} className="mt-0.5 text-gold-400" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white">Update available</p>
                <p className="text-2xs text-slate-400 mt-0.5">
                  A newer app version is ready. Refresh to use latest build.
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={refreshApp}
                    disabled={refreshing}
                    className="inline-flex items-center rounded-md bg-gold-400 px-2.5 py-1.5 text-xs font-semibold text-arena-bg disabled:opacity-60"
                  >
                    {refreshing ? 'Updating...' : 'Refresh'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefreshAvailable(false)}
                    className="inline-flex items-center rounded-md border border-arena-border px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
