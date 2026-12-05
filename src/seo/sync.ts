import fs from 'fs';
import path from 'path';
import { getRawFirebaseConfig, parseFirestoreDoc } from './firebaseConfig';
import { formatPageTitle, cleanSettingsMetaTitles } from '../lib/seoUtils';

function cleanItemSeo(item: any): any {
  if (!item || typeof item !== 'object') return item;
  if (typeof item.slug === 'string') {
    item.slug = item.slug.trim().replace(/^\/+|\/+$/g, '');
  }
  if (typeof item.id === 'string') {
    item.id = item.id.trim();
  }
  if (typeof item.title === 'string' && item.title.trim()) {
    item.title = formatPageTitle(item.title.trim(), '');
  }
  const rawTitle = (item.seo_title || item.meta_title || '').trim();
  if (rawTitle) {
    const cleanTitle = formatPageTitle(rawTitle, '');
    item.seo_title = cleanTitle;
    item.meta_title = cleanTitle;
  }
  const rawDesc = (item.seo_description || item.meta_description || '').trim();
  if (rawDesc) {
    item.seo_description = rawDesc;
    item.meta_description = rawDesc;
  }
  return item;
}

function getItemTimestampMs(item: any): number {
  if (!item || typeof item !== 'object') return 0;
  const raw = item.updated_at || item.published_at || item.publish_date || item.created_at || item.added_date || item.date || '';
  if (!raw) return 0;
  const parsed = Date.parse(String(raw));
  return isNaN(parsed) ? 0 : parsed;
}

export function mergeItemsByTimestamp(localItems: any[], remoteItems: any[], isAuthoritativeRemote = false): any[] {
  const localMap = new Map<string, any>();
  for (const local of (localItems || [])) {
    if (!local) continue;
    const cleaned = cleanItemSeo({ ...local });
    const key = String(cleaned.id || cleaned.slug || '').toLowerCase().trim();
    if (key) localMap.set(key, cleaned);
  }

  // When remoteItems come from live Firestore, treat remoteItems as the authoritative catalog set
  // so deleted items in Firestore are not resurrected from local static fallbacks.
  if (isAuthoritativeRemote && Array.isArray(remoteItems) && remoteItems.length > 0) {
    const authoritativeMap = new Map<string, any>();
    for (const item of remoteItems) {
      if (!item) continue;
      const cleaned = cleanItemSeo({ ...item });
      const key = String(cleaned.id || cleaned.slug || '').toLowerCase().trim();
      if (!key) continue;
      const existingLocal = localMap.get(key);
      if (!existingLocal) {
        authoritativeMap.set(key, cleaned);
      } else {
        const localTime = getItemTimestampMs(existingLocal);
        const remoteTime = getItemTimestampMs(cleaned);
        const merged = remoteTime >= localTime
          ? { ...existingLocal, ...cleaned }
          : { ...cleaned, ...existingLocal };
        authoritativeMap.set(key, cleanItemSeo(merged));
      }
    }
    return Array.from(authoritativeMap.values());
  }

  const map = new Map<string, any>(localMap);
  for (const item of (remoteItems || [])) {
    if (!item) continue;
    const cleaned = cleanItemSeo({ ...item });
    const key = String(cleaned.id || cleaned.slug || '').toLowerCase().trim();
    if (!key) continue;
    const existingLocal = map.get(key);
    if (!existingLocal) {
      map.set(key, cleaned);
    } else {
      const localTime = getItemTimestampMs(existingLocal);
      const remoteTime = getItemTimestampMs(cleaned);
      const merged = remoteTime >= localTime
        ? { ...existingLocal, ...cleaned }
        : { ...cleaned, ...existingLocal };
      map.set(key, cleanItemSeo(merged));
    }
  }

  return Array.from(map.values());
}

const CLEARABLE_OPTIONAL_SETTINGS_KEYS = new Set(['og_image_url', 'favicon_url']);

export function mergeSettingsByTimestamp(primarySettings: any, secondarySettings: any): Record<string, any> {
  const sA = primarySettings && typeof primarySettings === 'object' ? primarySettings : {};
  const sB = secondarySettings && typeof secondarySettings === 'object' ? secondarySettings : {};
  const timeA = sA.last_updated ? Date.parse(String(sA.last_updated)) || 0 : 0;
  const timeB = sB.last_updated ? Date.parse(String(sB.last_updated)) || 0 : 0;
  const baseSettings = timeB >= timeA ? sA : sB;
  const overlaySettings = timeB >= timeA ? sB : sA;

  const merged: Record<string, any> = { ...baseSettings };
  for (const [k, v] of Object.entries(overlaySettings)) {
    if (
      !CLEARABLE_OPTIONAL_SETTINGS_KEYS.has(k) &&
      typeof v === 'string' &&
      v.trim() === '' &&
      typeof merged[k] === 'string' &&
      merged[k].trim() !== ''
    ) {
      continue;
    }
    merged[k] = v;
  }
  return cleanSettingsMetaTitles(merged);
}

// Dynamically resolve staticData directly from filesystem to bypass caching
const getStaticData = () => {
  let backupData: any = null;
  let staticJsonData: any = null;

  try {
    const publicBackupPath = path.join(process.cwd(), 'src/lib/public_backup.json');
    if (fs.existsSync(publicBackupPath)) {
      backupData = JSON.parse(fs.readFileSync(publicBackupPath, 'utf8'));
    }
  } catch (_) {}

  try {
    const staticJsonPath = path.join(process.cwd(), 'src/lib/staticData.json');
    if (fs.existsSync(staticJsonPath)) {
      staticJsonData = JSON.parse(fs.readFileSync(staticJsonPath, 'utf8'));
    }
  } catch (_) {}

  const staticApps = staticJsonData ? (staticJsonData.mockApps || staticJsonData.apps || []) : [];
  const backupApps = backupData && Array.isArray(backupData.apps) ? backupData.apps : [];
  const mergedApps = mergeItemsByTimestamp(staticApps, backupApps);

  const staticNews = staticJsonData ? (staticJsonData.mockNews || staticJsonData.news || []) : [];
  const backupNews = backupData && Array.isArray(backupData.news) ? backupData.news : [];
  const mergedNews = mergeItemsByTimestamp(staticNews, backupNews);

  const staticSettings = staticJsonData ? (staticJsonData.mockSettings || staticJsonData.settings || {}) : {};
  const backupSettings = backupData && backupData.settings ? backupData.settings : {};
  const mergedSettings = mergeSettingsByTimestamp(staticSettings, backupSettings);

  const mergedVideos = (backupData && Array.isArray(backupData.videos) && backupData.videos.length > 0)
    ? backupData.videos
    : (staticJsonData ? (staticJsonData.mockVideos || staticJsonData.videos || []) : []);

  if (mergedApps.length > 0) {
    return {
      apps: mergedApps,
      mockApps: mergedApps,
      settings: mergedSettings,
      mockSettings: mergedSettings,
      news: mergedNews,
      mockNews: mergedNews,
      videos: mergedVideos,
      mockVideos: mergedVideos,
      reviews: (backupData && Array.isArray(backupData.reviews)) ? backupData.reviews : (staticJsonData?.reviews || [])
    };
  }

  try {
    const staticDataModulePath = path.join(process.cwd(), 'src/lib/staticData');
    try {
      delete require.cache[require.resolve(staticDataModulePath)];
    } catch (_) {}
    return require(staticDataModulePath);
  } catch (e) {
    return { mockApps: [], mockSettings: {}, mockNews: [], mockVideos: [] };
  }
};

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof (timer as any).unref === 'function') {
    (timer as any).unref();
  }
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function syncFromFirestore(): Promise<any> {
  const freshStatic = getStaticData();
  let fallbackData: any = {
    apps: freshStatic.apps || freshStatic.mockApps || [],
    settings: freshStatic.settings || freshStatic.mockSettings || {},
    news: freshStatic.news || freshStatic.mockNews || [],
    videos: freshStatic.videos || freshStatic.mockVideos || [],
    reviews: freshStatic.reviews || []
  };

  const publicBackupPath = path.join(process.cwd(), 'src/lib/public_backup.json');

  // Query Firestore REST API directly (100% compatible with both Admin and Public repos)
  try {
    const config = getRawFirebaseConfig();
    if (config && config.projectId) {
      const apiKeyParam = config.apiKey ? `?key=${encodeURIComponent(config.apiKey)}` : '';
      const rawDb = config.firestoreDatabaseId || config.databaseId;
      const primaryDbId = (rawDb && rawDb.trim() !== '') ? rawDb.trim() : 'ai-studio-yonostore-886315a4-8b9f-4ff6-8986-a90ad172210a';
      let baseUrl = `https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/${primaryDbId}/documents/store_data`;

      let metaRes = await fetchWithTimeout(`${baseUrl}/apps_meta${apiKeyParam}`, 4500);
      if (metaRes.status === 404 && primaryDbId !== '(default)') {
        baseUrl = `https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/(default)/documents/store_data`;
        metaRes = await fetchWithTimeout(`${baseUrl}/apps_meta${apiKeyParam}`, 4500);
      }
      let numChunks = 1;
      let expectedCount = 0;
      let hasMetaDoc = false;
      if (metaRes.ok) {
        const metaJson: any = await metaRes.json();
        const parsedMeta = parseFirestoreDoc(metaJson.fields);
        if (parsedMeta.numChunks) {
          numChunks = Number(parsedMeta.numChunks);
          hasMetaDoc = true;
        }
        if (parsedMeta.count) {
          expectedCount = Number(parsedMeta.count);
        }
      }

      const chunksToProbe = hasMetaDoc ? Math.max(numChunks, 1) : Math.max(numChunks, 8);
      const chunkFetches = [];
      for (let i = 0; i < chunksToProbe; i++) {
        chunkFetches.push(
          fetchWithTimeout(`${baseUrl}/apps_chunk_${i}${apiKeyParam}`, 4500)
            .then(r => r.ok ? r.json() : null)
            .catch(() => null)
        );
      }
      const chunkResults = await Promise.all(chunkFetches);
      const remoteApps: any[] = [];
      let requiredChunksLoaded = 0;
      for (let i = 0; i < chunkResults.length; i++) {
        const c = chunkResults[i];
        if (c && c.fields) {
          const parsed = parseFirestoreDoc(c.fields);
          if (Array.isArray(parsed.items)) {
            remoteApps.push(...parsed.items);
            if (i < numChunks) requiredChunksLoaded++;
          }
        }
      }

      const [settingsRes, newsRes, videosRes] = await Promise.all([
        fetchWithTimeout(`${baseUrl}/public_settings${apiKeyParam}`, 4500).then(r => r.ok ? r.json() : null).catch(() => null),
        fetchWithTimeout(`${baseUrl}/news${apiKeyParam}`, 4500).then(r => r.ok ? r.json() : null).catch(() => null),
        fetchWithTimeout(`${baseUrl}/videos${apiKeyParam}`, 4500).then(r => r.ok ? r.json() : null).catch(() => null)
      ]);

      const remoteSettings = settingsRes?.fields ? parseFirestoreDoc(settingsRes.fields) : {};
      const settings = Object.keys(remoteSettings).length > 0
        ? mergeSettingsByTimestamp(fallbackData.settings || {}, remoteSettings)
        : cleanSettingsMetaTitles({ ...(fallbackData.settings || {}) });

      const newsParsed = newsRes?.fields ? parseFirestoreDoc(newsRes.fields) : null;
      const remoteNews = Array.isArray(newsParsed?.items) ? newsParsed.items : [];
      const news = remoteNews.length > 0 ? remoteNews.map((n: any) => cleanItemSeo({ ...n })) : fallbackData.news;

      const videosParsed = videosRes?.fields ? parseFirestoreDoc(videosRes.fields) : null;
      const videos = Array.isArray(videosParsed?.items) ? videosParsed.items : fallbackData.videos;

      if (remoteApps.length > 0) {
        // Only treat remoteApps as an authoritative full catalog replacement if all required chunks succeeded
        // and it returned at least 85% of the baseline catalog and matches expectedCount.
        const minFullCatalogThreshold = Math.max(50, Math.floor((fallbackData.apps?.length || 70) * 0.85));
        const allChunksSucceeded = hasMetaDoc && requiredChunksLoaded >= numChunks && (expectedCount === 0 || remoteApps.length >= expectedCount);
        const isAuthoritative = allChunksSucceeded && remoteApps.length >= minFullCatalogThreshold;
        const mergedApps = mergeItemsByTimestamp(fallbackData.apps, remoteApps, isAuthoritative);
        const result = { apps: mergedApps, settings, news, videos, reviews: fallbackData.reviews || [] };
        
        // Never overwrite public_backup.json if mergedApps is incomplete or has lost apps
        if (mergedApps.length >= minFullCatalogThreshold) {
          fs.promises.writeFile(publicBackupPath, JSON.stringify(result, null, 2), 'utf8').catch(() => {});
        }
        return result;
      }
    }
  } catch (restErr) {
    // REST API failed or timed out, return fallbackData
  }

  return fallbackData;
}

