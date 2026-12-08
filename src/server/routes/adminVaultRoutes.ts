import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { safeEncrypt, safeDecrypt, getAesSecret } from '../../lib/secureVault';
import { fetchStoreData, clearSeoCache, primeSeoCache } from '../../seoHelper';
import { mergeSettingsByTimestamp } from '../../seo/sync';
import { compileCanonicalApp, compileCanonicalNews, generateStaticDataFileCode, sanitizePublicSettings, generateSecureVaultFile } from '../../lib/githubSync';
import { generateAllSitemaps, generateRobotsTxt, generateWebManifestJson, buildEdgeRouteManifest } from '../../lib/sitemapGenerator';
import { cleanSettingsMetaTitles } from '../../lib/seoUtils';
import { structureHtmlFragment } from '../../lib/safeHtmlPublic';
import { sanitizeCategorySeoMap } from '../../lib/categorySeo';
import { syncServerAiStudioBrainFromSettings } from './communityRoutes';

export const adminVaultRouter = Router();

const publicBackupPath = path.join(process.cwd(), 'src/lib/public_backup.json');
const staticJsonPath = path.join(process.cwd(), 'src/lib/staticData.json');
const staticTsPath = path.join(process.cwd(), 'src/lib/staticData.ts');
const edgeManifestPath = path.join(process.cwd(), 'src/lib/edgeRouteManifest.json');
const secureLinksBackupPath = path.join(process.cwd(), 'src/lib/secure_links_backup.json');

function writeFileAtomic(targetPath: string, content: string | Buffer): void {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  try {
    if (typeof content === 'string') {
      fs.writeFileSync(tmpPath, content, 'utf8');
    } else {
      fs.writeFileSync(tmpPath, content);
    }
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {}
    throw err;
  }
}

const FORBIDDEN_RECORD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizePlainRecord<T extends Record<string, any>>(input: any): T {
  const out: Record<string, any> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return out as T;
  }
  for (const [k, v] of Object.entries(input)) {
    if (FORBIDDEN_RECORD_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out as T;
}

function stripTimestampFields(item: any) {
  if (!item || typeof item !== 'object') return item;
  const copy = { ...item };
  delete copy.updated_at;
  delete copy._rest_admin_bypass;
  return copy;
}

function hasItemContentChanged(prevItem: any, nextItem: any): boolean {
  if (!prevItem) return true;
  try {
    return JSON.stringify(stripTimestampFields(prevItem)) !== JSON.stringify(stripTimestampFields(nextItem));
  } catch (_) {
    return true;
  }
}

let cachedMergedData: any = null;
let backgroundFlushTimer: ReturnType<typeof setTimeout> | null = null;

function getMergedData(forceReloadFromDisk = false) {
  if (cachedMergedData && !forceReloadFromDisk) {
    return cachedMergedData;
  }

  let staticBase: any = {};
  if (fs.existsSync(staticJsonPath)) {
    try {
      staticBase = JSON.parse(fs.readFileSync(staticJsonPath, 'utf8'));
    } catch (_) {}
  }

  let backupBase: any = {};
  if (fs.existsSync(publicBackupPath)) {
    try {
      backupBase = JSON.parse(fs.readFileSync(publicBackupPath, 'utf8'));
    } catch (_) {}
  }

  const staticApps = Array.isArray(staticBase.apps) ? staticBase.apps : (staticBase.mockApps || []);
  const backupApps = Array.isArray(backupBase.apps) ? backupBase.apps : [];
  const apps = (backupApps.length >= staticApps.length && backupApps.length >= 50)
    ? backupApps
    : (staticApps.length >= backupApps.length && staticApps.length >= 50)
    ? staticApps
    : (backupApps.length >= staticApps.length ? backupApps : staticApps);

  const staticSettingsObj = staticBase.settings || staticBase.mockSettings || {};
  const backupSettingsObj = backupBase.settings && Object.keys(backupBase.settings).length > 0 ? backupBase.settings : {};
  const settings = Object.keys(backupSettingsObj).length > 0
    ? mergeSettingsByTimestamp(staticSettingsObj, backupSettingsObj)
    : staticSettingsObj;

  const news = (Array.isArray(backupBase.news) && backupBase.news.length > 0)
    ? backupBase.news
    : (Array.isArray(staticBase.news) ? staticBase.news : (staticBase.mockNews || []));

  const videos = (Array.isArray(backupBase.videos) && backupBase.videos.length > 0)
    ? backupBase.videos
    : (Array.isArray(staticBase.videos) ? staticBase.videos : (staticBase.mockVideos || []));

  const reviews = Array.isArray(backupBase.reviews)
    ? backupBase.reviews
    : (Array.isArray(staticBase.reviews) ? staticBase.reviews : []);

  cachedMergedData = { apps, settings, news, videos, reviews };
  return cachedMergedData;
}

function buildServerBackupPayload(data: any) {
  const canonicalNews = Array.isArray(data.news)
    ? data.news.map((item: any) => compileCanonicalNews(item))
    : [];

  const updatedSettings = cleanSettingsMetaTitles({
    ...(data.settings || {}),
    last_updated: data.settings?.last_updated || '2026-09-01T00:00:00.000Z'
  });

  try {
    syncServerAiStudioBrainFromSettings(updatedSettings);
  } catch (_) {}

  const serverBackupPayload = {
    apps: Array.isArray(data.apps) ? data.apps.map((app: any) => compileCanonicalApp(app, { stripDownloadLinks: false })) : [],
    settings: updatedSettings,
    news: canonicalNews,
    videos: Array.isArray(data.videos) ? data.videos : [],
    reviews: Array.isArray(data.reviews) ? data.reviews : []
  };

  return { serverBackupPayload, canonicalNews, updatedSettings };
}

function flushMergedDataToDisk(data: any, prebuilt?: { serverBackupPayload: any; canonicalNews: any[]; updatedSettings: any }) {
  const { serverBackupPayload, canonicalNews, updatedSettings } = prebuilt || buildServerBackupPayload(data);

  const publicApps = Array.isArray(data.apps)
    ? data.apps
        .filter((app: any) => app && app.sync_to_public !== false)
        .map((app: any) => compileCanonicalApp(app, { stripDownloadLinks: true }))
    : [];

  const publicNews = canonicalNews.filter((item: any) => item && item.sync_to_public !== false);
  const publicSettings = sanitizePublicSettings(updatedSettings);

  const publicStaticPayload = {
    apps: publicApps,
    settings: publicSettings,
    news: publicNews,
    videos: Array.isArray(data.videos) ? data.videos : [],
    reviews: Array.isArray(data.reviews) ? data.reviews : []
  };

  if (!prebuilt) {
    try {
      writeFileAtomic(publicBackupPath, JSON.stringify(serverBackupPayload));
    } catch (e) {
      console.error('[adminVaultRoutes] Failed to write public_backup.json:', e);
    }
  }
  try {
    writeFileAtomic(staticJsonPath, JSON.stringify(publicStaticPayload));
  } catch (e) {
    console.error('[adminVaultRoutes] Failed to write staticData.json:', e);
  }
  try {
    const staticTsCode = generateStaticDataFileCode(
      publicApps,
      publicSettings,
      publicNews,
      publicStaticPayload.videos
    );
    writeFileAtomic(staticTsPath, staticTsCode);
  } catch (e) {
    console.error('[adminVaultRoutes] Failed to write staticData.ts:', e);
  }
  try {
    const edgeManifest = buildEdgeRouteManifest({
      apps: publicApps,
      news: publicNews,
      videos: publicStaticPayload.videos,
      settings: publicSettings
    });
    writeFileAtomic(edgeManifestPath, JSON.stringify(edgeManifest));
  } catch (e) {
    console.error('[adminVaultRoutes] Failed to write edgeRouteManifest.json:', e);
  }

  try {
    const sitemaps = generateAllSitemaps(publicStaticPayload);
    const robotsTxt = generateRobotsTxt('https://www.rummydex.com');
    const publicDir = path.join(process.cwd(), 'public');
    const distDir = path.join(process.cwd(), 'dist');
    for (const [filename, content] of Object.entries(sitemaps)) {
      const gzBuffer = zlib.gzipSync(Buffer.from(content, 'utf8'), { level: 6 });
      try {
        writeFileAtomic(path.join(publicDir, filename), content);
        writeFileAtomic(path.join(publicDir, `${filename}.gz`), gzBuffer);
      } catch (_) {}
      if (fs.existsSync(distDir)) {
        try {
          writeFileAtomic(path.join(distDir, filename), content);
          writeFileAtomic(path.join(distDir, `${filename}.gz`), gzBuffer);
        } catch (_) {}
      }
    }
    const webManifestJson = generateWebManifestJson(publicSettings, 'https://www.rummydex.com');
    try {
      writeFileAtomic(path.join(publicDir, 'robots.txt'), robotsTxt);
      writeFileAtomic(path.join(publicDir, 'site.webmanifest'), webManifestJson);
    } catch (_) {}
    if (fs.existsSync(distDir)) {
      try {
        writeFileAtomic(path.join(distDir, 'robots.txt'), robotsTxt);
        writeFileAtomic(path.join(distDir, 'site.webmanifest'), webManifestJson);
      } catch (_) {}
    }
  } catch (e) {
    console.error('[adminVaultRoutes] Failed to write sitemaps:', e);
  }
}

function writeMergedData(data: any, options?: { background?: boolean }) {
  cachedMergedData = data;
  const built = buildServerBackupPayload(data);

  // Immediately persist public_backup.json and prime in-memory SSR/API cache before HTTP 200 returns
  // so subsequent homepage/app refreshes never hit a stale disk file or lagging Firestore read.
  try {
    writeFileAtomic(publicBackupPath, JSON.stringify(built.serverBackupPayload));
  } catch (e) {
    console.error('[adminVaultRoutes] Failed to write public_backup.json synchronously:', e);
  }
  primeSeoCache(built.serverBackupPayload);

  if (options?.background) {
    if (backgroundFlushTimer) clearTimeout(backgroundFlushTimer);
    backgroundFlushTimer = setTimeout(() => {
      backgroundFlushTimer = null;
      try {
        flushMergedDataToDisk(cachedMergedData || data, built);
      } catch (err) {
        console.error('[adminVaultRoutes] Background flush error:', err);
      }
    }, 60);
    return;
  }

  if (backgroundFlushTimer) {
    clearTimeout(backgroundFlushTimer);
    backgroundFlushTimer = null;
  }
  flushMergedDataToDisk(data, built);
}

adminVaultRouter.get('/api/v1/admin/data', async (req, res) => {
  try {
    if (req.query.refresh === '1' || req.query.force === '1') {
      clearSeoCache();
    }
    const storeData = await fetchStoreData();
    res.json({
      success: true,
      source: 'live_firestore',
      apps: storeData.apps || [],
      settings: storeData.settings || {},
      news: storeData.news || [],
      videos: storeData.videos || []
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/save-news', (req, res) => {
  try {
    const { news } = req.body || {};
    if (Array.isArray(news)) {
      const now = new Date().toISOString();
      const current = getMergedData();
      const existingById = new Map<string, any>();
      const existingBySlug = new Map<string, any>();
      for (const prev of current.news || []) {
        if (prev?.id) existingById.set(String(prev.id).trim(), prev);
        if (prev?.slug) existingBySlug.set(String(prev.slug).trim().toLowerCase(), prev);
      }

      current.news = news.map((n: any) => {
        const idKey = String(n?.id || '').trim();
        const slugKey = String(n?.slug || '').trim().toLowerCase();
        const prev = (idKey && existingById.get(idKey)) || (slugKey && existingBySlug.get(slugKey));
        const normalizedPrev = prev ? compileCanonicalNews(prev) : null;
        const normalizedNext = compileCanonicalNews(n);
        const changed = hasItemContentChanged(normalizedPrev, normalizedNext);
        const preservedDate = prev?.updated_at || n?.updated_at || n?.published_at || n?.publish_date || n?.created_at || now;
        return compileCanonicalNews({
          ...n,
          updated_at: changed ? now : preservedDate
        });
      });

      writeMergedData(current, { background: true });
      return res.json({ success: true, count: current.news.length, news: current.news });
    }
    res.status(400).json({ success: false, error: 'News array required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/app/save', async (req, res) => {
  try {
    const { app } = req.body || {};
    if (app && (app.id || app.slug)) {
      const now = new Date().toISOString();
      const current = getMergedData();
      const appWithTime = compileCanonicalApp({ ...app, updated_at: now }, { stripDownloadLinks: false });
      const idx = current.apps.findIndex((a: any) => a.id === appWithTime.id || (appWithTime.slug && a.slug === appWithTime.slug));
      if (idx >= 0) {
        current.apps[idx] = { ...current.apps[idx], ...appWithTime, updated_at: now };
      } else {
        current.apps.push(appWithTime);
      }
      writeMergedData(current, { background: true });

      // Update RAM vault immediately for this single saved app and re-seal secureVault.ts in background
      try {
        const { decryptVaultValue, encryptAesGcmV2 } = await import('../crypto.js');
        const { setRamVaultLink, isValidDestinationUrl } = await import('../services/linkService.js');
        const AES_SECRET = getAesSecret();
        const rawUrl = String(appWithTime.more_information_url || appWithTime.encrypted_link || appWithTime.url || '').trim();
        if (rawUrl && appWithTime.sync_to_public !== false) {
          const plainUrl = (rawUrl.startsWith('v2.') || rawUrl.startsWith('U2FsdGVkX1'))
            ? (await decryptVaultValue(rawUrl)) || safeDecrypt(rawUrl, AES_SECRET) || ''
            : rawUrl;
          if (isValidDestinationUrl(plainUrl)) {
            if (appWithTime.id) setRamVaultLink(String(appWithTime.id), plainUrl);
            if (appWithTime.slug) setRamVaultLink(String(appWithTime.slug), plainUrl);
          }
        }

        // Background re-seal of secureVault.ts so HTTP response returns immediately
        setImmediate(async () => {
          try {
            const hasV2Key = Boolean(process.env.AES_KEY && process.env.AES_KEY.trim());
            const vaultMap: Record<string, string> = {};
            for (const item of current.apps) {
              if (!item || item.sync_to_public === false) continue;
              const id = String(item.id || '').trim();
              const slug = String(item.slug || '').trim();
              const itemUrl = String(item.more_information_url || item.encrypted_link || item.url || '').trim();
              if (!itemUrl || itemUrl.toLowerCase().includes('mediafire.com') || itemUrl.includes('com.rummydex') || itemUrl.includes('com.example')) continue;
              const pUrl = (itemUrl.startsWith('v2.') || itemUrl.startsWith('U2FsdGVkX1'))
                ? (await decryptVaultValue(itemUrl)) || safeDecrypt(itemUrl, AES_SECRET) || ''
                : itemUrl;
              if (!isValidDestinationUrl(pUrl)) continue;
              if (id) vaultMap[id] = pUrl;
              if (slug) vaultMap[slug] = pUrl;
            }
            if (Object.keys(vaultMap).length > 0) {
              const jsonPayload = JSON.stringify(vaultMap);
              const ciphertext = hasV2Key
                ? (await encryptAesGcmV2(jsonPayload, process.env as Record<string, string | undefined>)) || safeEncrypt(jsonPayload, AES_SECRET)
                : safeEncrypt(jsonPayload, AES_SECRET);
              if (ciphertext) {
                const vaultFilePath = path.join(process.cwd(), 'src/lib/secureVault.ts');
                writeFileAtomic(vaultFilePath, generateSecureVaultFile(ciphertext));
              }
            }
          } catch (_) {}
        });
      } catch (vaultErr) {
        console.warn('[adminVaultRoutes] Notice updating vault on single app save:', vaultErr);
      }

      return res.json({ success: true, app: appWithTime });
    }
    res.status(400).json({ success: false, error: 'App object required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/save-apps', (req, res) => {
  try {
    const { apps } = req.body || {};
    if (Array.isArray(apps)) {
      const now = new Date().toISOString();
      const current = getMergedData();
      const existingById = new Map<string, any>();
      const existingBySlug = new Map<string, any>();
      for (const prev of current.apps || []) {
        if (prev?.id) existingById.set(String(prev.id).trim(), prev);
        if (prev?.slug) existingBySlug.set(String(prev.slug).trim().toLowerCase(), prev);
      }

      current.apps = apps.map((a: any) => {
        const idKey = String(a?.id || '').trim();
        const slugKey = String(a?.slug || '').trim().toLowerCase();
        const prev = (idKey && existingById.get(idKey)) || (slugKey && existingBySlug.get(slugKey));
        const normalizedPrev = prev ? compileCanonicalApp(prev, { stripDownloadLinks: false }) : null;
        const normalizedNext = compileCanonicalApp(a, { stripDownloadLinks: false });
        const changed = hasItemContentChanged(normalizedPrev, normalizedNext);
        const preservedDate = prev?.updated_at || a?.updated_at || a?.publish_date || a?.created_at || now;
        return compileCanonicalApp({
          ...a,
          updated_at: changed ? now : preservedDate
        }, { stripDownloadLinks: false });
      });

      writeMergedData(current, { background: true });
      return res.json({ success: true, count: current.apps.length });
    }
    res.status(400).json({ success: false, error: 'Apps array required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/app/delete', (req, res) => {
  try {
    const { id } = req.body || {};
    if (id) {
      const current = getMergedData();
      current.apps = current.apps.filter((a: any) => a.id !== id && a.slug !== id);
      writeMergedData(current, { background: true });
      return res.json({ success: true, id });
    }
    res.status(400).json({ success: false, error: 'App ID required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

const normalizeBannerScrollInRecord = (record: Record<string, any>): Record<string, any> => {
  if (!record || typeof record !== 'object') return record;
  const next: Record<string, any> = { ...record };
  if (next.banner_scroll_seconds !== undefined) {
    const n = Number(next.banner_scroll_seconds);
    next.banner_scroll_seconds =
      Number.isFinite(n) && n > 0
        ? Math.max(0.5, Math.min(30, Math.round(n * 10) / 10))
        : 1.2;
  }
  if (next.category_seo !== undefined) {
    next.category_seo = sanitizeCategorySeoMap(next.category_seo);
  }
  return next;
};

adminVaultRouter.post('/api/v1/admin/save-settings', (req, res) => {
  try {
    const { settings } = req.body || {};
    if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
      const current = getMergedData();
      const safeSettings = normalizeBannerScrollInRecord(sanitizePlainRecord(settings));
      current.settings = { ...current.settings, ...safeSettings, last_updated: new Date().toISOString() };
      writeMergedData(current, { background: true });
      return res.json({ success: true, settings: current.settings });
    }
    res.status(400).json({ success: false, error: 'Settings object required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/settings/save-section', (req, res) => {
  try {
    const { section, data, settings } = req.body || {};
    const current = getMergedData();
    if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
      const safeSettings = normalizeBannerScrollInRecord(sanitizePlainRecord(settings));
      current.settings = { ...current.settings, ...safeSettings, last_updated: new Date().toISOString() };
    } else if (typeof section === 'string' && section.trim()) {
      const cleanSection = section.trim();
      if (FORBIDDEN_RECORD_KEYS.has(cleanSection)) {
        return res.status(400).json({ success: false, error: 'Invalid settings section name.' });
      }
      if (cleanSection === 'general' || cleanSection === 'seo') {
        const safeData = normalizeBannerScrollInRecord(sanitizePlainRecord(data));
        current.settings = { ...current.settings, ...safeData, last_updated: new Date().toISOString() };
      } else if (cleanSection === 'banner_scroll_seconds') {
        const n = Number(data);
        const clamped = Number.isFinite(n) && n > 0 ? Math.max(0.5, Math.min(30, Math.round(n * 10) / 10)) : 1.2;
        current.settings = { ...current.settings, banner_scroll_seconds: clamped, last_updated: new Date().toISOString() };
      } else {
        current.settings = { ...current.settings, [cleanSection]: data, last_updated: new Date().toISOString() };
      }
    }
    writeMergedData(current, { background: true });
    return res.json({ success: true, settings: current.settings });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/news/save', (req, res) => {
  try {
    const { newsItem } = req.body || {};
    if (newsItem && (newsItem.id || newsItem.slug)) {
      const now = new Date().toISOString();
      const current = getMergedData();
      if (!Array.isArray(current.news)) current.news = [];
      const canonicalItem = compileCanonicalNews({
        ...newsItem,
        updated_at: now
      });
      const idx = current.news.findIndex(
        (n: any) => n.id === canonicalItem.id || (canonicalItem.slug && n.slug === canonicalItem.slug)
      );
      if (idx >= 0) {
        current.news[idx] = { ...current.news[idx], ...canonicalItem, updated_at: now };
      } else {
        current.news = [canonicalItem, ...current.news];
      }
      writeMergedData(current, { background: true });
      return res.json({ success: true, newsItem: canonicalItem, count: current.news.length });
    }
    res.status(400).json({ success: false, error: 'newsItem object with id or slug required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/news/delete', (req, res) => {
  try {
    const { id } = req.body || {};
    if (id) {
      const current = getMergedData();
      if (Array.isArray(current.news)) {
        current.news = current.news.filter((n: any) => n.id !== id && n.slug !== id);
        writeMergedData(current, { background: true });
      }
      return res.json({ success: true, id });
    }
    res.status(400).json({ success: false, error: 'News ID required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/video/save', (req, res) => {
  try {
    const { videoItem } = req.body || {};
    if (videoItem && (videoItem.id || videoItem.slug)) {
      const now = new Date().toISOString();
      const current = getMergedData();
      if (!Array.isArray(current.videos)) current.videos = [];
      const updatedVideo = { ...videoItem, updated_at: now };
      const idx = current.videos.findIndex(
        (v: any) => v.id === updatedVideo.id || (updatedVideo.slug && v.slug === updatedVideo.slug)
      );
      if (idx >= 0) {
        current.videos[idx] = { ...current.videos[idx], ...updatedVideo };
      } else {
        current.videos = [updatedVideo, ...current.videos];
      }
      writeMergedData(current, { background: true });
      return res.json({ success: true, videoItem: updatedVideo, count: current.videos.length });
    }
    res.status(400).json({ success: false, error: 'videoItem object with id or slug required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/video/delete', (req, res) => {
  try {
    const { id } = req.body || {};
    if (id) {
      const current = getMergedData();
      if (Array.isArray(current.videos)) {
        current.videos = current.videos.filter((v: any) => v.id !== id && v.slug !== id);
        writeMergedData(current, { background: true });
      }
      return res.json({ success: true, id });
    }
    res.status(400).json({ success: false, error: 'Video ID required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/save-videos', (req, res) => {
  try {
    const { videos } = req.body || {};
    if (Array.isArray(videos)) {
      const current = getMergedData();
      current.videos = videos;
      writeMergedData(current, { background: true });
      return res.json({ success: true, count: videos.length });
    }
    res.status(400).json({ success: false, error: 'Videos array required' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/save-data', (req, res) => {
  try {
    const { apps, settings, news, videos } = req.body || {};
    const current = getMergedData();
    if (Array.isArray(apps)) current.apps = apps;
    if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
      current.settings = { ...current.settings, ...sanitizePlainRecord(settings) };
    }
    if (Array.isArray(news)) current.news = news;
    if (Array.isArray(videos)) current.videos = videos;
    writeMergedData(current);
    return res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/ai-format-html', (req, res) => {
  try {
    const { content } = req.body || {};
    const raw = typeof content === 'string' ? content.trim() : '';
    if (!raw) {
      return res.status(400).json({ success: false, error: 'Content is required' });
    }
    const formattedHtml = structureHtmlFragment(raw);
    return res.json({
      success: true,
      formattedHtml,
      source: 'structured'
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to format HTML' });
  }
});

adminVaultRouter.post('/api/v1/admin/decrypt-url', async (req, res) => {
  try {
    const { encryptedUrl } = req.body || {};
    const raw = String(encryptedUrl || '').trim();
    if (!raw) {
      return res.status(400).json({ success: false, error: 'Encrypted URL required' });
    }
    if (!raw.startsWith('v2.') && !raw.startsWith('U2FsdGVkX1')) {
      return res.json({ success: true, decrypted: raw });
    }
    const { decryptVaultValue } = await import('../crypto.js');
    const AES_SECRET = getAesSecret();
    const decrypted = (await decryptVaultValue(raw)) || safeDecrypt(raw, AES_SECRET) || '';
    if (!decrypted) {
      return res.status(400).json({ success: false, error: 'Unable to decrypt URL' });
    }
    return res.json({ success: true, decrypted });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.get('/api/v1/admin/debug-links', async (req, res) => {
  try {
    const current = getMergedData();
    const { decryptVaultValue } = await import('../crypto.js');
    const AES_SECRET = getAesSecret();
    const decryptedList: Array<{ id: string; slug: string; url: string }> = [];
    const decryptedMap: Record<string, string> = {};
    for (const a of current.apps || []) {
      if (!a) continue;
      const rawUrl = String(a.more_information_url || a.encrypted_link || a.url || '').trim();
      if (!rawUrl) continue;
      const plainUrl = (rawUrl.startsWith('v2.') || rawUrl.startsWith('U2FsdGVkX1'))
        ? (await decryptVaultValue(rawUrl)) || safeDecrypt(rawUrl, AES_SECRET) || ''
        : rawUrl;
      if (plainUrl) {
        const idStr = a.id ? String(a.id) : '';
        const slugStr = a.slug ? String(a.slug) : '';
        if (idStr) decryptedMap[idStr] = plainUrl;
        if (slugStr) decryptedMap[slugStr] = plainUrl;
        decryptedList.push({ id: idStr || slugStr, slug: slugStr, url: plainUrl });
      }
    }
    res.json({ success: true, decrypted: decryptedList, map: decryptedMap });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/encrypt', async (req, res) => {
  try {
    const { url } = req.body || {};
    const plainUrl = String(url || '').trim();
    if (!plainUrl) {
      return res.status(400).json({ status: 'ERROR', error: 'URL required' });
    }
    if (plainUrl.startsWith('v2.') || plainUrl.startsWith('U2FsdGVkX1')) {
      return res.json({ status: 'OK', encrypted: plainUrl });
    }
    const { encryptAesGcmV2 } = await import('../crypto.js');
    const AES_SECRET = getAesSecret();
    const hasV2Key = Boolean(process.env.AES_KEY && process.env.AES_KEY.trim());
    const encrypted = hasV2Key
      ? (await encryptAesGcmV2(plainUrl, process.env as Record<string, string | undefined>)) || safeEncrypt(plainUrl, AES_SECRET)
      : safeEncrypt(plainUrl, AES_SECRET);
    return res.json({ status: 'OK', encrypted });
  } catch (err: any) {
    res.status(500).json({ status: 'ERROR', error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/encrypt-links', async (req, res) => {
  try {
    const { items } = req.body || {};
    const { encryptAesGcmV2 } = await import('../crypto.js');
    const { setRamVaultLink } = await import('../services/linkService.js');
    const AES_SECRET = getAesSecret();
    const hasV2Key = Boolean(process.env.AES_KEY && process.env.AES_KEY.trim());

    const encryptedItems = [];
    if (Array.isArray(items)) {
      for (const item of items) {
        const plainUrl = String(item?.url || '').trim();
        if (plainUrl) {
          if (item.id) setRamVaultLink(String(item.id), plainUrl);
          if (item.slug) setRamVaultLink(String(item.slug), plainUrl);
        }
        let encrypted_link = '';
        if (plainUrl) {
          encrypted_link = hasV2Key
            ? (await encryptAesGcmV2(plainUrl, process.env as Record<string, string | undefined>)) || safeEncrypt(plainUrl, AES_SECRET)
            : safeEncrypt(plainUrl, AES_SECRET);
        }
        encryptedItems.push({
          id: item.id,
          slug: item.slug,
          encrypted_link,
        });
      }
    }
    return res.json({ success: true, count: encryptedItems.length, items: encryptedItems });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/seal-vault', async (req, res) => {
  try {
    const { items } = req.body || {};
    const { encryptAesGcmV2, decryptVaultValue } = await import('../crypto.js');
    const { setRamVaultLink, isValidDestinationUrl } = await import('../services/linkService.js');
    const AES_SECRET = getAesSecret();
    const hasV2Key = Boolean(process.env.AES_KEY && process.env.AES_KEY.trim());
    const vaultMap: Record<string, string> = {};

    // Build authoritative server fallback map from local backup & secure_links_backup.json
    // so apps whose download URLs were masked in the client UI never lose their vault entries.
    const fallbackUrlMap = new Map<string, string>();
    try {
      const merged = getMergedData();
      for (const a of merged.apps || []) {
        if (!a) continue;
        const u = a.more_information_url || a.encrypted_link || '';
        if (u && typeof u === 'string') {
          if (a.id) fallbackUrlMap.set(String(a.id).trim(), u.trim());
          if (a.slug) fallbackUrlMap.set(String(a.slug).trim(), u.trim());
        }
      }
    } catch (_) {}
    try {
      if (fs.existsSync(secureLinksBackupPath)) {
        const rawBk = JSON.parse(fs.readFileSync(secureLinksBackupPath, 'utf8'));
        const bkItems = Array.isArray(rawBk) ? rawBk : (Array.isArray(rawBk?.items) ? rawBk.items : []);
        for (const it of bkItems) {
          const u = it?.url || it?.more_information_url || it?.encrypted_link || '';
          if (u && typeof u === 'string') {
            if (it.id && !fallbackUrlMap.has(String(it.id).trim())) fallbackUrlMap.set(String(it.id).trim(), u.trim());
            if (it.slug && !fallbackUrlMap.has(String(it.slug).trim())) fallbackUrlMap.set(String(it.slug).trim(), u.trim());
          }
        }
      }
    } catch (_) {}

    let appCount = 0;
    if (Array.isArray(items)) {
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const id = String(item.id || '').trim();
        const slug = String(item.slug || '').trim();
        const rawUrl =
          item.more_information_url ||
          item.encrypted_link ||
          item.url ||
          (id ? fallbackUrlMap.get(id) : '') ||
          (slug ? fallbackUrlMap.get(slug) : '') ||
          '';
        if (!rawUrl || typeof rawUrl !== 'string') continue;
        const trimmed = rawUrl.trim();
        if (
          trimmed.toLowerCase().includes('mediafire.com') ||
          trimmed.includes('com.rummydex') ||
          trimmed.includes('com.example')
        ) {
          continue;
        }
        const plainUrl =
          trimmed.startsWith('v2.') || trimmed.startsWith('U2FsdGVkX1')
            ? (await decryptVaultValue(trimmed)) || safeDecrypt(trimmed, AES_SECRET) || ''
            : trimmed;
        if (!isValidDestinationUrl(plainUrl)) continue;
        appCount++;
        if (id) {
          vaultMap[id] = plainUrl;
          setRamVaultLink(id, plainUrl);
        }
        if (slug) {
          vaultMap[slug] = plainUrl;
          setRamVaultLink(slug, plainUrl);
        }
      }
    }

    const linkCount = Object.keys(vaultMap).length;
    if (Array.isArray(items) && items.length > 0 && linkCount === 0) {
      return res.status(422).json({
        success: false,
        error: 'Refused to seal empty vault: 0 valid destination links resolved for non-empty app catalog.',
        linkCount: 0,
        appCount: 0
      });
    }

    const jsonPayload = JSON.stringify(vaultMap);
    const ciphertext = hasV2Key
      ? (await encryptAesGcmV2(jsonPayload, process.env as Record<string, string | undefined>)) || safeEncrypt(jsonPayload, AES_SECRET)
      : safeEncrypt(jsonPayload, AES_SECRET);

    if (ciphertext && linkCount > 0) {
      try {
        const vaultFilePath = path.join(process.cwd(), 'src/lib/secureVault.ts');
        writeFileAtomic(vaultFilePath, generateSecureVaultFile(ciphertext));
      } catch (e) {
        console.warn('[adminVaultRoutes] Could not write src/lib/secureVault.ts:', e);
      }
    }
    res.json({ success: true, ciphertext, linkCount, appCount });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/build-public-api', async (req, res) => {
  try {
    const { ciphertext } = req.body || {};
    const content = generateSecureVaultFile(String(ciphertext || ''));
    res.json({ success: true, content });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.post('/api/v1/admin/sync-local', (req, res) => {
  try {
    const { apps, settings, news, videos, catalogStats, staticReviews } = req.body || {};
    const current = getMergedData();
    if (Array.isArray(apps) && apps.length > 0) current.apps = apps;
    if (settings && typeof settings === 'object' && !Array.isArray(settings) && Object.keys(settings).length > 0) {
      current.settings = { ...(current.settings || {}), ...sanitizePlainRecord(settings) };
    }
    if (Array.isArray(news) && news.length > 0) current.news = news;
    if (Array.isArray(videos) && videos.length > 0) current.videos = videos;
    writeMergedData(current);

    if (catalogStats && typeof catalogStats === 'object') {
      try {
        const statsPath = path.join(process.cwd(), 'src/lib/communityCatalogStats.json');
        writeFileAtomic(statsPath, JSON.stringify(catalogStats));
      } catch (e) {
        console.warn('[adminVaultRoutes] Failed writing communityCatalogStats.json:', e);
      }
    }
    if (staticReviews && typeof staticReviews === 'object' && Object.keys(staticReviews).length > 0) {
      try {
        const revsPath = path.join(process.cwd(), 'src/lib/communityStaticReviews.json');
        writeFileAtomic(revsPath, JSON.stringify(staticReviews));
      } catch (e) {
        console.warn('[adminVaultRoutes] Failed writing communityStaticReviews.json:', e);
      }
    }

    res.json({ success: true, message: 'Local files, edge route manifest, and SEO caches synchronized' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

adminVaultRouter.get('/api/v1/admin/backup-links-get', (req, res) => {
  const current = getMergedData();
  const items = (current.apps || [])
    .filter((a: any) => a && (a.more_information_url || a.encrypted_link))
    .map((a: any) => ({
      id: a.id,
      slug: a.slug,
      url: a.more_information_url || a.encrypted_link || ''
    }));
  res.json({ items });
});
