import type { Article, Question } from './types';
import { addDays, nowIso, today } from './util';

export type Grade = 'errei' | 'dificil' | 'bom' | 'facil';

export const GRADES: { key: Grade; label: string }[] = [
  { key: 'errei', label: 'Errei' },
  { key: 'dificil', label: 'Difícil' },
  { key: 'bom', label: 'Bom' },
  { key: 'facil', label: 'Fácil' },
];

/** Variante simplificada do SM-2. */
export function schedule(q: Question, grade: Grade): Question {
  let { interval, ease, reps, lapses } = q;
  if (grade === 'errei') {
    reps = 0;
    lapses += 1;
    interval = 1;
    ease = Math.max(1.3, ease - 0.2);
  } else {
    const factor = grade === 'dificil' ? 1.2 : grade === 'bom' ? ease : ease * 1.3;
    if (reps === 0) interval = grade === 'facil' ? 4 : grade === 'bom' ? 2 : 1;
    else if (reps === 1) interval = grade === 'facil' ? 8 : grade === 'bom' ? 6 : 3;
    else interval = Math.max(interval + 1, Math.round(interval * factor));
    reps += 1;
    if (grade === 'dificil') ease = Math.max(1.3, ease - 0.15);
    if (grade === 'facil') ease = ease + 0.15;
  }
  return { ...q, interval, ease, reps, lapses, due: addDays(today(), interval), lastReviewed: nowIso() };
}

export function previewInterval(q: Question, grade: Grade) {
  const n = schedule(q, grade).interval;
  return n === 1 ? '1 dia' : n < 30 ? `${n} dias` : n < 365 ? `${Math.round(n / 30)} m` : `${(n / 365).toFixed(1)} a`;
}

export const newQuestionSchedule = () => ({ due: today(), interval: 0, ease: 2.5, reps: 0, lapses: 0 });

/** Revisitas de artigos lidos: 7 dias, 1 mês, 3 meses, 6 meses, 1 ano. */
export const REVISIT_STEPS = [7, 30, 90, 180, 365];

export function nextRevisit(a: Article) {
  const step = a.revisit ? Math.min(a.revisit.step + 1, REVISIT_STEPS.length - 1) : 0;
  return { step, due: addDays(today(), REVISIT_STEPS[step]) };
}

export const isDue = (dateKey?: string) => !!dateKey && dateKey <= today();
