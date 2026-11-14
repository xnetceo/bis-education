import { Server, Socket } from 'socket.io';

interface UserSocketMap {
    [userId: string]: string; // userId -> socketId
}

const userSocketMap: UserSocketMap = {};

export const setupSocketHandlers = (io: Server) => {
    io.on('connection', (socket: Socket) => {
        console.log(`🔌 Client connected: ${socket.id}`);

        // User joins with their userId
        socket.on('join', (userId: string) => {
            userSocketMap[userId] = socket.id;
            socket.data.userId = userId;
            console.log(`👤 User ${userId} joined with socket ${socket.id}`);
        });

        // Join a chat room
        socket.on('join_room', (chatId: string) => {
            socket.join(chatId);
            console.log(`📥 Socket ${socket.id} joined room ${chatId}`);
        });

        // Leave a chat room
        socket.on('leave_room', (chatId: string) => {
            socket.leave(chatId);
            console.log(`📤 Socket ${socket.id} left room ${chatId}`);
        });

        // Send message
        socket.on('send_message', (data: { chatId: string; text: string; senderId: string; senderName: string; replyToId?: string }) => {
            const message = {
                id: Date.now().toString(),
                chatId: data.chatId,
                senderId: data.senderId,
                senderName: data.senderName,
                text: data.text,
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                replyToId: data.replyToId,
                createdAt: new Date().toISOString(),
            };

            // Broadcast to room
            io.to(data.chatId).emit('new_message', message);
            console.log(`💬 Message sent to ${data.chatId} by ${data.senderName}`);
        });

        // Edit message
        socket.on('edit_message', (data: { chatId: string; messageId: string; text: string }) => {
            io.to(data.chatId).emit('message_edited', data);
        });

        // Delete message
        socket.on('delete_message', (data: { chatId: string; messageId: string; forEveryone: boolean }) => {
            io.to(data.chatId).emit('message_deleted', data);
        });

        // Typing indicator
        socket.on('typing', (data: { chatId: string; isTyping: boolean }) => {
            const userId = socket.data.userId;
            if (userId) {
                socket.to(data.chatId).emit('user_typing', {
                    chatId: data.chatId,
                    userId,
                    userName: socket.data.userName || 'User',
                    isTyping: data.isTyping,
                });
            }
        });

        // Read receipt
        socket.on('read_receipt', (data: { chatId: string; messageId: string }) => {
            const userId = socket.data.userId;
            if (userId) {
                io.to(data.chatId).emit('message_read', {
                    chatId: data.chatId,
                    messageId: data.messageId,
                    userId,
                });
            }
        });

        // Add reaction
        socket.on('add_reaction', (data: { chatId: string; messageId: string; emoji: string }) => {
            const userId = socket.data.userId;
            if (userId) {
                io.to(data.chatId).emit('message_reaction', {
                    chatId: data.chatId,
                    messageId: data.messageId,
                    emoji: data.emoji,
                    userId,
                    userName: socket.data.userName || 'User',
                });
            }
        });

        // Remove reaction
        socket.on('remove_reaction', (data: { chatId: string; messageId: string; emoji: string }) => {
            const userId = socket.data.userId;
            if (userId) {
                io.to(data.chatId).emit('reaction_removed', {
                    chatId: data.chatId,
                    messageId: data.messageId,
                    emoji: data.emoji,
                    userId,
                });
            }
        });

        // Pin message
        socket.on('pin_message', (data: { chatId: string; messageId: string; pinned: boolean }) => {
            io.to(data.chatId).emit('message_pinned', data);
        });

        // Disconnect
        socket.on('disconnect', () => {
            const userId = socket.data.userId;
            if (userId) {
                delete userSocketMap[userId];
            }
            console.log(`🔌 Client disconnected: ${socket.id}`);
        });
    });

    // Helper to send notification to specific user
    (io as any).sendNotification = (userId: string, notification: any) => {
        const socketId = userSocketMap[userId];
        if (socketId) {
            io.to(socketId).emit('notification', notification);
        }
    };
};

export { userSocketMap };