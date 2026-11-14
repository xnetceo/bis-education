import { Router, Request, Response } from 'express';

const router = Router();

const ranking = [
    { rank: 1, teacherId: '1001', teacherName: 'Javohir Abdurasulov', level: 'Lead', specialization: 'IELTS', activeStudents: 32, overallScore: 97, league: 'A' },
    { rank: 2, teacherId: '1002', teacherName: 'Aziza Karimova', level: 'Senior', specialization: 'General', activeStudents: 28, overallScore: 94, league: 'A' },
    { rank: 3, teacherId: '1003', teacherName: 'Rustam Toshmatov', level: 'Senior', specialization: 'Kids', activeStudents: 25, overallScore: 91, league: 'A' },
    { rank: 4, teacherId: '1004', teacherName: 'Dilnoza Rahimova', level: 'Middle', specialization: 'Speaking', activeStudents: 22, overallScore: 88, league: 'B' },
    { rank: 5, teacherId: '1005', teacherName: 'Bobur Mirzaev', level: 'Middle', specialization: 'Grammar', activeStudents: 20, overallScore: 85, league: 'B' },
    { rank: 6, teacherId: '1006', teacherName: 'Shahnoza Alieva', level: 'Junior', specialization: 'General', activeStudents: 18, overallScore: 82, league: 'B' },
];

const chartData = {
    area: [
        { label: '1-hafta', value: 45 },
        { label: '2-hafta', value: 52 },
        { label: '3-hafta', value: 48 },
        { label: '4-hafta', value: 61 },
        { label: '5-hafta', value: 55 },
        { label: '6-hafta', value: 67 },
        { label: '7-hafta', value: 72 },
        { label: '8-hafta', value: 69 },
        { label: '9-hafta', value: 78 },
        { label: '10-hafta', value: 82 },
        { label: '11-hafta', value: 85 },
        { label: '12-hafta', value: 88 },
    ],
    donut: { attendance: 78, homework: 72 },
    skills: [
        { skill: 'Listening (Tinglash)', percentage: 82, students: 14 },
        { skill: 'Speaking (Nutq)', percentage: 75, students: 12 },
        { skill: 'Reading (O\'qish)', percentage: 88, students: 15 },
        { skill: 'Writing (Yozish)', percentage: 70, students: 11 },
        { skill: 'Grammar (Grammatika)', percentage: 85, students: 13 },
    ],
};

router.get('/', (req: Request, res: Response) => {
    const { league } = req.query;
    let filtered = ranking;
    if (league) filtered = filtered.filter(r => r.league === league);
    res.json(filtered);
});

router.get('/charts', (req: Request, res: Response) => {
    res.json(chartData);
});

export default router;