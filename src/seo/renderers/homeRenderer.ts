import { getField, optimizeImageUrl, cleanFaqQuestion } from '../utils';
import { escapeHtml, sanitizeHtml } from './common';
import { isAppComingSoon, normalizeBannerLink } from '../../lib/utilsPublic';
import {
  HOME_MAX_APPS,
  normalizeCategorySlug,
  getCategorySeo,
  buildCategoryHeading,
  formatCategoryExplanationHtml,
  getCategorySummaryList,
} from '../../lib/categorySeo';

export function renderCategoryTabs(settings: any, activeTabLabel: string = 'All Apps'): string {
  const rawCategories = Array.isArray(settings?.categories) && settings.categories.length > 0
    ? settings.categories
    : ['All Apps', 'Games', 'Apps', 'Entertainment'];

  const withHome = rawCategories.some((c: string) => {
    const l = c.toLowerCase();
    return l === 'all' || l === 'all apps' || l === 'home' || l === 'apps';
  }) ? rawCategories : ['All Apps', ...rawCategories];

  const seen = new Set<string>();
  const categories = withHome.filter((tab: string) => {
    const lower = String(tab || '').toLowerCase();
    if (!lower || seen.has(lower)) return false;
    seen.add(lower);
    return true;
  });

  const getTabHref = (tab: string): string => {
    const lower = tab.toLowerCase().trim();
    if (lower === 'all apps' || lower === 'all' || lower === 'home' || lower === 'apps') {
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
  };

  const activeLower = activeTabLabel.toLowerCase().trim();

  return `
    <div class="mb-2.5 sticky top-[42px] xxs:top-[46px] xs:top-[50px] sm:top-16 z-40 bg-[var(--bg-primary)]/95 backdrop-blur-xs border-b border-zinc-200/70 dark:border-white/[0.07] py-1.5 sm:py-2 px-0">
      <div class="flex overflow-x-auto no-scrollbar gap-1.5 sm:gap-2">
        ${categories.map((c: string) => {
          const isActive = c.toLowerCase().trim() === activeLower;
          const link = getTabHref(c);
          return `<a href="${link}"${isActive ? ' aria-current="page"' : ''} class="whitespace-nowrap shrink-0 min-h-[34px] sm:min-h-[38px] px-3 xs:px-3.5 sm:px-4 py-1.5 text-xs sm:text-[13px] font-semibold transition-colors rounded-full border no-underline inline-flex items-center justify-center cursor-pointer ${isActive ? 'bg-blue-600 text-white border-blue-600 shadow-xs' : 'bg-zinc-100/90 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200/80 dark:border-white/10 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'}">${escapeHtml(c)}</a>`;
        }).join('')}
      </div>
    </div>
  `;
}

export function renderFilterBar(activeTabLabel: string = 'All Apps', totalCount?: number, hideHeading: boolean = false): string {
  const activeLower = activeTabLabel.toLowerCase().trim();
  if (activeLower === 'categories') return '';

  const isHomeTab =
    activeLower === 'all apps' ||
    activeLower === 'all' ||
    activeLower === 'home' ||
    activeLower === 'apps';

  const showLeftBlock = !isHomeTab && (!hideHeading || typeof totalCount === 'number');

  return `
    <div class="px-0 mb-2.5 xs:mb-3.5 mt-0.5 flex flex-wrap items-center gap-2 xs:gap-3 ${showLeftBlock ? 'justify-between' : 'justify-end'}">
      ${showLeftBlock ? (
        hideHeading
          ? `<span class="text-xs font-medium text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">${typeof totalCount === 'number' ? `Showing ${totalCount} ${totalCount === 1 ? 'app' : 'apps'}` : ''}</span>`
          : `
            <div class="flex items-baseline gap-2 min-w-0">
              <h2 class="text-base xs:text-lg font-bold text-zinc-900 dark:text-zinc-100 m-0 truncate">${escapeHtml(activeLower === 'top charts' ? 'Top Charts' : activeTabLabel)}</h2>
              ${typeof totalCount === 'number' ? `<span class="text-xs font-medium text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">· ${totalCount} ${totalCount === 1 ? 'app' : 'apps'}</span>` : ''}
            </div>
          `
      ) : ''}
      <div class="flex items-center gap-2 xs:gap-2.5 flex-wrap">
        <div class="relative">
          <div class="flex items-center gap-1 xs:gap-1.5 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-white/10 rounded-xl px-2.5 xs:px-3 py-1.5 min-h-[34px] text-[11px] xs:text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer select-none whitespace-nowrap">
            <span class="flex items-center gap-1">
              <svg width="14" height="14" class="w-3 h-3 xs:w-3.5 xs:h-3.5 fill-amber-400 text-amber-400 shrink-0" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
              <span>Rating: All</span>
            </span>
            <svg width="14" height="14" class="w-3 h-3 xs:w-3.5 xs:h-3.5 text-zinc-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
          </div>
        </div>
        <div class="relative">
          <div class="flex items-center gap-1 xs:gap-1.5 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-white/10 rounded-xl px-2.5 xs:px-3 py-1.5 min-h-[34px] text-[11px] xs:text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer select-none whitespace-nowrap">
            <span class="flex items-center gap-1">
              <svg width="14" height="14" class="w-3 h-3 xs:w-3.5 xs:h-3.5 text-blue-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/></svg>
              <span>Recommended</span>
            </span>
            <svg width="14" height="14" class="w-3 h-3 xs:w-3.5 xs:h-3.5 text-zinc-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderAppListRow(app: any, i: number, hasBanner: boolean = false): string {
  const name = getField(app, 'name');
  const slug = getField(app, 'slug');
  const category = getField(app, 'category', 'Game');
  const ratingRaw = getField(app, 'rating', '5.0');
  const ratingVal = typeof ratingRaw === 'number' ? ratingRaw : (parseFloat(String(ratingRaw)) || 5.0);
  const rating = ratingVal.toFixed(1);
  const rawIcon = getField(app, 'icon_url') || '/logo.png';
  const icon = optimizeImageUrl(rawIcon, 120);
  const isNew = app.is_new === true || (app.is_new && app.is_new.booleanValue === true);
  const isHot = app.is_hot === true || (app.is_hot && app.is_hot.booleanValue === true);
  const isVerified = getField(app, 'safety_status', 'Verified') === 'Verified';
  const isActuallyComingSoon = isAppComingSoon(app);
  const isEagerItem = i < 4;
  const imgPriorityAttr = i === 0 && !hasBanner
    ? 'loading="eager" fetchpriority="high"'
    : isEagerItem
      ? 'loading="eager"'
      : 'loading="lazy" fetchpriority="low"';
  const visibilityClass = i < 8 ? 'z-1' : 'z-1 [content-visibility:auto] [contain-intrinsic-size:auto_84px]';

  return `
    <div class="relative group ${visibilityClass}">
      <a href="/app/${encodeURIComponent(slug)}" class="flex items-center gap-1.5 xxs:gap-2 xs:gap-2.5 sm:gap-4 py-1.5 xxs:py-2 pl-1 pr-8 xxs:pr-9 xs:py-2.5 xs:pl-2 xs:pr-12 sm:pl-4 sm:pr-14 sm:py-3.5 mb-0 sm:mb-2 hover:bg-black/5 dark:hover:bg-white/5 transition-colors duration-200 rounded-xl sm:rounded-2xl relative active:bg-black/5 dark:active:bg-white/5 w-full" title="${escapeHtml(name)}">
        <div class="w-3.5 xxs:w-4 xs:w-5 sm:w-7 text-[11px] xxs:text-xs xs:text-[14px] sm:text-[17px] font-black text-zinc-400 dark:text-zinc-500 text-center shrink-0">
          ${i + 1}
        </div>
        <div class="relative w-[52px] h-[52px] xxs:w-[60px] xxs:h-[60px] xs:w-[72px] xs:h-[72px] sm:w-[88px] sm:h-[88px] shrink-0">
          <div class="w-full h-full rounded-[14px] xxs:rounded-[16px] xs:rounded-[18px] sm:rounded-[22px] overflow-hidden bg-zinc-100 dark:bg-zinc-800 shadow-sm border border-black/5 dark:border-white/10 relative z-10 transition-transform group-hover:-translate-y-0.5 duration-300">
            <img src="${escapeHtml(icon)}" ${imgPriorityAttr} decoding="async" width="88" height="88" class="w-full h-full object-cover block" alt="${escapeHtml(name)} app icon"/>
          </div>
          ${isHot && isNew ? `<div class="absolute -top-1.5 -right-2 z-20 pointer-events-none"><span class="inline-flex items-center rounded-[6px] xs:rounded-[8px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.18)] font-black text-[7px] xxs:text-[8px] xs:text-[9px] sm:text-[10px] uppercase tracking-wider block"><span class="bg-[#d32f2f] text-white px-1 xs:px-1.5 py-0.5">HOT</span><span class="bg-[#008738] text-white px-1 xs:px-1.5 py-0.5">NEW</span></span></div>` : isHot ? `<div class="absolute -top-1.5 -right-2 z-20 pointer-events-none"><span class="bg-[#d32f2f] text-white text-[7px] xxs:text-[8px] xs:text-[9px] sm:text-[10px] font-black px-1.5 xs:px-2 py-0.5 rounded-[6px] xs:rounded-[10px] shadow-[0_2px_8px_rgba(0,0,0,0.15)] uppercase tracking-wider block">HOT</span></div>` : isNew ? `<div class="absolute -top-1.5 -right-2 z-20 pointer-events-none"><span class="bg-[#008738] text-white text-[7px] xxs:text-[8px] xs:text-[9px] sm:text-[10px] font-black px-1.5 xs:px-2 py-0.5 rounded-[6px] xs:rounded-[10px] shadow-[0_2px_8px_rgba(0,0,0,0.15)] uppercase tracking-wider block">NEW</span></div>` : ''}
        </div>
        <div class="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
          <h3 class="font-semibold text-xs xxs:text-sm xs:text-base sm:text-[17px] tracking-tight text-zinc-900 dark:text-zinc-100 truncate w-full">${escapeHtml(name)}</h3>
          <div class="text-[10px] xxs:text-[11px] xs:text-xs sm:text-[13px] font-normal text-zinc-500 dark:text-zinc-400 truncate">${escapeHtml(category)}</div>
          <div class="flex items-center gap-1 text-[9px] xxs:text-[10px] xs:text-[11px] sm:text-xs font-semibold text-zinc-500 dark:text-zinc-400 mt-0.5">
            <span>${rating}</span>
            <svg width="12" height="12" class="w-2.5 h-2.5 xs:w-3 xs:h-3 fill-current text-zinc-400" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
            ${isVerified ? `<svg width="12" height="12" class="w-2.5 h-2.5 xs:w-3 xs:h-3 text-blue-500 shrink-0 ml-0.5 xs:ml-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>` : ''}
          </div>
        </div>
        ${isActuallyComingSoon ? `<div class="shrink-0 pr-1"><div class="bg-orange-500/10 text-orange-600 dark:text-orange-400 px-1.5 xxs:px-2 xs:px-3 py-0.5 xs:py-1 text-[8px] xxs:text-[9px] xs:text-[11px] font-black rounded-full tracking-wider">SOON</div></div>` : ''}
        <div class="absolute bottom-0 right-4 left-[70px] xxs:left-[80px] xs:left-[96px] sm:left-[144px] border-b border-black/5 dark:border-white/5 opacity-50 transition-opacity group-hover:opacity-0"></div>
      </a>
      <div class="absolute right-1 xs:right-2 sm:right-4 top-1/2 -translate-y-1/2 z-20">
        <button type="button" aria-expanded="false" aria-haspopup="true" class="p-1.5 xs:p-2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 rounded-full transition-all cursor-pointer relative" aria-label="More options">
          <svg width="16" height="16" class="w-3.5 h-3.5 xs:w-4 xs:h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>
        </button>
      </div>
    </div>
  `;
}

function renderCaughtUp(count: number): string {
  return `
    <div class="pt-4 pb-2 flex flex-col items-center justify-center text-center">
      <div class="flex items-center gap-3 w-full max-w-xs justify-center mb-1">
        <div class="h-px flex-1 bg-slate-200 dark:bg-zinc-800"></div>
        <span class="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
          You're all caught up
        </span>
        <div class="h-px flex-1 bg-slate-200 dark:bg-zinc-800"></div>
      </div>
      <p class="text-xs text-slate-400 dark:text-zinc-600">
        Showing all ${count} verified applications
      </p>
    </div>
  `;
}

export function renderHome(apps: any[], settings: any, _news: any[], _videos: any[], pageNum: number = 1): string {
  const siteTitle = getField(settings, 'site_title') || 'RummyDex';
  const heroVisible = settings?.hero_title_visible !== false;
  const heroText = getField(settings, 'hero_title_text') || '';
  const heroSubtitle = getField(settings, 'hero_title_subtitle') || '';
  const bannerItems = settings?.banners || [];

  const allSorted = [...apps].sort((a, b) => {
    const rawA = parseInt(getField(a, 'serial_number', '999999'), 10);
    const rawB = parseInt(getField(b, 'serial_number', '999999'), 10);
    const sa = !isNaN(rawA) && rawA > 0 ? rawA : 999999;
    const sb = !isNaN(rawB) && rawB > 0 ? rawB : 999999;
    return sa - sb;
  });

  const sorted = allSorted.slice(0, HOME_MAX_APPS);
  const overflowCount = Math.max(0, allSorted.length - HOME_MAX_APPS);

  const pageSize = 24;
  const totalPages = Math.ceil(sorted.length / pageSize) || 1;
  const currentPage = Math.max(1, Math.min(pageNum, totalPages));
  const startIndex = (currentPage - 1) * pageSize;
  const pageApps = sorted.slice(startIndex, startIndex + pageSize);

  const hasBanner = Array.isArray(bannerItems) && bannerItems.length > 0;
  const appsHtml = pageApps.map((app, idx) => renderAppListRow(app, startIndex + idx, hasBanner)).join('');

  const newApps = sorted.filter(a => a.is_new === true || (a.is_new && a.is_new.booleanValue === true));
  let newAdditionsHtml = '';
  if (newApps.length > 0) {
    newAdditionsHtml = `
      <aside data-nosnippet class="px-0">
        <h2 class="text-base xxs:text-lg xs:text-xl font-bold ${hasBanner ? 'mt-1.5 xs:mt-2.5 mb-2 xs:mb-3' : 'mt-3 xs:mt-5 mb-2.5 xs:mb-4'} text-zinc-900 dark:text-zinc-100 flex items-center px-0">
          New Additions <svg width="20" height="20" class="w-4 h-4 xs:w-5 xs:h-5 text-blue-500 fill-blue-500/20 ml-1.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><path d="m9 12 2 2 4-4"/></svg>
        </h2>
        <div class="flex overflow-x-auto gap-2 xxs:gap-2.5 xs:gap-3.5 sm:gap-4 px-2 xxs:px-3 xs:px-4 sm:px-1 pt-1.5 pb-2 mb-2 scrollbar-none snap-x snap-mandatory scroll-smooth -mx-2 xxs:-mx-3 xs:-mx-4 sm:-mx-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          ${newApps.slice(0, 10).map((app, index) => {
            const nSlug = getField(app, 'slug');
            const nName = getField(app, 'name');
            const nIcon = optimizeImageUrl(getField(app, 'icon_url'), 120);
            const nIsHot = app.is_hot === true || (app.is_hot && app.is_hot.booleanValue === true);
            const nIsNew = app.is_new === true || (app.is_new && app.is_new.booleanValue === true);
            const nPriorityAttr = index === 0 && !hasBanner
              ? 'loading="eager" fetchpriority="high"'
              : index < 4
                ? 'loading="eager"'
                : 'loading="lazy" fetchpriority="low"';
            return `
              <div class="flex-none w-[64px] xxs:w-[74px] xs:w-[88px] sm:w-[104px] snap-start">
                <a href="/app/${encodeURIComponent(nSlug)}" class="flex flex-col gap-1 xxs:gap-1.5 xs:gap-2 group" title="${escapeHtml(nName)}">
                  <div class="relative w-full aspect-square">
                    <div class="w-full h-full rounded-[14px] xxs:rounded-[16px] xs:rounded-[20px] sm:rounded-[24px] overflow-hidden bg-zinc-100 dark:bg-zinc-800 border border-black/5 dark:border-white/10 shadow-sm group-hover:shadow-[0_8px_20px_-8px_rgba(0,0,0,0.1)] transition-all">
                      <img src="${escapeHtml(nIcon)}" ${nPriorityAttr} decoding="async" width="104" height="104" class="w-full h-full object-cover group-hover:-translate-y-0.5 transition-transform duration-300 block" alt="${escapeHtml(nName)}"/>
                    </div>
                    ${nIsHot && nIsNew ? `<div class="absolute -top-1.5 -right-1.5 z-20 pointer-events-none"><span class="inline-flex items-center rounded-[6px] xs:rounded-[8px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.18)] font-black text-[7px] xs:text-[8px] sm:text-[9px] uppercase tracking-wider block"><span class="bg-[#d32f2f] text-white px-1 xs:px-1.5 py-0.5">HOT</span><span class="bg-[#008738] text-white px-1 xs:px-1.5 py-0.5">NEW</span></span></div>` : nIsHot ? `<div class="absolute -top-1.5 -right-1.5 z-20 pointer-events-none"><span class="bg-[#d32f2f] text-white text-[7px] xs:text-[8px] sm:text-[9px] font-black px-1.5 py-0.5 rounded-[6px] xs:rounded-[8px] shadow-[0_2px_8px_rgba(0,0,0,0.15)] uppercase tracking-wider block">HOT</span></div>` : `<div class="absolute -top-1.5 -right-1.5 z-20 pointer-events-none"><span class="bg-[#008738] text-white text-[7px] xs:text-[8px] sm:text-[9px] font-black px-1.5 py-0.5 rounded-[6px] xs:rounded-[8px] shadow-[0_2px_8px_rgba(0,0,0,0.15)] uppercase tracking-wider block">NEW</span></div>`}
                  </div>
                  <div class="px-0.5 text-center"><h3 class="text-[9px] xs:text-[10px] sm:text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate">${escapeHtml(nName)}</h3></div>
                </a>
              </div>
            `;
          }).join('')}
        </div>
      </aside>
    `;
  }

  let featuredBannerHtml = '';
  if (hasBanner) {
    const rawBannerImg = bannerItems[0]?.image_url || bannerItems[0]?.image || '';
    const bannerSrc = optimizeImageUrl(rawBannerImg, 900);
    const bannerSrcSet = rawBannerImg ? `${escapeHtml(optimizeImageUrl(rawBannerImg, 480))} 480w, ${escapeHtml(optimizeImageUrl(rawBannerImg, 800))} 800w, ${escapeHtml(optimizeImageUrl(rawBannerImg, 1200))} 1200w` : '';
    const bannerTitle = String(bannerItems[0]?.title || '').trim();
    const bannerSubtitle = String(bannerItems[0]?.subtitle || '').trim();
    const hasMetaText = Boolean(bannerTitle || bannerSubtitle);
    const { href: resolvedBannerHref } = normalizeBannerLink(bannerItems[0]?.link);
    const dotsHtml = bannerItems.length > 1 ? `
      <div class="absolute bottom-1.5 right-2 sm:bottom-2.5 sm:right-6 flex items-center gap-1 bg-black/45 backdrop-blur-xs border border-white/15 rounded-full px-1.5 py-1 z-10">
        ${bannerItems.map((_: any, dotIdx: number) => `
          <button type="button" class="group/dot focus:outline-none cursor-pointer p-0.5" aria-label="Go to slide ${dotIdx + 1}">
            <div class="h-1.5 rounded-full transition-all duration-300 ${dotIdx === 0 ? 'w-[14px] bg-white' : 'w-[5px] bg-white/45 group-hover/dot:bg-white/75'}"></div>
          </button>
        `).join('')}
      </div>
    ` : '';

    featuredBannerHtml = `
      <div data-nosnippet class="w-full relative px-0 sm:px-4 max-w-4xl mx-auto mt-1 mb-1.5 xs:mb-2 sm:mb-2.5 group/carousel select-none">
        <div class="w-full overflow-hidden rounded-2xl sm:rounded-[20px] shadow-md sm:border border-zinc-200/70 dark:border-zinc-800/80 bg-zinc-900/10 dark:bg-zinc-950/60 relative aspect-[16/7] max-h-[340px]">
          <div class="flex h-full w-full">
            <a href="${escapeHtml(resolvedBannerHref)}" class="h-full w-full block flex-shrink-0">
              <div class="w-full h-full relative overflow-hidden select-none pointer-events-none">
                <img src="${escapeHtml(bannerSrc)}" ${bannerSrcSet ? `srcset="${bannerSrcSet}" sizes="(max-width: 640px) 100vw, 864px"` : ''} alt="${escapeHtml(bannerTitle || 'Featured banner')}" width="1200" height="525" loading="eager" fetchpriority="high" decoding="async" class="absolute inset-0 w-full h-full object-cover object-center pointer-events-none"/>
                ${hasMetaText ? `
                  <div class="absolute bottom-1.5 left-1.5 sm:bottom-2.5 sm:left-2.5 z-10 max-w-[58%] sm:max-w-[44%] bg-black/55 backdrop-blur-xs border border-white/15 rounded-lg px-2 py-1 sm:px-2.5 sm:py-1.5 shadow-sm">
                    <div class="flex items-center gap-1 min-w-0">
                      <svg width="12" height="12" class="w-2.5 h-2.5 sm:w-3 sm:h-3 text-amber-300 fill-amber-300 shrink-0" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/></svg>
                      ${bannerTitle ? `<h3 class="text-white text-[9.5px] xs:text-[10.5px] sm:text-xs font-extrabold tracking-tight leading-tight truncate text-left">${escapeHtml(bannerTitle)}</h3>` : ''}
                    </div>
                    ${bannerSubtitle ? `<p class="text-white/90 text-[7.5px] xs:text-[8.5px] sm:text-[10px] font-medium leading-tight truncate text-left mt-0.5">${escapeHtml(bannerSubtitle)}</p>` : ''}
                  </div>
                ` : ''}
              </div>
            </a>
          </div>
        </div>
        ${dotsHtml}
      </div>
    `;
  }

  const categoryTabsHtml = renderCategoryTabs(settings, 'All Apps');
  const filterBarHtml = renderFilterBar('All Apps', sorted.length);

  const heroStyle = getField(settings, 'hero_title_style') || 'modern';
  const heroColor = getField(settings, 'hero_title_color') || 'classic-dark';
  let heroStyleClasses = 'font-sans font-black tracking-tight text-center leading-none text-base xs:text-xl sm:text-2xl md:text-3xl lg:text-4xl';
  if (heroStyle === 'modern') {
    heroStyleClasses = 'font-sans font-black uppercase text-center tracking-tighter leading-none text-base xs:text-xl sm:text-3xl md:text-4xl';
  } else if (heroStyle === 'serif') {
    heroStyleClasses = 'font-serif font-black text-center italic leading-tight text-base xs:text-xl sm:text-2xl md:text-3xl lg:text-4xl';
  } else if (heroStyle === 'mono') {
    heroStyleClasses = 'font-mono font-extrabold uppercase text-center tracking-tight leading-none text-sm xs:text-lg sm:text-2xl md:text-3xl';
  }

  let heroColorClasses = 'text-zinc-900 dark:text-white';
  let heroGlowClasses = 'bg-zinc-500/15 dark:bg-zinc-700/15';
  let heroBarClasses = '';
  if (heroColor === 'emerald-indigo') {
    heroColorClasses = 'text-emerald-600 dark:text-emerald-400';
    heroGlowClasses = 'bg-emerald-500/30 dark:bg-indigo-500/15';
    heroBarClasses = 'bg-gradient-to-r from-emerald-400 to-indigo-500';
  } else if (heroColor === 'neon-sky') {
    heroColorClasses = 'text-cyan-600 dark:text-cyan-400';
    heroGlowClasses = 'bg-cyan-500/30 dark:bg-blue-500/15';
    heroBarClasses = 'bg-gradient-to-r from-cyan-400 to-blue-500';
  } else if (heroColor === 'sunset-fire') {
    heroColorClasses = 'text-orange-600 dark:text-orange-500';
    heroGlowClasses = 'bg-amber-500/30 dark:bg-rose-500/15';
    heroBarClasses = 'bg-gradient-to-r from-amber-400 to-rose-500';
  } else if (heroColor === 'cosmic-purple') {
    heroColorClasses = 'text-fuchsia-600 dark:text-fuchsia-400';
    heroGlowClasses = 'bg-pink-500/30 dark:bg-purple-500/15';
    heroBarClasses = 'bg-gradient-to-r from-pink-400 to-purple-500';
  }

  const cleanHeroSubtitle = heroSubtitle.replace(/^[\u200B-\u200D\uFEFF]+/, '').trim();
  const heroHtml = (heroVisible && (heroText || cleanHeroSubtitle)) ? `
    <div class="w-full relative py-1 sm:py-1.5 px-4 overflow-hidden flex flex-col items-center justify-center text-center my-0">
      <div class="absolute inset-0 pointer-events-none flex items-center justify-center -z-10 overflow-hidden">
        <div class="w-[200px] sm:w-[300px] h-[100px] sm:h-[150px] rounded-full blur-[40px] sm:blur-[60px] mix-blend-multiply dark:mix-blend-screen opacity-8 transition-colors duration-500 ${heroGlowClasses}"></div>
      </div>
      <div class="max-w-4xl mx-auto flex flex-col items-center justify-center gap-1">
        <h1 class="${heroStyleClasses} ${heroColorClasses} select-text block max-w-3xl">
          ${escapeHtml(heroText)}
        </h1>
        ${cleanHeroSubtitle ? `<p class="text-[9px] sm:text-[10px] font-bold tracking-[0.18em] text-zinc-600 dark:text-zinc-400 uppercase max-w-2xl select-text pt-0.5 leading-tight">${escapeHtml(cleanHeroSubtitle)}</p>` : ''}
        <div class="h-[2px] w-12 rounded-full mt-1 bg-zinc-200 dark:bg-zinc-800 transition-all duration-300 ${heroBarClasses}"></div>
      </div>
    </div>
  ` : `<h1 class="sr-only">${escapeHtml(siteTitle)}</h1>`;

  const remainingApps = sorted.slice(pageSize);
  const fullDirectoryHtml = remainingApps.length > 0 ? `
    <nav aria-label="Complete Application Directory" data-nosnippet class="mt-8 pt-6 border-t border-black/5 dark:border-white/5 px-2 max-w-5xl mx-auto">
      <h2 class="text-xs font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 mb-3">More Applications in Catalog (${remainingApps.length})</h2>
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 text-xs">
        ${remainingApps.map((app) => {
          const rSlug = getField(app, 'slug');
          const rName = getField(app, 'name');
          return `<a href="/app/${encodeURIComponent(rSlug)}" class="px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 hover:bg-blue-50 dark:hover:bg-blue-950/30 border border-zinc-200/60 dark:border-zinc-800/60 text-zinc-700 dark:text-zinc-300 hover:text-blue-600 dark:hover:text-blue-400 font-medium truncate no-underline transition-colors">${escapeHtml(rName)}</a>`;
        }).join('')}
      </div>
    </nav>
  ` : '';

  const categorySummaries = overflowCount > 0 ? getCategorySummaryList(allSorted, settings?.categories) : [];
  const categoryOverflowHtml = overflowCount > 0 ? `
    <nav aria-label="Explore more apps by category" class="mt-6 px-2 max-w-5xl mx-auto">
      <div class="rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/80 dark:bg-zinc-900/60 p-4 sm:p-5">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 class="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">Explore More Apps by Category</h2>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Top ${HOME_MAX_APPS} apps are shown on Home. Browse all ${allSorted.length} apps across categories.</p>
          </div>
          <a href="/categories" class="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline no-underline shrink-0">View All Categories &rarr;</a>
        </div>
        <div class="flex flex-wrap gap-2">
          ${categorySummaries.map((cat) => `
            <a href="/category/${encodeURIComponent(cat.slug)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200/80 dark:border-white/10 hover:border-blue-500/40 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:text-blue-600 dark:hover:text-blue-400 no-underline transition-colors">
              <span>${escapeHtml(cat.name)}</span>
              ${cat.count > 0 ? `<span class="text-[11px] font-medium text-zinc-400 dark:text-zinc-500 tabular-nums">(${cat.count})</span>` : ''}
            </a>
          `).join('')}
        </div>
      </div>
    </nav>
  ` : '';

  const validFaqs = Array.isArray(settings?.website_faqs)
    ? settings.website_faqs.filter((f: any) => f && f.question && f.answer)
    : [];

  return `
    <div class="select-none min-h-screen">
      ${heroHtml}
      ${featuredBannerHtml}
      ${newAdditionsHtml}
      ${categoryTabsHtml}
      ${filterBarHtml}

      <div class="px-0 sm:px-1">
        <div class="space-y-2">
          ${appsHtml}
        </div>
      </div>

      ${totalPages > 1 ? `
        <nav aria-label="Catalog pagination" class="h-[72px] flex items-center justify-center gap-2">
          ${currentPage > 1 ? `<a href="${currentPage === 2 ? '/' : `/?page=${currentPage - 1}`}" class="px-3.5 py-1.5 rounded-xl border border-black/10 dark:border-white/10 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition">Previous</a>` : ''}
          <span class="text-xs text-zinc-500 font-medium px-2">Page ${currentPage} of ${totalPages}</span>
          ${currentPage < totalPages ? `<a href="/?page=${currentPage + 1}" class="px-3.5 py-1.5 rounded-xl border border-black/10 dark:border-white/10 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition">Next</a>` : ''}
        </nav>
      ` : ''}

      ${currentPage === totalPages && sorted.length > 0 ? renderCaughtUp(sorted.length) : ''}

      ${categoryOverflowHtml}

      ${fullDirectoryHtml}

      ${validFaqs.length > 0 ? `
        <section aria-labelledby="home-faq-heading" class="mt-10 sm:mt-14 mb-8 px-2 max-w-5xl mx-auto w-full select-none">
          <div class="bg-zinc-50/80 dark:bg-[#080c18]/80 border border-zinc-200/80 dark:border-white/[0.08] rounded-2xl sm:rounded-3xl p-4 sm:p-7 shadow-xs backdrop-blur-xs">
            <div class="flex items-center justify-between mb-5 sm:mb-7 pb-3.5 border-b border-zinc-200/80 dark:border-white/[0.08]">
              <div class="flex items-center gap-2.5 sm:gap-3">
                <div class="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 text-blue-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                  <svg width="20" height="20" class="w-4 h-4 sm:w-5 sm:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>
                </div>
                <div>
                  <h2 id="home-faq-heading" class="text-base sm:text-lg font-bold text-zinc-900 dark:text-white tracking-tight">Frequently Asked Questions</h2>
                </div>
              </div>
              <span class="text-[11px] sm:text-xs font-semibold text-zinc-500 dark:text-zinc-400 bg-zinc-200/70 dark:bg-white/[0.06] px-2.5 py-1 rounded-full">${validFaqs.length} FAQs</span>
            </div>
            <div class="space-y-2.5 sm:space-y-3">
              ${validFaqs.map((faq: any) => `
                <details class="group rounded-xl sm:rounded-2xl border border-zinc-200/90 dark:border-white/[0.07] bg-white dark:bg-[#0c101d] hover:border-blue-500/30 dark:hover:border-cyan-500/30 transition-all duration-200 overflow-hidden shadow-xs" itemscope itemprop="mainEntity" itemtype="https://schema.org/Question">
                  <summary class="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-3 p-3.5 sm:p-4 text-left cursor-pointer focus:outline-hidden select-none group-open:bg-zinc-50/50 dark:group-open:bg-white/[0.02]">
                    <span class="flex items-center gap-2.5 min-w-0 pr-1">
                      <span class="w-5 h-5 rounded-full bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-cyan-400 text-[11px] font-black flex items-center justify-center shrink-0">Q</span>
                      <span itemprop="name" class="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">${escapeHtml(cleanFaqQuestion(faq.question))}</span>
                    </span>
                    <div class="w-6 h-6 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-500 dark:text-zinc-400 flex items-center justify-center shrink-0 group-open:rotate-180 group-open:bg-blue-50 dark:group-open:bg-cyan-500/20 group-open:text-blue-600 dark:group-open:text-cyan-400 transition-transform duration-200">
                      <svg width="14" height="14" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
                    </div>
                  </summary>
                  <div itemscope itemprop="acceptedAnswer" itemtype="https://schema.org/Answer" class="px-4 pb-4 pt-2 border-t border-zinc-100 dark:border-white/[0.05] text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed bg-zinc-50/30 dark:bg-black/10">
                    <div itemprop="text" class="prose prose-zinc dark:prose-invert prose-xs sm:prose-sm max-w-none w-full break-words leading-relaxed pl-7">
                      ${sanitizeHtml(faq.answer)}
                    </div>
                  </div>
                </details>
              `).join('')}
            </div>
          </div>
        </section>
      ` : ''}
    </div>
  `.replace(/>\s+</g, '><').trim();
}

export function renderCategory(categoryName: string, categorySlug: string, categoryApps: any[], settings: any, allApps?: any[]): string {
  const siteTitle = getField(settings, 'site_title') || 'RummyDex';
  const catSeo = getCategorySeo(settings, categorySlug) || getCategorySeo(settings, categoryName);

  const sorted = [...categoryApps].sort((a, b) => {
    const rawA = parseInt(getField(a, 'serial_number', '999999'), 10);
    const rawB = parseInt(getField(b, 'serial_number', '999999'), 10);
    const sa = !isNaN(rawA) && rawA > 0 ? rawA : 999999;
    const sb = !isNaN(rawB) && rawB > 0 ? rawB : 999999;
    return sa - sb;
  });

  const pageSize = 24;
  const visibleApps = sorted.slice(0, pageSize);
  const remainingApps = sorted.slice(pageSize);
  const appsHtml = visibleApps.map((app, i) => renderAppListRow(app, i)).join('');

  const headingText = buildCategoryHeading(categoryName, catSeo);
  const subtitleText = catSeo?.meta_description
    ? catSeo.meta_description
    : `Explore all ${sorted.length} verified ${categoryName} applications, ratings, download specifications, and reviews on ${siteTitle}.`;

  const ratings = sorted
    .map((a) => parseFloat(getField(a, 'rating', '')))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 5);
  const avgRatingStr = ratings.length > 0
    ? (ratings.reduce((s, n) => s + n, 0) / ratings.length).toFixed(1)
    : '';

  const formattedExplanation = catSeo?.explanation
    ? sanitizeHtml(formatCategoryExplanationHtml(catSeo.explanation))
    : '';

  const explanationHtml = formattedExplanation ? `
    <section id="category-overview" aria-label="${escapeHtml(categoryName)} Overview" class="mt-8 mb-6 px-0.5 sm:px-1 max-w-5xl mx-auto text-left select-text scroll-mt-24">
      <div class="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-[#080c18]/80 p-4 sm:p-6">
        <div class="flex items-center justify-between gap-3 pb-3 mb-3 border-b border-zinc-200/70 dark:border-white/[0.07]">
          <h2 class="text-base sm:text-lg font-bold text-zinc-900 dark:text-white tracking-tight">About ${escapeHtml(categoryName)}</h2>
        </div>
        <div class="prose prose-zinc dark:prose-invert prose-sm max-w-none text-[13.5px] sm:text-sm text-zinc-600 dark:text-zinc-300 leading-7 break-words">
          ${formattedExplanation}
        </div>
      </div>
    </section>
  ` : '';

  const currentSlug = normalizeCategorySlug(categorySlug || categoryName);
  const normalizedPool = Array.isArray(allApps) ? allApps.map((a: any) => ({ category: getField(a, 'category', '') })) : [];
  const siblingCategories = getCategorySummaryList(normalizedPool, settings?.categories).filter(
    (c) => c.slug !== currentSlug
  );

  const siblingCategoriesHtml = siblingCategories.length > 0 ? `
    <nav aria-label="Browse Other Categories" class="mt-6 mb-4 px-0.5 sm:px-1 max-w-5xl mx-auto text-left">
      <div class="pt-5 border-t border-zinc-200/70 dark:border-white/[0.08]">
        <div class="flex items-center justify-between gap-2 mb-3">
          <h2 class="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">Explore Other Categories</h2>
          <a href="/categories" class="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline no-underline whitespace-nowrap shrink-0">All Categories &rarr;</a>
        </div>
        <div class="flex flex-wrap gap-2">
          ${siblingCategories.map((cat) => `
            <a href="/category/${encodeURIComponent(cat.slug)}" class="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-white/10 hover:border-blue-500/40 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:text-blue-600 dark:hover:text-blue-400 no-underline transition-colors">
              <span>${escapeHtml(cat.name)}</span>
              ${cat.count > 0 ? `<span class="text-[11px] font-medium text-zinc-400 dark:text-zinc-500 tabular-nums">(${cat.count})</span>` : ''}
            </a>
          `).join('')}
        </div>
      </div>
    </nav>
  ` : '';

  return `
    <div class="select-none min-h-screen">
      <section aria-label="Collection Header" class="pt-1 pb-3 mb-2 border-b border-zinc-200/70 dark:border-white/[0.08] px-0.5 sm:px-1 text-left">
        <div class="flex items-center justify-between gap-2 mb-2.5">
          <a href="/" class="inline-flex items-center gap-1.5 min-h-[38px] pr-2 text-xs sm:text-sm font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors group no-underline whitespace-nowrap shrink-0">
            <span class="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-blue-50 dark:bg-blue-900/25 flex items-center justify-center">
              <svg width="16" height="16" class="w-3.5 h-3.5 sm:w-4 sm:h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
            </span>
            <span>Back to Home</span>
          </a>
          <nav aria-label="Breadcrumb" class="flex items-center gap-1 text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 min-w-0">
            <a href="/categories" class="inline-flex items-center gap-0.5 min-h-[34px] px-1.5 text-zinc-600 dark:text-zinc-300 hover:text-blue-600 dark:hover:text-blue-400 font-medium transition-colors no-underline whitespace-nowrap shrink-0">
              <span>All Categories</span>
              <svg width="14" height="14" class="w-3.5 h-3.5 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
            </a>
          </nav>
        </div>
        <h1 class="text-xl sm:text-2xl md:text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-white leading-tight [text-wrap:balance]">${escapeHtml(headingText)}</h1>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
          <span class="font-medium text-zinc-700 dark:text-zinc-300">${sorted.length} verified ${sorted.length === 1 ? 'app' : 'apps'}</span>
          ${avgRatingStr ? `<span aria-hidden="true">·</span><span>${avgRatingStr}★ avg rating</span>` : ''}
          ${formattedExplanation ? `<span aria-hidden="true">·</span><a href="#category-overview" class="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline no-underline"><span>Category guide</span></a>` : ''}
        </div>
        <p class="text-[13px] sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed mt-1.5 max-w-3xl">${escapeHtml(subtitleText)}</p>
      </section>
      ${renderCategoryTabs(settings, categoryName)}
      ${renderFilterBar(categoryName, sorted.length, true)}
      <div class="animate-fade-in space-y-2 px-0 sm:px-1">${appsHtml || '<div class="text-center py-20 text-slate-400"><p class="text-lg">No apps found in ' + escapeHtml(categoryName) + '</p></div>'}</div>
      ${remainingApps.length === 0 && sorted.length > 0 ? renderCaughtUp(sorted.length) : ''}
      ${remainingApps.length > 0 ? `
        <nav aria-label="Complete Category Directory" data-nosnippet class="mt-8 pt-6 border-t border-black/5 dark:border-white/5 px-2 max-w-5xl mx-auto">
          <h2 class="text-xs font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 mb-3">More ${escapeHtml(categoryName)} Applications (${remainingApps.length})</h2>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 text-xs">
            ${remainingApps.map((app) => {
              const rSlug = getField(app, 'slug');
              const rName = getField(app, 'name');
              return `<a href="/app/${encodeURIComponent(rSlug)}" class="px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 hover:bg-blue-50 dark:hover:bg-blue-950/30 border border-zinc-200/60 dark:border-zinc-800/60 text-zinc-700 dark:text-zinc-300 hover:text-blue-600 dark:hover:text-blue-400 font-medium truncate no-underline transition-colors">${escapeHtml(rName)}</a>`;
            }).join('')}
          </div>
        </nav>
      ` : ''}
      ${explanationHtml}
      ${siblingCategoriesHtml}
    </div>
  `.replace(/>\s+</g, '><').trim();
}

export function renderNewApps(newApps: any[], settings: any): string {
  const siteTitle = getField(settings, 'site_title') || 'RummyDex';
  const sorted = [...newApps];
  const pageSize = 24;
  const visibleApps = sorted.slice(0, pageSize);
  const remainingApps = sorted.slice(pageSize);
  const appsHtml = visibleApps.map((app, i) => renderAppListRow(app, i)).join('');

  return `
    <div class="select-none min-h-screen">
      <section aria-label="Collection Header" class="pt-1 pb-3 mb-2 border-b border-zinc-200/70 dark:border-white/[0.08] px-0.5 sm:px-1 text-left">
        <div class="flex items-center justify-between gap-2 mb-2.5">
          <a href="/" class="inline-flex items-center gap-1.5 min-h-[38px] pr-2 text-xs sm:text-sm font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors group no-underline whitespace-nowrap shrink-0">
            <span class="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-blue-50 dark:bg-blue-900/25 flex items-center justify-center">
              <svg width="16" height="16" class="w-3.5 h-3.5 sm:w-4 sm:h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
            </span>
            <span>Back to Home</span>
          </a>
          <nav aria-label="Breadcrumb" class="flex items-center gap-1 text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 min-w-0">
            <span class="font-medium text-zinc-500 dark:text-zinc-400 truncate">Home / New Apps</span>
          </nav>
        </div>
        <h1 class="text-xl sm:text-2xl md:text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-white leading-tight [text-wrap:balance]">Newly Added &amp; Updated Applications</h1>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
          <span class="font-medium text-zinc-700 dark:text-zinc-300">${sorted.length} latest ${sorted.length === 1 ? 'release' : 'releases'}</span>
        </div>
        <p class="text-[13px] sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed mt-1.5 max-w-3xl">Discover the latest verified card, arcade, and gaming applications added to ${escapeHtml(siteTitle)}.</p>
      </section>
      ${renderCategoryTabs(settings, 'All Apps')}
      ${renderFilterBar('New Apps', sorted.length, true)}
      <div class="animate-fade-in space-y-2 px-0 sm:px-1">${appsHtml || '<div class="text-center py-20 text-slate-400"><p class="text-lg">No apps found in New Apps</p></div>'}</div>
      ${remainingApps.length === 0 && sorted.length > 0 ? renderCaughtUp(sorted.length) : ''}
      ${remainingApps.length > 0 ? `
        <nav aria-label="Complete New Apps Directory" data-nosnippet class="mt-8 pt-6 border-t border-black/5 dark:border-white/5 px-2 max-w-5xl mx-auto">
          <h2 class="text-xs font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 mb-3">More Applications in New Apps (${remainingApps.length})</h2>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 text-xs">
            ${remainingApps.map((app) => {
              const rSlug = getField(app, 'slug');
              const rName = getField(app, 'name');
              return `<a href="/app/${encodeURIComponent(rSlug)}" class="px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 hover:bg-blue-50 dark:hover:bg-blue-950/30 border border-zinc-200/60 dark:border-zinc-800/60 text-zinc-700 dark:text-zinc-300 hover:text-blue-600 dark:hover:text-blue-400 font-medium truncate no-underline transition-colors">${escapeHtml(rName)}</a>`;
            }).join('')}
          </div>
        </nav>
      ` : ''}
    </div>
  `.replace(/>\s+</g, '><').trim();
}
