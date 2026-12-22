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
