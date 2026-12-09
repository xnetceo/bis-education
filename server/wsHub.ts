/**
 * Real in-process Node WebSocket Hub for `/api/ws`.
 * Provides real-time chat delivery, edit/delete/reaction/read sync,
 * typing indicators, live-lesson notifications, and live online presence.
 */
import type { IncomingMessage } from 'node:http';
import type net from 'node:net';
import { WebSocketServer, WebSocket } from 'ws';

interface WsClientMeta {
  userUuid: string;
  userCode: string;
  userName: string;
  rooms: Set<string>;
  isAlive: boolean;
}

const wss = new WebSocketServer({ noServer: true });
const clients = new Map<WebSocket, WsClientMeta>();
const socketsByUserUuid = new Map<string, Set<WebSocket>>();

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

function registerClientSocket(ws: WebSocket, meta: WsClientMeta): void {
  clients.set(ws, meta);
  if (meta.userUuid) {
    let set = socketsByUserUuid.get(meta.userUuid);
    if (!set) {
      set = new Set<WebSocket>();
      socketsByUserUuid.set(meta.userUuid, set);
    }
    set.add(ws);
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
      if (set.size === 0) socketsByUserUuid.delete(meta.userUuid);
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
