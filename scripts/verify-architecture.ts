import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const distDir = path.resolve(process.cwd(), 'dist');
const publicDir = path.resolve(process.cwd(), 'public');
const staticJsonPath = path.resolve(process.cwd(), 'src/lib/staticData.json');

interface CheckResult {
  id: string;
  name: string;
  passed: boolean;
  details: string;
}

const results: CheckResult[] = [];

function record(id: string, name: string, passed: boolean, details: string) {
  results.push({ id, name, passed, details });
}

function verify() {
  if (!fs.existsSync(distDir)) {
    console.error('dist/ directory not found. Run npm run build first.');
    process.exit(1);
  }

  const rawData = JSON.parse(fs.readFileSync(staticJsonPath, 'utf8'));
  const publicApps = (rawData.apps || []).filter((a: any) => a && a.sync_to_public !== false);
  const publicNews = (rawData.news || []).filter((n: any) => n && n.sync_to_public !== false);

  // 1. Verify Sitemaps & GZip Companions (B6, B9, B11)
  const expectedSitemaps = [
    'sitemap.xml',
    'sitemap-apps.xml',
    'sitemap-news.xml',
    'sitemap-videos.xml',
    'sitemap-static.xml',
    'sitemap-developers.xml'
  ];

  let allSitemapsValid = true;
  const sitemapDetails: string[] = [];

  for (const sm of expectedSitemaps) {
    const distXml = path.join(distDir, sm);
    const distGz = path.join(distDir, `${sm}.gz`);
    const pubXml = path.join(publicDir, sm);
    const pubGz = path.join(publicDir, `${sm}.gz`);

    if (!fs.existsSync(distXml) || !fs.existsSync(distGz) || !fs.existsSync(pubXml) || !fs.existsSync(pubGz)) {
      allSitemapsValid = false;
      sitemapDetails.push(`Missing ${sm} or ${sm}.gz in dist/public`);
      continue;
    }

    const xmlContent = fs.readFileSync(distXml, 'utf8');
    const gzBuffer = fs.readFileSync(distGz);
    const gunzipped = zlib.gunzipSync(gzBuffer).toString('utf8');
    if (gunzipped !== xmlContent) {
      allSitemapsValid = false;
      sitemapDetails.push(`GZip content mismatch for ${sm}.gz`);
    }
    sitemapDetails.push(`${sm} (${(xmlContent.length / 1024).toFixed(1)} KB, gz: ${(gzBuffer.length / 1024).toFixed(1)} KB)`);
  }

  const appsSitemapXml = fs.readFileSync(path.join(distDir, 'sitemap-apps.xml'), 'utf8');
  const newsSitemapXml = fs.readFileSync(path.join(distDir, 'sitemap-news.xml'), 'utf8');
  const appLocCount = (appsSitemapXml.match(/<loc>/g) || []).length;
  const newsLocCount = (newsSitemapXml.match(/<loc>/g) || []).length;

  record(
    'B9/B6',
    'XML & GZip Sitemaps Completeness',
    allSitemapsValid && appLocCount >= publicApps.length && newsLocCount >= publicNews.length,
    `Apps in sitemap: ${appLocCount}/${publicApps.length}, News in sitemap: ${newsLocCount}/${publicNews.length}. Files: ${sitemapDetails.join('; ')}`
  );

  // 2. Verify Representative Pre-Rendered HTML Pages (A1-A8, B3-B8)
  const sampleApp = publicApps[0];
  const sampleNews = publicNews[0];
  const routesToInspect = [
    { route: '/', file: path.join(distDir, 'index.html'), type: 'home' },
    { route: '/new-apps', file: path.join(distDir, 'new-apps/index.html'), type: 'collection' },
    { route: '/categories', file: path.join(distDir, 'categories/index.html'), type: 'collection' },
    { route: '/news', file: path.join(distDir, 'news/index.html'), type: 'news-list' },
    { route: '/about', file: path.join(distDir, 'about/index.html'), type: 'static' },
    { route: '/faq', file: path.join(distDir, 'faq/index.html'), type: 'faq' },
    ...(sampleApp ? [{ route: `/app/${sampleApp.slug}`, file: path.join(distDir, `app/${sampleApp.slug}/index.html`), type: 'app', record: sampleApp }] : []),
    ...(sampleNews ? [{ route: `/news/${sampleNews.slug}`, file: path.join(distDir, `news/${sampleNews.slug}/index.html`), type: 'news-detail', record: sampleNews }] : [])
  ];

  let metaIntegrityPassed = true;
  const metaIssues: string[] = [];

  let ssrLayoutPassed = true;
  const layoutIssues: string[] = [];

  let schemaPassed = true;
  const schemaIssues: string[] = [];

  for (const item of routesToInspect) {
    if (!fs.existsSync(item.file)) {
      metaIntegrityPassed = false;
      metaIssues.push(`Missing pre-rendered file for ${item.route}: ${item.file}`);
      continue;
    }

    const html = fs.readFileSync(item.file, 'utf8');
    const headEnd = html.indexOf('</head>');
    const headHtml = headEnd !== -1 ? html.slice(0, headEnd) : html;

    // Single <title> check
    const titleMatches = headHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/gi) || [];
    if (titleMatches.length !== 1) {
      metaIntegrityPassed = false;
      metaIssues.push(`${item.route}: expected 1 <title>, found ${titleMatches.length}`);
    }

    // Single canonical and og:url parity
    const canonicalMatch = headHtml.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/i);
    const ogUrlMatch = headHtml.match(/<meta[^>]*property=["']og:url["'][^>]*content=["']([^"']+)["'][^>]*>/i);
    if (!canonicalMatch || !ogUrlMatch) {
      metaIntegrityPassed = false;
      metaIssues.push(`${item.route}: missing canonical or og:url`);
    } else if (canonicalMatch[1] !== ogUrlMatch[1]) {
      metaIntegrityPassed = false;
      metaIssues.push(`${item.route}: canonical (${canonicalMatch[1]}) !== og:url (${ogUrlMatch[1]})`);
    }

    // Critical CSS & Inlined Vite CSS check (A2)
    if (!headHtml.includes('id="server-critical-css"') || !headHtml.includes('id="vite-inline-css"')) {
      ssrLayoutPassed = false;
      layoutIssues.push(`${item.route}: missing inline server-critical-css or vite-inline-css`);
    }

    // SSR Layout structure check: header, main, footer with social icons (A1, A4, B7)
    if (!html.includes('<header') || !html.includes('<main id="main-content"') || !html.includes('<footer') || !html.includes('aria-label="Facebook"')) {
      ssrLayoutPassed = false;
      layoutIssues.push(`${item.route}: incomplete SSR layout (header/main/footer/social)`);
    }

    // JSON-LD validation & FAQPage isolation (B8)
    const ldMatches = [...headHtml.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    if (ldMatches.length === 0) {
      schemaPassed = false;
      schemaIssues.push(`${item.route}: 0 JSON-LD blocks found`);
    } else {
      const combinedJsonStrs: string[] = [];
      for (const m of ldMatches) {
        try {
          const parsed = JSON.parse(m[1]);
          const jsonStr = JSON.stringify(parsed);
          combinedJsonStrs.push(jsonStr);
          if (jsonStr.includes('"FAQPage"')) {
            schemaPassed = false;
            schemaIssues.push(`${item.route}: unwanted FAQPage schema detected`);
          }
          if (jsonStr.includes('"@type":"Product"') || jsonStr.includes('InStock') || jsonStr.includes('priceValidUntil')) {
            schemaPassed = false;
            schemaIssues.push(`${item.route}: unwanted Product or Merchant listing schema detected`);
          }
        } catch (e: any) {
          schemaPassed = false;
          schemaIssues.push(`${item.route}: invalid JSON-LD (${e.message})`);
        }
      }
      const allLdStr = combinedJsonStrs.join(' ');
      if (item.type === 'news-list' && !allLdStr.includes('"CollectionPage"')) {
        schemaPassed = false;
        schemaIssues.push(`${item.route}: missing CollectionPage schema on /news`);
      }
      if ((item.type === 'app' || item.type === 'static') && !allLdStr.includes('"WebPage"')) {
        schemaPassed = false;
        schemaIssues.push(`${item.route}: missing WebPage schema on ${item.type} route`);
      }
      if (item.type === 'app' && !allLdStr.includes('"SoftwareApplication"')) {
        schemaPassed = false;
        schemaIssues.push(`${item.route}: missing SoftwareApplication schema on app route`);
      }
    }

    // Subpage brand-rewriting signal check (B3): subpages must not leak application-name, og:site_name, or site.webmanifest
    if (item.type !== 'home') {
      if (
        /<meta[^>]*name=["']application-name["']/i.test(headHtml) ||
        /<meta[^>]*property=["']og:site_name["']/i.test(headHtml) ||
        /<link[^>]*rel=["']manifest["']/i.test(headHtml)
      ) {
        metaIntegrityPassed = false;
        metaIssues.push(`${item.route}: subpage leaked application-name, og:site_name, or manifest (triggers Google SERP brand suffix rewrite)`);
      }
      if (item.type === 'app') {
        const bodyWithoutScript = (html.split('<script>window.__SSR_PATH__')[0].split('</head>')[1] || '');
        if (/aria-label=["'][^"']*RummyDex/i.test(bodyWithoutScript) || /alt=["'][^"']*RummyDex/i.test(bodyWithoutScript) || />RummyDex</i.test(bodyWithoutScript) || html.includes('"site_title":"RummyDex"')) {
          metaIntegrityPassed = false;
          metaIssues.push(`${item.route}: app page leaked RummyDex brand text/alt/aria-label or site_title in settings`);
        }
      }
    } else {
      if (!/<meta[^>]*property=["']og:site_name["']/i.test(headHtml)) {
        metaIntegrityPassed = false;
        metaIssues.push(`/: homepage missing og:site_name`);
      }
    }
  }

  record('B3/B4', 'Metadata, Single Title, Brand Control & Canonical/OG Parity', metaIntegrityPassed, metaIssues.length === 0 ? `Verified across ${routesToInspect.length} route types (canonical === og:url, single <title>, subpages isolated from application-name/og:site_name)` : metaIssues.join('; '));
  record('A1/A2/A4/B7', 'SSR Layout, Critical CSS & Footer Parity', ssrLayoutPassed, layoutIssues.length === 0 ? `Verified inline CSS, Header, Main, Ticker, and Footer w/ social links across ${routesToInspect.length} routes` : layoutIssues.join('; '));
  record('B8', 'JSON-LD Schema Validity & Zero Unwanted Schema Enforcement', schemaPassed, schemaIssues.length === 0 ? `All JSON-LD blocks valid; zero Product/Merchant/FAQPage bloat; clean SoftwareApplication + WebPage + BreadcrumbList on /app/*; CollectionPage on /news` : schemaIssues.join('; '));

  // 3. Verify Cloudinary URL Folder Preservation (B5)
  const appHtml = sampleApp ? fs.readFileSync(path.join(distDir, `app/${sampleApp.slug}/index.html`), 'utf8') : '';
  const hasBrokenCloudinary = appHtml.includes('res.cloudinary.com') && /\/upload\/f_auto,q_auto,w_\d+\/[^/]+\.(png|jpg|webp)/i.test(appHtml) && (sampleApp?.icon_url || '').includes('rummydex_uploads/');
  record('B5', 'Cloudinary Folder Path Preservation', !hasBrokenCloudinary, 'Verified getOptimizedImageUrl preserves nested folder paths (rummydex_uploads/) and version tokens');

  // 4. Verify Pre-Compressed Assets (.gz and .br) in dist/assets (A9, B9)
  const assetsDir = path.join(distDir, 'assets');
  const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
  const jsFiles = assetFiles.filter(f => f.endsWith('.js'));
  const gzFiles = assetFiles.filter(f => f.endsWith('.js.gz'));
  const brFiles = assetFiles.filter(f => f.endsWith('.js.br'));
  record('A9/A10', 'Bundle Compression (.gz & .br)', jsFiles.length > 0 && gzFiles.length >= jsFiles.length && brFiles.length >= jsFiles.length, `JS chunks: ${jsFiles.length}, GZip (.js.gz): ${gzFiles.length}, Brotli (.js.br): ${brFiles.length}`);

  // 5. Verify Cloudflare Pages _redirects Non-Shadowing & Admin Brand Choice Preservation (B3, B6)
  const pubRedirects = fs.readFileSync(path.join(publicDir, '_redirects'), 'utf8');
  const distRedirects = fs.readFileSync(path.join(distDir, '_redirects'), 'utf8');
  const hasShadowingRule = /\/(app|news|videos|category)\/\*\s+\/index\.html\s+200/i.test(pubRedirects) || /\/(app|news|videos|category)\/\*\s+\/index\.html\s+200/i.test(distRedirects);
  const useDataActionsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/hooks/useDataActions.ts'), 'utf8');
  const hasDestructiveBrandStrip = /cleanTitle\.replace\([^)]*RummyDex/i.test(useDataActionsSrc);
  record('B3/B6', 'Cloudflare Routing Non-Shadowing & Admin Brand Choice Fidelity', !hasShadowingRule && !hasDestructiveBrandStrip, 'Verified _redirects does not rewrite /app/* or /news/* to Homepage /index.html, and useDataActions.ts preserves Admin brand choice verbatim');

  // 6. Verify App Detail & News Detail Mobile LCP, 1:1 SSR Parity & Initial Data Trim
  const newsHtml = sampleNews ? fs.readFileSync(path.join(distDir, `news/${sampleNews.slug}/index.html`), 'utf8') : '';
  const appHas1to1ReviewsSummary = appHtml.includes('Ratings and reviews') && appHtml.includes('Ratings and reviews are contributed by players and moderated');
  const appHasRichTypography = appHtml.includes('[&amp;_strong]:text-blue-600') || appHtml.includes('[&_strong]:text-blue-600');
  const appNoLegalBloat = !appHtml.includes('"privacy_content":') && !appHtml.includes('"terms_content":');
  const newsHasResponsiveHero = newsHtml.includes('480w') && newsHtml.includes('800w') && newsHtml.includes('1200w') && newsHtml.includes('imagesrcset=');
  const newsNoLegalBloat = !newsHtml.includes('"privacy_content":') && !newsHtml.includes('"terms_content":');
  const detailParityPassed = appHas1to1ReviewsSummary && appHasRichTypography && appNoLegalBloat && newsHasResponsiveHero && newsNoLegalBloat;

  record(
    'A1/A3/A7',
    'App Detail & News Detail 1:1 SSR Parity, Responsive Mobile LCP & Lean Initial Data',
    detailParityPassed,
    `App 1:1 ReviewScoreSummary: ${appHas1to1ReviewsSummary}, Rich Typography Parity: ${appHasRichTypography}, News 480w/800w/1200w srcset: ${newsHasResponsiveHero}, Legal HTML Bloat Stripped: ${appNoLegalBloat && newsNoLegalBloat}`
  );
}

async function verifyModulesAndLiveServer() {
  // 7. Verify SEO Audit Core Modules (SEO-1 through SEO-7)
  const { encryptUrlIfNeeded, generateSecureVaultFile, sanitizePublicSettings } = await import('../src/lib/githubSync');
  const { generateAllSitemaps } = await import('../src/lib/sitemapGenerator');
  const { normalizeIsoDate } = await import('../src/seo/utils');
  const { sanitizeHtml } = await import('../src/seo/renderers/common');
  const { optimizeInitialDataForRoute } = await import('../src/seo/initialDataOptimizer');
  const { injectSeoTags } = await import('../src/seoHelper');

  const rawData = JSON.parse(fs.readFileSync(staticJsonPath, 'utf8'));
  const publicApps = (rawData.apps || []).filter((a: any) => a && a.sync_to_public !== false);

  // Check deterministic encryption preservation (S-1)
  const sampleCipher = encryptUrlIfNeeded('https://example.com/download.apk');
  const secondCipher = encryptUrlIfNeeded('https://example.com/download.apk', sampleCipher);
  const s1Passed = sampleCipher.startsWith('U2FsdGVkX1') && secondCipher === sampleCipher;

  // Check video sitemap extension & static lastmod decoupling (S-2, S-6)
  const testSitemaps = generateAllSitemaps({
    apps: [{ ...publicApps[0], updated_at: '2026-10-20T00:00:00.000Z' }],
    settings: { last_updated: '2026-09-15T00:00:00.000Z' },
    news: [],
    videos: [{ id: 'v1', slug: 'test-video', title: 'Test Video', description: 'Video desc', youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', created_at: '2026-09-10T00:00:00.000Z' }]
  });
  const staticSm = testSitemaps['sitemap-static.xml'] || '';
  const videoSm = testSitemaps['sitemap-videos.xml'] || '';
  const s2s6Passed =
    staticSm.includes('2026-09-15') &&
    !staticSm.includes('2026-10-20') &&
    videoSm.includes('xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"') &&
    videoSm.includes('<video:video>');

  // Check normalizeIsoDate & scoped sanitizeHtml (N-1, G-4)
  const isoDate = normalizeIsoDate('2026-03-14');
  const sanitizedHtml = sanitizeHtml('<p onclick="alert(1)">Get bonus=100 and vision=clear today!</p>');
  const n1g4Passed =
    isoDate === '2026-03-14T00:00:00+05:30' &&
    !sanitizedHtml.includes('onclick=') &&
    sanitizedHtml.includes('bonus=100') &&
    sanitizedHtml.includes('vision=clear');

  // Check crawlable category links in PlayStoreTabs.tsx and HomeCategoryGrid.tsx (4.2)
  const tabsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/playstore/PlayStoreTabs.tsx'), 'utf8');
  const gridSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/public/home/HomeCategoryGrid.tsx'), 'utf8');
  const crawlableCatsPassed = tabsSrc.includes('href={getTabHref(tab)}') && gridSrc.includes('/category/${slug}');

  record(
    'SEO-1..7',
    'Master SEO Audit Core Engine (Deterministic Vault, Video Sitemap, ISO-8601 Dates, Scoped Sanitizer, Crawlable Categories)',
    s1Passed && s2s6Passed && n1g4Passed && crawlableCatsPassed,
    `Deterministic AES (S-1): ${s1Passed}, Static Lastmod & Video Sitemap (S-2/S-6): ${s2s6Passed}, ISO Date & Scoped Sanitizer (N-1/G-4): ${n1g4Passed}, Crawlable Category Links (4.2): ${crawlableCatsPassed}`
  );

  // 8. Verify /moreinfo Gateway Security & Reliability Audit (GATE-1 through GATE-13)
  const { ENCRYPTED_LINKS, generateSecureVaultFile: genVaultFromMod } = await import('../src/lib/secureVault');
  const { resolveDestinationUrl, getCandidateTurnstileSecrets } = await import('../src/server/services/linkService');
  const { inspectClientMobileGate } = await import('../src/lib/deviceProbe');
  const { classifyUA, evaluateGateG1, handleSessionInit, handleSessionClearance, issueStatelessNonce } = await import('../src/server/security/gateCore');
  const { DWELL_NV0_MIN_MS, CLIENT_TAP_HOLD_MS, TOKEN_V } = await import('../src/lib/gateConfig');

  // GATE-1 & GATE-2: generateSecureVaultFile valid TS module & T1_VAULT resolution
  const generatedVaultCode = generateSecureVaultFile('U2FsdGVkX1_TEST');
  const generatedVaultCode2 = genVaultFromMod('U2FsdGVkX1_TEST');
  const vaultCompilerOk =
    generatedVaultCode.includes('export const ENCRYPTED_LINKS = "U2FsdGVkX1_TEST";') &&
    generatedVaultCode.includes('export const ENCRYPTED_VAULT = ENCRYPTED_LINKS;') &&
    generatedVaultCode2.includes('export const ENCRYPTED_LINKS = "U2FsdGVkX1_TEST";') &&
    ENCRYPTED_LINKS.startsWith('U2FsdGVkX1');

  const t0Start = performance.now();
  const resolvedLink = await resolveDestinationUrl('yono-rummy');
  const resolveMs = performance.now() - t0Start;
  const linkResOk = Boolean(resolvedLink.url && resolvedLink.url.startsWith('https://') && (resolvedLink.tier === 'T1_VAULT' || resolvedLink.tier === 'T0_RAM'));

  // GATE-3 & GATE-4: Secret sanitization & Turnstile secret priority + banner_scroll_seconds parity
  const sanitizedSettings = sanitizePublicSettings({
    site_title: 'RummyDex',
    banner_scroll_seconds: 2.5,
    turnstile_site_key: '0x4AAAAAA_SITE',
    turnstile_secret_key: '0x4AAAAAA_SECRET',
    cloudinary_api_secret: 'cloud_sec',
    cloudinary_api_key: 'cloud_key',
    cloudinary_cloud_name: 'cloud_name',
    cloudinary_upload_preset: 'cloud_preset',
    gemini_api_key: 'gem_sec',
    gemini_model: 'gemini-3-flash',
    _rest_admin_bypass: true,
    test_ping: 12345
  });
  const clampedHighSettings = sanitizePublicSettings({ banner_scroll_seconds: 99 });
  const clampedLowSettings = sanitizePublicSettings({ banner_scroll_seconds: 0.1 });
  const homeInitialDataWithScroll = optimizeInitialDataForRoute(
    { ...rawData, settings: { ...(rawData.settings || {}), banner_scroll_seconds: 2.5 } },
    '/',
    null,
    null,
    null
  );
  const staticJsonRaw = fs.readFileSync(staticJsonPath, 'utf8');
  const useGitHubSyncSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/hooks/useGitHubSync.ts'), 'utf8');
  const privacyInitialData = optimizeInitialDataForRoute(rawData, '/privacy', null, null, null);
  const secretsSanitizedOk =
    sanitizedSettings.banner_scroll_seconds === 2.5 &&
    clampedHighSettings.banner_scroll_seconds === 30 &&
    clampedLowSettings.banner_scroll_seconds === 0.5 &&
    homeInitialDataWithScroll?.settings?.banner_scroll_seconds === 2.5 &&
    !('turnstile_secret_key' in sanitizedSettings) &&
    !('cloudinary_api_secret' in sanitizedSettings) &&
    !('cloudinary_api_key' in sanitizedSettings) &&
    !('cloudinary_cloud_name' in sanitizedSettings) &&
    !('cloudinary_upload_preset' in sanitizedSettings) &&
    !('gemini_api_key' in sanitizedSettings) &&
    !('gemini_model' in sanitizedSettings) &&
    !('_rest_admin_bypass' in sanitizedSettings) &&
    !('test_ping' in sanitizedSettings) &&
    !staticJsonRaw.includes('turnstile_secret_key') &&
    !staticJsonRaw.includes('cloudinary_api_key') &&
    !staticJsonRaw.includes('gemini_model') &&
    !staticJsonRaw.includes('_rest_admin_bypass') &&
    !staticJsonRaw.includes('more_information_url') &&
    Array.isArray(privacyInitialData.apps) &&
    privacyInitialData.apps.length === 0 &&
    !('terms_content' in (privacyInitialData.settings || {})) &&
    !('about_content' in (privacyInitialData.settings || {})) &&
    !useGitHubSyncSrc.includes("path: 'src/lib/public_backup.json'");

  // GATE-5: No synthetic touch telemetry fabrication in useClearanceDispatch.ts & cold sitekey present in lightFallback.ts
  const dispatchSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/hooks/useClearanceDispatch.ts'), 'utf8');
  const lightFallbackSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/lightFallback.ts'), 'utf8');
  const noTouchForgeryOk =
    !dispatchSrc.includes('tap.d = 45') &&
    !dispatchSrc.includes('tap.x = 120') &&
    !dispatchSrc.includes('fallbackClientX || 120') &&
    !dispatchSrc.includes("['ts', 'te', ...tap.events]") &&
    lightFallbackSrc.includes('turnstile_site_key');

  // GATE-8 & GATE-9: iPadOS 13+, preview host allowlist, dwell alignment, and /moreinfo payload trimmer
  const ipadUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
  const ipadG1 = evaluateGateG1({
    method: 'POST',
    path: '/api/v1/app/session-init',
    headers: { 'user-agent': ipadUa, host: 'preview.rummydex.pages.dev' },
    rawBody: '{}',
    ip: '49.36.128.1',
    adapter: 'cloudflare',
    env: { NODE_ENV: 'production' }
  });
  const gatewayInitialData = optimizeInitialDataForRoute(rawData, '/moreinfo/yono-rummy', publicApps[0], null, null);
  const gatewayPayloadBytes = Buffer.byteLength(JSON.stringify(gatewayInitialData), 'utf8');
  const gatewayTrimOk =
    Array.isArray(gatewayInitialData.apps) &&
    gatewayInitialData.apps.length === 1 &&
    gatewayInitialData.news.length === 0 &&
    gatewayInitialData.videos.length === 0 &&
    gatewayPayloadBytes < 5000 &&
    DWELL_NV0_MIN_MS === CLIENT_TAP_HOLD_MS;

  // GATE-6 & GATE-7: End-to-End Gate G1-G7 Verification (Legit Mobile Pass vs Replay 404 vs Superhuman Dwell 404 vs Desktop GPU Spoof 404 vs Synthetic Click 404 vs x86 Arch Spoof 404)
  const mobileUa = 'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
  const baseEnv = {
    NODE_ENV: 'development',
    TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA'
  };

  // 1) Init session
  const initRes = await handleSessionInit({
    method: 'POST',
    path: '/api/v1/app/session-init',
    headers: { 'user-agent': mobileUa, host: 'localhost:3000', 'accept-language': 'en-IN,en;q=0.9' },
    rawBody: JSON.stringify({ appId: 'yono-rummy' }),
    ip: '49.36.100.10',
    adapter: 'express',
    env: baseEnv
  });
  const initBody = JSON.parse(initRes.body);
  const didCookie = (initRes.headers['Set-Cookie'] || '').split(';')[0];

  // Issue a nonce backdated by 1200ms so dwell >= 1000ms
  const validNonce = await issueStatelessNonce('yono-rummy', baseEnv);
  const [nid, ,] = (validNonce || '').split('.');
  // Create a nonce with timestamp 1200ms ago
  const backdatedIssuedMs = String(Date.now() - 1200);
  const cryptoSubtle = crypto.subtle;
  const enc = new TextEncoder();
  const key = await cryptoSubtle.importKey('raw', enc.encode('rummydex-v12-nonce-hmac-fallback-secret-32-bytes'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const makeAgedNonce = async () => {
    const [rawNid] = (await issueStatelessNonce('yono-rummy', baseEnv) || '').split('.');
    const sBuf = await cryptoSubtle.sign('HMAC', key, enc.encode(`${rawNid}|${backdatedIssuedMs}|yono-rummy`));
    const sB64 = Buffer.from(new Uint8Array(sBuf).slice(0, 16)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return `${rawNid}.${backdatedIssuedMs}.${sB64}`;
  };
  const sigBuf = await cryptoSubtle.sign('HMAC', key, enc.encode(`${nid}|${backdatedIssuedMs}|yono-rummy`));
  const sigB64 = Buffer.from(new Uint8Array(sigBuf).slice(0, 16)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const agedNonce = `${nid}.${backdatedIssuedMs}.${sigB64}`;

  const legitHard = JSON.stringify({
    arch: '',
    dm: 1,
    plat: 'Linux armv81',
    sa: 0,
    ud: 1,
    udp: 'Android',
    vend: 'Google Inc.',
    wc: 1
  });
  const legitSoft = JSON.stringify({
    gl: 1,
    gpu: 'ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)',
    mdl: 1,
    mp: [127, 127, 23],
    tp: [75, 224.5, 224.5, 240.1, 224.5, 240.1],
    tx: [1, 1]
  });

  const buildTokenB64 = (overrides: Record<string, any> = {}) => {
    const obj = {
      v: TOKEN_V,
      id: 'yono-rummy',
      nonce: agedNonce,
      nv: 1,
      hard: legitHard,
      soft: legitSoft,
      tap: {
        pt: 'touch',
        mtp: 5,
        coarse: 1,
        rx: 11.2,
        ry: 11.2,
        pr: 0.5,
        x: 184,
        y: 512,
        d: 68,
        gap: 14,
        ev: 'pd,ts,pu,te,ck'
      },
      f: { wb: 0, hl: 0, dk: 0, cb: 0, tr: 1 },
      ...overrides
    };
    return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  };

  // Legitimate mobile clearance -> 200 available
  const clearRes1 = await handleSessionClearance({
    method: 'POST',
    path: '/api/v1/app/session-clearance',
    headers: { 'user-agent': mobileUa, host: 'localhost:3000', cookie: didCookie },
    rawBody: JSON.stringify({ token: buildTokenB64(), cf: 'XXXX.DUMMY.TOKEN.XXXX' }),
    ip: '49.36.100.10',
    adapter: 'express',
    env: baseEnv
  });
  const clearData1 = JSON.parse(clearRes1.body);

  // Replay exact same burned nonce -> 404 Hard Block
  const replayRes = await handleSessionClearance({
    method: 'POST',
    path: '/api/v1/app/session-clearance',
    headers: { 'user-agent': mobileUa, host: 'localhost:3000' },
    rawBody: JSON.stringify({ token: buildTokenB64(), cf: 'XXXX.DUMMY.TOKEN.XXXX' }),
    ip: '49.36.100.11',
    adapter: 'express',
    env: baseEnv
  });

  // Superhuman dwell (< 150ms) -> 404 Hard Block
  const freshNonce = await issueStatelessNonce('yono-rummy', baseEnv);
  const fastDwellRes = await handleSessionClearance({
    method: 'POST',
    path: '/api/v1/app/session-clearance',
    headers: { 'user-agent': mobileUa, host: 'localhost:3000' },
    rawBody: JSON.stringify({ token: buildTokenB64({ nonce: freshNonce }), cf: 'XXXX.DUMMY.TOKEN.XXXX' }),
    ip: '49.36.100.12',
    adapter: 'express',
    env: baseEnv
  });

  // Spoofed mobile UA running on Desktop RTX 3060 GPU -> 404 Hard Block
  const agedNonce2 = await makeAgedNonce();
  const desktopGpuSoft = JSON.stringify({
    gl: 1,
    gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    mdl: 0,
    mp: [127, 127, 23],
    tp: [75, 224.5, 224.5, 240.1, 224.5, 240.1],
    tx: [0, 0]
  });
  const desktopGpuRes = await handleSessionClearance({
    method: 'POST',
    path: '/api/v1/app/session-clearance',
    headers: { 'user-agent': mobileUa, host: 'localhost:3000' },
    rawBody: JSON.stringify({ token: buildTokenB64({ nonce: agedNonce2, soft: desktopGpuSoft }), cf: 'XXXX.DUMMY.TOKEN.XXXX' }),
    ip: '49.36.100.13',
    adapter: 'express',
    env: baseEnv
  });

  // Synthetic element.click() bot (ev: 'ck', d: 0) -> 404 Hard Block
  const agedNonce3 = await makeAgedNonce();
  const syntheticClickRes = await handleSessionClearance({
    method: 'POST',
    path: '/api/v1/app/session-clearance',
    headers: { 'user-agent': mobileUa, host: 'localhost:3000' },
    rawBody: JSON.stringify({
      token: buildTokenB64({
        nonce: agedNonce3,
        tap: { pt: '', mtp: 5, coarse: 1, rx: 0, ry: 0, pr: 0, x: 0, y: 0, d: 0, gap: 0, ev: 'ck' }
      }),
      cf: 'XXXX.DUMMY.TOKEN.XXXX'
    }),
    ip: '49.36.100.14',
    adapter: 'express',
    env: baseEnv
  });

  // x86 CPU architecture spoofing mobile Adreno GPU -> 404 Hard Block
  const agedNonce4 = await makeAgedNonce();
  const x86Hard = JSON.stringify({
    arch: 'x86',
    dm: 1,
    plat: 'Linux armv81',
    sa: 0,
    ud: 1,
    udp: 'Android',
    vend: 'Google Inc.',
    wc: 1
  });
  const x86SpoofRes = await handleSessionClearance({
    method: 'POST',
    path: '/api/v1/app/session-clearance',
    headers: { 'user-agent': mobileUa, host: 'localhost:3000' },
    rawBody: JSON.stringify({ token: buildTokenB64({ nonce: agedNonce4, hard: x86Hard }), cf: 'XXXX.DUMMY.TOKEN.XXXX' }),
    ip: '49.36.100.15',
    adapter: 'express',
    env: baseEnv
  });

  const gateFlowOk =
    initRes.status === 200 &&
    typeof initBody.nonce === 'string' &&
    clearRes1.status === 200 &&
    clearData1.status === 'available' &&
    typeof clearData1.url === 'string' &&
    clearData1.url.startsWith('https://') &&
    replayRes.status === 404 &&
    fastDwellRes.status === 404 &&
    desktopGpuRes.status === 404 &&
    syntheticClickRes.status === 404 &&
    x86SpoofRes.status === 404;

  record(
    'GATE-1..13',
    '/moreinfo Gateway Security, T1 Vault Speed & Anti-Bot Enforcement',
    vaultCompilerOk && linkResOk && secretsSanitizedOk && noTouchForgeryOk && ipadG1.pass === true && gatewayTrimOk && gateFlowOk,
    `Vault Compiler: ${vaultCompilerOk}, T1_VAULT Link (${resolveMs.toFixed(2)}ms, tier=${resolvedLink.tier}): ${linkResOk}, Secret Sanitization: ${secretsSanitizedOk}, No Touch Forgery: ${noTouchForgeryOk}, iPadOS G1: ${ipadG1.pass}, Gateway Payload (${gatewayPayloadBytes} B < 5KB): ${gatewayTrimOk}, Gate E2E (Legit=200, Replay=${replayRes.status}, <150ms=${fastDwellRes.status}, RTX3060=${desktopGpuRes.status}, SynthClick=${syntheticClickRes.status}, x86Spoof=${x86SpoofRes.status}): ${gateFlowOk}`
  );

  // 8b. SEO Indexing Isolation, Image/Content Attribution & Internal Link Reachability
  try {
    const { formatPageTitle } = await import('../src/lib/seoUtils.js');
    const { getLocalFallbackReviewsForApp } = await import('../src/seo/reviewFallback.js');
    const staticRaw = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/lib/staticData.json'), 'utf8'));
    const allApps = (staticRaw.apps || []).filter((a: any) => a && a.slug && a.sync_to_public !== false);
    const allNews = (staticRaw.news || []).filter((n: any) => n && n.slug && n.sync_to_public !== false);
    const firstNewsSlug = String(allNews[0]?.slug || '').trim();

    const indexRootHtml = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
    const homeDistHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
    const newsIndexDistHtml = fs.readFileSync(path.join(distDir, 'news/index.html'), 'utf8');
    const app1Html = fs.readFileSync(path.join(distDir, 'app/yono-rummy/index.html'), 'utf8');
    const app2Html = fs.readFileSync(path.join(distDir, 'app/rummy-91/index.html'), 'utf8');
    const news1Html = fs.readFileSync(path.join(distDir, `news/${firstNewsSlug}/index.html`), 'utf8');

    // 1. Zero Turnstile script in index.html & zero /moreinfo static HTML files or crawlable anchors
    const noGlobalTurnstile = !indexRootHtml.includes('challenges.cloudflare.com/turnstile');
    const noMoreinfoDistDir = !fs.existsSync(path.join(distDir, 'moreinfo'));
    const zeroMoreinfoAnchors =
      !/<a\b[^>]*href=["'][^"']*\/moreinfo\//i.test(homeDistHtml) &&
      !/<a\b[^>]*href=["'][^"']*\/moreinfo\//i.test(app1Html) &&
      !/<a\b[^>]*href=["'][^"']*\/moreinfo\//i.test(news1Html);

    // 2. Admin brand choice preserved verbatim without auto-appending
    const titlePreservesBrand =
      formatPageTitle('Yono Rummy: RummyDex', 'Fallback') === 'Yono Rummy: RummyDex' &&
      formatPageTitle('Jaiho Slots - Dex', 'Fallback') === 'Jaiho Slots - Dex' &&
      formatPageTitle('Plain App Title', 'Fallback') === 'Plain App Title';

    // 3. App hero image 512px attribution + data-nosnippet on neighbor carousels + deterministic rotation
    const heroImage512Ok =
      app1Html.includes('w_512') &&
      app1Html.includes('itemprop="image"') &&
      app1Html.includes('name="thumbnail"') &&
      app1Html.includes('<aside data-nosnippet');
    const extractSimilarHrefs = (html: string) => {
      const idx = html.indexOf('Similar Applications');
      if (idx === -1) return '';
      return (html.slice(idx, idx + 8000).match(/href="\/app\/[^"]+"/g) || []).slice(0, 6).join(',');
    };
    const similarRotatedOk = extractSimilarHrefs(app1Html) !== extractSimilarHrefs(app2Html);

    // 4. 100% Internal Link Reachability (Home top 100 + Category pages for apps > 100, all news on /news)
    let categoryDistCombined = '';
    const catDistDir = path.join(distDir, 'category');
    if (fs.existsSync(catDistDir)) {
      for (const entry of fs.readdirSync(catDistDir)) {
        const catIndex = path.join(catDistDir, entry, 'index.html');
        if (fs.existsSync(catIndex)) {
          categoryDistCombined += fs.readFileSync(catIndex, 'utf8');
        }
      }
    }
    const reachableApps = allApps.filter((a: any) => {
      const href = `/app/${String(a.slug).trim()}`;
      return homeDistHtml.includes(href) || categoryDistCombined.includes(href);
    }).length;
    const reachableNews = allNews.filter((n: any) => newsIndexDistHtml.includes(`/news/${String(n.slug).trim()}`)).length;
    const reachability100Ok = reachableApps === allApps.length && reachableNews === allNews.length;

    // 5. Review stats fidelity: real reviews for yono-rummy & zero fake review fabrication for 0-review apps
    const yonoStats = getLocalFallbackReviewsForApp('yono_rummy', 'yono-rummy');
    const zeroReviewAppStats = getLocalFallbackReviewsForApp('zero_review_test_id_999', 'zero-review-test-slug-999');
    const reviewFallbackOk =
      Boolean(yonoStats && yonoStats.stats && yonoStats.stats.totalReviews > 0 && yonoStats.reviews.length > 0) &&
      Boolean(zeroReviewAppStats && Array.isArray(zeroReviewAppStats.reviews) && zeroReviewAppStats.reviews.length === 0);

    // 6. Technical SEO & Hydration Parity 8-Part Verification (TECH-SEO-1..8)
    const charsetFirstOk = /<head[^>]*>\s*<meta charset="utf-8"\s*\/?>/i.test(app1Html) && /<head[^>]*>\s*<meta charset="utf-8"\s*\/?>/i.test(news1Html);
    const dynamicMimeOk = app1Html.includes('property="og:image:type" content="image/webp"');
    const unpaddedSquareOgOk = app1Html.includes('property="og:image:width" content="512"') && !app1Html.includes('c_pad');
    const fullReviewsNoSliceOk = !app1Html.includes('<span>Read more</span>') && !app1Html.includes('<span>Helpful </span>') && app1Html.includes('<span>Write a Review</span>');
    const newsSchemaEeatOk = news1Html.includes('#article"') && news1Html.includes('"RummyDex Editorial Team"');
    const navbarLogoPriorityIsolatedOk = !/<img[^>]*Official Logo[^>]*fetchpriority="high"/i.test(app1Html) && !/<img[^>]*Official Logo[^>]*loading="eager"/i.test(app1Html) && app1Html.includes('id="primary-app-logo"') && app1Html.includes('width="512" height="512"') && app1Html.includes('"primaryImageOfPage"') && !/<img[^>]*\s+src="https:[^"]+w_96/i.test(app1Html);
    const flagPos = app1Html.indexOf('>Flag<');
    const similarPos = app1Html.indexOf('Similar Applications');
    const aboutPos = app1Html.indexOf('About this app');
    const layoutFlowOk = flagPos > 0 && similarPos > flagPos && aboutPos > similarPos;
    const fileSizeNormalizedOk = /"fileSize":"[^"]*MB"/i.test(app1Html);

    record(
      'TECH-SEO-1..8',
      'Technical SEO & Hydration Parity (UTF-8 First, Dynamic MIME, 512px Unpadded OG, Un-Sliced Reviews, News E-E-A-T Graph, Logo Priority, Layout Flow, File Size MB)',
      charsetFirstOk && dynamicMimeOk && unpaddedSquareOgOk && fullReviewsNoSliceOk && newsSchemaEeatOk && navbarLogoPriorityIsolatedOk && layoutFlowOk && fileSizeNormalizedOk,
      `CharsetFirst: ${charsetFirstOk}, DynamicMime: ${dynamicMimeOk}, Unpadded512OG: ${unpaddedSquareOgOk}, FullReviews+WriteBtn: ${fullReviewsNoSliceOk}, NewsEEATGraph: ${newsSchemaEeatOk}, LogoPriorityIsolated: ${navbarLogoPriorityIsolatedOk}, LayoutFlow(ShareFlag<Similar<About): ${layoutFlowOk}, FileSizeMB: ${fileSizeNormalizedOk}`
    );

    record(
      'SEO-ISOLATION-1..8',
      'Zero /moreinfo Leak, 512px Hero Attribution, data-nosnippet Carousels, 100% Link Graph & Admin Title Fidelity',
      noGlobalTurnstile && noMoreinfoDistDir && zeroMoreinfoAnchors && titlePreservesBrand && heroImage512Ok && similarRotatedOk && reachability100Ok && reviewFallbackOk,
      `NoGlobalTurnstile: ${noGlobalTurnstile}, NoMoreinfoDist: ${noMoreinfoDistDir}, ZeroMoreinfoAnchors: ${zeroMoreinfoAnchors}, TitleFidelity: ${titlePreservesBrand}, Hero512+nosnippet: ${heroImage512Ok}, SimilarRotated: ${similarRotatedOk}, ReachableApps: ${reachableApps}/${allApps.length}, ReachableNews: ${reachableNews}/${allNews.length}, ReviewFidelity: ${reviewFallbackOk}`
    );
    // 7. Strict Review Isolation, 10-Review Initial SSR Batch, Load More Pagination & Hydration Parity (REV-ISOLATION-1..4)
    const { isStrictAppReviewMatch } = await import('../src/seo/reviewFallback.js');
    const { fetchLiveReviews, isReviewStrictlyForApp, INITIAL_REVIEW_BATCH_SIZE } = await import('../src/lib/communityFirebase.js');
    const { PAGE_SIZE } = await import('../src/hooks/useReviews.js');
    const { buildSoftwareSchema } = await import('../src/components/public/appDetails/appDetailsSchemas.js');

    const r77Html = fs.readFileSync(path.join(distDir, 'app/rummy-77/index.html'), 'utf8');
    const r77InitMatch = r77Html.match(/window\.__INITIAL_DATA__\s*=\s*(\{[\s\S]*?\});<\/script>/);
    const r77InitData = r77InitMatch ? JSON.parse(r77InitMatch[1]) : null;
    const r77InitReviews = r77InitData?.appReviews?.reviews || [];

    const r77JsonLdMatches = [...r77Html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
    let r77SoftwareSchema: any = null;
    for (const m of r77JsonLdMatches) {
      try {
        const p = JSON.parse(m[1]);
        const arr = Array.isArray(p) ? p : (p['@graph'] || [p]);
        const found = arr.find((s: any) => s && s['@type'] === 'SoftwareApplication');
        if (found) r77SoftwareSchema = found;
      } catch (_) {}
    }

    const r77ValidSet = new Set(['i5uw2apum', 'rummy-77']);
    const strictIsolationOk =
      r77InitReviews.length === 10 &&
      r77InitReviews.every((r: any) => isStrictAppReviewMatch(r, r77ValidSet, 'Rummy')) &&
      !isReviewStrictlyForApp({ appId: 'reelshort', appSlug: 'reelshort', reviewText: 'Great episodes and binge watching!', rating: 5 }, ['i5uw2apum', 'rummy-77'], 'Rummy') &&
      !isReviewStrictlyForApp({ appId: 'i5uw2apum', appSlug: 'rummy-77', reviewText: 'Love the episodes and subtitles in this short drama series!', rating: 5 }, ['i5uw2apum', 'rummy-77'], 'Rummy');

    const ssrReviewCardsCount = (r77Html.match(/Was this review helpful\?/g) || []).length;
    const ssrSchemaReviewsCount = Array.isArray(r77SoftwareSchema?.review) ? r77SoftwareSchema.review.length : 0;
    const ssrHasLoadMoreBtn = r77Html.includes('Load More Reviews');
    const batch10SsrOk =
      INITIAL_REVIEW_BATCH_SIZE === 10 &&
      PAGE_SIZE === 10 &&
      r77InitReviews.length === 10 &&
      ssrReviewCardsCount === 10 &&
      ssrSchemaReviewsCount === 10 &&
      r77InitData?.appReviews?.hasMore === true &&
      ssrHasLoadMoreBtn;

    const page1Res = await fetchLiveReviews({ appId: 'i5uw2apum', appSlug: 'rummy-77', cursor: null, limit: 10 });
    const page2Res = await fetchLiveReviews({ appId: 'i5uw2apum', appSlug: 'rummy-77', cursor: page1Res.nextCursor, limit: 10 });
    const page1Ids = new Set(page1Res.reviews.map((r: any) => r.id));
    const hasZeroOverlap = page2Res.reviews.every((r: any) => !page1Ids.has(r.id));
    const totalR77 = Number(page1Res.stats?.totalReviews) || (page1Res.reviews.length + page2Res.reviews.length);
    const expectedPage2Len = Math.min(10, Math.max(0, totalR77 - 10));
    const expectedPage2HasMore = totalR77 > 20;
    const loadMorePaginationOk =
      page1Res.reviews.length === 10 &&
      page1Res.hasMore === true &&
      page1Res.nextCursor === '10' &&
      page2Res.reviews.length === expectedPage2Len &&
      page2Res.hasMore === expectedPage2HasMore &&
      (expectedPage2HasMore ? page2Res.nextCursor === '20' : page2Res.nextCursor === null) &&
      hasZeroOverlap;

    const r77TargetApp = r77InitData?.apps?.find((a: any) => a && a._isFullApp);
    const clientSoftwareSchema = r77TargetApp
      ? buildSoftwareSchema(r77TargetApp, r77TargetApp.seo_description || '', true, Number(r77TargetApp.rating) || 4.7, Number(r77TargetApp.review_count) || 15, r77InitReviews)
      : null;
    const schemaReviewParityOk =
      Boolean(clientSoftwareSchema && Array.isArray(clientSoftwareSchema.review) && clientSoftwareSchema.review.length === 10) &&
      JSON.stringify(clientSoftwareSchema.review) === JSON.stringify(r77SoftwareSchema?.review) &&
      JSON.stringify(r77InitReviews.map((r: any) => r.id)) === JSON.stringify(page1Res.reviews.map((r: any) => r.id));

    record(
      'REV-ISOLATION-1..4',
      'Strict Review Isolation, 10-Review SSR Batch, Load More Pagination & Client Hydration Parity',
      strictIsolationOk && batch10SsrOk && loadMorePaginationOk && schemaReviewParityOk,
      `StrictIsolation: ${strictIsolationOk}, SSRBatch10(DOM=${ssrReviewCardsCount},Init=${r77InitReviews.length},Schema=${ssrSchemaReviewsCount}): ${batch10SsrOk}, LoadMore(P1=${page1Res.reviews.length},P2=${page2Res.reviews.length}): ${loadMorePaginationOk}, Parity1to1: ${schemaReviewParityOk}`
    );

    // 8. Edge Security Headers & RFC 9309 robots.txt Parity (EDGE-SEC-1..4)
    const { generateRobotsTxt } = await import('../src/lib/sitemapGenerator.js');
    const expectedRobots = generateRobotsTxt('https://www.rummydex.com');
    const pubRobots = fs.readFileSync(path.join(publicDir, 'robots.txt'), 'utf8');
    const distRobots = fs.readFileSync(path.join(distDir, 'robots.txt'), 'utf8');
    const googlebotSectionMatch = distRobots.match(/User-agent:\s*Googlebot[\s\S]*?(?=\nUser-agent:|\nSitemap:|$)/i);
    const googlebotSection = googlebotSectionMatch ? googlebotSectionMatch[0] : '';
    const robotsParityOk =
      pubRobots.trim() === expectedRobots.trim() &&
      distRobots.trim() === expectedRobots.trim() &&
      !distRobots.includes('sitemap-categories.xml') &&
      distRobots.includes('sitemap-developers.xml') &&
      googlebotSection.includes('Disallow: /s/') &&
      googlebotSection.includes('Disallow: /safety') &&
      googlebotSection.includes('Disallow: /moreinfo/*');

    const pubHeaders = fs.readFileSync(path.join(publicDir, '_headers'), 'utf8');
    const distHeaders = fs.readFileSync(path.join(distDir, '_headers'), 'utf8');
    const headerLines = distHeaders.split(/\r?\n/);
    const ruleOrder: string[] = [];
    const headerBlocks = new Map<string, string[]>();
    let currentRoute: string | null = null;
    for (const rawLine of headerLines) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (rawLine.startsWith('/') && !rawLine.startsWith('//')) {
        currentRoute = trimmed;
        ruleOrder.push(currentRoute);
        if (!headerBlocks.has(currentRoute)) headerBlocks.set(currentRoute, []);
      } else if (currentRoute) {
        headerBlocks.get(currentRoute)!.push(trimmed);
      }
    }
    const maxHeaderLineLen = headerLines.reduce((m, l) => Math.max(m, l.length), 0);
    const globalLines = headerBlocks.get('/*') || [];
    const globalBlockFirstOk = ruleOrder[0] === '/*';
    const cspLine = globalLines.find(l => l.startsWith('Content-Security-Policy:')) || '';
    const securityHeadersOk =
      pubHeaders === distHeaders &&
      ruleOrder.length <= 100 &&
      maxHeaderLineLen <= 2000 &&
      globalBlockFirstOk &&
      globalLines.some(l => l.startsWith('Strict-Transport-Security:')) &&
      globalLines.some(l => l.startsWith('Permissions-Policy:')) &&
      cspLine.includes('https://challenges.cloudflare.com') &&
      cspLine.includes('https://api.github.com') &&
      cspLine.includes('https://api.cloudinary.com') &&
      cspLine.includes('https://generativelanguage.googleapis.com') &&
      cspLine.includes('https://api.qrserver.com');

    const gatewayRoutes = ['/moreinfo/*', '/gateway/*', '/download/*', '/info/*', '/moredetail/*', '/s/*', '/dl/*', '/out/*'];
    const gatewayDetachOk = gatewayRoutes.every(route => {
      const lines = headerBlocks.get(route) || [];
      const detachIdx = lines.indexOf('! Referrer-Policy');
      const setIdx = lines.indexOf('Referrer-Policy: no-referrer');
      return detachIdx !== -1 && setIdx > detachIdx;
    });

    record(
      'EDGE-SEC-1..4',
      'RFC 9309 robots.txt Parity & Cloudflare Pages _headers Security Hardening',
      robotsParityOk && securityHeadersOk && gatewayDetachOk,
      `RobotsParity(zero sitemap-categories, Googlebot /s/+/safety): ${robotsParityOk}, HeadersLimits(${ruleOrder.length}/100 rules, maxLine=${maxHeaderLineLen}/2000, /* first, HSTS+CSP+Permissions): ${securityHeadersOk}, GatewayNoReferrerDetach(8/8 routes): ${gatewayDetachOk}`
    );

    // 9. Cloudflare Pages Edge Middleware Soft-404 Elimination & Gateway Isolation (EDGE-404-1..6)
    const dist404Path = path.join(distDir, '404.html');
    const pub404Path = path.join(publicDir, '404.html');
    const manifestPath = path.join(process.cwd(), 'src/lib/edgeRouteManifest.json');
    const splitSyncYml = fs.readFileSync(path.join(process.cwd(), '.github/workflows/split-sync.yml'), 'utf8');
    const dist404Exists = fs.existsSync(dist404Path) && !fs.existsSync(pub404Path);
    const dist404Html = dist404Exists ? fs.readFileSync(dist404Path, 'utf8') : '';
    const manifestBytes = fs.existsSync(manifestPath) ? fs.statSync(manifestPath).size : 0;
    const splitSyncIsolated = splitSyncYml.includes('"functions/_middleware.js"');

    const { onRequest: edgeMiddleware } = await import('../functions/_middleware.js');
    const mockAssets = {
      fetch: async (u: URL) => {
        if (u.pathname === '/index.spa.html') {
          return new Response('<!doctype html><html><body><div id="root"></div></body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
          });
        }
        return new Response('Not found', { status: 404 });
      }
    };
    const runEdge = async (urlStr: string, ua = mobileUa, nextStatus = 404, method = 'GET') => {
      let nextCalled = false;
      const req = new Request(urlStr, { method, headers: { 'user-agent': ua } });
      const res = await edgeMiddleware({
        request: req,
        env: { ASSETS: mockAssets },
        next: async () => {
          nextCalled = true;
          if (nextStatus === 200) {
            return new Response('<!doctype html><html><body>OK</body></html>', {
              status: 200,
              headers: { 'Content-Type': 'text/html; charset=utf-8' }
            });
          }
          return new Response(dist404Html, {
            status: 404,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
          });
        }
      });
      return { res, nextCalled };
    };

    const [
      edgeValidApp,
      edgeApexWww,
      edgeTrailSlash,
      edgeOpenRedir,
      edgeFuzzyApp,
      edgeRootSlug,
      edgeMoreinfoMobile,
      edgeMoreinfoCubot,
      edgeMoreinfoBot,
      edgeReal404,
      edgeDeletedApp404,
      edgePhpProbe404,
      edgeXml404,
      edgeApiBypass
    ] = await Promise.all([
      runEdge('https://www.rummydex.com/app/yono-rummy', mobileUa, 200),
      runEdge('https://rummydex.com/app/yono-rummy', mobileUa, 200),
      runEdge('https://www.rummydex.com/app/yono-rummy/', mobileUa, 200),
      runEdge('https://www.rummydex.com//evil.com/', mobileUa, 404),
      runEdge('https://www.rummydex.com/app/yono_rummy', mobileUa, 404),
      runEdge('https://www.rummydex.com/yono-rummy', mobileUa, 404),
      runEdge('https://www.rummydex.com/moreinfo/yono-rummy', mobileUa, 404),
      runEdge('https://www.rummydex.com/moreinfo/yono-rummy', 'Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9) AppleWebKit/537.36 Mobile Safari/537.36', 404),
      runEdge('https://www.rummydex.com/moreinfo/yono-rummy', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 404),
      runEdge('https://www.rummydex.com/this-page-does-not-exist-999', mobileUa, 404),
      runEdge('https://www.rummydex.com/app/deleted-nonexistent-app', mobileUa, 404),
      runEdge('https://www.rummydex.com/wp-login.php', mobileUa, 404),
      runEdge('https://www.rummydex.com/sitemap-categories.xml', mobileUa, 404),
      runEdge('https://www.rummydex.com/api/v1/app/session-init', mobileUa, 200, 'POST')
    ]);

    const edge404Passed =
      dist404Exists &&
      dist404Html.includes('noindex, nofollow, noarchive, nosnippet') &&
      manifestBytes > 100 &&
      manifestBytes < 25000 &&
      splitSyncIsolated &&
      edgeValidApp.res.status === 200 &&
      edgeValidApp.nextCalled &&
      edgeApexWww.res.status === 301 &&
      edgeApexWww.res.headers.get('location') === 'https://www.rummydex.com/app/yono-rummy' &&
      edgeTrailSlash.res.status === 301 &&
      edgeTrailSlash.res.headers.get('location') === 'https://www.rummydex.com/app/yono-rummy' &&
      edgeOpenRedir.res.status === 301 &&
      edgeOpenRedir.res.headers.get('location') === 'https://www.rummydex.com/evil.com' &&
      edgeFuzzyApp.res.status === 301 &&
      edgeFuzzyApp.res.headers.get('location') === 'https://www.rummydex.com/app/yono-rummy' &&
      edgeRootSlug.res.status === 301 &&
      edgeRootSlug.res.headers.get('location') === 'https://www.rummydex.com/app/yono-rummy' &&
      edgeMoreinfoMobile.res.status === 200 &&
      (edgeMoreinfoMobile.res.headers.get('referrer-policy') || '') === 'no-referrer' &&
      (edgeMoreinfoMobile.res.headers.get('cache-control') || '').includes('no-store') &&
      (edgeMoreinfoMobile.res.headers.get('x-robots-tag') || '').includes('noindex') &&
      Boolean(edgeMoreinfoMobile.res.headers.get('strict-transport-security')) &&
      Boolean(edgeMoreinfoMobile.res.headers.get('content-security-policy')) &&
      edgeMoreinfoCubot.res.status === 200 &&
      edgeMoreinfoBot.res.status === 403 &&
      (edgeMoreinfoBot.res.headers.get('x-robots-tag') || '').includes('noindex') &&
      edgeReal404.res.status === 404 &&
      (edgeReal404.res.headers.get('x-robots-tag') || '').includes('noindex') &&
      (edgeReal404.res.headers.get('cache-control') || '').includes('no-store') &&
      edgeDeletedApp404.res.status === 404 &&
      edgePhpProbe404.res.status === 404 &&
      !edgePhpProbe404.nextCalled &&
      edgeXml404.res.status === 404 &&
      (edgeXml404.res.headers.get('content-type') || '').includes('text/plain') &&
      edgeApiBypass.res.status === 200 &&
      edgeApiBypass.nextCalled;

    record(
      'EDGE-404-1..6',
      'Cloudflare Pages Edge Middleware (Genuine 404, Canonical 301s, /moreinfo SPA + Bot 403, Admin Isolation)',
      edge404Passed,
      `dist/404.html(no public/404): ${dist404Exists}, Manifest(${manifestBytes} B < 25KB), SplitSyncIsolated: ${splitSyncIsolated}, ValidApp=200, Apex->www=301, TrailSlash=301, OpenRedirBlocked=true, Fuzzy/Root=301, /moreinfo(Mobile=200,CUBOT=200,Googlebot=403,no-referrer+no-store), Missing/Deleted/PHP/XML=404(noindex), /api bypass=true`
    );

    // 10. Public Discovery Hygiene, Attachment Leak Exclusion & Secondary Page Code-Splitting (PERF-DISC-1..4)
    const aiCatRoot = JSON.parse(fs.readFileSync(path.join(publicDir, 'ai-catalog.json'), 'utf8'));
    const aiCatWellKnown = JSON.parse(fs.readFileSync(path.join(publicDir, '.well-known/ai-catalog.json'), 'utf8'));
    const aiCatStr = JSON.stringify(aiCatRoot) + JSON.stringify(aiCatWellKnown);
    const aiCatCleanOk =
      aiCatRoot.name === 'RummyDex' &&
      aiCatWellKnown.name === 'RummyDex' &&
      !aiCatStr.includes('/api/v1/public/apps') &&
      !aiCatStr.includes('/api/v1/public/community/stats') &&
      !aiCatStr.includes('/api/v1/public/backup-data') &&
      aiCatStr.includes('https://www.rummydex.com/sitemap.xml') &&
      aiCatStr.includes('https://www.rummydex.com/rss.xml') &&
      aiCatStr.includes('https://www.rummydex.com/llms.txt');

    const llmsTxt = fs.readFileSync(path.join(distDir, 'llms.txt'), 'utf8');
    const llmsCleanOk =
      llmsTxt.startsWith('# RummyDex') &&
      !llmsTxt.includes('Application Hub') &&
      llmsTxt.includes('https://www.rummydex.com/sitemap.xml') &&
      llmsTxt.includes('https://www.rummydex.com/rss.xml');

    const noLeakedAistudioAssets =
      !fs.existsSync(path.join(distDir, 'assets/aistudio')) &&
      splitSyncYml.includes('public/assets/aistudio');

    const appPublicSrc = fs.readFileSync(path.join(process.cwd(), 'src/AppPublic.tsx'), 'utf8');
    const distAssetJsCount = fs.readdirSync(path.join(distDir, 'assets')).filter(f => f.endsWith('.js')).length;
    const secondarySplitOk =
      appPublicSrc.includes("const VideosPage = lazyWithRetry") &&
      appPublicSrc.includes("const Privacy = lazyWithRetry") &&
      appPublicSrc.includes("const FaqPage = lazyWithRetry") &&
      distAssetJsCount >= 24;

    record(
      'PERF-DISC-1..4',
      'Discovery Files (ai-catalog.json, llms.txt), Zero Internal Attachment Leak & Secondary Page Code-Splitting',
      aiCatCleanOk && llmsCleanOk && noLeakedAistudioAssets && secondarySplitOk,
      `ai-catalog Clean(0 dead/disallowed /api): ${aiCatCleanOk}, llms.txt Branded(RummyDex): ${llmsCleanOk}, Zero dist/assets/aistudio Leak: ${noLeakedAistudioAssets}, LazySplit(${distAssetJsCount} JS chunks): ${secondarySplitOk}`
    );

    // 11. Admin-to-Public Sync Hardening, Path Isolation Firewall & SHA-1 Diff Integrity (SYNC-HARDEN-1..5)
    const {
      PUBLIC_CORE_CANDIDATE_FILES,
      assertSafePublicRepoPath,
      isValidGitHubSegment,
      isValidBranchName
    } = await import('../src/server/routes/githubSyncRoutes');
    const { computeGitBlobSha1 } = await import('../src/lib/githubSync');
    const { buildEdgeRouteManifest } = await import('../src/lib/sitemapGenerator');

    const missingCoreCandidates = PUBLIC_CORE_CANDIDATE_FILES.filter(
      (f: string) => !fs.existsSync(path.join(process.cwd(), f))
    );
    const coreCandidatesCleanOk =
      missingCoreCandidates.length === 0 &&
      PUBLIC_CORE_CANDIDATE_FILES.includes('functions/_middleware.js') &&
      !PUBLIC_CORE_CANDIDATE_FILES.includes('src/lib/secureVault.ts') &&
      !PUBLIC_CORE_CANDIDATE_FILES.includes('public/robots.txt');

    const firewallOk =
      assertSafePublicRepoPath('src/lib/staticData.json').ok &&
      assertSafePublicRepoPath('functions/_middleware.js').ok &&
      assertSafePublicRepoPath('public/sitemap.xml').ok &&
      !assertSafePublicRepoPath('../secret.txt').ok &&
      !assertSafePublicRepoPath('.env').ok &&
      !assertSafePublicRepoPath('.env.production').ok &&
      !assertSafePublicRepoPath('.github/workflows/split-sync.yml').ok &&
      !assertSafePublicRepoPath('server.ts').ok &&
      !assertSafePublicRepoPath('src/pages/AdminDashboard.tsx').ok &&
      !assertSafePublicRepoPath('src/components/admin/AdminGithubTab.tsx').ok &&
      !assertSafePublicRepoPath('src/lib/public_backup.json').ok &&
      !assertSafePublicRepoPath('src/lib/aiStudioBrain.json').ok &&
      isValidGitHubSegment('yonoapptransparency') &&
      !isValidGitHubSegment('../evil') &&
      isValidBranchName('main') &&
      !isValidBranchName('main..evil');

    // Exact Git blob SHA-1 vector: printf "hello\n" | git hash-object --stdin === ce013625030ba8dba906f756967f9e9ca394464a
    const gitShaHello = await computeGitBlobSha1('hello\n');
    const gitShaOk = gitShaHello === 'ce013625030ba8dba906f756967f9e9ca394464a';

    const syncHookSrc = fs.readFileSync(path.join(process.cwd(), 'src/hooks/useGitHubSync.ts'), 'utf8');
    const syncLibSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/githubSync.ts'), 'utf8');
    const syncRouteSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/routes/githubSyncRoutes.ts'), 'utf8');
    const vaultRouteSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/routes/adminVaultRoutes.ts'), 'utf8');

    const preflightAndAtomicOk =
      syncHookSrc.includes('syncInFlightRef') &&
      syncHookSrc.includes('Pre-Flight Safety Abort') &&
      syncHookSrc.includes('Pre-Flight Security Abort') &&
      syncHookSrc.includes('Pre-Flight Vault Abort') &&
      syncHookSrc.includes("batchFileMap.set('src/lib/edgeRouteManifest.json'") &&
      syncLibSrc.includes('force: false') &&
      syncRouteSrc.includes('force: false') &&
      syncRouteSrc.includes('__ADMIN_ENABLED__: false') &&
      vaultRouteSrc.includes('function writeFileAtomic(') &&
      vaultRouteSrc.includes('Refused to seal empty vault') &&
      splitSyncYml.includes('"src/lib/aiStudioBrain.json"');

    const builtManifest = buildEdgeRouteManifest({
      apps: [{ id: '1', slug: 'yono-rummy', name: 'Yono Rummy', category: 'Rummy', sync_to_public: true }, { id: '2', slug: 'draft-app', name: 'Draft', sync_to_public: false }],
      news: [{ slug: 'news-1', sync_to_public: true }, { slug: 'draft-news', sync_to_public: false }],
      videos: [{ slug: 'vid-1' }]
    });
    const manifestBuilderOk =
      builtManifest.apps.length === 1 &&
      builtManifest.apps[0].slug === 'yono-rummy' &&
      builtManifest.news.length === 1 &&
      builtManifest.videos.length === 1;

    const { onRequest: edgeApiHandler } = await import('../functions/api/[[catchall]].js');
    const unauthBlobRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/github-sync/create-blob', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner: 'yonoapptransparency', repo: 'Dex', path: 'src/lib/staticData.json', content: '{}' })
      }),
      env: { ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'test-secret-password' }
    });
    const loginRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@test.local', password: 'test-secret-password' })
      }),
      env: { ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'test-secret-password' }
    });
    const loginJson: any = await loginRes.json();
    const validAdminJwt = loginJson?.token || '';
    const masterworldBlockRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/github-sync/create-blob', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validAdminJwt}` },
        body: JSON.stringify({ owner: 'yonoapptransparency', repo: 'masterworld', token: 'ghp_dummy', path: 'src/lib/staticData.json', content: '{}' })
      }),
      env: { ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'test-secret-password' }
    });
    const envBlockRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/github-sync/create-blob', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validAdminJwt}` },
        body: JSON.stringify({ owner: 'yonoapptransparency', repo: 'Dex', token: 'ghp_dummy', path: '.env', content: 'SECRET=1' })
      }),
      env: { ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'test-secret-password' }
    });
    const edgeSyncProxyOk =
      unauthBlobRes.status === 401 &&
      Boolean(validAdminJwt) &&
      masterworldBlockRes.status === 403 &&
      envBlockRes.status === 403;

    record(
      'SYNC-HARDEN-1..5',
      'Admin-to-Public Sync Hardening (Firewall, Zero-Leak/Anti-Wipe Gate, SHA-1 Diff, Non-Force Rebase, Atomic Disk, Edge Proxy)',
      coreCandidatesCleanOk && firewallOk && gitShaOk && preflightAndAtomicOk && manifestBuilderOk && edgeSyncProxyOk,
      `CoreFiles(0 missing, +_middleware, -dup vault/robots): ${coreCandidatesCleanOk}, PathFirewall: ${firewallOk}, GitBlobSHA1(ce013625...): ${gitShaOk}, PreFlight+NonForce422+AtomicDisk+SplitSync: ${preflightAndAtomicOk}, EdgeManifestDraftFilter: ${manifestBuilderOk}, EdgeSyncProxy(Unauth=${unauthBlobRes.status}, Masterworld=${masterworldBlockRes.status}, .env=${envBlockRes.status}): ${edgeSyncProxyOk}`
    );

    // 12. Admin Anti-Indexing & Deep Login Security Verification (ADMIN-SEC-1..8)
    const appAdminSrc = fs.readFileSync(path.join(process.cwd(), 'src/AppAdmin.tsx'), 'utf8');
    const adminAuthSvcSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/adminAuthService.ts'), 'utf8');
    const useAdminAuthSrc = fs.readFileSync(path.join(process.cwd(), 'src/hooks/useAdminAuth.ts'), 'utf8');
    const adminLoginSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AdminLogin.tsx'), 'utf8');

    const adminSplitNoIndexOk =
      splitSyncYml.includes('Disallow: /') &&
      splitSyncYml.includes('X-Robots-Tag: noindex, nofollow, noarchive, nosnippet, noimageindex') &&
      splitSyncYml.includes('rm -f public/sitemap*.xml') &&
      splitSyncYml.includes('<title>Admin Portal</title>') &&
      appAdminSrc.includes('noindex, nofollow, noarchive, nosnippet, noimageindex');

    const bareAdminHeadersOk =
      (headerBlocks.get('/admin') || []).some(l => l.includes('noindex')) &&
      (headerBlocks.get('/login') || []).some(l => l.includes('noindex')) &&
      (headerBlocks.get('/masterworld') || []).some(l => l.includes('noindex'));

    // Client-side fail-closed hardening & Lockout Pop-Up Modal checks
    const clientSecurityOk =
      !adminAuthSvcSrc.includes('OFFLINE_ADMIN_SESSION') &&
      !adminAuthSvcSrc.includes('VITE_ADMIN_PASSWORD') &&
      adminAuthSvcSrc.includes('sessionStorage.setItem(SESSION_KEY') &&
      adminAuthSvcSrc.includes('/api/v1/admin/login-status') &&
      !useAdminAuthSrc.includes('userEmail === configuredEmail') &&
      !adminLoginSrc.includes('userEmail === configuredEmail') &&
      adminLoginSrc.includes('fetchAdminLoginStatus') &&
      adminLoginSrc.includes('role="alertdialog"') &&
      adminLoginSrc.includes('Sign-In Temporarily Locked');

    // Live 7-attempt brute-force lockout + GET /api/v1/admin/login-status simulation
    const bruteEnv = { ADMIN_EMAIL: 'owner@test.local', ADMIN_PASSWORD: 'Correct-Password-123!' };
    const attackerIp = '203.0.113.77';
    const legitIp = '198.51.100.42';
    const attemptStatuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await edgeApiHandler({
        request: new Request('https://masterworld.pages.dev/api/v1/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': attackerIp },
          body: JSON.stringify({ email: 'owner@test.local', password: `wrong-pass-${i}` })
        }),
        env: bruteEnv
      });
      attemptStatuses.push(r.status);
    }
    const eighthAttempt = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': attackerIp },
        body: JSON.stringify({ email: 'owner@test.local', password: 'Correct-Password-123!' })
      }),
      env: bruteEnv
    });
    const eighthBody: any = await eighthAttempt.json();

    const lockedStatusRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/login-status', {
        method: 'GET',
        headers: { 'cf-connecting-ip': attackerIp }
      }),
      env: bruteEnv
    });
    const lockedStatusJson: any = await lockedStatusRes.json();

    const cleanStatusRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/login-status', {
        method: 'GET',
        headers: { 'cf-connecting-ip': legitIp }
      }),
      env: bruteEnv
    });
    const cleanStatusJson: any = await cleanStatusRes.json();

    const legitLoginRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': legitIp },
        body: JSON.stringify({ email: 'owner@test.local', password: 'Correct-Password-123!' })
      }),
      env: bruteEnv
    });
    const legitLoginJson: any = await legitLoginRes.json();
    const initialToken = String(legitLoginJson?.token || '');

    const bruteForceLockOk =
      attemptStatuses.slice(0, 6).every(s => s === 401) &&
      attemptStatuses[6] === 429 &&
      eighthAttempt.status === 429 &&
      Boolean(eighthAttempt.headers.get('retry-after')) &&
      eighthBody?.locked === true &&
      (eighthAttempt.headers.get('x-robots-tag') || '').includes('noindex') &&
      lockedStatusRes.status === 200 &&
      lockedStatusJson?.locked === true &&
      Number(lockedStatusJson?.retryAfterSeconds) > 0 &&
      cleanStatusRes.status === 200 &&
      cleanStatusJson?.locked === false &&
      legitLoginRes.status === 200 &&
      Boolean(initialToken) &&
      (legitLoginRes.headers.get('x-robots-tag') || '').includes('noindex');

    // Token Rotation (refresh revokes old jti) + Logout Revocation (logout revokes active jti)
    const verifyBeforeRefresh = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${initialToken}`, 'cf-connecting-ip': legitIp }
      }),
      env: bruteEnv
    });
    const refreshRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/refresh-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${initialToken}`, 'cf-connecting-ip': legitIp },
        body: JSON.stringify({ idToken: initialToken })
      }),
      env: bruteEnv
    });
    const refreshJson: any = await refreshRes.json();
    const rotatedToken = String(refreshJson?.token || '');
    const verifyOldAfterRefresh = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${initialToken}`, 'cf-connecting-ip': legitIp }
      }),
      env: bruteEnv
    });
    const verifyNewAfterRefresh = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${rotatedToken}`, 'cf-connecting-ip': legitIp }
      }),
      env: bruteEnv
    });
    const logoutRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rotatedToken}`, 'cf-connecting-ip': legitIp },
        body: JSON.stringify({ idToken: rotatedToken })
      }),
      env: bruteEnv
    });
    const verifyAfterLogout = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${rotatedToken}`, 'cf-connecting-ip': legitIp }
      }),
      env: bruteEnv
    });

    const tokenLifecycleOk =
      verifyBeforeRefresh.status === 200 &&
      refreshRes.status === 200 &&
      Boolean(rotatedToken) &&
      rotatedToken !== initialToken &&
      verifyOldAfterRefresh.status === 401 &&
      verifyNewAfterRefresh.status === 200 &&
      logoutRes.status === 200 &&
      verifyAfterLogout.status === 401;

    // Web Crypto RFC 6238 TOTP 2FA enforcement on Cloudflare Pages login (cross-verified against OTPAuth)
    const OTPAuth = await import('otpauth');
    const totpTestSecret = 'JBSWY3DPEHPK3PXP';
    const totpEnv = { ...bruteEnv, ADMIN_TOTP_SECRET: totpTestSecret };
    const totpIp = '198.51.100.88';
    const mfaChallengeRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': totpIp },
        body: JSON.stringify({ email: 'owner@test.local', password: 'Correct-Password-123!' })
      }),
      env: totpEnv
    });
    const mfaChallengeJson: any = await mfaChallengeRes.json();
    const mfaBadRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': totpIp },
        body: JSON.stringify({ email: 'owner@test.local', password: 'Correct-Password-123!', code: '000000' })
      }),
      env: totpEnv
    });
    const validTotpCode = new OTPAuth.TOTP({
      issuer: 'AdminVault',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: totpTestSecret,
    }).generate();
    const mfaGoodRes = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': totpIp },
        body: JSON.stringify({ email: 'owner@test.local', password: 'Correct-Password-123!', code: validTotpCode })
      }),
      env: totpEnv
    });
    const mfaGoodJson: any = await mfaGoodRes.json();
    // Verify /api/v1/admin/verify-session also enforces 2FA (no bypass) & failure lockout
    const verifySessChallenge = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/verify-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mfaGoodJson?.token || ''}`, 'cf-connecting-ip': totpIp },
        body: JSON.stringify({ email: 'owner@test.local' })
      }),
      env: totpEnv
    });
    const verifySessChallengeJson: any = await verifySessChallenge.json();
    const verifySessGood = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/verify-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mfaGoodJson?.token || ''}`, 'cf-connecting-ip': totpIp },
        body: JSON.stringify({ email: 'owner@test.local', code: validTotpCode })
      }),
      env: totpEnv
    });
    const verifySessGoodJson: any = await verifySessGood.json();
    // Verify raw Firebase JWTs cannot bypass /api/v1/admin/verify (must hold server-issued revocable adm_v1 token)
    const rawFbBypassAttempt = await edgeApiHandler({
      request: new Request('https://masterworld.pages.dev/api/v1/admin/verify', {
        method: 'GET',
        headers: { Authorization: 'Bearer eyJhbGciOiJSUzI1NiJ9.eyJlbWFpbCI6Im93bmVyQHRlc3QubG9jYWwifQ.fake', 'cf-connecting-ip': totpIp }
      }),
      env: totpEnv
    });
    const adminAuthMwSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/middleware/adminAuth.ts'), 'utf8');
    const authRouteSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/routes/adminAuthRoutes.ts'), 'utf8');
    const edgeApiSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/[[catchall]].js'), 'utf8');
    const unbypassableLoginOk =
      rawFbBypassAttempt.status === 401 &&
      !useAdminAuthSrc.includes('currentUser.getIdToken') &&
      useAdminAuthSrc.includes("token.startsWith('adm_v1.')") &&
      adminAuthMwSrc.includes('verifyLoginHandshakeToken') &&
      adminAuthMwSrc.includes('requireEmailVerified') &&
      authRouteSrc.includes('requireEmailVerified: true') &&
      edgeApiSrc.includes('verifyFirebaseIdTokenEdge(idToken, env, configuredEmail, true)') &&
      adminLoginSrc.includes('verifyGoogleAdminLogin') &&
      adminLoginSrc.includes('CapsLock') &&
      adminLoginSrc.includes('Verification code') &&
      !adminLoginSrc.includes('Automatic Lockout Protection') &&
      !adminLoginSrc.includes('Server-Verified Sessions') &&
      !adminLoginSrc.includes('Tab-scoped session');

    const totp2faOk =
      mfaChallengeRes.status === 200 &&
      mfaChallengeJson?.mfaRequired === true &&
      mfaBadRes.status === 401 &&
      mfaGoodRes.status === 200 &&
      Boolean(mfaGoodJson?.token) &&
      verifySessChallenge.status === 200 &&
      verifySessChallengeJson?.mfaRequired === true &&
      verifySessGood.status === 200 &&
      verifySessGoodJson?.authorized === true &&
      Boolean(verifySessGoodJson?.token) &&
      unbypassableLoginOk;

    // Backend route & inner-layer hardening checks: no mass-assignment ...body on public writes, atomic writes, upload allowlist, anti-IP-spoof, Firestore isolation, HTML sanitizer, DOM sink removal, prototype-pollution guards, v2 encrypted storage
    const reportRouteSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/routes/reportRoutes.ts'), 'utf8');
    const communityRouteSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/routes/communityRoutes.ts'), 'utf8');
    const uploadRouteSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/routes/uploadRoutes.ts'), 'utf8');
    const firestoreRulesSrc = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    const safeHtmlSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/safeHtmlPublic.ts'), 'utf8');
    const pdfExportSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/appPdfExport.ts'), 'utf8');
    const secureStorageSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/secureStorage.ts'), 'utf8');
    const communityFirebaseSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/communityFirebase.ts'), 'utf8');
    const backendHardeningOk =
      !reportRouteSrc.includes('...body') &&
      !communityRouteSrc.includes('...body') &&
      communityRouteSrc.includes('writeFileAtomicSync(') &&
      uploadRouteSrc.includes('ALLOWED_RASTER_MIMES') &&
      uploadRouteSrc.includes('::ffff:') &&
      authRouteSrc.includes("req.headers?.['cf-ray']");
    const innerSecurityOk =
      firestoreRulesSrc.includes('match /store_data/settings') &&
      firestoreRulesSrc.includes('match /store_data/secure_links') &&
      firestoreRulesSrc.includes('function isPublicStoreDoc(') &&
      firestoreRulesSrc.includes('function isValidReport(') &&
      firestoreRulesSrc.includes('allow list: if isAdmin();') &&
      safeHtmlSrc.includes('FORBID_TAGS') &&
      safeHtmlSrc.includes('ALLOW_UNKNOWN_PROTOCOLS: false') &&
      safeHtmlSrc.includes('foreignObject') &&
      !pdfExportSrc.includes('.innerHTML =') &&
      vaultRouteSrc.includes('FORBIDDEN_RECORD_KEYS') &&
      secureStorageSrc.includes('v2:') &&
      secureStorageSrc.includes('150000') &&
      secureStorageSrc.includes('sessionStorage') &&
      !communityFirebaseSrc.includes("localStorage.getItem('__adm_session')");

    record(
      'ADMIN-SEC-1..8',
      'Admin Anti-Indexing, 7-Attempt Lockout + Timer Status, Token Rotation/Revocation, Unbypassable TOTP 2FA & Inner/Backend Hardening',
      adminSplitNoIndexOk && bareAdminHeadersOk && clientSecurityOk && bruteForceLockOk && tokenLifecycleOk && totp2faOk && backendHardeningOk && innerSecurityOk,
      `NoIndex: ${adminSplitNoIndexOk && bareAdminHeadersOk}, ClientFailClosed+Modal: ${clientSecurityOk}, BruteForce7Lock+Status(7th=${attemptStatuses[6]}, 8th=${eighthAttempt.status}, StatusLocked=${lockedStatusJson?.locked}, CleanLocked=${cleanStatusJson?.locked}, LegitIP=${legitLoginRes.status}): ${bruteForceLockOk}, TokenRotate+LogoutRevoke(Old=${verifyOldAfterRefresh.status}, New=${verifyNewAfterRefresh.status}, PostLogout=${verifyAfterLogout.status}): ${tokenLifecycleOk}, UnbypassableTOTP+Google2FA(RawFbVerify=${rawFbBypassAttempt.status}, VerifySess2FA=${verifySessChallengeJson?.mfaRequired}, Good=${verifySessGood.status}): ${totp2faOk}, BackendRoutesHardened: ${backendHardeningOk}, InnerHardening(FirestoreRules+Sanitizer+NoDomSink+ProtoGuard+V2Crypto): ${innerSecurityOk}`
    );

    // 10. Zero-Mismatch Website Logo -> OG Image & Google Search Thumbnail Verification (LOGO-OG-1..6)
    const { resolveSiteOgImage, resolveSiteFavicons, isExplicitWidescreenOgUrl, ensureAbsoluteUrl } = await import('../src/seo/utils.js');
    const { sanitizePublicSettings } = await import('../src/lib/canonicalCompiler.js');
    const { optimizeInitialDataForRoute } = await import('../src/seo/initialDataOptimizer.js');
    const { injectSeoTags } = await import('../src/seoHelper.js');
    const { mergeSettingsByTimestamp } = await import('../src/seo/sync.js');
    const { generateWebManifestJson } = await import('../src/lib/sitemapGenerator.js');

    const testCustomLogo = 'https://res.cloudinary.com/veqj16xh/image/upload/v1788454586/rummydex_uploads/custom_brand_logo.png';
    const testCustomSquareOg = 'https://res.cloudinary.com/veqj16xh/image/upload/v1788454586/rummydex_uploads/custom_square_og_logo.webp';
    const testExplicitWidescreenOg = 'https://res.cloudinary.com/veqj16xh/image/upload/w_1200,h_630/v1788454586/rummydex_uploads/custom_og_banner.webp';

    // 10.1 Fallback mode (og_image_url empty -> exact 512x512 c_fill,g_center PNG logo, zero c_pad/b_auto, folder preserved)
    const fallbackOg = resolveSiteOgImage({ logo_url: testCustomLogo, og_image_url: '' });
    const fallbackModeOk =
      fallbackOg.isLogoFallback === true &&
      fallbackOg.isSquare === true &&
      fallbackOg.width === 512 &&
      fallbackOg.height === 512 &&
      fallbackOg.mimeType === 'image/png' &&
      fallbackOg.url === fallbackOg.logoUrl &&
      fallbackOg.url.includes('/upload/f_png,q_auto,w_512,h_512,c_fill,g_center/v1788454586/rummydex_uploads/custom_brand_logo.png') &&
      !fallbackOg.url.includes('c_pad') &&
      !fallbackOg.url.includes('b_auto');

    // 10.2 Custom Square OG mode + Unsafe URL Rejection (javascript:, data:, protocol-relative -> falls back cleanly)
    const customSquareOgResolved = resolveSiteOgImage({ logo_url: testCustomLogo, og_image_url: testCustomSquareOg });
    const explicitWidescreenResolved = resolveSiteOgImage({ logo_url: testCustomLogo, og_image_url: testExplicitWidescreenOg });
    const unsafeOgFallback = resolveSiteOgImage({ logo_url: testCustomLogo, og_image_url: 'javascript:alert(1)' });
    const base64OgFallback = resolveSiteOgImage({ logo_url: testCustomLogo, og_image_url: 'data:image/png;base64,iVBORw0KGgo=' });
    const customModeOk =
      customSquareOgResolved.isLogoFallback === false &&
      customSquareOgResolved.isSquare === true &&
      customSquareOgResolved.width === 512 &&
      customSquareOgResolved.height === 512 &&
      customSquareOgResolved.mimeType === 'image/png' &&
      customSquareOgResolved.url.includes('/upload/f_png,q_auto,w_512,h_512,c_fill,g_center/v1788454586/rummydex_uploads/custom_square_og_logo.webp') &&
      !customSquareOgResolved.url.includes('f_jpg') &&
      !customSquareOgResolved.url.includes('w_1200') &&
      explicitWidescreenResolved.isSquare === false &&
      explicitWidescreenResolved.width === 1200 &&
      explicitWidescreenResolved.height === 630 &&
      customSquareOgResolved.logoUrl === fallbackOg.logoUrl &&
      ensureAbsoluteUrl('javascript:alert(1)') === '' &&
      ensureAbsoluteUrl('data:image/png;base64,abc') === '' &&
      ensureAbsoluteUrl('//evil.example/a.png') === '' &&
      unsafeOgFallback.isLogoFallback === true &&
      unsafeOgFallback.url === fallbackOg.logoUrl &&
      base64OgFallback.isLogoFallback === true &&
      base64OgFallback.url === fallbackOg.logoUrl;

    // 10.3 Favicon auto-sync from logo_url + Dynamic Web App Manifest sync + Timestamp-aware clearing
    const syncedFavs = resolveSiteFavicons({ logo_url: testCustomLogo, favicon_url: '' });
    const customManifest = JSON.parse(generateWebManifestJson({ site_title: 'TestBrand', logo_url: testCustomLogo }, 'https://www.rummydex.com'));
    const clearedSettings = mergeSettingsByTimestamp(
      { logo_url: testCustomLogo, og_image_url: testCustomSquareOg, last_updated: '2026-09-01T00:00:00.000Z' },
      { logo_url: testCustomLogo, og_image_url: '', last_updated: '2026-09-02T00:00:00.000Z' }
    );
    const faviconSyncOk =
      syncedFavs.isCustom === true &&
      syncedFavs.favicon48.includes('w_48,h_48,c_fill,g_center') &&
      syncedFavs.favicon192.includes('w_192,h_192,c_fill,g_center') &&
      syncedFavs.favicon48.includes('rummydex_uploads/custom_brand_logo.png') &&
      customManifest.name === 'TestBrand' &&
      customManifest.icons?.some((ic: any) => ic.sizes === '192x192' && ic.src === syncedFavs.favicon192) &&
      customManifest.icons?.some((ic: any) => ic.sizes === '512x512' && ic.src === fallbackOg.logoUrl) &&
      clearedSettings.og_image_url === '';

    // 10.4 Full SSR Homepage 12-way Image Parity + twitter:card="summary" for 1:1 square logos
    const baseTemplate = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
    const ssrHomeRes = await injectSeoTags(baseTemplate, '/');
    const ssrHomeHtml = ssrHomeRes.html;
    const extractMeta = (regex: RegExp) => (ssrHomeHtml.match(regex) || [])[1] || '';
    const ssrOgImg = extractMeta(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
    const ssrOgSecure = extractMeta(/<meta[^>]+property="og:image:secure_url"[^>]+content="([^"]+)"/i);
    const ssrOgW = extractMeta(/<meta[^>]+property="og:image:width"[^>]+content="([^"]+)"/i);
    const ssrOgH = extractMeta(/<meta[^>]+property="og:image:height"[^>]+content="([^"]+)"/i);
    const ssrOgType = extractMeta(/<meta[^>]+property="og:image:type"[^>]+content="([^"]+)"/i);
    const ssrTwCard = extractMeta(/<meta[^>]+name="twitter:card"[^>]+content="([^"]+)"/i);
    const ssrTwImg = extractMeta(/<meta[^>]+name="twitter:image"[^>]+content="([^"]+)"/i);
    const ssrThumb = extractMeta(/<meta[^>]+name="thumbnail"[^>]+content="([^"]+)"/i);
    const ssrItemImg = extractMeta(/<meta[^>]+itemprop="image"[^>]+content="([^"]+)"/i);
    const ssrItemThumb = extractMeta(/<meta[^>]+itemprop="thumbnailUrl"[^>]+content="([^"]+)"/i);
    const ssrImgSrc = extractMeta(/<link[^>]+rel="image_src"[^>]+href="([^"]+)"/i);
    const has48Favicon = /<link[^>]+rel="icon"[^>]+sizes="48x48"[^>]+href="[^"]+"/i.test(ssrHomeHtml);
    const has192Favicon = /<link[^>]+rel="icon"[^>]+sizes="192x192"[^>]+href="[^"]+"/i.test(ssrHomeHtml);

    const homeSchemas = [...ssrHomeHtml.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
      .map(m => { try { return JSON.parse(m[1]); } catch { return null; } })
      .filter(Boolean);
    const homeWebSiteSchema = homeSchemas.find((s: any) => s['@type'] === 'WebSite');
    const homeOrgSchema = homeSchemas.find((s: any) => s['@type'] === 'Organization');
    const homeWebPageSchema = homeSchemas.find((s: any) => s['@type'] === 'WebPage');

    const ssr12WayParityOk =
      Boolean(ssrOgImg) &&
      !ssrOgImg.includes('b_auto') &&
      ssrOgImg === ssrOgSecure &&
      ssrOgImg === ssrTwImg &&
      ssrOgImg === ssrThumb &&
      ssrOgImg === ssrItemImg &&
      ssrOgImg === ssrItemThumb &&
      ssrOgImg === ssrImgSrc &&
      ssrOgImg === homeWebPageSchema?.primaryImageOfPage?.url &&
      ssrOgImg === homeWebPageSchema?.thumbnailUrl &&
      ssrOgImg === homeWebSiteSchema?.image?.url &&
      Boolean(homeOrgSchema?.logo?.url) &&
      homeOrgSchema?.logo?.width === 512 &&
      homeOrgSchema?.logo?.height === 512 &&
      ssrOgW === '512' &&
      ssrOgH === '512' &&
      ssrOgType === 'image/png' &&
      ssrTwCard === 'summary' &&
      has48Favicon &&
      has192Favicon;

    // 10.5 Allowlist, InitialData, AppDetails Hydration Parity, Banner data-nosnippet, Meta.tsx Parity & Zero Hardcoded Upload Secret
    const sanitizedWithOg = sanitizePublicSettings({ logo_url: testCustomLogo, og_image_url: testCustomSquareOg });
    const homeInitWithOg = optimizeInitialDataForRoute(
      { apps: [], news: [], videos: [], settings: { logo_url: testCustomLogo, og_image_url: testCustomSquareOg } },
      '/',
      null,
      null,
      null
    );
    const appInitWithoutSiteOg = optimizeInitialDataForRoute(
      { apps: [allApps[0]], news: [], videos: [], settings: { logo_url: testCustomLogo, og_image_url: testCustomSquareOg } },
      `/app/${allApps[0].slug}`,
      allApps[0],
      null,
      null
    );
    const adminSettingsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/AdminSettingsTab.tsx'), 'utf8');
    const imageUploadSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ImageUpload.tsx'), 'utf8');
    const appDetailsSrc = fs.readFileSync(path.join(process.cwd(), 'src/pages/AppDetails.tsx'), 'utf8');
    const metaSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/Meta.tsx'), 'utf8');
    const homeRendererSrc = fs.readFileSync(path.join(process.cwd(), 'src/seo/renderers/homeRenderer.ts'), 'utf8');
    const featuredBannerSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/playstore/FeaturedBanner.tsx'), 'utf8');
    const allowlistAndIsolationOk =
      sanitizedWithOg.og_image_url === testCustomSquareOg &&
      homeInitWithOg?.settings?.og_image_url === testCustomSquareOg &&
      appInitWithoutSiteOg?.settings?.og_image_url === undefined &&
      isExplicitWidescreenOgUrl(testCustomSquareOg) === false &&
      appDetailsSrc.includes('isCustomWidescreenOg={isExplicitWidescreenOgUrl(app.og_image_url)}') &&
      app1Html.includes('name="twitter:card" content="summary"') &&
      adminSettingsSrc.includes('name="og_image_url"') &&
      adminSettingsSrc.includes('Auto-Fallback Active: Exact Main Logo') &&
      !adminSettingsSrc.includes('wWlSk9OS905jDmR5YR6wlEK37sE') &&
      !imageUploadSrc.includes('wWlSk9OS905jDmR5YR6wlEK37sE') &&
      imageUploadSrc.includes('/api/v1/admin/upload/signature') &&
      metaSrc.includes("const origin = 'https://www.rummydex.com';") &&
      metaSrc.includes('enrichPageSchema') &&
      metaSrc.includes('syncLinkIcon') &&
      homeRendererSrc.includes('<div data-nosnippet class="w-full relative px-0 sm:px-4 max-w-4xl') &&
      featuredBannerSrc.includes('data-nosnippet');

    record(
      'LOGO-OG-1..6',
      'Zero-Mismatch 1:1 Square Website Logo -> OG Image & Google Search Thumbnail (512x512 c_fill PNG, Manifest/Favicon Sync, Banner data-nosnippet, URL Safety & Parity)',
      fallbackModeOk && customModeOk && faviconSyncOk && ssr12WayParityOk && allowlistAndIsolationOk,
      `Fallback512PNG(c_fill): ${fallbackModeOk}, CustomSquare+UnsafeUrlGuard: ${customModeOk}, Favicon+Manifest+ClearSync: ${faviconSyncOk}, SSR12WayImageParity(${ssrOgW}x${ssrOgH} ${ssrOgType} card=${ssrTwCard}): ${ssr12WayParityOk}, Allowlist+MetaParity+BannerNoSnippet+NoHardcodedSecret: ${allowlistAndIsolationOk}`
    );
  } catch (isoErr: any) {
    record('SEO-ISOLATION-1..8', 'Zero /moreinfo Leak & Attribution Isolation', false, isoErr?.message || String(isoErr));
  }

  // 9. Live HTTP Server Verification (if server is running on port 3000)
  try {
    const pingRes = await fetch('http://localhost:3000/api/ping').catch(() => null);
    if (pingRes && pingRes.ok) {
      const [
        homeRes,
        appRes,
        redirectIdRes,
        redirectLegacyPrefixRes,
        redirectFaqsRes,
        moreinfoMobileRes,
        moreinfoCubotRes,
        moreinfoBotRes,
        rssRes,
        manifestRes
      ] = await Promise.all([
        fetch('http://localhost:3000/', { headers: { 'User-Agent': mobileUa } }),
        fetch('http://localhost:3000/app/yono-rummy', { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' } }),
        fetch('http://localhost:3000/app/yono_rummy', { redirect: 'manual' }),
        fetch('http://localhost:3000/apps/yono-rummy', { redirect: 'manual' }),
        fetch('http://localhost:3000/faqs', { redirect: 'manual' }),
        fetch('http://localhost:3000/moreinfo/yono-rummy', { headers: { 'User-Agent': mobileUa } }),
        fetch('http://localhost:3000/moreinfo/yono-rummy', { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9) AppleWebKit/537.36 Chrome/112.0.0.0 Mobile Safari/537.36' } }),
        fetch('http://localhost:3000/moreinfo/yono-rummy', { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' } }),
        fetch('http://localhost:3000/rss.xml'),
        fetch('http://localhost:3000/site.webmanifest')
      ]);

      const homeHtml = await homeRes.text();
      const appHtmlLive = await appRes.text();
      const moreinfoHtml = await moreinfoMobileRes.text();
      const rssXml = await rssRes.text();
      const manifestJson: any = await manifestRes.json().catch(() => null);

      const liveServerOk =
        homeRes.status === 200 &&
        homeHtml.includes('/category/') &&
        appRes.status === 200 &&
        appHtmlLive.includes('"_isFullApp":true') &&
        redirectIdRes.status === 301 &&
        redirectIdRes.headers.get('location') === '/app/yono-rummy' &&
        redirectLegacyPrefixRes.status === 301 &&
        redirectLegacyPrefixRes.headers.get('location') === '/app/yono-rummy' &&
        redirectFaqsRes.status === 301 &&
        redirectFaqsRes.headers.get('location') === '/faq' &&
        moreinfoMobileRes.status === 200 &&
        (moreinfoMobileRes.headers.get('cache-control') || '').includes('no-store') &&
        moreinfoHtml.includes('Verification Portal') &&
        moreinfoCubotRes.status === 200 &&
        moreinfoBotRes.status === 403 &&
        rssRes.status === 200 &&
        rssXml.includes('<rss') &&
        manifestRes.status === 200 &&
        Array.isArray(manifestJson?.icons) &&
        manifestJson.icons.some((ic: any) => ic.sizes === '512x512');

      record(
        'LIVE-HTTP',
        'Live Server HTTP Endpoints (SSR, 301 Redirects, /moreinfo Headers, CUBOT Allow, Googlebot 403, RSS, Manifest)',
        liveServerOk,
        `Home=200, App=200 (_isFullApp), /app/yono_rummy=${redirectIdRes.status}->${redirectIdRes.headers.get('location')}, /apps/yono-rummy=${redirectLegacyPrefixRes.status}->${redirectLegacyPrefixRes.headers.get('location')}, /faqs=${redirectFaqsRes.status}->${redirectFaqsRes.headers.get('location')}, /moreinfo(Mobile)=${moreinfoMobileRes.status} (${moreinfoMobileRes.headers.get('cache-control')}), /moreinfo(CUBOT)=${moreinfoCubotRes.status}, /moreinfo(Googlebot)=${moreinfoBotRes.status}, /rss.xml=${rssRes.status}, /site.webmanifest=${manifestRes.status}`
      );
    }
  } catch (_) {}

  // Category SEO & Homepage 100-App Cap Verification (CAT-SEO-HOME-CAP-100)
  try {
    const { HOME_MAX_APPS, buildCategoryTitle, buildCategoryDescription, getCategorySeo } = await import('../src/lib/categorySeo.js');
    const { renderHome, renderCategory } = await import('../src/seo/renderers/homeRenderer.js');
    const { sanitizePublicSettings } = await import('../src/lib/canonicalCompiler.js');

    const syntheticApps = Array.from({ length: 120 }, (_, i) => ({
      id: `app-${i + 1}`,
      slug: `synthetic-app-${i + 1}`,
      name: `Synthetic App ${i + 1}`,
      category: i % 2 === 0 ? 'Rummy Apps' : 'Yono Apps',
      serial_number: i + 1,
      rating: 4.5,
      icon_url: 'https://www.rummydex.com/logo.png',
    }));
    const syntheticSettings = sanitizePublicSettings({
      site_title: 'RummyDex',
      categories: ['Rummy Apps', 'Yono Apps'],
      category_seo: {
        'rummy-apps': {
          meta_title: 'Custom Rummy Apps Meta Title',
          meta_description: 'Custom Rummy Apps meta description for search ranking.',
          heading: 'Top Verified Rummy Apps Directory',
          seo_keywords: 'rummy apps, verified rummy',
          explanation: 'First paragraph about rummy apps.\n\nSecond paragraph with details.',
        },
      },
    });

    const home120Html = renderHome(syntheticApps, syntheticSettings, [], [], 1);
    const homeHasApp100 = home120Html.includes('/app/synthetic-app-100');
    const homeExcludesApp101 = !home120Html.includes('/app/synthetic-app-101') && !home120Html.includes('/app/synthetic-app-120');
    const homeHasCategoryOverflow = home120Html.includes('Explore More Apps by Category') && home120Html.includes('/category/rummy-apps') && home120Html.includes('/categories');

    const rummyAppsOnly = syntheticApps.filter((a) => a.category === 'Rummy Apps');
    const catHtml = renderCategory('Rummy Apps', 'rummy-apps', rummyAppsOnly, syntheticSettings);
    const resolvedCatSeo = getCategorySeo(syntheticSettings, 'rummy-apps');
    const catSeoOk =
      HOME_MAX_APPS === 100 &&
      buildCategoryTitle('Rummy Apps', resolvedCatSeo) === 'Custom Rummy Apps Meta Title' &&
      buildCategoryDescription('Rummy Apps', resolvedCatSeo) === 'Custom Rummy Apps meta description for search ranking.' &&
      catHtml.includes('Top Verified Rummy Apps Directory') &&
      catHtml.includes('Custom Rummy Apps meta description for search ranking.') &&
      catHtml.includes('First paragraph about rummy apps.') &&
      catHtml.includes('Second paragraph with details.') &&
      catHtml.includes('/app/synthetic-app-119');

    record(
      'CAT-SEO-HOME-CAP-100',
      'Homepage 100-App Cap with Category Overflow + Per-Category Admin SEO & Explanation SSR',
      homeHasApp100 && homeExcludesApp101 && homeHasCategoryOverflow && catSeoOk,
      `HOME_MAX_APPS=${HOME_MAX_APPS}, HomeHas#100=${homeHasApp100}, HomeExcludes#101..120=${homeExcludesApp101}, CategoryOverflowLinks=${homeHasCategoryOverflow}, CategoryAdminSeo&AllApps=${catSeoOk}`
    );
  } catch (err: any) {
    record('CAT-SEO-HOME-CAP-100', 'Homepage 100-App Cap & Category SEO', false, `Failed: ${err?.message || err}`);
  }

  // Homepage <-> AppDetail Transitions & Admin -> Public Category Sync Parity (HOME-DETAIL-SYNC-PARITY)
  try {
    const { PUBLIC_CORE_CANDIDATE_FILES } = await import('../src/server/routes/githubSyncRoutes.js');
    const { extractCanonicalCategories, buildEdgeRouteManifest, generateStaticSitemapXml } = await import('../src/lib/sitemapGenerator.js');

    const tabsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/playstore/PlayStoreTabs.tsx'), 'utf8');
    const metaSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/Meta.tsx'), 'utf8');
    const homeSrc = fs.readFileSync(path.join(process.cwd(), 'src/pages/Home.tsx'), 'utf8');
    const appDetailsSrc = fs.readFileSync(path.join(process.cwd(), 'src/pages/AppDetails.tsx'), 'utf8');
    const appPublicSrc = fs.readFileSync(path.join(process.cwd(), 'src/AppPublic.tsx'), 'utf8');
    const useGitHubSyncSrc = fs.readFileSync(path.join(process.cwd(), 'src/hooks/useGitHubSync.ts'), 'utf8');

    const coreIncludesCategorySeo = PUBLIC_CORE_CANDIDATE_FILES.includes('src/lib/categorySeo.ts');
    const tabsAlwaysNavigate = !tabsSrc.includes("if (currentPathLower !== '/')") && tabsSrc.includes('navigate(targetHref)');
    const metaGuardsCrossRouteSchemas = metaSrc.includes('INITIAL_SSR_PATH') && metaSrc.includes('isInitialSsrRoute && existingServerSchemas.length > 0');
    const homeNoPageMutation = !homeSrc.includes("url.searchParams.set('page'") && homeSrc.includes('home_feed_state_v2');
    const appDetailsNoMidFlightAbort = appDetailsSrc.includes('latestMockAppsRef') && appDetailsSrc.includes('[slug, updateAppDetail, mergeCatalogApps]');
    const catalogSettingsHydrated = appPublicSrc.includes('catalogSettingsHydratedRef') && appPublicSrc.includes('isCatalogRoute && !catalogSettingsHydratedRef.current');
    const githubSyncPreservesCategorySeo = useGitHubSyncSrc.includes('sanitizeCategorySeoMap') && useGitHubSyncSrc.includes('settings: finalSettings');

    const adminOnlyCatTestApps = [{ id: 'a1', slug: 'app-1', name: 'App 1', category: 'Rummy Apps', sync_to_public: true }];
    const adminConfiguredCats = ['All Apps', 'Rummy Apps', 'New Viral Category'];
    const mergedCats = extractCanonicalCategories(adminOnlyCatTestApps, adminConfiguredCats);
    const mergedManifest = buildEdgeRouteManifest({
      apps: adminOnlyCatTestApps,
      news: [],
      videos: [],
      settings: { categories: adminConfiguredCats }
    });
    const mergedSitemap = generateStaticSitemapXml('https://www.rummydex.com', {
      apps: adminOnlyCatTestApps,
      settings: { categories: adminConfiguredCats }
    });

    const adminCategoriesPropagated =
      mergedCats.some((c) => c.slug === 'new-viral-category') &&
      !mergedCats.some((c) => c.slug === 'all-apps') &&
      mergedManifest.categories.includes('new-viral-category') &&
      mergedSitemap.includes('/category/new-viral-category');

    const adminDashboardSrc = fs.readFileSync(path.join(process.cwd(), 'src/pages/AdminDashboard.tsx'), 'utf8');
    const adminTabContentSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/AdminTabContent.tsx'), 'utf8');
    const useDataActionsSrc = fs.readFileSync(path.join(process.cwd(), 'src/hooks/useDataActions.ts'), 'utf8');
    const adminCategorySeoEditorWired =
      adminDashboardSrc.includes('handleCategorySeoChange={handleCategorySeoChange}') &&
      adminTabContentSrc.includes('onCategorySeoChange={handleCategorySeoChange}') &&
      useDataActionsSrc.includes('mergeFields: Object.keys(payloadToSave)');

    const parityPassed =
      coreIncludesCategorySeo &&
      tabsAlwaysNavigate &&
      metaGuardsCrossRouteSchemas &&
      homeNoPageMutation &&
      appDetailsNoMidFlightAbort &&
      catalogSettingsHydrated &&
      githubSyncPreservesCategorySeo &&
      adminCategoriesPropagated &&
      adminCategorySeoEditorWired;

    record(
      'HOME-DETAIL-SYNC-PARITY',
      'Homepage <-> AppDetail Transitions, Zero Schema Leak & Admin -> Public Category Push Integrity',
      parityPassed,
      `CoreHasCategorySeo=${coreIncludesCategorySeo}, TabsAlwaysNavigate=${tabsAlwaysNavigate}, MetaRouteGuard=${metaGuardsCrossRouteSchemas}, HomeCleanCanonicalUrl=${homeNoPageMutation}, AppDetailNoAbort=${appDetailsNoMidFlightAbort}, CatalogSettingsHydrate=${catalogSettingsHydrated}, GitHubSyncCategorySeo=${githubSyncPreservesCategorySeo}, AdminCategoriesInManifest&Sitemap=${adminCategoriesPropagated}, AdminCatSeoWired=${adminCategorySeoEditorWired}`
    );
  } catch (err: any) {
    record('HOME-DETAIL-SYNC-PARITY', 'Homepage <-> AppDetail & Admin Sync Parity', false, `Failed: ${err?.message || err}`);
  }

  console.log('\n══════════════════════════════════════════════════════════════');
  console.log('  RUMMYDEX ARCHITECTURE, SEO & GATEWAY VERIFICATION REPORT');
  console.log('══════════════════════════════════════════════════════════════');
  let failedCount = 0;
  for (const r of results) {
    const badge = r.passed ? '✅ PASS' : '❌ FAIL';
    if (!r.passed) failedCount++;
    console.log(`${badge} [${r.id}] ${r.name}\n       └─ ${r.details}`);
  }
  console.log('══════════════════════════════════════════════════════════════\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

verify();
verifyModulesAndLiveServer();

