import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
  hover?: boolean;
  glow?: 'gold' | 'cyan' | 'none';
  onClick?: () => void;
}

interface CardHeaderProps {
  children: ReactNode;
  className?: string;
}

interface CardBodyProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className = '', hover = false, glow = 'none', onClick }: CardProps) {
  const glowClass = glow === 'gold' ? 'shadow-glow-gold' : glow === 'cyan' ? 'shadow-glow-cyan' : '';
  const hoverClass = hover ? 'arena-card-interactive' : '';
  const sharedClass = `arena-card ${hoverClass} ${glowClass} ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${sharedClass} w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500/70`}
      >
        {children}
      </button>
    );
  }

  return <div className={sharedClass}>{children}</div>;
}

export function CardHeader({ children, className = '' }: CardHeaderProps) {
  return (
    <div className={`px-5 py-4 border-b border-arena-border ${className}`}>
      {children}
    </div>
  );
}

export function CardBody({ children, className = '' }: CardBodyProps) {
  return (
    <div className={`px-5 py-4 ${className}`}>
      {children}
    </div>
  );
}
