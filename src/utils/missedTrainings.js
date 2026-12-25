import { todayISO, addDaysISO } from '../lib/utils';
import { isRacePlanItem } from './homeModels';
import { isMealOnlyItem } from '@formulas/mealSuggestions.ts';

const dayOf = (v) => (typeof v === 'string' && v.length >= 10 ? v.slice(0, 10) : null);

/** O dia de um instante (created_at, accepted_at), na hora de cá. */
function localDayOf(stamp) {
  const d = stamp ? new Date(stamp) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** O dia em que a Carol reescreveu este plano pela última vez: o dia do item
 *  mais recente (created_at). Ajustar um plano aceite não cria um plano novo
 *  — os itens novos passam para o original (respondToPlan, caso A) e os dias
 *  passados ficam como estavam, "pendente". Sem isto, duas sessões falhadas
 *  antes do ajuste continuavam a chamar pela Carol depois de ela as ter
 *  tido à frente e ajustado o plano por causa delas (relatado 2026-09-13).
 *  As refeições que se juntam ao plano não contam: aceitá-las não é ajustar o treino.
 *  null quando os itens não trazem created_at (dados antigos, demo). */
function lastRewriteDay(items) {
  let last = null;
  for (const i of items) {
    const day = isMealOnlyItem(i) ? null : localDayOf(i?.created_at);
    if (day && (!last || day > last)) last = day;
  }
  return last;
}

/** Os planos em vigor: aceites, e com o período a chegar a hoje ou depois. */
export const plansInForce = (coachPlans, today = todayISO()) => (coachPlans || []).filter(
  (p) => p && p.status === 'aceite' && dayOf(p.period_start) && dayOf(p.period_end) && dayOf(p.period_end) >= today,
);

/** Os treinos do plano em vigor que passaram sem registo nenhum, nos últimos `lookbackDays` dias. É a
 *  mesma lista para o ajuste do plano (planDivergence.js) e para o aviso da adesão (biEngine.js).
 *  Não contam: a prova do plano, o dia de uma prova da agenda (9.ª crítica, P2: correu-se a prova, ou
 *  falta registá-la; uma cancelada não o salva), um dia com algum registo, e o que é anterior à última
 *  reescrita do plano (a Carol já o viu quando o ajustou) ou ao dia em que o atleta o aceitou: a
 *  proposta pode ter dias, e os treinos dela que já passaram nunca foram dele (revisão de 2026-12-13). */
export function missedTrainings({
  coachPlans = [], coachPlanItems = [], raceEvents = [], runs = [], gymSessions = [], today = todayISO(), lookbackDays = 7,
} = {}) {
  const plans = plansInForce(coachPlans, today);
  const planIds = new Set(plans.map((p) => p.id));
  const items = (coachPlanItems || []).filter((i) => i && planIds.has(i.plan_id) && i.status !== 'cancelado' && dayOf(i.planned_date));
  const from = addDaysISO(today, -lookbackDays);
  const startByPlan = new Map(plans.map((p) => [
    p.id, [lastRewriteDay(items.filter((i) => i.plan_id === p.id)), localDayOf(p.accepted_at)].filter(Boolean).sort().at(-1) || null,
  ]));
  const doneDays = new Set([...(runs || []), ...(gymSessions || [])].map((r) => dayOf(r?.date)).filter(Boolean));
  const raceDays = new Set((raceEvents || []).filter((r) => r && r.status !== 'cancelada').map((r) => dayOf(r.date)).filter(Boolean));
  return items
    .filter((i) => (i.kind === 'corrida' || i.kind === 'ginasio') && i.status === 'pendente' && !isRacePlanItem(i))
    .filter((i) => {
      const d = dayOf(i.planned_date);
      const start = startByPlan.get(i.plan_id);
      return d >= from && d < today && !doneDays.has(d) && !raceDays.has(d) && (!start || d >= start);
    })
    .sort((a, b) => dayOf(a.planned_date).localeCompare(dayOf(b.planned_date)));
}
