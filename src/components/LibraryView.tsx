import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FolderMinus, FolderPlus, Library as LibIcon, Plus, Star, Tag, X } from 'lucide-react';
import { ArticleRow, Empty, ProjectSelect, ThemeOptions } from './ui';
import { STATUS_LABEL, type Status } from '../lib/types';
import { themesOf } from '../lib/groups';
import { fichamentoCompletion, normalize, plain, shortAuthors } from '../lib/util';
import { navigate, useStore, type Route } from '../store';
import { nextRevisit } from '../lib/srs';

export default function LibraryView({ route, onAdd }: { route: Route; onAdd: (project?: string) => void }) {
  const { lib, updateArticles } = useStore();
  const p = route.params;
  const project = p.get('projeto') || '';
  const theme = p.get('tema') || '';
  const status = (p.get('status') || '') as Status | '';
  const fav = p.get('fav') === '1';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recentes');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // troca de filtro → limpa a seleção
  useEffect(() => setSelected(new Set()), [project, theme, status, fav]);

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
      titulo: (a, b) => plain(a.title).localeCompare(plain(b.title), 'pt-BR'),
      autor: (a, b) => (a.authors[0]?.family || '').localeCompare(b.authors[0]?.family || '', 'pt-BR'),
    };
    return r.sort(by[sort]);
  }, [lib.articles, project, theme, status, fav, q, sort]);

  const projectObj = lib.projects.find((x) => x.id === project);
  const themeObj = lib.themes.find((x) => x.id === theme);
  const themeProject = themeObj?.projectId ? lib.projects.find((x) => x.id === themeObj.projectId) : undefined;
  const subs = project ? themesOf(lib.themes, project) : [];
  const inProj = project ? lib.articles.filter((a) => a.projectIds.includes(project)) : [];
  const noTheme = inProj.filter((a) => !a.themeIds.some((t) => subs.some((s) => s.id === t))).length;
  const countTheme = (id: string) => inProj.filter((a) => a.themeIds.includes(id)).length;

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
          {themeObj && (themeProject || projectObj) && (
            <nav className="crumbs">
              <span>
                <button className="link" onClick={() => navigate(`biblioteca?projeto=${(themeProject || projectObj)!.id}`)}>
                  {(themeProject || projectObj)!.name}
                </button>
                <ChevronRight size={13} />
              </span>
            </nav>
          )}
          <h1 className="page-title">{themeObj ? themeObj.name : projectObj ? projectObj.name : 'Minha biblioteca'}</h1>
          {(themeObj?.description || projectObj?.description) && <p className="muted">{themeObj?.description || projectObj?.description}</p>}
        </div>
        <button className="btn primary" onClick={() => onAdd(project || undefined)}>
          <Plus size={15} /> Adicionar artigo
        </button>
      </div>

      {subs.length > 0 && (
        <div className="subprojects">
          <span className="muted small">Temas:</span>
          <button className={'chip' + (!theme ? ' on' : '')} onClick={() => setParam('tema', '')}>
            Todos <span className="muted">{inProj.length}</span>
          </button>
          {subs.map((g) => (
            <button
              key={g.id}
              className={'chip' + (theme === g.id ? ' on' : '')}
              style={{ '--c': g.color } as React.CSSProperties}
              onClick={() => setParam('tema', theme === g.id ? '' : g.id)}
            >
              {g.name} <span className="muted">{countTheme(g.id)}</span>
            </button>
          ))}
          {noTheme > 0 && <span className="muted small">· {noTheme} sem tema</span>}
        </div>
      )}

      <div className="filters">
        <input className="filter-search" placeholder="Filtrar por título, autor, periódico, ano…" value={q} onChange={(e) => setQ(e.target.value)} />
        <ProjectSelect
          value={project}
          onChange={(v) => {
            const np = new URLSearchParams(p);
            if (v) np.set('projeto', v);
            else np.delete('projeto');
            // tema de outro projeto deixa de fazer sentido
            const t = lib.themes.find((x) => x.id === theme);
            if (v && t?.projectId && t.projectId !== v) np.delete('tema');
            navigate(`biblioteca${np.toString() ? '?' + np : ''}`);
          }}
        />
        <select value={theme} onChange={(e) => setParam('tema', e.target.value)} aria-label="Tema">
          <option value="">{project ? 'Todos os temas do projeto' : 'Todos os temas'}</option>
          <ThemeOptions project={project || undefined} />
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
              const own = new Set(themesOf(lib.themes, pid).map((t) => t.id));
              updateArticles(ids, (a) => ({ projectIds: a.projectIds.filter((x) => x !== pid), themeIds: a.themeIds.filter((t) => !own.has(t)) }));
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
            <optgroup label="── Adicionar tema ──" />
            <ThemeOptions project={currentProject || undefined} prefix="+:" />
            {themesInSel.size > 0 && (
              <>
                <optgroup label="── Remover tema ──" />
                <ThemeOptions prefix="-:" exclude={(id) => !themesInSel.has(id)} />
              </>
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
