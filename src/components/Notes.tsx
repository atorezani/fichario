import { Fragment, useMemo, useRef, useState } from 'react';
import { Link2, Pencil, Trash2, X } from 'lucide-react';
import type { Article, Highlight, Mention, Note, NoteKind, NotePart } from '../lib/types';
import { CONNECTION_TYPES, NOTE_KINDS, NOTE_PARTS, noteKindInfo } from '../lib/types';
import { formatDate, normalize, nowIso, plain, uid } from '../lib/util';
import { navigate, useStore } from '../store';
import { RichTitle } from './ui';

/* ---------------- menções (@artigo) ---------------- */

export const mentionLabel = (a: Article) => `${a.authors[0]?.family || plain(a.title).split(/\s+/).slice(0, 3).join(' ')}${a.year ? ' ' + a.year : ''}`.trim();

/** Só as menções cujo "@rótulo" ainda está no texto. */
const keepMentions = (text: string, mentions: Mention[]) => mentions.filter((m, i, arr) => text.includes('@' + m.label) && arr.findIndex((x) => x.id === m.id) === i);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Texto da nota com as menções como links para os artigos. */
export function NoteText({ note }: { note: Pick<Note, 'text' | 'mentions'> }) {
  const { lib } = useStore();
  const ms = (note.mentions || []).filter((m) => note.text.includes('@' + m.label));
  if (!ms.length) return <>{note.text}</>;
  const re = new RegExp('@(' + [...ms].sort((a, b) => b.label.length - a.label.length).map((m) => escapeRe(m.label)).join('|') + ')', 'g');
  const parts = note.text.split(re);
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{p}</Fragment>;
        const m = ms.find((x) => x.label === p)!;
        const art = lib.articles.find((a) => a.id === m.id);
        return (
          <button
            key={i}
            className="mention"
            title={art ? plain(art.title) : 'Artigo removido da biblioteca'}
            onClick={(e) => {
              e.stopPropagation();
              if (art) navigate(`artigo/${art.id}`);
            }}
          >
            @{p}
          </button>
        );
      })}
    </>
  );
}

/** Caixa de texto que sugere artigos da biblioteca ao digitar @. */
function MentionInput({
  value,
  mentions,
  onChange,
  onSubmit,
  exclude,
  placeholder,
  autoFocus,
}: {
  value: string;
  mentions: Mention[];
  onChange: (text: string, mentions: Mention[]) => void;
  onSubmit?: () => void;
  exclude: string;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const { lib } = useStore();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQueryRaw] = useState<{ q: string; start: number } | null>(null);
  const setQuery = setQueryRaw;
  // texto apagado (nota salva) → fecha a lista
  if (!value && query) setQueryRaw(null);
  const [sel, setSel] = useState(0);

  const results = useMemo(() => {
    if (!query) return [];
    const nq = normalize(query.q);
    return lib.articles
      .filter((a) => a.id !== exclude)
      .filter((a) => !nq || normalize(`${a.authors.map((x) => x.family).join(' ')} ${a.year} ${a.title}`).includes(nq))
      .slice(0, 6);
  }, [query, lib.articles, exclude]);

  const detect = (text: string, caret: number) => {
    const before = text.slice(0, caret);
    const m = before.match(/(?:^|\s)@([^@\n]{0,40})$/);
    const q = m?.[1] ?? '';
    // já é uma menção feita, ou a pessoa seguiu escrevendo depois de um @ sem resultado
    const done = mentions.some((x) => q.startsWith(x.label));
    const nq = normalize(q);
    const anyHit = lib.articles.some((a) => a.id !== exclude && normalize(`${a.authors.map((x) => x.family).join(' ')} ${a.year} ${a.title}`).includes(nq));
    if (m && !done && !q.includes('  ') && (anyHit || !q.includes(' '))) {
      setQuery({ q: m[1], start: caret - m[1].length - 1 });
      setSel(0);
    } else setQuery(null);
  };

  const pick = (a: Article) => {
    if (!query || !ref.current) return;
    const caret = ref.current.selectionStart;
    let label = mentionLabel(a);
    // mesmo rótulo para artigos diferentes → acrescenta uma palavra do título
    if (mentions.some((m) => m.label === label && m.id !== a.id)) label += ' ' + plain(a.title).split(/\s+/)[0];
    const text = value.slice(0, query.start) + '@' + label + ' ' + value.slice(caret);
    const next = [...mentions.filter((m) => m.id !== a.id), { id: a.id, label }];
    onChange(text, keepMentions(text, next));
    setQuery(null);
    const pos = query.start + label.length + 2;
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  };

  const autosize = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 2 + 'px';
  };

  return (
    <div className="mention-input">
      <textarea
        ref={(el) => {
          ref.current = el;
          autosize(el);
        }}
        rows={3}
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(e) => {
          onChange(e.target.value, keepMentions(e.target.value, mentions));
          detect(e.target.value, e.target.selectionStart);
          autosize(e.target);
        }}
        onClick={(e) => detect(value, e.currentTarget.selectionStart)}
        onBlur={() => setTimeout(() => setQuery(null), 150)}
        onKeyDown={(e) => {
          if (query && results.length) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSel((s) => (s + 1) % results.length);
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSel((s) => (s - 1 + results.length) % results.length);
              return;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault();
              pick(results[sel]);
              return;
            }
          }
          if (e.key === 'Escape' && query) {
            e.stopPropagation();
            setQuery(null);
            return;
          }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            setQuery(null);
            onSubmit?.();
          }
        }}
      />
      {query && (
        <div className="mention-list">
          {results.length ? (
            results.map((a, i) => (
              <button
                key={a.id}
                className={i === sel ? 'on' : ''}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(a);
                }}
              >
                <b>{mentionLabel(a)}</b>
                <span>
                  <RichTitle text={a.title} max={70} />
                </span>
              </button>
            ))
          ) : (
            <div className="dropdown-empty">Nenhum artigo da biblioteca com “{query.q}”.</div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- escrever uma nota ---------------- */

function KindPicker({ value, onChange }: { value: NoteKind; onChange: (k: NoteKind) => void }) {
  return (
    <div className="kind-picker" role="radiogroup" aria-label="Tipo de nota">
      {NOTE_KINDS.map((k) => (
        <button
          key={k.key}
          role="radio"
          aria-checked={value === k.key}
          className={value === k.key ? 'on' : ''}
          style={{ '--c': k.color } as React.CSSProperties}
          onClick={() => onChange(k.key)}
          title={k.hint}
        >
          <span>{k.emoji}</span> {k.label}
        </button>
      ))}
    </div>
  );
}

function PartSelect({ value, onChange }: { value?: NotePart; onChange: (p?: NotePart) => void }) {
  return (
    <select className="part-select" value={value || ''} onChange={(e) => onChange((e.target.value || undefined) as NotePart | undefined)} aria-label="Parte do artigo">
      <option value="">Parte do artigo…</option>
      {NOTE_PARTS.map((p) => (
        <option key={p.key} value={p.key}>
          {p.label}
        </option>
      ))}
    </select>
  );
}

/** Escrever nota nova. No leitor, guarda a página atual e, se vier de uma marcação, liga-se a ela. */
export function NoteComposer({
  article,
  page,
  highlight,
  onClearHighlight,
  compact,
}: {
  article: Article;
  page?: number;
  highlight?: Highlight;
  onClearHighlight?: () => void;
  compact?: boolean;
}) {
  const { updateArticle } = useStore();
  const [text, setText] = useState('');
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [kind, setKind] = useState<NoteKind>('observacao');
  const [part, setPart] = useState<NotePart | undefined>();
  const save = () => {
    if (!text.trim()) return;
    const t = nowIso();
    const note: Note = {
      id: uid(),
      text: text.trim(),
      kind,
      ...(part ? { part } : {}),
      ...(highlight ? { highlightId: highlight.id, page: highlight.page } : page ? { page } : {}),
      ...(mentions.length ? { mentions: keepMentions(text, mentions) } : {}),
      createdAt: t,
      updatedAt: t,
    };
    updateArticle(article.id, (a) => ({ notes: [note, ...a.notes] }));
    setText('');
    setMentions([]);
    setPart(undefined);
    setKind('observacao');
    onClearHighlight?.();
  };
  return (
    <div className={'note-new' + (compact ? ' compact' : '')}>
      {highlight && (
        <div className="note-about">
          <span>Sobre o trecho (p. {highlight.page}):</span>
          <blockquote>“{highlight.text.length > 160 ? highlight.text.slice(0, 160) + '…' : highlight.text}”</blockquote>
          <button className="icon-btn sm" onClick={onClearHighlight} aria-label="Não ligar a este trecho">
            <X size={13} />
          </button>
        </div>
      )}
      <MentionInput
        value={text}
        mentions={mentions}
        exclude={article.id}
        onChange={(t, m) => {
          setText(t);
          setMentions(m);
          if (m.length && !mentions.length && kind === 'observacao') setKind('conexao');
        }}
        onSubmit={save}
        autoFocus={!!highlight}
        placeholder={'Seu pensamento enquanto lê…  Digite @ para citar outro artigo da biblioteca.'}
      />
      <KindPicker value={kind} onChange={setKind} />
      <div className="note-new-foot">
        <PartSelect value={part} onChange={setPart} />
        {!highlight && page ? <span className="muted small">p. {page}</span> : null}
        <span className="hint">Ctrl+Enter salva</span>
        <button className="btn primary sm" onClick={save} disabled={!text.trim()}>
          Salvar nota
        </button>
      </div>
    </div>
  );
}

/* ---------------- ligar menções às conexões ---------------- */

function LinkPrompt({ article, note }: { article: Article; note: Note }) {
  const { lib, addConnection, updateArticle } = useStore();
  const [types, setTypes] = useState<Record<string, string>>({});
  const connected = (id: string) => lib.connections.some((c) => (c.from === article.id && c.to === id) || (c.to === article.id && c.from === id));
  const pending = (note.mentions || []).filter((m) => lib.articles.some((a) => a.id === m.id) && !connected(m.id) && !(note.linkDismissed || []).includes(m.id));
  if (!pending.length) return null;
  return (
    <div className="link-prompt">
      {pending.map((m) => {
        const other = lib.articles.find((a) => a.id === m.id)!;
        return (
          <div key={m.id} className="link-row">
            <Link2 size={14} />
            <span>
              Este artigo
              <select value={types[m.id] || 'relacionado a'} onChange={(e) => setTypes({ ...types, [m.id]: e.target.value })} aria-label="Tipo de conexão">
                {CONNECTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <b title={plain(other.title)}>{m.label}</b>
            </span>
            <button
              className="btn primary sm"
              onClick={() => addConnection({ from: article.id, to: m.id, type: types[m.id] || 'relacionado a', note: note.text, noteId: note.id })}
            >
              Ligar
            </button>
            <button
              className="link small"
              onClick={() =>
                updateArticle(article.id, (a) => ({
                  notes: a.notes.map((n) => (n.id === note.id ? { ...n, linkDismissed: [...(n.linkDismissed || []), m.id] } : n)),
                }))
              }
            >
              Agora não
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- mostrar uma nota ---------------- */

export function NoteCard({ article, note, onGoPage }: { article: Article; note: Note; onGoPage?: (page: number, highlightId?: string) => void }) {
  const { lib, updateArticle } = useStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ text: note.text, mentions: note.mentions || [] });
  const info = noteKindInfo(note.kind);
  const hl = note.highlightId ? article.highlights.find((h) => h.id === note.highlightId) : undefined;
  const patch = (p: Partial<Note>) => updateArticle(article.id, (a) => ({ notes: a.notes.map((n) => (n.id === note.id ? { ...n, ...p, updatedAt: nowIso() } : n)) }));
  const linked = (note.mentions || []).filter((m) => lib.connections.some((c) => c.noteId === note.id && (c.to === m.id || c.from === m.id)));
  return (
    <div className="note" style={{ '--c': info.color } as React.CSSProperties}>
      <div className="note-top">
        <select className="kind-select" value={note.kind} onChange={(e) => patch({ kind: e.target.value as NoteKind })} aria-label="Tipo de nota">
          {NOTE_KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.emoji} {k.label}
            </option>
          ))}
        </select>
        <PartSelect value={note.part} onChange={(part) => patch({ part })} />
        {note.page && onGoPage ? (
          <button className="link small" onClick={() => onGoPage(note.page!, note.highlightId)}>
            p. {note.page}
          </button>
        ) : note.page ? (
          <span className="muted small">p. {note.page}</span>
        ) : null}
        <div className="spacer" />
        <button className="icon-btn sm" onClick={() => setEditing((e) => !e)} aria-label="Editar nota" title="Editar">
          <Pencil size={13} />
        </button>
        <button className="icon-btn sm danger" onClick={() => confirm('Excluir esta nota?') && updateArticle(article.id, (a) => ({ notes: a.notes.filter((x) => x.id !== note.id) }))} aria-label="Excluir nota">
          <Trash2 size={13} />
        </button>
      </div>
      {hl && (
        <blockquote className="note-quote" onClick={() => onGoPage?.(hl.page, hl.id)}>
          “{hl.text.length > 200 ? hl.text.slice(0, 200) + '…' : hl.text}”
        </blockquote>
      )}
      {editing ? (
        <>
          <MentionInput
            value={draft.text}
            mentions={draft.mentions}
            exclude={article.id}
            autoFocus
            onChange={(text, mentions) => setDraft({ text, mentions })}
            onSubmit={() => {
              patch({ text: draft.text.trim(), mentions: keepMentions(draft.text, draft.mentions) });
              setEditing(false);
            }}
          />
          <div className="note-edit-foot">
            <button className="btn ghost sm" onClick={() => setEditing(false)}>
              Cancelar
            </button>
            <button
              className="btn primary sm"
              onClick={() => {
                patch({ text: draft.text.trim(), mentions: keepMentions(draft.text, draft.mentions) });
                setEditing(false);
              }}
            >
              Salvar
            </button>
          </div>
        </>
      ) : (
        <p className="note-text" onDoubleClick={() => setEditing(true)}>
          <NoteText note={note} />
        </p>
      )}
      <LinkPrompt article={article} note={note} />
      <div className="note-meta muted small">
        {formatDate(note.createdAt)}
        {linked.length > 0 && <> · 🔗 ligada a {linked.map((m) => m.label).join(', ')}</>}
      </div>
    </div>
  );
}

/** Lista de notas de um artigo (aba Anotações e leitor). */
export function NotesList({ article, notes, onGoPage }: { article: Article; notes: Note[]; onGoPage?: (page: number, highlightId?: string) => void }) {
  if (!notes.length) return <p className="muted small pad">Nenhuma nota ainda. Escreva acima o que pensar durante a leitura.</p>;
  return (
    <div className="notes-list">
      {notes.map((n) => (
        <NoteCard key={n.id} article={article} note={n} onGoPage={onGoPage} />
      ))}
    </div>
  );
}
