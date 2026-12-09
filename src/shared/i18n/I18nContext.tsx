import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppLanguage,
  SUPPORTED_LANGUAGES,
  getLocaleForLang,
  normalizeLang,
  translateUiText,
} from './translateEngine';

export const LANG_STORAGE_KEY = 'bis_app_lang';
export const LANG_CHANGE_EVENT = 'bis:app-language-changed';

interface I18nContextValue {
  lang: AppLanguage;
  locale: string;
  setLang: (next: AppLanguage | string) => void;
  t: (uzText: string) => string;
  languages: typeof SUPPORTED_LANGUAGES;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'uz',
  locale: 'uz-UZ',
  setLang: () => {},
  t: (uzText: string) => uzText,
  languages: SUPPORTED_LANGUAGES,
});

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEXTAREA',
  'CODE',
  'PRE',
  'SVG',
  'PATH',
  'IFRAME',
]);

const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'] as const;

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (
    el.closest(
      '[data-no-translate="true"], [contenteditable="true"], .tg-msg-text, .msg-text, .ai-msg-prose, .js-teacher-name, .header-teacher-name'
    )
  ) {
    return true;
  }
  return false;
}

function readInitialLanguage(): AppLanguage {
  try {
    if (typeof window !== 'undefined') {
      return normalizeLang(localStorage.getItem(LANG_STORAGE_KEY));
    }
  } catch {
    // ignore storage failures
  }
  return 'uz';
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(readInitialLanguage);

  // Lossless WeakMaps store canonical original Uzbek text/attributes so switching uz <-> en <-> ru
  // never loses the original Uzbek copy or breaks React reconciliation.
  const originalTextMapRef = useRef(new WeakMap<Text, string>());
  const lastAppliedTextMapRef = useRef(new WeakMap<Text, string>());
  const originalAttrMapRef = useRef(new WeakMap<Element, Record<string, string>>());
  const lastAppliedAttrMapRef = useRef(new WeakMap<Element, Record<string, string>>());
  const langRef = useRef<AppLanguage>(lang);
  langRef.current = lang;

  const setLang = useCallback((nextRaw: AppLanguage | string) => {
    const next = normalizeLang(nextRaw);
    setLangState((prev) => {
      if (prev === next) return prev;
      try {
        localStorage.setItem(LANG_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(LANG_CHANGE_EVENT, { detail: { lang: next } }));
      }
      return next;
    });
  }, []);

  // Listen for external language updates (e.g., from PlatformContext hydration or CabinetScreen)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onExternalLang = (ev: Event) => {
      const custom = ev as CustomEvent<{ lang?: string }>;
      if (!custom?.detail?.lang) return;
      const next = normalizeLang(custom.detail.lang);
      setLangState((prev) => (prev === next ? prev : next));
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === LANG_STORAGE_KEY && ev.newValue) {
        const next = normalizeLang(ev.newValue);
        setLangState((prev) => (prev === next ? prev : next));
      }
    };
    window.addEventListener(LANG_CHANGE_EVENT, onExternalLang);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LANG_CHANGE_EVENT, onExternalLang);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Sync <html lang> and document.title
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang;
    document.title = translateUiText('BIS Ustoz Platformasi', lang);
  }, [lang]);

  // React-safe live DOM translator for complete trilingual coverage across all screens & modals
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const root = document.getElementById('root') || document.body;
    if (!root) return undefined;

    const origTextMap = originalTextMapRef.current;
    const appliedTextMap = lastAppliedTextMapRef.current;
    const origAttrMap = originalAttrMapRef.current;
    const appliedAttrMap = lastAppliedAttrMapRef.current;

    const processTextNode = (node: Text, activeLang: AppLanguage) => {
      const parent = node.parentElement;
      if (shouldSkipElement(parent)) return;

      const currentVal = node.nodeValue || '';
      if (!currentVal.trim()) return;

      const lastApplied = appliedTextMap.get(node);
      let baseText = origTextMap.get(node);

      if (baseText === undefined || (lastApplied !== undefined && currentVal !== lastApplied)) {
        // First encounter or React updated this text node to a fresh source string
        baseText = currentVal;
        origTextMap.set(node, baseText);
      }

      const targetVal = activeLang === 'uz' ? baseText : translateUiText(baseText, activeLang);
      if (currentVal !== targetVal) {
        node.nodeValue = targetVal;
      }
      appliedTextMap.set(node, targetVal);
    };

    const processElementAttrs = (el: Element, activeLang: AppLanguage) => {
      if (shouldSkipElement(el)) return;
      for (const attr of TRANSLATABLE_ATTRS) {
        if (!el.hasAttribute(attr)) continue;
        const currentVal = el.getAttribute(attr) || '';
        if (!currentVal.trim()) continue;

        let origRec = origAttrMap.get(el);
        if (!origRec) {
          origRec = {};
          origAttrMap.set(el, origRec);
        }
        let appliedRec = appliedAttrMap.get(el);
        if (!appliedRec) {
          appliedRec = {};
          appliedAttrMap.set(el, appliedRec);
        }

        if (
          origRec[attr] === undefined ||
          (appliedRec[attr] !== undefined && currentVal !== appliedRec[attr])
        ) {
          origRec[attr] = currentVal;
        }

        const baseVal = origRec[attr];
        const targetVal = activeLang === 'uz' ? baseVal : translateUiText(baseVal, activeLang);
        if (currentVal !== targetVal) {
          el.setAttribute(attr, targetVal);
        }
        appliedRec[attr] = targetVal;
      }
    };

    const walkSubtree = (target: Node, activeLang: AppLanguage) => {
      if (target.nodeType === Node.TEXT_NODE) {
        processTextNode(target as Text, activeLang);
        return;
      }
      if (target.nodeType !== Node.ELEMENT_NODE) return;
      const el = target as Element;
      if (shouldSkipElement(el)) return;

      processElementAttrs(el, activeLang);

      const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      let current = walker.nextNode();
      while (current) {
        if (current.nodeType === Node.TEXT_NODE) {
          processTextNode(current as Text, activeLang);
        } else if (current.nodeType === Node.ELEMENT_NODE) {
          processElementAttrs(current as Element, activeLang);
        }
        current = walker.nextNode();
      }
    };

    // Translate full document.body (includes portals like FullscreenClassroomReader & Modals)
    walkSubtree(document.body, lang);

    if (lang === 'uz') {
      return undefined;
    }

    let rafId = 0;
    const pendingNodes = new Set<Node>();

    const flush = () => {
      rafId = 0;
      const activeLang = langRef.current;
      pendingNodes.forEach((n) => {
        if (document.body.contains(n)) {
          walkSubtree(n, activeLang);
        }
      });
      pendingNodes.clear();
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData' && m.target) {
          pendingNodes.add(m.target);
        } else if (m.type === 'attributes' && m.target) {
          pendingNodes.add(m.target);
        } else if (m.type === 'childList') {
          m.addedNodes.forEach((node) => pendingNodes.add(node));
        }
      }
      if (!rafId && pendingNodes.size > 0) {
        rafId = window.requestAnimationFrame(flush);
      }
    });

    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'title', 'aria-label'],
    });

    return () => {
      observer.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [lang]);

  const t = useCallback(
    (uzText: string) => translateUiText(uzText, lang),
    [lang]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      locale: getLocaleForLang(lang),
      setLang,
      t,
      languages: SUPPORTED_LANGUAGES,
    }),
    [lang, setLang, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
