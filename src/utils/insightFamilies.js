import { EA_CRITICAL, EA_OPTIMAL } from './biConstants';
import { computeEnergyAvailabilityWindow } from '@formulas/energyAvailabilityWindow.ts';
import { computeRunAcwr } from '@formulas/runAcwr.ts';
import { runsOnly } from '@formulas/runKinds.ts';
import { addDaysISO } from '@formulas/calendarPeriod.ts';
import { todayISO } from '../lib/utils';

/* Famílias de avisos que sobem e descem de nível com os mesmos dados (revisão de 99d45160, regra do Rui:
   esconder até a condição passar, e passar quer dizer passar mesmo). Do mais grave para o menos grave.

   A energia e a carga contam o dia de hoje a meio: de manhã, com uma refeição registada, a semana parece pior;
   à noite melhora. Com o «Percebi» a sair mal o aviso desaparecia, o simulador do revisor carregou 14 vezes em
   7 dias na energia e 5 na carga. A regra:
   - calar um cala os iguais e os menos graves da mesma família;
   - a condição só passou com 3 dias fechados seguidos sem nenhum aviso da família (hoje não conta);
   - se piorar para um nível mais grave do que o calado, o aviso volta, mas só se um dia fechado (ontem) o
     confirmar: o dia de hoje a meio nunca faz voltar um aviso calado.

   Os outros avisos não oscilam assim (lêem semanas fechadas, avaliações, datas ou km acumulados): ficam com a
   regra de sempre (largam quando deixam de se aplicar). */
export const INSIGHT_FAMILIES = {
  energia: ['reds_risk', 'ea_low', 'ea_subclinical'],
  carga: ['acwr_danger', 'acwr_caution'],
};
export const CLOSED_DAYS_TO_PASS = 3;

export function insightFamily(id) {
  for (const [key, ids] of Object.entries(INSIGHT_FAMILIES)) {
    const rank = ids.indexOf(id);
    if (rank >= 0) return { key, rank };
  }
  return null;
}

/* O aviso da energia para uma janela já calculada (o mesmo do biEngine, que usa estas funções). */
export function eaInsightId(ea) {
  if (!ea) return null;
  if (ea.isAtRisk) return 'reds_risk';
  if (ea.daysAtRisk >= 2 && ea.average < EA_CRITICAL) return 'ea_low';
  if (ea.average >= EA_CRITICAL && ea.average < EA_OPTIMAL && ea.daysAtRisk >= 2) return 'ea_subclinical';
  return null;
}

export function acwrInsightId(acwr) {
  if (!acwr?.hasEnoughData) return null;
  if (acwr.status === 'danger') return 'acwr_danger';
  if (acwr.status === 'caution') return 'acwr_caution';
  return null;
}

const ate = (list, day) => (list || []).filter((x) => String(x?.date || '').slice(0, 10) <= day);

/* O aviso da família no fim de `day`, só com o que estava registado até esse dia. */
export function familyIdOnDay(key, data, day) {
  try {
    if (key === 'energia') {
      const meals = ate(data?.meals, day);
      const body = ate(data?.bodyAssessments, day);
      if (!meals.length || !body.length) return null;
      return eaInsightId(computeEnergyAvailabilityWindow(meals, body, ate(data?.runs, day), ate(data?.gymSessions, day), day, 'semana'));
    }
    if (key === 'carga') {
      const runs = runsOnly(ate(data?.runs, day));
      if (!runs.length) return null;
      return acwrInsightId(computeRunAcwr(runs, day));
    }
  } catch { /* um dia que não se calcula não confirma nada */ }
  return null;
}

/* Os últimos dias fechados, ontem primeiro: { energia: [id|null, …], carga: […] }. */
export function closedDayFamilyIds(data, today = todayISO()) {
  const out = {};
  for (const key of Object.keys(INSIGHT_FAMILIES)) {
    out[key] = Array.from({ length: CLOSED_DAYS_TO_PASS }, (_, i) => familyIdOnDay(key, data, addDaysISO(today, -(i + 1))));
  }
  return out;
}
