import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FolderKanban, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { Empty, Modal, ProgressBar, ProjectSelect } from './ui';
import { GROUP_COLORS, type Article, type Group } from '../lib/types';
import { sortedProjects, themesOf } from '../lib/groups';
import { navigate, useStore } from '../store';

const COLLAPSE_KEY = 'fichario-projetos-recolhidos';

export function useCollapsed() {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]'));
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    const on = (e: Event) => setCollapsed(new Set((e as CustomEvent<string[]>).detail));
    window.addEventListener(COLLAPSE_KEY, on);
    return () => window.removeEventListener(COLLAPSE_KEY, on);
  }, []);
  const save = (next: Set<string>) => {
    setCollapsed(next);
    window.dispatchEvent(new CustomEvent(COLLAPSE_KEY, { detail: [...next] }));
    try {
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...next]));
    } catch {
      /* sem armazenamento: só não lembra */
    }
  };
  const toggle = (id: string) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    save(next);
  };
  return { collapsed, toggle, setAll: save };
}

type Row = { g: Group; kind: 'projects' | 'themes'; project?: Group };

/** Projetos e, abaixo de cada um (se não estiver recolhido), os seus temas. */
function treeRows(lib: { projects: Group[]; themes: Group[] }, collapsed: Set<string>): Row[] {
  const rows: Row[] = [];
  for (const p of sortedProjects(lib)) {
    rows.push({ g: p, kind: 'projects' });
    if (!collapsed.has(p.id)) for (const t of themesOf(lib.themes, p.id)) rows.push({ g: t, kind: 'themes', project: p });
  }
  return rows;
}

const linkOf = (r: Row) => (r.kind === 'projects' ? `biblioteca?projeto=${r.g.id}` : `biblioteca?projeto=${r.project!.id}&tema=${r.g.id}`);

function statsOf(arts: Article[]) {
  const read = arts.filter((a) => a.status === 'concluido').length;
  return { total: arts.length, read };
}

export default function ProjectsView() {
  const { lib, addGroup, updateGroup, deleteGroup } = useStore();
  const { collapsed, toggle, setAll } = useCollapsed();
  const [editing, setEditing] = useState<EditState | null>(null);
  const rows = treeRows(lib, collapsed);
  const withThemes = lib.projects.filter((p) => themesOf(lib.themes, p.id).length);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Projetos de pesquisa</h1>
          <p className="muted">
            Cada projeto (tese, artigo em preparação, disciplina…) tem os seus temas, como as pastas e subpastas do Zotero. Um artigo pode estar em vários projetos e temas sem ser
            duplicado.
          </p>
        </div>
        <button className="btn primary" onClick={() => setEditing({ kind: 'projects' })}>
          <Plus size={15} /> Novo projeto
        </button>
      </div>

      {!lib.projects.length ? (
        <div className="card center-card">
          <Empty icon={<FolderKanban />} title="Nenhum projeto ainda" />
        </div>
      ) : (
        <div className="card tree-card">
          {withThemes.length > 0 && (
            <div className="tree-tools">
              <button className="link small" onClick={() => setAll(new Set())}>
                Expandir tudo
              </button>
              <button className="link small" onClick={() => setAll(new Set(withThemes.map((p) => p.id)))}>
                Recolher tudo
              </button>
            </div>
          )}
          {rows.map((r) => {
            const { g, kind } = r;
            const isProj = kind === 'projects';
            const themes = isProj ? themesOf(lib.themes, g.id) : [];
            const arts = lib.articles.filter((a) => (isProj ? a.projectIds : a.themeIds).includes(g.id));
            const st = statsOf(arts);
            const noTheme = isProj && themes.length ? arts.filter((a) => !a.themeIds.some((t) => themes.some((x) => x.id === t))).length : 0;
            return (
              <div key={g.id} className={'tree-row' + (isProj ? ' is-project' : ' is-theme')} style={{ '--depth': isProj ? 0 : 1, '--c': g.color } as React.CSSProperties}>
                {isProj ? (
                  <button className={'tree-toggle' + (themes.length ? '' : ' hide')} onClick={() => themes.length && toggle(g.id)} aria-label={collapsed.has(g.id) ? 'Expandir' : 'Recolher'}>
                    {collapsed.has(g.id) ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                  </button>
                ) : (
                  <span className="tree-toggle hide" />
                )}
                {isProj ? <span className="dot" /> : <Tag size={13} className="tree-tag" />}
                <button className="link tree-name" onClick={() => navigate(linkOf(r))} title={g.description || g.name}>
                  {g.name}
                </button>
                <span className="muted small tree-count">
                  {st.total} artigo{st.total !== 1 ? 's' : ''}
                  {isProj && themes.length > 0 && ` · ${themes.length} tema${themes.length > 1 ? 's' : ''}`}
                  {noTheme > 0 && ` · ${noTheme} sem tema`}
                </span>
                <div className="tree-progress" title={`${st.read} de ${st.total} concluídos`}>
                  <ProgressBar value={st.total ? st.read / st.total : 0} />
                </div>
                <div className="tree-actions">
                  {isProj && (
                    <button className="icon-btn sm" onClick={() => setEditing({ kind: 'themes', projectId: g.id })} aria-label="Novo tema neste projeto" title="Novo tema neste projeto">
                      <Plus size={14} />
                    </button>
                  )}
                  <button className="icon-btn sm" onClick={() => setEditing({ kind, group: g })} aria-label="Editar" title="Editar">
                    <Pencil size={14} />
                  </button>
                  <button
                    className="icon-btn sm danger"
                    aria-label="Excluir"
                    title="Excluir"
                    onClick={() =>
                      confirm(
                        isProj
                          ? `Excluir o projeto “${g.name}”?${themes.length ? ' Os temas dele passam para “Temas gerais”.' : ''} Os artigos não serão apagados.`
                          : `Excluir o tema “${g.name}”? Os artigos não serão apagados nem saem do projeto.`,
                      ) && deleteGroup(kind, g.id)
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <GroupEditor
          state={editing}
          onClose={() => setEditing(null)}
          onSave={(v) => {
            if (editing.group) updateGroup(editing.kind, editing.group.id, v);
            else addGroup(editing.kind, v);
            if (v.projectId && collapsed.has(v.projectId)) toggle(v.projectId);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

export type EditState = { kind: 'projects' | 'themes'; group?: Group; projectId?: string };

/** Criar ou editar projeto ou tema. Temas escolhem o projeto a que pertencem. */
export function GroupEditor({
  state,
  onClose,
  onSave,
}: {
  state: EditState;
  onClose: () => void;
  onSave: (v: { name: string; description: string; color: string; projectId?: string }) => void;
}) {
  const { lib } = useStore();
  const { kind, group } = state;
  const isTheme = kind === 'themes';
  const initialProject = group ? group.projectId ?? '' : state.projectId ?? '';
  const parentColor = lib.projects.find((p) => p.id === initialProject)?.color;
  const [v, setV] = useState({
    name: group?.name ?? '',
    description: group?.description ?? '',
    color: group?.color ?? parentColor ?? GROUP_COLORS[lib[kind].length % GROUP_COLORS.length],
    projectId: initialProject,
  });
  const out = () => ({ name: v.name.trim(), description: v.description, color: v.color, ...(isTheme ? { projectId: v.projectId || undefined } : {}) });
  const projName = lib.projects.find((p) => p.id === v.projectId)?.name;
  return (
    <Modal title={group ? (isTheme ? 'Editar tema' : 'Editar projeto') : isTheme ? (projName ? `Novo tema em “${projName}”` : 'Novo tema') : 'Novo projeto'} onClose={onClose}>
      <div className="form-grid">
        <label className="span-2">
          Nome
          <input autoFocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && v.name.trim() && onSave(out())} />
        </label>
        {isTheme && (
          <label className="span-2">
            Projeto
            <ProjectSelect value={v.projectId} onChange={(projectId) => setV({ ...v, projectId })} allLabel="— Tema geral (fora de projetos) —" />
          </label>
        )}
        <label className="span-2">
          Descrição
          <textarea rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
        </label>
        <div className="span-2">
          <span className="field-label">Cor</span>
          <div className="colors">
            {GROUP_COLORS.map((c) => (
              <button key={c} className={'swatch' + (v.color === c ? ' on' : '')} style={{ background: c }} onClick={() => setV({ ...v, color: c })} aria-label={c} />
            ))}
          </div>
        </div>
      </div>
      <div className="modal-foot">
        <button className="btn ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn primary" disabled={!v.name.trim()} onClick={() => onSave(out())}>
          Salvar
        </button>
      </div>
    </Modal>
  );
}

/** Projetos e temas na barra lateral. */
export function SidebarProjects({ activeProject, activeTheme }: { activeProject: string; activeTheme: string }) {
  const { lib } = useStore();
  const { collapsed, toggle } = useCollapsed();
  const rows = treeRows(lib, collapsed);
  if (!rows.length) return null;
  return (
    <div className="side-tree">
      {rows.map((r) => {
        const isProj = r.kind === 'projects';
        const hasKids = isProj && themesOf(lib.themes, r.g.id).length > 0;
        const active = isProj ? activeProject === r.g.id && !activeTheme : activeTheme === r.g.id;
        return (
          <div key={r.g.id} className={'side-tree-row' + (active ? ' active' : '')} style={{ '--depth': isProj ? 0 : 1 } as React.CSSProperties}>
            <button className={'tree-toggle' + (hasKids ? '' : ' hide')} onClick={() => hasKids && toggle(r.g.id)} aria-label={collapsed.has(r.g.id) ? 'Expandir' : 'Recolher'}>
              {collapsed.has(r.g.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
            <button className="side-tree-name" onClick={() => navigate(linkOf(r))} title={isProj ? r.g.name : `${r.project!.name} › ${r.g.name}`}>
              {isProj ? <span className="dot" style={{ background: r.g.color }} /> : <Tag size={11} className="side-tag" />}
              {r.g.name}
            </button>
          </div>
        );
      })}
    </div>
  );
}
