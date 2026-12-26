import { EA_CRITICAL, EA_OPTIMAL } from './biConstants';
import { computeEnergyAvailabilityWindow } from '@formulas/energyAvailabilityWindow.ts';
import { computeRunAcwr } from '@formulas/runAcwr.ts';
import { runsOnly } from '@formulas/runKinds.ts';
import { addDaysISO } from '@formulas/calendarPeriod.ts';
import { todayISO } from '../lib/utils';
import { partialMealDays } from './partialMealDays';

/* Famílias de avisos que sobem e descem de nível com os mesmos dados, do mais grave para o menos grave.

   «Percebi» esconde um aviso até a condição passar (21.ª crítica, n.º 7, decisão do Rui). Na energia e na carga o dia
   de hoje conta a meio e a condição entra e sai várias vezes por semana: o silêncio é da família, guarda o nível e o
   dia do «Percebi», e só anda com os dias fechados depois desse dia que se conhecem. Na energia, um dia sem refeições
   ou com registo parcial (partialMealDays.js) salta-se: não diz que a pessoa comeu bem. Na carga, um dia sem corrida é
   descanso e conta. A regra (settleSilence e isSilenced, funções puras sobre os níveis de cada dia):
   1. ao fim de 7 dias conhecidos seguidos, o silêncio desce para o pior nível que houve neles, que pode ser nenhum;
   2. sem nenhum nível calado e sem nenhum aviso da família hoje, larga-se;
   3. um nível mais grave do que o calado aparece: na carga, logo que esteja ativo; na energia, ativo hoje e visto em
      qualquer dos 3 últimos dias conhecidos (o dia de hoje a meio não chega), ou então em todos os 5 últimos dias
      fechados, conhecidos ou não: quem passa a comer pouco e a saltar refeições só tem dias com registo parcial.
      Com um «Percebi» de antes desta regra (`old`, insightState.js), logo que esteja ativo: já o podia estar a ver.

   Os outros avisos não oscilam assim (leem semanas fechadas, avaliações, datas ou km acumulados): largam quando
   deixam de se aplicar (insightState.js). */
export const INSIGHT_FAMILIES = {
  energia: ['reds_risk', 'ea_low', 'ea_subclinical'],
  carga: ['acwr_danger', 'acwr_caution'],
};
export const DAYS_TO_SETTLE = 7;
export const DAYS_TO_CONFIRM = 3;
export const DAYS_TO_CONFIRM_ANY = 5;
// Quem não abre a app há mais tempo do que isto não precisa de mais dias para trás.
const MAX_DAYS_BACK = 90;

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

const rankIn = (key, id) => { const r = INSIGHT_FAMILIES[key].indexOf(id); return r < 0 ? Infinity : r; };
const daysAfter = (silence, days) => (days || []).filter((d) => d.day > silence.since);
/** Os níveis dos dias conhecidos depois do «Percebi», do mais antigo para o mais recente. */
const ranksAfter = (key, silence, days) => daysAfter(silence, days).filter((d) => d.known !== false).map((d) => rankIn(key, d.level));

/**
 * O silêncio de hoje. `silence`: `{ level, since }`, com `level` null quando já não cala nível nenhum; `days`: os dias
 * fechados, `[{ day, level, known }]`, do mais antigo para o mais recente (os de `known: false` não contam); `active`: o aviso da família que se
 * aplica hoje, ou null. Devolve o silêncio novo, ou null quando se larga. Corre todos os dias desde o «Percebi»: dá o
 * mesmo a quem abre a app todos os dias e a quem a abre ao fim de um mês, e correr duas vezes não muda nada.
 */
export function settleSilence(key, silence, days, active) {
  const ranks = ranksAfter(key, silence, days);
  let rank = rankIn(key, silence.level);
  for (let end = DAYS_TO_SETTLE; end <= ranks.length; end += 1) {
    rank = Math.max(rank, Math.min(...ranks.slice(end - DAYS_TO_SETTLE, end)));
  }
  if (!Number.isFinite(rank) && !active) return null;
  return { level: INSIGHT_FAMILIES[key][rank] ?? null, since: silence.since };
}

/** O aviso `id` está calado por este silêncio? */
export function isSilenced(key, silence, days, id) {
  if (!silence) return false;
  const muted = rankIn(key, silence.level);
  if (rankIn(key, id) >= muted) return true;
  if (key === 'carga' || silence.old) return false;
  const worse = (r) => r < muted;
  const any = daysAfter(silence, days).slice(-DAYS_TO_CONFIRM_ANY).map((d) => rankIn(key, d.level));
  return !ranksAfter(key, silence, days).slice(-DAYS_TO_CONFIRM).some(worse)
    && !(any.length === DAYS_TO_CONFIRM_ANY && any.every(worse));
}

const between = (list, from, to) => (list || []).filter((x) => { const d = String(x?.date || '').slice(0, 10); return d >= from && d <= to; });

/* O aviso da família no fim de `day`, só com o que é desse dia para trás. */
export function familyIdOnDay(key, data, day) {
  try {
    if (key === 'energia') {
      const from = addDaysISO(day, -7);
      const meals = between(data?.meals, from, day);
      const body = between(data?.bodyAssessments, '', day);
      if (!meals.length || !body.length) return null;
      return eaInsightId(computeEnergyAvailabilityWindow(meals, body, between(data?.runs, from, day), between(data?.gymSessions, from, day), day, 'semana'));
    }
    if (key === 'carga') return acwrInsightId(computeRunAcwr(runsOnly(between(data?.runs, addDaysISO(day, -28), day)), day));
  } catch { /* um dia que não se calcula não diz nada */ }
  return null;
}

/**
 * Os dias fechados depois de cada silêncio, para as duas funções de cima: `{ energia: [{ day, level, known }],
 * carga: […] }`, com `known` false num dia sem refeições ou com o registo a meio. `silences`: `{ energia: { since }, carga: … }`; sem silêncio não há nada a contar. `goalsFor(dia)`: o
 * objetivo de cada dia (goalHistory.js), que ajuda a dizer se um dia ficou com o registo a meio.
 */
export function closedFamilyDays(data, silences, today = todayISO(), goalsFor = null) {
  const out = {};
  const first = addDaysISO(today, -MAX_DAYS_BACK);
  for (const key of Object.keys(INSIGHT_FAMILIES)) {
    const since = silences?.[key]?.since;
    out[key] = [];
    if (!since) continue;
    const start = since < first ? first : addDaysISO(since, 1);
    const recent = {
      ...data,
      meals: between(data?.meals, addDaysISO(start, -7), today),
      runs: between(data?.runs, addDaysISO(start, -28), today),
      gymSessions: between(data?.gymSessions, addDaysISO(start, -7), today),
    };
    let known = () => true;
    if (key === 'energia') {
      const logged = new Set(recent.meals.map((m) => String(m.date).slice(0, 10)));
      const { isPartial } = partialMealDays(data?.meals, goalsFor, today);
      known = (day) => logged.has(day) && !isPartial(day);
    }
    for (let day = start; day < today; day = addDaysISO(day, 1)) {
      out[key].push({ day, level: familyIdOnDay(key, recent, day), known: known(day) });
    }
  }
  return out;
}
