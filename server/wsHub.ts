/**
 * Real in-process Node WebSocket Hub for `/api/ws`.
 * Used when the optional Go sidecar (:4080) is not running so real-time chat,
 * typing indicators, live-lesson notifications, and presence work genuinely
 * instead of killing the socket or cutting off client reconnection.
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

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

function ensureHeartbeat() {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    for (const [ws, meta] of clients.entries()) {
      if (!meta.isAlive) {
        clients.delete(ws);
        try {
          ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      meta.isAlive = false;
      try {
        ws.ping();
      } catch {
        clients.delete(ws);
      }
    }
  }, 30_000);
  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }
}

function safeSend(ws: WebSocket, payload: Record<string, any>) {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // socket closing
  }
}

wss.on('connection', (ws: WebSocket, _req: IncomingMessage, meta: WsClientMeta) => {
  ensureHeartbeat();
  clients.set(ws, meta);

  safeSend(ws, {
    type: 'connected',
    payload: {
      userId: meta.userCode,
      userUuid: meta.userUuid,
      serverTimeMs: Date.now(),
    },
    ts: Date.now(),
  });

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
        const evt = {
          type: 'chat:typing',
          room: roomId,
          payload: {
            roomId,
            chatKey: roomId,
            userId: cur.userCode,
            userUuid: cur.userUuid,
            userName: cur.userName,
            isTyping: Boolean(payload.isTyping ?? true),
          },
          ts: Date.now(),
        };
        for (const [peerWs, peerMeta] of clients.entries()) {
          if (peerWs === ws) continue;
          if (!roomId || peerMeta.rooms.size === 0 || peerMeta.rooms.has(roomId)) {
            safeSend(peerWs, evt);
          }
        }
      }
    } catch {
      // Ignore malformed JSON frames from clients
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
  });

  ws.on('error', () => {
    clients.delete(ws);
  });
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
  targetUserUuids?: string[]
): void {
  if (clients.size === 0) return;
  const targetSet =
    Array.isArray(targetUserUuids) && targetUserUuids.length > 0
      ? new Set(targetUserUuids.filter(Boolean))
      : null;

  const message = {
    type,
    payload,
    ts: Date.now(),
  };

  for (const [ws, meta] of clients.entries()) {
    if (targetSet && !targetSet.has(meta.userUuid)) continue;
    safeSend(ws, message);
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
