import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Article, Connection, Group, Library, Question } from './lib/types';
import { saveLibrary, deletePdf, loadLibrary, remoteChanged, saveConflictCopy, saveLocalCopy, storageMode, syncPendingPdfs, ConflictError } from './lib/storage';
import { AuthNeeded, connectGoogle } from './lib/drive';
import { nowIso, today, uid } from './lib/util';
import { newQuestionSchedule } from './lib/srs';
import { fixMembership } from './lib/groups';

export type SaveState = 'saved' | 'saving' | 'error' | 'conflict' | 'auth';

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

function useStoreValue(initial: Library, pendingAtStart = false) {
  const [lib, setLib] = useState(initial);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [syncNote, setSyncNote] = useState('');
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(lib);
  const dirty = useRef(false);
  const busy = useRef(false);
  const edits = useRef(0); // conta edições, para não descartar nada que foi feito durante uma sincronização
  const localTimer = useRef<number | undefined>(undefined);
  const stateRef = useRef<SaveState>('saved');
  const setState = (s: SaveState) => {
    stateRef.current = s;
    setSaveState(s);
  };

  const flush = useCallback(async (opts: { force?: boolean } = {}) => {
    if (!dirty.current) return;
    if (busy.current) {
      // outra operação com o Drive em andamento: tenta de novo logo depois (a mudança não pode ficar parada)
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flushRef.current(), 700);
      return;
    }
    // conflito ou login expirado: espera a decisão da pessoa
    if (!opts.force && (stateRef.current === 'conflict' || stateRef.current === 'auth')) return;
    busy.current = true;
    dirty.current = false;
    setState('saving');
    try {
      await saveLibrary(latest.current, opts);
      setState(dirty.current ? 'saving' : 'saved');
    } catch (e) {
      dirty.current = true; // nada se perde: tenta de novo depois
      if (e instanceof ConflictError) setState('conflict');
      else if (e instanceof AuthNeeded) setState('auth');
      else {
        console.error(e);
        setState('error');
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void flushRef.current(), 30000);
      }
    } finally {
      busy.current = false;
    }
    if (dirty.current && stateRef.current === 'saving') {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flushRef.current(), 700);
    }
  }, []);
  const flushRef = useRef(flush);

  const update = useCallback(
    (fn: (l: Library) => Library) => {
      setLib((prev) => {
        const next = fn(prev);
        latest.current = next;
        return next;
      });
      dirty.current = true;
      edits.current++;
      // a cópia deste aparelho é gravada sempre, mesmo com a conexão do Google expirada ou em conflito
      window.clearTimeout(localTimer.current);
      localTimer.current = window.setTimeout(() => void saveLocalCopy(latest.current), 300);
      if (stateRef.current === 'conflict' || stateRef.current === 'auth') return;
      setState('saving');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 700);
    },
    [flush],
  );

  /** Troca a biblioteca inteira pela versão do Drive (gravada por outro aparelho). */
  const reloadFromStorage = useCallback(async () => {
    const before = edits.current;
    const fresh = await loadLibrary();
    if (edits.current !== before) {
      // houve edição enquanto a versão do Drive chegava: não descarta, pergunta
      await saveLocalCopy(latest.current);
      setState('conflict');
      return;
    }
    latest.current = fresh;
    dirty.current = false;
    setLib(fresh);
    setState('saved');
  }, []);

  /** No Drive: ao voltar para o app (ou a cada 2 min), busca o que outro aparelho gravou. */
  const checkRemote = useCallback(async () => {
    if (storageMode() !== 'drive' || busy.current || document.visibilityState !== 'visible' || !navigator.onLine) return;
    try {
      if (!(await remoteChanged())) return;
      if (dirty.current) {
        setState('conflict');
        return;
      }
      busy.current = true;
      await reloadFromStorage();
      setSyncNote('Atualizado com o que foi feito em outro aparelho');
      window.setTimeout(() => setSyncNote(''), 5000);
    } catch (e) {
      if (e instanceof AuthNeeded) setState('auth');
    } finally {
      busy.current = false;
    }
  }, [reloadFromStorage]);

  useEffect(() => {
    const onHide = () => {
      if (!dirty.current) return;
      window.clearTimeout(localTimer.current);
      void saveLocalCopy(latest.current);
      void flush();
    };
    const onVisible = () => {
      if (document.visibilityState === 'hidden') onHide();
      else void checkRemote();
    };
    const iv = window.setInterval(() => void checkRemote(), 120000);
    window.addEventListener('beforeunload', onHide);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(iv);
      window.removeEventListener('beforeunload', onHide);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [flush, checkRemote]);

  // abertura: manda ao Drive o que ficou pendente (feito sem internet) ou busca novidades de outro aparelho
  const started = useRef(false);
  useEffect(() => {
    if (started.current || storageMode() !== 'drive') return;
    started.current = true;
    if (pendingAtStart) {
      dirty.current = true;
      void flush();
    } else void checkRemote();
    void syncPendingPdfs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // a internet voltou: envia o que ficou guardado neste aparelho
  useEffect(() => {
    const on = () => {
      if (stateRef.current === 'auth' || stateRef.current === 'conflict') return;
      if (dirty.current) void flush();
      else void checkRemote();
      void syncPendingPdfs();
    };
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [flush, checkRemote]);

  const sync = useMemo(
    () => ({
      /** Login expirado: precisa ser chamado direto de um clique. */
      reconnect: async () => {
        await connectGoogle();
        setState(dirty.current ? 'saving' : 'saved');
        if (dirty.current) await flush({});
        else void checkRemote();
      },
      /** Conflito: grava a versão desta tela por cima da do outro aparelho. */
      keepMine: async () => {
        dirty.current = true;
        await flush({ force: true });
      },
      /** Conflito: guarda a versão desta tela nos backups e carrega a do outro aparelho. */
      useTheirs: async () => {
        busy.current = true;
        try {
          await saveConflictCopy(latest.current);
          await reloadFromStorage();
        } catch (e) {
          if (e instanceof AuthNeeded) setState('auth');
          else throw e;
        } finally {
          busy.current = false;
        }
      },
    }),
    [flush, checkRemote, reloadFromStorage],
  );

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

  return { lib, saveState, syncNote, ...sync, ...actions };
}

type Store = ReturnType<typeof useStoreValue>;
const Ctx = createContext<Store | null>(null);

export function StoreProvider({ initial, pendingAtStart, children }: { initial: Library; pendingAtStart?: boolean; children: ReactNode }) {
  const value = useStoreValue(initial, pendingAtStart);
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
