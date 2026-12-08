import React, { useMemo, useState, useEffect } from 'react';
import { LayoutDashboard, Trash2, Save, Globe, FileText, Sparkles, ExternalLink, Plus } from 'lucide-react';
import {
  CategorySeoConfig,
  HOME_MAX_APPS,
  normalizeCategorySlug,
  buildCategoryTitle,
  buildCategoryDescription,
} from '../../lib/categorySeo';

interface AdminCategoriesTabProps {
  categoriesList: string[];
  categorySeoMap?: Record<string, CategorySeoConfig>;
  appsList?: any[];
  setCategoriesList?: (cats: string[]) => void;
  newCatInput: string;
  setNewCatInput: (val: string) => void;
  handleAddCategory?: () => void;
  addCategory?: () => void;
  handleRemoveCategory?: (cat: string) => void;
  removeCategory?: (cat: string) => void;
  onCategorySeoChange?: (catNameOrSlug: string, field: keyof CategorySeoConfig, value: string) => void;
  handleSaveCategories: (e: React.FormEvent) => void;
  saving: boolean;
}

const EXCLUDED_SEO_TABS = new Set(['all', 'all apps', 'home', 'apps', 'top charts', 'categories']);

export const AdminCategoriesTab = React.memo(({
  categoriesList,
  categorySeoMap = {},
  appsList = [],
  newCatInput,
  setNewCatInput,
  handleAddCategory,
  addCategory,
  handleRemoveCategory,
  removeCategory,
  onCategorySeoChange,
  handleSaveCategories,
  saving
}: AdminCategoriesTabProps) => {
  const onAdd = handleAddCategory || addCategory || (() => {});
  const onRemove = handleRemoveCategory || removeCategory || (() => {});

  // Build unified list of configurable categories (Global configured categories + any extra categories used by apps)
  const categoryItems = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ name: string; slug: string; count: number; isConfigured: boolean }> = [];

    const countAppsInCategory = (catName: string, slug: string): number => {
      const l = catName.toLowerCase();
      return appsList.filter((app) => {
        if (!app?.category) return false;
        const appCats = String(app.category).toLowerCase().split(',').map((c) => c.trim());
        return appCats.some((c) => {
          const cSlug = normalizeCategorySlug(c);
          return c === l || cSlug === slug || c.includes(l) || l.includes(c);
        });
      }).length;
    };

    const register = (rawName: string, isConfigured: boolean) => {
      const trimmed = String(rawName || '').trim();
      const l = trimmed.toLowerCase();
      if (!trimmed || EXCLUDED_SEO_TABS.has(l)) return;
      const slug = normalizeCategorySlug(trimmed);
      if (!slug || seen.has(slug)) return;
      seen.add(slug);
      items.push({
        name: trimmed,
        slug,
        count: countAppsInCategory(trimmed, slug),
        isConfigured,
      });
    };

    (categoriesList || []).forEach((c) => register(c, true));
    (appsList || []).forEach((app) => {
      if (app?.category) {
        String(app.category).split(',').forEach((c) => register(c, false));
      }
    });

    return items;
  }, [categoriesList, appsList]);

  const [selectedSlug, setSelectedSlug] = useState<string>(() => categoryItems[0]?.slug || '');

  useEffect(() => {
    if (categoryItems.length === 0) {
      if (selectedSlug) setSelectedSlug('');
      return;
    }
    if (!selectedSlug || !categoryItems.some((c) => c.slug === selectedSlug)) {
      setSelectedSlug(categoryItems[0].slug);
    }
  }, [categoryItems, selectedSlug]);

  const selectedCategory = useMemo(
    () => categoryItems.find((c) => c.slug === selectedSlug) || null,
    [categoryItems, selectedSlug]
  );

  const selectedSeo: CategorySeoConfig = selectedCategory
    ? (categorySeoMap[selectedCategory.slug] || {})
    : {};

  const hasCustomSeo = (slug: string) => {
    const entry = categorySeoMap[slug];
    if (!entry) return false;
    return Boolean(
      entry.meta_title?.trim() ||
      entry.meta_description?.trim() ||
      entry.heading?.trim() ||
      entry.explanation?.trim() ||
      entry.seo_keywords?.trim()
    );
  };

  const previewTitle = selectedCategory
    ? buildCategoryTitle(selectedCategory.name, selectedSeo)
    : '';
  const previewDesc = selectedCategory
    ? buildCategoryDescription(selectedCategory.name, selectedSeo)
    : '';

  const totalCatalogApps = appsList.length;
  const overflowAppsCount = Math.max(0, totalCatalogApps - HOME_MAX_APPS);

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-black/10 dark:border-white/10 shadow-sm">
        <div>
          <h2 className="text-lg sm:text-xl font-bold dark:text-white flex items-center gap-2">
            <LayoutDashboard className="w-5 h-5 text-blue-500 shrink-0" /> Categories &amp; Category SEO
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Manage categories and set per-category Meta Title, Meta Description, and Explanation for search ranking.
          </p>
        </div>
        <div className="text-[11px] sm:text-xs font-medium bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/50 rounded-xl px-3 py-2 shrink-0">
          Home cap: Top <strong>{HOME_MAX_APPS}</strong> apps · Catalog: <strong>{totalCatalogApps}</strong>
          {overflowAppsCount > 0 ? ` (${overflowAppsCount} via Categories)` : ''}
        </div>
      </div>

      <form onSubmit={handleSaveCategories} className="space-y-4">
        {/* Global Category List & Add Input */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Select a Category to Edit SEO ({categoryItems.length})
            </label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> SEO Configured
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {categoryItems.map((cat) => {
              const isSelected = cat.slug === selectedSlug;
              const configuredSeo = hasCustomSeo(cat.slug);
              return (
                <div
                  key={cat.slug}
                  className={`inline-flex items-center gap-1.5 rounded-xl text-xs sm:text-sm font-medium border transition-all ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedSlug(cat.slug)}
                    className="flex items-center gap-1.5 pl-3 pr-2 py-1.5 cursor-pointer focus:outline-none"
                  >
                    {configuredSeo && (
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${isSelected ? 'bg-emerald-300' : 'bg-emerald-500'}`}
                        title="Custom SEO configured"
                      />
                    )}
                    <span>{cat.name}</span>
                    <span
                      className={`text-[11px] tabular-nums ${
                        isSelected ? 'text-blue-100' : 'text-slate-400 dark:text-slate-400'
                      }`}
                    >
                      ({cat.count})
                    </span>
                  </button>
                  {cat.isConfigured && (
                    <button
                      type="button"
                      onClick={() => onRemove(cat.name)}
                      title={`Remove ${cat.name}`}
                      className={`pr-2.5 pl-1 py-1.5 transition-colors focus:outline-none cursor-pointer ${
                        isSelected ? 'text-blue-200 hover:text-white' : 'text-slate-400 hover:text-rose-500'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
            {categoryItems.length === 0 && (
              <span className="text-sm text-slate-500 italic">No categories added yet.</span>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
              Add New Category
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={newCatInput}
                onChange={(e) => setNewCatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onAdd();
                  }
                }}
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"
                placeholder="e.g., Rummy Apps, Yono Apps, Teen Patti"
              />
              <button
                type="button"
                onClick={onAdd}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-sm rounded-xl transition-colors border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </div>
          </div>
        </div>

        {/* Selected Category SEO & Explanation Editor */}
        {selectedCategory && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Globe className="w-4 h-4 text-blue-500" />
                  SEO Settings: {selectedCategory.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  /category/{selectedCategory.slug} · {selectedCategory.count} {selectedCategory.count === 1 ? 'app' : 'apps'}
                </p>
              </div>
              <a
                href={`/category/${encodeURIComponent(selectedCategory.slug)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                Preview Page <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Meta Title
                  </label>
                  <span className={`text-[11px] tabular-nums ${(selectedSeo.meta_title?.length || 0) > 60 ? 'text-amber-500' : 'text-slate-400'}`}>
                    {selectedSeo.meta_title?.length || 0} / 60
                  </span>
                </div>
                <input
                  type="text"
                  value={selectedSeo.meta_title || ''}
                  onChange={(e) => onCategorySeoChange?.(selectedCategory.slug, 'meta_title', e.target.value)}
                  placeholder={`Default: ${selectedCategory.name} - Download & Reviews`}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Page Heading (H1) <span className="font-normal text-slate-400">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={selectedSeo.heading || ''}
                  onChange={(e) => onCategorySeoChange?.(selectedCategory.slug, 'heading', e.target.value)}
                  placeholder={`Default: ${selectedCategory.name} Apps & Reviews`}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Meta Description
                </label>
                <span className={`text-[11px] tabular-nums ${(selectedSeo.meta_description?.length || 0) > 160 ? 'text-amber-500' : 'text-slate-400'}`}>
                  {selectedSeo.meta_description?.length || 0} / 160
                </span>
              </div>
              <textarea
                rows={2}
                value={selectedSeo.meta_description || ''}
                onChange={(e) => onCategorySeoChange?.(selectedCategory.slug, 'meta_description', e.target.value)}
                placeholder="Write a concise summary for Google search results and the category header..."
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all resize-y"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                SEO Keywords <span className="font-normal text-slate-400">(Optional, comma-separated)</span>
              </label>
              <input
                type="text"
                value={selectedSeo.seo_keywords || ''}
                onChange={(e) => onCategorySeoChange?.(selectedCategory.slug, 'seo_keywords', e.target.value)}
                placeholder="e.g., rummy apps, new rummy apk, best rummy games"
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-blue-500" />
                  Category Explanation / Guide
                </label>
                <span className="text-[11px] text-slate-400">
                  Shown below the app list on /category/{selectedCategory.slug}
                </span>
              </div>
              <textarea
                rows={5}
                value={selectedSeo.explanation || ''}
                onChange={(e) => onCategorySeoChange?.(selectedCategory.slug, 'explanation', e.target.value)}
                placeholder="Write a clear explanation about this category, what users can find here, safety checks, or tips (plain text paragraphs or simple HTML supported)..."
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all resize-y leading-relaxed"
              />
            </div>

            {/* Live Search Result Snippet Preview */}
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <Sparkles className="w-3 h-3 text-blue-500" /> Search Result Preview
              </div>
              <div className="text-xs text-emerald-700 dark:text-emerald-400 truncate">
                https://www.rummydex.com/category/{selectedCategory.slug}
              </div>
              <div className="text-sm sm:text-base font-semibold text-blue-700 dark:text-blue-400 line-clamp-1">
                {previewTitle}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                {previewDesc}
              </p>
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : <><Save className="w-4 h-4" /> Save Categories &amp; SEO</>}
          </button>
        </div>
      </form>
    </div>
  );
});

AdminCategoriesTab.displayName = 'AdminCategoriesTab';

export default AdminCategoriesTab;
