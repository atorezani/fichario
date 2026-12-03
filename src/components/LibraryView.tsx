import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FolderMinus, FolderPlus, Library as LibIcon, Plus, Star, Tag, X } from 'lucide-react';
import { ArticleRow, Empty, ProjectSelect } from './ui';
import { STATUS_LABEL, type Status } from '../lib/types';
import { childrenOf, descendants, pathOf } from '../lib/groups';
import { fichamentoCompletion, normalize, plain, shortAuthors } from '../lib/util';
import { navigate, useStore, type Route } from '../store';
import { nextRevisit } from '../lib/srs';

export default function LibraryView({ route, onAdd }: { route: Route; onAdd: (project?: string) => void }) {
  const { lib, updateArticles } = useStore();
  const p = route.params;
  const project = p.get('projeto') || '';
  const withSub = p.get('sub') !== '0';
  const theme = p.get('tema') || '';
  const status = (p.get('status') || '') as Status | '';
  const fav = p.get('fav') === '1';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recentes');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // troca de filtro → limpa a seleção
  useEffect(() => setSelected(new Set()), [project, theme, status, fav, withSub]);

  const setParam = (k: string, v: string) => {
    const np = new URLSearchParams(p);
    if (v) np.set(k, v);
    else np.delete(k);
    navigate(`biblioteca${np.toString() ? '?' + np : ''}`);
  };

  const projectSet = useMemo(() => (project ? (withSub ? descendants(lib.projects, project) : new Set([project])) : null), [lib.projects, project, withSub]);

  const list = useMemo(() => {
    const nq = normalize(q);
    const r = lib.articles.filter(
      (a) =>
        (!projectSet || a.projectIds.some((x) => projectSet.has(x))) &&
        (!theme || a.themeIds.includes(theme)) &&
        (!status || a.status === status) &&
        (!fav || a.favorite) &&
        (!nq || normalize(`${a.title} ${shortAuthors(a.authors)} ${a.authors.map((x) => x.family).join(' ')} ${a.journal} ${a.year} ${a.doi}`).includes(nq)),
    );
    const by: Record<string, (a: (typeof r)[0], b: (typeof r)[0]) => number> = {
      recentes: (a, b) => (b.openedAt || b.createdAt).localeCompare(a.openedAt || a.createdAt),
      adicionados: (a, b) => b.createdAt.localeCompare(a.createdAt),
      ano: (a, b) => (b.year || '0').localeCompare(a.year || '0'),
      titulo: (a, b) => plain(a.title).localeCompare(plain(b.title), 'pt-BR'),
      autor: (a, b) => (a.authors[0]?.family || '').localeCompare(b.authors[0]?.family || '', 'pt-BR'),
    };
    return r.sort(by[sort]);
  }, [lib.articles, projectSet, theme, status, fav, q, sort]);

  const projectObj = lib.projects.find((x) => x.id === project);
  const themeObj = lib.themes.find((x) => x.id === theme);
  const path = project ? pathOf(lib.projects, project) : [];
  const subs = project ? childrenOf(lib.projects, project).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')) : [];
  const countIn = (id: string) => {
    const set = descendants(lib.projects, id);
    return lib.articles.filter((a) => a.projectIds.some((x) => set.has(x))).length;
  };

  const visibleIds = list.map((a) => a.id);
  const allChecked = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          {path.length > 1 && (
            <nav className="crumbs">
              {path.slice(0, -1).map((g) => (
                <span key={g.id}>
                  <button className="link" onClick={() => navigate(`biblioteca?projeto=${g.id}`)}>
                    {g.name}
                  </button>
                  <ChevronRight size={13} />
                </span>
              ))}
            </nav>
          )}
          <h1 className="page-title">{projectObj ? projectObj.name : themeObj ? `Tema: ${themeObj.name}` : 'Minha biblioteca'}</h1>
          {(projectObj?.description || themeObj?.description) && <p className="muted">{projectObj?.description || themeObj?.description}</p>}
        </div>
        <button className="btn primary" onClick={() => onAdd(project || undefined)}>
          <Plus size={15} /> Adicionar artigo
        </button>
      </div>

      {subs.length > 0 && (
        <div className="subprojects">
          <span className="muted small">Subprojetos:</span>
          {subs.map((g) => (
            <button key={g.id} className="chip" style={{ '--c': g.color } as React.CSSProperties} onClick={() => navigate(`biblioteca?projeto=${g.id}`)}>
              {g.name} <span className="muted">{countIn(g.id)}</span>
            </button>
          ))}
          <label className="check-line small sub-toggle">
            <input type="checkbox" checked={withSub} onChange={(e) => setParam('sub', e.target.checked ? '' : '0')} />
            Mostrar também os artigos dos subprojetos
          </label>
        </div>
      )}

      <div className="filters">
        <input className="filter-search" placeholder="Filtrar por título, autor, periódico, ano…" value={q} onChange={(e) => setQ(e.target.value)} />
        <ProjectSelect value={project} onChange={(v) => setParam('projeto', v)} />
        <select value={theme} onChange={(e) => setParam('tema', e.target.value)} aria-label="Tema">
          <option value="">Todos os temas</option>
          {[...lib.themes]
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
        </select>
        <select value={status} onChange={(e) => setParam('status', e.target.value)} aria-label="Status">
          <option value="">Qualquer etapa</option>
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

      {selected.size > 0 ? (
        <BulkBar ids={selected} currentProject={project} onDone={() => setSelected(new Set())} updateArticles={updateArticles} />
      ) : (
        <p className="muted small list-count">
          {list.length} artigo{list.length !== 1 ? 's' : ''}
          {list.length > 0 && ' · marque as caixas para editar vários de uma vez'}
        </p>
      )}

      {list.length ? (
        <div className="card list-card">
          <label className="select-all">
            <input
              type="checkbox"
              checked={allChecked}
              onChange={(e) => setSelected(e.target.checked ? new Set([...selected, ...visibleIds]) : new Set([...selected].filter((id) => !visibleIds.includes(id))))}
            />
            Selecionar todos ({list.length})
          </label>
          {list.map((a) => (
            <ArticleRow
              key={a.id}
              article={a}
              selected={selected.has(a.id)}
              onSelect={(on) => toggle(a.id, on)}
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

function BulkBar({
  ids,
  currentProject,
  onDone,
  updateArticles,
}: {
  ids: Set<string>;
  currentProject: string;
  onDone: () => void;
  updateArticles: ReturnType<typeof useStore>['updateArticles'];
}) {
  const { lib } = useStore();
  const [flash, setFlash] = useState('');
  const sel = lib.articles.filter((a) => ids.has(a.id));
  const inSel = new Set(sel.flatMap((a) => a.projectIds));
  const themesInSel = new Set(sel.flatMap((a) => a.themeIds));
  const done = (msg: string) => {
    setFlash(msg);
    setTimeout(() => setFlash(''), 2500);
  };
  const name = (kind: 'projects' | 'themes', id: string) => lib[kind].find((g) => g.id === id)?.name ?? '';

  return (
    <div className="bulk-bar">
      <b>
        {ids.size} selecionado{ids.size > 1 ? 's' : ''}
      </b>
      <span className="bulk-field">
        <FolderPlus size={15} />
        <ProjectSelect
          value=""
          allLabel="Adicionar ao projeto…"
          onChange={(pid) => {
            if (!pid) return;
            updateArticles(ids, (a) => ({ projectIds: a.projectIds.includes(pid) ? a.projectIds : [...a.projectIds, pid] }));
            done(`Adicionados a “${name('projects', pid)}”`);
          }}
        />
      </span>
      {inSel.size > 0 && (
        <span className="bulk-field">
          <FolderMinus size={15} />
          <select
            value=""
            aria-label="Remover do projeto"
            onChange={(e) => {
              const pid = e.target.value;
              if (!pid) return;
              updateArticles(ids, (a) => ({ projectIds: a.projectIds.filter((x) => x !== pid) }));
              done(`Removidos de “${name('projects', pid)}”`);
            }}
          >
            <option value="">Remover do projeto…</option>
            {currentProject && inSel.has(currentProject) && <option value={currentProject}>Deste projeto ({name('projects', currentProject)})</option>}
            {lib.projects
              .filter((g) => inSel.has(g.id) && g.id !== currentProject)
              .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
              .map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
          </select>
        </span>
      )}
      {lib.themes.length > 0 && (
        <span className="bulk-field">
          <Tag size={15} />
          <select
            value=""
            aria-label="Temas"
            onChange={(e) => {
              const [op, tid] = e.target.value.split(':');
              if (!tid) return;
              updateArticles(ids, (a) => ({
                themeIds: op === '+' ? (a.themeIds.includes(tid) ? a.themeIds : [...a.themeIds, tid]) : a.themeIds.filter((x) => x !== tid),
              }));
              done(op === '+' ? `Tema “${name('themes', tid)}” adicionado` : `Tema “${name('themes', tid)}” removido`);
            }}
          >
            <option value="">Temas…</option>
            <optgroup label="Adicionar tema">
              {[...lib.themes]
                .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
                .map((t) => (
                  <option key={t.id} value={`+:${t.id}`}>
                    + {t.name}
                  </option>
                ))}
            </optgroup>
            {themesInSel.size > 0 && (
              <optgroup label="Remover tema">
                {lib.themes
                  .filter((t) => themesInSel.has(t.id))
                  .map((t) => (
                    <option key={t.id} value={`-:${t.id}`}>
                      − {t.name}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
        </span>
      )}
      <select
        value=""
        aria-label="Status"
        onChange={(e) => {
          const st = e.target.value as Status;
          if (!st) return;
          updateArticles(ids, (a) => ({ status: st, ...(st === 'concluido' && !a.revisit ? { revisit: nextRevisit(a) } : {}) }));
          done(`Etapa alterada para “${STATUS_LABEL[st]}”`);
        }}
      >
        <option value="">Etapa…</option>
        {Object.entries(STATUS_LABEL).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      {flash && <span className="bulk-flash">✓ {flash}</span>}
      <button className="btn ghost sm bulk-clear" onClick={onDone}>
        <X size={14} /> Limpar seleção
      </button>
    </div>
  );
}
