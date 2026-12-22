import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRASH_DAYS, type Article, type Connection, type Group, type Library, type Question, type TrashItem } from './lib/types';
import { saveLibrary, deletePdf, loadLibrary, remoteChanged, saveConflictCopy, saveLocalCopy, storageMode, syncPendingPdfs, fetchRemote, readBase, adoptRemote, ConflictError } from './lib/storage';
import { mergeLibraries, type FieldConflict } from './lib/merge';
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

/** Registra os campos editados nos dois aparelhos (um aviso por campo, o mais recente). */
function withNotices(lib: Library, conflicts: FieldConflict[]): Library {
  const at = nowIso();
  const key = (n: { articleId: string; path: string[] }) => n.articleId + '|' + n.path.join('/');
  const fresh = new Set(conflicts.map(key));
  return {
    ...lib,
    mergeNotices: [...(lib.mergeNotices || []).filter((n) => !fresh.has(key(n))), ...conflicts.map((c) => ({ ...c, id: uid(), at }))],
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
  const noteTimer = useRef<number | undefined>(undefined);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const actionsRef = useRef<any>(null);
  const edits = useRef(0); // conta edições, para não descartar nada que foi feito durante uma sincronização
  const localTimer = useRef<number | undefined>(undefined);
  const stateRef = useRef<SaveState>('saved');
  const setState = (s: SaveState) => {
    stateRef.current = s;
    setSaveState(s);
  };

  const showNote = (msg: string, ms = 6000) => {
    setSyncNote(msg);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setSyncNote(''), ms);
  };

  /**
   * Outro aparelho gravou no Drive: junta as mudanças dele com as daqui (sem perguntar) e grava o resultado.
   * Se não há nada novo aqui, simplesmente passa a usar a versão do Drive.
   */
  const mergeWithRemote = useCallback(async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const remote = await fetchRemote();
      if (!remote) return; // o arquivo sumiu do Drive: o próximo salvamento recria
      const base = await readBase();
      // daqui até aplicar não há espera: nenhuma edição fica de fora
      const mine = latest.current;
      const { lib: mergedRaw, conflicts } = mergeLibraries(base, mine, remote.lib);
      const merged = conflicts.length ? withNotices(mergedRaw, conflicts) : mergedRaw;
      const cameFromRemote = JSON.stringify(merged) !== JSON.stringify(mine);
      latest.current = merged;
      if (cameFromRemote) setLib(merged);
      const seq = edits.current;
      if (conflicts.length) await saveConflictCopy(mine).catch(() => {});
      if (JSON.stringify(merged) === JSON.stringify(remote.lib)) {
        await adoptRemote(remote.txt, remote.version);
        if (edits.current === seq) dirty.current = false;
      } else {
        try {
          await saveLibrary(merged, { expectedVersion: remote.version });
          if (edits.current === seq) dirty.current = false;
        } catch (e) {
          if (e instanceof ConflictError) continue; // o outro aparelho gravou de novo no meio: junta outra vez
          throw e;
        }
      }
      if (cameFromRemote)
        showNote(
          conflicts.length
            ? `Juntado com o que foi feito em outro aparelho · ${conflicts.length === 1 ? '1 campo foi editado' : `${conflicts.length} campos foram editados`} nos dois — veja o aviso no artigo`
            : 'Juntado com o que foi feito em outro aparelho',
          conflicts.length ? 12000 : 5000,
        );
      return;
    }
    throw new ConflictError();
  }, []);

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
      try {
        await saveLibrary(latest.current, opts);
      } catch (e) {
        if (!(e instanceof ConflictError)) throw e;
        dirty.current = true;
        await mergeWithRemote(); // outro aparelho gravou antes: junta em vez de perguntar
      }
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
  }, [mergeWithRemote]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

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
      if (!(await remoteChanged()) || busy.current) return;
      busy.current = true;
      await mergeWithRemote();
      setState(dirty.current ? 'saving' : 'saved');
    } catch (e) {
      if (e instanceof AuthNeeded) setState('auth');
      else if (e instanceof ConflictError) setState('conflict');
    } finally {
      busy.current = false;
    }
  }, [mergeWithRemote]);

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

  // itens na lixeira há mais de 30 dias são excluídos de vez
  useEffect(() => {
    const limit = new Date(Date.now() - TRASH_DAYS * 864e5).toISOString();
    const old = (latest.current.trash || []).filter((t) => t.deletedAt < limit).map((t) => t.id);
    if (old.length) actionsRef.current?.purgeFromTrash(old);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      /** Vai para a lixeira (30 dias), com as conexões e perguntas dele. O PDF só é apagado ao esvaziar. */
      deleteArticle: (id: string) =>
        update((l) => {
          const a = l.articles.find((x) => x.id === id);
          if (!a) return l;
          const item: TrashItem = {
            id,
            kind: 'article',
            deletedAt: nowIso(),
            article: a,
            connections: l.connections.filter((c) => c.from === id || c.to === id),
            questions: l.questions.filter((q) => q.articleId === id),
          };
          return {
            ...l,
            articles: l.articles.filter((x) => x.id !== id),
            connections: l.connections.filter((c) => c.from !== id && c.to !== id),
            questions: l.questions.filter((q) => q.articleId !== id),
            trash: [item, ...(l.trash || []).filter((t) => t.id !== id)],
          };
        }),
      restoreFromTrash: (id: string) =>
        update((l) => {
          const item = (l.trash || []).find((t) => t.id === id);
          if (!item) return l;
          const trash = (l.trash || []).filter((t) => t.id !== id);
          if (item.kind === 'article') {
            if (l.articles.some((a) => a.id === id)) return { ...l, trash };
            const projIds = new Set(l.projects.map((g) => g.id));
            const themeIds = new Set(l.themes.map((g) => g.id));
            const a = fixMembership(
              { ...item.article, projectIds: item.article.projectIds.filter((x) => projIds.has(x)), themeIds: item.article.themeIds.filter((x) => themeIds.has(x)) },
              l.themes,
            );
            const ids = new Set([...l.articles.map((x) => x.id), id]);
            const haveC = new Set(l.connections.map((c) => c.id));
            const haveQ = new Set(l.questions.map((q) => q.id));
            return {
              ...l,
              trash,
              articles: [a, ...l.articles],
              connections: [...l.connections, ...item.connections.filter((c) => !haveC.has(c.id) && ids.has(c.from) && ids.has(c.to))],
              questions: [...l.questions, ...item.questions.filter((q) => !haveQ.has(q.id))],
            };
          }
          const kind = item.kind === 'project' ? 'projects' : 'themes';
          if (l[kind].some((g) => g.id === id)) return { ...l, trash };
          const field = kind === 'projects' ? 'projectIds' : 'themeIds';
          const members = new Set(item.articleIds);
          const back = new Set(item.themeIds || []);
          const next: Library = {
            ...l,
            trash,
            [kind]: [...l[kind], item.group],
            ...(kind === 'projects' ? { themes: l.themes.map((t) => (back.has(t.id) && !t.projectId ? { ...t, projectId: id } : t)) } : {}),
          };
          return {
            ...next,
            articles: next.articles.map((a) => (members.has(a.id) && !a[field].includes(id) ? fixMembership({ ...a, [field]: [...a[field], id] }, next.themes) : a)),
          };
        }),
      /** Exclui de vez (e apaga o PDF, se nenhum outro artigo usa o mesmo arquivo). */
      purgeFromTrash: (ids: string[] | 'tudo') =>
        update((l) => {
          const all = l.trash || [];
          const gone = ids === 'tudo' ? all : all.filter((t) => ids.includes(t.id));
          const inUse = new Set(l.articles.map((a) => a.pdfFile).filter(Boolean));
          for (const t of gone) if (t.kind === 'article' && t.article.pdfFile && !inUse.has(t.article.pdfFile)) void deletePdf(t.article.pdfFile);
          const goneIds = new Set(gone.map((t) => t.id));
          return { ...l, trash: all.filter((t) => !goneIds.has(t.id)) };
        }),
      dismissNotice: (id: string) => update((l) => ({ ...l, mergeNotices: (l.mergeNotices || []).filter((n) => n.id !== id) })),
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
          const g = l[kind].find((x) => x.id === id);
          const item: TrashItem | null = g
            ? {
                id,
                kind: kind === 'projects' ? 'project' : 'theme',
                deletedAt: nowIso(),
                group: g,
                articleIds: l.articles.filter((a) => a[field].includes(id)).map((a) => a.id),
                ...(kind === 'projects' ? { themeIds: l.themes.filter((t) => t.projectId === id).map((t) => t.id) } : {}),
              }
            : null;
          return {
            ...l,
            trash: item ? [item, ...(l.trash || []).filter((t) => t.id !== id)] : l.trash,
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

  actionsRef.current = actions;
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
