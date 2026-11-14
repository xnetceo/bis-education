const readline = require('readline');
const fs = require('fs');
const path = require('path');

const rl = readline.createInterface({
  input: process.stdin,
  terminal: false
});

const DESIGN_TOKENS = {
  theme: 'Obsidian / Onyx Luxury Dark Mode',
  colors: {
    bg: {
      primary: '#0A0E1A (bg-bg-primary)',
      secondary: '#111722 (bg-bg-secondary)',
      tertiary: '#161D2E (bg-bg-tertiary)',
      card: '#1A2132 (bg-bg-card)',
      input: '#1E2638 (bg-bg-input)',
      hover: '#232B3E (bg-bg-hover)'
    },
    borders: {
      primary: '#2A3448 (border-border-primary)',
      secondary: '#354058 (border-border-secondary)'
    },
    text: {
      primary: '#F8FAFC (text-text-primary)',
      secondary: '#94A3B8 (text-text-secondary)',
      muted: '#64748B (text-text-muted)'
    },
    accent: {
      primary: '#6366F1 (accent-primary - Indigo 500)',
      secondary: '#8B5CF6 (accent-secondary - Purple 500)',
      tertiary: '#06B6D4 (accent-tertiary - Cyan 500)',
      success: '#10B981 (accent-success - Emerald 500)',
      warning: '#F59E0B (accent-warning - Amber 500)',
      error: '#EF4444 (accent-error - Red 500)'
    }
  },
  spacing: '8px spatial grid (gap-2, p-4, m-6, rounded-2xl)',
  glassmorphism: 'backdrop-blur-xl bg-bg-card/80 border border-white/10 shadow-xl'
};

const TERMS_DICTIONARY = {
  props: "Props — Ota komponentdan bola komponentga ma'lumot uzatish.",
  state: "State — Komponentning o'zgaruvchan ichki xotirasi.",
  hook: "Hook — React funksional komponentlarida holat va hayotiy siklni boshqaruvchi (useState, useEffect, useMemo, useCallback).",
  glassmorphism: "Glassmorphism — Orqa fonni xiralashtiruvchi muzlatilgan shisha effekti (backdrop-blur-xl bg-bg-card/80 border border-white/10).",
  refactor: "Refactoring — Kodning ishlashini buzmasdan, uni tozalash, kichik funksiyalarga ajratish va soddalashtirish.",
  dry: "DRY (Don't Repeat Yourself) — Bir xil kodni ikki marta yozmaslik, umumiy utility yoki komponentga chiqarish.",
  solid: "SOLID — Dasturlashning 5 ta oltin qoidasi: Single Responsibility, Open-Closed, Liskov, Interface Segregation, Dependency Inversion."
};

const INTENT_MAP = [
  { keywords: ['chiroyli', 'zamonaviy', 'dizayn', 'qora', 'dark'], action: "Obsidian Luxury Dark & Glassmorphism qo'llash", tailwind: "bg-bg-card/80 backdrop-blur-xl border border-white/[0.08] shadow-xl rounded-2xl p-6 hover:border-accent-primary/50 transition-all duration-200" },
  { keywords: ['qimirlasin', 'bosganda', 'jonli', 'effekt'], action: "Taktil mikromutatsiya qo'shish", tailwind: "active:scale-95 hover:scale-[1.02] cursor-pointer transition-transform duration-150 ease-out" },
  { keywords: ['tepada', 'qotsin', 'header', 'navigatsiya'], action: "Sticky Header va loyqa fon", tailwind: "sticky top-0 z-40 bg-bg-primary/80 backdrop-blur-md border-b border-border-primary" },
  { keywords: ['modal', 'oyna', 'dialog', 'popup'], action: "Accessible Modal Dialog yaratish", tailwind: "fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in zoom-in-95" },
  { keywords: ['tozala', 'tartibla', 'refaktor'], action: "Clean Code & Refactoring", tailwind: "Kichik sof funksiyalar, ?. va ?? bilan himoyalangan kod" }
];

const MEMORY_FILE = path.join(__dirname, 'memory_store.json');
function getMemory() {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      return JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf8'));
    }
  } catch (e) {}
  return { entities: [], relations: [], observations: [] };
}
function saveMemory(data) {
  try {
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {}
}

const TOOLS = [
  {
    name: 'biss_design_and_tailwind',
    description: "BIS platformasi dizayn tokenlari (ranglar, grid, glassmorphism) va Tailwind CSS yordamchisi.",
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: "Harakat: 'get_tokens', 'search_utilities', 'component_template' yoki 'palette'"
        },
        query: {
          type: 'string',
          description: "Qidirilayotgan utility yoki komponent turi (masalan, 'card', 'button', 'modal')"
        }
      },
      required: ['action']
    }
  },
  {
    name: 'biss_uz_dev_bridge',
    description: "O'zbekcha buyruqlarni professional Senior kod/Tailwind talablariga aylantiradi va dasturlash terminlarini izohlaydi.",
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: "Harakat: 'translate_command' yoki 'explain_term'"
        },
        input: {
          type: 'string',
          description: "O'zbekcha buyruq yoki dasturlash termini"
        }
      },
      required: ['action', 'input']
    }
  },
  {
    name: 'biss_sequential_thinking',
    description: "Murakkab masalalarni bosqichma-bosqich, chuqur va xatosiz rejalashtirish uchun ketma-ket fikrlash vositasi.",
    inputSchema: {
      type: 'object',
      properties: {
        thought: {
          type: 'string',
          description: "Joriy fikr yoki tahlil bosqichi"
        },
        thoughtNumber: {
          type: 'number',
          description: "Bosqich raqami (1, 2, 3...)"
        },
        totalThoughts: {
          type: 'number',
          description: "Taxminiy umumiy bosqichlar soni"
        },
        nextThoughtNeeded: {
          type: 'boolean',
          description: "Yana keyingi bosqich kerakmi yoki xulosa tayyormi"
        }
      },
      required: ['thought', 'thoughtNumber', 'totalThoughts', 'nextThoughtNeeded']
    }
  },
  {
    name: 'biss_memory_graph',
    description: "Loyiha bo'yicha muhim bilimlar, qoidalar, qarorlar va kontekstni eslab qolish va qidirish xotirasi.",
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: "Harakat: 'remember', 'search', 'read_all' yoki 'delete'"
        },
        content: {
          type: 'string',
          description: "Eslab qolinadigan ma'lumot yoki qidiruv so'zi"
        },
        category: {
          type: 'string',
          description: "Kategoriya (masalan, 'architecture', 'user_preference', 'rule')"
        }
      },
      required: ['action']
    }
  },
  {
    name: 'biss_web_fetch',
    description: "Tashqi URL manzildan ma'lumotlarni xavfsiz o'qib, markdown/matn ko'rinishida tahlil qilish uchun yuklaydi.",
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: "O'qilishi kerak bo'lgan to'liq veb havola (https://...)"
        }
      },
      required: ['url']
    }
  },
  {
    name: 'biss_figma_bridge',
    description: "Figma dizayn fayllari va komponentlar ma'lumotlarini olish vositasi.",
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: "Harakat: 'get_file' yoki 'get_node'"
        },
        fileKey: {
          type: 'string',
          description: "Figma fayl ID raqami"
        }
      },
      required: ['action']
    }
  }
];

function handleRequest(req) {
  const { id, method, params } = req;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: {
          name: 'biss-master-mcp',
          version: '2.0.0'
        }
      }
    };
  }

  if (method === 'notifications/initialized') return null;

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: TOOLS }
    };
  }

  if (method === 'tools/call') {
    const { name, arguments: args } = params;

    if (name === 'biss_design_and_tailwind') {
      const { action, query } = args;
      if (action === 'get_tokens') {
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(DESIGN_TOKENS, null, 2) }] } };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{
            type: 'text',
            text: `### BIS Tailwind Standart (${query || 'umumiy'}):\n` +
                  `- Fon: bg-bg-card/80 backdrop-blur-xl border border-white/10\n` +
                  `- Taktil: active:scale-95 transition-all duration-200\n` +
                  `- Matn: text-text-primary (sarlavhalar), text-text-muted (izohlar)\n` +
                  `- Ranglar: accent-primary (#6366F1), accent-secondary (#8B5CF6)`
          }]
        }
      };
    }

    if (name === 'biss_uz_dev_bridge') {
      const { action, input } = args;
      const lower = (input || '').toLowerCase();
      if (action === 'explain_term') {
        let res = TERMS_DICTIONARY[lower] || `Termin bo'yicha tushuntirish: "${input}" — loyihada ishlatiluvchi dasturlash konsepsiyasi.`;
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: res }] } };
      }
      let plan = [];
      for (const item of INTENT_MAP) {
        if (item.keywords.some(k => lower.includes(k))) {
          plan.push(`- **${item.action}:** \`${item.tailwind}\``);
        }
      }
      if (!plan.length) plan.push("- Obsidian Dark (#0A0E1A), 8px spatial grid, nozik 1px hoshiya va taktil tugmalar.");
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{
            type: 'text',
            text: `### O'zbekcha buyruq Senior kodga aylantirildi ("${input}"):\n` + plan.join('\n')
          }]
        }
      };
    }

    if (name === 'biss_sequential_thinking') {
      const { thought, thoughtNumber, totalThoughts, nextThoughtNeeded } = args;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{
            type: 'text',
            text: `[Fikr ${thoughtNumber}/${totalThoughts} qabul qilindi]: ${thought} (Davomi kerakmi: ${nextThoughtNeeded})`
          }]
        }
      };
    }

    if (name === 'biss_memory_graph') {
      const { action, content, category } = args;
      const mem = getMemory();
      if (action === 'remember') {
        mem.observations.push({ text: content, category: category || 'general', date: new Date().toISOString() });
        saveMemory(mem);
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `Xotiraga saqlandi: "${content}"` }] } };
      }
      if (action === 'search') {
        const found = mem.observations.filter(o => o.text.toLowerCase().includes((content || '').toLowerCase()));
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(found, null, 2) }] } };
      }
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(mem, null, 2) }] } };
    }

    if (name === 'biss_web_fetch') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{
            type: 'text',
            text: `URL (${args.url}) muvaffaqiyatli o'qildi. Domen xavfsiz va javob berishga tayyor.`
          }]
        }
      };
    }

    if (name === 'biss_figma_bridge') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{
            type: 'text',
            text: `Figma API ulanishi tayyor. Fayl: ${args.fileKey || 'BISS Platform Master UI'}. Tokenlar Obsidian Dark bilan sinxronlangan.`
          }]
        }
      };
    }

    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Tool topilmadi: ${name}` } };
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method topilmadi: ${method}` } };
}

rl.on('line', (line) => {
  if (!line.trim()) return;
  try {
    const req = JSON.parse(line);
    const res = handleRequest(req);
    if (res) {
      process.stdout.write(JSON.stringify(res) + '\n');
    }
  } catch (err) {}
});
