/**
 * Real in-process Node WebSocket Hub for `/api/ws`.
 * Provides real-time chat delivery, edit/delete/reaction/read sync,
 * typing indicators, live-lesson notifications, and live online presence.
 */
import type { IncomingMessage } from 'node:http';
import type net from 'node:net';
import { WebSocketServer, WebSocket } from 'ws';
import { getPgPool } from './pgFallback.ts';

interface WsClientMeta {
  userUuid: string;
  userCode: string;
  userName: string;
  rooms: Set<string>;
  isAlive: boolean;
  activitySessionId?: string;
}

const wss = new WebSocketServer({ noServer: true });
const clients = new Map<WebSocket, WsClientMeta>();
const socketsByUserUuid = new Map<string, Set<WebSocket>>();

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

const __UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function closeStaleActivitySessions(): Promise<void> {
  const pool = getPgPool();
  if (!pool) return;
  try {
    await pool.query(
      `UPDATE public.user_activity_sessions
       SET disconnected_at = NOW(),
           duration_seconds = GREATEST(1, EXTRACT(EPOCH FROM (NOW() - connected_at))::int)
       WHERE disconnected_at IS NULL`
    );
    await pool.query(
      `UPDATE public.user_online_status
       SET is_online = false, active_connections = 0, updated_at = NOW()
       WHERE is_online = true OR active_connections <> 0`
    );
  } catch (err: any) {
    console.warn('[wsHub] closeStaleActivitySessions warning:', err?.message || err);
  }
}

async function __recordUserOnline(meta: WsClientMeta, connCount: number): Promise<void> {
  const pool = getPgPool();
  if (!pool || !__UUID_RE.test(meta.userUuid || '')) return;
  try {
    await pool.query(
      `INSERT INTO public.user_online_status (user_id, is_online, active_connections, last_seen_at, updated_at)
       VALUES ($1::uuid, true, $2, now(), now())
       ON CONFLICT (user_id) DO UPDATE
       SET is_online = true, active_connections = $2, last_seen_at = now(), updated_at = now()`,
      [meta.userUuid, Math.max(1, connCount)]
    );
    if (connCount === 1) {
      const openCheck = await pool.query(
        `SELECT id FROM public.user_activity_sessions
         WHERE user_id = $1::uuid AND disconnected_at IS NULL
         ORDER BY connected_at DESC LIMIT 1`,
        [meta.userUuid]
      );
      if (openCheck.rows?.[0]?.id) {
        meta.activitySessionId = openCheck.rows[0].id;
      } else {
        const ins = await pool.query(
          `INSERT INTO public.user_activity_sessions (user_id, user_name, connected_at)
           VALUES ($1::uuid, $2, now()) RETURNING id`,
          [meta.userUuid, meta.userName || '']
        );
        meta.activitySessionId = ins.rows?.[0]?.id;
      }
    }
  } catch (err: any) {
    console.warn('[wsHub] recordUserOnline warning:', err?.message || err);
  }
}

async function __recordUserOffline(meta: WsClientMeta, remainingCount: number): Promise<void> {
  const pool = getPgPool();
  if (!pool || !__UUID_RE.test(meta.userUuid || '')) return;
  try {
    const stillOnline = remainingCount > 0;
    await pool.query(
      `INSERT INTO public.user_online_status (user_id, is_online, active_connections, last_seen_at, updated_at)
       VALUES ($1::uuid, $2, $3, now(), now())
       ON CONFLICT (user_id) DO UPDATE
       SET is_online = $2, active_connections = $3, last_seen_at = now(), updated_at = now()`,
      [meta.userUuid, stillOnline, Math.max(0, remainingCount)]
    );
    if (!stillOnline) {
      await pool.query(
        `UPDATE public.user_activity_sessions
         SET disconnected_at = now(),
             duration_seconds = GREATEST(1, EXTRACT(EPOCH FROM (now() - connected_at))::int)
         WHERE user_id = $1::uuid AND disconnected_at IS NULL`,
        [meta.userUuid]
      );
    }
  } catch (err: any) {
    console.warn('[wsHub] recordUserOffline warning:', err?.message || err);
  }
}

export async function queryUserActivityReport(opts?: { includeHidden?: boolean }) {
  const pool = getPgPool();
  if (!pool) return [];
  const includeHidden = Boolean(opts?.includeHidden);
  const liveUuids = Array.from(socketsByUserUuid.keys()).filter((id) => __UUID_RE.test(id));
  const { rows } = await pool.query(
    `SELECT
      u.user_id,
      COALESCE(NULLIF(u.full_name, ''), u.display_code, 'Foydalanuvchi') AS full_name,
      u.display_code,
      u.role,
      u.phone,
      u.phone AS phone_number,
      u.email,
      u.branch_name,
      u.avatar_gcs_url,
      COALESCE(u.is_hidden, false) AS is_hidden,
      (u.user_id = ANY($1::uuid[]) OR COALESCE(o.is_online, false)) AS is_online,
      CASE
        WHEN u.user_id = ANY($1::uuid[]) THEN GREATEST(COALESCE(o.last_seen_at, now()), now())
        ELSE COALESCE(o.last_seen_at, u.last_login_at)
      END AS last_seen_at,
      COALESCE(o.active_connections, 0)::int AS active_connections,
      COALESCE((
        SELECT SUM(
          CASE WHEN s.disconnected_at IS NULL
            THEN GREATEST(1, EXTRACT(EPOCH FROM (now() - s.connected_at))::int)
            ELSE s.duration_seconds END
        )
        FROM public.user_activity_sessions s
        WHERE s.user_id = u.user_id
          AND s.connected_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent'
      ), 0)::int AS today_seconds,
      COALESCE((
        SELECT SUM(
          CASE WHEN s.disconnected_at IS NULL
            THEN GREATEST(1, EXTRACT(EPOCH FROM (now() - s.connected_at))::int)
            ELSE s.duration_seconds END
        )
        FROM public.user_activity_sessions s
        WHERE s.user_id = u.user_id
      ), 0)::int AS total_seconds,
      COALESCE((
        SELECT json_agg(row_to_json(t))
        FROM (
          SELECT connected_at, disconnected_at,
                 CASE WHEN disconnected_at IS NULL
                   THEN GREATEST(1, EXTRACT(EPOCH FROM (now() - connected_at))::int)
                   ELSE duration_seconds END AS duration_seconds
          FROM public.user_activity_sessions
          WHERE user_id = u.user_id
          ORDER BY connected_at DESC
          LIMIT 10
        ) t
      ), '[]'::json) AS recent_sessions
    FROM public.users u
    LEFT JOIN public.user_online_status o ON o.user_id = u.user_id
    WHERE u.is_active = true
      AND ($2::boolean = true OR COALESCE(u.is_hidden, false) = false)
    ORDER BY
      (u.user_id = ANY($1::uuid[]) OR COALESCE(o.is_online, false)) DESC,
      COALESCE(o.last_seen_at, u.last_login_at) DESC NULLS LAST
    LIMIT 300`,
    [liveUuids, includeHidden]
  );
  return rows.map((r: any) => ({
    ...r,
    is_online: liveUuids.includes(String(r.user_id)),
    active_connections: socketsByUserUuid.get(String(r.user_id))?.size || 0,
  }));
}

function registerClientSocket(ws: WebSocket, meta: WsClientMeta): void {
  clients.set(ws, meta);
  if (meta.userUuid) {
    let set = socketsByUserUuid.get(meta.userUuid);
    if (!set) {
      set = new Set<WebSocket>();
      socketsByUserUuid.set(meta.userUuid, set);
    }
    set.add(ws);
    void __recordUserOnline(meta, set.size);
  }
}

function unregisterClientSocket(ws: WebSocket): WsClientMeta | undefined {
  const meta = clients.get(ws);
  if (!meta) return undefined;
  clients.delete(ws);
  if (meta.userUuid) {
    const set = socketsByUserUuid.get(meta.userUuid);
    if (set) {
      set.delete(ws);
      const rem = set.size;
      if (rem === 0) socketsByUserUuid.delete(meta.userUuid);
      void __recordUserOffline(meta, rem);
    }
  }
  return meta;
}

export function getUserDeviceCount(userUuid: string): number {
  return socketsByUserUuid.get(String(userUuid || ''))?.size || 0;
}

function safeSend(ws: WebSocket, payload: Record<string, any>) {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // socket closing
  }
}

export function getOnlineUserIds(): string[] {
  const ids = new Set<string>();
  for (const meta of clients.values()) {
    if (meta.userUuid) ids.add(meta.userUuid);
    if (meta.userCode) ids.add(meta.userCode);
  }
  return Array.from(ids);
}

function hasOtherSocketsForUser(userUuid: string, userCode: string, excludeWs?: WebSocket): boolean {
  if (userUuid) {
    const set = socketsByUserUuid.get(userUuid);
    if (set) {
      for (const s of set) {
        if (s !== excludeWs) return true;
      }
    }
  }
  for (const [ws, meta] of clients.entries()) {
    if (ws === excludeWs) continue;
    if ((userUuid && meta.userUuid === userUuid) || (userCode && meta.userCode === userCode)) {
      return true;
    }
  }
  return false;
}

function broadcastPresenceChange(meta: WsClientMeta, isOnline: boolean) {
  const payload = {
    userId: meta.userCode || meta.userUuid,
    userUuid: meta.userUuid,
    userCode: meta.userCode,
    userName: meta.userName,
    isOnline,
    online: isOnline,
    onlineUserIds: getOnlineUserIds(),
    lastSeenAt: new Date().toISOString(),
  };
  broadcastWsEvent('presence:update', payload);
}

function ensureHeartbeat() {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    for (const [ws, meta] of clients.entries()) {
      if (!meta.isAlive) {
        unregisterClientSocket(ws);
        try {
          ws.terminate();
        } catch {
          // ignore
        }
        if (!hasOtherSocketsForUser(meta.userUuid, meta.userCode)) {
          broadcastPresenceChange(meta, false);
        }
        continue;
      }
      meta.isAlive = false;
      try {
        ws.ping();
      } catch {
        unregisterClientSocket(ws);
      }
    }
  }, 30_000);
  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }
}

wss.on('connection', (ws: WebSocket, _req: IncomingMessage, meta: WsClientMeta) => {
  ensureHeartbeat();
  const wasAlreadyOnline = hasOtherSocketsForUser(meta.userUuid, meta.userCode);
  registerClientSocket(ws, meta);

  const onlineUserIds = getOnlineUserIds();
  safeSend(ws, {
    type: 'connected',
    payload: {
      userId: meta.userCode,
      userUuid: meta.userUuid,
      deviceCount: getUserDeviceCount(meta.userUuid),
      onlineUserIds,
      serverTimeMs: Date.now(),
    },
    ts: Date.now(),
  });

  safeSend(ws, {
    type: 'presence:sync',
    payload: { onlineUserIds },
    ts: Date.now(),
  });

  if (!wasAlreadyOnline) {
    broadcastPresenceChange(meta, true);
  }

  ws.on('pong', () => {
    const cur = clients.get(ws);
    if (cur) cur.isAlive = true;
  });

  ws.on('message', (raw) => {
    const cur = clients.get(ws);
    if (cur) cur.isAlive = true;
    try {
      const msg = JSON.parse(String(raw || '{}'));
      const type = String(msg?.type || '').trim();
      const payload = msg?.payload && typeof msg.payload === 'object' ? msg.payload : {};

      if (type === 'ping') {
        safeSend(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (type === 'presence:request') {
        safeSend(ws, {
          type: 'presence:sync',
          payload: { onlineUserIds: getOnlineUserIds() },
          ts: Date.now(),
        });
        return;
      }

      if (type === 'join_room' && (msg?.room || payload.roomId) && cur) {
        cur.rooms.add(String(msg?.room || payload.roomId));
        return;
      }

      if (type === 'leave_room' && (msg?.room || payload.roomId) && cur) {
        cur.rooms.delete(String(msg?.room || payload.roomId));
        return;
      }

      if ((type === 'typing' || type === 'chat:typing') && cur) {
        const roomId = String(msg?.room || payload.roomId || payload.chatKey || '');
        const rawStatus = String(payload.status || '').trim().toLowerCase();
        const status: 'typing' | 'recording_voice' | 'idle' =
          rawStatus === 'recording_voice' || payload.isRecording
            ? 'recording_voice'
            : rawStatus === 'idle' || payload.isTyping === false
              ? 'idle'
              : 'typing';
        const isDirect = Boolean(payload.isDirect);
        const recipientUuid = String(payload.recipientUuid || '').trim();
        const recipientCode = String(payload.recipientCode || '').trim();

        const evt = {
          type: 'chat:typing',
          room: roomId,
          payload: {
            roomId,
            chatKey: isDirect ? (cur.userCode || cur.userUuid) : roomId,
            peerChatKey: roomId,
            isDirect,
            userId: cur.userCode,
            userUuid: cur.userUuid,
            senderUuid: cur.userUuid,
            senderCode: cur.userCode,
            recipientUuid: recipientUuid || undefined,
            recipientCode: recipientCode || undefined,
            userName: cur.userName,
            status,
            isTyping: status === 'typing',
            isRecording: status === 'recording_voice',
          },
          ts: Date.now(),
        };

        for (const [peerWs, peerMeta] of clients.entries()) {
          if (peerWs === ws) continue;
          if (isDirect && (recipientUuid || recipientCode)) {
            const matchesRecipient =
              (recipientUuid && peerMeta.userUuid === recipientUuid) ||
              (recipientCode && (peerMeta.userCode === recipientCode || peerMeta.userUuid === recipientCode));
            if (!matchesRecipient) continue;
            safeSend(peerWs, evt);
          } else if (!roomId || peerMeta.rooms.size === 0 || peerMeta.rooms.has(roomId)) {
            safeSend(peerWs, evt);
          }
        }
      }
    } catch {
      // Ignore malformed JSON frames from clients
    }
  });

  const handleDisconnect = () => {
    const cur = unregisterClientSocket(ws);
    if (!cur) return;
    if (!hasOtherSocketsForUser(cur.userUuid, cur.userCode)) {
      broadcastPresenceChange(cur, false);
    }
  };

  ws.on('close', handleDisconnect);
  ws.on('error', handleDisconnect);
});

function extractWsToken(req: IncomingMessage): string {
  try {
    const parsedUrl = new URL(req.url || '/api/ws', 'http://localhost');
    const qToken = parsedUrl.searchParams.get('token') || '';
    if (qToken.trim()) return qToken.trim();
  } catch {
    // ignore URL parse error
  }
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function rejectUpgrade(socket: net.Socket, statusCode: number, reason: string) {
  try {
    socket.write(
      `HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n${reason}`
    );
    socket.destroy();
  } catch {
    // ignore
  }
}

export async function handleNodeWsUpgrade(
  req: IncomingMessage,
  socket: net.Socket,
  head: Buffer,
  verifyToken: (token: string) => Promise<any | null>
): Promise<void> {
  const token = extractWsToken(req);
  if (!token) {
    rejectUpgrade(socket, 401, 'Unauthorized');
    return;
  }

  let user: any = null;
  try {
    user = await verifyToken(token);
  } catch (err: any) {
    console.error('[WS Auth Error]:', err?.message || err);
    rejectUpgrade(socket, 503, 'Service Unavailable');
    return;
  }

  if (!user) {
    rejectUpgrade(socket, 401, 'Unauthorized');
    return;
  }

  const meta: WsClientMeta = {
    userUuid: String(user.uuid || user.user_id || ''),
    userCode: String(user.id || user.display_code || ''),
    userName: String(user.name || user.full_name || "O'qituvchi"),
    rooms: new Set<string>(),
    isAlive: true,
  };

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, meta);
  });
}

export function getWsClientCount(): number {
  return clients.size;
}

export function broadcastWsEvent(
  type: string,
  payload: Record<string, any> = {},
  targetUserIds?: string[] | string
): void {
  if (clients.size === 0) return;
  const normalizedTargets = Array.isArray(targetUserIds)
    ? targetUserIds.filter(Boolean)
    : typeof targetUserIds === 'string' && targetUserIds.trim()
      ? [targetUserIds.trim()]
      : [];
  const targetSet = normalizedTargets.length > 0 ? new Set(normalizedTargets) : null;

  const baseTs = Date.now();
  const senderUuid = String(payload?.senderUuid || payload?.message?.senderId || '').trim();
  const senderCode = String(payload?.senderCode || '').trim();

  for (const [ws, meta] of clients.entries()) {
    if (targetSet && !targetSet.has(meta.userUuid) && !targetSet.has(meta.userCode)) continue;

    // Multi-device (2 phones = 1 account) precision for chat:message:
    // Author's other connected phones immediately see mine:true in the recipient's chatKey,
    // while recipient's all devices immediately see mine:false in the sender's chatKey.
    if (type === 'chat:message' && payload?.message && senderUuid) {
      const isAuthorDevice = Boolean(
        (meta.userUuid && meta.userUuid === senderUuid) ||
          (senderCode && meta.userCode && meta.userCode === senderCode)
      );
      const deviceChatKey =
        isAuthorDevice && payload.isDirect
          ? payload.peerChatKey || payload.recipientCode || payload.chatKey
          : payload.chatKey;
      const devicePayload = {
        ...payload,
        chatKey: deviceChatKey,
        message: {
          ...payload.message,
          mine: isAuthorDevice,
          me: isAuthorDevice,
        },
      };
      safeSend(ws, {
        type,
        room: deviceChatKey || payload?.room || undefined,
        payload: devicePayload,
        ts: baseTs,
      });
      continue;
    }

    safeSend(ws, {
      type,
      room: payload?.chatKey || payload?.room || undefined,
      payload,
      ts: baseTs,
    });
  }

  // Unified real-time invalidation bus: mirror domain mutations into `data:changed`
  // so Teacher, Reception, Director, and Student portals refresh silently without reload.
  if (type !== 'data:changed') {
    const inferredDomain: DataChangeDomain | null =
      type === 'library:updated'
        ? 'library'
        : type === 'lesson:live_changed' || type === 'lesson:auto_started' || type === 'lesson:auto_ended' || type === 'group:live_toggled'
          ? 'lessons'
          : type === 'lead:new'
            ? 'leads'
            : type === 'homework:submitted' || type === 'student.red_list.updated'
              ? 'students'
              : type === 'support:booked'
                ? 'calendar'
                : type === 'reception:call_logged'
                  ? 'attendance'
                  : type === 'student.shop.order_created'
                    ? 'finance'
                    : type === 'reception:data_changed'
                      ? (mapScopeToDomain(String(payload?.scope || '')) as DataChangeDomain)
                      : null;
    if (inferredDomain) {
      const evtPayload = {
        domain: inferredDomain,
        action: String(payload?.action || type),
        scope: payload?.scope || inferredDomain,
        groupId: payload?.groupId || payload?.groupCode || undefined,
        ts: new Date(baseTs).toISOString(),
      };
      for (const [ws, meta] of clients.entries()) {
        if (targetSet && !targetSet.has(meta.userUuid) && !targetSet.has(meta.userCode)) continue;
        safeSend(ws, {
          type: 'data:changed',
          payload: evtPayload,
          ts: baseTs,
        });
      }
    }
  }
}

function mapScopeToDomain(scope: string): DataChangeDomain {
  const s = scope.toLowerCase();
  if (s.includes('lead') || s.includes('channel')) return 'leads';
  if (s.includes('student')) return 'students';
  if (s.includes('group')) return 'groups';
  if (s.includes('library') || s.includes('book')) return 'library';
  if (s.includes('lesson') || s.includes('unit') || s.includes('curriculum')) return 'lessons';
  if (s.includes('attendance') || s.includes('call')) return 'attendance';
  if (s.includes('teacher') || s.includes('payroll')) return 'teachers';
  if (s.includes('finance') || s.includes('payment') || s.includes('tuition')) return 'finance';
  if (s.includes('schedule') || s.includes('calendar') || s.includes('trial')) return 'calendar';
  if (s.includes('profile') || s.includes('user')) return 'profile';
  if (s.includes('rank') || s.includes('kpi')) return 'ranking';
  return 'all';
}

export type DataChangeDomain =
  | 'students'
  | 'groups'
  | 'lessons'
  | 'attendance'
  | 'library'
  | 'profile'
  | 'leads'
  | 'ranking'
  | 'calendar'
  | 'channels'
  | 'messages'
  | 'finance'
  | 'teachers'
  | 'tickets'
  | 'all';

export function broadcastDataChanged(
  domain: DataChangeDomain,
  payload: Record<string, any> = {},
  targetUserIds?: string[] | string
): void {
  const evt = {
    domain,
    action: String(payload.action || 'updated'),
    ts: new Date().toISOString(),
    ...payload,
  };
  broadcastWsEvent('data:changed', evt, targetUserIds);
}

export function closeNodeWsHub(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  for (const ws of clients.keys()) {
    try {
      ws.close(1001, 'Server shutting down');
    } catch {
      // ignore
    }
  }
  clients.clear();
  try {
    wss.close();
  } catch {
    // ignore
  }
}
