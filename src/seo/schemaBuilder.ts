import { getField, stripHtml, optimizeImageUrl, normalizeSchemaCategory, getYoutubeThumbnail, normalizeIsoDate, cleanFaqQuestion, normalizeFileSize } from './utils';
import { fetchSEOReviewsForApp } from './reviewFallback';
import { formatPageTitle } from '../lib/seoUtils';

export interface BuildSchemaParams {
  pageType: 'home' | 'app' | 'news' | 'video' | 'static' | 'collection' | 'gateway' | '404';
  title: string;
  description: string;
  url: string;
  logoUrl: string;
  primaryImageUrl?: string;
  primaryImageWidth?: number;
  primaryImageHeight?: number;
  siteTitle: string;
  app?: any;
  newsItem?: any;
  videoItem?: any;
  settings?: any;
  collectionItems?: Array<{ name: string; url: string; image?: string; description?: string }>;
  breadcrumbItems?: Array<{ name: string; url: string }>;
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

export async function buildJsonLdSchema(params: BuildSchemaParams): Promise<string> {
  if (params.pageType === 'gateway' || params.pageType === '404') {
    return '';
  }

  const schemas: any[] = [];
  const hostOrigin = 'https://www.rummydex.com';

  if (params.pageType === 'app' && params.app) {
    const app = params.app;
    const name = getField(app, 'name');
    const category = normalizeSchemaCategory(getField(app, 'category'));
    const rawRating = getField(app, 'rating');
    const configuredRating = parseFloat(rawRating);
    const rawCount = getField(app, 'review_count') || getField(app, 'reviews') || '';
    const configuredCount = parseInt(String(rawCount).replace(/[^0-9]/g, ''), 10) || 0;
    
    // Align live rating and count with community reviews and AppDetails
    const appIdentifier = getField(app, 'id') || getField(app, 'slug');
    const appSlugField = getField(app, 'slug');
    const seoFeed = await fetchSEOReviewsForApp(appIdentifier, appSlugField, !isNaN(configuredRating) && configuredRating > 0 ? configuredRating : 4.5, name);
    const liveStats = seoFeed?.stats || null;
    
    const hasLiveReviews = Boolean(liveStats && Number(liveStats.totalReviews) > 0);
    const finalRating = hasLiveReviews
      ? Math.max(1.0, Math.min(5.0, Number(liveStats.averageRating)))
      : (!isNaN(configuredRating) && configuredRating > 0 ? Math.max(1.0, Math.min(5.0, configuredRating)) : 4.5);
    const clampedRating = Math.max(1.0, Math.min(5.0, finalRating));

    // Strictly real count of reviews present in Firebase / catalog
    const finalCount = hasLiveReviews 
      ? Number(liveStats.totalReviews) 
      : (configuredCount > 0 ? configuredCount : 0);

    const appRawIcon = getField(app, 'icon_url') || getField(app, 'og_image_url') || params.logoUrl;
    const appSquareIcon = optimizeImageUrl(appRawIcon, 512) || appRawIcon;
    const desc = cleanSeoDescription(getField(app, 'seo_description') || getField(app, 'meta_description') || stripHtml(getField(app, 'description_html')).substring(0, 160) || params.description);

    const rawCat = getField(app, 'category');
    const specificCat = rawCat ? rawCat.split(',').map((c: string) => c.trim()).filter((c: string) => c && c.toLowerCase() !== 'all apps' && c.toLowerCase() !== 'all' && c.toLowerCase() !== 'apps' && c.toLowerCase() !== 'general')[0] : '';
    const developer = getField(app, 'developer') || name || 'Official';
    const fileSize = normalizeFileSize(getField(app, 'file_size'), '45 MB');
    const version = getField(app, 'version') || '1.0';

    const appPageUrl = params.url || `${hostOrigin}/app/${getField(app, 'slug')}`;
    const ratingValue = parseFloat(clampedRating.toFixed(1));

    // Sample reviews for Rich Snippet compliance (strictly isolated to target app, max 10)
    const validAppKeys = new Set<string>(
      [String(getField(app, 'id') || '').toLowerCase().trim(), String(appSlugField || '').toLowerCase().trim()].filter(Boolean)
    );
    let validReviews: any[] = [];
    try {
      const feed = seoFeed || await fetchSEOReviewsForApp(appIdentifier, appSlugField, clampedRating, name);
      if (feed && Array.isArray(feed.reviews) && feed.reviews.length > 0) {
        validReviews = feed.reviews
          .filter((rev: any) => {
            if (!rev || stripHtml(rev.reviewText || rev.comment || '').trim().length < 3) return false;
            const rId = String(rev.appId || rev.app_id || '').toLowerCase().trim();
            const rSlug = String(rev.appSlug || '').toLowerCase().trim();
            if (validAppKeys.size > 0 && (rId || rSlug)) {
              if (rId && !validAppKeys.has(rId)) return false;
              if (rSlug && !validAppKeys.has(rSlug)) return false;
            }
            return true;
          })
          .slice(0, 10)
          .map((rev: any) => ({
            "@type": "Review",
            "author": {
              "@type": "Person",
              "name": (rev.userName || rev.username) ? String(rev.userName || rev.username).trim() : 'Verified Player'
            },
            "datePublished": ((rev.timestamp || rev.created_at) ? new Date(rev.timestamp || rev.created_at).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]),
            "reviewBody": stripHtml(rev.reviewText || rev.comment || '').trim(),
            "reviewRating": {
              "@type": "Rating",
              "ratingValue": Math.max(1, Math.min(5, Number(rev.rating) || 5)),
              "bestRating": 5,
              "worstRating": 1
            }
          }));
      }
    } catch (_) {}

    const validCount = Math.round(Math.max(finalCount, validReviews.length));

    // 1. Clean SoftwareApplication Schema (Google Software App Rich Results compliant, zero Merchant Listing / Product bloat)
    const softwareAppSchema: any = {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      "@id": `${appPageUrl}#software`,
      "name": name,
      "url": appPageUrl,
      "operatingSystem": "Android",
      "applicationCategory": category,
      "image": appSquareIcon,
      "description": desc,
      "fileSize": fileSize,
      "softwareVersion": version,
      "author": {
        "@type": "Organization",
        "name": developer
      },
      "publisher": {
        "@type": "Organization",
        "name": developer
      },
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "INR"
      }
    };

    if (validCount > 0) {
      softwareAppSchema["aggregateRating"] = {
        "@type": "AggregateRating",
        "ratingValue": ratingValue,
        "ratingCount": validCount,
        "bestRating": 5,
        "worstRating": 1
      };
    }

    if (validReviews.length > 0) {
      softwareAppSchema["review"] = validReviews;
    }

    const appScreenshots = getField(app, 'screenshots');
    if (Array.isArray(appScreenshots) && appScreenshots.length > 0) {
      softwareAppSchema["screenshot"] = appScreenshots.map((s: string) => optimizeImageUrl(s, 1024) || s);
    }

    schemas.push(softwareAppSchema);

    // 2. WebPage schema referencing the primary SoftwareApplication entity via @id and locking primaryImageOfPage + publisher to the specific app/developer
    schemas.push({
      "@context": "https://schema.org",
      "@type": "WebPage",
      "@id": `${appPageUrl}#webpage`,
      "url": appPageUrl,
      "name": params.title,
      "headline": params.title,
      "description": desc,
      "inLanguage": "en",
      "author": {
        "@type": "Organization",
        "name": developer
      },
      "publisher": {
        "@type": "Organization",
        "name": developer
      },
      "primaryImageOfPage": {
        "@type": "ImageObject",
        "@id": `${appPageUrl}#primaryimage`,
        "url": appSquareIcon,
        "contentUrl": appSquareIcon,
        "width": 512,
        "height": 512,
        "caption": `${name} app icon`
      },
      "image": {
        "@id": `${appPageUrl}#primaryimage`
      },
      "thumbnailUrl": appSquareIcon,
      "about": {
        "@id": `${appPageUrl}#software`
      },
      "mainEntity": {
        "@id": `${appPageUrl}#software`
      }
    });

    // 3. BreadcrumbList navigation schema
    const breadcrumbs: any[] = [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": hostOrigin
      }
    ];

    if (specificCat) {
      breadcrumbs.push({
        "@type": "ListItem",
        "position": 2,
        "name": specificCat,
        "item": `${hostOrigin}/category/${encodeURIComponent(specificCat.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))}`
      });
      breadcrumbs.push({
        "@type": "ListItem",
        "position": 3,
        "name": name,
        "item": `${hostOrigin}/app/${getField(app, 'slug')}`
      });
    } else {
      breadcrumbs.push({
        "@type": "ListItem",
        "position": 2,
        "name": name,
        "item": `${hostOrigin}/app/${getField(app, 'slug')}`
      });
    }

    schemas.push({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": breadcrumbs
    });

    // 4. FAQPage Schema when app has 1 or more valid Q&A items
    const rawFaqs = Array.isArray(app.faqs) ? app.faqs : [];
    const validFaqs = rawFaqs.filter((f: any) => f && f.question && f.answer && stripHtml(f.question).length > 0 && stripHtml(f.answer).length > 0);
    if (validFaqs.length > 0) {
      schemas.push({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": validFaqs.map((faq: any) => ({
          "@type": "Question",
          "name": cleanFaqQuestion(stripHtml(faq.question)) || stripHtml(faq.question),
          "acceptedAnswer": {
            "@type": "Answer",
            "text": stripHtml(faq.answer)
          }
        }))
      });
    }
  } else if (params.pageType === 'news' && params.newsItem) {
    const item = params.newsItem;
    const rawHeading = getField(item, 'title');
    const exactTitle = formatPageTitle(params.title || getField(item, 'seo_title') || getField(item, 'meta_title') || rawHeading, rawHeading);
    const desc = cleanSeoDescription(
      getField(item, 'seo_description') || 
      getField(item, 'meta_description') || 
      getField(item, 'description') || 
      params.description
    );
    const rawDatePublished = getField(item, 'published_at') || getField(item, 'publish_date') || getField(item, 'created_at') || getField(item, 'date') || '2026-09-01T00:00:00.000Z';
    const datePublished = normalizeIsoDate(rawDatePublished);
    const dateModified = normalizeIsoDate(getField(item, 'updated_at') || rawDatePublished, datePublished);
    const rawAuthorName = (getField(item, 'author') || getField(item, 'ceo_name') || 'Editorial Team').trim();
    const isGenericAuthor = /^(?:team|admin(?:\s+team)?|cto|editorial(?:\s+team)?|rummydex(?:\s+team|\s+editorial(?:\s+team)?)?|staff|system|official|content(?:\s+upload|\s+team)?|upload)$/i.test(rawAuthorName);
    const authorEntity = isGenericAuthor
      ? {
          "@type": "Organization",
          "name": "RummyDex Editorial Team",
          "url": `${hostOrigin}/about`
        }
      : {
          "@type": "Person",
          "name": rawAuthorName
        };

    const rawNewsImg = getField(item, 'og_image_url') || getField(item, 'image_url') || getField(item, 'logo_url') || params.logoUrl;
    const newsImg = optimizeImageUrl(rawNewsImg, 1200) || rawNewsImg;

    const newsSlugStr = getField(item, 'slug') || getField(item, 'id');
    const canonicalPageUrl = params.url || `${hostOrigin}/news/${newsSlugStr}`;
    const rawArticleBody = stripHtml(getField(item, 'content') || getField(item, 'description_html') || desc);

    schemas.push({
      "@context": "https://schema.org",
      "@type": ["NewsArticle", "Article"],
      "@id": `${canonicalPageUrl}#article`,
      "mainEntityOfPage": {
        "@type": "WebPage",
        "@id": `${canonicalPageUrl}#webpage`
      },
      "name": exactTitle,
      "headline": exactTitle,
      "description": desc,
      "articleBody": rawArticleBody,
      "image": [newsImg],
      "datePublished": datePublished,
      "dateModified": dateModified,
      "articleSection": getField(item, 'category') || 'General',
      "inLanguage": "en",
      "isAccessibleForFree": true,
      "author": authorEntity,
      "publisher": {
        "@type": "Organization",
        "name": params.siteTitle,
        "url": hostOrigin,
        "logo": {
          "@type": "ImageObject",
          "url": params.logoUrl
        }
      }
    });

    schemas.push({
      "@context": "https://schema.org",
      "@type": "WebPage",
      "@id": `${canonicalPageUrl}#webpage`,
      "url": canonicalPageUrl,
      "name": exactTitle,
      "headline": exactTitle,
      "description": desc,
      "inLanguage": "en",
      "primaryImageOfPage": {
        "@type": "ImageObject",
        "@id": `${canonicalPageUrl}#primaryimage`,
        "url": newsImg,
        "contentUrl": newsImg,
        "width": 1200,
        "height": 630,
        "caption": exactTitle
      },
      "image": {
        "@id": `${canonicalPageUrl}#primaryimage`
      },
      "thumbnailUrl": newsImg,
      "mainEntity": {
        "@id": `${canonicalPageUrl}#article`
      }
    });

    schemas.push({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        {
          "@type": "ListItem",
          "position": 1,
          "name": "Home",
          "item": hostOrigin
        },
        {
          "@type": "ListItem",
          "position": 2,
          "name": "News",
          "item": `${hostOrigin}/news`
        },
        {
          "@type": "ListItem",
          "position": 3,
          "name": rawHeading || exactTitle,
          "item": canonicalPageUrl
        }
      ]
    });
  } else if (params.pageType === 'video' && params.videoItem) {
    const v = params.videoItem;
    const vSlug = getField(v, 'slug') || getField(v, 'id');
    const canonicalVideoUrl = params.url || `${hostOrigin}/videos/${vSlug}`;
    const youtubeUrl = getField(v, 'youtube_url') || getField(v, 'video_url') || getField(v, 'url');
    const ytThumb = getYoutubeThumbnail(youtubeUrl);
    const m = youtubeUrl ? youtubeUrl.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:embed\/|v\/|shorts\/|live\/|watch\?v=|watch\?.+&v=))([^&?\s/]+)/) : null;
    const ytId = m && m[1] ? m[1] : '';
    const uploadDate = normalizeIsoDate(getField(v, 'updated_at') || getField(v, 'created_at') || getField(v, 'published_at') || getField(v, 'date'));
    const vTitle = getField(v, 'title') || params.title;
    const vDesc = getField(v, 'seo_description') || getField(v, 'meta_description') || getField(v, 'description') || vTitle;

    const rawCustomVideoThumb = (getField(v, 'og_image_url') || getField(v, 'thumbnail_url')).trim();
    const resolvedVideoThumb = rawCustomVideoThumb
      ? (optimizeImageUrl(rawCustomVideoThumb, 1200) || rawCustomVideoThumb)
      : (ytThumb || params.primaryImageUrl || params.logoUrl || `${hostOrigin}/logo.png`);
    const videoThumbIsSquare = !rawCustomVideoThumb && !ytThumb;

    schemas.push({
      "@context": "https://schema.org",
      "@type": "VideoObject",
      "@id": `${canonicalVideoUrl}#video`,
      "name": vTitle,
      "description": vDesc,
      "thumbnailUrl": [resolvedVideoThumb],
      "uploadDate": uploadDate,
      ...(youtubeUrl ? { "contentUrl": youtubeUrl } : {}),
      ...(ytId ? { "embedUrl": `https://www.youtube.com/embed/${ytId}` } : {}),
      "publisher": {
        "@type": "Organization",
        "@id": `${hostOrigin}/#organization`,
        "name": params.siteTitle || 'RummyDex',
        "url": hostOrigin,
        "logo": {
          "@type": "ImageObject",
          "url": params.logoUrl || `${hostOrigin}/logo.png`
        }
      }
    });

    schemas.push({
      "@context": "https://schema.org",
      "@type": "WebPage",
      "@id": `${canonicalVideoUrl}#webpage`,
      "url": canonicalVideoUrl,
      "name": params.title || vTitle,
      "headline": vTitle,
      "description": params.description || vDesc,
      "inLanguage": "en",
      "primaryImageOfPage": {
        "@type": "ImageObject",
        "@id": `${canonicalVideoUrl}#primaryimage`,
        "url": resolvedVideoThumb,
        "contentUrl": resolvedVideoThumb,
        "width": videoThumbIsSquare ? 512 : 1200,
        "height": videoThumbIsSquare ? 512 : 630,
        "caption": vTitle
      },
      "image": {
        "@id": `${canonicalVideoUrl}#primaryimage`
      },
      "thumbnailUrl": resolvedVideoThumb,
      "mainEntity": {
        "@id": `${canonicalVideoUrl}#video`
      }
    });

    schemas.push({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        {
          "@type": "ListItem",
          "position": 1,
          "name": "Home",
          "item": hostOrigin
        },
        {
          "@type": "ListItem",
          "position": 2,
          "name": "Videos",
          "item": `${hostOrigin}/videos`
        },
        {
          "@type": "ListItem",
          "position": 3,
          "name": vTitle,
          "item": canonicalVideoUrl
        }
      ]
    });
  } else if (params.pageType === 'collection') {
    const colImgUrl = params.primaryImageUrl || params.logoUrl || `${hostOrigin}/logo.png`;
    const colImgW = params.primaryImageWidth || 512;
    const colImgH = params.primaryImageHeight || 512;
    const collectionSchema: any = {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      "@id": `${params.url}#webpage`,
      "name": params.title,
      "headline": params.title,
      "description": params.description,
      "url": params.url,
      "inLanguage": "en",
      "primaryImageOfPage": {
        "@type": "ImageObject",
        "@id": `${params.url}#primaryimage`,
        "url": colImgUrl,
        "contentUrl": colImgUrl,
        "width": colImgW,
        "height": colImgH,
        "caption": params.title
      },
      "image": {
        "@id": `${params.url}#primaryimage`
      },
      "thumbnailUrl": colImgUrl
    };

    if (params.collectionItems && params.collectionItems.length > 0) {
      const itemListObj = {
        "@type": "ItemList",
        "@id": `${params.url}#itemlist`,
        "name": params.title,
        "itemListElement": params.collectionItems.map((item, idx) => ({
          "@type": "ListItem",
          "position": idx + 1,
          "name": item.name,
          "url": item.url,
          ...(item.image ? { "image": item.image } : {}),
          ...(item.description ? { "description": item.description } : {})
        }))
      };
      collectionSchema.mainEntity = itemListObj;
    }
    schemas.push(collectionSchema);

    if (params.breadcrumbItems && params.breadcrumbItems.length > 0) {
      schemas.push({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": params.breadcrumbItems.map((b, idx) => ({
          "@type": "ListItem",
          "position": idx + 1,
          "name": b.name,
          "item": b.url
        }))
      });
    }
  } else if (params.pageType === 'home') {
    const resolvedOrgLogo = params.logoUrl || `${hostOrigin}/logo.png`;
    const homePrimaryImg = params.primaryImageUrl || resolvedOrgLogo;
    const homePrimaryW = params.primaryImageWidth || 512;
    const homePrimaryH = params.primaryImageHeight || 512;
    const orgLogoObject = {
      "@type": "ImageObject",
      "@id": `${hostOrigin}/#logo`,
      "url": resolvedOrgLogo,
      "contentUrl": resolvedOrgLogo,
      "width": 512,
      "height": 512,
      "caption": params.siteTitle || 'RummyDex'
    };
    const homePrimaryImageObject = {
      "@type": "ImageObject",
      "@id": `${hostOrigin}/#primaryimage`,
      "url": homePrimaryImg,
      "contentUrl": homePrimaryImg,
      "width": homePrimaryW,
      "height": homePrimaryH,
      "caption": params.title || params.siteTitle || 'RummyDex'
    };

    schemas.push({
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${hostOrigin}/#website`,
      "url": hostOrigin,
      "name": params.siteTitle,
      "description": params.description,
      "inLanguage": "en",
      "image": homePrimaryImageObject,
      "potentialAction": {
        "@type": "SearchAction",
        "target": `${hostOrigin}/?q={search_term_string}`,
        "query-input": "required name=search_term_string"
      },
      "publisher": {
        "@type": "Organization",
        "@id": `${hostOrigin}/#organization`,
        "name": params.siteTitle,
        "url": hostOrigin,
        "logo": orgLogoObject
      }
    });

    // Dedicated top-level Organization schema
    schemas.push({
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": `${hostOrigin}/#organization`,
      "name": params.siteTitle || 'RummyDex',
      "url": hostOrigin,
      "logo": orgLogoObject,
      "image": orgLogoObject,
      "description": params.description || 'Premium Transparency Directory for Rummy & Gaming Apps'
    });

    // Dedicated Home WebPage schema locking primaryImageOfPage + thumbnailUrl directly to the exact Website Logo / Site OG Image
    schemas.push({
      "@context": "https://schema.org",
      "@type": "WebPage",
      "@id": `${hostOrigin}/#webpage`,
      "url": `${hostOrigin}/`,
      "name": params.title || params.siteTitle,
      "headline": params.title || params.siteTitle,
      "description": params.description,
      "inLanguage": "en",
      "isPartOf": {
        "@id": `${hostOrigin}/#website`
      },
      "about": {
        "@id": `${hostOrigin}/#organization`
      },
      "primaryImageOfPage": homePrimaryImageObject,
      "image": {
        "@id": `${hostOrigin}/#primaryimage`
      },
      "thumbnailUrl": homePrimaryImg
    });
  } else {
    // Static pages (/about, /contact, /terms, /privacy, /faq, /developers, etc.):
    // Emit WebPage schema with exact page title/headline, primaryImageOfPage + BreadcrumbList
    const staticImgUrl = params.primaryImageUrl || params.logoUrl || `${hostOrigin}/logo.png`;
    const staticImgW = params.primaryImageWidth || 512;
    const staticImgH = params.primaryImageHeight || 512;
    schemas.push({
      "@context": "https://schema.org",
      "@type": "WebPage",
      "@id": `${params.url}#webpage`,
      "url": params.url,
      "name": params.title,
      "headline": params.title,
      "description": params.description,
      "inLanguage": "en",
      "primaryImageOfPage": {
        "@type": "ImageObject",
        "@id": `${params.url}#primaryimage`,
        "url": staticImgUrl,
        "contentUrl": staticImgUrl,
        "width": staticImgW,
        "height": staticImgH,
        "caption": params.title
      },
      "image": {
        "@id": `${params.url}#primaryimage`
      },
      "thumbnailUrl": staticImgUrl,
      "isPartOf": {
        "@type": "WebSite",
        "@id": `${hostOrigin}/#website`,
        "name": params.siteTitle || 'RummyDex',
        "url": hostOrigin
      }
    });

    if (params.breadcrumbItems && params.breadcrumbItems.length > 0) {
      schemas.push({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": params.breadcrumbItems.map((b, i) => ({
          "@type": "ListItem",
          "position": i + 1,
          "name": b.name,
          "item": b.url
        }))
      });
    } else if (params.url && params.url !== hostOrigin && params.url !== `${hostOrigin}/`) {
      schemas.push({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": hostOrigin },
          { "@type": "ListItem", "position": 2, "name": params.title, "item": params.url }
        ]
      });
    }

    // On /about, also emit the Organization schema for brand verification
    if (params.url && /\/about\/?$/i.test(params.url)) {
      const aboutLogoUrl = params.logoUrl || `${hostOrigin}/logo.png`;
      const aboutLogoObj = {
        "@type": "ImageObject",
        "@id": `${hostOrigin}/#logo`,
        "url": aboutLogoUrl,
        "contentUrl": aboutLogoUrl,
        "width": 512,
        "height": 512,
        "caption": params.siteTitle || 'RummyDex'
      };
      schemas.push({
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${hostOrigin}/#organization`,
        "name": params.siteTitle || 'RummyDex',
        "url": hostOrigin,
        "logo": aboutLogoObj,
        "image": aboutLogoObj,
        "description": params.description || 'Premium Transparency Directory for Rummy & Gaming Apps'
      });
    }
  }

  return schemas.map(s => `<script type="application/ld+json" data-rh="true">${JSON.stringify(s).replace(/</g, '\\u003c')}</script>`).join('\n');
}
