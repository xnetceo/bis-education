/**
 * Pure Agent utilities for BIS Education Autonomous Workspace Agent:
 * - Screen-aware mission builder (tailored to current route & active group)
 * - Workspace route resolver (Uzbek/English natural command -> app route)
 * - Tool impact classifier & approval gating logic
 * - Contextual follow-up suggestion builder after tool execution
 */

export interface AgentMission {
  id: string;
  title: string;
  subtitle: string;
  prompt: string;
  icon: 'plan' | 'risk' | 'chat' | 'homework' | 'book' | 'attendance' | 'finance';
}

export interface WorkspaceRouteResolution {
  path: string;
  labelUz: string;
  sectionKey: string;
}

export type ToolImpactTier = 'read' | 'ui' | 'write_internal' | 'write_external';

export interface ActiveGroupLite {
  id?: string;
  name?: string;
  unit?: string;
  unitCode?: string;
  bookTitle?: string;
}

const ROUTE_MAPPINGS: Array<{
  sectionKey: string;
  path: string;
  labelUz: string;
  patterns: RegExp[];
}> = [
  {
    sectionKey: 'home',
    path: '/app/home',
    labelUz: 'Bosh sahifa',
    patterns: [/\b(bosh\s*sahifa|asosiy|home|dashboard)\b/i],
  },
  {
    sectionKey: 'my-lessons',
    path: '/app/my-lessons',
    labelUz: 'Darslarim',
    patterns: [/\b(darslarim|my[\s-]?lessons|dars\s*reja|unitlar)\b/i],
  },
  {
    sectionKey: 'journal',
    path: '/app/journal',
    labelUz: 'Jurnal',
    patterns: [/\b(jurnal|davomat|journal|attendance)\b/i],
  },
  {
    sectionKey: 'homework',
    path: '/app/homework',
    labelUz: 'Uyga vazifalar',
    patterns: [/\b(uyga\s*vazifa\w*|vazifa\w*|homework)\b/i],
  },
  {
    sectionKey: 'timetable',
    path: '/app/timetable',
    labelUz: 'Dars jadvali',
    patterns: [/\b(jadval|dars\s*jadval\w*|timetable|schedule)\b/i],
  },
  {
    sectionKey: 'lessons',
    path: '/app/lessons',
    labelUz: 'Kutubxona',
    patterns: [/\b(kutubxona|library|darsliklar|kitoblar)\b/i],
  },
  {
    sectionKey: 'groups',
    path: '/app/students/groups',
    labelUz: 'Guruhlar',
    patterns: [/\b(guruhlar|groups)\b/i],
  },
  {
    sectionKey: 'students',
    path: '/app/students/list',
    labelUz: "O'quvchilar",
    patterns: [/\b(o['’`]?quvchilar|oquvchilar|students|red\s*list)\b/i],
  },
  {
    sectionKey: 'finance-debtors',
    path: '/app/finance/debtors',
    labelUz: 'Moliya · Qarzdorlar',
    patterns: [/\b(qarzdor\w*|debtor\w*|to['’`]?lov\s*qarz)\b/i],
  },
  {
    sectionKey: 'finance',
    path: '/app/finance/salary',
    labelUz: 'Moliya va oylik',
    patterns: [/\b(moliya|oylik|maosh|finance|salary|daromad)\b/i],
  },
  {
    sectionKey: 'messages',
    path: '/app/messages',
    labelUz: 'Xabarlar',
    patterns: [/\b(xabarlar|chat\w*|messenger|messages)\b/i],
  },
  {
    sectionKey: 'ranking',
    path: '/app/ranking',
    labelUz: 'Reyting',
    patterns: [/\b(reyting|ranking|kpi|liga)\b/i],
  },
  {
    sectionKey: 'cabinet',
    path: '/app/cabinet',
    labelUz: 'Shaxsiy kabinet',
    patterns: [/\b(kabinet|profil|sozlamalar|cabinet|profile|settings)\b/i],
  },
];

export function resolveWorkspaceRouteTarget(query: string): WorkspaceRouteResolution | null {
  const clean = String(query || '').trim();
  if (!clean) return null;

  // Direct path match
  if (clean.startsWith('/app/')) {
    const byPath = ROUTE_MAPPINGS.find((r) => r.path === clean || clean.startsWith(`${r.path}/`));
    if (byPath) {
      return { path: byPath.path, labelUz: byPath.labelUz, sectionKey: byPath.sectionKey };
    }
  }

  for (const item of ROUTE_MAPPINGS) {
    if (item.sectionKey === clean.toLowerCase()) {
      return { path: item.path, labelUz: item.labelUz, sectionKey: item.sectionKey };
    }
    if (item.patterns.some((re) => re.test(clean))) {
      return { path: item.path, labelUz: item.labelUz, sectionKey: item.sectionKey };
    }
  }
  return null;
}

export function getRouteLabelUz(pathname: string): string {
  const clean = String(pathname || '').trim();
  if (!clean) return 'Bosh sahifa';
  if (clean.startsWith('/app/finance/debtors')) return 'Moliya · Qarzdorlar';
  if (clean.startsWith('/app/finance')) return 'Moliya';
  if (clean.startsWith('/app/my-lessons')) return 'Darslarim';
  if (clean.startsWith('/app/journal')) return 'Jurnal';
  if (clean.startsWith('/app/homework')) return 'Uyga vazifalar';
  if (clean.startsWith('/app/timetable')) return 'Dars jadvali';
  if (clean.startsWith('/app/lessons') || clean.startsWith('/app/library')) return 'Kutubxona';
  if (clean.startsWith('/app/students/groups')) return 'Guruhlar';
  if (clean.startsWith('/app/students')) return "O'quvchilar";
  if (clean.startsWith('/app/messages')) return 'Xabarlar';
  if (clean.startsWith('/app/ranking')) return 'Reyting';
  if (clean.startsWith('/app/cabinet')) return 'Kabinet';
  return 'Bosh sahifa';
}

export function classifyToolImpact(toolName: string): ToolImpactTier {
  switch (toolName) {
    case 'send_message_to_chat':
    case 'escalate_to_ceo':
      return 'write_external';
    case 'mark_students_attendance':
    case 'mark_attendance':
    case 'create_homework_assignment_draft':
      return 'write_internal';
    case 'open_book_in_reader':
    case 'navigate_workspace':
    case 'open_messenger_chat':
      return 'ui';
    default:
      return 'read';
  }
}

export function shouldGateToolForApproval(
  toolName: string,
  requireApprovalForExternal: boolean
): boolean {
  if (!requireApprovalForExternal) return false;
  return classifyToolImpact(toolName) === 'write_external';
}

export type AutoAgentIntent =
  | 'casual'
  | 'pedagogy'
  | 'vision'
  | 'navigation'
  | 'book'
  | 'attendance'
  | 'chat_ops'
  | 'risk_finance'
  | 'homework'
  | 'ceo'
  | 'schedule_brief'
  | 'general_agent';

export interface AutoAgentModeDecision {
  mode: 'agent' | 'chat';
  intent: AutoAgentIntent;
  labelUz: string;
}

const CASUAL_ONLY_RE =
  /^(assalomu\s+alaykum|assalom\w*|salom(\s+qalays\w*)?|hayrli\s+\w+|xayrli\s+\w+|privet|hello|hi|hey|qalays\w*|ishlar\s+qalay|katta\s+rahmat|rahmat\w*|tashakkur|ok|xo['’`]?p|yaxshi|tushunarli|tushundim|zo['’`]?r|barakalla|mayli|ko['’`]?rishguncha|xayr)[!.?\s]*$/i;

const NAVIGATE_INTENT_RE =
  /\b(ochib\s+ber|sahifa\w*\s+och|bo['’`]?lim\w*\s+(och|ko['’`]?rsat)|ekran\w*\s+och|o['’`]?t\b|o['’`]?tkaz|jurnal\w*\s+och|moliya\w*\s+och|jadval\w*\s+och|kutubxona\w*\s+och|reyting\w*\s+och|kabinet\w*\s+och|guruhlar\w*\s+och)\b/i;

const BOOK_INTENT_RE =
  /\b(darslik\w*|kitob\w*|kutubxona|library|workbook|student['’`]?s?\s*book|round[- ]?up|laser|solutions|english\s*file|headway|unit\s*\d+|\d+\s*-?\s*(unit|bet|sahifa)|bet\s*\d+|sahifa\s*\d+)\b/i;

const ATTENDANCE_INTENT_RE =
  /\b(davomat|attendance|keldi|kelmadi|kelmagan\w*|sababli|sababsiz|kasal\s+bo['’`]?lgan|belgilab\s+qo['’`]?y|belgila\b|yo['’`]?qlama|qabulxona|reception)\b/i;

const CHAT_OPS_INTENT_RE =
  /\b(xabar\s+yubor|xabar\s+yoz|chat\w*\s+(tekshir|o['’`]?qi|och|yoz|yubor)|guruh\s+chati|shaxsiy\s+chat|o['’`]?quvchi\w*\s+(yoz|xabar)|kim\s+sabab\s+yoz|jim\s+qolgan|messenger)\b/i;

const RISK_FINANCE_INTENT_RE =
  /\b(qarzdor\w*|debtor\w*|to['’`]?lov\w*|red\s*list|xavf\s*(guruhi|ostida)?|risk\w*|oylik|maosh|kpi|daromad|moliya|guruh\w*\s+holati|samaradorlik)\b/i;

const HOMEWORK_ACTION_RE =
  /\b(uyga\s+vazifa\w*|vazifa\w*|homework)\b.*\b(yarat|saqla|qo['’`]?sh|ber\b|tayyorla|tuzib\s+saqla|yubor)\b|\b(yarat|saqla|qo['’`]?sh)\b.*\b(uyga\s+vazifa\w*|vazifa\w*|homework)\b/i;

const CEO_INTENT_RE =
  /\b(ceo|direktor|rahbar\w*|boshliq|ma['’`]?muriyat|murojaat\s+(yubor|qil)|shikoyat\s+yubor)\b/i;

const SCHEDULE_BRIEF_RE =
  /\b(bugungi\s+(dars\w*|reja\w*|jadval\w*|ish\w*|guruh\w*)|mening\s+(guruh\w*|dars\w*|jadval\w*|o['’`]?quvchi\w*)|darslarim\b|guruhlarim\b|jadvalim\b)\b/i;

const PEDAGOGY_ONLY_RE =
  /\b(tushuntir\w*|farqi\s+nima|qoidasi|grammatika|grammar|tarjima\s+qil|translate|misol\w*\s+(ber|keltir|tuz)|ielts\s+(writing|speaking|reading|listening|essay)|essay|insho|dialog|warm[- ]?up|o['’`]?yin\s+g['’`]?oya|lug['’`]?at|vocabulary|sinonim|antonim|qanday\s+(tushuntir|o['’`]?rgat|yoz|ishlat))\b/i;

/**
 * Automatically determines whether a teacher's prompt requires Autonomous Workspace Agent tools
 * (`agent`) or direct warm Conversational / Pedagogical mentoring (`chat`).
 */
export function classifyAutoAgentMode(
  prompt: string,
  hasImage = false
): AutoAgentModeDecision {
  const clean = String(prompt || '').trim();
  if (!clean && hasImage) {
    return { mode: 'chat', intent: 'vision', labelUz: 'Rasm tahlili' };
  }
  if (!clean || CASUAL_ONLY_RE.test(clean)) {
    return { mode: 'chat', intent: 'casual', labelUz: 'Suhbat' };
  }

  // Operational workspace intents -> Autonomous Agent
  if (CEO_INTENT_RE.test(clean)) {
    return { mode: 'agent', intent: 'ceo', labelUz: 'Agent · Rahbariyat' };
  }
  if (HOMEWORK_ACTION_RE.test(clean)) {
    return { mode: 'agent', intent: 'homework', labelUz: 'Agent · Uyga vazifa' };
  }
  if (CHAT_OPS_INTENT_RE.test(clean)) {
    return { mode: 'agent', intent: 'chat_ops', labelUz: 'Agent · Chatlar' };
  }
  if (ATTENDANCE_INTENT_RE.test(clean)) {
    return { mode: 'agent', intent: 'attendance', labelUz: 'Agent · Davomat' };
  }
  if (RISK_FINANCE_INTENT_RE.test(clean)) {
    return { mode: 'agent', intent: 'risk_finance', labelUz: 'Agent · Tahlil' };
  }
  if (BOOK_INTENT_RE.test(clean)) {
    // If teacher specifically asks to open, search, or inspect a book/unit/page -> Agent
    if (/(och|top|qidir|ko['’`]?rsat|bet|sahifa|unit\s*\d+|kutubxona|round[- ]?up|laser|solutions|headway|english\s*file|darslik)/i.test(clean)) {
      return { mode: 'agent', intent: 'book', labelUz: 'Agent · Darslik' };
    }
  }
  if (NAVIGATE_INTENT_RE.test(clean)) {
    return { mode: 'agent', intent: 'navigation', labelUz: 'Agent · Navigatsiya' };
  }
  if (SCHEDULE_BRIEF_RE.test(clean)) {
    return { mode: 'agent', intent: 'schedule_brief', labelUz: 'Agent · Reja' };
  }

  if (hasImage) {
    return { mode: 'chat', intent: 'vision', labelUz: 'Rasm tahlili' };
  }

  // Pure teaching / explanation / conversation questions -> Fast Conversational Mentor
  if (PEDAGOGY_ONLY_RE.test(clean)) {
    return { mode: 'chat', intent: 'pedagogy', labelUz: 'Suhbat · Metodika' };
  }

  // Default for short conversational questions without operational verbs -> Chat
  return { mode: 'chat', intent: 'pedagogy', labelUz: 'Suhbat' };
}

export function buildRouteAgentMissions(
  pathname: string,
  activeGroup?: ActiveGroupLite | null
): AgentMission[] {
  const groupName = String(activeGroup?.name || '').trim();
  const groupPhrase = groupName ? `${groupName} guruhi` : 'joriy guruhim';
  const unitLabel = String(activeGroup?.unit || activeGroup?.unitCode || '').trim();
  const route = String(pathname || '/app/home');

  if (route.startsWith('/app/journal')) {
    return [
      {
        id: 'journal-absence-check',
        title: 'Kelmaganlarni chatdan tekshir',
        subtitle: "So'nggi 48 soatda sabab yozgan va jim qolganlarni ajratish",
        prompt: `${groupPhrase} bo'yicha so'nggi 48 soatlik chatlarni tekshir: kim sabab yozgan va kim jim qolgan?`,
        icon: 'chat',
      },
      {
        id: 'journal-risk-audit',
        title: 'Xavf va qarzdorlar tahlili',
        subtitle: "Dars qoldirayotgan va to'lov qarzi bor o'quvchilarni aniqlash",
        prompt: `${groupPhrase} bo'yicha xavf guruhi, ko'p qoldirayotganlar va qarzdor o'quvchilarni tahlil qilib ber.`,
        icon: 'risk',
      },
      {
        id: 'journal-today-summary',
        title: 'Bugungi darslar xulosasi',
        subtitle: "Bugungi jadval va davomat holatini ko'rish",
        prompt: "Bugungi barcha darslarim, guruhlarim va davomat holati bo'yicha qisqa agent xulosasini ber.",
        icon: 'attendance',
      },
      {
        id: 'journal-homework-create',
        title: 'Yangi uyga vazifa yarat',
        subtitle: `${groupPhrase} uchun tayyor mashqlar to'plamini saqlash`,
        prompt: `${groupPhrase} uchun ${unitLabel || 'joriy Unit'} bo'yicha 5 ta amaliy topshiriqli uyga vazifa yaratib saqla.`,
        icon: 'homework',
      },
    ];
  }

  if (route.startsWith('/app/my-lessons') || route.startsWith('/app/lessons')) {
    return [
      {
        id: 'lessons-plan',
        title: 'Bugungi Unit dars rejasi',
        subtitle: 'Warm-up, grammatika, speaking va uyga vazifa ketma-ketligi',
        prompt: `${groupPhrase} uchun ${unitLabel || 'bugungi Unit'} bo'yicha 90 daqiqalik amaliy dars rejasi tuzib ber.`,
        icon: 'plan',
      },
      {
        id: 'lessons-homework',
        title: 'Unit bo‘yicha uyga vazifa yarat',
        subtitle: 'Avtomatik ravishda Uyga vazifalar bo‘limiga saqlaydi',
        prompt: `${groupPhrase} uchun ${unitLabel || 'joriy Unit'} mavzusida uyga vazifa yaratib tizimga saqla.`,
        icon: 'homework',
      },
      {
        id: 'lessons-open-book',
        title: 'Darslikni ekranda och',
        subtitle: 'Joriy Unit boshlanish sahifasini HD Readerda ochish',
        prompt: activeGroup?.bookTitle
          ? `${activeGroup.bookTitle} kitobini ${unitLabel || '1-Unit'} dan ekranda ochib ber.`
          : 'New Round-Up 1 kitobini 1-Unitdan ekranda ochib ber.',
        icon: 'book',
      },
      {
        id: 'lessons-risk',
        title: 'Guruh holatini tekshir',
        subtitle: 'Qarzdorlar, davomat va xavf ostidagi o‘quvchilar',
        prompt: `${groupPhrase} bo'yicha o'quvchilar riski va qarzdorlik holatini tekshirib ber.`,
        icon: 'risk',
      },
    ];
  }

  if (route.startsWith('/app/finance')) {
    return [
      {
        id: 'finance-debtors',
        title: 'Qarzdorlarni chuqur tahlil qil',
        subtitle: "To'lov kechikkan o'quvchilar va ustuvor harakatlar",
        prompt: "Mening guruhlarimdagi qarzdor va xavf ostidagi o'quvchilarni tahlil qilib, ustuvor ro'yxat tuzib ber.",
        icon: 'finance',
      },
      {
        id: 'finance-salary',
        title: 'Oylik va KPI holati',
        subtitle: "Joriy oylik ko'rsatkichlar va o'sish nuqtalari",
        prompt: "Mening joriy oylik, KPI va guruhlarim samaradorligi bo'yicha qisqa tahlil ber.",
        icon: 'plan',
      },
      {
        id: 'finance-open-journal',
        title: 'Jurnal bo‘limiga o‘t',
        subtitle: "Davomat va dars holatini tekshirish",
        prompt: "Jurnal bo'limini ochib ber va bugungi guruhlarim holatini ko'rsat.",
        icon: 'attendance',
      },
      {
        id: 'finance-chat-check',
        title: 'Chatlardan sabablarni tekshir',
        subtitle: "O'quvchilar qoldirgan xabarlarni o'qish",
        prompt: `${groupPhrase} bo'yicha so'nggi 48 soatlik chatlarni tekshirib xulosa ber.`,
        icon: 'chat',
      },
    ];
  }

  return [
    {
      id: 'home-daily-brief',
      title: 'Bugungi ish rejasini tayyorla',
      subtitle: 'Darslar, guruhlar va ustuvor vazifalar xulosasi',
      prompt: "Bugungi barcha darslarim, guruhlarim va ustuvor vazifalarim bo'yicha tezkor ish rejasini tayyorlab ber.",
      icon: 'plan',
    },
    {
      id: 'home-risk-debtors',
      title: 'Xavf va qarzdorlarni aniqla',
      subtitle: "Diqqat talab qiladigan o'quvchilar tahlili",
      prompt: "Guruhlarimdagi xavf ostidagi va qarzdor o'quvchilarni tekshirib, kimga e'tibor berishim kerakligini ayt.",
      icon: 'risk',
    },
    {
      id: 'home-absence-inspect',
      title: 'Chatdan sabablarni tekshir',
      subtitle: 'Sabab yozgan va jim qolganlarni ajratish',
      prompt: `${groupPhrase} bo'yicha so'nggi 48 soatlik chatlarni tekshir: kim sabab yozgan, kimga yozish kerak?`,
      icon: 'chat',
    },
    {
      id: 'home-homework',
      title: 'Uyga vazifa yaratib saqla',
      subtitle: `${groupPhrase} uchun yangi topshiriq tayyorlash`,
      prompt: `${groupPhrase} uchun ${unitLabel || 'joriy Unit'} bo'yicha yangi uyga vazifa yaratib tizimga saqla.`,
      icon: 'homework',
    },
  ];
}

export function buildSuggestedFollowUps(
  actionsExecuted: Array<Record<string, any>> = [],
  currentRoute = '/app/home',
  activeGroupName = ''
): string[] {
  const out: string[] = [];
  const toolNames = new Set(
    (Array.isArray(actionsExecuted) ? actionsExecuted : [])
      .map((a) => String(a?.tool || '').trim())
      .filter(Boolean)
  );
  const grp = activeGroupName ? `${activeGroupName} guruhi` : 'guruh';

  if (toolNames.has('inspect_student_absence_context')) {
    out.push("Sabab yozmagan o'quvchilarga muloyim xabar yubor");
    out.push("Jurnal sahifasini ochib ber");
  }
  if (toolNames.has('analyze_group_risks_and_debtors')) {
    out.push("Moliya va qarzdorlar sahifasini ochib ber");
    out.push(`${grp} uchun qo'shimcha uyga vazifa yarat`);
  }
  if (toolNames.has('create_homework_assignment_draft')) {
    out.push("Uyga vazifalar sahifasini ochib ber");
    out.push(`${grp} guruh chatiga yangi vazifa haqida xabar yubor`);
  }
  if (toolNames.has('mark_students_attendance') || toolNames.has('mark_attendance')) {
    out.push("Kelmaganlarni chatdan tekshirib ber");
  }
  if (toolNames.has('search_all_books_rag') || toolNames.has('search_book_rag')) {
    out.push("Shu mavzu bo'yicha 5 ta test savoli tuz");
  }

  if (out.length === 0) {
    if (currentRoute.startsWith('/app/journal')) {
      out.push("Bugungi xavf va qarzdorlarni tahlil qil");
    } else if (currentRoute.startsWith('/app/my-lessons')) {
      out.push(`${grp} uchun uyga vazifa yaratib saqla`);
    }
  }

  return Array.from(new Set(out)).slice(0, 3);
}
