import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { dashboardsApi, type PublicSiteSettings } from '../lib/api';

const DEFAULT_WEBSITE_NAME = 'ArenaDinner';
const DEFAULT_FAVICON = '/vite.svg';

interface SiteSettingsValue {
  settings: PublicSiteSettings;
  loading: boolean;
  refresh: () => Promise<void>;
}

const defaultSettings: PublicSiteSettings = {
  website_name: DEFAULT_WEBSITE_NAME,
  website_logo: null,
  favicon_icon: null,
  maintenance_mode: false,
  gst_enabled: false,
  gst_percentage: 18,
  kyc_enabled: false,
  withdrawal_admin_upi: null,
  updated_at: '',
};

const SiteSettingsContext = createContext<SiteSettingsValue | null>(null);

function applyDocumentBranding(settings: PublicSiteSettings) {
  const websiteName = settings.website_name?.trim() || DEFAULT_WEBSITE_NAME;
  document.title = websiteName;

  const faviconHref = settings.favicon_icon?.trim() || DEFAULT_FAVICON;
  let faviconTag = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
  if (!faviconTag) {
    faviconTag = document.createElement('link');
    faviconTag.rel = 'icon';
    document.head.appendChild(faviconTag);
  }
  faviconTag.href = faviconHref;
}

export function SiteSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSiteSettings>(defaultSettings);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const payload = await dashboardsApi.siteSettings();
    setSettings(payload);
  }, []);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const payload = await dashboardsApi.siteSettings();
        if (!active) return;
        setSettings(payload);
      } catch {
        if (!active) return;
        setSettings(defaultSettings);
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    applyDocumentBranding(settings);
  }, [settings]);

  const value = useMemo(
    () => ({
      settings,
      loading,
      refresh,
    }),
    [loading, refresh, settings]
  );

  return <SiteSettingsContext.Provider value={value}>{children}</SiteSettingsContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSiteSettings() {
  const ctx = useContext(SiteSettingsContext);
  if (!ctx) throw new Error('useSiteSettings must be used within SiteSettingsProvider');
  return ctx;
}
