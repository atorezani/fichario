import { useCallback, useEffect, useRef, useState } from 'react';
import { pdfjs } from '../lib/pdf';
import 'pdfjs-dist/web/pdf_viewer.css';
import { MessageSquare, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import type { Article, Category, Highlight, Rect } from '../lib/types';
import { CATEGORIES, categoryInfo } from '../lib/types';
import { readPdf } from '../lib/storage';
import { nowIso, uid } from '../lib/util';
import { useStore } from '../store';

type PDFDoc = import('pdfjs-dist').PDFDocumentProxy;

interface Pending {
  rects: Rect[];
  text: string;
  x: number;
  y: number;
}

export default function PdfViewer({ article }: { article: Article }) {
  const { updateArticle } = useStore();
  const [doc, setDoc] = useState<PDFDoc | null>(null);
  const [error, setError] = useState('');
  const [scale, setScale] = useState(1.3);
  const [pageSizes, setPageSizes] = useState<{ w: number; h: number }[]>([]);
  const [current, setCurrent] = useState(1);
  const [pending, setPending] = useState<Pending | null>(null);
  const [filter, setFilter] = useState<Category | 'todas'>('todas');
  const [flash, setFlash] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDoc | null = null;
    (async () => {
      try {
        const data = await readPdf(article.pdfFile!);
        const d = await pdfjs.getDocument({ data }).promise;
        if (cancelled) return d.destroy();
        loaded = d;
        const sizes: { w: number; h: number }[] = [];
        for (let i = 1; i <= d.numPages; i++) {
          const vp = (await d.getPage(i)).getViewport({ scale: 1 });
          sizes.push({ w: vp.width, h: vp.height });
        }
        if (cancelled) return;
        setPageSizes(sizes);
        setDoc(d);
        updateArticle(article.id, (a) => ({ numPages: d.numPages, status: a.status === 'para-ler' ? 'lendo' : a.status }), false);
      } catch (e) {
        console.error(e);
        if (!cancelled) setError('Não consegui abrir o PDF. Verifique se o arquivo ainda está na pasta “pdfs” da biblioteca.');
      }
    })();
    return () => {
      cancelled = true;
      void loaded?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article.pdfFile]);

  // volta para a última página lida
  useEffect(() => {
    if (!doc || restored.current || !scroller.current) return;
    restored.current = true;
    const target = article.lastPage || 1;
    if (target > 1) requestAnimationFrame(() => scrollToPage(target, 0, 'auto'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // página atual + progresso de leitura
  const saveTimer = useRef<number | undefined>(undefined);
  const onScroll = () => {
    const sc = scroller.current;
    if (!sc) return;
    const pages = sc.querySelectorAll<HTMLElement>('[data-page]');
    const mid = sc.scrollTop + sc.clientHeight * 0.35;
    let p = 1;
    pages.forEach((el) => {
      if (el.offsetTop <= mid) p = Number(el.dataset.page);
    });
    if (p !== current) {
      setCurrent(p);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        updateArticle(
          article.id,
          (a) => ({
            lastPage: p,
            maxPage: Math.max(a.maxPage || 0, p),
            status: a.status === 'para-ler' ? 'lendo' : a.status,
          }),
          false,
        );
      }, 600);
    }
  };

  const scrollToPage = useCallback((page: number, yFrac = 0, behavior: ScrollBehavior = 'smooth') => {
    const sc = scroller.current;
    const el = sc?.querySelector<HTMLElement>(`[data-page="${page}"]`);
    if (!sc || !el) return;
    sc.scrollTo({ top: el.offsetTop + el.offsetHeight * yFrac - 80, behavior });
  }, []);

  const onMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !scroller.current) return;
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (text.length < 2) return;
    const range = sel.getRangeAt(0);
    if (!scroller.current.contains(range.commonAncestorContainer)) return;
    const pageEls = Array.from(scroller.current.querySelectorAll<HTMLElement>('[data-page]'));
    const boxes = pageEls.map((el) => ({ page: Number(el.dataset.page), r: el.getBoundingClientRect() }));
    const rects: Rect[] = [];
    for (const cr of Array.from(range.getClientRects())) {
      if (cr.width < 1 || cr.height < 1) continue;
      const cy = cr.top + cr.height / 2;
      const cx = cr.left + cr.width / 2;
      const box = boxes.find((b) => cy >= b.r.top && cy <= b.r.bottom && cx >= b.r.left && cx <= b.r.right);
      if (!box) continue;
      rects.push({
        page: box.page,
        x: (cr.left - box.r.left) / box.r.width,
        y: (cr.top - box.r.top) / box.r.height,
        w: cr.width / box.r.width,
        h: cr.height / box.r.height,
      });
    }
    if (!rects.length) return;
    const last = range.getBoundingClientRect();
    const host = scroller.current.getBoundingClientRect();
    setPending({
      rects: mergeRects(rects),
      text,
      x: Math.min(Math.max(last.left + last.width / 2 - host.left, 160), host.width - 160),
      y: last.bottom - host.top + scroller.current.scrollTop + 8,
    });
  };

  const addHighlight = (category: Category) => {
    if (!pending) return;
    const h: Highlight = {
      id: uid(),
      page: pending.rects[0].page,
      rects: pending.rects,
      text: pending.text,
      category,
      comment: '',
      createdAt: nowIso(),
    };
    updateArticle(article.id, (a) => ({ highlights: [...a.highlights, h] }));
    window.getSelection()?.removeAllRanges();
    setPending(null);
    setFlash(h.id);
  };

  const zoom = (d: number) => {
    const sc = scroller.current;
    const ratio = sc ? sc.scrollTop / Math.max(1, sc.scrollHeight) : 0;
    setScale((s) => Math.min(3, Math.max(0.6, +(s + d).toFixed(2))));
    requestAnimationFrame(() => sc && (sc.scrollTop = ratio * sc.scrollHeight));
  };

  const highlights = [...article.highlights].sort((a, b) => a.page - b.page || a.rects[0].y - b.rects[0].y);
  const shown = filter === 'todas' ? highlights : highlights.filter((h) => h.category === filter);

  if (error) return <div className="pdf-error">{error}</div>;

  return (
    <div className="reader">
      <div className="reader-main">
        <div className="reader-toolbar">
          <span className="muted">
            Página <b>{current}</b> de {doc?.numPages ?? '…'}
          </span>
          <div className="spacer" />
          <span className="legend">
            {CATEGORIES.map((c) => (
              <span key={c.key}>
                <i style={{ background: c.solid }} />
                {c.label}
              </span>
            ))}
          </span>
          <div className="spacer" />
          <button className="icon-btn" onClick={() => zoom(-0.15)} aria-label="Diminuir zoom">
            <ZoomOut size={17} />
          </button>
          <span className="muted zoom-label">{Math.round(scale * 100)}%</span>
          <button className="icon-btn" onClick={() => zoom(0.15)} aria-label="Aumentar zoom">
            <ZoomIn size={17} />
          </button>
        </div>
        <div className="pdf-scroll" ref={scroller} onScroll={onScroll} onMouseUp={onMouseUp} onMouseDown={(e) => !(e.target as HTMLElement).closest('.hl-menu') && setPending(null)}>
          {!doc && <div className="pdf-loading">Carregando PDF…</div>}
          {doc &&
            pageSizes.map((s, i) => (
              <PdfPage
                key={i}
                doc={doc}
                pageNum={i + 1}
                width={s.w * scale}
                height={s.h * scale}
                scale={scale}
                highlights={article.highlights}
                flash={flash}
              />
            ))}
          {pending && (
            <div className="hl-menu" style={{ left: pending.x, top: pending.y }}>
              <span className="hl-menu-label">Marcar como</span>
              {CATEGORIES.map((c) => (
                <button key={c.key} onClick={() => addHighlight(c.key)} title={c.label}>
                  <i style={{ background: c.solid }} />
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <aside className="reader-side">
        <div className="reader-side-head">
          <h3>Marcações ({article.highlights.length})</h3>
          <select value={filter} onChange={(e) => setFilter(e.target.value as Category | 'todas')}>
            <option value="todas">Todas</option>
            {CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        {!shown.length && <p className="muted small pad">Selecione um trecho no PDF e escolha uma categoria para marcá-lo.</p>}
        <div className="hl-list">
          {shown.map((h) => (
            <HighlightCard
              key={h.id}
              h={h}
              onGo={() => {
                scrollToPage(h.page, h.rects[0].y);
                setFlash(h.id);
              }}
              onChange={(patch) => updateArticle(article.id, (a) => ({ highlights: a.highlights.map((x) => (x.id === h.id ? { ...x, ...patch } : x)) }))}
              onDelete={() => updateArticle(article.id, (a) => ({ highlights: a.highlights.filter((x) => x.id !== h.id) }))}
            />
          ))}
        </div>
      </aside>
    </div>
  );
}

function mergeRects(rects: Rect[]): Rect[] {
  const sorted = [...rects].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const out: Rect[] = [];
  for (const r of sorted) {
    const prev = out[out.length - 1];
    if (prev && prev.page === r.page && Math.abs(prev.y - r.y) < r.h * 0.5 && r.x <= prev.x + prev.w + 0.01) {
      const x2 = Math.max(prev.x + prev.w, r.x + r.w);
      const y1 = Math.min(prev.y, r.y);
      const y2 = Math.max(prev.y + prev.h, r.y + r.h);
      prev.x = Math.min(prev.x, r.x);
      prev.w = x2 - prev.x;
      prev.y = y1;
      prev.h = y2 - y1;
    } else out.push({ ...r });
  }
  return out;
}

function PdfPage({
  doc,
  pageNum,
  width,
  height,
  scale,
  highlights,
  flash,
}: {
  doc: PDFDoc;
  pageNum: number;
  width: number;
  height: number;
  scale: number;
  highlights: Highlight[];
  flash: string | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let task: import('pdfjs-dist').RenderTask | null = null;
    let textLayer: import('pdfjs-dist').TextLayer | null = null;
    (async () => {
      const page = await doc.getPage(pageNum);
      if (cancelled) return;
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current!;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      const ctx = canvas.getContext('2d')!;
      task = page.render({ canvasContext: ctx, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      try {
        await task.promise;
      } catch {
        return;
      }
      if (cancelled || !textRef.current) return;
      textRef.current.innerHTML = '';
      textLayer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: textRef.current, viewport });
      await textLayer.render();
    })();
    return () => {
      cancelled = true;
      task?.cancel();
      textLayer?.cancel();
    };
  }, [visible, doc, pageNum, scale]);

  const mine = highlights.flatMap((h) => h.rects.filter((r) => r.page === pageNum).map((r, i) => ({ h, r, i })));

  return (
    <div className="pdf-page" data-page={pageNum} ref={ref} style={{ width, height, '--scale-factor': scale, '--total-scale-factor': scale } as React.CSSProperties}>
      <canvas ref={canvasRef} />
      <div className="hl-layer">
        {mine.map(({ h, r, i }) => (
          <div
            key={h.id + i}
            className={'hl' + (flash === h.id ? ' flash' : '')}
            title={categoryInfo(h.category).label + (h.comment ? ' — ' + h.comment : '')}
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, background: categoryInfo(h.category).color }}
          />
        ))}
      </div>
      <div className="textLayer" ref={textRef} />
      <span className="page-num">{pageNum}</span>
    </div>
  );
}

function HighlightCard({ h, onGo, onChange, onDelete }: { h: Highlight; onGo: () => void; onChange: (p: Partial<Highlight>) => void; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  const info = categoryInfo(h.category);
  return (
    <div className="hl-card" style={{ '--c': info.solid } as React.CSSProperties}>
      <div className="hl-card-head">
        <select value={h.category} onChange={(e) => onChange({ category: e.target.value as Category })} aria-label="Categoria">
          {CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
        <button className="link" onClick={onGo}>
          p. {h.page}
        </button>
        <div className="spacer" />
        <button className="icon-btn sm" onClick={() => setEditing((e) => !e)} aria-label="Comentar">
          <MessageSquare size={14} />
        </button>
        <button className="icon-btn sm danger" onClick={() => confirm('Excluir esta marcação?') && onDelete()} aria-label="Excluir">
          <Trash2 size={14} />
        </button>
      </div>
      <blockquote onClick={onGo}>{h.text}</blockquote>
      {(editing || h.comment) && (
        <textarea
          className="hl-comment"
          placeholder="Seu comentário sobre este trecho…"
          value={h.comment}
          autoFocus={editing && !h.comment}
          onChange={(e) => onChange({ comment: e.target.value })}
          onBlur={() => setEditing(false)}
        />
      )}
    </div>
  );
}
