import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FolderKanban, FolderPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { Empty, Modal, ProgressBar, ProjectSelect } from './ui';
import { GROUP_COLORS, type Group } from '../lib/types';
import { childrenOf, descendants, pathLabel, projectTree } from '../lib/groups';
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

/** Esconde os nós cujo algum ancestral está recolhido. */
export function visibleTree(projects: Group[], collapsed: Set<string>) {
  const tree = projectTree(projects);
  const hidden = new Set<string>();
  for (const { g } of tree) {
    if (g.parentId && (collapsed.has(g.parentId) || hidden.has(g.parentId))) hidden.add(g.id);
  }
  return tree.filter(({ g }) => !hidden.has(g.id));
}

export default function ProjectsView() {
  const { lib, addGroup, updateGroup, deleteGroup } = useStore();
  const { collapsed, toggle, setAll } = useCollapsed();
  const [editing, setEditing] = useState<{ group?: Group; parentId?: string } | null>(null);
  const projects = lib.projects;
  const rows = visibleTree(projects, collapsed);
  const withKids = projects.filter((p) => childrenOf(projects, p.id).length);

  const stats = (id: string) => {
    const all = descendants(projects, id);
    const direct = lib.articles.filter((a) => a.projectIds.includes(id));
    const total = lib.articles.filter((a) => a.projectIds.some((p) => all.has(p)));
    const read = total.filter((a) => a.status === 'concluido').length;
    return { direct: direct.length, total: total.length, read };
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Projetos de pesquisa</h1>
          <p className="muted">
            Organize as leituras em pastas e subpastas, como no Zotero. Um artigo pode estar em vários projetos sem ser duplicado. Ao abrir uma pasta, aparecem também os artigos das
            subpastas.
          </p>
        </div>
        <button className="btn primary" onClick={() => setEditing({})}>
          <Plus size={15} /> Novo projeto
        </button>
      </div>

      {!projects.length ? (
        <div className="card center-card">
          <Empty icon={<FolderKanban />} title="Nenhum projeto ainda" />
        </div>
      ) : (
        <div className="card tree-card">
          {withKids.length > 0 && (
            <div className="tree-tools">
              <button className="link small" onClick={() => setAll(new Set())}>
                Expandir tudo
              </button>
              <button className="link small" onClick={() => setAll(new Set(withKids.map((p) => p.id)))}>
                Recolher tudo
              </button>
            </div>
          )}
          {rows.map(({ g, depth }) => {
            const hasKids = childrenOf(projects, g.id).length > 0;
            const st = stats(g.id);
            return (
              <div key={g.id} className="tree-row" style={{ '--depth': depth, '--c': g.color } as React.CSSProperties}>
                <button className={'tree-toggle' + (hasKids ? '' : ' hide')} onClick={() => hasKids && toggle(g.id)} aria-label={collapsed.has(g.id) ? 'Expandir' : 'Recolher'}>
                  {collapsed.has(g.id) ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                </button>
                <span className="dot" />
                <button className="link tree-name" onClick={() => navigate(`biblioteca?projeto=${g.id}`)} title={g.description || pathLabel(projects, g.id)}>
                  {g.name}
                </button>
                <span className="muted small tree-count">
                  {hasKids ? `${st.direct} aqui · ${st.total} no total` : `${st.direct} artigo${st.direct !== 1 ? 's' : ''}`}
                </span>
                <div className="tree-progress" title={`${st.read} de ${st.total} concluídos`}>
                  <ProgressBar value={st.total ? st.read / st.total : 0} />
                </div>
                <div className="tree-actions">
                  <button className="icon-btn sm" onClick={() => setEditing({ parentId: g.id })} aria-label="Novo subprojeto" title="Novo subprojeto">
                    <FolderPlus size={15} />
                  </button>
                  <button className="icon-btn sm" onClick={() => setEditing({ group: g })} aria-label="Editar" title="Editar">
                    <Pencil size={14} />
                  </button>
                  <button
                    className="icon-btn sm danger"
                    aria-label="Excluir"
                    title="Excluir"
                    onClick={() =>
                      confirm(`Excluir o projeto “${g.name}”?${hasKids ? ' Os subprojetos sobem um nível.' : ''} Os artigos não serão apagados.`) && deleteGroup('projects', g.id)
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
        <ProjectEditor
          group={editing.group}
          defaultParent={editing.parentId}
          onClose={() => setEditing(null)}
          onSave={(v) => {
            if (editing.group) updateGroup('projects', editing.group.id, v);
            else addGroup('projects', v);
            if (v.parentId && collapsed.has(v.parentId)) toggle(v.parentId);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function ProjectEditor({
  group,
  defaultParent,
  onClose,
  onSave,
}: {
  group?: Group;
  defaultParent?: string;
  onClose: () => void;
  onSave: (v: { name: string; description: string; color: string; parentId?: string }) => void;
}) {
  const { lib } = useStore();
  const parentColor = lib.projects.find((p) => p.id === defaultParent)?.color;
  const [v, setV] = useState({
    name: group?.name ?? '',
    description: group?.description ?? '',
    color: group?.color ?? parentColor ?? GROUP_COLORS[lib.projects.length % GROUP_COLORS.length],
    parentId: group ? group.parentId ?? '' : defaultParent ?? '',
  });
  const exclude = group ? descendants(lib.projects, group.id) : undefined;
  return (
    <Modal title={group ? 'Editar projeto' : defaultParent ? 'Novo subprojeto' : 'Novo projeto'} onClose={onClose}>
      <div className="form-grid">
        <label className="span-2">
          Nome
          <input autoFocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && v.name.trim() && onSave({ ...v, name: v.name.trim(), parentId: v.parentId || undefined })} />
        </label>
        <label className="span-2">
          Dentro de
          <ProjectSelect value={v.parentId} onChange={(parentId) => setV({ ...v, parentId })} allLabel="— Nível principal —" exclude={exclude} />
        </label>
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
        <button className="btn primary" disabled={!v.name.trim()} onClick={() => onSave({ ...v, name: v.name.trim(), parentId: v.parentId || undefined })}>
          Salvar
        </button>
      </div>
    </Modal>
  );
}

/** Árvore de projetos na barra lateral. */
export function SidebarProjects({ activeId }: { activeId: string }) {
  const { lib } = useStore();
  const { collapsed, toggle } = useCollapsed();
  const rows = visibleTree(lib.projects, collapsed);
  if (!rows.length) return null;
  return (
    <div className="side-tree">
      {rows.map(({ g, depth }) => {
        const hasKids = childrenOf(lib.projects, g.id).length > 0;
        return (
          <div key={g.id} className={'side-tree-row' + (activeId === g.id ? ' active' : '')} style={{ '--depth': depth } as React.CSSProperties}>
            <button className={'tree-toggle' + (hasKids ? '' : ' hide')} onClick={() => hasKids && toggle(g.id)} aria-label={collapsed.has(g.id) ? 'Expandir' : 'Recolher'}>
              {collapsed.has(g.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
            <button className="side-tree-name" onClick={() => navigate(`biblioteca?projeto=${g.id}`)} title={pathLabel(lib.projects, g.id)}>
              <span className="dot" style={{ background: g.color }} />
              {g.name}
            </button>
          </div>
        );
      })}
    </div>
  );
}
