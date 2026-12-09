import React, { useId } from 'react';

export default function BlueLogo({
  size = 28,
  showText = true,
  textSize = 18,
  tone = 'auto',
  className = '',
}) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const backGradId = `blueBack_${rawId}`;
  const frontGradId = `blueFront_${rawId}`;
  const edgeGradId = `blueEdge_${rawId}`;

  const textColor =
    tone === 'light'
      ? '#FFFFFF'
      : tone === 'dark'
        ? '#0F172A'
        : 'var(--text-primary, #0F172A)';

  return (
    <span
      className={`inline-flex items-center select-none shrink-0 ${className}`.trim()}
      style={{ gap: showText ? 10 : 0 }}
      data-no-translate="true"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 64"
        width={size}
        height={size}
        fill="none"
        aria-hidden="true"
        className="shrink-0 block"
      >
        <defs>
          <linearGradient
            id={backGradId}
            x1="12"
            y1="10"
            x2="40"
            y2="54"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.92" />
          </linearGradient>
          <linearGradient
            id={frontGradId}
            x1="22"
            y1="12"
            x2="54"
            y2="56"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="52%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#4338CA" />
          </linearGradient>
          <linearGradient
            id={edgeGradId}
            x1="22"
            y1="12"
            x2="52"
            y2="52"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#BAE6FD" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#60A5FA" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.2" />
          </linearGradient>
        </defs>
        <path
          d="M12.5 18.2 C12.5 15.1 14.7 12.2 17.7 11.4 L37.8 6.2 C41.2 5.3 44.5 7.8 44.5 11.4 L44.5 41.2 C44.5 44.3 42.3 47.2 39.3 48.0 L19.2 53.2 C15.8 54.1 12.5 51.6 12.5 48.0 Z"
          fill={`url(#${backGradId})`}
          stroke="rgba(147,197,253,0.45)"
          strokeWidth="1.25"
        />
        <path
          d="M21.5 23.8 C21.5 20.7 23.7 17.8 26.7 17.0 L46.8 11.8 C50.2 10.9 53.5 13.4 53.5 17.0 L53.5 46.8 C53.5 49.9 51.3 52.8 48.3 53.6 L28.2 58.8 C24.8 59.7 21.5 57.2 21.5 53.6 Z"
          fill={`url(#${frontGradId})`}
          stroke={`url(#${edgeGradId})`}
          strokeWidth="1.4"
        />
        <path
          d="M23.5 23.6 C23.5 21.3 25.1 19.2 27.3 18.6 L46.6 13.6 C48.9 13.0 51.2 14.7 51.2 17.1 L51.2 24.5 C42.0 30.5 31.8 37.5 23.5 45.0 Z"
          fill="rgba(255,255,255,0.12)"
        />
      </svg>
      {showText && (
        <span
          style={{
            fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, sans-serif",
            fontSize: textSize,
            fontWeight: 700,
            letterSpacing: '-0.03em',
            lineHeight: 1,
            color: textColor,
          }}
        >
          Blue
        </span>
      )}
    </span>
  );
}
