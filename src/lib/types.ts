export interface Author {
  given: string;
  family: string;
}

export type Category = 'trecho' | 'conceito' | 'metodo' | 'resultado' | 'ideia';

export const CATEGORIES: { key: Category; label: string; color: string; solid: string }[] = [
  { key: 'trecho', label: 'Trecho importante', color: 'rgba(250, 204, 21, 0.38)', solid: '#EAB308' },
  { key: 'conceito', label: 'Conceito', color: 'rgba(59, 130, 246, 0.30)', solid: '#3B82F6' },
  { key: 'metodo', label: 'Método', color: 'rgba(34, 197, 94, 0.32)', solid: '#16A34A' },
  { key: 'resultado', label: 'Resultado', color: 'rgba(249, 115, 22, 0.32)', solid: '#EA580C' },
  { key: 'ideia', label: 'Ideia', color: 'rgba(168, 85, 247, 0.30)', solid: '#9333EA' },
];

export const categoryInfo = (c: Category) => CATEGORIES.find((x) => x.key === c)!;

export interface Rect {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Highlight {
  id: string;
  page: number;
  rects: Rect[];
  text: string;
  category: Category;
  comment: string;
  createdAt: string;
}

/** Tipo de pensamento da nota (o que é seu, não do artigo). */
export type NoteKind = 'observacao' | 'ideia' | 'duvida' | 'critica' | 'conexao';
export const NOTE_KINDS: { key: NoteKind; label: string; emoji: string; color: string; hint: string }[] = [
  { key: 'ideia', label: 'Ideia', emoji: '💡', color: '#9333EA', hint: 'Algo que você pode fazer ou testar' },
  { key: 'duvida', label: 'Dúvida', emoji: '❓', color: '#2563A6', hint: 'Algo que não ficou claro ou precisa checar' },
  { key: 'critica', label: 'Crítica', emoji: '⚠️', color: '#B4682A', hint: 'Limitação ou ponto fraco do artigo' },
  { key: 'conexao', label: 'Conexão', emoji: '🔗', color: '#1F8A7A', hint: 'Ligação com outro trabalho (use @ para citar um artigo)' },
  { key: 'observacao', label: 'Observação', emoji: '📝', color: '#5B6B73', hint: 'Anotação geral' },
];
export const noteKindInfo = (k: NoteKind | undefined) => NOTE_KINDS.find((x) => x.key === k) || NOTE_KINDS[NOTE_KINDS.length - 1];

/** Parte do artigo a que a nota se refere (opcional). */
export type NotePart = 'trecho' | 'conceito' | 'metodo' | 'resultado';
export const NOTE_PARTS: { key: NotePart; label: string }[] = [
  { key: 'trecho', label: 'Trecho' },
  { key: 'conceito', label: 'Conceito' },
  { key: 'metodo', label: 'Método' },
  { key: 'resultado', label: 'Resultado' },
];

/** Menção a outro artigo dentro de uma nota (@Silva 2021). */
export interface Mention {
  id: string;
  label: string;
}

export interface Note {
  id: string;
  text: string;
  kind: NoteKind;
  part?: NotePart;
  /** página do PDF em que a nota foi escrita */
  page?: number;
  /** marcação do PDF a que a nota se refere */
  highlightId?: string;
  mentions?: Mention[];
  /** menções que você preferiu não transformar em conexão */
  linkDismissed?: string[];
  createdAt: string;
  updatedAt: string;
  /** versões antigas */
  category?: Category | 'geral';
}

export const FICHAMENTO_FIELDS = [
  { key: 'tema', label: 'Tema do artigo', group: 'sobre' },
  { key: 'objetivo', label: 'Objetivo do artigo', group: 'sobre' },
  { key: 'baseTeorica', label: 'Base teórica', group: 'sobre' },
  { key: 'contexto', label: 'Contexto', group: 'sobre' },
  { key: 'achados', label: 'Achados de pesquisa', group: 'citar' },
  { key: 'contribuicoes', label: 'Contribuições do artigo', group: 'citar' },
  { key: 'futuras', label: 'Sugestões para pesquisas futuras', group: 'citar' },
  { key: 'continuidade', label: 'Como você pode dar continuidade a esse artigo?', group: 'voce' },
] as const;

export const FICHAMENTO_GROUPS = [
  {
    key: 'sobre',
    title: 'Sobre o artigo',
    desc: 'Para entender e situar o trabalho. Tema, base teórica e contexto costumam vir de outros autores: se for usar, cite a fonte original (ou use apud).',
  },
  {
    key: 'citar',
    title: 'Para citar',
    desc: 'Resultados e discussão do próprio artigo: podem ser citados diretamente nos seus manuscritos, sem apud. Escreva com as suas palavras.',
  },
  {
    key: 'voce',
    title: 'Seus próximos passos',
    desc: 'Suas ideias a partir do artigo — não é conteúdo do artigo.',
  },
] as const;

/** Ficha metodológica: como o estudo foi feito. Serve para qualquer área, com exemplos de genômica. */
export const CHECKLIST_FIELDS = [
  { key: 'amostragem', label: 'Desenho do estudo e amostragem', hint: 'Tipo de estudo, organismo/material, n por grupo ou população, localidades, período de coleta…' },
  {
    key: 'dados',
    label: 'Obtenção dos dados',
    hint: 'Material e métodos para gerar os dados: extração, sequenciamento (plataforma, leitura, cobertura), genoma de referência, bancos públicos usados. Códigos de acesso (PRJNA…, SRR…, GSE…) viram links.',
  },
  { key: 'marcadores', label: 'Processamento e controle de qualidade', hint: 'Limpeza, alinhamento, chamada de variantes, marcadores e filtros (MAF, missing, LD, HWE)…' },
  { key: 'analises', label: 'Análises', hint: 'Fst, PCA, ADMIXTURE, demografia, seleção, estatística…' },
  { key: 'softwares', label: 'Softwares, versões e parâmetros', hint: 'BWA-MEM 0.7.17; GATK 4.2 HaplotypeCaller; …' },
  { key: 'codigo', label: 'Disponibilidade de dados e código', hint: 'Onde estão os dados brutos, scripts e workflow (Snakemake/Nextflow)? Dá para reproduzir?' },
  { key: 'limitacoes', label: 'Limitações e pontos fracos', hint: 'O que você questionaria nesse trabalho?' },
] as const;

/** Campos antigos da checklist que foram unidos em "Obtenção dos dados". */
export const LEGACY_DATA_FIELDS = [
  { key: 'plataforma', label: 'Plataforma de sequenciamento e cobertura' },
  { key: 'referencia', label: 'Genoma de referência' },
] as const;

export type FichamentoKey = (typeof FICHAMENTO_FIELDS)[number]['key'];
export type ChecklistKey = (typeof CHECKLIST_FIELDS)[number]['key'];

/** Etapas de leitura: nada avança sozinho — só você muda a etapa. */
export type Status = 'para-ler' | 'triagem' | 'leitura' | 'critica' | 'concluido' | 'descartado';
export const STATUS_LABEL: Record<Status, string> = {
  'para-ler': 'Para ler',
  triagem: 'Triagem',
  leitura: 'Leitura completa',
  critica: 'Leitura crítica',
  concluido: 'Concluído',
  descartado: 'Descartado',
};
export const STAGE_ORDER: Status[] = ['para-ler', 'triagem', 'leitura', 'critica', 'concluido'];

export interface Article {
  id: string;
  createdAt: string;
  updatedAt: string;
  openedAt?: string;
  title: string;
  authors: Author[];
  year: string;
  journal: string;
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  url: string;
  abstract: string;
  projectIds: string[];
  themeIds: string[];
  status: Status;
  favorite: boolean;
  pdfFile?: string;
  numPages?: number;
  lastPage?: number;
  maxPage?: number;
  /** páginas que ficaram na tela tempo suficiente para contar como lidas */
  readPages?: number[];
  /** última página do texto principal (as referências ficam fora da conta) */
  textEndPage?: number;
  textEndSource?: 'auto' | 'manual' | 'none';
  /** tempo ativo no leitor, em segundos */
  readingSeconds?: number;
  fichamento: Partial<Record<FichamentoKey, string>>;
  checklist: Partial<Record<ChecklistKey | 'plataforma' | 'referencia', string>>;
  notes: Note[];
  highlights: Highlight[];
  revisit?: { due: string; step: number };
}

export const CONNECTION_TYPES = [
  'relacionado a',
  'estende',
  'contradiz',
  'confirma',
  'usa o método de',
  'usa os dados de',
  'revisa',
] as const;

export interface Connection {
  id: string;
  from: string;
  to: string;
  type: string;
  note: string;
  /** nota que originou a conexão */
  noteId?: string;
  createdAt: string;
}

export interface Question {
  id: string;
  articleId: string;
  prompt: string;
  answer: string;
  createdAt: string;
  due: string;
  interval: number;
  ease: number;
  reps: number;
  lapses: number;
  lastReviewed?: string;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: string;
  /** só temas: projeto ao qual o tema pertence (vazio = tema geral) */
  projectId?: string;
  /** versões antigas: subprojetos (migrados para temas ao abrir) */
  parentId?: string;
}

/** Item excluído: fica na lixeira por 30 dias e pode ser restaurado. */
export type TrashItem =
  | { id: string; kind: 'article'; deletedAt: string; article: Article; connections: Connection[]; questions: Question[] }
  | { id: string; kind: 'project' | 'theme'; deletedAt: string; group: Group; articleIds: string[]; themeIds?: string[] };

export const TRASH_DAYS = 30;

/** Campo editado nos dois aparelhos ao mesmo tempo: ficou a versão mais recente, a outra fica aqui para conferir. */
export interface MergeNotice {
  id: string;
  at: string;
  articleId: string;
  /** caminho até o campo; elementos de listas são identificados pelo id (ex.: ['notes', '<id>', 'text']) */
  path: string[];
  kept: string;
  other: string;
}

export interface Library {
  version: 1;
  settings: { userName: string };
  articles: Article[];
  projects: Group[];
  themes: Group[];
  connections: Connection[];
  questions: Question[];
  reviewLog: Record<string, number>;
  trash?: TrashItem[];
  mergeNotices?: MergeNotice[];
}

export const emptyLibrary = (): Library => ({
  version: 1,
  settings: { userName: '' },
  articles: [],
  projects: [],
  themes: [],
  connections: [],
  questions: [],
  reviewLog: {},
  trash: [],
  mergeNotices: [],
});

export const GROUP_COLORS = ['#1F8A7A', '#2563A6', '#4D8B3F', '#0E7490', '#6D5BA8', '#B4682A', '#B23A5B', '#5B6B73'];
