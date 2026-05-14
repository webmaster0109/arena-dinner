import {
  useId,
  type ReactNode,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  icon?: ReactNode;
  endAdornment?: ReactNode;
  fullWidth?: boolean;
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
  fullWidth?: boolean;
  options: { value: string; label: string }[];
}

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
  fullWidth?: boolean;
}

export function Input({
  label,
  error,
  hint,
  icon,
  endAdornment,
  fullWidth = true,
  className = '',
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = props.id ?? generatedId;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;

  return (
    <div className={fullWidth ? 'w-full' : ''}>
      {label && <label className="arena-label" htmlFor={inputId}>{label}</label>}
      <div className="relative">
        {icon && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
            {icon}
          </span>
        )}
        {endAdornment && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 z-10">
            {endAdornment}
          </span>
        )}
        <input
          {...props}
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={`
            arena-input
            ${icon ? 'pl-10' : ''}
            ${endAdornment ? 'pr-10' : ''}
            ${error ? 'border-danger-500 focus:border-danger-400 focus:ring-danger-500' : ''}
            ${className}
          `}
        />
      </div>
      {error && <p id={`${inputId}-error`} className="mt-1 text-xs text-danger-400">{error}</p>}
      {hint && !error && <p id={`${inputId}-hint`} className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Select({ label, error, hint, fullWidth = true, options, className = '', ...props }: SelectProps) {
  const generatedId = useId();
  const inputId = props.id ?? generatedId;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;

  return (
    <div className={fullWidth ? 'w-full' : ''}>
      {label && <label className="arena-label" htmlFor={inputId}>{label}</label>}
      <select
        {...props}
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`
          arena-input appearance-none
          ${error ? 'border-danger-500' : ''}
          ${className}
        `}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} className="bg-arena-surface">
            {opt.label}
          </option>
        ))}
      </select>
      {error && <p id={`${inputId}-error`} className="mt-1 text-xs text-danger-400">{error}</p>}
      {hint && !error && <p id={`${inputId}-hint`} className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Textarea({ label, error, hint, fullWidth = true, className = '', ...props }: TextareaProps) {
  const generatedId = useId();
  const inputId = props.id ?? generatedId;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;

  return (
    <div className={fullWidth ? 'w-full' : ''}>
      {label && <label className="arena-label" htmlFor={inputId}>{label}</label>}
      <textarea
        {...props}
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`
          arena-input resize-none min-h-[100px]
          ${error ? 'border-danger-500' : ''}
          ${className}
        `}
      />
      {error && <p id={`${inputId}-error`} className="mt-1 text-xs text-danger-400">{error}</p>}
      {hint && !error && <p id={`${inputId}-hint`} className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
