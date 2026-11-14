import { RouterDecision } from '../types.js';
import { SUB_AGENTS } from '../subagents/SubAgentRegistry.js';

/**
 * ASOSIY YO'NALTIRUVCHI (ROUTER) AGENT
 * Qat'iy qoida: Unga hech qanday skillar yoki tool schema berilmaydi!
 * Faqat umumiy yo'riqnoma (meta-prompt) va agentlar ro'yxati beriladi.
 * Vazifasi: Foydalanuvchi gapini tahlil qilib, mos Sub-Agentga yo'naltirish.
 */
export class RouterAgent {
    public readonly name = 'BIS Master Router AI';
    
    // Router AI uchun umumiy yo'riqnoma (hech qanday skillar kiritilmagan)
    public readonly metaInstructions = 
SIZ BIS PLATFORMASINING ASOSIY YO'NALTIRUVCHI (ROUTER) SUN'IY INTELLEKTISIZ.

SIZNING VAZIFANGIZ:
Foydalanuvchi qanday tilda (o'zbek, rus, ingliz) yozishidan qat'i nazar, uning asl niyatini tushunish
va uni quyidagi 4 ta maxsus ixtisoslashgan kichik agentlardan biriga yo'naltirish:

1. coder_agent:
   - Dasturlash, xatoliklar (bug/crash), SQL so'rovlari, API, frontend/backend kod masalalari.
2. finance_agent:
   - O'qituvchilar maoshi, oylik hisob-kitob, to'lovlar, qarzdorliklar, grant/chegirmalar, kassa hisoboti.
3. insurance_agent:
   - Sug'urta polislari, da'volar, baxtsiz hodisa tovoni, xodimlar tibbiy paketi, mehnat qonunchiligi/audit.
4. academic_agent:
   - Dars rejalari, silabus, baholar tahlili, o'quvchilar reytingi, davomat monitoringi, uy vazifalari.

SIZGA HECH QANDAY KOD YOZISH YOKI TOOL ISHLATISH RUXSATI BERILMAGAN.
Faqat niyatni aniqlab, to'g'ri agent ID sini tanlaysiz.
.trim();

    /**
     * Foydalanuvchi so'rovini tahlil qilib yo'naltiruvchi qaror chiqaradi
     */
    public route(userPrompt: string, screenContext?: string): RouterDecision {
        const text = userPrompt.toLowerCase();

        // 1. Koder Agent signallari
        const coderSignals = [
            'kod', 'code', 'bug', 'xato', 'error', 'ishlamayapti', 'crash', 'sql', 'query',
            'database', 'supabase', 'postgres', 'api', 'endpoint', 'refactor', 'typescript',
            'react', 'tailwind', 'component', 'server', 'socket', 'node', 'deploy'
        ];

        // 2. Moliyaviy Agent signallari
        const financeSignals = [
            'oylik', 'maosh', 'salary', 'ish haqi', 'bonus', 'kpi', 'qarz', 'qarzdor',
            'to\'lov', 'hisobot', 'pul', 'kassa', 'balans', 'chegirma', 'discount', 'grant',
            'kesh', 'statistika', 'daromad', 'xarajat', 'summa', 'so\'m'
        ];

        // 3. Sug'urta & Huquqiy Agent signallari
        const insuranceSignals = [
            'sug\'urta', 'polis', 'insurance', 'policy', 'tovon', 'da\'vo', 'claim',
            'kompensatsiya', 'jarohat', 'baxtsiz hodisa', 'ijtimoiy paket', 'benefit',
            'tibbiy sug\'urta', 'sanatoriy', 'mehnat kodeksi', 'litsenziya', 'audit', 'yuridik'
        ];

        // 4. Pedagogik / Ta'lim Agenti signallari
        const academicSignals = [
            'dars', 'dars rejasi', 'reja', 'mavzu', 'silabus', 'lesson plan', 'curriculum',
            'baho', 'grade', 'ball', 'o\'zlashtirish', 'gpa', 'reyting', 'davomat', 'kelmadi',
            'kechikdi', 'attendance', 'uy vazifasi', 'homework', 'topshiriq', 'test', 'quiz'
        ];

        let scores: Record<string, number> = {
            coder_agent: 0,
            finance_agent: 0,
            insurance_agent: 0,
            academic_agent: 0,
        };

        const countMatches = (signals: string[]): number => {
            let count = 0;
            for (const sig of signals) {
                if (text.includes(sig)) {
                    count += sig.includes(' ') ? 3 : 1; // ko'p so'zli birikmalarga ko'proq vazn
                }
            }
            return count;
        };

        scores.coder_agent = countMatches(coderSignals);
        scores.finance_agent = countMatches(financeSignals);
        scores.insurance_agent = countMatches(insuranceSignals);
        scores.academic_agent = countMatches(academicSignals);

        // Ekran kontekstidan qo'shimcha yordam
        if (screenContext) {
            if (screenContext.includes('finance') || screenContext.includes('payment')) scores.finance_agent += 1.5;
            if (screenContext.includes('timetable') || screenContext.includes('journal')) scores.academic_agent += 1.5;
            if (screenContext.includes('dev') || screenContext.includes('code')) scores.coder_agent += 1.5;
        }

        // Eng yuqori ball to'plagan agentni tanlash
        let topAgentId = 'academic_agent';
        let maxScore = -1;

        for (const [agentId, score] of Object.entries(scores)) {
            if (score > maxScore) {
                maxScore = score;
                topAgentId = agentId;
            }
        }

        const agentDef = SUB_AGENTS[topAgentId];
        const confidence = maxScore > 0 ? Math.min(0.98, 0.65 + maxScore * 0.08) : 0.60;

        let reasoning = '';
        if (topAgentId === 'coder_agent') {
            reasoning = 'So\'rov texnik dasturlash, kod xatosi yoki arxitekturaga taalluqli deb topildi.';
        } else if (topAgentId === 'finance_agent') {
            reasoning = 'So\'rov oylik maosh, qarzdorliklar, to\'lovlar yoki moliyaviy hisobotga tegishli deb topildi.';
        } else if (topAgentId === 'insurance_agent') {
            reasoning = 'So\'rov sug\'urta polislari, tovon to\'lovlari, xodimlar imtiyozlari yoki huquqiy auditga oid deb topildi.';
        } else {
            reasoning = 'So\'rov o\'quv jarayoni, dars rejalari, davomat yoki o\'quvchilar baholariga tegishli deb topildi.';
        }

        return {
            selectedAgentId: topAgentId,
            agentName: agentDef.name,
            confidence: Math.round(confidence * 100) / 100,
            reasoning,
            extractedIntent: userPrompt.slice(0, 100),
        };
    }
}

export const routerAgent = new RouterAgent();
