import { Router, Request, Response } from 'express';

const router = Router();

const timetable = [
    { id: '1', groupId: 'ENG-253', groupName: '09:00 • ENG-253', dayOfWeek: 1, startTime: '09:00', endTime: '10:30', room: '2-xona', type: 'regular', teacherId: '1002' },
    { id: '2', groupId: 'GEN-210', groupName: '10:30 • GEN-210', dayOfWeek: 2, startTime: '10:30', endTime: '12:00', room: '1-xona', type: 'regular', teacherId: '1004' },
    { id: '3', groupId: 'ENG-512', groupName: '14:00 • ENG-512', dayOfWeek: 1, startTime: '14:00', endTime: '15:30', room: '3-xona', type: 'regular', teacherId: '1001' },
    { id: '4', groupId: 'ENG-754', groupName: '15:30 • ENG-754', dayOfWeek: 1, startTime: '15:30', endTime: '17:00', room: '4-xona', type: 'regular', teacherId: '1002' },
    { id: '5', groupId: 'KIDS-105', groupName: '16:00 • KIDS-105', dayOfWeek: 1, startTime: '16:00', endTime: '17:30', room: '5-xona', type: 'regular', teacherId: '1004' },
    { id: '6', groupId: 'IELTS-104', groupName: '17:00 • IELTS-104', dayOfWeek: 1, startTime: '17:00', endTime: '18:30', room: '3-xona', type: 'regular', teacherId: '1001' },
    { id: '7', groupId: 'SPEAK-301', groupName: '18:30 • SPEAK-301', dayOfWeek: 1, startTime: '18:30', endTime: '20:00', room: '2-xona', type: 'regular', teacherId: '1001' },
];

const supportSlots = [
    { id: '1', studentId: '2001', studentName: 'Sardor Aliyev', dayOfWeek: 1, startTime: '14:00', endTime: '15:30', room: '3-xona', status: 'booked' },
    { id: '2', studentId: '2002', studentName: 'Malika Toshmatova', dayOfWeek: 1, startTime: '15:30', endTime: '17:00', room: '3-xona', status: 'booked' },
    { id: '3', studentId: '2003', studentName: 'Aziz Karimov', dayOfWeek: 1, startTime: '17:00', endTime: '18:30', room: '2-xona', status: 'available' },
    { id: '4', studentId: '', studentName: '', dayOfWeek: 1, startTime: '18:30', endTime: '20:00', room: '3-xona', status: 'available' },
    { id: '5', studentId: '', studentName: '', dayOfWeek: 1, startTime: '20:00', endTime: '21:30', room: '4-xona', status: 'available' },
];

router.get('/', (req: Request, res: Response) => {
    const { teacherId } = req.query;
    let filtered = timetable;
    if (teacherId) filtered = filtered.filter(t => t.teacherId === teacherId);
    res.json(filtered);
});

router.get('/support', (req: Request, res: Response) => {
    res.json(supportSlots);
});

export default router;