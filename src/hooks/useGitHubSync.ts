import React, { useState, useEffect, useCallback, useRef } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db, isFirebaseReal, handleFirestoreError, OperationType } from '../lib/firebase';
import { adminFetch, getValidAdminToken, loadSession } from '../services/adminAuthService';
import { GitConfig, generateStaticDataFileCode, generateCommunityReviewsFileCode, commitFileToGitHub, commitMultiFilesToGitHub, encryptUrlIfNeeded, compileCanonicalApp, compileCanonicalNews, generateSecureVaultFile, sanitizePublicSettings } from '../lib/githubSync';
import { getAesSecret, safeDecrypt, safeEncrypt } from '../lib/cryptoUtils';
import { generateAllSitemaps, generateRobotsTxt, generateWebManifestJson, buildEdgeRouteManifest } from '../lib/sitemapGenerator';
import { sanitizeCategorySeoMap } from '../lib/categorySeo';
import { ensureDefaultSettings } from '../lib/defaultLegalContent';
import { AppConfig, GlobalSettings, NewsItem, VideoItem } from '../types';
import { getResolvedCommunityFirebaseConfig, parseFirestoreFields } from '../lib/communityFirebase';

import communityCatalogStats from '../lib/communityCatalogStats.json';
import communityStaticReviews from '../lib/communityStaticReviews.json';

export function useGitHubSync(
  apps: AppConfig[],
  settings: GlobalSettings,
  news: NewsItem[],
  videos: VideoItem[],
  updateLocalContainerBackup: any
) {
  const [gitConfig, setGitConfig] = useState<GitConfig | null>(null);
  const [gitConfigLoading, setGitConfigLoading] = useState(false);
  const syncInFlightRef = useRef(false);

  const getAdminToken = async (): Promise<string> => {
    try {
      if (auth?.currentUser) {
        const tok = await auth.currentUser.getIdToken();
        if (tok) return tok;
      }
    } catch (e) {}
    try {
      const validTok = await getValidAdminToken();
      if (validTok) return validTok;
    } catch (e) {}
    return loadSession()?.idToken || '';
  };

  // Load Git Sync Configuration on mount
  useEffect(() => {
    let isMounted = true;
    const loadConfig = async () => {
      setGitConfigLoading(true);

      // 1. Fetch from server API endpoint (uses Admin SDK)
      try {
        const res = await adminFetch('/api/github-sync/config');
        if (res.ok) {
          const data = await res.json();
          if (data.config && isMounted && (data.config.token || data.config.owner)) {
            setGitConfig(data.config);
            try {
              localStorage.setItem('cached_git_config', JSON.stringify(data.config));
            } catch (e) {}
            setGitConfigLoading(false);
            return;
          }
        }
      } catch (e) {
        console.warn("[GitHub Sync] Failed to fetch config from server:", e);
      }

      // 2. Direct Firestore read from doc(db, 'sec_git', 'cfg') for static hosts (Cloudflare Pages)
      if (isFirebaseReal && db) {
        try {
          const { doc, getDoc } = await import('firebase/firestore');
          const snap = await getDoc(doc(db, 'sec_git', 'cfg'));
          if (snap.exists() && isMounted) {
            const data = snap.data() as any;
            if (data && (data.token || data.owner || data.repo)) {
              const loadedConfig: GitConfig = {
                owner: data.owner || "yonoapptransparency",
                repo: data.repo || "Dex",
                branch: data.branch || "main",
                token: data.token || "",
                autoSync: Boolean(data.autoSync)
              };
              setGitConfig(loadedConfig);
              try {
                localStorage.setItem('cached_git_config', JSON.stringify(loadedConfig));
              } catch (e) {}
              setGitConfigLoading(false);
              return;
            }
          }
        } catch (dbErr) {
          console.warn("[GitHub Sync] Firestore direct config load warning:", dbErr);
        }
      }

      // 3. Fallback to localStorage
      try {
        const cached = localStorage.getItem('cached_git_config');
        if (cached && isMounted) {
          setGitConfig(JSON.parse(cached));
          setGitConfigLoading(false);
          return;
        }
      } catch (e) {}

      // 4. Default fallback
      if (isMounted) {
        setGitConfig({
          owner: "yonoapptransparency",
          repo: "Dex",
          branch: "main",
          token: "",
          autoSync: false
        });
      }
      setGitConfigLoading(false);
    };

    loadConfig();
    return () => {
      isMounted = false;
    };
  }, []);

  const saveGitConfig = useCallback(async (newConfig: GitConfig) => {
    let savedSuccessfully = false;
    let lastError: string | null = null;

    try {
      setGitConfig(newConfig);
      try {
        localStorage.setItem('cached_git_config', JSON.stringify(newConfig));
      } catch (e) {}

      // 1. Try saving to server endpoint (Admin SDK) if running on full Express server
      try {
        const res = await adminFetch('/api/github-sync/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newConfig)
        });
        if (res.ok) {
          savedSuccessfully = true;
        } else {
          lastError = `Server returned HTTP ${res.status}`;
        }
      } catch (serverErr: any) {
        lastError = serverErr?.message || 'Server endpoint unreachable';
      }

      // 2. Direct Firestore write fallback for static hosts (Cloudflare Pages)
      if (!savedSuccessfully && isFirebaseReal && db) {
        try {
          const { doc, setDoc } = await import('firebase/firestore');
          const payload = {
            ...newConfig,
            updatedAt: new Date().toISOString()
          };
          await setDoc(doc(db, 'sec_git', 'cfg'), payload, { merge: true });
          savedSuccessfully = true;
        } catch (dbErr: any) {
          console.error("[GitHub Sync] Direct Firestore config save error:", dbErr);
          lastError = `Firestore write failed: ${dbErr?.message || 'Unknown Firestore error'}`;
        }
      }

      if (!savedSuccessfully) {
        throw new Error(`Failed to save GitHub credentials to database: ${lastError || 'Could not connect to server or Firestore'}`);
      }
    } catch (err: any) {
      console.error("Save Git Config Error:", err);
      throw err;
    }
  }, []);

  const pushAllToGitHub = useCallback(async (
    customConfig?: GitConfig, 
    onProgress?: (msg: string) => void, 
    overrideApps?: any[],
    overrideSettings?: any,
    overrideNews?: any[],
    overrideVideos?: any[]
  ) => {
    const configToUse = customConfig || gitConfig;
    if (!configToUse) {
      throw new Error("GitHub synchronization is not configured.");
    }
    if (syncInFlightRef.current) {
      throw new Error("A GitHub synchronization is already in progress. Please wait for it to finish.");
    }
    syncInFlightRef.current = true;
    const log = (msg: string) => {
      console.log(msg);
      if (onProgress) onProgress(msg);
    };

    try {
    log("GitHub Sync: Querying live database for complete catalog (Apps, News, Settings, Videos)...");
    let liveBackup: any = null;
    try {
      const liveRes = await fetch('/api/v1/public/backup-data-full');
      if (liveRes.ok) {
        liveBackup = await liveRes.json();
        log("GitHub Sync: Live complete catalog retrieved from server backup.");
      } else {
        const fallbackRes = await fetch('/api/v1/public/backup-data');
        if (fallbackRes.ok) {
          liveBackup = await fallbackRes.json();
        }
      }
    } catch (e) {
      log("GitHub Sync Notice: Could not fetch server backup endpoint, querying Firestore directly.");
    }

    // Direct Firestore multi-chunk read to guarantee all 230+ apps, settings, faqs, news, videos are retrieved
    if (isFirebaseReal && db) {
      try {
        log("GitHub Sync: Pulling live chunks directly from Firestore (chunks 0 to 15)...");
        const { doc, getDoc } = await import('firebase/firestore');
        const chunkPromises = Array.from({ length: 16 }, (_, i) => 
          getDoc(doc(db, 'store_data', `apps_chunk_${i}`)).catch(() => null)
        );
        const [
          metaSnap,
          chunks, 
          settingsSnap, 
          publicSettingsSnap, 
          faqsSnap, 
          devsSnap, 
          linksSnap, 
          newsSnap, 
          videosSnap,
          secureLinksSnap
        ] = await Promise.all([
          getDoc(doc(db, 'store_data', 'apps_meta')).catch(() => null),
          Promise.all(chunkPromises),
          getDoc(doc(db, 'store_data', 'settings')).catch(() => null),
          getDoc(doc(db, 'store_data', 'public_settings')).catch(() => null),
          getDoc(doc(db, 'store_data', 'faqs')).catch(() => null),
          getDoc(doc(db, 'store_data', 'developers')).catch(() => null),
          getDoc(doc(db, 'store_data', 'quick_links')).catch(() => null),
          getDoc(doc(db, 'store_data', 'news')).catch(() => null),
          getDoc(doc(db, 'store_data', 'videos')).catch(() => null),
          getDoc(doc(db, 'store_data', 'secure_links')).catch(() => null)
        ]);

        const maxChunks = (metaSnap && metaSnap.exists && metaSnap.exists() && Number(metaSnap.data()?.numChunks) > 0)
          ? Number(metaSnap.data()?.numChunks)
          : chunks.length;

        let firestoreApps: any[] = [];
        const seenKeys = new Set<string>();
        chunks.slice(0, maxChunks).forEach((chunk) => {
          if (chunk && chunk.exists && chunk.exists()) {
            const cData = chunk.data();
            const items = cData?.items || cData?.apps || [];
            if (Array.isArray(items)) {
              items.forEach((item: any) => {
                const k = item.id || item.slug;
                if (k && !seenKeys.has(k)) {
                  seenKeys.add(k);
                  firestoreApps.push(item);
                }
              });
            }
          }
        });

        let fsSettings: any = {};
        if (settingsSnap && settingsSnap.exists && settingsSnap.exists()) {
          fsSettings = { ...fsSettings, ...settingsSnap.data() };
        }
        if (publicSettingsSnap && publicSettingsSnap.exists && publicSettingsSnap.exists()) {
          fsSettings = { ...fsSettings, ...publicSettingsSnap.data() };
        }
        // Only use separate legacy docs as fallback if settings doesn't already have them
        if ((!fsSettings.website_faqs || fsSettings.website_faqs.length === 0) && faqsSnap && faqsSnap.exists && faqsSnap.exists()) {
          const fData = faqsSnap.data();
          if (Array.isArray(fData?.items)) fsSettings.website_faqs = fData.items;
        }
        if ((!fsSettings.developers || fsSettings.developers.length === 0) && devsSnap && devsSnap.exists && devsSnap.exists()) {
          const dData = devsSnap.data();
          if (Array.isArray(dData?.items)) fsSettings.developers = dData.items;
        }
        if ((!fsSettings.quick_links || fsSettings.quick_links.length === 0) && linksSnap && linksSnap.exists && linksSnap.exists()) {
          const lData = linksSnap.data();
          if (Array.isArray(lData?.items)) fsSettings.quick_links = lData.items;
        }

        let fsNews: any[] = [];
        if (newsSnap && newsSnap.exists && newsSnap.exists()) {
          const nData = newsSnap.data();
          if (Array.isArray(nData?.items)) fsNews = nData.items;
          else if (Array.isArray(nData?.news)) fsNews = nData.news;
        }

        let fsVideos: any[] = [];
        if (videosSnap && videosSnap.exists && videosSnap.exists()) {
          const vData = videosSnap.data();
          if (Array.isArray(vData?.items)) fsVideos = vData.items;
          else if (Array.isArray(vData?.videos)) fsVideos = vData.videos;
        }

        const secureMap = new Map();
        if (secureLinksSnap && secureLinksSnap.exists && secureLinksSnap.exists()) {
          const sData = secureLinksSnap.data();
          if (Array.isArray(sData?.items)) {
            sData.items.forEach((it: any) => {
              if (it?.id && it?.url) secureMap.set(it.id, it.url);
              if (it?.slug && it?.url) secureMap.set(it.slug, it.url);
            });
          }
        }

        if (firestoreApps.length > 0) {
          log(`GitHub Sync: Pulled ${firestoreApps.length} live app(s) directly from Firestore across all chunks.`);
          if (secureMap.size > 0) {
            firestoreApps = firestoreApps.map((a: any) => ({
              ...a,
              more_information_url: a.more_information_url || secureMap.get(a.id) || secureMap.get(a.slug) || ''
            }));
          }
        }

        if (!liveBackup) {
          liveBackup = {
            apps: firestoreApps,
            settings: fsSettings,
            news: fsNews,
            videos: fsVideos
          };
        } else {
          if (firestoreApps.length > 0) {
            liveBackup.apps = firestoreApps;
          }
          // Fresh Firestore settings always take precedence over cached server backup
          liveBackup.settings = { ...(liveBackup.settings || {}), ...fsSettings };
          if (fsNews.length > 0) liveBackup.news = fsNews;
          if (fsVideos.length > 0) liveBackup.videos = fsVideos;
        }
      } catch (directFsErr: any) {
        log(`GitHub Sync Notice: Direct Firestore query note: ${directFsErr?.message || directFsErr}`);
      }
    }

    const stateApps = (overrideApps && Array.isArray(overrideApps) && overrideApps.length > 0) ? overrideApps : apps;
    const stateSettings = overrideSettings || settings;
    const stateNews = (overrideNews && Array.isArray(overrideNews) && overrideNews.length > 0) ? overrideNews : news;
    const stateVideos = (overrideVideos && Array.isArray(overrideVideos) && overrideVideos.length > 0) ? overrideVideos : videos;

    // Merge targetApps: stateApps (Admin's live dashboard memory) is authoritative for edits, additions, & deletions!
    const backupAppById = new Map<string, any>();
    const backupAppBySlug = new Map<string, any>();
    if (Array.isArray(liveBackup?.apps) && liveBackup.apps.length > 0) {
      liveBackup.apps.forEach((a: any) => {
        if (!a) return;
        const kId = a.id ? String(a.id).toLowerCase().trim() : '';
        const kSlug = a.slug ? String(a.slug).toLowerCase().trim() : '';
        if (kId) backupAppById.set(kId, a);
        if (kSlug) backupAppBySlug.set(kSlug, a);
      });
    }

    let targetApps: any[] = [];
    if (Array.isArray(stateApps) && stateApps.length > 0) {
      const seenAppKeys = new Set<string>();
      for (const sa of stateApps) {
        if (!sa) continue;
        const kId = sa.id ? String(sa.id).toLowerCase().trim() : '';
        const kSlug = sa.slug ? String(sa.slug).toLowerCase().trim() : '';
        const primaryKey = kId || kSlug;
        if (!primaryKey || seenAppKeys.has(primaryKey)) continue;
        seenAppKeys.add(primaryKey);
        if (kSlug) seenAppKeys.add(kSlug);

        const existing = (kId ? backupAppById.get(kId) : null) || (kSlug ? backupAppBySlug.get(kSlug) : null) || {};
        targetApps.push({
          ...existing,
          ...sa,
          more_information_url: sa.more_information_url || existing.more_information_url || '',
          encrypted_link: sa.encrypted_link || existing.encrypted_link || '',
          updated_at: sa.updated_at || existing.updated_at || sa.published_at || existing.published_at || sa.publish_date || existing.publish_date || sa.created_at || existing.created_at || sa.added_date || existing.added_date || sa.date || existing.date || '2026-09-01T00:00:00.000Z'
        });
      }
    } else if (Array.isArray(liveBackup?.apps) && liveBackup.apps.length > 0) {
      targetApps = liveBackup.apps;
    }
    log(`GitHub Sync: Assembled ${targetApps.length} application(s) combining cloud chunks and live admin modifications.`);

    // Target Settings: Live Admin stateSettings is 100% AUTHORITATIVE over stale server backup!
    const targetSettings = {
      ...(liveBackup?.settings || {}),
      ...(stateSettings || {})
    };

    // Explicitly guarantee arrays from stateSettings (developers, faqs, quick_links, categories, banners) take precedence
    if (Array.isArray(stateSettings?.developers)) {
      targetSettings.developers = stateSettings.developers;
    } else if (Array.isArray(liveBackup?.settings?.developers)) {
      targetSettings.developers = liveBackup.settings.developers;
    }

    if (Array.isArray(stateSettings?.website_faqs)) {
      targetSettings.website_faqs = stateSettings.website_faqs;
    } else if (Array.isArray(liveBackup?.settings?.website_faqs)) {
      targetSettings.website_faqs = liveBackup.settings.website_faqs;
    }

    if (Array.isArray(stateSettings?.quick_links)) {
      targetSettings.quick_links = stateSettings.quick_links;
    } else if (Array.isArray(liveBackup?.settings?.quick_links)) {
      targetSettings.quick_links = liveBackup.settings.quick_links;
    }

    if (Array.isArray(stateSettings?.categories)) {
      targetSettings.categories = stateSettings.categories;
    } else if (Array.isArray(liveBackup?.settings?.categories)) {
      targetSettings.categories = liveBackup.settings.categories;
    }

    if (Array.isArray(stateSettings?.banners)) {
      targetSettings.banners = stateSettings.banners;
    } else if (Array.isArray(liveBackup?.settings?.banners)) {
      targetSettings.banners = liveBackup.settings.banners;
    }

    if (
      stateSettings?.banner_scroll_seconds !== undefined &&
      stateSettings?.banner_scroll_seconds !== '' &&
      Number.isFinite(Number(stateSettings.banner_scroll_seconds)) &&
      Number(stateSettings.banner_scroll_seconds) > 0
    ) {
      targetSettings.banner_scroll_seconds = Math.max(0.5, Math.min(30, Math.round(Number(stateSettings.banner_scroll_seconds) * 10) / 10));
    } else if (
      liveBackup?.settings?.banner_scroll_seconds !== undefined &&
      liveBackup?.settings?.banner_scroll_seconds !== '' &&
      Number.isFinite(Number(liveBackup.settings.banner_scroll_seconds)) &&
      Number(liveBackup.settings.banner_scroll_seconds) > 0
    ) {
      targetSettings.banner_scroll_seconds = Math.max(0.5, Math.min(30, Math.round(Number(liveBackup.settings.banner_scroll_seconds) * 10) / 10));
    }

    // Social links (Footer)
    if (stateSettings?.social_links && typeof stateSettings.social_links === 'object') {
      targetSettings.social_links = {
        ...(liveBackup?.settings?.social_links || {}),
        ...stateSettings.social_links
      };
    }

    // Category SEO (Meta Title, Meta Description, Heading, Explanation, Keywords) — Live Admin state is authoritative
    if (stateSettings?.category_seo && typeof stateSettings.category_seo === 'object' && !Array.isArray(stateSettings.category_seo)) {
      targetSettings.category_seo = sanitizeCategorySeoMap(stateSettings.category_seo);
    } else if (liveBackup?.settings?.category_seo && typeof liveBackup.settings.category_seo === 'object' && !Array.isArray(liveBackup.settings.category_seo)) {
      targetSettings.category_seo = sanitizeCategorySeoMap(liveBackup.settings.category_seo);
    }

    // News: Admin stateNews is authoritative (matches backup by id first so slug edits or deletions never leave ghost entries)
    let targetNews: any[] = [];
    if (Array.isArray(stateNews) && stateNews.length > 0) {
      const backupNewsById = new Map<string, any>();
      const backupNewsBySlug = new Map<string, any>();
      for (const cn of (liveBackup?.news || [])) {
        if (!cn) continue;
        const kId = cn.id ? String(cn.id).toLowerCase().trim() : '';
        const kSlug = cn.slug ? String(cn.slug).toLowerCase().trim() : '';
        if (kId) backupNewsById.set(kId, cn);
        if (kSlug) backupNewsBySlug.set(kSlug, cn);
      }

      const seenNewsKeys = new Set<string>();
      for (const sn of stateNews) {
        if (!sn) continue;
        const kId = sn.id ? String(sn.id).toLowerCase().trim() : '';
        const kSlug = sn.slug ? String(sn.slug).toLowerCase().trim() : '';
        const primaryKey = kId || kSlug;
        if (!primaryKey || seenNewsKeys.has(primaryKey)) continue;
        seenNewsKeys.add(primaryKey);
        if (kSlug) seenNewsKeys.add(kSlug);

        const prev = (kId ? backupNewsById.get(kId) : null) || (kSlug ? backupNewsBySlug.get(kSlug) : null) || {};
        const bestContent = sn.content || sn.description_html || prev.content || prev.description_html || '';
        targetNews.push({
          ...prev,
          ...sn,
          content: bestContent,
          description_html: bestContent,
          updated_at: sn.updated_at || prev.updated_at || sn.published_at || prev.published_at || sn.publish_date || prev.publish_date || sn.created_at || prev.created_at || sn.added_date || prev.added_date || sn.date || prev.date || '2026-09-01T00:00:00.000Z'
        });
      }
    } else if (Array.isArray(liveBackup?.news) && liveBackup.news.length > 0) {
      targetNews = liveBackup.news;
    }

    // Videos: Admin stateVideos is authoritative
    let targetVideos = (Array.isArray(stateVideos) && stateVideos.length > 0)
      ? stateVideos
      : (Array.isArray(liveBackup?.videos) && liveBackup.videos.length > 0)
        ? liveBackup.videos
        : [];

    let finalApps = targetApps;
    if (targetApps.length > 0) {
      log("GitHub Sync: Performing secure merge with local and cloud backups...");
      try {
        const idToken = await getAdminToken();
        if (idToken) {
          const bkRes = await adminFetch('/api/v1/admin/backup-links-get', {
            headers: { 'Authorization': `Bearer ${idToken}` }
          });
          if (bkRes.ok) {
            const bkText = await bkRes.text();
            let bkJSON;
            try {
              bkJSON = JSON.parse(bkText);
            } catch (e) {
              throw new Error(`Backup server returned invalid data (${bkRes.status})`);
            }
            
            if (bkJSON && bkJSON.items) {
              const secureMap = new Map();
              bkJSON.items.forEach((it: any) => {
                if (it.url) secureMap.set(it.id, it.url);
              });
              finalApps = targetApps.map((a: any) => {
                const backupUrl = secureMap.get(a.id) || '';
                return {
                  ...a,
                  more_information_url: a.more_information_url || backupUrl
                };
              });
              log("GitHub Sync: Secure link verification and merging completed.");
            }
          }
        }
      } catch (bkErr: any) {
        log(`GitHub Sync Warning: Secure link merge bypass: ${bkErr.message}`);
      }
    }

    // Pull authoritative community reviews, comments, and atomic rating distributions (Zero Quota Burn, Zero Ghost Reviews)
    let communityStatsPayload: any = null;
    let communityReviewsPayload: Record<string, any> = {};
    let appCountsMap: Record<string, any> = {};

    try {
      log("GitHub Sync: Compiling authoritative community reviews and atomic rating distributions...");
      const { buildAuthoritativeStaticReviewsAndStats } = await import('../lib/communityFirebase');
      const authBundle = await buildAuthoritativeStaticReviewsAndStats(finalApps);

      communityReviewsPayload = authBundle.staticReviewsMap;
      communityStatsPayload = authBundle.catalogStatsPayload;
      appCountsMap = authBundle.appCounts || {};

      log(`GitHub Sync: Compiled ${communityStatsPayload.totalReviews} verified reviews across ${Object.keys(communityReviewsPayload).length} apps (Avg: ${communityStatsPayload.averageRating}★).`);

      // Harmonize live community review stats into apps so static data, cards, and SEO have 100% consistent ratings
      finalApps = finalApps.map((a: any) => {
        const keyId = String(a.id || '').toLowerCase().trim();
        const keySlug = String(a.slug || '').toLowerCase().trim();
        const countInfo = appCountsMap[keyId] || appCountsMap[keySlug];
        if (countInfo && (countInfo.published > 0 || countInfo.total > 0)) {
          const realPublished = Number(countInfo.published ?? countInfo.total ?? 0);
          const realRating = Number(countInfo.avgRating || 4.5);
          return {
            ...a,
            rating: realRating,
            review_count: realPublished,
            reviews: realPublished
          };
        }
        return a;
      });
      log(`GitHub Sync: Harmonized live review ratings across all ${finalApps.length} catalog apps.`);
    } catch (e: any) {
      log(`GitHub Sync Notice: Rating harmonization note: ${e?.message || 'bypassed'}`);
    }

    // Filter apps and news based on sync_to_public status (default is true for live public)
    const publicApps = finalApps.filter((app: any) => app.sync_to_public !== false);
    const publicNews = targetNews
      .filter((item: any) => item.sync_to_public !== false)
      .map((item: any) => compileCanonicalNews(item));
    const unpushedAppsCount = finalApps.length - publicApps.length;
    const unpushedNewsCount = targetNews.length - publicNews.length;

    if (unpushedAppsCount > 0 || unpushedNewsCount > 0) {
      log(`GitHub Sync: Kept ${unpushedAppsCount} draft app(s) and ${unpushedNewsCount} draft news item(s) in Admin Only (Public Sync = OFF). Pushing ${publicApps.length} live app(s) and ${publicNews.length} live news item(s) to public website.`);
    }

    const finalSettings = ensureDefaultSettings(targetSettings);
    const updatedCode = generateStaticDataFileCode(publicApps, finalSettings, publicNews, targetVideos);

    // Server backup retains ALL apps & news (including Admin-Only drafts) plus AES-encrypted link fields
    const allBackupApps = finalApps.map((app: any) => compileCanonicalApp(app, { stripDownloadLinks: false }));
    const allBackupNews = targetNews.map((item: any) => compileCanonicalNews(item));
    // Public static bundle strips all download URLs completely (Zero-Leak Link Security)
    const cleanPublicStaticApps = publicApps.map((app: any) => compileCanonicalApp(app, { stripDownloadLinks: true }));

    // Fallback: If reviews payload is empty, load from existing communityStaticReviews without artificial limits
    if (!communityReviewsPayload || Object.keys(communityReviewsPayload).length === 0) {
      try {
        const existingReviews = await import('../lib/communityStaticReviews.json');
        const rawMap = (existingReviews.default || existingReviews) as Record<string, any[]>;
        const slicedMap: Record<string, any[]> = {};
        for (const [key, list] of Object.entries(rawMap)) {
          if (Array.isArray(list)) {
            slicedMap[key] = list;
          }
        }
        communityReviewsPayload = slicedMap;
      } catch (_) {}
    }

    const consolidatedStaticPayload = {
      apps: cleanPublicStaticApps,
      settings: sanitizePublicSettings(finalSettings),
      news: publicNews,
      videos: targetVideos,
      reviews: []
    };

    const edgeRouteManifestPayload = buildEdgeRouteManifest({
      apps: publicApps,
      news: publicNews,
      videos: targetVideos,
      settings: finalSettings
    });

    // Compact minified JSON encoding with zero duplicate mock* keys (50%+ smaller payload)
    const staticJsonCode = JSON.stringify(consolidatedStaticPayload);
    const catalogStatsCode = JSON.stringify(communityStatsPayload || { appCounts: {}, totalReviews: 0 });
    const staticReviewsCode = JSON.stringify(communityReviewsPayload);
    const edgeManifestCode = JSON.stringify(edgeRouteManifestPayload);

    // =========================================================================
    // PRE-FLIGHT INTEGRITY & ZERO-LEAK SAFETY GATE (Aborts before any remote push)
    // =========================================================================
    log("GitHub Sync: Running Pre-Flight Integrity & Zero-Leak Safety Verification...");
    if (cleanPublicStaticApps.length === 0) {
      throw new Error(
        "Pre-Flight Safety Abort: Public app catalog is empty (0 apps). Sync blocked to protect the live website from an accidental data wipe."
      );
    }

    try {
      JSON.parse(staticJsonCode);
      JSON.parse(catalogStatsCode);
      JSON.parse(staticReviewsCode);
      JSON.parse(edgeManifestCode);
    } catch (jsonErr: any) {
      throw new Error(`Pre-Flight Safety Abort: Generated JSON payload failed validation (${jsonErr?.message}).`);
    }

    const forbiddenPublicLeakPatterns: Array<{ label: string; regex: RegExp }> = [
      { label: 'raw download/more_information URL field', regex: /"(?:more_information_url|encrypted_link|encrypted_download_url|download_url)"\s*:/i },
      { label: 'private server secret key field', regex: /"(?:turnstile_secret_key|cloudinary_api_secret|gemini_api_key|github_token|admin_password)"\s*:/i },
      { label: 'literal GitHub Personal Access Token', regex: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ }
    ];
    for (const check of forbiddenPublicLeakPatterns) {
      if (check.regex.test(staticJsonCode) || check.regex.test(updatedCode)) {
        throw new Error(
          `Pre-Flight Security Abort: Detected ${check.label} in public static bundle. Push cancelled to protect sensitive data.`
        );
      }
    }
    log(`GitHub Sync: ✅ Pre-Flight Gate passed (${cleanPublicStaticApps.length} public apps, ${publicNews.length} news, ${targetVideos.length} videos, 0 leaks).`);

    try {
      const idToken = await getAdminToken();
      if (idToken) {
        log("GitHub Sync: Synchronizing local static files, edge manifest, and sitemaps...");
        await adminFetch('/api/v1/admin/sync-local', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${idToken}` },
          body: JSON.stringify({
            apps: allBackupApps,
            settings: finalSettings,
            news: allBackupNews,
            videos: targetVideos,
            catalogStats: communityStatsPayload || null,
            staticReviews: communityReviewsPayload || null
          })
        });
      }
    } catch (localSyncErr: any) {
      log(`GitHub Sync Notice: Local files backup note: ${localSyncErr?.message || 'skipped'}`);
    }

    let targetRepo = configToUse.repo || 'Dex';
    if (targetRepo.toLowerCase() === 'masterworld') {
      targetRepo = 'Dex';
      log('GitHub Sync Info: Admin site (masterworld) is 100% live on Firebase and excluded from static sync. Routing release to public repo "Dex".');
    }

    if (!configToUse.owner) throw new Error("Missing GitHub repository owner configuration.");

    try {
      log(`GitHub Sync: Preparing complete compressed release bundle for "${targetRepo}"...`);

      // 1. Pre-build AES Encrypted Vault so all files can be committed together atomically
      let vaultCode = "";
      let sealedLinkCount = 0;
      const expectedLinkedApps = publicApps.filter(
        (a: any) => a && (a.more_information_url || a.encrypted_link || a.has_secure_link)
      ).length;

      try {
        log(`GitHub Sync: Building AES Encrypted Vault...`);
        let vaultCiphertext = "";

        try {
          const idToken = await getAdminToken();
          const vaultRes = await adminFetch('/api/v1/admin/seal-vault', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(idToken ? { 'Authorization': `Bearer ${idToken}` } : {}) },
            body: JSON.stringify({ items: publicApps })
          });

          if (vaultRes.ok) {
            const vaultData = await vaultRes.json();
            if (vaultData.ciphertext) {
              vaultCiphertext = vaultData.ciphertext;
              sealedLinkCount = Number(vaultData.linkCount || vaultData.appCount || 0);
            }
          }
        } catch (_) {}

        // Fallback: If server returned 405 (static host / edge), seal vault directly on client
        if (!vaultCiphertext) {
          const AES_SECRET = getAesSecret();
          const vaultMap: Record<string, string> = {};
          let skippedV2Count = 0;
          publicApps.forEach((item: any) => {
            const id = String(item.id || '').trim();
            const slug = String(item.slug || '').trim();
            const rawUrl = item.more_information_url || item.encrypted_link || item.url || '';
            if (!rawUrl || typeof rawUrl !== 'string') return;
            const trimmed = rawUrl.trim();
            if (trimmed.toLowerCase().includes('mediafire.com') || trimmed.includes('com.rummydex') || trimmed.includes('com.example')) return;
            if (trimmed.startsWith('v2.')) {
              skippedV2Count++;
              return;
            }
            const plainUrl = trimmed.startsWith('U2FsdGVkX1') ? (safeDecrypt(trimmed, AES_SECRET) || safeDecrypt(trimmed) || trimmed) : trimmed;
            if (!plainUrl || (!plainUrl.startsWith('http://') && !plainUrl.startsWith('https://'))) return;
            if (id) vaultMap[id] = plainUrl;
            if (slug) vaultMap[slug] = plainUrl;
          });
          sealedLinkCount = Object.keys(vaultMap).length;
          if (skippedV2Count > 0) {
            log(`GitHub Sync Warning: ${skippedV2Count} v2-encrypted link(s) require backend /api/v1/admin/seal-vault to decrypt.`);
          }
          if (sealedLinkCount > 0) {
            vaultCiphertext = safeEncrypt(JSON.stringify(vaultMap), AES_SECRET);
          }
        }

        if (vaultCiphertext) {
          vaultCode = generateSecureVaultFile(vaultCiphertext);
          log(`GitHub Sync: ✅ AES Encrypted Vault sealed${sealedLinkCount > 0 ? ` (${sealedLinkCount} indexed entries)` : ''}.`);
        }
      } catch (vaultErr: any) {
        log(`GitHub Sync Warning (Vault build): ${vaultErr?.message || 'skipped'}`);
      }

      if (expectedLinkedApps > 0 && !vaultCode) {
        throw new Error(
          `Pre-Flight Vault Abort: ${expectedLinkedApps} public app(s) expect secure clearance links, but AES vault sealing produced 0 links. Sync blocked to prevent breaking download portals.`
        );
      }

      // 2. Assemble ALL primary files via deduplicated Map (core source first, freshly compiled data LAST so fresh data always wins)
      const batchFileMap = new Map<string, string>();

      // Pull latest public core source code (App.tsx, functions/_middleware.js, renderers, etc.) for Dex
      try {
        const idToken = await getAdminToken();
        const coreRes = await adminFetch('/api/github-sync/public-core-files', {
          headers: idToken ? { 'Authorization': `Bearer ${idToken}` } : {}
        });
        if (coreRes.ok) {
          const coreData = await coreRes.json();
          if (coreData?.files) {
            for (const [fPath, fContent] of Object.entries(coreData.files)) {
              if (fContent && typeof fContent === 'string') {
                batchFileMap.set(fPath, fContent);
              }
            }
            log(`GitHub Sync: Added ${Object.keys(coreData.files).length} public core source files to sync bundle.`);
          }
        }
      } catch (coreErr: any) {
        log(`GitHub Sync Note: Core files fetch note: ${coreErr?.message || 'skipped'}`);
      }

      // Layer freshly compiled catalog, community reviews, stats, and edge route manifest LAST (authoritative)
      batchFileMap.set('src/lib/staticData.ts', updatedCode);
      batchFileMap.set('src/lib/communityCatalogStats.json', catalogStatsCode);
      batchFileMap.set('src/lib/communityStaticReviews.json', staticReviewsCode);
      batchFileMap.set('src/lib/staticData.json', staticJsonCode);
      batchFileMap.set('src/lib/edgeRouteManifest.json', edgeManifestCode);
      batchFileMap.set('public-api/staticData.json', staticJsonCode);

      if (vaultCode) {
        batchFileMap.set('src/lib/secureVault.ts', vaultCode);
      }

      // Generate XML sitemaps and authoritative RFC 9309 robots.txt
      try {
        const sitemaps = generateAllSitemaps({
          apps: publicApps,
          settings: finalSettings,
          news: publicNews,
          videos: targetVideos
        });
        for (const [filename, xmlContent] of Object.entries(sitemaps)) {
          batchFileMap.set(`public/${filename}`, xmlContent);
        }

        const robotsContent = generateRobotsTxt('https://www.rummydex.com');
        batchFileMap.set('public/robots.txt', robotsContent);

        const webManifestContent = generateWebManifestJson(finalSettings, 'https://www.rummydex.com');
        batchFileMap.set('public/site.webmanifest', webManifestContent);
      } catch (sitemapErr) {
        log(`GitHub Sync Warning: Could not auto-generate public XML sitemaps: ${(sitemapErr as any)?.message}`);
      }

      const primaryBatchFiles = Array.from(batchFileMap.entries()).map(([filePath, content]) => ({
        path: filePath,
        content
      }));

      // 3. Push ALL unique verified files together in 1 SINGLE ATOMIC COMMIT to Public Website Repo
      const commitSummary = await commitMultiFilesToGitHub({
        owner: configToUse.owner,
        repo: targetRepo,
        token: configToUse.token,
        branch: configToUse.branch || 'main',
        files: primaryBatchFiles,
        message: `Public Release: Complete Catalog, Community Data & Secure Vault Synchronization`,
        onProgress: (m) => log(m)
      });
      log(`GitHub Sync: ✅ Success! All ${primaryBatchFiles.length} unique files committed atomically to public repo "${targetRepo}" (${commitSummary?.uploadedCount ?? primaryBatchFiles.length} uploaded, ${commitSummary?.reusedCount ?? 0} unchanged reused). Admin remains fully isolated on Firebase.`);
    } catch (err: any) {
      throw new Error(`Failed to sync data to public repository (${targetRepo}): ${err.message}`);
    }

    try {
      await updateLocalContainerBackup(finalApps, targetSettings, targetNews, targetVideos);
    } catch (err: any) {}

    return { success: true, targetRepo, timestamp: new Date().toISOString() };
    } finally {
      syncInFlightRef.current = false;
    }
  }, [gitConfig, apps, settings, news, videos, updateLocalContainerBackup]);

  return {
    gitConfig,
    gitConfigLoading,
    saveGitConfig,
    pushAllToGitHub,
    getAdminToken
  };
}
