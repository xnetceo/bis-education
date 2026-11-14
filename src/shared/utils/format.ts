// ============================================================================
// BIS Staff — Format utilitalari
// ============================================================================

import { WEEKDAYS_UZ, MONTHS_UZ } from './constants';

/** Pul summasini formatlash — "2,500,000 so'm" */
export function formatMoney(amount, privacyMode = false) {
  if (privacyMode) return "••• ••• so'm";
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  if (isNaN(num)) return "0 so'm";
  return num.toLocaleString('ru-RU').replace(/\s/g, ',') + " so'm";
}

/** Qisqartirilgan pul — "2.5M" yoki "500K" */
export function formatMoneyShort(amount, privacyMode = false) {
  if (privacyMode) return '•••';
  if (amount >= 1_000_000) return (amount / 1_000_000).toFixed(1).replace('.0', '') + 'M';
  if (amount >= 1_000) return (amount / 1_000).toFixed(0) + 'K';
  return amount.toString();
}

/** Foiz formati — "52%" yoki privacy da "••%" */
export function formatPercent(value, privacyMode = false) {
  if (privacyMode) return '••%';
  return Math.round(value) + '%';
}

/** Hozirgi vaqtni "HH:MM" formatida */
export function getNowTimeStr() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/** Bugungi sanani o'zbek tilida — "Chorshanba, 2-Noyabr 2026" */
export function getTodayUzString() {
  const d = new Date();
  const dayName = WEEKDAYS_UZ[d.getDay()];
  return dayName + ', ' + d.getDate() + '-' + MONTHS_UZ[d.getMonth()] + ' ' + d.getFullYear();
}

/** Sana formatini qisqartirish — "2 Noy" */
export function formatDateShort(date) {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.getDate() + ' ' + MONTHS_UZ[d.getMonth()].slice(0, 3);
}

/** Ismning bosh harflarini olish — "JA" */
export function getInitials(name, count = 2) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, count)
    .map(w => w[0])
    .join('')
    .toUpperCase();
}

/** Vaqtni "5 daqiqa oldin" formatida */
export function timeAgo(date) {
  const d = typeof date === 'string' ? new Date(date) : date;
  const now = new Date();
  const diff = Math.floor((now.getTime() - d.getTime()) / 1000);
  if (diff < 60) return 'Hozirgina';
  if (diff < 3600) return Math.floor(diff / 60) + ' daq. oldin';
  if (diff < 86400) return Math.floor(diff / 3600) + ' soat oldin';
  if (diff < 604800) return Math.floor(diff / 86400) + ' kun oldin';
  return formatDateShort(d);
}
