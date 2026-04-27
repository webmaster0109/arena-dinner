import type { CSSProperties, ReactNode } from 'react';

interface SkeletonProps {
  className?: string;
  style?: CSSProperties;
  rounded?: 'sm' | 'md' | 'lg' | 'full' | 'none';
  height?: string | number;
  width?: string | number;
}

const roundedMap = {
  none: 'rounded-none',
  sm: 'rounded',
  md: 'rounded-md',
  lg: 'rounded-lg',
  full: 'rounded-full',
};

export function Skeleton({ className = '', style, rounded = 'md', height, width }: SkeletonProps) {
  return (
    <div
      className={`skeleton-shimmer ${roundedMap[rounded]} ${className}`}
      style={{ height, width, ...style }}
      aria-hidden="true"
    />
  );
}

export function SkeletonText({ lines = 1, className = '' }: { lines?: number; className?: string }) {
  return (
    <div className={`space-y-2 ${className}`} aria-hidden="true">
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className="skeleton-shimmer rounded h-4"
          style={{ width: i === lines - 1 && lines > 1 ? '65%' : '100%' }}
        />
      ))}
    </div>
  );
}

export function SkeletonTournamentCard() {
  return (
    <div className="border border-arena-border bg-[linear-gradient(180deg,#17171C,#111114)] arena-chamfer overflow-hidden" aria-hidden="true">
      <div className="h-40 skeleton-shimmer" />
      <div className="p-5 flex flex-col gap-4">
        <div className="space-y-2">
          <Skeleton height={28} width="75%" />
          <Skeleton height={18} width="45%" />
        </div>
        <div className="flex gap-4">
          <div className="space-y-1">
            <Skeleton height={10} width={40} />
            <Skeleton height={20} width={48} />
          </div>
          <div className="space-y-1">
            <Skeleton height={10} width={40} />
            <Skeleton height={20} width={32} />
          </div>
          <div className="space-y-1">
            <Skeleton height={10} width={40} />
            <Skeleton height={20} width={44} />
          </div>
        </div>
        <div className="border border-dashed border-arena-border px-4 py-3 flex items-center justify-between">
          <Skeleton height={10} width={64} />
          <Skeleton height={28} width={88} />
        </div>
        <div className="space-y-1.5">
          <div className="flex justify-between">
            <Skeleton height={10} width={36} />
            <Skeleton height={10} width={48} />
          </div>
          <Skeleton height={4} className="w-full" rounded="none" />
        </div>
        <div className="border-t border-arena-border pt-3 flex justify-between items-center">
          <Skeleton height={14} width={80} />
          <Skeleton height={14} width={64} />
        </div>
      </div>
    </div>
  );
}

export function SkeletonStatCard() {
  return (
    <div className="arena-card p-5 flex flex-col gap-2" aria-hidden="true">
      <div className="flex items-center justify-between">
        <Skeleton height={12} width={80} />
        <Skeleton height={20} width={20} rounded="sm" />
      </div>
      <Skeleton height={36} width={100} />
      <Skeleton height={12} width={60} />
    </div>
  );
}

export function SkeletonTableRows({ rows = 6, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} aria-hidden="true">
          {Array.from({ length: cols }).map((_, c) => (
            <td key={c} className="px-4 py-3">
              <Skeleton height={14} width={c === 0 ? 24 : c === cols - 1 ? 60 : '80%'} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function SkeletonNewsCard({ featured = false }: { featured?: boolean }) {
  return (
    <div
      className={`arena-card overflow-hidden ${featured ? 'grid lg:grid-cols-[1.15fr_0.85fr]' : ''}`}
      aria-hidden="true"
    >
      <div className={`skeleton-shimmer ${featured ? 'min-h-[18rem] lg:min-h-full' : 'h-52'}`} />
      <div className="p-5 flex flex-col gap-3">
        <Skeleton height={12} width={80} />
        <div className="space-y-2 flex-1">
          <Skeleton height={featured ? 28 : 22} width="90%" />
          <Skeleton height={featured ? 28 : 22} width="70%" />
        </div>
        <SkeletonText lines={2} />
        <div className="flex gap-3 mt-2">
          <Skeleton height={12} width={80} />
          <Skeleton height={12} width={64} />
        </div>
      </div>
    </div>
  );
}

export function SkeletonAccordionRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-arena-border" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-5 py-4 flex items-center gap-4">
          <Skeleton height={14} width={28} />
          <div className="flex-1 space-y-1.5">
            <Skeleton height={14} width="60%" />
            <Skeleton height={11} width="35%" />
          </div>
          <Skeleton height={20} width={56} rounded="full" />
          <Skeleton height={14} width={48} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonPageHeader({ subtitle = true }: { subtitle?: boolean }) {
  return (
    <div className="space-y-2" aria-hidden="true">
      <Skeleton height={32} width={220} />
      {subtitle && <Skeleton height={14} width={160} />}
    </div>
  );
}

export function SkeletonCard({ children }: { children?: ReactNode }) {
  return (
    <div className="arena-card overflow-hidden" aria-hidden="true">
      {children ?? (
        <div className="p-5 space-y-3">
          <Skeleton height={18} width="50%" />
          <SkeletonText lines={3} />
        </div>
      )}
    </div>
  );
}
