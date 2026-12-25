// Os dados da regra «plano a meio» (formulas/planResume.ts), lidos da base de
// dados — um só leitor para o coach-proactive-tick e para o coach-chat, para os
// dois decidirem igual (revisão do 69d1cc8c, A5). O cliente monta os mesmos
// dados a partir do store e corre a mesma função pura.
//
// Uma falha a ler qualquer parte devolve null: sem a certeza, não se retoma.

import { detectPlanResume, type PlanGap, type PlanResumeCandidate, type PlanResumeInput, parseStoredContinuation } from "./formulas/planResume.ts";
import { detectPlanGap, PLAN_GAP_RECENT_PLAN_DAYS, PLAN_GAP_REFUSED_DAYS, planGapCandidate, type PlanGapInput } from "./formulas/planGap.ts";

const DAY_MS = 86400000;
/** O plano que a mensagem propôs foi gravado no mesmo turno, pouco antes dela. */
const SAME_TURN_MS = 5 * 60 * 1000;

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** Os dados da regra para este atleta, ou null (sem continuação, ou uma leitura falhou). */
// deno-lint-ignore no-explicit-any
export async function fetchPlanResumeInput(sb: any, userId: string): Promise<PlanResumeInput | null> {
  try {
    const { data: msg, error: msgErr } = await sb.from("coach_messages").select("id, created_at, plan_continuation")
      .eq("user_id", userId).eq("role", "model").not("plan_continuation", "is", null)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (msgErr) throw msgErr;
    if (!msg) return null;
    const c = parseStoredContinuation(msg.plan_continuation);
    if (!c) return null;
    const chainStart = addDays(c.from, -7 * (c.part - 1));
    const at = Date.parse(msg.created_at);
    const sameTurnFrom = new Date(at - SAME_TURN_MS).toISOString();
    const [after, created, own, pending, accepted, race] = await Promise.all([
      sb.from("coach_messages").select("content, created_at").eq("user_id", userId).eq("role", "user")
        .gt("created_at", msg.created_at).order("created_at", { ascending: true }).limit(30),
      // B1: um plano criado depois da mensagem (recusado, aceite ou pendente).
      sb.from("coach_plans").select("id").eq("user_id", userId).gt("created_at", msg.created_at).limit(1),
      // B1: o plano que a própria mensagem propôs (a parte dela).
      sb.from("coach_plans").select("status, created_at").eq("user_id", userId)
        .lte("created_at", msg.created_at).gte("created_at", sameTurnFrom)
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      sb.from("coach_plans").select("id, coach_plan_items(kind)").eq("user_id", userId).eq("status", "proposto"),
      // A5: os aceites desde o início da cadeia (a semana anterior incluída).
      sb.from("coach_plans").select("coach_plan_items(planned_date, kind, status)").eq("user_id", userId)
        .eq("status", "aceite").gte("period_end", chainStart),
      // A prova: a do dia do until, e só se ainda estiver agendada.
      sb.from("race_events").select("name").eq("user_id", userId).eq("date", c.until).eq("status", "agendada").limit(1).maybeSingle(),
    ]);
    for (const r of [after, created, own, pending, accepted, race]) if (r?.error) throw r.error;
    return {
      lastContinuation: msg,
      pendingTrainingPlans: ((pending.data ?? []) as { coach_plan_items?: { kind?: string }[] }[])
        .filter((p) => (p.coach_plan_items || []).some((i) => i?.kind === "corrida" || i?.kind === "ginasio")).length,
      // deno-lint-ignore no-explicit-any
      acceptedItems: ((accepted.data ?? []) as any[]).flatMap((p) => p.coach_plan_items || []),
      userMessagesAfter: after.data ?? [],
      plansCreatedAfter: (created.data ?? []).length,
      continuationPlanStatus: own.data?.status ?? null,
      raceName: race.data?.name ?? null,
    };
  } catch (e) {
    console.warn("plano a meio: dados não lidos:", errorText(e));
    await logReadFailure(sb, userId, "cadeia", e);
    return null;
  }
}

const errorText = (e: unknown): string => e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);

/** Uma leitura falhada fica também em app_logs (revisão de 93a81625): sem isto,
 *  uma falha persistente calava o plano a meio e a falha de plano sem rasto
 *  fora da consola. Nunca falha: um registo que não se grava fica na consola. */
// deno-lint-ignore no-explicit-any
async function logReadFailure(sb: any, userId: string, part: "cadeia" | "falha_de_plano", e: unknown): Promise<void> {
  try {
    const { error } = await sb.from("app_logs").insert({
      user_id: userId,
      level: "error",
      event: "plan_resume_read_failed",
      message: `Plano a meio: a leitura (${part}) falhou — nesta vez não se oferece nada.`,
      meta: { part, error: errorText(e).slice(0, 300) },
    });
    if (error) console.warn("plano a meio: o registo da falha não ficou:", error.message);
  } catch (logErr) {
    console.warn("plano a meio: o registo da falha não ficou:", errorText(logErr));
  }
}

/** O plano a meio deste atleta, agora — a mesma resposta no tick e no chat.
 *  Sem cadeia a meio, a falha de plano antes da prova (planGap.ts), pelo mesmo
 *  canal. */
// deno-lint-ignore no-explicit-any
export async function currentPlanResume(sb: any, userId: string, nowMs: number, todayISO: string, gapMinRaceDays?: number): Promise<PlanResumeCandidate | null> {
  const input = await fetchPlanResumeInput(sb, userId);
  const chain = input ? detectPlanResume(input, nowMs, todayISO) : null;
  if (chain) return chain;
  const gap = await currentPlanGap(sb, userId, todayISO, gapMinRaceDays);
  return gap ? planGapCandidate(gap, new Date(nowMs).toISOString()) : null;
}

/** Os dados da falha de plano antes da prova, ou null (uma leitura falhou: sem a certeza, nada). */
// deno-lint-ignore no-explicit-any
export async function fetchPlanGapInput(sb: any, userId: string, todayISO: string): Promise<PlanGapInput | null> {
  try {
    const recentFrom = addDays(todayISO, -PLAN_GAP_RECENT_PLAN_DAYS);
    const refusedFrom = `${addDays(todayISO, -PLAN_GAP_REFUSED_DAYS)}T00:00:00Z`;
    const [races, accepted, pending, refused, refusedMsgs] = await Promise.all([
      sb.from("race_events").select("id, name, date, status, race_priority").eq("user_id", userId).eq("status", "agendada")
        .gte("date", todayISO).order("date", { ascending: true }).limit(20),
      // Os aceites que ainda contam: a acabar há pouco, ou ainda em vigor (os da prova vão até ela).
      sb.from("coach_plans").select("race_id, period_end, coach_plan_items(planned_date, kind, status, training_type, categories)")
        .eq("user_id", userId).eq("status", "aceite").gte("period_end", recentFrom),
      sb.from("coach_plans").select("id, coach_plan_items(kind)").eq("user_id", userId).eq("status", "proposto"),
      /* O «não» recente dele. coach_plans não guarda quando foi recusado (só
         accepted_at, na aceitação), por isso dois sinais baratos: a frase de
         decisão «Recusei o plano.» que a persiana do Coach grava no chat (a hora
         da recusa), e, para uma recusa feita fora do Coach, uma proposta de
         treino recusada CRIADA nos últimos dias (a criação como aproximação). */
      sb.from("coach_plans").select("id, created_at, coach_plan_items(kind)").eq("user_id", userId).eq("status", "recusado")
        .gte("created_at", refusedFrom),
      sb.from("coach_messages").select("content, created_at").eq("user_id", userId).eq("role", "user")
        .gte("created_at", refusedFrom).ilike("content", "recusei o plano%").limit(5),
    ]);
    for (const r of [races, accepted, pending, refused, refusedMsgs]) if (r?.error) throw r.error;
    const withTraining = (rows: unknown) => ((rows ?? []) as { coach_plan_items?: { kind?: string }[] }[])
      .filter((p) => (p.coach_plan_items || []).some((i) => i?.kind === "corrida" || i?.kind === "ginasio")).length;
    return {
      races: races.data ?? [],
      // deno-lint-ignore no-explicit-any
      acceptedPlans: ((accepted.data ?? []) as any[]).map((p) => ({ race_id: p.race_id ?? null, period_end: p.period_end ?? null, items: p.coach_plan_items || [] })),
      pendingTrainingPlans: withTraining(pending.data),
      // As só de refeições não contam (como nas pendentes).
      recentlyRefusedTrainingPlans: withTraining(refused.data) + (refusedMsgs.data ?? []).length,
    };
  } catch (e) {
    console.warn("falha de plano: dados não lidos:", errorText(e));
    await logReadFailure(sb, userId, "falha_de_plano", e);
    return null;
  }
}

/** A falha de plano antes da prova deste atleta, agora (o balanço semanal também a lê). */
// deno-lint-ignore no-explicit-any
export async function currentPlanGap(sb: any, userId: string, todayISO: string, minRaceDays?: number): Promise<PlanGap | null> {
  const input = await fetchPlanGapInput(sb, userId, todayISO);
  return input ? detectPlanGap(input, todayISO, minRaceDays) : null;
}
