import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Gauge,
  NotebookPen,
  Pause,
  Play,
  Subtitles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

const INK_MAP = {
  black: { stroke: '#0F172A', soft: 'rgba(15, 23, 42, 0.06)', label: 'Qora' },
  blue: { stroke: '#1D4ED8', soft: 'rgba(37, 99, 235, 0.08)', label: "Ko'k" },
  red: { stroke: '#DC2626', soft: 'rgba(220, 38, 38, 0.08)', label: 'Qizil' },
  green: { stroke: '#047857', soft: 'rgba(4, 120, 87, 0.09)', label: 'Yashil' },
  yellow: { stroke: '#B45309', soft: 'rgba(253, 224, 71, 0.36)', label: 'Sariq' },
};

const SPEED_CYCLE = [1, 1.25, 0.8];
const BOARD_W = 1040;
const BOARD_H = 560;

function resolveInk(color) {
  return INK_MAP[color] || INK_MAP.black;
}

function stepDurationMs(step) {
  if (!step) return 900;
  if (step.type === 'draw_timeline') return 1450;
  if (step.type === 'draw_box') return 1150;
  const len = (step.text?.length || 0) + (step.subtext?.length || 0);
  return Math.max(720, Math.min(1900, len * 34 + 380));
}

function wrapTextLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const testLine = `${current} ${words[i]}`;
    if (ctx.measureText(testLine).width <= maxWidth) {
      current = testLine;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawWavyLine(ctx, x1, y, width, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  const amp = 3.2;
  const waveLen = 14;
  ctx.moveTo(x1, y);
  for (let dx = 0; dx <= width; dx += 4) {
    const wy = y + Math.sin((dx / waveLen) * Math.PI * 2) * amp;
    ctx.lineTo(x1 + dx, wy);
  }
  ctx.stroke();
  ctx.restore();
}

function computeStepLayouts(steps) {
  const layouts = [];
  let y = 52;
  const padX = 56;
  const usableW = BOARD_W - padX * 2;

  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    let height = 56;
    if (s.type === 'write_heading') height = 56;
    else if (s.type === 'draw_box') height = s.subtext ? 90 : 68;
    else if (s.type === 'draw_timeline') height = 132;
    else if (s.type === 'cross_out') height = s.subtext ? 84 : 56;
    else if (s.type === 'draw_arrow') height = s.subtext ? 72 : 52;
    else if (s.type === 'underline' && Array.isArray(s.annotations) && s.annotations.length > 0) height = 84;
    else if (s.type === 'highlight') height = 58;
    else height = s.subtext ? 68 : 48;

    layouts.push({ step: s, x: padX, y, w: usableW, h: height });
    y += height + 14;
  }

  return {
    layouts,
    totalHeight: Math.max(BOARD_H, y + 36),
  };
}

function renderGridBoardFrame(ctx, layouts, activeIdx, activeProgress, totalHeight) {
  // Pure classroom grid whiteboard (#FFFFFF) — ALWAYS bright white in both Light & Dark themes
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, BOARD_W, totalHeight);

  // Crisp 24px engineering grid paper
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = 24; gx < BOARD_W; gx += 24) {
    ctx.moveTo(gx + 0.5, 0);
    ctx.lineTo(gx + 0.5, totalHeight);
  }
  for (let gy = 24; gy < totalHeight; gy += 24) {
    ctx.moveTo(0, gy + 0.5);
    ctx.lineTo(BOARD_W, gy + 0.5);
  }
  ctx.stroke();

  let tip = { x: 80, y: 80, color: 'blue', active: false };

  for (let i = 0; i < layouts.length; i += 1) {
    if (i > activeIdx) break;
    const { step, x, y, w } = layouts[i];
    const p = i < activeIdx ? 1 : Math.max(0, Math.min(1, activeProgress));
    const ink = resolveInk(step.color);
    const fullText = String(step.text || '');
    const visibleChars = Math.max(0, Math.floor(fullText.length * Math.min(1, p / 0.82)));
    const shownText = fullText.slice(0, visibleChars);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (step.type === 'write_heading') {
      ctx.font = '800 26px "Plus Jakarta Sans", Inter, sans-serif';
      ctx.fillStyle = ink.stroke;
      ctx.fillText(shownText, x, y + 28);
      const measuredW = ctx.measureText(shownText).width;
      const lineP = Math.max(0, (p - 0.72) / 0.28);
      const fullW = Math.min(w, ctx.measureText(fullText).width + 20);
      if (lineP > 0) {
        ctx.strokeStyle = ink.stroke;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(x, y + 40);
        ctx.lineTo(x + fullW * lineP, y + 40);
        ctx.stroke();
      }
      if (i === activeIdx && p < 1) {
        tip = {
          x: lineP > 0 ? x + fullW * lineP : x + measuredW,
          y: lineP > 0 ? y + 40 : y + 24,
          color: step.color,
          active: true,
        };
      }
    } else if (step.type === 'draw_box') {
      const boxH = step.subtext ? 82 : 60;
      const borderP = Math.min(1, p / 0.35);
      const textP = Math.max(0, (p - 0.25) / 0.75);
      const textShown = fullText.slice(0, Math.floor(fullText.length * textP));

      ctx.fillStyle = ink.soft;
      ctx.fillRect(x, y, w * borderP, boxH);

      const perim = (w + boxH) * 2;
      const drawn = perim * borderP;
      ctx.strokeStyle = ink.stroke;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      if (drawn <= w) {
        ctx.lineTo(x + drawn, y);
      } else if (drawn <= w + boxH) {
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w, y + (drawn - w));
      } else if (drawn <= w * 2 + boxH) {
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w, y + boxH);
        ctx.lineTo(x + w - (drawn - w - boxH), y + boxH);
      } else {
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w, y + boxH);
        ctx.lineTo(x, y + boxH);
        ctx.lineTo(x, y + boxH - (drawn - w * 2 - boxH));
      }
      ctx.stroke();

      ctx.font = '700 21px "Plus Jakarta Sans", Inter, sans-serif';
      ctx.fillStyle = '#0F172A';
      ctx.fillText(textShown, x + 20, y + 36);

      if (step.subtext && textP > 0.55) {
        const subP = (textP - 0.55) / 0.45;
        const subShown = step.subtext.slice(0, Math.floor(step.subtext.length * subP));
        ctx.font = '600 15px Inter, sans-serif';
        ctx.fillStyle = '#334155';
        ctx.fillText(subShown, x + 20, y + 64);
      }

      if (i === activeIdx && p < 1) {
        const tw = ctx.measureText(textShown).width;
        tip = {
          x: borderP < 1 ? x + Math.min(w, drawn) : x + 20 + tw,
          y: borderP < 1 ? y : y + 34,
          color: step.color,
          active: true,
        };
      }
    } else if (step.type === 'underline') {
      ctx.font = '600 21px "Plus Jakarta Sans", Inter, sans-serif';
      ctx.fillStyle = '#0F172A';
      ctx.fillText(shownText, x, y + 26);

      const fullW = ctx.measureText(fullText).width;
      const lineP = Math.max(0, (p - 0.62) / 0.38);
      if (lineP > 0) {
        ctx.strokeStyle = ink.stroke;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, y + 36);
        ctx.lineTo(x + Math.min(w, fullW) * lineP, y + 36);
        ctx.stroke();
      }

      if (Array.isArray(step.annotations) && step.annotations.length > 0 && p > 0.72) {
        const lowerFull = fullText.toLowerCase();
        let searchOffset = 0;
        for (const ann of step.annotations) {
          const word = String(ann.word || '').trim();
          const tag = String(ann.tag || '').trim();
          if (!word || !tag) continue;
          const matchIdx = lowerFull.indexOf(word.toLowerCase(), searchOffset);
          if (matchIdx === -1) continue;
          searchOffset = matchIdx + word.length;
          ctx.font = '600 21px "Plus Jakarta Sans", Inter, sans-serif';
          const prefixW = ctx.measureText(fullText.slice(0, matchIdx)).width;
          const wordW = ctx.measureText(fullText.slice(matchIdx, matchIdx + word.length)).width;
          const cx = x + prefixW + wordW / 2;

          ctx.strokeStyle = ink.stroke;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(cx, y + 38);
          ctx.lineTo(cx, y + 48);
          ctx.stroke();

          ctx.font = '700 12px "Plus Jakarta Sans", Inter, sans-serif';
          const tagW = ctx.measureText(tag).width + 14;
          ctx.fillStyle = ink.soft;
          ctx.fillRect(cx - tagW / 2, y + 50, tagW, 22);
          ctx.strokeStyle = ink.stroke;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(cx - tagW / 2, y + 50, tagW, 22);
          ctx.fillStyle = ink.stroke;
          ctx.textAlign = 'center';
          ctx.fillText(tag, cx, y + 65);
          ctx.textAlign = 'left';
        }
      }

      if (i === activeIdx && p < 1) {
        const mw = ctx.measureText(shownText).width;
        tip = {
          x: lineP > 0 ? x + Math.min(w, fullW) * lineP : x + mw,
          y: lineP > 0 ? y + 36 : y + 24,
          color: step.color,
          active: true,
        };
      }
    } else if (step.type === 'cross_out') {
      // Corrected phrase ABOVE in emerald green, mistaken phrase BELOW with animated red strike-through!
      if (step.subtext && p > 0.52) {
        const subP = Math.min(1, (p - 0.52) / 0.44);
        const subShown = step.subtext.slice(0, Math.floor(step.subtext.length * subP));
        ctx.font = '800 21px "Plus Jakarta Sans", Inter, sans-serif';
        ctx.fillStyle = '#047857';
        ctx.fillText(`✓  ${subShown}`, x, y + 24);
      }

      ctx.font = '600 20px "Plus Jakarta Sans", Inter, sans-serif';
      ctx.fillStyle = '#991B1B';
      const wrongY = step.subtext ? y + 58 : y + 28;
      const label = `✗  ${shownText}`;
      ctx.fillText(label, x, wrongY);

      const fullLabelW = ctx.measureText(`✗  ${fullText}`).width;
      const strikeP = Math.max(0, Math.min(1, (p - 0.36) / 0.28));
      if (strikeP > 0) {
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x + 24, wrongY - 6);
        ctx.lineTo(x + 24 + (fullLabelW - 24) * strikeP, wrongY - 6);
        ctx.stroke();
      }

      if (i === activeIdx && p < 1) {
        const mw = ctx.measureText(label).width;
        tip = {
          x: p > 0.52 && step.subtext ? x + 28 + ctx.measureText(step.subtext).width * ((p - 0.52) / 0.48) : x + mw,
          y: p > 0.52 && step.subtext ? y + 22 : wrongY - 4,
          color: p > 0.52 ? 'green' : 'red',
          active: true,
        };
      }
    } else if (step.type === 'draw_arrow') {
      ctx.font = '600 19px "Plus Jakarta Sans", Inter, sans-serif';
      ctx.fillStyle = '#0F172A';
      ctx.fillText(shownText, x, y + 26);
      const leftW = Math.min(w * 0.46, ctx.measureText(fullText).width + 14);

      const arrowP = Math.max(0, Math.min(1, (p - 0.4) / 0.25));
      if (arrowP > 0) {
        const ax1 = x + leftW;
        const ax2 = ax1 + 64 * arrowP;
        ctx.strokeStyle = ink.stroke;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(ax1, y + 20);
        ctx.lineTo(ax2, y + 20);
        if (arrowP > 0.85) {
          ctx.lineTo(ax2 - 10, y + 13);
          ctx.moveTo(ax2, y + 20);
          ctx.lineTo(ax2 - 10, y + 27);
        }
        ctx.stroke();

        if (step.subtext && p > 0.65) {
          const subP = (p - 0.65) / 0.35;
          const subShown = step.subtext.slice(0, Math.floor(step.subtext.length * subP));
          ctx.font = '700 19px "Plus Jakarta Sans", Inter, sans-serif';
          ctx.fillStyle = ink.stroke;
          ctx.fillText(subShown, ax1 + 78, y + 26);
        }
      }

      if (i === activeIdx && p < 1) {
        const mw = ctx.measureText(shownText).width;
        tip = { x: x + mw + 16, y: y + 22, color: step.color, active: true };
      }
    } else if (step.type === 'highlight') {
      ctx.font = '700 18px "Plus Jakarta Sans", Inter, sans-serif';
      const fullW = Math.min(w, ctx.measureText(fullText).width + 32);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.34)';
      ctx.fillRect(x, y + 4, fullW * Math.min(1, p * 1.25), 38);
      ctx.fillStyle = '#0F172A';
      ctx.fillText(shownText, x + 14, y + 29);

      if (p > 0.55) {
        const waveP = Math.min(1, (p - 0.55) / 0.45);
        drawWavyLine(ctx, x + 10, y + 46, (fullW - 20) * waveP, '#D97706');
      }

      if (i === activeIdx && p < 1) {
        const mw = ctx.measureText(shownText).width;
        tip = { x: x + 14 + mw, y: y + 28, color: 'yellow', active: true };
      }
    } else if (step.type === 'draw_timeline') {
      const nodes = Array.isArray(step.timelineNodes) ? step.timelineNodes.slice(0, 4) : [];
      ctx.font = '700 17px "Plus Jakarta Sans", Inter, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText(shownText, x, y + 18);

      const lineY = y + 58;
      const lineP = Math.min(1, p / 0.55);
      ctx.strokeStyle = ink.stroke;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(x + 20, lineY);
      ctx.lineTo(x + 20 + (w - 40) * lineP, lineY);
      ctx.stroke();

      if (nodes.length > 0 && p > 0.35) {
        const stepX = nodes.length === 1 ? 0 : (w - 140) / (nodes.length - 1);
        nodes.forEach((node, idx) => {
          const threshold = 0.35 + (idx / Math.max(1, nodes.length)) * 0.55;
          if (p < threshold) return;
          const nx = x + 70 + idx * stepX;

          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(nx, lineY, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = ink.stroke;
          ctx.lineWidth = 3;
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.font = '700 13px "Plus Jakarta Sans", Inter, sans-serif';
          ctx.fillStyle = ink.stroke;
          ctx.fillText(String(node.era || ''), nx, lineY - 16);

          ctx.font = '700 15px "Plus Jakarta Sans", Inter, sans-serif';
          ctx.fillStyle = '#0F172A';
          ctx.fillText(String(node.label || ''), nx, lineY + 28);

          if (node.detail) {
            ctx.font = '500 13px Inter, sans-serif';
            ctx.fillStyle = '#475569';
            ctx.fillText(String(node.detail), nx, lineY + 48);
          }
          ctx.textAlign = 'left';
        });
      }

      if (i === activeIdx && p < 1) {
        tip = { x: x + 20 + (w - 40) * lineP, y: lineY, color: step.color, active: true };
      }
    } else {
      ctx.font = step.emphasis
        ? '700 20px "Plus Jakarta Sans", Inter, sans-serif'
        : '600 19px "Plus Jakarta Sans", Inter, sans-serif';
      ctx.fillStyle = ink.stroke;
      const lines = wrapTextLines(ctx, shownText, w);
      lines.forEach((ln, li) => {
        ctx.fillText(ln, x, y + 24 + li * 26);
      });
      if (i === activeIdx && p < 1) {
        const lastLn = lines[lines.length - 1] || '';
        tip = {
          x: x + ctx.measureText(lastLn).width,
          y: y + 22 + Math.max(0, lines.length - 1) * 26,
          color: step.color,
          active: true,
        };
      }
    }

    ctx.restore();
  }

  return tip;
}

function renderHighlightedCaption(text, highlightWords = []) {
  const clean = String(text || '');
  if (!clean) return null;
  if (!Array.isArray(highlightWords) || highlightWords.length === 0) {
    return clean;
  }
  const escaped = highlightWords
    .filter(Boolean)
    .map((w) => String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return clean;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  return clean.split(regex).map((part, idx) => {
    const matched = highlightWords.some((w) => String(w).toLowerCase() === part.toLowerCase());
    if (!matched) return <React.Fragment key={idx}>{part}</React.Fragment>;
    return (
      <span
        key={idx}
        className="px-1.5 py-0.5 rounded-md bg-blue-500/15 text-blue-700 font-bold"
      >
        {part}
      </span>
    );
  });
}

export default function ClassroomBoardCanvas({
  steps = [],
  stages = [],
  notes = [],
  transcript = '',
  speechText = '',
  lessonId = 'init',
  boardTitle = '',
  onClearBoard,
  isDark = false,
}) {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);

  // Map each flattened step index to its owning stage index
  const { flatSteps, stepToStageIdx, stageStartStepIdx } = useMemo(() => {
    if (Array.isArray(stages) && stages.length > 0) {
      const f = [];
      const map = [];
      const starts = [];
      stages.forEach((st, sIdx) => {
        starts.push(f.length);
        const acts = Array.isArray(st.boardActions) ? st.boardActions : [];
        acts.forEach((act) => {
          f.push(act);
          map.push(sIdx);
        });
      });
      return { flatSteps: f, stepToStageIdx: map, stageStartStepIdx: starts };
    }
    return {
      flatSteps: steps,
      stepToStageIdx: steps.map(() => 0),
      stageStartStepIdx: [0],
    };
  }, [stages, steps]);

  const [isPlaying, setIsPlaying] = useState(true);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [sideTab, setSideTab] = useState(null); // null | 'notes' | 'transcript'
  const [replaySeed, setReplaySeed] = useState(0);
  const [markerTip, setMarkerTip] = useState({ x: 80, y: 80, color: 'blue', active: false });

  const speed = SPEED_CYCLE[speedIdx] || 1;
  const { layouts, totalHeight } = useMemo(() => computeStepLayouts(flatSteps), [flatSteps]);

  const animStateRef = useRef({
    stepIdx: 0,
    elapsedMs: 0,
    lastTs: 0,
    completed: false,
  });

  useEffect(() => {
    animStateRef.current = {
      stepIdx: 0,
      elapsedMs: 0,
      lastTs: 0,
      completed: flatSteps.length === 0,
    };
    setActiveStageIdx(0);
    setIsPlaying(flatSteps.length > 0);
  }, [lessonId, replaySeed, flatSteps.length]);

  const jumpToStage = (targetStageIdx) => {
    if (!stages.length) return;
    const clamped = Math.max(0, Math.min(stages.length - 1, targetStageIdx));
    const startStep = stageStartStepIdx[clamped] ?? 0;
    animStateRef.current = {
      stepIdx: startStep,
      elapsedMs: 0,
      lastTs: 0,
      completed: false,
    };
    setActiveStageIdx(clamped);
    setIsPlaying(true);
  };

  // Optional synced TTS narration for the active stage
  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return undefined;
    window.speechSynthesis.cancel();
    const spoken = stages[activeStageIdx]?.speechUz || speechText;
    if (voiceEnabled && spoken && flatSteps.length > 0) {
      try {
        const utter = new SpeechSynthesisUtterance(spoken);
        utter.lang = 'uz-UZ';
        utter.rate = speed;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore TTS restrictions
      }
    }
    return () => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    };
  }, [voiceEnabled, activeStageIdx, stages, speechText, lessonId, flatSteps.length, speed]);

  // Animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = BOARD_W * dpr;
    canvas.height = totalHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const drawCurrent = (now) => {
      const state = animStateRef.current;

      if (flatSteps.length === 0) {
        renderGridBoardFrame(ctx, [], -1, 0, totalHeight);
        setMarkerTip((prev) => (prev.active ? { ...prev, active: false } : prev));
        return;
      }

      if (isPlaying && !state.completed) {
        if (!state.lastTs) state.lastTs = now;
        const dt = Math.min(80, Math.max(0, now - state.lastTs)) * speed;
        state.lastTs = now;
        state.elapsedMs += dt;

        const currentStep = flatSteps[state.stepIdx];
        const dur = stepDurationMs(currentStep);
        if (state.elapsedMs >= dur) {
          state.elapsedMs = 0;
          state.stepIdx += 1;
          if (state.stepIdx >= flatSteps.length) {
            state.completed = true;
            state.stepIdx = flatSteps.length - 1;
            setIsPlaying(false);
          } else {
            const nextStage = stepToStageIdx[state.stepIdx] ?? 0;
            setActiveStageIdx((prev) => (prev !== nextStage ? nextStage : prev));
          }
        }
      } else {
        state.lastTs = 0;
      }

      const activeDur = stepDurationMs(flatSteps[state.stepIdx]);
      const progress = state.completed ? 1 : Math.min(1, state.elapsedMs / activeDur);
      const tip = renderGridBoardFrame(ctx, layouts, state.stepIdx, progress, totalHeight);
      setMarkerTip(tip);

      if (isPlaying && !state.completed) {
        rafRef.current = requestAnimationFrame(drawCurrent);
      }
    };

    rafRef.current = requestAnimationFrame(drawCurrent);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [flatSteps, layouts, totalHeight, isPlaying, speed, replaySeed, lessonId, stepToStageIdx]);

  const handleDownloadNote = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `Blue-Doska-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleTogglePlay = () => {
    if (flatSteps.length === 0) return;
    if (animStateRef.current.completed) {
      setReplaySeed((n) => n + 1);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const activeColor = markerTip.active ? markerTip.color : 'blue';
  const currentStage = stages[activeStageIdx] || null;
  const activeCaption = currentStage?.speechUz || speechText || '';

  return (
    <div
      data-testid="classroom-board-canvas"
      className={`h-full flex flex-col rounded-3xl overflow-hidden border ${
        isDark
          ? 'border-white/[0.12] bg-[#0F172A]'
          : 'border-slate-200 bg-white'
      }`}
    >
      {/* Top Bar: 5-Stage Stepper + Konspekt | Matn Toggle */}
      <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-slate-800 shrink-0">
        {stages.length > 0 ? (
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full"
            data-testid="whiteboard-stage-stepper"
          >
            {stages.map((st, idx) => {
              const isDone = idx < activeStageIdx || animStateRef.current.completed;
              const isActive = idx === activeStageIdx && !animStateRef.current.completed;
              return (
                <button
                  key={st.id || idx}
                  type="button"
                  onClick={() => jumpToStage(idx)}
                  className={`h-8 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors border ${
                    isActive
                      ? 'bg-[#2563EB] text-white border-[#1D4ED8]'
                      : isDone
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-current/15 inline-flex items-center justify-center text-[10px]">
                    {isDone ? <Check size={10} strokeWidth={3} /> : idx + 1}
                  </span>
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB] shrink-0" />
            <span className="text-xs font-bold tracking-tight truncate">
              {boardTitle || 'Blue Doska AI'}
            </span>
          </div>
        )}

        {/* Right Utility Segment: Konspekt | Matn + Clear */}
        <div className="flex items-center gap-1.5 shrink-0">
          {flatSteps.length > 0 && (
            <div className="inline-flex rounded-xl bg-slate-200/70 p-0.5">
              <button
                type="button"
                onClick={() => setSideTab((t) => (t === 'notes' ? null : 'notes'))}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
                  sideTab === 'notes' ? 'bg-white text-[#2563EB]' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <NotebookPen size={12} />
                <span>Konspekt</span>
              </button>
              <button
                type="button"
                onClick={() => setSideTab((t) => (t === 'transcript' ? null : 'transcript'))}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
                  sideTab === 'transcript' ? 'bg-white text-[#2563EB]' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText size={12} />
                <span>Matn</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClearBoard}
            className="h-8 w-8 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 text-slate-600 hover:text-rose-600 inline-flex items-center justify-center"
            aria-label="Doskani tozalash"
            title="Tozalash"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* PURE #FFFFFF GRID WHITEBOARD + Optional Konspekt/Matn Drawer */}
      <div className="relative flex-1 bg-white overflow-y-auto overflow-x-hidden flex">
        <div className="relative flex-1 min-w-0 bg-white student-whiteboard-grid">
          {flatSteps.length === 0 ? (
            <div
              data-testid="whiteboard-empty-surface"
              className="h-full min-h-[360px] flex flex-col items-center justify-center text-center p-8"
            >
              <div className="w-12 h-1.5 rounded-full bg-slate-200 mb-4" />
              <h3 className="text-base font-extrabold text-slate-900">
                Toza katakli sinf doskasi tayyor
              </h3>
              <p className="text-xs text-slate-600 max-w-sm mt-1.5 leading-relaxed">
                Chapdagi chatda qoida, formula yoki xato gap so&apos;rang (masalan: &ldquo;I spokes English&rdquo;
                yoki &ldquo;Past Simple&rdquo;) — AI ustoz 5 bosqichda chizib tushuntiradi.
              </p>
            </div>
          ) : (
            <div className="relative w-full" style={{ aspectRatio: `${BOARD_W} / ${totalHeight}` }}>
              <canvas
                ref={canvasRef}
                className="block w-full h-full bg-white"
                data-testid="whiteboard-drawing-canvas"
              />

              {/* Sleek Original Blue Architectural Stylus (ZERO cartoon pencil with eyes!) */}
              {markerTip.active && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute z-10 transition-transform duration-75"
                  style={{
                    left: `${(markerTip.x / BOARD_W) * 100}%`,
                    top: `${(markerTip.y / totalHeight) * 100}%`,
                    transform: 'translate(-4px, -46px)',
                  }}
                >
                  <svg width="56" height="56" viewBox="0 0 56 56" fill="none">
                    <g transform="rotate(-38 6 48)">
                      <path d="M4 47 L12 41 L14 44 L5 49 Z" fill={resolveInk(activeColor).stroke} />
                      <rect x="12" y="38" width="6" height="7" rx="1" fill="#0F172A" />
                      <rect x="18" y="36" width="34" height="11" rx="5.5" fill="#F8FAFC" stroke="#1E293B" strokeWidth="1.5" />
                      <rect x="24" y="37" width="10" height="9" fill={resolveInk(activeColor).stroke} />
                      <circle cx="46" cy="41.5" r="2" fill="#2563EB" />
                    </g>
                  </svg>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Collapsible Konspekt / Matn Drawer */}
        {sideTab && flatSteps.length > 0 && (
          <aside className="w-64 sm:w-72 shrink-0 border-l border-slate-200 bg-[#F8FAFC] text-slate-900 p-4 overflow-y-auto space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#2563EB]">
                {sideTab === 'notes' ? 'Daftarga konspekt' : 'Ustoz nutqi (Matn)'}
              </span>
              <button
                type="button"
                onClick={() => setSideTab(null)}
                className="w-7 h-7 rounded-lg hover:bg-slate-200 inline-flex items-center justify-center text-slate-600"
              >
                <X size={14} />
              </button>
            </div>

            {sideTab === 'notes' ? (
              <ul className="space-y-2">
                {(notes.length > 0 ? notes : flatSteps.map((s) => s.text)).map((n, i) => (
                  <li
                    key={i}
                    className="p-2.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 leading-relaxed"
                  >
                    {n}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-xs text-slate-700 leading-relaxed whitespace-pre-line bg-white border border-slate-200 rounded-xl p-3">
                {transcript || speechText || "Matn mavjud emas."}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Synced Bottom Narration Caption Bar */}
      {showCaptions && activeCaption && flatSteps.length > 0 && (
        <div
          data-testid="whiteboard-caption-bar"
          className="px-4 py-2.5 bg-[#F8FAFC] border-t border-slate-200 text-slate-800 text-xs sm:text-sm leading-relaxed shrink-0"
        >
          <span className="font-extrabold text-[#2563EB] mr-2">
            {currentStage ? `${currentStage.index}. ${currentStage.label}:` : 'Ustoz:'}
          </span>
          <span>{renderHighlightedCaption(activeCaption, currentStage?.highlightWords)}</span>
        </div>
      )}

      {/* Bottom Classroom Player Bar */}
      <div className="px-4 py-2.5 bg-[#F1F5F9] border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-slate-800 shrink-0">
        {/* Stage Prev / Blue Circular Play-Pause / Stage Next */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={flatSteps.length === 0 || activeStageIdx <= 0}
            onClick={() => jumpToStage(activeStageIdx - 1)}
            className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40"
          >
            <ChevronLeft size={14} />
            <span className="hidden sm:inline">Oldingi</span>
          </button>

          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={flatSteps.length === 0}
            aria-label={isPlaying ? 'Pauza' : 'Boshlash'}
            className="w-10 h-10 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] border-b-2 border-[#1E40AF] text-white inline-flex items-center justify-center disabled:opacity-40"
          >
            {isPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
          </button>

          <button
            type="button"
            disabled={flatSteps.length === 0 || activeStageIdx >= Math.max(0, stages.length - 1)}
            onClick={() => jumpToStage(activeStageIdx + 1)}
            className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40"
          >
            <span className="hidden sm:inline">Keyingi</span>
            <ChevronRight size={14} />
          </button>
        </div>

        {/* Speed · CC · Voice · PNG Export */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSpeedIdx((i) => (i + 1) % SPEED_CYCLE.length)}
            className="h-9 px-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold inline-flex items-center gap-1 tabular-nums"
            title="Tezlik"
          >
            <Gauge size={13} />
            <span>{speed}x</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCaptions((c) => !c)}
            className={`h-9 px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 ${
              showCaptions
                ? 'bg-[#2563EB]/12 border-[#2563EB] text-[#2563EB]'
                : 'bg-white border-slate-300 text-slate-600'
            }`}
            title="Subtitrlar (CC)"
          >
            <Subtitles size={14} />
            <span>CC</span>
          </button>

          <button
            type="button"
            onClick={() => setVoiceEnabled((v) => !v)}
            className={`h-9 w-9 rounded-xl border inline-flex items-center justify-center ${
              voiceEnabled
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : 'bg-white border-slate-300 text-slate-700'
            }`}
            aria-label="Ovoz"
            title="Ovozli tushuntirish"
          >
            {voiceEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>

          <button
            type="button"
            onClick={handleDownloadNote}
            disabled={flatSteps.length === 0}
            className="h-9 px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            <Download size={14} />
            <span>PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
