import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Stethoscope,
  Shield,
  Plane,
  Coffee,
  Briefcase,
  GraduationCap,
  Mic,
  MicOff,
  Send,
  Volume2,
  Languages,
  RotateCcw,
  Radio,
  AlertCircle,
  CheckCircle2,
  UserRound,
  AudioLines,
} from 'lucide-react';
import { useTheme } from '../../shared/hooks/useTheme';
import Select from '../../shared/components/ui/Select';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import HumanAvatarStage from './components/HumanAvatarStage';
import PronunciationDrillCard from './components/PronunciationDrillCard';

const PERSONA_LIST = [
  {
    id: 'doctor',
    labelUz: 'Shifokor',
    nameEn: 'Dr. Sarah Miller',
    roleUz: 'Klinika shifokori',
    icon: Stethoscope,
    openingEn: 'Good morning! Please take a seat. What brings you into the clinic today?',
    openingUz: "Xayrli tong! Marhamat, o'tiring. Bugun klinikaga nima sababdan keldingiz?",
    suggestedReplies: [
      'I have had a sore throat since yesterday morning.',
      'I feel tired and have a mild headache.',
      'Could you recommend medicine to help me recover?',
    ],
  },
  {
    id: 'police',
    labelUz: 'Politsiyachi',
    nameEn: 'Officer Daniel Brooks',
    roleUz: 'Politsiya ofitseri',
    icon: Shield,
    openingEn: 'Hello there, Officer Brooks here. Is everything alright? How can I help you today?',
    openingUz: "Salom, men ofitser Bruksman. Hammasi joyidami? Sizga qanday yordam bera olaman?",
    suggestedReplies: [
      'Excuse me, I lost my backpack near the metro station.',
      'Could you tell me the quickest way to the central museum?',
      'It is a black bag with my notebook inside.',
    ],
  },
  {
    id: 'airport',
    labelUz: 'Aeroport',
    nameEn: 'Agent Claire Bennett',
    roleUz: 'Aeroport nazorati',
    icon: Plane,
    openingEn: 'Good afternoon! May I see your passport and boarding pass, please?',
    openingUz: "Xayrli kun! Pasportingiz va qo'nish taloningizni ko'rsata olasizmi?",
    suggestedReplies: [
      'Here is my passport. I am traveling for a summer course.',
      'I plan to stay for two weeks in London.',
      'I only have one carry-on bag with me.',
    ],
  },
  {
    id: 'cafe',
    labelUz: 'Kafe',
    nameEn: 'Marco Rossi',
    roleUz: 'Kafe baristasi',
    icon: Coffee,
    openingEn: 'Welcome in! What can I get started for you today — coffee, tea, or something fresh from the bakery?',
    openingUz: "Xush kelibsiz! Bugun nima buyurtma qilasiz — qahva, choy yoki yangi pishiriqmi?",
    suggestedReplies: [
      'I would like a medium iced latte with oat milk, please.',
      'Could I also have a warm croissant?',
      'Thank you! Can I pay by card?',
    ],
  },
  {
    id: 'interview',
    labelUz: 'HR Suhbat',
    nameEn: 'Elena Vance',
    roleUz: 'HR menejer · Ofis',
    icon: Briefcase,
    openingEn: 'Thank you for joining me today. Could you briefly introduce yourself and your main strengths?',
    openingUz: "Bugun suhbatga kelganingiz uchun rahmat. O'zingiz va kuchli tomonlaringiz haqida qisqacha aytib bera olasizmi?",
    suggestedReplies: [
      'I am a fast learner who enjoys solving practical problems.',
      'Recently I built a project that improved team workflow.',
      'I want to grow in an international company.',
    ],
  },
  {
    id: 'ielts',
    labelUz: 'IELTS',
    nameEn: 'Prof. Arthur Sterling',
    roleUz: 'IELTS imtihonchisi',
    icon: GraduationCap,
    openingEn: 'Good morning. Let us begin Speaking Part 1. Do you live in a house or an apartment, and what do you like about it?',
    openingUz: "Xayrli tong. IELTS Speaking 1-qismni boshlaymiz. Siz hovlida yashaysizmi yoki kvartirada va nimasi yoqadi?",
    suggestedReplies: [
      'I live in a bright apartment near a park, and it is very peaceful.',
      'My favorite room is my study area because I can focus there.',
      'In the future, I would like a modern house with a garden.',
    ],
  },
];

const LEVEL_OPTIONS = [
  { value: 'beginner', label: "A2 · Boshlang'ich" },
  { value: 'intermediate', label: "B1 · O'rta" },
  { value: 'advanced', label: 'B2–C1 · Yuqori' },
];

function getAuthHeaders() {
  const token = typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') : null;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function detectLocalQuickMistake(text) {
  const clean = String(text || '').trim();
  const checks = [
    {
      re: /\b(he|she|it|i|you|we|they)\s+well\s+(writes?|speaks?|plays?|works?|reads?)\b/i,
      fn: (m) => ({
        wrong: m[0],
        right: `${m[1]} ${m[2]} well`,
        headlineUz: "Bunday aytilmaydi!",
        reasonUz: "Ingliz tilida 'well' ravishi asosiy fe'ldan keyin qo'yiladi.",
      }),
    },
    {
      re: /\b(he|she|it)\s+(go|work|play|study|have|do)\b/i,
      fn: (m) => {
        const map = { go: 'goes', have: 'has', do: 'does', study: 'studies' };
        const fixed = map[m[2].toLowerCase()] || `${m[2].toLowerCase()}s`;
        return {
          wrong: m[0],
          right: `${m[1]} ${fixed}`,
          headlineUz: "Bunday aytilmaydi!",
          reasonUz: `Present Simple da 3-shaxs birlik (${m[1]}) bilan fe'lga -s/-es qo'shiladi.`,
        };
      },
    },
    {
      re: /\bi\s+am\s+agree\b/i,
      fn: (m) => ({
        wrong: m[0],
        right: 'I agree',
        headlineUz: "Bunday aytilmaydi!",
        reasonUz: "'agree' mustaqil fe'l — oldidan 'am' ishlatilmaydi.",
      }),
    },
    {
      re: /\bgo\s+to\s+home\b/i,
      fn: (m) => ({
        wrong: m[0],
        right: 'go home',
        headlineUz: "Bunday aytilmaydi!",
        reasonUz: "'home' so'zidan oldin 'to' predlogi qo'yilmaydi.",
      }),
    },
  ];
  for (const c of checks) {
    const match = clean.match(c.re);
    if (match) return c.fn(match);
  }
  return null;
}

export default function StudentSpeakingHubScreen() {
  const { isDark } = useTheme();
  const [activeTab, setActiveTab] = useState('avatar'); // 'avatar' | 'pronunciation'
  const [personaId, setPersonaId] = useState('doctor');
  const [level, setLevel] = useState('intermediate');
  const [sessionInfo, setSessionInfo] = useState(null);
  const [avatarState, setAvatarState] = useState('idle'); // 'idle' | 'listening' | 'thinking' | 'speaking'
  const [autoListen, setAutoListen] = useState(false);
  const [showUzSubtitle, setShowUzSubtitle] = useState(true);
  const [messages, setMessages] = useState([]);
  const [suggestedReplies, setSuggestedReplies] = useState(PERSONA_LIST[0].suggestedReplies);
  const [latestCorrection, setLatestCorrection] = useState(null);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [micError, setMicError] = useState('');

  const audioLevelRef = useRef(0);
  const recognitionRef = useRef(null);
  const activeAudioRef = useRef(null);
  const autoListenRef = useRef(autoListen);
  const messagesEndRef = useRef(null);

  autoListenRef.current = autoListen;

  const activePersona = PERSONA_LIST.find((p) => p.id === personaId) || PERSONA_LIST[0];

  const stopSpeechOutput = useCallback(() => {
    audioLevelRef.current = 0;
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop?.();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
  }, []);

  const startListeningRef = useRef(null);

  // Speak English reply + drive 3D Avatar lip-sync amplitude
  const speakAvatarLine = useCallback(
    (text, audioBase64, audioMimeType) => {
      stopSpeechOutput();
      if (!text && !audioBase64) return;

      const onFinishedSpeaking = () => {
        audioLevelRef.current = 0;
        setAvatarState('idle');
        if (autoListenRef.current && startListeningRef.current) {
          window.setTimeout(() => {
            startListeningRef.current?.();
          }, 350);
        }
      };

      if (audioBase64) {
        try {
          const audio = new Audio(`data:${audioMimeType || 'audio/mpeg'};base64,${audioBase64}`);
          activeAudioRef.current = audio;
          let rafId = 0;
          let audioCtx = null;
          try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
              audioCtx = new AudioCtx();
              const src = audioCtx.createMediaElementSource(audio);
              const analyser = audioCtx.createAnalyser();
              analyser.fftSize = 128;
              src.connect(analyser);
              analyser.connect(audioCtx.destination);
              const buf = new Uint8Array(analyser.frequencyBinCount);
              const pump = () => {
                if (audio.paused || audio.ended) return;
                analyser.getByteFrequencyData(buf);
                let sum = 0;
                for (let i = 0; i < buf.length; i++) sum += buf[i];
                audioLevelRef.current = Math.min(1, (sum / buf.length) / 95);
                rafId = window.requestAnimationFrame(pump);
              };
              audio.onplay = () => {
                setAvatarState('speaking');
                pump();
              };
            }
          } catch {
            audio.onplay = () => setAvatarState('speaking');
          }
          audio.onended = () => {
            window.cancelAnimationFrame(rafId);
            audioCtx?.close?.().catch(() => {});
            onFinishedSpeaking();
          };
          audio.onerror = () => {
            window.cancelAnimationFrame(rafId);
            audioCtx?.close?.().catch(() => {});
            onFinishedSpeaking();
          };
          audio.play().catch(onFinishedSpeaking);
          return;
        } catch {
          // Fall through to browser SpeechSynthesis
        }
      }

      if (typeof window !== 'undefined' && window.speechSynthesis && text) {
        try {
          const u = new SpeechSynthesisUtterance(text);
          u.lang = 'en-US';
          u.rate = 0.96;
          u.onstart = () => setAvatarState('speaking');
          u.onend = onFinishedSpeaking;
          u.onerror = onFinishedSpeaking;
          setAvatarState('speaking');
          window.speechSynthesis.speak(u);
          return;
        } catch {
          // ignore
        }
      }
      onFinishedSpeaking();
    },
    [stopSpeechOutput]
  );

  // Initialize Avatar Session (Tier 1 WebRTC / Tier 2 Three.js 3D) whenever persona changes
  useEffect(() => {
    let active = true;
    stopSpeechOutput();
    stopListening();
    setAvatarState('idle');
    setLatestCorrection(null);
    setMicError('');
    setSuggestedReplies(activePersona.suggestedReplies);
    setMessages([
      {
        id: `open-${personaId}`,
        role: 'assistant',
        textEn: activePersona.openingEn,
        textUz: activePersona.openingUz,
      },
    ]);

    fetch(resolveApiUrl('/api/student/avatar/session'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ personaId }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.ok) return;
        setSessionInfo(data);
        if (data.persona?.suggestedReplies?.length) {
          setSuggestedReplies(data.persona.suggestedReplies);
        }
      })
      .catch(() => {
        if (active) setSessionInfo({ tier: 'webgl_3d', provider: 'threejs_humanoid_rig', glbUrl: null });
      });

    return () => {
      active = false;
      stopSpeechOutput();
      stopListening();
    };
  }, [personaId, activePersona, stopSpeechOutput, stopListening]);

  // Auto-scroll conversation feed cleanly
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [messages]);

  const handleSendTurn = useCallback(
    async (rawText) => {
      const clean = String(rawText || '').trim();
      if (!clean || sending) return;
      stopSpeechOutput();
      stopListening();
      setInputText('');
      setMicError('');
      setSending(true);
      setAvatarState('thinking');

      const userMsgId = `u-${Date.now()}`;
      setMessages((prev) => [...prev, { id: userMsgId, role: 'user', textEn: clean }]);

      let resData = null;
      try {
        const resp = await fetch(resolveApiUrl('/api/student/avatar/speak-turn'), {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            personaId,
            level,
            transcript: clean,
            includeTts: false,
            history: messages.slice(-6).map((m) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: m.textEn,
            })),
          }),
        });
        if (resp.ok) {
          const json = await resp.json();
          if (json?.ok) resData = json;
        }
      } catch {
        // Offline / fallback below
      }

      const fallbackCorrection = detectLocalQuickMistake(clean);
      const replyEn =
        resData?.replyEn ||
        'That is very clear! Could you tell me a little more detail about that?';
      const replyUz =
        resData?.replyUz ||
        "Juda tushunarli! Shu haqda yana biroz batafsilroq aytib bera olasizmi?";
      const correction = resData ? resData.liveCorrection : fallbackCorrection;

      setLatestCorrection(correction || null);
      if (Array.isArray(resData?.suggestedReplies) && resData.suggestedReplies.length > 0) {
        setSuggestedReplies(resData.suggestedReplies);
      }

      setMessages((prev) => [
        ...prev.map((m) => (m.id === userMsgId && correction ? { ...m, correction } : m)),
        {
          id: `ai-${Date.now()}`,
          role: 'assistant',
          textEn: replyEn,
          textUz: replyUz,
        },
      ]);

      setSending(false);
      speakAvatarLine(replyEn, resData?.audioBase64, resData?.audioMimeType);
    },
    [personaId, level, messages, sending, speakAvatarLine, stopListening, stopSpeechOutput]
  );

  const startListening = useCallback(() => {
    stopSpeechOutput();
    setMicError('');
    const SpeechRec =
      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRec) {
      setMicError("Brauzeringiz ovozli kiritishni qo'llab-quvvatlamaydi — pastdagi maydonga yozing.");
      return;
    }
    try {
      const rec = new SpeechRec();
      recognitionRef.current = rec;
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setAvatarState('listening');
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        setAvatarState('idle');
        if (transcript.trim()) {
          handleSendTurn(transcript);
        }
      };
      rec.onerror = () => {
        setAvatarState('idle');
        setMicError("Mikrofon ishga tushmadi — ruxsat bering yoki matn bilan yozing.");
      };
      rec.onend = () => {
        setAvatarState((prev) => (prev === 'listening' ? 'idle' : prev));
      };
      rec.start();
    } catch {
      setAvatarState('idle');
      setMicError("Mikrofonni ochishda xatolik yuz berdi.");
    }
  }, [handleSendTurn, stopSpeechOutput]);

  startListeningRef.current = startListening;

  const handleToggleMic = () => {
    if (avatarState === 'listening') {
      stopListening();
      setAvatarState('idle');
    } else {
      startListening();
    }
  };

  const handleResetConversation = () => {
    stopSpeechOutput();
    stopListening();
    setAvatarState('idle');
    setLatestCorrection(null);
    setSuggestedReplies(activePersona.suggestedReplies);
    setMessages([
      {
        id: `open-${personaId}-${Date.now()}`,
        role: 'assistant',
        textEn: activePersona.openingEn,
        textUz: activePersona.openingUz,
      },
    ]);
  };

  const lastAiMsg = [...messages].reverse().find((m) => m.role === 'assistant');

  const cardBg = isDark
    ? 'bg-[#0F1011] border-[#23252A] text-[#F7F8F8]'
    : 'bg-white border-slate-200 text-slate-900';
  const softBg = isDark
    ? 'bg-[#141516] border-[#23252A]'
    : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-[#8A8F98]' : 'text-slate-600';

  return (
    <div className="space-y-5" data-testid="student-speaking-hub">
      {/* Header Row: Title + 2-Tab Segmented Switch */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">
            Speaking Studio
          </h1>
          <p className={`text-xs sm:text-sm mt-0.5 ${muted}`}>
            Jonli inson avatari bilan erkin suhbat va tezkor talaffuz mashqlari
          </p>
        </div>

        {/* 2 Primary Mode Tabs */}
        <div
          className={`inline-flex items-center p-1 rounded-xl border self-start md:self-auto ${softBg}`}
          role="tablist"
          aria-label="Speaking bo'limlari"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'avatar'}
            onClick={() => setActiveTab('avatar')}
            data-testid="tab-live-personas"
            className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'avatar'
                ? 'bg-[#5E6AD2] text-white'
                : `${muted} hover:text-current`
            }`}
          >
            <UserRound size={15} />
            <span>Jonli Personajlar</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'pronunciation'}
            onClick={() => {
              stopSpeechOutput();
              stopListening();
              setActiveTab('pronunciation');
            }}
            data-testid="tab-pronunciation-coach"
            className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'pronunciation'
                ? 'bg-[#5E6AD2] text-white'
                : `${muted} hover:text-current`
            }`}
          >
            <AudioLines size={15} />
            <span>Talaffuz Murabbiyi</span>
          </button>
        </div>
      </div>

      {/* TAB 1: REAL HUMAN AVATAR SPEAKING STUDIO */}
      {activeTab === 'avatar' ? (
        <div className="space-y-4" data-testid="live-avatar-studio">
          {/* Role Switcher Strip + Level + Hands-Free Toggle */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto pb-1 xl:pb-0">
              {PERSONA_LIST.map((p) => {
                const Icon = p.icon;
                const selected = p.id === personaId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPersonaId(p.id)}
                    data-testid={`persona-btn-${p.id}`}
                    className={`h-10 px-3.5 rounded-lg border text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                      selected
                        ? 'bg-[#5E6AD2] border-[#5E6AD2] text-white'
                        : `${cardBg} hover:border-[#5E6AD2]/60`
                    }`}
                  >
                    <Icon size={15} strokeWidth={1.75} />
                    <span>{p.labelUz}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="w-44 sm:w-48">
                <Select
                  value={level}
                  onChange={setLevel}
                  options={LEVEL_OPTIONS}
                  ariaLabel="Ingliz tili darajasi"
                  fullWidth
                />
              </div>
              <button
                type="button"
                onClick={() => setAutoListen((v) => !v)}
                aria-pressed={autoListen}
                className={`h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  autoListen
                    ? isDark
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                    : `${cardBg} ${muted}`
                }`}
              >
                <Radio size={14} />
                <span>Avto-tinglash</span>
              </button>
            </div>
          </div>

          {/* 2-Column Main Studio Layout (1440px split / 390px stacked) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Left: Waist-Up Human Avatar Stage + Bottom Voice Dock */}
            <div className="lg:col-span-7 flex flex-col gap-3">
              <HumanAvatarStage
                personaId={personaId}
                avatarState={avatarState}
                audioLevelRef={audioLevelRef}
                sessionInfo={sessionInfo}
                subtitleEn={lastAiMsg?.textEn || activePersona.openingEn}
                subtitleUz={lastAiMsg?.textUz || activePersona.openingUz}
                showUzSubtitle={showUzSubtitle}
                className="w-full h-[320px] sm:h-[420px] lg:h-[470px]"
              />

              {/* Unified Natural Conversation Controls */}
              <div className={`rounded-xl border p-3.5 space-y-3 ${cardBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleToggleMic}
                    disabled={sending}
                    data-testid="avatar-mic-btn"
                    className={`h-11 px-5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                      avatarState === 'listening'
                        ? 'bg-[#DC2626] hover:bg-rose-700 text-white'
                        : 'bg-[#5E6AD2] hover:bg-[#6E7AE2] text-white'
                    }`}
                  >
                    {avatarState === 'listening' ? <MicOff size={17} /> : <Mic size={17} />}
                    <span>
                      {avatarState === 'listening'
                        ? "Tinglanmoqda... To'xtatish"
                        : 'Mikrofonni bosib gapiring'}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => speakAvatarLine(lastAiMsg?.textEn || activePersona.openingEn)}
                      className={`h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${softBg}`}
                    >
                      <Volume2 size={15} />
                      <span className="hidden sm:inline">Eshitish</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowUzSubtitle((s) => !s)}
                      aria-pressed={showUzSubtitle}
                      className={`h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                        showUzSubtitle
                          ? 'border-[#5E6AD2] text-[#5E6AD2]'
                          : `${softBg} ${muted}`
                      }`}
                    >
                      <Languages size={15} />
                      <span>UZ</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleResetConversation}
                      aria-label="Suhbatni qaytadan boshlash"
                      className={`h-10 w-10 rounded-lg border inline-flex items-center justify-center ${softBg}`}
                    >
                      <RotateCcw size={15} />
                    </button>
                  </div>
                </div>

                {micError && <p className="text-xs text-amber-500">{micError}</p>}

                {/* Clean Text Input Fallback */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendTurn(inputText);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder="Yoki inglizcha gap yozing (masalan: He well writes English)..."
                    data-testid="avatar-text-input"
                    className={`flex-1 h-10 px-3.5 rounded-lg border text-xs sm:text-sm outline-none focus:border-[#5E6AD2] ${softBg}`}
                  />
                  <button
                    type="submit"
                    disabled={!inputText.trim() || sending}
                    data-testid="avatar-text-submit"
                    className="h-10 px-4 rounded-lg bg-[#5E6AD2] hover:bg-[#6E7AE2] disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Send size={14} />
                    <span>Yuborish</span>
                  </button>
                </form>
              </div>
            </div>

            {/* Right: Instant "Bunday aytilmaydi -> To'g'risi" Card + Live Transcript + Quick Prompts */}
            <div className="lg:col-span-5 flex flex-col gap-3">
              {/* Live Grammar & Pronunciation Correction Card */}
              <div
                className={`rounded-xl border p-4 space-y-2 ${
                  latestCorrection
                    ? isDark
                      ? 'bg-[#171215] border-rose-500/35'
                      : 'bg-rose-50/70 border-rose-200'
                    : cardBg
                }`}
                data-testid="live-correction-card"
              >
                <div className="flex items-center gap-2">
                  {latestCorrection ? (
                    <AlertCircle size={16} className="text-rose-500 shrink-0" />
                  ) : (
                    <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                  )}
                  <h2 className="text-xs font-semibold uppercase tracking-wider">
                    {latestCorrection ? latestCorrection.headlineUz : 'Jonli nutq nazorati'}
                  </h2>
                </div>

                {latestCorrection ? (
                  <div className="space-y-1.5 text-xs sm:text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="line-through text-rose-500 font-medium">
                        &ldquo;{latestCorrection.wrong}&rdquo;
                      </span>
                      <span className={muted}>→</span>
                      <span className="font-semibold text-emerald-500">
                        &ldquo;{latestCorrection.right}&rdquo;
                      </span>
                    </div>
                    <p className={`text-xs leading-relaxed ${muted}`}>
                      {latestCorrection.reasonUz}
                    </p>
                  </div>
                ) : (
                  <p className={`text-xs leading-relaxed ${muted}`}>
                    Gapirganingizda grammatika yoki talaffuz xatosi bo&apos;lsa, shu yerda darhol
                    <span className="font-medium text-current"> &ldquo;Bunday aytilmaydi → To&apos;g&apos;risi&rdquo; </span>
                    ko&apos;rsatilib, suhbat davom etadi.
                  </p>
                )}
              </div>

              {/* Conversation History */}
              <div
                className={`flex-1 rounded-xl border p-4 flex flex-col min-h-[260px] max-h-[380px] ${cardBg}`}
              >
                <div className={`text-[11px] font-semibold uppercase tracking-wider pb-2.5 border-b ${isDark ? 'border-[#23252A]' : 'border-slate-200'} ${muted}`}>
                  Suhbat tarixi · {activePersona.nameEn}
                </div>

                <div className="flex-1 overflow-y-auto py-3 space-y-3">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                          msg.role === 'user'
                            ? 'bg-[#5E6AD2] text-white'
                            : isDark
                              ? 'bg-[#18191A] border border-[#23252A] text-[#F7F8F8]'
                              : 'bg-slate-100 text-slate-900'
                        }`}
                      >
                        <div>{msg.textEn}</div>
                        {msg.role === 'assistant' && showUzSubtitle && msg.textUz && (
                          <div className={`mt-1 text-[11px] ${muted}`}>{msg.textUz}</div>
                        )}
                      </div>
                      {msg.correction && (
                        <div className="mt-1 text-[11px] text-rose-500">
                          To&apos;g&apos;risi:{' '}
                          <span className="font-semibold text-emerald-500">
                            {msg.correction.right}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                  {sending && (
                    <div className={`text-xs ${muted}`}>
                      {activePersona.nameEn} javob tayyorlamoqda...
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Suggested Quick Replies */}
                <div className={`pt-2.5 border-t space-y-1.5 ${isDark ? 'border-[#23252A]' : 'border-slate-200'}`}>
                  <div className={`text-[11px] font-medium ${muted}`}>Tezkor namuna javoblar:</div>
                  <div className="flex flex-col gap-1.5">
                    {suggestedReplies.slice(0, 2).map((rep, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSendTurn(rep)}
                        disabled={sending}
                        className={`text-left text-xs px-3 py-2 rounded-lg border transition-colors hover:border-[#5E6AD2] ${softBg}`}
                      >
                        {rep}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* TAB 2: VIRAL PRONUNCIATION COACH */
        <PronunciationDrillCard />
      )}
    </div>
  );
}
