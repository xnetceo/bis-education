import React, { useEffect, useState } from 'react';
import {
  X,
  Download,
  MonitorPlay,
  Heart,
  Trash2,
  Clock,
  CheckCircle2,
  XCircle,
  Sparkles,
  Loader2,
  Tv,
  Wifi,
  BookOpen,
  PlayCircle,
} from 'lucide-react';
import { getYouTubeEmbedUrl } from './libraryUtils';
import { gradeTestWithNemotron, getMaterialAccessUrl } from '../../services/nvidiaAiService';

const PAIRED_TV_KEY = 'bis_paired_tv';

export function getPairedTv() {
  try {
    const raw = localStorage.getItem(PAIRED_TV_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function TvPairingModal({ open, defaultRoom = '1-xona', onClose, onPaired }) {
  const [tvCode, setTvCode] = useState('');
  const [selectedRoomTv, setSelectedRoomTv] = useState(`${defaultRoom} Smart TV`);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleConnect = (e) => {
    e.preventDefault();
    const cleanCode = tvCode.trim();
    if (cleanCode && cleanCode.length < 4) {
      setError("TV ekranidagi kamida 4 xonali ulanish kodini kiriting");
      return;
    }
    const payload = {
      name: selectedRoomTv,
      code: cleanCode || 'ROOM-TV',
      connectedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(PAIRED_TV_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
    setError('');
    onPaired(payload);
  };

  return (
    <div
      className="overlay-backdrop open"
      style={{ zIndex: 1480 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card"
        style={{ maxWidth: 440, width: '94%', padding: 22 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                background: 'rgba(79,70,229,0.14)',
                color: '#4F46E5',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Tv size={20} />
            </span>
            <div>
              <h3 style={{ fontSize: 16.5, fontWeight: 800, color: 'var(--text-main)' }}>
                TV ekranga ulash
              </h3>
              <div className="page-subtitle">Sinf xonasidagi Smart TV ni tanlang</div>
            </div>
          </div>
          <button type="button" className="icon-action-btn" onClick={onClose} aria-label="Yopish">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleConnect} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              Mavjud xona televizorlari
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[
                `${defaultRoom} Smart TV`,
                '2-xona Smart TV',
                '3-xona Interaktiv Doska TV',
              ].map((tvName) => {
                const active = selectedRoomTv === tvName;
                return (
                  <button
                    key={tvName}
                    type="button"
                    onClick={() => setSelectedRoomTv(tvName)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: active ? '1.5px solid #4F46E5' : '1px solid var(--border)',
                      background: active ? 'rgba(79,70,229,0.1)' : 'var(--bg-subtle)',
                      color: 'var(--text-main)',
                      fontWeight: 700,
                      fontSize: 13.5,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Wifi size={15} style={{ color: active ? '#4F46E5' : '#10B981' }} />
                      {tvName}
                    </span>
                    <span style={{ fontSize: 11.5, color: active ? '#4F46E5' : 'var(--text-muted)' }}>
                      {active ? 'Tanlandi' : 'Tayyor'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              TV ekran kodi (ixtiyoriy, masalan: 482910)
            </label>
            <input
              type="text"
              value={tvCode}
              onChange={(e) => {
                setError('');
                setTvCode(e.target.value);
              }}
              placeholder="6 xonali kod..."
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                fontSize: 14,
                letterSpacing: '0.12em',
                fontWeight: 700,
              }}
            />
          </div>

          {error && (
            <div style={{ color: '#DC2626', fontSize: 12.5, fontWeight: 700 }}>{error}</div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Bekor qilish
            </button>
            <button type="submit" id="btnConfirmPairTv" className="btn btn-indigo">
              <MonitorPlay size={15} />
              <span>Ulash va TV ga chiqarish</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function LibraryMaterialViewer({
  item,
  currentTeacher,
  onClose,
  onLike,
  onDelete,
  onCastToTv,
}) {
  const [answers, setAnswers] = useState({});
  const [checked, setChecked] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [aiFeedback, setAiFeedback] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [signedReadUrl, setSignedReadUrl] = useState('');
  const [downloading, setDownloading] = useState(false);

  const isTest = item?.kind === 'test';
  const isPdfMock = isTest && item?.testMode === 'pdf_mock';
  const quizQuestions = Array.isArray(item?.quizQuestions) ? item.quizQuestions : [];
  const totalQ = isPdfMock
    ? Math.max(1, Number(item?.totalQuestions) || Object.keys(item?.answerKey || {}).length || 20)
    : quizQuestions.length;

  useEffect(() => {
    setAnswers({});
    setChecked(false);
    setAiFeedback('');
    setAiLoading(false);
    setSignedReadUrl('');
    if (item?.kind === 'test') {
      setSecondsLeft(Math.max(60, (Number(item?.timeLimitMin) || 45) * 60));
    } else {
      setSecondsLeft(0);
    }
    let cancelled = false;
    if (item?.id && item?.fileUrl && String(item.fileUrl).includes('/storage/v1/object/')) {
      getMaterialAccessUrl(item.id, 'read').then((url) => {
        if (!cancelled && url) setSignedReadUrl(url);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [item?.id, item?.kind, item?.timeLimitMin, item?.fileUrl]);

  useEffect(() => {
    if (!item || item.kind !== 'test' || checked || secondsLeft <= 0) return;
    const t = setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [item, checked, secondsLeft]);

  if (!item) return null;

  const effectiveFileUrl = signedReadUrl || item.fileUrl || '';
  const callerRole = String(currentTeacher?.dbRole || currentTeacher?.role || '').toLowerCase();
  const isAdmin = ['admin', 'director', 'super_admin', 'owner'].includes(callerRole);
  const canDeleteMaterial =
    typeof item.canDelete === 'boolean'
      ? item.canDelete
      : isAdmin ||
        Boolean(item.isOwner) ||
        (Boolean(item.authorUserId) && Boolean(currentTeacher?.uuid) && item.authorUserId === currentTeacher.uuid) ||
        (!item.authorUserId && Boolean(currentTeacher?.name) && item.author === currentTeacher.name);

  const handleSignedDownload = async () => {
    if (!item?.fileUrl || downloading) return;
    setDownloading(true);
    try {
      const url = (await getMaterialAccessUrl(item.id, 'download')) || effectiveFileUrl;
      const a = document.createElement('a');
      a.href = url;
      a.download = item.fileName || item.title || 'material';
      a.rel = 'noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setDownloading(false);
    }
  };

  const ytEmbed = getYouTubeEmbedUrl(item.videoUrl || effectiveFileUrl);
  const isPdfFile = /\.pdf($|\?)/i.test(String(item.fileUrl || item.fileName || ''));
  const isImageFile = /\.(png|jpe?g|webp|gif)($|\?)/i.test(String(item.fileUrl || item.fileName || ''));

  const computeScore = () => {
    if (totalQ === 0) return { correct: 0, pct: 0, wrongs: [] };
    let correct = 0;
    const wrongs = [];
    if (isPdfMock) {
      const key = item.answerKey || {};
      for (let i = 0; i < totalQ; i++) {
        const expected = String(key[i] || 'A').toUpperCase();
        const chosen = String(answers[i] || '').toUpperCase();
        if (chosen === expected) correct++;
        else wrongs.push({ index: i, question: `Savol #${i + 1}`, chosen: chosen || '—', correct: expected });
      }
    } else {
      quizQuestions.forEach((q, idx) => {
        const chosenIdx = answers[idx];
        const expectedIdx = Number(q.correctIndex) || 0;
        if (chosenIdx === expectedIdx) correct++;
        else {
          wrongs.push({
            index: idx,
            question: q.question,
            chosen: chosenIdx !== undefined ? q.options?.[chosenIdx] || '—' : 'Belgilanmagan',
            correct: q.options?.[expectedIdx] || String.fromCharCode(65 + expectedIdx),
          });
        }
      });
    }
    return {
      correct,
      pct: Math.round((correct / totalQ) * 100),
      wrongs,
    };
  };

  const scoreInfo = checked ? computeScore() : null;
  const passScore = Number(item.passScorePct) || 70;

  const handleRequestAiAnalysis = async () => {
    if (!scoreInfo || aiLoading) return;
    setAiLoading(true);
    try {
      const res = await gradeTestWithNemotron({
        testTitle: item.title,
        subject: item.subject || 'Ingliz tili',
        level: item.level,
        scorePct: scoreInfo.pct,
        passScorePct: passScore,
        wrongQuestions: scoreInfo.wrongs,
      });
      setAiFeedback(res.feedback || "Tahlil tayyor.");
    } catch {
      setAiFeedback("Tahlil olishda xatolik bo'ldi. Qaytadan urining.");
    } finally {
      setAiLoading(false);
    }
  };

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div
      className="overlay-backdrop open"
      style={{ zIndex: 1420 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card"
        style={{
          maxWidth: isPdfMock ? 1040 : 860,
          width: '96%',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '14px 18px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
              <span className="fin-capsule fin-paid">{item.levelBadge || item.level}</span>
              {item.subject && <span className="fin-capsule fin-shield">{item.subject}</span>}
              {isTest && (
                <span className="fin-capsule fin-shield" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  <Clock size={12} style={{ marginRight: 4 }} />
                  {formatTimer(secondsLeft)}
                </span>
              )}
            </div>
            <h3 style={{ fontSize: 17.5, fontWeight: 800, color: 'var(--text-main)' }}>
              {item.title}
            </h3>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onLike(item.id)}
              aria-label="Layk bosish"
              style={{
                color: item.likedByMe ? '#EF4444' : undefined,
                borderColor: item.likedByMe ? 'rgba(239,68,68,0.4)' : undefined,
              }}
            >
              <Heart size={15} fill={item.likedByMe ? '#EF4444' : 'none'} />
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{item.likes || 0}</span>
            </button>

            <button
              type="button"
              className="btn btn-indigo btn-sm"
              onClick={() => onCastToTv(item)}
            >
              <MonitorPlay size={15} />
              <span>TV ga chiqarish</span>
            </button>

            {item.fileUrl && (
              <button
                type="button"
                onClick={handleSignedDownload}
                disabled={downloading}
                className="btn btn-outline btn-sm"
                title="Yuklab olish"
                aria-label="Yuklab olish"
              >
                {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              </button>
            )}

            {canDeleteMaterial && (
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => onDelete(item.id)}
                title="O'chirish"
                aria-label="Materialni o'chirish"
              >
                <Trash2 size={16} />
              </button>
            )}

            <button type="button" className="icon-action-btn" onClick={onClose} aria-label="Yopish">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* VIDEO PLAYER */}
          {item.kind === 'video' && (
            <div style={{ borderRadius: 14, overflow: 'hidden', background: '#000' }}>
              {ytEmbed ? (
                <iframe
                  src={ytEmbed}
                  title={item.title}
                  style={{ width: '100%', height: 420, border: 'none', display: 'block' }}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : item.videoUrl || item.fileUrl ? (
                <video
                  src={item.videoUrl || item.fileUrl}
                  controls
                  style={{ width: '100%', maxHeight: 440, display: 'block' }}
                />
              ) : (
                <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8' }}>
                  <PlayCircle size={36} style={{ margin: '0 auto 10px' }} />
                  Video manzili topilmadi
                </div>
              )}
            </div>
          )}

          {/* BOOK IN-APP READER */}
          {item.kind === 'book' && (
            <>
              {isPdfFile && effectiveFileUrl ? (
                <iframe
                  src={effectiveFileUrl}
                  title={item.title}
                  style={{
                    width: '100%',
                    height: 520,
                    border: '1px solid var(--border)',
                    borderRadius: 14,
                    background: '#FFFFFF',
                  }}
                />
              ) : isImageFile && effectiveFileUrl ? (
                <img
                  src={effectiveFileUrl}
                  alt={item.title}
                  style={{ maxHeight: 520, width: '100%', objectFit: 'contain', borderRadius: 14 }}
                />
              ) : (
                <div
                  style={{
                    padding: 24,
                    borderRadius: 14,
                    border: '1px solid var(--border)',
                    background: 'var(--bg-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <BookOpen size={22} style={{ color: '#4F46E5' }} />
                    <strong style={{ fontSize: 15 }}>{item.fileName || item.title}</strong>
                  </div>
                  <p style={{ fontSize: 14, lineHeight: 1.65, color: 'var(--text-secondary)', margin: 0 }}>
                    {item.desc}
                  </p>
                  {item.fileUrl && (
                    <a
                      href={item.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-indigo btn-sm"
                      style={{ alignSelf: 'flex-start', textDecoration: 'none' }}
                    >
                      <Download size={14} />
                      <span>Faylni ochish / yuklab olish</span>
                    </a>
                  )}
                </div>
              )}
            </>
          )}

          {/* ELECTRONIC TEST (PDF MOCK BUBBLE SHEET OR INTERACTIVE QUIZ) */}
          {isTest && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isPdfMock ? 'minmax(0, 1.4fr) minmax(280px, 1fr)' : '1fr',
                gap: 16,
              }}
            >
              {isPdfMock && item.fileUrl && (
                <div style={{ minHeight: 460 }}>
                  {isPdfFile ? (
                    <iframe
                      src={item.fileUrl}
                      title={item.title}
                      style={{
                        width: '100%',
                        height: 520,
                        border: '1px solid var(--border)',
                        borderRadius: 12,
                        background: '#FFFFFF',
                      }}
                    />
                  ) : (
                    <img
                      src={item.fileUrl}
                      alt={item.title}
                      style={{ width: '100%', maxHeight: 520, objectFit: 'contain', borderRadius: 12 }}
                    />
                  )}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {isPdfMock ? (
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      border: '1px solid var(--border)',
                      background: 'var(--bg-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      maxHeight: 460,
                      overflowY: 'auto',
                    }}
                  >
                    <strong style={{ fontSize: 13.5 }}>Javoblar varaqasi (Bubble Sheet)</strong>
                    {Array.from({ length: totalQ }).map((_, idx) => {
                      const expected = String(item.answerKey?.[idx] || 'A').toUpperCase();
                      return (
                        <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontSize: 12.5, fontWeight: 800, width: 28 }}>{idx + 1}.</span>
                          <div style={{ display: 'flex', gap: 6, flex: 1 }}>
                            {(['A', 'B', 'C', 'D']).map((letter) => {
                              const picked = answers[idx] === letter;
                              let bg = picked ? '#4F46E5' : 'var(--bg-card)';
                              let color = picked ? '#FFFFFF' : 'var(--text-main)';
                              if (checked) {
                                if (letter === expected) {
                                  bg = '#10B981';
                                  color = '#FFFFFF';
                                } else if (picked && letter !== expected) {
                                  bg = '#EF4444';
                                  color = '#FFFFFF';
                                }
                              }
                              return (
                                <button
                                  key={letter}
                                  type="button"
                                  disabled={checked}
                                  onClick={() => setAnswers((p) => ({ ...p, [idx]: letter }))}
                                  style={{
                                    flex: 1,
                                    height: 30,
                                    borderRadius: 8,
                                    border: '1px solid var(--border)',
                                    background: bg,
                                    color,
                                    fontWeight: 800,
                                    fontSize: 12,
                                    cursor: checked ? 'default' : 'pointer',
                                  }}
                                >
                                  {letter}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : quizQuestions.length > 0 ? (
                  quizQuestions.map((q, qIdx) => (
                    <div
                      key={qIdx}
                      style={{
                        padding: 14,
                        borderRadius: 12,
                        border: '1px solid var(--border)',
                        background: 'var(--bg-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-main)' }}>
                        {qIdx + 1}. {q.question}
                      </div>
                      {q.formula && (
                        <div
                          style={{
                            padding: '6px 10px',
                            borderRadius: 8,
                            background: 'rgba(79,70,229,0.1)',
                            color: '#4F46E5',
                            fontFamily: 'monospace',
                            fontSize: 13,
                            fontWeight: 700,
                            alignSelf: 'flex-start',
                          }}
                        >
                          {q.formula}
                        </div>
                      )}
                      {q.imageUrl && (
                        <img
                          src={q.imageUrl}
                          alt={`Savol ${qIdx + 1}`}
                          style={{ maxHeight: 180, borderRadius: 10, objectFit: 'contain', alignSelf: 'flex-start' }}
                        />
                      )}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
                        {(q.options || []).map((opt, oIdx) => {
                          const picked = answers[qIdx] === oIdx;
                          const isCorrect = Number(q.correctIndex) === oIdx;
                          let borderColor = picked ? '#4F46E5' : 'var(--border)';
                          let bg = picked ? 'rgba(79,70,229,0.12)' : 'var(--bg-card)';
                          if (checked) {
                            if (isCorrect) {
                              borderColor = '#10B981';
                              bg = 'rgba(16,185,129,0.15)';
                            } else if (picked && !isCorrect) {
                              borderColor = '#EF4444';
                              bg = 'rgba(239,68,68,0.14)';
                            }
                          }
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={checked}
                              onClick={() => setAnswers((p) => ({ ...p, [qIdx]: oIdx }))}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                padding: '9px 12px',
                                borderRadius: 10,
                                border: `1.5px solid ${borderColor}`,
                                background: bg,
                                color: 'var(--text-main)',
                                textAlign: 'left',
                                fontSize: 13,
                                fontWeight: 700,
                                cursor: checked ? 'default' : 'pointer',
                              }}
                            >
                              <span>
                                {String.fromCharCode(65 + oIdx)}) {opt}
                              </span>
                              {checked && isCorrect && <CheckCircle2 size={15} color="#10B981" />}
                              {checked && picked && !isCorrect && <XCircle size={15} color="#EF4444" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="page-subtitle">Ushbu testda savollar mavjud emas.</div>
                )}

                {totalQ > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                    {!checked ? (
                      <button
                        type="button"
                        className="btn btn-indigo"
                        onClick={() => setChecked(true)}
                      >
                        <CheckCircle2 size={16} />
                        <span>Javoblarni tekshirish</span>
                      </button>
                    ) : (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <span
                            className={`fin-capsule ${scoreInfo.pct >= passScore ? 'fin-paid' : 'fin-unpaid'}`}
                            style={{ fontSize: 13.5 }}
                          >
                            Natija: {scoreInfo.correct} / {totalQ} ({scoreInfo.pct}%)
                          </span>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => {
                              setAnswers({});
                              setChecked(false);
                              setAiFeedback('');
                            }}
                          >
                            Qayta ishlash
                          </button>
                          <button
                            type="button"
                            className="btn btn-indigo btn-sm"
                            disabled={aiLoading}
                            onClick={handleRequestAiAnalysis}
                          >
                            {aiLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                            <span>AI tahlil (Xatolarni ko&apos;rish)</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {aiFeedback && (
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      border: '1px solid rgba(99,102,241,0.35)',
                      background: 'rgba(99,102,241,0.08)',
                      fontSize: 13.5,
                      lineHeight: 1.6,
                      whiteSpace: 'pre-line',
                      color: 'var(--text-main)',
                    }}
                  >
                    {aiFeedback}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Description Footer */}
          {item.desc && item.kind !== 'book' && (
            <p className="page-subtitle" style={{ margin: 0, lineHeight: 1.55 }}>
              {item.desc}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
