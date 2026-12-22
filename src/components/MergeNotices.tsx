import { useState } from 'react';
import { GitMerge } from 'lucide-react';
import { CHECKLIST_FIELDS, FICHAMENTO_FIELDS, type Article, type MergeNotice } from '../lib/types';
import { useStore } from '../store';

/** Nome legível do campo editado nos dois aparelhos. */
function fieldLabel(path: string[]) {
  const [a, b] = path;
  if (a === 'fichamento') return `“${FICHAMENTO_FIELDS.find((f) => f.key === b)?.label ?? b}” (Fichamento)`;
  if (a === 'checklist') return `“${CHECKLIST_FIELDS.find((f) => f.key === b)?.label ?? b}” (Ficha metodológica)`;
  if (a === 'notes') return 'uma nota do caderno';
  if (a === 'highlights') return 'o comentário de uma marcação';
  const names: Record<string, string> = { title: 'o título', abstract: 'o resumo', journal: 'a revista', year: 'o ano', doi: 'o DOI', status: 'a etapa de leitura' };
  return names[a] ?? `o campo “${a}”`;
}

/** Troca o valor no caminho (elementos de listas pelo id). */
function setPath(obj: unknown, path: string[], value: string): unknown {
  if (!path.length) return value;
  const [k, ...rest] = path;
  if (Array.isArray(obj)) return obj.map((x) => (x && (x as { id?: string }).id === k ? setPath(x, rest, value) : x));
  const o = (obj ?? {}) as Record<string, unknown>;
  return { ...o, [k]: setPath(o[k], rest, value) };
}

export default function MergeNotices({ article }: { article: Article }) {
  const { lib, updateArticle, dismissNotice } = useStore();
  const notices = (lib.mergeNotices || []).filter((n) => n.articleId === article.id);
  if (!notices.length) return null;
  return (
    <div className="merge-notices">
      {notices.map((n) => (
        <Notice
          key={n.id}
          n={n}
          onUseOther={() => {
            updateArticle(article.id, (a) => setPath(a, n.path, n.other) as Partial<Article>);
            dismissNotice(n.id);
          }}
          onKeep={() => dismissNotice(n.id)}
        />
      ))}
    </div>
  );
}

function Notice({ n, onUseOther, onKeep }: { n: MergeNotice; onUseOther: () => void; onKeep: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="merge-notice">
      <div className="merge-notice-head">
        <GitMerge size={16} />
        <span>
          {fieldLabel(n.path).replace(/^./, (c) => c.toUpperCase())} foi editado nos dois aparelhos ao mesmo tempo. Ficou a versão mais recente.
        </span>
        <button className="link" onClick={() => setOpen(!open)}>
          {open ? 'Esconder' : 'Comparar'}
        </button>
      </div>
      {open && (
        <div className="merge-compare">
          <div>
            <b>Versão que ficou</b>
            <p>{n.kept || <i className="muted">(vazio)</i>}</p>
          </div>
          <div>
            <b>Versão do outro aparelho</b>
            <p>{n.other || <i className="muted">(vazio)</i>}</p>
          </div>
        </div>
      )}
      <div className="row-actions">
        <button className="btn sm" onClick={onKeep}>
          Manter a que ficou
        </button>
        <button className="btn sm ghost" onClick={onUseOther}>
          Usar a outra versão
        </button>
      </div>
    </div>
  );
}
