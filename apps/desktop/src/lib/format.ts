import type { CurrencyRef, Locale } from '@poe2-nexus/shared';

export function formatNumber(val: number, decimals = 0, locale?: Locale): string {
  if (!Number.isFinite(val)) return '—';
  if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (Math.abs(val) >= 10_000) return `${(val / 1_000).toFixed(1)}k`;
  const tag = locale === 'fr' ? 'fr-FR' : locale === 'en' ? 'en-US' : undefined;
  return val.toLocaleString(tag, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  if (abs >= 1000) return formatNumber(val, 0);
  if (abs >= 10) return val.toFixed(1);
  if (abs >= 1) return val.toFixed(2);
  if (abs >= 0.01) return val.toFixed(3);
  return val.toFixed(4);
}

export function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}%`;
}

export function currencyLabel(ref: CurrencyRef): string {
  if (ref === 'divine') return 'Div';
  if (ref === 'exalted') return 'Ex';
  return 'Chaos';
}

export function formatRelativeTime(iso: string, locale: Locale): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return locale === 'fr' ? `il y a ${diffSec}s` : `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return locale === 'fr' ? `il y a ${mins} min` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return locale === 'fr' ? `il y a ${hrs}h` : `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return locale === 'fr' ? `il y a ${days}j` : `${days}d ago`;
}

export function formatHourTs(hourTs: number, locale: Locale): string {
  if (!hourTs || !Number.isFinite(hourTs)) return '—';
  return new Date(hourTs * 1000).toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
