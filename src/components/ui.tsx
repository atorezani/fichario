import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, Copy, Plus, X } from 'lucide-react';
import type { Article, Group } from '../lib/types';
import { GROUP_COLORS, STATUS_LABEL } from '../lib/types';
import { navigate, useStore } from '../store';
import { inlineHtml, normalize, plain, progressOf, shortAuthors } from '../lib/util';
import { byName, sortedProjects, themeLabel, themesOf } from '../lib/groups';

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

/**
 * Seleciona projetos ou temas, criando novos na hora.
 * Para temas, `projectId` limita aos temas daquele projeto (`null` = temas gerais) e os novos já nascem nele.
 */
export function GroupPicker({
  kind,
  value,
  onChange,
  projectId,
  showSelected = true,
  addLabel,
}: {
  kind: 'projects' | 'themes';
  value: string[];
  onChange: (ids: string[]) => void;
  projectId?: string | null;
  showSelected?: boolean;
  addLabel?: string;
}) {
  const { lib, addGroup } = useStore();
  const scoped = kind === 'themes' && projectId !== undefined;
  const groups = scoped ? themesOf(lib.themes, projectId) : lib[kind];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  // a lista abre "solta" na tela, sempre visível: não é cortada pela janela ou pelo cartão onde está
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const W = 280;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8));
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      const up = below < 260 && above > below;
      const room = Math.max(140, (up ? above : below) - 60);
      setPos({
        position: 'fixed',
        left,
        ...(up ? { bottom: window.innerHeight - r.top + 6, top: 'auto' } : { top: r.bottom + 6 }),
        ['--list-max' as string]: `${Math.min(220, room)}px`,
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);
  const selected = value.map((id) => groups.find((g) => g.id === id)).filter(Boolean) as Group[];
  const label = (g: Group) => (kind === 'themes' && !scoped ? themeLabel(lib, g) : g.name);
  const ordered = [...groups].sort(byName);
  const options = ordered.filter((g) => !value.includes(g.id) && normalize(label(g)).includes(normalize(q)));
  const exact = groups.some((g) => g.name.toLowerCase() === q.trim().toLowerCase());
  const parentColor = scoped && projectId ? lib.projects.find((p) => p.id === projectId)?.color : undefined;
  const create = () => {
    const g = addGroup(kind, {
      name: q.trim(),
      description: '',
      color: parentColor || GROUP_COLORS[lib[kind].length % GROUP_COLORS.length],
      ...(scoped && projectId ? { projectId } : {}),
    });
    onChange([...value, g.id]);
    setQ('');
  };
  return (
    <div className="picker" ref={ref}>
      {showSelected &&
        selected.map((g) => <GroupChip key={g.id} group={g} title={label(g)} onRemove={() => onChange(value.filter((x) => x !== g.id))} />)}
      <div className="picker-add">
        <button ref={btnRef} className="chip add" onClick={() => setOpen((o) => !o)}>
          <Plus size={12} /> {addLabel || (kind === 'projects' ? 'Projeto' : 'Tema')}
        </button>
        {open && (
          <div className="dropdown" style={pos}>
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
              {!options.length && !q.trim() && (
                <div className="dropdown-empty">{scoped && projectId ? 'Digite para criar um tema neste projeto.' : 'Digite para criar o primeiro.'}</div>
              )}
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
          <YearBadge article={article} /> {shortAuthors(article.authors)}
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

/** Ano de publicação em destaque; sem ano, avisa (e leva aos dados do artigo para corrigir). */
export function YearBadge({ article, size }: { article: Pick<Article, 'id' | 'year'>; size?: 'lg' }) {
  const y = (article.year || '').trim();
  if (y) return <span className={'year-badge' + (size ? ' ' + size : '')} title="Ano de publicação">{y}</span>;
  return (
    <button
      className={'year-badge missing' + (size ? ' ' + size : '')}
      title="Sem ano de publicação — clique para preencher"
      onClick={(e) => {
        e.stopPropagation();
        navigate(`artigo/${article.id}/dados`);
      }}
    >
      sem ano
    </button>
  );
}

/** "3 anos antes", "1 ano depois", "mesmo ano" — em relação ao artigo de referência. */
export function yearGap(ref?: string, other?: string) {
  const a = parseInt(ref || ''),
    b = parseInt(other || '');
  if (!a || !b) return '';
  const d = b - a;
  if (!d) return 'mesmo ano';
  return `${Math.abs(d)} ano${Math.abs(d) > 1 ? 's' : ''} ${d < 0 ? 'antes' : 'depois'}`;
}

/** Lista suspensa de projetos. */
export function ProjectSelect({ value, onChange, allLabel = 'Todos os projetos' }: { value: string; onChange: (id: string) => void; allLabel?: string }) {
  const { lib } = useStore();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Projeto">
      <option value="">{allLabel}</option>
      {sortedProjects(lib).map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
    </select>
  );
}

/** Opções de temas agrupadas por projeto (para usar dentro de um <select>). */
export function ThemeOptions({ project, prefix = '', exclude }: { project?: string; prefix?: string; exclude?: (id: string) => boolean }) {
  const { lib } = useStore();
  const opt = (t: Group) =>
    exclude?.(t.id) ? null : (
      <option key={t.id} value={prefix + t.id}>
        {t.name}
      </option>
    );
  if (project) return <>{themesOf(lib.themes, project).map(opt)}</>;
  const general = themesOf(lib.themes, null);
  return (
    <>
      {sortedProjects(lib).map((p) => {
        const list = themesOf(lib.themes, p.id).filter((t) => !exclude?.(t.id));
        return list.length ? (
          <optgroup key={p.id} label={p.name}>
            {list.map(opt)}
          </optgroup>
        ) : null;
      })}
      {general.some((t) => !exclude?.(t.id)) && <optgroup label="Temas gerais">{general.map(opt)}</optgroup>}
    </>
  );
}

/** Projetos do artigo e, dentro de cada um, os temas daquele projeto. */
export function Organizer({
  projectIds,
  themeIds,
  onChange,
}: {
  projectIds: string[];
  themeIds: string[];
  onChange: (v: { projectIds: string[]; themeIds: string[] }) => void;
}) {
  const { lib } = useStore();
  const projects = projectIds.map((id) => lib.projects.find((p) => p.id === id)).filter(Boolean) as Group[];
  return (
    <div className="organizer">
      {projects.sort(byName).map((p) => (
        <div key={p.id} className="org-proj" style={{ '--c': p.color } as React.CSSProperties}>
          <div className="org-proj-head">
            <span className="dot" />
            <b>{p.name}</b>
            <button
              className="icon-btn sm"
              aria-label={`Tirar do projeto ${p.name}`}
              title="Tirar deste projeto (e dos temas dele)"
              onClick={() => {
                const own = new Set(themesOf(lib.themes, p.id).map((t) => t.id));
                onChange({ projectIds: projectIds.filter((x) => x !== p.id), themeIds: themeIds.filter((t) => !own.has(t)) });
              }}
            >
              <X size={13} />
            </button>
          </div>
          <GroupPicker kind="themes" projectId={p.id} value={themeIds} onChange={(t) => onChange({ projectIds, themeIds: t })} />
        </div>
      ))}
      <GroupPicker kind="projects" showSelected={false} value={projectIds} onChange={(ids) => onChange({ projectIds: ids, themeIds })} />
      <span className="field-label mt">Temas gerais (fora de projetos)</span>
      <GroupPicker kind="themes" projectId={null} value={themeIds} onChange={(t) => onChange({ projectIds, themeIds: t })} />
    </div>
  );
}
