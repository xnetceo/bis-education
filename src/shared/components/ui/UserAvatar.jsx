import React, { useEffect, useState } from 'react';
import { getInitials, resolveAvatarUrl } from '../../utils/avatar';

/**
 * Reliable avatar component: resolves `/api/media/stream` tokens, converts
 * expired R2 presigned URLs, and falls back to crisp initials on any load error.
 */
export function UserAvatar({
  src = '',
  name = '',
  size = 36,
  className = '',
  style = {},
  alt = '',
  rounded = '50%',
}) {
  const resolved = resolveAvatarUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  const dim = typeof size === 'number' ? `${size}px` : size;
  const fontSize =
    typeof size === 'number'
      ? Math.max(11, Math.round(size * 0.36))
      : 13;

  const baseStyle = {
    width: dim,
    height: dim,
    minWidth: dim,
    minHeight: dim,
    borderRadius: rounded,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
    ...style,
  };

  if (resolved && !failed) {
    return (
      <img
        src={resolved}
        alt={alt || name || 'Foydalanuvchi'}
        className={className}
        loading="lazy"
        onError={() => setFailed(true)}
        style={{
          ...baseStyle,
          objectFit: 'cover',
        }}
      />
    );
  }

  return (
    <span
      className={className}
      aria-label={alt || name || 'Foydalanuvchi'}
      style={{
        ...baseStyle,
        background: 'var(--bg-subtle, #eef2ff)',
        color: 'var(--accent, #2563eb)',
        border: '1px solid var(--border, rgba(15, 23, 42, 0.12))',
        fontSize,
        fontWeight: 700,
        letterSpacing: '0.02em',
        userSelect: 'none',
      }}
    >
      {getInitials(name)}
    </span>
  );
}

export default UserAvatar;

