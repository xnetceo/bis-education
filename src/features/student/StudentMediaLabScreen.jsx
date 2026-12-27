import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  BookOpen,
  FileText,
  Headphones,
  Play,
  Pause,
  Square,
  Eye,
  Gem,
  Coins,
  Clock,
  Volume2,
  X,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Clapperboard,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import MovieDictationPlayer from './MovieDictationPlayer';
import BookReadingLab from './BookReadingLab';
import DeviceBookStatusBadge from '../lessons/DeviceBookStatusBadge';
import FullscreenClassroomReader from '../lessons/FullscreenClassroomReader';
import ExerciseResultRankingModal from './components/ExerciseResultRankingModal';
import { TactileButton } from './components/StudentPrimitives';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';

const TABS = [
  { id: 'dialogues', label: 'Video & Audio Dialog', icon: Clapperboard },
  { id: 'movies', label: 'Kino Listening', icon: Film },
  { id: 'readings', label: 'Kitob Reading', icon: BookOpen },
  { id: 'pdf', label: 'Darsliklar (PDF)', icon: FileText },
  { id: 'podcasts', label: 'Audio & Podkast', icon: Headphones },
];

function buildFullSentence(line) {
  return [line.before, line.answer, line.after]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+([?,!.])/g, '$1');
}

export default function StudentMediaLabScreen() {
  const { isDark } = useTheme();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState('dialogues');
  const [media, setMedia] = useState({ movies: [], readings: [], podcasts: [] });
  const [mediaLoading, setMediaLoading] = useState(true);
  const [books, setBooks] = useState([]);
  const [booksLoading, setBooksLoading] = useState(true);

  const [activeMovie, setActiveMovie] = useState(null);
  const [activeReading, setActiveReading] = useState(null);
  const [activePdfBook, setActivePdfBook] = useState(null);

  // Video & Audio Gap-Fill Dialogue state
  const [dialoguePacks, setDialoguePacks] = useState([]);
  const [dialoguesLoading, setDialoguesLoading] = useState(true);
  const [selectedPackId, setSelectedPackId] = useState('');
  const [focusedLineId, setFocusedLineId] = useState(null);
  const [dialogueAnswers, setDialogueAnswers] = useState({});
  const [dialogueSpeed, setDialogueSpeed] = useState(1);
  const [playingDialogue, setPlayingDialogue] = useState(false);
  const [playingLineId, setPlayingLineId] = useState(null);
  const [dialogueChecking, setDialogueChecking] = useState(false);
  const [dialogueError, setDialogueError] = useState('');
  const [dialogueResult, setDialogueResult] = useState(null);
  const [showRankingModal, setShowRankingModal] = useState(false);
  const dialogueStartedAtRef = useRef(Date.now());
  const playbackCancelRef = useRef(false);

  // Podcast playback state
  const [playingPodcastId, setPlayingPodcastId] = useState(null);
  const [podcastSpeed, setPodcastSpeed] = useState(1);
  const [expandedTranscriptId, setExpandedTranscriptId] = useState(null);

  const activePack = useMemo(
    () => dialoguePacks.find((p) => p.id === selectedPackId) || dialoguePacks[0] || null,
    [dialoguePacks, selectedPackId]
  );

  useEffect(() => {
    let active = true;
    setMediaLoading(true);
    studentApi
      .getMediaLab()
      .then((res) => {
        if (!active) return;
        const groupedMovies = [];
        const groupedReadings = [];
        const groupedPodcasts = [];
        if (Array.isArray(res?.items)) {
          res.items.forEach((item) => {
            const mt = String(item.mediaType || '').toLowerCase();
            if (mt === 'movie' || mt === 'video' || mt === 'listening') {
              groupedMovies.push(item);
            } else if (mt === 'reading' || mt === 'book') {
              groupedReadings.push(item);
            } else if (mt === 'podcast' || mt === 'audio') {
              groupedPodcasts.push(item);
            }
          });
        }
        setMedia({
          movies: Array.isArray(res?.movies) ? res.movies : groupedMovies,
          readings: Array.isArray(res?.readings) ? res.readings : groupedReadings,
          podcasts: Array.isArray(res?.podcasts) ? res.podcasts : groupedPodcasts,
        });
      })
      .catch(() => {
        if (active) setMedia({ movies: [], readings: [], podcasts: [] });
      })
      .finally(() => {
        if (active) setMediaLoading(false);
      });

    setDialoguesLoading(true);
    studentApi
      .getCalendar()
      .then((res) => {
        if (!active) return;
        const packs = Array.isArray(res?.dialoguePacks) ? res.dialoguePacks : [];
        setDialoguePacks(packs);
        if (packs.length > 0) {
          setSelectedPackId((prev) => prev || packs[0].id);
          setFocusedLineId((prev) => prev || packs[0].lines?.[0]?.id || null);
        }
      })
      .catch(() => {
        if (active) setDialoguePacks([]);
      })
      .finally(() => {
        if (active) setDialoguesLoading(false);
      });

    studentApi
      .getBooks()
      .then((res) => {
        if (active) setBooks(Array.isArray(res?.items) ? res.items : []);
      })
      .catch(() => {
        if (active) setBooks([]);
      })
      .finally(() => {
        if (active) setBooksLoading(false);
      });

    return () => {
      active = false;
      playbackCancelRef.current = true;
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopDialogueAudio = () => {
    playbackCancelRef.current = true;
    setPlayingDialogue(false);
    setPlayingLineId(null);
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  };

  const selectDialoguePack = (pack) => {
    stopDialogueAudio();
    setSelectedPackId(pack.id);
    setFocusedLineId(pack.lines?.[0]?.id || null);
    setDialogueAnswers({});
    setDialogueResult(null);
    setShowRankingModal(false);
    dialogueStartedAtRef.current = Date.now();
  };

  const playSingleLine = (line) => {
    if (typeof window === 'undefined' || !window.speechSynthesis || !line) return;
    stopDialogueAudio();
    const u = new SpeechSynthesisUtterance(buildFullSentence(line));
    u.lang = 'en-US';
    u.rate = dialogueSpeed;
    setPlayingLineId(line.id);
    u.onend = () => setPlayingLineId(null);
    u.onerror = () => setPlayingLineId(null);
    window.speechSynthesis.speak(u);
  };

  const togglePlayFullDialogue = () => {
    if (playingDialogue) {
      stopDialogueAudio();
      return;
    }
    if (typeof window === 'undefined' || !window.speechSynthesis || !activePack?.lines?.length) return;
    window.speechSynthesis.cancel();
    playbackCancelRef.current = false;
    setPlayingDialogue(true);

    const lines = activePack.lines;
    const speakAt = (idx) => {
      if (playbackCancelRef.current || idx >= lines.length) {
        setPlayingDialogue(false);
        setPlayingLineId(null);
        return;
      }
      const line = lines[idx];
      setPlayingLineId(line.id);
      const u = new SpeechSynthesisUtterance(buildFullSentence(line));
      u.lang = 'en-US';
      u.rate = dialogueSpeed;
      u.pitch = idx % 2 === 0 ? 1.05 : 0.92;
      u.onend = () => {
        if (!playbackCancelRef.current) speakAt(idx + 1);
      };
      u.onerror = () => {
        setPlayingDialogue(false);
        setPlayingLineId(null);
      };
      window.speechSynthesis.speak(u);
    };
    speakAt(0);
  };

  const handleChooseOption = (lineId, option) => {
    if (dialogueResult) return;
    setDialogueAnswers((prev) => ({ ...prev, [lineId]: option }));
    const idx = activePack.lines.findIndex((l) => l.id === lineId);
    const nextUnfilled = activePack.lines.find(
      (l, i) => i > idx && !dialogueAnswers[l.id] && l.id !== lineId
    );
    if (nextUnfilled) {
      setFocusedLineId(nextUnfilled.id);
    }
  };

  const handleClearGap = (lineId) => {
    if (dialogueResult) return;
    setDialogueAnswers((prev) => {
      const next = { ...prev };
      delete next[lineId];
      return next;
    });
    setFocusedLineId(lineId);
  };

  const handleCheckDialogue = async () => {
    if (!activePack) return;
    stopDialogueAudio();
    setDialogueChecking(true);
    setDialogueError('');
    const timeSpentSec = Math.max(5, Math.round((Date.now() - dialogueStartedAtRef.current) / 1000));
    try {
      const apiRes = await studentApi.checkMediaDialogue(activePack.id, {
        answers: dialogueAnswers,
        timeSpentSec,
      });
      if (!apiRes || typeof apiRes.scorePct !== 'number') {
        throw new Error("Dialog natijasini tekshirib bo'lmadi.");
      }
      setDialogueResult({ ...apiRes, timeSpentSec });
    } catch (err) {
      const msg = err?.message || "Server bilan aloqa uzildi. Qayta urinib ko'ring.";
      setDialogueError(msg);
      toast.error(msg);
    } finally {
      setDialogueChecking(false);
    }
  };

  const handleResetDialogue = () => {
    stopDialogueAudio();
    setDialogueAnswers({});
    setDialogueResult(null);
    setShowRankingModal(false);
    setFocusedLineId(activePack?.lines?.[0]?.id || null);
    dialogueStartedAtRef.current = Date.now();
  };

  const togglePodcastPlay = (pod) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    if (playingPodcastId === pod.id) {
      window.speechSynthesis.cancel();
      setPlayingPodcastId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(pod.transcriptEn);
    u.lang = 'en-US';
    u.rate = podcastSpeed;
    u.onend = () => setPlayingPodcastId(null);
    u.onerror = () => setPlayingPodcastId(null);
    setPlayingPodcastId(pod.id);
    window.speechSynthesis.speak(u);
  };

  const openPdfBook = (book) => {
    const resolvedSlug = book.catalogSlug || (book.source === 'catalog' ? book.id : '');
    setActivePdfBook({
      id: book.id,
      bookId: book.id,
      title: book.title,
      level: book.level,
      fileUrl: book.pdfUrl,
      storagePath: book.storagePath,
      r2Key: book.storagePath,
      catalogSlug: resolvedSlug,
      pairedCatalogSlug: book.pairedCatalogSlug || '',
      pageOffset: Number(book.pageOffset || 0),
      totalPages: book.totalPages || 1,
      totalUnits: book.totalUnits || 1,
      mimeType: 'application/pdf',
    });
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  if (activeMovie) {
    return <MovieDictationPlayer movie={activeMovie} onBack={() => setActiveMovie(null)} />;
  }

  if (activeReading) {
    return <BookReadingLab reading={activeReading} onBack={() => setActiveReading(null)} />;
  }

  const allDialogueFilled = Boolean(
    activePack?.lines?.length && activePack.lines.every((l) => Boolean(dialogueAnswers[l.id]))
  );
  const focusedLine =
    activePack?.lines?.find((l) => l.id === focusedLineId) || activePack?.lines?.[0] || null;
  const resultByLineId = new Map((dialogueResult?.results || []).map((r) => [r.id, r]));

  return (
    <div className="space-y-6" data-testid="student-media-lab">
      <div>
        <h1
          className="text-xl sm:text-2xl font-extrabold tracking-[-0.025em]"
          style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
        >
          Media Kutubxona
        </h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          Video &amp; Audio dialoglar, kino listening, kitob reading, PDF darsliklar va podkastlar
        </p>
      </div>

      {/* 5 Clean Tactile Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`media-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#2563EB] border-[#1D4ED8] border-b-[3px] text-white'
                  : `${cardBg} hover:border-[#2563EB]/40`
              }`}
            >
              <Icon size={15} strokeWidth={1.75} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Video & Audio Dialog Gap-Fill */}
      {activeTab === 'dialogues' && dialoguesLoading && (
        <div className={`rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
          Dialoglar yuklanmoqda...
        </div>
      )}

      {activeTab === 'dialogues' && !dialoguesLoading && !activePack && (
        <div className={`rounded-2xl border p-8 text-center ${cardBg}`}>
          <Clapperboard size={24} className={`mx-auto mb-2 ${muted}`} />
          <div className="text-sm font-semibold">Hozircha dialog mashqlari mavjud emas</div>
          <p className={`text-xs mt-1 ${muted}`}>
            Markaz tomonidan audio va video dialoglar qo&apos;shilganda bu yerda ko&apos;rinadi.
          </p>
        </div>
      )}

      {activeTab === 'dialogues' && !dialoguesLoading && activePack && (
        <div className="space-y-5" data-testid="dialogue-gapfill-lab">
          {/* Pack Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {dialoguePacks.map((pack) => {
              const isSelected = pack.id === activePack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => selectDialoguePack(pack)}
                  className={`rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? isDark
                        ? 'bg-[#2563EB]/14 border-[#2563EB] border-b-[3px]'
                        : 'bg-blue-50/90 border-[#2563EB] border-b-[3px]'
                      : `${cardBg} hover:border-[#2563EB]/40`
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#2563EB]">{pack.level}</span>
                    <span className={`inline-flex items-center gap-1 tabular-nums ${muted}`}>
                      <Clock size={12} /> {pack.durationLabel}
                    </span>
                  </div>
                  <div className="text-sm font-bold mt-1">{pack.title}</div>
                  <p className={`text-xs mt-1 line-clamp-2 ${muted}`}>{pack.sceneUz}</p>
                </button>
              );
            })}
          </div>

          {showRankingModal && dialogueResult ? (
            <ExerciseResultRankingModal
              title={activePack.title}
              accuracyPct={dialogueResult.scorePct}
              correctCount={dialogueResult.correctCount}
              totalCount={dialogueResult.totalGaps}
              elapsedSec={dialogueResult.timeSpentSec || 24}
              crystalsEarned={dialogueResult.crystalsEarned}
              coinsEarned={dialogueResult.coinsEarned}
              rankDelta={dialogueResult.rankDelta}
              primaryCtaLabel="Videolarga qaytish"
              onPrimaryAction={handleResetDialogue}
            />
          ) : (
            <section className={`rounded-2xl border p-4 sm:p-6 space-y-5 ${cardBg}`}>
              {/* Top Audio/Video Control Bar */}
              <div
                className={`rounded-xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 ${softBg}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={togglePlayFullDialogue}
                    data-testid="dialogue-play-btn"
                    className="w-11 h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-[3px] border-[#1E40AF] active:translate-y-[2px] text-white flex items-center justify-center shrink-0 transition-transform"
                    aria-label={playingDialogue ? 'Pauza' : 'Dialogni tinglash'}
                  >
                    {playingDialogue ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
                  </button>
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">{activePack.title}</div>
                    <div className={`text-xs tabular-nums ${muted}`}>
                      {playingDialogue ? 'Dialog ijro etilmoqda...' : 'Audio / Video dialog'} ·{' '}
                      {activePack.durationLabel}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {[0.8, 1, 1.25].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setDialogueSpeed(sp)}
                      className={`h-8 px-2.5 rounded-lg border text-xs font-bold tabular-nums transition-colors ${
                        dialogueSpeed === sp
                          ? 'bg-[#2563EB] border-[#2563EB] text-white'
                          : cardBg
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Interactive Gap-Fill Dialogue Lines */}
              <div className="space-y-3" data-testid="dialogue-lines-list">
                {activePack.lines.map((line, idx) => {
                  const chosen = dialogueAnswers[line.id];
                  const isFocused = focusedLine?.id === line.id && !dialogueResult;
                  const isLinePlaying = playingLineId === line.id;
                  const lineRes = resultByLineId.get(line.id);

                  const borderCls = lineRes
                    ? lineRes.isCorrect
                      ? 'border-emerald-500 border-2 bg-emerald-500/[0.06]'
                      : 'border-rose-500 border-2 bg-rose-500/[0.06]'
                    : isFocused
                      ? 'border-[#2563EB] border-2'
                      : isDark
                        ? 'border-white/[0.1] bg-[#0B1220]'
                        : 'border-slate-200 bg-slate-50/70';

                  return (
                    <div
                      key={line.id}
                      onClick={() => !dialogueResult && setFocusedLineId(line.id)}
                      className={`rounded-xl border p-3.5 sm:p-4 transition-colors cursor-pointer ${borderCls}`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className={`text-[11px] font-bold uppercase tracking-[0.06em] ${muted}`}>
                          {idx + 1}. {line.speaker}
                        </span>
                        <div className="flex items-center gap-2">
                          {lineRes && (
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-bold ${
                                lineRes.isCorrect ? 'text-emerald-500' : 'text-rose-500'
                              }`}
                            >
                              {lineRes.isCorrect ? (
                                <>
                                  <CheckCircle2 size={14} /> To&apos;g&apos;ri
                                </>
                              ) : (
                                <>
                                  <AlertCircle size={14} /> To&apos;g&apos;risi: {lineRes.correctAnswer}
                                </>
                              )}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              playSingleLine(line);
                            }}
                            aria-label={`${line.speaker} gapini eshitish`}
                            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
                              isLinePlaying
                                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                                : cardBg
                            }`}
                          >
                            <Volume2 size={14} />
                          </button>
                        </div>
                      </div>

                      <div className="text-sm sm:text-base font-semibold leading-relaxed flex flex-wrap items-center gap-1.5">
                        {line.before && <span>{line.before}</span>}

                        {chosen ? (
                          <button
                            type="button"
                            disabled={Boolean(dialogueResult)}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleClearGap(line.id);
                            }}
                            data-testid={`dialogue-filled-${line.id}`}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-sm font-bold transition-colors ${
                              lineRes
                                ? lineRes.isCorrect
                                  ? 'bg-emerald-500 text-white'
                                  : 'bg-rose-500 text-white'
                                : 'bg-[#2563EB] text-white'
                            }`}
                          >
                            <span>{chosen}</span>
                            {!dialogueResult && <X size={13} strokeWidth={2.5} />}
                          </button>
                        ) : (
                          <span
                            className={`inline-flex items-center justify-center min-w-[88px] h-8 px-3 rounded-lg border-2 border-dashed text-xs font-bold ${
                              isFocused
                                ? 'border-[#2563EB] text-[#2563EB] bg-[#2563EB]/10'
                                : 'border-slate-400/50 text-slate-400'
                            }`}
                          >
                            ____
                          </span>
                        )}

                        {line.after && <span>{line.after}</span>}
                      </div>

                      {/* Inline Spelling-Trap Option Chips for the Focused Line */}
                      {isFocused && !dialogueResult && (
                        <div className="mt-3 pt-3 border-t border-current/10 flex flex-wrap items-center gap-2">
                          <span className={`text-[11px] font-bold mr-1 ${muted}`}>
                            To&apos;g&apos;ri imloni tanlang:
                          </span>
                          {line.options.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              data-testid={`dialogue-opt-${line.id}-${opt}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleChooseOption(line.id, opt);
                              }}
                              className={`h-9 px-3.5 rounded-xl border border-b-[3px] text-xs sm:text-sm font-bold active:translate-y-[2px] transition-colors cursor-pointer ${
                                chosen === opt
                                  ? 'bg-[#2563EB] border-[#1D4ED8] text-white'
                                  : isDark
                                    ? 'bg-[#111827] border-white/[0.14] text-slate-100 hover:border-[#2563EB]'
                                    : 'bg-white border-slate-300 text-slate-900 hover:border-[#2563EB]'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Result Summary / Action Footer */}
              {dialogueResult ? (
                <div className="pt-2 space-y-3">
                  <div
                    className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                      dialogueResult.passed
                        ? isDark
                          ? 'bg-emerald-500/10 border-emerald-500/35'
                          : 'bg-emerald-50 border-emerald-200'
                        : isDark
                          ? 'bg-amber-500/10 border-amber-500/35'
                          : 'bg-amber-50 border-amber-200'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-extrabold">
                        Natija: {dialogueResult.scorePct}% ({dialogueResult.correctCount}/
                        {dialogueResult.totalGaps} to&apos;g&apos;ri)
                      </div>
                      <div className={`text-xs mt-0.5 ${muted}`}>
                        +{dialogueResult.crystalsEarned} Kristall · +{dialogueResult.coinsEarned}{' '}
                        Tanga qo&apos;shildi
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <TactileButton
                        variant="success"
                        size="md"
                        onClick={() => setShowRankingModal(true)}
                        data-testid="dialogue-open-ranking-btn"
                      >
                        Reyting va natija
                      </TactileButton>
                      <TactileButton
                        variant="primary"
                        size="md"
                        onClick={handleResetDialogue}
                        data-testid="dialogue-back-to-videos-btn"
                      >
                        <RotateCcw size={14} />
                        <span>Videolarga qaytish</span>
                      </TactileButton>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 pt-2">
                  {dialogueError && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                      {dialogueError}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className={`text-xs font-medium ${muted}`}>
                      {Object.keys(dialogueAnswers).length}/{activePack.lines.length} ta bo&apos;sh
                      joy to&apos;ldirildi
                    </span>
                    <TactileButton
                      variant="primary"
                      size="lg"
                      disabled={!allDialogueFilled || dialogueChecking}
                      onClick={handleCheckDialogue}
                      data-testid="dialogue-check-btn"
                    >
                      {dialogueChecking ? 'Tekshirilmoqda...' : 'Tekshirish'}
                    </TactileButton>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Tab 2: Kino Listening */}
      {activeTab === 'movies' && (
        mediaLoading ? (
          <div className={`rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
            Kino mashqlari yuklanmoqda...
          </div>
        ) : media.movies.length === 0 ? (
          <div className={`rounded-2xl border p-8 text-center ${cardBg}`}>
            <Film size={24} className={`mx-auto mb-2 ${muted}`} />
            <div className="text-sm font-semibold">Hozircha kino listening mashqlari yo&apos;q</div>
            <p className={`text-xs mt-1 ${muted}`}>
              Ustozingiz guruhga kino mashqi biriktirganda bu yerda paydo bo&apos;ladi.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {media.movies.map((movie) => (
              <article
                key={movie.id}
                className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cardBg}`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-blue-500">{movie.level}</span>
                    <span className={`inline-flex items-center gap-1 tabular-nums ${muted}`}>
                      <Clock size={13} /> {movie.durationLabel || '-'} · {movie.totalSegments ?? movie.segments?.length ?? 0} jumla
                    </span>
                  </div>
                  <h2 className="text-base font-semibold">{movie.title}</h2>
                  {movie.description && <p className={`text-xs leading-relaxed ${muted}`}>{movie.description}</p>}
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 border-t border-current/10">
                  <div className="flex items-center gap-3 text-xs font-semibold tabular-nums">
                    {movie.rewardCrystals > 0 && (
                      <span className="inline-flex items-center gap-1 text-sky-500">
                        <Gem size={14} /> +{movie.rewardCrystals}
                      </span>
                    )}
                    {movie.rewardCoins > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber-500">
                        <Coins size={14} /> +{movie.rewardCoins}
                      </span>
                    )}
                  </div>
                  <TactileButton
                    variant="primary"
                    size="sm"
                    onClick={() => setActiveMovie(movie)}
                  >
                    <Play size={14} />
                    <span>Boshlash</span>
                  </TactileButton>
                </div>
              </article>
            ))}
          </div>
        )
      )}

      {/* Tab 3: Kitob Reading */}
      {activeTab === 'readings' && (
        mediaLoading ? (
          <div className={`rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
            Reading matnlari yuklanmoqda...
          </div>
        ) : media.readings.length === 0 ? (
          <div className={`rounded-2xl border p-8 text-center ${cardBg}`}>
            <BookOpen size={24} className={`mx-auto mb-2 ${muted}`} />
            <div className="text-sm font-semibold">Hozircha reading matnlari yo&apos;q</div>
            <p className={`text-xs mt-1 ${muted}`}>
              Ustozingiz reading mashqi qo&apos;shganda bu yerda ko&apos;rinadi.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {media.readings.map((item) => (
              <article
                key={item.id}
                className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cardBg}`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-blue-500">{item.author || item.level}</span>
                    {item.readTimeMin > 0 && (
                      <span className={`tabular-nums ${muted}`}>{item.readTimeMin} daq o&apos;qish</span>
                    )}
                  </div>
                  <h2 className="text-base font-semibold">{item.title}</h2>
                  {item.paragraphs?.[0] && (
                    <p className={`text-xs leading-relaxed line-clamp-2 ${muted}`}>
                      {item.paragraphs[0]}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 border-t border-current/10">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-500 tabular-nums">
                    {item.rewardCoins > 0 && (
                      <>
                        <Coins size={14} /> +{item.rewardCoins} tanga
                      </>
                    )}
                  </span>
                  <TactileButton
                    variant="primary"
                    size="sm"
                    onClick={() => setActiveReading(item)}
                  >
                    <BookOpen size={14} />
                    <span>O&apos;qish va tahlil</span>
                  </TactileButton>
                </div>
              </article>
            ))}
          </div>
        )
      )}

      {/* Tab 4: Darsliklar (PDF) */}
      {activeTab === 'pdf' && (
        <div>
          {booksLoading ? (
            <div className={`rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
              Darsliklar yuklanmoqda...
            </div>
          ) : books.length === 0 ? (
            <div className={`rounded-2xl border p-8 text-center ${cardBg}`}>
              <FileText size={24} className={`mx-auto mb-2 ${muted}`} />
              <div className="text-sm font-semibold">Hozircha PDF darsliklar biriktirilmagan</div>
              <p className={`text-xs mt-1 ${muted}`}>
                Ustozingiz guruhga kitob biriktirganda bu yerda avtomatik paydo bo&apos;ladi.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {books.map((book) => (
                <article
                  key={book.id}
                  className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cardBg}`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="w-10 h-10 rounded-xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-500 shrink-0">
                        <BookOpen size={19} strokeWidth={1.65} />
                      </div>
                      <DeviceBookStatusBadge
                        bookId={book.source === 'library' ? book.id : ''}
                        slug={book.source === 'catalog' ? book.id : ''}
                        r2Key={book.storagePath || ''}
                        storagePath={book.storagePath || ''}
                        rawUrl={book.pdfUrl || ''}
                        title={book.title}
                        interactive
                        compact
                        darkSurface={isDark}
                      />
                    </div>
                    <h3 className="mt-4 text-sm font-semibold leading-snug">{book.title}</h3>
                    <div className={`text-xs mt-1 ${muted}`}>
                      {book.level}
                      {book.totalPages > 0 ? ` · ${book.totalPages} bet` : ''}
                    </div>
                  </div>

                  <TactileButton
                    variant="primary"
                    size="sm"
                    fullWidth
                    onClick={() => openPdfBook(book)}
                  >
                    <Eye size={14} />
                    <span>O&apos;qish</span>
                  </TactileButton>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Audio & Podkast */}
      {activeTab === 'podcasts' && (
        mediaLoading ? (
          <div className={`rounded-2xl border p-8 text-center text-sm ${cardBg} ${muted}`}>
            Podkastlar yuklanmoqda...
          </div>
        ) : media.podcasts.length === 0 ? (
          <div className={`rounded-2xl border p-8 text-center ${cardBg}`}>
            <Headphones size={24} className={`mx-auto mb-2 ${muted}`} />
            <div className="text-sm font-semibold">Hozircha audio va podkastlar yo&apos;q</div>
            <p className={`text-xs mt-1 ${muted}`}>
              Yangi audio materiallar qo&apos;shilganda bu yerda paydo bo&apos;ladi.
            </p>
          </div>
        ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-end gap-1.5">
            <span className={`text-xs ${muted}`}>Tezlik:</span>
            {[0.75, 1, 1.25].map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setPodcastSpeed(sp)}
                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold tabular-nums cursor-pointer ${
                  podcastSpeed === sp ? 'border-blue-500 bg-blue-600 text-white' : cardBg
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {media.podcasts.map((pod) => {
              const isPlaying = playingPodcastId === pod.id;
              const showTranscript = expandedTranscriptId === pod.id;
              return (
                <article key={pod.id} className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-blue-500">
                        {pod.level}{pod.host ? ` · ${pod.host}` : ''}
                      </div>
                      <h2 className="text-base font-semibold mt-0.5">{pod.title}</h2>
                      {pod.duration && (
                        <div className={`text-xs mt-0.5 tabular-nums ${muted}`}>
                          Davomiyligi: {pod.duration}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => togglePodcastPlay(pod)}
                      aria-label={isPlaying ? "To'xtatish" : 'Tinglash'}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer ${
                        isPlaying
                          ? 'bg-rose-600 text-white'
                          : 'bg-blue-600 hover:bg-blue-700 text-white'
                      }`}
                    >
                      {isPlaying ? <Square size={15} /> : <Play size={16} />}
                    </button>
                  </div>

                  {pod.transcriptEn && (
                    <button
                      type="button"
                      onClick={() => setExpandedTranscriptId(showTranscript ? null : pod.id)}
                      className="text-xs font-semibold text-blue-500 cursor-pointer"
                    >
                      {showTranscript ? 'Matnni yashirish' : "Transkript va tarjimani ko'rish"}
                    </button>
                  )}

                  {showTranscript && (
                    <div className={`rounded-xl border p-3.5 space-y-2 text-xs leading-relaxed ${softBg}`}>
                      <p>{pod.transcriptEn}</p>
                      {pod.translationUz && <p className={muted}>{pod.translationUz}</p>}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
        )
      )}

      {activePdfBook && (
        <FullscreenClassroomReader
          material={activePdfBook}
          catalogSlug={activePdfBook.catalogSlug || ''}
          onClose={() => setActivePdfBook(null)}
        />
      )}
    </div>
  );
}
