import { Loader2 } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline' | 'cyan';
type Size = 'xs' | 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  iconPosition?: 'left' | 'right';
  fullWidth?: boolean;
}

const variantClasses: Record<Variant, string> = {
  primary: 'bg-gold-500 text-[#0a0a0b] font-bold border border-gold-300/45 shadow-[0_0_0_1px_rgba(212,255,58,0.35),0_12px_34px_-14px_rgba(212,255,58,0.55)] hover:bg-gold-300 hover:-translate-y-px active:translate-y-0',
  secondary: 'bg-[linear-gradient(180deg,rgba(24,31,46,0.97),rgba(18,24,36,0.96))] hover:bg-arena-hover text-white border border-arena-border hover:border-white/20',
  ghost: 'bg-transparent hover:bg-white/[0.04] text-slate-300 hover:text-white border border-arena-border/80 hover:border-white/20',
  danger: 'bg-gradient-to-r from-danger-600 to-danger-500 hover:brightness-105 text-white font-semibold border border-danger-400/30',
  outline: 'bg-transparent border border-gold-500/70 text-gold-300 hover:bg-gold-500/12',
  cyan: 'bg-gradient-to-r from-cyan-500 to-sky-400 hover:brightness-105 text-[#041522] font-bold border border-cyan-300/30 shadow-[0_14px_36px_-18px_rgba(34,211,238,0.85)]',
};

const sizeClasses: Record<Size, string> = {
  xs: 'px-2.5 py-1 text-xs',
  sm: 'px-3.5 py-1.5 text-sm',
  md: 'px-5 py-2.5 text-sm',
  lg: 'px-6 py-3 text-base',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  iconPosition = 'left',
  fullWidth = false,
  children,
  disabled,
  className = '',
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={`
        inline-flex items-center justify-center gap-2 font-semibold uppercase tracking-[0.08em] arena-chamfer
        transition-colors transition-shadow transition-transform duration-150 motion-reduce:transition-none
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-arena-bg
        cursor-pointer select-none
        disabled:opacity-50 disabled:cursor-not-allowed
        ${variantClasses[variant]}
        ${sizeClasses[size]}
        ${fullWidth ? 'w-full' : ''}
        ${className}
      `}
    >
      {loading ? (
        <Loader2 size={16} className="animate-spin" />
      ) : (
        icon && iconPosition === 'left' && icon
      )}
      {children}
      {!loading && icon && iconPosition === 'right' && icon}
    </button>
  );
}
