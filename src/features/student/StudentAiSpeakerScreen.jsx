import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Loader2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import Select from '../../shared/components/ui/Select';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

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
  { value: 'advanced', label: 'Advanced (B2-C1)' },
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

function normalizePersona(p) {
  if (!p) return null;
  const phrases = Array.isArray(p.targetPhrases) ? p.targetPhrases : [];
  return {
    id: String(p.id || ''),
    title: p.title || p.roleTitleUz || p.nameEn || 'Roleplay',
    roleEn: p.roleEn || p.nameEn || p.settingEn || '',
    scenarioUz: p.scenarioUz || p.settingUz || '',
    openingEn: p.openingEn || p.openingLineEn || '',
    sampleHintEn: p.sampleHintEn || phrases[0] || '',
    suggestedReplies: phrases.slice(0, 3),
    level: p.level || '',
  };
}

export default function StudentAiSpeakerScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const [personas, setPersonas] = useState([]);
  const [loadingPersonas, setLoadingPersonas] = useState(true);
  const [personasError, setPersonasError] = useState('');
  const [level, setLevel] = useState('intermediate');
  const [selectedPersona, setSelectedPersona] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [turnError, setTurnError] = useState('');
  const [listening, setListening] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const recognitionRef = useRef(null);

  const loadPersonas = useCallback(async () => {
    setLoadingPersonas(true);
    setPersonasError('');
    try {
      const res = await studentApi.getSpeakerPersonas();
      const raw = Array.isArray(res?.personas) ? res.personas : [];
      setPersonas(raw.map(normalizePersona).filter((p) => p && p.id));
    } catch (err) {
      setPersonas([]);
      setPersonasError(err?.message || "AI Speaker vaziyatlarini yuklab bo'lmadi.");
    } finally {
      setLoadingPersonas(false);
    }
  }, []);

  useEffect(() => {
    loadPersonas();
  }, [loadPersonas]);

  const handleStartPersona = (persona) => {
    setSelectedPersona(persona);
    setShowHint(false);
    setTurnError('');
    const opening = persona.openingEn || '';
    setMessages(
      opening
        ? [
            {
              id: 'open-1',
              role: 'ai',
              text: opening,
            },
          ]
        : []
    );
    if (opening) speakEnglish(opening);
  };

  const handleSendTurn = async (textToSend) => {
    const clean = String(textToSend || '').trim();
    if (!clean || !selectedPersona || sending) return;
    setInputText('');
    setSending(true);
    setTurnError('');

    const userMsgId = `u-${Date.now()}`;
    const historySnapshot = messages.map((m) => ({ role: m.role === 'ai' ? 'assistant' : 'user', text: m.text }));
    setMessages((prev) => [...prev, { id: userMsgId, role: 'user', text: clean }]);

    try {
      const res = await studentApi.sendSpeakerTurn({
        personaId: selectedPersona.id,
        level,
        message: clean,
        userMessage: clean,
        history: historySnapshot,
      });

      const replyEn = res?.replyEn || res?.reply || '';
      if (!replyEn) {
        throw new Error("AI suhbatdoshdan javob kelmadi. Qayta urinib ko'ring.");
      }

      const apiFeedback = res?.feedback
        ? res.feedback
        : res?.grammarFeedbackUz || res?.replyUzHint || typeof res?.fluencyScorePct === 'number'
          ? {
              correction: null,
              grammarFeedbackUz: res?.grammarFeedbackUz || '',
              replyUzHint: res?.replyUzHint || '',
              fluencyScorePct: typeof res?.fluencyScorePct === 'number' ? res.fluencyScorePct : null,
              suggestedReplies: Array.isArray(res?.suggestedReplies) ? res.suggestedReplies : [],
              coinsEarned: typeof res?.coinsEarned === 'number' ? res.coinsEarned : null,
              crystalsEarned: typeof res?.crystalsEarned === 'number' ? res.crystalsEarned : null,
            }
          : null;

      setMessages((prev) => [
        ...prev.map((m) => (m.id === userMsgId && apiFeedback ? { ...m, feedback: apiFeedback } : m)),
        { id: `ai-${Date.now()}`, role: 'ai', text: replyEn },
      ]);
      speakEnglish(replyEn);
    } catch (err) {
      const msg = err?.message || "Javob olishda xatolik yuz berdi. Qayta urinib ko'ring.";
      setTurnError(msg);
      toast.error(msg);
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
    if (!SpeechRec) {
      toast.error("Brauzerda mikrofon aniqlanmadi. Matn orqali javob yozing.");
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
              Hayotiy vaziyatlardan birini tanlang va ingliz tilida jonli suhbat qiling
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

        {loadingPersonas ? (
          <div className={`rounded-2xl border p-10 text-center text-sm ${cardBg} ${muted}`}>
            <Loader2 size={18} className="animate-spin inline mr-2" />
            Vaziyatlar yuklanmoqda...
          </div>
        ) : personasError || personas.length === 0 ? (
          <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardBg}`}>
            <AlertCircle size={24} className={`mx-auto ${personasError ? 'text-rose-500' : muted}`} />
            <div className="text-sm font-semibold">
              {personasError || "Hozircha roleplay vaziyatlari mavjud emas."}
            </div>
            <p className={`text-xs ${muted}`}>
              Server bilan aloqani tekshiring va qayta yuklab ko&apos;ring.
            </p>
            <button
              type="button"
              onClick={loadPersonas}
              className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={14} />
              <span>Qayta yuklash</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {personas.map((persona) => {
              const Icon = PERSONA_ICONS[persona.id] || GraduationCap;
              return (
                <button
                  key={persona.id}
                  type="button"
                  onClick={() => handleStartPersona(persona)}
                  className={`rounded-2xl border p-4 text-left flex flex-col justify-between gap-4 transition-colors hover:border-blue-500/50 cursor-pointer ${cardBg}`}
                >
                  <div className="space-y-2.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-600/12 text-blue-500 flex items-center justify-center">
                      <Icon size={20} strokeWidth={1.65} />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold">{persona.title}</h2>
                      {persona.roleEn && <div className={`text-[11px] font-medium ${muted}`}>{persona.roleEn}</div>}
                    </div>
                    {persona.scenarioUz && <p className={`text-xs leading-relaxed ${muted}`}>{persona.scenarioUz}</p>}
                  </div>
                  <span className="text-xs font-semibold text-blue-500">Suhbatni boshlash</span>
                </button>
              );
            })}
          </div>
        )}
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
              setTurnError('');
              if (typeof window !== 'undefined' && window.speechSynthesis) {
                window.speechSynthesis.cancel();
              }
            }}
            aria-label="Orqaga"
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer ${softBg}`}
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

        {selectedPersona.sampleHintEn && (
          <button
            type="button"
            onClick={() => setShowHint((h) => !h)}
            className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${softBg}`}
          >
            <Lightbulb size={14} className="text-amber-500" />
            <span className="hidden sm:inline">Namuna javob</span>
          </button>
        )}
      </div>

      {showHint && selectedPersona.sampleHintEn && (
        <div className={`rounded-xl border p-3 text-xs ${softBg}`}>
          <span className="font-semibold text-amber-500 mr-1.5">Namuna:</span>
          <span>{selectedPersona.sampleHintEn}</span>
        </div>
      )}

      {/* Conversation Feed + Real Turn Feedback */}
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
                    className={`mt-2 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${muted} hover:text-blue-500`}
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
                    {typeof msg.feedback.fluencyScorePct === 'number' && (
                      <span className="text-emerald-500">{msg.feedback.fluencyScorePct}% ravonlik</span>
                    )}
                    {typeof msg.feedback.coinsEarned === 'number' && msg.feedback.coinsEarned > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber-500">
                        <Coins size={13} /> +{msg.feedback.coinsEarned}
                      </span>
                    )}
                    {typeof msg.feedback.crystalsEarned === 'number' && msg.feedback.crystalsEarned > 0 && (
                      <span className="inline-flex items-center gap-1 text-sky-500">
                        <Gem size={13} /> +{msg.feedback.crystalsEarned}
                      </span>
                    )}
                  </div>
                </div>
                {msg.feedback.correction && (
                  <div>
                    <span className={`font-medium ${muted}`}>To&apos;g&apos;ri variant: </span>
                    <span className="font-semibold text-emerald-500">{msg.feedback.correction}</span>
                  </div>
                )}
                {msg.feedback.grammarFeedbackUz && (
                  <div>
                    <span className={`font-medium ${muted}`}>Tahlil: </span>
                    <span>{msg.feedback.grammarFeedbackUz}</span>
                  </div>
                )}
                {msg.feedback.replyUzHint && (
                  <div>
                    <span className={`font-medium ${muted}`}>Maslahat: </span>
                    <span className={muted}>{msg.feedback.replyUzHint}</span>
                  </div>
                )}
                {msg.feedback.naturalPhrase && (
                  <div>
                    <span className={`font-medium ${muted}`}>Tabiiyroq ibora: </span>
                    <span>{msg.feedback.naturalPhrase}</span>
                  </div>
                )}
                {msg.feedback.pronunciationTip && (
                  <div>
                    <span className={`font-medium ${muted}`}>Talaffuz maslahati: </span>
                    <span className={muted}>{msg.feedback.pronunciationTip}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {sending && <div className={`text-xs ${muted}`}>AI suhbatdosh javob yozmoqda...</div>}
        {turnError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-500 flex items-start gap-2">
            <AlertCircle size={14} className="shrink-0 mt-0.5" />
            <span>{turnError}</span>
          </div>
        )}
      </div>

      {/* Central Mic + Text Reply Bar */}
      <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
        <div className="flex justify-center">
          <button
            type="button"
            onClick={handleToggleMic}
            className={`h-12 px-6 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
              listening
                ? 'bg-rose-600 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {listening ? <MicOff size={18} /> : <Mic size={18} />}
            <span>{listening ? "Tinglanmoqda... To'xtatish" : 'Mikrofon orqali inglizcha gapiring'}</span>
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
            className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Send size={14} />
            <span>Yuborish</span>
          </button>
        </form>
      </div>
    </div>
  );
}
