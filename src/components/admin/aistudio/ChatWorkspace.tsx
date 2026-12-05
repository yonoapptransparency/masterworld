import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Sparkles,
  BrainCircuit,
  Plus,
  Trash2,
  ChevronUp,
  User,
  Bot,
  Calendar,
  Star,
  Smile,
  CheckCircle,
  Layers,
  Square,
  ShoppingBag,
  ThumbsUp,
  Edit3,
  X
} from 'lucide-react';
import {
  ChatMessage,
  BrainMemoryDirective,
  StudioConfig,
  DateDistributionMode,
  RatingMixMode,
  LanguageToneMode,
  PlatformCommentStyle,
  LikesRateMode,
  PublishMode,
  AiConnectionStatus
} from './types';

interface ChatWorkspaceProps {
  chatHistory: ChatMessage[];
  directives: BrainMemoryDirective[];
  selectedAppIds: string[];
  appsCount: number;
  config: StudioConfig;
  websiteLogoUrl?: string;
  siteTitle?: string;
  onChangeConfig: (updates: Partial<StudioConfig>) => void;
  onSendMessage: (text: string) => Promise<void>;
  onAddDirective: (rule: string) => void;
  onRemoveDirective: (id: string) => void;
  onClearChat: () => void;
  onTriggerGeneration: (customInstruction?: string) => Promise<void>;
  onStopGeneration?: () => void;
  onOpenAppSelector?: () => void;
  onOpenStagedDeck?: () => void;
  isGenerating: boolean;
  isSendingChat: boolean;
  batchProgress: { current: number; total: number; percent: number; currentAppName?: string };
  showDirectives?: boolean;
  setShowDirectives?: (val: boolean) => void;
  showControlsDrawer?: boolean;
  setShowControlsDrawer?: (val: boolean) => void;
  aiStatus?: AiConnectionStatus;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  chatHistory,
  directives,
  selectedAppIds,
  config,
  websiteLogoUrl,
  siteTitle = 'AI Review Studio',
  onChangeConfig,
  onSendMessage,
  onAddDirective,
  onRemoveDirective,
  onStopGeneration,
  onOpenAppSelector,
  onOpenStagedDeck,
  isGenerating,
  isSendingChat,
  showDirectives: externalShowDirectives,
  setShowDirectives: externalSetShowDirectives,
  showControlsDrawer: externalShowControlsDrawer,
  setShowControlsDrawer: externalSetShowControlsDrawer,
  aiStatus
}) => {
  const [inputText, setInputText] = useState('');
  const [internalShowDirectives, setInternalShowDirectives] = useState(false);
  const [internalShowControlsDrawer, setInternalShowControlsDrawer] = useState(false);
  const [newRuleInput, setNewRuleInput] = useState('');
  const [isEditingFocus, setIsEditingFocus] = useState(false);
  const [focusDraft, setFocusDraft] = useState(config.activeSessionDirective || '');
  const [perAppDraft, setPerAppDraft] = useState(String(config.reviewsPerApp || 2));
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  const showDirectives =
    externalShowDirectives !== undefined ? externalShowDirectives : internalShowDirectives;
  const setShowDirectives = externalSetShowDirectives || setInternalShowDirectives;

  const showControlsDrawer =
    externalShowControlsDrawer !== undefined
      ? externalShowControlsDrawer
      : internalShowControlsDrawer;
  const setShowControlsDrawer = externalSetShowControlsDrawer || setInternalShowControlsDrawer;

  useEffect(() => {
    setFocusDraft(config.activeSessionDirective || '');
  }, [config.activeSessionDirective]);

  useEffect(() => {
    setPerAppDraft(String(config.reviewsPerApp || 1));
  }, [config.reviewsPerApp]);

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [websiteLogoUrl]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatHistory, isSendingChat]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim() || isSendingChat) return;
    const msg = inputText.trim();
    setInputText('');
    await onSendMessage(msg);
  };

  const handleAddNewRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleInput.trim()) return;
    onAddDirective(newRuleInput.trim());
    setNewRuleInput('');
  };

  const handleSaveFocus = (e: React.FormEvent) => {
    e.preventDefault();
    onChangeConfig({ activeSessionDirective: focusDraft.trim() });
    setIsEditingFocus(false);
  };

  const QUICK_PROMPTS = [
    {
      label: '⚖️ Genuine Mix',
      text: 'Generate genuine unpolished human reviews with an organic mix of casual positive feedback, neutral reactions, and real everyday user issues (like OTP delay, mobile data lag, popups, or slow support reply) — zero AI marketing tone.'
    },
    {
      label: '▶️ Play Store',
      text: 'Write authentic Google Play Store style comments in casual everyday tone — mix short reactions, real daily usage, and honest minor complaints where ratings are lower.'
    },
    {
      label: '🛒 Practical',
      text: 'Write blunt, practical everyday Indian user comments about whether the app works smoothly or has annoying glitches, without any salesy language.'
    },
    {
      label: '🇮🇳 Hinglish',
      text: 'Write in casual, natural Indian Hinglish mixed with English like real users typing on their phone, including occasional honest complaints or lag mentions.'
    },
    {
      label: '⚡ Match Stars',
      text: 'Generate reviews matching each app’s catalog rating with a realistic mixed distribution.'
    },
    {
      label: '🚀 Generate Now',
      text: 'Start generating reviews now for all selected apps.'
    }
  ];

  const renderBrandAvatar = (sizeClass: string) => {
    if (websiteLogoUrl && !logoLoadFailed) {
      return (
        <div
          className={`${sizeClass} rounded-lg overflow-hidden bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 flex items-center justify-center flex-shrink-0 p-0.5 shadow-xs`}
        >
          <img
            src={websiteLogoUrl}
            alt={siteTitle}
            className="w-full h-full object-contain"
            onError={() => setLogoLoadFailed(true)}
          />
        </div>
      );
    }
    return (
      <div
        className={`${sizeClass} rounded-lg bg-emerald-600/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0`}
      >
        <Bot className="w-3.5 h-3.5" />
      </div>
    );
  };

  const compactStyleLabel =
    config.platformStyle === 'amazon_flipkart_value'
      ? 'Buyer'
      : config.platformStyle === 'play_store_authentic'
      ? 'Play Store'
      : config.platformStyle === 'youtube_video_social'
      ? 'Video'
      : config.platformStyle === 'community_player_forum'
      ? 'Forum'
      : 'Multi';

  const compactRatingLabel =
    config.ratingMix === 'auto_app_rating'
      ? 'Auto★'
      : config.ratingMix.replace(/^all_/, '').replace(/_/g, ' ');

  return (
    <div className="bg-white dark:bg-slate-900 flex flex-col h-full w-full overflow-hidden">
      {/* Compact Rules Drawer (Height-capped for smartphones) */}
      {showDirectives && (
        <div className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 px-2.5 py-2 sm:px-3.5 sm:py-2.5 text-xs space-y-2 shadow-inner flex-shrink-0 max-h-[42dvh] overflow-y-auto">
          <div className="text-[11px] text-slate-600 dark:text-slate-400 font-semibold flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <BrainCircuit className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
              <span className="truncate">Store Rules ({directives.filter(d => d.active).length} active)</span>
            </div>
            <button
              type="button"
              onClick={() => setShowDirectives(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer flex-shrink-0"
              aria-label="Close rules"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
            {directives.map(dir => (
              <div
                key={dir.id}
                className="flex items-start justify-between gap-2 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <span className="text-slate-800 dark:text-slate-200 text-[11px] leading-snug">
                  {dir.rule}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveDirective(dir.id)}
                  className="text-slate-400 hover:text-rose-500 p-0.5 transition cursor-pointer flex-shrink-0"
                  title="Remove rule"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
          <form onSubmit={handleAddNewRule} className="flex gap-1.5">
            <input
              type="text"
              value={newRuleInput}
              onChange={e => setNewRuleInput(e.target.value)}
              placeholder="Add permanent rule..."
              className="flex-1 min-w-0 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer flex-shrink-0"
            >
              <Plus className="w-3 h-3" />
              <span>Add</span>
            </button>
          </form>
        </div>
      )}

      {/* Compact Setup Controls Drawer (2-col grid on mobile, height-capped so chat stays visible) */}
      {showControlsDrawer && (
        <div className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 px-2.5 py-2 sm:px-3.5 sm:py-2.5 text-xs shadow-inner flex-shrink-0 max-h-[46dvh] overflow-y-auto space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
              Generation Setup (auto-saved)
            </span>
            <button
              type="button"
              onClick={() => setShowControlsDrawer(false)}
              className="text-[11px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold flex items-center gap-1 cursor-pointer"
            >
              <span>Done</span>
              <ChevronUp className="w-3 h-3" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2">
            {/* 1. Platform Style */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <ShoppingBag className="w-2.5 h-2.5 text-emerald-500" />
                <span>Style</span>
              </label>
              <select
                value={config.platformStyle || 'smart_multi_platform'}
                onChange={e =>
                  onChangeConfig({ platformStyle: e.target.value as PlatformCommentStyle })
                }
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 font-semibold"
              >
                <option value="smart_multi_platform">Smart Multi-Mix</option>
                <option value="play_store_authentic">Play Store</option>
                <option value="amazon_flipkart_value">Amazon / Flipkart</option>
                <option value="youtube_video_social">YouTube / Video</option>
                <option value="community_player_forum">Community Forum</option>
              </select>
            </div>

            {/* 2. Reviews per App */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <Layers className="w-2.5 h-2.5 text-emerald-500" />
                <span>Per App</span>
              </label>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={500}
                  value={perAppDraft}
                  onChange={e => {
                    const raw = e.target.value;
                    setPerAppDraft(raw);
                    const parsed = parseInt(raw, 10);
                    if (!isNaN(parsed) && parsed >= 1 && parsed <= 500) {
                      onChangeConfig({ reviewsPerApp: parsed });
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseInt(perAppDraft, 10);
                    const clamped = Math.max(1, Math.min(500, isNaN(parsed) ? 1 : parsed));
                    setPerAppDraft(String(clamped));
                    if (clamped !== config.reviewsPerApp) {
                      onChangeConfig({ reviewsPerApp: clamped });
                    }
                  }}
                  className="w-12 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 font-bold text-center"
                />
                <select
                  value={
                    [1, 2, 3, 5, 10, 20, 50].includes(config.reviewsPerApp)
                      ? config.reviewsPerApp
                      : 'custom'
                  }
                  onChange={e => {
                    if (e.target.value !== 'custom') {
                      onChangeConfig({ reviewsPerApp: Number(e.target.value) });
                    }
                  }}
                  className="flex-1 min-w-0 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 font-medium"
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={3}>3</option>
                  <option value={5}>5</option>
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
            </div>

            {/* 3. Star Rating Mix */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <Star className="w-2.5 h-2.5 text-amber-500 fill-current" />
                <span>Ratings</span>
              </label>
              <select
                value={config.ratingMix}
                onChange={e => onChangeConfig({ ratingMix: e.target.value as RatingMixMode })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 font-semibold"
              >
                <option value="auto_app_rating">Auto (Match App)</option>
                <option value="organic_full_mix">Full Organic (1-5★)</option>
                <option value="balanced_critical">Balanced Mixed</option>
                <option value="natural">Mostly Positive</option>
                <option value="critical_bugs">Issues (1-2★)</option>
                <option value="all_5_star">All 5★</option>
                <option value="all_4_star">All 4★</option>
                <option value="all_3_star">All 3★</option>
                <option value="all_2_star">All 2★</option>
                <option value="all_1_star">All 1★</option>
              </select>
            </div>

            {/* 4. Tone & Language */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <Smile className="w-2.5 h-2.5 text-amber-500" />
                <span>Voice</span>
              </label>
              <select
                value={config.languageTone}
                onChange={e => onChangeConfig({ languageTone: e.target.value as LanguageToneMode })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 font-medium"
              >
                <option value="all_rounder_standard">Everyday Users</option>
                <option value="hinglish_natural">Indian Hinglish</option>
                <option value="natural_english">Casual English</option>
                <option value="short_punchy">Short (1-2 lines)</option>
                <option value="detailed_feedback">Detailed (2-3 lines)</option>
                <option value="honest_balanced">Honest & Balanced</option>
                <option value="feature_focused">Feature Focused</option>
                <option value="happy_with_emojis">With Emojis</option>
                <option value="super_excited_emojis">High Energy</option>
                <option value="beginner_friendly">First-Time User</option>
                <option value="daily_regular_user">Regular User</option>
              </select>
            </div>

            {/* 5. Date Spread */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <Calendar className="w-2.5 h-2.5 text-cyan-500" />
                <span>Dates</span>
              </label>
              <select
                value={config.dateMode}
                onChange={e => onChangeConfig({ dateMode: e.target.value as DateDistributionMode })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 font-medium"
              >
                <option value="today_and_yesterday">Today & Yesterday</option>
                <option value="today_only">Today Only</option>
                <option value="today_morning">Today Morning</option>
                <option value="today_evening">Today Evening</option>
                <option value="yesterday_only">Yesterday Only</option>
                <option value="last_2_days">Past 48 Hours</option>
                <option value="last_3_days">Past 3 Days</option>
                <option value="last_5_days">Past 5 Days</option>
                <option value="last_7_days">Past 7 Days</option>
                <option value="last_15_days">Past 15 Days</option>
                <option value="last_30_days">Past 30 Days</option>
              </select>
            </div>

            {/* 6. Likes / Helpful Count */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <ThumbsUp className="w-2.5 h-2.5 text-blue-500" />
                <span>Likes</span>
              </label>
              <select
                value={config.likesMode || 'subtle_1_2'}
                onChange={e => onChangeConfig({ likesMode: e.target.value as LikesRateMode })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 font-medium"
              >
                <option value="subtle_1_2">Subtle (0-2)</option>
                <option value="natural_0_3">Natural (0-3)</option>
                <option value="modest_1_4">Modest (1-4)</option>
                <option value="zero_none">None (0)</option>
              </select>
            </div>

            {/* 7. Publish Destination */}
            <div className="space-y-1 col-span-2 sm:col-span-1">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <CheckCircle className="w-2.5 h-2.5 text-indigo-500" />
                <span>Publish</span>
              </label>
              <select
                value={config.publishMode}
                onChange={e => onChangeConfig({ publishMode: e.target.value as PublishMode })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 font-semibold"
              >
                <option value="wait_approve">Staged Deck First</option>
                <option value="auto_direct">Auto-Publish Live</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Single-Line Compact Focus Strip */}
      <div className="bg-slate-100/90 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 px-2.5 sm:px-3.5 py-1 text-[11px] flex items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <Sparkles className="w-3 h-3 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />

          {isEditingFocus ? (
            <form onSubmit={handleSaveFocus} className="flex items-center gap-1 flex-1 min-w-0">
              <input
                type="text"
                value={focusDraft}
                onChange={e => setFocusDraft(e.target.value)}
                placeholder="Type instruction for review generation..."
                className="flex-1 min-w-0 bg-white dark:bg-slate-950 border border-emerald-500 rounded px-2 py-0.5 text-[11px] text-slate-900 dark:text-white focus:outline-none"
                autoFocus
              />
              <button
                type="submit"
                className="px-2 py-0.5 rounded bg-emerald-600 text-white font-bold text-[10px] cursor-pointer flex-shrink-0"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setIsEditingFocus(false)}
                className="p-0.5 text-slate-400 hover:text-slate-200 flex-shrink-0"
                aria-label="Cancel"
              >
                <X className="w-3 h-3" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-1 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setIsEditingFocus(true)}
                className="truncate text-left text-slate-700 dark:text-slate-300 font-medium cursor-pointer hover:underline"
                title="Tap to edit active review focus"
              >
                {config.activeSessionDirective || 'Genuine human reviews (mixed feedback & real issues)'}
              </button>
              <button
                type="button"
                onClick={() => setIsEditingFocus(true)}
                className="text-slate-400 hover:text-emerald-500 p-0.5 flex-shrink-0 cursor-pointer"
                title="Edit instruction"
              >
                <Edit3 className="w-2.5 h-2.5" />
              </button>
              {config.activeSessionDirective && (
                <button
                  type="button"
                  onClick={() => onChangeConfig({ activeSessionDirective: '' })}
                  className="text-slate-400 hover:text-rose-500 p-0.5 flex-shrink-0 cursor-pointer"
                  title="Clear instruction"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Compact Summary Pill */}
        <button
          type="button"
          onClick={() => setShowControlsDrawer(!showControlsDrawer)}
          className="text-[10px] px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold flex-shrink-0 cursor-pointer hover:border-blue-500/50 transition whitespace-nowrap"
          title="Open Setup Controls"
        >
          {compactStyleLabel} · {compactRatingLabel} · {config.reviewsPerApp}/app
        </button>
      </div>

      {/* Main Conversation Stream */}
      <div
        ref={chatScrollRef}
        className="flex-1 min-h-0 px-2.5 py-2.5 sm:p-4 overflow-y-auto space-y-2.5 sm:space-y-3 bg-slate-50/70 dark:bg-slate-950/80"
      >
        {chatHistory.length === 0 ? (
          <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center p-4 space-y-3">
            {renderBrandAvatar('w-12 h-12')}
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {siteTitle} Review Brain
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                Describe the review style, language, or real user issues you want, or tap a preset below and hit Generate.
              </p>
            </div>

            {onOpenAppSelector && (
              <button
                type="button"
                onClick={onOpenAppSelector}
                className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 transition cursor-pointer active:scale-95"
              >
                <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Select Target Apps ({selectedAppIds.length})</span>
              </button>
            )}
          </div>
        ) : (
          chatHistory.map(msg => (
            <div
              key={msg.id}
              className={`flex gap-2 text-xs leading-relaxed ${
                msg.sender === 'user' ? 'justify-end' : 'justify-start'
              }`}
            >
              {msg.sender === 'assistant' && renderBrandAvatar('w-6 h-6 sm:w-7 sm:h-7 mt-0.5')}

              <div
                className={`max-w-[88%] sm:max-w-[80%] rounded-2xl px-3 py-2 sm:px-3.5 sm:py-2.5 shadow-xs ${
                  msg.sender === 'user'
                    ? 'bg-blue-600 text-white rounded-br-xs'
                    : 'bg-white dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 rounded-bl-xs'
                }`}
              >
                <div className="whitespace-pre-wrap leading-relaxed break-words">{msg.text}</div>

                {msg.previewReviews && msg.previewReviews.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/80 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      <span>Sample ({msg.previewReviews.length})</span>
                      {onOpenStagedDeck && (
                        <button
                          type="button"
                          onClick={onOpenStagedDeck}
                          className="underline hover:text-emerald-300 cursor-pointer"
                        >
                          Open Deck →
                        </button>
                      )}
                    </div>
                    {msg.previewReviews.map((rev, rIdx) => (
                      <div
                        key={rIdx}
                        className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/60 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                            {rev.userName}
                          </span>
                          <span className="text-amber-500 font-bold flex-shrink-0">
                            {'★'.repeat(rev.rating)}
                            {'☆'.repeat(Math.max(0, 5 - rev.rating))}
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300 leading-snug">
                          {rev.reviewText}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-end gap-1.5 text-[10px] mt-1 opacity-65">
                  {msg.modelUsed && (
                    <span className="font-mono px-1 rounded bg-black/10 dark:bg-white/10">
                      {msg.modelUsed}
                    </span>
                  )}
                  <span>
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </span>
                </div>
              </div>

              {msg.sender === 'user' && (
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center flex-shrink-0 mt-0.5">
                  <User className="w-3.5 h-3.5" />
                </div>
              )}
            </div>
          ))
        )}

        {isSendingChat && (
          <div className="flex gap-2 text-xs leading-relaxed justify-start">
            {renderBrandAvatar('w-6 h-6 sm:w-7 sm:h-7 animate-pulse')}
            <div className="bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/80 rounded-2xl px-3 py-2 text-slate-500 dark:text-slate-400 rounded-bl-xs flex items-center gap-2 shadow-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
              <span>Replying ({aiStatus?.model || config.model})...</span>
            </div>
          </div>
        )}
      </div>

      {/* Compact Single-Row Scrollable Presets */}
      <div className="px-2 sm:px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/85 flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-shrink-0">
        {QUICK_PROMPTS.map((qp, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => onSendMessage(qp.text)}
            className="text-[11px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition flex-shrink-0 border border-slate-200 dark:border-slate-700/70 whitespace-nowrap cursor-pointer active:scale-95 font-medium"
          >
            {qp.label}
          </button>
        ))}
      </div>

      {/* Compact Mobile-Friendly Input Bar */}
      <div className="p-2 sm:p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex-shrink-0">
        <form onSubmit={handleSend} className="flex items-center gap-1.5">
          <input
            type="text"
            value={inputText}
            onChange={e => setInputText(e.target.value)}
            disabled={isSendingChat}
            placeholder="Tell AI how to write reviews..."
            className="flex-1 min-w-0 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 sm:py-2 text-[16px] sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 font-medium"
          />

          {isGenerating ? (
            <button
              type="button"
              onClick={onStopGeneration}
              className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer active:scale-95 flex-shrink-0"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputText.trim() || isSendingChat}
              className="px-3 sm:px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer active:scale-95 flex-shrink-0"
              aria-label="Send message"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Send</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
