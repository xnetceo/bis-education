import { Router, Request, Response } from 'express';

const router = Router();

const payments = [
    { id: '1', studentId: '2001', groupId: 'ENG-512', amount: 2500000, date: '2024-10-01', method: 'cash', status: 'completed', month: '2024-10' },
    { id: '2', studentId: '2001', groupId: 'ENG-512', amount: 2500000, date: '2024-11-01', method: 'card', status: 'completed', month: '2024-11' },
    { id: '3', studentId: '2002', groupId: 'ENG-512', amount: 2500000, date: '2024-10-01', method: 'transfer', status: 'completed', month: '2024-10' },
    { id: '4', studentId: '2003', groupId: 'ENG-512', amount: 2500000, date: '2024-10-01', method: 'cash', status: 'pending', month: '2024-10' },
];

router.get('/', (req: Request, res: Response) => {
    const { groupId, studentId } = req.query;
    let filtered = payments;
    if (groupId) filtered = filtered.filter(p => p.groupId === groupId);
    if (studentId) filtered = filtered.filter(p => p.studentId === studentId);
    res.json(filtered);
});

router.get('/teacher-shares', (req: Request, res: Response) => {
    const shares = [
        { groupId: 'ENG-512', groupName: '14:00 • ENG-512', totalRevenue: 7000000, teacherShare: 3640000, sharePercentage: 52, paidStudents: 14, totalStudents: 16 },
        { groupId: 'IELTS-104', groupName: '17:00 • IELTS-104', totalRevenue: 6500000, teacherShare: 3380000, sharePercentage: 52, paidStudents: 13, totalStudents: 15 },
        { groupId: 'ENG-253', groupName: '09:00 • ENG-253', totalRevenue: 6000000, teacherShare: 3120000, sharePercentage: 52, paidStudents: 12, totalStudents: 14 },
        { groupId: 'ENG-754', groupName: '15:30 • ENG-754', totalRevenue: 6800000, teacherShare: 3536000, sharePercentage: 52, paidStudents: 14, totalStudents: 15 },
        { groupId: 'KIDS-105', groupName: '16:00 • KIDS-105', totalRevenue: 7200000, teacherShare: 3744000, sharePercentage: 52, paidStudents: 16, totalStudents: 18 },
        { groupId: 'GEN-210', groupName: '10:30 • GEN-210', totalRevenue: 5500000, teacherShare: 2860000, sharePercentage: 52, paidStudents: 11, totalStudents: 12 },
        { groupId: 'SPEAK-301', groupName: '18:30 • SPEAK-301', totalRevenue: 3500000, teacherShare: 1820000, sharePercentage: 52, paidStudents: 7, totalStudents: 8 },
    ];
    res.json(shares);
});

export default router;