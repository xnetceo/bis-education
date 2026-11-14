import { SkillDefinition, FilteredSkill } from '../types.js';
import { SKILL_REGISTRY } from '../skills/registry.js';

/**
 * DINAMIK SKILL YUKLASH (DYNAMIC TOOL FILTERING)
 * Semantik o'xshashlik (Embeddings / Cosine Vector Similarity) orqali
 * barcha skillar ichidan eng yaqin va zarur 5-10 ta skillni saralab oladi.
 * Ishlamaydigan, keraksiz skillar kontekstga umuman kiritilmaydi.
 */
export class SemanticSkillFilter {
    private skillVectors: Map<string, Map<string, number>> = new Map();
    private vocabulary: Set<string> = new Set();

    constructor() {
        this.indexSkills();
    }

    /**
     * Barcha skillarni semantik vektor fazosida indekslaydi
     */
    private indexSkills(): void {
        for (const skill of SKILL_REGISTRY) {
            const tokens = this.extractTokens(
                ${skill.name}    
            );
            
            const tfMap = new Map<string, number>();
            for (const token of tokens) {
                this.vocabulary.add(token);
                tfMap.set(token, (tfMap.get(token) || 0) + 1);
            }

            // Keywordlarga yuqori vazn (weight) berish
            for (const kw of skill.keywords) {
                const kwTokens = this.extractTokens(kw);
                for (const t of kwTokens) {
                    tfMap.set(t, (tfMap.get(t) || 0) + 3);
                }
            }

            this.skillVectors.set(skill.id, tfMap);
        }
    }

    /**
     * Matnni tozalab, tokenlarga (unigram va bigram) ajratadi
     */
    private extractTokens(text: string): string[] {
        const clean = text
            .toLowerCase()
            .replace(/['’]/g, '')
            .replace(/[^a-z0-9а-яёўқғҳ\s]/gi, ' ');

        const words = clean.split(/\s+/).filter(w => w.length >= 2);
        const tokens: string[] = [...words];

        // Bigram qo'shish (iboralar uchun: 'clean code', 'ish haqi', 'lesson plan')
        for (let i = 0; i < words.length - 1; i++) {
            tokens.push(${words[i]}_);
        }

        return tokens;
    }

    /**
     * Kosinus o'xshashligi (Cosine Similarity) ni hisoblaydi
     */
    private computeCosineSimilarity(queryVector: Map<string, number>, docVector: Map<string, number>): number {
        let dotProduct = 0;
        let queryNorm = 0;
        let docNorm = 0;

        for (const [term, weight] of queryVector) {
            queryNorm += weight * weight;
            if (docVector.has(term)) {
                dotProduct += weight * (docVector.get(term) || 0);
            }
        }

        for (const [, weight] of docVector) {
            docNorm += weight * weight;
        }

        if (queryNorm === 0 || docNorm === 0) return 0;
        return dotProduct / (Math.sqrt(queryNorm) * Math.sqrt(docNorm));
    }

    /**
     * Foydalanuvchi so'roviga qarab eng mos 5-10 ta skillni dinamik filtrlaydi
     * @param query Foydalanuvchi yozgan gap
     * @param topK Qaytarilishi kerak bo'lgan maksimal skillar soni (5-10 oralig'ida)
     * @param preferredDomain Router tanlagan domenni ustuvor qilish (ixtiyoriy)
     */
    public filterSkills(query: string, topK: number = 7, preferredDomain?: string): FilteredSkill[] {
        const boundedTopK = Math.max(5, Math.min(10, topK)); // 5 tadan kam emas, 10 tadan ko'p emas
        const queryTokens = this.extractTokens(query);

        const queryVector = new Map<string, number>();
        for (const token of queryTokens) {
            queryVector.set(token, (queryVector.get(token) || 0) + 1);
        }

        const scoredSkills: FilteredSkill[] = [];

        for (const skill of SKILL_REGISTRY) {
            const docVector = this.skillVectors.get(skill.id) || new Map();
            let score = this.computeCosineSimilarity(queryVector, docVector);

            // Agar Router ushbu agent domenini tanlagan bo'lsa, mos soha skillariga bonus beriladi
            if (preferredDomain && skill.domain === preferredDomain) {
                score += 0.25;
            }

            // Aniq kalit so'z to'g'ridan-to'g'ri uchrasa qo'shimcha aniqlik bonusi
            for (const kw of skill.keywords) {
                if (query.toLowerCase().includes(kw.toLowerCase())) {
                    score += 0.15;
                    break;
                }
            }

            scoredSkills.push({
                skill,
                score: Math.min(1.0, Math.round(score * 100) / 100),
                relevanceReason: score > 0.3
                    ? ${skill.name} so'rovdagi niyatga to'liq mos keldi
                    : Umumiy yordamchi vosita sifatida tavsiya etildi
            });
        }

        // Yuqori ball bo'yicha saralash va faqat TOP K ta skillni qoldirish
        scoredSkills.sort((a, b) => b.score - a.score);
        return scoredSkills.slice(0, boundedTopK);
    }
}

export const semanticSkillFilter = new SemanticSkillFilter();
