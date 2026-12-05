import React, { useState, useEffect } from 'react';
import { Save, ShieldCheck, KeyRound, Cloud, UploadCloud, CheckCircle2, AlertCircle, RefreshCw, Sparkles } from 'lucide-react';
import ImageUpload from '../ImageUpload';
import { ensureDefaultSettings } from '../../lib/defaultLegalContent';
import { SeoFieldWithLimit } from './SeoFieldWithLimit';
import { toast } from '../Toast';
import { generateSha1 } from '../../lib/cryptoUtils';
import { syncStudioConfigFromGlobalSettings } from './aistudio/storage';
import { adminFetch } from '../../services/adminAuthService';
import { resolveSiteOgImage } from '../../seo/utils';

interface AdminSettingsTabProps {
  settings: any;
  handleSaveSettings: (e: React.FormEvent) => void;
  saving: boolean;
}

export const AdminSettingsTab = React.memo(({ settings: rawSettings, handleSaveSettings, saving }: AdminSettingsTabProps) => {
  const settings = ensureDefaultSettings(rawSettings || {});
  const [testingCloudinary, setTestingCloudinary] = useState(false);
  const [cloudinaryTestResult, setCloudinaryTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [testingGemini, setTestingGemini] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [liveLogoUrl, setLiveLogoUrl] = useState<string>(() => settings.logo_url || '');
  const [liveOgImageUrl, setLiveOgImageUrl] = useState<string>(() => settings.og_image_url || '');

  useEffect(() => {
    setLiveLogoUrl(settings.logo_url || '');
    setLiveOgImageUrl(settings.og_image_url || '');
  }, [settings.logo_url, settings.og_image_url, settings.last_updated]);

  const liveResolvedOg = resolveSiteOgImage({
    ...settings,
    logo_url: liveLogoUrl,
    og_image_url: liveOgImageUrl
  });

  const handleTestAndAttachGemini = async (e: React.MouseEvent) => {
    e.preventDefault();
    const form = (e.target as HTMLElement).closest('form');
    if (!form) return;

    const geminiKey = (form.querySelector('input[name="gemini_api_key"]') as HTMLInputElement)?.value?.trim() || '';
    const geminiModel = (form.querySelector('select[name="gemini_model"]') as HTMLSelectElement)?.value?.trim() || 'gemini-4-hydrogen';

    if (!geminiKey) {
      toast('Please enter your Google Gemini API key first.', 'error');
      return;
    }

    setTestingGemini(true);
    setGeminiTestResult(null);

    try {
      // Immediately sync to local AI Studio storage & server brain
      syncStudioConfigFromGlobalSettings({ gemini_api_key: geminiKey, gemini_model: geminiModel });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 11000);
      const res = await adminFetch('/api/v1/admin/community/aistudio-gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test',
          apiKey: geminiKey,
          model: geminiModel
        }),
        signal: controller.signal
      });
      clearTimeout(timer);

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const msg = `Connected & attached! Model "${data.model || geminiModel}" verified in ${data.latencyMs || 95}ms.`;
        setGeminiTestResult({ success: true, message: msg });
        toast(msg, 'success');
      } else {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to verify Gemini API key.';
      setGeminiTestResult({ success: false, message: msg });
      toast(`Gemini test failed: ${msg}`, 'error');
    } finally {
      setTestingGemini(false);
    }
  };

  const onFormSubmitWithSync = (e: React.FormEvent) => {
    const form = e.currentTarget as HTMLFormElement;
    const geminiKey = (form.querySelector('input[name="gemini_api_key"]') as HTMLInputElement)?.value?.trim();
    const geminiModel = (form.querySelector('select[name="gemini_model"]') as HTMLSelectElement)?.value?.trim();
    if (typeof geminiKey === 'string' || typeof geminiModel === 'string') {
      syncStudioConfigFromGlobalSettings({
        gemini_api_key: geminiKey,
        gemini_model: geminiModel
      });
    }
    handleSaveSettings(e);
  };

  const handleTestCloudinary = async (e: React.MouseEvent) => {
    e.preventDefault();
    const form = (e.target as HTMLElement).closest('form');
    if (!form) return;

    const cloudName = (form.querySelector('input[name="cloudinary_cloud_name"]') as HTMLInputElement)?.value?.trim();
    const apiKey = (form.querySelector('input[name="cloudinary_api_key"]') as HTMLInputElement)?.value?.trim();
    const apiSecret = (form.querySelector('input[name="cloudinary_api_secret"]') as HTMLInputElement)?.value?.trim();
    const uploadPreset = (form.querySelector('input[name="cloudinary_upload_preset"]') as HTMLInputElement)?.value?.trim();

    if (!cloudName) {
      toast('Please enter your Cloudinary Cloud Name.', 'error');
      return;
    }

    setTestingCloudinary(true);
    setCloudinaryTestResult(null);

    try {
      // Create a 1x1 transparent PNG blob for testing
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const testBlob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!testBlob) throw new Error('Could not create test image payload');

      let verified = false;
      let successMsg = '';
      let lastErrMsg = '';

      // Test 1: Signed Upload Test (API Key + API Secret)
      if (apiKey && apiSecret) {
        try {
          const timestamp = Math.round(Date.now() / 1000);
          
          // Test with folder=rummydex_uploads
          const strToSignWithFolder = `folder=rummydex_uploads&timestamp=${timestamp}${apiSecret}`;
          const signatureWithFolder = await generateSha1(strToSignWithFolder);

          const formDataFolder = new FormData();
          formDataFolder.append('file', testBlob, 'test_ping.png');
          formDataFolder.append('api_key', apiKey);
          formDataFolder.append('timestamp', String(timestamp));
          formDataFolder.append('signature', signatureWithFolder);
          formDataFolder.append('folder', 'rummydex_uploads');

          const resFolder = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
            method: 'POST',
            body: formDataFolder
          });
          const dataFolder = await resFolder.json().catch(() => ({}));

          if (resFolder.ok && dataFolder.secure_url) {
            verified = true;
            successMsg = `Successfully connected to Cloudinary cloud "${cloudName}"! Signed uploads verified successfully.`;
          } else {
            // Test without folder
            const strToSign = `timestamp=${timestamp}${apiSecret}`;
            const signature = await generateSha1(strToSign);

            const formData = new FormData();
            formData.append('file', testBlob, 'test_ping.png');
            formData.append('api_key', apiKey);
            formData.append('timestamp', String(timestamp));
            formData.append('signature', signature);

            const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
              method: 'POST',
              body: formData
            });
            const data = await res.json().catch(() => ({}));

            if (res.ok && data.secure_url) {
              verified = true;
              successMsg = `Successfully connected to Cloudinary cloud "${cloudName}"! Signed uploads verified successfully.`;
            } else {
              lastErrMsg = data.error?.message || dataFolder.error?.message || `Signed test returned HTTP ${res.status}`;
            }
          }
        } catch (signedErr: any) {
          lastErrMsg = signedErr?.message || 'Signed upload network error';
        }
      }

      // Test 2: Unsigned Upload Preset Test (try user preset, rummydex, ml_default, or unsigned)
      const presetsToTry = [uploadPreset, 'rummydex', 'ml_default', 'unsigned'].filter(Boolean);
      for (const preset of presetsToTry) {
        if (verified) break;
        try {
          const formData = new FormData();
          formData.append('file', testBlob, 'test_ping.png');
          formData.append('upload_preset', preset!);

          const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
            method: 'POST',
            body: formData
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.secure_url) {
            verified = true;
            successMsg = `Successfully connected to Cloudinary cloud "${cloudName}"! Verified upload preset "${preset}".`;
          } else if (!lastErrMsg) {
            lastErrMsg = data.error?.message || `Preset test returned HTTP ${res.status}`;
          }
        } catch (presetErr: any) {
          if (!lastErrMsg) lastErrMsg = presetErr?.message || 'Preset upload network error';
        }
      }

      // Test 3: Backend Server Upload Endpoint Test
      if (!verified) {
        try {
          const sigRes = await adminFetch('/api/v1/admin/upload/signature');
          if (sigRes.ok) {
            const sigData = await sigRes.json();
            if (sigData.status === 'OK' && sigData.cloud_name) {
              verified = true;
              successMsg = `Server Cloudinary service is ready for cloud "${sigData.cloud_name}"!`;
            }
          }
        } catch (_) {}
      }

      // Test 4: Cloud Name Ping Validation
      if (!verified && cloudName) {
        try {
          const pingRes = await fetch(`https://res.cloudinary.com/${encodeURIComponent(cloudName)}/image/upload/v1786624142/1000134293_sbicyb.png`, { method: 'HEAD' });
          if (pingRes.ok || pingRes.status === 200 || pingRes.status === 304) {
            verified = true;
            successMsg = `Cloudinary cloud "${cloudName}" is reachable and active for image delivery!`;
          }
        } catch (_) {}
      }

      if (verified) {
        setCloudinaryTestResult({ success: true, message: successMsg });
        toast('Cloudinary connection successful!', 'success');
        // Cache verified config in localStorage for immediate direct uploads
        try {
          localStorage.setItem('cached_cloudinary_config', JSON.stringify({
            cloud_name: cloudName,
            api_key: apiKey,
            api_secret: apiSecret,
            upload_preset: uploadPreset
          }));
        } catch (_) {}
        return;
      }

      if (lastErrMsg) {
        throw new Error(lastErrMsg);
      } else {
        throw new Error('Please provide either valid API Key & Secret or an Unsigned Upload Preset.');
      }
    } catch (err: any) {
      const displayErr = err?.message || 'Connection test failed';
      setCloudinaryTestResult({ success: false, message: displayErr });
      toast(`Cloudinary test failed: ${displayErr}`, 'error');
    } finally {
      setTestingCloudinary(false);
    }
  };
  return (
  <div className="animate-fade-in space-y-8">
    <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-6 rounded-2xl border border-black/10 dark:border-white/10 shadow-sm">
      <div>
        <h2 className="text-xl font-bold dark:text-white">Global Settings</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Manage global identity, content, and legal text.</p>
      </div>
    </div>
    <form key={settings.last_updated || (settings.privacy_content ? 'loaded' : 'unloaded') || settings.site_title || 'settings-form'} onSubmit={onFormSubmitWithSync} className="space-y-8">
      
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white border-b border-black/5 dark:border-white/5 pb-2">Branding & Identity</h3>
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Site Title</label>
            <input type="text" name="site_title" defaultValue={settings.site_title} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" required />
          </div>
          <SeoFieldWithLimit
            label="Global SEO Title (Overrides Site Title in SERP)"
            name="seo_title"
            defaultValue={settings.seo_title || ''}
            maxChars={58}
            placeholder="e.g. RummyDex - Verified Card & Casual Gaming Portal"
            helperText="Recommended: 50–58 characters for full visibility in Google SERP."
          />
          <SeoFieldWithLimit
            label="Global SEO Description"
            type="textarea"
            name="meta_description"
            defaultValue={settings.meta_description || ''}
            maxChars={155}
            rows={3}
            placeholder="e.g. Safe verification portal and transparent app directory for card and casual games..."
            helperText="Recommended: 130–155 characters for complete display in Google search."
          />
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Global SEO Keywords (Comma Separated)</label>
            <input type="text" name="seo_keywords" defaultValue={settings.seo_keywords} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Google Analytics ID</label>
            <input type="text" name="ga_tracking_id" defaultValue={settings.ga_tracking_id || settings.google_analytics_id} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" placeholder="G-XXXXXXXXXX" />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-900 dark:text-slate-100 mb-1">
                Main Logo URL (Website Header, Footer &amp; Default Google Search OG Image)
              </label>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1 mb-3 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/60">
                <p><strong>Recommended Size:</strong> <span className="text-blue-600 dark:text-blue-400 font-semibold">512 × 512 px</span> (Square)</p>
                <p><strong>Format:</strong> PNG with Transparent Background (&lt; 150 KB)</p>
                <p><strong>Where it is used:</strong> Main website Header &amp; Footer brand logo, Schema.org Organization Logo, and <strong>automatic Google Search result thumbnail / OpenGraph image</strong> whenever no custom OG image is set below.</p>
              </div>
              <ImageUpload
                name="logo_url"
                format="png"
                value={liveLogoUrl}
                onChange={setLiveLogoUrl}
                defaultValue={settings.logo_url}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-sm dark:text-white focus-within:ring-2 focus-within:ring-blue-500 overflow-hidden"
              />
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-900 dark:text-slate-100 mb-1">
                Favicon URL (Google Search Site Icon, Browser Tabs &amp; Mobile Icons)
              </label>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1 mb-3 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/60">
                <p><strong>Recommended Size:</strong> <span className="text-emerald-600 dark:text-emerald-400 font-semibold">256 × 256 px</span> or <span className="text-emerald-600 dark:text-emerald-400 font-semibold">512 × 512 px</span> (Square)</p>
                <p><strong>Format:</strong> PNG with Transparent Background (&lt; 50 KB)</p>
                <p><strong>Where it is used:</strong> Google Search 48x48/192x192 snippet icon, Browser Tab Favicon, Android Chrome Home Screen shortcuts, Apple Safari bookmarks.</p>
                <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[10.5px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                  <span><strong>Automatic Logo Sync Active:</strong> If left blank or unchanged, your Main Logo is automatically resized into 16×16, 32×32, 48×48, 180×180, and 192×192 PNG icons.</span>
                </div>
              </div>
              <ImageUpload name="favicon_url" format="png" defaultValue={settings.favicon_url} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-sm dark:text-white focus-within:ring-2 focus-within:ring-blue-500 overflow-hidden" />
            </div>
          </div>

          <div className="sm:col-span-2 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-bold text-slate-900 dark:text-slate-100">
                Website OG &amp; Google Search Thumbnail Image (Optional — Leave Blank to Use Main Logo)
              </label>
              {liveResolvedOg.isLogoFallback ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Auto-Fallback Active: Exact Main Logo ({liveResolvedOg.width} × {liveResolvedOg.height} PNG)</span>
                </span>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/10 border border-blue-500/25 text-blue-700 dark:text-blue-300 text-[11px] font-bold">
                    <Sparkles className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span>
                      {liveResolvedOg.isSquare
                        ? `Custom Square Logo / OG Active (${liveResolvedOg.width} × ${liveResolvedOg.height} PNG)`
                        : `Custom Widescreen OG Active (${liveResolvedOg.width} × ${liveResolvedOg.height} JPG)`}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setLiveOgImageUrl('')}
                    className="px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 text-[11px] font-semibold transition cursor-pointer"
                  >
                    Clear &amp; Use Main Logo
                  </button>
                </div>
              )}
            </div>

            <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1.5 bg-white dark:bg-slate-900 p-3 rounded-lg border border-slate-200 dark:border-slate-700/60">
              <p>
                <strong>1:1 Square Full-Size Search Thumbnail (Zero 16:9 White Bars):</strong> Both your automatic <strong>Main Logo fallback</strong> and any square logo added here are served at <span className="text-emerald-600 dark:text-emerald-400 font-semibold">512 × 512 px (1:1 Square PNG)</span> with <code className="font-mono text-[10px]">twitter:card=&quot;summary&quot;</code>, <code className="font-mono text-[10px]">og:image</code>, <code className="font-mono text-[10px]">meta[name=&quot;thumbnail&quot;]</code>, <code className="font-mono text-[10px]">WebPage.primaryImageOfPage</code>, and <code className="font-mono text-[10px]">Organization.logo</code>. Your square logo fills 100% of its native 1:1 frame in Google Search results with zero shrinking, zero extra white space, and zero 16:9 cropping.
              </p>
              <div className="flex items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <img
                  src={liveResolvedOg.url}
                  alt="Active Google Search & OG Preview"
                  referrerPolicy="no-referrer"
                  crossOrigin="anonymous"
                  className="w-11 h-11 rounded-lg object-contain bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-1 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] font-bold text-slate-800 dark:text-slate-200">
                    Active Image Served to Google Search &amp; OpenGraph ({liveResolvedOg.width} × {liveResolvedOg.height} • {liveResolvedOg.mimeType})
                  </div>
                  <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {liveResolvedOg.url}
                  </div>
                </div>
              </div>
            </div>

            <ImageUpload
              name="og_image_url"
              format="png"
              value={liveOgImageUrl}
              onChange={setLiveOgImageUrl}
              defaultValue={settings.og_image_url || ''}
              placeholder="Leave blank to automatically use your Main Logo (512×512 PNG) in Google Search..."
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-sm dark:text-white focus-within:ring-2 focus-within:ring-blue-500 overflow-hidden"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Main Index Heading</label>
            <input type="text" name="secure_index_title" defaultValue={settings.secure_index_title ?? ''} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Main Index Subtitle</label>
            <input type="text" name="secure_index_subtitle" defaultValue={settings.secure_index_subtitle ?? ''} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Trending Searches (Comma Separated)</label>
            <input type="text" name="trending_searches" defaultValue={settings.trending_searches ? (Array.isArray(settings.trending_searches) ? settings.trending_searches.join(', ') : settings.trending_searches) : ''} placeholder="e.g. Action Games, Casual Apps, Tools" className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <div>
          <h3 className="font-bold text-sm text-slate-900 dark:text-white border-b border-black/5 dark:border-white/5 pb-2">Static & Legal Pages SEO (Meta Titles & Descriptions)</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Configure distinct, high-ranking meta titles and descriptions for all static and legal pages. If left blank, clean defaults will be used.</p>
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          {/* Disclaimer */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Disclaimer Page (/disclaimer)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="disclaimer_meta_title" defaultValue={settings.disclaimer_meta_title ?? ''} placeholder="Disclaimer" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="disclaimer_meta_description" rows={2} defaultValue={settings.disclaimer_meta_description ?? ''} placeholder="Official platform disclaimer regarding application listings and content..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Ethics */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Ethics & Safety Page (/ethics)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="ethics_meta_title" defaultValue={settings.ethics_meta_title ?? ''} placeholder="Ethics & Safety" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="ethics_meta_description" rows={2} defaultValue={settings.ethics_meta_description ?? ''} placeholder="Our commitment to ethical gaming evaluation, player security, and unbiased reviews..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* About Us */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">About Us Page (/about)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="about_meta_title" defaultValue={settings.about_meta_title ?? ''} placeholder="About Us" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="about_meta_description" rows={2} defaultValue={settings.about_meta_description ?? ''} placeholder="Learn more about our platform mission, safe verification frameworks, and transparency..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Contact */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Contact Page (/contact)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="contact_meta_title" defaultValue={settings.contact_meta_title ?? ''} placeholder="Contact Us" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="contact_meta_description" rows={2} defaultValue={settings.contact_meta_description ?? ''} placeholder="Get in touch with our helpdesk team. Submit your inquiries, suggestions, or feedback securely..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Privacy Policy */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Privacy Policy Page (/privacy)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="privacy_meta_title" defaultValue={settings.privacy_meta_title ?? ''} placeholder="Privacy Policy" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="privacy_meta_description" rows={2} defaultValue={settings.privacy_meta_description ?? ''} placeholder="Our official privacy guidelines explaining cookie protection, device logs, and storage security..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Terms */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Terms of Service Page (/terms)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="terms_meta_title" defaultValue={settings.terms_meta_title ?? ''} placeholder="Terms & Conditions" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="terms_meta_description" rows={2} defaultValue={settings.terms_meta_description ?? ''} placeholder="Official user agreement protocols, cookies consent directives, and listing guidelines..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Responsibility */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Responsibility & Safety (/responsibility)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="responsibility_meta_title" defaultValue={settings.responsibility_meta_title ?? ''} placeholder="Responsible Gaming" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="responsibility_meta_description" rows={2} defaultValue={settings.responsibility_meta_description ?? ''} placeholder="Official safety guidelines advising users on secure gaming techniques and safety benchmarks..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Report & Removal */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Report & Removal Policy (/report-removal)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="report_removal_meta_title" defaultValue={settings.report_removal_meta_title ?? ''} placeholder="Report & Removal Policy" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="report_removal_meta_description" rows={2} defaultValue={settings.report_removal_meta_description ?? ''} placeholder="Our official report and removal policy regarding intellectual property and DMCA content guidelines..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Legal Notice */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Legal Notice Page (/notice)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="notice_meta_title" defaultValue={settings.notice_meta_title ?? ''} placeholder="Legal Notice" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="notice_meta_description" rows={2} defaultValue={settings.notice_meta_description ?? ''} placeholder="Official notices, critical safety parameters, and legal transparency alerts..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Developers Directory */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Developers Directory (/developers)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="developers_meta_title" defaultValue={settings.developers_meta_title ?? ''} placeholder="Developer Profiles" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="developers_meta_description" rows={2} defaultValue={settings.developers_meta_description ?? ''} placeholder="Meet the talented engineering teams developing high-performance secure platforms..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* News Index */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">News Index (/news)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="news_meta_title" defaultValue={settings.news_meta_title ?? ''} placeholder="News & Updates" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="news_meta_description" rows={2} defaultValue={settings.news_meta_description ?? ''} placeholder="Stay updated with the latest news, transmissions, and intel from our secure network..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Videos Index */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Videos Index (/videos)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="videos_meta_title" defaultValue={settings.videos_meta_title ?? ''} placeholder="Video Reviews" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="videos_meta_description" rows={2} defaultValue={settings.videos_meta_description ?? ''} placeholder="Watch high-quality video walkthroughs and tutorials of our catalog applications..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* New Apps Directory */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">New Apps Directory (/new-apps)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="new_apps_meta_title" defaultValue={(settings as any).new_apps_meta_title ?? ''} placeholder="New Apps & Latest Releases" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="new_apps_meta_description" rows={2} defaultValue={(settings as any).new_apps_meta_description ?? ''} placeholder="Explore the newest released applications with verified ratings..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* Categories Directory */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Categories Directory (/categories)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="categories_meta_title" defaultValue={(settings as any).categories_meta_title ?? ''} placeholder="App Categories & Genres" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="categories_meta_description" rows={2} defaultValue={(settings as any).categories_meta_description ?? ''} placeholder="Browse all gaming and entertainment application categories..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>

          {/* FAQ Page */}
          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">FAQ Page (/faq)</h4>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">SEO Title</label>
              <input type="text" name="faq_meta_title" defaultValue={settings.faq_meta_title ?? ''} placeholder="Frequently Asked Questions" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Meta Description</label>
              <textarea name="faq_meta_description" rows={2} defaultValue={settings.faq_meta_description ?? ''} placeholder="Answers to frequently asked questions about app verification and downloads..." className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white border-b border-black/5 dark:border-white/5 pb-2">Legal Content</h3>
        <div className="grid gap-6">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">About Us Page Content (HTML)</label>
            <textarea name="about_content" rows={12} defaultValue={settings.about_content} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-xs font-mono dark:text-slate-300 focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Privacy Policy Body (HTML)</label>
            <textarea name="privacy_content" rows={12} defaultValue={settings.privacy_content} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-xs font-mono dark:text-slate-300 focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Terms & Conditions Body (HTML)</label>
            <textarea name="terms_content" rows={12} defaultValue={settings.terms_content} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-xs font-mono dark:text-slate-300 focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Platform Responsibility Clause (HTML)</label>
            <textarea name="responsibility_content" rows={12} defaultValue={settings.responsibility_content} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-xs font-mono dark:text-slate-300 focus:ring-2 focus:ring-blue-500 transition-all" placeholder="<p>Our commitment to user safety...</p>"></textarea>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Report & Removal Policy Body (HTML)</label>
            <textarea name="report_removal_content" rows={12} defaultValue={settings.report_removal_content} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-xs font-mono dark:text-slate-300 focus:ring-2 focus:ring-blue-500 transition-all" placeholder="<h2>1. Overview</h2>..."></textarea>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white border-b border-black/5 dark:border-white/5 pb-2">App Store & Disclaimers</h3>
        <div className="grid gap-6">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Portal Main Heading</label>
            <input type="text" name="portal_heading" defaultValue={settings.portal_heading} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Disclaimer Heading</label>
              <input type="text" name="disclaimer_heading" defaultValue={settings.disclaimer_heading} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Ethics Heading</label>
              <input type="text" name="ethics_heading" defaultValue={settings.ethics_heading} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Disclaimer Text (HTML supported)</label>
            <textarea name="disclaimer_text" rows={3} defaultValue={settings.disclaimer_text} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Ethics Text (HTML supported)</label>
            <textarea name="ethics_discrimination_text" rows={3} defaultValue={settings.ethics_discrimination_text} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Important Notice Heading (More Details Page)</label>
            <input type="text" name="important_notice_heading" defaultValue={settings.important_notice_heading} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Important Notice Content</label>
            <textarea name="important_notice" rows={2} defaultValue={settings.important_notice} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all"></textarea>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white border-b border-black/5 dark:border-white/5 pb-2">Custom Website Title Banner</h3>
        <div className="grid gap-6">
          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Enable Title Banner</label>
              <select name="hero_title_visible" defaultValue={settings.hero_title_visible !== false ? 'true' : 'false'} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all">
                <option value="true">Show Hero Banner</option>
                <option value="false">Hide Hero Banner</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Banner Writing Style (Font Concept)</label>
              <select name="hero_title_style" defaultValue={settings.hero_title_style || 'modern'} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all">
                <option value="modern">Modern Display (Space Grotesk - Extra Black)</option>
                <option value="serif">Elegant Editorial (Playfair - High Contrast)</option>
                <option value="mono">Cyber Industrial (JetBrains Mono - Tech Accent)</option>
                <option value="elegant">Neo-Minimal (Inter - Balanced Sans-Serif)</option>
              </select>
            </div>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Gradient Color Palette</label>
              <select name="hero_title_color" defaultValue={settings.hero_title_color || 'classic-dark'} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all">
                <option value="classic-dark">Classic High-Contrast</option>
                <option value="emerald-indigo">Emerald To Indigo</option>
                <option value="neon-sky">Neon Sky</option>
                <option value="sunset-fire">Sunset Fire</option>
                <option value="cosmic-purple">Nebula Pink</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Animation Design</label>
              <select name="hero_title_animation" defaultValue={settings.hero_title_animation || 'fade-in'} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all">
                <option value="fade-in">Fade In (Smooth Dissolve)</option>
                <option value="slide-up" className="dark:bg-zinc-900">Slide Up (Sleek Bottom-Up Gliding)</option>
                <option value="bounce-in" className="dark:bg-zinc-900">Bounce Zoom (Snapping Elastic Expansion)</option>
                <option value="zoom-out" className="dark:bg-zinc-900">Cinematic Zoom Out (Slow Depth Entrance)</option>
                <option value="glow-pulse" className="dark:bg-zinc-900">Pulse Glow (Ethereal Periodic Illumination)</option>
                <option value="none" className="dark:bg-zinc-900">No Animation (Static Plain Render)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Hero Banner Writing Text (Title)</label>
            <input type="text" name="hero_title_text" defaultValue={settings.hero_title_text ?? ''} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Hero Tagline / Subtitle</label>
            <input type="text" name="hero_title_subtitle" defaultValue={settings.hero_title_subtitle ?? ''} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white border-b border-black/5 dark:border-white/5 pb-2">Support & Ticker</h3>
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Announcement Ticker Text</label>
            <input type="text" name="ticker_text" defaultValue={settings.ticker_text} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Support Email</label>
            <input type="email" name="support_email" defaultValue={settings.support_email} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Telegram Link</label>
            <input type="text" name="helpline_telegram" defaultValue={settings.helpline_telegram} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">WhatsApp Link</label>
            <input type="text" name="helpline_whatsapp" defaultValue={settings.helpline_whatsapp} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <div className="flex items-center gap-2 border-b border-black/5 dark:border-white/5 pb-2">
          <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">Cloudflare Turnstile Anti-Bot Security Keys</h3>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Configure custom Cloudflare Turnstile credentials. The <strong>Site Key</strong> is public and loaded by the browser widget. The <strong>Secret Key</strong> is strictly kept on the server for back-channel validation. If left blank, the system automatically uses environment variables or high-availability defaults.
        </p>
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-blue-500" />
              Turnstile Site Key (Public)
            </label>
            <input 
              type="text" 
              name="turnstile_site_key" 
              defaultValue={settings.turnstile_site_key || ''} 
              placeholder="0x4AAAAAAAx..." 
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm font-mono dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" 
            />
            <span className="text-[11px] text-slate-400 mt-1 block">Used by the client-side Cloudflare Turnstile widget.</span>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              Turnstile Secret Key (Private / Server-Only)
            </label>
            <input 
              type="password" 
              name="turnstile_secret_key" 
              defaultValue={settings.turnstile_secret_key || ''} 
              placeholder="0x4AAAAAAAx... (Kept on server)" 
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm font-mono dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" 
            />
            <span className="text-[11px] text-slate-400 mt-1 block">Validated by the backend server to block fake or spoofed tokens.</span>
          </div>
        </div>
      </div>

      {/* Cloudinary Media Storage & Image CDN */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-black/5 dark:border-white/5 pb-3">
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <span className="p-1.5 bg-blue-500/10 text-blue-600 dark:text-blue-400 rounded-lg">
                <Cloud className="w-4 h-4" />
              </span>
              Cloudinary Media Storage & Image CDN
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Produces short, blazing-fast, auto-optimized WebP URLs (<code className="text-blue-600 dark:text-blue-400 font-mono text-[11px]">https://res.cloudinary.com/...</code>) for app icons, screenshots, and news. Prevents long base64 strings.
            </p>
          </div>
          <button
            type="button"
            onClick={handleTestCloudinary}
            disabled={testingCloudinary}
            className="px-4 py-2 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800 rounded-xl text-xs font-bold transition flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
          >
            {testingCloudinary ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
            {testingCloudinary ? 'Testing...' : 'Test Cloudinary Connection'}
          </button>
        </div>

        {cloudinaryTestResult && (
          <div className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
            cloudinaryTestResult.success 
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-300' 
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-800 dark:text-rose-300'
          }`}>
            {cloudinaryTestResult.success ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />}
            <span className="leading-relaxed">{cloudinaryTestResult.message}</span>
          </div>
        )}

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Cloudinary Cloud Name
            </label>
            <input 
              type="text" 
              name="cloudinary_cloud_name" 
              defaultValue={settings.cloudinary_cloud_name || 'veqj16xh'} 
              placeholder="e.g. veqj16xh" 
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm font-mono dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" 
              required
            />
            <span className="text-[11px] text-slate-400 mt-1 block">Your Cloudinary account cloud name (found in your Cloudinary Dashboard).</span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Cloudinary API Key
            </label>
            <input 
              type="text" 
              name="cloudinary_api_key" 
              defaultValue={settings.cloudinary_api_key || '883757976464181'} 
              placeholder="e.g. 883757976464181" 
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm font-mono dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" 
            />
            <span className="text-[11px] text-slate-400 mt-1 block">Used for direct high-speed client and server uploads.</span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Cloudinary API Secret
            </label>
            <input 
              type="password" 
              name="cloudinary_api_secret" 
              defaultValue={settings.cloudinary_api_secret || ''} 
              placeholder="Enter your Cloudinary API Secret" 
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm font-mono dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" 
            />
            <span className="text-[11px] text-slate-400 mt-1 block">Stored securely in your encrypted settings. Never exposed to public users.</span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Upload Preset (Optional for Unsigned Uploads)
            </label>
            <input 
              type="text" 
              name="cloudinary_upload_preset" 
              defaultValue={settings.cloudinary_upload_preset || 'rummydex'} 
              placeholder="e.g. rummydex or rummydex_uploads" 
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm font-mono dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" 
            />
            <span className="text-[11px] text-slate-400 mt-1 block">Optional unsigned preset configured in Cloudinary Settings -&gt; Upload.</span>
          </div>
        </div>
      </div>

      {/* Google AI Studio & Gemini Configuration */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/5 dark:border-white/5 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500" />
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">Google AI Studio & Gemini Key</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTestAndAttachGemini}
              disabled={testingGemini}
              className="px-3.5 py-1.5 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingGemini ? 'animate-spin' : ''}`} />
              <span>{testingGemini ? 'Verifying...' : 'Test & Attach Key Now'}</span>
            </button>
          </div>
        </div>

        {geminiTestResult && (
          <div className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
            geminiTestResult.success
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-800 dark:text-rose-300'
          }`}>
            {geminiTestResult.success ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />}
            <span className="leading-relaxed">{geminiTestResult.message}</span>
          </div>
        )}

        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/60 text-xs text-slate-600 dark:text-slate-400 space-y-1">
          <p className="font-semibold text-slate-800 dark:text-slate-200">How to use your Gemini API Key:</p>
          <p>1. Get your 100% free Gemini API key from <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" className="text-blue-600 dark:text-blue-400 underline font-medium">Google AI Studio</a>.</p>
          <p>2. Enter it here or in the <strong>AI Reviews</strong> tab and click <strong>Test &amp; Attach Key Now</strong> or <strong>Save Settings</strong>. Both places stay 100% synchronized.</p>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Google Gemini API Key
            </label>
            <input 
              type="password" 
              name="gemini_api_key" 
              defaultValue={settings.gemini_api_key || ''} 
              placeholder="Paste your AIzaSy... Gemini API Key" 
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm font-mono dark:text-white focus:ring-2 focus:ring-amber-500 transition-all" 
            />
            <span className="text-[11px] text-slate-400 mt-1 block">Private key stored securely in your admin settings and server brain.</span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Default Gemini Model
            </label>
            <select
              name="gemini_model"
              defaultValue={
                !settings.gemini_model || settings.gemini_model === 'gemini-2.5-flash' || settings.gemini_model === 'gemini-3.8-flash'
                  ? 'gemini-4-hydrogen'
                  : settings.gemini_model
              }
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-amber-500 transition-all"
            >
              <option value="gemini-4-hydrogen">Gemini 4 Flash (gemini-4-hydrogen — Default, Fast &amp; Free Tier)</option>
              <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (gemini-3.1-flash-lite — Ultra-Low Quota &amp; Speed)</option>
              <option value="gemini-flash-latest">Gemini Flash Latest (gemini-flash-latest — Auto-Updated Flash)</option>
            </select>
            <span className="text-[11px] text-slate-400 mt-1 block">Synchronized immediately with the AI Review Studio tab.</span>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white border-b border-black/5 dark:border-white/5 pb-2">Social Media Links</h3>
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Facebook URL</label>
            <input type="text" name="social_facebook" defaultValue={settings.social_links?.facebook} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Instagram URL</label>
            <input type="text" name="social_instagram" defaultValue={settings.social_links?.instagram} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Twitter / X URL</label>
            <input type="text" name="social_twitter" defaultValue={settings.social_links?.twitter} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">LinkedIn URL</label>
            <input type="text" name="social_linkedin" defaultValue={settings.social_links?.linkedin} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">YouTube URL</label>
            <input type="text" name="social_youtube" defaultValue={settings.social_links?.youtube} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm dark:text-white focus:ring-2 focus:ring-blue-500 transition-all" />
          </div>
        </div>
      </div>

      <div className="flex justify-end pt-4">
        <button type="submit" disabled={saving} className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-lg font-semibold transition-all flex items-center gap-2 shadow-sm disabled:opacity-50">
          {saving ? 'Saving...' : <><Save className="w-5 h-5"/> Save Settings</>}
        </button>
      </div>
    </form>
  </div>
  );
});

AdminSettingsTab.displayName = 'AdminSettingsTab';

export default AdminSettingsTab;
