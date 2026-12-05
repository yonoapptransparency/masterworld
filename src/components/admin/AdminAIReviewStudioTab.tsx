import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Layers,
  Key,
  Sparkles,
  Square,
  RotateCcw,
  Sliders,
  BrainCircuit,
  Cpu,
  MessageSquare
} from 'lucide-react';
import { toast } from '../Toast';
import { adminFetch } from '../../services/adminAuthService';
import { getOptimizedImageUrl } from '../../seo/utils';
import {
  StudioConfig,
  BrainMemoryDirective,
  ChatMessage,
  StagedReview,
  AiConnectionStatus
} from './aistudio/types';
import {
  loadStudioConfig,
  saveStudioConfig,
  loadBrainDirectives,
  saveBrainDirectives,
  loadChatHistory,
  saveChatHistory,
  loadStagedReviews,
  saveStagedReviews,
  loadSelectedAppIds,
  saveSelectedAppIds,
  loadStudioBrainFromCloud,
  sanitizeApiKey,
  sanitizeModelId
} from './aistudio/storage';
import {
  sendChatMessageToGemini,
  generateReviewsForAppWithGemini,
  detectConfigUpdatesFromChat,
  isAutomationStartCommand,
  isConversationalNonDirective
} from './aistudio/geminiEngine';
import { AppSelector } from './aistudio/AppSelector';
import { ChatWorkspace } from './aistudio/ChatWorkspace';
import { StagedQueue } from './aistudio/StagedQueue';
import { ApiKeyModal, PRESET_GEMINI_MODELS } from './aistudio/ApiKeyModal';
import { createAdminReviewItemsBatch } from '../../lib/communityFirebase';
import { mockApps } from '../../lib/staticData';

interface AdminAIReviewStudioTabProps {
  appsList: any[];
  settings?: any;
  videosList?: any[];
  newsList?: any[];
  onReviewsGenerated?: () => void;
}

export const AdminAIReviewStudioTab: React.FC<AdminAIReviewStudioTabProps> = ({
  appsList = [],
  settings,
  videosList = [],
  onReviewsGenerated
}) => {
  const [activeTab, setActiveTab] = useState<'studio' | 'staged'>('studio');

  // Persistent State
  const [config, setConfig] = useState<StudioConfig>(() => loadStudioConfig(settings));
  const [directives, setDirectives] = useState<BrainMemoryDirective[]>(loadBrainDirectives);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>(loadChatHistory);
  const [stagedReviews, setStagedReviews] = useState<StagedReview[]>(loadStagedReviews);
  const [selectedAppIds, setSelectedAppIds] = useState<string[]>(() => {
    const saved = loadSelectedAppIds();
    if (saved.length > 0) return saved;
    return appsList.slice(0, 5).map(a => String(a.id || a.slug));
  });

  // Drawers & Modals (Setup and Rules are mutually exclusive so mobile chat is never crushed)
  const [showControlsDrawer, setShowControlsDrawer] = useState(false);
  const [showDirectives, setShowDirectives] = useState(false);
  const [appSearch, setAppSearch] = useState('');
  const [appCategory, setAppCategory] = useState('all');
  const [isApiKeyModalOpen, setIsApiKeyModalOpen] = useState(false);
  const [isAppSelectorModalOpen, setIsAppSelectorModalOpen] = useState(false);

  // Async Execution States
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [batchProgress, setBatchProgress] = useState({
    current: 0,
    total: 0,
    percent: 0,
    currentAppName: ''
  });

  // Real Backend-Verified AI Connection Status (never assumes 'connected' without live verification)
  const [hasServerKey, setHasServerKey] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiConnectionStatus>(() => {
    const hasLocalKey = Boolean(sanitizeApiKey(config.apiKey || settings?.gemini_api_key || ''));
    return {
      status: hasLocalKey ? 'testing' : 'disconnected',
      model: sanitizeModelId(config.model || settings?.gemini_model || 'gemini-4-hydrogen'),
      hasServerKey: false
    };
  });

  const abortGenerationRef = useRef<boolean>(false);
  const configRef = useRef<StudioConfig>(config);
  const verifyReqIdRef = useRef<number>(0);
  const verifyAbortRef = useRef<AbortController | null>(null);
  const prevGlobalKeyRef = useRef<string>(sanitizeApiKey(settings?.gemini_api_key));
  const prevGlobalModelRef = useRef<string>(sanitizeModelId(settings?.gemini_model));

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    return () => {
      verifyAbortRef.current?.abort();
    };
  }, []);

  // Reconcile selectedAppIds against live catalog once appsList loads so counts are 100% real
  useEffect(() => {
    if (!Array.isArray(appsList) || appsList.length === 0) return;
    const validKeySet = new Set<string>();
    for (const a of appsList) {
      if (a?.id) validKeySet.add(String(a.id));
      if (a?.slug) validKeySet.add(String(a.slug));
    }
    setSelectedAppIds(prev => {
      const cleaned = prev.filter(id => validKeySet.has(id));
      if (cleaned.length === prev.length) return prev;
      return cleaned;
    });
  }, [appsList]);

  // Live backend verification — race-safe (aborts stale requests) and reports ONLY real server status/latency
  const verifyConnectionOnServer = useCallback(
    async (
      keyToUse: string,
      modelToUse: string,
      showToast = false,
      serverKeyKnown?: boolean
    ) => {
      const reqId = ++verifyReqIdRef.current;
      verifyAbortRef.current?.abort();

      const cleanKey = sanitizeApiKey(keyToUse);
      const cleanModel = sanitizeModelId(modelToUse || 'gemini-4-hydrogen');
      const knownServerKey = serverKeyKnown !== undefined ? serverKeyKnown : hasServerKey;

      if (!cleanKey && !knownServerKey) {
        setAiStatus({
          status: 'disconnected',
          model: cleanModel,
          hasServerKey: false,
          error: 'No Gemini API key configured'
        });
        return false;
      }

      setAiStatus(prev => ({
        ...prev,
        status: 'testing',
        model: cleanModel,
        error: undefined
      }));

      const controller = new AbortController();
      verifyAbortRef.current = controller;
      const timer = setTimeout(() => controller.abort(), 11000);
      try {
        const res = await adminFetch('/api/v1/admin/community/aistudio-gemini', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'test',
            apiKey: cleanKey,
            model: cleanModel
          }),
          signal: controller.signal
        });
        clearTimeout(timer);
        if (reqId !== verifyReqIdRef.current) return false;

        const data = await res.json().catch(() => ({}));

        if (res.ok && data.success) {
          const verifiedModel = sanitizeModelId(data.model || cleanModel);
          const realLatency = typeof data.latencyMs === 'number' ? data.latencyMs : undefined;
          setHasServerKey(true);
          setAiStatus({
            status: 'connected',
            model: verifiedModel,
            latencyMs: realLatency,
            hasServerKey: true
          });
          // Keep model dropdown synced with the verified working model if backend fell back
          if (verifiedModel && verifiedModel !== configRef.current.model) {
            setConfig(prev => ({ ...prev, model: verifiedModel }));
          }
          if (showToast) {
            toast(
              `Connected to ${verifiedModel}${realLatency !== undefined ? ` (${realLatency}ms)` : ''}`,
              'success'
            );
          }
          return true;
        }

        const errText = data.error || `Verification failed (HTTP ${res.status})`;
        const isMissingKey =
          res.status === 400 && errText.toLowerCase().includes('api key is required');
        setAiStatus({
          status: isMissingKey ? 'disconnected' : 'error',
          model: cleanModel,
          hasServerKey: isMissingKey ? false : knownServerKey,
          error: errText
        });
        if (showToast) {
          toast(errText, 'error');
        }
        return false;
      } catch (err: any) {
        clearTimeout(timer);
        if (reqId !== verifyReqIdRef.current) return false;

        const errText =
          err?.name === 'AbortError'
            ? 'Backend verification timed out'
            : err?.message || 'Unable to reach AI backend';
        setAiStatus({
          status: 'error',
          model: cleanModel,
          hasServerKey: knownServerKey,
          error: errText
        });
        if (showToast) {
          toast(errText, 'error');
        }
        return false;
      }
    },
    [hasServerKey]
  );

  // Sync ONLY when Admin actively updates gemini_api_key or gemini_model in Global Settings (never snaps back a cleared key)
  useEffect(() => {
    const incomingKey = sanitizeApiKey(settings?.gemini_api_key);
    const incomingModel = settings?.gemini_model ? sanitizeModelId(settings?.gemini_model) : '';

    const keyChanged = Boolean(incomingKey && incomingKey !== prevGlobalKeyRef.current);
    const modelChanged = Boolean(incomingModel && incomingModel !== prevGlobalModelRef.current);

    if (keyChanged || modelChanged) {
      prevGlobalKeyRef.current = incomingKey || prevGlobalKeyRef.current;
      prevGlobalModelRef.current = incomingModel || prevGlobalModelRef.current;

      const next: StudioConfig = {
        ...configRef.current,
        apiKey: keyChanged ? incomingKey : configRef.current.apiKey,
        model: sanitizeModelId(
          modelChanged ? incomingModel : configRef.current.model || 'gemini-4-hydrogen'
        )
      };
      configRef.current = next;
      setConfig(next);
      saveStudioConfig(next, true);
      verifyConnectionOnServer(next.apiKey, next.model, false, Boolean(next.apiKey || hasServerKey));
    }
  }, [settings?.gemini_api_key, settings?.gemini_model, hasServerKey, verifyConnectionOnServer]);

  // Sync local storage state
  useEffect(() => {
    saveStudioConfig(config, false);
  }, [config]);
  useEffect(() => {
    saveBrainDirectives(directives, false);
  }, [directives]);
  useEffect(() => {
    saveChatHistory(chatHistory);
  }, [chatHistory]);
  useEffect(() => {
    saveStagedReviews(stagedReviews);
  }, [stagedReviews]);
  useEffect(() => {
    saveSelectedAppIds(selectedAppIds);
  }, [selectedAppIds]);

  // Load cloud directives & config in ONE atomic request on mount, then perform 1 live verification against backend
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const brain = await loadStudioBrainFromCloud();
        if (!mounted) return;

        if (brain) {
          if (brain.directives && brain.directives.length > 0) {
            setDirectives(brain.directives);
          }
          const { config: cloudConf, hasServerKey: srvHasKey } = brain;
          const prev = configRef.current;
          const localValidKey = sanitizeApiKey(prev.apiKey);
          const cloudValidKey = sanitizeApiKey(cloudConf.apiKey);
          const settingsValidKey = sanitizeApiKey(settings?.gemini_api_key);
          const effectiveKey = localValidKey || cloudValidKey || settingsValidKey || '';
          const effectiveModel = sanitizeModelId(
            cloudConf.model || prev.model || settings?.gemini_model || 'gemini-4-hydrogen'
          );
          const next: StudioConfig = {
            ...prev,
            ...cloudConf,
            apiKey: effectiveKey,
            model: effectiveModel
          };
          const effectiveServerKey = Boolean(srvHasKey || effectiveKey);
          setHasServerKey(effectiveServerKey);
          configRef.current = next;
          setConfig(next);
          saveStudioConfig(next, Boolean(localValidKey && !cloudValidKey));
          verifyConnectionOnServer(effectiveKey, effectiveModel, false, effectiveServerKey);
        } else {
          const prev = configRef.current;
          verifyConnectionOnServer(
            prev.apiKey,
            prev.model,
            false,
            Boolean(sanitizeApiKey(prev.apiKey))
          );
        }
      } catch (e) {
        console.warn('[AI Studio] Initial cloud load error:', e);
        if (mounted) {
          setAiStatus(prev => ({
            ...prev,
            status: 'error',
            error: 'Could not sync AI Studio settings from backend'
          }));
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Resolve real selected app objects from live catalog
  const selectedAppObjects = useMemo(() => {
    return selectedAppIds
      .map(targetId => {
        const inApps = appsList.find(
          a =>
            String(a.id || a.slug) === targetId ||
            String(a.id) === targetId ||
            a.slug === targetId
        );
        if (inApps && (inApps.description_html || inApps.seo_description)) {
          return inApps;
        }
        const inMock = (mockApps || []).find(
          (a: any) =>
            String(a.id || a.slug) === targetId ||
            String(a.id) === targetId ||
            a.slug === targetId
        );
        if (inMock) {
          return inApps ? { ...inMock, ...inApps } : inMock;
        }
        return inApps || null;
      })
      .filter(Boolean);
  }, [selectedAppIds, appsList]);

  const handleToggleControls = () => {
    setShowControlsDrawer(prev => {
      const next = !prev;
      if (next) setShowDirectives(false);
      return next;
    });
  };

  const handleToggleDirectives = () => {
    setShowDirectives(prev => {
      const next = !prev;
      if (next) setShowControlsDrawer(false);
      return next;
    });
  };

  const handleQuickModelChange = async (newModel: string) => {
    if (newModel === '__custom__') {
      setIsApiKeyModalOpen(true);
      return;
    }
    const cleanModel = sanitizeModelId(newModel);
    const updatedConfig: StudioConfig = {
      ...config,
      model: cleanModel
    };
    setConfig(updatedConfig);
    saveStudioConfig(updatedConfig, true);
    await verifyConnectionOnServer(updatedConfig.apiKey || '', cleanModel, true, hasServerKey);
  };

  const handleStopGeneration = () => {
    if (!isGenerating) return;
    abortGenerationRef.current = true;
    setIsGenerating(false);
    const stopMsg: ChatMessage = {
      id: `msg_${Date.now()}`,
      sender: 'assistant',
      text: '⏹ Generation stopped. Any completed reviews remain safely saved in your Staged Deck.',
      timestamp: new Date().toISOString()
    };
    setChatHistory(prev => [...prev, stopMsg]);
    toast('Generation stopped. Progress saved.', 'info');
  };

  const handleSendChatMessage = async (text: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    const lower = cleanText.toLowerCase();

    if (
      lower === 'stop' ||
      lower === 'cancel' ||
      lower.includes('stop generating') ||
      lower.includes('stop the working') ||
      lower.includes('stop ai')
    ) {
      if (isGenerating) {
        handleStopGeneration();
        return;
      }
    }

    const chatConfigUpdates = detectConfigUpdatesFromChat(cleanText);
    const isStartTrigger = isAutomationStartCommand(cleanText);
    const isNonDirective = isConversationalNonDirective(cleanText);

    let effectiveConfig = config;
    if (!isNonDirective) {
      effectiveConfig = {
        ...config,
        ...chatConfigUpdates,
        activeSessionDirective: cleanText
      };
      setConfig(effectiveConfig);
      saveStudioConfig(effectiveConfig, true);
    } else if (Object.keys(chatConfigUpdates).length > 0) {
      effectiveConfig = { ...config, ...chatConfigUpdates };
      setConfig(effectiveConfig);
      saveStudioConfig(effectiveConfig, true);
    }

    const userMsg: ChatMessage = {
      id: `msg_${Date.now()}`,
      sender: 'user',
      text: cleanText,
      timestamp: new Date().toISOString()
    };
    const updatedHistory = [...chatHistory, userMsg];
    setChatHistory(updatedHistory);

    if (isStartTrigger) {
      if (!isGenerating) {
        await handleExecuteGeneration(
          effectiveConfig.activeSessionDirective,
          updatedHistory,
          effectiveConfig
        );
      }
      return;
    }

    setIsSendingChat(true);

    try {
      const response = await sendChatMessageToGemini(
        cleanText,
        updatedHistory,
        directives,
        effectiveConfig,
        {
          selectedApps: selectedAppObjects,
          videosList
        }
      );

      setHasServerKey(true);
      setAiStatus({
        status: 'connected',
        model: response.modelUsed || effectiveConfig.model,
        latencyMs: response.latencyMs,
        hasServerKey: true
      });

      const botMsg: ChatMessage = {
        id: `msg_${Date.now() + 1}`,
        sender: 'assistant',
        text: response.replyText,
        modelUsed: response.modelUsed,
        timestamp: new Date().toISOString()
      };
      setChatHistory(prev => [...prev, botMsg]);
    } catch (err: any) {
      const errText = err?.message || 'Unable to reach Gemini API.';
      setAiStatus(prev => ({
        ...prev,
        status: errText.toLowerCase().includes('api key is required') ? 'disconnected' : 'error',
        error: errText
      }));
      const errMsg: ChatMessage = {
        id: `msg_err_${Date.now()}`,
        sender: 'assistant',
        text: `⚠️ ${errText}`,
        timestamp: new Date().toISOString()
      };
      setChatHistory(prev => [...prev, errMsg]);
      toast(errText, 'error');
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleAddDirective = (rule: string) => {
    const newDir: BrainMemoryDirective = {
      id: `dir_${Date.now()}`,
      rule,
      category: 'general',
      createdAt: new Date().toISOString(),
      active: true
    };
    const updated = [...directives, newDir];
    setDirectives(updated);
    saveBrainDirectives(updated, true);
    toast('Rule saved to server & local memory', 'success');
  };

  const handleRemoveDirective = (id: string) => {
    const updated = directives.filter(d => d.id !== id);
    setDirectives(updated);
    saveBrainDirectives(updated, true);
  };

  const handleExecuteGeneration = async (
    customInstruction?: string,
    overrideHistory?: ChatMessage[],
    overrideConfig?: StudioConfig
  ) => {
    const activeConfig = overrideConfig || config;
    const activeHistory = overrideHistory || chatHistory;
    const targets = selectedAppObjects;

    if (targets.length === 0) {
      toast('Select at least 1 target app first', 'error');
      setIsAppSelectorModalOpen(true);
      return;
    }

    let effectiveInstruction = customInstruction;
    if (!effectiveInstruction || isConversationalNonDirective(effectiveInstruction)) {
      const recentUserDirectives = activeHistory
        .filter(
          m =>
            m.sender === 'user' &&
            !isConversationalNonDirective(m.text) &&
            m.text.trim().length > 4
        )
        .slice(-4)
        .map(m => m.text.trim());

      effectiveInstruction =
        recentUserDirectives.length > 0
          ? recentUserDirectives.join(' | ')
          : (!isConversationalNonDirective(activeConfig.activeSessionDirective || '') &&
              activeConfig.activeSessionDirective) ||
            activeConfig.customTopic ||
            'Genuine everyday human reviews mixing casual feedback with realistic user issues.';
    }

    abortGenerationRef.current = false;
    setShowControlsDrawer(false);
    setShowDirectives(false);
    setIsGenerating(true);
    setBatchProgress({
      current: 0,
      total: targets.length,
      percent: 0,
      currentAppName: targets[0]?.name || ''
    });

    let totalAutopilotGenerated = 0;
    let directPublishedCount = 0;
    let failedAppsCount = 0;
    let lastErrorMessage = '';

    for (let i = 0; i < targets.length; i++) {
      if (abortGenerationRef.current) break;

      const app = targets[i];
      const appTitle = app.name || app.title || `App ${i + 1}`;
      const appRatingStr = app.rating ? `${Number(app.rating).toFixed(1)}★` : '4.3★';

      setBatchProgress({
        current: i + 1,
        total: targets.length,
        percent: Math.round(((i + 1) / targets.length) * 100),
        currentAppName: appTitle
      });

      const stepStartMsg: ChatMessage = {
        id: `msg_start_${Date.now()}_${i}`,
        sender: 'assistant',
        text: `⏳ [${i + 1}/${targets.length}] Generating ${activeConfig.reviewsPerApp} reviews for "${appTitle}"...`,
        timestamp: new Date().toISOString()
      };
      setChatHistory(prev => [...prev, stepStartMsg]);

      try {
        let actualModelUsed = sanitizeModelId(activeConfig.model);
        const appKeySet = new Set(
          [app.id, app.slug]
            .filter(Boolean)
            .map((k: any) => String(k).toLowerCase().trim())
        );
        const existingStagedForApp = stagedReviews
          .filter(r => {
            const rk1 = String(r.appId || '').toLowerCase().trim();
            const rk2 = String(r.appSlug || '').toLowerCase().trim();
            return (rk1 && appKeySet.has(rk1)) || (rk2 && appKeySet.has(rk2));
          })
          .map(r => ({ userName: r.userName, reviewText: r.reviewText }));

        const generated = await generateReviewsForAppWithGemini(
          app,
          activeConfig.reviewsPerApp,
          directives,
          activeConfig,
          effectiveInstruction,
          activeHistory,
          videosList,
          (chunkReviews, chunkIdx, totalChunks, modelUsed) => {
            if (abortGenerationRef.current) return;
            if (modelUsed) actualModelUsed = sanitizeModelId(modelUsed);
            if (activeConfig.publishMode !== 'auto_direct') {
              setStagedReviews(prev => [...chunkReviews, ...prev]);
            }
            if (totalChunks > 1) {
              setBatchProgress({
                current: i + 1,
                total: targets.length,
                percent: Math.min(
                  99,
                  Math.round(((i + chunkIdx / totalChunks) / targets.length) * 100)
                ),
                currentAppName: `${appTitle} (${chunkIdx}/${totalChunks})`
              });
            }
          },
          existingStagedForApp
        );

        if (abortGenerationRef.current) break;

        if (activeConfig.publishMode === 'auto_direct') {
          await createAdminReviewItemsBatch(
            generated.map(review => ({
              id: review.id,
              appId: review.appId,
              appName: review.appName,
              appSlug: review.appSlug,
              userName: review.userName,
              rating: review.rating,
              reviewText: review.reviewText,
              timestamp: review.timestamp,
              status: 'published',
              source: 'community',
              helpful_count: typeof review.helpful_count === 'number' ? review.helpful_count : 0
            }))
          );
          directPublishedCount += generated.length;
        } else {
          totalAutopilotGenerated += generated.length;
        }

        setHasServerKey(true);
        setAiStatus(prev => ({
          ...prev,
          status: 'connected',
          model: actualModelUsed,
          hasServerKey: true,
          error: undefined
        }));

        const isLast = i === targets.length - 1;
        const liveMsg: ChatMessage = {
          id: `msg_auto_${Date.now()}_${i}`,
          sender: 'assistant',
          modelUsed: actualModelUsed,
          text: `✅ [${appTitle}] done (${i + 1}/${targets.length}) — ${generated.length} reviews (${appRatingStr}).${
            !isLast ? ` Next: "${targets[i + 1]?.name || 'Next'}"` : ' All selected apps complete!'
          }`,
          previewReviews: generated.slice(0, 3).map(r => ({
            userName: r.userName,
            rating: r.rating,
            reviewText: r.reviewText,
            appName: r.appName
          })),
          timestamp: new Date().toISOString()
        };
        setChatHistory(prev => [...prev, liveMsg]);

        if (!isLast && !abortGenerationRef.current) {
          await new Promise(resolve => setTimeout(resolve, 120));
        }
      } catch (err: any) {
        failedAppsCount++;
        lastErrorMessage = err?.message || 'Gemini API request failed.';
        setAiStatus(prev => ({
          ...prev,
          status: lastErrorMessage.toLowerCase().includes('api key is required')
            ? 'disconnected'
            : 'error',
          error: lastErrorMessage
        }));
        const errMsg: ChatMessage = {
          id: `msg_auto_err_${Date.now()}_${i}`,
          sender: 'assistant',
          text: `⚠️ [${appTitle}] failed: ${lastErrorMessage}`,
          timestamp: new Date().toISOString()
        };
        setChatHistory(prev => [...prev, errMsg]);

        const errLower = lastErrorMessage.toLowerCase();
        if (errLower.includes('api key') || errLower.includes('invalid or unauthorized')) {
          break;
        }
      }
    }

    const wasStopped = abortGenerationRef.current;
    setIsGenerating(false);
    const totalProduced =
      activeConfig.publishMode === 'auto_direct' ? directPublishedCount : totalAutopilotGenerated;

    if (wasStopped) {
      toast(`Stopped. ${totalProduced} reviews preserved.`, 'info');
    } else if (totalProduced === 0 && failedAppsCount > 0) {
      toast(`Generation failed: ${lastErrorMessage}`, 'error');
    } else if (activeConfig.publishMode === 'auto_direct') {
      toast(
        failedAppsCount > 0
          ? `Published ${directPublishedCount} reviews (${failedAppsCount} failed).`
          : `Published ${directPublishedCount} reviews live!`,
        failedAppsCount > 0 ? 'info' : 'success'
      );
      if (onReviewsGenerated) onReviewsGenerated();
    } else {
      toast(
        failedAppsCount > 0
          ? `Staged ${totalAutopilotGenerated} reviews (${failedAppsCount} failed).`
          : `${totalAutopilotGenerated} reviews ready in Staged Deck.`,
        failedAppsCount > 0 ? 'info' : 'success'
      );
    }
  };

  const handlePublishAppToFirestore = async (appId: string) => {
    const appReviews = stagedReviews.filter(r => String(r.appId || r.appSlug || '') === appId);
    if (appReviews.length === 0) return;
    setIsPublishing(true);

    try {
      await createAdminReviewItemsBatch(
        appReviews.map(review => ({
          id: review.id,
          appId: review.appId,
          appName: review.appName,
          appSlug: review.appSlug,
          userName: review.userName,
          rating: review.rating,
          reviewText: review.reviewText,
          timestamp: review.timestamp,
          status: 'published',
          source: 'community',
          helpful_count: typeof review.helpful_count === 'number' ? review.helpful_count : 0
        }))
      );

      setStagedReviews(prev => prev.filter(r => String(r.appId || r.appSlug || '') !== appId));
      toast(
        `Published ${appReviews.length} reviews for ${appReviews[0]?.appName || 'app'}!`,
        'success'
      );
      if (onReviewsGenerated) onReviewsGenerated();
    } catch (err: any) {
      toast(`Publish error: ${err.message}`, 'error');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleClearAppReviews = (appId: string) => {
    setStagedReviews(prev => prev.filter(r => String(r.appId || r.appSlug || '') !== appId));
    toast('Cleared reviews for this app', 'info');
  };

  const handlePublishAllToFirestore = async () => {
    if (stagedReviews.length === 0) return;
    setIsPublishing(true);

    try {
      const count = stagedReviews.length;
      await createAdminReviewItemsBatch(
        stagedReviews.map(review => ({
          id: review.id,
          appId: review.appId,
          appName: review.appName,
          appSlug: review.appSlug,
          userName: review.userName,
          rating: review.rating,
          reviewText: review.reviewText,
          timestamp: review.timestamp,
          status: 'published',
          source: 'community',
          helpful_count: typeof review.helpful_count === 'number' ? review.helpful_count : 0
        }))
      );

      setStagedReviews([]);
      toast(`Published ${count} reviews live!`, 'success');
      if (onReviewsGenerated) onReviewsGenerated();
    } catch (err: any) {
      toast(`Publish error: ${err.message}`, 'error');
    } finally {
      setIsPublishing(false);
    }
  };

  const realTargetCount = selectedAppObjects.length;
  const totalReviewsToProduce = realTargetCount * config.reviewsPerApp;
  const presetModelIds = PRESET_GEMINI_MODELS.map(m => m.id);
  const isCustomModel = !presetModelIds.includes(config.model);
  const optimizedSiteLogo = settings?.logo_url ? getOptimizedImageUrl(settings.logo_url, 64) : '';
  const activeRulesCount = directives.filter(d => d.active).length;

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Compact 2-Row Mobile / 1-Row Desktop Header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-2 sm:px-3.5 py-1.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1.5 z-20 flex-shrink-0">
        {/* Row 1 (Mobile) / Left+Center (Desktop): Targets + Model + Real Key Status */}
        <div className="flex items-center justify-between lg:justify-start gap-1.5 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1 lg:flex-initial">
            <button
              type="button"
              onClick={() => setIsAppSelectorModalOpen(true)}
              className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] flex items-center gap-1 transition cursor-pointer active:scale-95 flex-shrink-0"
              title="Select target catalog apps"
            >
              <Layers className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              <span>Apps ({realTargetCount})</span>
            </button>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-1.5 py-0.5 min-w-0 flex-1 sm:flex-initial">
              <Cpu className="w-3 h-3 text-emerald-500 flex-shrink-0" />
              <select
                value={isCustomModel ? config.model : config.model || 'gemini-4-hydrogen'}
                onChange={e => handleQuickModelChange(e.target.value)}
                className="bg-transparent text-[11px] font-bold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer py-0.5 w-full sm:w-auto sm:max-w-[165px] truncate"
                title="Switch active Gemini model"
              >
                <option value="gemini-4-hydrogen" className="bg-slate-900 text-white">
                  G4 Hydrogen (Default)
                </option>
                <option value="gemini-3.1-flash-lite" className="bg-slate-900 text-white">
                  G3.1 Flash Lite
                </option>
                <option value="gemini-flash-latest" className="bg-slate-900 text-white">
                  Flash Latest
                </option>
                {isCustomModel && (
                  <option value={config.model} className="bg-slate-900 text-amber-300">
                    {config.model}
                  </option>
                )}
                <option value="__custom__" className="bg-slate-900 text-emerald-400">
                  + Custom / Key...
                </option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsApiKeyModalOpen(true)}
            className={`px-2 py-1 rounded-lg text-[11px] font-bold transition border flex items-center gap-1 cursor-pointer active:scale-95 flex-shrink-0 ${
              aiStatus.status === 'connected'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : aiStatus.status === 'testing'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
            }`}
            title={
              aiStatus.status === 'connected'
                ? `Verified ${aiStatus.model}${aiStatus.latencyMs !== undefined ? ` (${aiStatus.latencyMs}ms)` : ''}`
                : aiStatus.error || 'Configure Gemini API Key & Model'
            }
          >
            <Key className="w-3 h-3 flex-shrink-0" />
            <span
              className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                aiStatus.status === 'connected'
                  ? 'bg-emerald-500'
                  : aiStatus.status === 'testing'
                  ? 'bg-amber-500 animate-pulse'
                  : 'bg-rose-500'
              }`}
            />
            <span className="whitespace-nowrap">
              {aiStatus.status === 'connected'
                ? aiStatus.latencyMs !== undefined
                  ? `${aiStatus.latencyMs}ms`
                  : 'Live'
                : aiStatus.status === 'testing'
                ? 'Checking'
                : aiStatus.status === 'error'
                ? 'Error'
                : 'Set Key'}
            </span>
          </button>
        </div>

        {/* Row 2 (Mobile) / Right (Desktop): View Switch + Setup + Rules + Generate + Reset */}
        <div className="flex items-center justify-between lg:justify-end gap-1.5">
          <div className="flex items-center gap-1">
            {/* Compact Chat / Deck Switcher */}
            <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setActiveTab('studio')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold flex items-center gap-1 transition cursor-pointer ${
                  activeTab === 'studio'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <MessageSquare className="w-3 h-3" />
                <span>Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('staged')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold flex items-center gap-1 transition cursor-pointer ${
                  activeTab === 'staged'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Deck</span>
                {stagedReviews.length > 0 && (
                  <span
                    className={`px-1 rounded text-[10px] font-black ${
                      activeTab === 'staged'
                        ? 'bg-white/20 text-white'
                        : 'bg-emerald-500 text-white'
                    }`}
                  >
                    {stagedReviews.length}
                  </span>
                )}
              </button>
            </div>

            {activeTab === 'studio' && (
              <>
                <button
                  type="button"
                  onClick={handleToggleControls}
                  className={`px-2 py-1 rounded-lg border transition flex items-center gap-1 font-bold cursor-pointer active:scale-95 text-[11px] ${
                    showControlsDrawer
                      ? 'bg-blue-600 text-white border-blue-500'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                  title="Generation Setup"
                >
                  <Sliders className="w-3 h-3" />
                  <span className="hidden xs:inline sm:inline">Setup</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleDirectives}
                  className={`px-2 py-1 rounded-lg border transition flex items-center gap-1 font-bold cursor-pointer active:scale-95 text-[11px] ${
                    showDirectives
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                  title="Store Brain Rules"
                >
                  <BrainCircuit className="w-3 h-3" />
                  <span className="text-[10px] font-bold">{activeRulesCount}</span>
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-1">
            {isGenerating ? (
              <button
                type="button"
                onClick={handleStopGeneration}
                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition flex items-center gap-1 cursor-pointer active:scale-95 text-[11px]"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={realTargetCount === 0}
                onClick={() => handleExecuteGeneration()}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold transition flex items-center gap-1 shadow-xs cursor-pointer active:scale-95 text-[11px]"
              >
                <Sparkles className="w-3 h-3" />
                <span>Generate ({totalReviewsToProduce})</span>
              </button>
            )}

            {activeTab === 'studio' && (
              <button
                type="button"
                onClick={() => setChatHistory([])}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                title="Clear Chat"
                aria-label="Clear Chat"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Compact Real-time Progress Bar */}
      {isGenerating && (
        <div className="bg-emerald-50 dark:bg-emerald-950/90 border-b border-emerald-200 dark:border-emerald-500/30 px-2.5 sm:px-3.5 py-1.5 flex items-center justify-between text-[11px] text-emerald-800 dark:text-emerald-200 flex-shrink-0 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping flex-shrink-0" />
            <span className="font-bold truncate">
              {batchProgress.current}/{batchProgress.total} · {batchProgress.currentAppName}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
              {batchProgress.percent}%
            </span>
            {activeTab === 'studio' && stagedReviews.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('staged')}
                className="px-2 py-0.5 rounded bg-indigo-600 text-white font-bold text-[10px] cursor-pointer"
              >
                Deck ({stagedReviews.length})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 h-full min-h-0 flex flex-col w-full overflow-hidden">
        {activeTab === 'studio' ? (
          <ChatWorkspace
            chatHistory={chatHistory}
            directives={directives}
            selectedAppIds={selectedAppIds}
            appsCount={appsList.length}
            config={config}
            websiteLogoUrl={optimizedSiteLogo}
            siteTitle={settings?.site_title || 'AI Review Studio'}
            onChangeConfig={updates => {
              const next: StudioConfig = { ...configRef.current, ...updates };
              configRef.current = next;
              setConfig(next);
              saveStudioConfig(next, true);
            }}
            onSendMessage={handleSendChatMessage}
            onAddDirective={handleAddDirective}
            onRemoveDirective={handleRemoveDirective}
            onClearChat={() => setChatHistory([])}
            onTriggerGeneration={handleExecuteGeneration}
            onStopGeneration={handleStopGeneration}
            onOpenAppSelector={() => setIsAppSelectorModalOpen(true)}
            onOpenStagedDeck={() => setActiveTab('staged')}
            isGenerating={isGenerating}
            isSendingChat={isSendingChat}
            batchProgress={batchProgress}
            showControlsDrawer={showControlsDrawer}
            setShowControlsDrawer={setShowControlsDrawer}
            showDirectives={showDirectives}
            setShowDirectives={setShowDirectives}
            aiStatus={aiStatus}
          />
        ) : (
          <StagedQueue
            stagedReviews={stagedReviews}
            appsList={appsList}
            onDeleteReview={id => setStagedReviews(prev => prev.filter(r => r.id !== id))}
            onClearAll={() => setStagedReviews([])}
            onClearAppReviews={handleClearAppReviews}
            onUpdateReview={(id, updates) =>
              setStagedReviews(prev => prev.map(r => (r.id === id ? { ...r, ...updates } : r)))
            }
            onPublishAllToFirestore={handlePublishAllToFirestore}
            onPublishAppToFirestore={handlePublishAppToFirestore}
            isPublishing={isPublishing}
            onBackToChat={() => setActiveTab('studio')}
          />
        )}
      </div>

      {/* App Selector Modal */}
      {isAppSelectorModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-slate-950/85 backdrop-blur-xs"
          onClick={e => {
            if (e.target === e.currentTarget) setIsAppSelectorModalOpen(false);
          }}
        >
          <div className="w-full h-full sm:h-[88vh] sm:max-h-[760px] max-w-3xl shadow-2xl rounded-none sm:rounded-2xl overflow-hidden border-0 sm:border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900">
            <AppSelector
              appsList={appsList}
              selectedAppIds={selectedAppIds}
              onChangeSelection={setSelectedAppIds}
              searchQuery={appSearch}
              setSearchQuery={setAppSearch}
              selectedCategory={appCategory}
              setSelectedCategory={setAppCategory}
              onClose={() => setIsAppSelectorModalOpen(false)}
              isModal={true}
              aiStatus={aiStatus}
            />
          </div>
        </div>
      )}

      {/* API Key & Model Modal */}
      <ApiKeyModal
        isOpen={isApiKeyModalOpen}
        onClose={() => setIsApiKeyModalOpen(false)}
        config={config}
        hasServerKey={hasServerKey}
        aiStatus={aiStatus}
        onSaveConfig={(updates, options) => {
          const nextModel = sanitizeModelId(
            updates.model || configRef.current.model || 'gemini-4-hydrogen'
          );
          const nextKey =
            typeof updates.apiKey === 'string' ? updates.apiKey : configRef.current.apiKey;
          const srvHasKey =
            typeof options?.serverHasKey === 'boolean' ? options.serverHasKey : hasServerKey;
          const effectiveHasKey = Boolean(nextKey || srvHasKey);
          const next: StudioConfig = {
            ...configRef.current,
            ...updates,
            apiKey: nextKey,
            model: nextModel
          };
          configRef.current = next;
          setHasServerKey(effectiveHasKey);
          setConfig(next);
          saveStudioConfig(next, false);
          if (effectiveHasKey) {
            verifyConnectionOnServer(nextKey, nextModel, true, effectiveHasKey);
          } else {
            verifyAbortRef.current?.abort();
            verifyReqIdRef.current++;
            setAiStatus({
              status: 'disconnected',
              model: nextModel,
              hasServerKey: false,
              error: 'No Gemini API key configured'
            });
            toast('Gemini API Key cleared.', 'info');
          }
        }}
      />
    </div>
  );
};

export default AdminAIReviewStudioTab;
