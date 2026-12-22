import type { Library } from './types';

/**
 * Traz de um backup o que falta na biblioteca atual, sem apagar nada:
 * artigos, projetos, temas, conexões e perguntas que não existem mais são adicionados de volta;
 * artigos que existem nos dois ficam com a versão editada por último.
 */
export function mergeFromBackup(current: Library, backup: Library) {
  const byId = <T extends { id: string }>(xs: T[]) => new Set(xs.map((x) => x.id));
  const missing = <T extends { id: string }>(cur: T[], bak: T[]) => {
    const have = byId(cur);
    return bak.filter((x) => !have.has(x.id));
  };
  const addArticles = missing(current.articles, backup.articles);
  const bakArticles = new Map(backup.articles.map((a) => [a.id, a]));
  let newer = 0;
  const articles = current.articles.map((a) => {
    const b = bakArticles.get(a.id);
    if (b && (b.updatedAt || '') > (a.updatedAt || '')) {
      newer++;
      return b;
    }
    return a;
  });
  const projects = missing(current.projects, backup.projects);
  const themes = missing(current.themes, backup.themes);
  const connections = missing(current.connections, backup.connections);
  const questions = missing(current.questions, backup.questions);
  const lib: Library = {
    ...current,
    articles: [...addArticles, ...articles],
    projects: [...current.projects, ...projects],
    themes: [...current.themes, ...themes],
    connections: [...current.connections, ...connections],
    questions: [...current.questions, ...questions],
  };
  const summary = { articles: addArticles.length, newer, projects: projects.length, themes: themes.length, connections: connections.length, questions: questions.length };
  const total = Object.values(summary).reduce((s, n) => s + n, 0);
  return { lib, summary, total };
}

/* ======================================================================
 * Junção automática entre aparelhos (merge de 3 vias)
 *
 * base   = a última versão que os dois aparelhos tinham em comum
 * mine   = a versão deste aparelho
 * theirs = a versão que outro aparelho gravou no Drive
 *
 * Regra geral, campo a campo: se só um lado mudou, vale essa mudança.
 * Listas com id (artigos, notas, marcações, temas…) são juntadas item a item:
 * novos dos dois lados entram; excluído de um lado e editado do outro é mantido.
 * Se o MESMO campo mudou nos dois lados, fica a versão editada por último e,
 * se for texto de um artigo, a outra fica registrada para a pessoa conferir.
 * ==================================================================== */

export interface FieldConflict {
  articleId: string;
  path: string[];
  kept: string;
  other: string;
}

type Any = unknown;
type Obj = Record<string, Any>;
const isObj = (v: Any): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a: Any, b: Any) => JSON.stringify(a) === JSON.stringify(b);
const isIdList = (v: Any): v is { id: string }[] => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && typeof x.id === 'string');

/** Campos que se resolvem sem aviso quando os dois lados mudam. */
function autoResolve(key: string, m: Any, t: Any): { ok: true; v: Any } | { ok: false } {
  switch (key) {
    case 'updatedAt':
    case 'openedAt':
    case 'deletedAt':
      return { ok: true, v: String(m ?? '') > String(t ?? '') ? m : t };
    case 'readingSeconds':
    case 'maxPage':
    case 'numPages':
      return { ok: true, v: Math.max(Number(m) || 0, Number(t) || 0) };
    case 'readPages':
      return { ok: true, v: [...new Set([...((m as number[]) || []), ...((t as number[]) || [])])].sort((a, b) => a - b) };
    default:
      return { ok: false };
  }
}

interface Ctx {
  conflicts: FieldConflict[];
  articleId?: string;
  /** true: em empate de campo, fica a versão deste aparelho */
  preferMine: boolean;
}

function mergeValue(key: string, b: Any, m: Any, t: Any, path: string[], ctx: Ctx): Any {
  if (same(m, t)) return m;
  if (b !== undefined || (m !== undefined && t !== undefined)) {
    if (same(m, b)) return t;
    if (same(t, b)) return m;
  } else {
    // sem base: o que existe de um lado só é novo
    if (m === undefined) return t;
    if (t === undefined) return m;
  }
  // os dois lados mudaram
  const auto = autoResolve(key, m, t);
  if (auto.ok) return auto.v;
  if (isObj(m) && isObj(t)) return mergeObject(isObj(b) ? b : undefined, m, t, path, ctx);
  if ((isIdList(m) || isIdList(t)) && Array.isArray(m) && Array.isArray(t)) return mergeList(Array.isArray(b) ? (b as { id: string }[]) : undefined, m as { id: string }[], t as { id: string }[], path, ctx, false);
  const kept = ctx.preferMine ? m : t;
  const other = ctx.preferMine ? t : m;
  if (ctx.articleId && (typeof kept === 'string' || typeof other === 'string') && String(kept ?? '').trim() !== String(other ?? '').trim())
    ctx.conflicts.push({ articleId: ctx.articleId, path, kept: String(kept ?? ''), other: String(other ?? '') });
  return kept;
}

function mergeObject(b: Obj | undefined, m: Obj, t: Obj, path: string[], ctx: Ctx): Obj {
  const out: Obj = {};
  for (const k of new Set([...Object.keys(m), ...Object.keys(t), ...Object.keys(b || {})])) {
    const v = mergeValue(k, b?.[k], m[k], t[k], [...path, k], ctx);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** Junta listas de itens com id. `isArticles`: cada artigo decide os empates pela própria data de edição. */
function mergeList<T extends { id: string }>(b: T[] | undefined, m: T[], t: T[], path: string[], ctx: Ctx, isArticles: boolean): T[] {
  const B = new Map((b || []).map((x) => [x.id, x]));
  const M = new Map(m.map((x) => [x.id, x]));
  const T = new Map(t.map((x) => [x.id, x]));
  const one = (id: string): T | undefined => {
    const bi = B.get(id);
    const mi = M.get(id);
    const ti = T.get(id);
    if (mi && ti) {
      const sub: Ctx = isArticles
        ? { conflicts: ctx.conflicts, articleId: id, preferMine: String((mi as Obj).updatedAt ?? '') >= String((ti as Obj).updatedAt ?? '') }
        : ctx;
      return mergeObject(bi as Obj | undefined, mi as Obj, ti as Obj, isArticles ? [] : [...path, id], sub) as T;
    }
    const only = mi ?? ti!;
    // existia na base e um lado excluiu: some, a não ser que o outro lado tenha editado (aí é mantido)
    if (bi && same(only, bi)) return undefined;
    return only;
  };
  const out: T[] = [];
  const seen = new Set<string>();
  // itens novos deste aparelho primeiro (artigos novos aparecem no topo), depois a ordem do outro aparelho
  for (const x of m) if (!T.has(x.id) && !B.has(x.id)) {
    const v = one(x.id);
    if (v) out.push(v);
    seen.add(x.id);
  }
  for (const x of [...t, ...m]) {
    if (seen.has(x.id)) continue;
    seen.add(x.id);
    const v = one(x.id);
    if (v) out.push(v);
  }
  return out;
}

/**
 * Junta as mudanças de dois aparelhos. `base` pode faltar (primeira sincronização depois desta versão):
 * nesse caso nada é excluído — tudo o que existe em qualquer lado é mantido.
 */
export function mergeLibraries(base: Library | null, mine: Library, theirs: Library): { lib: Library; conflicts: FieldConflict[] } {
  const ctx: Ctx = { conflicts: [], preferMine: true };
  const listKeys = ['articles', 'projects', 'themes', 'connections', 'questions', 'trash', 'mergeNotices'] as const;
  const out = mergeObject(
    base ? (Object.fromEntries(Object.entries(base).filter(([k]) => !(listKeys as readonly string[]).includes(k))) as Obj) : undefined,
    Object.fromEntries(Object.entries(mine).filter(([k]) => !(listKeys as readonly string[]).includes(k))) as Obj,
    Object.fromEntries(Object.entries(theirs).filter(([k]) => !(listKeys as readonly string[]).includes(k))) as Obj,
    [],
    ctx,
  ) as unknown as Library;
  // registro de revisões do dia: soma não faz sentido, fica o maior
  const rl: Record<string, number> = { ...(theirs.reviewLog || {}) };
  for (const [d, n] of Object.entries(mine.reviewLog || {})) rl[d] = Math.max(rl[d] || 0, n);
  out.reviewLog = rl;
  for (const k of listKeys) {
    const b = base ? ((base[k] as { id: string }[] | undefined) ?? []) : undefined;
    (out as unknown as Obj)[k] = mergeList(b, (mine[k] as { id: string }[] | undefined) ?? [], (theirs[k] as { id: string }[] | undefined) ?? [], [k], ctx, k === 'articles');
  }
  // excluído num aparelho e editado no outro: o artigo continua na biblioteca e sai da lixeira
  const alive = new Set(out.articles.map((a) => a.id).concat(out.projects.map((g) => g.id), out.themes.map((g) => g.id)));
  out.trash = (out.trash || []).filter((x) => !alive.has(x.id));
  return { lib: out, conflicts: ctx.conflicts };
}
