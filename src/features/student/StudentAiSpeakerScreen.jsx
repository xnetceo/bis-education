import React, { useEffect, useRef, useState } from 'react';
import {
  Stethoscope,
  Shield,
  Plane,
  Coffee,
  Briefcase,
  Building2,
  ShoppingBag,
  GraduationCap,
  Mic,
  MicOff,
  Send,
  Volume2,
  ArrowLeft,
  Coins,
  Gem,
  Lightbulb,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { DEMO_SPEAKER_PERSONAS } from './studentLearningUtils';
import Select from '../../shared/components/ui/Select';
import { useTheme } from '../../shared/hooks/useTheme';

const PERSONA_ICONS = {
  doctor: Stethoscope,
  police: Shield,
  airport: Plane,
  waiter: Coffee,
  hr: Briefcase,
  hotel: Building2,
  shop: ShoppingBag,
  ielts: GraduationCap,
};

const LEVEL_OPTIONS = [
  { value: 'beginner', label: 'Beginner (A2)' },
  { value: 'intermediate', label: 'Intermediate (B1)' },
  { value: 'advanced', label: 'Advanced (B2–C1)' },
];

function speakEnglish(text) {
  if (typeof window === 'undefined' || !window.speechSynthesis || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = 0.96;
    window.speechSynthesis.speak(u);
  } catch {
    // Ignore unsupported browsers
  }
}

function buildFallbackRoleplayReply(persona, userText) {
  const clean = String(userText || '').trim();
  const hasGrammarIssue = /\b(i am go|he go|she don't|i have went|more better)\b/i.test(clean);
  const correction = hasGrammarIssue
    ? clean
        .replace(/\bi am go\b/gi, 'I go')
        .replace(/\bhe go\b/gi, 'he goes')
        .replace(/\bshe don't\b/gi, "she doesn't")
        .replace(/\bi have went\b/gi, 'I went')
        .replace(/\bmore better\b/gi, 'much better')
    : null;

  const repliesByRole = {
    doctor: 'I understand. How long have you been experiencing these symptoms, and do you have any allergies?',
    police: 'Thank you for reporting this clearly. Can you describe the color and contents of the item?',
    airport: 'Everything looks good with your documents. Where will you be staying during your visit?',
    waiter: 'Great choice! Would you like any starter or a hot drink to go with your meal?',
    hr: 'That sounds promising. Could you share an example of a challenge you solved recently?',
    hotel: 'I found your reservation right here. Breakfast is served from 7:00 to 10:00 AM. Do you need a wake-up call?',
    shop: 'We have that in medium right over here. The fitting rooms are on your left—would you like to try it?',
    ielts: 'Interesting point. How has your city changed over the past five years?',
  };

  return {
    replyEn: repliesByRole[persona.id] || 'That is very clear! Could you tell me a bit more about that?',
    feedback: {
      mistake: hasGrammarIssue ? clean : "Jiddiy grammatik xato topilmadi",
      correction: correction || clean,
      naturalPhrase: persona.sampleHintEn,
      pronunciationTip: 'Oxirgi undosh tovushlarni (-ed, -s, -t) aniq talaffuz qiling va tabiiy pauza saqlang.',
      coinsEarned: 10,
      crystalsEarned: 15,
    },
  };
}

export default function StudentAiSpeakerScreen() {
  const { isDark } = useTheme();
  const [personas, setPersonas] = useState(DEMO_SPEAKER_PERSONAS);
  const [level, setLevel] = useState('intermediate');
  const [selectedPersona, setSelectedPersona] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const recognitionRef = useRef(null);

  useEffect(() => {
    let active = true;
    studentApi
      .getSpeakerPersonas()
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res?.personas) && res.personas.length) {
          setPersonas(res.personas);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleStartPersona = (persona) => {
    setSelectedPersona(persona);
    setShowHint(false);
    setMessages([
      {
        id: 'open-1',
        role: 'ai',
        text: persona.openingEn,
      },
    ]);
    speakEnglish(persona.openingEn);
  };

  const handleSendTurn = async (textToSend) => {
    const clean = String(textToSend || '').trim();
    if (!clean || !selectedPersona || sending) return;
    setInputText('');
    setSending(true);

    const userMsgId = `u-${Date.now()}`;
    setMessages((prev) => [...prev, { id: userMsgId, role: 'user', text: clean }]);

    try {
      const res = await studentApi.sendSpeakerTurn({
        personaId: selectedPersona.id,
        level,
        message: clean,
        history: messages.map((m) => ({ role: m.role, text: m.text })),
      });
      const replyEn = res?.replyEn || res?.reply || buildFallbackRoleplayReply(selectedPersona, clean).replyEn;
      const feedback = res?.feedback || buildFallbackRoleplayReply(selectedPersona, clean).feedback;

      setMessages((prev) => [
        ...prev.map((m) => (m.id === userMsgId ? { ...m, feedback } : m)),
        { id: `ai-${Date.now()}`, role: 'ai', text: replyEn },
      ]);
      speakEnglish(replyEn);
    } catch {
      const fallback = buildFallbackRoleplayReply(selectedPersona, clean);
      setMessages((prev) => [
        ...prev.map((m) => (m.id === userMsgId ? { ...m, feedback: fallback.feedback } : m)),
        { id: `ai-${Date.now()}`, role: 'ai', text: fallback.replyEn },
      ]);
      speakEnglish(fallback.replyEn);
    } finally {
      setSending(false);
    }
  };

  const handleToggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const SpeechRec =
      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRec) return;
    try {
      const rec = new SpeechRec();
      recognitionRef.current = rec;
      rec.lang = 'en-US';
      rec.interimResults = false;
      setListening(true);
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        setListening(false);
        if (transcript.trim()) {
          handleSendTurn(transcript);
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  if (!selectedPersona) {
    return (
      <div className="space-y-6" data-testid="student-ai-speaker">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">AI Speaker · Jonli Roleplay</h1>
            <p className={`text-sm mt-0.5 ${muted}`}>
              8 ta hayotiy vaziyatdan birini tanlang va ingliz tilida jonli suhbat qiling
            </p>
          </div>
          <div className="w-full sm:w-52">
            <Select
              value={level}
              onChange={setLevel}
              options={LEVEL_OPTIONS}
              ariaLabel="Suhbat darajasi"
              fullWidth
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {personas.map((persona) => {
            const Icon = PERSONA_ICONS[persona.id] || GraduationCap;
            return (
              <button
                key={persona.id}
                type="button"
                onClick={() => handleStartPersona(persona)}
                className={`rounded-2xl border p-4 text-left flex flex-col justify-between gap-4 transition-colors hover:border-blue-500/50 ${cardBg}`}
              >
                <div className="space-y-2.5">
                  <div className="w-10 h-10 rounded-xl bg-blue-600/12 text-blue-500 flex items-center justify-center">
                    <Icon size={20} strokeWidth={1.65} />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold">{persona.title}</h2>
                    <div className={`text-[11px] font-medium ${muted}`}>{persona.roleEn}</div>
                  </div>
                  <p className={`text-xs leading-relaxed ${muted}`}>{persona.scenarioUz}</p>
                </div>
                <span className="text-xs font-semibold text-blue-500">Suhbatni boshlash →</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const ActiveIcon = PERSONA_ICONS[selectedPersona.id] || GraduationCap;

  return (
    <div className="max-w-3xl mx-auto space-y-4" data-testid="student-ai-speaker-session">
      {/* Session Header */}
      <div className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${cardBg}`}>
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setSelectedPersona(null);
              if (typeof window !== 'undefined' && window.speechSynthesis) {
                window.speechSynthesis.cancel();
              }
            }}
            aria-label="Orqaga"
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${softBg}`}
          >
            <ArrowLeft size={16} />
          </button>
          <div className="w-10 h-10 rounded-xl bg-blue-600/12 text-blue-500 flex items-center justify-center shrink-0">
            <ActiveIcon size={19} />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold truncate">{selectedPersona.title}</h1>
            <p className={`text-xs truncate ${muted}`}>
              {selectedPersona.roleEn} · {LEVEL_OPTIONS.find((l) => l.value === level)?.label}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowHint((h) => !h)}
          className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 ${softBg}`}
        >
          <Lightbulb size={14} className="text-amber-500" />
          <span className="hidden sm:inline">Namuna javob</span>
        </button>
      </div>

      {showHint && (
        <div className={`rounded-xl border p-3 text-xs ${softBg}`}>
          <span className="font-semibold text-amber-500 mr-1.5">Namuna:</span>
          <span>{selectedPersona.sampleHintEn}</span>
        </div>
      )}

      {/* Conversation Feed + Calm Turn Feedback */}
      <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 min-h-[340px] max-h-[56vh] overflow-y-auto ${cardBg}`}>
        {messages.map((msg) => (
          <div key={msg.id} className="space-y-2">
            <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : isDark
                      ? 'bg-[#0B1220] border border-white/[0.08] text-slate-100'
                      : 'bg-slate-100 text-slate-900'
                }`}
              >
                <div>{msg.text}</div>
                {msg.role === 'ai' && (
                  <button
                    type="button"
                    onClick={() => speakEnglish(msg.text)}
                    className={`mt-2 text-[11px] font-semibold inline-flex items-center gap-1 ${muted} hover:text-blue-500`}
                  >
                    <Volume2 size={13} />
                    <span>Qayta eshitish</span>
                  </button>
                )}
              </div>
            </div>

            {msg.feedback && (
              <div className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${softBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-current/10">
                  <span className="font-semibold text-blue-500">Nutq tahlili</span>
                  <div className="flex items-center gap-2.5 tabular-nums font-semibold">
                    <span className="inline-flex items-center gap-1 text-amber-500">
                      <Coins size={13} /> +{msg.feedback.coinsEarned}
                    </span>
                    <span className="inline-flex items-center gap-1 text-sky-500">
                      <Gem size={13} /> +{msg.feedback.crystalsEarned}
                    </span>
                  </div>
                </div>
                <div>
                  <span className={`font-medium ${muted}`}>To&apos;g&apos;ri variant: </span>
                  <span className="font-semibold text-emerald-500">{msg.feedback.correction}</span>
                </div>
                <div>
                  <span className={`font-medium ${muted}`}>Tabiiyroq ibora: </span>
                  <span>{msg.feedback.naturalPhrase}</span>
                </div>
                <div>
                  <span className={`font-medium ${muted}`}>Talaffuz maslahati: </span>
                  <span className={muted}>{msg.feedback.pronunciationTip}</span>
                </div>
              </div>
            )}
          </div>
        ))}
        {sending && <div className={`text-xs ${muted}`}>AI suhbatdosh javob yozmoqda...</div>}
      </div>

      {/* Central Mic + Text Reply Bar */}
      <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
        <div className="flex justify-center">
          <button
            type="button"
            onClick={handleToggleMic}
            className={`h-12 px-6 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-colors ${
              listening
                ? 'bg-rose-600 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {listening ? <MicOff size={18} /> : <Mic size={18} />}
            <span>{listening ? 'Tinglanmoqda... To‘xtatish' : 'Mikrofon orqali inglizcha gapiring'}</span>
          </button>
        </div>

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
            placeholder="Yoki inglizcha javobingizni yozing..."
            className={`flex-1 h-10 px-3.5 rounded-xl border text-sm outline-none focus:border-blue-500 ${softBg}`}
          />
          <button
            type="submit"
            disabled={!inputText.trim() || sending}
            className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Send size={14} />
            <span>Yuborish</span>
          </button>
        </form>
      </div>
    </div>
  );
}
