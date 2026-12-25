// O plano acaba antes da prova (pedido do Rui, 2026-12-07: «com prova
// planeada, a carol deve de propor a continuação de plano. não faz sentido não
// ter plano»).
//
// Caso real: o plano aceite de 30/11 ia até à Meia de Cascais (7/2), mas os
// treinos só iam até 6/12 — a seguir, só o item da prova. O balanço de 7/12
// disse «cumpriste o plano» e ninguém propôs a semana seguinte.
//
// A regra (alinhada com a app, revisão de 93a81625): há uma prova agendada a 3
// dias ou mais, nenhuma hoje nem amanhã, um plano aceite (o da prova, ou acabado há menos de 14 dias),
// nenhuma proposta de treino pendente nem recusada nos últimos 3 dias, e já
// não há treino (corrida/ginásio) aceite depois de hoje. A semana oferecida
// começa no dia a seguir ao FIM DO PLANO — o último item planeado, contado como
// na app (planTrainingEnd, src/components/Home/WeeklyPlanCard.jsx): os
// descansos contam; a prova, os cancelados e os só de refeição não — e nunca
// antes de amanhã; tem 7 dias e acaba no máximo na véspera da prova. Assim nunca
// se sobrepõe a descansos já planeados.
//
// A Carol oferece-a pelo canal do plano a meio (trigger plan_resume,
// planResume.ts): a notificação, a mensagem com «Manda a próxima semana» /
// «Agora não», e o chip abre um turno que propõe UMA semana (fica proposta,
// ele aceita; o coach-chat recusa o que sair dela). Uma semana de cada vez.
//
// A chave é a do estado do plano, não a do dia: plan_resume:gap:<prova>:<fim
// do plano>. Igual de um dia para o outro (a notificação de ontem continua a
// valer hoje) e nova quando ele aceita mais uma semana.
//
// Pura, para se testar com o relógio congelado.

import { isMealOnlyItem } from "./mealSuggestions.ts";
import {
  type AcceptedPlanItem,
  PLAN_RESUME_TRIGGER,
  type PlanGap,
  type PlanResumeCandidate,
} from "./planResume.ts";

/** A prova tem de estar a estes dias ou mais. Eram 8: com o teto das duas
 *  semanas, quem as acabava a 7 dias ou menos chegava à prova sem plano
 *  (2026-12-25). A 2 dias ou menos mandam a véspera e a manhã dela. */
export const PLAN_GAP_MIN_RACE_DAYS = 3;
/** O chip de uma oferta já feita ainda vale no dia seguinte, a 2 da prova. */
export const PLAN_GAP_CHIP_MIN_RACE_DAYS = 2;
/** Um plano aceite conta se ainda não acabou há mais disto, ou se é da prova. */
export const PLAN_GAP_RECENT_PLAN_DAYS = 14;
/** Depois de uma proposta de treino recusada, a oferta espera isto. */
export const PLAN_GAP_REFUSED_DAYS = 3;
export const PLAN_GAP_KEY_PREFIX = "plan_resume:gap:";

export type PlanGapRace = { id: string; name: string | null; date: string; status?: string | null; race_priority?: string | null };
export type PlanGapItem = AcceptedPlanItem & { training_type?: string | null; categories?: string[] | null };
export type PlanGapPlan = {
  race_id: string | null;
  period_end: string | null;
  items: PlanGapItem[];
};
export type PlanGapInput = {
  /** As provas agendadas dele (status agendada), de qualquer data. */
  races: PlanGapRace[];
  /** Os planos ACEITES com os itens. */
  acceptedPlans: PlanGapPlan[];
  /** Propostas de treino pendentes (status proposto, com corrida/ginásio). */
  pendingTrainingPlans: number;
  /** Recusas de treino nos últimos PLAN_GAP_REFUSED_DAYS dias: o «não» dele
   *  vale — não se volta logo a oferecer. */
  recentlyRefusedTrainingPlans?: number;
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** O item da prova (isRacePlanItem da app, src/utils/homeModels.js). */
const isRaceItem = (i: PlanGapItem) => i?.kind === "corrida" && (i?.training_type === "prova" || i?.training_type === "competicao");
/** Um item que conta como plano (planTrainingEnd da app). */
const countsAsPlan = (i: PlanGapItem) =>
  !!i && typeof i.planned_date === "string" && ISO_DATE_RE.test(i.planned_date) && !isRaceItem(i) && !isMealOnlyItem(i) && i.status !== "cancelado";
const isTraining = (i: PlanGapItem) => i?.kind === "corrida" || i?.kind === "ginasio";

export const planGapKey = (raceId: string, planEnd: string | null): string =>
  `${PLAN_GAP_KEY_PREFIX}${raceId}:${planEnd ?? "nenhum"}`;
export const isPlanGapKey = (key: string | null | undefined): boolean => (key || "").startsWith(PLAN_GAP_KEY_PREFIX);

/** A semana oferecida acaba na véspera da prova (a seguir não há outra semana). */
export const isRaceWeekGap = (g: PlanGap): boolean => g.to === addDays(g.raceDate, -1);

/** A falha de plano antes da prova, ou null. Ver o topo do ficheiro. */
export function detectPlanGap(input: PlanGapInput, todayISO: string, minRaceDays = PLAN_GAP_MIN_RACE_DAYS): PlanGap | null {
  if (input.pendingTrainingPlans > 0 || (input.recentlyRefusedTrainingPlans ?? 0) > 0) return null;
  const races = (input.races || [])
    .filter((r) => r?.id && typeof r.date === "string" && ISO_DATE_RE.test(r.date) && r.date >= todayISO && (r.status ?? "agendada") === "agendada")
    .sort((a, b) => a.date.localeCompare(b.date));
  // No dia de uma prova e na véspera, a conversa é essa prova.
  if (!races.length || races[0].date <= addDays(todayISO, 1)) return null;
  const recentFrom = addDays(todayISO, -PLAN_GAP_RECENT_PLAN_DAYS);
  const plans = (input.acceptedPlans || []).filter((p) =>
    (p.race_id && races.some((r) => r.id === p.race_id)) || (typeof p.period_end === "string" && p.period_end >= recentFrom)
  );
  if (!plans.length) return null;
  // A prova: a do plano aceite, se houver; senão a próxima principal (sem
  // prioridade conta como principal), e só depois a próxima.
  const linked = races.find((r) => plans.some((p) => p.race_id === r.id));
  const race = linked ?? races.find((r) => (r.race_priority || "a") === "a") ?? races[0];
  if (race.date < addDays(todayISO, minRaceDays)) return null;
  const counted = plans.flatMap((p) => p.items || []).filter((i) => countsAsPlan(i) && (i.planned_date as string) < race.date);
  // Ainda há treino à frente: o plano não acabou.
  if (counted.some((i) => isTraining(i) && (i.planned_date as string) > todayISO)) return null;
  const dates = counted.map((i) => i.planned_date as string).sort();
  const planEnd = dates.at(-1) ?? null;
  const lastTraining = counted.filter(isTraining).map((i) => i.planned_date as string).sort().at(-1) ?? null;
  const tomorrow = addDays(todayISO, 1);
  const afterEnd = planEnd ? addDays(planEnd, 1) : tomorrow;
  const from = afterEnd > tomorrow ? afterEnd : tomorrow;
  const sevenDays = addDays(from, 6);
  const dayBeforeRace = addDays(race.date, -1);
  const to = sevenDays < dayBeforeRace ? sevenDays : dayBeforeRace;
  if (from > to) return null;
  return { raceId: race.id, raceName: (race.name || "").trim() || "a prova", raceDate: race.date, lastTraining, planEnd, from, to };
}

/** O candidato do canal do plano a meio (o tick e o chat usam o mesmo). */
export function planGapCandidate(gap: PlanGap, nowISO: string): PlanResumeCandidate {
  return {
    trigger: PLAN_RESUME_TRIGGER,
    key: planGapKey(gap.raceId, gap.planEnd),
    // Como no plano a meio: sem prova no candidato (as regras do tick por prova não se aplicam).
    raceId: null,
    raceName: null,
    hasRun: false,
    silenceDays: null,
    anchorDate: null,
    anchorAt: nowISO,
    // Sem cadeia de partes: part/of a 1 — o parsePlanContinuation recusa-o, e
    // o chip segue pelo turno da semana que falta (coach-chat).
    resume: {
      from: gap.from, to: gap.to, part: 1, of: 1, until: gap.to,
      message_id: "", prevFrom: "", prevTo: "", applied: false, raceName: gap.raceName, gap,
    },
  };
}
