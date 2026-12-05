import React, { useState, useEffect } from 'react';
import {
  Key,
  X,
  ExternalLink,
  RefreshCw,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Server
} from 'lucide-react';
import { StudioConfig, AiConnectionStatus } from './types';
import { adminFetch } from '../../../services/adminAuthService';

export const PRESET_GEMINI_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash (Default)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (Low Quota)' },
  { id: 'gemini-flash-latest', label: 'Gemini Flash Latest (Auto)' }
];

const PRESET_IDS = PRESET_GEMINI_MODELS.map(m => m.id);

interface ApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: StudioConfig;
  hasServerKey?: boolean;
  aiStatus?: AiConnectionStatus;
  onSaveConfig: (
    newConfig: Partial<StudioConfig>,
    options?: { clearKey?: boolean; serverHasKey?: boolean }
  ) => void;
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  isOpen,
  onClose,
  config,
  hasServerKey = false,
  aiStatus,
  onSaveConfig
}) => {
  const [apiKeyInput, setApiKeyInput] = useState(config.apiKey || '');
  const [showKey, setShowKey] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<string>(() => {
    const m = config.model || 'gemini-4-hydrogen';
    return PRESET_IDS.includes(m) ? m : 'custom';
  });
  const [customModelInput, setCustomModelInput] = useState(() => {
    const m = config.model || 'gemini-4-hydrogen';
    return PRESET_IDS.includes(m) ? '' : m;
  });
  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
  const [testMessage, setTestMessage] = useState('');
  const [testLatency, setTestLatency] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setApiKeyInput(config.apiKey || '');
      const m = config.model || 'gemini-4-hydrogen';
      if (PRESET_IDS.includes(m)) {
        setSelectedPreset(m);
        setCustomModelInput('');
      } else {
        setSelectedPreset('custom');
        setCustomModelInput(m);
      }
      setTestStatus('idle');
      setTestMessage('');
      setTestLatency(null);
    }
  }, [isOpen, config.apiKey, config.model]);

  if (!isOpen) return null;

  const activeModelName =
    selectedPreset === 'custom'
      ? customModelInput.trim() || 'gemini-4-hydrogen'
      : selectedPreset;

  const runLiveVerification = async (
    keyToTest: string,
    modelToTest: string
  ): Promise<{
    ok: boolean;
    modelUsed: string;
    latencyMs?: number;
    message: string;
  }> => {
    const srvController = new AbortController();
    const srvTimer = setTimeout(() => srvController.abort(), 12000);
    try {
      const srvRes = await adminFetch('/api/v1/admin/community/aistudio-gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test',
          apiKey: keyToTest,
          model: modelToTest
        }),
        signal: srvController.signal
      });
      clearTimeout(srvTimer);

      const srvData = await srvRes.json().catch(() => ({}));
      const latency = typeof srvData.latencyMs === 'number' ? srvData.latencyMs : undefined;
      if (srvRes.ok && srvData.success) {
        const resolvedModel = srvData.model || modelToTest;
        return {
          ok: true,
          modelUsed: resolvedModel,
          latencyMs: latency,
          message: `Verified ${resolvedModel}${latency !== undefined ? ` (${latency}ms)` : ''} — Live & Ready.`
        };
      }
      return {
        ok: false,
        modelUsed: srvData.model || modelToTest,
        latencyMs: latency,
        message: srvData.error || `Verification failed (HTTP ${srvRes.status}).`
      };
    } catch (err: any) {
      clearTimeout(srvTimer);
      throw new Error(
        err?.name === 'AbortError'
          ? 'Connection test timed out. Try again or switch to gemini-3.1-flash-lite.'
          : err?.message || 'Unable to verify API key on server.'
      );
    }
  };

  const handleTestKey = async () => {
    const keyToTest = apiKeyInput.trim();
    if (!keyToTest && !hasServerKey) {
      setTestStatus('error');
      setTestMessage('Paste a Google Gemini API key (AIzaSy...) first.');
      return;
    }
    setTestStatus('testing');
    setTestMessage(`Testing "${activeModelName}" on backend...`);
    setTestLatency(null);

    try {
      const result = await runLiveVerification(keyToTest, activeModelName);
      setTestLatency(result.latencyMs ?? null);
      if (result.ok) {
        setTestStatus('success');
        setTestMessage(result.message);
      } else {
        setTestStatus('error');
        setTestMessage(result.message);
      }
    } catch (err: any) {
      setTestStatus('error');
      setTestMessage(err.message);
    }
  };

  const handleSave = async () => {
    const cleanKey = apiKeyInput.trim();
    setIsSaving(true);
    let serverHasKey = hasServerKey;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await adminFetch('/api/v1/admin/community/aistudio-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clearKey: cleanKey === '',
          config: {
            apiKey: cleanKey,
            model: activeModelName
          }
        }),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (typeof json?.hasServerKey === 'boolean') {
          serverHasKey = json.hasServerKey;
        }
      }
    } catch (_) {
      clearTimeout(timer);
    }

    onSaveConfig(
      {
        apiKey: cleanKey,
        model: activeModelName
      },
      {
        clearKey: cleanKey === '',
        serverHasKey
      }
    );

    setIsSaving(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border-t sm:border border-slate-800 rounded-t-2xl sm:rounded-2xl max-w-md w-full max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Key className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <h3 className="text-xs sm:text-sm font-bold text-slate-100 truncate">
              Gemini Key & Model
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 space-y-3 text-xs overflow-y-auto flex-1 min-h-0">
          {/* Live Status Banner */}
          {aiStatus && (
            <div
              className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                aiStatus.status === 'connected'
                  ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                  : aiStatus.status === 'testing'
                  ? 'bg-amber-950/40 border-amber-500/30 text-amber-300'
                  : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
              }`}
            >
              <span className="truncate font-medium">
                {aiStatus.status === 'connected'
                  ? `Live: ${aiStatus.model}`
                  : aiStatus.status === 'testing'
                  ? `Testing ${aiStatus.model}...`
                  : aiStatus.error || 'No verified API key active'}
              </span>
              {aiStatus.status === 'connected' && typeof aiStatus.latencyMs === 'number' && (
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/60 flex-shrink-0">
                  {aiStatus.latencyMs}ms
                </span>
              )}
            </div>
          )}

          {/* API Key Field */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-slate-300 font-semibold">Gemini API Key</label>
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noreferrer"
                className="text-emerald-400 hover:underline flex items-center gap-1 font-semibold text-[11px]"
              >
                <span>Get Key</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="relative flex items-center">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={e => {
                  setApiKeyInput(e.target.value);
                  if (testStatus !== 'idle') setTestStatus('idle');
                }}
                placeholder={
                  hasServerKey
                    ? 'Server key active (optional: paste override key)'
                    : 'Paste AIzaSy... Gemini API key'
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-3 pr-9 py-2.5 text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="absolute right-2 text-slate-400 hover:text-slate-200 p-1.5 cursor-pointer"
                title={showKey ? 'Hide API Key' : 'Show API Key'}
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            {hasServerKey && !apiKeyInput.trim() && (
              <p className="mt-1.5 text-[11px] text-emerald-400/90 flex items-center gap-1">
                <Server className="w-3 h-3 flex-shrink-0" />
                <span>Backend server key is configured and ready.</span>
              </p>
            )}
          </div>

          {/* Model Selector */}
          <div>
            <label className="block text-slate-300 font-semibold mb-1">Active Model</label>
            <select
              value={selectedPreset}
              onChange={e => {
                setSelectedPreset(e.target.value);
                if (testStatus !== 'idle') setTestStatus('idle');
              }}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 font-medium"
            >
              {PRESET_GEMINI_MODELS.map(m => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
              <option value="custom">Custom Model ID...</option>
            </select>

            {selectedPreset === 'custom' && (
              <input
                type="text"
                value={customModelInput}
                onChange={e => setCustomModelInput(e.target.value)}
                placeholder="e.g. gemini-4-hydrogen"
                className="mt-2 w-full bg-slate-950 border border-amber-600/50 rounded-xl px-3 py-2 text-xs font-mono text-amber-200 placeholder-slate-600 focus:outline-none focus:border-amber-400"
              />
            )}
          </div>

          {/* Live Test Output */}
          {testMessage && (
            <div
              className={`p-2.5 rounded-xl text-[11px] flex items-start justify-between gap-2 ${
                testStatus === 'success'
                  ? 'bg-emerald-950/50 border border-emerald-500/40 text-emerald-300'
                  : testStatus === 'error'
                  ? 'bg-rose-950/50 border border-rose-500/40 text-rose-300'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              <div className="flex items-start gap-1.5 min-w-0">
                {testStatus === 'success' && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0 mt-0.5" />
                )}
                {testStatus === 'error' && (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0 mt-0.5" />
                )}
                <span className="leading-snug break-words">{testMessage}</span>
              </div>
              {testLatency !== null && testStatus === 'success' && (
                <span className="font-mono text-[10px] bg-emerald-900/60 px-1.5 py-0.5 rounded flex-shrink-0">
                  {testLatency}ms
                </span>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex-shrink-0">
          <button
            type="button"
            onClick={handleTestKey}
            disabled={testStatus === 'testing' || isSaving}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testStatus === 'testing' ? 'animate-spin text-emerald-400' : ''}`} />
            <span>Test</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer shadow-xs"
            >
              {isSaving ? 'Saving...' : 'Save & Verify'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
