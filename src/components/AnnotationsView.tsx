import { useState } from 'react';
import { Highlighter } from 'lucide-react';
import { Empty, Highlight as Mark } from './ui';
import { CATEGORIES, categoryInfo, type Category } from '../lib/types';
import { normalize, timeAgo } from '../lib/util';
import { navigate, useStore } from '../store';

/** Todas as marcações e anotações, de todos os artigos, filtráveis por categoria e projeto. */
export default function AnnotationsView() {
  const { lib } = useStore();
  const [cat, setCat] = useState<Category | 'geral' | ''>('');
  const [project, setProject] = useState('');
  const [kind, setKind] = useState<'' | 'h' | 'n'>('');
  const [q, setQ] = useState('');

  const items = lib.articles
    .filter((a) => !project || a.projectIds.includes(project))
    .flatMap((a) => [
      ...a.highlights.map((h) => ({ kind: 'h' as const, id: h.id, text: h.text, comment: h.comment, cat: h.category as Category | 'geral', page: h.page, at: h.createdAt, article: a })),
      ...a.notes.map((n) => ({ kind: 'n' as const, id: n.id, text: n.text, comment: '', cat: n.category, page: 0, at: n.updatedAt, article: a })),
    ])
    .filter((x) => (!cat || x.cat === cat) && (!kind || x.kind === kind) && (!q || normalize(x.text + ' ' + x.comment).includes(normalize(q))))
    .sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Marcações e anotações</h1>
          <p className="muted">Tudo o que você destacou e escreveu, reunido. Filtre por categoria para ver, por exemplo, todos os métodos ou todas as ideias.</p>
        </div>
      </div>
      <div className="filters">
        <input className="filter-search" placeholder="Buscar no texto…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={kind} onChange={(e) => setKind(e.target.value as '' | 'h' | 'n')} aria-label="Tipo">
          <option value="">Marcações e anotações</option>
          <option value="h">Só marcações do PDF</option>
          <option value="n">Só anotações</option>
        </select>
        <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Projeto">
          <option value="">Todos os projetos</option>
          {lib.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="cat-filter">
        <button className={!cat ? 'on' : ''} onClick={() => setCat('')}>
          Todas
        </button>
        {CATEGORIES.map((c) => (
          <button key={c.key} className={cat === c.key ? 'on' : ''} onClick={() => setCat(c.key)} style={{ '--c': c.solid } as React.CSSProperties}>
            <i />
            {c.label}
          </button>
        ))}
        <button className={cat === 'geral' ? 'on' : ''} onClick={() => setCat('geral')}>
          Geral
        </button>
      </div>
      {!items.length ? (
        <div className="card center-card">
          <Empty icon={<Highlighter />} title="Nada por aqui" />
        </div>
      ) : (
        <div className="ann-grid">
          {items.map((x) => (
            <div
              key={x.id}
              className="card ann-card"
              style={{ '--c': x.cat === 'geral' ? 'var(--border-strong)' : categoryInfo(x.cat).solid } as React.CSSProperties}
              onClick={() => navigate(`artigo/${x.article.id}/${x.kind === 'h' ? 'pdf' : 'anotacoes'}`)}
              role="button"
            >
              <div className="ann-card-top">
                <span className="tag">{x.cat === 'geral' ? 'Geral' : categoryInfo(x.cat).label}</span>
                <span className="muted small">{x.kind === 'h' ? `marcação · p. ${x.page}` : 'anotação'}</span>
              </div>
              {x.kind === 'h' ? (
                <blockquote>
                  “<Mark text={x.text} query={q} />”
                </blockquote>
              ) : (
                <p className="pre">
                  <Mark text={x.text} query={q} />
                </p>
              )}
              {x.comment && (
                <p className="quote-comment">
                  <Mark text={x.comment} query={q} />
                </p>
              )}
              <span className="muted small">
                {timeAgo(x.at)} · <b>{x.article.title.slice(0, 80)}</b>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
