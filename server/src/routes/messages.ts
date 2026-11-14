import { Router, Request, Response } from 'express';

const router = Router();

// Mock data
const chats = [
    { id: 'ENG-512', name: '14:00 • ENG-512', subtitle: '16 a\'zo • 4 nafar onlayn', lastMessage: 'Karimov: Qo\'shimcha darsga yozildim', lastTimeStr: '13:52', lastMessageTime: Date.now() - 3600000, unreadCount: 0, online: true, type: 'channel' },
    { id: 'IELTS-104', name: '17:00 • IELTS-104', subtitle: '15 a\'zo • 3 nafar onlayn', lastMessage: 'Javohir: Cambridge 19 Test 2 tahlili', lastTimeStr: '16:48', lastMessageTime: Date.now() - 7200000, unreadCount: 2, online: true, type: 'channel' },
    { id: 'ENG-253', name: '09:00 • ENG-253', subtitle: '14 a\'zo • 3 nafar onlayn', lastMessage: 'Aziza: 30 ta yangi so\'zni yodladim', lastTimeStr: '08:55', lastMessageTime: Date.now() - 10800000, unreadCount: 1, online: true, type: 'channel' },
    { id: 'direct-1', name: 'Sardor Aliyev', subtitle: 'O\'quvchi • ENG-512', lastMessage: 'Ustoz, savol bor edi', lastTimeStr: '12:30', lastMessageTime: Date.now() - 5400000, unreadCount: 1, online: true, type: 'direct' },
    { id: 'direct-2', name: 'Malika Toshmatova', subtitle: 'O\'quvchi • IELTS-104', lastMessage: 'Rahmat, tushundim', lastTimeStr: '10:15', lastMessageTime: Date.now() - 9000000, unreadCount: 0, online: false, type: 'direct' },
    { id: 'staff-1', name: 'Admin / Boshqaruv', subtitle: 'Tizim xabarlari', lastMessage: 'Yangi yangilanish e\'lon qilindi', lastTimeStr: '09:00', lastMessageTime: Date.now() - 14400000, unreadCount: 3, online: true, type: 'staff' },
];

const messages: Record<string, any[]> = {
    'ENG-512': [
        { id: '1', sender: 'Javohir Abdurasulov', senderId: '1001', mine: true, time: '13:40', text: 'Hurmatli ENG-512 guruhi! Bugungi Unit 12.3 darsimiz soat 14:00 da 3-xonada boshlanadi.' },
        { id: '2', sender: 'Aliyev Sardor', senderId: '2001', mine: false, time: '13:44', text: 'Ustoz, 42-betdagi 4-mashqda \'was/were\' qachon gap boshiga chiqishini tushuntirib bera olasizmi?' },
        { id: '3', sender: 'Javohir Abdurasulov', senderId: '1001', mine: true, time: '13:45', text: 'Albatta, \'was/were\' gap boshida so\'roq shaklida yoki shartli jumlada keladi. Masalan: \'Were you at home yesterday?\'' },
    ],
    'IELTS-104': [
        { id: '1', sender: 'Javohir Abdurasulov', senderId: '1001', mine: true, time: '16:30', text: 'IELTS-104 guruhi diqqat! Keyingi darsda Speaking mock test bo\'lib o\'tadi.' },
        { id: '2', sender: 'Toshmatova Malika', senderId: '2002', mine: false, time: '16:35', text: 'Ustoz, tayyorgarlik uchun qanday materiallar kerak?' },
    ],
    'ENG-253': [
        { id: '1', sender: 'Javohir Abdurasulov', senderId: '1001', mine: true, time: '08:40', text: 'Bugun dars 09:00 da boshlanadi. Hamman barchasi vaqti kelib turing.' },
        { id: '2', sender: 'Karimov Aziz', senderId: '2003', mine: false, time: '08:45', text: 'Ustoz, kechikib ketaman, 5 daqiqa ichida kelaman.' },
    ],
};

router.get('/chats', (req: Request, res: Response) => {
    res.json(chats);
});

router.get('/chats/:chatId', (req: Request, res: Response) => {
    const chat = chats.find(c => c.id === req.params.chatId);
    if (!chat) {
        return res.status(404).json({ message: 'Chat topilmadi' });
    }
    res.json(chat);
});

router.get('/:chatId', (req: Request, res: Response) => {
    const chatMessages = messages[req.params.chatId] || [];
    res.json(chatMessages);
});

router.post('/:chatId', (req: Request, res: Response) => {
    const { text, senderId, senderName, replyToId } = req.body;
    const chatId = req.params.chatId;

    if (!messages[chatId]) {
        messages[chatId] = [];
    }

    const newMessage = {
        id: Date.now().toString(),
        sender: senderName,
        senderId,
        mine: false,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        text,
        replyToId,
    };

    messages[chatId].push(newMessage);

    // Update chat last message
    const chat = chats.find(c => c.id === chatId);
    if (chat) {
        chat.lastMessage = `${senderName}: ${text}`;
        chat.lastTimeStr = newMessage.time;
        chat.lastMessageTime = Date.now();
    }

    res.json(newMessage);
});

export default router;