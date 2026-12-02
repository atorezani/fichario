import { useState } from 'react';
import { Download, FolderOpen, Import, Loader2 } from 'lucide-react';
import { Modal } from './ui';
import { GROUP_COLORS, type Article, type Library } from '../lib/types';
import { downloadText, libraryName, pickLibraryFolder, savePdf } from '../lib/storage';
import { bibtex } from '../lib/citation';
import { findRdf, parseZoteroRdf, readRelativeFile, type ZoteroItem } from '../lib/zotero';
import { nowIso, today, uid } from '../lib/util';
import { newArticle, useStore } from '../store';

export default function SettingsView() {
  const { lib, setUserName } = useStore();
  const [importing, setImporting] = useState(false);
  return (
    <div className="page">
      <h1 className="page-title">Configurações</h1>
      <div className="settings-grid">
        <div className="card">
          <div className="card-head">
            <h2>Perfil</h2>
          </div>
          <label className="fich-field">
            <span>Como quer ser chamada no painel?</span>
            <input value={lib.settings.userName} onChange={(e) => setUserName(e.target.value)} placeholder="Seu nome" />
          </label>
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Pasta da biblioteca</h2>
          </div>
          <p>
            Pasta atual: <b>{libraryName() || '(armazenamento de teste)'}</b>
          </p>
          <p className="muted small">
            Os dados ficam em <code>fichario.json</code>, os PDFs em <code>pdfs/</code> e um backup diário em <code>backups/</code> (últimos 14 dias). Se a pasta estiver no Google Drive
            ou Dropbox, tudo fica salvo também na nuvem.
          </p>
          <button
            className="btn ghost"
            onClick={async () => {
              if (!confirm('Trocar de pasta vai abrir outra biblioteca (a atual continua intacta na pasta dela). Continuar?')) return;
              try {
                await pickLibraryFolder();
                location.reload();
              } catch {
                /* cancelado */
              }
            }}
          >
            <FolderOpen size={15} /> Abrir outra pasta
          </button>
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Importar do Zotero</h2>
          </div>
          <ol className="steps small">
            <li>No Zotero, clique com o botão direito na coleção → <b>Exportar coleção…</b></li>
            <li>
              Formato: <b>Zotero RDF</b>, marque <b>Exportar arquivos</b> e salve.
            </li>
            <li>Clique abaixo e escolha a pasta que o Zotero criou.</li>
          </ol>
          <button className="btn primary" onClick={() => setImporting(true)}>
            <Import size={15} /> Importar coleção do Zotero
          </button>
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Exportar</h2>
          </div>
          <p className="muted small">Cópias extras dos seus dados. Os PDFs continuam na pasta da biblioteca.</p>
          <div className="row-gap">
            <button className="btn ghost" onClick={() => downloadText(`fichario-backup-${today()}.json`, JSON.stringify(lib, null, 1))}>
              <Download size={15} /> Backup completo (JSON)
            </button>
            <button className="btn ghost" onClick={() => downloadText(`fichario-${today()}.bib`, lib.articles.map(bibtex).join('\n\n'), 'application/x-bibtex')}>
              <Download size={15} /> Referências (BibTeX)
            </button>
          </div>
        </div>
      </div>
      {importing && <ZoteroImport onClose={() => setImporting(false)} />}
    </div>
  );
}

function ZoteroImport({ onClose }: { onClose: () => void }) {
  const { lib, update } = useStore();
  const [dir, setDir] = useState<FileSystemDirectoryHandle | null>(null);
  const [items, setItems] = useState<ZoteroItem[] | null>(null);
  const [error, setError] = useState('');
  const [collectionsAsProjects, setCAP] = useState(true);
  const [tagsAsThemes, setTAT] = useState(true);
  const [progress, setProgress] = useState<string>('');
  const [done, setDone] = useState<string>('');

  const existingDois = new Set(lib.articles.map((a) => a.doi.toLowerCase()).filter(Boolean));
  const existingTitles = new Set(lib.articles.map((a) => a.title.toLowerCase().trim()));
  const isDup = (it: ZoteroItem) => (it.doi && existingDois.has(it.doi)) || existingTitles.has(it.title.toLowerCase().trim());

  const choose = async () => {
    setError('');
    try {
      const d = await window.showDirectoryPicker({ id: 'zotero-export', mode: 'read' });
      const xml = await findRdf(d);
      if (!xml) return setError('Não encontrei um arquivo .rdf nessa pasta. Exporte no formato “Zotero RDF”.');
      setDir(d);
      setItems(parseZoteroRdf(xml));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    }
  };

  const run = async () => {
    if (!items || !dir) return;
    const toImport = items.filter((i) => !isDup(i));
    const projects = [...lib.projects];
    const themes = [...lib.themes];
    const ensure = (list: typeof projects, name: string) => {
      let g = list.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!g) {
        g = { id: uid(), name, description: '', color: GROUP_COLORS[list.length % GROUP_COLORS.length], createdAt: nowIso() };
        list.push(g);
      }
      return g.id;
    };
    const newArticles: Article[] = [];
    let pdfs = 0;
    let missing = 0;
    for (let i = 0; i < toImport.length; i++) {
      const it = toImport[i];
      setProgress(`Importando ${i + 1} de ${toImport.length}…`);
      const a = newArticle({
        title: it.title,
        authors: it.authors,
        year: it.year,
        journal: it.journal,
        volume: it.volume,
        issue: it.issue,
        pages: it.pages,
        doi: it.doi,
        url: it.url,
        abstract: it.abstract,
        projectIds: collectionsAsProjects ? it.collections.map((c) => ensure(projects, c)) : [],
        themeIds: tagsAsThemes ? it.tags.map((t) => ensure(themes, t)) : [],
      });
      if (it.pdfPath) {
        try {
          const f = await readRelativeFile(dir, it.pdfPath);
          a.pdfFile = `${a.id}.pdf`;
          await savePdf(a.pdfFile, f);
          pdfs++;
        } catch {
          missing++;
        }
      }
      newArticles.push(a);
    }
    update((l: Library) => ({ ...l, projects, themes, articles: [...newArticles, ...l.articles] }));
    setProgress('');
    setDone(`${newArticles.length} artigos importados, ${pdfs} com PDF.${missing ? ` ${missing} PDFs não foram encontrados na pasta.` : ''}`);
  };

  const dups = items?.filter(isDup).length ?? 0;
  const withPdf = items?.filter((i) => i.pdfPath).length ?? 0;
  const cols = new Set(items?.flatMap((i) => i.collections));
  const tags = new Set(items?.flatMap((i) => i.tags));

  return (
    <Modal title="Importar do Zotero" onClose={onClose}>
      {!items && (
        <>
          <p>Escolha a pasta exportada pelo Zotero (a que contém o arquivo .rdf e a subpasta “files”).</p>
          <button className="btn primary" onClick={choose}>
            <FolderOpen size={15} /> Escolher pasta exportada
          </button>
        </>
      )}
      {error && <p className="error">{error}</p>}
      {items && !done && (
        <>
          <ul className="import-summary">
            <li>
              <b>{items.length}</b> itens encontrados
            </li>
            <li>
              <b>{withPdf}</b> com PDF
            </li>
            {dups > 0 && (
              <li>
                <b>{dups}</b> já estão na biblioteca (serão ignorados)
              </li>
            )}
          </ul>
          <label className="check-line">
            <input type="checkbox" checked={collectionsAsProjects} onChange={(e) => setCAP(e.target.checked)} />
            Transformar coleções do Zotero em projetos ({cols.size})
          </label>
          <label className="check-line">
            <input type="checkbox" checked={tagsAsThemes} onChange={(e) => setTAT(e.target.checked)} />
            Transformar tags manuais em temas ({tags.size})
          </label>
          {progress && (
            <p className="info">
              <Loader2 size={15} className="spin" /> {progress}
            </p>
          )}
          <div className="modal-foot">
            <button className="btn ghost" onClick={onClose} disabled={!!progress}>
              Cancelar
            </button>
            <button className="btn primary" onClick={run} disabled={!!progress || items.length === dups}>
              Importar {items.length - dups} artigos
            </button>
          </div>
        </>
      )}
      {done && (
        <>
          <p className="info">{done}</p>
          <div className="modal-foot">
            <button className="btn primary" onClick={onClose}>
              Concluir
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
