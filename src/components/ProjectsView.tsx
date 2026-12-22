import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FolderKanban, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { fichamentoCompletion } from '../lib/util';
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
  const [editing, setEditing] = useState<EditState | null>(null);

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
        <div className="group-grid">
          {sortedProjects(lib).map((g) => {
            const themes = themesOf(lib.themes, g.id);
            const arts = lib.articles.filter((a) => a.projectIds.includes(g.id));
            const st = statsOf(arts);
            const fich = arts.length ? arts.reduce((s, a) => s + fichamentoCompletion(a), 0) / arts.length : 0;
            const hl = arts.reduce((s, a) => s + a.highlights.length, 0);
            const noTheme = arts.filter((a) => !a.themeIds.some((t) => themes.some((x) => x.id === t))).length;
            return (
              <div key={g.id} className="card group-card project-card" style={{ '--c': g.color } as React.CSSProperties}>
                <div className="group-card-head">
                  <span className="dot lg" />
                  <h3>
                    <button className="link" onClick={() => navigate(`biblioteca?projeto=${g.id}`)}>
                      {g.name.replace(/\//g, '/\u200B')}
                    </button>
                  </h3>
                  <div className="spacer" />
                  <button className="icon-btn sm" onClick={() => setEditing({ kind: 'themes', projectId: g.id })} aria-label="Novo tema neste projeto" title="Novo tema neste projeto">
                    <Plus size={14} />
                  </button>
                  <button className="icon-btn sm" onClick={() => setEditing({ kind: 'projects', group: g })} aria-label="Editar projeto" title="Editar projeto">
                    <Pencil size={14} />
                  </button>
                  <button
                    className="icon-btn sm danger"
                    aria-label="Excluir projeto"
                    title="Excluir projeto"
                    onClick={() =>
                      confirm(`Mover o projeto “${g.name}” para a lixeira?${themes.length ? ' Os temas dele passam para “Temas gerais”.' : ''} Os artigos não são apagados, e dá para restaurar o projeto em até 30 dias.`) &&
                      deleteGroup('projects', g.id)
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                {g.description && <p className="small muted">{g.description}</p>}
                <div className="group-stats">
                  <span>
                    <b>{st.total}</b> artigos
                  </span>
                  <span>
                    <b>{st.read}</b> concluídos
                  </span>
                  <span>
                    <b>{hl}</b> marcações
                  </span>
                </div>
                <span className="small muted">Leitura</span>
                <ProgressBar value={st.total ? st.read / st.total : 0} />
                <span className="small muted">Fichamentos</span>
                <ProgressBar value={fich} />
                <div className="project-themes">
                  <span className="small muted">
                    {themes.length ? `${themes.length} tema${themes.length > 1 ? 's' : ''}` : 'Nenhum tema ainda'}
                    {noTheme > 0 && themes.length > 0 && ` · ${noTheme} artigo${noTheme > 1 ? 's' : ''} sem tema`}
                  </span>
                  <div className="chips">
                    {themes.map((t) => {
                      const n = arts.filter((a) => a.themeIds.includes(t.id)).length;
                      return (
                        <button
                          key={t.id}
                          className="chip sm"
                          style={{ '--c': t.color } as React.CSSProperties}
                          onClick={() => navigate(`biblioteca?projeto=${g.id}&tema=${t.id}`)}
                          title={t.description || t.name}
                        >
                          {t.name} <span className="muted">{n}</span>
                        </button>
                      );
                    })}
                    <button className="chip sm add" onClick={() => setEditing({ kind: 'themes', projectId: g.id })}>
                      <Plus size={11} /> Tema
                    </button>
                  </div>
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
