import React, { useMemo } from 'react';
import { Search, CheckSquare, Square, Layers, Check, X } from 'lucide-react';
import { getOptimizedImageUrl } from '../../../seo/utils';
import { AiConnectionStatus } from './types';

interface AppSelectorProps {
  appsList: any[];
  selectedAppIds: string[];
  onChangeSelection: (ids: string[]) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  onClose?: () => void;
  isModal?: boolean;
  aiStatus?: AiConnectionStatus;
}

export const AppSelector: React.FC<AppSelectorProps> = ({
  appsList,
  selectedAppIds,
  onChangeSelection,
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory,
  onClose,
  isModal = false,
  aiStatus
}) => {
  const categories = useMemo(() => {
    const set = new Set<string>();
    appsList.forEach(a => {
      if (a.category) set.add(a.category);
    });
    return ['all', ...Array.from(set)];
  }, [appsList]);

  const filteredApps = useMemo(() => {
    let list = appsList;
    if (selectedCategory !== 'all') {
      list = list.filter(a => (a.category || '').toLowerCase() === selectedCategory.toLowerCase());
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        a =>
          (a.name || '').toLowerCase().includes(q) ||
          (a.slug || '').toLowerCase().includes(q) ||
          (a.category || '').toLowerCase().includes(q) ||
          (a.developer || a.developer_name || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [appsList, selectedCategory, searchQuery]);

  const allFilteredSelected = useMemo(() => {
    if (filteredApps.length === 0) return false;
    return filteredApps.every(a => selectedAppIds.includes(String(a.id || a.slug)));
  }, [filteredApps, selectedAppIds]);

  const toggleApp = (id: string) => {
    if (selectedAppIds.includes(id)) {
      onChangeSelection(selectedAppIds.filter(item => item !== id));
    } else {
      onChangeSelection([...selectedAppIds, id]);
    }
  };

  const handleToggleAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredIdSet = new Set(filteredApps.map(a => String(a.id || a.slug)));
      onChangeSelection(selectedAppIds.filter(id => !filteredIdSet.has(id)));
    } else {
      const combined = new Set([...selectedAppIds, ...filteredApps.map(a => String(a.id || a.slug))]);
      onChangeSelection(Array.from(combined));
    }
  };

  const selectTop10 = () => {
    const top10Ids = filteredApps.slice(0, 10).map(a => String(a.id || a.slug));
    onChangeSelection(Array.from(new Set([...selectedAppIds, ...top10Ids])));
  };

  return (
    <div
      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col h-full w-full overflow-hidden shadow-2xl ${
        isModal ? 'rounded-none sm:rounded-2xl max-h-[100dvh] sm:max-h-[90vh]' : 'rounded-2xl'
      }`}
    >
      {/* Compact Header */}
      <div className="px-3 py-2.5 sm:px-4 sm:py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 flex items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
            <Layers className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0 flex items-center gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
              Target Apps
            </h3>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold flex-shrink-0">
              {selectedAppIds.length}/{appsList.length}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {aiStatus && (
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-semibold ${
                aiStatus.status === 'connected'
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                  : aiStatus.status === 'testing'
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  aiStatus.status === 'connected'
                    ? 'bg-emerald-500'
                    : aiStatus.status === 'testing'
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-rose-500'
                }`}
              />
              <span>
                {aiStatus.status === 'connected'
                  ? aiStatus.model.replace('gemini-', '')
                  : aiStatus.status === 'testing'
                  ? 'Verifying'
                  : aiStatus.status === 'error'
                  ? 'AI Error'
                  : 'No Key'}
              </span>
            </span>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white flex items-center justify-center transition cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Search + Quick Actions */}
      <div className="p-2.5 sm:px-4 sm:py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-2 flex-shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search app, category, or developer..."
            className="w-full bg-slate-50 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-800 rounded-lg pl-8 pr-8 py-1.5 text-xs text-slate-900 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-emerald-500 font-medium"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1.5 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Quick Select Strip */}
        <div className="flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={handleToggleAllFiltered}
              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold transition flex items-center gap-1 cursor-pointer text-[11px] whitespace-nowrap"
            >
              {allFilteredSelected ? (
                <>
                  <Square className="w-3 h-3 text-slate-400" />
                  <span>Unselect ({filteredApps.length})</span>
                </>
              ) : (
                <>
                  <CheckSquare className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  <span>All ({filteredApps.length})</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={selectTop10}
              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold transition text-[11px] cursor-pointer whitespace-nowrap"
            >
              +10
            </button>

            {selectedAppIds.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeSelection([])}
                className="px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 font-semibold transition text-[11px] cursor-pointer whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>

          {categories.length > 2 && (
            <select
              value={selectedCategory}
              onChange={e => setSelectedCategory(e.target.value)}
              className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-emerald-500 capitalize max-w-[130px] truncate"
              aria-label="Filter category"
            >
              {categories.map(cat => (
                <option key={cat} value={cat}>
                  {cat === 'all' ? 'All Categories' : cat}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Compact App List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 sm:p-3 space-y-1.5">
        {filteredApps.length === 0 ? (
          <div className="text-center py-10 text-xs text-slate-500">
            No matching apps found
          </div>
        ) : (
          filteredApps.map(app => {
            const id = String(app.id || app.slug);
            const isSelected = selectedAppIds.includes(id);
            const iconUrl = app.icon_url ? getOptimizedImageUrl(app.icon_url, 48) : '';

            return (
              <div
                key={id}
                onClick={() => toggleApp(id)}
                className={`group flex items-center justify-between px-2.5 py-2 rounded-xl border transition-all cursor-pointer select-none ${
                  isSelected
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-500/50'
                    : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800/70 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-hidden flex-shrink-0 border border-slate-200 dark:border-white/5">
                    {iconUrl ? (
                      <img
                        src={iconUrl}
                        alt={app.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                        onError={e => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-500 text-xs font-bold">
                        {(app.name || 'A')[0]}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-xs font-bold truncate ${
                          isSelected
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {app.name}
                      </span>
                      {app.rating && (
                        <span className="text-[10px] font-bold text-amber-500 flex-shrink-0">
                          {Number(app.rating).toFixed(1)}★
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-500 truncate">
                      {app.category || 'App'}
                      {app.developer || app.developer_name
                        ? ` · ${app.developer || app.developer_name}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center transition-all flex-shrink-0 ${
                    isSelected
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-300 dark:border-slate-700 text-transparent'
                  }`}
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Sticky Footer with Done CTA */}
      <div className="px-3 py-2.5 sm:px-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/90 flex items-center justify-between gap-2 text-xs flex-shrink-0">
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          {filteredApps.length} shown ·{' '}
          <strong className="text-emerald-600 dark:text-emerald-400">
            {selectedAppIds.length} selected
          </strong>
        </span>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition text-xs shadow-xs cursor-pointer active:scale-95"
          >
            Done ({selectedAppIds.length})
          </button>
        )}
      </div>
    </div>
  );
};
