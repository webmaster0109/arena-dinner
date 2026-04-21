import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Card, CardBody, CardHeader } from './Card';

interface AccordionCardProps {
  title: ReactNode;
  headerRight?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
}

export function AccordionCard({
  title,
  headerRight,
  children,
  defaultOpen = false,
  className = '',
  headerClassName = '',
  bodyClassName = '',
}: AccordionCardProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Card className={className}>
      <CardHeader className={`${open ? '' : 'border-b-0'} ${headerClassName}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">{title}</div>
          <div className="flex items-center gap-2">
            {headerRight}
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              className="h-8 w-8 rounded-lg border border-arena-border bg-arena-bg/60 inline-flex items-center justify-center text-slate-400 hover:text-white hover:border-slate-500 transition-colors"
            >
              <ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>
      </CardHeader>
      {open ? <CardBody className={bodyClassName}>{children}</CardBody> : null}
    </Card>
  );
}
