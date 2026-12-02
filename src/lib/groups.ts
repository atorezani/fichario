import type { Article, Group } from './types';

/** Projetos em ordem de árvore (pais antes dos filhos, irmãos em ordem alfabética), com a profundidade. */
export function projectTree(projects: Group[]): { g: Group; depth: number }[] {
  const ids = new Set(projects.map((p) => p.id));
  const kids = new Map<string, Group[]>();
  for (const p of projects) {
    const parent = p.parentId && ids.has(p.parentId) ? p.parentId : '';
    kids.set(parent, [...(kids.get(parent) || []), p]);
  }
  for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const out: { g: Group; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string, depth: number) => {
    for (const g of kids.get(parent) || []) {
      if (seen.has(g.id)) continue;
      seen.add(g.id);
      out.push({ g, depth });
      walk(g.id, depth + 1);
    }
  };
  walk('', 0);
  return out;
}

export const childrenOf = (projects: Group[], id: string) => projects.filter((p) => p.parentId === id);

/** O próprio projeto e todos os subprojetos abaixo dele. */
export function descendants(projects: Group[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of projects) {
      if (p.parentId && out.has(p.parentId) && !out.has(p.id)) {
        out.add(p.id);
        grew = true;
      }
    }
  }
  return out;
}

export function pathOf(projects: Group[], id: string): Group[] {
  const out: Group[] = [];
  const seen = new Set<string>();
  let cur = projects.find((p) => p.id === id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.unshift(cur);
    cur = cur.parentId ? projects.find((p) => p.id === cur!.parentId) : undefined;
  }
  return out;
}

export const pathLabel = (projects: Group[], id: string) =>
  pathOf(projects, id)
    .map((g) => g.name)
    .join(' › ');

/** O artigo está no projeto (ou, com `withSub`, em algum subprojeto dele)? */
export function inProject(a: Article, projects: Group[], id: string, withSub = true) {
  if (!withSub) return a.projectIds.includes(id);
  const set = descendants(projects, id);
  return a.projectIds.some((p) => set.has(p));
}
