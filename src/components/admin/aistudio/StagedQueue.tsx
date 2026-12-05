import React, { useState, useMemo, useEffect } from 'react';
import {
  Star,
  Trash2,
  Edit3,
  Check,
  Upload,
  Clock,
  Layers,
  ArrowLeft,
  Send,
  ThumbsUp
} from 'lucide-react';
import { StagedReview } from './types';
import { getOptimizedImageUrl } from '../../../seo/utils';

interface StagedQueueProps {
  stagedReviews: StagedReview[];
  appsList?: any[];
  onDeleteReview: (id: string) => void;
  onClearAll: () => void;
  onClearAppReviews?: (appId: string) => void;
  onUpdateReview: (id: string, updates: Partial<StagedReview>) => void;
  onPublishAllToFirestore: () => Promise<void>;
  onPublishAppToFirestore?: (appId: string) => Promise<void>;
  isPublishing: boolean;
  onBackToChat?: () => void;
}

export const StagedQueue: React.FC<StagedQueueProps> = ({
  stagedReviews,
  appsList = [],
  onDeleteReview,
  onClearAll,
  onClearAppReviews,
  onUpdateReview,
  onPublishAllToFirestore,
  onPublishAppToFirestore,
  isPublishing,
  onBackToChat
}) => {
  const [selectedAppId, setSelectedAppId] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editRating, setEditRating] = useState(5);
  const [editUserName, setEditUserName] = useState('');
  const [editHelpfulCount, setEditHelpfulCount] = useState<number>(1);
  const [publishingAppId, setPublishingAppId] = useState<string | null>(null);

  // Resolve real optimized app icons from live catalog if an older staged review missed appIcon
  const catalogIconMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of appsList) {
      if (!a) continue;
      const rawIcon = a.icon_url || a.icon || a.logo || '';
      if (!rawIcon) continue;
      const optimized = getOptimizedImageUrl(rawIcon, 48);
      if (a.id) m.set(String(a.id), optimized);
      if (a.slug) m.set(String(a.slug), optimized);
    }
    return m;
  }, [appsList]);

  const resolveIcon = (r: StagedReview): string => {
    if (r.appIcon) return getOptimizedImageUrl(r.appIcon, 48);
    return catalogIconMap.get(String(r.appId || '')) || catalogIconMap.get(String(r.appSlug || '')) || '';
  };

  const appGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        appId: string;
        appName: string;
        appIcon?: string;
        appCategory?: string;
        reviews: StagedReview[];
        avgRating: number;
      }
    >();

    stagedReviews.forEach(r => {
      const key = String(r.appId || r.appSlug || 'unknown');
      if (!map.has(key)) {
        map.set(key, {
          appId: key,
          appName: r.appName || 'Unknown App',
          appIcon: resolveIcon(r),
          appCategory: r.appCategory,
          reviews: [],
          avgRating: 5
        });
      }
      map.get(key)!.reviews.push(r);
    });

    map.forEach(group => {
      const sum = group.reviews.reduce((acc, curr) => acc + (curr.rating || 5), 0);
      group.avgRating = Number((sum / group.reviews.length).toFixed(1));
    });

    return Array.from(map.values());
  }, [stagedReviews, catalogIconMap]);

  // Reset filter to 'all' if the filtered app was just published or cleared
  useEffect(() => {
    if (selectedAppId !== 'all' && !appGroups.some(g => g.appId === selectedAppId)) {
      setSelectedAppId('all');
    }
  }, [appGroups, selectedAppId]);

  const activeAppGroup = useMemo(() => {
    if (selectedAppId === 'all') return null;
    return appGroups.find(g => g.appId === selectedAppId) || null;
  }, [appGroups, selectedAppId]);

  const visibleReviews = useMemo(() => {
    if (selectedAppId === 'all') return stagedReviews;
    return stagedReviews.filter(r => String(r.appId || r.appSlug || '') === selectedAppId);
  }, [stagedReviews, selectedAppId]);

  const startEdit = (review: StagedReview) => {
    setEditingId(review.id);
    setEditText(review.reviewText);
    setEditRating(review.rating);
    setEditUserName(review.userName);
    setEditHelpfulCount(typeof review.helpful_count === 'number' ? review.helpful_count : 1);
  };

  const saveEdit = (id: string) => {
    onUpdateReview(id, {
      reviewText: editText.trim(),
      rating: editRating,
      userName: editUserName.trim(),
      helpful_count: Math.max(0, editHelpfulCount)
    });
    setEditingId(null);
  };

  const handlePublishCurrentApp = async (appId: string) => {
    if (isPublishing) return;
    setPublishingAppId(appId);
    try {
      if (onPublishAppToFirestore) {
        await onPublishAppToFirestore(appId);
      } else {
        await onPublishAllToFirestore();
      }
    } finally {
      setPublishingAppId(null);
    }
  };

  const handleClearCurrentApp = (appId: string) => {
    if (onClearAppReviews) {
      onClearAppReviews(appId);
    } else {
      visibleReviews.forEach(r => onDeleteReview(r.id));
    }
  };

  if (stagedReviews.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 p-6 flex flex-col items-center justify-center text-center space-y-2.5 h-full">
        <div className="p-3 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">
          <Layers className="w-6 h-6" />
        </div>
        <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">Staged Deck is Empty</h4>
        <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
          Tap <strong>Generate</strong> to build reviews. They will appear here grouped by app for quick editing and 1-tap publishing.
        </p>
        {onBackToChat && (
          <button
            type="button"
            onClick={onBackToChat}
            className="mt-1 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer active:scale-95"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Chat</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 px-2.5 py-2 sm:p-3.5 flex flex-col h-full space-y-2 overflow-hidden">
      {/* Compact Master Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 flex-shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
            Staged Deck
          </span>
          <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold flex-shrink-0">
            {stagedReviews.length}
          </span>
          <span className="text-[11px] text-slate-400 hidden sm:inline">
            · {appGroups.length} {appGroups.length === 1 ? 'app' : 'apps'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button"
            onClick={onClearAll}
            disabled={isPublishing}
            className="text-[11px] px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400 hover:text-rose-500 transition flex items-center gap-1 cursor-pointer font-semibold"
            title="Clear all staged reviews"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>

          <button
            type="button"
            onClick={onPublishAllToFirestore}
            disabled={isPublishing}
            className="text-[11px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold transition flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
          >
            <Upload className="w-3 h-3" />
            <span>{isPublishing ? 'Publishing...' : `Publish All (${stagedReviews.length})`}</span>
          </button>
        </div>
      </div>

      {/* Horizontal App Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-shrink-0 no-scrollbar">
        <button
          type="button"
          onClick={() => setSelectedAppId('all')}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap cursor-pointer flex-shrink-0 ${
            selectedAppId === 'all'
              ? 'bg-blue-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
          }`}
        >
          <span>All</span>
          <span
            className={`text-[10px] px-1 rounded ${
              selectedAppId === 'all' ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-700'
            }`}
          >
            {stagedReviews.length}
          </span>
        </button>

        {appGroups.map(group => {
          const isSelected = selectedAppId === group.appId;
          return (
            <button
              key={group.appId}
              type="button"
              onClick={() => setSelectedAppId(group.appId)}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap cursor-pointer flex-shrink-0 ${
                isSelected
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {group.appIcon ? (
                <img src={group.appIcon} alt="" className="w-3.5 h-3.5 rounded-xs object-cover" />
              ) : (
                <span className="w-3.5 h-3.5 rounded-xs bg-slate-300 dark:bg-slate-700 text-[9px] flex items-center justify-center font-bold">
                  {group.appName[0]}
                </span>
              )}
              <span className="max-w-[100px] truncate">{group.appName}</span>
              <span
                className={`text-[10px] px-1 rounded ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-700'
                }`}
              >
                {group.reviews.length}
              </span>
            </button>
          );
        })}
      </div>

      {/* Focused Single-App Action Bar */}
      {activeAppGroup && (
        <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {activeAppGroup.appIcon ? (
              <img
                src={activeAppGroup.appIcon}
                alt=""
                className="w-7 h-7 rounded-lg object-cover flex-shrink-0 border border-emerald-500/30"
              />
            ) : (
              <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-bold text-xs flex-shrink-0">
                {activeAppGroup.appName[0]}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
                {activeAppGroup.appName}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                <span>{activeAppGroup.reviews.length} reviews</span>
                <span>·</span>
                <span className="flex items-center gap-0.5 text-amber-500 font-bold">
                  <Star className="w-2.5 h-2.5 fill-current" />
                  {activeAppGroup.avgRating}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => handleClearCurrentApp(activeAppGroup.appId)}
              disabled={isPublishing}
              className="text-[11px] px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:text-rose-500 text-slate-600 dark:text-slate-300 font-semibold transition cursor-pointer"
            >
              Clear
            </button>

            <button
              type="button"
              onClick={() => handlePublishCurrentApp(activeAppGroup.appId)}
              disabled={isPublishing || publishingAppId === activeAppGroup.appId}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold transition flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
            >
              <Send className="w-3 h-3" />
              <span>
                {publishingAppId === activeAppGroup.appId
                  ? 'Publishing...'
                  : `Publish (${activeAppGroup.reviews.length})`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Responsive Mobile-First Review Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
        {visibleReviews.map(r => {
          const isEditing = editingId === r.id;
          const iconSrc = resolveIcon(r);

          return (
            <div
              key={r.id}
              className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800/80 rounded-xl p-2.5 text-xs space-y-1.5"
            >
              {/* Row 1: App + Stars + Edit/Delete */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {iconSrc ? (
                    <img
                      src={iconSrc}
                      alt=""
                      className="w-5 h-5 rounded-md object-cover flex-shrink-0"
                    />
                  ) : (
                    <div className="w-5 h-5 rounded-md bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-[9px] font-bold text-slate-500 flex-shrink-0">
                      {(r.appName || 'A')[0]}
                    </div>
                  )}
                  <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                    {r.appName}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <div className="flex items-center text-amber-500">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-3 h-3 ${
                          i < r.rating ? 'fill-current' : 'text-slate-300 dark:text-slate-700'
                        }`}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => (isEditing ? saveEdit(r.id) : startEdit(r))}
                    className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
                    title={isEditing ? 'Save Changes' : 'Edit Review'}
                  >
                    {isEditing ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Edit3 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteReview(r.id)}
                    className="p-1 rounded-md text-slate-400 hover:text-rose-500 transition cursor-pointer"
                    title="Delete Review"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Row 2: Author + Real Date + Likes */}
              <div className="flex items-center flex-wrap gap-1.5 text-[10px]">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {r.userName}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-emerald-600 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                  <Clock className="w-2.5 h-2.5" />
                  {r.dateTag}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/70 text-blue-600 dark:text-blue-400 font-semibold inline-flex items-center gap-1">
                  <ThumbsUp className="w-2.5 h-2.5" />
                  {typeof r.helpful_count === 'number' ? r.helpful_count : 0}
                </span>
              </div>

              {/* Body or Inline Editor */}
              {isEditing ? (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      value={editUserName}
                      onChange={e => setEditUserName(e.target.value)}
                      placeholder="User Name"
                      className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                    />

                    <div className="flex items-center justify-between bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map(starNum => (
                          <button
                            key={starNum}
                            type="button"
                            onClick={() => setEditRating(starNum)}
                            className="cursor-pointer p-0.5"
                          >
                            <Star
                              className={`w-3.5 h-3.5 ${
                                starNum <= editRating
                                  ? 'text-amber-500 fill-current'
                                  : 'text-slate-300 dark:text-slate-700'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                      <span className="text-[11px] font-bold text-amber-500">{editRating}★</span>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1">
                      <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                        <ThumbsUp className="w-3 h-3 text-blue-500" />
                        Likes
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={editHelpfulCount}
                        onChange={e =>
                          setEditHelpfulCount(Math.max(0, parseInt(e.target.value, 10) || 0))
                        }
                        className="w-14 bg-slate-100 dark:bg-slate-800 rounded px-1.5 py-0.5 text-xs font-bold text-blue-600 dark:text-blue-400 text-center"
                      />
                    </div>
                  </div>

                  <textarea
                    value={editText}
                    onChange={e => setEditText(e.target.value)}
                    rows={2}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />

                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => saveEdit(r.id)}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-slate-700 dark:text-slate-300 text-xs leading-relaxed">
                  {r.reviewText}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
