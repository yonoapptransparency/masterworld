import React, { useEffect } from 'react';
import { useData } from '../contexts/DataContextPublic';
import { getCleanCanonicalUrl, formatPageTitle } from '../lib/seoUtils';
import { getOgImageUrl, getOptimizedImageUrl, getImageMimeType, resolveSiteOgImage, resolveSiteFavicons, isExplicitWidescreenOgUrl, ensureAbsoluteUrl } from '../seo/utils';

interface MetaProps {
  title?: string;
  description?: string;
  keywords?: string;
  image?: string;
  isCustomWidescreenOg?: boolean;
  url?: string;
  type?: 'website' | 'article' | 'profile';
  publishedTime?: string;
  modifiedTime?: string;
  author?: string;
  section?: string;
  tags?: string[];
  canonical?: string;
  schema?: any;
  breadcrumbSchema?: any;
  videoSchema?: any;
  noindex?: boolean;
}

const INITIAL_SSR_PATH =
  typeof window !== 'undefined'
    ? (window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/')
    : '/';

const Meta: React.FC<MetaProps> = ({
  title,
  description,
  keywords,
  image,
  isCustomWidescreenOg = false,
  url,
  type = 'website',
  publishedTime,
  modifiedTime,
  author,
  section,
  tags,
  canonical,
  schema,
  breadcrumbSchema,
  videoSchema,
  noindex = false
}) => {
  const { settings } = useData();
  const siteTitle = settings?.site_title || 'RummyDex';
  const fullTitle = formatPageTitle(title, '');
  const metaDescription = description || settings?.meta_description || '';
  const metaKeywords = keywords || settings?.seo_keywords || '';
  
  const origin = 'https://www.rummydex.com';
  const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/';
  const isAppRoute = currentPath.startsWith('/app/');
  const siteOgInfo = resolveSiteOgImage(settings, origin);
  const siteFavicons = resolveSiteFavicons(settings, origin);

  let metaImage = siteOgInfo.url;
  let searchThumbnail = siteOgInfo.url;
  let ogWidth = String(siteOgInfo.width);
  let ogHeight = String(siteOgInfo.height);

  if (image && String(image).trim()) {
    const rawPerPageImg = String(image).trim();
    const absPerPageImg = ensureAbsoluteUrl(rawPerPageImg, origin);
    if (absPerPageImg) {
      const shouldUseWidescreen = Boolean(
        isCustomWidescreenOg ||
        type === 'article' ||
        isExplicitWidescreenOgUrl(absPerPageImg) ||
        absPerPageImg.includes('img.youtube.com')
      );
      if (isAppRoute && !isCustomWidescreenOg && !isExplicitWidescreenOgUrl(absPerPageImg)) {
        const squareApp = getOptimizedImageUrl(absPerPageImg, 512);
        metaImage = squareApp;
        searchThumbnail = squareApp;
        ogWidth = '512';
        ogHeight = '512';
      } else if (type === 'article') {
        metaImage = getOgImageUrl(absPerPageImg, origin, true);
        searchThumbnail = getOptimizedImageUrl(absPerPageImg, 1200);
        ogWidth = '1200';
        ogHeight = '630';
      } else if (shouldUseWidescreen) {
        metaImage = absPerPageImg.includes('img.youtube.com') ? absPerPageImg : getOgImageUrl(absPerPageImg, origin, false);
        searchThumbnail = metaImage;
        ogWidth = '1200';
        ogHeight = '630';
      } else {
        const squareImg = getOptimizedImageUrl(absPerPageImg, 512);
        metaImage = squareImg;
        searchThumbnail = squareImg;
        ogWidth = '512';
        ogHeight = '512';
      }
    }
  }
  const canonicalUrl = getCleanCanonicalUrl(canonical || url, currentPath);
  const metaUrl = getCleanCanonicalUrl(url || canonical, currentPath);

  const cleanPathLower = currentPath.toLowerCase().replace(/\/+$/, '') || '/';
  const isDisallowedPrefix = 
    cleanPathLower.startsWith('/s/') ||
    cleanPathLower.startsWith('/dl/') ||
    cleanPathLower.startsWith('/out/') ||
    cleanPathLower.startsWith('/gateway/') ||
    cleanPathLower.startsWith('/info/') ||
    cleanPathLower.startsWith('/moreinfo/') ||
    cleanPathLower.startsWith('/moredetail/') ||
    cleanPathLower.startsWith('/download/') ||
    cleanPathLower.startsWith('/admin') ||
    cleanPathLower.startsWith('/login') ||
    cleanPathLower.startsWith('/masterworld') ||
    cleanPathLower === '/safety' ||
    cleanPathLower === '/safety-status';

  const isIndexable = !noindex && !isDisallowedPrefix;
  const robotsDirective = isIndexable 
    ? "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" 
    : "noindex, nofollow, noarchive, nosnippet, noimageindex, notranslate";

  useEffect(() => {
    if (typeof document === 'undefined') return;

    // 1. Update document title only if changed and purge any duplicate title elements
    if (document.title !== fullTitle) {
      document.title = fullTitle;
    }
    const extraTitles = document.head.querySelectorAll('title');
    if (extraTitles.length > 1) {
      extraTitles.forEach((titleEl, idx) => {
        if (idx > 0) titleEl.remove();
      });
    }

    // Helper to update exactly ONE meta tag in document.head and purge any duplicates (checking both name and property)
    const setMetaTag = (attrName: 'name' | 'property', attrVal: string, contentVal: string) => {
      const targetContent = contentVal || '';
      const allMatches = document.head.querySelectorAll(
        `meta[${attrName}="${attrVal}" i], meta[${attrName === 'name' ? 'property' : 'name'}="${attrVal}" i]`
      );
      let primaryMeta: HTMLMetaElement | null = null;
      
      allMatches.forEach((el, index) => {
        if (index === 0) {
          primaryMeta = el as HTMLMetaElement;
        } else {
          el.remove(); // Purge duplicate copies
        }
      });

      if (!primaryMeta) {
        primaryMeta = document.createElement('meta');
        primaryMeta.setAttribute(attrName, attrVal);
        primaryMeta.setAttribute('content', targetContent);
        document.head.appendChild(primaryMeta);
        return;
      }
      if (primaryMeta.getAttribute(attrName) !== attrVal) {
        primaryMeta.setAttribute(attrName, attrVal);
      }
      if (primaryMeta.getAttribute('content') !== targetContent) {
        primaryMeta.setAttribute('content', targetContent);
      }
    };

    // 2. Standard Meta Tags
    setMetaTag('name', 'description', metaDescription);
    if (metaKeywords) {
      setMetaTag('name', 'keywords', metaKeywords);
    } else {
      // Cleanly remove any keywords from previous pages if this page specifies none
      document.head.querySelectorAll('meta[name="keywords" i], meta[property="keywords" i]').forEach(el => el.remove());
    }
    setMetaTag('name', 'robots', robotsDirective);
    setMetaTag('name', 'googlebot', robotsDirective);
    setMetaTag('name', 'bingbot', robotsDirective);

    if (!isIndexable) {
      setMetaTag('name', 'slurp', robotsDirective);
      setMetaTag('name', 'baiduspider', robotsDirective);
      setMetaTag('name', 'yandex', robotsDirective);
      setMetaTag('name', 'duckduckbot', robotsDirective);
      setMetaTag('name', 'gptbot', robotsDirective);
      setMetaTag('name', 'claudebot', robotsDirective);
      setMetaTag('name', 'perplexitybot', robotsDirective);
      setMetaTag('name', 'referrer', 'no-referrer');

      // Purge all SEO, Canonical, OpenGraph, Twitter, and Schema.org JSON-LD tags on gateway/noindex routes
      document.head.querySelectorAll('link[rel="canonical" i], link[rel="image_src" i]').forEach(el => el.remove());
      document.head.querySelectorAll('meta[property^="og:" i], meta[property^="article:" i], meta[name^="twitter:" i], meta[name="thumbnail" i], meta[itemprop]').forEach(el => el.remove());
      document.head.querySelectorAll('script[type="application/ld+json"]').forEach(el => el.remove());
      return;
    }

    // 3. Strict Single Canonical Tag Enforcement in <head>
    const allCanonicals = document.head.querySelectorAll('link[rel="canonical" i]');
    let headCanonical: HTMLLinkElement | null = null;
    allCanonicals.forEach((linkEl, index) => {
      if (index === 0) {
        headCanonical = linkEl as HTMLLinkElement;
      } else {
        linkEl.remove();
      }
    });

    if (headCanonical) {
      if ((headCanonical as HTMLLinkElement).getAttribute('href') !== canonicalUrl) {
        (headCanonical as HTMLLinkElement).setAttribute('href', canonicalUrl);
      }
    } else {
      const link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      link.setAttribute('href', canonicalUrl);
      document.head.appendChild(link);
    }

    // 4. Strict Single Image Source Link Tag Enforcement
    const allImageLinks = document.head.querySelectorAll('link[rel="image_src" i]');
    let headImageLink: HTMLLinkElement | null = null;
    allImageLinks.forEach((linkEl, index) => {
      if (index === 0) {
        headImageLink = linkEl as HTMLLinkElement;
      } else {
        linkEl.remove();
      }
    });
    const isAppPage = currentPath.startsWith('/app/');
    const resolvedSiteName = siteTitle || 'RummyDex';

    if (searchThumbnail) {
      if (headImageLink) {
        if ((headImageLink as HTMLLinkElement).getAttribute('href') !== searchThumbnail) {
          (headImageLink as HTMLLinkElement).setAttribute('href', searchThumbnail);
        }
      } else {
        const link = document.createElement('link');
        link.setAttribute('rel', 'image_src');
        link.setAttribute('href', searchThumbnail);
        document.head.appendChild(link);
      }
    } else if (headImageLink) {
      (headImageLink as HTMLLinkElement).remove();
    }

    // 4b. Sync Google Search & Browser Favicons cleanly with Admin's logo_url / favicon_url
    const syncLinkIcon = (rel: string, sizes: string | null, href: string, mimeType?: string) => {
      if (!href) return;
      const selector = sizes
        ? `link[rel="${rel}" i][sizes="${sizes}" i]`
        : `link[rel="${rel}" i]:not([sizes])`;
      let linkEl = document.head.querySelector(selector) as HTMLLinkElement | null;
      if (!linkEl) {
        linkEl = document.createElement('link');
        linkEl.setAttribute('rel', rel);
        if (mimeType) linkEl.setAttribute('type', mimeType);
        if (sizes) linkEl.setAttribute('sizes', sizes);
        linkEl.setAttribute('href', href);
        document.head.appendChild(linkEl);
      } else if (linkEl.getAttribute('href') !== href) {
        linkEl.setAttribute('href', href);
      }
    };
    syncLinkIcon('icon', null, siteFavicons.faviconIco, 'image/x-icon');
    syncLinkIcon('icon', '48x48', siteFavicons.favicon48, 'image/png');
    syncLinkIcon('icon', '32x32', siteFavicons.favicon32, 'image/png');
    syncLinkIcon('icon', '16x16', siteFavicons.favicon16, 'image/png');
    syncLinkIcon('icon', '192x192', siteFavicons.favicon192, 'image/png');
    syncLinkIcon('apple-touch-icon', '180x180', siteFavicons.favicon180);

    // 5. OpenGraph Tags
    setMetaTag('property', 'og:type', type);
    setMetaTag('property', 'og:url', metaUrl);
    setMetaTag('property', 'og:title', fullTitle);
    setMetaTag('property', 'og:description', metaDescription);
    setMetaTag('property', 'og:image', metaImage);
    setMetaTag('property', 'og:image:secure_url', metaImage);
    setMetaTag('property', 'og:image:type', getImageMimeType(metaImage));
    setMetaTag('property', 'og:image:width', ogWidth);
    setMetaTag('property', 'og:image:height', ogHeight);
    setMetaTag('property', 'og:image:alt', fullTitle);
    if (cleanPathLower === '/') {
      setMetaTag('property', 'og:site_name', resolvedSiteName);
      setMetaTag('name', 'application-name', resolvedSiteName);
    } else {
      document.head.querySelectorAll('meta[property="og:site_name" i], meta[name="og:site_name" i], meta[name="application-name" i], meta[property="application-name" i], link[rel="manifest" i]').forEach(el => el.remove());
    }
    setMetaTag('property', 'og:locale', 'en_IN');

    // 6. Article Metadata vs General Website Isolation
    if (type === 'article') {
      if (publishedTime) setMetaTag('property', 'article:published_time', publishedTime);
      if (modifiedTime) setMetaTag('property', 'article:modified_time', modifiedTime);
      if (author) setMetaTag('property', 'article:author', author);
      if (section) setMetaTag('property', 'article:section', section);
      
      // Purge old article:tag elements before re-injecting fresh ones
      document.head.querySelectorAll('meta[property="article:tag" i]').forEach(el => el.remove());
      if (tags && tags.length > 0) {
        tags.forEach(t => {
          if (t && t.trim()) {
            const m = document.createElement('meta');
            m.setAttribute('property', 'article:tag');
            m.setAttribute('content', t.trim());
            document.head.appendChild(m);
          }
        });
      }
    } else {
      // Purge all article:* metadata so article tags never leak into app or store catalog pages
      document.head.querySelectorAll('meta[property^="article:" i]').forEach(el => el.remove());
    }

    // 7. Twitter Card & Search Thumbnail Tags
    const isSquareCard = ogWidth === '512' && ogHeight === '512';
    setMetaTag('name', 'twitter:card', isSquareCard ? 'summary' : 'summary_large_image');
    document.head.querySelectorAll('meta[name="twitter:site" i], meta[name="twitter:creator" i]').forEach(el => el.remove());
    setMetaTag('name', 'twitter:url', metaUrl);
    setMetaTag('name', 'twitter:title', fullTitle);
    setMetaTag('name', 'twitter:description', metaDescription);
    setMetaTag('name', 'twitter:image', metaImage);
    setMetaTag('name', 'twitter:image:alt', fullTitle);
    setMetaTag('name', 'thumbnail', searchThumbnail);
    setMetaTag('itemprop' as any, 'image', searchThumbnail);
    setMetaTag('itemprop' as any, 'thumbnailUrl', searchThumbnail);

    // 8. Schema.org JSON-LD Structured Data in <head>
    const parsedOgW = Number(ogWidth) || 512;
    const parsedOgH = Number(ogHeight) || 512;
    const enrichPageSchema = (item: any) => {
      if (!item || typeof item !== 'object') return item;
      const rawType = item['@type'];
      const types = Array.isArray(rawType) ? rawType : [rawType];
      const isPageNode = types.some((t: any) => t === 'WebPage' || t === 'CollectionPage' || t === 'AboutPage' || t === 'ContactPage' || t === 'FAQPage');
      if (!isPageNode || item.primaryImageOfPage || !metaImage) return item;
      const baseId = item.url || canonicalUrl;
      return {
        ...item,
        primaryImageOfPage: {
          "@type": "ImageObject",
          "@id": `${baseId}#primaryimage`,
          "url": metaImage,
          "contentUrl": metaImage,
          "width": parsedOgW,
          "height": parsedOgH,
          "caption": item.name || fullTitle || siteTitle
        },
        image: item.image || { "@id": `${baseId}#primaryimage` },
        thumbnailUrl: item.thumbnailUrl || metaImage
      };
    };

    const schemasToInject: any[] = [];
    if (schema) {
      if (Array.isArray(schema)) schemasToInject.push(...schema.map(enrichPageSchema));
      else schemasToInject.push(enrichPageSchema(schema));
    }
    if (breadcrumbSchema) schemasToInject.push(breadcrumbSchema);
    if (videoSchema) schemasToInject.push(videoSchema);

    if (currentPath === '/' && !schema) {
      const orgLogoObj = {
        "@type": "ImageObject",
        "@id": `${origin}/#logo`,
        "url": siteOgInfo.logoUrl,
        "contentUrl": siteOgInfo.logoUrl,
        "width": 512,
        "height": 512,
        "caption": siteTitle
      };
      const primaryImgObj = {
        "@type": "ImageObject",
        "@id": `${origin}/#primaryimage`,
        "url": metaImage,
        "contentUrl": metaImage,
        "width": parsedOgW,
        "height": parsedOgH,
        "caption": fullTitle || siteTitle
      };
      schemasToInject.push({
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        "name": siteTitle,
        "url": origin,
        "description": metaDescription,
        "inLanguage": "en",
        "image": primaryImgObj,
        "potentialAction": {
          "@type": "SearchAction",
          "target": `${origin}/?q={search_term_string}`,
          "query-input": "required name=search_term_string"
        },
        "publisher": {
          "@type": "Organization",
          "@id": `${origin}/#organization`,
          "name": siteTitle,
          "url": origin,
          "logo": orgLogoObj
        }
      });
      schemasToInject.push({
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": siteTitle,
        "url": origin,
        "logo": orgLogoObj,
        "image": orgLogoObj,
        "description": metaDescription
      });
      schemasToInject.push({
        "@context": "https://schema.org",
        "@type": "WebPage",
        "@id": `${origin}/#webpage`,
        "url": `${origin}/`,
        "name": fullTitle || siteTitle,
        "headline": fullTitle || siteTitle,
        "description": metaDescription,
        "inLanguage": "en",
        "isPartOf": { "@id": `${origin}/#website` },
        "about": { "@id": `${origin}/#organization` },
        "primaryImageOfPage": primaryImgObj,
        "image": { "@id": `${origin}/#primaryimage` },
        "thumbnailUrl": metaImage
      });
    } else if (currentPath !== '/' && !schema && isIndexable) {
      schemasToInject.push({
        "@context": "https://schema.org",
        "@type": "WebPage",
        "@id": `${canonicalUrl}#webpage`,
        "url": canonicalUrl,
        "name": fullTitle,
        "headline": fullTitle,
        "description": metaDescription,
        "inLanguage": "en",
        "primaryImageOfPage": {
          "@type": "ImageObject",
          "@id": `${canonicalUrl}#primaryimage`,
          "url": metaImage,
          "contentUrl": metaImage,
          "width": parsedOgW,
          "height": parsedOgH,
          "caption": fullTitle
        },
        "image": { "@id": `${canonicalUrl}#primaryimage` },
        "thumbnailUrl": metaImage,
        "isPartOf": {
          "@type": "WebSite",
          "@id": `${origin}/#website`,
          "name": siteTitle,
          "url": origin
        }
      });
      if (!breadcrumbSchema) {
        schemasToInject.push({
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Home", "item": origin },
            { "@type": "ListItem", "position": 2, "name": fullTitle, "item": canonicalUrl }
          ]
        });
      }
    }

    // Update schema scripts when new schemas are provided, or purge stale SPA route schemas
    const normalizedCurrentPath = (currentPath || '/').toLowerCase().replace(/\/+$/, '') || '/';
    const isInitialSsrRoute = normalizedCurrentPath === INITIAL_SSR_PATH;

    if (schemasToInject.length > 0) {
      const existingServerSchemas = document.head.querySelectorAll('script[type="application/ld+json"][data-rh="true"]');
      const hasDynamicSchemas = document.head.querySelectorAll('script[type="application/ld+json"][data-dynamic-schema="true"]').length > 0;

      // Non-destructive initial hydration check:
      // ONLY on the exact initial SSR route (never after navigating away, e.g. /app/:slug -> /),
      // keep the server's pre-rendered JSON-LD intact if it matches this route's canonical URL.
      let keepServerSchemas = false;
      if (isInitialSsrRoute && existingServerSchemas.length > 0 && !hasDynamicSchemas) {
        const combinedServerJson = Array.from(existingServerSchemas).map(s => s.textContent || '').join(' ');
        if (combinedServerJson.includes(canonicalUrl)) {
          keepServerSchemas = true;
        }
      }

      if (!keepServerSchemas) {
        const allSchemaScripts = document.head.querySelectorAll('script[type="application/ld+json"]');
        allSchemaScripts.forEach((s) => s.remove());

        schemasToInject.forEach((s) => {
          const script = document.createElement('script');
          script.type = 'application/ld+json';
          script.setAttribute('data-dynamic-schema', 'true');
          script.textContent = JSON.stringify(s);
          document.head.appendChild(script);
        });
      }
    } else {
      // On SPA navigation to routes without explicit component-level schema props,
      // preserve SSR schemas only on the initial SSR route; purge stale route-specific schemas on transitions.
      const allSchemaScripts = document.head.querySelectorAll('script[type="application/ld+json"]');
      allSchemaScripts.forEach((s) => {
        const text = s.textContent || '';
        const isServerSchemaForCurrentRoute = isInitialSsrRoute && s.hasAttribute('data-rh') && text.includes(canonicalUrl);
        if (!isServerSchemaForCurrentRoute) {
          s.remove();
        }
      });
    }
  }, [
    fullTitle, 
    metaDescription, 
    metaKeywords, 
    robotsDirective, 
    canonicalUrl, 
    metaUrl, 
    type, 
    publishedTime, 
    modifiedTime, 
    author, 
    section, 
    tags, 
    metaImage,
    searchThumbnail,
    ogWidth,
    ogHeight,
    siteOgInfo.logoUrl,
    siteFavicons.faviconIco,
    siteFavicons.favicon16,
    siteFavicons.favicon32,
    siteFavicons.favicon48,
    siteFavicons.favicon180,
    siteFavicons.favicon192,
    siteTitle, 
    schema, 
    breadcrumbSchema, 
    videoSchema, 
    currentPath, 
    origin
  ]);

  return null;
};

export default Meta;
