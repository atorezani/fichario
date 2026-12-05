import type { Article, Status } from './types';
import { STAGE_ORDER } from './types';
import { fichamentoCompletion, progressOf } from './util';

export const STAGE_INFO: Record<Status, { short: string; desc: string }> = {
  'para-ler': { short: 'Para ler', desc: 'Ainda não começou.' },
  triagem: { short: 'Triagem', desc: 'Título, resumo, figuras e conclusões: vale a pena ler a fundo?' },
  leitura: { short: 'Leitura completa', desc: 'Ler o texto inteiro e entender métodos e resultados.' },
  critica: { short: 'Leitura crítica', desc: 'Avaliar, questionar e registrar: fichamento, ficha metodológica e perguntas.' },
  concluido: { short: 'Concluído', desc: 'Leitura terminada. O artigo entra nas revisitas periódicas.' },
  descartado: { short: 'Descartado', desc: 'Não é relevante agora (descartado na triagem).' },
};

export interface Criterion {
  label: string;
  ok: boolean;
}

/** O que é preciso para concluir cada etapa (e passar à seguinte). */
export function criteriaFor(stage: Status, a: Article, questionCount: number): Criterion[] {
  const p = progressOf(a);
  switch (stage) {
    case 'triagem':
      return [{ label: 'Tema do artigo preenchido no fichamento', ok: !!a.fichamento.tema?.trim() }];
    case 'leitura':
      return [
        { label: `Texto lido no PDF (${Math.round(p * 100)}% de 90%)`, ok: p >= 0.9 },
        { label: 'Pelo menos 1 marcação no PDF', ok: a.highlights.length > 0 },
      ];
    case 'critica':
      return [
        { label: `Fichamento completo (${Math.round(fichamentoCompletion(a) * 8)} de 8 campos)`, ok: fichamentoCompletion(a) === 1 },
        { label: 'Limitações e pontos fracos registrados na ficha metodológica', ok: !!a.checklist.limitacoes?.trim() },
        { label: 'Pelo menos 1 pergunta de revisão', ok: questionCount > 0 },
      ];
    default:
      return [];
  }
}

/** Critérios não cumpridos entre a etapa atual e a etapa de destino. */
export function unmetUntil(a: Article, target: Status, questionCount: number): { stage: Status; label: string }[] {
  if (target === 'descartado' || a.status === 'descartado') return [];
  const from = STAGE_ORDER.indexOf(a.status);
  const to = STAGE_ORDER.indexOf(target);
  const out: { stage: Status; label: string }[] = [];
  for (let i = Math.max(from, 1); i < to; i++) {
    const st = STAGE_ORDER[i];
    for (const c of criteriaFor(st, a, questionCount)) if (!c.ok) out.push({ stage: st, label: c.label });
  }
  return out;
}

export const isActiveStage = (s: Status) => s === 'triagem' || s === 'leitura' || s === 'critica';

/** Pergunta antes de avançar sem cumprir os critérios. Voltar de etapa nunca pede confirmação. */
export function confirmStage(a: Article, target: Status, questionCount: number) {
  const missing = unmetUntil(a, target, questionCount);
  if (!missing.length) return true;
  return confirm(`Ainda falta para “${STAGE_INFO[target].short}”:\n\n${missing.map((m) => '• ' + m.label).join('\n')}\n\nAvançar mesmo assim?`);
}

export const nextStage = (s: Status): Status | null => {
  const i = STAGE_ORDER.indexOf(s);
  return i >= 0 && i < STAGE_ORDER.length - 1 ? STAGE_ORDER[i + 1] : null;
};
