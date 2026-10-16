import React, { useState, useEffect } from 'react';
import { resolvePatientPhotoSrc } from '../services/photoStorageService';

interface PatientAvatarProps {
  photoUrl?: string | null;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeClasses = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-lg',
};

export const PatientAvatar: React.FC<PatientAvatarProps> = ({
  photoUrl,
  name = '',
  size = 'md',
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);

  // A stored "photo:..." reference needs a temporary signed link; other values show as they are.
  // Until it arrives, the initials circle is shown.
  useEffect(() => {
    let cancelled = false;
    setImgError(false);
    setResolvedSrc(null);
    resolvePatientPhotoSrc(photoUrl).then(src => {
      if (!cancelled) setResolvedSrc(src);
    });
    return () => {
      cancelled = true;
    };
  }, [photoUrl]);

  // Compute initials (e.g., "John Doe" -> "JD", "Baby of Sita" -> "BS")
  const getInitials = (fullName: string): string => {
    if (!fullName) return 'P';
    const clean = fullName
      .replace(/^(Mr\.|Mrs\.|Miss|Master|Dr\.|Baby)\s+/i, '')
      .trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return (parts[0]?.[0] || 'P').toUpperCase();
  };

  const initials = getInitials(name);
  const sizeClass = sizeClasses[size] || sizeClasses.md;

  if (resolvedSrc && !imgError) {
    return (
      <div
        className={`relative shrink-0 rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs ${sizeClass} ${className}`}
      >
        <img
          src={resolvedSrc}
          alt={name ? `${name}'s photo` : 'Patient photo'}
          className="w-full h-full object-cover"
          onError={() => setImgError(true)}
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 rounded-full overflow-hidden bg-teal-50 dark:bg-teal-950/70 border border-teal-200 dark:border-teal-800/80 text-teal-800 dark:text-teal-300 font-bold flex items-center justify-center select-none shadow-2xs ${sizeClass} ${className}`}
      title={name || 'Patient'}
    >
      <span>{initials}</span>
    </div>
  );
};
