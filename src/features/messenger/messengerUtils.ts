/**
 * Pure, unit-tested business logic for BIS Education Messenger.
 * Covers permission checks, presence formatting, lesson-start notifications,
 * message edit reconciliation, link extraction, and real audio waveform scaling.
 */

export interface MessengerMessageLike {
  id?: string;
  sender?: string;
  senderId?: string;
  mine?: boolean;
  me?: boolean;
  text?: string;
  type?: string;
  isVoice?: boolean;
  isPhoto?: boolean;
  isVideo?: boolean;
  isDoc?: boolean;
  isSystem?: boolean;
  docName?: string;
  edited?: boolean;
  editedAt?: string;
  date?: string;
  time?: string;
  voicePeaks?: number[];
  [key: string]: any;
}

/**
 * Copy ("Nusxalash") is ONLY allowed for non-voice, non-system messages that contain text.
 * Explicitly returns false for voice messages.
 */
export function canCopyMessage(msg: MessengerMessageLike | null | undefined): boolean {
  if (!msg) return false;
  if (msg.isVoice || msg.type === 'voice') return false;
  if (msg.isSystem || msg.type === 'system') return false;
  return String(msg.text || '').trim().length > 0;
}

/**
 * Edit ("Tahrirlash") is ONLY allowed for the current user's own non-voice, non-system messages.
 */
export function canEditMessage(msg: MessengerMessageLike | null | undefined): boolean {
  if (!msg) return false;
  const isMine = Boolean(msg.mine ?? msg.me);
  if (!isMine) return false;
  if (msg.isVoice || msg.type === 'voice') return false;
  if (msg.isSystem || msg.type === 'system') return false;
  return true;
}

/**
 * Formats group member/online subtitle cleanly in Uzbek WITHOUT the awkward word "tasi".
 */
export function formatGroupPresenceLabel(memberCount: number, onlineCount: number): string {
  const safeMembers = Math.max(0, Math.floor(Number(memberCount) || 0));
  const safeOnline = Math.min(safeMembers, Math.max(0, Math.floor(Number(onlineCount) || 0)));
  if (safeMembers === 0) return "A'zolar hali biriktirilmagan";
  if (safeOnline > 0) return `${safeMembers} a'zo, ${safeOnline} onlayn`;
  return `${safeMembers} a'zo`;
}

/**
 * Builds clean student-facing lesson start chat notification (NO "⏰ ... jadval bo'yicha avtomatik boshlandi").
 * If absent/unmarked students exist, mentions them cleanly (`@Ism Familiya`).
 */
export function buildLessonStartChatMessage(params: {
  groupName: string;
  room?: string;
  absentStudents?: Array<string | { name?: string; full_name?: string }>;
}): string {
  const groupName = String(params.groupName || 'Guruh').trim();
  const room = String(params.room || '').trim();
  const roomSuffix = room ? ` (${room})` : '';
  const base = `${groupName} guruhida dars boshlandi${roomSuffix}. Barcha o'quvchilar darsga kirishi mumkin.`;

  const names = (params.absentStudents || [])
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      return String(item?.name || item?.full_name || '').trim();
    })
    .filter(Boolean);

  if (names.length === 0) return base;

  const uniqueNames = Array.from(new Set(names));
  const shown = uniqueNames.slice(0, 12).map((n) => `@${n}`);
  const extraCount = uniqueNames.length - shown.length;
  const mentionList =
    extraCount > 0 ? `${shown.join(', ')} va yana ${extraCount} nafar o'quvchi` : shown.join(', ');

  return `${base}\nKelmaganlar: ${mentionList}`;
}

/**
 * Reconciles an edited message in-place while strictly preserving sender identity,
 * `mine`/`me` ownership, date, and time (prevents ownership flip bug).
 */
export function reconcileEditedMessage<T extends MessengerMessageLike>(
  messages: T[],
  update: {
    msgId?: string;
    idx?: number;
    text: string;
    editedAt?: string;
  }
): T[] {
  if (!Array.isArray(messages) || messages.length === 0) return messages || [];
  const cleanText = String(update.text || '').trim();
  if (!cleanText) return messages;

  let matched = false;
  const next = messages.map((item, i) => {
    const isTargetById = Boolean(update.msgId && item?.id && String(item.id) === String(update.msgId));
    const isTargetByIdx = !update.msgId && typeof update.idx === 'number' && i === update.idx;
    if (!isTargetById && !isTargetByIdx) return item;
    matched = true;
    return {
      ...item,
      text: cleanText,
      edited: true,
      editedAt: update.editedAt || item.editedAt || new Date().toISOString(),
    };
  });

  if (!matched && typeof update.idx === 'number' && update.idx >= 0 && update.idx < messages.length) {
    return messages.map((item, i) =>
      i === update.idx
        ? {
            ...item,
            text: cleanText,
            edited: true,
            editedAt: update.editedAt || item.editedAt || new Date().toISOString(),
          }
        : item
    );
  }

  return next;
}

/**
 * Extracts http/https links from both sharedMedia items and chat messages.
 */
export function extractLinksFromMessages(
  messages: MessengerMessageLike[] = [],
  existingLinks: Array<{ url: string; title?: string; date?: string }> = []
): Array<{ url: string; title: string; date: string }> {
  const seen = new Set<string>();
  const results: Array<{ url: string; title: string; date: string }> = [];

  for (const link of existingLinks || []) {
    const cleanUrl = String(link?.url || '').trim();
    if (!cleanUrl || seen.has(cleanUrl)) continue;
    seen.add(cleanUrl);
    results.push({
      url: cleanUrl,
      title: String(link?.title || cleanUrl).trim(),
      date: String(link?.date || '').trim(),
    });
  }

  const urlRegex = /https?:\/\/[^\s<>"')]+/gi;
  for (const msg of messages || []) {
    const txt = String(msg?.text || '');
    if (!txt) continue;
    const matches = txt.match(urlRegex);
    if (!matches) continue;
    for (const rawUrl of matches) {
      const cleanUrl = rawUrl.replace(/[.,!?;:]+$/, '');
      if (!cleanUrl || seen.has(cleanUrl)) continue;
      seen.add(cleanUrl);
      let hostLabel = cleanUrl;
      try {
        hostLabel = new URL(cleanUrl).hostname.replace(/^www\./, '');
      } catch {
        // keep cleanUrl
      }
      results.push({
        url: cleanUrl,
        title: hostLabel,
        date: String(msg?.date || msg?.time || '').trim(),
      });
    }
  }

  return results;
}

/**
 * Maps raw microphone RMS levels (0..1) into discrete bar heights (px) for live
 * recording & sent voice playback.
 * Silence (< noiseFloor) strictly outputs flat 3px dots ("......").
 */
export function rmsToWaveformHeight(
  rms: number,
  options: { noiseFloor?: number; minHeight?: number; maxHeight?: number } = {}
): number {
  const noiseFloor = options.noiseFloor ?? 0.018;
  const minHeight = options.minHeight ?? 3;
  const maxHeight = options.maxHeight ?? 24;
  const safeRms = Number.isFinite(rms) ? Math.max(0, rms) : 0;
  if (safeRms < noiseFloor) return minHeight;
  const normalized = Math.min(1, Math.pow((safeRms - noiseFloor) / 0.24, 0.72));
  return Math.round(minHeight + normalized * (maxHeight - minHeight));
}

/**
 * Downsamples or pads a stream of live recorded heights into `targetBars` bars
 * for storing in `media_meta.voicePeaks` and rendering in voice message bubbles.
 */
export function normalizeWaveformPeaks(samples: number[], targetBars = 34): number[] {
  const count = Math.max(8, Math.min(64, Math.floor(targetBars)));
  if (!Array.isArray(samples) || samples.length === 0) {
    return Array.from({ length: count }, () => 3);
  }
  const clean = samples.map((v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 3;
    return Math.max(3, Math.min(24, Math.round(n)));
  });

  if (clean.length === count) return clean;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i * clean.length) / count);
    const end = Math.max(start + 1, Math.floor(((i + 1) * clean.length) / count));
    let peak = 3;
    for (let j = start; j < end && j < clean.length; j++) {
      if (clean[j] > peak) peak = clean[j];
    }
    out.push(peak);
  }
  return out;
}

/**
 * Picks the best supported MediaRecorder MIME type across Desktop Chrome/Firefox/Safari
 * and Mobile Android Chrome / iOS Safari.
 */
export function selectBestVoiceMimeType(
  isTypeSupported?: (mime: string) => boolean
): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
    { mimeType: 'audio/mp4', ext: 'm4a' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mimeType: 'audio/aac', ext: 'aac' },
  ];

  if (typeof isTypeSupported === 'function') {
    for (const c of candidates) {
      try {
        if (isTypeSupported(c.mimeType)) return c;
      } catch {
        // continue checking
      }
    }
  }
  return { mimeType: '', ext: 'webm' };
}
