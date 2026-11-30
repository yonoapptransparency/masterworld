export function escapeHtml(unsafe: string) {
  if (!unsafe) return '';
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function isBotUserAgent(userAgent?: string): boolean {
  if (!userAgent) return false;
  return /googlebot|google-inspectiontool|google-extended|googleother|bingbot|yandexbot|yandex|duckduckbot|duckduckgo|baiduspider|slurp|facebookexternalhit|facebot|twitterbot|linkedinbot|embedly|quora link preview|showyoubot|outbrain|pinterest\/|slackbot|vkShare|W3C_Validator|whatsapp|telegrambot|discordbot|applebot|petalbot|crawler|spider|screaming frog|semrushbot|ahrefsbot|rogerbot|exabot|dotbot|chatgpt|gptbot|oai-searchbot|anthropic|claude|claude-web|cohere|perplexity|perplexitybot|amazonbot|bytespider|diffbot|meta-externalagent|meta-externalfetcher|deepseek|mistral|ai2bot|ccbot|lighthouse|chrome-lighthouse|headlesschrome|pagespeed|pingdom|gtmetrix/i.test(userAgent);
}

export function getField(obj: any, key: string, fallback = ''): string {
  if (!obj) return fallback;
  const value = obj[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'object') {
    if ('stringValue' in value) return value.stringValue ?? fallback;
    if ('integerValue' in value) return String(value.integerValue) ?? fallback;
    if ('doubleValue' in value) return String(value.doubleValue) ?? fallback;
    if ('booleanValue' in value) return String(value.booleanValue) ?? fallback;
    return fallback;
  }
  return String(value);
}

export function stripHtml(html: string) {
  if (!html) return '';
  const stripped = html.replace(/<[^>]*>?/gm, ' ');
  return stripped.replace(/\s+/g, ' ').trim();
}

export function normalizeSchemaCategory(rawCategory?: string): string {
  if (!rawCategory || typeof rawCategory !== 'string') return 'GameApplication';
  const clean = rawCategory.replace(/[\r\n\t]+/g, ' ').trim();
  const lower = clean.toLowerCase();
  
  if (
    lower.includes('card') ||
    lower.includes('game') ||
    lower.includes('rummy') ||
    lower.includes('teen patti') ||
    lower.includes('patti') ||
    lower.includes('yono') ||
    lower.includes('casino') ||
    lower.includes('arcade') ||
    lower.includes('slots') ||
    lower.includes('poker') ||
    lower.includes('board') ||
    lower.includes('puzzle')
  ) {
    return 'GameApplication';
  }
  
  if (lower.includes('tool') || lower.includes('utilit')) {
    return 'UtilitiesApplication';
  }
  if (lower.includes('social') || lower.includes('chat') || lower.includes('communication')) {
    return 'SocialNetworkingApplication';
  }
  if (lower.includes('finance') || lower.includes('money') || lower.includes('wallet') || lower.includes('pay')) {
    return 'FinanceApplication';
  }
  if (lower.includes('business') || lower.includes('productivity')) {
    return 'BusinessApplication';
  }
  if (lower.includes('shop') || lower.includes('store') || lower.includes('ecommerce')) {
    return 'ShoppingApplication';
  }
  if (lower.includes('entertain') || lower.includes('media') || lower.includes('video') || lower.includes('music')) {
    return 'EntertainmentApplication';
  }
  
  return 'GameApplication';
}

export function optimizeImageUrl(url: string, width = 128): string {
  return getOptimizedImageUrl(url, width);
}

export function getYoutubeThumbnail(urlStr: string): string {
  if (!urlStr) return '';
  let id = '';
  try {
    const url = new URL(urlStr);
    if (url.hostname.includes('youtube.com')) {
      if (url.pathname.startsWith('/shorts/') || url.pathname.startsWith('/live/') || url.pathname.startsWith('/embed/') || url.pathname.startsWith('/v/')) {
        id = url.pathname.split('/')[2] || url.pathname.split('/')[1] || '';
      } else {
        id = url.searchParams.get('v') || '';
      }
    } else if (url.hostname.includes('youtu.be')) {
      id = url.pathname.slice(1);
    }
  } catch (e) {
    if (urlStr.length === 11 && !urlStr.includes('/')) id = urlStr;
  }
  if (!id) {
    const m = urlStr.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|shorts\/|live\/|watch\?v=|watch\?.+&v=))([^&?\s]+)/);
    if (m && m[1]) id = m[1];
    else id = urlStr.split('/').pop()?.split('?')[0] || '';
  }
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : '';
}

export function ensureAbsoluteUrl(imgUrl?: string, origin = 'https://www.rummydex.com'): string {
  if (!imgUrl || typeof imgUrl !== 'string') return '';
  const trimmed = imgUrl.trim();
  if (!trimmed) return '';
  // Reject control chars, HTML attribute breakers, and protocol-relative open URLs
  if (/[\r\n\t\x00-\x1f<>"']/.test(trimmed) || trimmed.startsWith('//')) {
    return '';
  }
  const lower = trimmed.toLowerCase();
  // Reject non-HTTP schemes (javascript:, vbscript:, data:, file:, blob:, etc.) for SEO/OG/icon/sitemap URLs
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    if (!lower.startsWith('https://') && !lower.startsWith('http://')) {
      return '';
    }
    return trimmed;
  }
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

export const DEFAULT_SITE_LOGO_URL = 'https://res.cloudinary.com/diewalae4/image/upload/v1786624142/1000134293_sbicyb.png';
const DEFAULT_SITE_LOGO_TOKEN = '1000134293_sbicyb.png';

/**
 * Normalizes a Website Logo or Favicon URL into a crisp 1:1 square PNG.
 * Uses `c_fill,g_center` on Cloudinary so:
 * - Square logos (256x256, 512x512, 1024x1024) fill 100% edge-to-edge at exact `size x size` with zero white bars.
 * - Slightly off-square logos preserve true aspect ratio centered cleanly (zero stretching/distortion and zero `c_pad` border).
 */
export function getSquareLogoImageUrl(url?: string, size = 512, origin = 'https://www.rummydex.com'): string {
  if (!url || !String(url).trim()) return '';
  const absUrl = ensureAbsoluteUrl(String(url).trim(), origin);
  if (!absUrl) return '';
  if (absUrl.includes('res.cloudinary.com') && absUrl.includes('/upload/')) {
    const cleanUrl = absUrl.replace(/\/upload\/(?:(?:[a-z]{1,3}_[a-zA-Z0-9_.:-]+,?)+\/)*/, '/upload/');
    return cleanUrl.replace('/upload/', `/upload/f_png,q_auto,w_${size},h_${size},c_fill,g_center/`);
  }
  if (absUrl.includes('images.unsplash.com')) {
    return `${absUrl}${absUrl.includes('?') ? '&' : '?'}fm=png&q=85&w=${size}&h=${size}&fit=crop`;
  }
  return absUrl;
}

/**
 * Optimizes an explicit Admin-uploaded custom widescreen OG image (1200x630) with clean subject-aware fill
 * (zero muddy c_pad,b_auto sidebars).
 */
export function getCustomWidescreenOgUrl(url?: string, origin = 'https://www.rummydex.com'): string {
  if (!url || !String(url).trim()) return '';
  const absUrl = ensureAbsoluteUrl(String(url).trim(), origin);
  if (!absUrl) return '';
  if (absUrl.includes('res.cloudinary.com') && absUrl.includes('/upload/')) {
    const cleanUrl = absUrl.replace(/\/upload\/(?:(?:[a-z]{1,3}_[a-zA-Z0-9_.:-]+,?)+\/)*/, '/upload/');
    return cleanUrl.replace('/upload/', '/upload/f_jpg,q_auto,w_1200,h_630,c_fill,g_auto/');
  }
  if (absUrl.includes('images.unsplash.com')) {
    return `${absUrl}${absUrl.includes('?') ? '&' : '?'}fm=jpg&q=85&w=1200&h=630&fit=crop`;
  }
  return absUrl;
}

/**
 * Detects whether an OG image URL explicitly requests a 16:9 / 1.91:1 widescreen banner (1200x630).
 * Unless a URL explicitly specifies widescreen dimensions, RummyDex treats website and app OG images
 * as 1:1 square logos (512x512) so square logos never appear shrunk, cropped, or surrounded by white bars.
 */
export function isExplicitWidescreenOgUrl(url?: string): boolean {
  if (!url || !String(url).trim()) return false;
  const s = String(url).trim().toLowerCase();
  return (
    s.includes('w_1200') ||
    s.includes('h_630') ||
    s.includes('1200x630') ||
    s.includes('1200_630') ||
    s.includes('ar_16:9') ||
    s.includes('ar_1.91')
  );
}

export interface ResolvedSiteOgImage {
  url: string;
  width: number;
  height: number;
  mimeType: string;
  isLogoFallback: boolean;
  isSquare: boolean;
  logoUrl: string;
  rawLogoUrl: string;
  rawCustomOgUrl: string;
}

/**
 * Single Source of Truth for Website OG Image & Google Search Result Thumbnail.
 * - If Admin leaves `settings.og_image_url` blank (or identical to `logo_url`, or invalid/base64), automatically
 *   falls back to the exact Website Logo rendered at 512x512 crisp 1:1 square PNG so Google Search & OpenGraph match 1:1.
 * - If Admin sets a custom `settings.og_image_url`:
 *   - By default (square logo / brand icon), renders at 512x512 1:1 square PNG with zero white padding and zero 16:9 cropping.
 *   - If the URL explicitly requests 1200x630 widescreen (`isExplicitWidescreenOgUrl`), renders at 1200x630.
 */
export function resolveSiteOgImage(settings: any, origin = 'https://www.rummydex.com'): ResolvedSiteOgImage {
  const safeCustomOgUrl = ensureAbsoluteUrl(getField(settings, 'og_image_url').trim(), origin);
  const safeLogoCandidate =
    ensureAbsoluteUrl(getField(settings, 'logo_url').trim(), origin) ||
    ensureAbsoluteUrl(getField(settings, 'favicon_url').trim(), origin) ||
    DEFAULT_SITE_LOGO_URL;
  const logoUrl = getSquareLogoImageUrl(safeLogoCandidate, 512, origin) || safeLogoCandidate;

  const hasDistinctCustomOg = Boolean(safeCustomOgUrl && safeCustomOgUrl !== safeLogoCandidate);
  if (hasDistinctCustomOg) {
    if (isExplicitWidescreenOgUrl(safeCustomOgUrl)) {
      const customWidescreenUrl = getCustomWidescreenOgUrl(safeCustomOgUrl, origin) || logoUrl;
      return {
        url: customWidescreenUrl,
        width: 1200,
        height: 630,
        mimeType: getImageMimeType(customWidescreenUrl),
        isLogoFallback: false,
        isSquare: false,
        logoUrl,
        rawLogoUrl: safeLogoCandidate,
        rawCustomOgUrl: safeCustomOgUrl
      };
    }

    const customSquareUrl = getSquareLogoImageUrl(safeCustomOgUrl, 512, origin) || safeCustomOgUrl;
    return {
      url: customSquareUrl,
      width: 512,
      height: 512,
      mimeType: getImageMimeType(customSquareUrl),
      isLogoFallback: false,
      isSquare: true,
      logoUrl,
      rawLogoUrl: safeLogoCandidate,
      rawCustomOgUrl: safeCustomOgUrl
    };
  }

  return {
    url: logoUrl,
    width: 512,
    height: 512,
    mimeType: getImageMimeType(logoUrl),
    isLogoFallback: true,
    isSquare: true,
    logoUrl,
    rawLogoUrl: safeLogoCandidate,
    rawCustomOgUrl: safeCustomOgUrl
  };
}

export interface ResolvedSiteFavicons {
  faviconIco: string;
  favicon16: string;
  favicon32: string;
  favicon48: string;
  favicon180: string;
  favicon192: string;
  isCustom: boolean;
}

/**
 * Resolves Google Search-compliant favicons (including 48x48 and 192x192 multiples required by Google Search).
 * Automatically syncs to Admin's custom `logo_url` whenever `favicon_url` is blank or still the default asset,
 * preventing any mismatch between the website logo and the Google Search site icon.
 */
export function resolveSiteFavicons(settings: any, origin = 'https://www.rummydex.com'): ResolvedSiteFavicons {
  const rawLogo = ensureAbsoluteUrl(getField(settings, 'logo_url').trim(), origin);
  const rawFav = ensureAbsoluteUrl(getField(settings, 'favicon_url').trim(), origin);
  const hasCustomFav = Boolean(rawFav && !rawFav.includes(DEFAULT_SITE_LOGO_TOKEN));
  const hasCustomLogo = Boolean(rawLogo && !rawLogo.includes(DEFAULT_SITE_LOGO_TOKEN));

  const customSource = hasCustomFav ? rawFav : (hasCustomLogo ? rawLogo : '');
  if (customSource) {
    return {
      faviconIco: getSquareLogoImageUrl(customSource, 32, origin),
      favicon16: getSquareLogoImageUrl(customSource, 16, origin),
      favicon32: getSquareLogoImageUrl(customSource, 32, origin),
      favicon48: getSquareLogoImageUrl(customSource, 48, origin),
      favicon180: getSquareLogoImageUrl(customSource, 180, origin),
      favicon192: getSquareLogoImageUrl(customSource, 192, origin),
      isCustom: true
    };
  }

  const defaultSource = rawFav || rawLogo || DEFAULT_SITE_LOGO_URL;
  return {
    faviconIco: '/favicon.ico',
    favicon16: '/favicon-16x16.png',
    favicon32: '/favicon-32x32.png',
    favicon48: getSquareLogoImageUrl(defaultSource, 48, origin),
    favicon180: '/apple-touch-icon.png',
    favicon192: '/android-chrome-192x192.png',
    isCustom: false
  };
}

export function getOgImageUrl(url?: string, origin = 'https://www.rummydex.com', isNews = false): string {
  if (!url) return '';
  let absUrl = ensureAbsoluteUrl(url, origin);
  if (!absUrl) return '';
  if (absUrl.includes('res.cloudinary.com') && absUrl.includes('/upload/')) {
    if (absUrl.includes('w_1200') && absUrl.includes('h_630') && (isNews ? !absUrl.includes('c_pad') : true)) {
      return absUrl;
    }
    const cleanUrl = absUrl.replace(/\/upload\/(?:(?:[a-z]{1,3}_[a-zA-Z0-9_.:-]+,?)+\/)*/, '/upload/');
    if (isNews) {
      return cleanUrl.replace('/upload/', '/upload/f_auto,q_auto,w_1200,h_630,c_fill/');
    }
    return cleanUrl.replace('/upload/', '/upload/f_jpg,q_auto,w_1200,h_630,c_fill,g_auto/');
  }
  if (absUrl.includes('images.unsplash.com')) {
    return `${absUrl}${absUrl.includes('?') ? '&' : '?'}fm=jpg&q=85&w=1200&h=630&fit=crop`;
  }
  return absUrl;
}

export function getOptimizedImageUrl(url?: string, width = 160): string {
  if (!url) return '';
  // Cloudinary dynamic optimization: strip only transformation parameters while preserving folder paths & version segments
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
    const cleanUrl = url.replace(/\/upload\/(?:(?:[a-z]{1,3}_[a-zA-Z0-9_.:-]+,?)+\/)*/, '/upload/');
    if (width > 0) {
      return cleanUrl.replace('/upload/', `/upload/f_auto,q_auto,w_${width}/`);
    }
    return cleanUrl.replace('/upload/', '/upload/f_auto,q_auto/');
  }
  // Unsplash dynamic optimization
  if (url.includes('images.unsplash.com')) {
    if (!url.includes('fm=webp') && !url.includes('auto=format')) {
      return `${url}${url.includes('?') ? '&' : '?'}auto=format&fit=crop&q=80&w=${width}`;
    }
  }
  return url;
}

/**
 * Synthesizes a natural, mathematically balanced 5-star distribution
 * matching the target average rating and total ratings count.
 * Sum of distribution always equals total.
 */
export function generateNaturalStarDistribution(
  rating: number,
  total: number
): Record<string, number> {
  const t = Math.max(0, Math.round(Number(total) || 0));
  if (t <= 0) return { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  const r = Math.max(1.0, Math.min(5.0, Number(rating) || 5.0));
  if (t === 1) {
    const s = String(Math.round(r));
    return {
      '5': s === '5' ? 1 : 0,
      '4': s === '4' ? 1 : 0,
      '3': s === '3' ? 1 : 0,
      '2': s === '2' ? 1 : 0,
      '1': s === '1' ? 1 : 0
    };
  }

  // Weight according to exponential distance from target rating
  const weights = [1, 2, 3, 4, 5].map(star => {
    const dist = Math.abs(star - r);
    return Math.exp(-dist * 1.6);
  });
  const sumW = weights.reduce((a, b) => a + b, 0);
  const counts = weights.map(w => Math.round((w / sumW) * t));

  // Adjust sum to match exactly total
  let currentSum = counts.reduce((a, b) => a + b, 0);
  let iterations = 0;
  while (currentSum !== t && iterations < 50) {
    iterations++;
    if (currentSum < t) {
      const idx = Math.round(r) - 1;
      counts[Math.max(0, Math.min(4, idx))]++;
      currentSum++;
    } else {
      let maxDist = -1;
      let targetIdx = -1;
      counts.forEach((c, idx) => {
        if (c > 0) {
          const dist = Math.abs((idx + 1) - r);
          if (dist > maxDist) {
            maxDist = dist;
            targetIdx = idx;
          }
        }
      });
      if (targetIdx >= 0) {
        counts[targetIdx]--;
        currentSum--;
      } else {
        break;
      }
    }
  }

  return {
    '5': counts[4],
    '4': counts[3],
    '3': counts[2],
    '2': counts[1],
    '1': counts[0]
  };
}

export function cleanFaqQuestion(q?: string): string {
  if (!q || typeof q !== 'string') return '';
  return q
    .trim()
    .replace(/^(?:Q\s*[:.-]?\s*|\d+\s*[:.)-]\s*|Q\d+\s*[:.)-]?\s*)+/i, '')
    .trim();
}

export function normalizeIsoDate(rawDate?: any, fallback = '2026-09-01T00:00:00+05:30'): string {
  if (!rawDate) return fallback;
  const str = String(rawDate).trim();
  if (!str) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return `${str}T00:00:00+05:30`;
  }
  const parsed = Date.parse(str);
  if (!isNaN(parsed) && parsed > 0) {
    return new Date(parsed).toISOString();
  }
  return fallback;
}

export function getImageMimeType(imageUrl?: string): string {
  if (!imageUrl) return 'image/png';
  const lower = String(imageUrl).toLowerCase().split('?')[0].split('#')[0];
  if (lower.includes('f_png')) return 'image/png';
  if (lower.includes('f_webp')) return 'image/webp';
  if (lower.includes('f_jpg') || lower.includes('f_jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.includes('f_auto')) return 'image/webp';
  return 'image/png';
}

export function normalizeFileSize(rawSize: any, fallback = '45 MB'): string {
  if (rawSize === undefined || rawSize === null) return fallback;
  const trimmed = String(rawSize).trim();
  if (!trimmed) return fallback;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return `${trimmed} MB`;
  }
  return trimmed;
}

export function getCategoryRouteHref(categoryName?: string): string {
  const clean = (categoryName || '').trim();
  const lower = clean.toLowerCase();
  if (!clean || lower === 'all apps' || lower === 'all' || lower === 'home' || lower === 'apps' || lower === 'general') {
    return '/';
  }
  if (lower === 'categories') {
    return '/categories';
  }
  if (lower === 'top charts') {
    return '/?tab=Top%20Charts';
  }
  const slug = lower.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug ? `/category/${slug}` : '/';
}

export interface SimilarCategoryPill {
  name: string;
  slug: string;
  href: string;
  isActive: boolean;
}

export function resolveSpecificAppCategory(rawCategory?: string): string {
  if (!rawCategory || typeof rawCategory !== 'string') return 'All Apps';
  const parts = rawCategory.split(',').map(c => c.trim()).filter(Boolean);
  const nonGeneric = parts.filter(c => {
    const l = c.toLowerCase();
    return l !== 'all apps' && l !== 'all' && l !== 'home' && l !== 'apps' && l !== 'general';
  });
  return nonGeneric.length > 0 ? nonGeneric[0] : 'All Apps';
}

export function buildSimilarCategoryPills(
  specificCategory?: string,
  adminCategories?: string[]
): SimilarCategoryPill[] {
  const pills: SimilarCategoryPill[] = [];
  const seen = new Set<string>();
  const skipGeneric = new Set(['all apps', 'all', 'home', 'apps', 'general', 'categories', 'top charts']);

  const addCategory = (rawName: string, isActive: boolean) => {
    const clean = (rawName || '').trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (skipGeneric.has(lower)) return;
    const slug = lower.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug || seen.has(slug)) return;
    seen.add(slug);
    pills.push({
      name: clean,
      slug,
      href: `/category/${slug}`,
      isActive
    });
  };

  addCategory(specificCategory || '', true);

  if (Array.isArray(adminCategories)) {
    for (const cat of adminCategories) {
      if (typeof cat === 'string') {
        addCategory(cat, false);
      }
    }
  }

  return pills;
}
