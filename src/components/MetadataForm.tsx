import type { Author } from '../lib/types';
import type { Metadata } from '../lib/citation';

export const authorsToText = (a: Author[]) => a.map((x) => (x.given ? `${x.family}, ${x.given}` : x.family)).join('; ');

export const textToAuthors = (t: string): Author[] =>
  t
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [family, ...rest] = s.split(',');
      return { family: family.trim(), given: rest.join(',').trim() };
    });

export type MetaDraft = Omit<Metadata, 'authors'> & { authorsText: string };

export const toDraft = (m: Metadata): MetaDraft => {
  const { authors, ...rest } = m;
  return { ...rest, authorsText: authorsToText(authors) };
};

export const fromDraft = (d: MetaDraft): Metadata => {
  const { authorsText, ...rest } = d;
  return { ...rest, authors: textToAuthors(authorsText) };
};

export const emptyDraft = (): MetaDraft => ({
  title: '',
  authorsText: '',
  year: '',
  journal: '',
  volume: '',
  issue: '',
  pages: '',
  doi: '',
  url: '',
  abstract: '',
});

export default function MetadataForm({ value, onChange }: { value: MetaDraft; onChange: (d: MetaDraft) => void }) {
  const set = (k: keyof MetaDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="form-grid">
      <label className="span-2">
        Título
        <input value={value.title} onChange={set('title')} />
      </label>
      <label className="span-2">
        Autores <span className="hint">Sobrenome, Nome; Sobrenome, Nome</span>
        <input value={value.authorsText} onChange={set('authorsText')} />
      </label>
      <label>
        Periódico
        <input value={value.journal} onChange={set('journal')} />
      </label>
      <label>
        Ano
        <input value={value.year} onChange={set('year')} inputMode="numeric" />
      </label>
      <label>
        Volume
        <input value={value.volume} onChange={set('volume')} />
      </label>
      <label>
        Número
        <input value={value.issue} onChange={set('issue')} />
      </label>
      <label>
        Páginas
        <input value={value.pages} onChange={set('pages')} />
      </label>
      <label>
        DOI
        <input value={value.doi} onChange={set('doi')} />
      </label>
      <label className="span-2">
        Resumo (abstract)
        <textarea rows={4} value={value.abstract} onChange={set('abstract')} />
      </label>
    </div>
  );
}
