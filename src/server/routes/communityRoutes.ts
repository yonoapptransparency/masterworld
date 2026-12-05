import { Router } from 'express';
import {
  fetchAdminReviewsList,
  fetchAdminAppReviewCounts,
  fetchAdminCommunityOverviewStats,
  createAdminReviewItem,
  updateAdminReviewItem,
  setAdminReviewStatus,
  toggleAdminReviewPin,
  deleteAdminReviewItem,
  performBulkReviewsAction,
  submitAdminReplyToReview,
  getConsolidatedReviewsForApp,
  fetchLiveReviews,
  submitLiveReview,
  voteLiveReviewHelpful,
  reportLiveReview,
  persistAuthoritativeAtomicCatalogStats,
  getLiveAtomicReviewStatsSync,
  fetchLiveCatalogStatsFromFirestore,
  fetchLiveAppReviewsFromFirestore,
  fetchRecentLiveReviews,
  fetchAllFirestoreRestReviews,
  computeAtomicStatsFromReviewList,
  firestoreFetchWithRetry,
  getResolvedCommunityFirebaseConfig,
  isCommunityQuotaProtected,
  invalidateReviewCache,
  setRuntimeCatalogApps
} from '../../lib/communityFirebase';
import communityCatalogStats from '../../lib/communityCatalogStats.json';
import communityStaticReviews from '../../lib/communityStaticReviews.json';
import fs from 'fs';
import path from 'path';

export const communityRouter = Router();

// AI Review Studio Brain & Directives Server Persistence (Zero-Quota, 100% Reliable)
let inMemoryAiStudioBrain: any = null;
import { testGeminiConnection, executeGeminiWithRetry, normalizeGeminiModel } from '../services/geminiServerService';

const DATA_DIR = path.join(process.cwd(), '.data');
const PERSISTENT_BRAIN_FILE = path.join(DATA_DIR, 'aiStudioBrain.json');
const SEED_BRAIN_FILE = path.join(process.cwd(), 'src', 'lib', 'aiStudioBrain.json');
const PUBLIC_BACKUP_FILE = path.join(process.cwd(), 'src', 'lib', 'public_backup.json');

function sanitizeGoogleAiStudioKey(raw?: string): string {
  const k = String(raw || '').trim();
  if (!k || k.startsWith('AQ.')) return '';
  return k;
}

function readBackupGeminiSettings(): { apiKey: string; model: string } {
  try {
    if (fs.existsSync(PUBLIC_BACKUP_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PUBLIC_BACKUP_FILE, 'utf8'));
      const s = parsed?.settings || {};
      return {
        apiKey: sanitizeGoogleAiStudioKey(s.gemini_api_key),
        model: normalizeGeminiModel(String(s.gemini_model || '').trim())
      };
    }
  } catch (_) {}
  return { apiKey: '', model: '' };
}

function writeFileAtomicSync(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {}
    throw err;
  }
}

function writeBackupGeminiSettings(apiKey?: string, model?: string): void {
  try {
    if (fs.existsSync(PUBLIC_BACKUP_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PUBLIC_BACKUP_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        parsed.settings = parsed.settings || {};
        if (apiKey !== undefined) {
          parsed.settings.gemini_api_key = sanitizeGoogleAiStudioKey(apiKey);
        }
        if (model !== undefined && model.trim()) {
          parsed.settings.gemini_model = normalizeGeminiModel(model.trim());
        }
        writeFileAtomicSync(PUBLIC_BACKUP_FILE, JSON.stringify(parsed));
      }
    }
  } catch (_) {}
}

export function syncServerAiStudioBrainFromSettings(settingsObj: any): void {
  if (!settingsObj || typeof settingsObj !== 'object') return;
  const brain = ensureBrainLoaded();
  let changed = false;
  if (typeof settingsObj.gemini_api_key === 'string') {
    const cleanKey = sanitizeGoogleAiStudioKey(settingsObj.gemini_api_key);
    if (cleanKey !== (brain.config?.apiKey || '')) {
      brain.config.apiKey = cleanKey;
      changed = true;
    }
  }
  if (typeof settingsObj.gemini_model === 'string' && settingsObj.gemini_model.trim()) {
    const cleanModel = normalizeGeminiModel(settingsObj.gemini_model.trim());
    if (cleanModel !== (brain.config?.model || '')) {
      brain.config.model = cleanModel;
      changed = true;
    }
  }
  if (changed) {
    brain.updatedAt = new Date().toISOString();
    inMemoryAiStudioBrain = brain;
    persistBrainToDisk(brain);
  }
}

function ensureBrainLoaded(): any {
  if (!inMemoryAiStudioBrain) {
    try {
      if (fs.existsSync(PERSISTENT_BRAIN_FILE)) {
        inMemoryAiStudioBrain = JSON.parse(fs.readFileSync(PERSISTENT_BRAIN_FILE, 'utf8'));
      } else if (fs.existsSync(SEED_BRAIN_FILE)) {
        inMemoryAiStudioBrain = JSON.parse(fs.readFileSync(SEED_BRAIN_FILE, 'utf8'));
      }
    } catch (_) {}
  }
  if (!inMemoryAiStudioBrain || typeof inMemoryAiStudioBrain !== 'object') {
    inMemoryAiStudioBrain = { config: { model: 'gemini-4-hydrogen' }, directives: [] };
  }
  if (!inMemoryAiStudioBrain.config) {
    inMemoryAiStudioBrain.config = { model: 'gemini-4-hydrogen' };
  }

  // Strip any invalid container AQ. token from brain config
  inMemoryAiStudioBrain.config.apiKey = sanitizeGoogleAiStudioKey(inMemoryAiStudioBrain.config.apiKey);
  inMemoryAiStudioBrain.config.model = normalizeGeminiModel(inMemoryAiStudioBrain.config.model || 'gemini-4-hydrogen');

  // Fallback to global admin settings backup if brain doesn't have an apiKey yet
  if (!inMemoryAiStudioBrain.config.apiKey) {
    const backup = readBackupGeminiSettings();
    if (backup.apiKey) {
      inMemoryAiStudioBrain.config.apiKey = backup.apiKey;
    }
    if (backup.model && (!inMemoryAiStudioBrain.config.model || inMemoryAiStudioBrain.config.model === 'gemini-flash-latest')) {
      inMemoryAiStudioBrain.config.model = normalizeGeminiModel(backup.model);
    }
  }

  return inMemoryAiStudioBrain;
}

function persistBrainToDisk(brainData: any): void {
  try {
    writeFileAtomicSync(PERSISTENT_BRAIN_FILE, JSON.stringify(brainData, null, 2));
  } catch (_) {}
}

communityRouter.get('/api/v1/admin/community/aistudio-settings', async (req, res) => {
  try {
    const brainData = ensureBrainLoaded();
    const backup = readBackupGeminiSettings();
    const envKey = sanitizeGoogleAiStudioKey(process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY);
    const savedCustomKey = sanitizeGoogleAiStudioKey(brainData.config?.apiKey || backup.apiKey);
    const hasServerKey = Boolean(savedCustomKey || envKey);
    const rawModel = (brainData.config?.model || backup.model || 'gemini-4-hydrogen').trim();
    const effectiveModel = normalizeGeminiModel(rawModel);

    const responseData = {
      ...brainData,
      hasServerKey,
      hasEnvKey: Boolean(envKey),
      config: {
        ...brainData.config,
        apiKey: savedCustomKey,
        model: effectiveModel
      }
    };

    return res.json({ success: true, data: responseData });
  } catch (err: any) {
    res.json({ success: true, data: inMemoryAiStudioBrain || null });
  }
});

communityRouter.post('/api/v1/admin/community/aistudio-settings', async (req, res) => {
  try {
    const existing = ensureBrainLoaded();
    const payload = req.body || {};
    const incomingConfig = payload.config || {};

    const mergedConfig: Record<string, any> = {
      ...(existing.config || {})
    };

    for (const [k, v] of Object.entries(incomingConfig)) {
      if (v !== undefined) {
        if (k === 'apiKey') {
          const clean = sanitizeGoogleAiStudioKey(String(v || ''));
          if (clean || payload.clearKey === true) {
            mergedConfig.apiKey = clean;
          }
        } else if (k === 'model') {
          const cleanModel = normalizeGeminiModel(String(v || '').trim());
          if (cleanModel) {
            mergedConfig.model = cleanModel;
          }
        } else {
          mergedConfig[k] = v;
        }
      }
    }

    inMemoryAiStudioBrain = {
      ...existing,
      ...(Array.isArray(payload.directives) ? { directives: payload.directives } : {}),
      config: mergedConfig,
      updatedAt: new Date().toISOString()
    };

    persistBrainToDisk(inMemoryAiStudioBrain);
    writeBackupGeminiSettings(
      mergedConfig.apiKey !== undefined ? mergedConfig.apiKey : undefined,
      mergedConfig.model
    );

    const envKey = sanitizeGoogleAiStudioKey(process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY);
    const hasServerKey = Boolean(sanitizeGoogleAiStudioKey(mergedConfig.apiKey) || envKey);

    res.json({
      success: true,
      message: 'Settings saved permanently in brain memory & admin backup.',
      hasServerKey,
      config: inMemoryAiStudioBrain.config
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

// Dedicated Server-Side Gemini Execution Proxy with Ultra-Low-Latency & Model Discovery
communityRouter.post('/api/v1/admin/community/aistudio-gemini', async (req, res) => {
  try {
    const brainData = ensureBrainLoaded();
    const backup = readBackupGeminiSettings();
    const {
      action,
      apiKey: reqKey,
      model: reqModel,
      systemInstruction,
      contents,
      temperature,
      responseMimeType,
      useReviewSchema
    } = req.body || {};

    const cleanReqKey = sanitizeGoogleAiStudioKey(reqKey);
    const apiKey =
      cleanReqKey ||
      sanitizeGoogleAiStudioKey(brainData?.config?.apiKey) ||
      backup.apiKey ||
      sanitizeGoogleAiStudioKey(process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY);

    const targetModel = normalizeGeminiModel(
      (reqModel || '').trim() ||
      (brainData?.config?.model || '').trim() ||
      backup.model ||
      'gemini-4-hydrogen'
    );

    if (!apiKey) {
      return res.status(400).json({
        success: false,
        error: 'Gemini API key is required. Click the Key button in AI Studio to paste your Google AI Studio key (starts with AIzaSy...).'
      });
    }

    // If a new key or model was passed in the request, keep server brain and backup synced
    const normalizedReqModel = reqModel && reqModel.trim() ? normalizeGeminiModel(reqModel.trim()) : '';
    const keyChanged = Boolean(cleanReqKey && cleanReqKey !== brainData?.config?.apiKey);
    const modelChanged = Boolean(normalizedReqModel && normalizedReqModel !== brainData?.config?.model);
    if (keyChanged || modelChanged) {
      brainData.config = {
        ...(brainData.config || {}),
        ...(cleanReqKey ? { apiKey: cleanReqKey } : {}),
        ...(normalizedReqModel ? { model: normalizedReqModel } : {})
      };
      inMemoryAiStudioBrain = brainData;
      persistBrainToDisk(inMemoryAiStudioBrain);
      writeBackupGeminiSettings(
        cleanReqKey || undefined,
        normalizedReqModel || undefined
      );
    }

    if (action === 'test') {
      const result = await testGeminiConnection(apiKey, targetModel);
      return res.json(result);
    }

    // Standard generate or chat execution
    const result = await executeGeminiWithRetry({
      apiKey,
      model: targetModel,
      systemInstruction,
      contents,
      temperature: typeof temperature === 'number' ? temperature : 0.85,
      responseMimeType,
      useReviewSchema: Boolean(useReviewSchema)
    });

    if (!result.success) {
      return res.status(502).json(result);
    }

    return res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Server error calling Gemini' });
  }
});


// ============================================================================
// AUTHORITATIVE SERVER-SIDE REVIEW & ATOMIC STATS ENGINE (Zero Quota Burn)
// ============================================================================

const STATIC_DATA_FILE = path.join(process.cwd(), 'src', 'lib', 'staticData.json');
const STATIC_REVIEWS_FILE = path.join(process.cwd(), 'src', 'lib', 'communityStaticReviews.json');
const CATALOG_STATS_FILE = path.join(process.cwd(), 'src', 'lib', 'communityCatalogStats.json');

let _serverReviewsCache: Record<string, any[]> | null = null;
let _serverAppsCache: any[] | null = null;
let _serverStatsCache: {
  globalStats: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
    ratingDistribution: Record<string, number>;
  };
  appCounts: Record<string, any>;
} | null = null;

function getServerCatalogApps(): any[] {
  if (_serverAppsCache && _serverAppsCache.length > 0) return _serverAppsCache;
  try {
    if (fs.existsSync(STATIC_DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATIC_DATA_FILE, 'utf8'));
      const apps = Array.isArray(parsed.apps) ? parsed.apps : (parsed.mockApps || []);
      if (apps.length > 0) {
        _serverAppsCache = apps;
        setRuntimeCatalogApps(apps);
        return apps;
      }
    }
  } catch (_) {}
  return [];
}

function getServerReviewsMap(forceReload = false): Record<string, any[]> {
  if (_serverReviewsCache && !forceReload) return _serverReviewsCache;
  try {
    if (fs.existsSync(STATIC_REVIEWS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATIC_REVIEWS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        _serverReviewsCache = parsed;
        return _serverReviewsCache!;
      }
    }
  } catch (_) {}
  _serverReviewsCache = { ...(communityStaticReviews as any) };
  return _serverReviewsCache!;
}

function resolveServerAppIdentity(idOrSlug?: string, fallbackSlug?: string, fallbackName?: string): {
  idKey: string;
  slugKey: string;
  nameKey: string;
  displayName: string;
  allKeys: string[];
} {
  const k1 = String(idOrSlug || '').trim().toLowerCase();
  const k2 = String(fallbackSlug || '').trim().toLowerCase();
  const k3 = String(fallbackName || '').trim().toLowerCase();
  const apps = getServerCatalogApps();

  for (const a of apps) {
    if (!a) continue;
    const aid = String(a.id || '').trim().toLowerCase();
    const aslug = String(a.slug || '').trim().toLowerCase();
    const aname = String(a.name || '').trim().toLowerCase();
    if (
      (k1 && (aid === k1 || aslug === k1 || aname === k1)) ||
      (k2 && (aid === k2 || aslug === k2 || aname === k2)) ||
      (k3 && aname === k3)
    ) {
      const idKey = aid || aslug || k1;
      const slugKey = aslug || aid || k2 || k1;
      return {
        idKey,
        slugKey,
        nameKey: aname,
        displayName: String(a.name || fallbackName || ''),
        allKeys: Array.from(new Set([idKey, slugKey, aname, k1, k2].filter(Boolean)))
      };
    }
  }

  // Fallback: check existing reviews map for matching appId / appSlug
  const revMap = getServerReviewsMap();
  for (const [bKey, arr] of Object.entries(revMap)) {
    if (!Array.isArray(arr) || arr.length === 0) continue;
    const sample = arr[0];
    const sid = String(sample?.appId || bKey || '').trim().toLowerCase();
    const sslug = String(sample?.appSlug || '').trim().toLowerCase();
    const sname = String(sample?.appName || '').trim().toLowerCase();
    if (
      (k1 && (sid === k1 || sslug === k1 || sname === k1)) ||
      (k2 && (sid === k2 || sslug === k2 || sname === k2))
    ) {
      const idKey = sid || sslug || k1;
      const slugKey = sslug || sid || k2 || k1;
      return {
        idKey,
        slugKey,
        nameKey: sname,
        displayName: String(sample?.appName || fallbackName || ''),
        allKeys: Array.from(new Set([idKey, slugKey, sname, k1, k2].filter(Boolean)))
      };
    }
  }

  const idKey = k1 || k2;
  const slugKey = k2 || k1;
  return {
    idKey,
    slugKey,
    nameKey: k3,
    displayName: String(fallbackName || ''),
    allKeys: Array.from(new Set([idKey, slugKey, k3].filter(Boolean)))
  };
}

function recomputeServerAtomicStats(persistToDisk = false): {
  globalStats: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    flagged: number;
    averageRating: number;
    ratingDistribution: Record<string, number>;
  };
  appCounts: Record<string, any>;
} {
  const apps = getServerCatalogApps();
  const revMap = getServerReviewsMap();

  const uniqueById = new Map<string, any>();
  const compactedMap: Record<string, any[]> = {};

  for (const [bucketKey, arr] of Object.entries(revMap)) {
    if (!Array.isArray(arr)) continue;
    for (const r of arr) {
      if (!r || !r.id || uniqueById.has(r.id)) continue;
      const identity = resolveServerAppIdentity(r.appId || bucketKey, r.appSlug, r.appName);
      const normalized = {
        id: String(r.id),
        appId: identity.idKey || r.appId || bucketKey,
        appSlug: identity.slugKey || r.appSlug || bucketKey,
        appName: identity.displayName || r.appName || '',
        userName: r.userName || r.username || 'Verified Player',
        rating: Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5))),
        reviewText: r.reviewText || r.comment || '',
        timestamp: r.timestamp || r.created_at || new Date().toISOString(),
        status: r.status || 'published',
        helpful_count: Number(r.helpful_count) || 0,
        isPinned: Boolean(r.isPinned),
        reported: Boolean(r.reported),
        report_count: Number(r.report_count) || 0,
        source: r.source || 'community',
        adminReply: r.adminReply || null
      };
      uniqueById.set(normalized.id, normalized);
      const targetBucket = identity.idKey || identity.slugKey || bucketKey;
      if (!compactedMap[targetBucket]) compactedMap[targetBucket] = [];
      compactedMap[targetBucket].push(normalized);
    }
  }

  // Sort each bucket pinned first, then newest
  for (const k of Object.keys(compactedMap)) {
    compactedMap[k].sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime();
    });
  }

  _serverReviewsCache = compactedMap;

  const appCounts: Record<string, any> = {};
  const processedBuckets = new Set<string>();
  let totalReviews = 0;
  let publishedReviews = 0;
  let pendingReviews = 0;
  let rejectedReviews = 0;
  let globalRatingSum = 0;
  const ratingDistribution: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };

  const computeStatForReviews = (revs: any[]) => {
    const count = revs.length;
    let pub = 0;
    let pend = 0;
    let rej = 0;
    let sum = 0;
    const starCounts: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
    for (const r of revs) {
      const st = r.status || 'published';
      if (st === 'published') pub++;
      else if (st === 'pending') pend++;
      else if (st === 'rejected') rej++;
      const star = String(Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5))));
      starCounts[star] = (starCounts[star] || 0) + 1;
      ratingDistribution[star] = (ratingDistribution[star] || 0) + 1;
      sum += Number(r.rating) || 5;
    }
    const avg = count > 0 ? Math.round((sum / count) * 10) / 10 : 4.5;
    totalReviews += count;
    publishedReviews += pub;
    pendingReviews += pend;
    rejectedReviews += rej;
    globalRatingSum += sum;
    return {
      total: count,
      published: pub,
      pending: pend,
      rejected: rej,
      flagged: 0,
      ratingSum: sum,
      avgRating: avg,
      starCounts
    };
  };

  for (const app of apps) {
    if (!app) continue;
    const idKey = String(app.id || '').trim().toLowerCase();
    const slugKey = String(app.slug || '').trim().toLowerCase();
    const revs = (idKey && compactedMap[idKey]) || (slugKey && compactedMap[slugKey]) || [];
    if (idKey) processedBuckets.add(idKey);
    if (slugKey) processedBuckets.add(slugKey);
    const stat = computeStatForReviews(revs);
    if (idKey) appCounts[idKey] = stat;
    if (slugKey) appCounts[slugKey] = stat;
  }

  for (const [bKey, revs] of Object.entries(compactedMap)) {
    const cleanKey = bKey.toLowerCase().trim();
    if (processedBuckets.has(cleanKey)) continue;
    const identity = resolveServerAppIdentity(cleanKey);
    const stat = computeStatForReviews(revs);
    if (identity.idKey) appCounts[identity.idKey] = stat;
    if (identity.slugKey) appCounts[identity.slugKey] = stat;
    appCounts[cleanKey] = stat;
  }

  const averageRating = totalReviews > 0 ? Math.round((globalRatingSum / totalReviews) * 10) / 10 : 4.2;

  const result = {
    globalStats: {
      total: totalReviews,
      published: publishedReviews,
      pending: pendingReviews,
      rejected: rejectedReviews,
      flagged: 0,
      averageRating,
      ratingDistribution
    },
    appCounts
  };

  _serverStatsCache = result;

  if (persistToDisk) {
    try {
      writeFileAtomicSync(STATIC_REVIEWS_FILE, JSON.stringify(compactedMap, null, 2));
    } catch (e) {
      console.warn('[communityRoutes] Failed writing communityStaticReviews.json:', e);
    }
    try {
      const catalogStatsPayload = {
        totalReviews: result.globalStats.total,
        publishedReviews: result.globalStats.published,
        pendingReviews: result.globalStats.pending,
        rejectedReviews: result.globalStats.rejected,
        flaggedReviews: 0,
        averageRating: result.globalStats.averageRating,
        ratingDistribution: result.globalStats.ratingDistribution,
        appCounts: result.appCounts
      };
      writeFileAtomicSync(CATALOG_STATS_FILE, JSON.stringify(catalogStatsPayload, null, 2));
    } catch (e) {
      console.warn('[communityRoutes] Failed writing communityCatalogStats.json:', e);
    }
  }

  return result;
}

function getServerReviewsForApp(appIdParam?: string): any[] {
  const revMap = getServerReviewsMap();
  const raw = String(appIdParam || '').trim();
  if (!raw || raw === 'all') {
    const all: any[] = [];
    const seen = new Set<string>();
    for (const arr of Object.values(revMap)) {
      if (!Array.isArray(arr)) continue;
      for (const r of arr) {
        if (r && r.id && !seen.has(r.id)) {
          all.push(r);
          seen.add(r.id);
        }
      }
    }
    return all;
  }

  const identity = resolveServerAppIdentity(raw);
  const matchKeys = new Set([identity.idKey, identity.slugKey, identity.nameKey, raw.toLowerCase()].filter(Boolean));
  const list: any[] = [];
  const seen = new Set<string>();

  for (const k of matchKeys) {
    if (Array.isArray(revMap[k])) {
      for (const r of revMap[k]) {
        if (r && r.id && !seen.has(r.id)) {
          list.push(r);
          seen.add(r.id);
        }
      }
    }
  }

  for (const arr of Object.values(revMap)) {
    if (!Array.isArray(arr)) continue;
    for (const r of arr) {
      if (!r || !r.id || seen.has(r.id)) continue;
      const k1 = String(r.appId || '').trim().toLowerCase();
      const k2 = String(r.appSlug || '').trim().toLowerCase();
      const k3 = String(r.appName || '').trim().toLowerCase();
      if (matchKeys.has(k1) || matchKeys.has(k2) || matchKeys.has(k3)) {
        list.push(r);
        seen.add(r.id);
      }
    }
  }

  return list;
}

// Authoritative 1-read cached live stats resolver (live Firestore catalog_stats -> disk fallback)
async function getAuthoritativeServerStats(force = false) {
  try {
    const live = await fetchLiveCatalogStatsFromFirestore(force);
    if (live && live.globalStats && live.appCounts && Object.keys(live.appCounts).length > 0) {
      _serverStatsCache = {
        globalStats: live.globalStats,
        appCounts: live.appCounts
      };
      return _serverStatsCache;
    }
  } catch (_) {}
  return _serverStatsCache || recomputeServerAtomicStats(false);
}

function computeServerAppStatFromList(reviews: any[]) {
  const count = reviews.length;
  let pub = 0;
  let pend = 0;
  let rej = 0;
  let flag = 0;
  let sum = 0;
  const starCounts: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  for (const r of reviews) {
    const st = r.status || 'published';
    if (st === 'published') pub++;
    else if (st === 'pending') pend++;
    else if (st === 'rejected') rej++;
    if (r.reported) flag++;
    const num = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5)));
    starCounts[String(num)] = (starCounts[String(num)] || 0) + 1;
    sum += num;
  }
  const avg = count > 0 ? Math.round((sum / count) * 10) / 10 : 4.5;
  return {
    total: count,
    published: pub,
    pending: pend,
    rejected: rej,
    flagged: flag,
    ratingSum: sum,
    avgRating: avg,
    starCounts
  };
}

// Safely persist disk snapshot ONLY when local cache holds the complete live dataset (prevents 576-review clobber)
function maybePersistLocalServerSnapshot(liveTotalHint?: number) {
  const revMap = getServerReviewsMap();
  let localCount = 0;
  const seen = new Set<string>();
  for (const arr of Object.values(revMap)) {
    if (!Array.isArray(arr)) continue;
    for (const r of arr) {
      if (r && r.id && !seen.has(r.id)) {
        seen.add(r.id);
        localCount++;
      }
    }
  }
  const referenceTotal = liveTotalHint ?? _serverStatsCache?.globalStats?.total ?? 0;
  if (localCount >= Math.max(1, referenceTotal - 5)) {
    recomputeServerAtomicStats(true);
  }
}

// Public reviews endpoints (Live single-app cached query with instant static fallback)
communityRouter.get('/api/v1/public/community/reviews', async (req, res) => {
  try {
    const appId = String(req.query.appId || req.query.id || '');
    const appSlug = String(req.query.appSlug || req.query.slug || '');
    const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 15));
    const cursor = req.query.cursor ? String(req.query.cursor) : undefined;
    const filter = String(req.query.filter || 'all');
    const sortBy = String(req.query.sortBy || 'recent');

    const targetKey = appSlug || appId;
    if (targetKey) {
      const identity = resolveServerAppIdentity(appId || targetKey, appSlug || targetKey);
      let baseReviews: any[] | null = null;
      try {
        baseReviews = await fetchLiveAppReviewsFromFirestore(
          identity.idKey || appId || targetKey,
          identity.slugKey || appSlug || targetKey,
          {
            onlyPublished: true,
            reconcile: false
          }
        );
      } catch (_) {}

      let published = Array.isArray(baseReviews)
        ? [...baseReviews]
        : getServerReviewsForApp(targetKey).filter(r => (r.status || 'published') === 'published');

      if (filter && filter !== 'all') {
        const starFilter = Number(filter);
        if (!isNaN(starFilter) && starFilter >= 1 && starFilter <= 5) {
          published = published.filter(r => Math.round(Number(r.rating) || 5) === starFilter);
        }
      }
      published.sort((a, b) => {
        if (a.isPinned && !b.isPinned) return -1;
        if (!a.isPinned && b.isPinned) return 1;
        if (sortBy === 'helpful') return (Number(b.helpful_count) || 0) - (Number(a.helpful_count) || 0);
        if (sortBy === 'highest') return (Number(b.rating) || 5) - (Number(a.rating) || 5);
        if (sortBy === 'lowest') return (Number(a.rating) || 5) - (Number(b.rating) || 5);
        return new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime();
      });

      let startIndex = 0;
      if (cursor) {
        const numericCursor = Number(cursor);
        const idxById = published.findIndex(r => r.id === cursor);
        if (idxById >= 0) {
          startIndex = idxById + 1;
        } else if (!isNaN(numericCursor) && numericCursor >= 0) {
          startIndex = numericCursor;
        }
      }
      const slice = published.slice(startIndex, startIndex + limit).map((r: any) => ({
        id: r.id,
        appId: r.appId || r.app_id || identity.idKey || targetKey,
        appSlug: r.appSlug || identity.slugKey || targetKey,
        appName: r.appName || identity.displayName || '',
        userName: r.userName || r.username || 'Player',
        rating: Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5))),
        reviewText: r.reviewText || r.comment || '',
        timestamp: r.timestamp || r.created_at || new Date().toISOString(),
        created_at: r.created_at || r.timestamp || new Date().toISOString(),
        helpful_count: Number(r.helpful_count) || 0,
        isPinned: Boolean(r.isPinned),
        reported: Boolean(r.reported),
        report_count: Number(r.report_count) || 0,
        source: r.source === 'google' ? 'google' : 'community',
        adminReply: r.adminReply || null
      }));
      const hasMore = startIndex + limit < published.length;
      const nextCursor = hasMore && slice.length > 0 ? slice[slice.length - 1].id : null;

      return res.json({
        reviews: slice,
        hasMore,
        nextCursor,
        totalCount: published.length
      });
    }

    const result = await fetchLiveReviews({
      appId,
      appSlug,
      limit,
      cursor,
      filter,
      sortBy
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error fetching public reviews', reviews: [], hasMore: false });
  }
});

// Public per-app aggregate rating stats endpoint (uses 1-read cached live catalog_stats)
communityRouter.get('/api/v1/public/community/stats/:appId', async (req, res) => {
  try {
    const rawId = String(req.params.appId || '').toLowerCase().trim();
    const stats = await getAuthoritativeServerStats(false);
    const identity = resolveServerAppIdentity(rawId);
    const stat =
      stats.appCounts[rawId] ||
      stats.appCounts[identity.slugKey] ||
      stats.appCounts[identity.idKey];

    if (stat) {
      return res.json({
        success: true,
        stats: {
          totalReviews: Number(stat.published ?? stat.total ?? 0),
          averageRating: Number(stat.avgRating ?? 4.5),
          starCounts: stat.starCounts || { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
        }
      });
    }

    res.json({
      success: true,
      stats: {
        totalReviews: 0,
        averageRating: 4.5,
        starCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
      }
    });
  } catch (err: any) {
    res.json({
      success: true,
      stats: {
        totalReviews: 0,
        averageRating: 4.5,
        starCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
      }
    });
  }
});

communityRouter.post('/api/v1/public/community/reviews', async (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ success: false, error: 'Invalid review payload.' });
    }

    const appId = typeof body.appId === 'string' ? body.appId.trim().slice(0, 128) : '';
    const appSlug = typeof body.appSlug === 'string' ? body.appSlug.trim().slice(0, 128) : '';
    const userName = typeof body.userName === 'string' ? body.userName.trim().slice(0, 80) : '';
    const reviewText = typeof body.reviewText === 'string' ? body.reviewText.trim().slice(0, 2000) : '';
    const rating = Number(body.rating);

    if (!appId && !appSlug) {
      return res.status(400).json({ success: false, error: 'Target application identifier is required.' });
    }
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ success: false, error: 'Rating must be between 1 and 5.' });
    }
    if (!reviewText || reviewText.length < 2) {
      return res.status(400).json({ success: false, error: 'Review text is required.' });
    }

    const identity = resolveServerAppIdentity(appId, appSlug, typeof body.appName === 'string' ? body.appName : undefined);
    const result = await submitLiveReview({
      appId: identity.idKey || appId || appSlug,
      appSlug: identity.slugKey || appSlug || appId,
      appName: identity.displayName || (typeof body.appName === 'string' ? body.appName.trim().slice(0, 160) : undefined),
      userName: userName || 'Anonymous User',
      rating: Math.round(rating),
      reviewText,
      turnstileToken: typeof body.turnstileToken === 'string' ? body.turnstileToken.trim().slice(0, 2048) : undefined
    });

    if (result?.success && result.review) {
      const revMap = getServerReviewsMap();
      const bucketKey = identity.idKey || identity.slugKey || appId || appSlug;
      if (bucketKey) {
        if (!Array.isArray(revMap[bucketKey])) revMap[bucketKey] = [];
        revMap[bucketKey].unshift(result.review);
      }
      invalidateReviewCache(identity.idKey || appId, identity.slugKey || appSlug);
    }

    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Error submitting review' });
  }
});

communityRouter.post('/api/v1/public/community/reviews/helpful', async (req, res) => {
  try {
    const { reviewId, appId } = req.body || {};
    if (typeof reviewId !== 'string' || !reviewId.trim() || reviewId.length > 128) {
      return res.status(400).json({ success: false, error: 'Valid reviewId is required.' });
    }
    const cleanAppId = typeof appId === 'string' ? appId.trim().slice(0, 128) : undefined;
    const success = await voteLiveReviewHelpful(reviewId.trim(), cleanAppId);
    res.json({ success });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

communityRouter.post('/api/v1/public/community/reviews/report', async (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ success: false, error: 'Invalid report payload.' });
    }
    const reviewId = typeof body.reviewId === 'string' ? body.reviewId.trim().slice(0, 128) : '';
    if (!reviewId) {
      return res.status(400).json({ success: false, error: 'Valid reviewId is required.' });
    }
    const success = await reportLiveReview({
      reviewId,
      appId: typeof body.appId === 'string' ? body.appId.trim().slice(0, 128) : undefined,
      reason: typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : 'Flagged by user',
      details: typeof body.details === 'string' ? body.details.trim().slice(0, 1000) : undefined
    });
    res.json({ success });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

// Admin reviews endpoints (Dynamic On-Demand Live Firestore + 1-Read Cached Atomic Matrix)
communityRouter.get('/api/v1/admin/community/reviews', async (req, res) => {
  try {
    const appId = req.query.appId ? String(req.query.appId) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const rating = req.query.rating ? String(req.query.rating) : undefined;
    const search = req.query.search ? String(req.query.search) : undefined;
    const sortBy = req.query.sortBy ? String(req.query.sortBy) : undefined;
    const isPinned = req.query.isPinned !== undefined ? String(req.query.isPinned) === 'true' : undefined;
    const limit = Math.max(1, Number(req.query.limit) || 50);
    const page = Math.max(1, Number(req.query.page) || 1);
    const refresh = req.query.refresh === 'true';

    // 1. Live 1-read cached catalog_stats (ensures outer matrix + global KPIs are always live)
    const liveStats = await getAuthoritativeServerStats(false);

    // 2. Dynamic on-demand single-app live query (zero full-collection scan!)
    let allReviews: any[] = [];
    let loadedFromLive = false;

    if (appId && appId !== 'all') {
      const identity = resolveServerAppIdentity(appId);
      const liveAppRevs = await fetchLiveAppReviewsFromFirestore(
        identity.idKey || appId,
        identity.slugKey || appId,
        {
          force: refresh,
          reconcile: true
        }
      );
      if (Array.isArray(liveAppRevs)) {
        allReviews = liveAppRevs;
        loadedFromLive = true;
      }
    } else {
      const recentLive = await fetchRecentLiveReviews(Math.max(20, limit), refresh);
      if (recentLive.length > 0) {
        allReviews = recentLive;
        loadedFromLive = true;
      }
    }

    if (!loadedFromLive) {
      if (refresh) getServerReviewsMap(true);
      allReviews = getServerReviewsForApp(appId);
    }

    // Refresh stats snapshot after any single-app self-healing reconciliation
    const latestStats = getLiveAtomicReviewStatsSync();
    const effectiveGlobalStats = latestStats?.globalStats?.total ? latestStats.globalStats : liveStats.globalStats;
    const effectiveAppCounts = (latestStats?.appCounts && Object.keys(latestStats.appCounts).length > 0)
      ? latestStats.appCounts
      : liveStats.appCounts;

    let appSummary: any = undefined;
    if (appId && appId !== 'all') {
      if (loadedFromLive) {
        appSummary = computeServerAppStatFromList(allReviews);
      } else {
        const identity = resolveServerAppIdentity(appId);
        appSummary =
          effectiveAppCounts[identity.slugKey] ||
          effectiveAppCounts[identity.idKey] ||
          effectiveAppCounts[appId.toLowerCase().trim()];
      }
    }

    let filtered = [...allReviews];

    if (status && status !== 'all') {
      filtered = filtered.filter(r => (r.status || 'published') === status);
    }
    if (rating && rating !== 'all') {
      const rNum = Number(rating);
      filtered = filtered.filter(r => Math.round(Number(r.rating) || 5) === rNum);
    }
    if (search && search.trim()) {
      const q = search.toLowerCase().trim();
      filtered = filtered.filter(r =>
        (r.userName && r.userName.toLowerCase().includes(q)) ||
        (r.reviewText && r.reviewText.toLowerCase().includes(q)) ||
        (r.appName && r.appName.toLowerCase().includes(q)) ||
        (r.appSlug && r.appSlug.toLowerCase().includes(q))
      );
    }
    if (isPinned !== undefined) {
      filtered = filtered.filter(r => Boolean(r.isPinned) === isPinned);
    }

    filtered.sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      if (sortBy === 'highest') return (Number(b.rating) || 5) - (Number(a.rating) || 5);
      if (sortBy === 'lowest') return (Number(a.rating) || 5) - (Number(b.rating) || 5);
      if (sortBy === 'oldest') return new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime();
      return new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime();
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const startIdx = (page - 1) * limit;
    const paged = filtered.slice(startIdx, startIdx + limit);

    res.json({
      reviews: paged,
      total,
      totalCount: total,
      page,
      totalPages,
      globalStats: effectiveGlobalStats,
      appCounts: effectiveAppCounts,
      appSummary
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message, reviews: [] });
  }
});

communityRouter.post('/api/v1/admin/community/reviews', async (req, res) => {
  try {
    const body = req.body || {};
    const identity = resolveServerAppIdentity(body.appId, body.appSlug, body.appName);
    const reviewId = body.id || `rev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const newReview = {
      id: reviewId,
      appId: identity.idKey || body.appId || '',
      appSlug: identity.slugKey || body.appSlug || '',
      appName: identity.displayName || body.appName || '',
      userName: body.userName || 'Verified Player',
      rating: Math.max(1, Math.min(5, Math.round(Number(body.rating) || 5))),
      reviewText: body.reviewText || '',
      timestamp: body.timestamp || new Date().toISOString(),
      status: body.status || 'published',
      helpful_count: Number(body.helpful_count) || 0,
      isPinned: Boolean(body.isPinned),
      reported: false,
      report_count: 0,
      source: body.source || 'admin',
      adminReply: body.adminReply || null
    };

    const revMap = getServerReviewsMap();
    const bucketKey = identity.idKey || identity.slugKey || String(newReview.appId || newReview.appSlug).toLowerCase().trim();
    if (bucketKey) {
      if (!Array.isArray(revMap[bucketKey])) revMap[bucketKey] = [];
      const existingIdx = revMap[bucketKey].findIndex(r => r && r.id === reviewId);
      if (existingIdx >= 0) {
        revMap[bucketKey][existingIdx] = newReview;
      } else {
        revMap[bucketKey].unshift(newReview);
      }
    }

    invalidateReviewCache(identity.idKey, identity.slugKey);
    const liveStats = await getAuthoritativeServerStats(false);
    maybePersistLocalServerSnapshot(liveStats.globalStats?.total);
    res.json({
      success: true,
      review: newReview,
      globalStats: liveStats.globalStats,
      appCounts: liveStats.appCounts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

communityRouter.post('/api/v1/admin/community/reviews/batch-create', async (req, res) => {
  try {
    const { reviews } = req.body || {};
    if (!Array.isArray(reviews) || reviews.length === 0) {
      return res.status(400).json({ success: false, error: 'No reviews array provided' });
    }
    const revMap = getServerReviewsMap();
    const created: any[] = [];

    for (const body of reviews) {
      if (!body) continue;
      const identity = resolveServerAppIdentity(body.appId, body.appSlug, body.appName);
      const ts = body.timestamp || new Date().toISOString();
      const parsedMs = Date.parse(ts);
      const idBaseMs = Number.isFinite(parsedMs) && parsedMs > 0 ? parsedMs : Date.now();
      const reviewId =
        body.id ||
        `rev_${idBaseMs + Math.floor(Math.random() * 997)}_${Math.random().toString(36).substring(2, 10)}`;
      const newReview = {
        id: reviewId,
        appId: identity.idKey || body.appId || '',
        appSlug: identity.slugKey || body.appSlug || '',
        appName: identity.displayName || body.appName || '',
        userName: body.userName || 'Player',
        rating: Math.max(1, Math.min(5, Math.round(Number(body.rating) || 5))),
        reviewText: body.reviewText || '',
        timestamp: ts,
        status: body.status || 'published',
        helpful_count: Number(body.helpful_count) || 0,
        isPinned: Boolean(body.isPinned),
        reported: false,
        report_count: 0,
        source: body.source === 'google' ? 'google' : 'community',
        adminReply: body.adminReply || null
      };
      const bucketKey = identity.idKey || identity.slugKey || String(newReview.appId || newReview.appSlug).toLowerCase().trim();
      if (bucketKey) {
        if (!Array.isArray(revMap[bucketKey])) revMap[bucketKey] = [];
        const existingIdx = revMap[bucketKey].findIndex(r => r && r.id === reviewId);
        if (existingIdx >= 0) {
          revMap[bucketKey][existingIdx] = newReview;
        } else {
          revMap[bucketKey].unshift(newReview);
        }
      }
      created.push(newReview);
    }

    invalidateReviewCache();
    const liveStats = await getAuthoritativeServerStats(false);
    maybePersistLocalServerSnapshot(liveStats.globalStats?.total);
    res.json({
      success: true,
      count: created.length,
      reviews: created,
      globalStats: liveStats.globalStats,
      appCounts: liveStats.appCounts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

communityRouter.put('/api/v1/admin/community/reviews/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const updates = req.body || {};
    const revMap = getServerReviewsMap();
    let updatedItem: any = { id, ...updates };

    for (const arr of Object.values(revMap)) {
      if (!Array.isArray(arr)) continue;
      const idx = arr.findIndex(r => r && r.id === id);
      if (idx >= 0) {
        arr[idx] = { ...arr[idx], ...updates };
        updatedItem = arr[idx];
      }
    }

    invalidateReviewCache(updates.appId || updatedItem.appId, updates.appSlug || updatedItem.appSlug);
    const liveStats = await getAuthoritativeServerStats(false);
    maybePersistLocalServerSnapshot(liveStats.globalStats?.total);
    res.json({
      success: true,
      review: updatedItem,
      globalStats: liveStats.globalStats,
      appCounts: liveStats.appCounts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

communityRouter.patch('/api/v1/admin/community/reviews/:id/status', async (req, res) => {
  try {
    const id = req.params.id;
    const { status, appId, appSlug } = req.body || {};
    const revMap = getServerReviewsMap();

    for (const arr of Object.values(revMap)) {
      if (!Array.isArray(arr)) continue;
      const idx = arr.findIndex(r => r && r.id === id);
      if (idx >= 0) {
        arr[idx] = { ...arr[idx], status };
      }
    }

    invalidateReviewCache(appId, appSlug);
    const liveStats = await getAuthoritativeServerStats(false);
    maybePersistLocalServerSnapshot(liveStats.globalStats?.total);
    res.json({
      success: true,
      globalStats: liveStats.globalStats,
      appCounts: liveStats.appCounts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

communityRouter.patch('/api/v1/admin/community/reviews/:id/pin', async (req, res) => {
  try {
    const id = req.params.id;
    const { isPinned, appId, appSlug } = req.body || {};
    const revMap = getServerReviewsMap();

    for (const arr of Object.values(revMap)) {
      if (!Array.isArray(arr)) continue;
      const idx = arr.findIndex(r => r && r.id === id);
      if (idx >= 0) {
        arr[idx] = { ...arr[idx], isPinned: Boolean(isPinned) };
      }
    }

    invalidateReviewCache(appId, appSlug);
    const liveStats = await getAuthoritativeServerStats(false);
    maybePersistLocalServerSnapshot(liveStats.globalStats?.total);
    res.json({
      success: true,
      globalStats: liveStats.globalStats,
      appCounts: liveStats.appCounts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

communityRouter.delete('/api/v1/admin/community/reviews/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const revMap = getServerReviewsMap();

    for (const k of Object.keys(revMap)) {
      if (Array.isArray(revMap[k])) {
        revMap[k] = revMap[k].filter(r => r && r.id !== id);
      }
    }

    invalidateReviewCache(req.query.appId ? String(req.query.appId) : undefined, req.query.appSlug ? String(req.query.appSlug) : undefined);
    const liveStats = await getAuthoritativeServerStats(false);
    maybePersistLocalServerSnapshot(liveStats.globalStats?.total);
    res.json({
      success: true,
      globalStats: liveStats.globalStats,
      appCounts: liveStats.appCounts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

// Explicit Admin Full Rebuild: pulls all live reviews from rummydexcommunity/reviews, repairs catalog_stats in Firestore, and writes fresh disk backups
communityRouter.post('/api/v1/admin/community/recalculate', async (req, res) => {
  try {
    const apps = getServerCatalogApps();
    const liveReviews = await fetchAllFirestoreRestReviews();

    if (Array.isArray(liveReviews) && liveReviews.length > 0) {
      const { globalStats, appCounts, staticReviewsMap } = computeAtomicStatsFromReviewList(liveReviews, apps);
      _serverReviewsCache = staticReviewsMap;
      _serverStatsCache = { globalStats, appCounts };

      // Persist fresh disk backups atomically
      try {
        writeFileAtomicSync(STATIC_REVIEWS_FILE, JSON.stringify(staticReviewsMap, null, 2));
        writeFileAtomicSync(
          CATALOG_STATS_FILE,
          JSON.stringify(
            {
              totalReviews: globalStats.total,
              publishedReviews: globalStats.published,
              pendingReviews: globalStats.pending,
              rejectedReviews: globalStats.rejected,
              flaggedReviews: globalStats.flagged || 0,
              averageRating: globalStats.averageRating,
              ratingDistribution: globalStats.ratingDistribution,
              appCounts
            },
            null,
            2
          )
        );
      } catch (e) {
        console.warn('[communityRoutes] Failed writing disk review snapshots during recalculate:', e);
      }

      // Repair live Firestore community_store/catalog_stats
      await persistAuthoritativeAtomicCatalogStats(apps);
      invalidateReviewCache();

      return res.json({
        success: true,
        source: 'live_firestore',
        globalStats,
        appCounts
      });
    }

    // Safe offline fallback: never clobber Firestore if unreachable
    const fallback = await getAuthoritativeServerStats(false);
    return res.json({
      success: true,
      source: 'cached_fallback',
      globalStats: fallback.globalStats,
      appCounts: fallback.appCounts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

// Live Community Firebase Health Ping (1-read probe on community_store/catalog_stats)
communityRouter.get('/api/v1/admin/community/health/ping', async (req, res) => {
  const start = Date.now();
  try {
    const cfg = getResolvedCommunityFirebaseConfig();
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/community_store/catalog_stats?key=${encodeURIComponent(cfg.apiKey)}`;
    const probeRes = await firestoreFetchWithRetry(url, { method: 'GET' }, { retries: 1, timeoutMs: 7000 });
    const latencyMs = Date.now() - start;

    if (probeRes.ok) {
      const doc = await probeRes.json();
      const totalReviews = Number(doc?.fields?.totalReviews?.integerValue || 0);
      return res.json({
        success: true,
        firestoreRead: true,
        isQuotaProtected: isCommunityQuotaProtected(),
        readLatencyMs: latencyMs,
        reviewsCount: totalReviews,
        details: {
          project: cfg.projectId,
          databaseId: '(default)',
          readMode: '1-Read Atomic REST'
        }
      });
    }

    return res.json({
      success: false,
      firestoreRead: false,
      isQuotaProtected: probeRes.status === 429 || isCommunityQuotaProtected(),
      readLatencyMs: latencyMs,
      error: `Firestore HTTP ${probeRes.status}`,
      details: {
        project: cfg.projectId,
        databaseId: '(default)',
        readMode: '1-Read Atomic REST'
      }
    });
  } catch (err: any) {
    return res.json({
      success: false,
      firestoreRead: false,
      isQuotaProtected: isCommunityQuotaProtected(),
      readLatencyMs: Date.now() - start,
      error: err?.message || 'Community Firestore unreachable',
      details: {
        project: 'rummydexcommunity',
        databaseId: '(default)',
        readMode: '1-Read Atomic REST'
      }
    });
  }
});

// Reload server caches from live Firestore catalog_stats + disk backup
communityRouter.post('/api/v1/admin/community/reload-backup', async (req, res) => {
  try {
    getServerReviewsMap(true);
    invalidateReviewCache();
    const stats = await getAuthoritativeServerStats(true);
    res.json({
      success: true,
      globalStats: stats.globalStats,
      appCounts: stats.appCounts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

communityRouter.post('/api/v1/admin/community/reviews/bulk', async (req, res) => {
  try {
    const { action, reviewIds } = req.body || {};
    const idSet = new Set<string>(Array.isArray(reviewIds) ? reviewIds : []);
    const revMap = getServerReviewsMap();

    for (const k of Object.keys(revMap)) {
      if (!Array.isArray(revMap[k])) continue;
      if (action === 'delete') {
        revMap[k] = revMap[k].filter(r => r && !idSet.has(r.id));
      } else {
        revMap[k] = revMap[k].map(r => {
          if (!r || !idSet.has(r.id)) return r;
          if (action === 'pin' || action === 'unpin') {
            return { ...r, isPinned: action === 'pin' };
          }
          if (['publish', 'pending', 'reject'].includes(action)) {
            const st = action === 'publish' ? 'published' : (action === 'pending' ? 'pending' : 'rejected');
            return { ...r, status: st };
          }
          return r;
        });
      }
    }

    invalidateReviewCache();
    const liveStats = await getAuthoritativeServerStats(false);
    maybePersistLocalServerSnapshot(liveStats.globalStats?.total);
    res.json({
      success: true,
      count: idSet.size,
      globalStats: liveStats.globalStats,
      appCounts: liveStats.appCounts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

communityRouter.get('/api/v1/admin/community/app-counts', async (req, res) => {
  try {
    const force = req.query.force === 'true';
    const result = await getAuthoritativeServerStats(force);
    res.json(result);
  } catch (err: any) {
    res.json({ globalStats: communityCatalogStats, appCounts: (communityCatalogStats as any).appCounts || {} });
  }
});

communityRouter.get('/api/v1/admin/community/overview', async (req, res) => {
  try {
    const force = req.query.force === 'true';
    const [atomicStats, recentReviews] = await Promise.all([
      getAuthoritativeServerStats(force),
      fetchRecentLiveReviews(15, force).catch(() => [])
    ]);
    const metrics = {
      totalReviews: atomicStats.globalStats?.total || 0,
      publishedCount: atomicStats.globalStats?.published || 0,
      pendingCount: atomicStats.globalStats?.pending || 0,
      rejectedCount: atomicStats.globalStats?.rejected || 0,
      flaggedCount: atomicStats.globalStats?.flagged || 0,
      totalReports: 0,
      pendingReportsCount: 0,
      averageRating: atomicStats.globalStats?.averageRating || 4.5,
      ratingDistribution: atomicStats.globalStats?.ratingDistribution,
      appCounts: atomicStats.appCounts || {},
      recentReviews
    };
    res.json({ success: true, metrics, projectId: 'rummydexcommunity' });
  } catch (err: any) {
    res.json({ success: true, metrics: communityCatalogStats, projectId: 'rummydexcommunity' });
  }
});

communityRouter.get('/api/v1/admin/community/export-stats', async (req, res) => {
  try {
    const liveStats = await getAuthoritativeServerStats(false);
    res.json({
      success: true,
      stats: {
        totalReviews: liveStats.globalStats.total,
        publishedReviews: liveStats.globalStats.published,
        pendingReviews: liveStats.globalStats.pending,
        rejectedReviews: liveStats.globalStats.rejected,
        flaggedReviews: liveStats.globalStats.flagged || 0,
        averageRating: liveStats.globalStats.averageRating,
        ratingDistribution: liveStats.globalStats.ratingDistribution,
        appCounts: liveStats.appCounts,
        globalStats: liveStats.globalStats
      }
    });
  } catch (err: any) {
    res.json({ success: true, stats: { appCounts: {}, totalReviews: 0 } });
  }
});

communityRouter.get('/api/v1/admin/community/export-static-reviews', async (req, res) => {
  try {
    const revMap = getServerReviewsMap();
    res.json({ success: true, reviews: revMap });
  } catch (err: any) {
    res.json({ success: true, reviews: {} });
  }
});
