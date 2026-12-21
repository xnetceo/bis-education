import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Radio,
  Send,
  Subtitles,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  MessageCircle,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import PronunciationDrillCard from './components/PronunciationDrillCard';

// Full-environment photorealistic portraits (role-matched backgrounds: hospital, airport, cafe, office, hotel, store, street, exam room)
import doctorPortrait from '../../assets/images/speaking_doctor_portrait_1797171068239.jpg';
import airportPortrait from '../../assets/images/speaking_airport_portrait_1797171071501.jpg';
import cafePortrait from '../../assets/images/speaking_cafe_portrait_1797171069030.jpg';
import interviewPortrait from '../../assets/images/speaking_interview_portrait_1797171070942.jpg';
import policePortrait from '../../assets/images/speaking_police_portrait_1797171072064.jpg';
import ieltsPortrait from '../../assets/images/speaking_ielts_portrait_1797171072285.jpg';
import hotelPortrait from '../../assets/images/speaking_hotel_portrait_1797171126413.jpg';
import shopPortrait from '../../assets/images/speaking_shop_portrait_1797171140557.jpg';

const ROLES = [
  {
    id: 'doctor',
    name: 'Dr. Sarah Miller',
    roleUz: 'Shifokor / Hamshira',
    locationUz: 'Shahar klinikasi',
    badgeUz: 'Shifoxona',
    photo: doctorPortrait,
    accent: '#0EA5A4',
    openingEn: 'Good morning! Please have a seat. What symptoms are bothering you today?',
    openingUz: "Xayrli tong! Marhamat, o'tiring. Bugun sizni qanday shikoyatlar bezovta qilyapti?",
    hints: [
      'I have had a sore throat since yesterday.',
      'My head aches when I study late.',
    ],
  },
  {
    id: 'cafe',
    name: 'Marco Rossi',
    roleUz: 'Barista',
    locationUz: 'Shahar qahvaxonasi',
    badgeUz: 'Kafe',
    photo: cafePortrait,
    accent: '#B45309',
    openingEn: 'Welcome in! What can I brew for you today — coffee, matcha, or a warm croissant?',
    openingUz: "Xush kelibsiz! Bugun nima tayyorlab beray — qahva, matcha yoki yangi kruassanmi?",
    hints: [
      'A medium iced latte with oat milk, please.',
      'Can I also get a warm croissant for here?',
    ],
  },
  {
    id: 'airport',
    name: 'Claire Bennett',
    roleUz: 'Aeroport nazorati',
    locationUz: 'Xalqaro terminal',
    badgeUz: 'Sayohat',
    photo: airportPortrait,
    accent: '#2563EB',
    openingEn: 'Good afternoon! May I see your passport? What is the purpose of your trip today?',
    openingUz: "Xayrli kun! Pasportingizni ko'rsata olasizmi? Safar maqsadingiz nima?",
    hints: [
      'I am traveling to London for a summer course.',
      'I will stay for two weeks.',
    ],
  },
  {
    id: 'interview',
    name: 'Elena Vance',
    roleUz: 'HR Menejer',
    locationUz: 'Zamonaviy ofis',
    badgeUz: 'Ish suhbati',
    photo: interviewPortrait,
    accent: '#4F46E5',
    openingEn: 'Thank you for coming in today. Could you briefly tell me about yourself and your strengths?',
    openingUz: "Bugun suhbatga kelganingiz uchun rahmat. O'zingiz va kuchli tomonlaringiz haqida ayting.",
    hints: [
      'I am a fast learner who loves solving problems in a team.',
      'I want to grow in an international company.',
    ],
  },
  {
    id: 'police',
    name: 'Officer Daniel Brooks',
    roleUz: 'Politsiya ofitseri',
    locationUz: 'Shahar markazi',
    badgeUz: "Yo'l / Yordam",
    photo: policePortrait,
    accent: '#1D4ED8',
    openingEn: 'Hello there, Officer Brooks here. Is everything alright? How can I help you today?',
    openingUz: "Salom, men ofitser Bruksman. Hammasi joyidami? Sizga qanday yordam bera olaman?",
    hints: [
      'Excuse me, how do I walk to the city museum?',
      'I lost my black backpack near the metro station.',
    ],
  },
  {
    id: 'hotel',
    name: 'Hannah Sterling',
    roleUz: 'Mehmonxona qabulxonasi',
    locationUz: 'Grand Hotel lobbi',
    badgeUz: 'Check-in',
    photo: hotelPortrait,
    accent: '#7C3AED',
    openingEn: 'Good evening and welcome to Grand Hotel! Do you have a reservation under your name?',
    openingUz: "Xayrli kech, Grand Hotelga xush kelibsiz! Ismingizga xona band qilinganmi?",
    hints: [
      'Yes, I booked a single room for three nights.',
      'What time is breakfast served?',
    ],
  },
  {
    id: 'shop',
    name: 'Liam Carter',
    roleUz: 'Sotuvchi konsultant',
    locationUz: 'Savdo markazi',
    badgeUz: 'Xarid',
    photo: shopPortrait,
    accent: '#059669',
    openingEn: 'Hi there! Welcome to the store. Are you looking for something specific today?',
    openingUz: "Salom! Do'konimizga xush kelibsiz. Bugun aniq bir narsa izlayapsizmi?",
    hints: [
      'Do you have this jacket in medium size?',
      'Can I try these sneakers on?',
    ],
  },
  {
    id: 'ielts',
    name: 'Prof. Arthur Sterling',
    roleUz: 'IELTS Imtihonchisi',
    locationUz: 'Imtihon xonasi',
    badgeUz: 'IELTS Speaking',
    photo: ieltsPortrait,
    accent: '#334155',
    openingEn: 'Good morning. Let us begin IELTS Speaking Part 1. Do you prefer spending free time indoors or outdoors?',
    openingUz: "Xayrli tong. IELTS Speaking 1-qismni boshlaymiz. Bo'sh vaqtingizni uyda o'tkazasizmi yoki tashqarida?",
    hints: [
      'I prefer outdoors because fresh air clears my mind.',
      'On weekends I play football with friends.',
    ],
  },
];

const COACHES = [
  {
    id: 'friendly',
    name: 'Alex',
    roleUz: "Do'stona suhbatdosh",
    locationUz: 'Qulay kundalik muloqot',
    badgeUz: 'Friendly',
    photo: cafePortrait,
    accent: '#10B981',
    openingEn: 'Hey! How is your day going? Tell me something interesting from your week!',
    openingUz: "Salom! Kuningiz qanday o'tyapti? Haftangizdagi qiziqarli voqeadan aytib bering!",
    hints: ['My week was busy but great!', 'I am learning English every day.'],
  },
  {
    id: 'strict',
    name: 'Coach Victor',
    roleUz: "Talabchan murabbiy",
    locationUz: 'Xatoni darhol tuzatadi',
    badgeUz: 'Strict',
    photo: ieltsPortrait,
    accent: '#DC2626',
    openingEn: 'Focus up! Give me one clear, complete English sentence about your goal this month.',
    openingUz: "Diqqatni jamlang! Shu oydagi maqsadingiz haqida bitta to'liq inglizcha gap ayting.",
    hints: ['My goal is to speak fluently without fear because I need it for work.'],
  },
  {
    id: 'witty',
    name: 'Sam',
    roleUz: 'Hazilkash suhbatdosh',
    locationUz: 'Yengil va quvnoq suhbat',
    badgeUz: 'Witty',
    photo: shopPortrait,
    accent: '#5E6AD2',
    openingEn: 'If your alarm clock could talk every morning, what would it say to you?',
    openingUz: "Agar budilnigingiz har tong gapira olganida, sizga nima degan bo'lardi?",
    hints: ['It would probably laugh and tell me to get out of bed!'],
  },
];

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error("Audio o'qib bo'lmadi"));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedMime() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') return '';
  const list = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const t of list) {
    try {
      if (window.MediaRecorder.isTypeSupported?.(t)) return t;
    } catch {}
  }
  return '';
}

function VoiceNoteBubblePlayer({ src, durationSec, isMine }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    return () => {
      try {
        audioRef.current?.pause?.();
      } catch {}
    };
  }, []);

  const toggle = () => {
    const el = audioRef.current;
    if (!el || !src) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      el.play().catch(() => setPlaying(false));
      setPlaying(true);
    }
  };

  return (
    <div className="flex items-center gap-2.5 min-w-[168px]">
      {src && (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onTimeUpdate={(e) => {
            const d = e.currentTarget.duration || durationSec || 1;
            setProgress(Math.min(100, Math.round((e.currentTarget.currentTime / d) * 100)));
          }}
          onEnded={() => {
            setPlaying(false);
            setProgress(0);
          }}
          onPause={() => setPlaying(false)}
          className="hidden"
        />
      )}
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "To'xtatish" : 'Tinglash'}
        className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95"
        style={{
          background: isMine ? 'rgba(255,255,255,0.22)' : 'var(--st-blue)',
          color: '#FFFFFF',
        }}
      >
        {playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
      </button>
      <div className="flex-1 min-w-[80px] space-y-1">
        <div
          className="h-1.5 rounded-full overflow-hidden"
          style={{ background: isMine ? 'rgba(255,255,255,0.25)' : 'rgba(148,163,184,0.3)' }}
        >
          <div
            className="h-full rounded-full transition-all duration-150"
            style={{
              width: `${Math.max(playing ? 4 : 0, progress)}%`,
              background: isMine ? '#FFFFFF' : 'var(--st-blue)',
            }}
          />
        </div>
        <div className="text-[10px] tabular-nums opacity-80">
          {durationSec ? fmtTime(durationSec) : 'Ovozli xabar'}
        </div>
      </div>
    </div>
  );
}

export default function StudentSpeakingStudioScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();

  // Lobby vs Active session (NEVER auto-jumps into AI chat!)
  const [lobbyTab, setLobbyTab] = useState('roles'); // 'roles' | 'coaches' | 'pronunciation'
  const [sessionMode, setSessionMode] = useState('lobby'); // 'lobby' | 'chat' | 'call' | 'summary'
  const [activePersona, setActivePersona] = useState(ROLES[0]);
  const [langMode, setLangMode] = useState('bilingual'); // 'bilingual' | 'en' | 'uz'
  const [showUzbek, setShowUzbek] = useState(true);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [autoVad, setAutoVad] = useState(true);

  // Active chat/call state
  const [messages, setMessages] = useState([]);
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [waveBars, setWaveBars] = useState(() => Array(18).fill(18));
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [latestCorrection, setLatestCorrection] = useState(null);
  const [sessionSummary, setSessionSummary] = useState(null);

  // Refs (guaranteed safe cleanup on unmount / session end)
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const recordStartMsRef = useRef(0);
  const discardOnStopRef = useRef(false);
  const startingMicRef = useRef(false);
  const pendingStopRef = useRef(false);
  const audioCtxRef = useRef(null);
  const vadRafRef = useRef(0);
  const playbackAudioRef = useRef(null);
  const chatEndRef = useRef(null);
  const objectUrlsRef = useRef([]);
  const sessionModeRef = useRef('lobby');
  const autoVadRef = useRef(true);
  const startRecordingRef = useRef(null);

  useEffect(() => {
    sessionModeRef.current = sessionMode;
  }, [sessionMode]);

  useEffect(() => {
    autoVadRef.current = autoVad;
  }, [autoVad]);

  const stopAudioMonitoring = useCallback(() => {
    if (vadRafRef.current) {
      try { cancelAnimationFrame(vadRafRef.current); } catch {}
      vadRafRef.current = 0;
    }
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close?.(); } catch {}
      audioCtxRef.current = null;
    }
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  }, []);

  const stopAllMedia = useCallback(() => {
    pendingStopRef.current = true;
    startingMicRef.current = false;
    discardOnStopRef.current = true;
    stopAudioMonitoring();
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    mediaRecorderRef.current = null;
    try { mediaStreamRef.current?.getTracks?.().forEach((t) => t.stop()); } catch {}
    mediaStreamRef.current = null;
    try { playbackAudioRef.current?.pause?.(); } catch {}
    playbackAudioRef.current = null;
    try { window.speechSynthesis?.cancel?.(); } catch {}
    setIsRecording(false);
    setIsSpeaking(false);
    setRecordSec(0);
  }, [stopAudioMonitoring]);

  useEffect(() => {
    return () => {
      stopAllMedia();
      for (const u of objectUrlsRef.current) {
        try { URL.revokeObjectURL(u); } catch {}
      }
      objectUrlsRef.current = [];
    };
  }, [stopAllMedia]);

  // Call duration clock
  useEffect(() => {
    if (sessionMode !== 'call') return undefined;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [sessionMode]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const playReplyVoice = useCallback(
    (text, lang = 'en', audioDataUrl = null, onDone = null) => {
      const finish = () => {
        setIsSpeaking(false);
        if (typeof onDone === 'function') onDone();
      };
      if (!ttsEnabled || !text) {
        finish();
        return;
      }
      if (audioDataUrl) {
        try {
          playbackAudioRef.current?.pause?.();
          const a = new Audio(audioDataUrl);
          playbackAudioRef.current = a;
          setIsSpeaking(true);
          a.onended = finish;
          a.onerror = finish;
          a.play().catch(finish);
          return;
        } catch {}
      }
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text);
          u.lang = String(lang || 'en').toLowerCase().startsWith('uz') ? 'uz-UZ' : 'en-US';
          u.rate = 0.96;
          setIsSpeaking(true);
          u.onend = finish;
          u.onerror = finish;
          window.speechSynthesis.speak(u);
          return;
        } catch {
          finish();
          return;
        }
      }
      finish();
    },
    [ttsEnabled]
  );

  const sendTurn = useCallback(
    async ({ text = '', audioBlob = null, durationSec = 0 }) => {
      const cleanText = String(text || '').trim();
      if (!cleanText && !audioBlob) return;
      if (sending) return;

      let localVoiceUrl = '';
      let mimeType = 'audio/webm';
      let audioBase64 = '';
      if (audioBlob) {
        mimeType = String(audioBlob.type || 'audio/webm').split(';')[0] || 'audio/webm';
        localVoiceUrl = URL.createObjectURL(audioBlob);
        objectUrlsRef.current.push(localVoiceUrl);
        try {
          audioBase64 = await blobToDataUrl(audioBlob);
        } catch {
          toast.error("Ovoz faylini o'qib bo'lmadi.");
          return;
        }
      }

      setDraftText('');
      setSending(true);
      const userMsgId = `u-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: 'user',
          text: cleanText,
          voiceUrl: localVoiceUrl,
          durationSec,
          transcribing: Boolean(audioBlob),
        },
      ]);

      try {
        const resp = await studentApi.sendVoiceTurn({
          text: cleanText || undefined,
          audioBase64: audioBase64 || undefined,
          mimeType,
          langMode,
          roleId: activePersona.id,
          scenario: `${activePersona.name} (${activePersona.roleUz}) — ${activePersona.locationUz}`,
          includeTts: ttsEnabled,
          history: messages.slice(-6).map((m) => ({
            role: m.role,
            text: m.text || m.en || '',
          })),
        });

        if (!resp?.ok) {
          throw new Error(resp?.error || "AI javob qaytarmadi.");
        }

        const transcript = String(resp.transcript || cleanText).trim();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === userMsgId ? { ...m, text: transcript, transcribing: false } : m
          )
        );

        const mistakes = Array.isArray(resp.mistakes) ? resp.mistakes : [];
        if (mistakes.length > 0) setLatestCorrection(mistakes[0]);

        const aiText = String(resp.replyText || '').trim();
        const aiUz = resp.replyLang === 'uz' ? '' : String(resp.translationUz || '').trim();
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: aiText,
            translationUz: aiUz,
            lang: resp.replyLang || 'en',
            audioDataUrl: resp.audioDataUrl || null,
            mistakes,
            nextHintUz: resp.nextHintUz || '',
            suggestedRepliesEn: Array.isArray(resp.suggestedRepliesEn) ? resp.suggestedRepliesEn : [],
          },
        ]);

        // Auto-play reply in Call mode (and when TTS enabled in Chat mode)
        if (sessionModeRef.current === 'call' || ttsEnabled) {
          playReplyVoice(aiText, resp.replyLang || 'en', resp.audioDataUrl || null, () => {
            if (sessionModeRef.current === 'call' && autoVadRef.current) {
              setTimeout(() => {
                if (sessionModeRef.current === 'call' && autoVadRef.current) {
                  startRecordingRef.current?.(true);
                }
              }, 350);
            }
          });
        }
      } catch (err) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === userMsgId
              ? { ...m, transcribing: false, failed: true, errorMsg: err?.message || 'Xatolik' }
              : m
          )
        );
        toast.error(err?.message || "AI bilan bog'lanishda xatolik yuz berdi.");
      } finally {
        setSending(false);
      }
    },
    [sending, langMode, activePersona, ttsEnabled, messages, playReplyVoice, toast]
  );

  const stopRecording = useCallback((discard = false) => {
    discardOnStopRef.current = discard;
    pendingStopRef.current = true;
    stopAudioMonitoring();
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        setIsRecording(false);
        setRecordSec(0);
      }
    } catch {
      setIsRecording(false);
      setRecordSec(0);
    }
  }, [stopAudioMonitoring]);

  const startRecording = useCallback(
    async (enableVadForCall = false) => {
      if (isRecording || sending || startingMicRef.current) return;
      if (typeof window === 'undefined' || !navigator?.mediaDevices?.getUserMedia || typeof window.MediaRecorder === 'undefined') {
        toast.error("Brauzeringiz ovoz yozishni qo'llab-quvvatlamaydi. Matn yozishingiz mumkin.");
        return;
      }

      startingMicRef.current = true;
      pendingStopRef.current = false;
      discardOnStopRef.current = false;

      // Silence AI voice before recording (prevents echo)
      try { playbackAudioRef.current?.pause?.(); } catch {}
      try { window.speechSynthesis?.cancel?.(); } catch {}
      setIsSpeaking(false);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (pendingStopRef.current) {
          try { stream.getTracks().forEach((t) => t.stop()); } catch {}
          startingMicRef.current = false;
          return;
        }
        mediaStreamRef.current = stream;
        const mime = pickSupportedMime();
        const mr = mime
          ? new window.MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 128000 })
          : new window.MediaRecorder(stream);

        audioChunksRef.current = [];
        mediaRecorderRef.current = mr;
        recordStartMsRef.current = Date.now();

        mr.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };

        mr.onstop = () => {
          stopAudioMonitoring();
          const durationSec = Math.max(1, Math.round((Date.now() - recordStartMsRef.current) / 1000));
          const shouldDiscard = discardOnStopRef.current;
          discardOnStopRef.current = false;
          try { stream.getTracks().forEach((t) => t.stop()); } catch {}
          mediaStreamRef.current = null;
          mediaRecorderRef.current = null;
          setIsRecording(false);
          setRecordSec(0);

          if (shouldDiscard) {
            audioChunksRef.current = [];
            return;
          }
          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];
          if (!chunks.length) {
            toast.error("Ovoz yozilmadi — mikrofonga yaqinroq gapiring.");
            return;
          }
          const blob = new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' });
          if (blob.size < 300) {
            toast.error("Ovoz juda qisqa — kamida 1 soniya gapiring.");
            return;
          }
          sendTurn({ audioBlob: blob, durationSec });
        };

        mr.start(200);
        startingMicRef.current = false;
        setIsRecording(true);
        setRecordSec(0);
        recordTimerRef.current = window.setInterval(() => {
          setRecordSec(Math.floor((Date.now() - recordStartMsRef.current) / 1000));
        }, 250);

        // Live waveform visualization + optional hands-free VAD in Call mode
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            audioCtxRef.current = ctx;
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser);
            const timeBuf = new Uint8Array(analyser.fftSize);
            let heardSpeech = false;
            let lastVoiceMs = Date.now();
            const startMs = Date.now();
            let frameIdx = 0;

            const tick = () => {
              if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== 'recording') return;
              analyser.getByteTimeDomainData(timeBuf);
              let sum = 0;
              for (let i = 0; i < timeBuf.length; i++) {
                const v = (timeBuf[i] - 128) / 128;
                sum += v * v;
              }
              const rms = Math.sqrt(sum / timeBuf.length);
              if (frameIdx++ % 3 === 0) {
                const amp = Math.min(100, Math.max(12, Math.round(rms * 380)));
                setWaveBars((prev) => [...prev.slice(1), amp]);
              }
              if (enableVadForCall && autoVadRef.current) {
                const now = Date.now();
                if (rms > 0.025) {
                  heardSpeech = true;
                  lastVoiceMs = now;
                } else if (heardSpeech && now - lastVoiceMs > 1400) {
                  stopRecording(false);
                  return;
                } else if (!heardSpeech && now - startMs > 15000) {
                  stopRecording(true);
                  return;
                }
              }
              vadRafRef.current = requestAnimationFrame(tick);
            };
            vadRafRef.current = requestAnimationFrame(tick);
          }
        } catch {}
      } catch (err) {
        startingMicRef.current = false;
        setIsRecording(false);
        toast.error(
          err?.name === 'NotAllowedError'
            ? "Mikrofonga ruxsat berilmagan. Brauzer manzil satridan ruxsat bering."
            : "Mikrofonni ishga tushirib bo'lmadi."
        );
      }
    },
    [isRecording, sending, sendTurn, stopAudioMonitoring, stopRecording, toast]
  );

  useEffect(() => {
    startRecordingRef.current = startRecording;
  }, [startRecording]);

  const startSession = (persona, mode) => {
    stopAllMedia();
    setActivePersona(persona);
    setElapsedSec(0);
    setLatestCorrection(null);
    setSessionSummary(null);
    setMessages([
      {
        id: `open-${persona.id}-${Date.now()}`,
        role: 'assistant',
        text: langMode === 'uz' ? persona.openingUz : persona.openingEn,
        translationUz: langMode === 'uz' ? '' : persona.openingUz,
        lang: langMode === 'uz' ? 'uz' : 'en',
        nextHintUz: persona.hints?.[0] ? `Masalan: "${persona.hints[0]}"` : '',
      },
    ]);
    setSessionMode(mode);

    if (mode === 'call') {
      const opening = langMode === 'uz' ? persona.openingUz : persona.openingEn;
      setTimeout(() => {
        playReplyVoice(opening, langMode === 'uz' ? 'uz' : 'en', null, () => {
          if (sessionModeRef.current === 'call' && autoVadRef.current) {
            startRecordingRef.current?.(true);
          }
        });
      }, 250);
    }
  };

  const switchSessionMode = (nextMode) => {
    stopAllMedia();
    setSessionMode(nextMode);
    if (nextMode === 'call' && autoVadRef.current) {
      setTimeout(() => {
        if (sessionModeRef.current === 'call') {
          startRecordingRef.current?.(true);
        }
      }, 250);
    }
  };

  const endSession = () => {
    stopAllMedia();
    const userTurns = messages.filter((m) => m.role === 'user').length;
    const allCorrections = messages.flatMap((m) =>
      Array.isArray(m.mistakes) ? m.mistakes : []
    );
    const correctionsCount = allCorrections.length;
    if (userTurns > 0) {
      setSessionSummary({
        persona: activePersona,
        userTurns,
        correctionsCount,
        corrections: allCorrections,
        durationSec: elapsedSec,
      });
      setSessionMode('summary');
    } else {
      setSessionMode('lobby');
    }
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const personaList = lobbyTab === 'coaches' ? COACHES : ROLES;

  return (
    <div className="w-full" data-testid="student-speaking-studio">
      <style>{`
        @keyframes bisCallBreath {
          0%, 100% { transform: scale(1.02) translate3d(0, 0, 0); }
          50% { transform: scale(1.055) translate3d(0, -6px, 0); }
        }
        @keyframes bisTalkPulse {
          0%, 100% { transform: scale(1.045) translate3d(0, -2px, 0); }
          50% { transform: scale(1.075) translate3d(0, -8px, 0); }
        }
        @keyframes bisRingPing {
          0%, 100% { opacity: 0.45; transform: scale(1); }
          50% { opacity: 0.9; transform: scale(1.06); }
        }
      `}</style>

      {/* ====================================================================
          LOBBY — Clean Selection (NEVER auto-enters chat!)
         ==================================================================== */}
      {sessionMode === 'lobby' && (
        <div className="space-y-5 pb-8">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Speaking Studio</h1>
                <p className={`text-xs sm:text-sm mt-0.5 ${muted}`}>
                  Avval suhbatdoshni tanlang, so&apos;ng <strong>Ovozli xabar</strong> yoki <strong>Jonli suhbat</strong> ni boshlang
                </p>
              </div>

              {/* Language selector */}
              <div
                className={`inline-flex rounded-xl border p-0.5 gap-0.5 self-start ${cardBg}`}
                role="group"
                aria-label="Suhbat tili"
              >
                {[
                  { id: 'bilingual', label: 'UZ + EN' },
                  { id: 'en', label: 'EN' },
                  { id: 'uz', label: 'UZ' },
                ].map((lm) => (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() => setLangMode(lm.id)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      langMode === lm.id ? 'bg-[var(--st-blue)] text-white' : `${muted} hover:opacity-80`
                    }`}
                  >
                    {lm.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Category tabs (mobile safe scroll) */}
            <div className={`inline-flex max-w-full overflow-x-auto rounded-xl border p-1 gap-1 self-start ${cardBg}`}>
              {[
                { id: 'roles', label: 'Hayotiy rollar (8)', icon: Users },
                { id: 'coaches', label: 'Suhbatdoshlar (3)', icon: Sparkles },
                { id: 'pronunciation', label: 'Talaffuz', icon: Radio },
              ].map((t) => {
                const Icon = t.icon;
                const active = lobbyTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setLobbyTab(t.id)}
                    className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                      active ? 'bg-[var(--st-blue)] text-white' : `${muted} hover:opacity-80`
                    }`}
                  >
                    <Icon size={14} />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {lobbyTab === 'pronunciation' ? (
            <PronunciationDrillCard isDark={isDark} />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {personaList.map((p) => (
                <article
                  key={p.id}
                  className={`rounded-2xl border overflow-hidden flex flex-col ${cardBg}`}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-900">
                    <img
                      src={p.photo}
                      alt={`${p.name} — ${p.locationUz}`}
                      className="w-full h-full object-cover object-top transition-transform duration-500 hover:scale-105"
                      loading="lazy"
                    />
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(to top, rgba(9,13,22,0.88) 0%, rgba(9,13,22,0.22) 48%, rgba(9,13,22,0) 100%)',
                      }}
                    />
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/55 text-white text-[10px] font-semibold">
                      {p.badgeUz}
                    </span>
                    <div className="absolute bottom-2.5 left-3 right-3 text-white">
                      <div className="text-sm font-bold leading-tight truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-200 truncate">
                        {p.roleUz} · {p.locationUz}
                      </div>
                    </div>
                  </div>

                  <div className="p-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => startSession(p, 'chat')}
                      className={`h-9 px-2 rounded-xl border text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        isDark
                          ? 'bg-white/[0.04] border-white/[0.1] text-white hover:bg-white/[0.09]'
                          : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <MessageCircle size={13} />
                      <span>Ovozli xabar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => startSession(p, 'call')}
                      className="h-9 px-2 rounded-xl bg-[var(--st-blue)] text-white text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-95 transition-opacity"
                    >
                      <Phone size={13} />
                      <span>Jonli suhbat</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          MODE 1 — TELEGRAM-STYLE VOICE MESSAGE CHAT
         ==================================================================== */}
      {sessionMode === 'chat' && (
        <div
          className={`flex flex-col rounded-2xl border overflow-hidden h-[calc(100dvh-135px)] min-h-[480px] ${cardBg}`}
          data-testid="speaking-voice-chat"
        >
          {/* Chat Header */}
          <div
            className="px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0 border-b"
            style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={endSession}
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer hover:opacity-80"
                aria-label="Orqaga"
              >
                <ArrowLeft size={17} />
              </button>
              <img
                src={activePersona.photo}
                alt={activePersona.name}
                className="w-9 h-9 rounded-full object-cover object-top shrink-0 border border-white/20"
              />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold truncate">{activePersona.name}</div>
                <div className={`text-[11px] truncate ${muted}`}>
                  {activePersona.locationUz} · {langMode.toUpperCase()}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowUzbek((v) => !v)}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  showUzbek
                    ? 'bg-[var(--st-blue)]/15 border-[var(--st-blue)]/35 text-[var(--st-blue)]'
                    : isDark
                      ? 'border-white/15 text-slate-300'
                      : 'border-slate-200 text-slate-600'
                }`}
                title="O'zbekcha tarjimani ko'rsatish"
              >
                <Subtitles size={12} />
                <span className="hidden sm:inline">Nima dedi?</span>
              </button>
              <button
                type="button"
                onClick={() => switchSessionMode('call')}
                className="h-8 px-2.5 rounded-lg bg-[var(--st-blue)] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="Jonli ovozli qo'ng'iroqqa o'tish"
              >
                <Phone size={12} />
                <span className="hidden sm:inline">Qo&apos;ng&apos;iroq</span>
              </button>
              <button
                type="button"
                onClick={endSession}
                className="h-8 px-2.5 rounded-lg border border-rose-500/30 text-rose-500 text-[11px] font-semibold cursor-pointer"
              >
                Tugatish
              </button>
            </div>
          </div>

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
            {messages.map((m) => {
              const isUser = m.role === 'user';
              return (
                <div key={m.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[86%] sm:max-w-[74%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] space-y-1.5 ${
                      isUser
                        ? 'bg-[var(--st-blue)] text-white rounded-br-sm'
                        : isDark
                          ? 'bg-[#161F33] text-slate-100 border border-white/[0.08] rounded-bl-sm'
                          : 'bg-slate-100 text-slate-900 rounded-bl-sm'
                    }`}
                  >
                    {/* Playable Telegram-style voice bubble */}
                    {(m.voiceUrl || (!isUser && m.audioDataUrl)) && (
                      <VoiceNoteBubblePlayer
                        src={isUser ? m.voiceUrl : m.audioDataUrl}
                        durationSec={m.durationSec}
                        isMine={isUser}
                      />
                    )}

                    {/* Transcript / main text */}
                    {m.transcribing ? (
                      <div className="inline-flex items-center gap-1.5 opacity-85 text-[11px]">
                        <Loader2 size={12} className="animate-spin" />
                        <span>Ovoz matnga o&apos;girilmoqda...</span>
                      </div>
                    ) : m.text ? (
                      <div className="leading-relaxed whitespace-pre-wrap break-words">{m.text}</div>
                    ) : null}

                    {m.failed && (
                      <div className="inline-flex items-center gap-1 text-[11px] text-rose-200">
                        <AlertCircle size={12} /> {m.errorMsg || 'Yuborilmadi'}
                      </div>
                    )}

                    {/* Uzbek translation toggle for AI replies */}
                    {!isUser && showUzbek && m.translationUz && (
                      <div className={`text-[11px] pt-1 border-t ${isDark ? 'border-white/10 text-slate-300' : 'border-slate-200 text-slate-600'}`}>
                        {m.translationUz}
                      </div>
                    )}

                    {/* Grammar mistake correction */}
                    {!isUser && Array.isArray(m.mistakes) && m.mistakes.length > 0 && (
                      <div className="mt-1.5 rounded-xl p-2 text-[11px] bg-amber-500/12 border border-amber-500/25 text-amber-700 dark:text-amber-300 space-y-0.5">
                        {m.mistakes.map((mk, idx) => (
                          <div key={idx}>
                            <span className="line-through opacity-75">{mk.wrong}</span>
                            {' → '}
                            <strong>{mk.correct}</strong>
                            {mk.explanationUz ? ` (${mk.explanationUz})` : ''}
                          </div>
                        ))}
                      </div>
                    )}

                    {!isUser && m.nextHintUz && (
                      <div className={`text-[10.5px] opacity-75`}>{m.nextHintUz}</div>
                    )}

                    {!isUser && ttsEnabled && m.text && (
                      <button
                        type="button"
                        onClick={() => playReplyVoice(m.text, m.lang || 'en', m.audioDataUrl)}
                        className="inline-flex items-center gap-1 text-[10.5px] font-semibold opacity-80 hover:opacity-100 cursor-pointer pt-0.5"
                      >
                        <Volume2 size={11} /> Tinglash
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {sending && (
              <div className="flex justify-start">
                <div className={`px-3.5 py-2 rounded-2xl text-xs inline-flex items-center gap-2 ${isDark ? 'bg-[#161F33] text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                  <Loader2 size={13} className="animate-spin" />
                  <span>Javob tayyorlanmoqda...</span>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Dynamic Quick-Reply Chips (Duolingo/Speak scaffold — updates every turn via suggestedRepliesEn) */}
          {!isRecording && (() => {
            const lastAi = [...messages].reverse().find((m) => m.role === 'assistant');
            const dynamicChips =
              Array.isArray(lastAi?.suggestedRepliesEn) && lastAi.suggestedRepliesEn.length > 0
                ? lastAi.suggestedRepliesEn
                : Array.isArray(activePersona?.hints)
                  ? activePersona.hints
                  : [];
            if (dynamicChips.length === 0) return null;
            return (
              <div
                className="px-2.5 sm:px-3 pt-2 flex items-center gap-1.5 overflow-x-auto shrink-0 border-t"
                style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0' }}
              >
                <span className={`text-[10.5px] font-semibold shrink-0 ${muted}`}>Javob namunasi:</span>
                {dynamicChips.map((hint, hIdx) => (
                  <button
                    key={hIdx}
                    type="button"
                    disabled={sending}
                    onClick={() => sendTurn({ text: hint })}
                    className={`h-7 px-2.5 rounded-full text-[11px] font-medium shrink-0 whitespace-nowrap border cursor-pointer transition-colors disabled:opacity-50 ${
                      isDark
                        ? 'bg-white/[0.04] border-white/15 text-slate-200 hover:bg-white/[0.09]'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {hint}
                  </button>
                ))}
              </div>
            );
          })()}

          {/* Telegram-Style Bottom Input / Voice Recorder */}
          <div
            className="p-2.5 sm:p-3 shrink-0"
          >
            {isRecording ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stopRecording(true)}
                  aria-label="Bekor qilish"
                  className="w-10 h-10 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Trash2 size={17} />
                </button>
                <div className={`flex-1 h-10 px-3 rounded-full flex items-center gap-2 overflow-hidden ${isDark ? 'bg-[#161F33]' : 'bg-slate-100'}`}>
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0 animate-pulse" />
                  <div className="flex-1 flex items-center gap-[3px] h-6 overflow-hidden">
                    {waveBars.map((h, i) => (
                      <span
                        key={i}
                        className="flex-1 max-w-[4px] rounded-full bg-[var(--st-blue)] transition-all duration-100"
                        style={{ height: `${Math.max(14, h)}%` }}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-bold tabular-nums shrink-0">{fmtTime(recordSec)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => stopRecording(false)}
                  aria-label="Ovozli xabarni yuborish"
                  className="w-10 h-10 rounded-full bg-[var(--st-blue)] text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send size={16} />
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draftText.trim()) sendTurn({ text: draftText.trim() });
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => setShowUzbek((v) => !v)}
                  aria-label="Tarjima"
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer border ${
                    showUzbek
                      ? 'bg-[var(--st-blue)]/15 text-[var(--st-blue)] border-[var(--st-blue)]/30'
                      : isDark
                        ? 'border-white/10 text-slate-400'
                        : 'border-slate-200 text-slate-500'
                  }`}
                >
                  <Subtitles size={16} />
                </button>
                <input
                  type="text"
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder="Yozing yoki mikrofonni bosing..."
                  className={`flex-1 h-10 px-3.5 rounded-full text-xs sm:text-sm outline-none border ${
                    isDark
                      ? 'bg-[#161F33] border-white/10 text-white placeholder:text-slate-400'
                      : 'bg-slate-100 border-slate-200 text-slate-900 placeholder:text-slate-500'
                  }`}
                />
                {draftText.trim() ? (
                  <button
                    type="submit"
                    disabled={sending}
                    aria-label="Yuborish"
                    className="w-10 h-10 rounded-full bg-[var(--st-blue)] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Send size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => startRecording(false)}
                    aria-label="Ovozli xabar yozish"
                    className="w-10 h-10 rounded-full bg-[var(--st-blue)] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Mic size={18} />
                  </button>
                )}
              </form>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODE 2 — FULL-SCREEN LIVING VIDEO CALL STAGE (Hands-Free VAD Loop)
         ==================================================================== */}
      {sessionMode === 'call' && (
        <div
          className="relative w-full h-[calc(100dvh-130px)] min-h-[520px] rounded-2xl overflow-hidden bg-slate-950 border border-white/10 flex flex-col justify-between"
          data-testid="speaking-live-call"
        >
          {/* Full-bleed living role environment with organic breathing / speaking motion */}
          <img
            src={activePersona.photo}
            alt={`${activePersona.name} — ${activePersona.locationUz}`}
            className="absolute inset-0 w-full h-full object-cover object-top"
            style={{
              animation: isSpeaking
                ? 'bisTalkPulse 1.15s ease-in-out infinite'
                : 'bisCallBreath 7s ease-in-out infinite',
            }}
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(to bottom, rgba(9,13,22,0.72) 0%, rgba(9,13,22,0.08) 38%, rgba(9,13,22,0.88) 100%)',
            }}
          />

          {/* Top Call Bar */}
          <div className="relative z-10 p-4 flex items-center justify-between gap-2 text-white">
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-bold truncate">{activePersona.name}</div>
              <div className="text-[11px] text-slate-200 tabular-nums truncate">
                {activePersona.locationUz} · {fmtTime(elapsedSec)} · {langMode.toUpperCase()}
              </div>
            </div>
            <button
              type="button"
              onClick={() => switchSessionMode('chat')}
              className="h-8 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <MessageCircle size={13} />
              <span>Chatga o&apos;tish</span>
            </button>
          </div>

          {/* Bottom Subtitles + Live Status + Call Controls */}
          <div className="relative z-10 p-4 space-y-3 text-white">
            {/* Latest correction chip */}
            {latestCorrection && (
              <div className="max-w-md mx-auto rounded-xl px-3 py-2 bg-amber-500/20 border border-amber-400/40 text-xs text-amber-100 text-center">
                <span className="line-through opacity-75">{latestCorrection.wrong}</span>
                {' → '}
                <strong>{latestCorrection.correct}</strong>
              </div>
            )}

            {/* Latest spoken subtitle */}
            {(() => {
              const lastAi = [...messages].reverse().find((m) => m.role === 'assistant');
              if (!lastAi) return null;
              return (
                <div className="max-w-xl mx-auto text-center space-y-1">
                  <p className="text-sm sm:text-base font-semibold leading-snug drop-shadow">
                    {lastAi.text}
                  </p>
                  {showUzbek && lastAi.translationUz && (
                    <p className="text-xs text-slate-200">{lastAi.translationUz}</p>
                  )}
                </div>
              );
            })()}

            {/* Live Acoustic Status Pill */}
            <div className="flex justify-center">
              <div
                className="px-4 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 bg-black/45 border border-white/15"
                style={
                  isListeningOrRec(isRecording, isSpeaking)
                    ? { animation: 'bisRingPing 1.6s ease-in-out infinite' }
                    : undefined
                }
              >
                {sending ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>Tahlil qilinmoqda...</span>
                  </>
                ) : isRecording ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                    <span>Tinglayapman — gapiring ({fmtTime(recordSec)})</span>
                  </>
                ) : isSpeaking ? (
                  <>
                    <Volume2 size={13} />
                    <span>Gapirmoqda...</span>
                  </>
                ) : (
                  <>
                    <Mic size={13} />
                    <span>Gapirish uchun mikrofonni bosing</span>
                  </>
                )}
              </div>
            </div>

            {/* Call Controls */}
            <div className="flex items-center justify-center gap-2.5 sm:gap-3 pt-1">
              <button
                type="button"
                onClick={() => setShowUzbek((v) => !v)}
                aria-label="Tarjima (CC)"
                className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer border ${
                  showUzbek ? 'bg-white text-slate-900 border-white' : 'bg-white/15 text-white border-white/20'
                }`}
              >
                <Subtitles size={17} />
              </button>

              <button
                type="button"
                onClick={() => setTtsEnabled((v) => !v)}
                aria-label="Ovoz"
                className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer border ${
                  ttsEnabled ? 'bg-white/20 text-white border-white/25' : 'bg-black/50 text-slate-300 border-white/15'
                }`}
              >
                {ttsEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </button>

              <button
                type="button"
                disabled={sending}
                onClick={() => (isRecording ? stopRecording(false) : startRecording(autoVad))}
                aria-label={isRecording ? "To'xtatish va yuborish" : 'Gapirish'}
                className={`w-14 h-14 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95 disabled:opacity-50 ${
                  isRecording ? 'bg-rose-600 text-white' : 'bg-white text-slate-950'
                }`}
              >
                {isRecording ? <MicOff size={22} /> : <Mic size={22} />}
              </button>

              <button
                type="button"
                onClick={() => setAutoVad((v) => !v)}
                className={`h-10 px-2.5 sm:px-3 rounded-full text-[10.5px] sm:text-[11px] font-semibold cursor-pointer border whitespace-nowrap shrink-0 ${
                  autoVad ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100' : 'bg-white/10 border-white/20 text-slate-200'
                }`}
                title="Gap tugagach avtomatik yuborish"
              >
                {autoVad ? 'Avto ON' : 'Avto OFF'}
              </button>

              <button
                type="button"
                onClick={endSession}
                aria-label="Suhbatni tugatish"
                className="w-12 h-12 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center cursor-pointer"
              >
                <PhoneOff size={20} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          SESSION SUMMARY (Clean return to lobby after clicking Tugatish!)
         ==================================================================== */}
      {sessionMode === 'summary' && sessionSummary && (
        <div className={`max-w-md mx-auto my-8 rounded-2xl border p-6 text-center space-y-4 ${cardBg}`}>
          <CheckCircle2 size={36} className="mx-auto text-emerald-500" />
          <div>
            <h2 className="text-lg font-bold">Suhbat yakunlandi!</h2>
            <p className={`text-xs mt-1 ${muted}`}>
              {sessionSummary.persona.name} · {sessionSummary.persona.locationUz}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className={`rounded-xl p-2.5 border ${cardBg}`}>
              <div className="text-base font-bold tabular-nums">{sessionSummary.userTurns}</div>
              <div className={`text-[10px] ${muted}`}>Javoblaringiz</div>
            </div>
            <div className={`rounded-xl p-2.5 border ${cardBg}`}>
              <div className="text-base font-bold tabular-nums">{sessionSummary.correctionsCount}</div>
              <div className={`text-[10px] ${muted}`}>Tuzatishlar</div>
            </div>
            <div className={`rounded-xl p-2.5 border ${cardBg}`}>
              <div className="text-base font-bold tabular-nums">{fmtTime(sessionSummary.durationSec)}</div>
              <div className={`text-[10px] ${muted}`}>Davomiylik</div>
            </div>
          </div>
          {Array.isArray(sessionSummary.corrections) && sessionSummary.corrections.length > 0 && (
            <div className={`text-left rounded-xl p-3 border space-y-2 max-h-56 overflow-y-auto ${isDark ? 'bg-amber-500/10 border-amber-500/25' : 'bg-amber-50 border-amber-200'}`}>
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                Suhbatdagi tuzatishlar
              </div>
              {sessionSummary.corrections.map((mk, i) => (
                <div key={i} className="text-xs leading-relaxed">
                  <span className="line-through opacity-70">{mk.wrong}</span>
                  {' → '}
                  <strong className="text-emerald-700 dark:text-emerald-300">{mk.correct}</strong>
                  {mk.explanationUz && (
                    <div className={`text-[11px] ${muted}`}>{mk.explanationUz}</div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2 justify-center pt-1">
            <button
              type="button"
              onClick={() => setSessionMode('lobby')}
              className={`h-10 px-4 rounded-xl border text-xs font-semibold cursor-pointer ${
                isDark ? 'border-white/15 text-white' : 'border-slate-200 text-slate-800'
              }`}
            >
              Rollarga qaytish
            </button>
            <button
              type="button"
              onClick={() => startSession(sessionSummary.persona, 'chat')}
              className="h-10 px-4 rounded-xl bg-[var(--st-blue)] text-white text-xs font-semibold cursor-pointer"
            >
              Yana boshlash
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function isListeningOrRec(isRec, isSpk) {
  return Boolean(isRec || isSpk);
}
