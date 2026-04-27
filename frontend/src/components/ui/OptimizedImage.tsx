import type { ImgHTMLAttributes } from 'react';
import {
  buildDensitySrcSet,
  buildOptimizedImageUrl,
  type OptimizedImageFit,
} from '../../lib/images';

interface OptimizedImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'srcSet' | 'width' | 'height'> {
  src: string;
  alt: string;
  width: number;
  height: number;
  fit?: OptimizedImageFit;
  quality?: number;
  pictureClassName?: string;
}

export function OptimizedImage({
  src,
  alt,
  width,
  height,
  fit = 'cover',
  quality = 78,
  loading = 'lazy',
  decoding = 'async',
  pictureClassName,
  ...imgProps
}: OptimizedImageProps) {
  const webpSrc = buildOptimizedImageUrl(src, { width, height, fit, quality, format: 'webp' });

  return (
    <picture className={pictureClassName}>
      <source
        type="image/avif"
        srcSet={buildDensitySrcSet(src, { width, height, fit, quality, format: 'avif' })}
      />
      <source
        type="image/webp"
        srcSet={buildDensitySrcSet(src, { width, height, fit, quality, format: 'webp' })}
      />
      <img
        {...imgProps}
        src={webpSrc || src}
        alt={alt}
        width={width}
        height={height}
        loading={loading}
        decoding={decoding}
      />
    </picture>
  );
}
