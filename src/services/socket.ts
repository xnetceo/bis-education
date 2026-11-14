import { io, Socket } from 'socket.io-client';
import type { Message, Chat } from '../shared/types';

type MessageHandler = (message: Message) => void;
type ChatUpdateHandler = (chat: Partial<Chat> & { id: string }) => void;
type TypingHandler = (data: { chatId: string; userId: string; userName: string; isTyping: boolean }) => void;
type ReadReceiptHandler = (data: { chatId: string; messageId: string; userId: string }) => void;
type ReactionHandler = (data: { chatId: string; messageId: string; emoji: string; userId: string; userName: string }) => void;
type PinHandler = (data: { chatId: string; messageId: string; pinned: boolean }) => void;
type NotificationHandler = (notification: any) => void;

class SocketService {
    private socket: Socket | null = null;
    private messageHandlers: Set<MessageHandler> = new Set();
    private chatUpdateHandlers: Set<ChatUpdateHandler> = new Set();
    private typingHandlers: Set<TypingHandler> = new Set();
    private readReceiptHandlers: Set<ReadReceiptHandler> = new Set();
    private reactionHandlers: Set<ReactionHandler> = new Set();
    private pinHandlers: Set<PinHandler> = new Set();
    private notificationHandlers: Set<NotificationHandler> = new Set();
    private reconnectAttempts = 0;
    private maxReconnectAttempts = 3;
    private isConnecting = false;
    private checkConnectionTimer: ReturnType<typeof setInterval> | null = null;

    connect(serverUrl: string = import.meta.env.VITE_SOCKET_URL || 'http://localhost:4000'): Promise<void> {
        return new Promise((resolve) => {
            if (this.socket?.connected) {
                resolve();
                return;
            }

            if (this.isConnecting) {
                if (this.checkConnectionTimer) clearInterval(this.checkConnectionTimer);
                this.checkConnectionTimer = setInterval(() => {
                    if (this.socket?.connected || !this.isConnecting) {
                        if (this.checkConnectionTimer) clearInterval(this.checkConnectionTimer);
                        this.checkConnectionTimer = null;
                        resolve();
                    }
                }, 100);
                return;
            }

            this.isConnecting = true;

            this.socket = io(serverUrl, {
                autoConnect: true,
                reconnectionAttempts: this.maxReconnectAttempts,
                reconnectionDelay: 1500,
                transports: ['websocket', 'polling'],
                withCredentials: true,
            });

            this.socket.on('connect', () => {
                console.log('[Socket] Connected:', this.socket?.id);
                this.reconnectAttempts = 0;
                this.isConnecting = false;
                resolve();
            });

            this.socket.on('disconnect', (reason) => {
                console.log('[Socket] Disconnected:', reason);
                this.isConnecting = false;
            });

            this.socket.on('connect_error', () => {
                this.reconnectAttempts++;
                if (this.reconnectAttempts >= this.maxReconnectAttempts) {
                    this.isConnecting = false;
                    this.socket?.close();
                    resolve();
                }
            });

            this.socket.on('new_message', (message: Message) => {
                this.messageHandlers.forEach((handler) => handler(message));
            });

            this.socket.on('chat_updated', (chat: Partial<Chat> & { id: string }) => {
                this.chatUpdateHandlers.forEach((handler) => handler(chat));
            });

            this.socket.on('user_typing', (data: { chatId: string; userId: string; userName: string; isTyping: boolean }) => {
                this.typingHandlers.forEach((handler) => handler(data));
            });

            this.socket.on('message_read', (data: { chatId: string; messageId: string; userId: string }) => {
                this.readReceiptHandlers.forEach((handler) => handler(data));
            });

            this.socket.on('message_reaction', (data: { chatId: string; messageId: string; emoji: string; userId: string; userName: string }) => {
                this.reactionHandlers.forEach((handler) => handler(data));
            });

            this.socket.on('message_pinned', (data: { chatId: string; messageId: string; pinned: boolean }) => {
                this.pinHandlers.forEach((handler) => handler(data));
            });

            this.socket.on('notification', (notification: any) => {
                this.notificationHandlers.forEach((handler) => handler(notification));
            });
        });
    }

    disconnect() {
        if (this.checkConnectionTimer) {
            clearInterval(this.checkConnectionTimer);
            this.checkConnectionTimer = null;
        }
        this.isConnecting = false;
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
        this.messageHandlers.clear();
        this.chatUpdateHandlers.clear();
        this.typingHandlers.clear();
        this.readReceiptHandlers.clear();
        this.reactionHandlers.clear();
        this.pinHandlers.clear();
        this.notificationHandlers.clear();
    }

    joinRoom(chatId: string) {
        this.socket?.emit('join_room', chatId);
    }

    leaveRoom(chatId: string) {
        this.socket?.emit('leave_room', chatId);
    }

    sendMessage(chatId: string, text: string, replyToId?: string) {
        this.socket?.emit('send_message', { chatId, text, replyToId });
    }

    editMessage(chatId: string, messageId: string, text: string) {
        this.socket?.emit('edit_message', { chatId, messageId, text });
    }

    deleteMessage(chatId: string, messageId: string, forEveryone: boolean) {
        this.socket?.emit('delete_message', { chatId, messageId, forEveryone });
    }

    setTyping(chatId: string, isTyping: boolean) {
        this.socket?.emit('typing', { chatId, isTyping });
    }

    markAsRead(chatId: string, messageId: string) {
        this.socket?.emit('read_receipt', { chatId, messageId });
    }

    addReaction(chatId: string, messageId: string, emoji: string) {
        this.socket?.emit('add_reaction', { chatId, messageId, emoji });
    }

    removeReaction(chatId: string, messageId: string, emoji: string) {
        this.socket?.emit('remove_reaction', { chatId, messageId, emoji });
    }

    pinMessage(chatId: string, messageId: string, pinned: boolean) {
        this.socket?.emit('pin_message', { chatId, messageId, pinned });
    }

    onMessage(handler: MessageHandler): () => void {
        this.messageHandlers.add(handler);
        return () => this.messageHandlers.delete(handler);
    }

    onChatUpdate(handler: ChatUpdateHandler): () => void {
        this.chatUpdateHandlers.add(handler);
        return () => this.chatUpdateHandlers.delete(handler);
    }

    onTyping(handler: TypingHandler): () => void {
        this.typingHandlers.add(handler);
        return () => this.typingHandlers.delete(handler);
    }

    onReadReceipt(handler: ReadReceiptHandler): () => void {
        this.readReceiptHandlers.add(handler);
        return () => this.readReceiptHandlers.delete(handler);
    }

    onReaction(handler: ReactionHandler): () => void {
        this.reactionHandlers.add(handler);
        return () => this.reactionHandlers.delete(handler);
    }

    onPin(handler: PinHandler): () => void {
        this.pinHandlers.add(handler);
        return () => this.pinHandlers.delete(handler);
    }

    onNotification(handler: NotificationHandler): () => void {
        this.notificationHandlers.add(handler);
        return () => this.notificationHandlers.delete(handler);
    }

    get connected(): boolean {
        return this.socket?.connected ?? false;
    }

    get id(): string | undefined {
        return this.socket?.id;
    }
}

export const socketService = new SocketService();
export default socketService;