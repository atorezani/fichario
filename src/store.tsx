import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Article, Connection, Group, Library, Question } from './lib/types';
import { saveLibrary, deletePdf } from './lib/storage';
import { nowIso, today, uid } from './lib/util';
import { newQuestionSchedule } from './lib/srs';
import { fixMembership } from './lib/groups';

type SaveState = 'saved' | 'saving' | 'error';

export function newArticle(partial: Partial<Article> = {}): Article {
  const t = nowIso();
  return {
    id: uid(),
    createdAt: t,
    updatedAt: t,
    title: '',
    authors: [],
    year: '',
    journal: '',
    volume: '',
    issue: '',
    pages: '',
    doi: '',
    url: '',
    abstract: '',
    projectIds: [],
    themeIds: [],
    status: 'para-ler',
    favorite: false,
    fichamento: {},
    checklist: {},
    notes: [],
    highlights: [],
    ...partial,
  };
}

function useStoreValue(initial: Library) {
  const [lib, setLib] = useState(initial);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(lib);
  const dirty = useRef(false);

  const flush = useCallback(async () => {
    if (!dirty.current) return;
    dirty.current = false;
    setSaveState('saving');
    try {
      await saveLibrary(latest.current);
      setSaveState(dirty.current ? 'saving' : 'saved');
    } catch (e) {
      console.error(e);
      setSaveState('error');
    }
  }, []);

  const update = useCallback(
    (fn: (l: Library) => Library) => {
      setLib((prev) => {
        const next = fn(prev);
        latest.current = next;
        return next;
      });
      dirty.current = true;
      setSaveState('saving');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 700);
    },
    [flush],
  );

  useEffect(() => {
    const onHide = () => {
      if (dirty.current) void flush();
    };
    window.addEventListener('beforeunload', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('beforeunload', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flush]);

  const actions = useMemo(
    () => ({
      update,
      setUserName: (userName: string) => update((l) => ({ ...l, settings: { ...l.settings, userName } })),
      addArticle: (a: Article) => update((l) => ({ ...l, articles: [a, ...l.articles] })),
      updateArticle: (id: string, patch: Partial<Article> | ((a: Article) => Partial<Article>), touch = true) =>
        update((l) => ({
          ...l,
          articles: l.articles.map((a) =>
            a.id === id ? fixMembership({ ...a, ...(typeof patch === 'function' ? patch(a) : patch), ...(touch ? { updatedAt: nowIso() } : {}) }, l.themes) : a,
          ),
        })),
      updateArticles: (ids: Set<string>, fn: (a: Article) => Partial<Article>) =>
        update((l) => ({ ...l, articles: l.articles.map((a) => (ids.has(a.id) ? fixMembership({ ...a, ...fn(a), updatedAt: nowIso() }, l.themes) : a)) })),
      deleteArticle: (id: string) =>
        update((l) => {
          const a = l.articles.find((x) => x.id === id);
          if (a?.pdfFile) void deletePdf(a.pdfFile);
          return {
            ...l,
            articles: l.articles.filter((x) => x.id !== id),
            connections: l.connections.filter((c) => c.from !== id && c.to !== id),
            questions: l.questions.filter((q) => q.articleId !== id),
          };
        }),
      addGroup: (kind: 'projects' | 'themes', g: Omit<Group, 'id' | 'createdAt'>) => {
        const group: Group = { ...g, id: uid(), createdAt: nowIso() };
        update((l) => ({ ...l, [kind]: [...l[kind], group] }));
        return group;
      },
      updateGroup: (kind: 'projects' | 'themes', id: string, patch: Partial<Group>) =>
        update((l) => {
          const next = { ...l, [kind]: l[kind].map((g) => (g.id === id ? { ...g, ...patch } : g)) };
          // tema trocou de projeto → os artigos dele entram no novo projeto
          return kind === 'themes' ? { ...next, articles: next.articles.map((a) => fixMembership(a, next.themes)) } : next;
        }),
      deleteGroup: (kind: 'projects' | 'themes', id: string) =>
        update((l) => {
          const field = kind === 'projects' ? 'projectIds' : 'themeIds';
          return {
            ...l,
            [kind]: l[kind].filter((g) => g.id !== id),
            // temas do projeto excluído viram temas gerais
            ...(kind === 'projects' ? { themes: l.themes.map((t) => (t.projectId === id ? { ...t, projectId: undefined } : t)) } : {}),
            articles: l.articles.map((a) => (a[field].includes(id) ? { ...a, [field]: a[field].filter((x) => x !== id) } : a)),
          };
        }),
      addConnection: (c: Omit<Connection, 'id' | 'createdAt'>) =>
        update((l) => ({ ...l, connections: [...l.connections, { ...c, id: uid(), createdAt: nowIso() }] })),
      deleteConnection: (id: string) => update((l) => ({ ...l, connections: l.connections.filter((c) => c.id !== id) })),
      addQuestion: (articleId: string, prompt: string, answer: string) =>
        update((l) => ({
          ...l,
          questions: [...l.questions, { id: uid(), articleId, prompt, answer, createdAt: nowIso(), ...newQuestionSchedule() }],
        })),
      updateQuestion: (id: string, patch: Partial<Question>) =>
        update((l) => ({ ...l, questions: l.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) })),
      deleteQuestion: (id: string) => update((l) => ({ ...l, questions: l.questions.filter((q) => q.id !== id) })),
      logReview: () => update((l) => ({ ...l, reviewLog: { ...l.reviewLog, [today()]: (l.reviewLog[today()] || 0) + 1 } })),
    }),
    [update],
  );

  return { lib, saveState, ...actions };
}

type Store = ReturnType<typeof useStoreValue>;
const Ctx = createContext<Store | null>(null);

export function StoreProvider({ initial, children }: { initial: Library; children: ReactNode }) {
  const value = useStoreValue(initial);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('Store ausente');
  return s;
}

/* ---------------- Navegação por hash ---------------- */

export interface Route {
  view: string;
  id?: string;
  tab?: string;
  params: URLSearchParams;
}

function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query] = h.split('?');
  const [view = 'inicio', id, tab] = path.split('/').map(decodeURIComponent);
  return { view: view || 'inicio', id, tab, params: new URLSearchParams(query || '') };
}

export function useRoute() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const navigate = (path: string) => {
  location.hash = '#/' + path.replace(/^\//, '');
};
