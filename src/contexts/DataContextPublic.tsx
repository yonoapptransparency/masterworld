import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { AppConfig, GlobalSettings, NewsItem, VideoItem } from '../typesPublic';
import { mockApps, mockApps as staticMockApps, mockSettings, mockNews, mockVideos, loadFullStaticDataset } from '../lib/lightFallback';

interface DataContextType {
  apps: AppConfig[];
  settings: GlobalSettings;
  news: NewsItem[];
  videos: VideoItem[];
  loading: boolean;
  loadedFromServer: boolean;
  appsSyncedWithServer: boolean;
  settingsSyncedWithServer: boolean;
  newsSyncedWithServer: boolean;
  videosSyncedWithServer?: boolean;
  serverAppsFetched?: boolean;
  serverNewsFetched?: boolean;
  serverVideosFetched?: boolean;
  isConnected?: boolean;
  isLive?: boolean;
  quotaExceeded?: boolean;
  lastSyncTime?: string;
  refreshAll?: (silent?: boolean) => Promise<void>;
  testCloudConnection?: () => Promise<boolean>;

  saveSettings: (s: GlobalSettings) => Promise<void>;
  saveApp: (a: AppConfig, n?: boolean) => Promise<void>;
  deleteApp: (id: string) => Promise<void>;
  saveNews: (n: NewsItem) => Promise<void>;
  deleteNews: (id: string) => Promise<void>;
  saveVideo: (v: VideoItem) => Promise<void>;
  deleteVideo: (id: string) => Promise<void>;
  syncDataToGithub: () => Promise<{ success: boolean; log: string }>;
  fetchApps: () => void;
  fetchSettings: () => void;
  fetchNews: () => void;
  fetchVideos: () => void;
  updateAppDetail?: (app: AppConfig) => void;
  mergeCatalogApps?: (incomingApps: AppConfig[]) => void;
  updateNewsDetail?: (newsItem: NewsItem) => void;
  revalidateForRoute?: (pathname: string) => void;
}

const DataContext = createContext<DataContextType | null>(null);

const ROUTE_REVALIDATE_TTL_MS = 90_000;

const isGatewayPathname = (pathname: string): boolean => {
  const p = String(pathname || '').toLowerCase().replace(/\/+$/, '') || '/';
  return (
    p.startsWith('/moreinfo/') ||
    p === '/moreinfo' ||
    p.startsWith('/gateway/') ||
    p.startsWith('/info/') ||
    p.startsWith('/moredetail/') ||
    p.startsWith('/download/')
  );
};

const isConstrainedNetwork = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  try {
    const conn = (navigator as unknown as {
      connection?: { saveData?: boolean; effectiveType?: string; rtt?: number; downlink?: number };
    }).connection;
    if (!conn) return false;
    if (conn.saveData) return true;
    const et = String(conn.effectiveType || '').toLowerCase();
    if (et === 'slow-2g' || et === '2g' || et === '3g') return true;
    if (typeof conn.rtt === 'number' && conn.rtt >= 400) return true;
    if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 1.5) return true;
  } catch (_) {}
  return false;
};

/**
 * Resilient JSON fetcher for public endpoints:
 * - Adaptive AbortController timeout (10s normal / 16s slow cellular) so hung sockets never lock in-flight promises.
 * - Uses `cache: 'no-cache'` by default so browser conditional ETag (`If-None-Match` -> `304 Not Modified`)
 *   revalidates cleanly with Cloudflare Edge without serving stale cached JSON across deployments.
 * - Retries once on transient network errors or 5xx/Cloudflare 52x edge blips while online.
 */
async function fetchJsonWithRetry<T = any>(
  url: string,
  options: { forceNoCache?: boolean; maxRetries?: number } = {}
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const maxRetries = options.maxRetries ?? 1;
  const timeoutMs = isConstrainedNetwork() ? 16000 : 10000;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        cache: options.forceNoCache ? 'no-store' : 'no-cache',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = (await res.json().catch(() => null)) as T | null;
        return { ok: true, status: res.status, data };
      }

      const isTransientStatus = res.status >= 500 || res.status === 408 || res.status === 429;
      if (!isTransientStatus || attempt >= maxRetries || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        return { ok: false, status: res.status, data: null };
      }
    } catch (_) {
      clearTimeout(timer);
      if (attempt >= maxRetries || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        return { ok: false, status: 0, data: null };
      }
    }

    const backoffMs = 350 + Math.floor(Math.random() * 250);
    await new Promise((resolve) => setTimeout(resolve, backoffMs));
  }

  return { ok: false, status: 0, data: null };
}

const areAppSnapshotsEqual = (prev: AppConfig[], incoming: AppConfig[]): boolean => {
  if (prev.length !== incoming.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const p = prev[i];
    const b = incoming[i];
    if (!p || !b) return false;
    if (
      p.id !== b.id ||
      p.slug !== b.slug ||
      p.name !== b.name ||
      p.icon_url !== b.icon_url ||
      p.version !== b.version ||
      p.file_size !== b.file_size ||
      p.developer !== b.developer ||
      p.category !== b.category ||
      p.seo_title !== b.seo_title ||
      p.seo_description !== b.seo_description ||
      p.meta_description !== b.meta_description ||
      p.updated_at !== b.updated_at ||
      Boolean(p.is_coming_soon) !== Boolean(b.is_coming_soon) ||
      (p.publish_date || '') !== (b.publish_date || '') ||
      Boolean(p.is_new) !== Boolean(b.is_new) ||
      Boolean(p.is_hot) !== Boolean(b.is_hot) ||
      p.serial_number !== b.serial_number ||
      p.rating !== b.rating ||
      p.safety_status !== b.safety_status ||
      (p.release_notes || '') !== (b.release_notes || '') ||
      (p.yellow_box_msg || '') !== (b.yellow_box_msg || '') ||
      (p.red_box_msg || '') !== (b.red_box_msg || '') ||
      (p.idea_box_msg || '') !== (b.idea_box_msg || '') ||
      Boolean(p.description_html) !== Boolean(b.description_html)
    ) {
      return false;
    }
  }
  return true;
};

const areNewsSnapshotsEqual = (prev: NewsItem[], incoming: NewsItem[]): boolean => {
  if (prev.length !== incoming.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const p = prev[i];
    const b = incoming[i];
    if (!p || !b) return false;
    if (
      p.id !== b.id ||
      p.slug !== b.slug ||
      p.title !== b.title ||
      p.updated_at !== b.updated_at ||
      p.date !== b.date ||
      p.image_url !== b.image_url ||
      p.description !== b.description ||
      p.category !== b.category ||
      Boolean(p.sync_to_public) !== Boolean(b.sync_to_public)
    ) {
      return false;
    }
  }
  return true;
};

const areVideoSnapshotsEqual = (prev: VideoItem[], incoming: VideoItem[]): boolean => {
  if (prev.length !== incoming.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const p = prev[i];
    const b = incoming[i];
    if (!p || !b) return false;
    if (
      p.id !== b.id ||
      p.slug !== b.slug ||
      p.title !== b.title ||
      p.description !== b.description ||
      p.youtube_url !== b.youtube_url ||
      p.video_url !== b.video_url ||
      p.thumbnail !== b.thumbnail ||
      p.thumbnail_url !== b.thumbnail_url ||
      p.created_at !== b.created_at
    ) {
      return false;
    }
  }
  return true;
};

const DATA_CACHE_KEY = 'yd_public_data_cache_v5';

// Strict canonical deduplication utilities to guarantee zero duplicate app cards or news items
const mergeUniqueApps = (baseList: AppConfig[], incomingList: AppConfig[]): AppConfig[] => {
  const map = new Map<string, AppConfig>();
  const idToKey = new Map<string, string>();

  // 1. Seed base apps keyed by clean canonical slug / id
  for (const app of (baseList || [])) {
    if (!app) continue;
    const key = (app.slug || app.id || '').toLowerCase().trim();
    const idKey = (app.id || '').toLowerCase().trim();
    if (key) {
      map.set(key, { ...app });
      if (idKey) idToKey.set(idKey, key);
    }
  }

  const incomingKeys = new Set<string>();

  // 2. Merge incoming / updated items by ID or canonical key
  for (const app of (incomingList || [])) {
    if (!app) continue;
    const key = (app.slug || app.id || '').toLowerCase().trim();
    const idKey = (app.id || '').toLowerCase().trim();
    if (key) {
      incomingKeys.add(key);
      const prevKeyById = idKey ? idToKey.get(idKey) : undefined;
      const existing = map.get(key) || (prevKeyById ? map.get(prevKeyById) : undefined);
      if (prevKeyById && prevKeyById !== key) {
        map.delete(prevKeyById);
      }
      if (idKey) idToKey.set(idKey, key);

      if (existing) {
        map.set(key, {
          ...existing,
          ...app,
          description_html: (app.description_html && app.description_html.trim().length > 10)
            ? app.description_html
            : (existing.description_html || ''),
          features_html: (app.features_html && app.features_html.trim().length > 5)
            ? app.features_html
            : (existing.features_html || ''),
          screenshots: (Array.isArray(app.screenshots) && app.screenshots.length > 0)
            ? app.screenshots
            : (existing.screenshots || []),
          faqs: (Array.isArray(app.faqs) && app.faqs.length > 0)
            ? app.faqs
            : (existing.faqs || []),
          custom_admin_box_html: app.custom_admin_box_html || existing.custom_admin_box_html || '',
          custom_admin_box_heading: app.custom_admin_box_heading || existing.custom_admin_box_heading || '',
          release_notes: app.release_notes || existing.release_notes || '',
          yellow_box_msg: app.yellow_box_msg || existing.yellow_box_msg || '',
          red_box_msg: app.red_box_msg || existing.red_box_msg || '',
          idea_box_msg: app.idea_box_msg || existing.idea_box_msg || '',
        });
      } else {
        map.set(key, { ...app });
      }
    }
  }

  // When incomingList is a full catalog snapshot (not a trimmed route slice or partial chunk), enforce authoritative membership
  const isFullCatalogIncoming = Array.isArray(incomingList) && incomingList.length >= 50 && incomingList.length >= (baseList?.length || 0) * 0.8;
  if (isFullCatalogIncoming) {
    return Array.from(map.entries())
      .filter(([k]) => incomingKeys.has(k))
      .map(([, v]) => v);
  }

  return Array.from(map.values());
};

const mergeUniqueNews = (baseList: NewsItem[], incomingList: NewsItem[]): NewsItem[] => {
  const map = new Map<string, NewsItem>();
  const idToKey = new Map<string, string>();

  for (const item of (baseList || [])) {
    if (!item) continue;
    const key = (item.slug || item.id || '').toLowerCase().trim();
    const idKey = (item.id || '').toLowerCase().trim();
    if (key) {
      map.set(key, { ...item });
      if (idKey) idToKey.set(idKey, key);
    }
  }

  const incomingKeys = new Set<string>();

  for (const item of (incomingList || [])) {
    if (!item) continue;
    const key = (item.slug || item.id || '').toLowerCase().trim();
    const idKey = (item.id || '').toLowerCase().trim();
    if (key) {
      incomingKeys.add(key);
      const prevKeyById = idKey ? idToKey.get(idKey) : undefined;
      const existing = map.get(key) || (prevKeyById ? map.get(prevKeyById) : undefined);
      if (prevKeyById && prevKeyById !== key) {
        map.delete(prevKeyById);
      }
      if (idKey) idToKey.set(idKey, key);

      if (existing) {
        const incomingContent = item.content || item.description_html || '';
        const existingContent = existing.content || existing.description_html || '';

        const isIncomingFull = incomingContent.trim().length > 250 && incomingContent.trim() !== (item.description || '').trim();
        const isExistingFull = existingContent.trim().length > 250 && existingContent.trim() !== (existing.description || '').trim();

        let finalContent = existingContent;
        if (isIncomingFull) {
          finalContent = incomingContent;
        } else if (!isExistingFull) {
          finalContent = incomingContent || existingContent;
        }

        map.set(key, {
          ...existing,
          ...item,
          content: finalContent,
          description_html: finalContent,
        });
      } else {
        map.set(key, { ...item });
      }
    }
  }

  const isFullNewsIncoming = Array.isArray(incomingList) && incomingList.length > 10 && incomingList.length >= (baseList?.length || 0) * 0.8;
  if (isFullNewsIncoming) {
    return Array.from(map.entries())
      .filter(([k]) => incomingKeys.has(k))
      .map(([, v]) => v);
  }

  return Array.from(map.values());
};

const getInitialCache = () => {
  try {
    if (typeof window !== 'undefined' && (window as any).__INITIAL_DATA__) {
      const initData = (window as any).__INITIAL_DATA__;
      if (
        initData &&
        ((Array.isArray(initData.apps) && initData.apps.length > 0) ||
          (Array.isArray(initData.news) && initData.news.length > 0) ||
          (Array.isArray(initData.videos) && initData.videos.length > 0) ||
          (initData.settings && Object.keys(initData.settings).length > 0))
      ) {
        return initData;
      }
    }
  } catch (e) {}
  return null;
};

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialCache = React.useMemo(() => getInitialCache(), []);

  const [apps, setApps] = useState<AppConfig[]>(() => {
    const initApps = (initialCache?.apps && Array.isArray(initialCache.apps)) ? initialCache.apps : [];
    const staticApps = (staticMockApps && Array.isArray(staticMockApps) && staticMockApps.length > 0) ? staticMockApps : mockApps;
    return mergeUniqueApps(staticApps, initApps);
  });
  
  const [settings, setSettings] = useState<GlobalSettings>(() => {
    if (initialCache?.settings && Object.keys(initialCache.settings).length > 0) {
      return { ...mockSettings, ...initialCache.settings };
    }
    return mockSettings;
  });
  
  const [news, setNews] = useState<NewsItem[]>(() => {
    const initNews = (initialCache?.news && Array.isArray(initialCache.news)) ? initialCache.news : [];
    const staticNews = (mockNews && Array.isArray(mockNews)) ? mockNews : [];
    return mergeUniqueNews(staticNews, initNews);
  });
  
  const [videos, setVideos] = useState<VideoItem[]>(() => {
    if (initialCache?.videos && Array.isArray(initialCache.videos) && initialCache.videos.length > 0) {
      return initialCache.videos;
    }
    return mockVideos;
  });

  const [loading, setLoading] = useState(() => apps.length === 0 && !initialCache);
  const [loadedFromServer, setLoadedFromServer] = useState(() => apps.length > 0 || Boolean(initialCache));
  const [isLive, setIsLive] = useState(true);

  const appsLengthRef = React.useRef<number>(apps.length);
  appsLengthRef.current = apps.length;

  const newsInFlightRef = React.useRef<Promise<void> | null>(null);
  const settingsInFlightRef = React.useRef<Promise<void> | null>(null);
  const videosInFlightRef = React.useRef<Promise<void> | null>(null);
  const backupInFlightRef = React.useRef<Promise<void> | null>(null);

  const hasFullCatalogSettingsInCache = Boolean(
    initialCache?.settings &&
    (
      initialCache.settings.seo_title ||
      initialCache.settings.meta_description ||
      initialCache.settings.hero_title_text ||
      initialCache.settings.category_seo !== undefined
    )
  );

  const lastFetchedRef = React.useRef<{ apps: number; settings: number; news: number; videos: number }>({
    apps: initialCache?.apps && Array.isArray(initialCache.apps) && initialCache.apps.length >= 50 ? Date.now() : 0,
    settings: hasFullCatalogSettingsInCache ? Date.now() : 0,
    news: initialCache?.news && Array.isArray(initialCache.news) && initialCache.news.length > 0 ? Date.now() : 0,
    videos: initialCache?.videos && Array.isArray(initialCache.videos) && initialCache.videos.length > 0 ? Date.now() : 0,
  });

  const mergeSettingsIfChanged = (prev: GlobalSettings, incoming: Partial<GlobalSettings>): GlobalSettings => {
    let changed = false;
    const prevRec = prev as Record<string, any>;
    const incRec = incoming as Record<string, any>;
    for (const key of Object.keys(incRec)) {
      const nextVal = incRec[key];
      const prevVal = prevRec[key];
      if (prevVal === nextVal) continue;
      if (
        prevVal &&
        nextVal &&
        typeof prevVal === 'object' &&
        typeof nextVal === 'object'
      ) {
        try {
          if (JSON.stringify(prevVal) === JSON.stringify(nextVal)) continue;
        } catch (_) {}
      }
      changed = true;
      break;
    }
    return changed ? { ...prev, ...incoming } : prev;
  };

  // Dedicated lightweight fetchers for each section on-demand when URL/route changes
  const fetchNews = useCallback(async () => {
    if (newsInFlightRef.current) return newsInFlightRef.current;
    const task = (async () => {
      try {
        const result = await fetchJsonWithRetry<{ news?: NewsItem[] }>('/api/v1/public/news');
        if (result.ok && result.data?.news && Array.isArray(result.data.news) && result.data.news.length > 0) {
          lastFetchedRef.current.news = Date.now();
          setNews(prev => (areNewsSnapshotsEqual(prev, result.data!.news!) ? prev : mergeUniqueNews(prev, result.data!.news!)));
          return;
        }
      } catch (e) {
        console.warn("Public news fetch warning:", e);
      }
      try {
        const full = await loadFullStaticDataset();
        if (full?.news && Array.isArray(full.news) && full.news.length > 0) {
          setNews(prev => mergeUniqueNews(prev, full.news));
        }
      } catch (_) {}
    })().finally(() => {
      newsInFlightRef.current = null;
    });
    newsInFlightRef.current = task;
    return task;
  }, []);

  const fetchSettings = useCallback(async () => {
    if (settingsInFlightRef.current) return settingsInFlightRef.current;
    const task = (async () => {
      try {
        const result = await fetchJsonWithRetry<{ settings?: GlobalSettings }>('/api/v1/public/settings');
        if (result.ok && result.data?.settings && Object.keys(result.data.settings).length > 0) {
          lastFetchedRef.current.settings = Date.now();
          setSettings(prev => mergeSettingsIfChanged(prev, result.data!.settings!));
          return;
        }
      } catch (e) {
        console.warn("Public settings fetch warning:", e);
      }
      // Resilient fallback only when live settings API is unavailable
      try {
        const full = await loadFullStaticDataset();
        if (full?.settings && Object.keys(full.settings).length > 0) {
          setSettings(prev => {
            const prevRec = prev as Record<string, any>;
            const fullRec = full.settings as Record<string, any>;
            const hasMissing = Object.keys(fullRec).some(k => prevRec[k] === undefined && fullRec[k] !== undefined);
            return hasMissing ? { ...full.settings, ...prev } : prev;
          });
        }
      } catch (_) {}
    })().finally(() => {
      settingsInFlightRef.current = null;
    });
    settingsInFlightRef.current = task;
    return task;
  }, []);

  const fetchVideos = useCallback(async () => {
    if (videosInFlightRef.current) return videosInFlightRef.current;
    const task = (async () => {
      try {
        const result = await fetchJsonWithRetry<{ videos?: VideoItem[] }>('/api/v1/public/videos');
        if (result.ok && result.data?.videos && Array.isArray(result.data.videos) && result.data.videos.length > 0) {
          lastFetchedRef.current.videos = Date.now();
          setVideos(prev => (areVideoSnapshotsEqual(prev, result.data!.videos!) ? prev : result.data!.videos!));
          return;
        }
      } catch (e) {
        console.warn("Public videos fetch warning:", e);
      }
      try {
        const full = await loadFullStaticDataset();
        if (full?.videos && Array.isArray(full.videos) && full.videos.length > 0) {
          setVideos(full.videos);
        }
      } catch (_) {}
    })().finally(() => {
      videosInFlightRef.current = null;
    });
    videosInFlightRef.current = task;
    return task;
  }, []);

  // Fetch from server backup endpoint with fast ETag revalidation, adaptive timeout/retry, & in-flight deduplication
  const fetchBackupData = useCallback(async (silent = false, forceNoCache = false) => {
    if (!forceNoCache && backupInFlightRef.current) return backupInFlightRef.current;
    const task = (async () => {
      try {
        if (!silent && appsLengthRef.current === 0) setLoading(true);
        const url = forceNoCache ? `/api/v1/public/backup-data?t=${Date.now()}` : '/api/v1/public/backup-data';
        const result = await fetchJsonWithRetry<{
          apps?: AppConfig[];
          settings?: GlobalSettings;
          news?: NewsItem[];
          videos?: VideoItem[];
        }>(url, { forceNoCache });
        if (result.ok && result.data) {
          const backup = result.data;
          try {
            // Remove legacy multi-megabyte localStorage entry if present to free browser storage and avoid main-thread stalls
            localStorage.removeItem(DATA_CACHE_KEY);
          } catch (e) {}

          const now = Date.now();
          if (backup.apps && Array.isArray(backup.apps) && backup.apps.length >= 50) {
            lastFetchedRef.current.apps = now;
            setApps(prev => (areAppSnapshotsEqual(prev, backup.apps!) ? prev : mergeUniqueApps(prev, backup.apps!)));
          } else {
            // Server backup was incomplete or offline; guarantee 100% catalog availability from static dataset
            loadFullStaticDataset().then(full => {
              if (full?.apps && full.apps.length > 0) {
                setApps(prev => mergeUniqueApps(prev, full.apps));
              }
            }).catch(() => {});
          }
          if (backup.settings && Object.keys(backup.settings).length > 0) {
            lastFetchedRef.current.settings = now;
            setSettings(prev => mergeSettingsIfChanged(prev, backup.settings!));
          }
          if (backup.news && Array.isArray(backup.news) && backup.news.length > 0) {
            lastFetchedRef.current.news = now;
            setNews(prev => (areNewsSnapshotsEqual(prev, backup.news!) ? prev : mergeUniqueNews(prev, backup.news!)));
          }
          if (backup.videos && Array.isArray(backup.videos) && backup.videos.length > 0) {
            lastFetchedRef.current.videos = now;
            setVideos(prev => (areVideoSnapshotsEqual(prev, backup.videos!) ? prev : backup.videos!));
          }
          setLoadedFromServer(true);
        } else {
          // Non-OK backup API response; fall back to static dataset for guaranteed catalog availability
          loadFullStaticDataset().then(full => {
            if (full?.apps && full.apps.length > 0) {
              setApps(prev => mergeUniqueApps(prev, full.apps));
            }
          }).catch(() => {});
        }
      } catch (e) {
        console.warn("Public backup data fetch failed, falling back to static dataset:", e);
        loadFullStaticDataset().then(full => {
          if (full?.apps && full.apps.length > 0) {
            setApps(prev => mergeUniqueApps(prev, full.apps));
          }
        }).catch(() => {});
      } finally {
        setLoading(false);
      }
    })().finally(() => {
      backupInFlightRef.current = null;
    });
    backupInFlightRef.current = task;
    return task;
  }, []);

  // Route-scoped freshness revalidation (strictly skips gateway routes; uses lightweight ETag 304 when unchanged)
  const revalidateForRoute = useCallback(
    (pathname: string) => {
      if (typeof window === 'undefined') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (isGatewayPathname(pathname)) return;

      const p = String(pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
      const now = Date.now();
      const ts = lastFetchedRef.current;

      const isCatalog =
        p === '/' ||
        p === '/new-apps' ||
        p.startsWith('/categories') ||
        p.startsWith('/category') ||
        p.startsWith('/safety');

      if (isCatalog) {
        if (appsLengthRef.current < 50 || now - ts.apps > ROUTE_REVALIDATE_TTL_MS) {
          void fetchBackupData(true);
        } else if (now - ts.settings > ROUTE_REVALIDATE_TTL_MS) {
          void fetchSettings();
        }
        return;
      }

      if (p === '/news' || p.startsWith('/news/')) {
        if (now - ts.news > ROUTE_REVALIDATE_TTL_MS) {
          void fetchNews();
        }
        return;
      }

      if (p === '/videos' || p.startsWith('/videos/') || p.startsWith('/video/')) {
        if (now - ts.videos > ROUTE_REVALIDATE_TTL_MS) {
          void fetchVideos();
        }
        return;
      }

      const isSettingsBackedRoute =
        p === '/about' ||
        p === '/contact' ||
        p === '/privacy' ||
        p === '/terms' ||
        p === '/disclaimer' ||
        p === '/notice' ||
        p === '/ethics' ||
        p === '/responsibility' ||
        p === '/report-removal' ||
        p === '/faq' ||
        p === '/faqs' ||
        p === '/developers';

      if (isSettingsBackedRoute && now - ts.settings > ROUTE_REVALIDATE_TTL_MS) {
        void fetchSettings();
      }
    },
    [fetchBackupData, fetchNews, fetchSettings, fetchVideos]
  );

  useEffect(() => {
    // Only fetch full catalog backup data on catalog routes or non-gateway routes when SSR cache was completely absent,
    // OR immediately after an Admin edit / Admin -> Public mode switch to guarantee zero drift.
    const p = typeof window !== 'undefined' ? window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/' : '';
    const isGateway =
      p.startsWith('/moreinfo/') ||
      p.startsWith('/gateway/') ||
      p.startsWith('/info/') ||
      p.startsWith('/moredetail/') ||
      p.startsWith('/download/');
    if (isGateway) return;

    let hasRecentAdminMutation = false;
    if (typeof window !== 'undefined') {
      const winTs = Number((window as any).__rdAdminMutatedAt || 0);
      let sessTs = 0;
      try {
        sessTs = Number(sessionStorage.getItem('rd_admin_mutated_at') || 0);
      } catch (_) {}
      const latestMutation = Math.max(winTs, sessTs);
      if (latestMutation > 0 && Date.now() - latestMutation < 10 * 60 * 1000) {
        hasRecentAdminMutation = true;
      }
    }

    const isCatalog = p === '/' || p === '/new-apps' || p.startsWith('/categories') || p.startsWith('/category') || p.startsWith('/safety');
    if (hasRecentAdminMutation) {
      fetchBackupData(true, true);
    } else if (isCatalog && appsLengthRef.current < 50) {
      fetchBackupData(false);
    } else if (!initialCache && appsLengthRef.current === 0) {
      fetchBackupData(true);
    }
  }, [fetchBackupData, initialCache]);

  // Ensure full catalog is loaded if user navigates to catalog listing routes, opens search, regains network, or receives live catalog update
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let hiddenAt = 0;
    const checkCatalogRoute = () => {
      revalidateForRoute(window.location.pathname);
    };
    const handleSearchOpen = () => {
      if (isGatewayPathname(window.location.pathname)) return;
      if (appsLengthRef.current < 50) {
        fetchBackupData(true);
      }
    };
    const handleCatalogUpdated = () => {
      if (isGatewayPathname(window.location.pathname)) return;
      fetchBackupData(true, true);
    };
    const handleOnline = () => {
      if (isGatewayPathname(window.location.pathname)) return;
      revalidateForRoute(window.location.pathname);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (document.visibilityState === 'visible' && hiddenAt > 0 && Date.now() - hiddenAt > 120_000) {
        hiddenAt = 0;
        if (!isGatewayPathname(window.location.pathname)) {
          revalidateForRoute(window.location.pathname);
        }
      }
    };
    window.addEventListener('popstate', checkCatalogRoute);
    window.addEventListener('open-search-modal', handleSearchOpen);
    window.addEventListener('rd-catalog-updated', handleCatalogUpdated);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('popstate', checkCatalogRoute);
      window.removeEventListener('open-search-modal', handleSearchOpen);
      window.removeEventListener('rd-catalog-updated', handleCatalogUpdated);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchBackupData, revalidateForRoute]);

  const resolvedSettings = React.useMemo(() => {
    const defaultLogo = "https://res.cloudinary.com/diewalae4/image/upload/v1786624142/1000134293_sbicyb.png";
    const isStaleAsset = (u?: string) =>
      !u || u.includes('1000132678_1_ro1ftj') || u.includes('ezgif') || u.includes('1000134161_11zon_fgqzz6');
    const resolvedLogo = isStaleAsset(settings?.logo_url) ? defaultLogo : settings!.logo_url;
    const resolvedFav = isStaleAsset(settings?.favicon_url) ? resolvedLogo : settings!.favicon_url;
    return {
      ...settings,
      favicon_url: resolvedFav,
      logo_url: resolvedLogo
    };
  }, [settings]);

  const updateAppDetail = useCallback((updatedApp: AppConfig) => {
    if (!updatedApp || (!updatedApp.slug && !updatedApp.id)) return;
    const updateId = updatedApp.id ? String(updatedApp.id).trim() : '';
    const updateSlug = updatedApp.slug ? String(updatedApp.slug).toLowerCase().trim() : '';

    setApps(prevApps => {
      const index = prevApps.findIndex(a => 
        (updateId && a.id && String(a.id).trim() === updateId) ||
        (updateSlug && a.slug && String(a.slug).toLowerCase().trim() === updateSlug)
      );
      if (index >= 0) {
        const existing = prevApps[index];
        const merged = { ...existing, ...updatedApp };
        try {
          if (JSON.stringify(existing) === JSON.stringify(merged)) {
            return prevApps;
          }
        } catch (_) {}
        const next = [...prevApps];
        next[index] = merged;
        return next;
      }
      return [...prevApps, updatedApp];
    });
  }, []);

  const updateNewsDetail = useCallback((updatedNews: NewsItem) => {
    if (!updatedNews || (!updatedNews.slug && !updatedNews.id)) return;
    const updateId = updatedNews.id ? String(updatedNews.id).trim().toLowerCase() : '';
    const updateSlug = updatedNews.slug ? String(updatedNews.slug).toLowerCase().trim() : '';

    setNews(prevNews => {
      const index = prevNews.findIndex(n => 
        (updateId && n.id && String(n.id).trim().toLowerCase() === updateId) ||
        (updateSlug && n.slug && String(n.slug).toLowerCase().trim() === updateSlug)
      );
      if (index >= 0) {
        const next = [...prevNews];
        next[index] = { ...next[index], ...updatedNews };
        return next;
      }
      return [updatedNews, ...prevNews];
    });
  }, []);

  const mergeCatalogApps = useCallback((incomingApps: AppConfig[]) => {
    if (!Array.isArray(incomingApps) || incomingApps.length === 0) return;
    setApps(prev => mergeUniqueApps(prev, incomingApps));
    setLoadedFromServer(true);
    setLoading(false);
  }, []);

  const value = React.useMemo<DataContextType>(() => ({
    apps,
    settings: resolvedSettings,
    news,
    videos,
    loading,
    loadedFromServer,
    serverAppsFetched: true,
    serverNewsFetched: true,
    serverVideosFetched: true,
    appsSyncedWithServer: true,
    settingsSyncedWithServer: true,
    newsSyncedWithServer: true,
    isLive,
    refreshAll: fetchBackupData,
    updateAppDetail,
    mergeCatalogApps,
    updateNewsDetail,
    revalidateForRoute,

    // Dummy admin handlers for public view interface compliance
    saveSettings: async () => {},
    saveApp: async () => {},
    deleteApp: async () => {},
    saveNews: async () => {},
    deleteNews: async () => {},
    saveVideo: async () => {},
    deleteVideo: async () => {},
    syncDataToGithub: async () => ({ success: false, log: 'Not available in public repo' }),
    fetchApps: fetchBackupData,
    fetchSettings,
    fetchNews,
    fetchVideos,
  }), [apps, resolvedSettings, news, videos, loading, loadedFromServer, isLive, fetchBackupData, fetchSettings, fetchNews, fetchVideos, updateAppDetail, mergeCatalogApps, updateNewsDetail, revalidateForRoute]);

  return (
    <DataContext.Provider value={value}>
      {children}
    </DataContext.Provider>
  );
};

export const useData = (): DataContextType => {
  const context = useContext(DataContext);
  if (!context) {
    return {
      apps: mockApps as any,
      settings: mockSettings as any,
      news: mockNews as any,
      videos: mockVideos as any,
      loading: false,
      loadedFromServer: true,
      appsSyncedWithServer: true,
      settingsSyncedWithServer: true,
      newsSyncedWithServer: true,
      videosSyncedWithServer: true,
      serverAppsFetched: true,
      serverNewsFetched: true,
      serverVideosFetched: true,
      isConnected: true,
      isLive: true,
      quotaExceeded: false,
      lastSyncTime: '',
      testCloudConnection: async () => true,
      refreshAll: async () => {},
      saveSettings: async () => {},
      saveApp: async () => {},
      deleteApp: async () => {},
      saveNews: async () => {},
      deleteNews: async () => {},
      saveVideo: async () => {},
      deleteVideo: async () => {},
      syncDataToGithub: async () => ({ success: false, log: '' }),
      fetchApps: () => {},
      fetchSettings: () => {},
      fetchNews: () => {},
      fetchVideos: () => {},
      updateAppDetail: () => {},
    };
  }
  return context;
};
