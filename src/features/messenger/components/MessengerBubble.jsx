import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Download,
  FileText,
  Forward,
  Pause,
  Play,
  RotateCw,
  Trash2,
  X,
  Loader2,
} from 'lucide-react';
import { formatVoiceClock } from '../messengerConstants';
import {
  computeProgressRingMetrics,
  downloadMediaWithProgress,
  extractStoragePath,
  formatMediaBytes,
  getCachedMediaObjectUrl,
  isTemporaryLocalUrl,
  refreshSignedMediaUrl,
  resolveAuthenticatedMediaUrl,
  triggerDeviceFileDownload,
} from '../../../services/chatMediaCache';
import { stripRoleParentheses } from '../../../shared/utils/validation';

function SafeChatAvatar({ src, name = 'F', className = 'react-avatar', textSizeClass = 'text-[9px]' }) {
  const resolvedSrc = src ? resolveAuthenticatedMediaUrl(src) : '';
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  const cleanName = stripRoleParentheses(name) || 'F';
  const initials =
    cleanName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'F';

  if (resolvedSrc && !failed) {
    return (
      <img
        src={resolvedSrc}
        alt={cleanName}
        className={className}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span
      className={`${className} inline-flex items-center justify-center bg-indigo-500/85 ${textSizeClass} font-bold text-white`}
      aria-label={cleanName}
    >
      {initials}
    </span>
  );
}

/**
 * Telegram-style circular progress ring that fills smoothly from 0% to 100%
 * (never spins frantically) with centered X cancel / retry action.
 */
function TelegramProgressRing({
  size = 46,
  progress = 0,
  onCancel,
  failed = false,
  onRetry,
}) {
  const r = (size - 8) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const { circumference, dashOffset } = computeProgressRingMetrics(progress, r);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (failed && onRetry) onRetry();
        else if (onCancel) onCancel();
      }}
      title={failed ? 'Qayta urinish' : 'Bekor qilish'}
      aria-label={failed ? 'Qayta urinish' : 'Bekor qilish'}
      className="relative inline-flex items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-transform hover:scale-105 active:scale-95"
      style={{ width: size, height: size }}
    >
      {!failed && (
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="absolute inset-0 -rotate-90"
        >
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="2.8"
          />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 180ms ease-out' }}
          />
        </svg>
      )}
      {failed ? <RotateCw size={18} strokeWidth={2.4} /> : <X size={18} strokeWidth={2.5} />}
    </button>
  );
}

/**
 * Animated miniature clock icon whose hands continuously rotate while a message
 * is uploading or waiting to be delivered.
 */
function TelegramAnimatedClock({ size = 13 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" />
      <line x1="12" y1="12" x2="12" y2="6.5" className="tg-clock-minute-hand" />
      <line x1="12" y1="12" x2="15.8" y2="12" className="tg-clock-hour-hand" />
    </svg>
  );
}

function getBubbleFileBadge(fileName = '') {
  const ext = String(fileName).split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return { label: 'pdf', bg: '#E53935' };
  if (ext === 'doc' || ext === 'docx') return { label: 'doc', bg: '#2563EB' };
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return { label: 'xls', bg: '#16A34A' };
  if (ext === 'ppt' || ext === 'pptx') return { label: 'ppt', bg: '#EA580C' };
  if (ext === 'zip' || ext === 'rar') return { label: 'zip', bg: '#7C3AED' };
  return { label: ext.slice(0, 4) || 'fayl', bg: '#4F46E5' };
}

/**
 * Xabar holati indikatori:
 * - uploading / sending: aylanib turuvchi soatcha (yuklanmoqda / yuborilmoqda)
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
    const timer = setTimeout(() => setShowSlowClock(true), 240);
    return () => clearTimeout(timer);
  }, [st]);

  if (st === 'uploading') {
    return (
      <span
        className="inline-flex items-center opacity-85"
        title="Yuklanmoqda..."
        data-msg-status="uploading"
      >
        <TelegramAnimatedClock size={12.5} />
      </span>
    );
  }
  if (st === 'sending') {
    if (!showSlowClock) {
      return <span className="inline-flex w-[13px] items-center" data-msg-status="sending-fast" />;
    }
    return (
      <span
        className="inline-flex items-center opacity-80"
        title="Yuborilmoqda..."
        data-msg-status="sending"
      >
        <TelegramAnimatedClock size={12.5} />
      </span>
    );
  }
  if (st === 'failed') {
    return (
      <span
        className="inline-flex items-center text-rose-400"
        title="Yuborilmadi — qayta urinish"
        data-msg-status="failed"
      >
        <RotateCw size={12.5} strokeWidth={2.5} />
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

const VOICE_SPEEDS = [1, 1.5, 2];

function VoiceMessageContent({ msg, isMine, onRequestDelete }) {
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [audioFailed, setAudioFailed] = useState(false);
  const sp = extractStoragePath(msg);
  const rawVoiceSrc = msg.voiceSrc || msg.audioUrl || msg.mediaUrl || '';
  const canonicalVoiceUrl = resolveAuthenticatedMediaUrl(rawVoiceSrc, sp);
  const isLocalVoice = isTemporaryLocalUrl(rawVoiceSrc);
  const [voiceCached, setVoiceCached] = useState(() => Boolean(isLocalVoice || isMine));
  const [voiceDownloading, setVoiceDownloading] = useState(false);
  const [voiceLocalBlobUrl, setVoiceLocalBlobUrl] = useState(() =>
    isLocalVoice ? rawVoiceSrc : ''
  );

  useEffect(() => {
    let alive = true;
    if (isLocalVoice) {
      setVoiceLocalBlobUrl(rawVoiceSrc);
      setVoiceCached(true);
      return () => {
        alive = false;
      };
    }
    setVoiceLocalBlobUrl('');
    setVoiceCached(Boolean(isMine));
    if (!canonicalVoiceUrl) {
      return () => {
        alive = false;
      };
    }
    getCachedMediaObjectUrl(canonicalVoiceUrl)
      .then((hit) => {
        if (!alive || !hit) return;
        setVoiceLocalBlobUrl(hit.objectUrl);
        setVoiceCached(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [canonicalVoiceUrl, isLocalVoice, rawVoiceSrc]);

  const [actualDuration, setActualDuration] = useState(() =>
    Math.max(1, Number(msg.voiceSeconds) || 5)
  );
  const audioRef = useRef(null);
  const synthStopRef = useRef(null);
  const timerRef = useRef(null);

  const playbackRate = VOICE_SPEEDS[speedIdx] || 1;
  const totalSec = Math.max(1, actualDuration || Number(msg.voiceSeconds) || 5);
  const displayDur = msg.voiceDur || formatVoiceClock(totalSec);
  const waveformBars =
    Array.isArray(msg.voicePeaks) && msg.voicePeaks.length >= 6
      ? msg.voicePeaks.slice(0, 32).map((p) => Math.max(4, Math.min(24, Number(p) || 8)))
      : WAVEFORM_BARS;

  const stopAllPlayback = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.onended = null;
        audioRef.current.ontimeupdate = null;
        audioRef.current.onerror = null;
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

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const startPlayback = (e) => {
    e?.stopPropagation?.();
    setAudioFailed(false);

    if (playing) {
      if (audioRef.current) {
        audioRef.current.pause();
        setPlaying(false);
        return;
      }
      stopAllPlayback();
      setPlaying(false);
      setElapsed(0);
      return;
    }

    // Resume paused audio if already loaded
    if (audioRef.current && audioRef.current.paused && audioRef.current.src) {
      audioRef.current.playbackRate = playbackRate;
      audioRef.current
        .play()
        .then(() => setPlaying(true))
        .catch(() => {
          stopAllPlayback();
          setAudioFailed(true);
        });
      return;
    }

    if (voiceDownloading) return;

    const activeStoragePath = extractStoragePath(msg);
    const activeRawVoice = msg.voiceSrc || msg.audioUrl || msg.mediaUrl || '';
    const resolvedSrc = voiceLocalBlobUrl || resolveAuthenticatedMediaUrl(activeRawVoice, activeStoragePath);

    if ((!voiceCached || audioFailed) && !voiceLocalBlobUrl && (resolvedSrc || activeStoragePath)) {
      setVoiceDownloading(true);
      setAudioFailed(false);
      (async () => {
        try {
          let targetUrl = resolvedSrc;
          if (!targetUrl && activeStoragePath) {
            targetUrl = await refreshSignedMediaUrl(activeStoragePath, { force: true });
          }
          if (!targetUrl) throw new Error('no-url');
          let dlRes;
          try {
            dlRes = await downloadMediaWithProgress(targetUrl);
          } catch {
            if (activeStoragePath) {
              const fresh = await refreshSignedMediaUrl(activeStoragePath, { force: true });
              if (fresh) dlRes = await downloadMediaWithProgress(fresh);
            }
          }
          if (!dlRes?.objectUrl) throw new Error('download-failed');
          setVoiceLocalBlobUrl(dlRes.objectUrl);
          setVoiceCached(true);
          setVoiceDownloading(false);
          stopAllPlayback();
          const audio = new Audio(dlRes.objectUrl);
          audio.preload = 'auto';
          audio.playbackRate = playbackRate;
          audioRef.current = audio;
          audio.onloadedmetadata = () => {
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              setActualDuration(Math.max(1, Math.round(audio.duration)));
            }
          };
          audio.ontimeupdate = () => {
            if (Number.isFinite(audio.currentTime)) setElapsed(audio.currentTime);
          };
          audio.onended = () => {
            stopAllPlayback();
            setPlaying(false);
            setElapsed(0);
          };
          audio.onerror = () => {
            stopAllPlayback();
            setPlaying(false);
            setAudioFailed(true);
          };
          setPlaying(true);
          setElapsed(0);
          await audio.play();
        } catch {
          setVoiceDownloading(false);
          setAudioFailed(true);
        }
      })();
      return;
    }

    if (resolvedSrc || activeStoragePath) {
      const startAudioFromUrl = (srcUrl, allowFallback) => {
        stopAllPlayback();
        const audio = new Audio(srcUrl);
        audio.preload = 'auto';
        audio.playbackRate = playbackRate;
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

        audio.onerror = async () => {
          if (allowFallback && activeStoragePath) {
            const freshUrl = await refreshSignedMediaUrl(activeStoragePath, { force: true });
            if (freshUrl && freshUrl !== srcUrl) {
              startAudioFromUrl(freshUrl, false);
              return;
            }
          }
          stopAllPlayback();
          setPlaying(false);
          setAudioFailed(true);
        };

        setPlaying(true);
        setElapsed(0);
        audio.play().catch(async () => {
          if (allowFallback && activeStoragePath) {
            const freshUrl = await refreshSignedMediaUrl(activeStoragePath, { force: true });
            if (freshUrl && freshUrl !== srcUrl) {
              startAudioFromUrl(freshUrl, false);
              return;
            }
          }
          stopAllPlayback();
          setPlaying(false);
          setAudioFailed(true);
        });
      };

      if (resolvedSrc) {
        startAudioFromUrl(resolvedSrc, true);
        return;
      }
      if (activeStoragePath) {
        refreshSignedMediaUrl(activeStoragePath, { force: true })
          .then((fresh) => {
            if (fresh) startAudioFromUrl(fresh, false);
            else setAudioFailed(true);
          })
          .catch(() => setAudioFailed(true));
        return;
      }
    }

    // Legacy synthetic fallback only when no real audio source exists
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

  const handleWaveformSeek = (e) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nextSec = ratio * totalSec;
    setElapsed(nextSec);
    if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
      audioRef.current.currentTime = ratio * audioRef.current.duration;
    }
  };

  const cyclePlaybackRate = (e) => {
    e.stopPropagation();
    setSpeedIdx((prev) => (prev + 1) % VOICE_SPEEDS.length);
  };

  return (
    <div className="tg-voice-bubble-wrap" data-no-bubble-menu="true">
      <div className="tg-voice-main-row">
        <button
          type="button"
          onClick={startPlayback}
          className={`tg-voice-play-circle ${isMine ? 'mine' : ''}`}
          aria-label={
            voiceDownloading
              ? 'Yuklanmoqda'
              : !voiceCached
                ? 'Yuklab olish'
                : audioFailed
                  ? 'Qayta urinish'
                  : playing
                    ? "To'xtatish"
                    : 'Tinglash'
          }
          title={
            voiceDownloading
              ? 'Yuklanmoqda...'
              : !voiceCached
                ? 'Ovozli xabarni yuklab olish'
                : audioFailed
                  ? 'Qayta yuklash'
                  : playing
                    ? "To'xtatish"
                    : 'Tinglash'
          }
        >
          {voiceDownloading ? (
            <span className="relative inline-flex items-center justify-center w-full h-full">
              <svg
                viewBox="0 0 36 36"
                className="absolute inset-0 w-full h-full animate-spin"
                style={{ animationDuration: '1.1s' }}
                aria-hidden="true"
              >
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeDasharray="24 75"
                  strokeLinecap="round"
                  opacity="0.85"
                />
              </svg>
              <X size={14} strokeWidth={2.4} />
            </span>
          ) : audioFailed ? (
            <RotateCw size={17} strokeWidth={2.5} />
          ) : !voiceCached ? (
            <Download size={18} strokeWidth={2.4} />
          ) : playing ? (
            <Pause size={18} strokeWidth={2.6} />
          ) : (
            <Play size={18} strokeWidth={2.6} className="ml-0.5" />
          )}
        </button>

        <div className="tg-voice-center-col">
          <div className="tg-voice-bars-row">
            <div
              className="tg-voice-waveform-bars cursor-pointer"
              onClick={handleWaveformSeek}
              role="slider"
              aria-label="Ovozli xabar vaqti"
              aria-valuemin={0}
              aria-valuemax={Math.round(totalSec)}
              aria-valuenow={Math.round(elapsed)}
            >
              {waveformBars.map((h, i) => {
                const pct = totalSec > 0 ? elapsed / totalSec : 0;
                const filled = elapsed > 0 ? i / waveformBars.length <= pct : false;
                return (
                  <span
                    key={i}
                    style={{ height: `${h}px` }}
                    className={`tg-voice-wbar ${filled ? 'is-played' : ''}`}
                  />
                );
              })}
            </div>

            <button
              type="button"
              onClick={cyclePlaybackRate}
              className="ml-1 rounded-md bg-black/20 px-1.5 py-0.5 text-[10px] font-bold opacity-85 hover:opacity-100"
              title="Ijro tezligi"
            >
              {playbackRate}x
            </button>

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

          <div className="tg-voice-time-sub flex items-center gap-2">
            <span>{playing || elapsed > 0 ? formatVoiceClock(Math.floor(elapsed)) : displayDur}</span>
            {audioFailed && (
              <button
                type="button"
                onClick={startPlayback}
                className="text-[10.5px] font-bold underline opacity-90"
              >
                Yuklanmadi • Qayta
              </button>
            )}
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
function MessengerBubbleImpl({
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
  onCancelUpload,
  onRetryUpload,
  onRetryMessage,
}) {
  const isMine = Boolean(msg.mine ?? msg.me);
  const storagePath = extractStoragePath(msg);
  const rawMediaTargetUrl = msg.photoUrl || msg.videoUrl || msg.docUrl || msg.mediaUrl || '';
  const mediaTargetUrl = resolveAuthenticatedMediaUrl(rawMediaTargetUrl, storagePath);
  const isLocalData = isTemporaryLocalUrl(rawMediaTargetUrl);

  // Sender's own uploaded photos/videos are visible immediately; received media stays
  // behind a blurred download gate until cached on this device or tapped by the recipient.
  const [cachedObjectUrl, setCachedObjectUrl] = useState('');
  const [refreshedMediaUrl, setRefreshedMediaUrl] = useState('');
  const [isRefreshingMedia, setIsRefreshingMedia] = useState(false);
  const refreshAttemptedRef = useRef(false);
  const [isCachedLocally, setIsCachedLocally] = useState(() => Boolean(isMine || isLocalData));
  const [downloadState, setDownloadState] = useState({
    active: false,
    progress: 0,
    loadedLabel: '0 B',
    failed: false,
  });
  const downloadAbortRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const touchStartRef = useRef({ x: 0, y: 0, moved: false });
  const lastTapAtRef = useRef(0);
  const [imgBroken, setImgBroken] = useState(false);
  const showDatePill = Boolean(msg.date && msg.date !== prevDate);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => () => clearLongPressTimer(), []);

  const tryRefreshExpiredMedia = async ({ manual = false } = {}) => {
    if (!storagePath) return '';
    if (!manual && refreshAttemptedRef.current) return '';
    refreshAttemptedRef.current = true;
    setIsRefreshingMedia(true);
    try {
      const freshUrl = await refreshSignedMediaUrl(storagePath, { force: true });
      if (freshUrl) {
        setRefreshedMediaUrl(freshUrl);
        setImgBroken(false);
        return freshUrl;
      }
      return '';
    } finally {
      setIsRefreshingMedia(false);
    }
  };

  // Reset refresh state & hydrate from Browser Cache API on mount/change
  useEffect(() => {
    let alive = true;
    setCachedObjectUrl('');
    setIsCachedLocally(Boolean(isMine || isLocalData));
    setRefreshedMediaUrl('');
    setImgBroken(false);
    refreshAttemptedRef.current = false;

    if (isLocalData && storagePath) {
      refreshSignedMediaUrl(storagePath, { force: false })
        .then((fresh) => {
          if (alive && fresh) {
            setRefreshedMediaUrl(fresh);
          }
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }

    if (!mediaTargetUrl || isLocalData) return () => {};
    getCachedMediaObjectUrl(mediaTargetUrl)
      .then((hit) => {
        if (!alive || !hit) return;
        setCachedObjectUrl(hit.objectUrl);
        setIsCachedLocally(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (downloadAbortRef.current) {
        try {
          downloadAbortRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, [mediaTargetUrl, isLocalData, storagePath]);

  const cancelActiveDownload = () => {
    if (downloadAbortRef.current) {
      try {
        downloadAbortRef.current.abort();
      } catch {
        // ignore
      }
      downloadAbortRef.current = null;
    }
    setDownloadState({ active: false, progress: 0, loadedLabel: '0 B', failed: false });
  };

  const startLazyMediaDownload = async (url, { saveToDevice = false, fileName = 'fayl' } = {}) => {
    let targetUrl = refreshedMediaUrl || url;
    if (!targetUrl && storagePath) {
      targetUrl = await tryRefreshExpiredMedia({ manual: true });
    }
    if (!targetUrl) return;
    if (downloadState.active) return;

    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setDownloadState({ active: true, progress: 6, loadedLabel: '0 B', failed: false });

    const attemptDownload = async (downloadUrl) =>
      downloadMediaWithProgress(downloadUrl, {
        signal: controller.signal,
        onProgress: ({ loaded, percent }) => {
          setDownloadState({
            active: true,
            progress: percent,
            loadedLabel: formatMediaBytes(loaded),
            failed: false,
          });
        },
      });

    try {
      let res;
      try {
        res = await attemptDownload(targetUrl);
      } catch (firstErr) {
        if (firstErr?.name === 'AbortError') throw firstErr;
        const freshUrl = await tryRefreshExpiredMedia({ manual: true });
        if (!freshUrl || freshUrl === targetUrl) throw firstErr;
        res = await attemptDownload(freshUrl);
      }
      setCachedObjectUrl(res.objectUrl);
      setIsCachedLocally(true);
      setDownloadState({ active: false, progress: 100, loadedLabel: '', failed: false });
      if (saveToDevice) {
        triggerDeviceFileDownload(res.blob, fileName);
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setDownloadState({ active: false, progress: 0, loadedLabel: '0 B', failed: true });
    } finally {
      downloadAbortRef.current = null;
    }
  };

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

  const avatarSrc = msg.avatar || '';
  const cleanSenderName = stripRoleParentheses(msg.sender || '');
  const reactionsList = getNormalizedReactions(msg);
  const hasMediaOrDoc = Boolean(msg.isPhoto || msg.isVideo || msg.isDoc || msg.docName);
  const isPurePhoto = Boolean(
    msg.isPhoto &&
      (msg.photoUrl || storagePath) &&
      !msg.text &&
      !msg.isVoice &&
      !msg.isDoc &&
      reactionsList.length === 0
  );
  const resolvedPhotoSrc =
    cachedObjectUrl ||
    refreshedMediaUrl ||
    resolveAuthenticatedMediaUrl(msg.photoUrl || msg.mediaUrl, storagePath);
  const resolvedVideoSrc =
    cachedObjectUrl ||
    refreshedMediaUrl ||
    resolveAuthenticatedMediaUrl(msg.videoUrl || msg.mediaUrl, storagePath);
  const isPhotoReady = Boolean(isMine || isLocalData || isCachedLocally);
  const isVideoReady = Boolean(isMine || isLocalData || isCachedLocally);

  const isInteractiveTarget = (target) =>
    Boolean(
      target?.closest?.(
        'button, a, input, textarea, video, audio, img, [data-no-bubble-menu="true"]'
      )
    );

  const handleBubbleDoubleClick = (e) => {
    if (selectMode || isInteractiveTarget(e.target)) return;
    e.stopPropagation();
    onToggleReaction?.(idx, '❤️');
  };

  const handleBubbleTouchStart = (e) => {
    if (selectMode || isInteractiveTarget(e.target)) return;
    const touch = e.touches?.[0];
    if (!touch) return;
    const clientX = touch.clientX;
    const clientY = touch.clientY;
    touchStartRef.current = { x: clientX, y: clientY, moved: false };
    clearLongPressTimer();
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      if (touchStartRef.current.moved) return;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(15);
        } catch {
          // ignore
        }
      }
      onContextMenu(
        {
          preventDefault: () => {},
          stopPropagation: () => {},
          clientX,
          clientY,
        },
        idx,
        msg
      );
    }, 450);
  };

  const handleBubbleTouchMove = (e) => {
    const touch = e.touches?.[0];
    if (!touch) return;
    const dx = Math.abs(touch.clientX - touchStartRef.current.x);
    const dy = Math.abs(touch.clientY - touchStartRef.current.y);
    if (dx > 10 || dy > 10) {
      touchStartRef.current.moved = true;
      clearLongPressTimer();
    }
  };

  const handleBubbleTouchEnd = (e) => {
    const hadPendingLongPress = Boolean(longPressTimerRef.current);
    clearLongPressTimer();
    if (!hadPendingLongPress || touchStartRef.current.moved || selectMode || isInteractiveTarget(e.target)) {
      return;
    }
    const now = Date.now();
    if (now - lastTapAtRef.current < 300) {
      lastTapAtRef.current = 0;
      onToggleReaction?.(idx, '❤️');
    } else {
      lastTapAtRef.current = now;
    }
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
            title={`${cleanSenderName || 'Foydalanuvchi'} profilini ko'rish`}
            className="chat-msg-avatar-btn shrink-0"
          >
            <SafeChatAvatar
              src={avatarSrc}
              name={cleanSenderName || 'F'}
              className="chat-msg-avatar"
              textSizeClass="text-[11px]"
            />
          </button>
        )}

        <div
          onDoubleClick={handleBubbleDoubleClick}
          onTouchStart={handleBubbleTouchStart}
          onTouchMove={handleBubbleTouchMove}
          onTouchEnd={handleBubbleTouchEnd}
          onTouchCancel={clearLongPressTimer}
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

          {msg.isPhoto && (resolvedPhotoSrc || storagePath) && (
            <div className="chat-photo-frame relative overflow-hidden rounded-xl">
              {imgBroken ? (
                <div className="flex h-36 w-56 flex-col items-center justify-center gap-2 rounded-xl bg-black/20 px-4 text-center text-xs opacity-80">
                  <FileText size={20} />
                  <span>{msg.photoTitle || 'Rasm yuklanmadi'}</span>
                  {storagePath && (
                    <button
                      type="button"
                      disabled={isRefreshingMedia}
                      onClick={(e) => {
                        e.stopPropagation();
                        tryRefreshExpiredMedia({ manual: true });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-white/25"
                    >
                      <RotateCw size={11} className={isRefreshingMedia ? 'animate-spin' : ''} />
                      <span>{isRefreshingMedia ? 'Yangilanmoqda...' : 'Qayta yuklash'}</span>
                    </button>
                  )}
                </div>
              ) : isPhotoReady ? (
                <div className="relative group">
                  <img
                    src={resolvedPhotoSrc}
                    alt={msg.photoTitle || 'Foto'}
                    onError={async () => {
                      const fresh = await tryRefreshExpiredMedia();
                      if (!fresh) setImgBroken(true);
                    }}
                    className={`chat-photo-msg cursor-pointer ${
                      msg.isUploading ? 'scale-[1.02] blur-[3px] brightness-75' : ''
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (msg.isUploading) return;
                      onOpenImage(msg.photoTitle || 'Rasm', resolvedPhotoSrc);
                    }}
                  />
                  {!msg.isUploading && (
                    <button
                      type="button"
                      title="Rasmni yuklab olish"
                      aria-label="Rasmni yuklab olish"
                      onClick={(e) => {
                        e.stopPropagation();
                        startLazyMediaDownload(resolvedPhotoSrc, {
                          saveToDevice: true,
                          fileName: msg.photoTitle || 'rasm.jpg',
                        });
                      }}
                      className="absolute left-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-950/65 text-white opacity-90 hover:opacity-100 transition cursor-pointer"
                    >
                      <Download size={14} strokeWidth={2.2} />
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className="relative flex h-52 w-64 cursor-pointer items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-slate-800 via-slate-900 to-indigo-950"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!downloadState.active) {
                      startLazyMediaDownload(resolvedPhotoSrc || msg.photoUrl);
                    }
                  }}
                >
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-[radial-gradient(circle_at_30%_30%,rgba(99,102,241,0.35),transparent_60%),radial-gradient(circle_at_80%_75%,rgba(56,189,248,0.22),transparent_55%)] blur-xl"
                  />
                  {downloadState.active || downloadState.failed ? (
                    <TelegramProgressRing
                      size={52}
                      progress={downloadState.progress}
                      failed={downloadState.failed}
                      onCancel={cancelActiveDownload}
                      onRetry={() => startLazyMediaDownload(resolvedPhotoSrc || msg.photoUrl)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startLazyMediaDownload(resolvedPhotoSrc || msg.photoUrl);
                      }}
                      title="Rasmni yuklab olish"
                      aria-label="Rasmni yuklab olish"
                      className="relative z-10 inline-flex h-[54px] w-[54px] items-center justify-center rounded-full bg-slate-950/65 text-white shadow-lg backdrop-blur-md transition-transform hover:scale-105 active:scale-95"
                    >
                      <Download size={23} strokeWidth={2.3} />
                    </button>
                  )}
                </div>
              )}

              {msg.isUploading && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <TelegramProgressRing
                    size={50}
                    progress={Number(msg.uploadProgress) || 8}
                    failed={Boolean(msg.uploadFailed)}
                    onCancel={() => onCancelUpload?.(msg.uploadId)}
                    onRetry={() => onRetryUpload?.(msg.uploadId)}
                  />
                </div>
              )}

              {isPurePhoto && (
                <span className="chat-photo-time-badge">
                  <span>{msg.time || '11:20'}</span>
                  {isMine && (
                    <MessageDeliveryTick status={msg.isUploading ? 'uploading' : msg.status} />
                  )}
                </span>
              )}
            </div>
          )}

          {msg.isVideo && (resolvedVideoSrc || storagePath) && (
            <div className="relative mb-1.5 overflow-hidden rounded-xl">
              {isVideoReady ? (
                <video
                  src={resolvedVideoSrc}
                  controls={!msg.isUploading}
                  onError={() => {
                    tryRefreshExpiredMedia();
                  }}
                  className={`max-h-[280px] w-full rounded-xl bg-black object-cover ${
                    msg.isUploading ? 'blur-[2px] brightness-75' : ''
                  }`}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <div
                  className="relative flex h-48 w-64 cursor-pointer items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!downloadState.active) {
                      startLazyMediaDownload(resolvedVideoSrc || msg.videoUrl);
                    }
                  }}
                >
                  {downloadState.active || downloadState.failed ? (
                    <TelegramProgressRing
                      size={52}
                      progress={downloadState.progress}
                      failed={downloadState.failed}
                      onCancel={cancelActiveDownload}
                      onRetry={() => startLazyMediaDownload(resolvedVideoSrc || msg.videoUrl)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startLazyMediaDownload(resolvedVideoSrc || msg.videoUrl);
                      }}
                      title="Videoni yuklab olish"
                      aria-label="Videoni yuklab olish"
                      className="inline-flex h-[54px] w-[54px] items-center justify-center rounded-full bg-slate-950/65 text-white shadow-lg backdrop-blur-md transition-transform hover:scale-105 active:scale-95"
                    >
                      <Download size={23} strokeWidth={2.3} />
                    </button>
                  )}
                </div>
              )}
              {msg.isUploading && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <TelegramProgressRing
                    size={50}
                    progress={Number(msg.uploadProgress) || 8}
                    failed={Boolean(msg.uploadFailed)}
                    onCancel={() => onCancelUpload?.(msg.uploadId)}
                    onRetry={() => onRetryUpload?.(msg.uploadId)}
                  />
                </div>
              )}
            </div>
          )}

          {(msg.isDoc || msg.docName) && (() => {
            const badge = getBubbleFileBadge(msg.docName);
            const docUrl = resolveAuthenticatedMediaUrl(msg.docUrl || msg.mediaUrl || '', storagePath);
            const docName = msg.docName || 'Hujjat';

            if (msg.isUploading) {
              return (
                <div className="my-1 flex items-center gap-3 rounded-xl px-1 py-1 text-left">
                  <div
                    className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl shadow-inner"
                    style={{ backgroundColor: badge.bg }}
                  >
                    <TelegramProgressRing
                      size={40}
                      progress={Number(msg.uploadProgress) || 8}
                      failed={Boolean(msg.uploadFailed)}
                      onCancel={() => onCancelUpload?.(msg.uploadId)}
                      onRetry={() => onRetryUpload?.(msg.uploadId)}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-bold">{docName}</div>
                    <div
                      className="mt-0.5 text-[11.5px] opacity-85"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {msg.uploadFailed
                        ? 'Yuklanmadi • Qayta urinish'
                        : `${msg.uploadLoadedLabel || '0 B'} / ${msg.docSize || '...'}`}
                    </div>
                  </div>
                </div>
              );
            }

            // Clicking a document NEVER opens an in-app preview modal:
            // it downloads directly to the device & caches locally so repeat clicks are instant.
            const handleDocClick = async (e) => {
              e.stopPropagation();
              if (!docUrl) return;
              if (downloadState.active) {
                cancelActiveDownload();
                return;
              }
              const cached = await getCachedMediaObjectUrl(docUrl);
              if (cached) {
                setCachedObjectUrl(cached.objectUrl);
                setIsCachedLocally(true);
                triggerDeviceFileDownload(cached.blob, docName);
                return;
              }
              await startLazyMediaDownload(docUrl, { saveToDevice: true, fileName: docName });
            };

            return (
              <button
                type="button"
                onClick={handleDocClick}
                className="my-1 flex w-full items-center gap-3 rounded-xl bg-black/15 px-3 py-2 text-left transition hover:bg-black/25 active:scale-[0.99]"
                title={isCachedLocally ? 'Qurilmaga saqlash' : 'Yuklab olish'}
              >
                <span
                  className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[11px] font-extrabold uppercase text-white"
                  style={{ backgroundColor: badge.bg }}
                >
                  {downloadState.active || downloadState.failed ? (
                    <TelegramProgressRing
                      size={38}
                      progress={downloadState.progress}
                      failed={downloadState.failed}
                      onCancel={cancelActiveDownload}
                      onRetry={() =>
                        startLazyMediaDownload(docUrl, { saveToDevice: true, fileName: docName })
                      }
                    />
                  ) : !isMine && !isCachedLocally ? (
                    <Download size={19} strokeWidth={2.4} />
                  ) : (
                    badge.label
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold">{docName}</span>
                  <span
                    className="block text-[11px] opacity-80"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {downloadState.active
                      ? `${downloadState.loadedLabel} / ${msg.docSize || '...'}`
                      : downloadState.failed
                        ? 'Yuklab olinmadi • Qayta urinish'
                        : msg.docSize || 'Fayl'}
                  </span>
                </span>
              </button>
            );
          })()}

          {msg.isVoice && (
            <div className="relative">
              <VoiceMessageContent
                msg={msg}
                isMine={isMine}
                onRequestDelete={
                  !msg.isUploading && onDeleteMessage ? () => onDeleteMessage(idx) : undefined
                }
              />
              {msg.isUploading && (
                <div className="mt-1 flex items-center gap-2 text-[11px] opacity-80">
                  <span>{msg.uploadFailed ? 'Yuklanmadi' : 'Yuklanmoqda...'}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (msg.uploadFailed) onRetryUpload?.(msg.uploadId);
                      else onCancelUpload?.(msg.uploadId);
                    }}
                    className="underline font-bold"
                  >
                    {msg.uploadFailed ? 'Qaytadan urining' : 'Bekor qilish'}
                  </button>
                </div>
              )}
            </div>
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
                    const reactorNames = r.users
                      .map((u) => stripRoleParentheses(u.name || ''))
                      .filter(Boolean)
                      .join(', ');
                    return (
                      <button
                        key={r.emoji}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleReaction(idx, r.emoji);
                        }}
                        className={`chat-msg-reaction-pill ${hasMine ? 'active-mine' : ''}`}
                        title={reactorNames || r.emoji}
                      >
                        <span className="react-emoji">{r.emoji}</span>
                        {r.users.length <= 3 ? (
                          <span className="react-avatars-stack">
                            {r.users.map((u, uIdx) => (
                              <SafeChatAvatar
                                key={`${u.id || uIdx}`}
                                src={u.avatar}
                                name={u.name || 'F'}
                                className="react-avatar"
                                textSizeClass="text-[9px]"
                              />
                            ))}
                          </span>
                        ) : (
                          <>
                            <span className="react-avatars-stack">
                              {r.users.slice(0, 2).map((u, uIdx) => (
                                <SafeChatAvatar
                                  key={`${u.id || uIdx}`}
                                  src={u.avatar}
                                  name={u.name || 'F'}
                                  className="react-avatar"
                                  textSizeClass="text-[9px]"
                                />
                              ))}
                            </span>
                            <span className="text-[11px] font-bold tabular-nums leading-none px-0.5">
                              {r.users.length}
                            </span>
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <span className="bubble-meta-float">
                {msg.edited && <span>tahrirlandi •</span>}
                <span>{msg.time || '14:00'}</span>
                {isMine && (
                  <MessageDeliveryTick status={msg.isUploading ? 'uploading' : msg.status} />
                )}
              </span>
            </div>
          )}

          {isMine && msg.status === 'failed' && onRetryMessage && (
            <div className="mt-1.5 flex items-center justify-end gap-2 text-[11.5px] text-rose-300">
              <span>Yuborilmadi</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRetryMessage(msg.id);
                }}
                className="inline-flex items-center gap-1 rounded-md bg-rose-500/20 hover:bg-rose-500/35 px-2 py-0.5 font-semibold text-rose-200 transition cursor-pointer"
              >
                <RotateCw size={11} />
                <span>Qayta yuborish</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

const MessengerBubble = React.memo(MessengerBubbleImpl);
export default MessengerBubble;
