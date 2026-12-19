import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, MousePointer2, Sparkles } from 'lucide-react';

/**
 * Live Visual AI Agent Cursor ("AI mishkasi").
 * Matte, crisp, Linear-inspired pointer overlay — ZERO neon glow, pointer-events: none.
 * Driven by `window.dispatchEvent(new CustomEvent('bis:ai-cursor', { detail: ... }))`.
 */
export function emitAiCursorAction(detail) {
  try {
    window.dispatchEvent(new CustomEvent('bis:ai-cursor', { detail }));
  } catch {
    // ignore in SSR
  }
}

let activeCursorRunId = 0;

export async function runAiCursorActions(actions = [], { navigate, onOpenChat, onOpenBook } = {}) {
  const list = Array.isArray(actions) ? actions.filter(Boolean) : [];
  if (list.length === 0) return;
  const runId = ++activeCursorRunId;

  for (let i = 0; i < list.length; i++) {
    if (runId !== activeCursorRunId) return;
    const act = list[i];
    const stepLabel =
      act.labelUz ||
      act.label ||
      (act.type === 'open_chat'
        ? `${act.targetLabel || 'Chat'} ochilmoqda`
        : act.type === 'open_book_reader'
          ? `${act.bookTitle || 'Kitob'} ochilmoqda`
          : act.type === 'navigate_route'
            ? `${act.path || 'Sahifa'} ga o'tilmoqda`
            : 'Amal bajarilmoqda');

    emitAiCursorAction({
      phase: 'move',
      label: stepLabel,
      selector: act.selector || '',
      stepIndex: i + 1,
      totalSteps: list.length,
    });

    await new Promise((r) => setTimeout(r, 420));
    if (runId !== activeCursorRunId) return;

    if (act.type === 'navigate_route' && act.path && typeof navigate === 'function') {
      navigate(act.path);
    } else if (act.type === 'open_chat' && typeof onOpenChat === 'function') {
      const tabNorm =
        act.tab === 'groups'
          ? 'channels'
          : act.tab === 'students'
            ? 'direct'
            : act.tab || (act.targetType === 'group' ? 'channels' : act.targetType === 'staff' ? 'staff' : 'direct');
      onOpenChat(act.targetId, tabNorm);
    } else if (act.type === 'open_book_reader' && typeof onOpenBook === 'function') {
      onOpenBook(act);
    } else if (act.type === 'click_element' && act.selector) {
      let el = document.querySelector(act.selector);
      for (let retry = 0; !el && retry < 8 && runId === activeCursorRunId; retry++) {
        await new Promise((r) => setTimeout(r, 120));
        el = document.querySelector(act.selector);
      }
      if (el && typeof el.click === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.click();
      }
    } else if (act.type === 'fill_input' && act.selector && act.value !== undefined) {
      const el = document.querySelector(act.selector);
      if (el && 'value' in el) {
        const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, String(act.value));
        else el.value = String(act.value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    emitAiCursorAction({
      phase: 'pulse',
      label: stepLabel,
      selector: act.selector || '',
      stepIndex: i + 1,
      totalSteps: list.length,
    });

    await new Promise((r) => setTimeout(r, 450));
  }

  if (runId === activeCursorRunId) {
    emitAiCursorAction({ phase: 'done', label: 'Bajarildi' });
  }
}

export default function AiAgentCursor() {
  const [cursor, setCursor] = useState({
    visible: false,
    x: 50,
    y: 42,
    label: '',
    phase: 'idle',
    rect: null,
    stepText: '',
  });
  const hideTimerRef = useRef(null);

  useEffect(() => {
    const onCursorEvent = (evt) => {
      const d = evt?.detail || {};
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);

      if (d.phase === 'done') {
        setCursor((prev) => ({
          ...prev,
          visible: true,
          phase: 'done',
          label: d.label || 'Bajarildi',
          rect: null,
        }));
        hideTimerRef.current = setTimeout(() => {
          setCursor((prev) => ({ ...prev, visible: false, phase: 'idle', rect: null }));
        }, 1200);
        return;
      }

      let x = window.innerWidth * 0.52;
      let y = window.innerHeight * 0.36;
      let rect = null;
      if (d.selector) {
        try {
          const el = document.querySelector(d.selector);
          if (el) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) {
              x = Math.max(24, Math.min(window.innerWidth - 180, r.left + r.width / 2));
              y = Math.max(24, Math.min(window.innerHeight - 60, r.top + r.height / 2));
              rect = {
                left: r.left - 4,
                top: r.top - 4,
                width: r.width + 8,
                height: r.height + 8,
              };
            }
          }
        } catch {
          // ignore invalid selector
        }
      } else {
        x = Math.max(60, Math.min(window.innerWidth - 220, window.innerWidth * (0.38 + ((d.stepIndex || 1) % 3) * 0.14)));
        y = Math.max(90, Math.min(window.innerHeight - 140, window.innerHeight * (0.28 + ((d.stepIndex || 1) % 2) * 0.16)));
      }

      setCursor({
        visible: true,
        x,
        y,
        label: String(d.label || 'AI ishlamoqda'),
        phase: d.phase || 'move',
        rect,
        stepText:
          d.stepIndex && d.totalSteps ? `${d.stepIndex}/${d.totalSteps}` : '',
      });
    };

    window.addEventListener('bis:ai-cursor', onCursorEvent);
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      window.removeEventListener('bis:ai-cursor', onCursorEvent);
    };
  }, []);

  if (!cursor.visible) return null;

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 14000,
        pointerEvents: 'none',
      }}
    >
      {/* Clean crisp target focus ring */}
      {cursor.rect ? (
        <div
          style={{
            position: 'fixed',
            left: cursor.rect.left,
            top: cursor.rect.top,
            width: cursor.rect.width,
            height: cursor.rect.height,
            borderRadius: 10,
            border: '2px solid #2563EB',
            background: 'rgba(37, 99, 235, 0.06)',
            transition: 'all 340ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      ) : null}

      {/* Animated matte AI pointer */}
      <div
        style={{
          position: 'fixed',
          left: 0,
          top: 0,
          transform: `translate3d(${Math.round(cursor.x)}px, ${Math.round(cursor.y)}px, 0)`,
          transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
          display: 'inline-flex',
          alignItems: 'flex-start',
          gap: 6,
        }}
      >
        <div
          style={{
            width: 26,
            height: 26,
            borderRadius: 999,
            background: cursor.phase === 'done' ? '#16A34A' : '#2563EB',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: '2px solid #FFFFFF',
            boxShadow: '0 6px 18px rgba(9, 13, 22, 0.28)',
            transform: cursor.phase === 'pulse' ? 'scale(0.9)' : 'scale(1)',
            transition: 'transform 140ms ease, background 180ms ease',
          }}
        >
          {cursor.phase === 'done' ? (
            <CheckCircle2 size={14} strokeWidth={2.4} />
          ) : (
            <MousePointer2 size={13} strokeWidth={2.4} />
          )}
        </div>
        <div
          style={{
            marginTop: 14,
            padding: '5px 10px',
            borderRadius: 8,
            background: '#0F172A',
            color: '#F8FAFC',
            border: '1px solid rgba(255,255,255,0.16)',
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1.25,
            whiteSpace: 'nowrap',
            maxWidth: 260,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            boxShadow: '0 8px 20px rgba(9, 13, 22, 0.32)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Sparkles size={12} style={{ color: '#60A5FA', flexShrink: 0 }} />
          <span>{cursor.label}</span>
          {cursor.stepText ? (
            <span style={{ opacity: 0.65, fontVariantNumeric: 'tabular-nums' }}>{cursor.stepText}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

