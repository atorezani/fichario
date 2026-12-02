import { useMemo, useState } from 'react';
import { Library as LibIcon, Plus, Star } from 'lucide-react';
import { ArticleRow, Empty } from './ui';
import { STATUS_LABEL, type Status } from '../lib/types';
import { fichamentoCompletion, normalize, shortAuthors } from '../lib/util';
import { navigate, useStore, type Route } from '../store';

export default function LibraryView({ route, onAdd }: { route: Route; onAdd: (project?: string) => void }) {
  const { lib } = useStore();
  const p = route.params;
  const project = p.get('projeto') || '';
  const theme = p.get('tema') || '';
  const status = (p.get('status') || '') as Status | '';
  const fav = p.get('fav') === '1';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recentes');

  const setParam = (k: string, v: string) => {
    const np = new URLSearchParams(p);
    if (v) np.set(k, v);
    else np.delete(k);
    navigate(`biblioteca${np.toString() ? '?' + np : ''}`);
  };

  const list = useMemo(() => {
    const nq = normalize(q);
    const r = lib.articles.filter(
      (a) =>
        (!project || a.projectIds.includes(project)) &&
        (!theme || a.themeIds.includes(theme)) &&
        (!status || a.status === status) &&
        (!fav || a.favorite) &&
        (!nq || normalize(`${a.title} ${shortAuthors(a.authors)} ${a.authors.map((x) => x.family).join(' ')} ${a.journal} ${a.year} ${a.doi}`).includes(nq)),
    );
    const by: Record<string, (a: (typeof r)[0], b: (typeof r)[0]) => number> = {
      recentes: (a, b) => (b.openedAt || b.createdAt).localeCompare(a.openedAt || a.createdAt),
      adicionados: (a, b) => b.createdAt.localeCompare(a.createdAt),
      ano: (a, b) => (b.year || '0').localeCompare(a.year || '0'),
      titulo: (a, b) => a.title.localeCompare(b.title, 'pt-BR'),
      autor: (a, b) => (a.authors[0]?.family || '').localeCompare(b.authors[0]?.family || '', 'pt-BR'),
    };
    return r.sort(by[sort]);
  }, [lib.articles, project, theme, status, fav, q, sort]);

  const projectObj = lib.projects.find((x) => x.id === project);
  const themeObj = lib.themes.find((x) => x.id === theme);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{projectObj ? projectObj.name : themeObj ? `Tema: ${themeObj.name}` : 'Minha biblioteca'}</h1>
          {(projectObj?.description || themeObj?.description) && <p className="muted">{projectObj?.description || themeObj?.description}</p>}
        </div>
        <button className="btn primary" onClick={() => onAdd(project || undefined)}>
          <Plus size={15} /> Adicionar artigo
        </button>
      </div>

      <div className="filters">
        <input className="filter-search" placeholder="Filtrar por título, autor, periódico, ano…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={project} onChange={(e) => setParam('projeto', e.target.value)} aria-label="Projeto">
          <option value="">Todos os projetos</option>
          {lib.projects.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <select value={theme} onChange={(e) => setParam('tema', e.target.value)} aria-label="Tema">
          <option value="">Todos os temas</option>
          {lib.themes.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => setParam('status', e.target.value)} aria-label="Status">
          <option value="">Qualquer status</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button className={'btn ghost sm' + (fav ? ' on' : '')} onClick={() => setParam('fav', fav ? '' : '1')}>
          <Star size={14} fill={fav ? 'currentColor' : 'none'} /> Favoritos
        </button>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar">
          <option value="recentes">Abertos recentemente</option>
          <option value="adicionados">Adicionados recentemente</option>
          <option value="ano">Ano (mais novo)</option>
          <option value="titulo">Título (A–Z)</option>
          <option value="autor">Primeiro autor (A–Z)</option>
        </select>
      </div>

      <p className="muted small">
        {list.length} artigo{list.length !== 1 ? 's' : ''}
      </p>
      {list.length ? (
        <div className="card list-card">
          {list.map((a) => (
            <ArticleRow
              key={a.id}
              article={a}
              extra={
                <span className="muted small" title="Fichamento preenchido">
                  Fichamento {Math.round(fichamentoCompletion(a) * 100)}%
                </span>
              }
            />
          ))}
        </div>
      ) : (
        <div className="card center-card">
          <Empty icon={<LibIcon />} title="Nenhum artigo encontrado">
            <p className="muted">Ajuste os filtros ou adicione um novo artigo.</p>
          </Empty>
        </div>
      )}
    </div>
  );
}
