import {
  BrainMemoryDirective,
  StudioConfig,
  StagedReview,
  ChatMessage,
  RatingMixMode,
  PlatformCommentStyle
} from './types';
import { generateRealisticPastDates, generateOrganicReviewId } from './dateEngine';
import { adminFetch } from '../../../services/adminAuthService';
import { sanitizeModelId } from './storage';

/**
 * Large, authentic pan-India pool of everyday mobile user display names:
 * mixes women & men, single names, first + initial, regional surnames, and casual handles.
 * Strictly excludes celebrity / cricketer / politician names.
 */
const REALISTIC_USER_NAMES = [
  'Sunita Devi', 'Ramesh', 'Pooja Verma', 'Deepak K', 'Anjali Gupta',
  'Imran Ansari', 'Kavita', 'Vikas Yadav', 'Rekha Kumari', 'Manoj S.',
  'Sneha Reddy', 'Karthik Nair', 'Meena Kumari', 'Suresh Patil', 'Neha Singh',
  'Rakesh Mahto', 'Poonam', 'Arvind Yadav', 'Lakshmi Devi', 'Prashant M',
  'Aarti Verma', 'Santosh Kumar', 'Savita D.', 'Nitin Deshmukh', 'Divya Menon',
  'Raju Mandal', 'Shabnam Bano', 'Vinod Gowda', 'Harpreet Kaur', 'Subham Das',
  'Komal Sharma', 'Dinesh Solanki', 'Bhavna Joshi', 'Farhan Khan', 'Suman Lata',
  'Jitendra K', 'Meenakshi R', 'Devendra P', 'Ashwin Rao', 'Monika B',
  'Pankaj Tiwari', 'Shalini N', 'Rameshwar', 'Gaurav Saxena', 'Ritu Choudhary',
  'Tarun Gill', 'Pradeep Kashyap', 'Mayank Agarwal', 'Soniya', 'Babloo',
  'Kiran P', 'Anil Kumar', 'Priyanka S', 'Hemant Joshi', 'Usha Devi',
  'Mohit Chauhan', 'Geeta Rani', 'Naresh Meena', 'Vandana Mishra', 'Lokesh B',
  'deepak98', 'pooja.singh', 'md_irfan', 'sk_verma', 'anita.patel',
  'rinku_07', 'kiran_m', 'sandeep94', 'rohit_k99', 'naveen_k',
  'ankit_p', 'rajesh_k', 'vishal_v', 'tushar_p', 'sumit_t',
  'komal_s', 'neha.v22', 'vicky_r', 'arjun_nair', 'sanjay.d',
  'manisha_k', 'abhi_95', 'rahul.m', 'sonu_ydv', 'babita_d',
  'akash_p', 'prakash88', 'renu.sharma', 'chandan_k', 'jyoti_p',
  'Md Tariq', 'Rina Das', 'Satyam Mishra', 'Payal Rathore', 'Brijesh Patel',
  'Madhu Kumari', 'Saurabh Pandey', 'Kalyani Rao', 'Yogesh Saini', 'Seema Gupta',
  'Omprakash', 'Nisha Thakur', 'Kamlesh Verma', 'Archana Singh', 'Ajay Rawat',
  'Alka Tiwari', 'Mahesh Babu K', 'Sweta Jha', 'Kuldeep Bisht', 'Roshni Khan',
  'Pawan S', 'Mamta Devi', 'Harish Chandra', 'Preeti Nair', 'Sudhir Kumar',
  'Chitra M', 'Bhanu Pratap', 'Sarita Yadav', 'Dilip Ghosh', 'Shilpa Kulkarni'
];

const BLOCKED_CELEBRITY_NAME_PATTERNS = [
  /aakash\s+chopra/i,
  /virat\s+kohli/i,
  /rohit\s+sharma/i,
  /ms\s*dhoni/i,
  /sachin\s+tendulkar/i,
  /shah\s*rukh/i,
  /salman\s+khan/i,
  /amir\s+khan/i,
  /amitabh/i,
  /narendra\s+modi/i,
  /rahul\s+gandhi/i,
  /hardik\s+pandya/i,
  /jasprit\s+bumrah/i
];

/**
 * Phrases that immediately reveal AI copywriting / promotional templates.
 * Any generated review matching these is automatically repaired or scrubbed.
 */
const BANNED_AI_CLICHE_PATTERNS: RegExp[] = [
  /\bdelivers\s+on\b/i,
  /\bhonestly\s+impressed\b/i,
  /\bgenuinely\s+reliable\b/i,
  /\bunnecessary\s+clutter\b/i,
  /\boverall\s+(value|experience|impression)\b/i,
  /\bstraightforward\s+(registration|setup|interface|navigation)\b/i,
  /\bpaisa\s+vasool\b/i,
  /\bafter\s+checking\s+what\s+it\s+provides\b/i,
  /\bmatches\s+what\s+is\s+described\b/i,
  /\bsolid\s+5[\s-]?star\b/i,
  /\bseamless(ly)?\b/i,
  /\bintuitive\b/i,
  /\belevates?\b/i,
  /\bhighly\s+recommend(\s+downloading)?\b/i,
  /\btop[\s-]?notch\b/i,
  /\bgame[\s-]?changer\b/i,
  /\bwell[\s-]?(organized|designed|crafted|polished)\b/i,
  /\buser[\s-]?friendly\b/i,
  /\bsmooth\s+navigation\b/i,
  /\bminor\s+(hiccups|glitches)\b/i,
  /\boccasional\s+hiccups\b/i,
  /\bworth\s+downloading\b/i,
  /\bdefinitely\s+worth\b/i,
  /\bkeep\s+it\s+up\s+developers?\b/i,
  /\bkudos\s+to\s+the\s+(team|developers?)\b/i,
  /\bfurthermore\b/i,
  /\badditionally\b/i,
  /\bmoreover\b/i,
  /\bin\s+conclusion\b/i,
  /\bstandout\s+feature\b/i,
  /\bvisually\s+appealing\b/i,
  /\baesthetics?\b/i,
  /\bfunctionality\b/i,
  /\bworks\s+just\s+as\s+expected\b/i,
  /\bcore\s+[\w\s]{2,25}\s+modes\b/i,
  /\(\s*v\d+\.\d+(\.\d+)?\s*\)/i,
  /\b\d{1,3}(\.\d+)?\s*mb\b/i
];

/**
 * Everyday real-world friction scenarios rotated across mixed/critical slots
 * so two reviews on the same app never repeat the exact same complaint.
 */
const REAL_WORLD_FRICTION_POOL = [
  'OTP SMS comes 1–2 minutes late or needs resend on first login',
  'too many offer/deposit popup banners right when opening the app',
  'disconnects or takes time to reconnect when Jio/Airtel 4G signal drops',
  'app feels slightly laggy or freezes after a recent update on mid-range Android phones',
  'customer support chat takes a long time to reply with a real person',
  'withdrawal or KYC verification took longer than expected the first time',
  'matchmaking or table waiting gets slow late at night',
  'battery heats up a bit if played continuously for 30+ minutes',
  'too many daily notification alerts unless turned off in phone settings',
  'menu layout feels a bit crowded on smaller screens',
  'sound or mute setting resets when reopening the app',
  'took a couple of tries to verify mobile number after reinstalling'
];

const REAL_WORLD_POSITIVE_POOL = [
  'simple timepass during evening or lunch break',
  'runs fine on normal budget Android phone without hanging',
  'easy for casual play with friends or family',
  'quick rounds when you only have 10 minutes free',
  'clean tables and easy to see cards clearly',
  'daily login bonus and practice tables are nice for beginners',
  'works alright on normal 4G mobile data',
  'been playing for a few weeks and mostly works fine'
];

function stripHtml(html?: string): string {
  if (!html) return '';
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export interface RichAppProfile {
  name: string;
  category: string;
  developer: string;
  version: string;
  size: string;
  downloads: string;
  packageName: string;
  whatItProvidesSummary: string;
  fullDescription: string;
  featuresList: string;
  whatsNewText: string;
  faqsText: string;
  safetyAndTrustNotes: string;
  customHighlights: string;
  relatedVideosInfo: string;
  catalogRating: number;
}

/**
 * Extracts the website profile for an app (and any related videos)
 * as background context so reviews match the real app genre and features.
 */
export function extractAdminAppProfile(app: any, videosList: any[] = []): RichAppProfile {
  const name = app.name || app.title || 'App';
  const category = app.category || 'Entertainment & Gaming';
  const developer = app.developer || app.author || app.publisher || 'Official Publisher';
  const version = app.version || 'Latest';
  const size = app.size || 'Lightweight';
  const downloads = app.downloads || '10K+';
  const packageName = app.package_name || '';

  const rawDesc = stripHtml(app.description_html || app.description || '');
  const seoDesc = stripHtml(app.seo_description || app.short_description || '');
  const fullDescription = [seoDesc, rawDesc].filter(Boolean).join(' — ').slice(0, 1400);

  let featuresList = '';
  if (app.features_html) {
    featuresList = stripHtml(app.features_html).slice(0, 700);
  } else if (Array.isArray(app.features) && app.features.length > 0) {
    featuresList = app.features.map((f: any) => stripHtml(String(f))).join('; ').slice(0, 700);
  }

  const whatsNewText = stripHtml(app.whats_new_html || app.whats_new || '').slice(0, 400);

  let faqsText = '';
  if (Array.isArray(app.faqs) && app.faqs.length > 0) {
    faqsText = app.faqs
      .slice(0, 6)
      .map((f: any) => `Q: ${stripHtml(f.question || f.q || '')} -> A: ${stripHtml(f.answer || f.a || '')}`)
      .join(' | ')
      .slice(0, 800);
  }

  const safetyParts: string[] = [];
  if (app.security_Notice || app.security_notice) {
    safetyParts.push(`Security Info: ${stripHtml(app.security_Notice || app.security_notice)}`);
  }
  if (app.idea_Notice || app.idea_notice) {
    safetyParts.push(`Helpful Tip: ${stripHtml(app.idea_Notice || app.idea_notice)}`);
  }
  if (app.warning_Notice || app.warning_notice) {
    safetyParts.push(`User Advisory: ${stripHtml(app.warning_Notice || app.warning_notice)}`);
  }
  const safetyAndTrustNotes = safetyParts.join(' | ').slice(0, 500);

  let customHighlights = '';
  if (Array.isArray(app.custom_boxes) && app.custom_boxes.length > 0) {
    customHighlights = app.custom_boxes
      .map((b: any) => `${b.title || ''}: ${stripHtml(b.content || b.text || '')}`)
      .join(' | ')
      .slice(0, 500);
  }

  const appNameLower = name.toLowerCase();
  const appSlugLower = String(app.slug || '').toLowerCase();
  const matchingVideos = (videosList || []).filter((v: any) => {
    const vTitle = String(v.title || '').toLowerCase();
    const vDesc = String(v.description || v.seo_description || '').toLowerCase();
    const vAppId = String(v.app_id || v.appId || v.related_app_id || '').toLowerCase();
    return (
      (vAppId && (vAppId === String(app.id).toLowerCase() || vAppId === appSlugLower)) ||
      (appNameLower.length > 3 && (vTitle.includes(appNameLower) || vDesc.includes(appNameLower)))
    );
  });

  const relatedVideosInfo = matchingVideos.length > 0
    ? matchingVideos
        .slice(0, 3)
        .map((v: any) => `Video "${v.title}": ${stripHtml(v.description || v.seo_description || 'Gameplay & tutorial walkthrough')}`)
        .join(' | ')
    : app.youtube_video_url || app.video_url
    ? `App has a gameplay/walkthrough video (${app.youtube_video_url || app.video_url}).`
    : '';

  const whatItProvidesSummary = [
    `${name} (${category})`,
    seoDesc ? seoDesc : '',
    featuresList ? `Features: ${featuresList}` : ''
  ]
    .filter(Boolean)
    .join(' — ');

  const parsedRating = parseFloat(String(app.rating || '4.3'));
  const catalogRating = !isNaN(parsedRating) && parsedRating >= 1.0 && parsedRating <= 5.0 ? parsedRating : 4.3;

  return {
    name,
    category,
    developer,
    version,
    size,
    downloads,
    packageName,
    whatItProvidesSummary,
    fullDescription: fullDescription || `${name} is a ${category} mobile app.`,
    featuresList: featuresList || `${category} modes and regular games`,
    whatsNewText,
    faqsText,
    safetyAndTrustNotes,
    customHighlights,
    relatedVideosInfo,
    catalogRating
  };
}

/**
 * Strips dead-giveaway AI typography (em-dashes, semicolons, surrounding quotes,
 * textbook transitions, and triple-exclamation hype) while keeping genuine human casualness.
 */
function cleanUserReviewText(text: string): string {
  if (!text) return '';
  let cleaned = text
    .replace(/^["'“”`]+|["'“”`]+$/g, '')
    // Real phone users almost never type em-dashes (—) or en-dashes (–) or semicolons (;)
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/\s*;\s*/g, '. ')
    // Remove overly formal AI transition prefixes
    .replace(/^(Overall|However|Furthermore|Additionally|In conclusion|Honestly speaking),?\s+/i, '')
    .replace(/!{2,}/g, '!')
    .replace(/,\s*,+/g, ',')
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip robotic trailing period on very short 2-5 word casual remarks (~60% of the time)
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 5 && cleaned.endsWith('.') && !cleaned.endsWith('..') && Math.random() < 0.6) {
    cleaned = cleaned.slice(0, -1).trim();
  }

  return cleaned;
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function isBlockedCelebrityName(name: string): boolean {
  const clean = (name || '').trim();
  if (!clean) return true;
  return BLOCKED_CELEBRITY_NAME_PATTERNS.some((re) => re.test(clean));
}

function tokenizeForSimilarity(text: string): Set<string> {
  const stop = new Set([
    'the', 'is', 'are', 'was', 'and', 'for', 'this', 'that', 'with', 'have', 'from',
    'app', 'game', 'hai', 'h', 'me', 'ka', 'ki', 'ke', 'ko', 'se', 'to', 'in', 'on', 'it', 'my', 'i'
  ]);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersect = 0;
  for (const w of a) {
    if (b.has(w)) intersect++;
  }
  const union = a.size + b.size - intersect;
  return union === 0 ? 0 : intersect / union;
}

/**
 * Checks whether a single generated review exhibits AI clichés, sentiment-rating mismatch,
 * or excessive overlap with existing reviews. Returns a concise failure reason or null if clean.
 */
function detectAuthenticityIssue(
  reviewText: string,
  rating: number,
  priorTokenSets: Set<string>[]
): string | null {
  const trimmed = (reviewText || '').trim();
  if (!trimmed || trimmed.length < 4) return 'Review text is empty or too short.';

  // 1. Check banned AI cliché patterns
  for (const pattern of BANNED_AI_CLICHE_PATTERNS) {
    const m = trimmed.match(pattern);
    if (m) {
      return `Contains AI cliché phrase "${m[0]}". Rewrite like an ordinary phone user.`;
    }
  }

  // 2. Sentiment-to-rating coherence guard (prevents fake upbeat text on 1-2★ or pure fluff)
  const lower = trimmed.toLowerCase();
  const hasFrictionWord =
    /(slow|late|delay|lag|hang|crash|freeze|stuck|error|issue|problem|bug|popup|pop-up|ads|disconnect|otp|support|reply|wait|kyc|withdraw|update|confusing|heat|battery|nahi|nhi|dikkat|bahut|zyada|jyada|bekar|worst|bad|fix|retry|login|loading|open nahi|khul nahi|atak|band)/i.test(
      lower
    );

  if (rating <= 2 && !hasFrictionWord) {
    return `${rating}★ review does not clearly describe a real everyday issue or frustration.`;
  }

  // 3. Check near-duplicate wording against earlier reviews in batch / existing app reviews
  const tokens = tokenizeForSimilarity(trimmed);
  if (tokens.size >= 4) {
    for (const prev of priorTokenSets) {
      if (jaccardSimilarity(tokens, prev) >= 0.6) {
        return 'Too similar in wording to another review on this app. Use a completely different angle and words.';
      }
    }
  }

  return null;
}

/**
 * Generates a natural, realistic distribution of star ratings for `count` reviews.
 * Guarantees honest good + mixed/bad balance across ALL catalog ratings (including 4.8-5.0 apps),
 * so batches never collapse into sterile all-positive praise.
 */
export function buildTargetRatingsArray(
  count: number,
  mode: RatingMixMode,
  appCatalogRating: number,
  customDirective?: string
): number[] {
  const directiveLower = (customDirective || '').toLowerCase();

  if (directiveLower.includes('only 5 star') || directiveLower.includes('all 5 star') || directiveLower.includes('100% 5 star')) {
    return Array(count).fill(5);
  }
  if (directiveLower.includes('only 4 star') || directiveLower.includes('all 4 star')) {
    return Array(count).fill(4);
  }
  if (directiveLower.includes('only 3 star') || directiveLower.includes('all 3 star')) {
    return Array(count).fill(3);
  }
  if (directiveLower.includes('only 2 star') || directiveLower.includes('all 2 star')) {
    return Array(count).fill(2);
  }
  if (directiveLower.includes('only 1 star') || directiveLower.includes('all 1 star')) {
    return Array(count).fill(1);
  }

  switch (mode) {
    case 'all_5_star':
      return Array(count).fill(5);
    case 'all_4_star':
      return Array(count).fill(4);
    case 'all_3_star':
      return Array(count).fill(3);
    case 'all_2_star':
      return Array(count).fill(2);
    case 'all_1_star':
      return Array(count).fill(1);
    case 'critical_bugs':
      return shuffleInPlace(Array.from({ length: count }, (_, i) => (i % 2 === 0 ? 2 : 1)));
    case 'organic_full_mix': {
      const pool = [5, 3, 4, 2, 5, 1, 4, 3, 2, 5];
      return shuffleInPlace(Array.from({ length: count }, (_, i) => pool[i % pool.length]));
    }
    case 'balanced_critical': {
      const pool = [5, 4, 3, 2, 4, 1, 5, 3, 4, 2];
      return shuffleInPlace(Array.from({ length: count }, (_, i) => pool[i % pool.length]));
    }
    case 'high_praise':
      return shuffleInPlace(Array.from({ length: count }, (_, i) => (i % 5 === 4 ? 3 : i % 3 === 2 ? 4 : 5)));
    case 'natural': {
      // Honest real-store mix: good 4-5★ paired with real 3★ mixed and occasional 2★/1★ issues
      const pool = [5, 3, 4, 2, 5, 4, 3, 5, 1, 4];
      return shuffleInPlace(Array.from({ length: count }, (_, i) => pool[i % pool.length]));
    }
    case 'auto_app_rating':
    default: {
      const target = Math.max(1.0, Math.min(5.0, appCatalogRating));

      if (count === 1) {
        if (target <= 3.4) return [Math.random() < 0.45 ? 2 : 3];
        if (target <= 4.1) return [Math.random() < 0.5 ? 3 : 4];
        const r = Math.random();
        return [r < 0.3 ? 3 : r < 0.65 ? 4 : 5];
      }

      if (count === 2) {
        // NEVER emit two identical glowing 5★ comments; always pair positive with grounded mixed/bad
        if (target <= 3.6) return shuffleInPlace([4, 2]);
        if (target <= 4.2) return shuffleInPlace(Math.random() < 0.4 ? [4, 2] : [5, 3]);
        return shuffleInPlace(Math.random() < 0.65 ? [5, 3] : [4, 3]);
      }

      // For 3+ reviews, ALWAYS seed realistic mixed/critical ratings even for 4.8-5.0 apps
      const ratings: number[] = [];
      const criticalRatio =
        target <= 3.7 ? 0.45 : target <= 4.2 ? 0.35 : target <= 4.6 ? 0.3 : 0.25;
      const numCriticalOrMixed = Math.max(1, Math.round(count * criticalRatio));

      for (let k = 0; k < numCriticalOrMixed && ratings.length < count; k++) {
        if (target <= 3.8) {
          ratings.push(k % 3 === 0 ? 1 : k % 2 === 0 ? 2 : 3);
        } else if (k === 0) {
          ratings.push(3);
        } else if (k === 1) {
          ratings.push(2);
        } else if (k === 2 && count >= 6) {
          ratings.push(1);
        } else {
          ratings.push(k % 2 === 0 ? 3 : 2);
        }
      }

      // Fill remaining slots smoothly around `target` with a natural mix of 4★ and 5★ (not all 5★)
      let currentSum = ratings.reduce((a, b) => a + b, 0);
      while (ratings.length < count) {
        const remaining = count - ratings.length;
        const desiredTotal = Math.min(4.5, target) * count;
        const neededAvg = (desiredTotal - currentSum) / remaining;
        let star = Math.round(neededAvg);
        if (star > 5) star = 5;
        if (star < 3) star = 3;
        // Prevent uniform [5, 5, 5, 5] filler by naturally mixing 4★ slots
        if (star === 5 && remaining > 1 && Math.random() < 0.38) {
          star = 4;
        }
        ratings.push(star);
        currentSum += star;
      }

      return shuffleInPlace(ratings);
    }
  }
}

/**
 * Generates age-realistic helpful vote counts:
 * Fresh "Today" comments usually have 0 likes (occasionally 1), while older reviews accumulate 0-3.
 */
export function generateRealisticHelpfulLikes(
  mode: string = 'subtle_1_2',
  index: number = 0,
  dateTag?: string
): number {
  if (mode === 'zero_none') return 0;

  const isBrandNew = (dateTag || '').toLowerCase() === 'today';

  if (isBrandNew) {
    // Real comments posted today rarely have multiple upvotes already
    const r = Math.random();
    if (mode === 'modest_1_4') return r < 0.55 ? 0 : r < 0.9 ? 1 : 2;
    return r < 0.72 ? 0 : 1;
  }

  switch (mode) {
    case 'natural_0_3': {
      const pool = [0, 0, 1, 2, 0, 3, 1, 0, 2];
      return pool[(index + Math.floor(Math.random() * pool.length)) % pool.length];
    }
    case 'modest_1_4': {
      const pool = [0, 1, 2, 3, 1, 4, 2, 1];
      return pool[(index + Math.floor(Math.random() * pool.length)) % pool.length];
    }
    case 'subtle_1_2':
    default: {
      const pool = [0, 0, 1, 2, 0, 1, 0, 1, 2];
      return pool[(index + Math.floor(Math.random() * pool.length)) % pool.length];
    }
  }
}

interface SlotBlueprint {
  slotNumber: number;
  rating: number;
  lengthSpec: string;
  languageSpec: string;
  angleSpec: string;
  mentionAppName: boolean;
}

/**
 * Builds an individualized per-slot human writing plan for every review in a chunk
 * so the model NEVER falls into identical sentence length, identical tone, or repetitive praise.
 */
function buildChunkSlotBlueprints(
  chunkRatings: number[],
  tone: StudioConfig['languageTone'],
  appName: string
): SlotBlueprint[] {
  const frictionPool = shuffleInPlace([...REAL_WORLD_FRICTION_POOL]);
  const positivePool = shuffleInPlace([...REAL_WORLD_POSITIVE_POOL]);

  const lengthBucketsForHigh = shuffleInPlace([
    'ULTRA-SHORT (3 to 8 words only, quick phone tap, e.g. "Good timepass game" or "Nice app chal raha h")',
    'SHORT CASUAL (9 to 16 words, 1 plain sentence)',
    'SHORT-MEDIUM (14 to 24 words, 1-2 casual sentences)',
    'MEDIUM NATURAL (20 to 34 words, 2 grounded everyday sentences)'
  ]);

  const lengthBucketsForMixed = shuffleInPlace([
    'SHORT DIRECT (9 to 17 words, 1 blunt sentence)',
    'MEDIUM BALANCED (16 to 30 words, 1-2 honest sentences)',
    'DETAILED REAL EXPERIENCE (26 to 45 words, 2-3 plain conversational sentences)'
  ]);

  const resolveLanguageForSlot = (idx: number): string => {
    switch (tone) {
      case 'hinglish_natural':
        return 'Casual everyday Indian Hinglish (typed on mobile, e.g., "par", "thoda", "bhi", "sahi hai", "nhi")';
      case 'natural_english':
        return 'Plain, unpolished everyday Indian English (simple words, no fancy adjectives)';
      case 'short_punchy':
        return idx % 3 === 1
          ? 'Very brief casual Hinglish'
          : 'Very brief simple Indian English';
      case 'all_rounder_standard':
      case 'honest_balanced':
      case 'happy_with_emojis':
      case 'super_excited_emojis':
      case 'detailed_feedback':
      case 'feature_focused':
      case 'beginner_friendly':
      case 'daily_regular_user':
      default:
        // Natural real-world Indian Play Store blend: ~65% simple Indian English, ~35% casual Hinglish
        return idx % 3 === 1
          ? 'Casual everyday Indian Hinglish (roman Hindi + simple English words as typed on a phone)'
          : 'Simple, unpolished everyday Indian English (casual grammar, zero corporate words)';
    }
  };

  return chunkRatings.map((rating, idx) => {
    const friction = frictionPool[idx % frictionPool.length];
    const positive = positivePool[idx % positivePool.length];
    // ~80% of real Play Store comments DO NOT type the full app title; they say "this app", "game", or omit it
    const mentionAppName = idx % 5 === 2;

    let lengthSpec =
      rating >= 4
        ? lengthBucketsForHigh[idx % lengthBucketsForHigh.length]
        : lengthBucketsForMixed[idx % lengthBucketsForMixed.length];

    if (tone === 'short_punchy') {
      lengthSpec = 'VERY SHORT (4 to 13 words, 1 single quick line)';
    } else if (tone === 'detailed_feedback') {
      lengthSpec = 'DETAILED EVERYDAY (24 to 46 words, 2-3 natural sentences)';
    }

    let angleSpec = '';
    if (rating === 5) {
      if (idx % 3 === 0) {
        angleSpec = `Simple genuine satisfaction (${positive}) — keep it super ordinary and brief, ZERO marketing hype.`;
      } else if (idx % 3 === 1) {
        angleSpec = `Happy regular user (${positive}) who casually adds one tiny real-life note (e.g., works fine on wifi / plays in evening with family).`;
      } else {
        angleSpec = `Satisfied user who likes it overall (${positive}) even if they mention a tiny realistic quirk (like "${friction}" happened once earlier).`;
      }
    } else if (rating === 4) {
      if (idx % 2 === 0) {
        angleSpec = `GOOD + MINOR BAD THING: Likes the app (${positive}), BUT honestly mentions one real annoyance: ${friction}.`;
      } else {
        angleSpec = `Grounded 4★ practical feedback: Mostly works well (${positive}), asks developer to improve one thing (${friction}).`;
      }
    } else if (rating === 3) {
      if (idx % 2 === 0) {
        angleSpec = `MIXED 50/50 (GOOD + BAD): Says ${positive}, HOWEVER clearly complains about: ${friction}.`;
      } else {
        angleSpec = `Average / neutral real user: App is just okay, not great — mentions a concrete everyday friction (${friction}) or asks a real question.`;
      }
    } else if (rating === 2) {
      angleSpec = `HONEST FRUSTRATED USER (BAD EXPERIENCE): Clearly reports this real problem they faced: ${friction}. Sound like a real annoyed person (non-abusive), NOT polite marketing copy.`;
    } else {
      angleSpec = `UNHAPPY 1★ ISSUE REPORT: Blunt, tired real user reporting a serious annoyance (${friction}) and saying fix it or uninstalling. Realistic everyday frustration, non-abusive.`;
    }

    return {
      slotNumber: idx + 1,
      rating,
      lengthSpec,
      languageSpec: resolveLanguageForSlot(idx),
      angleSpec,
      mentionAppName: mentionAppName && appName.length <= 24
    };
  });
}

function getPlatformPsychologyGuide(style: PlatformCommentStyle = 'smart_multi_platform'): string {
  switch (style) {
    case 'play_store_authentic':
      return `PLATFORM STYLE — REAL GOOGLE PLAY STORE COMMENTS:
- Write exactly how everyday Indian Android users type quick comments on Google Play Store.
- Real Play Store reviews have imperfect punctuation, varied lengths (some 4 words, some 2 sentences), casual spelling, and honest complaints about updates, OTP, lag, popups, or support.`;

    case 'amazon_flipkart_value':
      return `PLATFORM STYLE — BLUNT INDIAN PRACTICAL FEEDBACK:
- Direct, no-nonsense everyday tone: whether the app actually works smoothly or wastes time with popups/login issues.
- Zero brochure language.`;

    case 'youtube_video_social':
      return `PLATFORM STYLE — CASUAL YOUTUBE & SOCIAL COMMENTS:
- Short informal reactions like people commenting under a video ("bhai otp kitni der me aata hai", "update ke baad slow ho gaya", "mast timepass hai").`;

    case 'community_player_forum':
      return `PLATFORM STYLE — REGULAR PLAYER COMMUNITY:
- Regular card/casual players talking bluntly about table wait times, mobile data disconnects, playing with friends, or update bugs.`;

    case 'smart_multi_platform':
    default:
      return `PLATFORM STYLE — 360° REALISTIC EVERYDAY HUMAN MIX:
- Real comment sections are unpolished, slightly messy, and balanced between good experiences, neutral remarks, and honest complaints.
- Mix men and women, casual daily players and frustrated users reporting real issues.
- NEVER follow the exact same sentence structure across consecutive comments.`;
  }
}

function getToneInstruction(tone: StudioConfig['languageTone']): string {
  switch (tone) {
    case 'all_rounder_standard':
      return 'Write like ordinary, everyday Indian mobile users (men and women) typing on their phone. Mix simple unpolished English with natural Hinglish where specified in each slot. Zero AI polish, zero ad copy.';
    case 'happy_with_emojis':
      return 'Allow 1 casual emoji (👍, 🙂, 😊) on SOME 4★/5★ comments only; keep 1★–3★ comments completely plain and honest without fake cheerfulness.';
    case 'super_excited_emojis':
      return 'Use expressive emojis on 5★ comments only, while keeping 3★ or lower comments strictly honest and grounded.';
    case 'hinglish_natural':
      return 'Write in natural everyday Indian Hinglish typed on a phone (e.g., "Game theek h par net slow hone pe disconnect ho jata h", "OTP late aaya first time, baki sahi chal rha"). Never repeat phrases.';
    case 'natural_english':
      return 'Write in plain, unpolished everyday Indian English as typed quickly on a phone. Short, direct, zero fancy words.';
    case 'short_punchy':
      return 'Keep every comment brief and realistic (4 to 14 words, 1 quick line) like fast Play Store ratings.';
    case 'detailed_feedback':
      return 'Write grounded 2-3 sentence comments (22 to 46 words) sharing a concrete everyday experience or real problem faced while using the app.';
    case 'honest_balanced':
      return 'Write candid, balanced comments where positive ratings still feel grounded or note a tiny quirk, and 1★–3★ ratings explain real everyday frustrations.';
    case 'feature_focused':
      return 'Reference everyday usage of modes, login, tables, or menus in plain casual user words — never copy brochure sentences.';
    case 'beginner_friendly':
      return 'Write as people who installed recently — some liked how easy it was, others struggled with OTP/login or menus.';
    case 'daily_regular_user':
      return 'Write as regular users who open the app most days — noticing both what works well and what got annoying after recent updates.';
    default:
      return 'Write like a genuine, unpolished everyday mobile user.';
  }
}

/**
 * Determines whether a chat message is an explicit automation start trigger.
 */
export function isAutomationStartCommand(text: string): boolean {
  const lower = (text || '').toLowerCase().trim().replace(/[.!?]+$/, '');
  return (
    lower === 'start' ||
    lower === 'start now' ||
    lower === 'start generating' ||
    lower === 'start generation' ||
    lower === 'generate' ||
    lower === 'generate now' ||
    lower === 'run' ||
    lower === 'run now' ||
    lower === 'go' ||
    lower.startsWith('start generating') ||
    lower.startsWith('generate reviews now') ||
    lower.includes('start generating reviews now')
  );
}

/**
 * Determines whether a chat message is conversational (greeting, question, troubleshooting,
 * or status check) so it NEVER accidentally overwrites `config.activeSessionDirective`.
 */
export function isConversationalNonDirective(text: string): boolean {
  const clean = (text || '').trim();
  const lower = clean.toLowerCase().replace(/[.!?]+$/, '');
  if (!lower) return true;
  if (isAutomationStartCommand(clean)) return true;
  if (
    lower === 'stop' ||
    lower === 'cancel' ||
    lower.includes('stop generating') ||
    lower.includes('stop the working') ||
    lower.includes('stop ai')
  ) {
    return true;
  }

  const greetingsAndQuestions = new Set([
    'hi',
    'hello',
    'hey',
    'hii',
    'namaste',
    'ok',
    'okay',
    'thanks',
    'thank you',
    'yes',
    'no',
    'test',
    'ping',
    'are you there',
    'are you working',
    'why don\'t you reply me',
    'why dont you reply me',
    'why are you not replying',
    'so how can you help me',
    'how can you help me',
    'what can you do',
    'who are you',
    'status',
    'help'
  ]);

  if (greetingsAndQuestions.has(lower)) return true;

  if (
    clean.endsWith('?') &&
    (lower.startsWith('why ') ||
      lower.startsWith('what ') ||
      lower.startsWith('how ') ||
      lower.startsWith('are you ') ||
      lower.startsWith('can you ') ||
      lower.startsWith('do you ') ||
      lower.startsWith('is it '))
  ) {
    return true;
  }

  if (
    clean.length < 55 &&
    (lower.startsWith('why ') ||
      lower.startsWith('how can you') ||
      lower.startsWith('what can you') ||
      lower.startsWith('are you ') ||
      lower.startsWith('can you hear') ||
      lower.startsWith('do you work'))
  ) {
    return true;
  }

  return false;
}

/**
 * Detects explicit configuration commands from chat without accidentally
 * hijacking settings when normal words appear in conversation.
 */
export function detectConfigUpdatesFromChat(text: string): Partial<StudioConfig> {
  const lower = text.toLowerCase().trim();
  const updates: Partial<StudioConfig> = {};

  const countMatch = lower.match(/(?:generate|make|create|set|write|give)\s+(\d{1,3})\s+(?:reviews?|comments?)/i) ||
                     lower.match(/\b(\d{1,3})\s+(?:reviews?|comments?)\s+(?:per|for each|each)\s+app/i);
  if (countMatch) {
    const num = parseInt(countMatch[1], 10);
    if (num >= 1 && num <= 500) {
      updates.reviewsPerApp = num;
    }
  }

  if (lower.includes('amazon') || lower.includes('flipkart')) {
    updates.platformStyle = 'amazon_flipkart_value';
  } else if (lower.includes('play store style') || lower.includes('playstore style')) {
    updates.platformStyle = 'play_store_authentic';
  } else if (lower.includes('youtube style') || lower.includes('video style') || lower.includes('video comment')) {
    updates.platformStyle = 'youtube_video_social';
  } else if (lower.includes('forum style') || lower.includes('community style')) {
    updates.platformStyle = 'community_player_forum';
  } else if (lower.includes('multi platform') || lower.includes('all platform')) {
    updates.platformStyle = 'smart_multi_platform';
  }

  if (lower.includes('match catalog') || lower.includes('auto rating') || lower.includes('match app rating')) {
    updates.ratingMix = 'auto_app_rating';
  } else if (lower.includes('all 5 star') || lower.includes('only 5 star') || lower.includes('100% 5 star')) {
    updates.ratingMix = 'all_5_star';
  } else if (lower.includes('all 4 star') || lower.includes('only 4 star')) {
    updates.ratingMix = 'all_4_star';
  } else if (lower.includes('all 3 star') || lower.includes('only 3 star')) {
    updates.ratingMix = 'all_3_star';
  } else if (lower.includes('all 2 star') || lower.includes('only 2 star')) {
    updates.ratingMix = 'all_2_star';
  } else if (lower.includes('all 1 star') || lower.includes('only 1 star')) {
    updates.ratingMix = 'all_1_star';
  } else if (
    lower.includes('1 to 5 star') ||
    lower.includes('1-5 star') ||
    lower.includes('organic mix') ||
    lower.includes('real problems') ||
    lower.includes('real issues') ||
    lower.includes('include issues') ||
    lower.includes('mix problems') ||
    lower.includes('mixed reviews')
  ) {
    updates.ratingMix = 'organic_full_mix';
  } else if (lower.includes('balanced critical') || lower.includes('genuine mix')) {
    updates.ratingMix = 'balanced_critical';
  }

  if (lower.includes('no likes') || lower.includes('zero likes') || lower.includes('0 likes')) {
    updates.likesMode = 'zero_none';
  } else if (lower.includes('subtle likes') || lower.includes('1-2 likes')) {
    updates.likesMode = 'subtle_1_2';
  }

  if (lower.includes('hinglish')) {
    updates.languageTone = 'hinglish_natural';
  } else if (lower.includes('super excited')) {
    updates.languageTone = 'super_excited_emojis';
  } else if (lower.includes('with emoji') || lower.includes('use emoji')) {
    updates.languageTone = 'happy_with_emojis';
  } else if (lower.includes('honest') || lower.includes('balanced')) {
    updates.languageTone = 'honest_balanced';
  }

  if (lower.includes('today only') || lower.includes('100% today')) {
    updates.dateMode = 'today_only';
  } else if (lower.includes('yesterday only')) {
    updates.dateMode = 'yesterday_only';
  } else if (lower.includes('last 7 days') || lower.includes('past week')) {
    updates.dateMode = 'last_7_days';
  } else if (lower.includes('last 30 days') || lower.includes('past month')) {
    updates.dateMode = 'last_30_days';
  }

  return updates;
}

/**
 * Builds a strictly valid, alternating user/model `contents` array for Gemini API.
 */
function buildValidGeminiContents(chatHistory: ChatMessage[], currentUserMessage: string): any[] {
  const cleanMessages = (chatHistory || []).filter(m => {
    if (!m || !m.text || !m.text.trim()) return false;
    if (m.id === 'welcome') return false;
    const t = m.text.trim();
    if (
      t.startsWith('⏳ [') ||
      t.startsWith('✅ [') ||
      t.startsWith('⚠️') ||
      t.startsWith('⏹ ')
    ) {
      return false;
    }
    return true;
  });

  const lastMsg = cleanMessages[cleanMessages.length - 1];
  const historyWithoutCurrent =
    lastMsg && lastMsg.sender === 'user' && lastMsg.text.trim() === currentUserMessage.trim()
      ? cleanMessages.slice(0, -1)
      : cleanMessages;

  const recentSlice = historyWithoutCurrent.slice(-12);

  const turns: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

  for (const msg of recentSlice) {
    const role: 'user' | 'model' = msg.sender === 'user' ? 'user' : 'model';
    const text = msg.text.trim();
    if (!text) continue;

    if (turns.length === 0 && role === 'model') {
      continue;
    }

    const prevTurn = turns[turns.length - 1];
    if (prevTurn && prevTurn.role === role) {
      prevTurn.parts[0].text += `\n\n${text}`;
    } else {
      turns.push({ role, parts: [{ text }] });
    }
  }

  const lastTurn = turns[turns.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.parts[0].text += `\n\n${currentUserMessage.trim()}`;
  } else {
    turns.push({
      role: 'user',
      parts: [{ text: currentUserMessage.trim() }]
    });
  }

  return turns;
}

/**
 * Summarizes the recent conversation between Admin and AI so review generation
 * retains concrete style/content instructions discussed in chat.
 */
export function buildConversationMemorySummary(chatHistory: ChatMessage[], activeDirective?: string): string {
  const relevantTurns = (chatHistory || [])
    .filter(m => {
      if (!m || !m.text || m.id === 'welcome') return false;
      const t = m.text.trim();
      if (t.startsWith('⏳ [') || t.startsWith('✅ [') || t.startsWith('⚠️') || t.startsWith('⏹ ')) return false;
      if (isAutomationStartCommand(t)) return false;
      return true;
    })
    .slice(-8);

  const lines: string[] = [];
  if (activeDirective && activeDirective.trim() && !isConversationalNonDirective(activeDirective)) {
    lines.push(`Primary Active Focus: "${activeDirective.trim()}"`);
  }

  if (relevantTurns.length > 0) {
    lines.push('Recent Admin-AI Conversation Context:');
    for (const m of relevantTurns) {
      const speaker = m.sender === 'user' ? 'ADMIN' : 'ASSISTANT';
      lines.push(`- ${speaker}: ${m.text.trim().slice(0, 320)}`);
    }
  }

  return lines.join('\n');
}

export interface ChatResponseResult {
  replyText: string;
  modelUsed: string;
  latencyMs?: number;
}

/**
 * Sends a conversational strategy message to Gemini strictly via the server-side
 * `/api/v1/admin/community/aistudio-gemini` route.
 */
export async function sendChatMessageToGemini(
  userMessage: string,
  chatHistory: ChatMessage[],
  directives: BrainMemoryDirective[],
  config: StudioConfig,
  contextData?: {
    selectedApps?: any[];
    videosList?: any[];
  }
): Promise<ChatResponseResult> {
  const rawKey = (config.apiKey || '').trim();
  const apiKey = rawKey.startsWith('AQ.') ? '' : rawKey;
  const activeRules = directives
    .filter(d => d.active)
    .map((d, i) => `${i + 1}. [${d.category.toUpperCase()}] ${d.rule}`)
    .join('\n');

  const selectedApps = contextData?.selectedApps || [];
  const videosList = contextData?.videosList || [];

  const selectedAppsBrief = selectedApps.length > 0
    ? selectedApps
        .slice(0, 10)
        .map(a => {
          const prof = extractAdminAppProfile(a, videosList);
          return `• ${prof.name} (${prof.category}, ${prof.catalogRating}★)`;
        })
        .join('\n')
    : 'No specific apps selected yet.';

  const modelToUse = sanitizeModelId(config.model);

  const systemInstruction = `You are the AI Review Studio assistant for RummyDex Admin.
Give calm, clear, consistent, practical answers — never hype, never robotic filler, never generic promises.

CORE PRINCIPLES:
1. Remember the conversation context accurately and answer the Admin's exact question directly.
2. Authentic human reviews are NEVER 100% glowing praise. Real Indian mobile users (men and women) leave a genuine balanced mix: ultra-short casual satisfied notes, grounded good+bad 3★/4★ feedback, AND real 1★/2★ everyday issues (OTP/SMS delay, Jio/Airtel 4G disconnect, too many startup popups, slow support reply, update lag, KYC/withdrawal wait).
3. When the Admin asks for sample comments in chat, write 3 genuinely unpolished, realistic everyday human comments (e.g. one 5★ ultra-short, one 3★/4★ good+bad Hinglish or simple English, one 2★ honest complaint — NO em-dashes "—", NO semicolons ";", NO full app name repetition, NO AI clichés like "delivers on", "seamless", "intuitive", "paisa vasool", "genuinely reliable", "worth downloading", "minor hiccups", or "overall experience").
4. Keep replies concise (3-6 lines unless the Admin asks for examples) and directly actionable.

CURRENT STUDIO SETTINGS:
- Model: ${modelToUse}
- Platform Style: ${config.platformStyle || 'smart_multi_platform'}
- Reviews Per App: ${config.reviewsPerApp}
- Star Rating Mix: ${config.ratingMix}
- Tone: ${config.languageTone}
- Date Mode: ${config.dateMode}
- Active Instruction: "${config.activeSessionDirective || config.customTopic}"

ACTIVE DIRECTIVES:
${activeRules || 'Write natural, unpolished everyday human reviews with a realistic mix of good experiences and real user issues.'}

SELECTED TARGET APPS (${selectedApps.length}):
${selectedAppsBrief}`;

  const contents = buildValidGeminiContents(chatHistory, userMessage);

  const srvController = new AbortController();
  const srvTimer = setTimeout(() => srvController.abort(), 35000);
  try {
    const srvRes = await adminFetch('/api/v1/admin/community/aistudio-gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'chat',
        apiKey,
        model: modelToUse,
        systemInstruction,
        contents,
        temperature: 0.75
      }),
      signal: srvController.signal
    });
    clearTimeout(srvTimer);

    const srvData = await srvRes.json().catch(() => ({}));
    if (srvRes.ok && srvData.success && srvData.text) {
      return {
        replyText: srvData.text,
        modelUsed: srvData.modelUsed || modelToUse,
        latencyMs: srvData.latencyMs
      };
    }

    throw new Error(
      srvData.error ||
        `Gemini API request failed (HTTP ${srvRes.status}). Please verify your API key and selected model.`
    );
  } catch (err: any) {
    clearTimeout(srvTimer);
    if (err?.name === 'AbortError') {
      throw new Error('AI request timed out. Please try again or switch to gemini-3.1-flash-lite.');
    }
    throw new Error(err?.message || 'Unable to reach Gemini API. Please check your API key in the Key modal.');
  }
}

/**
 * Resiliently extracts a review array from Gemini's JSON response
 * (supports raw `[...]`, wrapped `{ reviews: [...] }` / `{ comments: [...] }`, and markdown fences).
 */
function parseReviewsJsonArray(rawJsonText: string): any[] {
  const cleaned = rawJsonText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const tryExtractArray = (obj: any): any[] => {
    if (Array.isArray(obj)) return obj;
    if (obj && typeof obj === 'object') {
      for (const key of ['reviews', 'comments', 'items', 'data', 'results']) {
        if (Array.isArray(obj[key])) return obj[key];
      }
    }
    return [];
  };

  try {
    const direct = JSON.parse(cleaned);
    const extracted = tryExtractArray(direct);
    if (extracted.length > 0) return extracted;
  } catch (_) {}

  const bracketMatch = cleaned.match(/\[[\s\S]*\]/);
  if (bracketMatch) {
    try {
      const arr = JSON.parse(bracketMatch[0]);
      if (Array.isArray(arr) && arr.length > 0) return arr;
    } catch (_) {}
  }

  return [];
}

/**
 * Executes a single structured review generation request to the server-side Gemini endpoint.
 */
async function callGeminiReviewChunk(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  prompt: string;
  temperature?: number;
}): Promise<{ items: any[]; modelUsed: string; error?: string; fatalAuth?: boolean }> {
  const srvController = new AbortController();
  const srvTimer = setTimeout(() => srvController.abort(), 45000);
  try {
    const srvRes = await adminFetch('/api/v1/admin/community/aistudio-gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'generate',
        apiKey: params.apiKey,
        model: params.model,
        systemInstruction: params.systemInstruction,
        contents: [{ role: 'user', parts: [{ text: params.prompt }] }],
        temperature: params.temperature ?? 0.88,
        responseMimeType: 'application/json',
        useReviewSchema: true
      }),
      signal: srvController.signal
    });
    clearTimeout(srvTimer);

    const srvData = await srvRes.json().catch(() => ({}));
    if (!srvRes.ok || !srvData.success || !srvData.text) {
      const errMsg =
        srvData.error ||
        `Gemini API failed (HTTP ${srvRes.status}). Check your API key and model in AI Studio Key settings.`;
      const errLower = errMsg.toLowerCase();
      const fatalAuth =
        srvRes.status === 400 ||
        srvRes.status === 401 ||
        srvRes.status === 403 ||
        errLower.includes('api key') ||
        errLower.includes('invalid or unauthorized');
      return { items: [], modelUsed: params.model, error: errMsg, fatalAuth };
    }

    const extracted = parseReviewsJsonArray(srvData.text);
    const modelUsed = srvData.modelUsed ? sanitizeModelId(srvData.modelUsed) : params.model;
    if (extracted.length === 0) {
      return { items: [], modelUsed, error: 'Gemini returned an unreadable review format.' };
    }

    return { items: extracted, modelUsed };
  } catch (err: any) {
    clearTimeout(srvTimer);
    return {
      items: [],
      modelUsed: params.model,
      error:
        err?.name === 'AbortError'
          ? 'Review generation timed out. Try switching to gemini-3.1-flash-lite or reducing Reviews Per App.'
          : err?.message || 'Network error calling Gemini API.'
    };
  }
}

/**
 * Generates genuine, 360-degree anti-AI human reviews for an app strictly via the server-side
 * Gemini API proxy with enforced JSON schema, per-slot micro-persona blueprints, balanced good+bad
 * sentiment, deduplication against existing reviews, and an automatic post-generation quality gate.
 */
export async function generateReviewsForAppWithGemini(
  app: any,
  count: number,
  directives: BrainMemoryDirective[],
  config: StudioConfig,
  customInstruction?: string,
  chatHistory: ChatMessage[] = [],
  videosList: any[] = [],
  onProgressChunk?: (
    chunkReviews: StagedReview[],
    chunkIndex: number,
    totalChunks: number,
    modelUsed?: string
  ) => void,
  existingAppReviews: Array<{ userName?: string; reviewText?: string }> = []
): Promise<StagedReview[]> {
  const safeCount = Math.max(1, Math.min(200, Number(count) || 2));
  const dates = generateRealisticPastDates(safeCount, config.dateMode);
  const rawKey = (config.apiKey || '').trim();
  const apiKey = rawKey.startsWith('AQ.') ? '' : rawKey;
  const profile = extractAdminAppProfile(app, videosList);
  const targetRatings = buildTargetRatingsArray(safeCount, config.ratingMix, profile.catalogRating, customInstruction);
  const conversationMemory = buildConversationMemorySummary(chatHistory, customInstruction || config.activeSessionDirective);

  const shuffledGlobalNames = shuffleInPlace([...REALISTIC_USER_NAMES]);
  const usedNameSet = new Set<string>(
    existingAppReviews
      .map((r) => String(r?.userName || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const priorTokenSets: Set<string>[] = existingAppReviews
    .slice(0, 30)
    .map((r) => tokenizeForSimilarity(String(r?.reviewText || '')))
    .filter((s) => s.size >= 4);

  const pickFreshFallbackName = (): string => {
    for (const candidate of shuffledGlobalNames) {
      const key = candidate.toLowerCase();
      if (!usedNameSet.has(key)) {
        usedNameSet.add(key);
        return candidate;
      }
    }
    const base = shuffledGlobalNames[Math.floor(Math.random() * shuffledGlobalNames.length)] || 'Ravi K';
    return `${base} ${Math.floor(Math.random() * 89) + 10}`;
  };

  const activeRules = directives
    .filter(d => d.active)
    .map(d => `- ${d.rule}`)
    .join('\n');

  const platformGuide = getPlatformPsychologyGuide(config.platformStyle || 'smart_multi_platform');
  const toneGuide = getToneInstruction(config.languageTone);

  const systemInstruction = `You write genuine, unpolished everyday mobile app reviews that read 100% like real Indian Android users (men and women across India) typing quickly on their phones.

ZERO-CLUE ANTI-AI RULES (MANDATORY):
1. NEVER sound like AI copywriting, marketing copy, or a polished blog review.
2. NEVER use em-dashes ("—"), en-dashes ("–"), semicolons (";"), or formal transitions ("Overall,", "However,", "Furthermore,", "Additionally,", "In conclusion,").
3. STRICTLY FORBIDDEN AI PHRASES (never use ANY of these):
   "delivers on", "honestly impressed", "genuinely reliable", "unnecessary clutter", "overall value", "overall experience", "straightforward", "paisa vasool", "after checking what it provides", "matches what is described", "solid 5-star", "seamless", "intuitive", "elevates", "highly recommend", "top-notch", "game-changer", "well-organized", "well-designed", "user-friendly", "smooth navigation", "minor hiccups", "minor glitches", "worth downloading", "definitely worth", "keep it up developers", "works just as expected", "aesthetics", "functionality".
4. NEVER recite version numbers (e.g. "v1.0.6"), file size in MB, or developer/publisher names.
5. MOST REAL USERS DO NOT TYPE THE APP'S FULL NAME: follow each slot's "Mention App Name" rule strictly — when NO, refer to it casually as "this app", "game", "ye app", or omit the name completely.
6. REAL PEOPLE TALK ABOUT BOTH GOOD AND BAD THINGS:
   - Strictly obey each slot's assigned star rating, length, language, and specific angle/issue.
   - 1★ and 2★ slots MUST sound genuinely frustrated about a concrete everyday issue (non-abusive).
   - 3★ and 4★ slots MUST feel balanced/grounded — talking about what works AND a real everyday annoyance where specified.
   - 5★ slots MUST feel ordinary and understated (often short 4–10 words), NEVER salesy hype.
7. REALISTIC VARIED DISPLAY NAMES: Mix single names ("Ramesh", "Soniya", "Kavita"), first+initial ("Deepak K", "Neha S"), everyday full names ("Sunita Devi", "Imran Ansari", "Karthik Nair"), and casual lowercase handles ("pooja.singh", "rinku_07", "sk_verma"). NEVER use celebrity, cricketer, or politician names.`;

  const modelToUse = sanitizeModelId(config.model);

  const CHUNK_SIZE = 8;
  const totalChunks = Math.ceil(safeCount / CHUNK_SIZE);
  const allGenerated: StagedReview[] = [];

  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
    const sliceStart = chunkIdx * CHUNK_SIZE;
    const chunkCount = Math.min(CHUNK_SIZE, safeCount - sliceStart);
    const chunkRatings = targetRatings.slice(sliceStart, sliceStart + chunkCount);
    const slotBlueprints = buildChunkSlotBlueprints(chunkRatings, config.languageTone, profile.name);

    const previouslyUsedNames = Array.from(usedNameSet).slice(-35).join(', ');
    const recentOpeningPhrases = [
      ...existingAppReviews.slice(0, 6).map((r) => String(r.reviewText || '')),
      ...allGenerated.slice(-8).map((r) => r.reviewText)
    ]
      .filter(Boolean)
      .map((txt) => txt.split(/\s+/).slice(0, 4).join(' '))
      .slice(-10)
      .join(' | ');

    const slotsSpecText = slotBlueprints
      .map(
        (s) =>
          `Slot ${s.slotNumber}: rating=${s.rating}★ | Length: ${s.lengthSpec} | Language: ${s.languageSpec} | Mention App Name: ${
            s.mentionAppName ? `YES (casual lowercase/normal spelling of "${profile.name}")` : 'NO (do NOT write the app title)'
          } | Angle: ${s.angleSpec}`
      )
      .join('\n');

    const chunkPrompt = `Write exactly ${chunkCount} genuine, unpolished human user reviews for "${profile.name}" (Batch ${chunkIdx + 1} of ${totalChunks}).

=== BACKGROUND APP CONTEXT (For genre accuracy only — NEVER copy phrases from here) ===
- App Name: ${profile.name}
- Genre: ${profile.category}
- What it is: ${profile.fullDescription.slice(0, 480)}
- Modes / Features: ${profile.featuresList.slice(0, 260)}
${profile.whatsNewText ? `- Recent Update Context: ${profile.whatsNewText.slice(0, 160)}` : ''}

=== ADMIN INSTRUCTIONS ===
${conversationMemory || `Focus: ${config.customTopic || 'Balanced real-world comments mixing casual good feedback with honest everyday problems'}`}

=== STYLE & VOICE ===
${platformGuide}

VOICE:
${toneGuide}

PERSISTENT DIRECTIVES:
${activeRules}
${previouslyUsedNames ? `\nDO NOT reuse any of these names: ${previouslyUsedNames}` : ''}
${recentOpeningPhrases ? `\nDO NOT repeat opening phrases similar to: ${recentOpeningPhrases}` : ''}

=== STRICT PER-SLOT BLUEPRINT (Follow EVERY slot's exact rating, length, language, and angle) ===
${slotsSpecText}

Return ONLY a valid JSON array of exactly ${chunkCount} objects in exact slot order with keys: "userName" (string), "rating" (integer 1-5), "reviewText" (string).`;

    let parsed: any[] = [];
    let lastChunkError = '';
    let chunkModelUsed = modelToUse;

    // Up to 2 attempts per chunk on transient network/parse error
    for (let attempt = 1; attempt <= 2; attempt++) {
      const callRes = await callGeminiReviewChunk({
        apiKey,
        model: modelToUse,
        systemInstruction,
        prompt: chunkPrompt,
        temperature: 0.88
      });

      if (callRes.items.length > 0) {
        parsed = callRes.items;
        chunkModelUsed = callRes.modelUsed;
        break;
      }

      lastChunkError = callRes.error || 'Gemini returned empty output.';
      if (callRes.fatalAuth) break;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 450));
      }
    }

    if (parsed.length === 0) {
      throw new Error(
        lastChunkError ||
          `Could not generate reviews for "${profile.name}". Please verify your Gemini API key and model (${modelToUse}).`
      );
    }

    // Build initial cleaned items + run deterministic 360° authenticity audit
    const draftItems = parsed.slice(0, chunkCount).map((item: any, localIdx: number) => {
      const blueprint = slotBlueprints[localIdx];
      const targetStar = blueprint?.rating ?? chunkRatings[localIdx] ?? 4;
      const aiStar = Number(item.rating ?? item.stars ?? item.score);
      const finalRating =
        config.ratingMix === 'auto_app_rating' ||
        config.ratingMix === 'natural' ||
        config.ratingMix.startsWith('all_')
          ? targetStar
          : !isNaN(aiStar) && aiStar >= 1 && aiStar <= 5
          ? Math.round(aiStar)
          : targetStar;

      const rawName = String(item.userName || item.user_name || item.name || item.author || '').trim();
      const rawText = String(item.reviewText || item.review_text || item.comment || item.review || item.text || '').trim();

      return {
        localIdx,
        blueprint,
        userName: rawName,
        rating: finalRating,
        reviewText: cleanUserReviewText(rawText)
      };
    });

    // Identify any slots that tripped AI cliché, sentiment-mismatch, or duplicate guards
    const batchTokenSets: Set<string>[] = [...priorTokenSets];
    const flaggedSlots: Array<{ localIdx: number; reason: string; original: typeof draftItems[number] }> = [];

    for (const draft of draftItems) {
      const issue = detectAuthenticityIssue(draft.reviewText, draft.rating, batchTokenSets);
      if (issue) {
        flaggedSlots.push({ localIdx: draft.localIdx, reason: issue, original: draft });
      } else {
        const toks = tokenizeForSimilarity(draft.reviewText);
        if (toks.size >= 4) batchTokenSets.push(toks);
      }
    }

    // Targeted single-pass auto-repair ONLY for flagged slots (keeps latency fast and output 100% clean)
    if (flaggedSlots.length > 0 && flaggedSlots.length <= chunkCount) {
      const repairPrompt = `Rewrite ONLY these ${flaggedSlots.length} mobile app review(s) for "${profile.name}" (${profile.category}) so they sound 100% like unpolished everyday Indian phone users — ZERO AI clichés, ZERO em-dashes, ZERO marketing polish.

${flaggedSlots
  .map((f, rIdx) => {
    const bp = f.original.blueprint;
    return `Rewrite #${rIdx + 1}:
- Exact rating: ${f.original.rating}★
- Why previous draft was rejected: ${f.reason}
- Required Length: ${bp?.lengthSpec || 'Short 10-22 words'}
- Required Language: ${bp?.languageSpec || 'Simple everyday Indian English or casual Hinglish'}
- Required Angle: ${bp?.angleSpec || 'Honest everyday experience matching the star rating'}
- Mention App Name: ${bp?.mentionAppName ? 'Optional casual mention' : 'NO — do not type the app title'}`;
  })
  .join('\n\n')}

Return ONLY a valid JSON array of exactly ${flaggedSlots.length} objects in order with keys: "userName", "rating", "reviewText".`;

      const repairRes = await callGeminiReviewChunk({
        apiKey,
        model: chunkModelUsed,
        systemInstruction,
        prompt: repairPrompt,
        temperature: 0.9
      });

      if (repairRes.items.length > 0) {
        flaggedSlots.forEach((flag, rIdx) => {
          const replacement = repairRes.items[rIdx];
          if (!replacement) return;
          const newText = cleanUserReviewText(
            String(
              replacement.reviewText ||
                replacement.review_text ||
                replacement.comment ||
                replacement.text ||
                ''
            ).trim()
          );
          if (newText.length >= 4) {
            draftItems[flag.localIdx].reviewText = newText;
            const newName = String(replacement.userName || replacement.name || '').trim();
            if (newName && !isBlockedCelebrityName(newName)) {
              draftItems[flag.localIdx].userName = newName;
            }
          }
        });
      }
    }

    // Final assembly with unique non-celebrity display names, organic timestamps, non-sequential IDs, and age-aware likes
    const chunkResult: StagedReview[] = draftItems
      .map((draft) => {
        const globalIdx = sliceStart + draft.localIdx;
        const d = dates[globalIdx] || dates[0];

        let finalUserName = draft.userName;
        const lowerName = finalUserName.toLowerCase();
        if (
          !finalUserName ||
          finalUserName.length < 2 ||
          isBlockedCelebrityName(finalUserName) ||
          usedNameSet.has(lowerName)
        ) {
          finalUserName = pickFreshFallbackName();
        } else {
          usedNameSet.add(lowerName);
        }

        const toks = tokenizeForSimilarity(draft.reviewText);
        if (toks.size >= 4) priorTokenSets.push(toks);

        return {
          id: generateOrganicReviewId(d.isoString),
          appId: String(app.id || app.slug || ''),
          appName: profile.name,
          appSlug: app.slug || '',
          appIcon: app.icon_url || app.icon || app.logo || app.image || '',
          appCategory: profile.category,
          userName: finalUserName,
          rating: draft.rating,
          reviewText: draft.reviewText,
          dateTag: d.dateTag,
          timestamp: d.isoString,
          status: 'staged' as const,
          helpful_count: generateRealisticHelpfulLikes(config.likesMode, globalIdx, d.dateTag)
        };
      })
      .filter((r) => r.reviewText.length > 0);

    if (chunkResult.length === 0) {
      throw new Error(`Gemini returned empty review text for "${profile.name}". Please try again.`);
    }

    allGenerated.push(...chunkResult);
    if (onProgressChunk) {
      try {
        onProgressChunk(chunkResult, chunkIdx + 1, totalChunks, chunkModelUsed);
      } catch (_) {}
    }
  }

  return allGenerated;
}
