import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { I18nParams, MessageRef } from '../errors';
import { en } from './en';
import { zh } from './zh';
import type { Dictionary } from './zh';

export type { I18nParams, MessageRef };

export type Lang = 'zh-CN' | 'en-US';

export const LANG_STORAGE_KEY = 'citeflow_lang';
export const DEFAULT_LANG: Lang = 'zh-CN';

const DICTS: Record<Lang, Dictionary> = { 'zh-CN': zh, 'en-US': en };

function lookup(dict: Dictionary, key: string): string | undefined {
  let cur: unknown = dict;
  for (const part of key.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === 'string' ? cur : undefined;
}

function interpolate(template: string, params?: I18nParams): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
    const value = params[name];
    if (value == null) return '';
    return Array.isArray(value) ? value.join(', ') : String(value);
  });
}

/** Pure translator usable outside React (fallback: zh dictionary, then the key itself). */
export function translate(lang: Lang, key: string, params?: I18nParams): string {
  const template = lookup(DICTS[lang], key) ?? lookup(zh, key) ?? key;
  return interpolate(template, params);
}

export function readStoredLang(): Lang {
  try {
    const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (stored === 'zh-CN' || stored === 'en-US') return stored;
  } catch {
    // Storage may be unavailable (private mode); fall back to the default language.
  }
  return DEFAULT_LANG;
}

export function getDictionary(lang: Lang): Dictionary {
  return DICTS[lang];
}

export { buildCsvLabels } from './format';

export interface I18nContextValue {
  lang: Lang;
  setLang(lang: Lang): void;
  toggleLang(): void;
  t(key: string, params?: I18nParams): string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }): JSX.Element {
  const [lang, setLangState] = useState<Lang>(() => readStoredLang());

  useEffect(() => {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Ignore storage failures; language still applies for the current session.
    }
    document.documentElement.lang = lang;
    document.title = translate(lang, 'meta.title');
  }, [lang]);

  const setLang = useCallback((next: Lang) => setLangState(next), []);
  const toggleLang = useCallback(() => setLangState((prev) => (prev === 'zh-CN' ? 'en-US' : 'zh-CN')), []);
  const t = useCallback((key: string, params?: I18nParams) => translate(lang, key, params), [lang]);

  const value = useMemo<I18nContextValue>(
    () => ({ lang, setLang, toggleLang, t }),
    [lang, setLang, toggleLang, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
