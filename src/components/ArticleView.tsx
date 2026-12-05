import { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Check, Circle, Clock, XCircle, ExternalLink, FileUp, Link2, Plus, Star, Trash2 } from 'lucide-react';
import PdfViewer from './PdfViewer';
import { ArticleChips, AutoText, CopyButton, Cover, Empty, GroupPicker, ProgressRing, RichTitle } from './ui';
import MetadataForm, { fromDraft, toDraft } from './MetadataForm';
import type { Article, Category, Note, Status } from '../lib/types';
import { CATEGORIES, CHECKLIST_FIELDS, CONNECTION_TYPES, FICHAMENTO_FIELDS, FICHAMENTO_GROUPS, STAGE_ORDER, STATUS_LABEL, categoryInfo } from '../lib/types';
import { abnt, apa, bibtex, copyRich, fetchByDoi, inTextCite } from '../lib/citation';
import { savePdf } from '../lib/storage';
import { findAccessions, fichamentoCompletion, formatDate, formatDuration, nowIso, plain, progressOf, readTextPages, shortAuthors, suggestRelated, textPages, uid } from '../lib/util';
import { STAGE_INFO, confirmStage, criteriaFor, nextStage } from '../lib/stages';
import { nextRevisit } from '../lib/srs';
import { navigate, useStore } from '../store';

const TABS = [
  { key: 'fichamento', label: 'Fichamento' },
  { key: 'pdf', label: 'Ler PDF' },
  { key: 'checklist', label: 'Ficha metodológica' },
  { key: 'marcacoes', label: 'Marcações' },
  { key: 'anotacoes', label: 'Anotações' },
  { key: 'perguntas', label: 'Perguntas de revisão' },
  { key: 'conexoes', label: 'Conexões' },
  { key: 'dados', label: 'Dados e referência' },
];

export default function ArticleView({ id, tab }: { id: string; tab?: string }) {
  const { lib, updateArticle, deleteArticle } = useStore();
  const article = lib.articles.find((a) => a.id === id);
  const active = tab && TABS.some((t) => t.key === tab) ? tab : 'fichamento';

  useEffect(() => {
    if (article) updateArticle(article.id, { openedAt: nowIso() }, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!article) return <Empty icon={<BookOpen />} title="Artigo não encontrado" />;

  const counts: Record<string, number> = {
    marcacoes: article.highlights.length,
    anotacoes: article.notes.length,
    perguntas: lib.questions.filter((q) => q.articleId === id).length,
    conexoes: lib.connections.filter((c) => c.from === id || c.to === id).length,
  };

  const setStatus = (status: Status) => {
    if (!confirmStage(article, status, counts.perguntas)) return;
    updateArticle(id, (a) => ({ status, ...(status === 'concluido' && !a.revisit ? { revisit: nextRevisit(a) } : {}) }));
  };

  return (
    <div className={'article-view' + (active === 'pdf' ? ' reading' : '')}>
      <div className="article-head">
        <button className="link back" onClick={() => history.length > 1 ? history.back() : navigate('biblioteca')}>
          <ArrowLeft size={15} /> Voltar
        </button>
        <div className="article-head-main">
          {active !== 'pdf' && <Cover article={article} size="lg" />}
          <div className="article-head-text">
            <h1>
              <RichTitle text={article.title} />
            </h1>
            <div className="meta">
              {shortAuthors(article.authors)} · {article.year || 's.d.'}
              {article.journal && <> · <i>{article.journal}</i></>}
              {article.doi && (
                <>
                  {' · '}
                  <a href={`https://doi.org/${article.doi}`} target="_blank" rel="noreferrer">
                    doi:{article.doi} <ExternalLink size={11} />
                  </a>
                </>
              )}
            </div>
            {active !== 'pdf' && <ArticleChips article={article} limit={8} />}
          </div>
          <div className="article-head-side">
            <select className={`status-select ${article.status}`} value={article.status} onChange={(e) => setStatus(e.target.value as Status)} aria-label="Etapa de leitura">
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <button className={'icon-btn' + (article.favorite ? ' star' : '')} onClick={() => updateArticle(id, { favorite: !article.favorite })} aria-label="Favorito">
              <Star size={18} fill={article.favorite ? 'currentColor' : 'none'} />
            </button>
            <button
              className="icon-btn danger"
              aria-label="Excluir artigo"
              onClick={() => {
                if (confirm(`Excluir “${plain(article.title)}”? O PDF, as marcações, anotações e perguntas também serão apagados.`)) {
                  deleteArticle(id);
                  navigate('biblioteca');
                }
              }}
            >
              <Trash2 size={17} />
            </button>
          </div>
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.key} className={active === t.key ? 'active' : ''} onClick={() => navigate(`artigo/${id}/${t.key}`)}>
              {t.label}
              {counts[t.key] ? <span className="count">{counts[t.key]}</span> : null}
            </button>
          ))}
        </nav>
      </div>

      <div className="article-body">
        {active === 'fichamento' && <Fichamento article={article} setStatus={setStatus} questionCount={counts.perguntas} />}
        {active === 'pdf' && (article.pdfFile ? <PdfViewer article={article} /> : <AttachPdf article={article} />)}
        {active === 'checklist' && <Checklist article={article} />}
        {active === 'marcacoes' && <Marcacoes article={article} />}
        {active === 'anotacoes' && <Notes article={article} />}
        {active === 'perguntas' && <Questions article={article} />}
        {active === 'conexoes' && <Connections article={article} />}
        {active === 'dados' && <Dados article={article} />}
      </div>
    </div>
  );
}

function Fichamento({ article, setStatus, questionCount }: { article: Article; setStatus: (s: Status) => void; questionCount: number }) {
  const { updateArticle } = useStore();
  const pct = fichamentoCompletion(article);
  return (
    <div className="two-col">
      <div className="card">
        <div className="card-head">
          <h2>Fichamento</h2>
          <span className="muted small">{Math.round(pct * 8)} de 8 campos preenchidos</span>
        </div>
        {FICHAMENTO_GROUPS.map((g) => (
          <section key={g.key} className={`fich-group ${g.key}`}>
            <div className="fich-group-head">
              <h3>{g.title}</h3>
              {g.key === 'citar' && <span className="cite-tag">Cite como {inTextCite(article)}</span>}
            </div>
            <p className="small fich-group-desc">{g.desc}</p>
            {FICHAMENTO_FIELDS.filter((f) => f.group === g.key).map((f) => {
              const v = article.fichamento[f.key] || '';
              return (
                <div key={f.key} className="fich-field">
                  <div className="fich-label">
                    <label htmlFor={`f-${f.key}`}>{f.label}</label>
                    {g.key === 'citar' && v.trim() && (
                      <CopyButton label="Copiar com citação" onCopy={() => navigator.clipboard.writeText(`${v.trim().replace(/[.\s]+$/, '')} ${inTextCite(article)}.`)} />
                    )}
                  </div>
                  <AutoText
                    id={`f-${f.key}`}
                    value={v}
                    onChange={(e) => updateArticle(article.id, (a) => ({ fichamento: { ...a.fichamento, [f.key]: e.target.value } }))}
                    placeholder="Escreva com as suas palavras…"
                  />
                </div>
              );
            })}
          </section>
        ))}
      </div>
      <SideSummary article={article} setStatus={setStatus} questionCount={questionCount} />
    </div>
  );
}

function StageCard({ article, setStatus, questionCount }: { article: Article; setStatus: (s: Status) => void; questionCount: number }) {
  const cur = article.status;
  const idx = STAGE_ORDER.indexOf(cur);
  const next = nextStage(cur);
  const crit = criteriaFor(cur, article, questionCount);
  const n = textPages(article);
  return (
    <div className="card stage-card">
      <div className="card-head">
        <h3>Etapa de leitura</h3>
      </div>
      {cur === 'descartado' ? (
        <div className="stage-discarded">
          <XCircle size={16} /> Descartado
          <button className="link" onClick={() => setStatus('para-ler')}>
            Voltar para “Para ler”
          </button>
        </div>
      ) : (
        <ol className="stepper">
          {STAGE_ORDER.map((s, i) => (
            <li key={s} className={i < idx ? 'done' : i === idx ? 'cur' : ''}>
              <button onClick={() => s !== cur && setStatus(s)} title={STAGE_INFO[s].desc}>
                <span className="dot">{i < idx ? <Check size={11} /> : i + 1}</span>
                {STAGE_INFO[s].short}
              </button>
            </li>
          ))}
        </ol>
      )}
      {cur !== 'descartado' && <p className="small muted stage-desc">{STAGE_INFO[cur].desc}</p>}
      {crit.length > 0 && (
        <ul className="criteria">
          {crit.map((c) => (
            <li key={c.label} className={c.ok ? 'ok' : ''}>
              {c.ok ? <Check size={14} /> : <Circle size={14} />} {c.label}
            </li>
          ))}
        </ul>
      )}
      <div className="stage-actions">
        {next && cur !== 'descartado' && (
          <button className="btn primary sm" onClick={() => setStatus(next)}>
            Avançar para {STAGE_INFO[next].short}
          </button>
        )}
        {(cur === 'para-ler' || cur === 'triagem') && (
          <button className="btn sm" onClick={() => setStatus('descartado')}>
            Descartar
          </button>
        )}
      </div>
      <div className="indicators">
        <div>
          <ProgressRing value={progressOf(article)} />
          <span className="small muted">Texto lido{n ? ` · ${readTextPages(article)}/${n} p.` : ''}</span>
        </div>
        <div>
          <ProgressRing value={fichamentoCompletion(article)} />
          <span className="small muted">Fichamento</span>
        </div>
      </div>
      <div className="indicator-line small muted">
        <span>{article.highlights.length} marcações</span>
        <span>{questionCount} perguntas</span>
        <span>
          <Clock size={12} /> {formatDuration(article.readingSeconds)} de leitura
        </span>
      </div>
    </div>
  );
}

function SideSummary({ article, setStatus, questionCount }: { article: Article; setStatus: (s: Status) => void; questionCount: number }) {
  const { updateArticle } = useStore();
  return (
    <div className="side-stack">
      <StageCard article={article} setStatus={setStatus} questionCount={questionCount} />
      <div className="card">
        <div className="card-head">
          <h3>Organização</h3>
        </div>
        <span className="field-label">Projetos</span>
        <GroupPicker kind="projects" value={article.projectIds} onChange={(projectIds) => updateArticle(article.id, { projectIds })} />
        <span className="field-label mt">Temas</span>
        <GroupPicker kind="themes" value={article.themeIds} onChange={(themeIds) => updateArticle(article.id, { themeIds })} />
      </div>
      <SideSummaryRefs article={article} />
      {article.abstract && (
        <div className="card">
          <div className="card-head">
            <h3>Resumo (abstract)</h3>
          </div>
          <p className="abstract">{article.abstract}</p>
        </div>
      )}
    </div>
  );
}

function AttachPdf({ article }: { article: Article }) {
  const { updateArticle } = useStore();
  const [busy, setBusy] = useState(false);
  return (
    <div className="card center-card">
      <Empty icon={<FileUp />} title="Nenhum PDF anexado">
        <p className="muted">Anexe o PDF para ler e marcar trechos aqui mesmo. O arquivo é copiado para a pasta da sua biblioteca.</p>
        <label className="btn primary">
          <input
            type="file"
            accept="application/pdf"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setBusy(true);
              const name = `${article.id}.pdf`;
              await savePdf(name, f);
              updateArticle(article.id, { pdfFile: name, numPages: undefined, lastPage: 1, maxPage: 0, readPages: [], textEndPage: undefined, textEndSource: undefined, readingSeconds: 0 });
              setBusy(false);
            }}
          />
          <FileUp size={15} /> {busy ? 'Copiando…' : 'Anexar PDF'}
        </label>
      </Empty>
    </div>
  );
}

function Checklist({ article }: { article: Article }) {
  const { updateArticle } = useStore();
  const acc = findAccessions(article.checklist.dados || '');
  const filled = CHECKLIST_FIELDS.filter((f) => (article.checklist[f.key] || '').trim()).length;
  return (
    <div className="card narrow">
      <div className="card-head">
        <h2>Ficha metodológica</h2>
        <span className="muted small">
          {filled} de {CHECKLIST_FIELDS.length} itens
        </span>
      </div>
      <p className="muted small">Como o estudo foi feito: registre o que o artigo informa (ou deixa de informar). Os códigos de acesso viram links automaticamente.</p>
      {CHECKLIST_FIELDS.map((f) => (
        <label key={f.key} className="fich-field">
          <span>{f.label}</span>
          <AutoText
            value={article.checklist[f.key] || ''}
            placeholder={f.hint}
            onChange={(e) => updateArticle(article.id, (a) => ({ checklist: { ...a.checklist, [f.key]: e.target.value } }))}
          />
          {f.key === 'dados' && acc.length > 0 && (
            <div className="accessions">
              {acc.map((x) => (
                <a key={x.id} href={x.url} target="_blank" rel="noreferrer" className="acc">
                  <small>{x.db}</small> {x.id} <ExternalLink size={11} />
                </a>
              ))}
            </div>
          )}
        </label>
      ))}
    </div>
  );
}

function Marcacoes({ article }: { article: Article }) {
  const goto = () => navigate(`artigo/${article.id}/pdf`);
  if (!article.highlights.length)
    return (
      <div className="card center-card">
        <Empty icon={<BookOpen />} title="Nenhuma marcação ainda">
          <p className="muted">Na aba “Ler PDF”, selecione um trecho e escolha: trecho importante, conceito, método, resultado ou ideia.</p>
          {article.pdfFile && (
            <button className="btn primary" onClick={goto}>
              Abrir PDF
            </button>
          )}
        </Empty>
      </div>
    );
  return (
    <div className="cat-columns">
      {CATEGORIES.map((c) => {
        const items = article.highlights.filter((h) => h.category === c.key).sort((a, b) => a.page - b.page);
        return (
          <section key={c.key} className="card cat-col" style={{ '--c': c.solid } as React.CSSProperties}>
            <h3>
              <i />
              {c.label} <span className="muted">({items.length})</span>
            </h3>
            {items.map((h) => (
              <div key={h.id} className="quote">
                <blockquote>“{h.text}”</blockquote>
                {h.comment && <p className="quote-comment">{h.comment}</p>}
                <button className="link small" onClick={goto}>
                  p. {h.page}
                </button>
              </div>
            ))}
            {!items.length && <p className="muted small">—</p>}
          </section>
        );
      })}
    </div>
  );
}

function Notes({ article }: { article: Article }) {
  const { updateArticle } = useStore();
  const [text, setText] = useState('');
  const [cat, setCat] = useState<Note['category']>('geral');
  const add = () => {
    if (!text.trim()) return;
    const t = nowIso();
    updateArticle(article.id, (a) => ({ notes: [{ id: uid(), text: text.trim(), category: cat, createdAt: t, updatedAt: t }, ...a.notes] }));
    setText('');
  };
  const patch = (nid: string, p: Partial<Note>) =>
    updateArticle(article.id, (a) => ({ notes: a.notes.map((n) => (n.id === nid ? { ...n, ...p, updatedAt: nowIso() } : n)) }));
  return (
    <div className="card narrow">
      <div className="card-head">
        <h2>Anotações</h2>
      </div>
      <div className="note-new">
        <AutoText placeholder="Nova anotação: uma ideia, uma dúvida, uma ligação com o seu projeto…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && add()} />
        <div className="note-new-foot">
          <CategorySelect value={cat} onChange={setCat} />
          <span className="hint">Ctrl+Enter para salvar</span>
          <button className="btn primary sm" onClick={add} disabled={!text.trim()}>
            <Plus size={14} /> Adicionar
          </button>
        </div>
      </div>
      {article.notes.map((n) => (
        <div key={n.id} className="note" style={{ '--c': n.category === 'geral' ? 'var(--border-strong)' : categoryInfo(n.category).solid } as React.CSSProperties}>
          <AutoText value={n.text} onChange={(e) => patch(n.id, { text: e.target.value })} />
          <div className="note-foot">
            <CategorySelect value={n.category} onChange={(category) => patch(n.id, { category })} />
            <span className="muted small">{formatDate(n.createdAt)}</span>
            <div className="spacer" />
            <button className="icon-btn sm danger" onClick={() => confirm('Excluir anotação?') && updateArticle(article.id, (a) => ({ notes: a.notes.filter((x) => x.id !== n.id) }))} aria-label="Excluir anotação">
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function CategorySelect({ value, onChange }: { value: Note['category']; onChange: (c: Note['category']) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as Category | 'geral')} aria-label="Categoria">
      <option value="geral">Geral</option>
      {CATEGORIES.map((c) => (
        <option key={c.key} value={c.key}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

function Questions({ article }: { article: Article }) {
  const { lib, addQuestion, updateQuestion, deleteQuestion } = useStore();
  const qs = lib.questions.filter((q) => q.articleId === article.id);
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState('');
  return (
    <div className="card narrow">
      <div className="card-head">
        <h2>Perguntas de revisão</h2>
      </div>
      <p className="muted small">Crie perguntas para testar a sua memória. Elas aparecem em “Revisões” em intervalos crescentes (repetição espaçada).</p>
      <div className="q-new">
        <AutoText placeholder="Pergunta — ex.: Qual foi o Fst médio entre as populações e o que ele indica?" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <AutoText placeholder="Resposta" value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <button
          className="btn primary sm"
          disabled={!prompt.trim()}
          onClick={() => {
            addQuestion(article.id, prompt.trim(), answer.trim());
            setPrompt('');
            setAnswer('');
          }}
        >
          <Plus size={14} /> Adicionar pergunta
        </button>
      </div>
      {qs.map((q) => (
        <div key={q.id} className="q-item">
          <AutoText value={q.prompt} onChange={(e) => updateQuestion(q.id, { prompt: e.target.value })} aria-label="Pergunta" />
          <AutoText className="answer" value={q.answer} onChange={(e) => updateQuestion(q.id, { answer: e.target.value })} aria-label="Resposta" />
          <div className="note-foot">
            <span className="muted small">Próxima revisão: {formatDate(q.due)}</span>
            <div className="spacer" />
            <button className="icon-btn sm danger" onClick={() => confirm('Excluir pergunta?') && deleteQuestion(q.id)} aria-label="Excluir pergunta">
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Connections({ article }: { article: Article }) {
  const { lib, addConnection, deleteConnection } = useStore();
  const [target, setTarget] = useState('');
  const [type, setType] = useState<string>(CONNECTION_TYPES[0]);
  const [note, setNote] = useState('');
  const conns = lib.connections.filter((c) => c.from === article.id || c.to === article.id);
  const suggestions = suggestRelated(lib, article);
  const others = lib.articles.filter((a) => a.id !== article.id).sort((a, b) => plain(a.title).localeCompare(plain(b.title), 'pt-BR'));
  const title = (id: string) => lib.articles.find((a) => a.id === id)?.title || '(removido)';
  return (
    <div className="two-col">
      <div className="card">
        <div className="card-head">
          <h2>Conexões</h2>
        </div>
        <div className="conn-new">
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tipo de conexão">
            {CONNECTION_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Artigo">
            <option value="">Escolha um artigo…</option>
            {others.map((a) => (
              <option key={a.id} value={a.id}>
                {plain(a.title).slice(0, 90)} ({a.year})
              </option>
            ))}
          </select>
          <input placeholder="Nota (opcional): por que se conectam?" value={note} onChange={(e) => setNote(e.target.value)} />
          <button
            className="btn primary sm"
            disabled={!target}
            onClick={() => {
              addConnection({ from: article.id, to: target, type, note });
              setTarget('');
              setNote('');
            }}
          >
            <Link2 size={14} /> Conectar
          </button>
        </div>
        {!conns.length && <p className="muted small">Nenhuma conexão ainda.</p>}
        {conns.map((c) => {
          const out = c.from === article.id;
          const other = out ? c.to : c.from;
          return (
            <div key={c.id} className="conn">
              <div>
                <span className="muted small">{out ? `Este artigo ${c.type}` : `${c.type} este artigo:`}</span>
                <button className="link conn-title" onClick={() => navigate(`artigo/${other}`)}>
                  <RichTitle text={title(other)} />
                </button>
                {c.note && <p className="small">{c.note}</p>}
              </div>
              <button className="icon-btn sm danger" onClick={() => deleteConnection(c.id)} aria-label="Remover conexão">
                <Trash2 size={14} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="card">
        <div className="card-head">
          <h3>Sugestões de conexão</h3>
        </div>
        <p className="muted small">Artigos com temas, projetos ou palavras-chave em comum.</p>
        {!suggestions.length && <p className="muted small">Sem sugestões por enquanto. Atribua temas aos artigos para melhorar as sugestões.</p>}
        {suggestions.map((s) => (
          <div key={s.article.id} className="sugg">
            <button className="link conn-title" onClick={() => navigate(`artigo/${s.article.id}`)}>
              <RichTitle text={s.article.title} />
            </button>
            <div className="muted small">
              {s.sharedThemes.map((t) => lib.themes.find((x) => x.id === t)?.name).join(', ')}
              {s.sharedThemes.length && s.sharedWords.length ? ' · ' : ''}
              {s.sharedWords.slice(0, 4).join(', ')}
            </div>
            <button className="btn ghost sm" onClick={() => addConnection({ from: article.id, to: s.article.id, type: 'relacionado a', note: '' })}>
              <Link2 size={13} /> Conectar
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Dados({ article }: { article: Article }) {
  const { updateArticle } = useStore();
  const [draft, setDraft] = useState(() => toDraft(article));
  const [msg, setMsg] = useState('');
  const dirty = JSON.stringify(fromDraft(draft)) !== JSON.stringify(fromDraft(toDraft(article)));
  const bib = bibtex(article);
  return (
    <div className="two-col">
      <div className="card">
        <div className="card-head">
          <h2>Dados do artigo</h2>
          {article.doi && (
            <button
              className="btn ghost sm"
              onClick={async () => {
                setMsg('Atualizando…');
                try {
                  setDraft(toDraft(await fetchByDoi(article.doi)));
                  setMsg('Dados recarregados do DOI. Revise e salve.');
                } catch (e) {
                  setMsg((e as Error).message);
                }
              }}
            >
              Recarregar pelo DOI
            </button>
          )}
        </div>
        {msg && <p className="info">{msg}</p>}
        <MetadataForm value={draft} onChange={setDraft} />
        <div className="modal-foot">
          <button className="btn primary" disabled={!dirty} onClick={() => updateArticle(article.id, fromDraft(draft))}>
            Salvar alterações
          </button>
        </div>
      </div>
      <div className="side-stack">
        <SideSummaryRefs article={article} />
        <div className="card">
          <div className="card-head">
            <h3>BibTeX</h3>
            <CopyButton onCopy={() => navigator.clipboard.writeText(bib)} />
          </div>
          <pre className="bibtex">{bib}</pre>
        </div>
        <div className="card small muted">
          Adicionado em {formatDate(article.createdAt)} · atualizado {formatDate(article.updatedAt)}
          {article.revisit && <> · próxima revisita {formatDate(article.revisit.due)}</>}
        </div>
      </div>
    </div>
  );
}

function SideSummaryRefs({ article }: { article: Article }) {
  const ref = abnt(article);
  const refApa = apa(article);
  return (
    <div className="card">
      <div className="card-head">
        <h3>Referências</h3>
      </div>
      <div className="ref-block">
        <div className="ref-label">
          ABNT <CopyButton onCopy={() => copyRich(ref.text, ref.html)} />
        </div>
        <p className="ref" dangerouslySetInnerHTML={{ __html: ref.html }} />
      </div>
      <div className="ref-block">
        <div className="ref-label">
          APA <CopyButton onCopy={() => copyRich(refApa.text, refApa.html)} />
        </div>
        <p className="ref" dangerouslySetInnerHTML={{ __html: refApa.html }} />
      </div>
    </div>
  );
}
