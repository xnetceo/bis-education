import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Trash2,
  Download,
} from 'lucide-react';

const INK_PALETTE = {
  blue: '#2563EB',
  black: '#0F172A',
  red: '#DC2626',
  green: '#059669',
  yellow: '#D97706',
};

const SPEEDS = [0.8, 1, 1.5];

/**
 * Wraps text into clean lines that fit inside maxWidth using canvas.measureText.
 */
function wrapTextLines(ctx, text, maxWidth) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Draws progressive text across wrapped lines for progress p in [0, 1],
 * returning the exact (x, y) tip position of the pen at the current character.
 */
function drawProgressiveLines(ctx, lines, x, startY, lineHeight, progress, color, font) {
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';

  const totalChars = lines.reduce((sum, l) => sum + l.length, 0);
  if (totalChars === 0) {
    ctx.restore();
    return { x, y: startY + lineHeight * 0.65 };
  }

  const targetChars = Math.max(0, Math.floor(totalChars * Math.min(1, Math.max(0, progress))));
  let remaining = targetChars;
  let penX = x;
  let penY = startY + lineHeight * 0.65;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const y = startY + i * lineHeight;
    if (remaining <= 0) break;

    if (remaining >= line.length) {
      ctx.fillText(line, x, y);
      penX = x + ctx.measureText(line).width;
      penY = y + lineHeight * 0.68;
      remaining -= line.length;
    } else {
      const partial = line.slice(0, remaining);
      ctx.fillText(partial, x, y);
      penX = x + ctx.measureText(partial).width;
      penY = y + lineHeight * 0.68;
      remaining = 0;
    }
  }

  ctx.restore();
  return { x: penX, y: penY };
}

/**
 * Draws a slightly organic hand-drawn straight or curved line from (x1,y1) to (x2,y2)
 * up to progress p in [0, 1]. Returns current pen tip coordinates.
 */
function drawProgressiveLine(ctx, x1, y1, x2, y2, progress, color, lineWidth = 2.4, waveAmp = 0) {
  const p = Math.min(1, Math.max(0, progress));
  if (p <= 0) return { x: x1, y: y1 };

  const curX = x1 + (x2 - x1) * p;
  const curY = y1 + (y2 - y1) * p;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);

  if (waveAmp > 0) {
    const segs = Math.max(4, Math.floor(14 * p));
    for (let s = 1; s <= segs; s += 1) {
      const t = (s / segs) * p;
      const px = x1 + (x2 - x1) * t;
      const py = y1 + (y2 - y1) * t + Math.sin(t * Math.PI * 5) * waveAmp;
      ctx.lineTo(px, py);
    }
  } else {
    ctx.lineTo(curX, curY);
  }
  ctx.stroke();
  ctx.restore();
  return { x: curX, y: curY };
}

/**
 * Draws a progressive rectangular frame (top -> right -> bottom -> left) as a marker would.
 */
function drawProgressiveBox(ctx, x, y, w, h, progress, color, fillTint) {
  const p = Math.min(1, Math.max(0, progress));
  if (p <= 0) return { x, y };

  if (p > 0.15 && fillTint) {
    ctx.save();
    ctx.fillStyle = fillTint;
    ctx.globalAlpha = Math.min(1, (p - 0.15) / 0.85);
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  const perim = 2 * (w + h);
  let dist = perim * p;
  let pen = { x, y };

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);

  // Top edge
  if (dist > 0) {
    const seg = Math.min(w, dist);
    ctx.lineTo(x + seg, y);
    pen = { x: x + seg, y };
    dist -= seg;
  }
  // Right edge
  if (dist > 0) {
    const seg = Math.min(h, dist);
    ctx.lineTo(x + w, y + seg);
    pen = { x: x + w, y: y + seg };
    dist -= seg;
  }
  // Bottom edge
  if (dist > 0) {
    const seg = Math.min(w, dist);
    ctx.lineTo(x + w - seg, y + h);
    pen = { x: x + w - seg, y: y + h };
    dist -= seg;
  }
  // Left edge
  if (dist > 0) {
    const seg = Math.min(h, dist);
    ctx.lineTo(x, y + h - seg);
    pen = { x, y: y + h - seg };
  }

  ctx.stroke();
  ctx.restore();
  return pen;
}

/**
 * Draws a curved Bezier arrow progressively and adds the arrowhead at the tip.
 */
function drawProgressiveCurvedArrow(ctx, x1, y1, cx, cy, x2, y2, progress, color) {
  const p = Math.min(1, Math.max(0, progress));
  if (p <= 0) return { x: x1, y: y1 };

  const samples = Math.max(6, Math.floor(28 * p));
  let prevX = x1;
  let prevY = y1;
  let lastX = x1;
  let lastY = y1;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);

  for (let i = 1; i <= samples; i += 1) {
    const t = (i / samples) * p;
    const inv = 1 - t;
    const px = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
    const py = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;
    ctx.lineTo(px, py);
    prevX = lastX;
    prevY = lastY;
    lastX = px;
    lastY = py;
  }
  ctx.stroke();

  if (p > 0.88) {
    const angle = Math.atan2(lastY - prevY, lastX - prevX);
    const headLen = 10;
    ctx.beginPath();
    ctx.moveTo(lastX, lastY);
    ctx.lineTo(lastX - headLen * Math.cos(angle - Math.PI / 6), lastY - headLen * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(lastX, lastY);
    ctx.lineTo(lastX - headLen * Math.cos(angle + Math.PI / 6), lastY - headLen * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  }
  ctx.restore();

  return { x: lastX, y: lastY };
}

/**
 * Computes responsive vertical layout blocks for every boardStep so nothing ever overlaps or clips.
 */
function computeBoardLayout(ctx, steps, width) {
  const isCompact = width < 520;
  const padX = isCompact ? 20 : 40;
  const usableW = Math.max(220, width - padX * 2);
  let cursorY = isCompact ? 24 : 34;

  const blocks = [];

  for (const step of steps) {
    const colorHex = INK_PALETTE[step.color] || INK_PALETTE.black;

    if (step.type === 'write_heading') {
      const font = `700 ${isCompact ? 18 : 22}px "Plus Jakarta Sans", "Inter", sans-serif`;
      ctx.font = font;
      const lines = wrapTextLines(ctx, step.text, usableW);
      const lineH = isCompact ? 24 : 30;
      const height = Math.max(lineH, lines.length * lineH) + 12;
      blocks.push({ step, x: padX, y: cursorY, w: usableW, h: height, lines, font, lineH, colorHex });
      cursorY += height + (isCompact ? 14 : 18);
      continue;
    }

    if (step.type === 'draw_box') {
      const font = `600 ${isCompact ? 13.5 : 15.5}px "Plus Jakarta Sans", "Inter", monospace`;
      ctx.font = font;
      const lines = wrapTextLines(ctx, step.text, usableW - 32);
      const lineH = isCompact ? 20 : 23;
      const boxH = Math.max(44, lines.length * lineH + 22);
      blocks.push({ step, x: padX, y: cursorY, w: usableW, h: boxH, lines, font, lineH, colorHex });
      cursorY += boxH + (isCompact ? 16 : 20);
      continue;
    }

    if (step.type === 'draw_timeline') {
      const nodes =
        Array.isArray(step.timelineNodes) && step.timelineNodes.length > 0
          ? step.timelineNodes
          : [
              { era: 'PAST', label: 'O‘tgan', detail: 'V2 / Did' },
              { era: 'PRESENT', label: 'Hozirgi', detail: 'V1 / V1-s' },
              { era: 'FUTURE', label: 'Kelajak', detail: 'will + V1' },
            ];
      const boxH = isCompact ? 124 : 132;
      blocks.push({
        step,
        x: padX,
        y: cursorY,
        w: usableW,
        h: boxH,
        nodes,
        colorHex,
        isCompact,
      });
      cursorY += boxH + (isCompact ? 16 : 20);
      continue;
    }

    if (step.type === 'cross_out') {
      const font = `600 ${isCompact ? 14 : 16}px "Inter", sans-serif`;
      ctx.font = font;
      const leftW = isCompact ? usableW : Math.floor(usableW * 0.44);
      const rightW = isCompact ? usableW : Math.floor(usableW * 0.44);
      const wrongLines = wrapTextLines(ctx, step.text, leftW);
      const rightLines = step.subtext ? wrapTextLines(ctx, step.subtext, rightW) : [];
      const lineH = isCompact ? 21 : 24;
      const h = isCompact
        ? wrongLines.length * lineH + (rightLines.length ? rightLines.length * lineH + 22 : 0) + 10
        : Math.max(wrongLines.length, rightLines.length, 1) * lineH + 14;
      blocks.push({
        step,
        x: padX,
        y: cursorY,
        w: usableW,
        h,
        wrongLines,
        rightLines,
        font,
        lineH,
        colorHex: INK_PALETTE.red,
        isCompact,
      });
      cursorY += h + (isCompact ? 14 : 18);
      continue;
    }

    if (step.type === 'draw_arrow') {
      const font = `600 ${isCompact ? 13.5 : 15}px "Inter", sans-serif`;
      ctx.font = font;
      const colW = isCompact ? usableW : Math.floor(usableW * 0.39);
      const leftLines = wrapTextLines(ctx, step.text, colW);
      const rightLines = step.subtext ? wrapTextLines(ctx, step.subtext, colW) : [];
      const lineH = isCompact ? 20 : 23;
      const h = isCompact
        ? leftLines.length * lineH + (rightLines.length ? rightLines.length * lineH + 28 : 0) + 8
        : Math.max(leftLines.length, rightLines.length, 1) * lineH + 14;
      blocks.push({
        step,
        x: padX,
        y: cursorY,
        w: usableW,
        h,
        leftLines,
        rightLines,
        font,
        lineH,
        colorHex,
        isCompact,
      });
      cursorY += h + (isCompact ? 14 : 18);
      continue;
    }

    if (step.type === 'highlight') {
      const font = `600 ${isCompact ? 13.5 : 15}px "Inter", sans-serif`;
      ctx.font = font;
      const lines = wrapTextLines(ctx, step.text, usableW - 20);
      const lineH = isCompact ? 21 : 24;
      const h = Math.max(36, lines.length * lineH + 16);
      blocks.push({ step, x: padX, y: cursorY, w: usableW, h, lines, font, lineH, colorHex: INK_PALETTE.yellow });
      cursorY += h + (isCompact ? 12 : 16);
      continue;
    }

    // write_line | underline
    const font = `${step.type === 'underline' ? 600 : 500} ${isCompact ? 14 : 16}px "Inter", sans-serif`;
    const subFont = `400 ${isCompact ? 12 : 13.5}px "Inter", sans-serif`;
    ctx.font = font;
    const lines = wrapTextLines(ctx, step.text, usableW - 14);
    const lineH = isCompact ? 21 : 24;
    let subLines = [];
    if (step.subtext) {
      ctx.font = subFont;
      subLines = wrapTextLines(ctx, step.subtext, usableW - 14);
    }
    const subH = subLines.length ? subLines.length * (isCompact ? 17 : 19) + 4 : 0;
    const h = lines.length * lineH + subH + (step.type === 'underline' ? 10 : 4);
    blocks.push({
      step,
      x: padX,
      y: cursorY,
      w: usableW,
      h,
      lines,
      subLines,
      font,
      subFont,
      lineH,
      colorHex,
    });
    cursorY += h + (isCompact ? 12 : 16);
  }

  return { blocks, totalHeight: Math.max(460, cursorY + 72) };
}

/**
 * Draws the whiteboard paper background + subtle dot grid (always crisp white #FFFFFF).
 */
function drawWhiteboardBackground(ctx, width, height) {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Fine dot grid (#E2E8F0)
  ctx.fillStyle = '#CBD5E1';
  const spacing = 24;
  for (let y = 18; y < height; y += spacing) {
    for (let x = 18; x < width; x += spacing) {
      ctx.beginPath();
      ctx.arc(x, y, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Renders one block at progress p in [0, 1] and returns active pen tip + active ink color.
 */
function renderStepBlock(ctx, block, progress) {
  const { step, x, y, w, h, colorHex } = block;
  const p = Math.min(1, Math.max(0, progress));

  if (step.type === 'write_heading') {
    const textP = Math.min(1, p / 0.82);
    const lineP = p > 0.82 ? (p - 0.82) / 0.18 : 0;
    let tip = drawProgressiveLines(ctx, block.lines, x, y, block.lineH, textP, colorHex, block.font);
    if (lineP > 0) {
      ctx.save();
      ctx.font = block.font;
      const lastLine = block.lines[block.lines.length - 1] || '';
      const measuredW = Math.min(w, Math.max(120, ctx.measureText(lastLine).width));
      ctx.restore();
      const ruleY = y + block.lines.length * block.lineH + 5;
      tip = drawProgressiveLine(ctx, x, ruleY, x + measuredW, ruleY, lineP, colorHex, 2.5, 0.7);
    }
    return { tip, penColor: colorHex, isHighlighter: false };
  }

  if (step.type === 'draw_box') {
    const boxP = Math.min(1, p / 0.38);
    const textP = p > 0.38 ? (p - 0.38) / 0.62 : 0;
    let tip = drawProgressiveBox(ctx, x, y, w, h, boxP, colorHex, 'rgba(37, 99, 235, 0.05)');
    if (textP > 0) {
      tip = drawProgressiveLines(ctx, block.lines, x + 16, y + 11, block.lineH, textP, colorHex, block.font);
    }
    return { tip, penColor: colorHex, isHighlighter: false };
  }

  if (step.type === 'underline') {
    const textP = Math.min(1, p / 0.76);
    const underP = p > 0.76 ? (p - 0.76) / 0.24 : 0;
    let tip = drawProgressiveLines(ctx, block.lines, x, y, block.lineH, textP, colorHex, block.font);
    if (underP > 0 && block.lines.length > 0) {
      ctx.save();
      ctx.font = block.font;
      const lastLineW = ctx.measureText(block.lines[block.lines.length - 1]).width;
      ctx.restore();
      const uy = y + block.lines.length * block.lineH + 2;
      tip = drawProgressiveLine(ctx, x, uy, x + Math.min(w, lastLineW), uy, underP, colorHex, 2.6, 1.3);
    }
    return { tip, penColor: colorHex, isHighlighter: false };
  }

  if (step.type === 'cross_out') {
    const wrongP = Math.min(1, p / 0.36);
    const strikeP = p > 0.36 ? Math.min(1, (p - 0.36) / 0.18) : 0;
    const rightP = p > 0.54 ? (p - 0.54) / 0.46 : 0;

    let tip = drawProgressiveLines(ctx, block.wrongLines, x, y + 4, block.lineH, wrongP, INK_PALETTE.red, block.font);
    let penColor = INK_PALETTE.red;

    if (strikeP > 0 && block.wrongLines.length > 0) {
      ctx.save();
      ctx.font = block.font;
      const strikeW = Math.min(
        block.isCompact ? w : w * 0.43,
        Math.max(...block.wrongLines.map((l) => ctx.measureText(l).width))
      );
      ctx.restore();
      const yTop = y + 3;
      const yBot = y + block.wrongLines.length * block.lineH + 3;
      tip = drawProgressiveLine(ctx, x - 3, yBot - 2, x + strikeW + 5, yTop + 2, strikeP, INK_PALETTE.red, 2.8, 0.5);
    }

    if (rightP > 0 && block.rightLines.length > 0) {
      penColor = INK_PALETTE.green;
      if (block.isCompact) {
        const arrowStartY = y + block.wrongLines.length * block.lineH + 6;
        const rightStartY = arrowStartY + 14;
        if (rightP < 0.25) {
          tip = drawProgressiveLine(ctx, x + 8, arrowStartY, x + 36, arrowStartY, rightP / 0.25, INK_PALETTE.green, 2.2, 0);
        } else {
          drawProgressiveLine(ctx, x + 8, arrowStartY, x + 36, arrowStartY, 1, INK_PALETTE.green, 2.2, 0);
          tip = drawProgressiveLines(
            ctx,
            block.rightLines,
            x,
            rightStartY,
            block.lineH,
            (rightP - 0.25) / 0.75,
            INK_PALETTE.green,
            block.font
          );
        }
      } else {
        const arrowX1 = x + w * 0.46;
        const arrowX2 = x + w * 0.53;
        const midY = y + 14;
        if (rightP < 0.24) {
          tip = drawProgressiveCurvedArrow(
            ctx,
            arrowX1,
            midY,
            (arrowX1 + arrowX2) / 2,
            midY - 8,
            arrowX2,
            midY,
            rightP / 0.24,
            INK_PALETTE.green
          );
        } else {
          drawProgressiveCurvedArrow(ctx, arrowX1, midY, (arrowX1 + arrowX2) / 2, midY - 8, arrowX2, midY, 1, INK_PALETTE.green);
          tip = drawProgressiveLines(
            ctx,
            block.rightLines,
            x + w * 0.55,
            y + 4,
            block.lineH,
            (rightP - 0.24) / 0.76,
            INK_PALETTE.green,
            block.font
          );
        }
      }
    }

    return { tip, penColor, isHighlighter: false };
  }

  if (step.type === 'draw_arrow') {
    const leftP = Math.min(1, p / 0.38);
    const arrowP = p > 0.38 ? Math.min(1, (p - 0.38) / 0.24) : 0;
    const rightP = p > 0.62 ? (p - 0.62) / 0.38 : 0;

    let tip = drawProgressiveLines(ctx, block.leftLines, x, y + 4, block.lineH, leftP, INK_PALETTE.black, block.font);

    if (block.isCompact) {
      const arrowY1 = y + block.leftLines.length * block.lineH + 6;
      const arrowY2 = arrowY1 + 20;
      if (arrowP > 0) {
        tip = drawProgressiveCurvedArrow(ctx, x + 22, arrowY1, x + 36, (arrowY1 + arrowY2) / 2, x + 22, arrowY2, arrowP, colorHex);
      }
      if (rightP > 0 && block.rightLines.length > 0) {
        tip = drawProgressiveLines(ctx, block.rightLines, x, arrowY2 + 6, block.lineH, rightP, colorHex, block.font);
      }
    } else {
      const ax1 = x + w * 0.41;
      const ax2 = x + w * 0.56;
      const midY = y + 14;
      if (arrowP > 0) {
        tip = drawProgressiveCurvedArrow(ctx, ax1, midY + 4, (ax1 + ax2) / 2, midY - 12, ax2, midY + 2, arrowP, colorHex);
      }
      if (rightP > 0 && block.rightLines.length > 0) {
        tip = drawProgressiveLines(ctx, block.rightLines, x + w * 0.59, y + 4, block.lineH, rightP, colorHex, block.font);
      }
    }

    return { tip, penColor: colorHex, isHighlighter: false };
  }

  if (step.type === 'highlight') {
    const hiP = Math.min(1, p / 0.42);
    const textP = p > 0.3 ? Math.min(1, (p - 0.3) / 0.7) : 0;

    // Translucent yellow marker sweep
    ctx.save();
    ctx.fillStyle = 'rgba(250, 204, 21, 0.34)';
    const sweepW = w * hiP;
    ctx.fillRect(x, y + 2, sweepW, h - 4);
    ctx.restore();

    let tip = { x: x + sweepW, y: y + h * 0.5 };
    let isHighlighter = true;
    let penColor = INK_PALETTE.yellow;

    if (textP > 0) {
      isHighlighter = p < 0.42;
      penColor = isHighlighter ? INK_PALETTE.yellow : INK_PALETTE.black;
      tip = drawProgressiveLines(ctx, block.lines, x + 10, y + 8, block.lineH, textP, '#0F172A', block.font);
    }

    return { tip, penColor, isHighlighter };
  }

  if (step.type === 'draw_timeline') {
    const nodes = block.nodes || [];
    const titleFont = `600 ${block.isCompact ? 12.5 : 13.5}px "Plus Jakarta Sans", "Inter", sans-serif`;
    const titleP = Math.min(1, p / 0.22);
    const axisP = p > 0.22 ? Math.min(1, (p - 0.22) / 0.26) : 0;
    const nodesP = p > 0.48 ? (p - 0.48) / 0.52 : 0;

    let tip = drawProgressiveLines(ctx, [step.text], x, y, 18, titleP, '#475569', titleFont);

    const axisY = y + 50;
    const axisX1 = x + 10;
    const axisX2 = x + w - 12;

    if (axisP > 0) {
      tip = drawProgressiveLine(ctx, axisX1, axisY, axisX2, axisY, axisP, colorHex, 2.8, 0);
      if (axisP > 0.92) {
        ctx.save();
        ctx.strokeStyle = colorHex;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(axisX2, axisY);
        ctx.lineTo(axisX2 - 9, axisY - 6);
        ctx.moveTo(axisX2, axisY);
        ctx.lineTo(axisX2 - 9, axisY + 6);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (nodesP > 0 && nodes.length > 0) {
      const segSpan = (axisX2 - axisX1 - 24) / Math.max(1, nodes.length);
      for (let i = 0; i < nodes.length; i += 1) {
        const localStart = i / nodes.length;
        const localEnd = (i + 1) / nodes.length;
        const localP = Math.min(1, Math.max(0, (nodesP - localStart) / (localEnd - localStart)));
        if (localP <= 0) continue;

        const nx = axisX1 + 16 + segSpan * i + segSpan * 0.45;
        const node = nodes[i];

        // Circle dot
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = colorHex;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(nx, axisY, 6.5 * Math.min(1, localP * 3), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Era above node
        const maxColW = Math.max(64, segSpan - 10);
        ctx.textAlign = 'center';
        ctx.font = `700 ${block.isCompact ? 10 : 12}px "Plus Jakarta Sans", "Inter", sans-serif`;
        ctx.fillStyle = colorHex;
        const eraText = node.era.slice(0, Math.ceil(node.era.length * localP));
        ctx.fillText(eraText, nx, axisY - 22, maxColW);

        // Label below node
        ctx.font = `700 ${block.isCompact ? 11 : 13.5}px "Plus Jakarta Sans", "Inter", sans-serif`;
        ctx.fillStyle = '#0F172A';
        const labelText = node.label.slice(0, Math.ceil(node.label.length * localP));
        ctx.fillText(labelText, nx, axisY + 18, maxColW);

        if (node.detail && localP > 0.45) {
          const detP = (localP - 0.45) / 0.55;
          ctx.font = `400 ${block.isCompact ? 9.5 : 11.5}px "Inter", sans-serif`;
          ctx.fillStyle = '#475569';
          const detText = node.detail.slice(0, Math.ceil(node.detail.length * detP));
          const detLines = wrapTextLines(ctx, detText, maxColW).slice(0, 2);
          detLines.forEach((dl, idx) => {
            ctx.fillText(dl, nx, axisY + 34 + idx * (block.isCompact ? 12 : 14), maxColW);
          });
        }
        ctx.restore();

        tip = { x: nx + 8, y: axisY + 22 };
      }
    }

    return { tip, penColor: colorHex, isHighlighter: false };
  }

  // Default: write_line
  const mainRatio = block.subLines?.length ? 0.65 : 1;
  const mainP = Math.min(1, p / mainRatio);
  const subP = block.subLines?.length && p > mainRatio ? (p - mainRatio) / (1 - mainRatio) : 0;

  // Small bullet dot
  if (p > 0.02) {
    ctx.save();
    ctx.fillStyle = colorHex;
    ctx.beginPath();
    ctx.arc(x + 4, y + block.lineH * 0.45, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  let tip = drawProgressiveLines(ctx, block.lines, x + 14, y, block.lineH, mainP, colorHex, block.font);
  if (subP > 0 && block.subLines?.length) {
    tip = drawProgressiveLines(
      ctx,
      block.subLines,
      x + 14,
      y + block.lines.length * block.lineH + 3,
      block.isCompact ? 17 : 19,
      subP,
      '#475569',
      block.subFont
    );
  }
  return { tip, penColor: colorHex, isHighlighter: false };
}

/**
 * Tilted realistic classroom dry-erase marker / highlighter SVG cursor.
 * Tip of nib sits precisely at (0, 0) so translate3d(tip.x, tip.y, 0) aligns pixel-accurately!
 */
function MarkerPenCursor({ x, y, color, isHighlighter, visible }) {
  if (!visible) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-0 z-20 will-change-transform"
      style={{
        transform: `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`,
      }}
    >
      <svg
        width="54"
        height="54"
        viewBox="0 0 54 54"
        fill="none"
        style={{ transform: 'translate(-2px, -50px)' }}
      >
        {/* Soft contact shadow on whiteboard */}
        <ellipse cx="7" cy="51" rx="6" ry="2.2" fill="rgba(15,23,42,0.16)" />
        {/* Tilted marker body */}
        <g transform="rotate(-38 4 50)">
          {/* Nib */}
          {isHighlighter ? (
            <polygon points="2,49 9,47 9,52 2,51" fill={color} />
          ) : (
            <polygon points="2,50 10,47.5 10,52.5" fill={color} />
          )}
          {/* Grip collar */}
          <rect x="10" y="46.2" width="6" height="7.6" rx="1.2" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.9" />
          {/* Barrel */}
          <rect x="16" y="45" width="32" height="10" rx="2.5" fill="#F8FAFC" stroke="#64748B" strokeWidth="1.1" />
          {/* Color ink stripe */}
          <rect x="20" y="47.2" width="16" height="5.6" rx="1.4" fill={color} />
          {/* End cap */}
          <rect x="46" y="45" width="7" height="10" rx="2" fill={color} />
        </g>
      </svg>
    </div>
  );
}

export default function PenWhiteboardCanvas({
  steps = [],
  speechText = '',
  lessonId = '',
  onClearBoard,
  isDark = false,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const rafRef = useRef(null);
  const lastFrameRef = useRef(0);
  const progressRef = useRef({ stepIndex: 0, stepProgress: 0 });
  const audioCtxRef = useRef(null);
  const lastTickSoundRef = useRef(0);

  const [containerWidth, setContainerWidth] = useState(760);
  const [canvasHeight, setCanvasHeight] = useState(500);
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [penState, setPenState] = useState({
    x: 40,
    y: 40,
    color: INK_PALETTE.blue,
    isHighlighter: false,
    visible: false,
  });

  // Gentle synthesized marker whisper sound (very subtle, optional when voiceEnabled is on)
  const playSubtleMarkerTick = useCallback(() => {
    if (!voiceEnabled || typeof window === 'undefined') return;
    const now = performance.now();
    if (now - lastTickSoundRef.current < 160) return;
    lastTickSoundRef.current = now;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620 + Math.random() * 140, ctx.currentTime);
      gain.gain.setValueAtTime(0.008, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.045);
    } catch {
      // Non-fatal on restricted audio policies
    }
  }, [voiceEnabled]);

  // Measure container width responsively
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 240) setContainerWidth(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Speak full lesson narration when a new lesson starts
  useEffect(() => {
    if (!lessonId) return;
    progressRef.current = { stepIndex: 0, stepProgress: 0 };
    setActiveStepIdx(0);
    setIsFinished(steps.length === 0);
    setIsPlaying(steps.length > 0);

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
      if (voiceEnabled && speechText) {
        try {
          const u = new SpeechSynthesisUtterance(speechText);
          u.lang = 'uz-UZ';
          u.rate = Math.min(1.3, Math.max(0.85, speed));
          window.speechSynthesis.speak(u);
        } catch {
          // Ignore unsupported browser voices
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Core requestAnimationFrame whiteboard painter
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const { blocks, totalHeight } = computeBoardLayout(ctx, steps, containerWidth);
    setCanvasHeight(totalHeight);

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    canvas.width = Math.round(containerWidth * dpr);
    canvas.height = Math.round(totalHeight * dpr);
    canvas.style.width = `${containerWidth}px`;
    canvas.style.height = `${totalHeight}px`;

    const drawScene = () => {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawWhiteboardBackground(ctx, containerWidth, totalHeight);

      if (blocks.length === 0) {
        ctx.font = '500 15px "Inter", sans-serif';
        ctx.fillStyle = '#94A3B8';
        ctx.textAlign = 'center';
        ctx.fillText('Chapdan savol yozing — ustoz qalam bilan shu yerga chizib tushuntiradi', containerWidth / 2, totalHeight * 0.42);
        ctx.restore();
        setPenState((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const { stepIndex, stepProgress } = progressRef.current;
      let activeTip = null;
      let activePenColor = INK_PALETTE.blue;
      let activeHighlighter = false;

      for (let i = 0; i < blocks.length; i += 1) {
        if (i < stepIndex) {
          renderStepBlock(ctx, blocks[i], 1);
        } else if (i === stepIndex) {
          const out = renderStepBlock(ctx, blocks[i], stepProgress);
          activeTip = out.tip;
          activePenColor = out.penColor;
          activeHighlighter = out.isHighlighter;
        }
      }
      ctx.restore();

      if (activeTip && stepIndex < blocks.length && isPlaying) {
        const wobbleX = Math.sin(performance.now() * 0.025) * 1.1;
        const wobbleY = Math.cos(performance.now() * 0.032) * 1.1;
        setPenState({
          x: activeTip.x + wobbleX,
          y: activeTip.y + wobbleY,
          color: activePenColor,
          isHighlighter: activeHighlighter,
          visible: true,
        });
      } else {
        setPenState((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      }
    };

    drawScene();

    if (!isPlaying || blocks.length === 0) {
      return undefined;
    }

    lastFrameRef.current = performance.now();

    const tick = (now) => {
      const dt = Math.min(80, now - lastFrameRef.current);
      lastFrameRef.current = now;

      const cur = progressRef.current;
      if (cur.stepIndex < blocks.length) {
        const activeBlock = blocks[cur.stepIndex];
        const charCount = Math.max(
          18,
          String(activeBlock.step.text || '').length + String(activeBlock.step.subtext || '').length
        );
        const stepDurationMs =
          activeBlock.step.type === 'draw_timeline'
            ? 2400
            : Math.min(2600, Math.max(1150, charCount * 36));
        const deltaProgress = (dt * speed) / stepDurationMs;
        cur.stepProgress += deltaProgress;
        playSubtleMarkerTick();

        if (cur.stepProgress >= 1) {
          cur.stepProgress = 0;
          cur.stepIndex += 1;
          setActiveStepIdx(Math.min(blocks.length - 1, cur.stepIndex));
          if (cur.stepIndex >= blocks.length) {
            drawScene();
            setIsFinished(true);
            setIsPlaying(false);
            return;
          }
        }
        drawScene();
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, [steps, containerWidth, isPlaying, speed, playSubtleMarkerTick]);

  const handleReplay = () => {
    if (steps.length === 0) return;
    progressRef.current = { stepIndex: 0, stepProgress: 0 };
    setActiveStepIdx(0);
    setIsFinished(false);
    setIsPlaying(true);
    if (voiceEnabled && speechText && typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(speechText);
      u.lang = 'uz-UZ';
      u.rate = Math.min(1.3, Math.max(0.85, speed));
      window.speechSynthesis.speak(u);
    }
  };

  const handleTogglePlay = () => {
    if (steps.length === 0) return;
    if (isFinished) {
      handleReplay();
      return;
    }
    setIsPlaying((prev) => {
      const next = !prev;
      if (!next && typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      return next;
    });
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `blue-whiteboard-${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleToggleVoice = () => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      if (!next && typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      return next;
    });
  };

  const activeStep = steps[Math.min(activeStepIdx, Math.max(0, steps.length - 1))];

  return (
    <div
      className={`flex flex-col h-full rounded-2xl border-2 overflow-hidden ${
        isDark
          ? 'border-slate-700/90 bg-slate-900'
          : 'border-slate-300 bg-slate-100'
      }`}
      data-testid="pen-whiteboard-frame"
    >
      {/* Aluminum top whiteboard rail */}
      <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 text-slate-700">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold tracking-tight text-slate-800 truncate">
            Sinf Doskasi · Jonli Marker
          </span>
          {steps.length > 0 && (
            <span className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">
              {Math.min(activeStepIdx + 1, steps.length)}/{steps.length} qadam
            </span>
          )}
        </div>
        {/* Physical marker tray dots */}
        <div className="flex items-center gap-1.5 shrink-0" aria-label="Marker ranglari">
          <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" title="Ko'k marker" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#0F172A]" title="Qora marker" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#059669]" title="Yashil marker" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" title="Qizil marker" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" title="Sariq marker" />
        </div>
      </div>

      {/* Scrollable Pure White Classroom Whiteboard Area (#FFFFFF even in Dark Mode!) */}
      <div className="relative flex-1 overflow-y-auto bg-white">
        <div ref={containerRef} className="relative w-full min-h-[440px]">
          <canvas
            ref={canvasRef}
            className="block w-full bg-white"
            style={{ height: `${canvasHeight}px` }}
            aria-label="Interaktiv sinf doskasi"
          />
          <MarkerPenCursor
            x={penState.x}
            y={penState.y}
            color={penState.color}
            isHighlighter={penState.isHighlighter}
            visible={penState.visible}
          />
        </div>
      </div>

      {/* Compact Floating-style Bottom Control Bar */}
      <div className="px-3 py-2.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-slate-800">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="h-9 px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            {isPlaying ? <Pause size={14} strokeWidth={1.75} /> : <Play size={14} strokeWidth={1.75} />}
            <span>{isPlaying ? 'Pauza' : isFinished ? 'Qayta ko‘rish' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={handleReplay}
            className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
            title="Qayta yozdirish"
          >
            <RotateCcw size={14} strokeWidth={1.65} />
            <span className="hidden sm:inline">Qayta yozdirish</span>
          </button>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            {SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`h-7 px-2 rounded-lg text-[11px] font-semibold tabular-nums transition-colors ${
                  speed === sp ? 'bg-[#2563EB] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleVoice}
            aria-label="Ovozli tushuntirish"
            title={voiceEnabled ? 'Ovozli tushuntirish: YOQILGAN' : "Ovozli tushuntirish: O'CHIRILGAN"}
            className={`h-9 px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
              voiceEnabled
                ? 'border-blue-200 bg-blue-50 text-[#2563EB]'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            {voiceEnabled ? <Volume2 size={14} strokeWidth={1.65} /> : <VolumeX size={14} strokeWidth={1.65} />}
            <span className="hidden md:inline">{voiceEnabled ? 'Ovoz ON' : 'Ovoz OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              progressRef.current = { stepIndex: 0, stepProgress: 0 };
              setIsPlaying(false);
              setIsFinished(true);
              onClearBoard?.();
            }}
            aria-label="Doskani tozalash"
            title="Doskani tozalash"
            className="h-9 px-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
          >
            <Trash2 size={14} strokeWidth={1.65} />
            <span className="hidden xl:inline">Tozalash</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPng}
            aria-label="Rasm qilib saqlash"
            title="Rasm qilib saqlash (PNG)"
            className="h-9 px-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
          >
            <Download size={14} strokeWidth={1.65} />
            <span className="hidden xl:inline">PNG</span>
          </button>
        </div>
      </div>

      {/* Active Step Micro-Caption */}
      {activeStep && (
        <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-xs text-slate-600 truncate">
          <span className="font-semibold text-[#2563EB] mr-1.5">Yozilmoqda:</span>
          <span>{activeStep.text}</span>
        </div>
      )}
    </div>
  );
}
