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
}

const DataContext = createContext<DataContextType | null>(null);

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
        typeof nextVal === 'object' &&
        Array.isArray(prevVal) === Array.isArray(nextVal)
      ) {
        if (Array.isArray(prevVal) && prevVal.length === nextVal.length && prevVal.length === 0) continue;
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
        const res = await fetch('/api/v1/public/news', {
          headers: { 'Accept': 'application/json' }
        });
        if (res.ok) {
          const payload = await res.json();
          if (payload?.news && Array.isArray(payload.news) && payload.news.length > 0) {
            setNews(prev => mergeUniqueNews(prev, payload.news));
            return;
          }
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
      // Immediately hydrate any stripped legal/static HTML fields from static dataset in 0ms
      loadFullStaticDataset().then(full => {
        if (full?.settings && Object.keys(full.settings).length > 0) {
          setSettings(prev => {
            const prevRec = prev as Record<string, any>;
            const fullRec = full.settings as Record<string, any>;
            const hasMissing = Object.keys(fullRec).some(k => prevRec[k] === undefined && fullRec[k] !== undefined);
            return hasMissing ? { ...full.settings, ...prev } : prev;
          });
        }
      }).catch(() => {});

      try {
        const res = await fetch('/api/v1/public/settings', {
          headers: { 'Accept': 'application/json' }
        });
        if (res.ok) {
          const payload = await res.json();
          if (payload?.settings && Object.keys(payload.settings).length > 0) {
            setSettings(prev => mergeSettingsIfChanged(prev, payload.settings));
            return;
          }
        }
      } catch (e) {
        console.warn("Public settings fetch warning:", e);
      }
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
        const res = await fetch('/api/v1/public/videos', {
          headers: { 'Accept': 'application/json' }
        });
        if (res.ok) {
          const payload = await res.json();
          if (payload?.videos && Array.isArray(payload.videos) && payload.videos.length > 0) {
            setVideos(payload.videos);
            return;
          }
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

  // Fetch from server backup endpoint with fast memory caching & in-flight deduplication
  const fetchBackupData = useCallback(async (silent = false, forceNoCache = false) => {
    if (!forceNoCache && backupInFlightRef.current) return backupInFlightRef.current;
    const task = (async () => {
      try {
        if (!silent && appsLengthRef.current === 0) setLoading(true);
        const url = forceNoCache ? `/api/v1/public/backup-data?t=${Date.now()}` : '/api/v1/public/backup-data';
        const res = await fetch(url, {
          headers: { 'Accept': 'application/json' },
          ...(forceNoCache ? { cache: 'no-store' as RequestCache } : {})
        });
        if (res.ok) {
          const backup = await res.json();
          if (backup) {
            try {
              // Remove legacy multi-megabyte localStorage entry if present to free browser storage and avoid main-thread stalls
              localStorage.removeItem(DATA_CACHE_KEY);
            } catch (e) {}

            if (backup.apps && Array.isArray(backup.apps) && backup.apps.length >= 50) {
              setApps(prev => {
                if (prev.length === backup.apps.length) {
                  const prevHasNewerOrEqual = prev.every((p, idx) => {
                    const b = backup.apps[idx];
                    return (
                      b &&
                      p.slug === b.slug &&
                      p.name === b.name &&
                      p.seo_title === b.seo_title &&
                      p.updated_at === b.updated_at &&
                      Boolean(p.is_coming_soon) === Boolean(b.is_coming_soon) &&
                      (p.publish_date || '') === (b.publish_date || '') &&
                      Boolean(p.is_new) === Boolean(b.is_new) &&
                      Boolean(p.is_hot) === Boolean(b.is_hot) &&
                      p.serial_number === b.serial_number &&
                      p.rating === b.rating &&
                      p.safety_status === b.safety_status &&
                      Boolean(p.description_html) === Boolean(b.description_html)
                    );
                  });
                  if (prevHasNewerOrEqual) return prev;
                }
                return mergeUniqueApps(prev, backup.apps);
              });
            } else {
              // Server backup was incomplete or offline; guarantee 100% catalog availability from static dataset
              loadFullStaticDataset().then(full => {
                if (full?.apps && full.apps.length > 0) {
                  setApps(prev => mergeUniqueApps(prev, full.apps));
                }
              }).catch(() => {});
            }
            if (backup.settings && Object.keys(backup.settings).length > 0) {
              setSettings(prev => mergeSettingsIfChanged(prev, backup.settings));
            }
            if (backup.news && Array.isArray(backup.news) && backup.news.length > 0) {
              setNews(prev => {
                if (prev.length === backup.news.length && prev[0]?.slug === backup.news[0]?.slug && prev[0]?.updated_at === backup.news[0]?.updated_at) {
                  return prev;
                }
                return mergeUniqueNews(prev, backup.news);
              });
            }
            if (backup.videos && Array.isArray(backup.videos) && backup.videos.length > 0) {
              setVideos(prev => {
                if (prev.length === backup.videos.length && prev[0]?.id === backup.videos[0]?.id) {
                  return prev;
                }
                return backup.videos;
              });
            }
            setLoadedFromServer(true);
          }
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

  // Ensure full catalog is loaded if user navigates to catalog listing routes, opens search, or receives live catalog update
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const checkCatalogRoute = () => {
      const p = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
      const isCatalog = p === '/' || p === '/new-apps' || p.startsWith('/categories') || p.startsWith('/category') || p.startsWith('/safety');
      if (isCatalog && appsLengthRef.current < 50) {
        fetchBackupData(true);
      }
    };
    const handleSearchOpen = () => {
      if (appsLengthRef.current < 50) {
        fetchBackupData(true);
      }
    };
    const handleCatalogUpdated = () => {
      fetchBackupData(true, true);
    };
    window.addEventListener('popstate', checkCatalogRoute);
    window.addEventListener('open-search-modal', handleSearchOpen);
    window.addEventListener('rd-catalog-updated', handleCatalogUpdated);
    return () => {
      window.removeEventListener('popstate', checkCatalogRoute);
      window.removeEventListener('open-search-modal', handleSearchOpen);
      window.removeEventListener('rd-catalog-updated', handleCatalogUpdated);
    };
  }, [fetchBackupData]);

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
        if (
          existing.description_html === updatedApp.description_html &&
          existing.features_html === updatedApp.features_html &&
          existing.updated_at === updatedApp.updated_at &&
          existing.version === updatedApp.version &&
          Boolean(existing.is_coming_soon) === Boolean(updatedApp.is_coming_soon) &&
          (existing.publish_date || '') === (updatedApp.publish_date || '') &&
          Boolean(existing.is_new) === Boolean(updatedApp.is_new) &&
          Boolean(existing.is_hot) === Boolean(updatedApp.is_hot) &&
          existing.name === updatedApp.name &&
          existing.category === updatedApp.category &&
          existing.rating === updatedApp.rating &&
          existing.safety_status === updatedApp.safety_status
        ) {
          return prevApps;
        }
        const next = [...prevApps];
        next[index] = { ...next[index], ...updatedApp };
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
  }), [apps, resolvedSettings, news, videos, loading, loadedFromServer, isLive, fetchBackupData, fetchSettings, fetchNews, fetchVideos, updateAppDetail, mergeCatalogApps, updateNewsDetail]);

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
