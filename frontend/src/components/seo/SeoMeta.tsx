import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useSiteSettings } from '../../context/SiteSettingsContext';

type JsonLdValue = Record<string, unknown> | Record<string, unknown>[];

interface SeoMetaProps {
  title?: string;
  description?: string;
  canonicalUrl?: string;
  imageUrl?: string | null;
  type?: 'website' | 'article';
  publishedAt?: string | null;
  updatedAt?: string | null;
  tags?: string[];
  jsonLd?: JsonLdValue;
}

const DEFAULT_DESCRIPTION = 'Discover esports tournaments, leaderboards, news, guides, recaps, and player stories.';
const DEFAULT_IMAGE = '/vite.svg';
const JSON_LD_ID = 'arena-json-ld';
const EMPTY_TAGS: string[] = [];

function absoluteUrl(value: string | null | undefined, origin: string): string {
  const normalized = value?.trim();
  if (!normalized) return `${origin}${DEFAULT_IMAGE}`;
  if (normalized.startsWith('http://') || normalized.startsWith('https://')) return normalized;
  return `${origin}/${normalized.replace(/^\/+/, '')}`;
}

function upsertMeta(attrName: 'name' | 'property', attrValue: string, content: string) {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrValue}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attrName, attrValue);
    document.head.appendChild(tag);
  }
  tag.content = content;
}

function removeMeta(attrName: 'name' | 'property', attrValue: string) {
  document.head.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrValue}"]`)?.remove();
}

function upsertCanonical(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.appendChild(link);
  }
  link.href = href;
}

function upsertJsonLd(value: JsonLdValue | undefined) {
  let script = document.getElementById(JSON_LD_ID) as HTMLScriptElement | null;
  if (!value) {
    script?.remove();
    return;
  }
  if (!script) {
    script = document.createElement('script');
    script.id = JSON_LD_ID;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(value);
}

export function SeoMeta({
  title,
  description,
  canonicalUrl,
  imageUrl,
  type = 'website',
  publishedAt,
  updatedAt,
  tags = EMPTY_TAGS,
  jsonLd,
}: SeoMetaProps) {
  const location = useLocation();
  const { settings } = useSiteSettings();

  useEffect(() => {
    const origin = window.location.origin;
    const siteName = settings.website_name?.trim() || 'ArenaDinner';
    const pageTitle = title?.trim() || siteName;
    const fullTitle = pageTitle === siteName ? siteName : `${pageTitle} | ${siteName}`;
    const metaDescription = description?.trim() || DEFAULT_DESCRIPTION;
    const canonical = canonicalUrl?.trim() || `${origin}${location.pathname}`;
    const shareImage = absoluteUrl(imageUrl || settings.website_logo || DEFAULT_IMAGE, origin);

    document.title = fullTitle;
    upsertCanonical(canonical);
    upsertMeta('name', 'description', metaDescription);
    upsertMeta('name', 'robots', 'index,follow,max-image-preview:large');

    upsertMeta('property', 'og:site_name', siteName);
    upsertMeta('property', 'og:type', type);
    upsertMeta('property', 'og:title', fullTitle);
    upsertMeta('property', 'og:description', metaDescription);
    upsertMeta('property', 'og:url', canonical);
    upsertMeta('property', 'og:image', shareImage);

    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', fullTitle);
    upsertMeta('name', 'twitter:description', metaDescription);
    upsertMeta('name', 'twitter:image', shareImage);

    if (type === 'article') {
      if (publishedAt) {
        upsertMeta('property', 'article:published_time', publishedAt);
      } else {
        removeMeta('property', 'article:published_time');
      }
      if (updatedAt) {
        upsertMeta('property', 'article:modified_time', updatedAt);
      } else {
        removeMeta('property', 'article:modified_time');
      }
      if (tags.length > 0) {
        upsertMeta('property', 'article:tag', tags.join(', '));
      } else {
        removeMeta('property', 'article:tag');
      }
    } else {
      removeMeta('property', 'article:published_time');
      removeMeta('property', 'article:modified_time');
      removeMeta('property', 'article:tag');
    }

    upsertJsonLd(jsonLd);
  }, [
    canonicalUrl,
    description,
    imageUrl,
    jsonLd,
    location.pathname,
    publishedAt,
    settings.website_logo,
    settings.website_name,
    tags,
    title,
    type,
    updatedAt,
  ]);

  return null;
}
