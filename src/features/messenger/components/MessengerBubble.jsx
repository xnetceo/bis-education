import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Forward,
  Pause,
  Play,
  Trash2,
} from 'lucide-react';
import { formatVoiceClock } from '../messengerConstants';

/**
 * Xabar holati indikatori:
 * - sending: soatcha (yuborilmoqda)
 * - sent: 1 ta pitichka (bazaga saqlandi)
 * - delivered: 2 ta kulrang pitichka (qabul qiluvchiga yetkazildi)
 * - read: 2 ta ko'k pitichka (o'qildi)
 */
function MessageDeliveryTick({ status }) {
  const st = status || 'sent';
  const [showSlowClock, setShowSlowClock] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );

  useEffect(() => {
    if (st !== 'sending') {
      setShowSlowClock(false);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setShowSlowClock(true);
      return;
    }
    const timer = setTimeout(() => setShowSlowClock(true), 420);
    return () => clearTimeout(timer);
  }, [st]);

  if (st === 'sending') {
    if (!showSlowClock) {
      return <span className="inline-flex w-[13px] items-center" data-msg-status="sending-fast" />;
    }
    return (
      <span
        className="inline-flex items-center opacity-75"
        title="Internet sekin — yuborilmoqda..."
        data-msg-status="sending"
      >
        <Clock size={12} strokeWidth={2.3} />
      </span>
    );
  }
  if (st === 'read') {
    return (
      <span
        className="inline-flex items-center text-sky-400"
        title="O'qildi"
        data-msg-status="read"
      >
        <CheckCheck size={14} strokeWidth={2.6} />
      </span>
    );
  }
  if (st === 'delivered') {
    return (
      <span
        className="inline-flex items-center opacity-85"
        title="Yetkazildi"
        data-msg-status="delivered"
      >
        <CheckCheck size={14} strokeWidth={2.4} />
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center opacity-85"
      title="Yuborildi"
      data-msg-status="sent"
    >
      <Check size={13} strokeWidth={2.6} />
    </span>
  );
}

/**
 * Oddiy Telegram formatlash (**qalin**, *qiyshiq*, `kod`) ni xavfsiz React elementlariga aylantiradi
 */
function renderFormattedText(text) {
  if (!text) return null;
  const parts = String(text).split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[0.9em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

const WAVEFORM_BARS = [
  5, 13, 4, 15, 19, 8, 14, 21, 11, 6, 17, 20, 9, 15, 22, 13, 7, 16, 12, 5, 14, 18, 9, 11, 5, 7, 4, 6,
];

/**
 * Agar demo ovozli xabarda haqiqiy audio blob bo'lmasa, Web Audio API orqali yumshoq tovush hosil qiladi
 */
function startFallbackVoiceTone(durationSec = 5) {
  const stopHandles = { stopped: false, ctx: null, timers: [] };

  try {
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || window.webkitAudioContext
        : null;
    if (!AudioCtx) return () => {};

    const ctx = new AudioCtx();
    stopHandles.ctx = ctx;

    const totalMs = Math.max(1, durationSec) * 1000;
    const syllables = Math.max(6, Math.min(28, Math.round(durationSec * 3.8)));
    const stepMs = totalMs / syllables;
    const baseFreqs = [195, 220, 246, 208, 233, 185, 225, 212];

    for (let i = 0; i < syllables; i += 1) {
      const t = setTimeout(() => {
        if (stopHandles.stopped || ctx.state === 'closed') return;
        try {
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const formant = ctx.createBiquadFilter();
          const gain = ctx.createGain();

          const f0 = baseFreqs[i % baseFreqs.length];
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f0, now);
          osc.frequency.exponentialRampToValueAtTime(f0 * 0.92, now + 0.16);

          formant.type = 'bandpass';
          formant.frequency.setValueAtTime(520 + (i % 4) * 140, now);
          formant.Q.setValueAtTime(2.2, now);

          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(0.14, now + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.008, now + 0.18);

          osc.connect(formant);
          formant.connect(gain);
          gain.connect(ctx.destination);

          osc.start(now);
          osc.stop(now + 0.19);
        } catch {
          // ignore oscillator scheduling race
        }
      }, i * stepMs);
      stopHandles.timers.push(t);
    }
  } catch {
    // ignore WebAudio restrictions
  }

  return () => {
    stopHandles.stopped = true;
    stopHandles.timers.forEach((t) => clearTimeout(t));
    if (stopHandles.ctx && stopHandles.ctx.state !== 'closed') {
      stopHandles.ctx.close().catch(() => {});
    }
  };
}

function VoiceMessageContent({ msg, isMine, onRequestDelete }) {
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [actualDuration, setActualDuration] = useState(() =>
    Math.max(1, Number(msg.voiceSeconds) || 5)
  );
  const audioRef = useRef(null);
  const synthStopRef = useRef(null);
  const timerRef = useRef(null);

  const totalSec = Math.max(1, actualDuration || Number(msg.voiceSeconds) || 5);
  const displayDur = msg.voiceDur || formatVoiceClock(totalSec);

  const stopAllPlayback = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.onended = null;
        audioRef.current.ontimeupdate = null;
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    if (synthStopRef.current) {
      synthStopRef.current();
      synthStopRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopAllPlayback();
    };
  }, []);

  const togglePlay = (e) => {
    e.stopPropagation();
    if (playing) {
      stopAllPlayback();
      setPlaying(false);
      setElapsed(0);
      return;
    }

    // Agar foydalanuvchi mikrofondan haqiqiy ovoz yozgan bo'lsa (msg.voiceSrc mavjud)
    if (msg.voiceSrc) {
      try {
        const audio = new Audio(msg.voiceSrc);
        audio.preload = 'auto';
        audioRef.current = audio;

        audio.onloadedmetadata = () => {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            setActualDuration(Math.max(1, Math.round(audio.duration)));
          }
        };

        audio.ontimeupdate = () => {
          if (Number.isFinite(audio.currentTime)) {
            setElapsed(audio.currentTime);
          }
        };

        audio.onended = () => {
          stopAllPlayback();
          setPlaying(false);
          setElapsed(0);
        };

        audio.onerror = () => {
          // Faqat audio fayl o'qilmasa fallback
          synthStopRef.current = startFallbackVoiceTone(totalSec);
        };

        setPlaying(true);
        setElapsed(0);
        audio.play().catch(() => {
          synthStopRef.current = startFallbackVoiceTone(totalSec);
        });
        return;
      } catch {
        // Fallback pastda
      }
    }

    // Demo xabar uchun (voiceSrc yo'q bo'lsa)
    synthStopRef.current = startFallbackVoiceTone(totalSec);
    setPlaying(true);
    setElapsed(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setElapsed((prev) => {
        if (prev + 0.25 >= totalSec) {
          stopAllPlayback();
          setPlaying(false);
          return 0;
        }
        return prev + 0.25;
      });
    }, 250);
  };

  return (
    <div className="tg-voice-bubble-wrap">
      <div className="tg-voice-main-row">
        <button
          type="button"
          onClick={togglePlay}
          className={`tg-voice-play-circle ${isMine ? 'mine' : ''}`}
          aria-label={playing ? "To'xtatish" : 'Tinglash'}
        >
          {playing ? (
            <Pause size={18} strokeWidth={2.6} />
          ) : (
            <Play size={18} strokeWidth={2.6} className="ml-0.5" />
          )}
        </button>

        <div className="tg-voice-center-col">
          <div className="tg-voice-bars-row">
            <div className="tg-voice-waveform-bars">
              {WAVEFORM_BARS.map((h, i) => {
                const pct = totalSec > 0 ? elapsed / totalSec : 0;
                const filled = playing ? i / WAVEFORM_BARS.length <= pct : false;
                return (
                  <span
                    key={i}
                    style={{ height: `${h}px` }}
                    className={`tg-voice-wbar ${filled ? 'is-played' : ''}`}
                  />
                );
              })}
            </div>

            {onRequestDelete && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stopAllPlayback();
                  setPlaying(false);
                  onRequestDelete();
                }}
                className="tg-voice-del-mini-btn"
                title="Ovozli xabarni o'chirish"
                aria-label="Ovozli xabarni o'chirish"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>

          <div className="tg-voice-time-sub">
            {playing ? formatVoiceClock(Math.floor(elapsed)) : displayDur}
          </div>
        </div>
      </div>
    </div>
  );
}

function getNormalizedReactions(msg) {
  if (Array.isArray(msg.reactions) && msg.reactions.length > 0) {
    return msg.reactions.filter((r) => r && r.emoji && Array.isArray(r.users) && r.users.length > 0);
  }
  if (msg.reaction?.emoji) {
    return [
      {
        emoji: msg.reaction.emoji,
        users: [
          {
            id: msg.reaction.isMine ? 'me' : 'peer',
            name: msg.reaction.user || 'Foydalanuvchi',
            avatar: msg.reaction.avatar || '',
            isMine: Boolean(msg.reaction.isMine),
          },
        ],
      },
    ];
  }
  return [];
}

/**
 * Bitta chat xabari qatori (.chat-msg-row + .chat-bubble-card)
 */
export default function MessengerBubble({
  idx,
  msg,
  prevDate,
  isGroupChat,
  selectMode,
  isSelected,
  isHighlighted,
  onToggleSelect,
  onContextMenu,
  onScrollToMessage,
  onToggleReaction,
  onOpenImage,
  onOpenSenderProfile,
  onDeleteMessage,
}) {
  const [photoRevealed, setPhotoRevealed] = useState(() => Boolean(msg?.photoRevealed ?? msg?.photoUrl));
  const showDatePill = Boolean(msg.date && msg.date !== prevDate);

  if (msg.isSystem) {
    return (
      <>
        {showDatePill && (
          <div className="chat-date-pill-row">
            <span className="chat-date-pill">{msg.date}</span>
          </div>
        )}
        <div className="chat-date-pill-row">
          <span className="chat-system-pill">{msg.text}</span>
        </div>
      </>
    );
  }

  const isMine = Boolean(msg.mine ?? msg.me);
  const avatarSrc = msg.avatar || '';
  const senderInitials = String(msg.sender || 'F')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'F';
  const reactionsList = getNormalizedReactions(msg);
  const hasMediaOrDoc = Boolean(msg.isPhoto || msg.isVideo || msg.isDoc || msg.docName);
  const isPurePhoto = Boolean(
    msg.isPhoto && msg.photoUrl && !msg.text && !msg.isVoice && !msg.isDoc && reactionsList.length === 0
  );

  const handlePhotoAction = (e) => {
    e.stopPropagation();
    if (!photoRevealed) {
      setPhotoRevealed(true);
      return;
    }
    if (!msg.photoUrl) return;
    const link = document.createElement('a');
    link.href = msg.photoUrl;
    link.download = msg.photoTitle || `bis-photo-${idx + 1}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <>
      {showDatePill && (
        <div className="chat-date-pill-row">
          <span className="chat-date-pill">{msg.date}</span>
        </div>
      )}

      <div
        id={`msg-row-${idx}`}
        onClick={() => {
          if (selectMode) onToggleSelect(idx);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onContextMenu(e, idx, msg);
        }}
        className={`chat-msg-row ${isMine ? 'mine' : 'theirs'} ${
          selectMode ? 'selectable-row' : ''
        } ${isSelected ? 'selected-row' : ''} ${
          isHighlighted ? 'msg-target-highlight' : ''
        }`}
      >
        {selectMode && (
          <span className={`tg-select-circle ${isSelected ? 'checked' : ''}`}>
            {isSelected && <Check size={13} strokeWidth={3} />}
          </span>
        )}

        {!isMine && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenSenderProfile?.(msg);
            }}
            title={`${msg.sender || 'Foydalanuvchi'} profilini ko'rish`}
            className="chat-msg-avatar-btn shrink-0"
          >
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={msg.sender || 'Avatar'}
                className="chat-msg-avatar"
              />
            ) : (
              <span className="chat-msg-avatar inline-flex items-center justify-center bg-indigo-500/85 text-[11px] font-extrabold text-white">
                {senderInitials}
              </span>
            )}
          </button>
        )}

        <div
          className={`chat-bubble-card ${isMine ? 'mine' : 'theirs'} ${
            isPurePhoto ? 'is-photo-only' : ''
          }`}
        >
          {!isMine && msg.sender && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenSenderProfile?.(msg);
              }}
              className="bubble-sender-name mb-0.5 flex items-center gap-1.5 text-left text-[12px] font-bold hover:underline"
              title={`${msg.sender} profilini ochish`}
            >
              <span>{msg.sender}</span>
              {msg.role && (
                <span className="text-[10px] font-semibold opacity-70">
                  {msg.role}
                </span>
              )}
            </button>
          )}

          {msg.forwardedFrom && (
            <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold opacity-85">
              <Forward size={11} />
              <span>Uzatilgan: {msg.forwardedFrom}</span>
            </div>
          )}

          {msg.replyTo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onScrollToMessage(msg.replyTo.idx);
              }}
              className="chat-bubble-reply-quote mb-1.5 flex w-full items-stretch gap-2 rounded-lg bg-black/15 px-2.5 py-1.5 text-left opacity-90"
            >
              <span className="w-[3px] shrink-0 rounded-full bg-current opacity-80" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-bold">
                  {msg.replyTo.sender}
                </span>
                <span className="block truncate text-[11.5px] opacity-85">
                  {msg.replyTo.text}
                </span>
              </span>
            </button>
          )}

          {msg.isPhoto && msg.photoUrl && (
            <div className="chat-photo-frame group relative overflow-hidden rounded-xl">
              <img
                src={msg.photoUrl}
                alt={msg.photoTitle || 'Foto'}
                className={`chat-photo-msg ${!photoRevealed ? 'is-blurred' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!photoRevealed) {
                    setPhotoRevealed(true);
                    return;
                  }
                  onOpenImage(msg.photoTitle || 'Rasm', msg.photoUrl);
                }}
              />
              <button
                type="button"
                onClick={handlePhotoAction}
                title={!photoRevealed ? 'Rasmni yuklash va ochish' : 'Rasmni saqlab olish'}
                className={`tg-photo-center-download-btn ${
                  !photoRevealed ? 'always-visible' : ''
                }`}
              >
                <Download size={22} strokeWidth={2.4} />
              </button>
              {isPurePhoto && (
                <span className="chat-photo-time-badge">
                  <span>{msg.time || '11:20'}</span>
                  {isMine && <MessageDeliveryTick status={msg.status} />}
                </span>
              )}
            </div>
          )}

          {msg.isVideo && msg.videoUrl && (
            <div className="mb-1.5 overflow-hidden rounded-xl">
              <video
                src={msg.videoUrl}
                controls
                className="max-h-[280px] w-full rounded-xl bg-black object-cover"
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          )}

          {(msg.isDoc || msg.docName) && (
            <a
              href={msg.docUrl || '#'}
              download={msg.docName || 'hujjat'}
              onClick={(e) => {
                e.stopPropagation();
                if (!msg.docUrl) e.preventDefault();
              }}
              className="my-1 flex items-center gap-2.5 rounded-xl bg-black/15 px-3 py-2 text-left hover:bg-black/25"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-current">
                <FileText size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-bold">
                  {msg.docName || 'Hujjat'}
                </span>
                <span className="block text-[10.5px] opacity-75">
                  {msg.docSize || 'Fayl'}
                </span>
              </span>
            </a>
          )}

          {msg.isVoice && (
            <VoiceMessageContent
              msg={msg}
              isMine={isMine}
              onRequestDelete={onDeleteMessage ? () => onDeleteMessage(idx) : undefined}
            />
          )}

          {msg.text && (
            <div className={`chat-msg-text ${hasMediaOrDoc ? 'mt-1.5 px-1' : ''}`}>
              {renderFormattedText(msg.text)}
            </div>
          )}

          {!isPurePhoto && (
            <div
              className={`chat-bubble-bottom-row ${
                reactionsList.length > 0 ? 'has-reactions' : ''
              }`}
            >
              {reactionsList.length > 0 && (
                <div className="chat-msg-reactions-wrap">
                  {reactionsList.map((r) => {
                    const hasMine = r.users.some((u) => u.isMine || u.id === 'me');
                    return (
                      <button
                        key={r.emoji}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleReaction(idx, r.emoji);
                        }}
                        className={`chat-msg-reaction-pill ${hasMine ? 'active-mine' : ''}`}
                        title={r.users.map((u) => u.name).join(', ')}
                      >
                        <span className="react-emoji">{r.emoji}</span>
                        <span className="react-avatars-stack">
                          {r.users.slice(0, 3).map((u, uIdx) =>
                            u.avatar ? (
                              <img
                                key={`${u.id || uIdx}`}
                                src={u.avatar}
                                alt={u.name || 'User'}
                                className="react-avatar"
                              />
                            ) : (
                              <span
                                key={`${u.id || uIdx}`}
                                className="react-avatar inline-flex items-center justify-center bg-indigo-500/80 text-[9px] font-bold text-white"
                              >
                                {(u.name || 'U').trim().charAt(0).toUpperCase()}
                              </span>
                            )
                          )}
                        </span>
                        {r.users.length > 1 && (
                          <span className="text-[11px] font-bold opacity-85">
                            {r.users.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <span className="bubble-meta-float">
                {msg.edited && <span>tahrirlandi •</span>}
                <span>{msg.time || '14:00'}</span>
                {isMine && <MessageDeliveryTick status={msg.status} />}
              </span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
