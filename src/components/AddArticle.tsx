import { useState } from 'react';
import { pdfjs } from '../lib/pdf';
import { FileUp, Loader2, Search } from 'lucide-react';
import { Modal, Organizer } from './ui';
import MetadataForm, { emptyDraft, fromDraft, toDraft, type MetaDraft } from './MetadataForm';
import { fetchByDoi } from '../lib/citation';
import { savePdf } from '../lib/storage';
import { cleanDoi, plain } from '../lib/util';
import { navigate, newArticle, useStore } from '../store';
import { getPref, setPref } from '../lib/prefs';
import AddMany from './AddMany';

export async function extractDoiFromPdf(file: File) {
  try {
    const d = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    let text = '';
    for (let i = 1; i <= Math.min(2, d.numPages); i++) {
      const c = await (await d.getPage(i)).getTextContent();
      text += ' ' + c.items.map((it) => ('str' in it ? it.str : '')).join(' ');
    }
    void d.destroy();
    return cleanDoi(text.replace(/doi\.org\/\s+/gi, 'doi.org/'));
  } catch {
    return '';
  }
}

export default function AddArticle({ onClose, defaultProject }: { onClose: () => void; defaultProject?: string }) {
  const [many, setMany] = useState(() => getPref('adicionar-modo', 'um') === 'varios');
  const choose = (v: boolean) => {
    setMany(v);
    setPref('adicionar-modo', v ? 'varios' : 'um');
  };
  return (
    <Modal title={many ? 'Adicionar vários artigos' : 'Adicionar artigo'} onClose={onClose} wide>
      <div className="seg add-mode" role="tablist">
        <button role="tab" aria-selected={!many} className={!many ? 'on' : ''} onClick={() => choose(false)}>
          Um artigo
        </button>
        <button role="tab" aria-selected={many} className={many ? 'on' : ''} onClick={() => choose(true)}>
          Vários de uma vez
        </button>
      </div>
      {many ? <AddMany onClose={onClose} defaultProject={defaultProject} /> : <AddOne onClose={onClose} defaultProject={defaultProject} />}
    </Modal>
  );
}

function AddOne({ onClose, defaultProject }: { onClose: () => void; defaultProject?: string }) {
  const { lib, addArticle } = useStore();
  const [doiInput, setDoiInput] = useState('');
  const [draft, setDraft] = useState<MetaDraft>(emptyDraft());
  const [pdf, setPdf] = useState<File | null>(null);
  const [projectIds, setProjectIds] = useState<string[]>(defaultProject ? [defaultProject] : []);
  const [themeIds, setThemeIds] = useState<string[]>([]);
  const [busy, setBusy] = useState<string>('');
  const [error, setError] = useState('');
  const [hasMeta, setHasMeta] = useState(false);

  const lookup = async (doi: string) => {
    setError('');
    setBusy('Buscando metadados…');
    try {
      const m = await fetchByDoi(doi);
      setDraft(toDraft(m));
      setDoiInput(m.doi);
      setHasMeta(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const onPdf = async (f: File | null) => {
    setPdf(f);
    if (!f || hasMeta) return;
    setBusy('Procurando o DOI no PDF…');
    const doi = await extractDoiFromPdf(f);
    setBusy('');
    if (doi) {
      setDoiInput(doi);
      await lookup(doi);
    } else {
      setError('Não encontrei o DOI no PDF. Digite o DOI acima ou preencha os dados manualmente.');
      setDraft((d) => ({ ...d, title: d.title || f.name.replace(/\.pdf$/i, '') }));
      setHasMeta(true);
    }
  };

  const duplicate = draft.doi && lib.articles.find((a) => a.doi && a.doi.toLowerCase() === draft.doi.toLowerCase());

  const save = async () => {
    const meta = fromDraft(draft);
    if (!meta.title.trim()) return setError('Informe pelo menos o título.');
    setBusy('Salvando…');
    try {
      const a = newArticle({ ...meta, projectIds, themeIds });
      if (pdf) {
        a.pdfFile = `${a.id}.pdf`;
        await savePdf(a.pdfFile, pdf);
      }
      addArticle(a);
      onClose();
      navigate(`artigo/${a.id}/${pdf ? 'pdf' : 'fichamento'}`);
    } catch (e) {
      setError('Erro ao salvar: ' + (e as Error).message);
      setBusy('');
    }
  };

  return (
    <>
      <div className="add-grid">
        <div>
          <label className="field-label">DOI</label>
          <div className="input-row">
            <input
              placeholder="10.1038/s41586-020-2012-7 ou https://doi.org/…"
              value={doiInput}
              onChange={(e) => setDoiInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && lookup(doiInput)}
              autoFocus
            />
            <button className="btn" onClick={() => lookup(doiInput)} disabled={!doiInput.trim() || !!busy}>
              <Search size={15} /> Buscar
            </button>
          </div>
          <p className="hint">Título, autores, ano, periódico e as referências ABNT/APA são preenchidos automaticamente.</p>
        </div>
        <div>
          <label className="field-label">PDF</label>
          <label className={'drop' + (pdf ? ' has' : '')}>
            <input type="file" accept="application/pdf" onChange={(e) => onPdf(e.target.files?.[0] ?? null)} hidden />
            <FileUp size={18} />
            <span>{pdf ? pdf.name : 'Escolher arquivo PDF (o DOI é detectado automaticamente)'}</span>
          </label>
        </div>
      </div>

      {busy && (
        <p className="info">
          <Loader2 size={15} className="spin" /> {busy}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {duplicate && <p className="warn">Atenção: já existe um artigo com esse DOI na biblioteca (“{plain(duplicate.title)}”).</p>}

      {!hasMeta && (
        <button className="link" onClick={() => setHasMeta(true)}>
          Preencher manualmente
        </button>
      )}

      {hasMeta && (
        <>
          <MetadataForm value={draft} onChange={setDraft} />
          <div className="form-grid">
            <div className="span-2">
              <span className="field-label">Projetos e temas</span>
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
        </>
      )}

      <div className="modal-foot">
        {hasMeta && (
          <label className={'btn ghost foot-pdf' + (pdf ? ' has' : '')} title={pdf ? 'Trocar o PDF' : 'Anexar o PDF agora (também dá para anexar depois, na aba Ler PDF)'}>
            <input type="file" accept="application/pdf" hidden onChange={(e) => setPdf(e.target.files?.[0] ?? null)} />
            <FileUp size={15} /> {pdf ? <span className="foot-pdf-name">{pdf.name}</span> : 'Anexar PDF'}
          </label>
        )}
        <button className="btn ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn primary" onClick={save} disabled={!hasMeta || !!busy}>
          Salvar artigo
        </button>
      </div>
    </>
  );
}
