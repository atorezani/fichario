import { FileText, FolderKanban, RotateCcw, Tag, Trash2 } from 'lucide-react';
import { TRASH_DAYS } from '../lib/types';
import { plain } from '../lib/util';
import { useStore } from '../store';

const daysLeft = (deletedAt: string) => Math.max(0, TRASH_DAYS - Math.floor((Date.now() - new Date(deletedAt).getTime()) / 864e5));

export default function TrashView() {
  const { lib, restoreFromTrash, purgeFromTrash } = useStore();
  const items = [...(lib.trash || [])].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Lixeira</h1>
        {!!items.length && (
          <button
            className="btn ghost danger"
            onClick={() => confirm(`Excluir de vez os ${items.length} itens da lixeira? Isso não pode ser desfeito (os PDFs também são apagados).`) && purgeFromTrash('tudo')}
          >
            <Trash2 size={15} /> Esvaziar lixeira
          </button>
        )}
      </div>
      <p className="muted">Itens excluídos ficam aqui por {TRASH_DAYS} dias e podem ser restaurados com tudo o que tinham. Depois disso são excluídos de vez.</p>
      {!items.length ? (
        <div className="card empty-state">A lixeira está vazia.</div>
      ) : (
        <div className="card trash-list">
          {items.map((t) => {
            const left = daysLeft(t.deletedAt);
            const when = new Date(t.deletedAt).toLocaleDateString('pt-BR');
            return (
              <div key={t.id} className="trash-row">
                {t.kind === 'article' ? <FileText size={18} /> : t.kind === 'project' ? <FolderKanban size={18} /> : <Tag size={18} />}
                <div className="trash-info">
                  <b>{t.kind === 'article' ? plain(t.article.title) || '(sem título)' : t.group.name}</b>
                  <span className="muted small">
                    {t.kind === 'article'
                      ? `Artigo · ${t.article.notes.length} nota(s), ${t.article.highlights.length} marcação(ões)${t.article.pdfFile ? ', com PDF' : ''}`
                      : `${t.kind === 'project' ? 'Projeto' : 'Tema'} · ${t.articleIds.length} artigo(s)`}
                    {` · excluído em ${when} · ${left === 0 ? 'sai hoje' : `sai em ${left} dia(s)`}`}
                  </span>
                </div>
                <button className="btn sm" onClick={() => restoreFromTrash(t.id)}>
                  <RotateCcw size={14} /> Restaurar
                </button>
                <button className="icon-btn sm danger" aria-label="Excluir de vez" title="Excluir de vez" onClick={() => confirm('Excluir de vez? Isso não pode ser desfeito.') && purgeFromTrash([t.id])}>
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
