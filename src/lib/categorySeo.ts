export const HOME_MAX_APPS = 100;

export interface CategorySeoConfig {
  meta_title?: string;
  meta_description?: string;
  heading?: string;
  explanation?: string;
  seo_keywords?: string;
}

export interface CategorySummaryItem {
  name: string;
  slug: string;
  count: number;
}

export const EXCLUDED_CATEGORY_TOKENS = new Set([
  'all apps',
  'all',
  'home',
  'apps',
  'top charts',
  'categories',
  'general',
]);

export function normalizeCategorySlug(raw?: string): string {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function isExcludedCategoryName(raw?: string): boolean {
  const lower = String(raw || '').trim().toLowerCase();
  return !lower || EXCLUDED_CATEGORY_TOKENS.has(lower);
}

export function matchesCategoryFilter(appCategory: string | undefined, targetNameOrSlug: string): boolean {
  const targetSlug = normalizeCategorySlug(targetNameOrSlug);
  if (!targetSlug || !appCategory) return false;
  const parts = String(appCategory)
    .split(',')
    .map((p) => normalizeCategorySlug(p))
    .filter(Boolean);
  return parts.some((cSlug) => cSlug === targetSlug || cSlug.includes(targetSlug) || targetSlug.includes(cSlug));
}

export function resolveCategoryLabel(
  rawSlugOrName: string,
  configuredCategories?: string[],
  apps?: Array<{ category?: string }>
): string {
  const targetSlug = normalizeCategorySlug(rawSlugOrName);
  if (!targetSlug) return '';

  if (Array.isArray(configuredCategories)) {
    for (const cat of configuredCategories) {
      if (typeof cat === 'string' && !isExcludedCategoryName(cat) && normalizeCategorySlug(cat) === targetSlug) {
        return cat.trim();
      }
    }
  }

  if (Array.isArray(apps)) {
    for (const app of apps) {
      const rawCat = typeof app?.category === 'string' ? app.category : '';
      if (!rawCat) continue;
      for (const part of rawCat.split(',')) {
        const trimmed = part.trim();
        if (trimmed && !isExcludedCategoryName(trimmed) && normalizeCategorySlug(trimmed) === targetSlug) {
          return trimmed;
        }
      }
    }
  }

  return targetSlug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function sanitizeCategorySeoMap(raw: any): Record<string, CategorySeoConfig> {
  const result: Record<string, CategorySeoConfig> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;

  for (const [key, val] of Object.entries(raw)) {
    const slug = normalizeCategorySlug(key);
    if (!slug || !val || typeof val !== 'object' || Array.isArray(val)) continue;
    const entry = val as Record<string, any>;

    const cleaned: CategorySeoConfig = {};
    if (typeof entry.meta_title === 'string' && entry.meta_title.trim()) {
      cleaned.meta_title = entry.meta_title.trim().slice(0, 200);
    }
    if (typeof entry.meta_description === 'string' && entry.meta_description.trim()) {
      cleaned.meta_description = entry.meta_description.trim().slice(0, 500);
    }
    if (typeof entry.heading === 'string' && entry.heading.trim()) {
      cleaned.heading = entry.heading.trim().slice(0, 180);
    }
    if (typeof entry.explanation === 'string' && entry.explanation.trim()) {
      cleaned.explanation = entry.explanation.trim().slice(0, 12000);
    }
    if (typeof entry.seo_keywords === 'string' && entry.seo_keywords.trim()) {
      cleaned.seo_keywords = entry.seo_keywords.trim().slice(0, 400);
    }

    if (Object.keys(cleaned).length > 0) {
      result[slug] = cleaned;
    }
  }

  return result;
}

export function getCategorySeo(settings: any, nameOrSlug: string): CategorySeoConfig | null {
  const map = settings?.category_seo;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return null;

  const targetSlug = normalizeCategorySlug(nameOrSlug);
  if (!targetSlug) return null;

  let rawEntry: any = map[targetSlug];
  if (!rawEntry) {
    for (const [k, v] of Object.entries(map)) {
      if (normalizeCategorySlug(k) === targetSlug) {
        rawEntry = v;
        break;
      }
    }
  }

  if (!rawEntry || typeof rawEntry !== 'object') return null;

  const normalized: CategorySeoConfig = {
    meta_title: typeof rawEntry.meta_title === 'string' ? rawEntry.meta_title.trim() : undefined,
    meta_description: typeof rawEntry.meta_description === 'string' ? rawEntry.meta_description.trim() : undefined,
    heading: typeof rawEntry.heading === 'string' ? rawEntry.heading.trim() : undefined,
    explanation: typeof rawEntry.explanation === 'string' ? rawEntry.explanation.trim() : undefined,
    seo_keywords: typeof rawEntry.seo_keywords === 'string' ? rawEntry.seo_keywords.trim() : undefined,
  };

  if (
    !normalized.meta_title &&
    !normalized.meta_description &&
    !normalized.heading &&
    !normalized.explanation &&
    !normalized.seo_keywords
  ) {
    return null;
  }

  return normalized;
}

export function buildCategoryTitle(catLabel: string, seo: CategorySeoConfig | null): string {
  if (seo?.meta_title) return seo.meta_title;
  return `${catLabel} - Download & Reviews`;
}

export function buildCategoryDescription(catLabel: string, seo: CategorySeoConfig | null): string {
  if (seo?.meta_description) return seo.meta_description;
  return `Explore top ${catLabel}, verified reviews, download ratings, and bonus updates.`;
}

export function buildCategoryHeading(catLabel: string, seo: CategorySeoConfig | null): string {
  if (seo?.heading) return seo.heading;
  return /apps$/i.test(catLabel.trim()) ? `${catLabel.trim()} & Reviews` : `${catLabel.trim()} Apps & Reviews`;
}

function escapeBasicHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatCategoryExplanationHtml(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  // If Admin entered valid structural HTML blocks, preserve them for downstream sanitization
  const hasHtmlBlocks = /<\s*(p|div|h[1-6]|ul|ol|li|strong|em|b|i|br|a|blockquote)\b/i.test(trimmed);
  if (hasHtmlBlocks) {
    return trimmed;
  }

  // Otherwise format plain text paragraphs cleanly into HTML paragraphs
  const paragraphs = trimmed
    .split(/\r?\n\s*\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  return paragraphs
    .map((p) => `<p>${escapeBasicHtml(p).replace(/\r?\n/g, '<br />')}</p>`)
    .join('');
}

export function getCategorySummaryList(
  apps: Array<{ category?: string }>,
  configuredCategories?: string[]
): CategorySummaryItem[] {
  const labelBySlug = new Map<string, string>();
  const orderedSlugs: string[] = [];

  if (Array.isArray(configuredCategories)) {
    for (const rawCat of configuredCategories) {
      const cat = String(rawCat || '').trim();
      if (isExcludedCategoryName(cat)) continue;
      const slug = normalizeCategorySlug(cat);
      if (!slug) continue;
      if (!labelBySlug.has(slug)) {
        labelBySlug.set(slug, cat);
        orderedSlugs.push(slug);
      }
    }
  }

  if (Array.isArray(apps)) {
    for (const app of apps) {
      const rawCat = String(app?.category || '').trim();
      if (!rawCat) continue;
      for (const part of rawCat.split(',')) {
        const cat = part.trim();
        if (isExcludedCategoryName(cat)) continue;
        const slug = normalizeCategorySlug(cat);
        if (!slug) continue;
        if (!labelBySlug.has(slug)) {
          labelBySlug.set(slug, cat);
          orderedSlugs.push(slug);
        }
      }
    }
  }

  const safeApps = Array.isArray(apps) ? apps : [];
  return orderedSlugs
    .map((slug) => {
      const count = safeApps.filter((a) => matchesCategoryFilter(a?.category, slug)).length;
      return {
        name: labelBySlug.get(slug) || slug,
        slug,
        count,
      };
    })
    .filter((item) => item.count > 0 || (Array.isArray(configuredCategories) && configuredCategories.some((c) => normalizeCategorySlug(c) === item.slug)));
}
