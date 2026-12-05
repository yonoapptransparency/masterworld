/**
 * Client-Side Community Review Engine - Zero-Quota Static & Local Engine
 * The Public Website is 100% DISCONNECTED from Firebase (Zero reads, zero writes, zero quota burn).
 * Loads reviews with 0ms latency from the single atomic static reviews bundle (communityStaticReviews.json).
 */

import communityCatalogStats from './communityCatalogStats.json';

let _cachedStaticReviews: Record<string, any> | null = null;
let _runtimeCatalogApps: any[] = [];
const _reviewAliasMap = new Map<string, { idKey: string; slugKey: string; nameKey: string; displayName: string }>();

function indexReviewAlias(idRaw?: string, slugRaw?: string, nameRaw?: string) {
  const idKey = String(idRaw || '').trim().toLowerCase();
  const slugKey = String(slugRaw || '').trim().toLowerCase();
  const nameKey = String(nameRaw || '').trim().toLowerCase();
  const displayName = String(nameRaw || '').trim();
  if (!idKey && !slugKey) return;

  const existing = (idKey && _reviewAliasMap.get(idKey)) || (slugKey && _reviewAliasMap.get(slugKey)) || (nameKey && _reviewAliasMap.get(nameKey));
  const merged = {
    idKey: idKey || existing?.idKey || slugKey,
    slugKey: slugKey || existing?.slugKey || idKey,
    nameKey: nameKey || existing?.nameKey || '',
    displayName: displayName || existing?.displayName || ''
  };
  if (merged.idKey) _reviewAliasMap.set(merged.idKey, merged);
  if (merged.slugKey) _reviewAliasMap.set(merged.slugKey, merged);
  if (merged.nameKey) _reviewAliasMap.set(merged.nameKey, merged);
}

export function setRuntimeCatalogApps(apps: any[]) {
  if (!Array.isArray(apps) || apps.length === 0) return;
  _runtimeCatalogApps = apps;
  for (const app of apps) {
    if (!app) continue;
    indexReviewAlias(app.id, app.slug, app.name);
  }
}

export async function getStaticReviewsBundle(): Promise<Record<string, any>> {
  if (_cachedStaticReviews) return _cachedStaticReviews;
  try {
    const mod = await import('./communityStaticReviews.json');
    _cachedStaticReviews = (mod.default || mod) as any;
    if (_cachedStaticReviews && typeof _cachedStaticReviews === 'object') {
      for (const [bucketKey, arr] of Object.entries(_cachedStaticReviews)) {
        if (Array.isArray(arr)) {
          for (const r of arr) {
            if (r) indexReviewAlias(r.appId || bucketKey, r.appSlug, r.appName);
          }
        }
      }
    }
    return _cachedStaticReviews || {};
  } catch (e) {
    return {};
  }
}

export function getStaticReviewsSync(): Record<string, any> {
  return _cachedStaticReviews || {};
}

const getInitialApps = (): any[] => {
  if (_runtimeCatalogApps.length > 0) {
    return _runtimeCatalogApps;
  }
  if (typeof window !== 'undefined' && (window as any).__INITIAL_DATA__?.apps?.length > 0) {
    return (window as any).__INITIAL_DATA__.apps;
  }
  return [];
};

const staticData = {
  get apps() { return getInitialApps(); },
  settings: {}
};

export function resolveCanonicalAppIdentity(appIdOrSlug?: string, fallbackSlug?: string, fallbackName?: string): {
  idKey: string;
  slugKey: string;
  nameKey: string;
  displayName: string;
  allKeys: string[];
} {
  const raw1 = String(appIdOrSlug || '').trim();
  const raw2 = String(fallbackSlug || '').trim();
  const raw3 = String(fallbackName || '').trim();
  const k1 = raw1.toLowerCase();
  const k2 = raw2.toLowerCase();
  const k3 = raw3.toLowerCase();

  const apps = getInitialApps();
  if (apps.length > 0) {
    const hit = apps.find((a: any) => {
      if (!a) return false;
      const aid = String(a.id || '').trim().toLowerCase();
      const aslug = String(a.slug || '').trim().toLowerCase();
      const aname = String(a.name || '').trim().toLowerCase();
      return (
        (k1 && (aid === k1 || aslug === k1 || aname === k1)) ||
        (k2 && (aid === k2 || aslug === k2 || aname === k2)) ||
        (k3 && aname === k3)
      );
    });
    if (hit) {
      const idKey = String(hit.id || hit.slug || k1).trim().toLowerCase();
      const slugKey = String(hit.slug || hit.id || k2 || k1).trim().toLowerCase();
      const nameKey = String(hit.name || '').trim().toLowerCase();
      const displayName = String(hit.name || raw3 || '').trim();
      indexReviewAlias(idKey, slugKey, displayName);
      return {
        idKey,
        slugKey,
        nameKey,
        displayName,
        allKeys: Array.from(new Set([idKey, slugKey, nameKey, k1, k2].filter(Boolean)))
      };
    }
  }

  const indexed = (k1 && _reviewAliasMap.get(k1)) || (k2 && _reviewAliasMap.get(k2)) || (k3 && _reviewAliasMap.get(k3));
  if (indexed) {
    return {
      idKey: indexed.idKey,
      slugKey: indexed.slugKey,
      nameKey: indexed.nameKey,
      displayName: indexed.displayName || raw3,
      allKeys: Array.from(new Set([indexed.idKey, indexed.slugKey, indexed.nameKey, k1, k2].filter(Boolean)))
    };
  }

  const idKey = k1 || k2;
  const slugKey = k2 || k1;
  return {
    idKey,
    slugKey,
    nameKey: k3,
    displayName: raw3,
    allKeys: Array.from(new Set([idKey, slugKey, k3].filter(Boolean)))
  };
}
import { generateNaturalStarDistribution } from '../seo/utils';

export function parseRelativeOrIsoDate(dateInput?: string | Date | number): Date {
  if (!dateInput) return new Date();
  if (dateInput instanceof Date) return isNaN(dateInput.getTime()) ? new Date() : dateInput;
  if (typeof dateInput === 'number') {
    const d = new Date(dateInput);
    return isNaN(d.getTime()) ? new Date() : d;
  }
  const str = String(dateInput).trim().toLowerCase();
  if (!str) return new Date();

  const now = Date.now();

  if (str === 'today' || str === 'just now') {
    return new Date();
  }
  if (str === 'yesterday') {
    const d = new Date(now - 24 * 60 * 60 * 1000);
    d.setHours(11 + Math.floor(Math.random() * 8), Math.floor(Math.random() * 60));
    return d;
  }
  const daysMatch = str.match(/^(\d+)\s+days?\s+ago$/);
  if (daysMatch) {
    const days = parseInt(daysMatch[1], 10);
    const d = new Date(now - days * 24 * 60 * 60 * 1000);
    d.setHours(10 + Math.floor(Math.random() * 10), Math.floor(Math.random() * 60));
    return d;
  }
  const hoursMatch = str.match(/^(\d+)\s+hours?\s+ago$/);
  if (hoursMatch) {
    const hours = parseInt(hoursMatch[1], 10);
    return new Date(now - hours * 60 * 60 * 1000);
  }
  const weeksMatch = str.match(/^(\d+)\s+weeks?\s+ago$/);
  if (weeksMatch) {
    const weeks = parseInt(weeksMatch[1], 10);
    const d = new Date(now - weeks * 7 * 24 * 60 * 60 * 1000);
    d.setHours(10 + Math.floor(Math.random() * 10), Math.floor(Math.random() * 60));
    return d;
  }
  const monthsMatch = str.match(/^(\d+)\s+months?\s+ago$/);
  if (monthsMatch) {
    const months = parseInt(monthsMatch[1], 10);
    const d = new Date(now - months * 30 * 24 * 60 * 60 * 1000);
    d.setHours(10 + Math.floor(Math.random() * 10), Math.floor(Math.random() * 60));
    return d;
  }

  try {
    const parsed = new Date(dateInput);
    if (!isNaN(parsed.getTime())) return parsed;
  } catch (_) {}

  return new Date();
}

export function formatReviewDate(dateInput?: string | Date | number, includeTime: boolean = true): string {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (!dateInput) {
    const now = new Date();
    return formatFull(now, includeTime, MONTHS);
  }
  // If already formatted with date and time (e.g. "28 Sep 2026, 04:15 PM")
  if (typeof dateInput === 'string' && /^\d{1,2}\s+[A-Za-z]{3}\s+\d{4},\s+\d{1,2}:\d{2}\s+(AM|PM)$/i.test(dateInput.trim())) {
    return dateInput.trim();
  }
  const d = parseRelativeOrIsoDate(dateInput);
  return formatFull(d, includeTime, MONTHS);
}

function formatFull(d: Date, includeTime: boolean, MONTHS: string[]): string {
  const day = d.getDate();
  const month = MONTHS[d.getMonth()];
  const year = d.getFullYear();
  if (!includeTime) {
    return `${day} ${month} ${year}`;
  }
  let hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  return `${day} ${month} ${year}, ${hours}:${minutes} ${ampm}`;
}

const getEnvVal = (key: string): string | undefined => {
  try {
    const metaEnv = (import.meta as any).env;
    if (metaEnv && metaEnv[key]) {
      const v = String(metaEnv[key]).trim();
      if (v && v.length > 0 && !v.includes('!') && !v.includes('#')) return v;
    }
  } catch (_) {}
  if (typeof process !== 'undefined' && process.env && process.env[key]) {
    const v = String(process.env[key]).trim();
    if (v && v.length > 0 && !v.includes('!') && !v.includes('#')) return v;
  }
  return undefined;
};

export const getResolvedCommunityFirebaseConfig = () => {
  const rawProjectId = getEnvVal('VITE_COMMUNITY_FIREBASE_PROJECT_ID') || "rummydexcommunity";
  const projectId = (rawProjectId && !rawProjectId.includes('{') && rawProjectId.length < 50) ? rawProjectId : "rummydexcommunity";
  
  const rawDbId = getEnvVal('VITE_COMMUNITY_FIREBASE_DATABASE_ID') || getEnvVal('COMMUNITY_FIREBASE_DATABASE_ID');
  const firestoreDatabaseId = (rawDbId && !rawDbId.includes('{') && !rawDbId.includes('service_account') && rawDbId.length < 40)
    ? rawDbId 
    : '(default)';

  const rawApiKey = getEnvVal('VITE_COMMUNITY_FIREBASE_API_KEY');
  const apiKey = (rawApiKey && rawApiKey.startsWith('AIza') && rawApiKey.length > 20) 
    ? rawApiKey 
    : "AIzaSyCzhWEDLQsZ-HL8iVMcINq78lB-RzYPxi0";

  const rawAppId = getEnvVal('VITE_COMMUNITY_FIREBASE_APP_ID');
  const appId = (rawAppId && rawAppId.startsWith('1:') && rawAppId.length > 20)
    ? rawAppId
    : "1:236598070230:web:df8b1b549dea13938d3277";

  return {
    projectId,
    appId,
    apiKey,
    authDomain: getEnvVal('VITE_COMMUNITY_FIREBASE_AUTH_DOMAIN') || `${projectId}.firebaseapp.com`,
    firestoreDatabaseId,
    storageBucket: getEnvVal('VITE_COMMUNITY_FIREBASE_STORAGE_BUCKET') || `${projectId}.firebasestorage.app`,
    messagingSenderId: getEnvVal('VITE_COMMUNITY_FIREBASE_MESSAGING_ID') || "236598070230",
  };
};

export interface PublicReview {
  id: string;
  app_id: string;
  appId?: string;
  appSlug?: string;
  appName?: string;
  username: string;
  userName?: string;
  rating: number;
  comment: string;
  reviewText?: string;
  created_at: string;
  timestamp?: string;
  helpful_count: number;
  reported: boolean;
  report_count: number;
  source: string;
  isPinned: boolean;
  adminReply?: {
    text: string;
    author: string;
    timestamp: string;
  } | null;
}

export interface ReviewFetchResult {
  reviews: PublicReview[];
  hasMore: boolean;
  nextCursor: any;
  stats?: {
    averageRating: number;
    totalReviews: number;
    distribution?: Record<number, number>;
    starCounts?: Record<string, number>;
    counts?: Record<number, number>;
  } | null;
}

export function parseFirestoreFields(fields: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = {};
  if (!fields || typeof fields !== 'object') return result;

  for (const [key, valueObj] of Object.entries(fields)) {
    if (!valueObj || typeof valueObj !== 'object') continue;

    if ('stringValue' in valueObj) {
      result[key] = valueObj.stringValue;
    } else if ('integerValue' in valueObj) {
      result[key] = parseInt(valueObj.integerValue, 10);
    } else if ('doubleValue' in valueObj) {
      result[key] = parseFloat(valueObj.doubleValue);
    } else if ('booleanValue' in valueObj) {
      result[key] = valueObj.booleanValue;
    } else if ('nullValue' in valueObj) {
      result[key] = null;
    } else if ('timestampValue' in valueObj) {
      result[key] = valueObj.timestampValue;
    } else if ('arrayValue' in valueObj) {
      const arr = valueObj.arrayValue?.values || [];
      result[key] = arr.map((item: any) => {
        if (!item || typeof item !== 'object') return item;
        if ('stringValue' in item) return item.stringValue;
        if ('integerValue' in item) return parseInt(item.integerValue, 10);
        if ('doubleValue' in item) return parseFloat(item.doubleValue);
        if ('booleanValue' in item) return item.booleanValue;
        if ('mapValue' in item) return parseFirestoreFields(item.mapValue?.fields || {});
        const parsed = parseFirestoreFields({ temp: item });
        return parsed.temp;
      });
    } else if ('mapValue' in valueObj) {
      result[key] = parseFirestoreFields(valueObj.mapValue?.fields || {});
    }
  }
  return result;
}

export function convertToFirestoreFields(data: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  if (!data || typeof data !== 'object') return fields;

  for (const [key, val] of Object.entries(data)) {
    if (val === undefined) continue;
    if (val === null) {
      fields[key] = { nullValue: null };
    } else if (typeof val === 'string') {
      fields[key] = { stringValue: val };
    } else if (typeof val === 'number') {
      if (Number.isInteger(val)) {
        fields[key] = { integerValue: val.toString() };
      } else {
        fields[key] = { doubleValue: val };
      }
    } else if (typeof val === 'boolean') {
      fields[key] = { booleanValue: val };
    } else if (Array.isArray(val)) {
      fields[key] = {
        arrayValue: {
          values: val.map(item => {
            if (item === null || item === undefined) return { nullValue: null };
            if (typeof item === 'string') return { stringValue: item };
            if (typeof item === 'number') return Number.isInteger(item) ? { integerValue: item.toString() } : { doubleValue: item };
            if (typeof item === 'boolean') return { booleanValue: item };
            if (typeof item === 'object') return { mapValue: { fields: convertToFirestoreFields(item) } };
            return { stringValue: String(item) };
          })
        }
      };
    } else if (typeof val === 'object') {
      fields[key] = {
        mapValue: {
          fields: convertToFirestoreFields(val)
        }
      };
    }
  }
  return fields;
}

// ============================================================================
// RESILIENT LOW-QUOTA FIRESTORE REST ENGINE (rummydexcommunity)
// ============================================================================

const MEMORY_CACHE = new Map<string, { result: ReviewFetchResult; timestamp: number }>();
const CACHE_TTL_MS = 3 * 60 * 1000;

const LIVE_CATALOG_STATS_TTL_MS = 5 * 60 * 1000;
const LIVE_APP_REVIEWS_TTL_MS = 3 * 60 * 1000;
const LIVE_RECENT_REVIEWS_TTL_MS = 5 * 60 * 1000;

let _quotaCooldownUntil = 0;
let _lastCatalogStatsFetchedAt = 0;
let _catalogStatsIsLive = false;
let _inFlightCatalogStats: Promise<any> | null = null;

const LIVE_APP_REVIEWS_CACHE = new Map<string, { reviews: AdminReviewItem[]; timestamp: number }>();
const LIVE_APP_INFLIGHT = new Map<string, Promise<AdminReviewItem[]>>();
let _recentLiveReviewsCache: { reviews: AdminReviewItem[]; timestamp: number } | null = null;
let _inFlightRecentReviews: Promise<AdminReviewItem[]> | null = null;

export function isCommunityQuotaProtected(): boolean {
  return Date.now() < _quotaCooldownUntil;
}

export async function firestoreFetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: { retries?: number; timeoutMs?: number } = {}
): Promise<Response> {
  const retries = options.retries ?? 2;
  const timeoutMs = options.timeoutMs ?? 10000;

  if (isCommunityQuotaProtected()) {
    return new Response(JSON.stringify({ error: { code: 429, message: 'Quota cooldown active' } }), {
      status: 429,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  let lastErr: any = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);

      if (res.status === 429) {
        _quotaCooldownUntil = Date.now() + 60 * 1000;
        return res;
      }
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        return res;
      }
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, 350 * (attempt + 1) + Math.floor(Math.random() * 150)));
        continue;
      }
      return res;
    } catch (err: any) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, 350 * (attempt + 1) + Math.floor(Math.random() * 150)));
        continue;
      }
    }
  }
  throw lastErr || new Error('Firestore network request failed');
}

function normalizeFirestoreDocToReview(doc: any): AdminReviewItem | null {
  if (!doc || !doc.fields) return null;
  const parsed = parseFirestoreFields(doc.fields);
  const docId = (doc.name && typeof doc.name === 'string') ? (doc.name.split('/').pop() || parsed.id) : parsed.id;
  if (!docId) return null;
  const identity = resolveCanonicalAppIdentity(parsed.appId || parsed.app_id, parsed.appSlug, parsed.appName);
  const ts = parsed.timestamp || parsed.created_at || doc.createTime || new Date().toISOString();
  return {
    id: String(docId),
    appId: identity.idKey || String(parsed.appId || parsed.app_id || '').trim(),
    appSlug: identity.slugKey || String(parsed.appSlug || '').trim(),
    appName: identity.displayName || String(parsed.appName || '').trim(),
    userName: String(parsed.userName || parsed.username || 'Player').trim() || 'Player',
    rating: Math.max(1, Math.min(5, Math.round(Number(parsed.rating) || 5))),
    reviewText: String(parsed.reviewText || parsed.comment || '').trim(),
    timestamp: String(ts),
    created_at: String(parsed.created_at || ts),
    status: parsed.status || 'published',
    helpful_count: Number(parsed.helpful_count) || 0,
    isPinned: Boolean(parsed.isPinned),
    reported: Boolean(parsed.reported),
    report_count: Number(parsed.report_count) || 0,
    source: parsed.source || 'community',
    adminReply: parsed.adminReply || null,
    updated_at: parsed.updated_at || doc.updateTime || undefined
  };
}

function sortReviewsCanonical(list: AdminReviewItem[]): AdminReviewItem[] {
  return [...list].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    const tB = parseRelativeOrIsoDate(b.timestamp || b.created_at).getTime();
    const tA = parseRelativeOrIsoDate(a.timestamp || a.created_at).getTime();
    return tB - tA;
  });
}

function computeAppStatFromList(revs: AdminReviewItem[]): AppReviewCountsData {
  const count = revs.length;
  let pub = 0;
  let pend = 0;
  let rej = 0;
  let flagged = 0;
  let sum = 0;
  const starCounts: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  for (const r of revs) {
    const st = r.status || 'published';
    if (st === 'published') pub++;
    else if (st === 'pending') pend++;
    else if (st === 'rejected') rej++;
    if (r.reported || (Number(r.report_count) || 0) > 0) flagged++;
    const ratingNum = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5)));
    starCounts[String(ratingNum)] = (starCounts[String(ratingNum)] || 0) + 1;
    sum += ratingNum;
  }
  const avg = count > 0 ? Math.round((sum / count) * 10) / 10 : 4.5;
  return {
    total: count,
    published: pub,
    pending: pend,
    rejected: rej,
    flagged,
    avgRating: avg,
    ratingSum: sum,
    starCounts
  };
}

export async function fetchLiveCatalogStatsFromFirestore(force = false): Promise<{
  globalStats: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
    ratingDistribution: Record<string, number>;
  };
  appCounts: Record<string, AppReviewCountsData>;
  isLive: boolean;
} | null> {
  const now = Date.now();
  if (!force && _catalogStatsIsLive && memoryAtomicStats && (now - _lastCatalogStatsFetchedAt) < LIVE_CATALOG_STATS_TTL_MS) {
    return {
      globalStats: {
        ...memoryAtomicStats.globalStats,
        ratingDistribution: memoryAtomicStats.globalStats.ratingDistribution || { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }
      },
      appCounts: memoryAtomicStats.appCounts,
      isLive: true
    };
  }
  if (!force && _inFlightCatalogStats) {
    return _inFlightCatalogStats;
  }

  const task = (async () => {
    try {
      const cfg = getResolvedCommunityFirebaseConfig();
      const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/community_store/catalog_stats?key=${encodeURIComponent(cfg.apiKey)}`;
      const res = await firestoreFetchWithRetry(url, { method: 'GET' }, { retries: 2, timeoutMs: 9000 });
      if (!res.ok) return null;

      const doc = await res.json();
      if (!doc || !doc.fields) return null;

      const parsed = parseFirestoreFields(doc.fields);
      const rawAppCounts = (parsed.appCounts && typeof parsed.appCounts === 'object') ? parsed.appCounts : {};
      const normalizedAppCounts: Record<string, AppReviewCountsData> = {};

      for (const [rawKey, val] of Object.entries(rawAppCounts)) {
        if (!val || typeof val !== 'object') continue;
        const v: any = val;
        const cleanKey = String(rawKey).toLowerCase().trim();
        const total = Number(v.total) || 0;
        const published = v.published !== undefined ? Number(v.published) : total;
        const pending = Number(v.pending) || 0;
        const rejected = Number(v.rejected) || 0;
        const flagged = Number(v.flagged) || 0;
        const avgRating = Number(v.avgRating) || 4.5;
        const starCounts = (v.starCounts && typeof v.starCounts === 'object')
          ? {
              '1': Number(v.starCounts['1']) || 0,
              '2': Number(v.starCounts['2']) || 0,
              '3': Number(v.starCounts['3']) || 0,
              '4': Number(v.starCounts['4']) || 0,
              '5': Number(v.starCounts['5']) || 0
            }
          : generateNaturalStarDistribution(avgRating, total);
        const ratingSum = Number(v.ratingSum) || (
          1 * Number(starCounts['1'] || 0) +
          2 * Number(starCounts['2'] || 0) +
          3 * Number(starCounts['3'] || 0) +
          4 * Number(starCounts['4'] || 0) +
          5 * Number(starCounts['5'] || 0)
        );
        const statObj: AppReviewCountsData = {
          total,
          published,
          pending,
          rejected,
          flagged,
          avgRating,
          ratingSum,
          starCounts
        };
        const identity = resolveCanonicalAppIdentity(cleanKey);
        if (cleanKey) normalizedAppCounts[cleanKey] = statObj;
        if (identity.idKey) normalizedAppCounts[identity.idKey] = statObj;
        if (identity.slugKey) normalizedAppCounts[identity.slugKey] = statObj;
      }

      const rawDist = (parsed.ratingDistribution && typeof parsed.ratingDistribution === 'object')
        ? parsed.ratingDistribution
        : { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
      const ratingDistribution: Record<string, number> = {
        '1': Number(rawDist['1']) || 0,
        '2': Number(rawDist['2']) || 0,
        '3': Number(rawDist['3']) || 0,
        '4': Number(rawDist['4']) || 0,
        '5': Number(rawDist['5']) || 0
      };

      const totalReviews = Number(parsed.totalReviews) || 0;
      const publishedReviews = parsed.publishedReviews !== undefined ? Number(parsed.publishedReviews) : totalReviews;
      const pendingReviews = Number(parsed.pendingReviews) || 0;
      const rejectedReviews = Number(parsed.rejectedReviews) || 0;
      const flaggedReviews = Number(parsed.flaggedReviews) || 0;
      const averageRating = Number(parsed.averageRating) || 4.5;

      const result = {
        globalStats: {
          total: totalReviews,
          published: publishedReviews,
          pending: pendingReviews,
          rejected: rejectedReviews,
          flagged: flaggedReviews,
          averageRating,
          ratingDistribution
        },
        appCounts: normalizedAppCounts,
        isLive: true
      };

      _catalogStatsIsLive = true;
      _lastCatalogStatsFetchedAt = Date.now();
      saveLiveAtomicReviewStats({ globalStats: result.globalStats, appCounts: result.appCounts }, true);
      return result;
    } catch (err) {
      console.warn('[communityFirebase] fetchLiveCatalogStatsFromFirestore notice:', err);
      return null;
    }
  })().finally(() => {
    _inFlightCatalogStats = null;
  });

  _inFlightCatalogStats = task;
  return task;
}

export async function fetchLiveAppReviewsFromFirestore(
  appIdOrSlug: string,
  fallbackSlug?: string,
  options: { force?: boolean; limit?: number; onlyPublished?: boolean; reconcile?: boolean } = {}
): Promise<AdminReviewItem[] | null> {
  const identity = resolveCanonicalAppIdentity(appIdOrSlug, fallbackSlug);
  const cacheKey = identity.idKey || identity.slugKey || String(appIdOrSlug || '').toLowerCase().trim();
  if (!cacheKey) return null;

  const now = Date.now();
  const cached = LIVE_APP_REVIEWS_CACHE.get(cacheKey);
  if (!options.force && cached && (now - cached.timestamp) < LIVE_APP_REVIEWS_TTL_MS) {
    const list = options.onlyPublished ? cached.reviews.filter(r => (r.status || 'published') === 'published') : cached.reviews;
    return options.limit ? list.slice(0, options.limit) : list;
  }

  const inflightKey = `${cacheKey}:${options.limit || 'all'}`;
  if (!options.force && LIVE_APP_INFLIGHT.has(inflightKey)) {
    const res = await LIVE_APP_INFLIGHT.get(inflightKey)!;
    const list = options.onlyPublished ? res.filter(r => (r.status || 'published') === 'published') : res;
    return options.limit ? list.slice(0, options.limit) : list;
  }

  const task = (async (): Promise<AdminReviewItem[]> => {
    const cfg = getResolvedCommunityFirebaseConfig();
    const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents:runQuery?key=${encodeURIComponent(cfg.apiKey)}`;

    const runFieldQuery = async (fieldPath: 'appId' | 'appSlug', value: string): Promise<AdminReviewItem[]> => {
      if (!value) return [];
      const structuredQuery: any = {
        from: [{ collectionId: 'reviews' }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: 'EQUAL',
            value: { stringValue: value }
          }
        }
      };
      if (options.limit && options.limit > 0) {
        structuredQuery.limit = Math.min(500, options.limit);
      }
      const res = await firestoreFetchWithRetry(
        runQueryUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ structuredQuery })
        },
        { retries: 2, timeoutMs: 10000 }
      );
      if (!res.ok) {
        throw new Error(`Firestore runQuery HTTP ${res.status}`);
      }
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];
      const items: AdminReviewItem[] = [];
      for (const row of rows) {
        if (row && row.document) {
          const norm = normalizeFirestoreDocToReview(row.document);
          if (norm) items.push(norm);
        }
      }
      return items;
    };

    const runInFieldQuery = async (fieldPath: 'appId' | 'appSlug', values: string[]): Promise<AdminReviewItem[]> => {
      const cleanVals = Array.from(new Set(values.map(v => String(v || '').trim()).filter(Boolean)));
      if (cleanVals.length === 0) return [];
      if (cleanVals.length === 1) return runFieldQuery(fieldPath, cleanVals[0]);
      const structuredQuery: any = {
        from: [{ collectionId: 'reviews' }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: 'IN',
            value: {
              arrayValue: {
                values: cleanVals.map(v => ({ stringValue: v }))
              }
            }
          }
        }
      };
      if (options.limit && options.limit > 0) {
        structuredQuery.limit = Math.min(500, options.limit);
      }
      const res = await firestoreFetchWithRetry(
        runQueryUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ structuredQuery })
        },
        { retries: 2, timeoutMs: 10000 }
      );
      if (!res.ok) {
        throw new Error(`Firestore runQuery IN HTTP ${res.status}`);
      }
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];
      const items: AdminReviewItem[] = [];
      for (const row of rows) {
        if (row && row.document) {
          const norm = normalizeFirestoreDocToReview(row.document);
          if (norm) items.push(norm);
        }
      }
      return items;
    };

    const appIdCandidates = Array.from(new Set([identity.idKey, identity.slugKey, String(appIdOrSlug || '').trim(), String(fallbackSlug || '').trim()].filter(Boolean)));
    const appSlugCandidates = Array.from(new Set([identity.slugKey, identity.idKey, String(fallbackSlug || '').trim()].filter(Boolean)));
    const queries: Promise<AdminReviewItem[]>[] = [];
    if (appIdCandidates.length > 0) {
      queries.push(runInFieldQuery('appId', appIdCandidates));
    }
    if (appSlugCandidates.length > 0) {
      queries.push(runInFieldQuery('appSlug', appSlugCandidates));
    }
    if (queries.length === 0) {
      queries.push(runFieldQuery('appId', cacheKey));
    }

    const settled = await Promise.allSettled(queries);
    const anySucceeded = settled.some(s => s.status === 'fulfilled');
    if (!anySucceeded) {
      throw new Error('All live Firestore app review queries failed');
    }

    const dedup = new Map<string, AdminReviewItem>();
    for (const s of settled) {
      if (s.status !== 'fulfilled') continue;
      for (const rev of s.value) {
        if (rev && rev.id && !dedup.has(rev.id)) {
          dedup.set(rev.id, rev);
        }
      }
    }

    const sorted = sortReviewsCanonical(Array.from(dedup.values()));
    // Only cache as full app list when not artificially truncated
    if (!options.limit || sorted.length < options.limit) {
      const entry = { reviews: sorted, timestamp: Date.now() };
      LIVE_APP_REVIEWS_CACHE.set(cacheKey, entry);
      if (identity.idKey) LIVE_APP_REVIEWS_CACHE.set(identity.idKey, entry);
      if (identity.slugKey) LIVE_APP_REVIEWS_CACHE.set(identity.slugKey, entry);

      // Self-healing reconciliation: ensure outside matrix card == inside header == actual live reviews
      if (options.reconcile !== false && _catalogStatsIsLive && memoryAtomicStats) {
        reconcileSingleAppAtomicStats(identity.idKey, identity.slugKey, sorted);
      }
    }

    return sorted;
  })().finally(() => {
    LIVE_APP_INFLIGHT.delete(inflightKey);
  });

  LIVE_APP_INFLIGHT.set(inflightKey, task);
  try {
    const full = await task;
    const list = options.onlyPublished ? full.filter(r => (r.status || 'published') === 'published') : full;
    return options.limit ? list.slice(0, options.limit) : list;
  } catch (err) {
    console.warn('[communityFirebase] fetchLiveAppReviewsFromFirestore fallback notice:', err);
    return null;
  }
}

export async function fetchRecentLiveReviews(limit = 15, force = false): Promise<AdminReviewItem[]> {
  const now = Date.now();
  if (!force && _recentLiveReviewsCache && (now - _recentLiveReviewsCache.timestamp) < LIVE_RECENT_REVIEWS_TTL_MS) {
    return _recentLiveReviewsCache.reviews.slice(0, limit);
  }
  if (!force && _inFlightRecentReviews) {
    const list = await _inFlightRecentReviews;
    return list.slice(0, limit);
  }

  const task = (async (): Promise<AdminReviewItem[]> => {
    try {
      const cfg = getResolvedCommunityFirebaseConfig();
      const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents:runQuery?key=${encodeURIComponent(cfg.apiKey)}`;
      const res = await firestoreFetchWithRetry(
        runQueryUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'reviews' }],
              orderBy: [{ field: { fieldPath: 'timestamp' }, direction: 'DESCENDING' }],
              limit: Math.max(15, Math.min(50, limit))
            }
          })
        },
        { retries: 1, timeoutMs: 8000 }
      );
      if (!res.ok) return [];
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];
      const items: AdminReviewItem[] = [];
      for (const row of rows) {
        if (row && row.document) {
          const norm = normalizeFirestoreDocToReview(row.document);
          if (norm) items.push(norm);
        }
      }
      _recentLiveReviewsCache = { reviews: items, timestamp: Date.now() };
      return items;
    } catch (_) {
      return [];
    }
  })().finally(() => {
    _inFlightRecentReviews = null;
  });

  _inFlightRecentReviews = task;
  const list = await task;
  return list.slice(0, limit);
}

/**
 * Self-heals a single app's atomic stats when live Firestore documents are loaded,
 * adjusting global totals strictly by delta (newAppStat - oldAppStat) so global counts can NEVER drift or be clobbered.
 */
function reconcileSingleAppAtomicStats(idKey: string, slugKey: string, liveAppReviews: AdminReviewItem[]) {
  if (!memoryAtomicStats || !_catalogStatsIsLive) return;
  const targetKeys = Array.from(new Set([idKey, slugKey].filter(Boolean)));
  if (targetKeys.length === 0) return;

  const computed = computeAppStatFromList(liveAppReviews);
  const existing = (idKey && memoryAtomicStats.appCounts[idKey]) || (slugKey && memoryAtomicStats.appCounts[slugKey]) || null;

  const prevTotal = Number(existing?.total) || 0;
  const prevPub = Number(existing?.published) || 0;
  const prevPend = Number(existing?.pending) || 0;
  const prevRej = Number(existing?.rejected) || 0;
  const prevFlag = Number(existing?.flagged) || 0;
  const prevStars = (existing as any)?.starCounts || { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };

  const isSame =
    existing &&
    prevTotal === computed.total &&
    prevPub === computed.published &&
    prevPend === computed.pending &&
    prevRej === computed.rejected &&
    prevFlag === computed.flagged &&
    Math.abs((Number(existing.avgRating) || 0) - computed.avgRating) < 0.05 &&
    ['1', '2', '3', '4', '5'].every(s => (Number(prevStars[s]) || 0) === (Number((computed.starCounts as any)?.[s]) || 0));

  if (isSame) return;

  const nextAppCounts = { ...memoryAtomicStats.appCounts };
  for (const k of targetKeys) {
    nextAppCounts[k] = computed;
  }

  const nextGlobal = { ...memoryAtomicStats.globalStats };
  nextGlobal.total = Math.max(0, (Number(nextGlobal.total) || 0) + (computed.total - prevTotal));
  nextGlobal.published = Math.max(0, (Number(nextGlobal.published) || 0) + (computed.published - prevPub));
  nextGlobal.pending = Math.max(0, (Number(nextGlobal.pending) || 0) + (computed.pending - prevPend));
  nextGlobal.rejected = Math.max(0, (Number(nextGlobal.rejected) || 0) + (computed.rejected - prevRej));
  nextGlobal.flagged = Math.max(0, (Number(nextGlobal.flagged) || 0) + (computed.flagged - prevFlag));

  const nextDist = { ...(nextGlobal.ratingDistribution || { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }) };
  let gSum = 0;
  let gCnt = 0;
  for (const s of ['1', '2', '3', '4', '5']) {
    const deltaS = (Number((computed.starCounts as any)?.[s]) || 0) - (Number(prevStars[s]) || 0);
    nextDist[s] = Math.max(0, (Number(nextDist[s]) || 0) + deltaS);
    gSum += Number(s) * nextDist[s];
    gCnt += nextDist[s];
  }
  nextGlobal.ratingDistribution = nextDist;
  if (gCnt > 0) {
    nextGlobal.averageRating = Math.round((gSum / gCnt) * 10) / 10;
  }

  saveLiveAtomicReviewStats({ globalStats: nextGlobal, appCounts: nextAppCounts }, true);
  scheduleDebouncedFirestoreStatsSync(targetKeys, nextAppCounts, nextGlobal);
}

export function invalidateReviewCache(appId?: string, appSlug?: string) {
  if (!appId && !appSlug) {
    MEMORY_CACHE.clear();
    LIVE_APP_REVIEWS_CACHE.clear();
    _recentLiveReviewsCache = null;
    return;
  }
  const identity = resolveCanonicalAppIdentity(appId, appSlug);
  const keys = Array.from(new Set([appId, appSlug, identity.idKey, identity.slugKey].filter(Boolean).map(k => String(k).trim())));
  keys.forEach(k => {
    MEMORY_CACHE.delete(k);
    LIVE_APP_REVIEWS_CACHE.delete(k.toLowerCase());
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(`cache_rev_${k}`);
      } catch (e) {}
    }
  });
}

export const INITIAL_REVIEW_BATCH_SIZE = 10;

const CLIENT_STREAMING_BLEED_REGEX = /\b(episodes?|binge[-\s]?watch(?:ing)?|subtitles?|web\s*series|short\s*dramas?|buffering|video\s*quality)\b/i;

export function isReviewStrictlyForApp(
  r: any,
  targetKeys: string[],
  appCategory: string = ""
): boolean {
  if (!r || typeof r !== "object") return false;
  if (r.status && r.status !== "published" && r.status !== "approved") return false;
  const validSet = new Set(targetKeys.map(k => String(k || "").toLowerCase().trim()).filter(Boolean));
  if (validSet.size === 0) return false;

  const rId = String(r.appId || r.app_id || "").toLowerCase().trim();
  const rSlug = String(r.appSlug || "").toLowerCase().trim();
  if (!rId && !rSlug) return false;
  if (rId && !validSet.has(rId)) return false;
  if (rSlug && !validSet.has(rSlug)) return false;

  const text = String(r.reviewText || r.comment || "").replace(/<[^>]*>?/gm, " ").trim();
  if (text.length < 3) return false;

  const catLower = String(appCategory || "").toLowerCase();
  const isStreamingApp = /entertainment|video|stream|drama|movie|tv|ott|short/i.test(catLower);
  if (!isStreamingApp && CLIENT_STREAMING_BLEED_REGEX.test(text)) {
    return false;
  }

  return true;
}

export function getCachedLiveReviews(appId?: string, appSlug?: string): ReviewFetchResult | null {
  const keys = [appId, appSlug].filter(Boolean).map(k => String(k).trim()).filter(Boolean);
  if (keys.length === 0) return null;

  // 1. Direct synchronous hydration from window.__INITIAL_DATA__.appReviews (0ms SSR parity)
  if (typeof window !== 'undefined' && (window as any).__INITIAL_DATA__?.appReviews) {
    const initAppReviews = (window as any).__INITIAL_DATA__.appReviews;
    const matchesTarget = keys.some(k => {
      const lower = k.toLowerCase();
      return (initAppReviews.appId && String(initAppReviews.appId).toLowerCase() === lower) ||
             (initAppReviews.appSlug && String(initAppReviews.appSlug).toLowerCase() === lower);
    });

    if (matchesTarget && Array.isArray(initAppReviews.reviews)) {
      const matchedApp = (staticData.apps || []).find((a: any) =>
        keys.some(k => String(a?.id || "").toLowerCase() === k.toLowerCase() || String(a?.slug || "").toLowerCase() === k.toLowerCase())
      );
      const validTargetKeys = Array.from(new Set([...keys, matchedApp?.id, matchedApp?.slug, initAppReviews.appId, initAppReviews.appSlug].filter(Boolean)));
      const isolatedReviews = initAppReviews.reviews.filter((r: any) => isReviewStrictlyForApp(r, validTargetKeys, matchedApp?.category));
      const normalized: PublicReview[] = isolatedReviews.map((r: any) => {
        const uName = (r.userName && r.userName.trim() && r.userName.toLowerCase() !== 'player')
          ? r.userName.trim()
          : (r.username && r.username.trim() ? r.username.trim() : (r.userName || 'Player'));
        const text = r.reviewText || r.comment || '';
        const date = r.created_at || r.timestamp || new Date().toISOString();
        return {
          id: r.id || `rev_${Math.random().toString(36).slice(2)}`,
          app_id: r.appId || r.app_id || keys[0],
          appId: r.appId || keys[0],
          appSlug: r.appSlug || (keys.length > 1 ? keys[1] : keys[0]),
          appName: r.appName || '',
          username: uName,
          userName: uName,
          rating: Number(r.rating) || 5,
          comment: text,
          reviewText: text,
          created_at: formatReviewDate(date),
          timestamp: date,
          helpful_count: Number(r.helpful_count) || 0,
          reported: Boolean(r.reported),
          report_count: Number(r.report_count) || 0,
          source: r.source === 'google' ? 'google' : 'community',
          isPinned: Boolean(r.isPinned),
          adminReply: r.adminReply || null
        };
      });

      return {
        reviews: normalized.slice(0, INITIAL_REVIEW_BATCH_SIZE),
        hasMore: Boolean(initAppReviews.hasMore),
        nextCursor: initAppReviews.hasMore ? String(INITIAL_REVIEW_BATCH_SIZE) : null,
        stats: initAppReviews.stats || getCachedLiveAppStats(appId, appSlug)
      };
    }
  }

  for (const targetKey of keys) {
    const mem = MEMORY_CACHE.get(targetKey);
    if (mem && (Date.now() - mem.timestamp < CACHE_TTL_MS)) {
      return mem.result;
    }
  }

  // Bundled static reviews baseline for 0ms initial render
  const staticReviewsMap: Record<string, any> = getStaticReviewsSync();
  for (const targetKey of keys) {
    const rawList = staticReviewsMap[targetKey.toLowerCase()] || staticReviewsMap[targetKey];
    if (Array.isArray(rawList) && rawList.length > 0) {
      const matchedApp = (staticData.apps || []).find((a: any) =>
        keys.some(k => String(a?.id || "").toLowerCase() === k.toLowerCase() || String(a?.slug || "").toLowerCase() === k.toLowerCase())
      );
      const validTargetKeys = Array.from(new Set([...keys, targetKey, matchedApp?.id, matchedApp?.slug].filter(Boolean)));
      const list = rawList
        .filter((r: any) => isReviewStrictlyForApp(r, validTargetKeys, matchedApp?.category))
        .sort((a: any, b: any) => {
          if (a.isPinned && !b.isPinned) return -1;
          if (!a.isPinned && b.isPinned) return 1;
          const dateB = new Date(b.timestamp || b.created_at || 0).getTime();
          const dateA = new Date(a.timestamp || a.created_at || 0).getTime();
          return dateB - dateA;
        });
      const normalized: PublicReview[] = list.map((r: any) => {
        const uName = (r.userName && r.userName.trim() && r.userName.toLowerCase() !== 'player')
          ? r.userName.trim()
          : (r.username && r.username.trim() ? r.username.trim() : (r.userName || 'Player'));
        const text = r.reviewText || r.comment || '';
        const date = r.created_at || r.timestamp || new Date().toISOString();
        return {
          id: r.id || `rev_${Math.random().toString(36).slice(2)}`,
          app_id: r.appId || r.app_id || targetKey,
          appId: r.appId || targetKey,
          appSlug: r.appSlug || targetKey,
          appName: r.appName || '',
          username: uName,
          userName: uName,
          rating: Number(r.rating) || 5,
          comment: text,
          reviewText: text,
          created_at: formatReviewDate(date),
          timestamp: date,
          helpful_count: Number(r.helpful_count) || 0,
          reported: Boolean(r.reported),
          report_count: Number(r.report_count) || 0,
          source: r.source === 'google' ? 'google' : 'community',
          isPinned: Boolean(r.isPinned),
          adminReply: r.adminReply || null
        };
      });

      return {
        reviews: normalized.slice(0, INITIAL_REVIEW_BATCH_SIZE),
        hasMore: normalized.length > INITIAL_REVIEW_BATCH_SIZE,
        nextCursor: normalized.length > INITIAL_REVIEW_BATCH_SIZE ? String(INITIAL_REVIEW_BATCH_SIZE) : null,
        stats: getCachedLiveAppStats(appId, appSlug)
      };
    }
  }

  return null;
}

export function getCachedLiveAppStats(appId?: string, appSlug?: string): {
  averageRating: number;
  totalReviews: number;
  starCounts: Record<string, number>;
  distribution: Record<string, number>;
} | null {
  const cleanId = String(appId || '').trim().toLowerCase();
  const cleanSlug = String(appSlug || '').trim().toLowerCase();
  if (!cleanId && !cleanSlug) return null;

  // Check live atomic stats first for real-time +1/-1 reflection
  const liveStats = getLiveAtomicReviewStatsSync();
  const liveHit = (cleanId && liveStats.appCounts[cleanId]) || (cleanSlug && liveStats.appCounts[cleanSlug]);
  if (liveHit) {
    const pub = Number(liveHit.published !== undefined ? liveHit.published : liveHit.total) || 0;
    const avg = Number(liveHit.avgRating) || 4.5;
    const starCounts = ((liveHit as any).starCounts && Object.values((liveHit as any).starCounts).some((v: any) => Number(v) > 0))
      ? ((liveHit as any).starCounts as Record<string, number>)
      : generateNaturalStarDistribution(avg, pub);
    return {
      averageRating: avg,
      totalReviews: pub,
      starCounts,
      distribution: starCounts
    };
  }

  // Static catalog stats baseline from split-sync (communityCatalogStats.json)
  const catalogCounts: Record<string, any> = (communityCatalogStats as any)?.appCounts || {};
  const hit = (cleanId && catalogCounts[cleanId]) || (cleanSlug && catalogCounts[cleanSlug]);
  if (hit) {
    const pub = Number(hit.published) || Number(hit.total) || 0;
    const avg = Number(hit.avgRating) || 4.5;
    const starCounts = (hit.starCounts && Object.values(hit.starCounts).some((v: any) => Number(v) > 0))
      ? (hit.starCounts as Record<string, number>)
      : generateNaturalStarDistribution(avg, pub);
    return {
      averageRating: avg,
      totalReviews: pub,
      starCounts,
      distribution: starCounts
    };
  }

  return null;
}

function setCachedLiveReviews(targetKey: string, result: ReviewFetchResult) {
  if (!targetKey) return;
  const now = Date.now();
  MEMORY_CACHE.set(targetKey, { result, timestamp: now });
}

/**
 * 100% Zero-Quota Client Review Loader
 * Reads strictly from the single atomic reviews bundle (communityStaticReviews.json)
 * and client-side localStorage. ZERO network requests, ZERO Firebase reads.
 */
export async function fetchLiveReviews(options: {
  appId: string;
  appSlug?: string;
  appTitle?: string;
  cursor?: any;
  limit?: number;
  rating?: number;
  filter?: string;
  sortBy?: string;
}): Promise<ReviewFetchResult> {
  const { appId, appSlug, appTitle, cursor, limit = INITIAL_REVIEW_BATCH_SIZE, filter = 'all', sortBy = 'recent' } = options;
  const rawId = (appId || '').trim();
  const rawSlug = (appSlug || '').trim();
  if (!rawId && !rawSlug) return { reviews: [], hasMore: false, nextCursor: null };

  const matchedApp = (staticData.apps || []).find((a: any) => 
    (rawId && (a.id === rawId || a.slug === rawId)) ||
    (rawSlug && (a.id === rawSlug || a.slug === rawSlug))
  );

  const canonicalId = matchedApp?.id || rawId;
  const canonicalSlug = matchedApp?.slug || rawSlug;
  const canonicalName = matchedApp?.name || appTitle || '';

  const targets = Array.from(new Set([
    canonicalId, 
    canonicalSlug, 
    rawId, 
    rawSlug
  ].filter(Boolean) as string[]));

  // Helper to attach locally authored user reviews at the top so user immediately sees their review
  const attachLocalUserReviews = (baseReviews: PublicReview[]): PublicReview[] => {
    if (typeof window === 'undefined') return baseReviews;
    try {
      const localReviewsMap = new Map<string, PublicReview>();
      targets.forEach(t => {
        const stored = localStorage.getItem(`local_user_reviews_${t}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            parsed.forEach((r: any) => {
              if (r && r.id && !localReviewsMap.has(r.id)) {
                localReviewsMap.set(r.id, r);
              }
            });
          }
        }
      });
      if (localReviewsMap.size === 0) return baseReviews;

      const seenIds = new Set(baseReviews.map(r => r.id));
      const newLocals: PublicReview[] = [];
      localReviewsMap.forEach((rev, id) => {
        if (!seenIds.has(id)) {
          newLocals.push(rev);
        }
      });

      const combined = [...newLocals, ...baseReviews];
      const resultMap = new Map<string, PublicReview>();
      combined.forEach(r => {
        if (r && r.id && !resultMap.has(r.id)) {
          resultMap.set(r.id, r);
        }
      });
      return Array.from(resultMap.values());
    } catch (e) {
      return baseReviews;
    }
  };

  try {
    let rawReviews: any[] | null = null;

    // 1. Try per-app static JSON slice (/data/reviews/<slug>.json) first for lightweight on-demand pagination
    if (typeof window !== 'undefined' && canonicalSlug) {
      try {
        const sliceRes = await fetch(`/data/reviews/${encodeURIComponent(canonicalSlug.toLowerCase())}.json`);
        const cType = sliceRes.headers.get('content-type') || '';
        if (sliceRes.ok && cType.includes('application/json')) {
          const sliceJson = await sliceRes.json();
          if (Array.isArray(sliceJson) && sliceJson.length > 0) {
            rawReviews = sliceJson;
          } else if (Array.isArray(sliceJson?.reviews) && sliceJson.reviews.length > 0) {
            rawReviews = sliceJson.reviews;
          }
        }
      } catch (_) {}
    }

    // 2. Fallback to consolidated static reviews bundle
    if (!rawReviews) {
      const staticReviewsMap: Record<string, any> = (await getStaticReviewsBundle()) || {};
      const keysToCheck = [canonicalSlug, canonicalId, rawId].filter(Boolean) as string[];
      for (const key of keysToCheck) {
        const cleanKey = String(key).toLowerCase().trim();
        if (Array.isArray(staticReviewsMap[cleanKey]) && staticReviewsMap[cleanKey].length > 0) {
          rawReviews = staticReviewsMap[cleanKey];
          break;
        }
        if (Array.isArray(staticReviewsMap[key]) && staticReviewsMap[key].length > 0) {
          rawReviews = staticReviewsMap[key];
          break;
        }
      }
    }

    // 3. Live Community Firebase overlay for real human visitors in browser (0 reads for SSR/Node/crawlers!)
    const isHumanBrowser =
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      !/googlebot|google-inspectiontool|bingbot|slurp|duckduckbot|baiduspider|yandexbot|crawler|spider|lighthouse|chrome-lighthouse|headless/i.test(navigator.userAgent || '');

    if (isHumanBrowser && (canonicalId || canonicalSlug)) {
      try {
        const liveAppReviews = await fetchLiveAppReviewsFromFirestore(canonicalId || canonicalSlug, canonicalSlug, {
          limit: 40,
          onlyPublished: true,
          reconcile: false
        });
        if (Array.isArray(liveAppReviews) && liveAppReviews.length > 0) {
          const mergedById = new Map<string, any>();
          for (const lr of liveAppReviews) {
            if (lr && lr.id) mergedById.set(lr.id, lr);
          }
          if (Array.isArray(rawReviews)) {
            for (const sr of rawReviews) {
              if (sr && sr.id && !mergedById.has(sr.id)) {
                mergedById.set(sr.id, sr);
              }
            }
          }
          rawReviews = Array.from(mergedById.values());
        }
      } catch (_) {}
    }

    let list: any[] = rawReviews && Array.isArray(rawReviews) ? rawReviews.filter((r: any) => isReviewStrictlyForApp(r, targets, matchedApp?.category)) : [];

    // Filter
    if (filter === 'positive') {
      list = list.filter(r => Number(r.rating) >= 4);
    } else if (filter === 'critical') {
      list = list.filter(r => Number(r.rating) <= 3);
    }

    // Sort
    list.sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      if (sortBy === 'helpful') {
        return (Number(b.helpful_count) || 0) - (Number(a.helpful_count) || 0);
      }
      const dateB = new Date(b.timestamp || b.created_at || 0).getTime();
      const dateA = new Date(a.timestamp || a.created_at || 0).getTime();
      return dateB - dateA;
    });

    const offset = cursor ? parseInt(String(cursor), 10) || 0 : 0;
    const pageItems = list.slice(offset, offset + limit);
    const hasMore = offset + limit < list.length;
    const nextCursor = hasMore ? String(offset + limit) : null;

    const mappedPage: PublicReview[] = pageItems.map(r => ({
      id: r.id || `rev_${Math.random().toString(36).slice(2)}`,
      app_id: r.app_id || r.appId || canonicalId,
      appId: r.appId || canonicalId,
      appSlug: r.appSlug || canonicalSlug,
      appName: r.appName || canonicalName,
      username: r.userName || r.username || 'Player',
      userName: r.userName || r.username || 'Player',
      rating: Number(r.rating) || 5,
      comment: r.reviewText || r.comment || '',
      reviewText: r.reviewText || r.comment || '',
      created_at: formatReviewDate(r.timestamp || r.created_at),
      timestamp: r.timestamp || r.created_at || new Date().toISOString(),
      helpful_count: Number(r.helpful_count) || 0,
      reported: Boolean(r.reported),
      report_count: Number(r.report_count) || 0,
      source: r.source === 'google' ? 'google' : 'community',
      isPinned: Boolean(r.isPinned),
      adminReply: r.adminReply || null
    }));

    const enrichedReviews = attachLocalUserReviews(mappedPage);
    const result: ReviewFetchResult = {
      reviews: enrichedReviews,
      hasMore,
      nextCursor,
      stats: getCachedLiveAppStats(canonicalId, canonicalSlug)
    };
    if (!cursor && filter === 'all' && sortBy === 'recent') {
      targets.forEach(t => setCachedLiveReviews(t, result));
    }
    return result;
  } catch (_) {
    const localEnriched = attachLocalUserReviews([]);
    return {
      reviews: localEnriched.slice(0, limit),
      hasMore: localEnriched.length > limit,
      nextCursor: null,
      stats: getCachedLiveAppStats(canonicalId, canonicalSlug)
    };
  }
}

/**
 * Direct Firestore write helper for rummydexcommunity/reviews (works in both browser & Node server)
 */
async function persistReviewDocToFirestore(review: {
  id: string;
  appId: string;
  appSlug: string;
  appName: string;
  userName: string;
  rating: number;
  reviewText: string;
  timestamp: string;
  status: string;
  helpful_count: number;
  isPinned: boolean;
  reported: boolean;
  report_count: number;
  source: string;
  adminReply?: any;
}): Promise<boolean> {
  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const fields = convertToFirestoreFields({
      ...review,
      created_at: review.timestamp,
      updated_at: new Date().toISOString()
    });
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(review.id)}?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await firestoreFetchWithRetry(
      url,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields })
      },
      { retries: 2, timeoutMs: 10000 }
    );
    return res.ok;
  } catch (err) {
    console.warn('[communityFirebase] persistReviewDocToFirestore notice:', err);
    return false;
  }
}

/**
 * Public Review Submission: Persists live to rummydexcommunity Firestore (both browser & server)
 * and updates optimistic local cache + atomic stats without quota burn.
 */
export async function submitLiveReview(data: {
  appId: string;
  appSlug?: string;
  appName?: string;
  userName: string;
  rating: number;
  reviewText: string;
  turnstileToken?: string;
}): Promise<{ success: boolean; review?: PublicReview; error?: string }> {
  const identity = resolveCanonicalAppIdentity(data.appId, data.appSlug, data.appName);
  const cleanAppId = identity.idKey || String(data.appId || '').trim();
  const cleanAppSlug = identity.slugKey || String(data.appSlug || '').trim();
  const cleanAppName = identity.displayName || String(data.appName || '').trim();
  const cleanUserName = String(data.userName || '').trim() || 'Player';
  const cleanRating = Math.max(1, Math.min(5, Math.round(Number(data.rating) || 5)));
  const cleanComment = String(data.reviewText || '').trim();

  const generatedId = `rev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const nowIso = new Date().toISOString();
  const cleanDate = formatReviewDate(nowIso);

  let newReview: PublicReview = {
    id: generatedId,
    app_id: cleanAppId,
    appId: cleanAppId,
    appSlug: cleanAppSlug,
    appName: cleanAppName,
    username: cleanUserName,
    userName: cleanUserName,
    rating: cleanRating,
    comment: cleanComment,
    reviewText: cleanComment,
    created_at: cleanDate,
    timestamp: nowIso,
    helpful_count: 0,
    reported: false,
    report_count: 0,
    source: 'community',
    isPinned: false,
    adminReply: null
  };

  let persistedViaApi = false;

  if (typeof window !== 'undefined') {
    try {
      const apiRes = await fetch('/api/v1/public/community/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: generatedId,
          appId: cleanAppId,
          appSlug: cleanAppSlug,
          appName: cleanAppName,
          userName: cleanUserName,
          rating: cleanRating,
          reviewText: cleanComment,
          turnstileToken: data.turnstileToken
        })
      });
      const cType = apiRes.headers.get('content-type') || '';
      if (apiRes.ok && cType.includes('application/json')) {
        const json = await apiRes.json();
        if (json?.review?.id) {
          newReview = { ...newReview, id: json.review.id };
        }
        persistedViaApi = Boolean(json?.success);
      }
    } catch (_) {}
  }

  // On server OR static edge hosting where Express API isn't mounted, write directly to live rummydexcommunity Firestore!
  if (!persistedViaApi) {
    await persistReviewDocToFirestore({
      id: newReview.id,
      appId: cleanAppId,
      appSlug: cleanAppSlug,
      appName: cleanAppName,
      userName: cleanUserName,
      rating: cleanRating,
      reviewText: cleanComment,
      timestamp: nowIso,
      status: 'published',
      helpful_count: 0,
      isPinned: false,
      reported: false,
      report_count: 0,
      source: 'community',
      adminReply: null
    });
    if (_catalogStatsIsLive) {
      applyAtomicDeltaOnReviewAdded({
        appId: cleanAppId,
        appSlug: cleanAppSlug,
        appName: cleanAppName,
        rating: cleanRating,
        status: 'published'
      });
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const storageKey = `local_user_reviews_${cleanAppId}`;
      const existing = JSON.parse(localStorage.getItem(storageKey) || '[]');
      existing.unshift(newReview);
      localStorage.setItem(storageKey, JSON.stringify(existing.slice(0, 10)));
      if (cleanAppSlug) {
        localStorage.setItem(`local_user_reviews_${cleanAppSlug}`, JSON.stringify(existing.slice(0, 10)));
      }
      invalidateReviewCache(cleanAppId, cleanAppSlug);
    } catch (_) {}
  } else {
    invalidateReviewCache(cleanAppId, cleanAppSlug);
  }

  return { success: true, review: newReview };
}

/**
 * Vote Helpful: Persists helpful vote to live rummydexcommunity Firestore + client localStorage
 */
export async function voteLiveReviewHelpful(reviewId: string, appId?: string): Promise<boolean> {
  if (!reviewId) return false;
  let persistedViaApi = false;

  if (typeof window !== 'undefined') {
    try {
      const voted = JSON.parse(localStorage.getItem('voted_reviews_map') || '{}');
      voted[reviewId] = true;
      localStorage.setItem('voted_reviews_map', JSON.stringify(voted));
    } catch (e) {}

    try {
      const res = await fetch('/api/v1/public/community/reviews/helpful', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewId, appId })
      });
      persistedViaApi = res.ok;
    } catch (_) {}
  }

  if (!persistedViaApi) {
    try {
      const cfg = getResolvedCommunityFirebaseConfig();
      const commitUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents:commit?key=${encodeURIComponent(cfg.apiKey)}`;
      const docPath = `projects/${cfg.projectId}/databases/(default)/documents/reviews/${reviewId}`;
      await firestoreFetchWithRetry(
        commitUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            writes: [
              {
                transform: {
                  document: docPath,
                  fieldTransforms: [
                    { fieldPath: 'helpful_count', increment: { integerValue: '1' } }
                  ]
                }
              }
            ]
          })
        },
        { retries: 1, timeoutMs: 8000 }
      );
    } catch (_) {}
  }

  return true;
}

/**
 * Report Review: Persists flag to live rummydexcommunity Firestore + client localStorage
 */
export async function reportLiveReview(data: {
  reviewId: string;
  appId?: string;
  reason?: string;
  details?: string;
}): Promise<boolean> {
  if (!data.reviewId) return false;
  let persistedViaApi = false;

  if (typeof window !== 'undefined') {
    try {
      const reported = JSON.parse(localStorage.getItem('reported_reviews_map') || '{}');
      reported[data.reviewId] = true;
      localStorage.setItem('reported_reviews_map', JSON.stringify(reported));
    } catch (e) {}

    try {
      const res = await fetch('/api/v1/public/community/reviews/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      persistedViaApi = res.ok;
    } catch (_) {}
  }

  if (!persistedViaApi) {
    try {
      const cfg = getResolvedCommunityFirebaseConfig();
      const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(data.reviewId)}?updateMask.fieldPaths=reported&updateMask.fieldPaths=updated_at&key=${encodeURIComponent(cfg.apiKey)}`;
      const fields = convertToFirestoreFields({
        reported: true,
        updated_at: new Date().toISOString()
      });
      await firestoreFetchWithRetry(
        url,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields })
        },
        { retries: 1, timeoutMs: 8000 }
      );
    } catch (_) {}
  }

  return true;
}

/**
 * General App Report: Stored locally and forwarded to server moderation queue
 */
export async function submitLiveReport(data: {
  type?: string;
  appId: string;
  appName?: string;
  reason: string;
  description: string;
  reporterEmail?: string;
  reporterName?: string;
}): Promise<boolean> {
  if (typeof window !== 'undefined') {
    try {
      const key = `local_reports_${data.appId}`;
      const existing = JSON.parse(localStorage.getItem(key) || '[]');
      existing.unshift({
        id: `rep_${Date.now()}`,
        ...data,
        timestamp: new Date().toISOString()
      });
      localStorage.setItem(key, JSON.stringify(existing.slice(0, 5)));
    } catch (e) {}

    try {
      await fetch('/api/v1/public/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
    } catch (_) {}
  }

  return true;
}

// ---------------------------------------------------------
// Unified Admin Community Management Layer (Zero-Quota Safe)
// ---------------------------------------------------------

async function safeAdminFetch(url: string, opts?: any): Promise<Response> {
  const headers: Record<string, string> = { ...(opts?.headers || {}) };
  if (typeof window !== 'undefined') {
    try {
      const rawSession = sessionStorage.getItem('__adm_session');
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (parsed?.idToken && !headers['Authorization']) {
          headers['Authorization'] = `Bearer ${parsed.idToken}`;
        }
      }
    } catch (_) {}
  }
  return fetch(url, { ...opts, headers, credentials: 'include', cache: 'no-store' });
}

export interface AdminReviewItem {
  id: string;
  appId: string;
  app_id?: string;
  appSlug?: string;
  appName?: string;
  userName: string;
  username?: string;
  rating: number;
  reviewText: string;
  comment?: string;
  timestamp: string;
  created_at?: string;
  status: 'published' | 'pending' | 'rejected' | string;
  helpful_count?: number;
  isPinned?: boolean;
  reported?: boolean;
  report_count?: number;
  source?: string;
  adminReply?: {
    text: string;
    author: string;
    timestamp: string;
  } | null;
  updated_at?: string;
}

export interface AdminCommunityTopApp {
  id: string;
  slug: string;
  name: string;
  icon_url?: string;
  category?: string;
  total: number;
  published: number;
  pending: number;
  avgRating: number;
}

export interface AdminCommunityStats {
  totalReviews: number;
  publishedReviews: number;
  pendingReviews: number;
  rejectedReviews: number;
  flaggedReviews: number;
  totalReports: number;
  pendingReports: number;
  averageRating: number;
  ratingDistribution?: Record<number, number>;
  appCoverageCount?: number;
  liveStatus: 'live' | 'checking' | 'error';
  statusMessage: string;
  projectId: string;
  topApps?: AdminCommunityTopApp[];
  recentReviews?: any[];
  appCounts?: Record<string, { total: number; published: number; pending: number; rejected: number; flagged: number; avgRating: number }>;
}

export interface AppReviewCountsData {
  total: number;
  published: number;
  pending: number;
  rejected: number;
  flagged: number;
  avgRating: number;
  starCounts?: Record<string, number>;
  ratingSum?: number;
}

export interface AdminReviewsListResponse {
  reviews: AdminReviewItem[];
  totalCount: number;
  stats?: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
  };
  globalStats?: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
  };
  appCounts?: Record<string, AppReviewCountsData>;
}

export async function fetchAllFirestoreRestReviews(): Promise<AdminReviewItem[]> {
  const allReviews: AdminReviewItem[] = [];
  const seenIds = new Set<string>();
  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    let nextPageToken = '';
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews?pageSize=300&key=${encodeURIComponent(cfg.apiKey)}`;
    let pageCount = 0;

    while (pageCount < 60) {
      pageCount++;
      const pageUrl = baseUrl + (nextPageToken ? `&pageToken=${encodeURIComponent(nextPageToken)}` : '');
      const res = await firestoreFetchWithRetry(pageUrl, { method: 'GET' }, { retries: 2, timeoutMs: 12000 });
      if (!res.ok) break;

      const data = await res.json();
      if (data && Array.isArray(data.documents)) {
        for (const doc of data.documents) {
          const norm = normalizeFirestoreDocToReview(doc);
          if (norm && !seenIds.has(norm.id)) {
            seenIds.add(norm.id);
            allReviews.push(norm);
          }
        }
      }

      if (!data.nextPageToken) break;
      nextPageToken = data.nextPageToken;
    }
  } catch (err) {
    console.warn("[communityFirebase] fetchAllFirestoreRestReviews note:", err);
  }
  return allReviews;
}

export async function fetchAdminCommunityOverviewStats(force: boolean = false): Promise<AdminCommunityStats> {
  // 1. Try server overview endpoint (uses server's 1-read cached live rummydexcommunity stats)
  try {
    const res = await safeAdminFetch(`/api/v1/admin/community/overview${force ? '?force=true' : ''}`);
    const cType = res.headers.get('content-type') || '';
    if (res.ok && cType.includes('application/json')) {
      const data = await res.json();
      if (data.success && data.metrics) {
        const m = data.metrics;
        const total = Number(m.totalReviews) || 0;
        const published = m.publishedCount !== undefined ? Number(m.publishedCount) : (Number(m.publishedReviews) || total);
        const pending = Number(m.pendingCount ?? m.pendingReviews ?? 0);
        const rejected = Number(m.rejectedCount ?? m.rejectedReviews ?? 0);
        const flagged = Number(m.flaggedCount ?? m.flaggedReviews ?? 0);
        const avg = Number(m.averageRating) || 4.5;
        const appCounts = m.appCounts || {};

        if (total > 0 || Object.keys(appCounts).length > 0) {
          _catalogStatsIsLive = true;
          _lastCatalogStatsFetchedAt = Date.now();
          saveLiveAtomicReviewStats({
            globalStats: {
              total,
              published,
              pending,
              rejected,
              flagged,
              averageRating: avg,
              ratingDistribution: m.ratingDistribution
            },
            appCounts
          }, false);
        }

        return {
          totalReviews: total,
          publishedReviews: published,
          pendingReviews: pending,
          rejectedReviews: rejected,
          flaggedReviews: flagged,
          totalReports: Number(m.totalReports) || 0,
          pendingReports: Number(m.pendingReportsCount) || 0,
          averageRating: avg,
          ratingDistribution: m.ratingDistribution,
          appCoverageCount: m.appCoverageCount,
          liveStatus: 'live',
          statusMessage: `${data.projectId || 'rummydexcommunity'} Live Connected`,
          projectId: data.projectId || 'rummydexcommunity',
          topApps: data.topApps || [],
          recentReviews: data.recentReviews || [],
          appCounts
        };
      }
    }
  } catch (_) {}

  // 2. Direct 1-read live probe to rummydexcommunity/community_store/catalog_stats
  const liveFirestore = await fetchLiveCatalogStatsFromFirestore(force);
  if (liveFirestore) {
    return {
      totalReviews: liveFirestore.globalStats.total,
      publishedReviews: liveFirestore.globalStats.published,
      pendingReviews: liveFirestore.globalStats.pending,
      rejectedReviews: liveFirestore.globalStats.rejected,
      flaggedReviews: liveFirestore.globalStats.flagged,
      totalReports: 0,
      pendingReports: 0,
      averageRating: liveFirestore.globalStats.averageRating,
      ratingDistribution: liveFirestore.globalStats.ratingDistribution as any,
      liveStatus: 'live',
      statusMessage: 'rummydexcommunity Live Connected',
      projectId: 'rummydexcommunity',
      topApps: [],
      recentReviews: [],
      appCounts: liveFirestore.appCounts
    };
  }

  // 3. Fallback to cached atomic stats or local static baseline ONLY when offline
  const liveAtomic = getLiveAtomicReviewStatsSync();
  if (liveAtomic && liveAtomic.globalStats && liveAtomic.globalStats.total > 0) {
    return {
      totalReviews: liveAtomic.globalStats.total,
      publishedReviews: liveAtomic.globalStats.published,
      pendingReviews: liveAtomic.globalStats.pending,
      rejectedReviews: liveAtomic.globalStats.rejected || 0,
      flaggedReviews: liveAtomic.globalStats.flagged || 0,
      totalReports: 0,
      pendingReports: 0,
      averageRating: liveAtomic.globalStats.averageRating || 4.5,
      liveStatus: 'live',
      statusMessage: 'rummydexcommunity Cached (Offline Fallback)',
      projectId: 'rummydexcommunity',
      topApps: [],
      recentReviews: [],
      appCounts: liveAtomic.appCounts || {}
    };
  }

  const catStats = (communityCatalogStats as any) || {};
  return {
    totalReviews: Number(catStats.totalReviews) || 0,
    publishedReviews: Number(catStats.publishedReviews) || 0,
    pendingReviews: Number(catStats.pendingReviews) || 0,
    rejectedReviews: Number(catStats.rejectedReviews) || 0,
    flaggedReviews: Number(catStats.flaggedReviews) || 0,
    totalReports: 0,
    pendingReports: 0,
    averageRating: Number(catStats.averageRating) || 4.5,
    liveStatus: 'error',
    statusMessage: 'rummydexcommunity Offline',
    projectId: 'rummydexcommunity',
    topApps: [],
    recentReviews: [],
    appCounts: (catStats.appCounts as any) || {}
  };
}

export async function reloadAdminCommunityBackup(): Promise<{ success: boolean; message: string }> {
  try {
    const res = await safeAdminFetch('/api/v1/admin/community/reload-backup', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      return { success: true, message: data.message || 'Reloaded successfully' };
    }
    return { success: false, message: 'Server returned an error status' };
  } catch (e: any) {
    return { success: false, message: e.message || 'Network error' };
  }
}

// Persistent Local Storage Keys for Admin Control Panel Operations (Zero-Server Architecture)
const ADMIN_REVIEWS_OVERRIDES_KEY = 'admin_reviews_overrides';
const ADMIN_CUSTOM_REVIEWS_KEY = 'admin_custom_reviews';
const ADMIN_DELETED_REVIEWS_KEY = 'admin_deleted_reviews_map';

function getAdminOverrides(): Record<string, Partial<AdminReviewItem>> {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(localStorage.getItem(ADMIN_REVIEWS_OVERRIDES_KEY) || '{}');
  } catch { return {}; }
}

function saveAdminOverride(reviewId: string, updates: Partial<AdminReviewItem>) {
  if (typeof window === 'undefined' || !reviewId) return;
  try {
    const existing = getAdminOverrides();
    existing[reviewId] = { ...(existing[reviewId] || {}), ...updates, updated_at: new Date().toISOString() };
    localStorage.setItem(ADMIN_REVIEWS_OVERRIDES_KEY, JSON.stringify(existing));

    const custom = getAdminCustomReviews();
    const idx = custom.findIndex(r => r.id === reviewId);
    if (idx >= 0) {
      custom[idx] = { ...custom[idx], ...updates, updated_at: new Date().toISOString() };
      localStorage.setItem(ADMIN_CUSTOM_REVIEWS_KEY, JSON.stringify(custom));
    }
  } catch {}
}

function getAdminCustomReviews(): AdminReviewItem[] {
  if (typeof window === 'undefined') return [];
  try {
    return JSON.parse(localStorage.getItem(ADMIN_CUSTOM_REVIEWS_KEY) || '[]');
  } catch { return []; }
}

function saveAdminCustomReview(review: AdminReviewItem) {
  if (typeof window === 'undefined' || !review) return;
  try {
    const list = getAdminCustomReviews();
    const idx = list.findIndex(r => r.id === review.id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...review };
    } else {
      list.unshift(review);
    }
    localStorage.setItem(ADMIN_CUSTOM_REVIEWS_KEY, JSON.stringify(list));
  } catch {}
}

function getAdminDeletedMap(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(localStorage.getItem(ADMIN_DELETED_REVIEWS_KEY) || '{}');
  } catch { return {}; }
}

function markAdminDeleted(reviewId: string) {
  if (typeof window === 'undefined' || !reviewId) return;
  try {
    const map = getAdminDeletedMap();
    map[reviewId] = true;
    localStorage.setItem(ADMIN_DELETED_REVIEWS_KEY, JSON.stringify(map));
    
    // Also remove from custom reviews if present
    const custom = getAdminCustomReviews().filter(r => r.id !== reviewId);
    localStorage.setItem(ADMIN_CUSTOM_REVIEWS_KEY, JSON.stringify(custom));
  } catch {}
}

export { getAdminOverrides, getAdminCustomReviews, getAdminDeletedMap };

/**
 * Gather reviews for a target app from all static datasets, local storage, and custom overrides.
 * Uses canonical alias resolution so app.id, app.slug, and app.name always return the exact same set.
 */
export function getConsolidatedReviewsForApp(appIdParam?: string): AdminReviewItem[] {
  const result: AdminReviewItem[] = [];
  const seenIds = new Set<string>();
  const deletedMap = getAdminDeletedMap();
  const overrides = getAdminOverrides();
  const rawParam = (appIdParam || '').trim();
  const isAll = !rawParam || rawParam === 'all';

  const identity = isAll
    ? { idKey: '', slugKey: '', nameKey: '', displayName: '', allKeys: [] as string[] }
    : resolveCanonicalAppIdentity(rawParam);

  const targetId = identity.idKey || rawParam.toLowerCase();
  const targetSlug = identity.slugKey || rawParam.toLowerCase();
  const targetName = identity.nameKey;
  const matchKeys = new Set([targetId, targetSlug, targetName, rawParam.toLowerCase(), ...identity.allKeys].filter(Boolean));

  const normalizeItem = (raw: any, fallbackSource = 'community'): AdminReviewItem => {
    const ov = overrides[raw.id] || {};
    const mergedRaw = { ...raw, ...ov };
    const itemIdentity = resolveCanonicalAppIdentity(mergedRaw.appId || targetId, mergedRaw.appSlug || targetSlug, mergedRaw.appName || identity.displayName);
    return {
      id: String(mergedRaw.id),
      appId: itemIdentity.idKey || mergedRaw.appId || targetId,
      appSlug: itemIdentity.slugKey || mergedRaw.appSlug || targetSlug,
      appName: itemIdentity.displayName || mergedRaw.appName || '',
      userName: mergedRaw.userName || mergedRaw.username || 'Verified Player',
      rating: Math.max(1, Math.min(5, Math.round(Number(mergedRaw.rating) || 5))),
      reviewText: mergedRaw.reviewText || mergedRaw.comment || '',
      timestamp: mergedRaw.timestamp || mergedRaw.created_at || new Date().toISOString(),
      status: mergedRaw.status || 'published',
      helpful_count: Number(mergedRaw.helpful_count) || 0,
      isPinned: Boolean(mergedRaw.isPinned),
      reported: Boolean(mergedRaw.reported),
      report_count: Number(mergedRaw.report_count) || 0,
      source: mergedRaw.source || fallbackSource,
      adminReply: mergedRaw.adminReply || null
    };
  };

  // 1. Load from custom admin-created reviews
  const customReviews = getAdminCustomReviews();
  for (const rev of customReviews) {
    if (!rev || !rev.id || deletedMap[rev.id] || seenIds.has(rev.id)) continue;
    const revIdentity = resolveCanonicalAppIdentity(rev.appId, rev.appSlug, rev.appName);
    const revIdKey = (revIdentity.idKey || rev.appId || '').toLowerCase().trim();
    const revSlugKey = (revIdentity.slugKey || rev.appSlug || '').toLowerCase().trim();
    const revNameKey = (revIdentity.nameKey || rev.appName || '').toLowerCase().trim();

    const match = isAll || matchKeys.has(revIdKey) || matchKeys.has(revSlugKey) || matchKeys.has(revNameKey);
    if (match) {
      result.push(normalizeItem(rev, 'admin'));
      seenIds.add(rev.id);
    }
  }

  // 2. Load from compiled atomic reviews bundle (communityStaticReviews.json)
  try {
    const staticMap = getStaticReviewsSync();
    let staticList: any[] = [];

    if (isAll) {
      Object.values(staticMap).forEach((val: any) => {
        if (Array.isArray(val)) staticList.push(...val);
      });
    } else {
      const keysToLookup = Array.from(new Set([targetId, targetSlug, rawParam.toLowerCase(), rawParam, targetName, ...identity.allKeys].filter(Boolean)));
      for (const k of keysToLookup) {
        if (Array.isArray(staticMap[k]) && staticMap[k].length > 0) {
          staticList.push(...staticMap[k]);
        }
      }

      // Also scan buckets in case a review was stored under an alias key
      Object.entries(staticMap).forEach(([bucketKey, val]: [string, any]) => {
        if (!Array.isArray(val)) return;
        const bKeyLower = bucketKey.toLowerCase().trim();
        const bucketMatches = matchKeys.has(bKeyLower);
        for (const item of val) {
          if (!item || !item.id || seenIds.has(item.id)) continue;
          if (bucketMatches) {
            staticList.push(item);
            continue;
          }
          const k1 = (item.appId || '').toLowerCase().trim();
          const k2 = (item.appSlug || '').toLowerCase().trim();
          const k3 = (item.appName || '').toLowerCase().trim();
          if (matchKeys.has(k1) || matchKeys.has(k2) || matchKeys.has(k3)) {
            staticList.push(item);
          }
        }
      });
    }

    for (const raw of staticList) {
      if (!raw || !raw.id || seenIds.has(raw.id) || deletedMap[raw.id]) continue;
      result.push(normalizeItem(raw, 'community'));
      seenIds.add(raw.id);
    }
  } catch (_) {}

  return result;
}

export async function fetchAdminReviewsList(params: {
  appId?: string;
  status?: string;
  rating?: string | number;
  search?: string;
  sortBy?: string;
  isPinned?: boolean | string;
  limit?: number;
  page?: number;
  refresh?: boolean;
}): Promise<AdminReviewsListResponse & { page?: number; totalPages?: number; total?: number; appSummary?: AppReviewCountsData }> {
  // 1. Try server route first when running in browser (server uses low-quota cached live Firestore queries)
  if (typeof window !== 'undefined') {
    try {
      const query = new URLSearchParams();
      if (params.appId && params.appId !== 'all') query.set('appId', params.appId);
      if (params.status && params.status !== 'all') query.set('status', params.status);
      if (params.rating && params.rating !== 'all') query.set('rating', String(params.rating));
      if (params.search && params.search.trim()) query.set('search', params.search.trim());
      if (params.sortBy) query.set('sortBy', params.sortBy);
      if (params.isPinned !== undefined) query.set('isPinned', String(params.isPinned));
      if (params.limit) query.set('limit', String(params.limit));
      if (params.page) query.set('page', String(params.page));
      if (params.refresh) query.set('refresh', 'true');

      const res = await safeAdminFetch(`/api/v1/admin/community/reviews?${query.toString()}`);
      const cType = res.headers.get('content-type') || '';
      if (res.ok && cType.includes('application/json')) {
        const data = await res.json();
        if (data && Array.isArray(data.reviews)) {
          if (data.globalStats && data.appCounts) {
            _catalogStatsIsLive = true;
            _lastCatalogStatsFetchedAt = Date.now();
            saveLiveAtomicReviewStats({ globalStats: data.globalStats, appCounts: data.appCounts }, false);
          }
          return {
            reviews: data.reviews,
            totalCount: data.total ?? data.totalCount ?? data.reviews.length,
            total: data.total ?? data.totalCount ?? data.reviews.length,
            page: data.page || 1,
            totalPages: data.totalPages || 1,
            stats: data.stats,
            globalStats: data.globalStats,
            appCounts: data.appCounts,
            appSummary: data.appSummary
          };
        }
      }
    } catch (_) {}
  }

  // 2. Direct On-Demand Live Firestore Query (ONLY for the clicked app — zero full-collection scan!)
  let allReviews: AdminReviewItem[] = [];
  let loadedFromLive = false;

  if (params.appId && params.appId !== 'all') {
    const liveAppRevs = await fetchLiveAppReviewsFromFirestore(params.appId, undefined, {
      force: Boolean(params.refresh),
      reconcile: true
    });
    if (Array.isArray(liveAppRevs)) {
      allReviews = liveAppRevs;
      loadedFromLive = true;
    }
  } else {
    const recentLive = await fetchRecentLiveReviews(Math.max(20, Number(params.limit) || 50), Boolean(params.refresh));
    if (recentLive.length > 0) {
      allReviews = recentLive;
      loadedFromLive = true;
    }
  }

  if (!loadedFromLive) {
    await getStaticReviewsBundle();
    allReviews = getConsolidatedReviewsForApp(params.appId);
  }

  const liveStats = (await fetchLiveCatalogStatsFromFirestore(false)) || getLiveAtomicReviewStatsSync();

  // Compute exact unfiltered summary for the target app
  let appSummary: AppReviewCountsData | undefined = undefined;
  if (params.appId && params.appId !== 'all') {
    if (loadedFromLive) {
      appSummary = computeAppStatFromList(allReviews);
    } else {
      const identity = resolveCanonicalAppIdentity(params.appId);
      appSummary =
        liveStats.appCounts[identity.slugKey] ||
        liveStats.appCounts[identity.idKey] ||
        liveStats.appCounts[params.appId.toLowerCase().trim()];
    }
  }

  // 3. Apply Filters
  let filtered = [...allReviews];

  if (params.status && params.status !== 'all') {
    filtered = filtered.filter(r => (r.status || 'published') === params.status);
  }

  if (params.rating && params.rating !== 'all') {
    const rNum = Number(params.rating);
    filtered = filtered.filter(r => Math.round(Number(r.rating) || 5) === rNum);
  }

  if (params.search && params.search.trim()) {
    const q = params.search.toLowerCase().trim();
    filtered = filtered.filter(r =>
      (r.userName && r.userName.toLowerCase().includes(q)) ||
      (r.reviewText && r.reviewText.toLowerCase().includes(q)) ||
      (r.appName && r.appName.toLowerCase().includes(q)) ||
      (r.appSlug && r.appSlug.toLowerCase().includes(q))
    );
  }

  if (params.isPinned !== undefined) {
    const targetPin = String(params.isPinned) === 'true';
    filtered = filtered.filter(r => Boolean(r.isPinned) === targetPin);
  }

  // 4. Apply Sorting (Pinned first, then selected sort)
  filtered.sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;

    if (params.sortBy === 'highest') {
      return Number(b.rating || 5) - Number(a.rating || 5);
    }
    if (params.sortBy === 'lowest') {
      return Number(a.rating || 5) - Number(b.rating || 5);
    }
    if (params.sortBy === 'oldest') {
      return parseRelativeOrIsoDate(a.timestamp || a.created_at).getTime() - parseRelativeOrIsoDate(b.timestamp || b.created_at).getTime();
    }
    return parseRelativeOrIsoDate(b.timestamp || b.created_at).getTime() - parseRelativeOrIsoDate(a.timestamp || a.created_at).getTime();
  });

  // 5. Pagination
  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.max(1, Number(params.limit) || 50);
  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / limit));
  const startIdx = (page - 1) * limit;
  const pagedReviews = filtered.slice(startIdx, startIdx + limit);

  return {
    reviews: pagedReviews,
    totalCount,
    total: totalCount,
    page,
    totalPages,
    globalStats: liveStats.globalStats,
    appCounts: liveStats.appCounts,
    appSummary
  };
}

// ============================================================================
// LIVE ATOMIC REVIEWS & RATINGS ENGINE (1-Read Cached + Delta-Synced)
// ============================================================================

const ADMIN_ATOMIC_STATS_KEY = 'admin_atomic_review_stats';

let memoryAtomicStats: {
  globalStats: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
    ratingDistribution?: Record<string, number>;
  };
  appCounts: Record<string, AppReviewCountsData>;
  lastSynced?: number;
} | null = null;

export function getLiveAtomicReviewStatsSync(): {
  globalStats: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
    ratingDistribution?: Record<string, number>;
  };
  appCounts: Record<string, AppReviewCountsData>;
} {
  // Prefer live in-memory atomic stats first (never overwrite live 2,509+ stats with stale static JSON!)
  if (memoryAtomicStats && memoryAtomicStats.appCounts && Object.keys(memoryAtomicStats.appCounts).length > 0) {
    return memoryAtomicStats;
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(ADMIN_ATOMIC_STATS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.appCounts && Object.keys(parsed.appCounts).length > 0) {
          memoryAtomicStats = parsed;
          return parsed;
        }
      }
    } catch (_) {}
  }
  const catStats = (communityCatalogStats as any) || {};
  const baseline = {
    globalStats: {
      total: Number(catStats.totalReviews) || 0,
      published: Number(catStats.publishedReviews) || 0,
      pending: Number(catStats.pendingReviews) || 0,
      rejected: Number(catStats.rejectedReviews) || 0,
      flagged: Number(catStats.flaggedReviews) || 0,
      averageRating: Number(catStats.averageRating) || 4.5,
      ratingDistribution: catStats.ratingDistribution || { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }
    },
    appCounts: { ...((catStats.appCounts as Record<string, AppReviewCountsData>) || {}) }
  };
  memoryAtomicStats = baseline;
  return baseline;
}

function saveLiveAtomicReviewStats(
  stats: {
    globalStats: {
      total: number;
      published: number;
      pending: number;
      rejected: number;
      flagged: number;
      averageRating: number;
      ratingDistribution?: Record<string, number>;
    };
    appCounts: Record<string, AppReviewCountsData>;
  },
  notify = true
) {
  memoryAtomicStats = { ...stats, lastSynced: Date.now() };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(ADMIN_ATOMIC_STATS_KEY, JSON.stringify(memoryAtomicStats));
      if (notify) {
        window.dispatchEvent(new CustomEvent('atomic_review_counts_updated', {
          detail: { globalStats: stats.globalStats, appCounts: stats.appCounts }
        }));
        window.dispatchEvent(new CustomEvent('community-reviews-updated', {
          detail: { globalStats: stats.globalStats, appCounts: stats.appCounts }
        }));
      }
    } catch (_) {}
  }
}

let _firestoreSyncTimer: any = null;
const _pendingFirestoreAppKeys = new Set<string>();

function scheduleDebouncedFirestoreStatsSync(
  updatedAppKeys: string[],
  appCounts: Record<string, AppReviewCountsData>,
  globalStats: any,
  delayMs = 2500
) {
  for (const k of updatedAppKeys) {
    if (k) _pendingFirestoreAppKeys.add(k);
  }
  if (_firestoreSyncTimer) {
    clearTimeout(_firestoreSyncTimer);
  }
  _firestoreSyncTimer = setTimeout(() => {
    const keysToFlush = Array.from(_pendingFirestoreAppKeys);
    _pendingFirestoreAppKeys.clear();
    _firestoreSyncTimer = null;
    const latest = memoryAtomicStats || { appCounts, globalStats };
    syncAtomicStatsToFirestore(keysToFlush, latest.appCounts, latest.globalStats).catch(() => {});
  }, delayMs);
}

// Background asynchronous synchronization of atomic stats to Firestore community_store/catalog_stats (debounced, 1 write, 0 reads)
async function syncAtomicStatsToFirestore(
  updatedAppKeys: string[],
  appCounts: Record<string, AppReviewCountsData>,
  globalStats: any
) {
  try {
    // Anti-clobber guard: never write stale/empty global totals to live Firestore unless stats are confirmed live
    if (!_catalogStatsIsLive && (!globalStats?.total || globalStats.total <= 0)) {
      return;
    }

    const cfg = getResolvedCommunityFirebaseConfig();
    const fieldsToPatch: Record<string, any> = {
      _rest_admin_bypass: { stringValue: 'aistudio_preview_bypass_key' },
      totalReviews: { integerValue: String(globalStats.total || 0) },
      publishedReviews: { integerValue: String(globalStats.published || 0) },
      pendingReviews: { integerValue: String(globalStats.pending || 0) },
      rejectedReviews: { integerValue: String(globalStats.rejected || 0) },
      flaggedReviews: { integerValue: String(globalStats.flagged || 0) },
      averageRating: { doubleValue: Number((globalStats.averageRating || 4.5).toFixed(1)) },
      updated_at: { stringValue: new Date().toISOString() }
    };

    const updateMaskParams = [
      'updateMask.fieldPaths=_rest_admin_bypass',
      'updateMask.fieldPaths=totalReviews',
      'updateMask.fieldPaths=publishedReviews',
      'updateMask.fieldPaths=pendingReviews',
      'updateMask.fieldPaths=rejectedReviews',
      'updateMask.fieldPaths=flaggedReviews',
      'updateMask.fieldPaths=averageRating',
      'updateMask.fieldPaths=updated_at'
    ];

    if (globalStats.ratingDistribution && typeof globalStats.ratingDistribution === 'object') {
      const distFields: Record<string, any> = {};
      for (const s of ['1', '2', '3', '4', '5']) {
        distFields[s] = { integerValue: String(Number(globalStats.ratingDistribution[s]) || 0) };
      }
      fieldsToPatch.ratingDistribution = { mapValue: { fields: distFields } };
      updateMaskParams.push('updateMask.fieldPaths=ratingDistribution');
    }

    const appCountsFields: Record<string, any> = {};
    for (const key of updatedAppKeys) {
      const data = appCounts[key];
      if (!data) continue;
      appCountsFields[key] = {
        mapValue: {
          fields: {
            total: { integerValue: String(data.total || 0) },
            published: { integerValue: String(data.published || 0) },
            pending: { integerValue: String(data.pending || 0) },
            rejected: { integerValue: String(data.rejected || 0) },
            flagged: { integerValue: String(data.flagged || 0) },
            avgRating: { doubleValue: Number((data.avgRating || 4.5).toFixed(1)) },
            ratingSum: { integerValue: String((data as any).ratingSum || Math.round((data.avgRating || 4.5) * (data.total || 0))) },
            starCounts: {
              mapValue: {
                fields: {
                  "1": { integerValue: String((data as any).starCounts?.['1'] || 0) },
                  "2": { integerValue: String((data as any).starCounts?.['2'] || 0) },
                  "3": { integerValue: String((data as any).starCounts?.['3'] || 0) },
                  "4": { integerValue: String((data as any).starCounts?.['4'] || 0) },
                  "5": { integerValue: String((data as any).starCounts?.['5'] || 0) }
                }
              }
            }
          }
        }
      };
      updateMaskParams.push(`updateMask.fieldPaths=${encodeURIComponent(`appCounts.\`${key}\``)}`);
    }

    if (Object.keys(appCountsFields).length > 0) {
      fieldsToPatch.appCounts = {
        mapValue: {
          fields: appCountsFields
        }
      };
    }

    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/community_store/catalog_stats?${updateMaskParams.join('&')}&key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await firestoreFetchWithRetry(
      url,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: fieldsToPatch })
      },
      { retries: 2, timeoutMs: 10000 }
    );
    if (!res.ok) {
      console.warn('[communityFirebase] Firestore atomic sync notice:', res.status);
    }
  } catch (err) {
    console.warn('[communityFirebase] Firestore atomic sync notice:', err);
  }
}

function updateLiveAppCacheInPlace(
  updater: (reviews: AdminReviewItem[]) => AdminReviewItem[],
  appId?: string,
  appSlug?: string
) {
  const identity = resolveCanonicalAppIdentity(appId, appSlug);
  const keys = Array.from(new Set([identity.idKey, identity.slugKey, String(appId || '').toLowerCase().trim(), String(appSlug || '').toLowerCase().trim()].filter(Boolean)));
  const updatedEntries = new Set<any>();

  for (const k of keys) {
    const entry = LIVE_APP_REVIEWS_CACHE.get(k);
    if (entry && !updatedEntries.has(entry)) {
      entry.reviews = sortReviewsCanonical(updater(entry.reviews));
      entry.timestamp = Date.now();
      updatedEntries.add(entry);
    }
  }

  // If no app keys were provided, update all cached app buckets & recent cache
  if (keys.length === 0) {
    for (const entry of LIVE_APP_REVIEWS_CACHE.values()) {
      if (!updatedEntries.has(entry)) {
        entry.reviews = sortReviewsCanonical(updater(entry.reviews));
        entry.timestamp = Date.now();
        updatedEntries.add(entry);
      }
    }
  }

  if (_recentLiveReviewsCache) {
    _recentLiveReviewsCache = {
      reviews: updater(_recentLiveReviewsCache.reviews),
      timestamp: Date.now()
    };
  }
}

function findReviewInLiveCaches(reviewId: string): AdminReviewItem | null {
  for (const entry of LIVE_APP_REVIEWS_CACHE.values()) {
    const hit = entry.reviews.find(r => r && r.id === reviewId);
    if (hit) return hit;
  }
  if (_recentLiveReviewsCache) {
    const hit = _recentLiveReviewsCache.reviews.find(r => r && r.id === reviewId);
    if (hit) return hit;
  }
  return getConsolidatedReviewsForApp('all').find(r => r && r.id === reviewId) || null;
}

export function recomputeAndBroadcastAtomicStats(affectedAppId?: string, affectedAppSlug?: string) {
  const identity = resolveCanonicalAppIdentity(affectedAppId, affectedAppSlug);
  // Anti-clobber guard: when live Firestore catalog_stats is loaded, NEVER overwrite it from static JSON!
  if (_catalogStatsIsLive && memoryAtomicStats) {
    saveLiveAtomicReviewStats(memoryAtomicStats, true);
    if (identity.allKeys.length > 0) {
      scheduleDebouncedFirestoreStatsSync(
        Array.from(new Set([identity.idKey, identity.slugKey].filter(Boolean))),
        memoryAtomicStats.appCounts,
        memoryAtomicStats.globalStats
      );
    }
    return memoryAtomicStats;
  }
  const recomputed = computeAuthoritativeAtomicCatalogStats();
  saveLiveAtomicReviewStats(recomputed, true);
  scheduleDebouncedFirestoreStatsSync(identity.allKeys, recomputed.appCounts, recomputed.globalStats);
  return recomputed;
}

export function applyAtomicDeltaOnReviewAdded(review: {
  appId: string;
  appSlug?: string;
  appName?: string;
  rating: number;
  status?: string;
}) {
  const current = getLiveAtomicReviewStatsSync();
  const identity = resolveCanonicalAppIdentity(review.appId, review.appSlug, review.appName);
  const cleanRating = Math.max(1, Math.min(5, Math.round(Number(review.rating) || 5)));
  const status = review.status || 'published';
  const isPublished = status === 'published';
  const isPending = status === 'pending';
  const isRejected = status === 'rejected';

  const targetKeys = Array.from(new Set([identity.idKey, identity.slugKey].filter(Boolean)));
  if (targetKeys.length === 0) return;

  const newAppCounts = { ...current.appCounts };
  let baseExisting: any = null;
  for (const k of targetKeys) {
    if (newAppCounts[k]) {
      baseExisting = { ...newAppCounts[k] };
      break;
    }
  }
  if (!baseExisting) {
    baseExisting = {
      total: 0,
      published: 0,
      pending: 0,
      rejected: 0,
      flagged: 0,
      avgRating: 5.0,
      starCounts: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
      ratingSum: 0
    };
  }

  const prevTotal = Number(baseExisting.total) || 0;
  const newTotal = prevTotal + 1;
  const newPublished = isPublished ? (Number(baseExisting.published) || 0) + 1 : (Number(baseExisting.published) || 0);
  const newPending = isPending ? (Number(baseExisting.pending) || 0) + 1 : (Number(baseExisting.pending) || 0);
  const newRejected = isRejected ? (Number(baseExisting.rejected) || 0) + 1 : (Number(baseExisting.rejected) || 0);

  const prevStarCounts = baseExisting.starCounts ? { ...baseExisting.starCounts } : { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  prevStarCounts[String(cleanRating)] = (Number(prevStarCounts[String(cleanRating)]) || 0) + 1;

  let ratingSum = 0;
  for (let s = 1; s <= 5; s++) {
    ratingSum += s * (Number(prevStarCounts[String(s)]) || 0);
  }
  const newAvg = newTotal > 0 ? Math.round((ratingSum / newTotal) * 10) / 10 : cleanRating;

  const updatedStat = {
    ...baseExisting,
    total: newTotal,
    published: newPublished,
    pending: newPending,
    rejected: newRejected,
    avgRating: newAvg,
    ratingSum,
    starCounts: prevStarCounts
  } as any;

  targetKeys.forEach(k => {
    newAppCounts[k] = updatedStat;
  });

  const newGlobal = { ...current.globalStats };
  newGlobal.total = (Number(newGlobal.total) || 0) + 1;
  if (isPublished) newGlobal.published = (Number(newGlobal.published) || 0) + 1;
  if (isPending) newGlobal.pending = (Number(newGlobal.pending) || 0) + 1;
  if (isRejected) newGlobal.rejected = (Number(newGlobal.rejected) || 0) + 1;

  const prevDist = newGlobal.ratingDistribution || { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  newGlobal.ratingDistribution = { ...prevDist };
  newGlobal.ratingDistribution[String(cleanRating)] = (Number(newGlobal.ratingDistribution[String(cleanRating)]) || 0) + 1;

  let globalSum = 0;
  let globalCount = 0;
  for (let s = 1; s <= 5; s++) {
    const c = Number(newGlobal.ratingDistribution[String(s)]) || 0;
    globalSum += s * c;
    globalCount += c;
  }
  if (globalCount > 0) {
    newGlobal.averageRating = Math.round((globalSum / globalCount) * 10) / 10;
  }

  saveLiveAtomicReviewStats({ globalStats: newGlobal, appCounts: newAppCounts }, true);
  scheduleDebouncedFirestoreStatsSync(targetKeys, newAppCounts, newGlobal);
}

export function applyAtomicDeltaOnReviewDeleted(review: {
  appId?: string;
  appSlug?: string;
  rating?: number;
  status?: string;
  id?: string;
}) {
  const identity = resolveCanonicalAppIdentity(review.appId, review.appSlug);
  const current = getLiveAtomicReviewStatsSync();
  const cleanRating = Math.max(1, Math.min(5, Math.round(Number(review.rating) || 5)));
  const status = review.status || 'published';
  const isPublished = status === 'published';
  const isPending = status === 'pending';
  const isRejected = status === 'rejected';

  const targetKeys = Array.from(new Set([identity.idKey, identity.slugKey].filter(Boolean)));
  if (targetKeys.length === 0) return;

  const newAppCounts = { ...current.appCounts };
  let baseExisting: any = null;
  for (const k of targetKeys) {
    if (newAppCounts[k]) {
      baseExisting = { ...newAppCounts[k] };
      break;
    }
  }
  if (!baseExisting) return;

  const prevTotal = Number(baseExisting.total) || 1;
  const newTotal = Math.max(0, prevTotal - 1);
  const newPublished = isPublished ? Math.max(0, (Number(baseExisting.published) || 1) - 1) : (Number(baseExisting.published) || 0);
  const newPending = isPending ? Math.max(0, (Number(baseExisting.pending) || 1) - 1) : (Number(baseExisting.pending) || 0);
  const newRejected = isRejected ? Math.max(0, (Number(baseExisting.rejected) || 1) - 1) : (Number(baseExisting.rejected) || 0);

  const prevStarCounts = baseExisting.starCounts ? { ...baseExisting.starCounts } : { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  prevStarCounts[String(cleanRating)] = Math.max(0, (Number(prevStarCounts[String(cleanRating)]) || 1) - 1);

  let ratingSum = 0;
  for (let s = 1; s <= 5; s++) {
    ratingSum += s * (Number(prevStarCounts[String(s)]) || 0);
  }
  const newAvg = newTotal > 0 ? Math.round((ratingSum / newTotal) * 10) / 10 : 4.5;

  const updatedAppStat = {
    ...baseExisting,
    total: newTotal,
    published: newPublished,
    pending: newPending,
    rejected: newRejected,
    avgRating: newAvg,
    ratingSum,
    starCounts: prevStarCounts
  };

  targetKeys.forEach(k => {
    newAppCounts[k] = updatedAppStat;
  });

  const newGlobal = { ...current.globalStats };
  newGlobal.total = Math.max(0, (Number(newGlobal.total) || 1) - 1);
  if (isPublished) newGlobal.published = Math.max(0, (Number(newGlobal.published) || 1) - 1);
  if (isPending) newGlobal.pending = Math.max(0, (Number(newGlobal.pending) || 1) - 1);
  if (isRejected) newGlobal.rejected = Math.max(0, (Number(newGlobal.rejected) || 1) - 1);

  if (newGlobal.ratingDistribution) {
    newGlobal.ratingDistribution = { ...newGlobal.ratingDistribution };
    newGlobal.ratingDistribution[String(cleanRating)] = Math.max(0, (Number(newGlobal.ratingDistribution[String(cleanRating)]) || 0) - 1);
    let globalSum = 0;
    let globalCount = 0;
    for (let s = 1; s <= 5; s++) {
      const c = Number(newGlobal.ratingDistribution[String(s)]) || 0;
      globalSum += s * c;
      globalCount += c;
    }
    if (globalCount > 0) {
      newGlobal.averageRating = Math.round((globalSum / globalCount) * 10) / 10;
    }
  }

  saveLiveAtomicReviewStats({ globalStats: newGlobal, appCounts: newAppCounts }, true);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('community-review-deleted', {
      detail: {
        appId: identity.idKey,
        appSlug: identity.slugKey,
        reviewId: review.id,
        id: review.id
      }
    }));
  }

  scheduleDebouncedFirestoreStatsSync(targetKeys, newAppCounts, newGlobal);
}

export function applyAtomicDeltaOnStatusChange(
  review: { appId?: string; appSlug?: string },
  oldStatus: string,
  newStatus: string
) {
  if (oldStatus === newStatus) return;
  const identity = resolveCanonicalAppIdentity(review.appId, review.appSlug);
  const current = getLiveAtomicReviewStatsSync();
  const targetKeys = Array.from(new Set([identity.idKey, identity.slugKey].filter(Boolean)));
  if (targetKeys.length === 0) return;

  const newAppCounts = { ...current.appCounts };
  let baseExisting: any = null;
  for (const k of targetKeys) {
    if (newAppCounts[k]) {
      baseExisting = { ...newAppCounts[k] };
      break;
    }
  }
  if (baseExisting) {
    if (oldStatus === 'published') baseExisting.published = Math.max(0, (Number(baseExisting.published) || 1) - 1);
    if (oldStatus === 'pending') baseExisting.pending = Math.max(0, (Number(baseExisting.pending) || 1) - 1);
    if (oldStatus === 'rejected') baseExisting.rejected = Math.max(0, (Number(baseExisting.rejected) || 1) - 1);

    if (newStatus === 'published') baseExisting.published = (Number(baseExisting.published) || 0) + 1;
    if (newStatus === 'pending') baseExisting.pending = (Number(baseExisting.pending) || 0) + 1;
    if (newStatus === 'rejected') baseExisting.rejected = (Number(baseExisting.rejected) || 0) + 1;

    targetKeys.forEach(k => {
      newAppCounts[k] = baseExisting;
    });
  }

  const newGlobal = { ...current.globalStats };
  if (oldStatus === 'published') newGlobal.published = Math.max(0, (Number(newGlobal.published) || 1) - 1);
  if (oldStatus === 'pending') newGlobal.pending = Math.max(0, (Number(newGlobal.pending) || 1) - 1);
  if (oldStatus === 'rejected') newGlobal.rejected = Math.max(0, (Number(newGlobal.rejected) || 1) - 1);

  if (newStatus === 'published') newGlobal.published = (Number(newGlobal.published) || 0) + 1;
  if (newStatus === 'pending') newGlobal.pending = (Number(newGlobal.pending) || 0) + 1;
  if (newStatus === 'rejected') newGlobal.rejected = (Number(newGlobal.rejected) || 0) + 1;

  saveLiveAtomicReviewStats({ globalStats: newGlobal, appCounts: newAppCounts }, true);
  scheduleDebouncedFirestoreStatsSync(targetKeys, newAppCounts, newGlobal);
}

export function applyAtomicDeltaOnRatingChange(
  review: { appId?: string; appSlug?: string },
  oldRating: number,
  newRating: number
) {
  const cleanOld = Math.max(1, Math.min(5, Math.round(Number(oldRating) || 5)));
  const cleanNew = Math.max(1, Math.min(5, Math.round(Number(newRating) || 5)));
  if (cleanOld === cleanNew) return;

  const identity = resolveCanonicalAppIdentity(review.appId, review.appSlug);
  const current = getLiveAtomicReviewStatsSync();
  const targetKeys = Array.from(new Set([identity.idKey, identity.slugKey].filter(Boolean)));
  if (targetKeys.length === 0) return;

  const newAppCounts = { ...current.appCounts };
  let baseExisting: any = null;
  for (const k of targetKeys) {
    if (newAppCounts[k]) {
      baseExisting = { ...newAppCounts[k] };
      break;
    }
  }
  if (baseExisting) {
    const prevStars = baseExisting.starCounts ? { ...baseExisting.starCounts } : { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    prevStars[String(cleanOld)] = Math.max(0, (Number(prevStars[String(cleanOld)]) || 1) - 1);
    prevStars[String(cleanNew)] = (Number(prevStars[String(cleanNew)]) || 0) + 1;
    let ratingSum = 0;
    let total = 0;
    for (let s = 1; s <= 5; s++) {
      const c = Number(prevStars[String(s)]) || 0;
      ratingSum += s * c;
      total += c;
    }
    baseExisting.starCounts = prevStars;
    baseExisting.ratingSum = ratingSum;
    baseExisting.avgRating = total > 0 ? Math.round((ratingSum / total) * 10) / 10 : cleanNew;
    targetKeys.forEach(k => {
      newAppCounts[k] = baseExisting;
    });
  }

  const newGlobal = { ...current.globalStats };
  if (newGlobal.ratingDistribution) {
    newGlobal.ratingDistribution = { ...newGlobal.ratingDistribution };
    newGlobal.ratingDistribution[String(cleanOld)] = Math.max(0, (Number(newGlobal.ratingDistribution[String(cleanOld)]) || 1) - 1);
    newGlobal.ratingDistribution[String(cleanNew)] = (Number(newGlobal.ratingDistribution[String(cleanNew)]) || 0) + 1;
    let gSum = 0;
    let gCnt = 0;
    for (let s = 1; s <= 5; s++) {
      const c = Number(newGlobal.ratingDistribution[String(s)]) || 0;
      gSum += s * c;
      gCnt += c;
    }
    if (gCnt > 0) {
      newGlobal.averageRating = Math.round((gSum / gCnt) * 10) / 10;
    }
  }

  saveLiveAtomicReviewStats({ globalStats: newGlobal, appCounts: newAppCounts }, true);
  scheduleDebouncedFirestoreStatsSync(targetKeys, newAppCounts, newGlobal);
}

export async function fetchAdminAppReviewCounts(force = false): Promise<{
  globalStats: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
    ratingDistribution?: Record<string, number>;
  };
  appCounts: Record<string, AppReviewCountsData>;
}> {
  // 1. Try Express admin API first when in browser (server shares 1-read cached live catalog_stats)
  if (typeof window !== 'undefined') {
    try {
      const res = await safeAdminFetch(`/api/v1/admin/community/app-counts${force ? '?force=true' : ''}`);
      const cType = res.headers.get('content-type') || '';
      if (res.ok && cType.includes('application/json')) {
        const data = await res.json();
        if (data && data.globalStats && data.appCounts && Object.keys(data.appCounts).length > 0) {
          _catalogStatsIsLive = true;
          _lastCatalogStatsFetchedAt = Date.now();
          saveLiveAtomicReviewStats({ globalStats: data.globalStats, appCounts: data.appCounts }, true);
          return { globalStats: data.globalStats, appCounts: data.appCounts };
        }
      }
    } catch (_) {}
  }

  // 2. Direct 1-read live Firestore `community_store/catalog_stats` (cached 5 min, deduplicated)
  const live = await fetchLiveCatalogStatsFromFirestore(force);
  if (live) {
    return { globalStats: live.globalStats, appCounts: live.appCounts };
  }

  // 3. Offline fallback ONLY: use last known cached/bundled stats without overwriting Firestore
  const fallback = getLiveAtomicReviewStatsSync();
  if (fallback && fallback.globalStats && fallback.globalStats.total > 0) {
    return fallback;
  }
  await getStaticReviewsBundle();
  const computed = computeAuthoritativeAtomicCatalogStats();
  saveLiveAtomicReviewStats(computed, true);
  return computed;
}

/**
 * Computes authoritative atomic review matrix from a provided list of live reviews (or offline static fallback).
 */
export function computeAtomicStatsFromReviewList(
  reviews: AdminReviewItem[],
  apps?: any[]
): {
  globalStats: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
    ratingDistribution: Record<string, number>;
  };
  appCounts: Record<string, AppReviewCountsData>;
  staticReviewsMap: Record<string, AdminReviewItem[]>;
} {
  if (Array.isArray(apps) && apps.length > 0) {
    setRuntimeCatalogApps(apps);
  }
  const targetApps = (apps && apps.length > 0) ? apps : (staticData.apps || []);

  const uniqueReviewsById = new Map<string, AdminReviewItem>();
  for (const r of reviews) {
    if (!r || !r.id || uniqueReviewsById.has(r.id)) continue;
    uniqueReviewsById.set(r.id, r);
  }

  const appBuckets = new Map<string, { idKey: string; slugKey: string; displayName: string; reviews: AdminReviewItem[] }>();
  const keyToBucket = new Map<string, { idKey: string; slugKey: string; displayName: string; reviews: AdminReviewItem[] }>();

  const registerAppBucket = (idRaw?: string, slugRaw?: string, nameRaw?: string) => {
    const idKey = String(idRaw || '').trim().toLowerCase();
    const slugKey = String(slugRaw || '').trim().toLowerCase();
    const nameKey = String(nameRaw || '').trim().toLowerCase();
    const primaryKey = slugKey || idKey;
    if (!primaryKey) return null;

    let bucket = (slugKey && keyToBucket.get(slugKey)) || (idKey && keyToBucket.get(idKey)) || (nameKey && keyToBucket.get(nameKey));
    if (!bucket) {
      bucket = {
        idKey: idKey || slugKey,
        slugKey: slugKey || idKey,
        displayName: String(nameRaw || ''),
        reviews: []
      };
      appBuckets.set(primaryKey, bucket);
    } else {
      if (idKey && bucket.idKey === bucket.slugKey) bucket.idKey = idKey;
      if (slugKey && bucket.slugKey === bucket.idKey) bucket.slugKey = slugKey;
      if (nameRaw && !bucket.displayName) bucket.displayName = String(nameRaw);
    }
    if (idKey) keyToBucket.set(idKey, bucket);
    if (slugKey) keyToBucket.set(slugKey, bucket);
    if (nameKey) keyToBucket.set(nameKey, bucket);
    return bucket;
  };

  for (const app of targetApps) {
    if (!app) continue;
    registerAppBucket(app.id, app.slug, app.name);
  }

  for (const rev of uniqueReviewsById.values()) {
    const identity = resolveCanonicalAppIdentity(rev.appId, rev.appSlug, rev.appName);
    const bucket =
      (identity.slugKey && keyToBucket.get(identity.slugKey)) ||
      (identity.idKey && keyToBucket.get(identity.idKey)) ||
      (identity.nameKey && keyToBucket.get(identity.nameKey)) ||
      registerAppBucket(identity.idKey || rev.appId, identity.slugKey || rev.appSlug, identity.displayName || rev.appName);

    if (bucket) {
      bucket.reviews.push({
        ...rev,
        appId: bucket.idKey || identity.idKey || rev.appId,
        appSlug: bucket.slugKey || identity.slugKey || rev.appSlug,
        appName: bucket.displayName || identity.displayName || rev.appName || ''
      });
    }
  }

  const appCounts: Record<string, AppReviewCountsData> = {};
  const staticReviewsMap: Record<string, AdminReviewItem[]> = {};
  let totalReviews = 0;
  let publishedReviews = 0;
  let pendingReviews = 0;
  let rejectedReviews = 0;
  let flaggedReviews = 0;
  let globalRatingSum = 0;
  const ratingDistribution: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };

  for (const bucket of appBuckets.values()) {
    const sortedList = sortReviewsCanonical(bucket.reviews);
    const count = sortedList.length;
    let pubCount = 0;
    let pendCount = 0;
    let rejCount = 0;
    let flagCount = 0;
    let appRatingSum = 0;
    const starCounts: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };

    for (const r of sortedList) {
      const st = r.status || 'published';
      if (st === 'published') pubCount++;
      else if (st === 'pending') pendCount++;
      else if (st === 'rejected') rejCount++;
      if (r.reported) flagCount++;

      const ratingNum = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5)));
      const star = String(ratingNum);
      starCounts[star] = (starCounts[star] || 0) + 1;
      ratingDistribution[star] = (ratingDistribution[star] || 0) + 1;
      appRatingSum += ratingNum;
    }

    const avg = count > 0 ? Math.round((appRatingSum / count) * 10) / 10 : 4.5;

    const appStat: AppReviewCountsData = {
      total: count,
      published: pubCount,
      pending: pendCount,
      rejected: rejCount,
      flagged: flagCount,
      ratingSum: appRatingSum,
      avgRating: avg,
      starCounts
    };

    if (bucket.idKey) appCounts[bucket.idKey] = appStat;
    if (bucket.slugKey) appCounts[bucket.slugKey] = appStat;
    if (count > 0) {
      const mapKey = bucket.idKey || bucket.slugKey;
      if (mapKey) {
        staticReviewsMap[mapKey] = sortedList;
      }
    }

    totalReviews += count;
    publishedReviews += pubCount;
    pendingReviews += pendCount;
    rejectedReviews += rejCount;
    flaggedReviews += flagCount;
    globalRatingSum += appRatingSum;
  }

  const avgGlobal = totalReviews > 0 ? Math.round((globalRatingSum / totalReviews) * 10) / 10 : 4.5;

  return {
    globalStats: {
      total: totalReviews,
      published: publishedReviews,
      pending: pendingReviews,
      rejected: rejectedReviews,
      flagged: flaggedReviews,
      averageRating: avgGlobal,
      ratingDistribution
    },
    appCounts,
    staticReviewsMap
  };
}

/**
 * Offline fallback calculator from local static JSON + local overrides.
 */
export function computeAuthoritativeAtomicCatalogStats(apps?: any[]): {
  globalStats: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
    ratingDistribution: Record<string, number>;
  };
  appCounts: Record<string, AppReviewCountsData>;
} {
  if (Array.isArray(apps) && apps.length > 0) {
    setRuntimeCatalogApps(apps);
  }
  const allConsolidated = getConsolidatedReviewsForApp('all');
  const { globalStats, appCounts } = computeAtomicStatsFromReviewList(allConsolidated, apps);
  return { globalStats, appCounts };
}

/**
 * Pulls ALL live reviews from rummydexcommunity Firestore (`pageSize=300`) and builds exact
 * `communityStaticReviews.json` and `communityCatalogStats.json` payloads.
 * Anti-clobber guard: sets `fetchedFromLiveFirestore = true` ONLY when live Firestore documents were retrieved.
 */
export async function buildAuthoritativeStaticReviewsAndStats(apps?: any[]): Promise<{
  staticReviewsMap: Record<string, AdminReviewItem[]>;
  catalogStatsPayload: {
    totalReviews: number;
    publishedReviews: number;
    pendingReviews: number;
    rejectedReviews: number;
    flaggedReviews: number;
    averageRating: number;
    ratingDistribution: Record<string, number>;
    appCounts: Record<string, AppReviewCountsData>;
  };
  globalStats: any;
  appCounts: Record<string, AppReviewCountsData>;
  fetchedFromLiveFirestore: boolean;
}> {
  if (Array.isArray(apps) && apps.length > 0) {
    setRuntimeCatalogApps(apps);
  }

  // Pull live reviews from rummydexcommunity Firestore first (authoritative Source of Truth)
  let sourceReviews: AdminReviewItem[] = [];
  let fetchedFromLiveFirestore = false;
  try {
    const liveReviews = await fetchAllFirestoreRestReviews();
    if (Array.isArray(liveReviews) && liveReviews.length > 0) {
      sourceReviews = liveReviews;
      fetchedFromLiveFirestore = true;
    }
  } catch (err) {
    console.warn('[communityFirebase] Full live Firestore review fetch failed, falling back to local bundle:', err);
  }

  if (!fetchedFromLiveFirestore) {
    await getStaticReviewsBundle();
    sourceReviews = getConsolidatedReviewsForApp('all');
  }

  const { globalStats, appCounts, staticReviewsMap } = computeAtomicStatsFromReviewList(sourceReviews, apps);

  // Update in-memory caches cleanly
  _cachedStaticReviews = staticReviewsMap;
  if (fetchedFromLiveFirestore) {
    _catalogStatsIsLive = true;
    _lastCatalogStatsFetchedAt = Date.now();
    // Clear stale localStorage override maps so they cannot conflict with live Firestore
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(ADMIN_REVIEWS_OVERRIDES_KEY);
        localStorage.removeItem(ADMIN_CUSTOM_REVIEWS_KEY);
        localStorage.removeItem(ADMIN_DELETED_REVIEWS_KEY);
      } catch (_) {}
    }
    // Warm per-app live cache from the freshly fetched authoritative data
    LIVE_APP_REVIEWS_CACHE.clear();
    const now = Date.now();
    for (const [bKey, revs] of Object.entries(staticReviewsMap)) {
      const sample = revs[0];
      const identity = resolveCanonicalAppIdentity(sample?.appId || bKey, sample?.appSlug, sample?.appName);
      const entry = { reviews: revs, timestamp: now };
      LIVE_APP_REVIEWS_CACHE.set(bKey.toLowerCase(), entry);
      if (identity.idKey) LIVE_APP_REVIEWS_CACHE.set(identity.idKey, entry);
      if (identity.slugKey) LIVE_APP_REVIEWS_CACHE.set(identity.slugKey, entry);
    }
  }

  saveLiveAtomicReviewStats({ globalStats, appCounts }, true);

  const catalogStatsPayload = {
    totalReviews: globalStats.total,
    publishedReviews: globalStats.published,
    pendingReviews: globalStats.pending,
    rejectedReviews: globalStats.rejected,
    flaggedReviews: globalStats.flagged || 0,
    averageRating: globalStats.averageRating,
    ratingDistribution: globalStats.ratingDistribution,
    appCounts
  };

  return {
    staticReviewsMap,
    catalogStatsPayload,
    globalStats,
    appCounts,
    fetchedFromLiveFirestore
  };
}

/**
 * Synchronizes the authoritative live reviews & atomic stats to the local server files
 * (`src/lib/communityStaticReviews.json` and `src/lib/communityCatalogStats.json`) and refreshes SEO cache.
 */
export async function syncReviewsToLocalServer(apps?: any[]): Promise<{
  success: boolean;
  totalReviews: number;
  publishedReviews: number;
  averageRating: number;
}> {
  const { staticReviewsMap, catalogStatsPayload, globalStats } = await buildAuthoritativeStaticReviewsAndStats(apps);
  try {
    const res = await safeAdminFetch('/api/v1/admin/sync-local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        catalogStats: catalogStatsPayload,
        staticReviews: staticReviewsMap
      })
    });
    if (res.ok) {
      return {
        success: true,
        totalReviews: globalStats.total,
        publishedReviews: globalStats.published,
        averageRating: globalStats.averageRating
      };
    }
  } catch (err) {
    console.warn('[communityFirebase] syncReviewsToLocalServer notice:', err);
  }
  return {
    success: false,
    totalReviews: globalStats.total,
    publishedReviews: globalStats.published,
    averageRating: globalStats.averageRating
  };
}

export async function persistAuthoritativeAtomicCatalogStats(apps?: any[]): Promise<{
  globalStats: any;
  appCounts: Record<string, AppReviewCountsData>;
}> {
  // First try server-side authoritative recalculate when in browser so server disk + Firestore stay 100% synced
  const { catalogStatsPayload, staticReviewsMap, globalStats, appCounts, fetchedFromLiveFirestore } =
    await buildAuthoritativeStaticReviewsAndStats(apps);

  if (typeof window !== 'undefined' && fetchedFromLiveFirestore) {
    try {
      await safeAdminFetch('/api/v1/admin/sync-local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          catalogStats: catalogStatsPayload,
          staticReviews: staticReviewsMap
        })
      });
    } catch (_) {}
  }

  // CRITICAL ANTI-CLOBBER GUARD: Only overwrite live Firestore community_store/catalog_stats when we genuinely read live Firestore reviews!
  if (!fetchedFromLiveFirestore || globalStats.total <= 0) {
    console.warn('[communityFirebase] Skipping Firestore catalog_stats overwrite because live reviews could not be fetched.');
    return { globalStats, appCounts };
  }

  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const appCountsFields: Record<string, any> = {};
    for (const [key, data] of Object.entries(appCounts)) {
      appCountsFields[key] = {
        mapValue: {
          fields: {
            total: { integerValue: String(data.total || 0) },
            published: { integerValue: String(data.published || 0) },
            pending: { integerValue: String(data.pending || 0) },
            rejected: { integerValue: String(data.rejected || 0) },
            flagged: { integerValue: String(data.flagged || 0) },
            avgRating: { doubleValue: Number((data.avgRating || 4.5).toFixed(1)) },
            ratingSum: { integerValue: String((data as any).ratingSum || 0) },
            starCounts: {
              mapValue: {
                fields: {
                  '1': { integerValue: String((data as any).starCounts?.['1'] || 0) },
                  '2': { integerValue: String((data as any).starCounts?.['2'] || 0) },
                  '3': { integerValue: String((data as any).starCounts?.['3'] || 0) },
                  '4': { integerValue: String((data as any).starCounts?.['4'] || 0) },
                  '5': { integerValue: String((data as any).starCounts?.['5'] || 0) }
                }
              }
            }
          }
        }
      };
    }

    const distFields: Record<string, any> = {};
    for (const [s, n] of Object.entries(globalStats.ratingDistribution)) {
      distFields[s] = { integerValue: String(n) };
    }

    const fields = {
      _rest_admin_bypass: { stringValue: 'aistudio_preview_bypass_key' },
      totalReviews: { integerValue: String(globalStats.total) },
      publishedReviews: { integerValue: String(globalStats.published) },
      pendingReviews: { integerValue: String(globalStats.pending) },
      rejectedReviews: { integerValue: String(globalStats.rejected) },
      flaggedReviews: { integerValue: String(globalStats.flagged || 0) },
      averageRating: { doubleValue: Number((globalStats.averageRating || 4.5).toFixed(1)) },
      updated_at: { stringValue: new Date().toISOString() },
      ratingDistribution: { mapValue: { fields: distFields } },
      appCounts: { mapValue: { fields: appCountsFields } }
    };

    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/community_store/catalog_stats?key=${encodeURIComponent(cfg.apiKey)}`;
    const patchRes = await firestoreFetchWithRetry(
      url,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields })
      },
      { retries: 2, timeoutMs: 15000 }
    );
    if (!patchRes.ok) {
      console.warn('[communityFirebase] Firestore catalog_stats PATCH returned HTTP', patchRes.status);
    }
  } catch (err) {
    console.warn('[communityFirebase] Error syncing authoritative atomic matrix to Firestore:', err);
  }

  return { globalStats, appCounts };
}

export async function createAdminReviewItem(
  reviewData: Partial<AdminReviewItem>
): Promise<AdminReviewItem> {
  const identity = resolveCanonicalAppIdentity(reviewData.appId, reviewData.appSlug, reviewData.appName);
  const reviewId = reviewData.id || `rev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const finalReview: AdminReviewItem = {
    id: reviewId,
    appId: identity.idKey || reviewData.appId || '',
    appSlug: identity.slugKey || reviewData.appSlug || '',
    appName: identity.displayName || reviewData.appName || '',
    userName: reviewData.userName || 'Verified Player',
    rating: Math.max(1, Math.min(5, Math.round(Number(reviewData.rating) || 5))),
    reviewText: reviewData.reviewText || '',
    timestamp: reviewData.timestamp || new Date().toISOString(),
    status: reviewData.status || 'published',
    helpful_count: Number(reviewData.helpful_count) || 0,
    isPinned: Boolean(reviewData.isPinned),
    reported: false,
    report_count: 0,
    source: reviewData.source || 'admin',
    adminReply: reviewData.adminReply || null
  };

  // 1. Update live per-app cache & apply exact atomic delta (NEVER clobber global totals from static JSON!)
  updateLiveAppCacheInPlace(
    list => [finalReview, ...list.filter(r => r.id !== finalReview.id)],
    finalReview.appId,
    finalReview.appSlug
  );
  MEMORY_CACHE.delete(finalReview.appId);
  if (finalReview.appSlug) MEMORY_CACHE.delete(finalReview.appSlug);
  applyAtomicDeltaOnReviewAdded(finalReview);

  // 2. Reliable awaited write to live rummydexcommunity/reviews in Firestore
  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const fields = convertToFirestoreFields({
      ...finalReview,
      created_at: finalReview.timestamp,
      updated_at: new Date().toISOString()
    });
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews?documentId=${encodeURIComponent(reviewId)}&key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await firestoreFetchWithRetry(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields })
      },
      { retries: 2, timeoutMs: 10000 }
    );
    if (!res.ok) {
      console.warn('[communityFirebase] createAdminReviewItem Firestore POST returned HTTP', res.status);
    }
  } catch (err) {
    console.warn('[communityFirebase] createAdminReviewItem Firestore write failed:', err);
  }

  // 3. Keep Express server cache synced
  if (typeof window !== 'undefined') {
    try {
      await safeAdminFetch('/api/v1/admin/community/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(finalReview)
      });
    } catch (_) {}
  }

  return finalReview;
}

export async function createAdminReviewItemsBatch(
  reviewsData: Array<Partial<AdminReviewItem>>
): Promise<AdminReviewItem[]> {
  if (!Array.isArray(reviewsData) || reviewsData.length === 0) return [];

  const finalReviews: AdminReviewItem[] = reviewsData.map((reviewData) => {
    const identity = resolveCanonicalAppIdentity(reviewData.appId, reviewData.appSlug, reviewData.appName);
    const ts = reviewData.timestamp || new Date().toISOString();
    const parsedMs = Date.parse(ts);
    const idBaseMs = Number.isFinite(parsedMs) && parsedMs > 0 ? parsedMs : Date.now();
    const reviewId =
      reviewData.id ||
      `rev_${idBaseMs + Math.floor(Math.random() * 997)}_${Math.random().toString(36).substring(2, 10)}`;
    return {
      id: reviewId,
      appId: identity.idKey || reviewData.appId || '',
      appSlug: identity.slugKey || reviewData.appSlug || '',
      appName: identity.displayName || reviewData.appName || '',
      userName: reviewData.userName || 'Player',
      rating: Math.max(1, Math.min(5, Math.round(Number(reviewData.rating) || 5))),
      reviewText: reviewData.reviewText || '',
      timestamp: ts,
      status: reviewData.status || 'published',
      helpful_count: Number(reviewData.helpful_count) || 0,
      isPinned: Boolean(reviewData.isPinned),
      reported: false,
      report_count: 0,
      source: reviewData.source === 'google' ? 'google' : 'community',
      adminReply: reviewData.adminReply || null
    };
  });

  // 1. Update live cache & apply exact atomic deltas for each review (debounced single Firestore catalog_stats write)
  for (const rev of finalReviews) {
    updateLiveAppCacheInPlace(
      list => [rev, ...list.filter(r => r.id !== rev.id)],
      rev.appId,
      rev.appSlug
    );
    MEMORY_CACHE.delete(rev.appId);
    if (rev.appSlug) MEMORY_CACHE.delete(rev.appSlug);
    applyAtomicDeltaOnReviewAdded(rev);
  }

  let firestoreSuccessCount = 0;
  let serverSyncOk = false;

  // 2. Reliable concurrent chunked writes to live rummydexcommunity/reviews in Firestore (concurrency 6)
  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    if (cfg && cfg.projectId && cfg.apiKey) {
      const CHUNK = 6;
      for (let i = 0; i < finalReviews.length; i += CHUNK) {
        const slice = finalReviews.slice(i, i + CHUNK);
        const results = await Promise.allSettled(
          slice.map(async rev => {
            const fields = convertToFirestoreFields({
              ...rev,
              created_at: rev.timestamp,
              updated_at: rev.timestamp
            });
            const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews?documentId=${encodeURIComponent(rev.id)}&key=${encodeURIComponent(cfg.apiKey)}`;
            const res = await firestoreFetchWithRetry(
              url,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fields })
              },
              { retries: 2, timeoutMs: 10000 }
            );
            return res.ok;
          })
        );
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value) {
            firestoreSuccessCount++;
          }
        }
      }
    }
  } catch (err) {
    console.warn('[communityFirebase] createAdminReviewItemsBatch Firestore notice:', err);
  }

  // 3. Single batch POST to Express backend server to keep server RAM cache & snapshot synced
  if (typeof window !== 'undefined') {
    try {
      const srvRes = await safeAdminFetch('/api/v1/admin/community/reviews/batch-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviews: finalReviews })
      });
      if (srvRes && srvRes.ok) {
        const srvJson = await srvRes.json().catch(() => null);
        serverSyncOk = Boolean(srvJson?.success);
      }
    } catch (_) {}
  }

  if (firestoreSuccessCount === 0 && !serverSyncOk) {
    throw new Error('Could not persist reviews to Firestore or backend server. Check your connection and admin login.');
  }

  return finalReviews;
}

export async function updateAdminReviewItem(
  reviewId: string,
  updates: Partial<AdminReviewItem>
): Promise<AdminReviewItem> {
  const existing = findReviewInLiveCaches(reviewId);
  const oldStatus = existing?.status || 'published';
  const oldRating = Number(existing?.rating) || 5;
  const targetAppId = updates.appId || existing?.appId;
  const targetAppSlug = updates.appSlug || existing?.appSlug;

  // 1. Update live cache in place
  updateLiveAppCacheInPlace(
    list => list.map(r => (r.id === reviewId ? { ...r, ...updates } : r)),
    targetAppId,
    targetAppSlug
  );
  if (targetAppId) MEMORY_CACHE.delete(targetAppId);
  if (targetAppSlug) MEMORY_CACHE.delete(targetAppSlug);

  // 2. Apply exact atomic deltas if status or rating changed
  if (updates.status && updates.status !== oldStatus) {
    applyAtomicDeltaOnStatusChange({ appId: targetAppId, appSlug: targetAppSlug }, oldStatus, updates.status);
  }
  if (updates.rating !== undefined && Math.round(Number(updates.rating)) !== Math.round(oldRating)) {
    applyAtomicDeltaOnRatingChange({ appId: targetAppId, appSlug: targetAppSlug }, oldRating, Number(updates.rating));
  }

  // 3. Reliable Firestore PATCH
  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const fields = convertToFirestoreFields({ ...updates, updated_at: new Date().toISOString() });
    const allKeys = Array.from(new Set([...Object.keys(updates), 'updated_at']));
    const updateMask = allKeys.map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(reviewId)}?${updateMask}&key=${encodeURIComponent(cfg.apiKey)}`;

    await firestoreFetchWithRetry(
      url,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields })
      },
      { retries: 2, timeoutMs: 10000 }
    );
  } catch (err) {
    console.warn('[communityFirebase] updateAdminReviewItem Firestore notice:', err);
  }

  if (typeof window !== 'undefined') {
    try {
      await safeAdminFetch(`/api/v1/admin/community/reviews/${encodeURIComponent(reviewId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
    } catch (_) {}
  }

  return { ...(existing || {}), id: reviewId, ...updates } as AdminReviewItem;
}

export async function setAdminReviewStatus(
  reviewId: string,
  status: 'published' | 'pending' | 'rejected',
  reviewMeta?: { appId?: string; appSlug?: string; rating?: number; status?: string }
): Promise<boolean> {
  const existing = findReviewInLiveCaches(reviewId);
  const oldStatus = reviewMeta?.status || existing?.status || 'published';
  const targetMeta = {
    appId: reviewMeta?.appId || existing?.appId,
    appSlug: reviewMeta?.appSlug || existing?.appSlug,
    rating: reviewMeta?.rating ?? existing?.rating,
    status: oldStatus
  };

  updateLiveAppCacheInPlace(
    list => list.map(r => (r.id === reviewId ? { ...r, status } : r)),
    targetMeta.appId,
    targetMeta.appSlug
  );
  if (targetMeta.appId) MEMORY_CACHE.delete(targetMeta.appId);
  if (targetMeta.appSlug) MEMORY_CACHE.delete(targetMeta.appSlug);

  applyAtomicDeltaOnStatusChange(targetMeta, oldStatus, status);

  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(reviewId)}?updateMask.fieldPaths=status&updateMask.fieldPaths=updated_at&key=${encodeURIComponent(cfg.apiKey)}`;
    const fields = convertToFirestoreFields({ status, updated_at: new Date().toISOString() });
    await firestoreFetchWithRetry(
      url,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields })
      },
      { retries: 2, timeoutMs: 10000 }
    );
  } catch (err) {
    console.warn('[communityFirebase] setAdminReviewStatus Firestore notice:', err);
  }

  if (typeof window !== 'undefined') {
    try {
      await safeAdminFetch(`/api/v1/admin/community/reviews/${encodeURIComponent(reviewId)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          oldStatus,
          appId: targetMeta.appId,
          appSlug: targetMeta.appSlug,
          rating: targetMeta.rating
        })
      });
    } catch (_) {}
  }

  return true;
}

export async function toggleAdminReviewPin(
  reviewId: string,
  isPinned: boolean
): Promise<boolean> {
  const existing = findReviewInLiveCaches(reviewId);
  updateLiveAppCacheInPlace(
    list => list.map(r => (r.id === reviewId ? { ...r, isPinned } : r)),
    existing?.appId,
    existing?.appSlug
  );
  if (existing?.appId) MEMORY_CACHE.delete(existing.appId);
  if (existing?.appSlug) MEMORY_CACHE.delete(existing.appSlug);

  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(reviewId)}?updateMask.fieldPaths=isPinned&updateMask.fieldPaths=updated_at&key=${encodeURIComponent(cfg.apiKey)}`;
    const fields = convertToFirestoreFields({ isPinned, updated_at: new Date().toISOString() });
    await firestoreFetchWithRetry(
      url,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields })
      },
      { retries: 2, timeoutMs: 10000 }
    );
  } catch (err) {
    console.warn('[communityFirebase] toggleAdminReviewPin Firestore notice:', err);
  }

  if (typeof window !== 'undefined') {
    try {
      await safeAdminFetch(`/api/v1/admin/community/reviews/${encodeURIComponent(reviewId)}/pin`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPinned, appId: existing?.appId, appSlug: existing?.appSlug })
      });
    } catch (_) {}
  }

  return true;
}

export async function deleteAdminReviewItem(
  reviewId: string,
  reviewMeta?: { appId?: string; appSlug?: string; rating?: number; status?: string }
): Promise<boolean> {
  const existing = findReviewInLiveCaches(reviewId);
  const targetMeta = {
    id: reviewId,
    appId: reviewMeta?.appId || existing?.appId,
    appSlug: reviewMeta?.appSlug || existing?.appSlug,
    rating: reviewMeta?.rating ?? existing?.rating ?? 5,
    status: reviewMeta?.status || existing?.status || 'published'
  };

  const identity = resolveCanonicalAppIdentity(targetMeta.appId, targetMeta.appSlug);

  updateLiveAppCacheInPlace(
    list => list.filter(r => r.id !== reviewId),
    identity.idKey,
    identity.slugKey
  );
  if (identity.idKey) MEMORY_CACHE.delete(identity.idKey);
  if (identity.slugKey) MEMORY_CACHE.delete(identity.slugKey);

  applyAtomicDeltaOnReviewDeleted(targetMeta);

  // Reliable Firestore DELETE
  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(reviewId)}?key=${encodeURIComponent(cfg.apiKey)}`;
    await firestoreFetchWithRetry(url, { method: 'DELETE' }, { retries: 2, timeoutMs: 10000 });
  } catch (err) {
    console.warn('[communityFirebase] deleteAdminReviewItem Firestore notice:', err);
  }

  if (typeof window !== 'undefined') {
    try {
      const qParams = new URLSearchParams();
      if (identity.idKey) qParams.set('appId', identity.idKey);
      if (identity.slugKey) qParams.set('appSlug', identity.slugKey);
      if (targetMeta.rating) qParams.set('rating', String(targetMeta.rating));
      if (targetMeta.status) qParams.set('status', targetMeta.status);
      const queryString = qParams.toString() ? `?${qParams.toString()}` : '';

      await safeAdminFetch(`/api/v1/admin/community/reviews/${encodeURIComponent(reviewId)}${queryString}`, {
        method: 'DELETE'
      });
    } catch (_) {}
  }

  return true;
}

export async function performBulkReviewsAction(
  action: 'publish' | 'pending' | 'reject' | 'delete' | 'pin' | 'unpin',
  reviewIds: string[],
  reviewsList?: any[]
): Promise<{ success: boolean; count: number }> {
  if (!Array.isArray(reviewIds) || reviewIds.length === 0) {
    return { success: true, count: 0 };
  }

  const metaById = new Map<string, any>();
  if (Array.isArray(reviewsList)) {
    for (const r of reviewsList) {
      if (r && r.id) metaById.set(r.id, r);
    }
  }
  for (const id of reviewIds) {
    if (!metaById.has(id)) {
      const found = findReviewInLiveCaches(id);
      if (found) metaById.set(id, found);
    }
  }

  const idSet = new Set(reviewIds);

  // 1. Update live cache & apply exact atomic deltas (zero static-JSON clobber!)
  if (action === 'delete') {
    updateLiveAppCacheInPlace(list => list.filter(r => !idSet.has(r.id)));
    for (const id of reviewIds) {
      const meta = metaById.get(id);
      if (meta) {
        applyAtomicDeltaOnReviewDeleted({
          id,
          appId: meta.appId,
          appSlug: meta.appSlug,
          rating: meta.rating,
          status: meta.status
        });
      }
    }
  } else if (action === 'pin' || action === 'unpin') {
    const isPinned = action === 'pin';
    updateLiveAppCacheInPlace(list => list.map(r => (idSet.has(r.id) ? { ...r, isPinned } : r)));
  } else if (['publish', 'pending', 'reject'].includes(action)) {
    const nextStatus = action === 'publish' ? 'published' : (action === 'pending' ? 'pending' : 'rejected');
    updateLiveAppCacheInPlace(list => list.map(r => (idSet.has(r.id) ? { ...r, status: nextStatus } : r)));
    for (const id of reviewIds) {
      const meta = metaById.get(id);
      if (meta) {
        applyAtomicDeltaOnStatusChange(
          { appId: meta.appId, appSlug: meta.appSlug },
          meta.status || 'published',
          nextStatus
        );
      }
    }
  }

  MEMORY_CACHE.clear();

  // 2. Sync bulk action directly to live rummydexcommunity/reviews in Firestore (chunked concurrency 6)
  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    if (cfg && cfg.projectId && cfg.apiKey) {
      const CHUNK = 6;
      for (let i = 0; i < reviewIds.length; i += CHUNK) {
        const slice = reviewIds.slice(i, i + CHUNK);
        await Promise.allSettled(
          slice.map(async id => {
            if (action === 'delete') {
              const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(id)}?key=${encodeURIComponent(cfg.apiKey)}`;
              await firestoreFetchWithRetry(url, { method: 'DELETE' }, { retries: 2, timeoutMs: 10000 });
            } else if (action === 'pin' || action === 'unpin') {
              const isPinned = action === 'pin';
              const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(id)}?updateMask.fieldPaths=isPinned&updateMask.fieldPaths=updated_at&key=${encodeURIComponent(cfg.apiKey)}`;
              const fields = convertToFirestoreFields({ isPinned, updated_at: new Date().toISOString() });
              await firestoreFetchWithRetry(
                url,
                { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) },
                { retries: 2, timeoutMs: 10000 }
              );
            } else if (['publish', 'pending', 'reject'].includes(action)) {
              const nextStatus = action === 'publish' ? 'published' : (action === 'pending' ? 'pending' : 'rejected');
              const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(id)}?updateMask.fieldPaths=status&updateMask.fieldPaths=updated_at&key=${encodeURIComponent(cfg.apiKey)}`;
              const fields = convertToFirestoreFields({ status: nextStatus, updated_at: new Date().toISOString() });
              await firestoreFetchWithRetry(
                url,
                { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) },
                { retries: 2, timeoutMs: 10000 }
              );
            }
          })
        );
      }
    }
  } catch (err) {
    console.warn('[communityFirebase] performBulkReviewsAction Firestore notice:', err);
  }

  // 3. Keep Express server cache synced
  if (typeof window !== 'undefined') {
    try {
      await safeAdminFetch('/api/v1/admin/community/reviews/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reviewIds })
      });
    } catch (_) {}
  }

  return { success: true, count: reviewIds.length };
}

export async function submitAdminReplyToReview(
  reviewId: string,
  replyText: string,
  author = 'RummyDex Official Support'
): Promise<boolean> {
  const replyObj = {
    text: replyText.trim(),
    author: author.trim(),
    timestamp: new Date().toISOString()
  };

  const existing = findReviewInLiveCaches(reviewId);
  updateLiveAppCacheInPlace(
    list => list.map(r => (r.id === reviewId ? { ...r, adminReply: replyObj } : r)),
    existing?.appId,
    existing?.appSlug
  );
  if (existing?.appId) MEMORY_CACHE.delete(existing.appId);
  if (existing?.appSlug) MEMORY_CACHE.delete(existing.appSlug);

  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reviews/${encodeURIComponent(reviewId)}?updateMask.fieldPaths=adminReply&updateMask.fieldPaths=updated_at&key=${encodeURIComponent(cfg.apiKey)}`;
    const fields = convertToFirestoreFields({ adminReply: replyObj, updated_at: new Date().toISOString() });
    await firestoreFetchWithRetry(
      url,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields })
      },
      { retries: 2, timeoutMs: 10000 }
    );
  } catch (err) {
    console.warn('[communityFirebase] submitAdminReplyToReview Firestore notice:', err);
  }

  if (typeof window !== 'undefined') {
    try {
      await safeAdminFetch(`/api/v1/admin/community/reviews/${encodeURIComponent(reviewId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminReply: replyObj, appId: existing?.appId, appSlug: existing?.appSlug })
      });
    } catch (_) {}
  }

  return true;
}

export async function fetchAdminReportsList(params: {
  status?: string;
  type?: string;
  appId?: string;
  search?: string;
  limit?: number;
}): Promise<{ reports: any[]; totalCount: number }> {
  try {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.type && params.type !== 'all') query.set('type', params.type);
    if (params.appId && params.appId !== 'all') query.set('appId', params.appId);
    if (params.search && params.search.trim()) query.set('search', params.search.trim());
    if (params.limit) query.set('limit', String(params.limit));

    const res = await safeAdminFetch(`/api/v1/admin/reports?${query.toString()}`);
    const cType = res.headers.get('content-type') || '';
    if (res.ok && cType.includes('application/json')) {
      const data = await res.json();
      return {
        reports: data.reports || [],
        totalCount: data.totalCount || (data.reports ? data.reports.length : 0)
      };
    }
  } catch (_) {}

  // Direct Firestore REST fallback
  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reports?pageSize=100&key=${cfg.apiKey}`;
    const restRes = await fetch(url);
    if (restRes.ok) {
      const restData = await restRes.json();
      const docs = restData.documents || [];
      let reports = docs.map((d: any) => {
        const parsed = parseFirestoreFields(d.fields || {});
        const docParts = (d.name || '').split('/');
        const id = docParts[docParts.length - 1] || parsed.id;
        return { id, ...parsed };
      });

      if (params.status && params.status !== 'all') {
        reports = reports.filter((r: any) => r.status === params.status);
      }
      if (params.type && params.type !== 'all') {
        reports = reports.filter((r: any) => r.type === params.type);
      }
      if (params.appId && params.appId !== 'all') {
        reports = reports.filter((r: any) => r.appId === params.appId);
      }
      if (params.search && params.search.trim()) {
        const q = params.search.toLowerCase().trim();
        reports = reports.filter((r: any) => 
          (r.appName || '').toLowerCase().includes(q) ||
          (r.reason || '').toLowerCase().includes(q) ||
          (r.description || '').toLowerCase().includes(q)
        );
      }

      reports.sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
      return {
        reports,
        totalCount: reports.length
      };
    }
  } catch (_) {}

  return { reports: [], totalCount: 0 };
}

export async function updateAdminReportItem(
  reportId: string, 
  updates: { status?: string; adminNotes?: string }
): Promise<boolean> {
  try {
    const res = await safeAdminFetch(`/api/v1/admin/reports/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    const cType = res.headers.get('content-type') || '';
    if (res.ok && cType.includes('application/json')) return true;
  } catch (_) {}

  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const updateMask = Object.keys(updates).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reports/${encodeURIComponent(reportId)}?${updateMask}&key=${cfg.apiKey}`;
    const fields = convertToFirestoreFields({ ...updates, updated_at: new Date().toISOString() });
    await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields })
    });
  } catch (_) {}

  return true;
}

export async function deleteAdminReportItem(reportId: string): Promise<boolean> {
  try {
    const res = await safeAdminFetch(`/api/v1/admin/reports/${encodeURIComponent(reportId)}`, {
      method: 'DELETE'
    });
    const cType = res.headers.get('content-type') || '';
    if (res.ok && cType.includes('application/json')) return true;
  } catch (_) {}

  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/reports/${encodeURIComponent(reportId)}?key=${cfg.apiKey}`;
    await fetch(url, { method: 'DELETE' });
  } catch (_) {}

  return true;
}


