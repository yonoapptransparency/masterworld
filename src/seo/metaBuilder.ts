import { escapeHtml, getOptimizedImageUrl, normalizeIsoDate, getImageMimeType, isExplicitWidescreenOgUrl } from './utils';

export interface MetaBuilderParams {
  title: string;
  description: string;
  keywords: string;
  canonicalUrl: string;
  pageOgImage: string;
  ogImageWidth?: number;
  ogImageHeight?: number;
  siteTitle: string;
  targetApp?: any;
  targetNews?: any;
  collectionItems?: any[];
  settings?: any;
  faviconIco: string;
  favicon32: string;
  favicon16: string;
  favicon48?: string;
  favicon180: string;
  favicon192?: string;
  cssPreloadTag?: string;
  jsonLdSchema: string;
  isNotFound: boolean;
  isNoIndex?: boolean;
  getField: (obj: any, key: string, fallback?: any) => any;
  pageType?: string;
}

export function buildMetaTags(params: MetaBuilderParams): string {
  const {
    title,
    description,
    keywords,
    canonicalUrl,
    pageOgImage,
    ogImageWidth: explicitOgWidth,
    ogImageHeight: explicitOgHeight,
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
    isNoIndex,
    getField,
    pageType
  } = params;

  const escapedTitle = escapeHtml(title);
  const escapedDesc = escapeHtml(description);
  const escapedKeywords = escapeHtml(keywords);
  const resolvedSiteName = escapeHtml(siteTitle || 'RummyDex');

  const ogType = pageType === 'news' ? 'article' : 'website';

  // Search engine thumbnails & unpadded square icon fallback:
  // - On /app/* without a custom widescreen og_image_url: use clean 1:1 square app icon (f_auto,q_auto,w_512)
  // - On /news/*: use article hero image
  // - On website pages (/, /about, /categories, etc.): pageOgImage is already resolved via resolveSiteOgImage()
  //   (exact 512x512 PNG Website Logo when og_image_url is blank, or 1200x630 custom OG when configured)
  const customAppOgImage = targetApp ? getField(targetApp, 'og_image_url') : '';
  const isWidescreenAppOg = isExplicitWidescreenOgUrl(customAppOgImage);
  const rawTargetIcon = targetApp ? ((!isWidescreenAppOg && customAppOgImage) || getField(targetApp, 'icon_url') || getField(targetApp, 'logo_url') || customAppOgImage) : '';
  const rawNewsHero = (pageType === 'news' && targetNews) ? (getField(targetNews, 'image') || getField(targetNews, 'image_url') || getField(targetNews, 'logo_url') || getField(targetNews, 'og_image_url')) : '';
  const squareAppIcon = rawTargetIcon ? getOptimizedImageUrl(rawTargetIcon, 512) : '';
  const isUnpaddedAppSquare = Boolean(targetApp && !isWidescreenAppOg && squareAppIcon);
  const effectiveOgImage = isUnpaddedAppSquare ? squareAppIcon : pageOgImage;
  const searchThumbnail = squareAppIcon
    ? squareAppIcon
    : (rawNewsHero ? getOptimizedImageUrl(rawNewsHero, 1200) : effectiveOgImage);

  const isSquareOg = isUnpaddedAppSquare || explicitOgWidth === 512 || (effectiveOgImage.includes('w_512') && !effectiveOgImage.includes('w_1200'));
  const ogImageWidth = String(explicitOgWidth || (isSquareOg ? 512 : 1200));
  const ogImageHeight = String(explicitOgHeight || (isSquareOg ? 512 : 630));
  const ogImageMimeType = getImageMimeType(effectiveOgImage);
  const twitterCardType = isSquareOg ? 'summary' : 'summary_large_image';

  const articleMetaTags = (() => {
    if (pageType !== 'news' || !targetNews) return '';
    const rawPubTime = getField(targetNews, 'published_at') || getField(targetNews, 'publish_date') || getField(targetNews, 'created_at') || getField(targetNews, 'date') || '';
    const pubTime = rawPubTime ? normalizeIsoDate(rawPubTime, '') : '';
    const rawModTime = getField(targetNews, 'updated_at') || rawPubTime;
    const modTime = rawModTime ? normalizeIsoDate(rawModTime, pubTime) : pubTime;
    const author = getField(targetNews, 'ceo_name') || getField(targetNews, 'author') || 'Editorial Team';
    const section = getField(targetNews, 'category') || 'General';
    const tags = Array.isArray(targetNews.tags) ? targetNews.tags : [];
    return [
      pubTime ? `<meta data-rh="true" property="article:published_time" content="${escapeHtml(pubTime)}">` : '',
      modTime ? `<meta data-rh="true" property="article:modified_time" content="${escapeHtml(modTime)}">` : '',
      author ? `<meta data-rh="true" property="article:author" content="${escapeHtml(author)}">` : '',
      section ? `<meta data-rh="true" property="article:section" content="${escapeHtml(section)}">` : '',
      ...tags.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => `<meta data-rh="true" property="article:tag" content="${escapeHtml(t.trim())}">`)
    ].filter(Boolean).join('\n    ');
  })();

  const faviconLinks = [
    `<link data-rh="true" rel="icon" type="image/x-icon" href="${escapeHtml(faviconIco)}">`,
    favicon48 ? `<link data-rh="true" rel="icon" type="image/png" sizes="48x48" href="${escapeHtml(favicon48)}">` : '',
    `<link data-rh="true" rel="icon" type="image/png" sizes="32x32" href="${escapeHtml(favicon32)}">`,
    `<link data-rh="true" rel="icon" type="image/png" sizes="16x16" href="${escapeHtml(favicon16)}">`,
    favicon192 ? `<link data-rh="true" rel="icon" type="image/png" sizes="192x192" href="${escapeHtml(favicon192)}">` : '',
    `<link data-rh="true" rel="apple-touch-icon" sizes="180x180" href="${escapeHtml(favicon180)}">`
  ].filter(Boolean).join('\n    ');

  if (pageType === 'gateway') {
    const noindexRule = 'noindex, nofollow, noarchive, nosnippet, noimageindex, notranslate';
    return `
    <title>${escapedTitle}</title>
    <meta name="description" content="Verification Portal">
    <meta data-rh="true" name="referrer" content="no-referrer">
    <meta data-rh="true" name="robots" content="${noindexRule}">
    <meta data-rh="true" name="googlebot" content="${noindexRule}">
    <meta data-rh="true" name="bingbot" content="${noindexRule}">
    <meta data-rh="true" name="slurp" content="${noindexRule}">
    <meta data-rh="true" name="baiduspider" content="${noindexRule}">
    <meta data-rh="true" name="yandex" content="${noindexRule}">
    <meta data-rh="true" name="duckduckbot" content="${noindexRule}">
    <meta data-rh="true" name="gptbot" content="${noindexRule}">
    <meta data-rh="true" name="claudebot" content="${noindexRule}">
    <meta data-rh="true" name="perplexitybot" content="${noindexRule}">
    ${faviconLinks}
  `;
  }

  const isHomePage = pageType === 'home';
  const shouldNoIndex = Boolean(isNotFound || isNoIndex);

  return `
    <title>${escapedTitle}</title>
    <meta name="description" content="${escapedDesc}">
    ${keywords ? `<meta name="keywords" content="${escapedKeywords}">` : ''}
    ${isHomePage ? `<meta data-rh="true" name="application-name" content="${resolvedSiteName}">` : ''}
    <meta data-rh="true" name="color-scheme" content="light dark">
    ${shouldNoIndex
      ? `<meta data-rh="true" name="robots" content="noindex, nofollow, noarchive, nosnippet">`
      : `<meta data-rh="true" name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">`
    }
    ${isHomePage ? `<meta data-rh="true" property="og:site_name" content="${resolvedSiteName}">` : ''}
    <meta data-rh="true" property="og:locale" content="en_IN">
    <meta data-rh="true" property="og:title" content="${escapedTitle}">
    <meta data-rh="true" property="og:description" content="${escapedDesc}">
    <meta data-rh="true" property="og:type" content="${ogType}">
    <meta data-rh="true" property="og:url" content="${canonicalUrl}">
    <meta data-rh="true" property="og:image" content="${escapeHtml(effectiveOgImage)}">
    <meta data-rh="true" property="og:image:secure_url" content="${escapeHtml(effectiveOgImage)}">
    <meta data-rh="true" property="og:image:type" content="${ogImageMimeType}">
    <meta data-rh="true" property="og:image:width" content="${ogImageWidth}">
    <meta data-rh="true" property="og:image:height" content="${ogImageHeight}">
    <meta data-rh="true" property="og:image:alt" content="${escapedTitle}">
    ${articleMetaTags}
    <meta data-rh="true" name="twitter:card" content="${twitterCardType}">
    <meta data-rh="true" name="twitter:url" content="${canonicalUrl}">
    <meta data-rh="true" name="twitter:title" content="${escapedTitle}">
    <meta data-rh="true" name="twitter:description" content="${escapedDesc}">
    <meta data-rh="true" name="twitter:image" content="${escapeHtml(effectiveOgImage)}">
    <meta data-rh="true" name="twitter:image:alt" content="${escapedTitle}">
    <meta data-rh="true" name="thumbnail" content="${escapeHtml(searchThumbnail)}">
    <meta data-rh="true" itemprop="image" content="${escapeHtml(searchThumbnail)}">
    <meta data-rh="true" itemprop="thumbnailUrl" content="${escapeHtml(searchThumbnail)}">
    <link data-rh="true" rel="image_src" href="${escapeHtml(searchThumbnail)}">
    ${!shouldNoIndex ? `<link data-rh="true" rel="canonical" href="${canonicalUrl}">` : ''}
    ${faviconLinks}
    ${isHomePage ? `<link data-rh="true" rel="manifest" href="/site.webmanifest">` : ''}
    ${(() => {
      if (targetApp && getField(targetApp, 'icon_url')) {
        return `<link rel="preload" as="image" href="${escapeHtml(getOptimizedImageUrl(getField(targetApp, 'icon_url'), 512))}" fetchpriority="high">`;
      }
      if (pageType === 'news' && targetNews) {
        const rawNewsHero = getField(targetNews, 'image') || getField(targetNews, 'image_url') || getField(targetNews, 'logo_url') || getField(targetNews, 'og_image_url');
        if (rawNewsHero) {
          const hero480 = escapeHtml(getOptimizedImageUrl(rawNewsHero, 480));
          const hero800 = escapeHtml(getOptimizedImageUrl(rawNewsHero, 800));
          const hero1200 = escapeHtml(getOptimizedImageUrl(rawNewsHero, 1200));
          return `<link rel="preload" as="image" href="${hero800}" imagesrcset="${hero480} 480w, ${hero800} 800w, ${hero1200} 1200w" imagesizes="(max-width: 640px) 100vw, 768px" fetchpriority="high">`;
        }
      }
      if (pageType === 'home' && settings && Array.isArray((settings as any).banners) && (settings as any).banners.length > 0 && ((settings as any).banners[0].image_url || (settings as any).banners[0].image)) {
        const rawBanner = (settings as any).banners[0].image_url || (settings as any).banners[0].image;
        const b400 = escapeHtml(getOptimizedImageUrl(rawBanner, 400));
        const b600 = escapeHtml(getOptimizedImageUrl(rawBanner, 600));
        const b800 = escapeHtml(getOptimizedImageUrl(rawBanner, 800));
        return `<link rel="preload" as="image" href="${b600}" imagesrcset="${b400} 400w, ${b600} 600w, ${b800} 800w" imagesizes="(max-width: 640px) 100vw, 800px" fetchpriority="high">`;
      }
      if (pageType === 'video' && effectiveOgImage) {
        return `<link rel="preload" as="image" href="${escapeHtml(effectiveOgImage)}" fetchpriority="high">`;
      }
      if (collectionItems && collectionItems.length > 0 && (getField(collectionItems[0], 'icon_url') || getField(collectionItems[0], 'image'))) {
        const firstIcon = getField(collectionItems[0], 'icon_url');
        const firstImg = firstIcon || getField(collectionItems[0], 'image');
        const preloadWidth = (firstIcon || pageType === 'home') ? 120 : 600;
        return `<link rel="preload" as="image" href="${escapeHtml(getOptimizedImageUrl(firstImg, preloadWidth))}" fetchpriority="high">`;
      }
      return '';
    })()}
    ${!shouldNoIndex ? jsonLdSchema : ''}
  `;
}

