import { Router, Request, Response } from 'express';

const router = Router();

const attendanceRecords = [
    { id: '1', studentId: '2001', groupId: 'ENG-512', date: '2024-11-01', status: 'present', markedBy: '1001', markedAt: '2024-11-01T09:00:00Z' },
    { id: '2', studentId: '2002', groupId: 'ENG-512', date: '2024-11-01', status: 'absent', markedBy: '1001', markedAt: '2024-11-01T09:00:00Z' },
    { id: '3', studentId: '2003', groupId: 'ENG-512', date: '2024-11-01', status: 'late', markedBy: '1001', markedAt: '2024-11-01T09:05:00Z' },
];

router.get('/', (req: Request, res: Response) => {
    const { groupId, date } = req.query;
    let filtered = attendanceRecords;
    if (groupId) filtered = filtered.filter(a => a.groupId === groupId);
    if (date) filtered = filtered.filter(a => a.date === date);
    res.json(filtered);
});

router.post('/', (req: Request, res: Response) => {
    const { studentId, groupId, date, status } = req.body;
    const newRecord = {
        id: Date.now().toString(),
        studentId,
        groupId,
        date,
        status,
        markedBy: '1001',
        markedAt: new Date().toISOString(),
    };
    attendanceRecords.push(newRecord);
    res.status(201).json(newRecord);
});

export default router;