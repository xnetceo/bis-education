import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Mic,
  MicOff,
  Radio,
  Send,
  Sparkles,
  Subtitles,
  Users,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import PronunciationDrillCard from './components/PronunciationDrillCard';
import { TactileButton } from './components/StudentPrimitives';

// Statically imported photorealistic waist-up studio portraits (8 real-life roles)
import doctorPortrait from '../../assets/images/speaking_doctor_portrait_1797171068239.jpg';
import airportPortrait from '../../assets/images/speaking_airport_portrait_1797171071501.jpg';
import cafePortrait from '../../assets/images/speaking_cafe_portrait_1797171069030.jpg';
import interviewPortrait from '../../assets/images/speaking_interview_portrait_1797171070942.jpg';
import policePortrait from '../../assets/images/speaking_police_portrait_1797171072064.jpg';
import ieltsPortrait from '../../assets/images/speaking_ielts_portrait_1797171072285.jpg';
import hotelPortrait from '../../assets/images/speaking_hotel_portrait_1797171126413.jpg';
import shopPortrait from '../../assets/images/speaking_shop_portrait_1797171140557.jpg';

const ROLE_PORTRAITS = {
  doctor: doctorPortrait,
  airport: airportPortrait,
  cafe: cafePortrait,
  interview: interviewPortrait,
  police: policePortrait,
  ielts: ieltsPortrait,
  hotel: hotelPortrait,
  shop: shopPortrait,
};

const MOODS = [
  {
    id: 'friendly',
    labelUz: "Do'stona",
    upperLabel: "DO'STONA",
    taglineUz: "Iliq va qo'llab-quvvatlovchi suhbatdosh",
    stageBg: '#1FA97C',
    stageDark: '#14845F',
    ringColor: 'rgba(255,255,255,0.28)',
    openingEn: 'Hey! How are you doing today? Tell me something interesting about your week!',
    openingUz: "Salom! Bugun qalaysiz? Haftangizdagi biror qiziqarli voqea haqida aytib bering!",
  },
  {
    id: 'strict',
    labelUz: "Qattiqqo'l",
    upperLabel: "QATTIQQO'L",
    taglineUz: "Talabchan va xatoni darhol tuzatadigan murabbiy",
    stageBg: '#E4523E',
    stageDark: '#BD3725',
    ringColor: 'rgba(255,255,255,0.28)',
    openingEn: "Focus up! Give me a clear, complete English sentence right now — no lazy one-word answers!",
    openingUz: "Diqqatni jamlang! Hozir menga aniq va to'liq inglizcha gap ayting — bir so'zli javoblar o'tmaydi!",
  },
  {
    id: 'witty',
    labelUz: 'Hazilkash',
    upperLabel: 'HAZILKASH',
    taglineUz: "Quvnoq va yengil yumorli muloqot sherigi",
    stageBg: '#4A52CC',
    stageDark: '#373EA8',
    ringColor: 'rgba(255,255,255,0.28)',
    openingEn: 'Welcome! If your alarm clock could talk every morning, what would it tell you?',
    openingUz: "Xush kelibsiz! Agar budilnigingiz har tong gapira olganida, sizga nima degan bo'lardi?",
  },
];

const ROLES = [
  {
    id: 'doctor',
    nameEn: 'Dr. Sarah Miller',
    roleUz: 'Shifokor',
    locationUz: 'Shahar klinikasi',
    badgeUz: 'Tibbiyot',
    openingEn: 'Good morning! Please have a seat. What symptoms are bothering you today?',
    openingUz: "Xayrli tong! Marhamat, o'tiring. Bugun sizni qanday shikoyatlar bezovta qilyapti?",
    suggestedReplies: [
      'I have had a sore throat and mild fever since yesterday.',
      'My head aches whenever I study late at night.',
      'Could you recommend medicine so I recover quickly?',
    ],
  },
  {
    id: 'airport',
    nameEn: 'Agent Claire Bennett',
    roleUz: 'Aeroport nazorati',
    locationUz: 'Xalqaro terminal',
    badgeUz: 'Sayohat',
    openingEn: 'Good afternoon! May I see your passport and boarding pass? What is the purpose of your trip?',
    openingUz: "Xayrli kun! Pasportingiz va qo'nish taloningizni ko'rsata olasizmi? Safar maqsadingiz nima?",
    suggestedReplies: [
      'Here is my passport. I am traveling to London for a summer course.',
      'I plan to stay for two weeks at a student residence.',
      'I only have one carry-on suitcase with me.',
    ],
  },
  {
    id: 'cafe',
    nameEn: 'Marco Rossi',
    roleUz: 'Barista',
    locationUz: 'Shahar qahvaxonasi',
    badgeUz: 'Kafe',
    openingEn: 'Welcome in! What can I brew for you today — coffee, matcha, or a fresh croissant?',
    openingUz: "Xush kelibsiz! Bugun nima tayyorlab beray — qahva, matcha yoki yangi kruassanmi?",
    suggestedReplies: [
      'I would like a medium iced latte with oat milk, please.',
      'Could I also have a warm almond croissant for here?',
      'Thank you! Can I pay with my bank card?',
    ],
  },
  {
    id: 'interview',
    nameEn: 'Elena Vance',
    roleUz: 'HR Menejer',
    locationUz: 'Xalqaro ofis',
    badgeUz: 'Karyera',
    openingEn: 'Thank you for joining me today. Could you briefly introduce yourself and your key strengths?',
    openingUz: "Bugun suhbatga kelganingiz uchun rahmat. O'zingiz va kuchli tomonlaringiz haqida qisqacha ayting.",
    suggestedReplies: [
      'I am a quick learner who loves building reliable software in a team.',
      'My strongest skill is solving difficult problems calmly under deadlines.',
      'I want to grow professionally in an international English-speaking team.',
    ],
  },
  {
    id: 'police',
    nameEn: 'Officer Daniel Brooks',
    roleUz: 'Politsiyachi',
    locationUz: 'Shahar markazi',
    badgeUz: "Yo'l so'rash",
    openingEn: 'Hello there, Officer Brooks here. Is everything alright? How can I assist you today?',
    openingUz: "Salom, men ofitser Bruksman. Hammasi joyidami? Sizga qanday yordam bera olaman?",
    suggestedReplies: [
      'Excuse me, I lost my black backpack near the metro station.',
      'Could you tell me the quickest walking route to the museum?',
      'My notebook and student card were inside the front pocket.',
    ],
  },
  {
    id: 'hotel',
    nameEn: 'Hannah Sterling',
    roleUz: 'Mehmonxona qabulxonasi',
    locationUz: 'Grand Hotel',
    badgeUz: 'Check-in',
    openingEn: 'Good evening and welcome to Grand Hotel! Do you have a reservation under your name?',
    openingUz: "Xayrli kech, Grand Hotelga xush kelibsiz! Ismingizga xona band qilinganmi?",
    suggestedReplies: [
      'Yes, I booked a single room for three nights under my name.',
      'Could I request a quiet room on a higher floor with breakfast?',
      'What time is check-out tomorrow morning?',
    ],
  },
  {
    id: 'shop',
    nameEn: 'Liam Carter',
    roleUz: 'Sotuvchi konsultant',
    locationUz: 'Savdo markazi',
    badgeUz: 'Xarid',
    openingEn: 'Hi there! Welcome to the store. Are you looking for something specific today?',
    openingUz: "Salom! Do'konimizga xush kelibsiz. Bugun aniq bir narsa izlayapsizmi?",
    suggestedReplies: [
      'I am looking for a lightweight jacket in medium size.',
      'Do you have these sneakers in navy blue, and can I try them on?',
      'How much is it with the student discount?',
    ],
  },
  {
    id: 'ielts',
    nameEn: 'Prof. Arthur Sterling',
    roleUz: 'IELTS Imtihonchisi',
    locationUz: 'Imtihon xonasi',
    badgeUz: 'IELTS Part 1–3',
    openingEn: 'Good morning. Let us begin IELTS Speaking Part 1. Do you prefer spending free time indoors or outdoors, and why?',
    openingUz: "Xayrli tong. IELTS Speaking 1-qismni boshlaymiz. Bo'sh vaqtingizni uyda o'tkazasizmi yoki tashqarida?",
    suggestedReplies: [
      'I prefer going outdoors because fresh air helps me recharge after studying.',
      'When it rains, I enjoy reading English articles and listening to podcasts.',
      'On weekends I usually play football with friends at the park.',
    ],
  },
];

function formatElapsed(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/**
 * Blue's ORIGINAL kinetic geometric-expressive speaking persona (NOT a copied face).
 * Features gaze tracking, periodic blinks, mood eyebrows, voice-reactive mouth bar, and acoustic wave halo.
 */
function BlueKineticPersona({ moodId, isListening, isSpeaking, gazeOffset }) {
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setBlink(true);
      window.setTimeout(() => setBlink(false), 150);
    }, 3600);
    return () => window.clearInterval(id);
  }, []);

  const gx = Math.max(-7, Math.min(7, gazeOffset.x));
  const gy = Math.max(-5, Math.min(5, gazeOffset.y));

  // Mood-distinct brow paths
  const leftBrow =
    moodId === 'strict'
      ? 'M 62 72 L 104 82'
      : moodId === 'witty'
        ? 'M 62 74 Q 84 60 104 70'
        : 'M 62 74 Q 84 68 104 74';
  const rightBrow =
    moodId === 'strict'
      ? 'M 136 82 L 178 72'
      : moodId === 'witty'
        ? 'M 136 74 Q 156 72 178 74'
        : 'M 136 74 Q 156 68 178 74';

  const mouthPath = isSpeaking
    ? 'M 86 156 Q 120 178 154 156 Q 120 166 86 156 Z'
    : isListening
      ? 'M 98 158 Q 120 164 142 158'
      : moodId === 'strict'
        ? 'M 94 162 L 146 158'
        : moodId === 'witty'
          ? 'M 90 156 Q 124 172 154 148'
          : 'M 90 154 Q 120 172 150 154';

  return (
    <div className="relative flex items-center justify-center my-2 select-none" aria-hidden="true">
      {/* Subtle acoustic halo rings when listening or speaking */}
      <div
        className={`absolute w-52 h-52 sm:w-60 sm:h-60 rounded-full border-2 border-white/25 transition-all duration-300 ${
          isSpeaking || isListening ? 'scale-110 opacity-100' : 'scale-95 opacity-35'
        }`}
      />
      <div
        className={`absolute w-64 h-64 sm:w-72 sm:h-72 rounded-full border border-white/15 transition-all duration-500 ${
          isSpeaking ? 'scale-110 opacity-80' : 'scale-90 opacity-20'
        }`}
      />

      <svg
        viewBox="0 0 240 220"
        className="relative z-10 w-48 h-44 sm:w-56 sm:h-52 drop-shadow-sm"
      >
        {/* Clean Translucent Architectural Visor Disc */}
        <rect
          x="26"
          y="24"
          width="188"
          height="172"
          rx="54"
          fill="rgba(15, 23, 42, 0.14)"
          stroke="rgba(255, 255, 255, 0.35)"
          strokeWidth="2.5"
        />

        {/* Expressive Brows */}
        <path
          d={leftBrow}
          stroke="#0F172A"
          strokeWidth="7.5"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d={rightBrow}
          stroke="#0F172A"
          strokeWidth="7.5"
          strokeLinecap="round"
          fill="none"
        />

        {/* Architectural Rounded-Pill Eyes (Original Blue Aesthetic) */}
        <g transform={`translate(${gx}, ${gy})`}>
          {blink ? (
            <>
              <line x1="70" y1="108" x2="98" y2="108" stroke="#0F172A" strokeWidth="6" strokeLinecap="round" />
              <line x1="142" y1="108" x2="170" y2="108" stroke="#0F172A" strokeWidth="6" strokeLinecap="round" />
            </>
          ) : (
            <>
              <rect x="69" y="90" width="28" height="36" rx="14" fill="#FFFFFF" />
              <rect x="143" y="90" width="28" height="36" rx="14" fill="#FFFFFF" />
              <circle cx={83 + gx * 0.45} cy={108 + gy * 0.45} r="7.5" fill="#0F172A" />
              <circle cx={157 + gx * 0.45} cy={108 + gy * 0.45} r="7.5" fill="#0F172A" />
              <circle cx={86 + gx * 0.3} cy={104 + gy * 0.3} r="2.5" fill="#FFFFFF" />
              <circle cx={160 + gx * 0.3} cy={104 + gy * 0.3} r="2.5" fill="#FFFFFF" />
            </>
          )}
        </g>

        {/* Expressive Mouth */}
        <path
          d={mouthPath}
          stroke="#0F172A"
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill={isSpeaking ? '#0F172A' : 'none'}
        />

        {/* Mini Voice Equalizer Bars under Mouth when active */}
        {(isSpeaking || isListening) && (
          <g transform="translate(96, 178)">
            {[0, 12, 24, 36, 48].map((xPos, i) => (
              <rect
                key={xPos}
                x={xPos}
                y={i % 2 === 0 ? 2 : 0}
                width="5"
                height={i % 2 === 0 ? 10 : 14}
                rx="2.5"
                fill="rgba(255,255,255,0.85)"
              />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}

export default function StudentSpeakingStudioScreen() {
  const { isDark } = useTheme();
  const [activeTab, setActiveTab] = useState('moods'); // 'moods' | 'roles' | 'pronunciation'

  // Mood Studio state
  const [selectedMoodId, setSelectedMoodId] = useState('friendly');
  const [moodStageOpen, setMoodStageOpen] = useState(true);
  const [freeTalkMode, setFreeTalkMode] = useState(false);

  // Role Coach state
  const [selectedRoleId, setSelectedRoleId] = useState('doctor');
  const [streamConfigured, setStreamConfigured] = useState(false);

  // Shared live conversation state (UNLIMITED TIME — count-UP timer only!)
  const [elapsedSec, setElapsedSec] = useState(0);
  const [showUzbek, setShowUzbek] = useState(true);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [sending, setSending] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [gazeOffset, setGazeOffset] = useState({ x: 0, y: 0 });
  const [messages, setMessages] = useState([]);
  const [latestCorrection, setLatestCorrection] = useState(null);
  const [fluencyScore, setFluencyScore] = useState(86);

  const recognitionRef = useRef(null);
  const audioRef = useRef(null);
  const chatEndRef = useRef(null);

  const activeMood = MOODS.find((m) => m.id === selectedMoodId) || MOODS[0];
  const activeRole = ROLES.find((r) => r.id === selectedRoleId) || ROLES[0];

  // Fetch capabilities once (checks if AVATAR_STREAM_ENDPOINT is active)
  useEffect(() => {
    studentApi
      .getSpeakingModes()
      .then((res) => {
        if (res?.streamConfigured) setStreamConfigured(true);
      })
      .catch(() => {
        // Local studio definitions ready
      });
  }, []);

  // Reset conversation smoothly when switching tab, mood, or role
  useEffect(() => {
    setElapsedSec(0);
    setLatestCorrection(null);
    if (activeTab === 'moods') {
      setMessages([
        {
          id: `open-mood-${activeMood.id}`,
          role: 'assistant',
          en: activeMood.openingEn,
          uz: activeMood.openingUz,
        },
      ]);
    } else if (activeTab === 'roles') {
      setMessages([
        {
          id: `open-role-${activeRole.id}`,
          role: 'assistant',
          en: activeRole.openingEn,
          uz: activeRole.openingUz,
        },
      ]);
    }
  }, [activeTab, activeMood.id, activeMood.openingEn, activeMood.openingUz, activeRole.id, activeRole.openingEn, activeRole.openingUz]);

  // Count-UP elapsed timer (NEVER locks out or ends session!)
  useEffect(() => {
    if (activeTab === 'pronunciation') return undefined;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [activeTab, selectedMoodId, selectedRoleId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const speakEnglishText = useCallback(
    (text, audioBase64, audioMimeType) => {
      if (!ttsEnabled || !text) return;
      if (audioBase64) {
        try {
          if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current = null;
          }
          const a = new Audio(`data:${audioMimeType || 'audio/mpeg'};base64,${audioBase64}`);
          audioRef.current = a;
          setIsSpeaking(true);
          a.onended = () => setIsSpeaking(false);
          a.onerror = () => setIsSpeaking(false);
          a.play().catch(() => setIsSpeaking(false));
          return;
        } catch {
          // Fallback to Web Speech API
        }
      }
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text);
          u.lang = 'en-US';
          u.rate = 0.96;
          setIsSpeaking(true);
          u.onend = () => setIsSpeaking(false);
          u.onerror = () => setIsSpeaking(false);
          window.speechSynthesis.speak(u);
        } catch {
          setIsSpeaking(false);
        }
      }
    },
    [ttsEnabled]
  );

  const sendTurn = useCallback(
    async (rawText) => {
      const clean = String(rawText || '').trim();
      if (!clean || sending) return;

      setDraftText('');
      setSending(true);
      const userEntry = { id: `u-${Date.now()}`, role: 'user', en: clean, uz: '' };
      setMessages((prev) => [...prev, userEntry]);

      let resp = null;
      try {
        resp = await studentApi.sendSpeakingStudioTurn({
          mode: activeTab === 'moods' ? activeMood.id : undefined,
          role: activeTab === 'roles' ? activeRole.id : undefined,
          text: clean,
          includeTts: false,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.en })),
        });
      } catch {
        resp = null;
      }

      const replyEn =
        resp?.replyEn ||
        (activeTab === 'moods' && activeMood.id === 'strict'
          ? 'Good start — now expand your sentence with a clear reason using "because"!'
          : 'Great answer! Could you share one more detail about that?');
      const replyUz =
        resp?.replyUz ||
        (activeTab === 'moods' && activeMood.id === 'strict'
          ? "Yaxshi boshlanish — endi 'because' ishlatib fikringizni to'liqroq tushuntiring!"
          : "Ajoyib javob! Shu haqida yana bitta tafsilot aytib bera olasizmi?");
      const correction = resp?.correction || null;
      if (resp?.fluencyScore) setFluencyScore(Number(resp.fluencyScore));
      setLatestCorrection(correction);

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          en: replyEn,
          uz: replyUz,
          correction,
        },
      ]);
      setSending(false);
      speakEnglishText(replyEn, resp?.audioBase64, resp?.audioMimeType);
    },
    [activeTab, activeMood.id, activeRole.id, messages, sending, speakEnglishText]
  );

  const startVoiceCapture = useCallback(() => {
    if (isListening) return;
    const SpeechRec =
      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRec) return;
    try {
      const rec = new SpeechRec();
      recognitionRef.current = rec;
      rec.lang = 'en-US';
      rec.interimResults = false;
      setIsListening(true);
      rec.onresult = (e) => {
        const spoken = e.results?.[0]?.[0]?.transcript || '';
        setIsListening(false);
        if (spoken.trim()) {
          sendTurn(spoken);
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      rec.start();
    } catch {
      setIsListening(false);
    }
  }, [isListening, sendTurn]);

  const stopVoiceCapture = useCallback(() => {
    try {
      recognitionRef.current?.stop?.();
    } catch {
      // ignore
    }
    setIsListening(false);
  }, []);

  // Push-to-talk Spacebar support on Mood stage (when not typing in an input)
  useEffect(() => {
    if (activeTab !== 'moods' || !moodStageOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.code === 'Space' && !e.repeat && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        startVoiceCapture();
      }
    };
    const onKeyUp = (e) => {
      if (e.code === 'Space' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        stopVoiceCapture();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [activeTab, moodStageOpen, startVoiceCapture, stopVoiceCapture]);

  const handleStageMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 14;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 10;
    setGazeOffset({ x: nx, y: ny });
  };

  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';

  return (
    <div className="space-y-5" data-testid="student-speaking-studio">
      {/* Studio Header + 3 Core Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1
            className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em]"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            Speaking Studio
          </h1>
          <p className={`text-xs sm:text-sm mt-0.5 ${muted}`}>
            Cheksiz vaqtli jonli inglizcha suhbat · Kayfiyatli suhbat, 8 ta hayotiy rol va talaffuz mashqi
          </p>
        </div>

        {/* 3 Clean Mode Tabs */}
        <div
          className={`inline-flex rounded-2xl border p-1 gap-1 self-start md:self-auto ${
            isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200'
          }`}
          role="tablist"
        >
          {[
            { id: 'moods', label: 'Kayfiyatli Suhbat', icon: Waves },
            { id: 'roles', label: 'Hayotiy Rollar', icon: Users },
            { id: 'pronunciation', label: '• TALAFFUZ', icon: Radio },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`speaking-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`h-9 px-3.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                  active
                    ? 'bg-[var(--st-blue)] text-white'
                    : isDark
                      ? 'text-slate-300 hover:bg-white/[0.05]'
                      : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon size={14} strokeWidth={2} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ====================================================================
          TAB 1: KAYFIYATLI SUHBAT (Full-Stage Mood Studio — ZERO minute limits)
         ==================================================================== */}
      {activeTab === 'moods' && (
        <div className="space-y-4" data-testid="speaking-moods-panel">
          {/* Mood Selector Strip */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            {MOODS.map((m) => {
              const active = m.id === selectedMoodId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedMoodId(m.id);
                    setMoodStageOpen(true);
                  }}
                  data-testid={`mood-select-${m.id}`}
                  className={`rounded-2xl border-2 p-3 sm:p-4 text-left transition-all ${
                    active
                      ? 'border-[var(--st-blue)] bg-[var(--st-blue-soft)]'
                      : isDark
                        ? 'border-white/[0.08] bg-[#111827] hover:border-white/20'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: m.stageBg }}
                    />
                    <span className="text-xs sm:text-sm font-extrabold truncate">{m.labelUz}</span>
                  </div>
                  <p className={`hidden sm:block text-[11px] mt-1 leading-snug ${muted}`}>
                    {m.taglineUz}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Full-Stage Expressive Mood Canvas */}
          {moodStageOpen && (
            <section
              onMouseMove={handleStageMouseMove}
              style={{ backgroundColor: activeMood.stageBg }}
              data-testid="speaking-mood-stage"
              className="rounded-3xl p-4 sm:p-6 text-white min-h-[540px] flex flex-col justify-between gap-4 transition-colors duration-300"
            >
              {/* Top Stage Bar: ← Chiqish | Centered Mood Title | Unlimited Count-Up Timer */}
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setMoodStageOpen(false)}
                  className="h-9 px-3.5 rounded-full bg-white/18 hover:bg-white/28 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                >
                  <ArrowLeft size={14} strokeWidth={2.2} />
                  <span>Chiqish</span>
                </button>

                <div className="text-xs sm:text-sm font-extrabold tracking-[0.18em] uppercase">
                  {activeMood.upperLabel}
                </div>

                <div
                  data-testid="speaking-elapsed-timer"
                  className="h-9 px-3.5 rounded-full bg-white text-slate-900 text-xs font-mono font-extrabold tabular-nums inline-flex items-center gap-2"
                >
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                  <span>{formatElapsed(elapsedSec)}</span>
                </div>
              </div>

              {/* Center Original Kinetic Persona + Status Pill */}
              <div className="flex flex-col items-center justify-center">
                <BlueKineticPersona
                  moodId={activeMood.id}
                  isListening={isListening}
                  isSpeaking={isSpeaking}
                  gazeOffset={gazeOffset}
                />
                <div className="mt-1 px-4 py-1.5 rounded-full bg-black/15 text-white text-xs font-bold inline-flex items-center gap-2">
                  {isListening ? (
                    <>
                      <Mic size={13} />
                      <span>Tinglayapman — gapiring...</span>
                    </>
                  ) : isSpeaking ? (
                    <>
                      <Volume2 size={13} />
                      <span>Ustoz gapirmoqda...</span>
                    </>
                  ) : (
                    <>
                      <MicOff size={13} />
                      <span>Mikrofon tayyor — bosib turing yoki yozing</span>
                    </>
                  )}
                </div>
              </div>

              {/* Speech Bubbles + Instant Correction + Controls */}
              <div className="max-w-xl w-full mx-auto space-y-3">
                {/* Live Conversation Stream */}
                <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                  {messages.slice(-4).map((m) => (
                    <div
                      key={m.id}
                      className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-semibold leading-relaxed ${
                          m.role === 'user'
                            ? 'bg-black/22 text-white'
                            : 'bg-white text-slate-900'
                        }`}
                      >
                        <div>{m.en}</div>
                        {showUzbek && m.uz && (
                          <div className="text-[11px] font-medium text-slate-500 mt-1">
                            {m.uz}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>

                {/* Instant Correction Card */}
                {latestCorrection && (
                  <div className="rounded-2xl bg-white text-slate-900 p-3 flex items-start gap-2.5 text-xs">
                    <AlertCircle size={16} className="text-rose-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <span className="font-extrabold text-rose-600">
                        {latestCorrection.headlineUz || "Bunday aytilmaydi!"}
                      </span>{' '}
                      <span className="line-through text-rose-500">{latestCorrection.wrong}</span>{' '}
                      <span className="font-extrabold text-emerald-700">
                        → {latestCorrection.right}
                      </span>
                      {latestCorrection.reasonUz && (
                        <p className="text-slate-600 mt-0.5">{latestCorrection.reasonUz}</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Keyboard Input Fallback */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendTurn(draftText);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder="Inglizcha javobingizni yozing yoki mikrofonni bosib turing..."
                    data-testid="speaking-mood-input"
                    className="flex-1 h-11 px-4 rounded-full bg-white text-slate-900 placeholder:text-slate-500 text-xs sm:text-sm font-medium outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!draftText.trim() || sending}
                    aria-label="Yuborish"
                    className="w-11 h-11 rounded-full bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white flex items-center justify-center shrink-0"
                  >
                    <Send size={16} />
                  </button>
                </form>

                {/* Bottom Studio Control Pill Row: Bosib turing (Space) | Erkin suhbat | CC | Sound */}
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onMouseDown={startVoiceCapture}
                    onMouseUp={stopVoiceCapture}
                    onTouchStart={startVoiceCapture}
                    onTouchEnd={stopVoiceCapture}
                    className={`h-11 px-5 rounded-full text-xs font-extrabold inline-flex items-center gap-2 transition-transform active:scale-95 ${
                      isListening
                        ? 'bg-slate-950 text-white'
                        : 'bg-white/25 hover:bg-white/35 text-white'
                    }`}
                  >
                    <Mic size={15} />
                    <span>Bosib turing (Space)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !freeTalkMode;
                      setFreeTalkMode(next);
                      if (next) startVoiceCapture();
                      else stopVoiceCapture();
                    }}
                    className={`h-11 px-4 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                      freeTalkMode
                        ? 'bg-white text-slate-900'
                        : 'bg-black/18 hover:bg-black/28 text-white'
                    }`}
                  >
                    <span>Erkin suhbat</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowUzbek((v) => !v)}
                    aria-label="Tarjima (CC)"
                    className={`w-11 h-11 rounded-full inline-flex items-center justify-center ${
                      showUzbek ? 'bg-white text-slate-900' : 'bg-black/20 text-white'
                    }`}
                  >
                    <Subtitles size={17} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setTtsEnabled((v) => !v)}
                    aria-label="Ovoz"
                    className={`w-11 h-11 rounded-full inline-flex items-center justify-center ${
                      ttsEnabled ? 'bg-white text-slate-900' : 'bg-black/20 text-white'
                    }`}
                  >
                    {ttsEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ====================================================================
          TAB 2: HAYOTIY ROLLAR — 8 Photorealistic Studio Human Coaches
         ==================================================================== */}
      {activeTab === 'roles' && (
        <div className="space-y-4" data-testid="speaking-roles-panel">
          {/* 8 Photorealistic Coach Selector Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {ROLES.map((r) => {
              const active = r.id === selectedRoleId;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRoleId(r.id)}
                  data-testid={`role-card-${r.id}`}
                  className={`rounded-2xl border-2 p-2 text-center transition-all flex flex-col items-center gap-1.5 ${
                    active
                      ? 'border-[var(--st-blue)] bg-[var(--st-blue-soft)]'
                      : isDark
                        ? 'border-white/[0.08] bg-[#111827] hover:border-white/20'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <img
                    src={ROLE_PORTRAITS[r.id]}
                    alt={r.nameEn}
                    className="w-12 h-12 rounded-xl object-cover object-top"
                  />
                  <div className="text-[11px] font-extrabold leading-tight truncate w-full">
                    {r.roleUz}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 2-Column Human Studio Stage (Left Photorealistic Waist-Up Portrait + Right Live Coaching Dialogue) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Photorealistic Studio Portrait Stage */}
            <div className="lg:col-span-5 student-card overflow-hidden flex flex-col">
              <div className="relative aspect-[4/5] sm:aspect-[4/4] lg:aspect-[4/5] w-full overflow-hidden bg-[#0B1220]">
                <img
                  src={ROLE_PORTRAITS[activeRole.id]}
                  alt={`${activeRole.nameEn} — ${activeRole.roleUz}`}
                  data-testid="speaking-role-portrait"
                  className={`w-full h-full object-cover object-top transition-transform duration-500 ${
                    isSpeaking
                      ? 'student-portrait-speaking'
                      : 'student-portrait-breathe'
                  }`}
                />

                {/* Top Overlay: Role Badge + Unlimited Session Timer */}
                <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                  <span className="px-3 py-1 rounded-full bg-slate-950/75 text-white text-[11px] font-extrabold backdrop-blur-sm">
                    {activeRole.badgeUz} · {activeRole.locationUz}
                  </span>
                  <span className="px-3 py-1 rounded-full bg-slate-950/75 text-white text-[11px] font-mono font-bold tabular-nums inline-flex items-center gap-1.5 backdrop-blur-sm">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    <span>{formatElapsed(elapsedSec)}</span>
                  </span>
                </div>

                {/* Bottom Overlay: Coach Identity & Live Audio Ring */}
                <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent text-white">
                  <div className="flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-base sm:text-lg font-extrabold leading-tight truncate">
                        {activeRole.nameEn}
                      </div>
                      <div className="text-xs text-slate-200 mt-0.5">
                        {activeRole.roleUz} · {streamConfigured ? 'HD Video Stream' : 'Studio Voice Coach'}
                      </div>
                    </div>
                    <div
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold inline-flex items-center gap-1.5 shrink-0 ${
                        isSpeaking
                          ? 'bg-emerald-500 text-white'
                          : isListening
                            ? 'bg-rose-600 text-white'
                            : 'bg-white/15 text-white'
                      }`}
                    >
                      <Sparkles size={13} />
                      <span>{isSpeaking ? 'Gapirmoqda' : isListening ? 'Tinglamoqda' : `Ravonlik ${fluencyScore}%`}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Interactive Conversation + Coaching Panel */}
            <div className="lg:col-span-7 student-card p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-[460px]">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--st-border)]">
                <div>
                  <h2 className="text-sm sm:text-base font-extrabold">
                    {activeRole.roleUz} bilan jonli suhbat
                  </h2>
                  <p className={`text-xs ${muted}`}>
                    Vaqt cheklovisiz mashq qiling — har bir xato darhol ko&apos;rsatiladi
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowUzbek((v) => !v)}
                    className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 ${
                      showUzbek
                        ? 'border-[var(--st-blue)] bg-[var(--st-blue-soft)] text-[var(--st-blue)]'
                        : softBg
                    }`}
                  >
                    <Subtitles size={13} />
                    <span>UZ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTtsEnabled((v) => !v)}
                    className={`h-8 w-8 rounded-xl border inline-flex items-center justify-center ${
                      ttsEnabled
                        ? 'border-[var(--st-blue)] bg-[var(--st-blue-soft)] text-[var(--st-blue)]'
                        : softBg
                    }`}
                    aria-label="Ovoz"
                  >
                    {ttsEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  </button>
                </div>
              </div>

              {/* Dialogue History */}
              <div className="flex-1 overflow-y-auto space-y-3 max-h-[290px] pr-1">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-[var(--st-blue)] text-white font-semibold'
                          : isDark
                            ? 'bg-[#0B1220] border border-white/[0.08] text-slate-100'
                            : 'bg-slate-50 border border-slate-200 text-slate-900'
                      }`}
                    >
                      <div>{m.en}</div>
                      {showUzbek && m.uz && (
                        <div className={`text-[11px] mt-1 ${muted}`}>{m.uz}</div>
                      )}
                    </div>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>

              {/* Instant Grammar Coach Banner */}
              {latestCorrection ? (
                <div
                  className={`rounded-2xl border p-3 flex items-start gap-2.5 text-xs ${
                    isDark
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <AlertCircle size={16} className="text-rose-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-extrabold">
                      {latestCorrection.headlineUz || "Bunday aytilmaydi!"}
                    </div>
                    <div className="mt-0.5">
                      <span className="line-through text-rose-500">{latestCorrection.wrong}</span>{' '}
                      <span className="font-extrabold text-emerald-500">→ {latestCorrection.right}</span>
                    </div>
                    <p className={`mt-0.5 ${muted}`}>{latestCorrection.reasonUz}</p>
                  </div>
                </div>
              ) : (
                messages.length > 1 && (
                  <div
                    className={`rounded-2xl border px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold ${
                      isDark
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />
                    <span>Oxirgi gapingiz tabiiy va to&apos;g&apos;ri aytildi! Davom eting.</span>
                  </div>
                )
              )}

              {/* Suggested Natural Replies */}
              <div className="flex flex-wrap gap-1.5">
                {activeRole.suggestedReplies.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    disabled={sending}
                    onClick={() => sendTurn(sug)}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold text-left transition-colors hover:border-[var(--st-blue)] hover:text-[var(--st-blue)] ${softBg}`}
                  >
                    {sug}
                  </button>
                ))}
              </div>

              {/* Voice + Text Reply Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendTurn(draftText);
                }}
                className="flex items-center gap-2 pt-2 border-t border-[var(--st-border)]"
              >
                <button
                  type="button"
                  onClick={isListening ? stopVoiceCapture : startVoiceCapture}
                  aria-label="Mikrofon"
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                    isListening
                      ? 'bg-rose-600 text-white'
                      : 'bg-[var(--st-blue-soft)] text-[var(--st-blue)] border border-[var(--st-blue)]/30'
                  }`}
                >
                  {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
                <input
                  type="text"
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder="Inglizcha javobingizni yozing yoki gapiring..."
                  data-testid="speaking-role-input"
                  className={`flex-1 h-11 px-3.5 rounded-2xl border text-sm outline-none focus:border-[var(--st-blue)] ${softBg}`}
                />
                <TactileButton
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={!draftText.trim() || sending}
                >
                  <Send size={15} />
                  <span className="hidden sm:inline">Yuborish</span>
                </TactileButton>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          TAB 3: • TALAFFUZ — High-Contrast Pronunciation Drill Studio
         ==================================================================== */}
      {activeTab === 'pronunciation' && (
        <div data-testid="speaking-pronunciation-panel">
          <PronunciationDrillCard />
        </div>
      )}
    </div>
  );
}
