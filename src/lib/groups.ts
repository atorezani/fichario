import type { Article, Group, Library } from './types';

export const byName = (a: Group, b: Group) => a.name.localeCompare(b.name, 'pt-BR');

export const sortedProjects = (lib: Pick<Library, 'projects'>) => [...lib.projects].sort(byName);

/** Temas de um projeto (ou, com `null`, os temas gerais, sem projeto). */
export const themesOf = (themes: Group[], projectId: string | null) =>
  themes.filter((t) => (t.projectId || null) === projectId).sort(byName);

export function themeLabel(lib: Pick<Library, 'projects'>, t: Group) {
  const p = t.projectId ? lib.projects.find((x) => x.id === t.projectId) : undefined;
  return p ? `${p.name} › ${t.name}` : t.name;
}

export const inProject = (a: Article, id: string) => a.projectIds.includes(id);

/** Garante que o artigo esteja nos projetos dos temas que ele tem. */
export function fixMembership<T extends Pick<Article, 'projectIds' | 'themeIds'>>(a: T, themes: Group[]): T {
  const need = a.themeIds.map((id) => themes.find((t) => t.id === id)?.projectId).filter((p): p is string => !!p && !a.projectIds.includes(p));
  return need.length ? { ...a, projectIds: [...new Set([...a.projectIds, ...need])] } : a;
}

/**
 * Versões anteriores tinham projetos com subprojetos (como as pastas do Zotero).
 * Agora: a pasta de cima é o projeto e as subpastas viram temas dentro dele.
 */
export function migrateProjectHierarchy(lib: Library): Library {
  const byId = new Map(lib.projects.map((p) => [p.id, p]));
  const pathOf = (p: Group) => {
    const out: Group[] = [p];
    const seen = new Set([p.id]);
    let cur = p;
    while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.parentId)) {
      cur = byId.get(cur.parentId)!;
      seen.add(cur.id);
      out.unshift(cur);
    }
    return out;
  };
  const sub = lib.projects.filter((p) => p.parentId && byId.has(p.parentId));
  if (!sub.length && !lib.projects.some((p) => p.parentId)) return lib;
  const rootOf = new Map<string, string>();
  const newThemes: Group[] = [];
  for (const p of sub) {
    const path = pathOf(p);
    rootOf.set(p.id, path[0].id);
    newThemes.push({
      id: p.id,
      name: path.slice(1).map((g) => g.name).join(' › '),
      description: p.description,
      color: p.color,
      createdAt: p.createdAt,
      projectId: path[0].id,
    });
  }
  const projects = lib.projects.filter((p) => !rootOf.has(p.id)).map(({ parentId: _drop, ...p }) => p as Group);
  return {
    ...lib,
    projects,
    themes: [...lib.themes, ...newThemes],
    articles: lib.articles.map((a) => {
      if (!a.projectIds.some((id) => rootOf.has(id))) return a;
      const proj = new Set<string>();
      const th = new Set(a.themeIds);
      for (const id of a.projectIds) {
        if (rootOf.has(id)) {
          proj.add(rootOf.get(id)!);
          th.add(id);
        } else proj.add(id);
      }
      return { ...a, projectIds: [...proj], themeIds: [...th] };
    }),
  };
}
