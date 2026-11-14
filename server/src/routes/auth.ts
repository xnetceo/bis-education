import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { z } from 'zod';

const router = Router();

const JWT_SECRET = process.env.JWT_SECRET || 'bis-teacher-secret-key-change-in-production';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'bis-teacher-refresh-secret-change-in-production';

// In-memory user store (replace with database)
const users: Map<string, any> = new Map();

// Initialize with demo users
const initUsers = async () => {
    const demoUsers = [
        { id: '1001', name: 'Javohir Abdurasulov', phone: '1001', role: 'staff', password: 'bis2024' },
        { id: '1002', name: 'Aziza Karimova', phone: '1002', role: 'staff', password: 'bis2024' },
        { id: '1003', name: 'Admin CEO', phone: '1003', role: 'admin', password: 'admin123' },
        { id: '1004', name: 'Resepshn', phone: '1004', role: 'staff', password: 'bis2024' },
        { id: '2001', name: 'Sardor Aliyev', phone: '2001', role: 'student', password: 'student123' },
        { id: '2002', name: 'Malika Toshmatova', phone: '2002', role: 'student', password: 'student123' },
    ];

    for (const user of demoUsers) {
        const passwordHash = await bcrypt.hash(user.password, 10);
        users.set(user.phone, { ...user, passwordHash });
    }
};

initUsers();

const loginSchema = z.object({
    identifier: z.string().min(1),
    password: z.string().min(1),
    role: z.enum(['staff', 'student', 'admin']),
});

const generateTokens = (user: any) => {
    const accessToken = jwt.sign(
        { id: user.id, role: user.role, name: user.name },
        JWT_SECRET,
        { expiresIn: '15m' }
    );
    const refreshToken = jwt.sign(
        { id: user.id, role: user.role },
        JWT_REFRESH_SECRET,
        { expiresIn: '7d' }
    );
    return { accessToken, refreshToken };
};

router.post('/login', async (req: Request, res: Response) => {
    try {
        const { identifier, password, role } = loginSchema.parse(req.body);

        const user = users.get(identifier);
        if (!user) {
            return res.status(401).json({ message: 'Foydalanuvchi topilmadi' });
        }

        if (user.role !== role) {
            return res.status(401).json({ message: 'Noto\'g\'ri rol tanlandi' });
        }

        const validPassword = await bcrypt.compare(password, user.passwordHash);
        if (!validPassword) {
            return res.status(401).json({ message: 'Noto\'g\'ri parol' });
        }

        const { accessToken, refreshToken } = generateTokens(user);

        res.json({
            user: {
                id: user.id,
                name: user.name,
                phone: user.phone,
                role: user.role,
            },
            accessToken,
            refreshToken,
        });
    } catch (error) {
        if (error instanceof z.ZodError) {
            return res.status(400).json({ message: 'Noto\'g\'ri ma\'lumotlar', errors: error.errors });
        }
        console.error('Login error:', error);
        res.status(500).json({ message: 'Server xatosi' });
    }
});

router.post('/refresh', (req: Request, res: Response) => {
    const { refreshToken } = req.body;
    if (!refreshToken) {
        return res.status(401).json({ message: 'Refresh token kerak' });
    }

    try {
        const decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET) as any;
        const user = Array.from(users.values()).find(u => u.id === decoded.id);

        if (!user) {
            return res.status(401).json({ message: 'Foydalanuvchi topilmadi' });
        }

        const tokens = generateTokens(user);
        res.json(tokens);
    } catch (error) {
        res.status(401).json({ message: 'Noto\'g\'ri refresh token' });
    }
});

router.get('/me', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Token kerak' });
    }

    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, JWT_SECRET) as any;
        const user = Array.from(users.values()).find(u => u.id === decoded.id);

        if (!user) {
            return res.status(401).json({ message: 'Foydalanuvchi topilmadi' });
        }

        res.json({
            id: user.id,
            name: user.name,
            phone: user.phone,
            role: user.role,
        });
    } catch (error) {
        res.status(401).json({ message: 'Noto\'g\'ri token' });
    }
});

router.post('/logout', (req: Request, res: Response) => {
    // In a real app, you'd blacklist the token
    res.json({ message: 'Muvaffaqiyatli chiqish' });
});

export default router;