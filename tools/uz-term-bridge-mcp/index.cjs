const readline = require('readline');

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
      secondary: '#CBD5E1 (text-text-secondary)',
      muted: '#7C8BA1 (text-text-muted)',
      inverse: '#0A0E1A (text-text-inverse)'
    },
    accent: {
      primary: '#6366F1 (accent-primary / Indigo)',
      secondary: '#8B5CF6 (accent-secondary / Purple)',
      success: '#10B981 (accent-success / Green)',
      warning: '#F59E0B (accent-warning / Amber)',
      error: '#EF4444 (accent-error / Red)'
    }
  },
  effects: {
    glassmorphism: 'backdrop-blur-xl bg-bg-card/80 border border-white/[0.08] shadow-xl',
    glow: 'shadow-[0_0_20px_rgba(99,102,241,0.3)]',
    card_hover: 'hover:border-accent-primary/50 hover:shadow-lg transition-all duration-200',
    button_active: 'active:scale-95 transition-transform duration-150'
  }
};

const TERMS_DICTIONARY = {
  props: "Props (Parametrlar) — Ota komponentdan bola komponentga ma'lumot uzatish yo'li (masalan: <Card title='BIS' />).",
  state: "State (Holat) — Komponentning o'zgaruvchan ichki xotirasi (masalan: const [open, setOpen] = useState(false)).",
  hook: "Hook (Guk) — React funksional komponentlarida holat va lifecycle boshqarish funksiyalari (useState, useEffect, useMemo, useCallback).",
  glassmorphism: "Glassmorphism — Orqa fonni xiralashtiruvchi muzlatilgan shisha effekti (backdrop-blur-xl bg-bg-card/80 border border-white/10).",
  refactor: "Refactoring — Kodning ishlashini buzmasdan, uni tozalash, kichik funksiyalarga ajratish va soddalashtirish.",
  breakpoints: "Breakpoints — Har xil ekran o'lchamlari (sm: 640px, md: 768px, lg: 1024px, xl: 1280px).",
  skeleton: "Skeleton Loader — Yuklanish paytida aylanuvchi doira o'rniga bloklarning miltillovchi xira kulrang silueti (animate-pulse).",
  toast: "Toast — Ekranning burchagida 3 soniyaga chiqib o'chadigan muvaffaqiyat yoki xatolik xabarnomasi.",
  dry: "DRY (Don't Repeat Yourself) — Bir xil kodni ikki marta yozmaslik, umumiy funksiya yoki komponentga chiqarish.",
  solid: "SOLID — Dasturlashning 5 ta oltin qoidasi: Har bir modul bitta vazifani bajarsin, kengaytirishga ochiq bo'lsin."
};

const INTENT_MAP = [
  {
    keywords: ['chiroyli', 'zamonaviy', 'dizayn', 'gozal', 'qora', 'dark'],
    action: "Obsidian Luxury Dark & Glassmorphism qo'llash",
    tailwind: "bg-bg-card/80 backdrop-blur-xl border border-white/[0.08] shadow-xl rounded-2xl p-6 hover:border-accent-primary/50 transition-all duration-200",
    guideline: "Faqat loyihaning CSS tokenlaridan foydalaning (bg-bg-card, text-text-primary, border-border-primary)."
  },
  {
    keywords: ['qimirlasin', 'bosganda', 'jonli', 'effekt', 'bosilish'],
    action: "Taktil mikromutatsiya (Micro-interaction) qo'shish",
    tailwind: "active:scale-95 hover:scale-[1.02] cursor-pointer transition-transform duration-150 ease-out",
    guideline: "Tugma va bosiluvchi kartalarga active:scale-95 bering."
  },
  {
    keywords: ['tepada', 'qotsin', 'qotib', 'header', 'navigatsiya'],
    action: "Sticky Header va loyqa fon qo'llash",
    tailwind: "sticky top-0 z-40 bg-bg-primary/80 backdrop-blur-md border-b border-border-primary",
    guideline: "Skroll qilinganda tepada qotib turishi uchun sticky top-0 z-40 qo'ying."
  },
  {
    keywords: ['xira', 'orqasi', 'fon', 'blur'],
    action: "Backdrop Blur qo'llash",
    tailwind: "backdrop-blur-xl bg-black/60 fixed inset-0 z-50",
    guideline: "Modal yoki menyu orqasini to'liq xira qilish."
  },
  {
    keywords: ['modal', 'oyna', 'dialog', 'popup'],
    action: "Accessible Modal Dialog yaratish",
    tailwind: "fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in zoom-in-95 duration-200",
    guideline: "Escape tugmasida yopilishi va tashqarisi bosilganda yopilishini ta'minlang."
  },
  {
    keywords: ['tozala', 'tartibla', 'refaktor', 'chiroyli kod'],
    action: "Clean Code & Refactoring",
    tailwind: "Takroriy klasslarni @apply bilan birlashtirish yoki kichik komponentlarga ajratish",
    guideline: "30 qatordan oshgan funksiyalarni maydalang, ?. va ?? qo'ying."
  },
  {
    keywords: ['xato', 'qizil', 'ogohlantir', 'tekshir'],
    action: "Xatolik ko'rsatish va Form Validation",
    tailwind: "border-accent-error/60 bg-accent-error/10 text-accent-error text-xs font-medium px-3 py-1.5 rounded-lg",
    guideline: "Xatolikni xushmuomala qilib foydalanuvchiga ko'rsating."
  },
  {
    keywords: ['kutish', 'skelet', 'loading', 'aylanmasin'],
    action: "Skeleton Pulse Loader qo'yish",
    tailwind: "animate-pulse bg-bg-hover rounded-xl h-10 w-full",
    guideline: "Yuklanish vaqtida aylanuvchi doira o'rniga skelet ko'rsating."
  },
  {
    keywords: ['telefon', 'mobil', 'moslashtir', 'responsive'],
    action: "Mobile-First moslashuvchanlik",
    tailwind: "flex flex-col md:flex-row gap-4 p-4 md:p-6",
    guideline: "Dastlab mobil uchun qulay qiling, so'ng md: va lg: qo'shing."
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
          name: 'uz-term-bridge',
          version: '1.0.0'
        }
      }
    };
  }

  if (method === 'notifications/initialized') {
    return null;
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: [
          {
            name: 'translate_uzbek_dev_command',
            description: "O'zbek tilidagi oddiy so'zlashuv buyruqlarini (masalan, 'chiroyli qil', 'bosganda qimirlasin', 'modal och') professional Senior darajadagi Tailwind CSS va toza kod arxitekturasiga o'girib beradi.",
            inputSchema: {
              type: 'object',
              properties: {
                command: {
                  type: 'string',
                  description: "Foydalanuvchi bergan o'zbekcha buyruq yoki ibora"
                }
              },
              required: ['command']
            }
          },
          {
            name: 'search_programming_terms',
            description: "Dasturlash terminlarini (Props, State, Hook, Glassmorphism, Breakpoints, Refactoring, Skeleton Loader) oddiy va tushunarli o'zbek tilida izohlab beradi.",
            inputSchema: {
              type: 'object',
              properties: {
                term: {
                  type: 'string',
                  description: "Qidirilayotgan dasturlash termini"
                }
              },
              required: ['term']
            }
          },
          {
            name: 'get_biss_design_tokens',
            description: "BIS Teacher platformasida o'rnatilgan rasmiy dizayn tokenlari (fonlar, matn ranglari, hoshiyalar, aksentlar va radiuslar)ni qaytaradi.",
            inputSchema: {
              type: 'object',
              properties: {
                category: {
                  type: 'string',
                  description: "Kategoriya: all, colors, borders, typography yoki layout"
                }
              }
            }
          }
        ]
      }
    };
  }

  if (method === 'tools/call') {
    const { name, arguments: args } = params;

    if (name === 'get_biss_design_tokens') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{
            type: 'text',
            text: JSON.stringify(DESIGN_TOKENS, null, 2)
          }]
        }
      };
    }

    if (name === 'search_programming_terms') {
      const query = (args?.term || '').toLowerCase().trim();
      let matched = [];
      for (const [key, desc] of Object.entries(TERMS_DICTIONARY)) {
        if (key.includes(query) || query.includes(key) || desc.toLowerCase().includes(query)) {
          matched.push(desc);
        }
      }
      const responseText = matched.length > 0 
        ? matched.join('\n\n') 
        : `Termin topilmadi: "${query}". Mavjud terminlar: ${Object.keys(TERMS_DICTIONARY).join(', ')}`;

      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: responseText }]
        }
      };
    }

    if (name === 'translate_uzbek_dev_command') {
      const cmd = (args?.command || '').toLowerCase();
      let matchedPlans = [];

      for (const item of INTENT_MAP) {
        if (item.keywords.some(k => cmd.includes(k))) {
          matchedPlans.push(`### Harakat: ${item.action}\n- **Tailwind klasslar:** \`${item.tailwind}\`\n- **Qoida:** ${item.guideline}`);
        }
      }

      if (matchedPlans.length === 0) {
        matchedPlans.push("Umumiy qoida: Obsidian Dark (#0A0E1A), 8px spatial grid, nozik 1px hoshiya va taktil tugmalar (active:scale-95) qo'llansin.");
      }

      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{
            type: 'text',
            text: `## O'zbekcha Buyruq Tahlili: "${args?.command}"\n\n` + matchedPlans.join('\n\n')
          }]
        }
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Tool topilmadi: ${name}` }
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` }
  };
}

rl.on('line', (line) => {
  if (!line.trim()) return;
  try {
    const req = JSON.parse(line);
    const res = handleRequest(req);
    if (res) {
      process.stdout.write(JSON.stringify(res) + '\n');
    }
  } catch (err) {
    // ignore parse errors
  }
});
