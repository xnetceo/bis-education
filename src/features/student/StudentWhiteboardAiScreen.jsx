import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Send,
  Mic,
  MicOff,
  History,
  PenTool,
  MessageSquare,
  Sparkles,
  Loader2,
} from 'lucide-react';
import ClassroomBoardCanvas from './components/ClassroomBoardCanvas';
import { studentApi } from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

const QUICK_CHIPS = [
  { label: 'I spokes English?', prompt: '"I spokes English" gapidagi xatoni tushuntir' },
  { label: 'Past Simple', prompt: 'Past Simple formulasi va misollarini tushuntir' },
  { label: 'Present Perfect', prompt: 'Present Perfect qoidasini tushuntir' },
  { label: 'have got vs has got', prompt: 'have got va has got farqini tushuntir' },
  { label: 'Ingliz tili tarixi', prompt: 'Ingliz tili tarixi va 3 davrini chizib ber' },
];

const CASUAL_RE =
  /^(assalomu?\s*alaykum|salom|privet|hello|hi|hey|qandaysiz|qalaysiz|yaxshimisiz|rahmat|raxmat|ok|hop|tushundim|xayr|bye)[\s!?.]*$/i;

function buildFiveStageClientFallback(question) {
  const clean = String(question || '').trim();
  const lower = clean.toLowerCase();

  // Strict casual gate: NEVER draw on board for greetings/thanks
  if (CASUAL_RE.test(clean)) {
    return {
      shouldDrawOnBoard: false,
      id: `chat-${Date.now()}`,
      title: 'Suhbat',
      topic: 'Suhbat',
      chatReply:
        "Vaalaykum assalom! Men sizning Blue Doska AI ustozingizman. Grammatika formulasi, xato gap tahlili yoki ingliz tili tarixi haqida so'rasangiz — o'ngdagi katakli doskada 5 bosqichda chizib tushuntirib beraman.",
      speechText: '',
      stages: [],
      boardSteps: [],
      notes: [],
      transcript: '',
    };
  }

  if (lower.includes('spoke')) {
    const stages = [
      {
        id: 'st-1',
        index: 1,
        label: 'Tekshirish',
        speechUz: "Keling, 'I spokes English' gapini diqqat bilan tekshiramiz.",
        highlightWords: ['I spokes English'],
        boardActions: [{ id: 's1', type: 'write_heading', color: 'blue', text: 'Gap tahlili: speak (Present / Past)' }],
      },
      {
        id: 'st-2',
        index: 2,
        label: 'Xatoni topamiz',
        speechUz: "'spokes' shakli xato! Hozirgi zamonda 'I speak', o'tgan zamonda 'I spoke' bo'ladi.",
        highlightWords: ['spokes', 'I speak', 'I spoke'],
        boardActions: [{ id: 's2', type: 'cross_out', color: 'red', text: 'I spokes English.', subtext: 'I speak / spoke English.' }],
      },
      {
        id: 'st-3',
        index: 3,
        label: 'Qoida',
        speechUz: "'I / You / We / They' bilan fe'lga -s qo'shilmaydi; -s faqat He/She/It da ishlatiladi.",
        highlightWords: ['He/She/It'],
        boardActions: [{ id: 's3', type: 'draw_box', color: 'blue', text: 'I / You / We / They + speak   |   Past: spoke (V2)' }],
      },
      {
        id: 'st-4',
        index: 4,
        label: 'Misol',
        speechUz: "To'g'ri misol: 'I speak English every day' va 'I spoke English yesterday'.",
        highlightWords: ['I speak', 'I spoke'],
        boardActions: [
          {
            id: 's4',
            type: 'underline',
            color: 'green',
            text: 'I speak English every day.',
            annotations: [
              { word: 'I', tag: 'S' },
              { word: 'speak', tag: 'V1' },
              { word: 'English', tag: 'Object' },
            ],
          },
        ],
      },
      {
        id: 'st-5',
        index: 5,
        label: 'Yakun',
        speechUz: "Yodda tuting: speak → spoke → spoken.",
        highlightWords: ['speak → spoke → spoken'],
        boardActions: [{ id: 's5', type: 'highlight', color: 'yellow', text: 'speak (V1) → spoke (V2) → spoken (V3)' }],
      },
    ];
    return {
      shouldDrawOnBoard: true,
      id: `lesson-${Date.now()}`,
      title: 'Xato tahlili: I speak / I spoke',
      topic: 'Verb Forms',
      chatReply:
        "'I spokes English' gapida 'spokes' xato: hozirgi zamonda 'I speak', o'tgan zamonda 'I spoke' ishlatiladi. Doskada 5 bosqichda ko'rsatdim.",
      speechText: stages.map((s) => s.speechUz).join(' '),
      stages,
      boardSteps: stages.flatMap((s) => s.boardActions),
      notes: ['I / You / We / They + speak', 'He / She / It + speaks', 'speak → spoke → spoken'],
      transcript: stages.map((s) => `${s.index}. ${s.label}: ${s.speechUz}`).join('\n'),
    };
  }

  const stages = [
    {
      id: 'ps-1',
      index: 1,
      label: 'Tekshirish',
      speechUz: `Keling, "${clean.slice(0, 44)}" mavzusini 5 bosqichda o'rganamiz.`,
      highlightWords: ['Past Simple'],
      boardActions: [{ id: 'p1', type: 'write_heading', color: 'blue', text: lower.includes('past') ? 'Past Simple' : clean.slice(0, 42) }],
    },
    {
      id: 'ps-2',
      index: 2,
      label: 'Xatoni topamiz',
      speechUz: "Eng ko'p qilinadigan xato: didn't dan keyin V2 qo'yish! Har doim V1 qaytadi.",
      highlightWords: ["didn't went", "didn't go"],
      boardActions: [{ id: 'p2', type: 'cross_out', color: 'red', text: "He didn't went home.", subtext: "He didn't go home." }],
    },
    {
      id: 'ps-3',
      index: 3,
      label: 'Qoida',
      speechUz: "Asosiy formula: darakda S + V2 / V-ed, inkor va so'roqda didn't / Did + V1.",
      highlightWords: ['S + V2 / V-ed', "didn't / Did + V1"],
      boardActions: [
        {
          id: 'p3',
          type: 'draw_box',
          color: 'blue',
          text: '(+)  S + V2 / V-ed + Object (+ Time)',
          subtext: "(-) S + didn't + V1   |   (?) Did + S + V1?",
        },
      ],
    },
    {
      id: 'ps-4',
      index: 4,
      label: 'Misol',
      speechUz: "To'liq misol: 'I played football yesterday' — har bir bo'lak tagiga yozildi.",
      highlightWords: ['played', 'yesterday'],
      boardActions: [
        {
          id: 'p4',
          type: 'underline',
          color: 'green',
          text: 'I played football yesterday.',
          annotations: [
            { word: 'I', tag: 'S' },
            { word: 'played', tag: 'V-ed' },
            { word: 'football', tag: 'Object' },
            { word: 'yesterday', tag: 'Time' },
          ],
        },
      ],
    },
    {
      id: 'ps-5',
      index: 5,
      label: 'Yakun',
      speechUz: 'Signal so‘zlarni yodlang: yesterday, last week, 2 days ago.',
      highlightWords: ['yesterday', 'last week', '2 days ago'],
      boardActions: [{ id: 'p5', type: 'highlight', color: 'yellow', text: 'yesterday · last week · 2 days ago · in 2022' }],
    },
  ];

  return {
    shouldDrawOnBoard: true,
    id: `lesson-${Date.now()}`,
    title: lower.includes('past') ? 'Past Simple' : clean.slice(0, 48),
    topic: clean.slice(0, 40),
    chatReply:
      "Mavzuni 5 ta qadamda o'ngdagi katakli doskaga tushirdim. Konspekt tugmasi orqali qisqa qoidalarni ko'chirib olishingiz mumkin.",
    speechText: stages.map((s) => s.speechUz).join(' '),
    stages,
    boardSteps: stages.flatMap((s) => s.boardActions),
    notes: [
      '(+) S + V2 / V-ed + Object (+ Time)',
      "(-) S + didn't + V1 + Object",
      '(?) Did + S + V1 + Object?',
    ],
    transcript: stages.map((s) => `${s.index}. ${s.label}: ${s.speechUz}`).join('\n'),
  };
}

export default function StudentWhiteboardAiScreen() {
  const { isDark } = useTheme();
  const location = useLocation();
  const incomingQuestion = location.state?.question || '';

  const [lessons, setLessons] = useState([]);
  const [activeLesson, setActiveLesson] = useState({
    id: 'board-clean-init',
    title: 'Toza sinf doskasi',
    topic: '',
    chatReply: '',
    speechText: '',
    stages: [],
    boardSteps: [],
    notes: [],
    transcript: '',
  });
  const [messages, setMessages] = useState([
    {
      id: 'm-welcome',
      role: 'assistant',
      text: "Assalomu alaykum! Men sizning Blue Doska AI ustozingizman. Oddiy salom-alikda faqat chatda javob beraman, qoida, formula yoki xato gap so'rasangiz — o'ngdagi katakli doskada 5 bosqichda yozib tushuntiraman.",
      lessonId: null,
      title: null,
    },
  ]);

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [mobileTab, setMobileTab] = useState('chat');
  const [showHistory, setShowHistory] = useState(false);

  const { toast } = useToast();
  const chatEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);

  useEffect(() => {
    return () => {
      try { recognitionRef.current?.stop?.(); } catch {}
      try { mediaRecorderRef.current?.stop?.(); } catch {}
      try { mediaStreamRef.current?.getTracks?.().forEach((t) => t.stop()); } catch {}
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const askWhiteboardTutor = async (rawQuestion) => {
    const clean = String(rawQuestion || '').trim();
    if (!clean || loading) return;

    setInput('');
    setLoading(true);
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: clean }]);

    let result = null;
    try {
      const data = await studentApi.explainFiveStageWhiteboard({
        question: clean,
        history: messages.slice(-4).map((m) => ({ role: m.role, text: m.text })),
      });
      if (data?.ok) {
        const hasBoard = Boolean(
          data.shouldDrawOnBoard &&
            ((Array.isArray(data.stages) && data.stages.length > 0) ||
              (Array.isArray(data.boardSteps) && data.boardSteps.length > 0))
        );
        result = {
          shouldDrawOnBoard: hasBoard,
          id: `lesson-${Date.now()}`,
          title: data.title || clean,
          topic: data.topic || clean,
          chatReply: data.chatReply || 'Javob tayyorlandi.',
          speechText: hasBoard ? data.speechText || '' : '',
          stages: hasBoard && Array.isArray(data.stages) ? data.stages : [],
          boardSteps: hasBoard && Array.isArray(data.boardSteps) ? data.boardSteps : [],
          notes: hasBoard && Array.isArray(data.notes) ? data.notes : [],
          transcript: hasBoard ? data.transcript || '' : '',
        };
      }
    } catch {
      result = null;
    }

    if (!result) {
      result = buildFiveStageClientFallback(clean);
    }

    // Strict shouldDrawOnBoard gate: casual chat NEVER modifies or wipes the whiteboard
    if (result.shouldDrawOnBoard && (result.stages.length > 0 || result.boardSteps.length > 0)) {
      setLessons((prev) => [result, ...prev.slice(0, 11)]);
      setActiveLesson(result);
      setMobileTab('board');
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: result.chatReply,
        lessonId: result.shouldDrawOnBoard ? result.id : null,
        title: result.shouldDrawOnBoard ? result.title : null,
      },
    ]);
    setLoading(false);
  };

  useEffect(() => {
    if (incomingQuestion) {
      askWhiteboardTutor(incomingQuestion);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingQuestion]);

  const handleVoiceToggle = async () => {
    if (listening) {
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      try { recognitionRef.current?.stop?.(); } catch {}
      setListening(false);
      return;
    }

    // Primary: Groq Whisper STT (auto-detects BOTH Uzbek & English accurately!)
    if (typeof window !== 'undefined' && navigator?.mediaDevices?.getUserMedia && typeof window.MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
          .find((t) => window.MediaRecorder.isTypeSupported?.(t)) || '';
        const mr = preferredMime
          ? new window.MediaRecorder(stream, { mimeType: preferredMime })
          : new window.MediaRecorder(stream);
        audioChunksRef.current = [];
        mediaRecorderRef.current = mr;

        mr.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        mr.onstop = async () => {
          try { stream.getTracks().forEach((t) => t.stop()); } catch {}
          mediaStreamRef.current = null;
          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];
          if (!chunks.length) return;
          const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
          if (blob.size < 400) return;
          const reader = new FileReader();
          reader.onloadend = async () => {
            const dataUrl = String(reader.result || '');
            if (!dataUrl) return;
            try {
              const stt = await studentApi.transcribeVoice({
                audioBase64: dataUrl,
                mimeType: blob.type || 'audio/webm',
                lang: 'auto',
              });
              if (stt?.ok && stt.text?.trim()) {
                askWhiteboardTutor(stt.text.trim());
              } else {
                toast.error(stt?.error || "Ovoz eshitilmadi. Qaytadan gapiring.");
              }
            } catch (err) {
              toast.error(err?.message || "Ovozni matnga o'girib bo'lmadi.");
            }
          };
          reader.readAsDataURL(blob);
        };
        mr.start(250);
        setListening(true);
        return;
      } catch (err) {
        toast.error(err?.name === 'NotAllowedError' ? "Mikrofonga ruxsat berilmagan." : "Mikrofonni yoqib bo'lmadi.");
        setListening(false);
        return;
      }
    }

    const SpeechRec =
      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRec) {
      toast.error("Brauzeringiz ovoz kiritishni qo'llab-quvvatlamaydi.");
      return;
    }
    try {
      const rec = new SpeechRec();
      recognitionRef.current = rec;
      rec.lang = 'en-US';
      rec.interimResults = false;
      setListening(true);
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        setListening(false);
        if (transcript.trim()) askWhiteboardTutor(transcript);
      };
      rec.onerror = () => {
        setListening(false);
        toast.error("Ovoz eshitilmadi yoki ruxsat yo'q.");
      };
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleClearBoard = () => {
    setActiveLesson({
      id: `cleared-${Date.now()}`,
      title: 'Toza sinf doskasi',
      topic: '',
      chatReply: '',
      speechText: '',
      stages: [],
      boardSteps: [],
      notes: [],
      transcript: '',
    });
  };

  const panelBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#080E1C] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div
      className="flex flex-col gap-3 lg:h-[calc(100vh-108px)]"
      data-testid="student-whiteboard-ai"
    >
      {/* Header + Mobile Toggle */}
      <div className="flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h1
            className="text-lg sm:text-xl font-extrabold tracking-tight truncate"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            Doska AI Ustoz
          </h1>
          <p className={`text-xs truncate ${muted}`}>
            5 bosqichli aqlli katakli doska · oddiy salom-alik chatda, qoida va xato tahlili esa doskada
          </p>
        </div>

        <div className={`flex lg:hidden rounded-xl border p-1 shrink-0 ${panelBg}`}>
          <button
            type="button"
            onClick={() => setMobileTab('chat')}
            className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
              mobileTab === 'chat' ? 'bg-[#2563EB] text-white' : muted
            }`}
          >
            <MessageSquare size={13} />
            <span>Chat</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('board')}
            className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
              mobileTab === 'board' ? 'bg-[#2563EB] text-white' : muted
            }`}
          >
            <PenTool size={13} />
            <span>Doska</span>
          </button>
        </div>
      </div>

      {/* Main Split: 32% Left Chat + 68% Right Giant Grid Whiteboard */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-4">
        <aside
          className={`lg:w-[32%] lg:min-w-[320px] lg:max-w-[410px] shrink-0 rounded-3xl border flex-col overflow-hidden ${panelBg} ${
            mobileTab === 'chat' ? 'flex min-h-[460px]' : 'hidden lg:flex'
          }`}
          data-testid="whiteboard-chat-column"
        >
          <div className="px-4 py-3 border-b border-current/10 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <Sparkles size={15} className="text-[#2563EB]" />
              <span>AI Ustoz chati</span>
            </div>
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 ${softBg}`}
            >
              <History size={13} />
              <span>Tarix ({lessons.length})</span>
            </button>
          </div>

          {showHistory && (
            <div className={`p-3 border-b border-current/10 space-y-1.5 max-h-40 overflow-y-auto shrink-0 ${softBg}`}>
              {lessons.length === 0 ? (
                <div className={`text-xs ${muted}`}>Hozircha saqlangan dars yo&apos;q.</div>
              ) : (
                lessons.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveLesson({ ...item, id: `${item.id}-r-${Date.now()}` });
                      setShowHistory(false);
                      setMobileTab('board');
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-bold truncate transition-colors ${
                      isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-white'
                    }`}
                  >
                    {item.title}
                  </button>
                ))
              )}
            </div>
          )}

          {/* Quick Topic Chips */}
          <div className="px-3.5 py-2.5 border-b border-current/10 flex flex-wrap gap-1.5 shrink-0">
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={loading}
                onClick={() => askWhiteboardTutor(chip.prompt)}
                className={`h-7 px-2.5 rounded-lg border text-[11px] font-bold transition-colors hover:border-[#2563EB]/60 hover:text-[#2563EB] ${softBg}`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Chat Feed */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3" data-testid="whiteboard-messages">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#2563EB] text-white'
                      : isDark
                        ? 'bg-[#080E1C] border border-white/[0.08] text-slate-200'
                        : 'bg-slate-50 border border-slate-200/80 text-slate-800'
                  }`}
                >
                  <p>{msg.text}</p>
                  {msg.role === 'assistant' && msg.lessonId && (
                    <button
                      type="button"
                      onClick={() => {
                        const found = lessons.find((l) => l.id === msg.lessonId);
                        if (found) {
                          setActiveLesson({ ...found, id: `${found.id}-p-${Date.now()}` });
                          setMobileTab('board');
                        }
                      }}
                      className="mt-2 text-[11px] font-extrabold text-[#2563EB] inline-flex items-center gap-1"
                    >
                      <PenTool size={12} />
                      <span>Doskada qayta ko&apos;rish</span>
                    </button>
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className={`inline-flex items-center gap-2 text-xs px-2 ${muted}`}>
                <Loader2 size={14} className="animate-spin text-[#2563EB]" />
                <span>Ustoz 5 bosqichli dars tayyorlamoqda...</span>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Chat Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              askWhiteboardTutor(input);
            }}
            className="p-3 border-t border-current/10 flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Savol yoki inglizcha gap yozing..."
              data-testid="whiteboard-chat-input"
              className={`flex-1 h-11 px-3.5 rounded-xl border text-sm outline-none focus:border-[#2563EB] ${softBg}`}
            />
            <button
              type="button"
              onClick={handleVoiceToggle}
              aria-label="Ovozli savol"
              className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                listening ? 'bg-rose-600 border-rose-600 text-white' : softBg
              }`}
            >
              {listening ? <MicOff size={17} /> : <Mic size={17} />}
            </button>
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Yuborish"
              data-testid="whiteboard-send-btn"
              className="w-11 h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white flex items-center justify-center shrink-0"
            >
              <Send size={16} />
            </button>
          </form>
        </aside>

        {/* RIGHT 68%: GIANT 5-STAGE GRID WHITEBOARD */}
        <section
          className={`flex-1 min-w-0 flex-col gap-2.5 ${
            mobileTab === 'board' ? 'flex' : 'hidden lg:flex'
          }`}
          data-testid="whiteboard-board-column"
        >
          <div className="flex-1 min-h-[460px] lg:min-h-0">
            <ClassroomBoardCanvas
              steps={activeLesson.boardSteps || []}
              stages={activeLesson.stages || []}
              notes={activeLesson.notes || []}
              transcript={activeLesson.transcript || ''}
              speechText={activeLesson.speechText || ''}
              lessonId={activeLesson.id}
              boardTitle={activeLesson.title}
              onClearBoard={handleClearBoard}
              isDark={isDark}
            />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              askWhiteboardTutor(input);
            }}
            className={`lg:hidden rounded-2xl border p-2 flex items-center gap-2 ${panelBg}`}
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Doskaga savol yozing..."
              className={`flex-1 h-11 px-3 rounded-xl border text-sm outline-none focus:border-[#2563EB] ${softBg}`}
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Yuborish"
              className="w-11 h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white flex items-center justify-center shrink-0"
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
