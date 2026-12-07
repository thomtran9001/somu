import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { translate, type Lang } from '@cs/shared/i18n';

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (vi: string) => string;
}
const Ctx = createContext<I18n>({ lang: 'vi', setLang: () => {}, t: (s) => s });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('cs_lang') as Lang) || 'vi');
  const setLang = useCallback((l: Lang) => {
    localStorage.setItem('cs_lang', l);
    setLangState(l);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const t = useCallback((vi: string) => translate(lang, vi), [lang]);
  return <Ctx.Provider value={{ lang, setLang, t }}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
export const useT = () => useContext(Ctx).t;
