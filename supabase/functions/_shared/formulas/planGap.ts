// O plano acaba antes da prova (pedido do Rui, 2026-12-07: «com prova
// planeada, a carol deve de propor a continuação de plano. não faz sentido não
// ter plano»).
//
// Caso real: o plano aceite de 30/11 ia até à Meia de Cascais (7/2), mas os
// treinos só iam até 6/12 — a seguir, só o item da prova. O balanço de 7/12
// disse «cumpriste o plano» e ninguém propôs a semana seguinte.
//
// A regra: há uma prova agendada daqui a mais de uma semana, ele tem um plano
// aceite, e os treinos aceites (corrida/ginásio, sem o item da prova nem os
// cancelados) acabam até depois de amanhã — já acabaram, acabam hoje, ou
// estão a acabar. Sem proposta de treino pendente. A Carol oferece a semana
// seguinte pelo canal do plano a meio (trigger plan_resume, planResume.ts):
// a notificação, a mensagem com «Manda a próxima semana» / «Agora não», e o
// chip abre um turno que propõe UMA semana (fica proposta, ele aceita). Uma
// semana de cada vez — e quando ela estiver a acabar, a regra volta a valer.
//
// A chave é a do estado do plano, não a do dia: plan_resume:gap:<prova>:<o
// último treino aceite>. Igual de um dia para o outro (a notificação de
// ontem continua a valer hoje) e nova quando ele aceita mais uma semana.
//
// Pura, para se testar com o relógio congelado.

import {
  type AcceptedPlanItem,
  PLAN_RESUME_TRIGGER,
  type PlanGap,
  type PlanResumeCandidate,
} from "./planResume.ts";

/** A prova tem de estar a mais disto: na semana dela mandam a véspera e o polimento. */
export const PLAN_GAP_MIN_RACE_DAYS = 8;
/** Os treinos aceites acabam até hoje + isto: oferece-se a semana seguinte antes do buraco. */
export const PLAN_GAP_LEAD_DAYS = 2;
/** Um plano aceite conta se ainda não acabou há mais disto, ou se é da prova. */
export const PLAN_GAP_RECENT_PLAN_DAYS = 14;
export const PLAN_GAP_KEY_PREFIX = "plan_resume:gap:";

export type PlanGapRace = { id: string; name: string | null; date: string; status?: string | null };
export type PlanGapPlan = {
  race_id: string | null;
  period_end: string | null;
  items: (AcceptedPlanItem & { training_type?: string | null })[];
};
export type PlanGapInput = {
  /** As provas agendadas dele (status agendada), de qualquer data. */
  races: PlanGapRace[];
  /** Os planos ACEITES com os itens. */
  acceptedPlans: PlanGapPlan[];
  /** Propostas de treino pendentes (status proposto, com corrida/ginásio). */
  pendingTrainingPlans: number;
  /** Propostas de treino recusadas há menos de PLAN_GAP_REFUSED_DAYS dias: o
   *  «não» dele vale — não se volta logo a oferecer. */
  recentlyRefusedTrainingPlans?: number;
};
/** Depois de uma proposta de treino recusada, a oferta espera isto. */
export const PLAN_GAP_REFUSED_DAYS = 3;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export const planGapKey = (raceId: string, lastTraining: string | null): string =>
  `${PLAN_GAP_KEY_PREFIX}${raceId}:${lastTraining ?? "nenhum"}`;
export const isPlanGapKey = (key: string | null | undefined): boolean => (key || "").startsWith(PLAN_GAP_KEY_PREFIX);

/** A falha de plano antes da prova, ou null. Ver o topo do ficheiro. */
export function detectPlanGap(input: PlanGapInput, todayISO: string): PlanGap | null {
  if (input.pendingTrainingPlans > 0 || (input.recentlyRefusedTrainingPlans ?? 0) > 0) return null;
  const minRace = addDays(todayISO, PLAN_GAP_MIN_RACE_DAYS);
  const races = (input.races || [])
    .filter((r) => r?.id && typeof r.date === "string" && ISO_DATE_RE.test(r.date) && r.date >= minRace && (r.status ?? "agendada") === "agendada")
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!races.length) return null;
  const recentFrom = addDays(todayISO, -PLAN_GAP_RECENT_PLAN_DAYS);
  const plans = (input.acceptedPlans || []).filter((p) =>
    (p.race_id && races.some((r) => r.id === p.race_id)) || (typeof p.period_end === "string" && p.period_end >= recentFrom)
  );
  if (!plans.length) return null;
  // A prova: a do plano aceite, se houver; senão a próxima.
  const linked = races.find((r) => plans.some((p) => p.race_id === r.id));
  const race = linked ?? races[0];
  const training = plans
    .flatMap((p) => p.items || [])
    .filter((i) =>
      (i?.kind === "corrida" || i?.kind === "ginasio") && i?.status !== "cancelado" && i?.training_type !== "prova" &&
      typeof i?.planned_date === "string" && ISO_DATE_RE.test(i.planned_date) && i.planned_date < race.date
    )
    .map((i) => i.planned_date as string)
    .sort();
  const lastTraining = training.at(-1) ?? null;
  if (lastTraining && lastTraining > addDays(todayISO, PLAN_GAP_LEAD_DAYS)) return null;
  const tomorrow = addDays(todayISO, 1);
  const afterLast = lastTraining ? addDays(lastTraining, 1) : tomorrow;
  const from = afterLast > tomorrow ? afterLast : tomorrow;
  const sevenDays = addDays(from, 6);
  const dayBeforeRace = addDays(race.date, -1);
  const to = sevenDays < dayBeforeRace ? sevenDays : dayBeforeRace;
  if (from > to) return null;
  return { raceId: race.id, raceName: (race.name || "").trim() || "a prova", raceDate: race.date, lastTraining, from, to };
}

/** O candidato do canal do plano a meio (o tick e o chat usam o mesmo). */
export function planGapCandidate(gap: PlanGap, nowISO: string): PlanResumeCandidate {
  return {
    trigger: PLAN_RESUME_TRIGGER,
    key: planGapKey(gap.raceId, gap.lastTraining),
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
