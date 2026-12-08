// src/lib/sitemapGenerator.ts
// Standardized XML Sitemap Generation for RummyDex
import {
  getOptimizedImageUrl,
  resolveSiteOgImage,
  resolveSiteFavicons,
  getSquareLogoImageUrl,
  getOgImageUrl,
  isExplicitWidescreenOgUrl,
  ensureAbsoluteUrl
} from '../seo/utils';
import { isExcludedCategoryName, normalizeCategorySlug } from './categorySeo';

export interface SitemapGenOptions {
  host?: string;
  defaultLogo?: string;
}

export const escapeXml = (unsafe: any): string => {
  if (typeof unsafe !== 'string') unsafe = String(unsafe || '');
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

export const cleanSlug = (slug: string): string => {
  if (!slug) return '';
  return escapeXml(encodeURI(slug.trim().replace(/^\/+|\/+$/g, '')));
};

export const STABLE_BASELINE_DATE = '2026-09-01T00:00:00+00:00';

export const formatSitemapDate = (dateVal: any, fallbackDate?: string): string => {
  const fallback = fallbackDate || STABLE_BASELINE_DATE;
  if (!dateVal) return fallback;

  try {
    if (typeof dateVal === 'object' && dateVal !== null) {
      if ((dateVal as any).seconds) {
        return new Date((dateVal as any).seconds * 1000).toISOString().replace(/\.\d{3}Z$/, '+00:00');
      }
      if ((dateVal as any)._seconds) {
        return new Date((dateVal as any)._seconds * 1000).toISOString().replace(/\.\d{3}Z$/, '+00:00');
      }
      if (typeof (dateVal as any).toMillis === 'function') {
        return new Date((dateVal as any).toMillis()).toISOString().replace(/\.\d{3}Z$/, '+00:00');
      }
    }
    if (typeof dateVal === 'number' && dateVal > 0) {
      const ms = dateVal > 1e11 ? dateVal : dateVal * 1000;
      return new Date(ms).toISOString().replace(/\.\d{3}Z$/, '+00:00');
    }
    if (typeof dateVal === 'string' && dateVal.trim().length > 0) {
      const parsed = new Date(dateVal.trim()).getTime();
      if (!isNaN(parsed) && parsed > 0) {
        return new Date(parsed).toISOString().replace(/\.\d{3}Z$/, '+00:00');
      }
    }
  } catch (e) {}

  return fallback;
};

export const resolveItemTimestamp = (item: any, fallbackDate: string = STABLE_BASELINE_DATE): string => {
  if (!item || typeof item !== 'object') return fallbackDate;
  const raw = item.updated_at || item.published_at || item.publish_date || item.created_at || item.added_date || item.date;
  return formatSitemapDate(raw, fallbackDate);
};

export const getLatestItemDate = (items: any[], fallbackDate: string = STABLE_BASELINE_DATE): string => {
  if (!Array.isArray(items) || items.length === 0) return fallbackDate;
  let maxTs = 0;
  for (const item of items) {
    if (!item || item.sync_to_public === false) continue;
    const raw = item.updated_at || item.published_at || item.publish_date || item.created_at || item.added_date || item.date;
    if (raw) {
      const d = new Date(formatSitemapDate(raw, fallbackDate)).getTime();
      if (!isNaN(d) && d > maxTs) maxTs = d;
    }
  }
  return maxTs > 0 ? new Date(maxTs).toISOString().replace(/\.\d{3}Z$/, '+00:00') : fallbackDate;
};

// 1. Master Sitemap Index (sitemap.xml)
export function generateMasterSitemapXml(
  apps: any[] = [],
  news: any[] = [],
  videos: any[] = [],
  host: string = 'https://www.rummydex.com',
  settings?: any
): string {
  const cleanHost = host.replace(/\/$/, '');
  const latestAppDate = getLatestItemDate(apps, STABLE_BASELINE_DATE);
  const latestNewsDate = getLatestItemDate(news, STABLE_BASELINE_DATE);
  const latestVideoDate = getLatestItemDate(videos, STABLE_BASELINE_DATE);
  const settingsDate = formatSitemapDate(settings?.last_updated || settings?.updated_at, STABLE_BASELINE_DATE);
  const latestStaticDate = settingsDate;
  const latestDevDate = getLatestItemDate(settings?.developers || [], STABLE_BASELINE_DATE);

  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>${cleanHost}/sitemap-apps.xml</loc>
    <lastmod>${latestAppDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${cleanHost}/sitemap-static.xml</loc>
    <lastmod>${latestStaticDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${cleanHost}/sitemap-news.xml</loc>
    <lastmod>${latestNewsDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${cleanHost}/sitemap-videos.xml</loc>
    <lastmod>${latestVideoDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${cleanHost}/sitemap-developers.xml</loc>
    <lastmod>${latestDevDate}</lastmod>
  </sitemap>
</sitemapindex>`;
}

// 2. Apps Sitemap (sitemap-apps.xml)
export function generateAppsSitemapXml(
  apps: any[] = [],
  host: string = 'https://www.rummydex.com',
  siteLogo: string = 'https://res.cloudinary.com/diewalae4/image/upload/v1786624142/1000134293_sbicyb.png'
): string {
  const cleanHost = host.replace(/\/$/, '');

  // Filter public-ready apps
  const publicApps = apps.filter((a: any) => a && (a.slug || a.id) && a.sync_to_public !== false);
  
  // Sort latest updated first
  publicApps.sort((a, b) => {
    const ta = new Date(resolveItemTimestamp(a, STABLE_BASELINE_DATE)).getTime();
    const tb = new Date(resolveItemTimestamp(b, STABLE_BASELINE_DATE)).getTime();
    return tb - ta;
  });

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n`;

  const seenUrls = new Set<string>();
  for (const app of publicApps) {
    const slug = app.slug || app.id;
    if (!slug) continue;
    const cSlug = cleanSlug(String(slug));
    const loc = `${cleanHost}/app/${cSlug}`;
    if (seenUrls.has(loc)) continue;
    seenUrls.add(loc);

    const appDate = resolveItemTimestamp(app, STABLE_BASELINE_DATE);
    const safeAppOg = ensureAbsoluteUrl(typeof app.og_image_url === 'string' ? app.og_image_url : '', cleanHost);
    const safeAppIcon = ensureAbsoluteUrl(typeof app.icon_url === 'string' ? app.icon_url : '', cleanHost);
    const fallbackSquareLogo = getSquareLogoImageUrl(siteLogo, 512, cleanHost) || ensureAbsoluteUrl(siteLogo, cleanHost);
    let appImage = '';
    if (safeAppOg && isExplicitWidescreenOgUrl(safeAppOg)) {
      appImage = getOgImageUrl(safeAppOg, cleanHost, false);
    } else if (safeAppOg || safeAppIcon) {
      const targetRaw = safeAppOg || safeAppIcon;
      appImage = targetRaw.includes('res.cloudinary.com') ? getOptimizedImageUrl(targetRaw, 512) : targetRaw;
    } else {
      appImage = fallbackSquareLogo;
    }
    const appName = app.name || 'Application';

    const isFeatured = app.is_featured === true || app.is_hot === true;
    const priority = isFeatured ? '0.9' : '0.8';
    const changefreq = isFeatured ? 'daily' : 'weekly';

    xml += `  <url>\n`;
    xml += `    <loc>${loc}</loc>\n`;
    xml += `    <lastmod>${appDate}</lastmod>\n`;
    xml += `    <changefreq>${changefreq}</changefreq>\n`;
    xml += `    <priority>${priority}</priority>\n`;
    if (appImage) {
      xml += `    <image:image>\n`;
      xml += `      <image:loc>${escapeXml(appImage)}</image:loc>\n`;
      xml += `      <image:title>${escapeXml(appName)}</image:title>\n`;
      xml += `    </image:image>\n`;
    }
    if (Array.isArray(app.screenshots)) {
      app.screenshots.forEach((s: string, idx: number) => {
        let shotImage = s;
        if (shotImage && typeof shotImage === 'string') {
          shotImage = shotImage.trim();
          if (!shotImage.startsWith('http')) {
            shotImage = `${cleanHost}${shotImage.startsWith('/') ? '' : '/'}${shotImage}`;
          }
          if (shotImage.includes('res.cloudinary.com')) {
            shotImage = shotImage.replace(/\/upload\/(?:[a-zA-Z0-9_.,-]+\/)*(v\d+\/)/, '/upload/f_auto,q_auto,w_800/$1');
          }
        }
        xml += `    <image:image>\n`;
        xml += `      <image:loc>${escapeXml(shotImage)}</image:loc>\n`;
        xml += `      <image:caption>Screenshot ${idx + 1} of ${escapeXml(appName)} showing gameplay</image:caption>\n`;
        xml += `    </image:image>\n`;
      });
    }
    xml += `  </url>\n`;
  }

  // Safety: If no apps matched, add fallback so XML is never empty
  if (seenUrls.size === 0) {
    xml += `  <url>\n    <loc>${cleanHost}/</loc>\n    <lastmod>${STABLE_BASELINE_DATE}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>\n`;
  }

  xml += `</urlset>\n`;
  return xml;
}

// 3. News Sitemap (sitemap-news.xml)
export function generateNewsSitemapXml(
  news: any[] = [],
  host: string = 'https://www.rummydex.com'
): string {
  const cleanHost = host.replace(/\/$/, '');
  const publicNews = news.filter((n: any) => n && n.slug && n.sync_to_public !== false);

  publicNews.sort((a, b) => {
    const ta = new Date(formatSitemapDate(a.updated_at || a.published_at || a.publish_date || a.created_at || a.date, STABLE_BASELINE_DATE)).getTime();
    const tb = new Date(formatSitemapDate(b.updated_at || b.published_at || b.publish_date || b.created_at || b.date, STABLE_BASELINE_DATE)).getTime();
    return tb - ta;
  });

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n`;

  const seenUrls = new Set<string>();
  for (const item of publicNews) {
    const slug = item.slug;
    if (!slug) continue;
    const cSlug = cleanSlug(slug);
    const loc = `${cleanHost}/news/${cSlug}`;
    if (seenUrls.has(loc)) continue;
    seenUrls.add(loc);

    const itemDate = formatSitemapDate(item.updated_at || item.published_at || item.publish_date || item.created_at || item.date, STABLE_BASELINE_DATE);
    let itemImage = item.logo_url || item.image_url || item.thumbnail_url || item.og_image_url || '';
    if (itemImage && typeof itemImage === 'string') {
      itemImage = itemImage.trim();
      if (!itemImage.startsWith('http')) {
        itemImage = `${cleanHost}${itemImage.startsWith('/') ? '' : '/'}${itemImage}`;
      }
      if (itemImage.includes('res.cloudinary.com')) {
        itemImage = itemImage.replace(/\/upload\/(?:[a-zA-Z0-9_.,-]+\/)*(v\d+\/)/, '/upload/f_auto,q_auto,w_800/$1');
      }
    }
    const itemTitle = item.title || 'News Article';

    xml += `  <url>\n`;
    xml += `    <loc>${loc}</loc>\n`;
    xml += `    <lastmod>${itemDate}</lastmod>\n`;
    xml += `    <changefreq>daily</changefreq>\n`;
    xml += `    <priority>0.8</priority>\n`;
    if (itemImage) {
      xml += `    <image:image>\n`;
      xml += `      <image:loc>${escapeXml(itemImage)}</image:loc>\n`;
      xml += `      <image:title>${escapeXml(itemTitle)}</image:title>\n`;
      xml += `    </image:image>\n`;
    }
    xml += `  </url>\n`;
  }

  if (seenUrls.size === 0) {
    xml += `  <url>\n    <loc>${cleanHost}/news</loc>\n    <lastmod>${STABLE_BASELINE_DATE}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
  }

  xml += `</urlset>\n`;
  return xml;
}

// 4. Videos Sitemap (sitemap-videos.xml) - Guaranteed non-empty with Google Video Sitemap extension
export function generateVideosSitemapXml(
  videos: any[] = [],
  host: string = 'https://www.rummydex.com',
  siteLogo: string = 'https://res.cloudinary.com/diewalae4/image/upload/v1786624142/1000134293_sbicyb.png'
): string {
  const cleanHost = host.replace(/\/$/, '');
  const now = STABLE_BASELINE_DATE;

  const extractYoutubeIdForSitemap = (urlStr: string): string => {
    if (!urlStr) return '';
    const m = String(urlStr).match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|shorts\/|live\/|watch\?v=|watch\?.+&v=))([^&?\s]+)/);
    return (m && m[1]) ? m[1] : '';
  };

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n`;

  const seenUrls = new Set<string>();
  for (const item of (videos || [])) {
    if (!item || item.sync_to_public === false) continue;
    const slug = item.slug || item.id;
    if (!slug) continue;
    const cSlug = cleanSlug(String(slug));
    const loc = `${cleanHost}/videos/${cSlug}`;
    if (seenUrls.has(loc)) continue;
    seenUrls.add(loc);

    const itemDate = resolveItemTimestamp(item, now);
    const ytUrl = item.youtube_url || item.video_url || item.url || '';
    const ytId = extractYoutubeIdForSitemap(ytUrl);
    const safeCustomVideoThumb = ensureAbsoluteUrl(
      String(item.og_image_url || item.thumbnail_url || item.image_url || ''),
      cleanHost
    );
    const fallbackSquareLogo = getSquareLogoImageUrl(siteLogo, 512, cleanHost) || ensureAbsoluteUrl(siteLogo, cleanHost);
    const itemImage = safeCustomVideoThumb
      ? (safeCustomVideoThumb.includes('res.cloudinary.com') ? getOptimizedImageUrl(safeCustomVideoThumb, 1200) : safeCustomVideoThumb)
      : (ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : fallbackSquareLogo);
    const itemTitle = item.title || 'Video Walkthrough';
    const itemDesc = (item.seo_description || item.description || itemTitle).replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
    const playerLoc = ytId ? `https://www.youtube.com/embed/${ytId}` : (ytUrl && ytUrl.startsWith('http') ? ytUrl : '');

    xml += `  <url>\n`;
    xml += `    <loc>${loc}</loc>\n`;
    xml += `    <lastmod>${itemDate}</lastmod>\n`;
    xml += `    <changefreq>weekly</changefreq>\n`;
    xml += `    <priority>0.7</priority>\n`;
    if (itemImage) {
      xml += `    <image:image>\n`;
      xml += `      <image:loc>${escapeXml(itemImage)}</image:loc>\n`;
      xml += `      <image:title>${escapeXml(itemTitle)}</image:title>\n`;
      xml += `    </image:image>\n`;
    }
    if (itemImage && playerLoc) {
      xml += `    <video:video>\n`;
      xml += `      <video:thumbnail_loc>${escapeXml(itemImage)}</video:thumbnail_loc>\n`;
      xml += `      <video:title>${escapeXml(itemTitle)}</video:title>\n`;
      xml += `      <video:description>${escapeXml(itemDesc)}</video:description>\n`;
      xml += `      <video:player_loc>${escapeXml(playerLoc)}</video:player_loc>\n`;
      xml += `      <video:publication_date>${itemDate}</video:publication_date>\n`;
      xml += `    </video:video>\n`;
    }
    xml += `  </url>\n`;
  }

  // ALWAYS ensure at least the main /videos landing page is present if no video detail routes exist
  if (seenUrls.size === 0) {
    xml += `  <url>\n`;
    xml += `    <loc>${cleanHost}/videos</loc>\n`;
    xml += `    <lastmod>${now}</lastmod>\n`;
    xml += `    <changefreq>weekly</changefreq>\n`;
    xml += `    <priority>0.7</priority>\n`;
    xml += `  </url>\n`;
  }

  xml += `</urlset>\n`;
  return xml;
}

export interface StaticSitemapDates {
  latestAppDate?: string;
  latestNewsDate?: string;
  latestVideoDate?: string;
  settingsDate?: string;
  apps?: any[];
  settings?: any;
}

export function extractCanonicalCategories(
  apps: any[] = [],
  configuredCategories?: string[]
): Array<{ name: string; slug: string }> {
  const seen = new Map<string, string>();
  if (Array.isArray(configuredCategories)) {
    for (const rawCat of configuredCategories) {
      if (typeof rawCat !== 'string') continue;
      const trimmed = rawCat.trim();
      if (isExcludedCategoryName(trimmed)) continue;
      const slug = normalizeCategorySlug(trimmed);
      if (slug && !seen.has(slug)) {
        seen.set(slug, trimmed);
      }
    }
  }
  for (const app of apps || []) {
    if (!app || app.sync_to_public === false) continue;
    const rawCat = app.category || app.category_name;
    if (typeof rawCat !== 'string' || !rawCat.trim()) continue;
    for (const part of rawCat.split(',')) {
      const trimmed = part.trim();
      if (isExcludedCategoryName(trimmed)) continue;
      const slug = normalizeCategorySlug(trimmed);
      if (slug && !seen.has(slug)) {
        seen.set(slug, trimmed);
      }
    }
  }
  return Array.from(seen.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([slug, name]) => ({ name, slug }));
}

// 5. Static Pages Sitemap (sitemap-static.xml)
export function generateStaticSitemapXml(
  host: string = 'https://www.rummydex.com',
  datesOrFallback?: string | StaticSitemapDates
): string {
  const cleanHost = host.replace(/\/$/, '');
  const isObj = typeof datesOrFallback === 'object' && datesOrFallback !== null;
  const fallback = !isObj && typeof datesOrFallback === 'string'
    ? formatSitemapDate(datesOrFallback, STABLE_BASELINE_DATE)
    : STABLE_BASELINE_DATE;

  const infoDate = isObj ? formatSitemapDate(datesOrFallback.settingsDate, STABLE_BASELINE_DATE) : fallback;
  const newsDate = isObj && datesOrFallback.latestNewsDate ? formatSitemapDate(datesOrFallback.latestNewsDate, infoDate) : infoDate;
  const videoDate = isObj && datesOrFallback.latestVideoDate ? formatSitemapDate(datesOrFallback.latestVideoDate, infoDate) : infoDate;
  const categoryPages = isObj && (Array.isArray(datesOrFallback.apps) || Array.isArray(datesOrFallback.settings?.categories))
    ? extractCanonicalCategories(datesOrFallback.apps || [], datesOrFallback.settings?.categories).map((cat) => ({
        path: `/category/${cat.slug}`,
        priority: '0.7',
        changefreq: 'weekly',
        lastmod: infoDate
      }))
    : [];

  const staticPages = [
    { path: '/', priority: '1.0', changefreq: 'daily', lastmod: infoDate },
    { path: '/new-apps', priority: '0.8', changefreq: 'daily', lastmod: infoDate },
    { path: '/categories', priority: '0.8', changefreq: 'weekly', lastmod: infoDate },
    ...categoryPages,
    { path: '/news', priority: '0.8', changefreq: 'daily', lastmod: newsDate },
    { path: '/videos', priority: '0.7', changefreq: 'weekly', lastmod: videoDate },
    { path: '/about', priority: '0.5', changefreq: 'monthly', lastmod: infoDate },
    { path: '/contact', priority: '0.5', changefreq: 'monthly', lastmod: infoDate },
    { path: '/faq', priority: '0.5', changefreq: 'monthly', lastmod: infoDate },
    { path: '/privacy', priority: '0.3', changefreq: 'monthly', lastmod: infoDate },
    { path: '/terms', priority: '0.3', changefreq: 'monthly', lastmod: infoDate },
    { path: '/disclaimer', priority: '0.3', changefreq: 'monthly', lastmod: infoDate },
    { path: '/notice', priority: '0.3', changefreq: 'monthly', lastmod: infoDate },
    { path: '/ethics', priority: '0.3', changefreq: 'monthly', lastmod: infoDate },
    { path: '/responsibility', priority: '0.3', changefreq: 'monthly', lastmod: infoDate },
    { path: '/report-removal', priority: '0.3', changefreq: 'monthly', lastmod: infoDate }
  ];

  const resolvedHomeOg = resolveSiteOgImage(isObj ? datesOrFallback.settings : undefined, cleanHost);
  const homeTitle = (isObj && (datesOrFallback.settings?.seo_title || datesOrFallback.settings?.site_title)) || 'RummyDex';

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n`;
  for (const page of staticPages) {
    xml += `  <url>\n`;
    xml += `    <loc>${cleanHost}${page.path === '/' ? '/' : page.path}</loc>\n`;
    xml += `    <lastmod>${page.lastmod}</lastmod>\n`;
    xml += `    <changefreq>${page.changefreq}</changefreq>\n`;
    xml += `    <priority>${page.priority}</priority>\n`;
    if (page.path === '/' && resolvedHomeOg.url) {
      xml += `    <image:image>\n`;
      xml += `      <image:loc>${escapeXml(resolvedHomeOg.url)}</image:loc>\n`;
      xml += `      <image:title>${escapeXml(homeTitle)}</image:title>\n`;
      xml += `    </image:image>\n`;
    }
    xml += `  </url>\n`;
  }
  xml += `</urlset>\n`;
  return xml;
}

// 6. Developers Sitemap (sitemap-developers.xml)
export function generateDevelopersSitemapXml(
  host: string = 'https://www.rummydex.com',
  latestDate?: string
): string {
  const cleanHost = host.replace(/\/$/, '');
  const now = formatSitemapDate(latestDate, STABLE_BASELINE_DATE);

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${cleanHost}/developers</loc>
    <lastmod>${now}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>
</urlset>
`;
}

// 7. Authoritative RFC 9309 robots.txt (Single Source of Truth for Express, Cloudflare Pages & GitHub Split-Sync)
export function generateRobotsTxt(host: string = 'https://www.rummydex.com'): string {
  const cleanHost = host.replace(/\/$/, '');
  const sharedRules = [
    'Allow: /',
    'Allow: /api/v1/public/',
    'Disallow: /api/',
    'Disallow: /admin/',
    'Disallow: /login/',
    'Disallow: /masterworld/',
    'Disallow: /s/',
    'Disallow: /s/*',
    'Disallow: /dl/',
    'Disallow: /dl/*',
    'Disallow: /out/',
    'Disallow: /out/*',
    'Disallow: /download/',
    'Disallow: /download/*',
    'Disallow: /gateway/',
    'Disallow: /gateway/*',
    'Disallow: /info/',
    'Disallow: /info/*',
    'Disallow: /moreinfo/',
    'Disallow: /moreinfo/*',
    'Disallow: /moredetail/',
    'Disallow: /moredetail/*',
    'Disallow: /safety',
    'Disallow: /safety-status'
  ].join('\n');

  const userAgents = [
    '*',
    'Googlebot',
    'Bingbot',
    'Applebot',
    'DuckDuckBot',
    'Baiduspider',
    'YandexBot',
    'SemrushBot',
    'AhrefsBot',
    'GPTBot',
    'ClaudeBot',
    'PerplexityBot'
  ];

  const agentSections = userAgents
    .map((ua) => `User-agent: ${ua}\n${sharedRules}`)
    .join('\n\n');

  const sitemapLines = [
    `Sitemap: ${cleanHost}/sitemap.xml`,
    `Sitemap: ${cleanHost}/sitemap-apps.xml`,
    `Sitemap: ${cleanHost}/sitemap-news.xml`,
    `Sitemap: ${cleanHost}/sitemap-static.xml`,
    `Sitemap: ${cleanHost}/sitemap-videos.xml`,
    `Sitemap: ${cleanHost}/sitemap-developers.xml`
  ].join('\n');

  return `${agentSections}\n\n${sitemapLines}\n`;
}

// Helper to generate all sitemaps into a dictionary
export function generateAllSitemaps(
  data: { apps?: any[]; news?: any[]; videos?: any[]; settings?: any },
  host: string = 'https://www.rummydex.com'
) {
  const apps = data.apps || [];
  const news = data.news || [];
  const videos = data.videos || [];
  const settings = data.settings || {};
  const siteLogo = settings?.logo_url || settings?.favicon_url || 'https://res.cloudinary.com/diewalae4/image/upload/v1786624142/1000134293_sbicyb.png';
  const latestAppDate = getLatestItemDate(apps, STABLE_BASELINE_DATE);
  const latestNewsDate = getLatestItemDate(news, STABLE_BASELINE_DATE);
  const latestVideoDate = getLatestItemDate(videos, STABLE_BASELINE_DATE);
  const settingsDate = formatSitemapDate(settings?.last_updated || settings?.updated_at, STABLE_BASELINE_DATE);
  const latestDevDate = getLatestItemDate(settings?.developers || [], STABLE_BASELINE_DATE);

  return {
    'sitemap.xml': generateMasterSitemapXml(apps, news, videos, host, settings),
    'sitemap-apps.xml': generateAppsSitemapXml(apps, host, siteLogo),
    'sitemap-news.xml': generateNewsSitemapXml(news, host),
    'sitemap-videos.xml': generateVideosSitemapXml(videos, host, siteLogo),
    'sitemap-static.xml': generateStaticSitemapXml(host, {
      latestAppDate,
      latestNewsDate,
      latestVideoDate,
      settingsDate,
      apps,
      settings
    }),
    'sitemap-developers.xml': generateDevelopersSitemapXml(host, latestDevDate)
  };
}

// Ultra-lightweight public route manifest (~8KB) shared by prerender.ts, local sync, and GitHub sync
// Powers Cloudflare Pages functions/_middleware.js canonical 301 resolution without bundling full staticData.json
export function buildEdgeRouteManifest(data: { apps?: any[]; news?: any[]; videos?: any[]; settings?: any }) {
  const publicApps = (Array.isArray(data.apps) ? data.apps : []).filter(
    (a: any) => a && a.sync_to_public !== false && (a.slug || a.id)
  );
  const publicNews = (Array.isArray(data.news) ? data.news : []).filter(
    (n: any) => n && n.sync_to_public !== false
  );
  const canonicalCats = extractCanonicalCategories(publicApps, data.settings?.categories)
    .map((c: any) => c.slug)
    .filter(Boolean);

  return {
    apps: publicApps.map((a: any) => ({
      id: String(a.id || ''),
      slug: String(a.slug || '').trim(),
      name: String(a.name || '').trim(),
      ...(a.serial_number !== undefined && a.serial_number !== null ? { serial_number: a.serial_number } : {})
    })),
    news: publicNews
      .map((n: any) => String(n.slug || '').trim().toLowerCase())
      .filter(Boolean),
    videos: (Array.isArray(data.videos) ? data.videos : [])
      .map((v: any) => String(v?.slug || '').trim().toLowerCase())
      .filter(Boolean),
    categories: canonicalCats
  };
}

// 8. Dynamic Web App Manifest (site.webmanifest) synced with Admin's Website Title & Square Logo
export function generateWebManifestJson(
  settings?: any,
  host: string = 'https://www.rummydex.com'
): string {
  const cleanHost = host.replace(/\/$/, '');
  const siteTitle = String(settings?.site_title || '').trim() || 'RummyDex';
  const favicons = resolveSiteFavicons(settings, cleanHost);
  const siteOg = resolveSiteOgImage(settings, cleanHost);

  const icon192 = favicons.isCustom ? favicons.favicon192 : '/android-chrome-192x192.png';
  const icon512 = favicons.isCustom ? siteOg.logoUrl : '/android-chrome-512x512.png';

  return JSON.stringify(
    {
      id: '/',
      start_url: '/',
      scope: '/',
      name: siteTitle,
      short_name: siteTitle,
      display: 'standalone',
      orientation: 'portrait',
      lang: 'en-IN',
      icons: [
        {
          src: icon192,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any maskable'
        },
        {
          src: icon512,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any maskable'
        }
      ],
      theme_color: '#dc2626',
      background_color: '#ffffff',
      shortcuts: [
        {
          name: 'News',
          url: '/news'
        }
      ]
    },
    null,
    2
  ) + '\n';
}


