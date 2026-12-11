import { Search } from 'lucide-react';
import { Empty, Highlight as Mark } from './ui';
import { CHECKLIST_FIELDS, FICHAMENTO_FIELDS, categoryInfo, noteKindInfo } from '../lib/types';
import { normalize, plain, shortAuthors } from '../lib/util';
import { navigate, useStore } from '../store';

interface Hit {
  articleId: string;
  tab: string;
  where: string;
  text: string;
}

const clip = (text: string, q: string, radius = 90) => {
  const i = normalize(text).indexOf(normalize(q));
  if (i < 0) return text.slice(0, radius * 2);
  const s = Math.max(0, i - radius);
  const e = Math.min(text.length, i + q.length + radius);
  return (s > 0 ? '…' : '') + text.slice(s, e) + (e < text.length ? '…' : '');
};

export default function SearchView({ q }: { q: string }) {
  const { lib } = useStore();
  const nq = normalize(q.trim());
  const has = (s?: string) => !!s && normalize(s).includes(nq);

  const groups = new Map<string, Hit[]>();
  if (nq.length >= 2) {
    for (const a of lib.articles) {
      const hits: Hit[] = [];
      const meta = `${plain(a.title)} · ${shortAuthors(a.authors)} · ${a.journal} · ${a.year} · ${a.doi}`;
      if (has(meta) || has(a.authors.map((x) => `${x.given} ${x.family}`).join(' '))) hits.push({ articleId: a.id, tab: 'fichamento', where: 'Dados do artigo', text: meta });
      if (has(a.abstract)) hits.push({ articleId: a.id, tab: 'dados', where: 'Resumo', text: clip(a.abstract, q) });
      for (const f of FICHAMENTO_FIELDS) if (has(a.fichamento[f.key])) hits.push({ articleId: a.id, tab: 'fichamento', where: `Fichamento · ${f.label}`, text: clip(a.fichamento[f.key]!, q) });
      for (const f of CHECKLIST_FIELDS) if (has(a.checklist[f.key])) hits.push({ articleId: a.id, tab: 'checklist', where: `Ficha metodológica · ${f.label}`, text: clip(a.checklist[f.key]!, q) });
      for (const h of a.highlights) {
        if (has(h.text)) hits.push({ articleId: a.id, tab: 'pdf', where: `Marcação · ${categoryInfo(h.category).label} · p. ${h.page}`, text: clip(h.text, q) });
        if (has(h.comment)) hits.push({ articleId: a.id, tab: 'pdf', where: `Comentário de marcação · p. ${h.page}`, text: clip(h.comment, q) });
      }
      for (const n of a.notes) if (has(n.text)) hits.push({ articleId: a.id, tab: 'anotacoes', where: `Nota · ${noteKindInfo(n.kind).label}`, text: clip(n.text, q) });
      for (const qq of lib.questions.filter((x) => x.articleId === a.id))
        if (has(qq.prompt) || has(qq.answer)) hits.push({ articleId: a.id, tab: 'perguntas', where: 'Pergunta de revisão', text: clip(`${qq.prompt} — ${qq.answer}`, q) });
      if (hits.length) groups.set(a.id, hits);
    }
  }
  const total = [...groups.values()].reduce((s, h) => s + h.length, 0);

  return (
    <div className="page">
      <h1 className="page-title">Busca</h1>
      {nq.length < 2 ? (
        <p className="muted">Digite pelo menos 2 caracteres na barra de busca acima. A busca percorre títulos, autores, fichamentos, fichas metodológicas, marcações, anotações e perguntas, ignorando acentos.</p>
      ) : (
        <p className="muted">
          {total} resultado{total !== 1 ? 's' : ''} em {groups.size} artigo{groups.size !== 1 ? 's' : ''} para “{q}”
        </p>
      )}
      {nq.length >= 2 && !groups.size && (
        <div className="card center-card">
          <Empty icon={<Search />} title="Nada encontrado" />
        </div>
      )}
      {[...groups.entries()].map(([id, hits]) => {
        const a = lib.articles.find((x) => x.id === id)!;
        return (
          <div key={id} className="card search-group">
            <button className="link search-title" onClick={() => navigate(`artigo/${id}`)}>
              <Mark text={plain(a.title)} query={q} />
            </button>
            <div className="meta">
              {shortAuthors(a.authors)} · {a.year}
            </div>
            {hits.map((h, i) => (
              <button key={i} className="search-hit" onClick={() => navigate(`artigo/${id}/${h.tab}`)}>
                <span className="tag">{h.where}</span>
                <span>
                  <Mark text={h.text} query={q} />
                </span>
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
