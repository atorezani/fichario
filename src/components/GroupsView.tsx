import { useState } from 'react';
import { Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { Empty, ProgressBar, RichTitle } from './ui';
import { GroupEditor, type EditState } from './ProjectsView';
import type { Group } from '../lib/types';
import { sortedProjects, themesOf } from '../lib/groups';
import { fichamentoCompletion } from '../lib/util';
import { navigate, useStore } from '../store';

/** Temas, agrupados pelo projeto a que pertencem (mais os temas gerais). */
export default function GroupsView() {
  const { lib, addGroup, updateGroup, deleteGroup } = useStore();
  const [editing, setEditing] = useState<EditState | null>(null);
  const sections = [
    ...sortedProjects(lib).map((p) => ({ project: p as Group | null, themes: themesOf(lib.themes, p.id) })),
    { project: null, themes: themesOf(lib.themes, null) },
  ];
  const link = (t: Group) => (t.projectId ? `biblioteca?projeto=${t.projectId}&tema=${t.id}` : `biblioteca?tema=${t.id}`);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Temas da pesquisa</h1>
          <p className="muted">
            Cada projeto tem os seus temas (por exemplo, em SARS-CoV-2: proteína spike, evolução viral). Temas gerais ficam fora de projetos e servem para assuntos transversais.
          </p>
        </div>
        <button className="btn primary" onClick={() => setEditing({ kind: 'themes' })}>
          <Plus size={15} /> Novo tema
        </button>
      </div>

      {!lib.themes.length && (
        <div className="card center-card">
          <Empty icon={<Tags />} title="Nenhum tema ainda" />
        </div>
      )}

      {sections.map(({ project, themes }) =>
        !themes.length && !project ? null : (
          <section key={project?.id || 'gerais'} className="theme-section">
            <div className="theme-section-head" style={{ '--c': project?.color || 'var(--muted)' } as React.CSSProperties}>
              <span className="dot" />
              <h2>
                {project ? (
                  <button className="link" onClick={() => navigate(`biblioteca?projeto=${project.id}`)}>
                    {project.name}
                  </button>
                ) : (
                  'Temas gerais'
                )}
              </h2>
              <span className="muted small">
                {themes.length} tema{themes.length !== 1 ? 's' : ''}
              </span>
              <button className="btn ghost sm" onClick={() => setEditing({ kind: 'themes', projectId: project?.id })}>
                <Plus size={13} /> Tema
              </button>
            </div>
            {!themes.length ? (
              <p className="muted small">Nenhum tema neste projeto ainda.</p>
            ) : (
              <div className="group-grid">
                {themes.map((g) => {
                  const arts = lib.articles.filter((a) => a.themeIds.includes(g.id));
                  const read = arts.filter((a) => a.status === 'concluido').length;
                  const fich = arts.length ? arts.reduce((s, a) => s + fichamentoCompletion(a), 0) / arts.length : 0;
                  const hl = arts.reduce((s, a) => s + a.highlights.length, 0);
                  return (
                    <div key={g.id} className="card group-card" style={{ '--c': g.color } as React.CSSProperties}>
                      <div className="group-card-head">
                        <span className="dot lg" />
                        <h3>
                          <button className="link" onClick={() => navigate(link(g))}>
                            {g.name}
                          </button>
                        </h3>
                        <div className="spacer" />
                        <button className="icon-btn sm" onClick={() => setEditing({ kind: 'themes', group: g })} aria-label="Editar">
                          <Pencil size={14} />
                        </button>
                        <button
                          className="icon-btn sm danger"
                          aria-label="Excluir"
                          onClick={() => confirm(`Mover o tema “${g.name}” para a lixeira? Os artigos não são apagados, e dá para restaurar o tema em até 30 dias.`) && deleteGroup('themes', g.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      {g.description && <p className="small muted">{g.description}</p>}
                      <div className="group-stats">
                        <span>
                          <b>{arts.length}</b> artigos
                        </span>
                        <span>
                          <b>{read}</b> concluídos
                        </span>
                        <span>
                          <b>{hl}</b> marcações
                        </span>
                      </div>
                      <span className="small muted">Leitura</span>
                      <ProgressBar value={arts.length ? read / arts.length : 0} />
                      <span className="small muted">Fichamentos</span>
                      <ProgressBar value={fich} />
                      <ul className="group-articles">
                        {arts.slice(0, 4).map((a) => (
                          <li key={a.id}>
                            <button className="link" onClick={() => navigate(`artigo/${a.id}`)}>
                              <RichTitle text={a.title} max={80} />
                            </button>
                          </li>
                        ))}
                        {arts.length > 4 && (
                          <li>
                            <button className="link muted" onClick={() => navigate(link(g))}>
                              ver todos os {arts.length} →
                            </button>
                          </li>
                        )}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ),
      )}

      {editing && (
        <GroupEditor
          state={editing}
          onClose={() => setEditing(null)}
          onSave={(v) => {
            if (editing.group) updateGroup('themes', editing.group.id, v);
            else addGroup('themes', v);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
