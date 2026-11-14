import { Router, Request, Response } from 'express';

const router = Router();

const grades = [
    { id: '1', studentId: '2001', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Listening', score: 85, maxScore: 100, date: '2024-10-15' },
    { id: '2', studentId: '2001', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Speaking', score: 78, maxScore: 100, date: '2024-10-15' },
    { id: '3', studentId: '2001', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Reading', score: 92, maxScore: 100, date: '2024-10-15' },
    { id: '4', studentId: '2001', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Writing', score: 80, maxScore: 100, date: '2024-10-15' },
    { id: '5', studentId: '2001', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Grammar', score: 88, maxScore: 100, date: '2024-10-15' },
    { id: '6', studentId: '2002', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Listening', score: 65, maxScore: 100, date: '2024-10-15' },
    { id: '7', studentId: '2002', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Speaking', score: 70, maxScore: 100, date: '2024-10-15' },
    { id: '8', studentId: '2002', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Reading', score: 75, maxScore: 100, date: '2024-10-15' },
    { id: '9', studentId: '2002', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Writing', score: 60, maxScore: 100, date: '2024-10-15' },
    { id: '10', studentId: '2002', groupId: 'ENG-512', unit: 'Unit 12.1', skill: 'Grammar', score: 68, maxScore: 100, date: '2024-10-15' },
];

router.get('/', (req: Request, res: Response) => {
    const { groupId, studentId } = req.query;
    let filtered = grades;
    if (groupId) filtered = filtered.filter(g => g.groupId === groupId);
    if (studentId) filtered = filtered.filter(g => g.studentId === studentId);
    res.json(filtered);
});

export default router;