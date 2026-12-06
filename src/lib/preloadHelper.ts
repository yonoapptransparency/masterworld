/**
 * Preload and Predictive Caching Helper for RummyDex
 * Powers instantaneous, zero-latency transitions to App Details pages.
 * Preloads both the dynamic JavaScript code chunk and the rich JSON API payload
 * on hover, touch, or focus before the user even clicks.
 */

import { lazyWithRetry } from './lazyWithRetry';
import { getOptimizedImageUrl } from '../seo/utils';

export const AppDetails = lazyWithRetry(() => import('../pages/AppDetails'));

// Ultra-fast in-memory cache mapping normalized slugs and IDs to full app specs
export const appDetailMemoryCache = new Map<string, any>();
const appDetailFetchedAt = new Map<string, number>();
const PREFETCH_TTL_MS = 120_000;

// In-flight request tracking to deduplicate concurrent network roundtrips
const inFlightFetches = new Map<string, Promise<any>>();
const prefetchedAtMap = new Map<string, number>();
const warmedIconUrls = new Set<string>();
const MAX_WARMED_ICONS = 150;

const isEntryFresh = (ts?: number): boolean => Boolean(ts && Date.now() - ts < PREFETCH_TTL_MS);

/**
 * Preload AppDetails component chunk and rich JSON payload ahead of time
 */
export const preloadAppDetails = (slugOrApp?: string | { slug?: string; id?: string; icon_url?: string } | any) => {
  if (!slugOrApp) return;

  let rawSlug = '';
  let iconUrl = '';

  if (typeof slugOrApp === 'string') {
    rawSlug = slugOrApp;
  } else if (typeof slugOrApp === 'object' && slugOrApp !== null) {
    rawSlug = slugOrApp.slug || slugOrApp.id || '';
    iconUrl = slugOrApp.icon_url || '';

    // Synchronously store passed app object in memory cache right away for 0ms transition
    if (rawSlug) {
      const k = String(rawSlug).toLowerCase().trim();
      const existing = appDetailMemoryCache.get(k);
      if (!existing || (slugOrApp.description_html && !existing.description_html) || !isEntryFresh(appDetailFetchedAt.get(k))) {
        appDetailMemoryCache.set(k, slugOrApp);
        if (slugOrApp.slug) appDetailMemoryCache.set(String(slugOrApp.slug).toLowerCase().trim(), slugOrApp);
        if (slugOrApp.id) appDetailMemoryCache.set(String(slugOrApp.id).toLowerCase().trim(), slugOrApp);
      }
    }
  }

  const cleanKey = String(rawSlug).toLowerCase().trim();
  if (!cleanKey) return;

  // 1. Preload app icon image once into browser memory cache if not already warmed
  if (iconUrl && typeof Image !== 'undefined') {
    try {
      const optIcon = getOptimizedImageUrl(iconUrl, 200);
      if (optIcon && !warmedIconUrls.has(optIcon)) {
        if (warmedIconUrls.size >= MAX_WARMED_ICONS) {
          warmedIconUrls.clear();
        }
        warmedIconUrls.add(optIcon);
        const img = new Image();
        img.src = optIcon;
      }
    } catch (_) {}
  }

  // 2. If already cached in memory with rich description_html AND still within 120s TTL, no network fetch needed
  const existingCached = appDetailMemoryCache.get(cleanKey);
  if (existingCached && existingCached.description_html && isEntryFresh(appDetailFetchedAt.get(cleanKey))) {
    return;
  }

  // 3. If fetch is already in flight or freshly prefetched within TTL, reuse existing state
  if (inFlightFetches.has(cleanKey) || isEntryFresh(prefetchedAtMap.get(cleanKey))) {
    return;
  }

  // 4. Prefetch AppDetails dynamic chunk ahead of time for 0ms transitions
  try {
    import('../pages/AppDetails');
  } catch (_) {}

  prefetchedAtMap.set(cleanKey, Date.now());

  if (typeof window !== 'undefined' && 'fetch' in window) {
    const url = `/api/v1/public/app/${encodeURIComponent(cleanKey)}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    const fetchPromise = window.fetch(url, {
      priority: 'low',
      cache: 'no-cache',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    } as RequestInit)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (data?.status === 'OK' && data?.app) {
          const app = data.app;
          const now = Date.now();
          appDetailMemoryCache.set(cleanKey, app);
          appDetailFetchedAt.set(cleanKey, now);
          if (app.slug) {
            const s = String(app.slug).toLowerCase().trim();
            appDetailMemoryCache.set(s, app);
            appDetailFetchedAt.set(s, now);
          }
          if (app.id) {
            const idKey = String(app.id).toLowerCase().trim();
            appDetailMemoryCache.set(idKey, app);
            appDetailFetchedAt.set(idKey, now);
          }

          // Dispatch event so any currently mounted components can consume it immediately
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('yd-app-details-prefetched', { detail: { app } }));
          }
          return app;
        }
        prefetchedAtMap.delete(cleanKey);
        return null;
      })
      .catch(() => {
        prefetchedAtMap.delete(cleanKey);
        return null;
      })
      .finally(() => {
        clearTimeout(timeoutId);
        inFlightFetches.delete(cleanKey);
      });

    inFlightFetches.set(cleanKey, fetchPromise);
  }
};

/**
 * Synchronously retrieves prefetched rich app data if already loaded into memory
 */
export const getPrefetchedApp = (slugOrId: string): any | null => {
  if (!slugOrId) return null;
  const cleanKey = String(slugOrId).toLowerCase().trim();
  return appDetailMemoryCache.get(cleanKey) || null;
};

/**
 * Returns true if the cached entry for this slug was fetched within the freshness TTL
 */
export const isPrefetchedAppFresh = (slugOrId: string): boolean => {
  if (!slugOrId) return false;
  const cleanKey = String(slugOrId).toLowerCase().trim();
  return isEntryFresh(appDetailFetchedAt.get(cleanKey));
};

/**
 * Retrieves in-flight fetch promise for this app if one was initiated during prefetch
 */
export const getInFlightAppFetch = (slugOrId: string): Promise<any> | null => {
  if (!slugOrId) return null;
  const cleanKey = String(slugOrId).toLowerCase().trim();
  return inFlightFetches.get(cleanKey) || null;
};

/**
 * Clears all in-memory prefetched app payloads and in-flight tracking.
 * Called after Admin mutations or Admin -> Public mode switches to prevent stale cache reads.
 */
export const clearPrefetchedAppsCache = (): void => {
  appDetailMemoryCache.clear();
  appDetailFetchedAt.clear();
  inFlightFetches.clear();
  prefetchedAtMap.clear();
};
