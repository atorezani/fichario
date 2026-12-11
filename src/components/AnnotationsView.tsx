import { useState } from 'react';
import { Highlighter } from 'lucide-react';
import { Empty, Highlight as Mark, ProjectSelect, RichTitle } from './ui';
import { NoteText } from './Notes';
import { inProject } from '../lib/groups';
import { CATEGORIES, NOTE_KINDS, NOTE_PARTS, categoryInfo, noteKindInfo, type Article, type Category, type Highlight, type Note, type NoteKind } from '../lib/types';
import { normalize, timeAgo } from '../lib/util';
import { navigate, useStore } from '../store';

type Item = { kind: 'h'; h: Highlight; article: Article; at: string } | { kind: 'n'; n: Note; article: Article; at: string };

/** Todas as marcações e notas, de todos os artigos, filtráveis por tipo, categoria e projeto. */
export default function AnnotationsView() {
  const { lib } = useStore();
  const [cat, setCat] = useState<Category | ''>('');
  const [nkind, setNkind] = useState<NoteKind | ''>('');
  const [project, setProject] = useState('');
  const [kind, setKind] = useState<'' | 'h' | 'n'>('');
  const [q, setQ] = useState('');

  const nq = normalize(q);
  const items: Item[] = lib.articles
    .filter((a) => !project || inProject(a, project))
    .flatMap((a): Item[] => [
      ...a.highlights.map((h) => ({ kind: 'h' as const, h, article: a, at: h.createdAt })),
      ...a.notes.map((n) => ({ kind: 'n' as const, n, article: a, at: n.updatedAt })),
    ])
    .filter((x) => {
      if (kind && x.kind !== kind) return false;
      if (x.kind === 'h') return !nkind && (!cat || x.h.category === cat) && (!nq || normalize(x.h.text + ' ' + x.h.comment).includes(nq));
      return (!nkind || x.n.kind === nkind) && (!cat || x.n.part === cat) && (!nq || normalize(x.n.text).includes(nq));
    })
    .sort((a, b) => b.at.localeCompare(a.at));

  const partLabel = (p?: string) => NOTE_PARTS.find((x) => x.key === p)?.label;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Marcações e anotações</h1>
          <p className="muted">
            Tudo o que você destacou e escreveu, reunido. Filtre por tipo de nota (por exemplo, todas as suas dúvidas) ou pela parte do artigo (todos os métodos).
          </p>
        </div>
      </div>
      <div className="filters">
        <input className="filter-search" placeholder="Buscar no texto…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={kind} onChange={(e) => setKind(e.target.value as '' | 'h' | 'n')} aria-label="Tipo">
          <option value="">Marcações e notas</option>
          <option value="h">Só marcações do PDF</option>
          <option value="n">Só notas</option>
        </select>
        <ProjectSelect value={project} onChange={setProject} />
      </div>
      {kind !== 'h' && (
        <div className="cat-filter">
          <span className="muted small">Notas:</span>
          <button className={!nkind ? 'on' : ''} onClick={() => setNkind('')}>
            Todos os tipos
          </button>
          {NOTE_KINDS.map((k) => (
            <button key={k.key} className={nkind === k.key ? 'on' : ''} onClick={() => setNkind(nkind === k.key ? '' : k.key)} style={{ '--c': k.color } as React.CSSProperties}>
              {k.emoji} {k.label}
            </button>
          ))}
        </div>
      )}
      <div className="cat-filter">
        <span className="muted small">Parte do artigo:</span>
        <button className={!cat ? 'on' : ''} onClick={() => setCat('')}>
          Todas
        </button>
        {CATEGORIES.map((c) => (
          <button key={c.key} className={cat === c.key ? 'on' : ''} onClick={() => setCat(cat === c.key ? '' : c.key)} style={{ '--c': c.solid } as React.CSSProperties}>
            <i />
            {c.label}
          </button>
        ))}
      </div>
      {!items.length ? (
        <div className="card center-card">
          <Empty icon={<Highlighter />} title="Nada por aqui" />
        </div>
      ) : (
        <div className="ann-grid">
          {items.map((x) =>
            x.kind === 'h' ? (
              <div
                key={x.h.id}
                className="card ann-card"
                style={{ '--c': categoryInfo(x.h.category).solid } as React.CSSProperties}
                onClick={() => navigate(`artigo/${x.article.id}/pdf`)}
                role="button"
              >
                <div className="ann-card-top">
                  <span className="tag">{categoryInfo(x.h.category).label}</span>
                  <span className="muted small">marcação · p. {x.h.page}</span>
                </div>
                <blockquote>
                  “<Mark text={x.h.text} query={q} />”
                </blockquote>
                {x.h.comment && (
                  <p className="quote-comment">
                    <Mark text={x.h.comment} query={q} />
                  </p>
                )}
                <span className="muted small">
                  {timeAgo(x.at)} · <b><RichTitle text={x.article.title} max={80} /></b>
                </span>
              </div>
            ) : (
              <div
                key={x.n.id}
                className="card ann-card"
                style={{ '--c': noteKindInfo(x.n.kind).color } as React.CSSProperties}
                onClick={() => navigate(`artigo/${x.article.id}/anotacoes`)}
                role="button"
              >
                <div className="ann-card-top">
                  <span className="tag">
                    {noteKindInfo(x.n.kind).emoji} {noteKindInfo(x.n.kind).label}
                  </span>
                  {x.n.part && <span className="tag soft">{partLabel(x.n.part)}</span>}
                  <span className="muted small">nota{x.n.page ? ` · p. ${x.n.page}` : ''}</span>
                </div>
                <p className="pre">
                  <NoteText note={x.n} />
                </p>
                <span className="muted small">
                  {timeAgo(x.at)} · <b><RichTitle text={x.article.title} max={80} /></b>
                </span>
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
