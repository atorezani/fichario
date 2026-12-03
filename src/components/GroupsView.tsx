import { useState } from 'react';
import { FolderKanban, Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { Empty, Modal, ProgressBar, RichTitle } from './ui';
import { GROUP_COLORS, type Group } from '../lib/types';
import { fichamentoCompletion } from '../lib/util';
import { navigate, useStore } from '../store';

export default function GroupsView({ kind }: { kind: 'projects' | 'themes' }) {
  const { lib, addGroup, updateGroup, deleteGroup } = useStore();
  const [editing, setEditing] = useState<Group | 'new' | null>(null);
  const groups = lib[kind];
  const isProj = kind === 'projects';
  const field = isProj ? 'projectIds' : 'themeIds';
  const param = isProj ? 'projeto' : 'tema';

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{isProj ? 'Projetos de pesquisa' : 'Temas da pesquisa'}</h1>
          <p className="muted">
            {isProj
              ? 'Separe as leituras por projeto (tese, artigo em preparação, disciplina…). Um artigo pode estar em vários projetos.'
              : 'Temas são conceitos transversais que ligam artigos de projetos diferentes e alimentam as sugestões de conexão.'}
          </p>
        </div>
        <button className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={15} /> {isProj ? 'Novo projeto' : 'Novo tema'}
        </button>
      </div>

      {!groups.length && (
        <div className="card center-card">
          <Empty icon={isProj ? <FolderKanban /> : <Tags />} title={isProj ? 'Nenhum projeto ainda' : 'Nenhum tema ainda'} />
        </div>
      )}

      <div className="group-grid">
        {groups.map((g) => {
          const arts = lib.articles.filter((a) => a[field].includes(g.id));
          const read = arts.filter((a) => a.status === 'concluido').length;
          const fich = arts.length ? arts.reduce((s, a) => s + fichamentoCompletion(a), 0) / arts.length : 0;
          const hl = arts.reduce((s, a) => s + a.highlights.length, 0);
          return (
            <div key={g.id} className="card group-card" style={{ '--c': g.color } as React.CSSProperties}>
              <div className="group-card-head">
                <span className="dot lg" />
                <h3>
                  <button className="link" onClick={() => navigate(`biblioteca?${param}=${g.id}`)}>
                    {g.name}
                  </button>
                </h3>
                <div className="spacer" />
                <button className="icon-btn sm" onClick={() => setEditing(g)} aria-label="Editar">
                  <Pencil size={14} />
                </button>
                <button
                  className="icon-btn sm danger"
                  aria-label="Excluir"
                  onClick={() => confirm(`Excluir “${g.name}”? Os artigos não serão apagados.`) && deleteGroup(kind, g.id)}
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
                    <button className="link muted" onClick={() => navigate(`biblioteca?${param}=${g.id}`)}>
                      ver todos os {arts.length} →
                    </button>
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </div>

      {editing && (
        <GroupEditor
          title={editing === 'new' ? (isProj ? 'Novo projeto' : 'Novo tema') : 'Editar'}
          initial={editing === 'new' ? { name: '', description: '', color: GROUP_COLORS[groups.length % GROUP_COLORS.length] } : editing}
          onClose={() => setEditing(null)}
          onSave={(v) => {
            if (editing === 'new') addGroup(kind, v);
            else updateGroup(kind, editing.id, v);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function GroupEditor({
  title,
  initial,
  onClose,
  onSave,
}: {
  title: string;
  initial: { name: string; description: string; color: string };
  onClose: () => void;
  onSave: (v: { name: string; description: string; color: string }) => void;
}) {
  const [v, setV] = useState({ name: initial.name, description: initial.description, color: initial.color });
  return (
    <Modal title={title} onClose={onClose}>
      <div className="form-grid">
        <label className="span-2">
          Nome
          <input autoFocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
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
        <button className="btn primary" disabled={!v.name.trim()} onClick={() => onSave({ ...v, name: v.name.trim() })}>
          Salvar
        </button>
      </div>
    </Modal>
  );
}
