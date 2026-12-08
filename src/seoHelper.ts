import fs from 'fs';
import path from 'path';
import { getSafeFirebaseConfig } from './seo/firebaseConfig';
import { syncFromFirestore, mergeItemsByTimestamp, mergeSettingsByTimestamp } from './seo/sync';
import { getField, stripHtml, getYoutubeThumbnail, getOgImageUrl, isBotUserAgent, optimizeImageUrl, resolveSiteOgImage, resolveSiteFavicons, isExplicitWidescreenOgUrl, ensureAbsoluteUrl } from './seo/utils';
import { getCleanCanonicalUrl, formatPageTitle } from './lib/seoUtils';
import { resolveAppSlug, SLUG_ALIAS_MAP } from './lib/slugResolver';
import { buildJsonLdSchema } from './seo/schemaBuilder';
import { buildMetaTags } from './seo/metaBuilder';
import { optimizeInitialDataForRoute } from './seo/initialDataOptimizer';
import { getPagePreRender } from './seo/preRenderEngine';
import { getCriticalCss, getCompiledViteCssTag } from './seo/criticalCss';
import { getLocalFallbackReviewsForApp } from './seo/reviewFallback';
import {
  HOME_MAX_APPS,
  resolveCategoryLabel,
  getCategorySeo,
  buildCategoryTitle,
  buildCategoryDescription,
  getCategorySummaryList,
  matchesCategoryFilter,
} from './lib/categorySeo';

export { resolveAppSlug, SLUG_ALIAS_MAP };
export { getField, getSafeFirebaseConfig, syncFromFirestore, getOgImageUrl, getYoutubeThumbnail };

// Dynamically resolve staticData directly from filesystem with caching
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
  const mergedApps = mergeItemsByTimestamp(staticApps, backupApps, false);

  const staticNews = staticJsonData ? (staticJsonData.mockNews || staticJsonData.news || []) : [];
  const backupNews = backupData && Array.isArray(backupData.news) ? backupData.news : [];
  const mergedNews = mergeItemsByTimestamp(staticNews, backupNews, false);

  const staticSettings = staticJsonData ? (staticJsonData.mockSettings || staticJsonData.settings || {}) : {};
  const backupSettings = backupData && backupData.settings ? backupData.settings : {};
  const mergedSettings = mergeSettingsByTimestamp(staticSettings, backupSettings);

  const mergedVideos = (backupData && Array.isArray(backupData.videos) && backupData.videos.length > 0)
    ? backupData.videos
    : (staticJsonData ? (staticJsonData.mockVideos || staticJsonData.videos || []) : []);

  const mergedDevelopers = backupData?.developers || backupData?.settings?.developers || staticJsonData?.developers || staticJsonData?.settings?.developers || [];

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
      developers: mergedDevelopers,
      reviews: backupData?.reviews || staticJsonData?.reviews || []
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

let cachedData: any = null;
let lastFetchTime = 0;
const CACHE_TTL = 300000; // 5 minutes (prevent quota exhaustion)
let isFetchingStoreData = false;
let inFlightStoreFetch: Promise<any> | null = null;

export function clearSeoCache() {
  cachedData = null;
  lastFetchTime = 0;
}

/**
 * Instantly seeds the in-memory store cache from local disk backups (staticData.json / public_backup.json)
 * so cold-start SSR requests respond in milliseconds while live Firestore sync completes in the background.
 */
export function seedSeoCacheFromDisk() {
  if (cachedData) return cachedData;
  try {
    const freshStatic = getStaticData();
    const rawSettings = freshStatic.settings || freshStatic.mockSettings || {};
    const mergedSettings = { ...rawSettings };
    if (!mergedSettings.developers || mergedSettings.developers.length === 0) {
      mergedSettings.developers = freshStatic.developers || [];
    }
    const apps = freshStatic.apps || freshStatic.mockApps || [];
    if (apps.length > 0 || Object.keys(mergedSettings).length > 0) {
      cachedData = {
        apps,
        settings: mergedSettings,
        news: freshStatic.news || freshStatic.mockNews || [],
        videos: freshStatic.videos || freshStatic.mockVideos || [],
        developers: mergedSettings.developers || []
      };
      // Mark as freshly seeded-but-stale (1ms past CACHE_TTL) so first fetchStoreData serves immediately
      // and triggers a single non-blocking background refresh from Firestore.
      lastFetchTime = Date.now() - CACHE_TTL - 1;
    }
  } catch (_) {}
  return cachedData;
}

/**
 * Synchronously primes the in-memory SSR/API store cache with freshly saved canonical data
 * so immediately following Admin -> Public refreshes never hit stale disk or lagging Firestore reads.
 */
export function primeSeoCache(nextData: any) {
  if (!nextData || typeof nextData !== 'object') return;
  const settings = nextData.settings || {};
  cachedData = {
    apps: Array.isArray(nextData.apps) ? nextData.apps : (cachedData?.apps || []),
    settings,
    news: Array.isArray(nextData.news) ? nextData.news : (cachedData?.news || []),
    videos: Array.isArray(nextData.videos) ? nextData.videos : (cachedData?.videos || []),
    developers: nextData.developers || settings.developers || cachedData?.developers || []
  };
  lastFetchTime = Date.now();
}

async function doFetchStoreData() {
  if (inFlightStoreFetch) {
    return inFlightStoreFetch;
  }

  inFlightStoreFetch = (async () => {
    const now = Date.now();
    let liveData: any = null;
    try {
      liveData = await syncFromFirestore();
    } catch (err) {
      console.warn("[seoHelper] syncFromFirestore fallback to static backup:", err);
    }

    const freshStatic = getStaticData();
    const rawStaticSettings = freshStatic.settings || freshStatic.mockSettings || {};
    const rawLiveSettings = liveData?.settings || {};

    const mergedSettings = Object.keys(rawLiveSettings).length > 0
      ? mergeSettingsByTimestamp(rawStaticSettings, rawLiveSettings)
      : { ...rawStaticSettings };

    // Guarantee arrays and custom SEO titles/descriptions are preserved
    if (!mergedSettings.developers || mergedSettings.developers.length === 0) {
      mergedSettings.developers = rawLiveSettings.developers || rawStaticSettings.developers || freshStatic.developers || [];
    }
    if (!mergedSettings.website_faqs || mergedSettings.website_faqs.length === 0) {
      mergedSettings.website_faqs = rawLiveSettings.website_faqs || rawStaticSettings.website_faqs || [];
    }
    if (!mergedSettings.quick_links || mergedSettings.quick_links.length === 0) {
      mergedSettings.quick_links = rawLiveSettings.quick_links || rawStaticSettings.quick_links || [];
    }
    if (!mergedSettings.categories || mergedSettings.categories.length === 0) {
      mergedSettings.categories = rawLiveSettings.categories || rawStaticSettings.categories || [];
    }
    if (!mergedSettings.category_seo || Object.keys(mergedSettings.category_seo).length === 0) {
      mergedSettings.category_seo = rawLiveSettings.category_seo || rawStaticSettings.category_seo || {};
    }
    if (!mergedSettings.banners || mergedSettings.banners.length === 0) {
      mergedSettings.banners = rawLiveSettings.banners || rawStaticSettings.banners || [];
    }

    const hasFullLiveApps = Boolean(
      liveData?.apps &&
      Array.isArray(liveData.apps) &&
      liveData.apps.length >= Math.max(50, Math.floor((freshStatic.apps?.length || 70) * 0.85))
    );

    const data = {
      apps: mergeItemsByTimestamp(
        freshStatic.apps || freshStatic.mockApps || [],
        liveData?.apps || [],
        hasFullLiveApps
      ),
      settings: mergedSettings,
      news: (liveData?.news && Array.isArray(liveData.news) && liveData.news.length > 0)
        ? mergeItemsByTimestamp(freshStatic.news || freshStatic.mockNews || [], liveData.news, true)
        : (freshStatic.news || freshStatic.mockNews || []),
      videos: (liveData?.videos && Array.isArray(liveData.videos) && liveData.videos.length > 0) ? liveData.videos : (freshStatic.videos || freshStatic.mockVideos || []),
      developers: mergedSettings.developers || []
    };
    
    cachedData = data;
    lastFetchTime = now;
    return data;
  })().finally(() => {
    inFlightStoreFetch = null;
  });

  return inFlightStoreFetch;
}

export async function fetchStoreData() {
  const now = Date.now();
  const isStale = (now - lastFetchTime) > CACHE_TTL;
  const isSuperStale = (now - lastFetchTime) > (CACHE_TTL * 15);

  if (cachedData && !isSuperStale) {
    if (isStale && !isFetchingStoreData) {
      isFetchingStoreData = true;
      doFetchStoreData()
        .then(() => { isFetchingStoreData = false; })
        .catch(e => {
          isFetchingStoreData = false;
          console.warn("Background store fetch failed safely:", e);
        });
    }
    return cachedData;
  }

  return await doFetchStoreData();
}

function cleanSeoDescription(desc: string): string {
  if (!desc) return '';
  const trimmed = desc.trim();
  if (trimmed.startsWith('<') || trimmed.includes('<meta ')) {
    const metaMatch = trimmed.match(/<meta\s+name=["']description["']\s+content=["'](.*?)["']/i);
    if (metaMatch && metaMatch[1]) return metaMatch[1].trim();
    const ogMatch = trimmed.match(/<meta\s+property=["']og:description["']\s+content=["'](.*?)["']/i);
    if (ogMatch && ogMatch[1]) return ogMatch[1].trim();
    return stripHtml(trimmed);
  }
  return trimmed;
}

export interface SeoInjectionResult {
  html: string;
  isNotFound: boolean;
  canonicalUrl?: string;
  pageType?: string;
  title?: string;
  description?: string;
}

export function cleanRootContainer(html: string): string {
  if (!html || typeof html !== 'string') return '';
  if (html.includes('<div id="root"></div>')) return html;

  const rootOpenTag = '<div id="root">';
  const rootIdx = html.indexOf(rootOpenTag);
  if (rootIdx === -1) return html;

  const afterRoot = html.substring(rootIdx + rootOpenTag.length);
  const bodyCloseIdx = afterRoot.lastIndexOf('</body>');

  if (bodyCloseIdx !== -1) {
    const contentBeforeBody = afterRoot.substring(0, bodyCloseIdx);
    const bodyCloseRest = afterRoot.substring(bodyCloseIdx);

    const scriptIdx = contentBeforeBody.search(/<script\b/i);
    if (scriptIdx !== -1) {
      const scripts = contentBeforeBody.substring(scriptIdx);
      return html.substring(0, rootIdx) + '<div id="root"></div>\n    ' + scripts + bodyCloseRest;
    }
    return html.substring(0, rootIdx) + '<div id="root"></div>\n  ' + bodyCloseRest;
  }

  return html.replace(/<div id="root">[\s\S]*?<\/div>(\s*(?:<script\b|<\/body>))/i, '<div id="root"></div>$1');
}

export async function injectSeoTags(template: string, urlPath: string, hostUrl?: string, userAgent: string = ''): Promise<SeoInjectionResult> {
  let data = await fetchStoreData();
  if (!data || !data.settings) return { html: template, isNotFound: false };

  let apps = (data.apps || []).filter((a: any) => a && a.sync_to_public !== false);
  let settings = data.settings || {};
  let news = (data.news || []).filter((n: any) => n && n.sync_to_public !== false);
  let videos = data.videos || [];
  const siteTitle = getField(settings, 'site_title') || 'RummyDex';
  let title = getField(settings, 'seo_title') || getField(settings, 'meta_title') || siteTitle;
  let description = getField(settings, 'seo_description') || getField(settings, 'meta_description', '');
  let keywords = getField(settings, 'seo_keywords', '');

  const initialOrigin = 'https://www.rummydex.com';
  const siteOgInfo = resolveSiteOgImage(settings, initialOrigin);
  const siteFavicons = resolveSiteFavicons(settings, initialOrigin);
  const faviconIco = siteFavicons.faviconIco;
  const favicon32 = siteFavicons.favicon32;
  const favicon16 = siteFavicons.favicon16;
  const favicon48 = siteFavicons.favicon48;
  const favicon180 = siteFavicons.favicon180;
  const favicon192 = siteFavicons.favicon192;
  const logoUrl = siteOgInfo.logoUrl;

  const cleanPath = urlPath.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  const cleanPathLower = cleanPath.toLowerCase();

  let isNotFound = false;
  let customCanonicalUrl: string | undefined = undefined;
  let pageType: 'home' | 'app' | 'news' | 'video' | 'static' | 'collection' | 'gateway' | '404' = 'static';
  let targetApp: any = null;
  let targetNews: any = null;
  let targetVideo: any = null;
  let collectionItems: Array<{ name: string; url: string; image?: string; description?: string }> | undefined = undefined;
  let breadcrumbItems: Array<{ name: string; url: string }> | undefined = undefined;

  if (cleanPathLower === '/' || cleanPathLower === '') {
    pageType = 'home';
    title = getField(settings, 'seo_title') || getField(settings, 'meta_title') || siteTitle;
    description = getField(settings, 'seo_description') || getField(settings, 'meta_description', '');
    const sortedHomeApps = [...apps].sort((a: any, b: any) => {
      const sa = parseInt(getField(a, 'serial_number', '999999'), 10);
      const sb = parseInt(getField(b, 'serial_number', '999999'), 10);
      return (!isNaN(sa) && sa > 0 ? sa : 999999) - (!isNaN(sb) && sb > 0 ? sb : 999999);
    }).slice(0, HOME_MAX_APPS);
    const newAppsOnHome = sortedHomeApps.filter((a: any) => a.is_new === true || (a.is_new && a.is_new.booleanValue === true));
    const topLcpApp = newAppsOnHome[0] || sortedHomeApps[0];
    if (topLcpApp) {
      const topIconUrl = getField(topLcpApp, 'icon_url');
      collectionItems = [{
        name: getField(topLcpApp, 'name'),
        url: `https://www.rummydex.com/app/${getField(topLcpApp, 'slug')}`,
        image: topIconUrl,
        ...(topIconUrl ? { icon_url: topIconUrl } : {})
      } as any];
    }
  } else if (cleanPathLower === '/new-apps') {
    pageType = 'collection';
    title = getField(settings, 'new_apps_meta_title') || `New Apps & Latest Releases`;
    description = getField(settings, 'new_apps_meta_description') || `Explore the newest released Rummy, Teen Patti, and card game apps with verified ratings.`;
    customCanonicalUrl = `https://www.rummydex.com/new-apps`;
    const newAppsList = apps.filter((a: any) => a.is_new === true || (a.is_new && a.is_new.booleanValue === true) || a.is_hot === true).slice(0, 20);
    collectionItems = (newAppsList.length > 0 ? newAppsList : apps.slice(0, 20)).map((a: any) => ({
      name: getField(a, 'name'),
      url: `https://www.rummydex.com/app/${getField(a, 'slug')}`,
      image: getField(a, 'icon_url'),
      description: cleanSeoDescription(getField(a, 'seo_description') || getField(a, 'meta_description') || stripHtml(getField(a, 'description_html')).substring(0, 120))
    }));
    breadcrumbItems = [
      { name: 'Home', url: 'https://www.rummydex.com' },
      { name: 'New Apps', url: 'https://www.rummydex.com/new-apps' }
    ];
  } else if (cleanPathLower === '/categories') {
    pageType = 'collection';
    title = getField(settings, 'categories_meta_title') || `App Categories & Genres`;
    description = getField(settings, 'categories_meta_description') || `Browse all gaming and entertainment application categories.`;
    customCanonicalUrl = `https://www.rummydex.com/categories`;
    const normalizedCatApps = apps.map((a: any) => ({ category: getField(a, 'category', '') }));
    const catSummaryList = getCategorySummaryList(normalizedCatApps, settings?.categories);
    collectionItems = (catSummaryList.length > 0 ? catSummaryList : [
      { slug: 'card-apps', name: 'Card Apps', count: 0 },
      { slug: 'yono-apps', name: 'Yono Apps', count: 0 },
      { slug: 'entertainment', name: 'Entertainment', count: 0 }
    ]).map((cat) => {
      const catSeo = getCategorySeo(settings, cat.slug) || getCategorySeo(settings, cat.name);
      return {
        name: cat.name,
        url: `https://www.rummydex.com/category/${cat.slug}`,
        description: catSeo?.meta_description || `Browse ${cat.name} applications and reviews`
      };
    });
    breadcrumbItems = [
      { name: 'Home', url: 'https://www.rummydex.com' },
      { name: 'Categories', url: 'https://www.rummydex.com/categories' }
    ];
  } else if (cleanPathLower.startsWith('/category/') || cleanPathLower.startsWith('/categories/')) {
    const rawCatSlug = cleanPathLower.replace(/^\/(category|categories)\/?/, '').replace(/^\/|\/$/g, '');
    const catName = rawCatSlug
      ? resolveCategoryLabel(rawCatSlug, settings.categories, apps)
      : 'All Categories';
    const catSeo = rawCatSlug ? getCategorySeo(settings, rawCatSlug) || getCategorySeo(settings, catName) : null;
    pageType = 'collection';
    title = buildCategoryTitle(catName, catSeo);
    description = buildCategoryDescription(catName, catSeo);
    if (catSeo?.seo_keywords) {
      keywords = catSeo.seo_keywords;
    }
    customCanonicalUrl = `https://www.rummydex.com/category/${rawCatSlug || 'all'}`;
    const categoryApps = apps
      .filter((a: any) => matchesCategoryFilter(getField(a, 'category', ''), rawCatSlug))
      .sort((a: any, b: any) => {
        const sa = parseInt(getField(a, 'serial_number', '999999'), 10);
        const sb = parseInt(getField(b, 'serial_number', '999999'), 10);
        return (!isNaN(sa) && sa > 0 ? sa : 999999) - (!isNaN(sb) && sb > 0 ? sb : 999999);
      })
      .slice(0, 20);
    collectionItems = (categoryApps.length > 0 ? categoryApps : apps.slice(0, 20)).map((a: any) => ({
      name: getField(a, 'name'),
      url: `https://www.rummydex.com/app/${getField(a, 'slug')}`,
      image: getField(a, 'icon_url'),
      description: cleanSeoDescription(getField(a, 'seo_description') || getField(a, 'meta_description') || stripHtml(getField(a, 'description_html')).substring(0, 120))
    }));
    breadcrumbItems = [
      { name: 'Home', url: 'https://www.rummydex.com' },
      { name: 'Categories', url: 'https://www.rummydex.com/categories' },
      { name: catName, url: `https://www.rummydex.com/category/${rawCatSlug || 'all'}` }
    ];
  } else if (cleanPathLower.startsWith('/admin') || cleanPathLower.startsWith('/masterworld')) {
    title = `Admin Panel`;
    description = `Admin Control Dashboard`;
    pageType = 'static';
  } else if (cleanPathLower.startsWith('/s/')) {
    const slug = cleanPath.split('/s/')[1];
    const app = apps.find((a: any) => getField(a, 'slug').toLowerCase() === slug);
    if (app) {
      title = `Download ${getField(app, 'name')}`;
      description = `Secure download link for ${getField(app, 'name')}.`;
      customCanonicalUrl = getField(app, 'canonical_url');
      pageType = 'app';
      targetApp = app;
    } else {
      isNotFound = true;
      pageType = '404';
    }
  } else if (cleanPathLower === '/news') {
    title = getField(settings, 'news_meta_title') || `News & Updates`;
    description = getField(settings, 'news_meta_description') || `The latest gaming news, reports, and transparency updates.`;
    customCanonicalUrl = `https://www.rummydex.com/news`;
    pageType = 'collection';
    const sortedNews = [...news].sort((a: any, b: any) => {
      if (a.is_pinned && !b.is_pinned) return -1;
      if (!a.is_pinned && b.is_pinned) return 1;
      const dateA = new Date(getField(a, 'date') || getField(a, 'published_at') || getField(a, 'created_at') || 0).getTime();
      const dateB = new Date(getField(b, 'date') || getField(b, 'published_at') || getField(b, 'created_at') || 0).getTime();
      return dateB - dateA;
    });
    collectionItems = sortedNews.slice(0, 30).map((n: any) => {
      const nSlug = getField(n, 'slug') || getField(n, 'id');
      const rawImg = getField(n, 'og_image_url') || getField(n, 'image_url') || getField(n, 'logo_url') || getField(n, 'image');
      return {
        name: getField(n, 'title'),
        url: `https://www.rummydex.com/news/${nSlug}`,
        image: rawImg ? optimizeImageUrl(rawImg, 600) : undefined,
        description: cleanSeoDescription(getField(n, 'seo_description') || getField(n, 'meta_description') || getField(n, 'description') || stripHtml(getField(n, 'content') || getField(n, 'description_html')).substring(0, 120))
      };
    });
    breadcrumbItems = [
      { name: 'Home', url: 'https://www.rummydex.com' },
      { name: 'News', url: 'https://www.rummydex.com/news' }
    ];
  } else if (cleanPathLower === '/videos') {
    title = getField(settings, 'videos_meta_title') || `Video Reviews`;
    description = getField(settings, 'videos_meta_description') || `Watch deep-dive reviews and gameplay analysis.`;
    customCanonicalUrl = `https://www.rummydex.com/videos`;
    pageType = 'collection';
    collectionItems = videos.slice(0, 30).map((v: any) => {
      const vSlug = getField(v, 'slug') || getField(v, 'id');
      const ytUrl = getField(v, 'youtube_url') || getField(v, 'video_url') || getField(v, 'url');
      const thumb = getYoutubeThumbnail(ytUrl);
      return {
        name: getField(v, 'title'),
        url: `https://www.rummydex.com/videos/${vSlug}`,
        image: thumb || undefined,
        description: cleanSeoDescription(getField(v, 'seo_description') || getField(v, 'meta_description') || getField(v, 'description', '').substring(0, 140))
      };
    });
    breadcrumbItems = [
      { name: 'Home', url: 'https://www.rummydex.com' },
      { name: 'Videos', url: 'https://www.rummydex.com/videos' }
    ];
  } else if (cleanPathLower.startsWith('/news/')) {
    const rawNewsSlug = cleanPath.split('/news/')[1] || '';
    const cleanNewsSlug = decodeURIComponent(rawNewsSlug).toLowerCase().trim().replace(/\/+$/, '').split(/[?#]/)[0];

    let newsItem = news.find((n: any) => {
      const nSlug = (getField(n, 'slug') || '').toLowerCase().trim();
      const nId = (getField(n, 'id') || '').toLowerCase().trim();
      return (nSlug && nSlug === cleanNewsSlug) || (nId && nId === cleanNewsSlug);
    });

    if (!newsItem && cleanNewsSlug) {
      data = await doFetchStoreData();
      news = (data.news || []).filter((n: any) => n && n.sync_to_public !== false);
      newsItem = news.find((n: any) => {
        const nSlug = (getField(n, 'slug') || '').toLowerCase().trim();
        const nId = (getField(n, 'id') || '').toLowerCase().trim();
        return (nSlug && nSlug === cleanNewsSlug) || (nId && nId === cleanNewsSlug);
      });
    }

    if (newsItem) {
      title = getField(newsItem, 'seo_title') || getField(newsItem, 'meta_title') || getField(newsItem, 'title');
      description = cleanSeoDescription(
        getField(newsItem, 'seo_description') || 
        getField(newsItem, 'meta_description') || 
        getField(newsItem, 'description') || 
        stripHtml(getField(newsItem, 'content') || getField(newsItem, 'description_html')).substring(0, 160)
      );
      customCanonicalUrl = `https://www.rummydex.com/news/${getField(newsItem, 'slug') || getField(newsItem, 'id')}`;
      pageType = 'news';
      targetNews = newsItem;
    } else {
      isNotFound = true;
      pageType = '404';
      title = `News Article Not Found`;
      description = `The requested publication could not be located.`;
    }
  } else if (cleanPathLower.startsWith('/videos/') || cleanPathLower.startsWith('/video/')) {
    const rawVideoSlug = cleanPath.replace(/^\/videos?\//i, '') || '';
    const cleanVideoSlug = decodeURIComponent(rawVideoSlug).toLowerCase().trim().replace(/\/+$/, '').split(/[?#]/)[0];

    let videoItem = videos.find((v: any) => {
      const vSlug = (getField(v, 'slug') || '').toLowerCase().trim();
      const vId = (getField(v, 'id') || '').toLowerCase().trim();
      return (vSlug && vSlug === cleanVideoSlug) || (vId && vId === cleanVideoSlug);
    });

    if (!videoItem && cleanVideoSlug) {
      data = await doFetchStoreData();
      videos = data.videos || [];
      videoItem = videos.find((v: any) => {
        const vSlug = (getField(v, 'slug') || '').toLowerCase().trim();
        const vId = (getField(v, 'id') || '').toLowerCase().trim();
        return (vSlug && vSlug === cleanVideoSlug) || (vId && vId === cleanVideoSlug);
      });
    }

    if (videoItem) {
      title = getField(videoItem, 'seo_title') || getField(videoItem, 'meta_title') || getField(videoItem, 'title');
      description = cleanSeoDescription(
        getField(videoItem, 'seo_description') ||
        getField(videoItem, 'meta_description') ||
        getField(videoItem, 'description', '').substring(0, 160)
      );
      customCanonicalUrl = `https://www.rummydex.com/videos/${getField(videoItem, 'slug') || getField(videoItem, 'id')}`;
      pageType = 'video';
      targetVideo = videoItem;
    } else {
      isNotFound = true;
      pageType = '404';
      title = `Video Not Found`;
      description = `The requested video walkthrough could not be located.`;
    }
  } else if (['/about', '/contact', '/privacy', '/report-removal', '/terms', '/notice', '/ethics', '/disclaimer', '/responsibility', '/developers', '/developer', '/faq', '/faqs', '/safety', '/safety-status'].includes(cleanPathLower)) {
    pageType = 'static';
    if (cleanPathLower === '/about') {
      title = getField(settings, 'about_meta_title') || `About Us`;
      description = getField(settings, 'about_meta_description') || `Learn more about our platform, mission, and dedicated team.`;
    } else if (cleanPathLower === '/contact') {
      title = getField(settings, 'contact_meta_title') || `Contact Support`;
      description = getField(settings, 'contact_meta_description') || `Get in touch with customer support for any queries or assistance.`;
    } else if (cleanPathLower === '/privacy') {
      title = getField(settings, 'privacy_meta_title') || `Privacy Policy`;
      description = getField(settings, 'privacy_meta_description') || `Read our Privacy Policy to understand how we protect your data.`;
    } else if (cleanPathLower === '/report-removal') {
      title = getField(settings, 'report_removal_meta_title') || `Report & Removal`;
      description = getField(settings, 'report_removal_meta_description') || `Report content or request removal of specific applications.`;
    } else if (cleanPathLower === '/terms') {
      title = getField(settings, 'terms_meta_title') || `Terms of Service`;
      description = getField(settings, 'terms_meta_description') || `Review the Terms of Service and platform usage guidelines.`;
    } else if (cleanPathLower === '/notice') {
      title = getField(settings, 'notice_meta_title') || getField(settings, 'important_notice_heading') || `Legal Notice`;
      description = getField(settings, 'notice_meta_description') || `Important legal notices and compliance information.`;
    } else if (cleanPathLower === '/ethics') {
      title = getField(settings, 'ethics_meta_title') || getField(settings, 'ethics_heading') || `Ethics & Safety`;
      description = getField(settings, 'ethics_meta_description') || `Our commitment to ethics, safety, and transparent application reviews.`;
    } else if (cleanPathLower === '/disclaimer') {
      title = getField(settings, 'disclaimer_meta_title') || getField(settings, 'disclaimer_heading') || `Disclaimer`;
      description = getField(settings, 'disclaimer_meta_description') || `Read the official disclaimer regarding platform content and applications.`;
    } else if (cleanPathLower === '/responsibility') {
      title = getField(settings, 'responsibility_meta_title') || `Responsible Gaming`;
      description = getField(settings, 'responsibility_meta_description') || `Information and resources for responsible gaming and application usage.`;
    } else if (cleanPathLower === '/developers' || cleanPathLower === '/developer') {
      title = getField(settings, 'developers_meta_title') || `Developer Profiles`;
      description = getField(settings, 'developers_meta_description') || `Browse profiles of verified application developers and publishers.`;
      customCanonicalUrl = `https://www.rummydex.com/developers`;
    } else if (cleanPathLower === '/faq' || cleanPathLower === '/faqs') {
      title = getField(settings, 'faq_meta_title') || `Frequently Asked Questions`;
      description = getField(settings, 'faq_meta_description') || `Answers to common questions about application verification, ratings, and downloads.`;
      customCanonicalUrl = `https://www.rummydex.com/faq`;
    } else if (cleanPathLower === '/safety' || cleanPathLower === '/safety-status') {
      title = getField(settings, 'safety_meta_title') || `Platform Safety & Integrity Status`;
      description = getField(settings, 'safety_meta_description') || `Live verification, integrity hash checks, and safety ratings for catalog applications.`;
    }
  } else if (cleanPathLower.startsWith('/info/') || cleanPathLower.startsWith('/moreinfo/') || cleanPathLower.startsWith('/moredetail/') || cleanPathLower.startsWith('/gateway/') || cleanPathLower.startsWith('/download/')) {
    const parts = cleanPathLower.split('/');
    const slug = parts[parts.length - 1];
    const app = resolveAppSlug(slug, apps);
    if (app) {
      title = `Verification Portal: ${getField(app, 'name')}`;
      description = `Secure application verification portal.`;
      customCanonicalUrl = `https://www.rummydex.com/app/${getField(app, 'slug')}`;
      pageType = 'gateway';
      targetApp = app;
    } else {
      isNotFound = true;
      pageType = '404';
    }
  } else if (cleanPathLower.startsWith('/app/')) {
    const appSlug = cleanPathLower.replace(/^\/app\//, '/').replace(/^\/|\/$/g, '');
    let app = resolveAppSlug(appSlug, apps);
    if (!app && appSlug) {
      data = await doFetchStoreData();
      apps = (data.apps || []).filter((a: any) => a && a.sync_to_public !== false);
      app = resolveAppSlug(appSlug, apps);
    }
    if (app) {
      title = getField(app, 'seo_title') || getField(app, 'meta_title') || getField(app, 'name');
      description = cleanSeoDescription(getField(app, 'seo_description') || getField(app, 'meta_description') || stripHtml(getField(app, 'description_html')).substring(0, 160));
      customCanonicalUrl = `https://www.rummydex.com/app/${getField(app, 'slug')}`;
      pageType = 'app';
      targetApp = app;
    } else {
      isNotFound = true;
      pageType = '404';
      title = `404 - Page Not Found`;
      description = `The requested page could not be found on ${siteTitle}.`;
    }
  } else {
    const appSlug = cleanPathLower.replace(/^\/|\/$/g, '');
    const app = resolveAppSlug(appSlug, apps) || apps.find((a: any) => getField(a, 'slug')?.toLowerCase() === appSlug);
    const newsItem = news.find((n: any) => getField(n, 'slug')?.toLowerCase() === appSlug);
    const videoItem = videos.find((v: any) => (getField(v, 'slug') || '').toLowerCase() === appSlug || (getField(v, 'id') || '').toLowerCase() === appSlug);

    if (app) {
      title = getField(app, 'seo_title') || getField(app, 'meta_title') || getField(app, 'name');
      description = cleanSeoDescription(getField(app, 'seo_description') || getField(app, 'meta_description') || stripHtml(getField(app, 'description_html')).substring(0, 160));
      customCanonicalUrl = `https://www.rummydex.com/app/${getField(app, 'slug')}`;
      pageType = 'app';
      targetApp = app;
    } else if (newsItem) {
      title = getField(newsItem, 'seo_title') || getField(newsItem, 'meta_title') || getField(newsItem, 'title');
      description = cleanSeoDescription(
        getField(newsItem, 'seo_description') ||
        getField(newsItem, 'meta_description') ||
        getField(newsItem, 'description') ||
        stripHtml(getField(newsItem, 'content') || getField(newsItem, 'description_html')).substring(0, 160)
      );
      customCanonicalUrl = `https://www.rummydex.com/news/${getField(newsItem, 'slug') || getField(newsItem, 'id')}`;
      pageType = 'news';
      targetNews = newsItem;
    } else if (videoItem) {
      title = getField(videoItem, 'seo_title') || getField(videoItem, 'meta_title') || getField(videoItem, 'title');
      description = cleanSeoDescription(
        getField(videoItem, 'seo_description') ||
        getField(videoItem, 'meta_description') ||
        getField(videoItem, 'description', '').substring(0, 160)
      );
      customCanonicalUrl = `https://www.rummydex.com/videos/${getField(videoItem, 'slug') || getField(videoItem, 'id')}`;
      pageType = 'video';
      targetVideo = videoItem;
    } else {
      isNotFound = true;
      pageType = '404';
      title = `404 - Page Not Found`;
      description = `The requested page could not be found on ${siteTitle}.`;
    }
  }

  if (isNotFound) {
    title = `404 - Page Not Found`;
    description = `The requested page ${cleanPath} could not be found.`;
  }

  title = formatPageTitle(title, '');

  let canonicalPath = urlPath;
  if (pageType === 'app' && targetApp) {
    const appSlug = getField(targetApp, 'slug');
    if (appSlug) {
      canonicalPath = `/app/${appSlug.replace(/^\/+|\/+$/g, '')}`;
    }
  } else if (pageType === 'news' && targetNews) {
    const nSlug = getField(targetNews, 'slug') || getField(targetNews, 'id');
    if (nSlug) {
      canonicalPath = `/news/${nSlug.replace(/^\/+|\/+$/g, '')}`;
    }
  } else if (pageType === 'video' && targetVideo) {
    const vSlug = getField(targetVideo, 'slug') || getField(targetVideo, 'id');
    if (vSlug) {
      canonicalPath = `/videos/${vSlug.replace(/^\/+|\/+$/g, '')}`;
    }
  }

  let canonicalUrl = '';
  if (pageType === 'gateway' || isNotFound) {
    canonicalUrl = '';
  } else if (pageType === 'app' && targetApp && getField(targetApp, 'slug')) {
    const rawAppCanonical = getField(targetApp, 'canonical_url');
    const expectedAppSlug = String(getField(targetApp, 'slug')).trim().toLowerCase();
    if (rawAppCanonical && typeof rawAppCanonical === 'string' && rawAppCanonical.toLowerCase().includes(`/app/${expectedAppSlug}`)) {
      canonicalUrl = getCleanCanonicalUrl(rawAppCanonical, `/app/${expectedAppSlug}`);
    } else {
      canonicalUrl = `https://www.rummydex.com/app/${expectedAppSlug}`;
    }
  } else if (pageType === 'news' && targetNews) {
    const nSlug = getField(targetNews, 'slug') || getField(targetNews, 'id');
    canonicalUrl = `https://www.rummydex.com/news/${nSlug}`;
  } else if (pageType === 'video' && targetVideo) {
    const vSlug = getField(targetVideo, 'slug') || getField(targetVideo, 'id');
    canonicalUrl = `https://www.rummydex.com/videos/${vSlug}`;
  } else {
    canonicalUrl = getCleanCanonicalUrl(customCanonicalUrl, canonicalPath);
  }

  let domain = 'https://www.rummydex.com';
  try {
    domain = canonicalUrl ? new URL(canonicalUrl).origin : 'https://www.rummydex.com';
  } catch (e) {}

  const resolvedSiteOg = domain === initialOrigin ? siteOgInfo : resolveSiteOgImage(settings, domain);
  const resolvedLogoUrl = resolvedSiteOg.logoUrl || `${domain}/logo.png`;

  let pageOgImage = resolvedSiteOg.url;
  let pageOgWidth = resolvedSiteOg.width;
  let pageOgHeight = resolvedSiteOg.height;

  const rawAppOg = targetApp ? ensureAbsoluteUrl(getField(targetApp, 'og_image_url').trim(), domain) : '';
  const rawAppIcon = targetApp ? ensureAbsoluteUrl((getField(targetApp, 'icon_url') || getField(targetApp, 'logo_url')).trim(), domain) : '';
  const hasCustomAppWidescreenOg = Boolean(targetApp && isExplicitWidescreenOgUrl(rawAppOg));

  if (targetApp) {
    const rawTargetImg = rawAppOg || rawAppIcon || '';
    if (rawTargetImg && !hasCustomAppWidescreenOg) {
      pageOgImage = optimizeImageUrl(rawTargetImg, 512) || rawTargetImg;
      pageOgWidth = 512;
      pageOgHeight = 512;
    } else if (rawTargetImg) {
      pageOgImage = getOgImageUrl(rawTargetImg, domain, false);
      pageOgWidth = 1200;
      pageOgHeight = 630;
    }
  } else if (targetNews) {
    const rawNewsImg = ensureAbsoluteUrl((
      getField(targetNews, 'og_image_url') ||
      getField(targetNews, 'image_url') ||
      getField(targetNews, 'logo_url') ||
      getField(targetNews, 'image')
    ).trim(), domain);
    if (rawNewsImg) {
      pageOgImage = getOgImageUrl(rawNewsImg, domain, true);
      pageOgWidth = 1200;
      pageOgHeight = 630;
    }
  } else if (targetVideo) {
    const rawVideoOg = ensureAbsoluteUrl(getField(targetVideo, 'og_image_url').trim() || getField(targetVideo, 'thumbnail_url').trim(), domain);
    const ytThumb = getYoutubeThumbnail(getField(targetVideo, 'youtube_url') || getField(targetVideo, 'video_url') || getField(targetVideo, 'url'));
    const chosenVideoImg = rawVideoOg || ytThumb;
    if (chosenVideoImg) {
      pageOgImage = chosenVideoImg.includes('img.youtube.com') ? chosenVideoImg : getOgImageUrl(chosenVideoImg, domain, false);
      pageOgWidth = 1200;
      pageOgHeight = 630;
    }
  }

  if (!pageOgImage) {
    pageOgImage = resolvedLogoUrl;
    pageOgWidth = 512;
    pageOgHeight = 512;
  }

  // Generate full pre-rendered semantic HTML directly from database for all public catalog & detail pages
  const isAdminPath = cleanPathLower.startsWith('/admin') || cleanPathLower.startsWith('/masterworld') || cleanPathLower === '/login' || cleanPathLower.startsWith('/login/');
  const isNoIndexRoute =
    isAdminPath ||
    cleanPathLower === '/safety' ||
    cleanPathLower === '/safety-status' ||
    cleanPathLower.startsWith('/s/') ||
    cleanPathLower.startsWith('/dl/') ||
    cleanPathLower.startsWith('/out/');
  const preRenderedBody = (!isAdminPath && pageType !== 'gateway') ? await getPagePreRender(urlPath, data) : '';

  // Generate Schema.org JSON-LD structured data
  const jsonLdSchema = (pageType === 'gateway' || isNoIndexRoute) ? '' : await buildJsonLdSchema({
    pageType,
    title,
    description,
    url: canonicalUrl,
    logoUrl: resolvedLogoUrl,
    primaryImageUrl: pageOgImage,
    primaryImageWidth: pageOgWidth,
    primaryImageHeight: pageOgHeight,
    siteTitle,
    app: targetApp,
    newsItem: targetNews,
    videoItem: targetVideo,
    settings,
    collectionItems,
    breadcrumbItems
  });

  const seoTags = buildMetaTags({
    title,
    description,
    keywords,
    canonicalUrl,
    pageOgImage,
    ogImageWidth: pageOgWidth,
    ogImageHeight: pageOgHeight,
    siteTitle,
    targetApp,
    targetNews,
    collectionItems,
    settings,
    faviconIco,
    favicon32,
    favicon16,
    favicon48,
    favicon180,
    favicon192,
    jsonLdSchema,
    isNotFound,
    isNoIndex: isNoIndexRoute,
    getField,
    pageType
  });

  const seoReviewsFeed = targetApp ? getLocalFallbackReviewsForApp(getField(targetApp, 'id'), getField(targetApp, 'slug')) : null;
  const initialDataPayload = optimizeInitialDataForRoute(data, cleanPathLower, targetApp, targetNews, targetVideo, seoReviewsFeed);
  const initialDataJson = JSON.stringify(initialDataPayload || {}).replace(/</g, '\\u003c');
  const ssrPathJson = pageType === 'gateway' ? JSON.stringify('') : JSON.stringify(cleanPathLower);
  
  const initialDataScript = `<script>window.__SSR_PATH__ = ${ssrPathJson};window.__INITIAL_DATA__ = ${initialDataJson};</script>`;

  let finalHtml = template
    .replace(/<meta\s+[^>]*charset=["'][^"']*["'][^>]*\/?>/gi, '')
    .replace(/<title[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\s+[^>]*name=["']description["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*content=["'][^"']*["']\s+name=["']description["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*property=["']description["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*name=["'](?:robots|googlebot|bingbot|slurp|baiduspider|yandex|duckduckbot|gptbot|claudebot|perplexitybot)["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*name=["']keywords["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*name=["']application-name["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*name=["']color-scheme["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*name=["']theme-color["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*name=["']thumbnail["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*itemprop=["'](?:image|thumbnailUrl)["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*property=["'](?:og|article):[^"']+["'][^>]*\/?>/gi, '')
    .replace(/<meta\s+[^>]*name=["']twitter:[^"']+["'][^>]*\/?>/gi, '')
    .replace(/<link\s+[^>]*rel=["']canonical["'][^>]*\/?>/gi, '')
    .replace(/<link\s+[^>]*rel=["']manifest["'][^>]*\/?>/gi, '')
    .replace(/<link\s+[^>]*rel=["']alternate["'][^>]*\/?>/gi, '')
    .replace(/<link\s+[^>]*rel=["']image_src["'][^>]*\/?>/gi, '')
    .replace(/<link\s+[^>]*rel=["'](?:shortcut\s+)?icon["'][^>]*\/?>/gi, '')
    .replace(/<link\s+[^>]*rel=["']apple-touch-icon[^"']*["'][^>]*\/?>/gi, '')
    .replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script>window\.(?:__SSR_PATH__|__INITIAL_DATA__)[\s\S]*?<\/script>/gi, '')
    .replace(/<style\s+id=["']server-critical-css["']>[\s\S]*?<\/style>/gi, '')
    .replace(/<head(\s[^>]*)?>/i, '<head$1>\n    <meta charset="utf-8" />');

  const isViteDev = /\/@vite\/client|\/src\/index\.css/.test(finalHtml);
  const criticalCss = getCriticalCss();
  const hasInlineViteCss = finalHtml.includes('id="vite-inline-css"');
  const viteInlineCss = (!isViteDev && !hasInlineViteCss) ? getCompiledViteCssTag() : '';
  const headAdditions = `${criticalCss ? criticalCss + '\n' : ''}${seoTags}${viteInlineCss ? '\n' + viteInlineCss : ''}`;

  if (finalHtml.includes('<!--__SEO_HEAD__-->')) {
    finalHtml = finalHtml.replace('<!--__SEO_HEAD__-->', () => headAdditions);
  } else if (/<style\s+id=["']vite-inline-css["']>/i.test(finalHtml)) {
    finalHtml = finalHtml.replace(/(<style\s+id=["']vite-inline-css["']>)/i, (m) => `${headAdditions}\n${m}`);
  } else if (/<link\s+[^>]*href=["'][^"']*\/src\/index\.css["'][^>]*>/i.test(finalHtml)) {
    finalHtml = finalHtml.replace(/(<link\s+[^>]*href=["'][^"']*\/src\/index\.css["'][^>]*>)/i, (m) => `${headAdditions}\n${m}`);
  } else if (/<link\s+[^>]*rel=["']dns-prefetch["'][^>]*>/i.test(finalHtml)) {
    finalHtml = finalHtml.replace(/(<link\s+[^>]*rel=["']dns-prefetch["'][^>]*>)/i, (m) => `${m}\n${headAdditions}`);
  } else if (/<meta\s+[^>]*name=["']viewport["'][^>]*>/i.test(finalHtml)) {
    finalHtml = finalHtml.replace(/(<meta\s+[^>]*name=["']viewport["'][^>]*>)/i, (m) => `${m}\n${headAdditions}`);
  } else if (finalHtml.includes('</head>')) {
    finalHtml = finalHtml.replace('</head>', () => `${headAdditions}\n</head>`);
  } else {
    finalHtml = `${headAdditions}\n${finalHtml}`;
  }

  // High-performance server-side visible HTML shell injection:
  // First guarantee that any pre-existing SSR body in template is cleanly stripped back to <div id="root"></div>
  finalHtml = cleanRootContainer(finalHtml);

  if (finalHtml.includes('<div id="ssr-root"></div>')) {
    finalHtml = finalHtml.replace('<div id="ssr-root"></div>', '');
  } else if (finalHtml.includes('<div id="ssr-root">')) {
    finalHtml = finalHtml.replace(/<div id="ssr-root">[\s\S]*?<\/div>/i, '');
  }

  if (preRenderedBody) {
    if (finalHtml.includes('<!--__SEO_SSR_ROOT__-->')) {
      finalHtml = finalHtml.replace('<!--__SEO_SSR_ROOT__-->', () => preRenderedBody);
    } else if (finalHtml.includes('<div id="root"></div>')) {
      finalHtml = finalHtml.replace('<div id="root"></div>', () => `<div id="root">${preRenderedBody}</div>`);
    } else {
      finalHtml = finalHtml.replace(/<div id="root">[\s\S]*?<\/div>/i, () => `<div id="root">${preRenderedBody}</div>`);
    }
  }

  // Inject initialDataScript strictly at the bottom of <body> so it NEVER blocks the initial paint of the DOM!
  if (finalHtml.includes('<!--__SEO_INITIAL_DATA__-->')) {
    finalHtml = finalHtml.replace('<!--__SEO_INITIAL_DATA__-->', initialDataScript);
  } else if (finalHtml.includes('</body>')) {
    finalHtml = finalHtml.replace('</body>', `${initialDataScript}\n</body>`);
  } else {
    finalHtml += initialDataScript;
  }

  return { html: finalHtml, isNotFound, canonicalUrl, pageType, title, description };
}
