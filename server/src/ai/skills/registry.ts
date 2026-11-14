import { SkillDefinition } from '../types.js';

/**
 * OPTIMALLASHTIRILGAN SKILLAR KATALOGI
 * Talab: Skillar nomi va tavsifi juda qisqa, aniq va bir-biridan keskin farq qiladi.
 * Har bir sohada aniq 4 tadan yuqori aniqlikdagi skill mavjud.
 */
export const SKILL_REGISTRY: SkillDefinition[] = [
    // -------------------------------------------------------------------------
    // 1. KODER AGENT SKILLARI (Dasturlash, Muhandislik, SQL)
    // -------------------------------------------------------------------------
    {
        id: 'code_debugger',
        name: 'Kod Tuzatuvchi (Debugger)',
        summary: 'Sintaksis, runtime xato, null pointer va stacktrace muammolarini bartaraf etadi.',
        contrast: 'Yangi arxitektura tuzmaydi; faqat singan/ishlamayotgan kodni davolaydi.',
        domain: 'coder',
        keywords: ['error', 'xato', 'bug', 'crash', 'exception', 'tuzat', 'ishlamayapti', 'nosozlik', 'stacktrace', 'fix', 'debug'],
    },
    {
        id: 'code_refactor',
        name: 'Arxitektura Qayta Ishlovchi (Refactor)',
        summary: 'SOLID, DRY va Clean Code prinsiplari asosida kod strukturasini tozalaydi.',
        contrast: 'Funksionallikni o\'zgartirmaydi; faqat kod sifati, o\'qilishi va modularligini oshiradi.',
        domain: 'coder',
        keywords: ['refactor', 'clean code', 'solid', 'dry', 'qayta yoz', 'tozala', 'tartibla', 'optimizatsiya', 'modul'],
    },
    {
        id: 'sql_optimizer',
        name: 'SQL & Database Tezlashtiruvchi',
        summary: 'PostgreSQL/Supabase so\'rovlarini indekslash, EXPLAIN tahlili va sekin so\'rovlarni tezlashtirish.',
        contrast: 'Backend biznes mantiqqa kirmaydi; faqat ma\'lumotlar bazasi jadvallari va querylarni optimallaydi.',
        domain: 'coder',
        keywords: ['sql', 'query', 'postgres', 'supabase', 'database', 'indeks', 'tezlat', 'sekin', 'table', 'migration'],
    },
    {
        id: 'api_designer',
        name: 'API & Socket Arxitektori',
        summary: 'RESTful endpointlar, Socket.io voqealari va payload xavfsizligini loyihalaydi.',
        contrast: 'UI/CSS ga tegmaydi; faqat server-klient aloqa protokollari va shartnomalarini boshqaradi.',
        domain: 'coder',
        keywords: ['api', 'rest', 'endpoint', 'socket', 'websocket', 'route', 'controller', 'payload', 'schema', 'zod'],
    },

    // -------------------------------------------------------------------------
    // 2. MOLIYAVIY AGENT SKILLARI (Oylik, Qarzdorlik, Chegirma, Hisobot)
    // -------------------------------------------------------------------------
    {
        id: 'payroll_calculator',
        name: 'Ish Haqi & KPI Hisoblagich',
        summary: 'O\'qituvchi va xodimlar maoshi, soatlik stavka, dars soatlari va KPI bonuslarini hisoblaydi.',
        contrast: 'O\'quvchi to\'lovlariga qaramaydi; faqat maktab xodimlarining chiqim maoshlarini hisoblaydi.',
        domain: 'finance',
        keywords: ['oylik', 'maosh', 'salary', 'kpi', 'bonus', 'ish haqi', 'stavka', 'soatbay', 'avans', 'hisobla'],
    },
    {
        id: 'debt_recovery_planner',
        name: 'Qarzdorlik & Eslatma Boshqaruvchisi',
        summary: 'To\'lov muddati o\'tgan o\'quvchilar ro\'yxati, jarimalar va bosqichli eslatma jadvalini tuzadi.',
        contrast: 'Umumiy balans bermaydi; qat\'iy ravishda qarzdorlikni undirish va muddatlar bilan ishlaydi.',
        domain: 'finance',
        keywords: ['qarz', 'qarzdorlik', 'debt', 'to\'lov muddati', 'kechikkan', 'eslatma', 'undirish', 'ogohlantirish'],
    },
    {
        id: 'tuition_discount_evaluator',
        name: 'Chegirma & Grant Baholovchi',
        summary: 'Oilaviy, iqtidorli va vaucher chegirmalarining maktab umumiy budjetiga ta\'sirini baholaydi.',
        contrast: 'Oddiy to\'lov qabul qilmaydi; chegirma foizlari va imtiyozlarning rentabelligini tahlil qiladi.',
        domain: 'finance',
        keywords: ['chegirma', 'discount', 'grant', 'vaucher', 'imtiyoz', 'kam ta\'minlangan', 'stipendiya', 'budjet'],
    },
    {
        id: 'financial_report_generator',
        name: 'Moliyaviy Hisobot & Kesh-Flou',
        summary: 'Oylik/choraklik tushum, xarajat, sof foyda va kassa qoldig\'i bo\'yicha yakuniy hisobot tuzadi.',
        contrast: 'Alohida tranzaksiyalarni kiritmaydi; maktabning umumiy moliyaviy barqarorligini ko\'rsatadi.',
        domain: 'finance',
        keywords: ['hisobot', 'moliya', 'foyda', 'zarar', 'tushum', 'xarajat', 'kesh-flou', 'balans', 'kassa', 'statistika'],
    },

    // -------------------------------------------------------------------------
    // 3. SUG'URTA & HUQUQIY AGENT SKILLARI (Polis, Da'vo, Imtiyoz, Muvofiqlik)
    // -------------------------------------------------------------------------
    {
        id: 'policy_contract_verifier',
        name: 'Sug\'urta Polisi & Shartnoma Tekshiruvchi',
        summary: 'O\'quvchi va xodimlar tibbiy/baxtsiz hodisa sug\'urta polislari amal qilish muddati va qamrovini tekshiradi.',
        contrast: 'Puldorlik hisobotini qilmaydi; faqat shartnoma bandlari, qonuniy kuch va muddatlarni nazorat qiladi.',
        domain: 'insurance',
        keywords: ['sug\'urta', 'polis', 'shartnoma', 'insurance', 'policy', 'qamrov', 'muddat', 'kafillik'],
    },
    {
        id: 'claim_risk_assessor',
        name: 'Sug\'urta Da\'vosi & Xatar Baholovchi',
        summary: 'Jarohat, jismoniy zarar yoki favqulodda vaziyatda tovon to\'lovi asosliligi va xatarlarni baholaydi.',
        contrast: 'To\'lovni to\'g\'ridan-to\'g\'ri o\'tkazmaydi; da\'vo hujjatlarini risk va haqiqiylik bo\'yicha tekshiradi.',
        domain: 'insurance',
        keywords: ['da\'vo', 'claim', 'tovon', 'jarohat', 'baxtsiz hodisa', 'xatar', 'kompensatsiya', 'to\'lov talabi'],
    },
    {
        id: 'staff_benefit_calculator',
        name: 'Xodimlar Ijtimoiy Paketi Boshqaruvchisi',
        summary: 'O\'qituvchilarning korporativ tibbiy sug\'urtasi, sanatoriy va sog\'liqni saqlash limitlarini shakllantiradi.',
        contrast: 'Asosiy oylik maoshni hisoblamaydi; faqat nomoddiy va sug\'urtaviy rag\'batlantirish paketlarini boshqaradi.',
        domain: 'insurance',
        keywords: ['benefit', 'ijtimoiy paket', 'tibbiy sug\'urta', 'sanatoriy', 'sog\'liq', 'limiti', 'imtiyozlar'],
    },
    {
        id: 'compliance_auditor',
        name: 'Mehnat & Ta\'lim Qonunchiligi Auditi',
        summary: 'Maktab ichki nizomi, mehnat shartnomalari va sanitariya-gigiyena standartlari muvofiqligini audit qiladi.',
        contrast: 'Kod yozmaydi yoki dars o\'tmaydi; tashkilotning yuridik va litsenziya talablariga javob berishini kuzatadi.',
        domain: 'insurance',
        keywords: ['audit', 'qonunchilik', 'mehnat kodeksi', 'litsenziya', 'standart', 'nizom', 'muvofiqlik', 'yuridik'],
    },

    // -------------------------------------------------------------------------
    // 4. PEDAGOGIK / TA'LIM AGENTI SKILLARI (Dars reja, Baholash, Davomat, Vazifa)
    // -------------------------------------------------------------------------
    {
        id: 'curriculum_planner',
        name: 'O\'quv Dasturi & Silabus Tuzuvchi',
        summary: 'Ingliz tili (CEFR, IELTS) va fanlar bo\'yicha haftalik/oylik dars tematik rejalarini tuzadi.',
        contrast: 'Baholarni tahlil qilmaydi; ta\'lim standarti va dars mavzulari taqvimini loyihalaydi.',
        domain: 'academic',
        keywords: ['dars rejasi', 'silabus', 'mavzu', 'curriculum', 'lesson plan', 'ielts', 'cefr', 'taqvim', 'reja'],
    },
    {
        id: 'grade_analytics',
        name: 'Baholash & O\'zlashtirish Tahlili',
        summary: 'O\'quvchilar test natijalari, GPA reytingi va past o\'zlashtirayotgan mavzularni diagnostika qiladi.',
        contrast: 'Yangi test yaratmaydi; olingan baholarning dinamikasi va statistik tahlilini beradi.',
        domain: 'academic',
        keywords: ['baho', 'natija', 'o\'zlashtirish', 'grade', 'gpa', 'reyting', 'past ball', 'test natijasi', 'dinamika'],
    },
    {
        id: 'attendance_tracker',
        name: 'Davomat Monitoringi & Nazorat',
        summary: 'Guruhlar bo\'yicha dars qoldirish foizini, surunkali kechikuvchilarni va trendlarni aniqlaydi.',
        contrast: 'Maosh yoki to\'lovni hisoblamaydi; faqat darsga qatnashish intizomini tahlil qiladi.',
        domain: 'academic',
        keywords: ['davomat', 'kelmadi', 'kechikdi', 'attendance', 'qatnashish', 'dars qoldirish', 'monitoring'],
    },
    {
        id: 'homework_generator',
        name: 'Uy Vazifasi & Test Generator',
        summary: 'Grammatika, vocabulary va reading ko\'nikmalari bo\'yicha interaktiv topshiriq va testlar generatsiya qiladi.',
        contrast: 'Nazariy dastur tuzmaydi; o\'quvchi yechishi uchun amaliy mashq va topshiriqlar yaratadi.',
        domain: 'academic',
        keywords: ['uy vazifasi', 'homework', 'topshiriq', 'mashq', 'test', 'quiz', 'savollar', 'imtihon', 'task'],
    },
];

export function getSkillById(id: string): SkillDefinition | undefined {
    return SKILL_REGISTRY.find(s => s.id === id);
}

export function getSkillsByDomain(domain: string): SkillDefinition[] {
    return SKILL_REGISTRY.filter(s => s.domain === domain);
}
