import { useCallback, useEffect, useRef, useState } from 'react';
import { pdfjs } from '../lib/pdf';
import 'pdfjs-dist/web/pdf_viewer.css';
import { Clock, MessageSquare, MoveHorizontal, NotebookPen, PanelRightClose, PanelRightOpen, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { getPref, setPref } from '../lib/prefs';
import { NoteComposer, NotesList } from './Notes';
import type { Article, Category, Highlight, Rect } from '../lib/types';
import { CATEGORIES, categoryInfo } from '../lib/types';
import { readPdf } from '../lib/storage';
import { AuthNeeded, DriveError } from '../lib/drive';
import { formatDuration, nowIso, progressOf, readTextPages, textPages, uid } from '../lib/util';
import { useStore } from '../store';

type PDFDoc = import('pdfjs-dist').PDFDocumentProxy;

/** Segundos que uma página precisa ficar na tela para contar como lida. */
export const READ_SECONDS = 20;
/** Sem rolar, clicar ou digitar por este tempo, a contagem pausa. */
const IDLE_MS = 3 * 60 * 1000;

const REF_WORDS = /^(\d+\.?\s*)?(references?(and notes| cited)?|literature ?cited|bibliography|works ?cited|refer[êe]ncias( ?bibliogr[áa]ficas)?|referencias( ?bibliogr[áa]ficas)?|bibliografia)\s*:?$/i;
const isRefHeading = (t: string) => {
  const s = t.trim();
  return s.length > 0 && s.length < 40 && (REF_WORDS.test(s) || REF_WORDS.test(s.replace(/\s+/g, '')));
};

/** Procura o título da seção de referências; devolve a última página do texto principal. */
async function detectTextEnd(d: PDFDoc): Promise<number | null> {
  const n = d.numPages;
  if (n < 3) return null;
  for (let i = Math.max(2, Math.floor(n * 0.4)); i <= n; i++) {
    const page = await d.getPage(i);
    const h = page.getViewport({ scale: 1 }).height;
    const tc = await page.getTextContent();
    let line = '';
    let lineY = 0;
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      if (!line) lineY = it.transform[5];
      line += it.str;
      if (it.hasEOL || isRefHeading(it.str)) {
        if (isRefHeading(line) || isRefHeading(it.str)) {
          const y = isRefHeading(it.str) ? it.transform[5] : lineY;
          // título no topo da página → o texto terminou na página anterior
          return y > h * 0.85 && i > 1 ? i - 1 : i;
        }
        line = '';
      }
    }
  }
  return null;
}

interface Pending {
  rects: Rect[];
  text: string;
  x: number;
  y: number;
}

export default function PdfViewer({ article }: { article: Article }) {
  const { updateArticle, reconnect } = useStore();
  const [attempt, setAttempt] = useState(0);
  const [authErr, setAuthErr] = useState(false);
  const [doc, setDoc] = useState<PDFDoc | null>(null);
  const [error, setError] = useState('');
  // zoom: "ajustar à largura" (padrão) ou um valor fixo escolhido por você
  const [fit, setFit] = useState(() => getPref('zoom', 'fit') === 'fit');
  const [scale, setScale] = useState(() => {
    const v = parseFloat(getPref('zoom', 'fit'));
    return v > 0 ? v : 1.3;
  });
  // painel lateral (notas, marcações, leitura): recolhível e com largura ajustável
  const [sideOpen, setSideOpen] = useState(() => getPref('painel-leitor', window.innerWidth <= 900 ? 'fechado' : 'aberto') !== 'fechado');
  const [sideW, setSideW] = useState(() => Math.min(720, Math.max(260, parseInt(getPref('painel-leitor-largura', '340')) || 340)));
  const readerRef = useRef<HTMLDivElement>(null);
  const [pageSizes, setPageSizes] = useState<{ w: number; h: number }[]>([]);
  const [current, setCurrent] = useState(1);
  const [pending, setPending] = useState<Pending | null>(null);
  const [filter, setFilter] = useState<Category | 'todas'>('todas');
  const [sideTab, setSideTab] = useState<'notas' | 'marcacoes' | 'leitura'>(() => {
    try {
      const v = localStorage.getItem('fichario-aba-leitor');
      return v === 'marcacoes' || v === 'leitura' ? v : 'notas';
    } catch {
      return 'notas';
    }
  });
  const chooseTab = (t: 'notas' | 'marcacoes' | 'leitura') => {
    setSideTab(t);
    try {
      localStorage.setItem('fichario-aba-leitor', t);
    } catch {
      /* sem armazenamento */
    }
  };
  const [noteFor, setNoteFor] = useState<Highlight | undefined>();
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
        updateArticle(article.id, { numPages: d.numPages }, false);
        if (!article.textEndSource) {
          const end = await detectTextEnd(d).catch(() => null);
          if (!cancelled) updateArticle(article.id, end ? { textEndPage: end, textEndSource: 'auto' } : { textEndPage: undefined, textEndSource: 'none' }, false);
        }
      } catch (e) {
        console.error(e);
        if (cancelled) return;
        setAuthErr(e instanceof AuthNeeded);
        setError(
          e instanceof AuthNeeded
            ? 'A conexão com o Google Drive expirou.'
            : e instanceof DriveError
              ? e.message
              : 'Não consegui abrir o PDF. Verifique se o arquivo ainda está na pasta “pdfs” da biblioteca.',
        );
      }
    })();
    return () => {
      cancelled = true;
      void loaded?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, article.pdfFile]);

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
    lastActivity.current = Date.now();
    if (p !== current) {
      setCurrent(p);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => updateArticle(article.id, { lastPage: p }, false), 600);
    }
  };

  /* ---------- páginas lidas por tempo de tela ---------- */
  const lastActivity = useRef(Date.now());
  const dwell = useRef(new Map<number, number>());
  const readSet = useRef(new Set<number>(article.readPages || []));
  const pendingSecs = useRef(0);
  const pendingPages = useRef(new Set<number>());
  const [ticking, setTicking] = useState(false);
  useEffect(() => {
    readSet.current = new Set(article.readPages || []);
  }, [article.readPages]);

  const flush = useCallback(() => {
    const secs = pendingSecs.current;
    const pages = [...pendingPages.current];
    if (!secs && !pages.length) return;
    pendingSecs.current = 0;
    pendingPages.current.clear();
    updateArticle(
      article.id,
      (a) => ({
        readingSeconds: (a.readingSeconds || 0) + secs,
        ...(pages.length ? { readPages: [...new Set([...(a.readPages || []), ...pages])].sort((x, y) => x - y) } : {}),
      }),
      false,
    );
  }, [article.id, updateArticle]);

  useEffect(() => {
    if (!doc) return;
    const mark = () => (lastActivity.current = Date.now());
    const sc = scroller.current;
    sc?.addEventListener('mousemove', mark);
    sc?.addEventListener('wheel', mark, { passive: true });
    window.addEventListener('keydown', mark);
    window.addEventListener('focus', mark);
    let sinceFlush = 0;
    const timer = window.setInterval(() => {
      const active = document.visibilityState === 'visible' && document.hasFocus() && Date.now() - lastActivity.current < IDLE_MS;
      setTicking(active);
      if (!active || !sc) return;
      pendingSecs.current += 1;
      const view = sc.getBoundingClientRect();
      sc.querySelectorAll<HTMLElement>('[data-page]').forEach((el) => {
        const r = el.getBoundingClientRect();
        const visible = Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top);
        // a página precisa ocupar boa parte da tela (ou estar quase toda visível)
        if (visible < 0.5 * Math.min(r.height, view.height)) return;
        const n = Number(el.dataset.page);
        const t = (dwell.current.get(n) || 0) + 1;
        dwell.current.set(n, t);
        if (t >= READ_SECONDS && !readSet.current.has(n)) {
          readSet.current.add(n);
          pendingPages.current.add(n);
          sinceFlush = 99;
        }
      });
      if (++sinceFlush >= 15) {
        sinceFlush = 0;
        flush();
      }
    }, 1000);
    return () => {
      window.clearInterval(timer);
      sc?.removeEventListener('mousemove', mark);
      sc?.removeEventListener('wheel', mark);
      window.removeEventListener('keydown', mark);
      window.removeEventListener('focus', mark);
      flush();
    };
  }, [doc, flush]);

  const togglePage = (n: number) => {
    const isRead = readSet.current.has(n);
    if (isRead) dwell.current.set(n, 0);
    updateArticle(article.id, (a) => {
      const set = new Set(a.readPages || []);
      if (isRead) set.delete(n);
      else set.add(n);
      return { readPages: [...set].sort((x, y) => x - y) };
    }, false);
  };

  const scrollToPage = useCallback((page: number, yFrac = 0, behavior: ScrollBehavior = 'smooth') => {
    const sc = scroller.current;
    const el = sc?.querySelector<HTMLElement>(`[data-page="${page}"]`);
    if (!sc || !el) return;
    sc.scrollTo({ top: el.offsetTop + el.offsetHeight * yFrac - 80, behavior });
  }, []);

  /** Vai até a página (e, se houver, até a marcação, piscando-a). */
  const goTo = (page: number, highlightId?: string) => {
    const h = highlightId ? article.highlights.find((x) => x.id === highlightId) : undefined;
    scrollToPage(h ? h.page : page, h ? h.rects[0]?.y || 0 : 0);
    if (h) setFlash(h.id);
  };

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

  // tablet/celular: a seleção por toque (pressionar e arrastar as alças) não gera "mouseup";
  // então, depois de um toque, acompanhamos a seleção e mostramos o menu quando ela para de mudar
  const lastPointer = useRef('mouse');
  const onSelectRef = useRef(onMouseUp);
  onSelectRef.current = onMouseUp;
  useEffect(() => {
    let t: number | undefined;
    const on = () => {
      if (lastPointer.current !== 'touch' && lastPointer.current !== 'pen') return;
      window.clearTimeout(t);
      t = window.setTimeout(() => onSelectRef.current(), 450);
    };
    document.addEventListener('selectionchange', on);
    return () => {
      document.removeEventListener('selectionchange', on);
      window.clearTimeout(t);
    };
  }, []);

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

  /** Muda o zoom mantendo o mesmo ponto do texto na tela. */
  const applyScale = useCallback((next: number) => {
    const sc = scroller.current;
    const ratio = sc ? sc.scrollTop / Math.max(1, sc.scrollHeight) : 0;
    setScale(next);
    requestAnimationFrame(() => sc && (sc.scrollTop = ratio * sc.scrollHeight));
  }, []);

  const zoom = (d: number) => {
    const next = Math.min(4, Math.max(0.5, +(scale + d).toFixed(2)));
    setFit(false);
    setPref('zoom', String(next));
    applyScale(next);
  };

  const fitWidth = () => {
    setFit(true);
    setPref('zoom', 'fit');
  };

  // ajustar à largura: recalcula sempre que o espaço do PDF muda (painel aberto/fechado, janela, barra do app)
  useEffect(() => {
    const sc = scroller.current;
    if (!fit || !sc || !pageSizes.length) return;
    const maxW = Math.max(...pageSizes.map((p) => p.w));
    const calc = () => {
      const avail = sc.clientWidth - 40 - 4;
      if (avail <= 0) return;
      const next = Math.min(4, Math.max(0.5, +(avail / maxW).toFixed(2)));
      setScale((cur) => {
        if (Math.abs(cur - next) < 0.015) return cur;
        const ratio = sc.scrollTop / Math.max(1, sc.scrollHeight);
        requestAnimationFrame(() => (sc.scrollTop = ratio * sc.scrollHeight));
        return next;
      });
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(sc);
    return () => ro.disconnect();
  }, [fit, pageSizes, applyScale]);

  const toggleSide = () => {
    setSideOpen((o) => {
      setPref('painel-leitor', o ? 'fechado' : 'aberto');
      return !o;
    });
  };

  /** Arrastar a borda do painel para alargar ou estreitar. */
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const box = readerRef.current?.getBoundingClientRect();
    if (!box) return;
    let w = sideW;
    const move = (ev: PointerEvent) => {
      w = Math.round(Math.min(Math.max(260, box.right - ev.clientX), Math.min(720, box.width * 0.6)));
      setSideW(w);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('resizing');
      setPref('painel-leitor-largura', String(w));
    };
    document.body.classList.add('resizing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const highlights = [...article.highlights].sort((a, b) => a.page - b.page || a.rects[0].y - b.rects[0].y);
  const shown = filter === 'todas' ? highlights : highlights.filter((h) => h.category === filter);

  if (error)
    return (
      <div className="pdf-error">
        <p>{error}</p>
        <button
          className="btn primary"
          onClick={async () => {
            try {
              if (authErr) await reconnect();
              setError('');
              setAttempt((n) => n + 1);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          {authErr ? 'Reconectar ao Google Drive' : 'Tentar de novo'}
        </button>
      </div>
    );

  return (
    <div className="reader" ref={readerRef} style={{ gridTemplateColumns: `minmax(0, 1fr) ${sideOpen ? sideW : 0}px` }}>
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
          <button className={'btn ghost sm fit-btn' + (fit ? ' on' : '')} onClick={fitWidth} title="Ajustar o PDF à largura disponível">
            <MoveHorizontal size={14} /> <span>Ajustar à largura</span>
          </button>
          <button className="icon-btn" onClick={() => zoom(-0.1)} aria-label="Diminuir zoom">
            <ZoomOut size={17} />
          </button>
          <span className="muted zoom-label">{Math.round(scale * 100)}%</span>
          <button className="icon-btn" onClick={() => zoom(0.1)} aria-label="Aumentar zoom">
            <ZoomIn size={17} />
          </button>
          <button
            className={'icon-btn side-toggle' + (sideOpen ? '' : ' closed')}
            onClick={toggleSide}
            aria-label={sideOpen ? 'Recolher o painel de notas' : 'Abrir o painel de notas'}
            title={sideOpen ? 'Recolher o painel de notas' : 'Abrir o painel de notas, marcações e leitura'}
          >
            {sideOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
            {!sideOpen && <span>Notas</span>}
          </button>
        </div>
        <div className="pdf-scroll" ref={scroller} onScroll={onScroll} onMouseUp={onMouseUp} onPointerDown={(e) => (lastPointer.current = e.pointerType)} onMouseDown={(e) => !(e.target as HTMLElement).closest('.hl-menu') && setPending(null)}>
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

      <aside className={'reader-side' + (sideOpen ? '' : ' hidden')}>
        <div className="side-resize" onPointerDown={startResize} onDoubleClick={() => (setSideW(340), setPref('painel-leitor-largura', '340'))} title="Arraste para alargar ou estreitar (duplo clique volta ao tamanho padrão)" />
        <button className="side-close" onClick={toggleSide} aria-label="Fechar o painel">
          <PanelRightClose size={17} />
        </button>
        <div className="side-tabs" role="tablist">
          {(
            [
              ['notas', `Notas (${article.notes.length})`],
              ['marcacoes', `Marcações (${article.highlights.length})`],
              ['leitura', `Leitura ${Math.round(progressOf(article) * 100)}%`],
            ] as const
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={sideTab === k} className={sideTab === k ? 'on' : ''} onClick={() => chooseTab(k)}>
              {label}
            </button>
          ))}
        </div>
        {sideTab === 'leitura' && doc && (
          <ReadingPanel
            article={article}
            numPages={doc.numPages}
            current={current}
            ticking={ticking}
            onToggle={togglePage}
            onGo={(n) => scrollToPage(n)}
            onTextEnd={(n) => updateArticle(article.id, { textEndPage: n, textEndSource: 'manual' }, false)}
          />
        )}
        {sideTab === 'notas' && (
          <div className="side-scroll">
            <NoteComposer article={article} page={current} highlight={noteFor} onClearHighlight={() => setNoteFor(undefined)} compact />
            <NotesList article={article} notes={article.notes} onGoPage={goTo} />
          </div>
        )}
        {sideTab === 'marcacoes' && (
          <>
            <div className="reader-side-head">
              <h3>Marcações</h3>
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
                  notes={article.notes.filter((n) => n.highlightId === h.id).length}
                  onGo={() => goTo(h.page, h.id)}
                  onNote={() => {
                    setNoteFor(h);
                    chooseTab('notas');
                  }}
                  onChange={(patch) => updateArticle(article.id, (a) => ({ highlights: a.highlights.map((x) => (x.id === h.id ? { ...x, ...patch } : x)) }))}
                  onDelete={() => updateArticle(article.id, (a) => ({ highlights: a.highlights.filter((x) => x.id !== h.id) }))}
                />
              ))}
            </div>
          </>
        )}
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
      await textLayer.render().catch(() => {}); // cancelado ao redimensionar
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

function HighlightCard({
  h,
  notes,
  onGo,
  onNote,
  onChange,
  onDelete,
}: {
  h: Highlight;
  notes: number;
  onGo: () => void;
  onNote: () => void;
  onChange: (p: Partial<Highlight>) => void;
  onDelete: () => void;
}) {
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
        <button className="icon-btn sm note-on-hl" onClick={onNote} aria-label="Escrever nota sobre este trecho" title="Escrever nota sobre este trecho">
          <NotebookPen size={14} />
          {notes > 0 && <span>{notes}</span>}
        </button>
        <button className="icon-btn sm" onClick={() => setEditing((e) => !e)} aria-label="Comentário rápido" title="Comentário rápido">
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

function ReadingPanel({
  article,
  numPages,
  current,
  ticking,
  onToggle,
  onGo,
  onTextEnd,
}: {
  article: Article;
  numPages: number;
  current: number;
  ticking: boolean;
  onToggle: (n: number) => void;
  onGo: (n: number) => void;
  onTextEnd: (n: number) => void;
}) {
  const read = new Set(article.readPages || []);
  const end = textPages(article) || numPages;
  const pct = Math.round(progressOf(article) * 100);
  return (
    <div className="reading-panel">
      <div className="reading-head">
        <h3>Leitura</h3>
        <span className={'reading-live' + (ticking ? ' on' : '')} title={ticking ? 'Contando o tempo de leitura' : 'Pausado (sem atividade ou janela fora de foco)'}>
          <Clock size={12} /> {formatDuration(article.readingSeconds)}
        </span>
      </div>
      <div className="reading-stat">
        <b>{pct}%</b> do texto lido · {readTextPages(article)} de {end} páginas
      </div>
      <div className="page-map" role="group" aria-label="Mapa de páginas">
        {Array.from({ length: numPages }, (_, i) => i + 1).map((n) => {
          const isRef = n > end;
          return (
            <button
              key={n}
              className={'pm' + (read.has(n) ? ' read' : '') + (n === current ? ' cur' : '') + (isRef ? ' ref' : '')}
              onClick={(e) => (e.altKey || e.shiftKey ? onToggle(n) : onGo(n))}
              onContextMenu={(e) => {
                e.preventDefault();
                onToggle(n);
              }}
              title={`p. ${n}${isRef ? ' (referências/anexos — fora da conta)' : ''} — ${read.has(n) ? 'lida' : 'não lida'}. Clique para ir; botão direito para marcar/desmarcar.`}
            >
              {n}
            </button>
          );
        })}
      </div>
      <label className="text-end">
        O texto vai até a página
        <select value={end} onChange={(e) => onTextEnd(Number(e.target.value))}>
          {Array.from({ length: numPages }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        {article.textEndSource === 'auto' && 'Referências detectadas automaticamente; ajuste se precisar. '}
        {article.textEndSource === 'none' && 'Não encontrei a seção de referências; ajuste se o PDF tiver referências ou anexos. '}
        Uma página conta como lida depois de {READ_SECONDS} s na tela com você ativa. Botão direito numa página marca ou desmarca à mão.
      </p>
    </div>
  );
}
