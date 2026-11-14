import React, { useEffect, useRef, useState } from 'react';
import { Check, FileText, Forward, Pause, Play } from 'lucide-react';
import { AVT } from '../../platform/mockData';
import { formatVoiceClock } from '../messengerConstants';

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

function VoiceMessageContent({ msg }) {
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const audioRef = useRef(null);
  const timerRef = useRef(null);

  const totalSec = msg.voiceSeconds || 4;
  const displayDur = msg.voiceDur || formatVoiceClock(totalSec);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const togglePlay = (e) => {
    e.stopPropagation();
    if (playing) {
      setPlaying(false);
      if (timerRef.current) clearInterval(timerRef.current);
      if (audioRef.current) audioRef.current.pause();
      return;
    }

    if (msg.voiceSrc) {
      try {
        if (!audioRef.current) {
          const audio = new Audio(msg.voiceSrc);
          audio.onended = () => {
            setPlaying(false);
            setElapsed(0);
          };
          audioRef.current = audio;
        }
        audioRef.current.play().catch(() => {});
      } catch {
        // Fallback below handles progress indicator
      }
    }

    setPlaying(true);
    setElapsed(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setElapsed((prev) => {
        if (prev + 1 >= totalSec) {
          clearInterval(timerRef.current);
          setPlaying(false);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
  };

  return (
    <div className="my-1 flex min-w-[210px] items-center gap-2.5">
      <button
        type="button"
        onClick={togglePlay}
        className="tg-voice-preview-play-btn"
        aria-label={playing ? "To'xtatish" : 'Tinglash'}
      >
        {playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
      </button>
      <div className="flex flex-1 flex-col gap-1">
        <div className="flex h-5 items-center gap-[2px]">
          {[8, 14, 18, 11, 16, 20, 13, 17, 10, 15, 19, 12, 9, 14].map((h, i) => {
            const pct = totalSec > 0 ? elapsed / totalSec : 0;
            const filled = playing && i / 14 <= pct;
            return (
              <span
                key={i}
                style={{ height: `${h}px` }}
                className={`w-[3px] rounded-full transition-colors ${
                  filled ? 'bg-white' : 'bg-white/45'
                }`}
              />
            );
          })}
        </div>
        <span className="text-[11px] font-semibold opacity-80">
          {playing ? formatVoiceClock(elapsed) : displayDur} • Ovozli xabar
        </span>
      </div>
    </div>
  );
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
}) {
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

  const isMine = Boolean(msg.mine);
  const avatarSrc = msg.avatar || AVT[0];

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
        className={`chat-msg-row ${isMine ? 'mine' : ''} ${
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
          <img
            src={avatarSrc}
            alt={msg.sender || 'Avatar'}
            className="chat-msg-avatar"
          />
        )}

        <div className={`chat-bubble-card ${isMine ? 'mine' : ''}`}>
          {!isMine && isGroupChat && msg.sender && (
            <div className="bubble-sender-name mb-0.5 flex items-center gap-1.5 text-[12px] font-bold">
              <span>{msg.sender}</span>
              {msg.role && (
                <span className="text-[10px] font-semibold opacity-70">
                  {msg.role}
                </span>
              )}
            </div>
          )}

          {msg.forwardedFrom && (
            <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-[#A5B4FC]">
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
              <span className="w-[3px] shrink-0 rounded-full bg-[#8774E1]" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-bold text-[#A5B4FC]">
                  {msg.replyTo.sender}
                </span>
                <span className="block truncate text-[11.5px] opacity-80">
                  {msg.replyTo.text}
                </span>
              </span>
            </button>
          )}

          {msg.isPhoto && msg.photoUrl && (
            <div className="mb-1.5 overflow-hidden rounded-lg">
              <img
                src={msg.photoUrl}
                alt={msg.photoTitle || 'Foto'}
                className="chat-photo-msg"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenImage(msg.photoTitle || 'Rasm', msg.photoUrl);
                }}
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
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#8774E1] text-white">
                <FileText size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-bold">
                  {msg.docName || 'Hujjat'}
                </span>
                <span className="block text-[10.5px] opacity-70">
                  {msg.docSize || 'Fayl'}
                </span>
              </span>
            </a>
          )}

          {msg.isVoice && <VoiceMessageContent msg={msg} />}

          {msg.text && (
            <span className="chat-msg-text">{renderFormattedText(msg.text)}</span>
          )}

          <span className="bubble-meta-float">
            {msg.edited && <span>tahrirlandi •</span>}
            <span>{msg.time || '14:00'}</span>
            {isMine && <span className="font-bold">✓✓</span>}
          </span>

          <div className="clear-both" />

          {msg.reaction?.emoji && (
            <div className="chat-msg-reactions-wrap">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleReaction(idx, msg.reaction.emoji);
                }}
                className={`chat-msg-reaction-pill ${
                  msg.reaction.isMine ? 'mine' : ''
                }`}
              >
                <span className="react-emoji">{msg.reaction.emoji}</span>
                {msg.reaction.avatar && (
                  <img
                    src={msg.reaction.avatar}
                    alt={msg.reaction.user || 'User'}
                    className="react-avatar"
                  />
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

