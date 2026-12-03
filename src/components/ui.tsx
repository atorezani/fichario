import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, Plus, X } from 'lucide-react';
import type { Article, Group } from '../lib/types';
import { GROUP_COLORS, STATUS_LABEL } from '../lib/types';
import { navigate, useStore } from '../store';
import { inlineHtml, normalize, plain, progressOf, shortAuthors } from '../lib/util';
import { pathLabel, projectTree } from '../lib/groups';

/** Título com itálico/negrito/sobrescrito preservados (ex.: nomes de espécies). */
export function RichTitle({ text, max }: { text: string; max?: number }) {
  if (!text) return <>Sem título</>;
  if (max && plain(text).length > max) return <>{plain(text).slice(0, max) + '…'}</>;
  return <span dangerouslySetInnerHTML={{ __html: inlineHtml(text) }} />;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function GroupChip({ group, onRemove, small, title }: { group: Group; onRemove?: () => void; small?: boolean; title?: string }) {
  return (
    <span className={'chip' + (small ? ' sm' : '')} style={{ '--c': group.color } as React.CSSProperties} title={title}>
      {group.name}
      {onRemove && (
        <button onClick={onRemove} aria-label={`Remover ${group.name}`}>
          <X size={12} />
        </button>
      )}
    </span>
  );
}

export function ArticleChips({ article, limit = 3 }: { article: Article; limit?: number }) {
  const { lib } = useStore();
  const groups = [
    ...article.projectIds.map((id) => lib.projects.find((p) => p.id === id)),
    ...article.themeIds.map((id) => lib.themes.find((t) => t.id === id)),
  ].filter(Boolean) as Group[];
  return (
    <div className="chips">
      {groups.slice(0, limit).map((g) => (
        <GroupChip key={g.id} group={g} small />
      ))}
      {groups.length > limit && <span className="chip sm muted">+{groups.length - limit}</span>}
    </div>
  );
}

/** Seleciona projetos ou temas, criando novos na hora. */
export function GroupPicker({ kind, value, onChange }: { kind: 'projects' | 'themes'; value: string[]; onChange: (ids: string[]) => void }) {
  const { lib, addGroup } = useStore();
  const groups = lib[kind];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const selected = value.map((id) => groups.find((g) => g.id === id)).filter(Boolean) as Group[];
  const isProj = kind === 'projects';
  const label = (g: Group) => (isProj ? pathLabel(groups, g.id) : g.name);
  const ordered = isProj ? projectTree(groups).map((x) => x.g) : [...groups].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const options = ordered.filter((g) => !value.includes(g.id) && normalize(label(g)).includes(normalize(q)));
  const exact = groups.some((g) => g.name.toLowerCase() === q.trim().toLowerCase());
  const create = () => {
    const g = addGroup(kind, { name: q.trim(), description: '', color: GROUP_COLORS[groups.length % GROUP_COLORS.length] });
    onChange([...value, g.id]);
    setQ('');
  };
  return (
    <div className="picker" ref={ref}>
      {selected.map((g) => (
        <GroupChip key={g.id} group={g} title={label(g)} onRemove={() => onChange(value.filter((x) => x !== g.id))} />
      ))}
      <div className="picker-add">
        <button className="chip add" onClick={() => setOpen((o) => !o)}>
          <Plus size={12} /> {kind === 'projects' ? 'Projeto' : 'Tema'}
        </button>
        {open && (
          <div className="dropdown">
            <input
              autoFocus
              placeholder={kind === 'projects' ? 'Buscar ou criar projeto…' : 'Buscar ou criar tema…'}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setOpen(false);
                }
                if (e.key === 'Enter') {
                  if (options[0]) {
                    onChange([...value, options[0].id]);
                    setQ('');
                  } else if (q.trim()) create();
                }
              }}
            />
            <div className="dropdown-list">
              {options.map((g) => (
                <button
                  key={g.id}
                  onClick={() => {
                    onChange([...value, g.id]);
                    setQ('');
                  }}
                >
                  <span className="dot" style={{ background: g.color }} />
                  {label(g)}
                </button>
              ))}
              {q.trim() && !exact && (
                <button className="create" onClick={create}>
                  <Plus size={14} /> Criar “{q.trim()}”
                </button>
              )}
              {!options.length && !q.trim() && <div className="dropdown-empty">Digite para criar o primeiro.</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <div className="progress" aria-label={`${Math.round(value * 100)}%`}>
      <div style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  );
}

export function ProgressRing({ value, size = 56 }: { value: number; size?: number }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="ring" aria-label={`${Math.round(value * 100)}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-bg" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        className="ring-fg"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle">
        {Math.round(value * 100)}%
      </text>
    </svg>
  );
}

export function Cover({ article, size = 'md' }: { article: Article; size?: 'sm' | 'md' | 'lg' }) {
  const { lib } = useStore();
  const g = lib.themes.find((t) => article.themeIds.includes(t.id)) || lib.projects.find((p) => article.projectIds.includes(p.id));
  const color = g?.color || '#1F8A7A';
  const letters = (article.journal || plain(article.title) || '?')
    .split(/\s+/)
    .filter((w) => /^[A-Za-zÀ-ú]/.test(w) && w.length > 2)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
  return (
    <div className={`cover ${size}`} style={{ '--c': color } as React.CSSProperties} aria-hidden>
      <span>{letters || '•'}</span>
    </div>
  );
}

export function ArticleRow({
  article,
  extra,
  selected,
  onSelect,
}: {
  article: Article;
  extra?: ReactNode;
  selected?: boolean;
  onSelect?: (on: boolean) => void;
}) {
  const p = progressOf(article);
  return (
    <div
      className={'article-row' + (selected ? ' selected' : '')}
      onClick={() => navigate(`artigo/${article.id}`)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && navigate(`artigo/${article.id}`)}
    >
      {onSelect && (
        <input
          type="checkbox"
          className="row-check"
          checked={!!selected}
          aria-label="Selecionar artigo"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onSelect(e.target.checked)}
        />
      )}
      <Cover article={article} size="sm" />
      <div className="article-row-main">
        <div className="article-row-title">
          <RichTitle text={article.title} />
        </div>
        <div className="meta">
          {shortAuthors(article.authors)} · {article.year || 's.d.'}
          {article.journal && <> · <i>{article.journal}</i></>}
        </div>
        <ArticleChips article={article} />
      </div>
      <div className="article-row-side">
        {extra}
        <span className={`status ${article.status}`}>{STATUS_LABEL[article.status]}</span>
        <div className="row-progress" title="Texto lido (páginas que ficaram na tela tempo suficiente)">
          <ProgressBar value={p} />
          <span>{Math.round(p * 100)}%</span>
        </div>
      </div>
    </div>
  );
}

export function CopyButton({ onCopy, label = 'Copiar' }: { onCopy: () => Promise<void> | void; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn ghost sm"
      onClick={async () => {
        await onCopy();
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? 'Copiado' : label}
    </button>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

/** Textarea que cresce com o conteúdo. */
export function AutoText(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 2 + 'px';
  }, [props.value]);
  return <textarea ref={ref} rows={2} {...props} />;
}

export function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const n = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = query.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const out: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (q && (k = n.indexOf(q, i)) >= 0) {
    out.push(text.slice(i, k), <mark key={k}>{text.slice(k, k + q.length)}</mark>);
    i = k + q.length;
  }
  out.push(text.slice(i));
  return <>{out}</>;
}

/** Lista suspensa de projetos em árvore (com recuo para subprojetos). */
export function ProjectSelect({
  value,
  onChange,
  allLabel = 'Todos os projetos',
  exclude,
}: {
  value: string;
  onChange: (id: string) => void;
  allLabel?: string;
  exclude?: Set<string>;
}) {
  const { lib } = useStore();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Projeto">
      <option value="">{allLabel}</option>
      {projectTree(lib.projects)
        .filter(({ g }) => !exclude?.has(g.id))
        .map(({ g, depth }) => (
          <option key={g.id} value={g.id}>
            {'\u00A0\u00A0\u00A0'.repeat(depth) + (depth ? '└ ' : '') + g.name}
          </option>
        ))}
    </select>
  );
}
