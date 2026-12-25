/* As mensagens que a Carol manda por iniciativa própria — CAROL.md §3 e §7.
   - Segunda (ou terça) → o balanço da semana que acabou, num dia sem mais
     nenhum momento e só se houve registos nessa semana.
   - 3 dias sem qualquer registo → "Estás bem?" no chat, em nome dela (com
     check-ins entretanto, pergunta pelos treinos — P.10).
   - O treino de ontem do plano por registar → pergunta o que aconteceu,
     sem reagendar (P.10); nunca num dia de balanço da semana.
   - Véspera da prova → o que fazer hoje e amanhã de manhã.
   - Manhã da prova → curta, duas frases, sem dados.
   - Depois da prova → o balanço, com opinião (e com o veredicto calculado
     em utils/raceOutcome.js quando a corrida da prova está registada).
   Este ficheiro só DECIDE qual (se alguma) se aplica agora e devolve a
   chave que a torna única — o texto é escrito pelo modelo no coach-chat
   (proactive_trigger), a partir do contexto real do atleta. A chave evita
   que a mesma mensagem dispare duas vezes: vai no pedido (proactive_key)
   e o servidor regista-a em coach_proactive_log, recusando-a depois em
   qualquer dispositivo. O localStorage (markProactiveSent) fica como
   atalho para não fazer o pedido; o servidor ainda recusa se ela tiver
   falado há menos de 6 horas. */

import { findRaceRun, formatDuration } from './run';
import { classifyRaceOutcome, buildRaceOutcomePayload } from './raceOutcome';
import { achievementsForRace } from './achievements';
import { findEndingBlock, findMissedWorkout, findUnlinkedRaceDayRun, knowsWhySilent, missedWorkoutInReview, silenceCandidate, weekReviewCandidate, SILENCE_DAYS, RACE_AFTER_DAYS_WITH_RUN, RACE_AFTER_DAYS_WITHOUT_RUN, RACE_EVE_EARLIEST_HOUR, UNLINKED_RUN_DETAILS_PREFIX } from '@formulas/proactiveTriggers.ts';
import { leaderboardMoment, ownSegmentFor, percentileAvailability, percentileReadyMoment } from '@formulas/vitrina.ts';
import { pickRaceOfDay } from '@formulas/mainRace.ts';
import { detectPlanResume, parseStoredContinuation, planResumeFacts } from '@formulas/planResume.ts';
import { addDaysISO } from '../lib/utils';
import { segmentPhrase } from './percentile';
import { isWalkPlanItem, runsOnly } from '@formulas/runKinds.ts';

/** Depois da prova, com a corrida registada, o balanço vale durante uma
 *  semana — depois disso já é história, não é "o balanço". Sem corrida
 *  registada, a Carol só pergunta como correu durante 3 dias. Os valores
 *  vivem em @formulas/proactiveTriggers.ts, os mesmos que o tick do servidor usa. */
export { SILENCE_DAYS, RACE_AFTER_DAYS_WITH_RUN, RACE_AFTER_DAYS_WITHOUT_RUN };
const STORAGE_PREFIX = 'ironcoach:carol-proativa:';
const DAY_MS = 86400000;

// Dia LOCAL (yyyy-mm-dd), como o todayISO() do resto da app — em UTC, entre
// as 00:00 e a 01:00 de verão "hoje" ainda era ontem e a manhã da prova
// ficava calada nessa hora.
function isoDay(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Data (yyyy-mm-dd) do registo mais recente entre corridas, refeições,
 *  ginásio e avaliações — ou null se nunca houve registo nenhum. */
export function lastRecordDate(data) {
  const dates = recordDates(data);
  if (dates.length === 0) return null;
  return dates.sort().pop();
}

function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS);
}

/** Todos os momentos que se aplicam agora, pela ordem de prioridade do
 *  servidor: manhã da prova > véspera > depois da prova > fim de bloco >
 *  silêncio — o dia da prova manda em tudo o resto. O balanço da semana só
 *  aparece num dia sem mais nenhum momento do servidor, incluindo o assunto
 *  por resolver e o conflito de provas, que esta lista não mostra
 *  (weekReviewCandidate). `now` é injetável para os testes. Usada pelo
 *  efeito passivo do Coach (P.9) para saber a que candidato uma
 *  notificação tocada corresponde, mesmo que não seja o primeiro da lista;
 *  `pickProactiveTrigger` continua a ser só o primeiro. */
export function listProactiveTriggers({ runs, meals, gymSessions, bodyAssessments, raceEvents, profile, coachPlans = [], coachPlanItems = [], dailyCheckins = [], percentileSnapshots = [], leaderboardEntries = [] }, now = new Date()) {
  const today = isoDay(now);
  const races = (raceEvents || []).filter((r) => r && typeof r.date === 'string');
  const scheduled = races.filter((r) => r.status !== 'concluida');
  const list = [];

  // Num dia com mais do que uma prova, a principal (2026-09-26): a mesma
  // régua do servidor (pickRaceOfDay), para a chave ser a da notificação.
  const morning = pickRaceOfDay(scheduled, today);
  if (morning) {
    list.push({
      trigger: 'race_morning',
      key: `race_morning:${morning.id}`,
      details: `Prova de hoje: "${morning.name}"${morning.distance_km ? `, ${morning.distance_km} km` : ''}.`,
    });
  }

  const eve = pickRaceOfDay(scheduled, addDaysISO(today, 1));
  if (eve) {
    list.push({
      trigger: 'race_eve',
      key: `race_eve:${eve.id}`,
      details: `Prova amanhã: "${eve.name}"${eve.distance_km ? `, ${eve.distance_km} km` : ''}${eve.location ? `, em ${eve.location}` : ''}.`,
    });
  }

  const afterCandidate = pickRaceAfter({ races, runs, profile, today });
  if (afterCandidate) list.push(afterCandidate);

  const trainingPlanIds = trainingPlanIdsOf(coachPlanItems);
  const plansComTreino = (coachPlans || []).map((p) => ({ ...p, hasTraining: trainingPlanIds.has(p.id) }));
  const block = endingBlock({ coachPlans, coachPlanItems }, today);
  if (block) list.push(block.candidate);

  const last = lastRecordDate({ runs, meals, gymSessions, bodyAssessments });
  const intervention = { status: profile?.coach_intervention_status ?? null, reason: profile?.coach_intervention_reason ?? null };
  /* O silêncio, pela régua do servidor (silenceCandidate): plano no período,
     dor no check-in ou assunto já aberto decidem se e como se pergunta — a
     mesma que o tick usa, para o chat e a notificação nunca discordarem
     (revisão de 2026-09-26). */
  const s = silenceCandidate({
    runs, lastRecordDate: last, intervention,
    lastCheckinPain: latestCheckinPain(dailyCheckins),
    lastCheckinDate: latestDate(dailyCheckins),
    lastTrainingDate: latestDate([...(runs || []), ...(gymSessions || [])]),
    plans: plansComTreino,
    planItems: coachPlanItems,
  }, today);
  if (s) {
    const trainingGap = s.trainingSilenceDays == null ? 'não há treinos registados' : `o último treino foi há ${s.trainingSilenceDays} dias`;
    const plano = s.plannedTrainingsSince != null ? ` O plano tinha ${s.plannedTrainingsSince} treino(s) previstos desde ${s.sinceWeekday || 'então'}.` : '';
    list.push({
      trigger: 'silence',
      key: s.key,
      details: (s.lastCheckinDate
        ? `Último registo: ${last} (há ${s.silenceDays} dias). Fez check-in depois disso (último: ${s.lastCheckinDate}): está por cá, faltam os treinos — ${trainingGap}.`
        : `Último registo: ${last} (há ${s.silenceDays} dias).`) + plano,
    });
  }

  /* O balanço da semana (2026-09-24): à segunda e à terça, a semana de
     segunda a domingo que acabou — com algum registo dentro dela, e só num
     dia sem mais nenhum momento. A decisão é a do servidor, tal e qual
     (weekReviewCandidate): com as provas, os planos e o assunto por
     resolver do perfil, que esta lista não mostra (vivem no Início) mas que
     também ficam com o dia. Assim a notificação e o chat nunca discordam. As
     contagens vão no Contexto, para ela não as adivinhar. */
  const week = weekReviewCandidate({
    raceEvents: races,
    runs,
    lastRecordDate: last,
    intervention,
    lastCheckinPain: latestCheckinPain(dailyCheckins),
    lastCheckinDate: latestDate(dailyCheckins),
    lastTrainingDate: latestDate([...(runs || []), ...(gymSessions || [])]),
    plans: plansComTreino,
    planItems: coachPlanItems,
    weekRecordDates: recordDates({ runs, meals, gymSessions, bodyAssessments }),
  }, today);
  if (week) {
    list.push({
      trigger: 'week_review',
      key: `week_review:${week.weekStart}`,
      details: describeWeek({ runs, meals, gymSessions, dailyCheckins }, week.weekStart, week.weekEnd),
    });
  }
  /* O treino de ontem por registar (P.10): a régua do servidor
     (findMissedWorkout), para a chave ser a da notificação. Vem por último.
     À segunda, o treino de domingo é da semana revista — assunto do balanço,
     e não entra; à terça, o de segunda já é da semana nova e entra a seguir
     ao balanço (missedWorkoutInReview, a mesma do servidor). Uma dor acima
     do alarme, ou um assunto já aberto, explicam-no — ela já sabe porquê, e
     não pergunta "aconteceu alguma coisa?" ao que já lhe disseram (a mesma
     guarda do silêncio, revisão de 2026-09-26). */
  const jaSabePorque = knowsWhySilent({
    intervention, lastCheckinPain: latestCheckinPain(dailyCheckins), lastCheckinDate: latestDate(dailyCheckins),
  }, today);
  // Antes das 6h, "ontem" ainda é o dia que o atleta está a viver — a mesma
  // hora da notificação (isWithinProactiveWindow; segunda revisão
  // pré-deploy de 2026-09-26).
  const cedoDemais = now.getHours() < RACE_EVE_EARLIEST_HOUR;
  const missed = jaSabePorque || cedoDemais ? null : findMissedWorkout({
    plans: coachPlans,
    planItems: coachPlanItems,
    trainingDates: [...(runs || []), ...(gymSessions || [])].map((r) => r?.date ?? null),
    raceEvents: races,
  }, today);
  if (missed && !missedWorkoutInReview(missed.date, week)) {
    list.push({
      trigger: 'missed_workout',
      key: `missed_workout:${missed.date}`,
      details: `Treino de ontem (${missed.date}) por registar: ${missed.items.map(missedItemLabel).join(' + ')}.`,
    });
  }
  /* A Vitrina (2026-09-25), no fim e pela régua do servidor (@formulas/
     vitrina.ts) — a mesma chave da notificação. As tabelas antes do
     percentil. Sem consentimento, nenhum dos dois. */
  const vitrina = vitrinaCandidates({ profile, raceEvents: races, percentileSnapshots, leaderboardEntries }, today);
  list.push(...vitrina);
  return list;
}

/** Os momentos da Vitrina, com o Contexto que o chat precisa (o momento e
 *  o segmento por extenso; os números vêm do bloco VITRINA do servidor). */
function vitrinaCandidates({ profile, raceEvents, percentileSnapshots, leaderboardEntries }, today) {
  const statsPool = !!profile?.stats_pool_consent_at;
  if (!statsPool || !(percentileSnapshots || []).length) return [];
  const own = ownSegmentFor(profile, raceEvents, today);
  const out = [];
  const board = leaderboardMoment(leaderboardEntries, percentileSnapshots, own, !!profile?.leaderboard_consent_at);
  if (board) {
    out.push({
      trigger: 'leaderboard',
      key: board.key,
      details: board.stage === 'entrou'
        ? `Momento: ENTROU nas tabelas do escalão dele (${segmentPhrase(own || {})}), na quinzena que começa a ${board.windowStart}, em ${board.rank}.º lugar.`
        : `Momento: SAIU das tabelas do escalão dele (${segmentPhrase(own || {})}) na quinzena que começa a ${board.windowStart} — estava na anterior.`,
    });
  }
  const ready = percentileReadyMoment(percentileSnapshots, own, statsPool);
  if (ready) {
    const near = percentileAvailability(percentileSnapshots, own)?.near || [];
    out.push({
      trigger: 'percentile_ready',
      key: ready.key,
      details: ready.stage === 'meu'
        ? `Momento "meu": ${segmentPhrase(own)} já tem números publicados (quinzena que começa a ${ready.windowStart}).`
        : `Momento "perto": ${segmentPhrase(own)} ainda não tem atletas suficientes, mas já há números de ${near.map((n) => segmentPhrase(n.segment)).join(', ')}.`,
    });
  }
  return out;
}

const ITEM_KIND_LABEL = { corrida: 'corrida', ginasio: 'ginásio' };

/** "corrida (longo, 16 km)" — o que o plano pedia, para o Contexto do chat. */
function missedItemLabel(item) {
  const km0 = Number(item?.target_distance_km);
  // A caminhada do plano diz-se caminhada (2026-10-05, runKinds.ts).
  if (isWalkPlanItem(item)) return `caminhada${Number.isFinite(km0) && km0 > 0 ? ` (${String(km0).replace('.', ',')} km)` : ''}`;
  const km = Number(item?.target_distance_km);
  const parts = [item?.training_type, Number.isFinite(km) && km > 0 ? `${String(km).replace('.', ',')} km` : null].filter(Boolean);
  return `${ITEM_KIND_LABEL[item?.kind] || item?.kind}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}

/** A data mais recente (yyyy-mm-dd) de uma lista de registos, ou null. */
function latestDate(list) {
  const dates = (list || []).map((r) => (typeof r?.date === 'string' ? r.date.slice(0, 10) : null)).filter(Boolean);
  return dates.length ? dates.sort().pop() : null;
}

/** A dor do check-in mais recente, ou null sem nenhum — a mesma guarda do
 *  servidor (lastCheckinPain), para o silêncio e o treino de ontem por
 *  registar não perguntarem o que a dor já respondeu. */
function latestCheckinPain(dailyCheckins) {
  const sorted = (dailyCheckins || []).filter((c) => typeof c?.date === 'string').sort((a, b) => a.date.localeCompare(b.date));
  return sorted.length ? sorted[sorted.length - 1]?.pain ?? null : null;
}

function trainingPlanIdsOf(coachPlanItems) {
  return new Set((coachPlanItems || [])
    .filter((i) => i?.kind === 'corrida' || i?.kind === 'ginasio')
    .map((i) => i.plan_id));
}

/* O bloco de treino (sem prova) a acabar, sem outro a seguir (P.5). A régua
   é a do servidor (@formulas/proactiveTriggers.ts), para a chave ser a mesma
   da notificação. Um plano só de refeições não é um bloco. Devolve o
   candidato e o "quando" dito por extenso, que o aviso do Início também usa
   (ação P.11); null sem bloco a acabar. */
export function endingBlock({ coachPlans = [], coachPlanItems = [] }, today) {
  const trainingPlanIds = trainingPlanIdsOf(coachPlanItems);
  const block = findEndingBlock((coachPlans || []).map((p) => ({ ...p, hasTraining: trainingPlanIds.has(p.id) })), today);
  if (!block) return null;
  const end = String(block.period_end).slice(0, 10);
  const gap = daysBetween(today, end);
  const when = gap <= 0 ? 'hoje' : gap === 1 ? 'amanhã' : `daqui a ${gap} dias`;
  return {
    when,
    candidate: {
      trigger: 'block_end',
      key: `block_end:${block.id}`,
      details: `O bloco de treino acaba ${when} (${end}) e não há outro a seguir.`,
    },
  };
}

/** O aviso "O bloco está a acabar" do Início (ação P.11): o mesmo candidato
 *  do chat e da notificação, enquanto a conversa não tiver acontecido neste
 *  dispositivo nem o aviso tiver sido dispensado em nenhum. null quando não
 *  há. `now` é injetável para os testes. */
export function pendingBlockEndAlert({ coachPlans, coachPlanItems, profile, impressionDismissed = null }, now = new Date()) {
  const block = endingBlock({ coachPlans, coachPlanItems }, isoDay(now));
  if (!block) return null;
  const { candidate } = block;
  if (wasProactiveSent(profile?.id, candidate) || wasProactiveDismissed(profile?.id, candidate)) return null;
  if (impressionDismissed?.has(`alert:${candidate.key}`)) return null;
  return block;
}

/* O dia de Lisboa de um instante — a régua do servidor (detectPlanResume). */
const lisbonDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(d);
// O instante de uma mensagem: created_at, ou (as de agora, ainda sem ele) o id, que é Date.now().
const messageTime = (m) => {
  const t = Date.parse(m?.created_at);
  if (Number.isFinite(t)) return t;
  const n = Number(m?.id);
  return Number.isFinite(n) && n > 1e12 ? n : NaN;
};

/**
 * "Falta o resto do teu plano" (plan_resume): um plano longo propõe-se em partes
 * de 7 dias e a Carol guarda a seguinte em coach_messages.plan_continuation. Se
 * a cadeia ficou a meio — a parte 1 aceite como plano normal, a 2 nunca pedida —,
 * ela retoma-a. A régua é a do servidor (@formulas/planResume.ts, detectPlanResume),
 * para a chave ser a da notificação (plan_resume:<id da mensagem>): uma por parte.
 * Dura enquanto a regra valer e a conversa não tiver acontecido neste dispositivo
 * nem o aviso tiver sido dispensado. `coachMessages` são as da base (têm o
 * plan_continuation e o created_at). `now` é injetável para os testes.
 *
 * @returns {null | { candidate: {trigger, key, details}, applied: boolean,
 *   acceptedFrom: string|null (a semana anterior), acceptedTo: string|null, nextFrom: string,
 *   nextTo: string, until: string, part: number, of: number, raceName: string|null }}
 */
export function pendingPlanResumeAlert({ coachPlans = [], coachPlanItems = [], coachMessages = [], raceEvents = [], profile, impressionDismissed = null }, now = new Date()) {
  const messages = coachMessages || [];
  let lastIdx = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role !== 'user' && messages[i]?.plan_continuation && messages[i]?.id) { lastIdx = i; break; }
  }
  if (lastIdx < 0) return null;
  const last = messages[lastIdx];
  const lastAt = messageTime(last);
  const trainingIds = trainingPlanIdsOf(coachPlanItems);
  const pendingTrainingPlans = (coachPlans || []).filter((p) => p?.status === 'proposto' && trainingIds.has(p.id)).length;
  const acceptedIds = new Set((coachPlans || []).filter((p) => p?.status === 'aceite').map((p) => p.id));
  // Os itens dos planos aceites: a regra filtra ela própria (só corrida/ginásio, sem cancelados).
  const acceptedItems = (coachPlanItems || [])
    .filter((i) => acceptedIds.has(i?.plan_id) && typeof i.planned_date === 'string')
    .map((i) => ({ planned_date: i.planned_date.slice(0, 10), kind: i.kind, status: i.status }));
  // Planos criados DEPOIS da mensagem (qualquer estado) e o estado do plano que a
  // própria mensagem propôs (criado no mesmo turno, até 5 min antes): a cadeia
  // recusada, ou um plano novo, calam a retoma.
  const createdAt = (p) => Date.parse(p?.created_at);
  const plansCreatedAfter = (coachPlans || []).filter((p) => createdAt(p) > lastAt).length;
  const own = (coachPlans || [])
    .filter((p) => createdAt(p) <= lastAt && createdAt(p) >= lastAt - 5 * 60 * 1000)
    .sort((a, b) => createdAt(b) - createdAt(a))[0];
  const userMessagesAfter = messages
    .filter((m) => m?.role === 'user' && messageTime(m) > lastAt)
    .map((m) => ({ content: m.content ?? null, created_at: new Date(messageTime(m)).toISOString() }));
  // A prova do plano: a do dia do until, já com o teto das duas semanas (como no servidor).
  const untilDay = parseStoredContinuation(last.plan_continuation)?.until ?? null;
  // Só conta a prova ainda agendada.
  const race = (raceEvents || []).find((r) => untilDay && typeof r?.date === 'string' && r.date.slice(0, 10) === untilDay && (r.status ?? 'agendada') === 'agendada');
  const found = detectPlanResume({
    lastContinuation: { id: last.id, created_at: last.created_at, plan_continuation: last.plan_continuation },
    pendingTrainingPlans,
    acceptedItems,
    plansCreatedAfter,
    continuationPlanStatus: own?.status ?? null,
    userMessagesAfter,
    raceName: race?.name ?? null,
  }, now.getTime(), lisbonDay(now));
  if (!found) return null;
  const { resume } = found;
  const candidate = { trigger: 'plan_resume', key: found.key, details: planResumeFacts(resume) };
  if (wasProactiveSent(profile?.id, candidate) || wasProactiveDismissed(profile?.id, candidate)) return null;
  if (impressionDismissed?.has(`alert:${candidate.key}`)) return null;
  return {
    candidate,
    applied: resume.applied,
    // A semana anterior à que falta (prevFrom/prevTo do servidor): é a «aceite»
    // de que a Carol fala, e applied diz se está no calendário.
    acceptedFrom: resume.prevFrom ?? null,
    acceptedTo: resume.prevTo ?? null,
    nextFrom: resume.from,
    nextTo: resume.to,
    until: resume.until,
    part: resume.part,
    of: resume.of,
    raceName: resume.raceName,
  };
}

/** As datas de todos os registos (corridas, refeições, ginásio, avaliações). */
function recordDates({ runs, meals, gymSessions, bodyAssessments }) {
  const dates = [];
  for (const list of [runs, meals, gymSessions, bodyAssessments]) {
    for (const r of list || []) {
      const d = r?.date || r?.assessed_at;
      if (typeof d === 'string' && d.length >= 10) dates.push(d.slice(0, 10));
    }
  }
  return dates;
}

const inRange = (d, from, to) => typeof d === 'string' && d.slice(0, 10) >= from && d.slice(0, 10) <= to;
// Vírgula decimal em todos os números do Contexto: o modelo copia o formato.
const fmtNum = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');

function weekCounts({ runs, meals, gymSessions, dailyCheckins }, from, to) {
  // Só corridas nos km da semana (as caminhadas não são carga, runKinds.ts).
  const weekRuns = runsOnly(runs).filter((r) => inRange(r?.date, from, to));
  const km = weekRuns.reduce((sum, r) => sum + (Number(r?.distance_km) || 0), 0);
  const gym = (gymSessions || []).filter((g) => inRange(g?.date, from, to)).length;
  const mealDays = new Set((meals || []).filter((m) => inRange(m?.date, from, to)).map((m) => m.date.slice(0, 10))).size;
  const checkins = (dailyCheckins || []).filter((c) => inRange(c?.date, from, to));
  return { runs: weekRuns.length, km, gym, mealDays, checkins };
}

function avg(list, field) {
  const vals = list.map((c) => Number(c?.[field])).filter((v) => Number.isFinite(v) && v > 0);
  return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
}

/** O resumo da semana em números, para o Contexto do balanço. Só factos
 *  contados dos registos: o que o plano previa vem do bloco O QUE
 *  PRESCREVESTE do servidor. */
export function describeWeek(data, weekStart, weekEnd) {
  const w = weekCounts(data, weekStart, weekEnd);
  const prevStart = addDaysISO(weekStart, -7);
  const p = weekCounts(data, prevStart, addDaysISO(weekStart, -1));
  const parts = [
    `Semana de ${weekStart} a ${weekEnd}: ${w.runs} corrida${w.runs === 1 ? '' : 's'} (${fmtNum(w.km)} km)`,
    `${w.gym} sess${w.gym === 1 ? 'ão' : 'ões'} de ginásio`,
    `refeições registadas em ${w.mealDays} de 7 dias`,
    `${w.checkins.length} check-in${w.checkins.length === 1 ? '' : 's'}`,
  ];
  const sleep = avg(w.checkins, 'sleep');
  const energy = avg(w.checkins, 'energy');
  const checkinLine = sleep != null || energy != null
    ? ` Check-ins: sono médio ${sleep != null ? fmtNum(sleep) : '—'}/5, energia média ${energy != null ? fmtNum(energy) : '—'}/5.`
    : '';
  /* Sem treinos na semana anterior não há termo de comparação: "0 corridas
     (0 km)" dava "subindo dos 0 km da semana anterior" no balanço de 28/09. */
  const prevLine = p.runs
    ? `Semana anterior: ${p.runs} corrida${p.runs === 1 ? '' : 's'} (${fmtNum(p.km)} km), ${p.gym} de ginásio.`
    : p.gym
      // Só ginásio: o volume de corrida continua sem termo de comparação.
      ? `Semana anterior: sem corridas, ${p.gym} sess${p.gym === 1 ? 'ão' : 'ões'} de ginásio — o volume de corrida não serve de comparação.`
      : 'Semana anterior: sem treinos registados — não serve de comparação.';
  return `${parts.join(', ')}.${checkinLine} ${prevLine}`;
}

/** Escolhe a mensagem proativa para este momento, ou null — o primeiro de
 *  listProactiveTriggers. */
export function pickProactiveTrigger(data, now = new Date()) {
  return listProactiveTriggers(data, now)[0] ?? null;
}

/* O balanço depois da prova (specs/gamificacao-provas.md, "A Carol no
   balanço"). Duas situações, com chaves diferentes para a segunda não ficar
   calada por causa da primeira:
   - COM a corrida registada e ligada à prova (findRaceRun): do próprio dia da
     prova até 7 dias depois. A chave leva o id da corrida — se a Carol já
     tinha perguntado "como correu?" antes do registo, o balanço a sério
     ainda dispara. Leva o veredicto calculado (raceOutcome) para o servidor
     escrever o balanço com os números certos: superado / perto / aquém, e
     acima ou dentro do que o treino perspetivava.
   - SEM corrida registada: de 1 a 3 dias depois, como antes — ela pergunta
     como correu e pede o registo.
   A prova mais recente ganha. */
/** O candidato do balanço COM corrida registada — o mesmo objeto quer venha
 *  do chat (pickProactiveTrigger) quer do hub (utils/raceBalance.js), para a
 *  chave, os números e as conquistas serem sempre os mesmos. null sem
 *  corrida ligada. `today` só entra no texto ("hoje", "há 2 dias"). */
export function buildRaceAfterCandidate({ race, run: givenRun, runs = [], raceEvents = [], profile = {}, today = isoDay(new Date()) }) {
  if (!race?.id || !race?.date) return null;
  const run = givenRun || findRaceRun(runs, race);
  if (!run) return null;
  const gap = daysBetween(race.date.slice(0, 10), today);
  const dayLabel = gap <= 0 ? 'hoje' : `há ${gap} dia${gap === 1 ? '' : 's'}`;
  const outcome = classifyRaceOutcome({ race, run, runs, profile, races: raceEvents });
  const time = outcome.officialSeconds ? formatDuration(outcome.officialSeconds) : null;
  return {
    trigger: 'race_after',
    key: `race_after:${race.id}:${run.id || 'corrida'}`,
    details: `Prova "${race.name}" foi ${dayLabel} (${race.date.slice(0, 10)}). Corrida registada${time ? `: ${time}` : ''}.`,
    raceOutcome: {
      ...buildRaceOutcomePayload(outcome, race, run),
      // As conquistas que esta prova acabou de dar, pela chave — a Carol
      // cita-as no balanço (specs/gamificacao-provas.md §4).
      // `today` TEM de ir: evaluateRace usa-o para decidir o que é "novo"
      // (a prova ter menos de 7 dias) e, sem ele, essa decisão caía no
      // relógio real enquanto todo o resto desta função corre no `today`
      // injetado. As duas leituras discordavam na hora a seguir à
      // meia-noite local e em qualquer chamada com data simulada — a
      // Carol dava o balanço sem citar a conquista que a prova acabou de
      // dar (apanhado 2026-09-18 por um teste que fixa o relógio). Desde a
      // fusão dos motores (utils/premios.js) o relógio é OBRIGATÓRIO e já
      // não é um Date: é o dia ISO, o mesmo que corre aqui.
      achievements_new: achievementsForRace({ raceEvents, runs, profile, today }, race.id).filter((a) => a.isNew).map((a) => a.key),
    },
    raceId: race.id,
    // A corrida deste balanço: guarda-se com a cópia local, que só vale
    // enquanto for esta a corrida da prova (readRaceBalanceCache).
    runId: run.id || null,
  };
}

function pickRaceAfter({ races, runs, profile, today }) {
  const past = races
    .map((r) => ({ race: r, gap: daysBetween(r.date.slice(0, 10), today) }))
    .filter(({ gap }) => gap >= 0 && gap <= RACE_AFTER_DAYS_WITH_RUN)
    .sort((a, b) => a.gap - b.gap);
  for (const { race, gap } of past) {
    const run = findRaceRun(runs, race);
    const dayLabel = gap === 0 ? 'hoje' : `há ${gap} dia${gap === 1 ? '' : 's'}`;
    if (run) {
      return buildRaceAfterCandidate({ race, run, runs, raceEvents: races, profile, today });
    }
    /* Uma corrida nesse dia, sem ligação à prova (a régua e a chave do
       servidor, listServerProactive): pergunta-se se foi ela, em vez de
       pedir o registo de uma corrida que já existe (revisão pré-deploy de
       2026-09-26). */
    const porLigar = findUnlinkedRaceDayRun(runs, race, today);
    if (porLigar) {
      const km = Number(porLigar.distance_km) > 0 ? `${String(Math.round(Number(porLigar.distance_km) * 10) / 10).replace('.', ',')} km` : null;
      const tempo = Number(porLigar.duration_seconds) > 0 ? formatDuration(porLigar.duration_seconds) : null;
      const corrida = [km, tempo].filter(Boolean).join(', ');
      return {
        trigger: 'race_after',
        key: `race_after:${race.id}:por-ligar`,
        details: `${UNLINKED_RUN_DETAILS_PREFIX} a prova "${race.name}" foi ${dayLabel} (${race.date.slice(0, 10)}), e há uma corrida registada nesse dia${corrida ? ` (${corrida})` : ''} que não está ligada a ela.`,
        raceOutcome: null,
        raceId: race.id,
      };
    }
    if (gap >= 1 && gap <= RACE_AFTER_DAYS_WITHOUT_RUN) {
      return {
        trigger: 'race_after',
        key: `race_after:${race.id}:sem-registo`,
        details: `Prova "${race.name}" foi ${dayLabel} (${race.date.slice(0, 10)}).${race.status === 'concluida' ? ' Está marcada como concluída mas' : ''} Ainda não tem a corrida registada.`,
        raceOutcome: null,
        raceId: race.id,
      };
    }
  }
  return null;
}

/** O candidato do balanço pendente — mesma regra do Início ("o balanço da
 *  prova") mas devolvendo o candidato completo (details/raceOutcome/key),
 *  não só a prova. É o que o botão "Falar com a Carol" do Início precisa
 *  para pedir o balanço a sério (com `proactive_force`) em vez de só mudar
 *  de separador e esperar que o efeito passivo do Coach o apanhe — esse
 *  efeito não força, e se a Carol tiver falado por qualquer outro motivo há
 *  menos de 6h (PROACTIVE_QUIET_HOURS no coach-chat) o pedido é recusado em
 *  silêncio e o botão não faz nada visível (bug reportado 2026-09-14). */
export function pendingRaceBalanceCandidate({ runs, meals, gymSessions, bodyAssessments, raceEvents, profile, impressionDismissed = null }, now = new Date()) {
  const candidate = pickProactiveTrigger({ runs, meals, gymSessions, bodyAssessments, raceEvents, profile }, now);
  if (!candidate || candidate.trigger !== 'race_after' || !candidate.raceOutcome) return null;
  if (wasProactiveSent(profile?.id, candidate)) return null;
  if (wasProactiveDismissed(profile?.id, candidate)) return null;
  // Dispensado noutro dispositivo (ação 5.1): a impressão 'alert' com a
  // chave do candidato, que o Início grava ao dispensar e o store lê
  // (impressionDismissed, chaves `kind:key`). dismissProactiveAlert continua
  // a escrever só a marca local.
  if (impressionDismissed?.has(`alert:${candidate.key}`)) return null;
  // A marca acima é só deste dispositivo e só se grava quando a resposta
  // chega ao ecrã que a pediu. O balanço já feito é a prova de que a
  // conversa aconteceu — venha do hub ou do chat, deste dispositivo ou de
  // outro (bug relatado 2026-09-15: o aviso ficava depois de falar com ela
  // pelos dois sítios).
  const race = (raceEvents || []).find((r) => r?.id === candidate.raceId);
  if (hasRaceBalance(race, candidate.runId)) return null;
  return candidate;
}

/** Prefixo da cópia local do balanço da prova (utils/raceBalance.js). Vive
 *  aqui para os dois ficheiros lerem a mesma chave sem se importarem um ao
 *  outro em círculo. */
export const RACE_BALANCE_CACHE_PREFIX = 'ironcoach:balanco:';

/** A cópia local do balanço desta prova, ou null se já não for dela.
 *
 *  Apagar a corrida da prova põe-na de volta a agendada e tira o balanço da
 *  coluna (trigger de 2026-09-28); a cópia local só se apaga no dispositivo
 *  onde se apagou. Nos outros ficava, e o hub mostrava o balanço velho — e,
 *  registada a prova outra vez, não se pedia um novo. Por isso a cópia leva
 *  a corrida a que se refere (runId) e só conta:
 *    · numa prova concluída (a que voltou a agendada não tem balanço), e
 *    · com a mesma corrida (registada outra vez, é outro balanço).
 *  As cópias antigas, sem runId, valem enquanto a prova estiver concluída —
 *  por isso uma cópia de antes de 2026-09-29 ainda pode mostrar o balanço
 *  velho num segundo dispositivo, até ser substituída. */
export function readRaceBalanceCache(race, runId = null) {
  if (!race?.id) return null;
  let parsed = null;
  try {
    const raw = window.localStorage.getItem(`${RACE_BALANCE_CACHE_PREFIX}${race.id}`);
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.text !== 'string' || !parsed.text.trim()) return null;
  // Com as duas corridas à vista, decide a corrida — mesmo numa prova ainda
  // agendada com a corrida ligada (as memórias falharam a meio do registo:
  // o balanço dessa corrida continua a ser dela; revisão de cf15c71).
  if (parsed.runId && runId) return parsed.runId === runId ? parsed : null;
  // Sem corrida para comparar (cópia antiga, ou a prova já sem corrida —
  // apagada noutro dispositivo): só numa prova concluída.
  if (race.status && race.status !== 'concluida') return null;
  return parsed;
}

/** Grava a cópia local do balanço desta prova, com a corrida a que se
 *  refere, e devolve a entrada. Um só sítio para os dois que a escrevem: o
 *  hub (requestRaceBalance) e o aviso do Início (Coach, coachIntent
 *  race_balance). */
export function writeRaceBalanceCache(raceId, { text, suggestions = [], runId = null, fingerprint = null }) {
  // `fingerprint`: com que tempo, distância, objetivo e tipo o balanço foi feito
  // (@formulas/raceBalanceFingerprint.ts). Se a prova mudar, a cópia
  // deixa de valer e o hub pede o balanço outra vez (regra do Rui, 2026-11-15).
  const entry = { text, suggestions, at: new Date().toISOString(), runId: runId || null, fingerprint: fingerprint || null };
  if (raceId) {
    try {
      window.localStorage.setItem(`${RACE_BALANCE_CACHE_PREFIX}${raceId}`, JSON.stringify(entry));
    } catch { /* sem storage — o servidor tem a cópia na coluna */ }
  }
  return entry;
}

/** True se esta prova já tem o balanço da Carol: a coluna no servidor
 *  (race_events.coach_balance, qualquer dispositivo) ou a cópia local, se
 *  ainda for desta corrida (readRaceBalanceCache). */
export function hasRaceBalance(race, runId = null) {
  if (!race?.id) return false;
  if (race.coach_balance) return true;
  return !!readRaceBalanceCache(race, runId);
}

/** A prova cujo balanço a Carol ainda não fez — para o Início chamar por ele
 *  ("o balanço da prova") enquanto o chat não for aberto. null se não há
 *  balanço pendente, se já foi dito, ou se outro momento (véspera/manhã de
 *  outra prova) tem prioridade. */
export function pendingRaceBalance(data, now = new Date()) {
  const candidate = pendingRaceBalanceCandidate(data, now);
  if (!candidate) return null;
  return (data.raceEvents || []).find((r) => r?.id === candidate.raceId) || null;
}

function storageKey(userId) {
  return `${STORAGE_PREFIX}${userId || 'anon'}`;
}

function readSent(userId) {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** True se esta chave (trigger + evento) já disparou neste dispositivo. */
export function wasProactiveSent(userId, candidate) {
  if (!candidate) return false;
  return readSent(userId)[candidate.trigger] === candidate.key;
}

export function markProactiveSent(userId, candidate) {
  if (!candidate) return;
  try {
    const sent = readSent(userId);
    sent[candidate.trigger] = candidate.key;
    window.localStorage.setItem(storageKey(userId), JSON.stringify(sent));
  } catch {
    // sem storage (modo privado, quota) — o servidor ainda trava repetições
    // a menos de 6 horas; o pior caso é ela perguntar duas vezes noutro dia.
  }
}

/* "Dispensar aviso" do balanço (Início) é uma chave PRÓPRIA, separada de
   markProactiveSent — achado 2026-09-15: usar a mesma marca fazia
   `balanceAlreadyGivenInChat` (raceBalance.js, lida pelo hub) e o efeito
   passivo do Coach pensarem que a conversa tinha mesmo acontecido, e
   deixarem de a oferecer. Dispensar o LEMBRETE não é dizer "já falámos" —
   só cala o botão flutuante; o hub e o chat continuam a poder pedir o
   balanço sozinhos da próxima vez. */
const DISMISS_STORAGE_PREFIX = 'ironcoach:carol-dispensada:';

function dismissStorageKey(userId) {
  return `${DISMISS_STORAGE_PREFIX}${userId || 'anon'}`;
}

function wasProactiveDismissed(userId, candidate) {
  if (!candidate) return false;
  try {
    const raw = window.localStorage.getItem(dismissStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    return !!parsed && typeof parsed === 'object' && parsed[candidate.trigger] === candidate.key;
  } catch {
    return false;
  }
}

/** Dispensa só o AVISO deste candidato (o botão flutuante do Início) — não
 *  marca a conversa como tida para o resto da app. Ver a nota acima. */
export function dismissProactiveAlert(userId, candidate) {
  if (!candidate) return;
  try {
    const raw = window.localStorage.getItem(dismissStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    const dismissed = parsed && typeof parsed === 'object' ? parsed : {};
    dismissed[candidate.trigger] = candidate.key;
    window.localStorage.setItem(dismissStorageKey(userId), JSON.stringify(dismissed));
  } catch {
    // sem storage — o pior caso é o aviso voltar a aparecer.
  }
}
