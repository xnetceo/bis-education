import React from 'react';
import { BadgeCheck } from 'lucide-react';

/**
 * Verified merit-based student badge ("Galochka").
 * Only rendered when `verified === true` from real PostgreSQL (`users.is_verified_student`).
 */
export default function VerifiedBadge({ verified = false, reason = '', size = 15, className = '' }) {
  if (!verified) return null;
  const label = reason
    ? `Tasdiqlangan a'lochi o'quvchi — ${reason}`
    : "Tasdiqlangan a'lochi o'quvchi";
  return (
    <span
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center shrink-0 text-[#2563EB] ${className}`}
    >
      <BadgeCheck size={size} strokeWidth={2.2} />
    </span>
  );
}

