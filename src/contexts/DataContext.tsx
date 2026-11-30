import React, { createContext, useContext, useMemo, useEffect } from 'react';
import { doc, getDocFromServer } from 'firebase/firestore';
import { db, isFirebaseReal } from '../lib/firebase';
import { AppConfig, GlobalSettings, NewsItem, VideoItem } from '../types';
import { useDataSync } from '../hooks/useDataSync';
import { useGitHubSync } from '../hooks/useGitHubSync';
import { useDataActions } from '../hooks/useDataActions';
import { fetchBackupData } from '../services/dataService';
import { adminFetch } from '../services/adminAuthService';
import { getAdminPath } from '../lib/utils';
import { toast } from '../components/Toast';
import { mockApps, mockSettings, mockNews, mockVideos } from '../lib/staticData';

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
  videosSyncedWithServer: boolean;
  serverAppsFetched: boolean;
  serverNewsFetched: boolean;
  serverVideosFetched: boolean;
  syncVersion: number;
  lastSyncTime: string | null;
  dataSource: 'firebase' | 'local_backup' | 'loading';
  isRefreshing: boolean;
  reloadServerData: (silent?: boolean) => Promise<void>;
  refreshAll: (silent?: boolean) => Promise<void>;
  testCloudConnection: () => Promise<boolean>;
  saveAppSingle: (app: any) => Promise<any>;
  deleteAppSingle: (id: string) => Promise<void>;
  saveSettingsSection: (section: string, data: any) => Promise<any>;
  saveApps: (apps: AppConfig[]) => Promise<void>;
  saveSettings: (settings: Partial<GlobalSettings>) => Promise<void>;
  saveNewsSingle: (item: NewsItem) => Promise<NewsItem>;
  deleteNewsSingle: (id: string) => Promise<void>;
  saveNews: (news: NewsItem[]) => Promise<void>;
  saveVideoSingle: (item: VideoItem) => Promise<VideoItem>;
  deleteVideoSingle: (id: string) => Promise<void>;
  saveVideos: (videos: VideoItem[]) => Promise<void>;
  isConnected: boolean | null;
  isLive: boolean;
  quotaExceeded: boolean;
  gitConfig: any;
  gitConfigLoading: boolean;
  saveGitConfig: (config: any) => Promise<void>;
  pushAllToGitHub: (customConfig?: any, onProgress?: any, ...args: any[]) => Promise<any>;
}


const DataContext = createContext<DataContextType | null>(null);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const sync = useDataSync();
  const github = useGitHubSync(
    sync.apps, 
    sync.settings, 
    sync.news, 
    sync.videos, 
    null // Placeholder for now, we will assign it below
  );
  
  const actions = useDataActions(
    sync.apps, sync.setApps,
    sync.settings, sync.setSettings,
    sync.news, sync.setNews,
    sync.videos, sync.setVideos,
    github.getAdminToken
  );

  // Update github's reference to updateLocalContainerBackup
  (github as any).updateLocalContainerBackup = actions.updateLocalContainerBackup;

  const testCloudConnection = React.useCallback(async () => {
    if (!isFirebaseReal || !db) return false;
    try {
      await getDocFromServer(doc(db, 'store_data', 'public_settings'));
      sync.setIsConnected(true);
      sync.setIsLive(true);
      return true;
    } catch {
      return false;
    }
  }, [sync.setIsConnected, sync.setIsLive]);

  const refreshAll = React.useCallback(async (silent = false) => {
    if (!silent) sync.setLoading(true);
    try {
      sync.setSyncVersion(v => v + 1);
      sync.setLastSyncTime(new Date().toLocaleTimeString());
      
      const res = await adminFetch('/api/v1/admin/data?refresh=1');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.apps) && data.apps.length > 0) sync.setApps(data.apps);
        if (data.settings && Object.keys(data.settings).length > 0) sync.setSettings(data.settings);
        if (Array.isArray(data.news) && data.news.length > 0) sync.setNews(data.news);
        if (Array.isArray(data.videos) && data.videos.length > 0) sync.setVideos(data.videos);
        toast('Platform data synchronized with Firestore.', 'success');
      }
    } catch (err: any) {
      console.warn("Refresh error:", err);
      toast('Sync completed with local state.', 'info');
    } finally {
      sync.setLoading(false);
    }
  }, [sync.setLoading, sync.setSyncVersion, sync.setLastSyncTime, sync.setApps, sync.setSettings, sync.setNews, sync.setVideos]);

  const resolvedSettings = useMemo(() => {
    const defaultLogo = "https://res.cloudinary.com/diewalae4/image/upload/v1786624142/1000134293_sbicyb.png";
    const isStaleAsset = (u?: string) =>
      !u || u.includes('1000132678_1_ro1ftj') || u.includes('ezgif') || u.includes('1000134161_11zon_fgqzz6');
    const resolvedLogo = isStaleAsset(sync.settings?.logo_url) ? defaultLogo : sync.settings!.logo_url;
    const resolvedFav = isStaleAsset(sync.settings?.favicon_url) ? resolvedLogo : sync.settings!.favicon_url;
    return {
      ...sync.settings,
      favicon_url: resolvedFav,
      logo_url: resolvedLogo
    };
  }, [sync.settings]);

  const value = useMemo(() => ({
    apps: sync.apps,
    settings: resolvedSettings,
    news: sync.news,
    videos: sync.videos,
    loading: sync.loading,
    loadedFromServer: sync.loadedFromServer,
    appsSyncedWithServer: sync.syncStates.apps,
    settingsSyncedWithServer: sync.syncStates.settings,
    newsSyncedWithServer: sync.syncStates.news,
    videosSyncedWithServer: sync.syncStates.videos,
    serverAppsFetched: sync.fetchedStates.apps,
    serverNewsFetched: sync.fetchedStates.news,
    serverVideosFetched: sync.fetchedStates.videos,
    syncVersion: sync.syncVersion,
    lastSyncTime: sync.lastSyncTime,
    dataSource: sync.dataSource,
    isRefreshing: sync.isRefreshing,
    reloadServerData: sync.reloadServerData,
    refreshAll,
    testCloudConnection,
    saveAppSingle: actions.saveAppSingle,
    deleteAppSingle: actions.deleteAppSingle,
    saveSettingsSection: actions.saveSettingsSection,
    saveApps: actions.saveApps,
    saveSettings: actions.saveSettings,
    saveNewsSingle: actions.saveNewsSingle,
    deleteNewsSingle: actions.deleteNewsSingle,
    saveNews: actions.saveNews,
    saveVideoSingle: actions.saveVideoSingle,
    deleteVideoSingle: actions.deleteVideoSingle,
    saveVideos: actions.saveVideos,
    isConnected: sync.isConnected,
    isLive: sync.isLive,
    quotaExceeded: sync.quotaExceeded,
    gitConfig: github.gitConfig,
    gitConfigLoading: github.gitConfigLoading,
    saveGitConfig: github.saveGitConfig,
    pushAllToGitHub: github.pushAllToGitHub
  }), [sync, actions, github, resolvedSettings, refreshAll, testCloudConnection]);

  return (
    <DataContext.Provider value={value}>
      {children}
    </DataContext.Provider>
  );
}

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) {
    return {
      apps: mockApps,
      settings: mockSettings,
      news: mockNews,
      videos: mockVideos,
      loading: false,
      loadedFromServer: true,
      appsSyncedWithServer: true,
      settingsSyncedWithServer: true,
      newsSyncedWithServer: true,
      videosSyncedWithServer: true,
      serverAppsFetched: true,
      serverNewsFetched: true,
      serverVideosFetched: true,
      syncVersion: 1,
      lastSyncTime: null,
      dataSource: 'local_backup' as const,
      isRefreshing: false,
      reloadServerData: async () => {},
      refreshAll: async () => {},
      testCloudConnection: async () => true,
      saveAppSingle: async (app: any) => app,
      deleteAppSingle: async () => {},
      saveSettingsSection: async () => {},
      saveApps: async () => {},
      saveSettings: async () => {},
      saveNewsSingle: async (item: any) => item,
      deleteNewsSingle: async () => {},
      saveNews: async () => {},
      saveVideoSingle: async (item: any) => item,
      deleteVideoSingle: async () => {},
      saveVideos: async () => {},
      isConnected: true,
      isLive: true,
      quotaExceeded: false,
      gitConfig: null,
      gitConfigLoading: false,
      saveGitConfig: async () => {},
      pushAllToGitHub: async () => ({ success: false }),
    };
  }
  return context;
};

