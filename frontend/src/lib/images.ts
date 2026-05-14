const IMAGEKIT_HOST_PATTERN = /(^|\.)imagekit\.io$/i;

export type OptimizedImageFormat = 'avif' | 'webp';
export type OptimizedImageFit = 'cover' | 'contain' | 'stretch';

interface OptimizedImageUrlOptions {
  width: number;
  height: number;
  dpr?: 1 | 2 | 3;
  format?: OptimizedImageFormat;
  fit?: OptimizedImageFit;
  quality?: number;
}

function clampInt(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function isImageKitUrl(url: URL) {
  return IMAGEKIT_HOST_PATTERN.test(url.hostname);
}

function imageKitCropMode(fit: OptimizedImageFit) {
  if (fit === 'stretch') return 'c-force';
  if (fit === 'contain') return 'c-at_max';
  return 'c-at_least,fo-auto';
}

export function buildOptimizedImageUrl(src: string | null | undefined, options: OptimizedImageUrlOptions) {
  const rawSrc = (src ?? '').trim();
  if (!rawSrc) return '';

  let parsed: URL;
  try {
    parsed = new URL(rawSrc);
  } catch {
    return rawSrc;
  }

  if (!isImageKitUrl(parsed)) {
    return rawSrc;
  }

  const dpr = options.dpr ?? 1;
  const width = clampInt(options.width * dpr, 1, 4096);
  const height = clampInt(options.height * dpr, 1, 4096);
  const quality = clampInt(options.quality ?? 78, 40, 95);
  const format = options.format ?? 'webp';
  const fit = options.fit ?? 'cover';
  // Strip any existing transform segment (handles both /tr:... and /accountId/tr:...)
  const pathWithoutTransform = parsed.pathname.replace(/\/tr:[^/]+/i, '');

  const transform = [
    `w-${width}`,
    `h-${height}`,
    imageKitCropMode(fit),
    `f-${format}`,
    `q-${quality}`,
  ].join(',');

  // ImageKit paths are /accountId/rest-of-path — insert transform after first segment
  const slashIndex = pathWithoutTransform.indexOf('/', 1);
  if (slashIndex === -1) {
    // No sub-path (unlikely) — fall back to raw src
    return rawSrc;
  }
  const accountSegment = pathWithoutTransform.slice(0, slashIndex);
  const restPath = pathWithoutTransform.slice(slashIndex);
  parsed.pathname = `${accountSegment}/tr:${transform}${restPath}`;
  return parsed.toString();
}

export function buildDensitySrcSet(
  src: string | null | undefined,
  options: Omit<OptimizedImageUrlOptions, 'dpr'>,
) {
  return ([1, 2, 3] as const)
    .map((dpr) => `${buildOptimizedImageUrl(src, { ...options, dpr })} ${dpr}x`)
    .join(', ');
}
