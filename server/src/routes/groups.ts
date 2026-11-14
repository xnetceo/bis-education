import { Router, Request, Response } from 'express';

const router = Router();

// Mock data
const groups = [
    { id: 'ENG-512', name: '14:00 • ENG-512', subtitle: '16 a\'zo • 4 nafar onlayn', time: '14:00', days: 'Dush-Chor-Jum', room: '3-xona', studentsCount: 16, onlineCount: 4, teacherId: '1001', courseId: 'pre-intermediate', color: '#6366F1' },
    { id: 'IELTS-104', name: '17:00 • IELTS-104', subtitle: '15 a\'zo • 3 nafar onlayn', time: '17:00', days: 'Dush-Chor-Jum', room: '3-xona', studentsCount: 15, onlineCount: 3, teacherId: '1001', courseId: 'ielts', color: '#8B5CF6' },
    { id: 'ENG-253', name: '09:00 • ENG-253', subtitle: '14 a\'zo • 3 nafar onlayn', time: '09:00', days: 'Dush-Chor-Jum', room: '2-xona', studentsCount: 14, onlineCount: 3, teacherId: '1002', courseId: 'pre-intermediate', color: '#EC4899' },
    { id: 'ENG-754', name: '15:30 • ENG-754', subtitle: '15 a\'zo • 4 nafar onlayn', time: '15:30', days: 'Dush-Chor-Jum', room: '4-xona', studentsCount: 15, onlineCount: 4, teacherId: '1002', courseId: 'upper-intermediate', color: '#10B981' },
    { id: 'KIDS-105', name: '16:00 • KIDS-105', subtitle: '18 a\'zo • 5 nafar onlayn', time: '16:00', days: 'Har kuni', room: '5-xona', studentsCount: 18, onlineCount: 5, teacherId: '1004', courseId: 'kids', color: '#F59E0B' },
    { id: 'GEN-210', name: '10:30 • GEN-210', subtitle: '12 a\'zo • 2 nafar onlayn', time: '10:30', days: 'Sesh-Pay-Shan', room: '1-xona', studentsCount: 12, onlineCount: 2, teacherId: '1004', courseId: 'general', color: '#06B6D4' },
    { id: 'SPEAK-301', name: '18:30 • SPEAK-301', subtitle: '8 a\'zo • 1 nafar onlayn', time: '18:30', days: 'Dush-Chor-Jum', room: '2-xona', studentsCount: 8, onlineCount: 1, teacherId: '1001', courseId: 'speaking', color: '#EF4444' },
];

router.get('/', (req: Request, res: Response) => {
    res.json(groups);
});

router.get('/:id', (req: Request, res: Response) => {
    const group = groups.find(g => g.id === req.params.id);
    if (!group) {
        return res.status(404).json({ message: 'Guruh topilmadi' });
    }
    res.json(group);
});

router.get('/teacher/:teacherId', (req: Request, res: Response) => {
    const teacherGroups = groups.filter(g => g.teacherId === req.params.teacherId);
    res.json(teacherGroups);
});

export default router;