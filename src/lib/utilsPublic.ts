/**
 * Utility functions for Application Hub
 * Includes CSS class merging and admin route path resolution securely.
 */

export function cn(...inputs: any[]): string {
  return inputs.filter(Boolean).join(' ');
}

export function safeVibrate(pattern: number | number[]): void {
  try {
    if (typeof window !== 'undefined' && window.navigator && typeof window.navigator.vibrate === 'function') {
      setTimeout(() => {
        try {
          window.navigator.vibrate(pattern);
        } catch (e) {}
      }, 0);
    }
  } catch (e) {
    // Catch security or iframe guest gesture exceptions silently
  }
}

export function getAdminPath(): string {
  let envPath = null;
  if (typeof process !== 'undefined') {
    envPath = process.env?.ADMIN_PATH || process.env?.VITE_ADMIN_PATH;
  }
  
  // Also check import.meta.env for Vite browser-side compatibility
  try {
    // @ts-ignore - process might not be defined in all environments
    const viteEnvPath = import.meta.env?.VITE_ADMIN_PATH;
    if (viteEnvPath) envPath = viteEnvPath;
  } catch (e) {
    // ignore
  }

  return envPath || "admin";
}

export function isComingSoonFlagged(app: any): boolean {
  if (!app || typeof app !== 'object') return false;
  const v = app.is_coming_soon;
  if (v === true || v === 'true' || v === 1 || v === '1') return true;
  if (v && typeof v === 'object' && v.booleanValue === true) return true;
  return false;
}

export function parsePublishTimestamp(publishDate: any): number | null {
  if (!publishDate) return null;
  const raw = typeof publishDate === 'object' && publishDate.stringValue
    ? String(publishDate.stringValue)
    : String(publishDate);
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ts = new Date(trimmed).getTime();
  return Number.isFinite(ts) ? ts : null;
}

export function getComingSoonRemainingMs(app: any, nowMs: number = Date.now()): number | null {
  if (!isComingSoonFlagged(app)) return null;
  const targetTs = parsePublishTimestamp(app?.publish_date);
  if (targetTs === null) return null;
  const diff = targetTs - nowMs;
  return diff > 0 ? diff : 0;
}

export function isAppComingSoon(app: any, nowMs: number = Date.now()): boolean {
  if (!isComingSoonFlagged(app)) return false;
  const targetTs = parsePublishTimestamp(app?.publish_date);
  if (targetTs === null) return true;
  return targetTs > nowMs;
}

export function formatCountdownParts(remainingMs: number): Array<{ label: string; value: string }> {
  const s = Math.max(0, Math.floor(remainingMs / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [
    { label: 'D', value: String(d).padStart(2, '0') },
    { label: 'H', value: String(h).padStart(2, '0') },
    { label: 'M', value: String(m).padStart(2, '0') },
    { label: 'S', value: String(sec).padStart(2, '0') },
  ];
}

export function normalizeBannerLink(rawLink?: string | null): { href: string; isExternal: boolean } {
  const trimmed = String(rawLink || '').trim();
  if (!trimmed) return { href: '/', isExternal: false };
  if (/^https?:\/\/(?:www\.)?rummydex\.com(\/|$|\?|#)/i.test(trimmed)) {
    const internalPath = trimmed.replace(/^https?:\/\/(?:www\.)?rummydex\.com/i, '') || '/';
    return { href: internalPath.startsWith('/') ? internalPath : `/${internalPath}`, isExternal: false };
  }
  const isExternal = trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('//');
  return { href: trimmed, isExternal };
}

