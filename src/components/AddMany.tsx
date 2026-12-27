import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, FileText, FileUp, Loader2, RotateCcw, Search, X } from 'lucide-react';
import { Organizer } from './ui';
import { fetchByDoi, type Metadata } from '../lib/citation';
import { savePdf } from '../lib/storage';
import { findDois, plain } from '../lib/util';
import { navigate, newArticle, useStore } from '../store';
import { extractDoiFromPdf } from './AddArticle';

type Status = 'buscando' | 'pronto' | 'sem-doi' | 'erro';
interface Item {
  key: string;
  doi: string;
  file?: File;
  status: Status;
  meta?: Metadata;
  /** título digitado quando não há DOI */
  title: string;
  error?: string;
  include: boolean;
}

let n = 0;
const key = () => `i${++n}`;

/** Adiciona vários artigos de uma vez: lista de DOIs colada e/ou vários PDFs (o DOI de cada um é lido do próprio PDF). */
export default function AddMany({ onClose, defaultProject }: { onClose: () => void; defaultProject?: string }) {
  const { lib, addArticle, updateArticle } = useStore();
  const [text, setText] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [projectIds, setProjectIds] = useState<string[]>(defaultProject ? [defaultProject] : []);
  const [themeIds, setThemeIds] = useState<string[]>([]);
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);
  const [drag, setDrag] = useState(false);
  // a lista vive num ref atualizado na hora (a fila de buscas lê dele), e o estado só redesenha a tela
  const itemsRef = useRef<Item[]>([]);
  const commit = (fn: (xs: Item[]) => Item[]) => {
    itemsRef.current = fn(itemsRef.current);
    setItems(itemsRef.current);
  };
  const patch = (k: string, p: Partial<Item>) => commit((xs) => xs.map((x) => (x.key === k ? { ...x, ...p } : x)));

  // artigo da biblioteca com o mesmo DOI
  const inLibrary = (doi: string) => (doi ? lib.articles.find((a) => a.doi && a.doi.toLowerCase() === doi.toLowerCase()) : undefined);

  /** Busca os metadados no Crossref, 3 de cada vez (para não sobrecarregar o serviço). */
  const queue = useRef<string[]>([]);
  const running = useRef(0);
  const pump = () => {
    while (running.current < 3 && queue.current.length) {
      const k = queue.current.shift()!;
      const it = itemsRef.current.find((x) => x.key === k);
      if (!it) continue;
      running.current++;
      fetchByDoi(it.doi)
        .then((meta) => patch(k, { meta, status: 'pronto', doi: meta.doi || it.doi, error: undefined }))
        .catch((e) => patch(k, { status: 'erro', error: (e as Error).message }))
        .finally(() => {
          running.current--;
          pump();
        });
    }
  };
  const lookup = (k: string) => {
    patch(k, { status: 'buscando', error: undefined });
    queue.current.push(k);
    pump();
  };

  /** Junta itens novos à lista: o mesmo DOI não entra duas vezes (um PDF encontra o DOI já colado). */
  const addItems = (incoming: { doi: string; file?: File; title?: string }[]) => {
    const toLookup: string[] = [];
    commit((xs) => {
      const next = xs.map((x) => ({ ...x }));
      for (const inc of incoming) {
        const same = inc.doi && next.find((x) => x.doi.toLowerCase() === inc.doi.toLowerCase());
        if (same) {
          if (inc.file && !same.file) {
            same.file = inc.file;
            const dup = inLibrary(same.doi);
            if (dup && !dup.pdfFile) same.include = true;
          }
          continue;
        }
        const it: Item = { key: key(), doi: inc.doi, file: inc.file, status: inc.doi ? 'buscando' : 'sem-doi', title: inc.title || '', include: true };
        const dup = inLibrary(inc.doi);
        // já está na biblioteca: só faz sentido incluir para anexar um PDF que falta
        if (dup) it.include = !!inc.file && !dup.pdfFile;
        next.push(it);
        if (inc.doi) toLookup.push(it.key);
      }
      return next;
    });
    toLookup.forEach((k) => lookup(k));
  };

  const fromText = () => {
    const dois = findDois(text);
    if (!dois.length) return alert('Não encontrei nenhum DOI no texto. Um DOI começa com “10.”, por exemplo 10.1038/s41586-020-2012-7.');
    addItems(dois.map((doi) => ({ doi })));
    setText('');
  };

  const fromFiles = async (files: FileList | File[]) => {
    const pdfs = [...files].filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (!pdfs.length) return;
    // placeholder enquanto lê o DOI de cada PDF
    const temp = pdfs.map((f) => ({ key: key(), f }));
    commit((xs) => [...xs, ...temp.map(({ key: k, f }) => ({ key: k, doi: '', file: f, status: 'buscando' as Status, title: '', include: true }))]);
    for (const { key: k, f } of temp) {
      const doi = await extractDoiFromPdf(f);
      commit((xs) => xs.filter((x) => x.key !== k));
      addItems([{ doi, file: f, title: doi ? '' : f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ') }]);
    }
  };

  useEffect(() => () => void (queue.current = []), []);

  const chosen = items.filter((x) => x.include && x.status !== 'buscando' && x.status !== 'erro');
  const pending = items.some((x) => x.status === 'buscando');

  const save = async () => {
    setSaving({ done: 0, total: chosen.length });
    let done = 0;
    // de trás para frente: na biblioteca (mais novos no topo) fica a mesma ordem da lista
    for (const it of [...chosen].reverse()) {
      const dup = inLibrary(it.doi);
      if (dup) {
        // mesmo DOI já na biblioteca: só anexa o PDF que faltava
        if (it.file && !dup.pdfFile) {
          const name = `${dup.id}.pdf`;
          await savePdf(name, it.file);
          updateArticle(dup.id, { pdfFile: name });
        }
      } else {
        const meta = it.meta ?? { title: it.title.trim() || it.file?.name || 'Sem título', authors: [], year: '', journal: '', volume: '', issue: '', pages: '', doi: it.doi, url: '', abstract: '' };
        const a = newArticle({ ...meta, projectIds, themeIds });
        if (it.file) {
          a.pdfFile = `${a.id}.pdf`;
          await savePdf(a.pdfFile, it.file);
        }
        addArticle(a);
      }
      setSaving({ done: ++done, total: chosen.length });
    }
    onClose();
    navigate('biblioteca');
  };

  return (
    <>
      <div className="add-grid">
        <div>
          <label className="field-label">Lista de DOIs</label>
          <textarea
            className="dois-box"
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'Cole aqui os DOIs, um por linha — ou uma lista de referências inteira: os DOIs são encontrados no meio do texto.\n10.1038/s41586-020-2012-7\nhttps://doi.org/10.1111/mec.16000'}
          />
          <button className="btn" onClick={fromText} disabled={!text.trim()}>
            <Search size={15} /> Buscar os DOIs
          </button>
        </div>
        <div>
          <label className="field-label">Vários PDFs</label>
          <label
            className={'drop tall' + (drag ? ' has' : '')}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              void fromFiles(e.dataTransfer.files);
            }}
          >
            <input
              type="file"
              accept="application/pdf"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) void fromFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <FileUp size={20} />
            <span>Escolha ou arraste vários PDFs. O DOI de cada um é lido do próprio arquivo.</span>
          </label>
        </div>
      </div>

      {!!items.length && (
        <div className="batch-list">
          {items.map((it) => {
            const dup = inLibrary(it.doi);
            const m = it.meta;
            return (
              <div key={it.key} className={'batch-row' + (it.include ? '' : ' off')}>
                <input
                  type="checkbox"
                  checked={it.include && it.status !== 'erro'}
                  disabled={it.status === 'buscando' || it.status === 'erro' || (!!dup && !(it.file && !dup.pdfFile))}
                  onChange={(e) => patch(it.key, { include: e.target.checked })}
                  aria-label="Incluir"
                />
                <div className="batch-info">
                  {it.status === 'buscando' ? (
                    <span className="muted">
                      <Loader2 size={13} className="spin" /> {it.doi ? `Buscando ${it.doi}…` : `Lendo ${it.file?.name}…`}
                    </span>
                  ) : it.status === 'sem-doi' ? (
                    <input className="batch-title-input" value={it.title} onChange={(e) => patch(it.key, { title: e.target.value })} placeholder="Título do artigo" />
                  ) : (
                    <b>{m ? plain(m.title) : it.doi}</b>
                  )}
                  <span className="small muted">
                    {m && [m.year, m.authors[0] ? m.authors[0].family + (m.authors.length > 1 ? ' et al.' : '') : '', m.journal].filter(Boolean).join(' · ')}
                    {it.status === 'sem-doi' && 'Sem DOI no PDF — entra com o título acima; complete os dados depois, na aba Dados e referência.'}
                  </span>
                  <span className="batch-tags">
                    {it.file && (
                      <span className="tag">
                        <FileText size={11} /> PDF
                      </span>
                    )}
                    {dup && (
                      <span className="tag warn">
                        <AlertTriangle size={11} /> {it.file && !dup.pdfFile ? 'Já está na biblioteca — o PDF será anexado a ele' : 'Já está na biblioteca'}
                      </span>
                    )}
                    {it.status === 'erro' && (
                      <span className="tag err">
                        {it.error}{' '}
                        <button className="link" onClick={() => lookup(it.key)}>
                          <RotateCcw size={11} /> tentar de novo
                        </button>
                      </span>
                    )}
                    {it.status === 'pronto' && !dup && (
                      <span className="tag ok">
                        <Check size={11} /> pronto
                      </span>
                    )}
                  </span>
                </div>
                <button className="icon-btn sm" aria-label="Tirar da lista" onClick={() => commit((xs) => xs.filter((x) => x.key !== it.key))}>
                  <X size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {!!items.length && (
        <div className="form-grid">
          <div className="span-2">
            <span className="field-label">Projetos e temas (para todos os artigos da lista)</span>
            <Organizer
              projectIds={projectIds}
              themeIds={themeIds}
              onChange={(v) => {
                setProjectIds(v.projectIds);
                setThemeIds(v.themeIds);
              }}
            />
          </div>
        </div>
      )}

      {saving && (
        <p className="info">
          <Loader2 size={15} className="spin" /> Salvando {saving.done} de {saving.total}…
        </p>
      )}

      <div className="modal-foot">
        <button className="btn ghost" onClick={onClose} disabled={!!saving}>
          Cancelar
        </button>
        <button className="btn primary" onClick={save} disabled={!chosen.length || !!saving || pending}>
          {pending ? 'Aguardando a busca…' : `Adicionar ${chosen.length} ${chosen.length === 1 ? 'artigo' : 'artigos'}`}
        </button>
      </div>
    </>
  );
}
