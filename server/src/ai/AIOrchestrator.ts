import { AIContext, AIOrchestrationResult } from './types.js';
import { routerAgent } from './router/RouterAgent.js';
import { getSubAgent } from './subagents/SubAgentRegistry.js';
import { semanticSkillFilter } from './filter/semanticSkillFilter.js';
import { SKILL_REGISTRY, getSkillById } from './skills/registry.js';

export class AIOrchestrator {
    /**
     * TO'LIQ ORKESTRATSIYA PIPELINE
     * 1. Router AI: Niyatni tushunadi va mos kichik agentni tanlaydi (skillsiz)
     * 2. Dinamik Filter: Semantik vektor tahlili orqali eng kerakli 5-10 ta skillni saralaydi
     * 3. Ixtisoslashgan Agent: Faqat o'ziga tegishli 3-4 ta skill bilan javob yaratadi
     */
    public async processMessage(
        messages: Array<{ role: string; content: string }>,
        context: AIContext = {}
    ): Promise<AIOrchestrationResult> {
        const lastUserMessage = [...messages].reverse().find(m => m.role === 'user')?.content || '';

        // 1-QADAM: ROUTER AGENT (Yo'naltiruvchi AI) - Hech qanday skill berilmaydi
        const routerDecision = routerAgent.route(lastUserMessage, context.currentScreen);
        const subAgent = getSubAgent(routerDecision.selectedAgentId);

        // 2-QADAM: DINAMIK SKILL FILTRLASH (Semantic Tool Filtering)
        // Foydalanuvchi so'roviga ko'ra eng yaqin 5-10 ta skillni ajratib oladi
        const subAgentDomain = routerDecision.selectedAgentId.replace('_agent', '');
        const filteredSkills = semanticSkillFilter.filterSkills(lastUserMessage, 6, subAgentDomain);

        // 3-QADAM: SUB-AGENT KONTEKSTI VA FAOL SKILLARNI SHAKLLANTIRISH
        // Kichik agent faqat o'ziga tegishli 3-4 ta skill va filtrdan o'tgan vositalarni ko'radi
        const activeSubAgentSkills = subAgent.skills
            .map(id => getSkillById(id))
            .filter((s): s is NonNullable<typeof s> => s !== undefined);

        const activeSkillsText = activeSubAgentSkills.map((s, idx) => 
            `${idx + 1}. [${s.name}] (${s.id}):\n   - Vazifasi: ${s.summary}\n   - Farqi: ${s.contrast}`
        ).join('\n\n');

        const dynamicallySuggestedSkills = filteredSkills.map((fs, idx) =>
            `${idx + 1}. [${fs.skill.name}] (Moslik: ${Math.round(fs.score * 100)}%): ${fs.skill.summary}`
        ).join('\n');

        const fullSystemPrompt = [
            subAgent.systemPrompt,
            '',
            '================================================================================',
            'SIZNING MAXSUS SKILLARINGIZ (Faqat 3-4 ta ixtisoslashgan asbob):',
            '================================================================================',
            activeSkillsText,
            '',
            '================================================================================',
            'DINAMIK FILTRLANGAN ENG YAQIN VOSITALAR (Qolgan 90%+ skill kontekstdan chiqarildi):',
            '================================================================================',
            dynamicallySuggestedSkills,
            '',
            '================================================================================',
            'FOYDALANUVCHI KONTEKSTI:',
            '================================================================================',
            `- Ekran: ${context.currentScreen || 'Noma\'lum'}`,
            `- Foydalanuvchi roli: ${context.userRole || 'O\'qituvchi'}`,
            `- Ismi: ${context.userName || 'Hurmatli xodim'}`,
            `- Guruhlar: ${(context.groups || []).join(', ') || 'mavjud emas'}`,
            '',
            'KO\'RSATMA:',
            'Faqat o\'zingizning ixtisoslashgan sohangiz doirasida, o\'zbek tilida, aniq, professional va qisqa javob bering.'
        ].join('\n');

        // 4-QADAM: JAVOBNI GENERATSIYA QILISH
        let generatedResponse = '';
        try {
            generatedResponse = await this.callLLM(fullSystemPrompt, messages);
        } catch (error) {
            console.warn('LLM API vaqtincha javob bermadi, fallback javob qaytariladi:', error);
            generatedResponse = this.generateFallbackResponse(subAgent, routerDecision, activeSubAgentSkills, lastUserMessage);
        }

        const totalCatalogCount = SKILL_REGISTRY.length;
        const skillsInContext = activeSubAgentSkills.length;
        const filteredOutCount = totalCatalogCount - skillsInContext;

        return {
            content: generatedResponse,
            router: routerDecision,
            dynamicFilter: {
                topSkills: filteredSkills.map(fs => ({
                    id: fs.skill.id,
                    name: fs.skill.name,
                    score: fs.score,
                    summary: fs.skill.summary
                })),
                totalSkillsInCatalog: totalCatalogCount,
                skillsInContext: skillsInContext,
                filteredOutCount: filteredOutCount,
            },
            activeAgent: {
                id: subAgent.id,
                name: subAgent.name,
                role: subAgent.role,
                assignedSkills: subAgent.skills,
            }
        };
    }

    private async callLLM(systemPrompt: string, messages: Array<{ role: string; content: string }>): Promise<string> {
        const apiKey = process.env.NVIDIA_API_KEY || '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';
        const url = 'https://integrate.api.nvidia.com/v1/chat/completions';

        const payload = {
            model: 'mistralai/mistral-large-4-1t-a52b',
            messages: [
                { role: 'system', content: systemPrompt },
                ...messages.slice(-5)
            ],
            max_tokens: 1024,
            temperature: 0.3
        };

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);

        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
            throw new Error(`LLM API xatosi (${response.status})`);
        }

        const data: any = await response.json();
        return data.choices?.[0]?.message?.content || '';
    }

    private generateFallbackResponse(
        subAgent: any,
        router: any,
        skills: any[],
        prompt: string
    ): string {
        const skillsList = skills.map((s: any) => `• **${s.name}**: ${s.summary}`).join('\n');

        return `Assalomu alaykum! Men **${subAgent.name}**man.\n\n` +
            `🎯 **Yo\'naltiruvchi Router xulosasi:** ${router.reasoning} (Ishonchlilik: ${Math.round(router.confidence * 100)}%)\n\n` +
            `Sizning so\'rovingiz bo\'yicha menga biriktirilgan maxsus skillar:\n${skillsList}\n\n` +
            `So\'rovingiz: "${prompt}"\n\n` +
            `Men ushbu topshiriqni to\'liq bajarishga tayyorman. Savollaringizni berishingiz mumkin.`;
    }
}

export const aiOrchestrator = new AIOrchestrator();
