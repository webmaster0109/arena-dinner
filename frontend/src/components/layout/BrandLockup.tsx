import { useEffect, useMemo, useState } from 'react';

interface BrandLockupProps {
  websiteName: string;
  websiteLogo?: string | null;
  className?: string;
  logoContainerClassName?: string;
  logoClassName?: string;
  textClassName?: string;
}

function joinClasses(...parts: Array<string | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export function BrandLockup({
  websiteName,
  websiteLogo,
  className,
  logoContainerClassName,
  logoClassName,
  textClassName,
}: BrandLockupProps) {
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const normalizedLogo = useMemo(
    () => (typeof websiteLogo === 'string' ? websiteLogo.trim() : ''),
    [websiteLogo],
  );

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [normalizedLogo]);

  const showLogo = normalizedLogo.length > 0 && !logoLoadFailed;

  return (
    <div className={joinClasses('flex items-center', className)}>
      {showLogo ? (
        <div className={joinClasses('flex items-center justify-start overflow-hidden', logoContainerClassName)}>
          <img
            src={normalizedLogo}
            alt={websiteName}
            className={joinClasses('w-full h-full object-contain object-left', logoClassName)}
            onError={() => setLogoLoadFailed(true)}
          />
        </div>
      ) : (
        <span className={joinClasses('arena-brand-title', textClassName)}>
          {websiteName}
        </span>
      )}
    </div>
  );
}
