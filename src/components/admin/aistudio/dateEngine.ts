import { DateDistributionMode } from './types';

// Authentic, natural Indian player display names (diverse gender, regions & styles)
const INDIAN_FIRST_NAMES = [
  'Rahul', 'Rohit', 'Amit', 'Vikas', 'Deepak', 'Sanjay', 'Pooja', 'Sunita',
  'Ankit', 'Manish', 'Kunal', 'Rohan', 'Neeraj', 'Arjun', 'Priya', 'Kavita',
  'Sameer', 'Naveen', 'Gaurav', 'Aditya', 'Ravi', 'Manoj', 'Sachin', 'Pawan',
  'Harsh', 'Vikram', 'Rajesh', 'Suresh', 'Abhishek', 'Akash', 'Suraj', 'Ajay',
  'Neha', 'Rekha', 'Anjali', 'Meena', 'Swati', 'Poonam', 'Aarti', 'Komal',
  'Imran', 'Farhan', 'Karthik', 'Lakshmi', 'Divya', 'Santosh', 'Rakesh', 'Dinesh'
];

const INDIAN_LAST_INITIALS_OR_NAMES = [
  'Sharma', 'Verma', 'Kumar', 'Singh', 'Patel', 'Yadav', 'Gupta', 'Mehta',
  'Joshi', 'Chauhan', 'Rawat', 'Pandey', 'Malhotra', 'Reddy', 'Mishra', 'Tiwari',
  'Nair', 'Patil', 'Das', 'Ansari', 'Devi', 'Kumari',
  'K', 'S', 'R', 'P', 'V', 'M', 'B', 'G', 'D', 'A', ''
];

export function generateRealisticUserName(): string {
  const first = INDIAN_FIRST_NAMES[Math.floor(Math.random() * INDIAN_FIRST_NAMES.length)];
  const last = INDIAN_LAST_INITIALS_OR_NAMES[Math.floor(Math.random() * INDIAN_LAST_INITIALS_OR_NAMES.length)];
  return last ? `${first} ${last}` : first;
}

/**
 * Creates a natural, non-sequential review ID derived from the review's OWN timestamp
 * (never a shared batch millisecond or `_0/_1/_2` sequence suffix).
 */
export function generateOrganicReviewId(isoTimestamp?: string): string {
  const parsed = isoTimestamp ? Date.parse(isoTimestamp) : NaN;
  const baseMs = Number.isFinite(parsed) && parsed > 0 ? parsed : Date.now();
  const jitterMs = Math.floor(Math.random() * 997);
  const randA = Math.random().toString(36).slice(2, 6);
  const randB = Math.random().toString(36).slice(2, 6);
  return `rev_${baseMs + jitterMs}_${randA}${randB}`;
}

export interface GeneratedDateResult {
  isoTimestamp: string;
  dateTag: string;
  formattedDisplay: string;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDayOffsetTag(dayOffset: number, targetDate: Date): string {
  if (dayOffset <= 0) return 'Today';
  if (dayOffset === 1) return 'Yesterday';
  if (dayOffset <= 6) return `${dayOffset} Days Ago`;
  return `${SHORT_MONTHS[targetDate.getMonth()]} ${targetDate.getDate()}`;
}

/**
 * Picks a realistic waking hour weighted toward real Indian mobile activity peaks
 * (late morning 10-12, lunch 12-2, evening 6-11pm, occasional early/late hours).
 */
function pickWeightedNaturalHour(minHour: number, maxHour: number): number {
  const validHours: number[] = [];
  const weights: number[] = [];

  for (let h = minHour; h <= maxHour; h++) {
    validHours.push(h);
    if (h >= 19 && h <= 22) {
      weights.push(5); // Evening prime time
    } else if ((h >= 12 && h <= 14) || h === 18 || h === 23) {
      weights.push(3); // Lunch break & early/late evening
    } else if (h >= 10 && h <= 17) {
      weights.push(2); // Daytime
    } else {
      weights.push(1); // Early morning
    }
  }

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * totalWeight;
  for (let i = 0; i < validHours.length; i++) {
    r -= weights[i];
    if (r <= 0) return validHours[i];
  }
  return validHours[validHours.length - 1] ?? minHour;
}

/**
 * Picks an organic day offset inside [0, maxOffset] without robotic modulo alternation.
 */
function pickNaturalDayOffset(mode: DateDistributionMode, indexInBatch: number, totalInBatch: number): number {
  if (mode === 'today_only' || mode === 'today_morning' || mode === 'today_evening') {
    return 0;
  }
  if (mode === 'yesterday_only') {
    return 1;
  }
  if (mode === 'today_and_yesterday' || mode === 'last_2_days') {
    if (totalInBatch === 2) {
      return indexInBatch === 0 ? (Math.random() < 0.65 ? 0 : 1) : (Math.random() < 0.65 ? 1 : 0);
    }
    return Math.random() < 0.52 ? 0 : 1;
  }
  if (mode === 'last_3_days') {
    const r = Math.random();
    return r < 0.4 ? 0 : r < 0.75 ? 1 : 2;
  }
  if (mode === 'last_5_days') {
    return Math.floor(Math.pow(Math.random(), 1.15) * 5);
  }
  if (mode === 'last_7_days') {
    return Math.floor(Math.pow(Math.random(), 1.1) * 7);
  }
  if (mode === 'last_15_days') {
    return Math.floor(Math.pow(Math.random(), 1.05) * 15);
  }
  if (mode === 'last_30_days') {
    return Math.floor(Math.random() * 30);
  }
  return 0;
}

/**
 * Generates an authentically randomized date timestamp based on the chosen mode.
 * Spreads hours/minutes organically with waking-hour weights and strictly past timestamps.
 */
export function generateRealisticTimestamp(
  mode: DateDistributionMode,
  indexInBatch: number,
  totalInBatch: number
): GeneratedDateResult {
  const now = new Date();
  let targetDate = new Date(now.getTime());

  const isMorningOnly = mode === 'today_morning';
  const isEveningOnly = mode === 'today_evening';

  const dayOffset = pickNaturalDayOffset(mode, indexInBatch, totalInBatch);
  if (dayOffset > 0) {
    targetDate.setDate(now.getDate() - dayOffset);
  }
  const dateTag = formatDayOffsetTag(dayOffset, targetDate);

  let minHour = 7;
  let maxHour = dayOffset === 0 ? Math.max(7, now.getHours()) : 23;

  if (isMorningOnly) {
    minHour = 7;
    maxHour = dayOffset === 0 ? Math.min(13, Math.max(7, now.getHours())) : 13;
  } else if (isEveningOnly) {
    minHour = dayOffset === 0 && now.getHours() < 17 ? 7 : 17;
    maxHour = dayOffset === 0 ? Math.max(minHour, now.getHours()) : 23;
  }

  if (maxHour < minHour) maxHour = minHour;

  const randomHour = pickWeightedNaturalHour(minHour, maxHour);
  const randomMinute = Math.floor(Math.random() * 60);
  const randomSecond = Math.floor(Math.random() * 60);
  const randomMs = Math.floor(Math.random() * 1000);

  targetDate.setHours(randomHour, randomMinute, randomSecond, randomMs);

  // Strictly prevent any future timestamp (pull back 12–95 minutes into the past)
  if (targetDate.getTime() > now.getTime() - 120000) {
    const pullBackMins = Math.floor(Math.random() * 83) + 12;
    targetDate = new Date(now.getTime() - pullBackMins * 60000 - Math.floor(Math.random() * 55000));
  }

  const hoursDisplay = targetDate.getHours() % 12 || 12;
  const ampm = targetDate.getHours() >= 12 ? 'PM' : 'AM';
  const minutesDisplay = String(targetDate.getMinutes()).padStart(2, '0');
  const finalTag =
    targetDate.toDateString() === now.toDateString()
      ? 'Today'
      : dateTag;
  const formattedDisplay = `${finalTag}, ${hoursDisplay}:${minutesDisplay} ${ampm}`;

  return {
    isoTimestamp: targetDate.toISOString(),
    dateTag: finalTag,
    formattedDisplay
  };
}

export function generateRealisticPastDates(
  count: number,
  mode: DateDistributionMode
): Array<{ isoString: string; dateTag: string; formattedDisplay: string }> {
  const safeCount = Math.max(1, count);
  const usedMinutes = new Set<number>();

  const list = Array.from({ length: safeCount }, (_, idx) => {
    let res = generateRealisticTimestamp(mode, idx, safeCount);
    // Avoid clustering two generated reviews inside the same 7-minute window
    for (let retry = 0; retry < 4; retry++) {
      const bucket = Math.floor(Date.parse(res.isoTimestamp) / (7 * 60000));
      if (!usedMinutes.has(bucket)) {
        usedMinutes.add(bucket);
        break;
      }
      res = generateRealisticTimestamp(mode, idx, safeCount);
    }
    return {
      isoString: res.isoTimestamp,
      dateTag: res.dateTag,
      formattedDisplay: res.formattedDisplay
    };
  });

  // Sort newest first with natural organic ordering
  return list.sort((a, b) => Date.parse(b.isoString) - Date.parse(a.isoString));
}


