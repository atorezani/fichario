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

export interface Note {
  id: string;
  text: string;
  category: Category | 'geral';
  createdAt: string;
  updatedAt: string;
}

export const FICHAMENTO_FIELDS = [
  { key: 'tema', label: 'Tema do artigo' },
  { key: 'objetivo', label: 'Objetivo do artigo' },
  { key: 'baseTeorica', label: 'Base teórica' },
  { key: 'contexto', label: 'Contexto' },
  { key: 'achados', label: 'Achados de pesquisa' },
  { key: 'contribuicoes', label: 'Contribuições do artigo' },
  { key: 'futuras', label: 'Sugestões para pesquisas futuras' },
  { key: 'continuidade', label: 'Como você pode dar continuidade a esse artigo?' },
] as const;

export const CHECKLIST_FIELDS = [
  { key: 'dados', label: 'Acessos de dados', hint: 'SRA/ENA/GEO, BioProject, BioSample — ex.: PRJNA123456, SRR1234567' },
  { key: 'plataforma', label: 'Plataforma de sequenciamento e cobertura', hint: 'Illumina NovaSeq 2×150 pb, ~20× por indivíduo…' },
  { key: 'referencia', label: 'Genoma de referência', hint: 'Montagem e versão (ex.: AaegL5)' },
  { key: 'softwares', label: 'Softwares, versões e parâmetros', hint: 'BWA-MEM 0.7.17; GATK 4.2 HaplotypeCaller; …' },
  { key: 'amostragem', label: 'Desenho amostral', hint: 'n por população, localidades, período de coleta' },
  { key: 'marcadores', label: 'Marcadores e filtros', hint: 'SNPs/microssatélites; MAF, missing, LD pruning, HWE…' },
  { key: 'analises', label: 'Análises', hint: 'Fst, PCA, ADMIXTURE, demografia, seleção…' },
  { key: 'codigo', label: 'Código e reprodutibilidade', hint: 'Repositório, scripts, workflow (Snakemake/Nextflow)…' },
  { key: 'limitacoes', label: 'Limitações e pontos fracos', hint: 'O que você questionaria nesse trabalho?' },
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
  checklist: Partial<Record<ChecklistKey, string>>;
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
  /** só projetos: projeto-mãe (hierarquia como as coleções do Zotero) */
  parentId?: string;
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
});

export const GROUP_COLORS = ['#1F8A7A', '#2563A6', '#4D8B3F', '#0E7490', '#6D5BA8', '#B4682A', '#B23A5B', '#5B6B73'];
