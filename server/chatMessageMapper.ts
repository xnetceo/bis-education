import { buildPermanentMediaStreamUrl } from './mediaDedupService.ts';

export interface GroupedReactionUser {
  id: string;
  name: string;
  avatar?: string;
  isMine: boolean;
}

export interface GroupedReactionEntry {
  emoji: string;
  value: string;
  count: number;
  users: GroupedReactionUser[];
}

export interface RawReactionRow {
  reaction_id?: string;
  direct_message_id?: string | null;
  group_message_id?: string | null;
  user_id?: string;
  reaction_value?: string;
  emoji?: string;
  reaction_kind?: string;
}

export interface ReplyPreview {
  id: string;
  sender: string;
  text: string;
  type?: string;
}

export function groupReactionRowsForMessage(
  rows: RawReactionRow[] = [],
  currentUserUUID: string,
  userInfoMap?: Map<string, { full_name?: string; avatar_gcs_url?: string }>
): GroupedReactionEntry[] {
  const byEmoji = new Map<string, GroupedReactionUser[]>();
  const seenUserEmoji = new Set<string>();

  for (const row of rows) {
    const emoji = String(row.reaction_value || row.emoji || '').trim();
    const uid = String(row.user_id || '').trim();
    if (!emoji || !uid) continue;

    const dedupKey = `${uid}::${emoji}`;
    if (seenUserEmoji.has(dedupKey)) continue;
    seenUserEmoji.add(dedupKey);

    const uInfo = userInfoMap?.get(uid);
    const arr = byEmoji.get(emoji) || [];
    arr.push({
      id: uid,
      name: String(uInfo?.full_name || 'Foydalanuvchi').trim() || 'Foydalanuvchi',
      ...(uInfo?.avatar_gcs_url ? { avatar: String(uInfo.avatar_gcs_url) } : {}),
      isMine: uid === currentUserUUID,
    });
    byEmoji.set(emoji, arr);
  }

  return Array.from(byEmoji.entries()).map(([emoji, users]) => ({
    emoji,
    value: emoji,
    count: users.length,
    users,
  }));
}

export function resolvePermanentMessageMediaUrl(
  rawMediaUrl: string,
  storagePath: string
): string {
  const cleanStoragePath = String(storagePath || '').trim();
  if (cleanStoragePath) {
    return buildPermanentMediaStreamUrl(cleanStoragePath);
  }
  return String(rawMediaUrl || '').trim();
}

export function formatTashkentHHMM(isoStr: string): string {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) {
    return new Date().toLocaleTimeString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Tashkent',
    });
  }
  return d.toLocaleTimeString('uz-UZ', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Tashkent',
  });
}

export function formatTashkentDateIso(isoStr: string): string {
  const d = new Date(isoStr);
  const target = Number.isNaN(d.getTime()) ? new Date() : d;
  const shifted = new Date(target.getTime() + 5 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Maps a real PostgreSQL row from `direct_messages` or `group_contextual_messages`
 * into the canonical frontend message object.
 * Always prefers permanent `/api/media/stream?path=...` URLs whenever `storage_path` exists.
 */
export function formatChatMessageRow(
  row: Record<string, any>,
  opts: {
    senderName: string;
    senderAvatar?: string;
    senderRole?: string;
    isMine: boolean;
    isRead?: boolean;
    dbTable?: 'direct_messages' | 'group_contextual_messages';
    reactions?: GroupedReactionEntry[];
    replyTo?: ReplyPreview | null;
  }
): Record<string, any> {
  const meta = row.media_meta && typeof row.media_meta === 'object' ? row.media_meta : {};
  const msgId = String(row.message_id || row.id || '').trim();
  const senderId = String(row.sender_user_id || row.sender_id || '').trim();
  const msgType = String(row.message_type || row.msg_type || 'text').trim().toLowerCase() || 'text';
  const storagePath = String(
    row.storage_path || row.media_storage_path || meta.storage_path || meta.storagePath || ''
  ).trim();
  const rawMediaUrl = String(
    row.media_url || meta.voiceSrc || meta.audioUrl || meta.photoUrl || meta.videoUrl || meta.docUrl || meta.url || ''
  ).trim();
  const mediaUrl = resolvePermanentMessageMediaUrl(rawMediaUrl, storagePath);
  const createdAt = String(row.created_at || row.sent_at || new Date().toISOString());
  const text = String(row.message_text ?? row.body_text ?? row.content ?? '');
  const replyToId = String(row.reply_to_message_id || row.reply_to_id || '').trim();
  const resolvedClientMsgId = String(row.client_msg_id || meta.clientMsgId || '').trim();

  const out: Record<string, any> = {
    id: msgId,
    ...(opts.dbTable ? { dbTable: opts.dbTable } : {}),
    ...(resolvedClientMsgId ? { clientMsgId: resolvedClientMsgId } : {}),
    sender: opts.senderName || 'Foydalanuvchi',
    senderId,
    ...(opts.senderRole ? { role: opts.senderRole } : {}),
    ...(opts.senderAvatar ? { avatar: opts.senderAvatar } : {}),
    text,
    type: msgType,
    date: formatTashkentDateIso(createdAt),
    time: formatTashkentHHMM(createdAt),
    sentAt: createdAt,
    createdAt,
    mine: opts.isMine,
    me: opts.isMine,
    status: opts.isRead || row.is_read ? 'read' : 'sent',
    edited: Boolean(row.is_edited || row.edited_at),
    ...(row.edited_at ? { editedAt: String(row.edited_at) } : {}),
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(Object.keys(meta).length > 0 ? { mediaMeta: meta } : {}),
    ...(storagePath ? { storagePath, storage_path: storagePath, mediaStoragePath: storagePath } : {}),
    ...(replyToId ? { replyToId } : {}),
    ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
    reactions: Array.isArray(opts.reactions) ? opts.reactions : [],
  };

  if (msgType === 'voice' || msgType === 'audio') {
    const dur = String(
      meta.voiceDur || meta.voiceDuration || meta.duration || row.voice_duration_str || '0:05'
    ).trim();
    out.isVoice = true;
    out.voiceSrc = mediaUrl;
    out.audioUrl = mediaUrl;
    out.voiceDur = dur;
    out.voiceDuration = dur;
    if (Number(meta.voiceSeconds) > 0) {
      out.voiceSeconds = Number(meta.voiceSeconds);
    }
    if (Array.isArray(meta.voicePeaks) && meta.voicePeaks.length > 0) {
      out.voicePeaks = meta.voicePeaks;
    }
  } else if (msgType === 'photo' || msgType === 'image') {
    out.isPhoto = true;
    out.photoUrl = mediaUrl;
    out.photoTitle = String(meta.photoTitle || meta.fileName || row.media_name || 'Rasm');
    out.fileName = out.photoTitle;
    out.photoRevealed = true;
  } else if (msgType === 'video') {
    out.isVideo = true;
    out.videoUrl = mediaUrl;
    out.videoTitle = String(meta.videoTitle || meta.fileName || row.media_name || 'Video');
    out.fileName = out.videoTitle;
  } else if (msgType === 'document' || msgType === 'doc' || msgType === 'file') {
    out.isDoc = true;
    out.docUrl = mediaUrl;
    out.docName = String(meta.docName || meta.fileName || row.media_name || 'Hujjat');
    out.docSize = String(meta.docSize || meta.sizeLabel || row.media_size_label || '');
  } else if (msgType === 'system') {
    out.isSystem = true;
  }

  return out;
}
