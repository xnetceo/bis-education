import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import { buildWebSocketUrl, getApiBaseUrl } from '../shared/utils/apiBase';

export { buildWebSocketUrl };

export interface RealtimePlatformEvent {
  type:
    | 'chat:message'
    | 'chat:edited'
    | 'chat:deleted'
    | 'chat:reaction'
    | 'chat:read'
    | 'chat:typing'
    | 'presence:update'
    | 'lesson:auto_started'
    | 'lesson:auto_ended'
    | 'lesson:live_changed'
    | 'platform:sync'
    | 'connected'
    | 'ws:connected'
    | 'pong'
    | string;
  payload?: any;
  room?: string;
  table?: string;
  eventType?: string;
  source: 'go_ws' | 'supabase_realtime';
  timestamp?: number;
}

export interface RealtimeConnectionStatus {
  wsConnected: boolean;
  supabaseRealtimeConnected: boolean;
}

type PlatformEventHandler = (event: RealtimePlatformEvent) => void;
type ConnectionStatusHandler = (status: RealtimeConnectionStatus) => void;

const SUPABASE_WATCHED_TABLES = [
  'group_contextual_messages',
  'direct_messages',
  'message_reactions',
  'message_read_receipts',
  'user_online_status',
  'group_enrollments',
  'users',
  'groups',
  'teacher_notifications',
  'group_lesson_schedule',
  'lesson_student_records',
  'curriculum_units',
  'library_materials',
  'student_tuition_payments',
] as const;

class RealtimeService {
  private ws: WebSocket | null = null;
  private supabaseChannel: RealtimeChannel | null = null;
  private eventHandlers: Set<PlatformEventHandler> = new Set();
  private statusHandlers: Set<ConnectionStatusHandler> = new Set();

  private wsConnected = false;
  private supabaseRealtimeConnected = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private shouldReconnect = false;
  private activeToken = '';
  private realtimeJwt = '';
  private joinedRooms: Set<string> = new Set();

  setRealtimeAuthToken(jwt?: string | null) {
    const clean = String(jwt || '').trim();
    this.realtimeJwt = clean;
    if (typeof window !== 'undefined') {
      try {
        if (clean) window.localStorage.setItem('bis_realtime_jwt', clean);
        else window.localStorage.removeItem('bis_realtime_jwt');
      } catch {
        // ignore storage quota
      }
    }
    if (supabase && clean && typeof supabase.realtime?.setAuth === 'function') {
      try {
        supabase.realtime.setAuth(clean);
      } catch {
        // ignore
      }
    }
  }

  private notifyStatus() {
    const status: RealtimeConnectionStatus = {
      wsConnected: this.wsConnected,
      supabaseRealtimeConnected: this.supabaseRealtimeConnected,
    };
    this.statusHandlers.forEach((h) => {
      try {
        h(status);
      } catch {
        // ignore listener error
      }
    });
  }

  private emitEvent(evt: RealtimePlatformEvent) {
    this.eventHandlers.forEach((h) => {
      try {
        h(evt);
      } catch {
        // ignore listener error
      }
    });
  }

  connect(tokenOverride?: string): Promise<void> {
    if (typeof window === 'undefined') return Promise.resolve();

    const token =
      (typeof tokenOverride === 'string' && tokenOverride.trim()) ||
      localStorage.getItem('bis_access_token') ||
      '';

    if (!token) {
      return Promise.resolve();
    }

    this.shouldReconnect = true;
    const tokenChanged = this.activeToken !== token;
    this.activeToken = token;

    if (tokenChanged && this.ws) {
      this.closeWebSocketOnly();
    }

    this.connectGoWebSocket(token);
    this.connectSupabaseRealtime();
    return Promise.resolve();
  }

  private connectGoWebSocket(token: string) {
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    try {
      const wsUrl = buildWebSocketUrl(getApiBaseUrl(), window.location, token);
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.wsConnected = true;
        this.reconnectAttempts = 0;
        this.notifyStatus();
        // Re-join any subscribed rooms
        this.joinedRooms.forEach((room) => {
          this.sendRaw({ type: 'join_room', room });
        });
        // Start keepalive ping every 25s
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            this.sendRaw({ type: 'ping' });
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data || '{}'));
          if (!parsed?.type || parsed.type === 'pong') return;
          this.emitEvent({
            type: parsed.type,
            payload: parsed.payload ?? parsed,
            room: parsed.room,
            source: 'go_ws',
            timestamp: Date.now(),
          });
        } catch {
          // ignore non-JSON frames
        }
      };

      ws.onclose = () => {
        this.wsConnected = false;
        this.ws = null;
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.notifyStatus();

        if (this.shouldReconnect && this.activeToken) {
          const delay = Math.min(2000 * Math.pow(1.6, this.reconnectAttempts), 20000);
          this.reconnectAttempts += 1;
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            if (this.shouldReconnect && this.activeToken) {
              this.connectGoWebSocket(this.activeToken);
            }
          }, delay);
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect cleanly
      };
    } catch {
      this.wsConnected = false;
      this.notifyStatus();
    }
  }

  private connectSupabaseRealtime() {
    if (!supabase || this.supabaseChannel) return;

    try {
      const storedJwt =
        this.realtimeJwt ||
        (typeof window !== 'undefined'
          ? String(window.localStorage.getItem('bis_realtime_jwt') || '').trim()
          : '');
      if (storedJwt && typeof supabase.realtime?.setAuth === 'function') {
        try {
          supabase.realtime.setAuth(storedJwt);
        } catch {
          // ignore
        }
      }

      let channel = supabase.channel('bis-live-platform-sync');

      for (const tableName of SUPABASE_WATCHED_TABLES) {
        channel = channel.on(
          'postgres_changes',
          { event: '*', schema: 'public', table: tableName },
          (payload) => {
            const eventType = String(payload?.eventType || 'UPDATE');
            const newRow = (payload?.new || {}) as Record<string, any>;
            const oldRow = (payload?.old || {}) as Record<string, any>;

            if (tableName === 'group_contextual_messages' || tableName === 'direct_messages') {
              const type =
                eventType === 'DELETE'
                  ? 'chat:deleted'
                  : eventType === 'UPDATE'
                  ? 'chat:edited'
                  : 'chat:message';
              this.emitEvent({
                type,
                table: tableName,
                eventType,
                payload: { newRow, oldRow, table: tableName },
                source: 'supabase_realtime',
                timestamp: Date.now(),
              });
            } else if (tableName === 'message_reactions') {
              this.emitEvent({
                type: 'chat:reaction',
                table: tableName,
                eventType,
                payload: { newRow, oldRow, table: tableName },
                source: 'supabase_realtime',
                timestamp: Date.now(),
              });
            } else if (tableName === 'message_read_receipts') {
              this.emitEvent({
                type: 'chat:read',
                table: tableName,
                eventType,
                payload: { newRow, oldRow, table: tableName },
                source: 'supabase_realtime',
                timestamp: Date.now(),
              });
            } else if (tableName === 'user_online_status') {
              this.emitEvent({
                type: 'presence:update',
                table: tableName,
                eventType,
                payload: {
                  userId: newRow.user_id || oldRow.user_id,
                  isOnline: Boolean(newRow.is_online),
                  online: Boolean(newRow.is_online),
                  lastSeenAt: newRow.last_seen_at,
                },
                source: 'supabase_realtime',
                timestamp: Date.now(),
              });
            } else {
              this.emitEvent({
                type: 'platform:sync',
                table: tableName,
                eventType,
                payload: { newRow, oldRow, table: tableName },
                source: 'supabase_realtime',
                timestamp: Date.now(),
              });
            }
          }
        );
      }

      channel.subscribe((status) => {
        this.supabaseRealtimeConnected = status === 'SUBSCRIBED';
        this.notifyStatus();
      });

      this.supabaseChannel = channel;
    } catch {
      this.supabaseRealtimeConnected = false;
      this.notifyStatus();
    }
  }

  private closeWebSocketOnly() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.wsConnected = false;
  }

  disconnect() {
    this.shouldReconnect = false;
    this.activeToken = '';
    this.closeWebSocketOnly();

    if (this.supabaseChannel && supabase) {
      try {
        supabase.removeChannel(this.supabaseChannel);
      } catch {
        // ignore
      }
      this.supabaseChannel = null;
    }
    this.supabaseRealtimeConnected = false;
    this.notifyStatus();
  }

  private sendRaw(data: Record<string, any>) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(data));
      } catch {
        // ignore send error
      }
    }
  }

  joinRoom(chatId: string) {
    if (!chatId) return;
    this.joinedRooms.add(chatId);
    this.sendRaw({ type: 'join_room', room: chatId });
  }

  leaveRoom(chatId: string) {
    if (!chatId) return;
    this.joinedRooms.delete(chatId);
    this.sendRaw({ type: 'leave_room', room: chatId });
  }

  requestPresence() {
    this.sendRaw({ type: 'presence:request' });
  }

  setTyping(
    chatId: string,
    statusOrTyping: boolean | 'typing' | 'recording_voice' | 'idle',
    extra?: { isDirect?: boolean; recipientUuid?: string; recipientCode?: string }
  ) {
    const status: 'typing' | 'recording_voice' | 'idle' =
      typeof statusOrTyping === 'string'
        ? statusOrTyping
        : statusOrTyping
          ? 'typing'
          : 'idle';
    this.sendRaw({
      type: 'chat:typing',
      room: chatId,
      payload: {
        roomId: chatId,
        chatKey: chatId,
        status,
        isTyping: status === 'typing',
        isRecording: status === 'recording_voice',
        isDirect: Boolean(extra?.isDirect),
        recipientUuid: extra?.recipientUuid || undefined,
        recipientCode: extra?.recipientCode || undefined,
      },
    });
  }

  onPlatformEvent(handler: PlatformEventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  onConnectionChange(handler: ConnectionStatusHandler): () => void {
    this.statusHandlers.add(handler);
    handler({
      wsConnected: this.wsConnected,
      supabaseRealtimeConnected: this.supabaseRealtimeConnected,
    });
    return () => this.statusHandlers.delete(handler);
  }

  get connected(): boolean {
    return this.wsConnected || this.supabaseRealtimeConnected;
  }

  get status(): RealtimeConnectionStatus {
    return {
      wsConnected: this.wsConnected,
      supabaseRealtimeConnected: this.supabaseRealtimeConnected,
    };
  }
}

export const socketService = new RealtimeService();
export default socketService;
