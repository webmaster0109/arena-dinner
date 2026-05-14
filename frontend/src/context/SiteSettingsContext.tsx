import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { dashboardsApi, type PublicSiteSettings } from '../lib/api';

const DEFAULT_WEBSITE_NAME = 'ArenaDinner';
const DEFAULT_FAVICON = '/vite.svg';
const DEFAULT_THEME_COLOR = '#050b16';
let generatedManifestUrl: string | null = null;

interface SiteSettingsValue {
  settings: PublicSiteSettings;
  loading: boolean;
  refresh: () => Promise<void>;
}

const defaultSettings: PublicSiteSettings = {
  website_name: DEFAULT_WEBSITE_NAME,
  website_logo: null,
  favicon_icon: null,
  support_email: null,
  maintenance_mode: false,
  facebook_auth_enabled: false,
  discord_auth_enabled: false,
  gst_enabled: false,
  gst_percentage: 18,
  kyc_enabled: false,
  withdrawal_admin_upi: null,
  withdrawal_otp_verification_enabled: false,
  updated_at: '',
};

const SiteSettingsContext = createContext<SiteSettingsValue | null>(null);

function toSafeString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function toSafeNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function toSafeBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function toSafeNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizePublicSiteSettings(payload: unknown): PublicSiteSettings {
  if (!payload || typeof payload !== 'object') return defaultSettings;
  const data = payload as Record<string, unknown>;
  return {
    website_name: toSafeString(data.website_name, DEFAULT_WEBSITE_NAME),
    website_logo: toSafeNullableString(data.website_logo),
    favicon_icon: toSafeNullableString(data.favicon_icon),
    support_email: toSafeNullableString(data.support_email),
    maintenance_mode: toSafeBoolean(data.maintenance_mode, false),
    facebook_auth_enabled: toSafeBoolean(data.facebook_auth_enabled, false),
    discord_auth_enabled: toSafeBoolean(data.discord_auth_enabled, false),
    gst_enabled: toSafeBoolean(data.gst_enabled, false),
    gst_percentage: toSafeNumber(data.gst_percentage, 18),
    kyc_enabled: toSafeBoolean(data.kyc_enabled, false),
    withdrawal_admin_upi: toSafeNullableString(data.withdrawal_admin_upi),
    withdrawal_otp_verification_enabled: toSafeBoolean(data.withdrawal_otp_verification_enabled, false),
    updated_at: toSafeString(data.updated_at, ''),
  };
}

function guessMimeTypeFromUrl(url: string) {
  const normalized = url.toLowerCase();
  if (normalized.endsWith('.png')) return 'image/png';
  if (normalized.endsWith('.jpg') || normalized.endsWith('.jpeg')) return 'image/jpeg';
  if (normalized.endsWith('.webp')) return 'image/webp';
  if (normalized.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

function upsertMetaTag(attrName: 'name' | 'property', attrValue: string, content: string) {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrValue}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attrName, attrValue);
    document.head.appendChild(tag);
  }
  tag.content = content;
}

function upsertLinkTag(rel: string) {
  let linkTag = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!linkTag) {
    linkTag = document.createElement('link');
    linkTag.rel = rel;
    document.head.appendChild(linkTag);
  }
  return linkTag;
}

function applyPwaBranding(settings: PublicSiteSettings) {
  const websiteName = settings.website_name?.trim() || DEFAULT_WEBSITE_NAME;
  const iconHref = settings.favicon_icon?.trim() || DEFAULT_FAVICON;
  const iconType = guessMimeTypeFromUrl(iconHref);

  const manifest = {
    id: '/',
    name: websiteName,
    short_name: websiteName.slice(0, 12),
    description: `${websiteName} esports platform`,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: DEFAULT_THEME_COLOR,
    theme_color: DEFAULT_THEME_COLOR,
    icons: [
      {
        src: iconHref,
        sizes: '192x192',
        type: iconType,
        purpose: 'any maskable',
      },
      {
        src: iconHref,
        sizes: '512x512',
        type: iconType,
        purpose: 'any maskable',
      },
    ],
  };

  const manifestLink = upsertLinkTag('manifest');
  if (generatedManifestUrl) URL.revokeObjectURL(generatedManifestUrl);
  generatedManifestUrl = URL.createObjectURL(
    new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' })
  );
  manifestLink.href = generatedManifestUrl;

  const appleTouchIcon = upsertLinkTag('apple-touch-icon');
  appleTouchIcon.href = iconHref;

  upsertMetaTag('name', 'theme-color', DEFAULT_THEME_COLOR);
  upsertMetaTag('name', 'apple-mobile-web-app-capable', 'yes');
  upsertMetaTag('name', 'apple-mobile-web-app-status-bar-style', 'black-translucent');
  upsertMetaTag('name', 'apple-mobile-web-app-title', websiteName);
}

function applyDocumentBranding(settings: PublicSiteSettings) {
  const websiteName = settings.website_name?.trim() || DEFAULT_WEBSITE_NAME;
  document.title = websiteName;

  const faviconHref = settings.favicon_icon?.trim() || DEFAULT_FAVICON;
  const faviconTag = upsertLinkTag('icon');
  faviconTag.href = faviconHref;
  applyPwaBranding(settings);
}

export function SiteSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSiteSettings>(defaultSettings);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const payload = await dashboardsApi.siteSettings();
    setSettings(normalizePublicSiteSettings(payload));
  }, []);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const payload = await dashboardsApi.siteSettings();
        if (!active) return;
        setSettings(normalizePublicSiteSettings(payload));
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
