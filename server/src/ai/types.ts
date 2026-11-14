export type DomainCategory = 'coder' | 'finance' | 'insurance' | 'academic' | 'system';

export interface SkillDefinition {
    id: string;
    name: string;
    summary: string;     // Ultra-qisqa 1 qatorlik ta'rif (maks. 15-20 so'z)
    contrast: string;    // Boshqa skillardan keskin farqlash qoidasi (qachon ishlatiladi, qachon yo'q)
    domain: DomainCategory;
    keywords: string[];  // Semantik qidiruv va embedding uchun kalit so'zlar (UZ, EN, RU)
    vector?: number[];
}

export interface SubAgentDefinition {
    id: string;
    name: string;
    role: string;
    description: string;
    systemPrompt: string;
    skills: string[];    // Faqat 3-4 ta tegishli skill ID lari
}

export interface RouterDecision {
    selectedAgentId: string;
    agentName: string;
    confidence: number;  // 0.0 - 1.0 oralig'ida
    reasoning: string;   // Nega aynan shu agent tanlangani sababi
    extractedIntent: string;
}

export interface FilteredSkill {
    skill: SkillDefinition;
    score: number;       // Semantik o'xshashlik koeffitsienti (0.0 - 1.0)
    relevanceReason: string;
}

export interface AIContext {
    currentScreen?: string;
    userRole?: string;
    userName?: string;
    groups?: string[];
    genericStats?: Record<string, any>;
}

export interface AIOrchestrationResult {
    content: string;
    router: RouterDecision;
    dynamicFilter: {
        topSkills: Array<{ id: string; name: string; score: number; summary: string }>;
        totalSkillsInCatalog: number;
        skillsInContext: number;
        filteredOutCount: number;
    };
    activeAgent: {
        id: string;
        name: string;
        role: string;
        assignedSkills: string[];
    };
}
