// IronHealth · coach-daily-summary Edge Function
//
// Resumo diário do Coach para o card rotativo do Início. Ver
// specs/plano-de-treino.md §11 e specs/coach-investigacao.md, Bloco 7
// (forma de entrega 3): recapitulação recente, avisos do dia, sugestão de
// refeição, preparação para o dia seguinte.
//
// GERAÇÃO: 1x por dia, cacheada em coach_daily_summary. Um pedido normal
// (force=false) devolve a linha de hoje se já existir, sem chamar o Gemini —
// mantém o custo proporcional a utilizadores ativos por dia, não a aberturas
// da app. force=true (botão "Atualizar" no card) ignora a cache e regenera.
//
// A chave Gemini vive apenas aqui (secret GEMINI_API_KEY), nunca no cliente.

import { INTERVENTION_ORIGIN } from "../_shared/formulas/interventionOutcomes.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { normalizeGender, categorizeDistance as sharedCategorizeDistance, MIN_PREP_WEEKS as SHARED_MIN_PREP_WEEKS } from "../_shared/formulas/vocabulary.ts";
import { computeRaceEve, describeRaceEveShort, type RaceEve } from "../_shared/formulas/raceEve.ts";
import { computeAcwr as sharedComputeAcwr } from "../_shared/formulas/acwr.ts";
import { runLoadReading, runLoadInterventionToOpen, runLoadInterventionReason, type LoadPlanItem } from "../_shared/formulas/runLoadAlert.ts";
import { governingRace, loadProfileRedFlag, loadVolumeState, raceLoadProfile } from "../_shared/formulas/loadProfile.ts";
import { fetchLoadProfileRaces, loadProfileContextLine, loadProfileRevertReason } from "../_shared/loadProfileContext.ts";
import { computeWeightTrend, WEIGHT_TREND_WINDOW_DAYS } from "../_shared/formulas/weightTrend.ts";
import { getTaperDays as sharedGetTaperDays, type SeriesIntent } from "../_shared/formulas/taper.ts";
import { assessWeightLossRate as sharedAssessWeightLossRate } from "../_shared/formulas/weightLossRate.ts";
import { computeBMR as sharedComputeBMR, computeTDEE as sharedComputeTDEE } from "../_shared/formulas/tdee.ts";
import { ageFromBirthDate } from "../_shared/formulas/age.ts";
import { missingProfileBasics } from "../_shared/profileGaps.ts";
import { resolveMaxHR, resolveHrZones, type ObservedHrReading } from "../_shared/formulas/heartRateZones.ts";
import { CAROL_TONE_RULES_SHORT, carolLanguageRule } from "../_shared/carolTone.ts";
import { PAIN_ALARM_THRESHOLD } from "../_shared/formulas/checkinAlarms.ts";
import { fetchAdherenceBlock, fetchImpressionsBlock, fetchSharedMemoryBlock, memoryPromptSection } from "../_shared/carolMemory.ts";
import { fetchRaceWeatherContext } from "../_shared/raceWeatherFetch.ts";
import { selectRaces } from "../_shared/formulas/mainRace.ts";
import { recentExecutionLines } from "../_shared/formulas/planExecution.ts";
import { fetchTrainingWeatherBlock } from "../_shared/trainingWeatherFetch.ts";
import { fetchSeriesBlock, seriesPromptSection, seriesRacePhaseText } from "../_shared/seriesBlock.ts";
import { getFeatureFlags, memoryFlagOpts } from "../_shared/featureFlags.ts";
import { type GeminiUsage, usageFromGemini } from "../_shared/geminiUsage.ts";
import { withUsageRecording } from "../_shared/usageRecorder.ts";
import { attemptTimeoutMs, geminiHeaders, geminiUrl, geminiWithFallback, thinkingConfig } from "../_shared/geminiModel.ts";
import { isWalkPlanItem, runMatchesPlanItem, runsOnly, walkIntensity, walksOnly } from "../_shared/formulas/runKinds.ts";
import { dayCompleteness, mealLoggingProfile, mealProfileStartISO } from "../_shared/formulas/dayCompleteness.ts";
import { calorieGoalResolver, GOAL_HISTORY_SELECT } from "../_shared/formulas/goalHistory.ts";
import { checkGeminiQuota, geminiQuotaBody, geminiQuotaNotice } from "../_shared/geminiQuota.ts";
import { accountDeletionPendingBody, isAccountDeletionPending } from "../_shared/accountDeletion.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const GEMINI_TIMEOUT_MS = 40000;
/* O prazo do pedido, desde que chega (revisão de fa525453): a app espera 45 s
   (invokeEdgeFunctionWithTimeout por omissão), menos 3 s de folga; dentro dele cabem a tentativa
   no modelo principal e, se ele estiver ocupado ou não responder, uma no
   Flash de recurso (geminiWithFallback). */
const SUMMARY_BUDGET_MS = 42000;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Espelha DIETARY_RESTRICTION_INFO em coach-chat/index.ts e analyze-meal/index.ts
// (que por sua vez espelham DIETARY_RESTRICTIONS em src/utils/diet.js).
// Quarta cópia — ver a nota em analyze-meal/index.ts sobre porque cada Edge
// Function precisa da sua própria.
const DIETARY_RESTRICTION_LABELS: Record<string, string> = {
  vegetariano: "Vegetariano",
  vegano: "Vegano",
  sem_lactose: "Sem lactose",
  sem_gluten: "Sem glúten",
};

// Doutrina de nutrição condensada — ver src/coach-knowledge/07-sugestoes-alimentares.md
// (fonte: specs/coach-investigacao.md, Bloco 7). Terceira cópia — mesma razão
// da duplicação de DIETARY_RESTRICTION_LABELS, ver a nota em analyze-meal/index.ts.
const MEAL_DOCTRINE =
  `Doutrina de nutrição a seguir SEMPRE que preencheres meal_suggestion (Bloco 7 da ` +
  `investigação — ACSM/AND 2016, ISSN Nutrient Timing, Burke 2021, INSA/PortFIR):\n` +
  `- BAIXO ATRITO, a regra mais importante: sugestões por CATEGORIA e quantidade redonda ` +
  `("150g de peixe", "2 ovos"), nunca um cardápio de precisão que varia todos os dias — ` +
  `reutiliza um núcleo pequeno de alimentos comuns, o atleta não pode sentir que precisa de ` +
  `ir às compras por um ingrediente novo todos os dias.\n` +
  `- Dia leve/descanso: pequeno-almoço 20-25% kcal, almoço 30-35%, lanche 10-15%, jantar ` +
  `25-30%. Proteína 0,3-0,4 g/kg por refeição.\n` +
  `- Dia de treino exigente: hidratos concentram-se peri-treino. Pré (1-3h antes): 1,0-2,0 ` +
  `g/kg hidratos fáceis. Pós (0-2h): 1,0-1,2 g/kg hidratos + 20-40 g proteína.\n` +
  `- Equivalência proteína/100g (INSA/PortFIR): frango/peru peito 30-31, salmão/atum 24-26, ` +
  `ovo 12,5 (≈6g/ovo), skyr/grego 0% 10-12, tofu firme 12-15, lentilhas/grão 8-9. Valores só ` +
  `como referência de ordem de grandeza — arredonda para porções redondas, não fechar ao grama.\n` +
  `- Pré-prova 24-48h: arroz branco, massa branca, batata sem pele, banana madura, mel; ` +
  `evita integrais, leguminosas, fritos, picante.`;

// Ciclo de conceitos educativos — 1 por dia, rotação de 21 dias (3 semanas).
// A seleção é determinística: dayOfYear(today) % DAILY_CONCEPTS.length.
// Carol explica o conceito selecionado; o key+title vêm daqui, o body vem do Gemini.
const DAILY_CONCEPTS = [
  { key: "rpe",                 title: "RPE — Esforço Percebido" },
  { key: "acwr",                title: "ACWR — Rácio Carga Aguda:Crónica" },
  { key: "zonas_fc",            title: "Zonas de Frequência Cardíaca" },
  { key: "taper",               title: "Taper — Polimento Pré-Prova" },
  { key: "supercompensacao",    title: "Supercompensação" },
  { key: "regra_10pct",         title: "A Regra dos 10% no Treino" },
  { key: "nutricao_peritreino", title: "Nutrição Peri-Treino" },
  { key: "proteina",            title: "Proteína e Recuperação Muscular" },
  { key: "vo2max",              title: "VO₂max" },
  { key: "economia_corrida",    title: "Economia de Corrida" },
  { key: "cadencia",            title: "Cadência de Corrida" },
  { key: "limiar_latico",       title: "Limiar Lático" },
  { key: "reds",                title: "RED-S — Deficiência Energética no Desporto" },
  { key: "long_run",            title: "Long Run — A Corrida Longa Semanal" },
  { key: "fartlek",             title: "Fartlek" },
  { key: "intervalos",          title: "Treino de Intervalos" },
  { key: "sono",                title: "Sono e Recuperação Desportiva" },
  { key: "periodizacao",        title: "Periodização do Treino" },
  { key: "tdee",                title: "TDEE — Gasto Energético Total Diário" },
  { key: "composicao_corporal", title: "Composição Corporal vs. Peso na Balança" },
  { key: "recuperacao_ativa",   title: "Recuperação Ativa vs. Passiva" },
];

const MEAL_TYPE_LABELS: Record<string, string> = {
  "pequeno-almoco": "Pequeno-almoço",
  "lanche-manha": "Lanche da manhã",
  "almoco": "Almoço",
  "lanche": "Lanche",
  "jantar": "Jantar",
  "ceia": "Ceia",
};

type MealTotals = { calories: number; protein: number; carbs: number; fat: number };

// deno-lint-ignore no-explicit-any
/** A segunda prova da causa do peso: ontem comeu abaixo do gasto estimado —
 *  só num dia com o registo COMPLETO (dayCompleteness.ts, 2026-11-01). Um
 *  ontem só com o pequeno-almoço ficava "abaixo do gasto" e dizia ao atleta
 *  que perdia peso por comer pouco. `meals` são os 28 dias fechados (o
 *  perfil de registo) com o meal_type; os de hoje, se vierem, não contam.
 *  `calorieGoal`: um número, ou o objetivo de cada dia (goalHistory.ts,
 *  2026-11-02) — o mesmo que o ecrã usa para julgar o dia. */
export function yesterdayIntakeEvidence(
  // deno-lint-ignore no-explicit-any
  meals: any[], todayISO: string, tdee: number | null, calorieGoal: number | null | ((dayISO: string) => number),
) {
  const yesterday = addDaysISO(todayISO, -1);
  // deno-lint-ignore no-explicit-any
  const ofYesterday = (meals || []).filter((m: any) => m?.date === yesterday);
  // deno-lint-ignore no-explicit-any
  const calories = ofYesterday.reduce((s: number, m: any) => s + totalsFromMeal(m).calories, 0);
  const profile = mealLoggingProfile(meals, todayISO, calorieGoal);
  const goal = typeof calorieGoal === "function" ? calorieGoal(yesterday) : calorieGoal;
  const complete = dayCompleteness(ofYesterday, goal, profile, { dayISO: yesterday, todayISO }) === "completo";
  return { calories, complete, ateBelowGasto: tdee != null && complete && calories > 0 && calories < tdee };
}

function totalsFromMeal(meal: any): MealTotals {
  return (meal.meal_items || []).reduce(
    // deno-lint-ignore no-explicit-any
    (acc: MealTotals, it: any) => {
      const f = (Number(it?.quantity_grams) || 0) / 100;
      acc.calories += f * (Number(it?.calories_per_100g) || 0);
      acc.protein += f * (Number(it?.protein_per_100g) || 0);
      acc.carbs += f * (Number(it?.carbs_per_100g) || 0);
      acc.fat += f * (Number(it?.fat_per_100g) || 0);
      return acc;
    },
    { calories: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date());
}

/* Minutos desde a meia-noite de Lisboa agora (0-1439) — para
   describeRaceEveShort não repetir passos já passados (revisão de
   2026-09-26): o resumo pode gerar-se a qualquer hora do dia (ao abrir a
   app, ou refeito depois de um check-in), e às 22:40 da véspera o jantar
   já lá vai. */
function lisbonMinutesNow(): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

// Número do dia no ano (0-indexed) — usado para selecionar o conceito diário.
function dayOfYear(isoDate: string): number {
  const d     = new Date(isoDate + "T00:00:00Z");
  const start = new Date(d.getUTCFullYear() + "-01-01T00:00:00Z");
  return Math.floor((d.getTime() - start.getTime()) / 86400000);
}
export function addDaysISO(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Dias de calendário de `fromIso` a `toIso` (YYYY-MM-DD, UTC). */
function daysBetweenISO(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso + "T00:00:00Z") - Date.parse(fromIso + "T00:00:00Z")) / 86400000);
}

/** 10.5 → "10,5" — no máximo uma casa, com vírgula, como no resto da app. */
const virgula = (n: number): string => String(Math.round(n * 10) / 10).replace(".", ",");

/** "18", "10,5"; null sem distância (0, vazio ou lixo). */
function kmFalado(v: unknown): string | null {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? virgula(n) : null;
}

/** "a", "a e b", "a, b e c". */
const juntar = (l: string[]): string => (l.length <= 1 ? (l[0] || "") : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`);

// O treino dito numa frase, com as palavras das boas-vindas (CORRIDA_FALADA,
// AULA_FALADA e GRUPO_FALADO em src/utils/carolWelcome.js — cópia, pela
// mesma razão da nota em analyze-meal/index.ts: a Edge Function não importa
// do cliente). Era o enum cru, "Corrida (continuo, 10 km)", "Corrida
// (corrida, 8 km)" e "10.5 km" (revisão de 2026-09-26). O artigo vai à
// parte para a mesma palavra servir "tens uma rodagem longa" e "Amanhã:
// rodagem longa".
const CORRIDA_FALADA: Record<string, [string, string]> = {
  longo: ["uma", "rodagem longa"],
  continuo: ["uma", "corrida contínua"],
  rodagem: ["uma", "rodagem"],
  recuperacao: ["uma", "corrida de recuperação"],
  ativacao: ["uma", "ativação pré-prova"],
  regenerativo: ["uma", "corrida regenerativa"],
  tempo: ["um", "treino de ritmo"],
  fartlek: ["um", "fartlek"],
  intervalos: ["um", "treino intervalado"],
  subidas: ["um", "treino de subidas"],
  trail: ["uma", "corrida em trilho"],
  tecnico: ["um", "treino em trilho técnico"],
  prova: ["a", "prova"],
  competicao: ["a", "prova"],
  caminhada: ["uma", "caminhada"], // 2026-10-05 (runKinds.ts)
};
const AULA_FALADA: Record<string, [string, string]> = {
  hiit: ["um", "HIIT"],
  "rpm/cycling": ["uma", "aula de RPM"],
  pilates: ["uma", "aula de pilates"],
  yoga: ["uma", "aula de ioga"],
  "body pump": ["uma", "aula de Body Pump"],
  zumba: ["uma", "aula de zumba"],
  crossfit: ["um", "treino de CrossFit"],
  "treino funcional": ["um", "treino funcional"],
  "natação": ["um", "treino de natação"],
};
const GRUPO_FALADO: Record<string, string> = { "core/abdominais": "core", "full body": "corpo inteiro" };

// deno-lint-ignore no-explicit-any
export function treinoFalado(i: any, comArtigo = true): string {
  let artigo: string, nome: string, medida = "";
  const min = Math.round(Number(i?.target_duration_min));
  if (i?.kind === "ginasio") {
    const cats = (i.categories || []).map((c: unknown) => String(c).trim()).filter((c: string) => c && c.toLowerCase() !== "outro");
    const aula = cats.map((c: string) => AULA_FALADA[c.toLowerCase()]).find(Boolean);
    const grupos = cats.map((c: string) => GRUPO_FALADO[c.toLowerCase()] || (/^[A-Z0-9]{2,}$/.test(c) ? c : c.toLowerCase()));
    [artigo, nome] = aula ?? ["um", `treino de ${grupos.length ? juntar([...new Set<string>(grupos)]) : "ginásio"}`];
    if (min > 0) medida = ` de ${min} minutos`;
  } else {
    [artigo, nome] = CORRIDA_FALADA[i?.training_type] ?? ["uma", "corrida"];
    // "uma caminhada leve de 40 minutos" (a intensidade vem de categories).
    const intensidade = isWalkPlanItem(i) ? walkIntensity(i) : null;
    if (intensidade) nome = `${nome} ${intensidade}`;
    const k = kmFalado(i?.target_distance_km);
    if (k) medida = ` de ${k} km`;
    else if (min > 0) medida = ` de ${min} minutos`;
  }
  return comArtigo ? `${artigo} ${nome}${medida}` : `${nome}${medida}`;
}

function formatPlanItemsSummary(items: any[]): string {
  if (!items || items.length === 0) return "Descanso (sem treinos planeados)";
  return items.map((i: any) => {
    if (isWalkPlanItem(i)) {
      const km = kmFalado(i.target_distance_km);
      const details = [walkIntensity(i), km ? `${km} km` : "", i.target_duration_min ? `${i.target_duration_min} min` : ""].filter(Boolean).join(", ");
      return `Caminhada${details ? ` (${details})` : ""}`;
    }
    if (i.kind === "corrida") {
      const typeStr = i.training_type ? i.training_type : "corrida";
      const km = kmFalado(i.target_distance_km);
      const distStr = km ? `${km} km` : "";
      const durStr = i.target_duration_min ? `${i.target_duration_min} min` : "";
      const details = [typeStr, distStr, durStr].filter(Boolean).join(", ");
      return `Corrida (${details})`;
    }
    if (i.kind === "ginasio") {
      const catStr = i.categories?.length ? i.categories.join("/") : "Geral";
      const durStr = i.target_duration_min ? `${i.target_duration_min} min` : "";
      const details = [catStr, durStr].filter(Boolean).join(", ");
      return `Ginásio (${details})`;
    }
    return "Descanso";
  }).join(" + ");
}

// Cópia local de src/utils/raceViability.js — agora reexporta a tabela de
// ../_shared/formulas/vocabulary.ts (T0), a mesma que o frontend e
// coach-chat usam. Deixou de ser cópia (specs/formulas-checklist.md Fase B).
const VIAB_MIN_WEEKS = SHARED_MIN_PREP_WEEKS;
const viabCatDist = sharedCategorizeDistance;

// O corte do Polimento/Taper delega em ../_shared/formulas/taper.ts (T1) —
// era um `daysUntil <= 14` fixo, igual para qualquer nível/distância/
// prioridade (mesma correção de coach-chat/index.ts — ver
// specs/formulas-checklist.md Fase C).
// Uma jornada (prova b/c com papel, Fase 2 do Troféu): a afinação é a do
// papel, sem macrociclo próprio — o mesmo texto do chat (seriesRacePhaseText).
function getRacePhase(
  daysUntil: number,
  distanceKm: number | null,
  level: string | null,
  racePriority: string | null,
  raceType: string | null,
  seriesIntent: SeriesIntent | null = null,
): string {
  if (seriesIntent && (racePriority === "b" || racePriority === "c")) {
    return seriesRacePhaseText(seriesIntent, daysUntil, sharedGetTaperDays(distanceKm, racePriority, level ?? "iniciante", raceType ?? "estrada", seriesIntent));
  }
  if (daysUntil <= 0) return "Dia da Prova (ou já passou)";
  const cat = viabCatDist(distanceKm);
  let minWeeks = 12; // defeito
  if (cat && level && VIAB_MIN_WEEKS[level] && VIAB_MIN_WEEKS[level][cat] !== null) {
    minWeeks = VIAB_MIN_WEEKS[level][cat] as number;
  }
  const maxDays = minWeeks * 7;
  const taperDays = sharedGetTaperDays(distanceKm, racePriority ?? "a", level ?? "iniciante", raceType ?? "estrada");

  if (daysUntil > maxDays + 14) return `Não iniciado (faltam ${daysUntil - maxDays} dias para o início oficial do plano de ${minWeeks} semanas)`;
  if (daysUntil > maxDays) return `A iniciar em breve (faltam ${daysUntil - maxDays} dias para o início oficial do plano de ${minWeeks} semanas)`;
  if (daysUntil === maxDays) return `Início do plano (arranca hoje o bloco de ${minWeeks} semanas)`;
  if (daysUntil <= taperDays) return `Polimento / Taper (fase final de redução de carga, faltam ${daysUntil} dias, taper de ${taperDays} dias para este nível/distância/prioridade)`;
  return `Em curso / Carga (a meio da preparação, plano de ${minWeeks} semanas)`;
}

// Monta o contexto que vai para o Gemini a partir dos dados já buscados —
// separado da leitura à BD para poder ser testado sem mockar o Supabase.
// deno-lint-ignore no-explicit-any
/** 'HH:MM:SS' (como o PostgREST devolve `time`) → 'HH:MM'. */
export function hhmmOf(value: unknown): string | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value ?? "").trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

/** A prova sem a partida do GPX (`course_start:course_profile->start`): esse campo é jsonb do
 *  cliente, só serve para a meteorologia, e nem as coordenadas nem o que lá estiver vão ao modelo. */
// deno-lint-ignore no-explicit-any
export function withoutCourseStart(race: any): any {
  if (!race || typeof race !== "object") return race;
  const { course_start: _courseStart, ...rest } = race;
  return rest;
}

export function buildDailySummaryContext(params: {
  today: string;
  // deno-lint-ignore no-explicit-any
  profile: any;
  // deno-lint-ignore no-explicit-any
  todayMeals: any[];
  // deno-lint-ignore no-explicit-any
  todayWater: any[];
  // deno-lint-ignore no-explicit-any
  recentRuns: any[];
  // deno-lint-ignore no-explicit-any
  recentGym: any[];
  // deno-lint-ignore no-explicit-any
  planItems: any[];
  // Só à segunda-feira: quantos itens do plano da semana passada têm registo.
  lastWeekPlan?: { itens: number; com_registo: number } | null;
  // O que fez dos treinos do plano nos últimos dias (execution_note — F4b).
  execucaoRecente?: string[];
  // deno-lint-ignore no-explicit-any
  nextRace: any;
  /** As provas de preparação (b/c, jornadas) que vêm antes do objetivo —
   *  continuam a ser provas, só não são a "proxima_prova" (2026-09-26). */
  // deno-lint-ignore no-explicit-any
  racesBefore?: any[];
  // A véspera/dia da prova com horas e gramas (fórmula partilhada raceEve.ts),
  // só quando a prova é amanhã ou hoje.
  vesperaDaProva?: Record<string, unknown> | null;
  // deno-lint-ignore no-explicit-any
  bodyAssessments?: any[];
  // O rácio e a leitura dele face ao plano e ao histórico (runLoadAlert.ts).
  acwr?: { acute_km_per_day: number; chronic_km_per_day: number; ratio: number | null; [k: string]: unknown };
  tdee?: number | null;
  /** O papel de cada prova de jornada (race_events.id → intenção), do bloco
   *  da competição — só com inscrição ativa (Fase 2 do Troféu). null ou em
   *  falta = o contexto de sempre. */
  seriesIntents?: Record<string, SeriesIntent> | null;
  /** v1 lite: com a água desligada, o resumo não a leva (nem a meta, nem o registo). */
  water?: boolean;
  /** A prova é hoje (o nome): o «plano de hoje» é a prova — os treinos do plano
   *  desse dia não entram (P0 da crítica de design, 2026-11-25). */
  raceTodayName?: string | null;
}) {
  const showWater = params.water !== false;
  const { today, profile, todayMeals, todayWater, recentRuns, recentGym, planItems, nextRace, racesBefore, bodyAssessments, acwr, tdee, lastWeekPlan, vesperaDaProva, seriesIntents, execucaoRecente } = params;
  const tomorrow = addDaysISO(today, 1);
  const dayAfterTomorrow = addDaysISO(today, 2);
  const perfilEmFalta = missingProfileBasics(profile);
  const pesoDesatualizado = weightStaleness(bodyAssessments, today);

  // deno-lint-ignore no-explicit-any
  const mealTotals = (todayMeals || []).reduce((acc: MealTotals, m: any) => {
    const t = totalsFromMeal(m);
    acc.calories += t.calories; acc.protein += t.protein; acc.carbs += t.carbs; acc.fat += t.fat;
    return acc;
  }, { calories: 0, protein: 0, carbs: 0, fat: 0 });
  // deno-lint-ignore no-explicit-any
  const waterTotal = (todayWater || []).reduce((s: number, w: any) => s + (w.amount_ml || 0), 0);

  const restrictions = (profile?.dietary_restrictions as string[] | null) || [];
  const dietaryContext = restrictions.length || profile?.dietary_notes
    ? {
      restrictions: restrictions.map((k) => DIETARY_RESTRICTION_LABELS[k] || k),
      notes: profile?.dietary_notes || null,
    }
    : null;

  // deno-lint-ignore no-explicit-any
  const todayPlan = (planItems || []).filter((i: any) => i.planned_date === today);
  // deno-lint-ignore no-explicit-any
  const tomorrowPlan = (planItems || []).filter((i: any) => i.planned_date === tomorrow);
  // deno-lint-ignore no-explicit-any
  const dayAfterPlan = (planItems || []).filter((i: any) => i.planned_date === dayAfterTomorrow);

  const planTodayDesc = formatPlanItemsSummary(todayPlan);
  const planTomorrowDesc = formatPlanItemsSummary(tomorrowPlan);

  return {
    today,
    tomorrow,
    objetivos_diarios: {
      calorias: profile?.calorie_goal ?? null,
      proteina_g: profile?.protein_goal ?? null,
      hidratos_g: profile?.carbs_goal ?? null,
      gordura_g: profile?.fat_goal ?? null,
      ...(showWater ? { agua_ml: profile?.water_goal_ml ?? null } : {}),
    },
    hoje_ate_agora: {
      // deno-lint-ignore no-explicit-any
      // "Almoço às 13:10" — a hora a que se comeu (meals.meal_time), quando existe.
      refeicoes_registadas: (todayMeals || []).map((m: any) => {
        const hora = hhmmOf(m.meal_time);
        return `${MEAL_TYPE_LABELS[m.meal_type] || m.meal_type}${hora ? ` às ${hora}` : ""}`;
      }),
      calorias: Math.round(mealTotals.calories),
      proteina_g: Math.round(mealTotals.protein),
      hidratos_g: Math.round(mealTotals.carbs),
      gordura_g: Math.round(mealTotals.fat),
      ...(showWater ? { agua_ml: waterTotal } : {}),
    },
    restricoes_alimentares: dietaryContext,
    perfil: {
      experience_level: profile?.experience_level ?? null,
      weight_kg: profile?.weight_kg ?? null,
      height_cm: profile?.height_cm ?? null,
      gender: profile?.gender ?? null,
      idade: ageFromBirthDate(profile?.birth_date ?? null),
      fc_repouso_bpm: profile?.resting_hr_bpm ?? null,
      // Bug #50: só com algum em falta — undefined não chega ao JSON, e o
      // contexto de um perfil completo fica igual ao de sempre.
      em_falta: perfilEmFalta.length ? perfilEmFalta : undefined,
      // A mesma FCmáx (observada nos prints de 30 dias, senão Tanaka) e a
      // mesma régua de zonas do chat e do analyze-run (ação 5.4) — nunca
      // uma quarta conta diferente.
      zonas_fc: (() => {
        const idade = ageFromBirthDate(profile?.birth_date ?? null);
        const observados: ObservedHrReading[] = (recentRuns || [])
          .map((r: any) => ({ bpm: Number((r.details as Record<string, unknown> | null)?.max_heart_rate_bpm), date: r.date }))
          .filter((r: ObservedHrReading) => Number.isFinite(r.bpm));
        const maxHr = resolveMaxHR(idade, observados);
        return maxHr ? resolveHrZones(maxHr.bpm, profile?.resting_hr_bpm ?? null).zones : null;
      })(),
    },
    objetivos_diarios_tdee_kcal: tdee ?? null,
    // created_at só serve para o assunto da carga (runLoadInterventionToOpen):
    // não vai ao modelo, que o confundia com a hora da corrida.
    // deno-lint-ignore no-explicit-any
    // As caminhadas vão à parte (2026-10-05, runKinds.ts): não são corridas
    // nem carga de corrida, e a Carol lê-as como recuperação.
    corridas_ultimos_30_dias: runsOnly(recentRuns || []).map(({ created_at: _criado, race_id: _prova, ...r }: any) => r),
    caminhadas_ultimos_30_dias: walksOnly(recentRuns || []).length
      // deno-lint-ignore no-explicit-any
      ? walksOnly(recentRuns || []).map(({ created_at: _criado, details: _d, ...r }: any) => r)
      : undefined,
    ginasio_ultimos_30_dias: recentGym || [],
    composicao_corporal_30_dias: (bodyAssessments || []).map((a: any) => ({
      date: a.date,
      hora: a.assessment_time ? hhmmOf(a.assessment_time) : null,
      weight_kg: a.weight_kg,
      body_fat_pct: a.body_fat_pct,
      lean_body_mass_kg: a.lean_body_mass_kg,
    })),
    // Só com a última pesagem desatualizada (>14 dias, 2026-10-05): o modelo
    // via as pesagens dos 30 dias e podia tirar delas uma tendência. Com o
    // peso em dia fica undefined — o contexto é o de sempre.
    ...(pesoDesatualizado ? { peso_desatualizado: pesoDesatualizado } : {}),
    acwr: acwr ?? null,
    plano_treino_hoje: params.raceTodayName
      ? { data: today, resumo: `Prova: ${params.raceTodayName}`, itens: [], prova_hoje: true }
      : { data: today, resumo: planTodayDesc, itens: todayPlan },
    plano_treino_amanha: {
      data: tomorrow,
      resumo: planTomorrowDesc,
      itens: tomorrowPlan,
    },
    plano_treino_depois_de_amanha: {
      data: dayAfterTomorrow,
      resumo: formatPlanItemsSummary(dayAfterPlan),
    },
    /* Em qual das quatro situações o atleta está — espelha a doutrina "Modos
       de Acompanhamento" do coach-chat e o planningFrameSection dos analyze-*.
       Sem isto o resumo diário falava de plano e de preparação de prova a quem
       não tem nem uma coisa nem outra. */
    semana_passada_plano: lastWeekPlan ?? undefined,
    // Planeado vs feito dos treinos do plano (a nota que a análise do treino gravou). Um treino livre
    // contado como o do plano diz-se como tal; o plano nunca se altera sozinha.
    treinos_do_plano_feitos: execucaoRecente && execucaoRecente.length ? execucaoRecente : undefined,
    vespera_da_prova: vesperaDaProva ?? undefined,
    modo_acompanhamento: (planItems || []).length > 0
      ? (nextRace ? "PROVA_COM_PLANO" : "MANUTENCAO_COM_PLANO")
      : (nextRace ? "PROVA_SEM_PLANO" : "LIVRE"),
    proxima_prova: nextRace ? {
      // Sem a partida do GPX (course_start): é jsonb do cliente, só serve para a meteorologia, e as
      // coordenadas nunca vão ao modelo (revisão pré-deploy do GPX, 2026-11-14).
      ...withoutCourseStart(nextRace),
      fase_do_plano: getRacePhase(
        Math.round((new Date(nextRace.date + "T00:00:00Z").getTime() - new Date(today + "T00:00:00Z").getTime()) / 86400000),
        nextRace.distance_km ?? null,
        nextRace.experience_level || profile?.experience_level || 'iniciante',
        nextRace.race_priority ?? null,
        nextRace.race_type ?? null,
        seriesIntents?.[nextRace.id] ?? null,
      )
    } : null,
    /* Só quando há provas de preparação antes do objetivo: sem elas o
       contexto fica igual ao de antes. O objetivo é a "proxima_prova"; estas
       são provas a caminho dele (prioridade b/c ou jornadas), não o alvo. */
    ...(racesBefore && racesBefore.length ? {
      provas_antes_do_objetivo: racesBefore.map((r) => ({
        name: r.name, date: r.date, distance_km: r.distance_km ?? null, race_priority: r.race_priority ?? null,
        // O papel de uma jornada, só quando o há (inscrição ativa).
        ...(seriesIntents?.[r.id] ? { papel: seriesIntents[r.id] } : {}),
      })),
    } : {}),
  };
}

/** Semana cumprida? Um item de corrida conta como feito se há uma corrida
 *  nesse dia; ginásio se há sessão nesse dia; descanso conta sempre. É a
 *  leitura mais simples possível de propósito — o reconhecimento de
 *  segunda-feira é uma frase, não uma auditoria. */
export function computeLastWeekAdherence(
  items: { planned_date: string; kind: string; training_type?: string | null }[],
  runs: { date: string; kind?: string | null; training_type?: string | null }[],
  gym: { date: string }[],
): { itens: number; com_registo: number } {
  const runDays = new Set(runs.map((r) => r.date));
  const gymDays = new Set(gym.map((g) => g.date));
  let done = 0;
  for (const it of items) {
    if (it.kind === "descanso") done++;
    // Do mesmo tipo: caminhada cumpre caminhada, corrida cumpre corrida (runKinds.ts, 2026-10-05).
    else if (it.kind === "corrida") { if (runs.some((r) => r.date === it.planned_date && runMatchesPlanItem(r, it))) done++; }
    else if (it.kind === "ginasio") { if (gymDays.has(it.planned_date)) done++; }
    else if (runDays.has(it.planned_date) || gymDays.has(it.planned_date)) done++;
  }
  return { itens: items.length, com_registo: done };
}

// Texto determinístico (nunca passa pelo modelo — CAROL_TONE_RULES é só
// para o que ele escreve) — ação P.12: sem "⚠️", sem "Certifica-te", sem
// "Considera" (frases de manual/suavizadas). As duas de água mantêm a
// palavra "água" de propósito: CarolCard.jsx:169 usa-a para não duplicar
// a frase local do cartão.
export function buildWarningsMessage(
  todayPlanItems: any[],
  waterTotal: number,
  waterGoal: number | null,
  bodyMetrics?: { hasRedSRisk: boolean; latestBodyFat: number | null; gender: string | null; weeklyWeightChange: number | null; weightLossTooFast?: boolean; weightLossPct?: number | null },
  // O check-in de hoje (revisão de 2026-09-26): com dor alta ou o dia em
  // baixo, o cartão já decide o que dizer do treino a partir disso (o
  // cliente descarta esta frase — ver carolCardLines.js,
  // limparAvisoDoServidor); aqui é só para nunca a construir às cegas,
  // caso algum outro consumidor volte a lê-la tal como está.
  checkin?: { dorAlta: boolean; diaEmBaixo: boolean } | null,
  // A perda de peso só se atribui ao treino com as duas provas (revisão de
  // 2026-09-26): treinou nos últimos 7 dias, e ontem (o último dia inteiro)
  // comeu abaixo do gasto.
  weightLossEvidence?: { trainedRecently: boolean; ateBelowGasto: boolean } | null,
): string | null {
  // Concluído não é "para fazer": um item já registado no plano não devia
  // continuar a pedir-se (o cliente já salta este caso, CarolCard.jsx).
  const nonRest = (todayPlanItems || []).filter((i: any) => i.kind !== "descanso" && i.status !== "concluido");
  let msg = "";
  if (nonRest.length > 0 && !checkin?.dorAlta && !checkin?.diaEmBaixo) {
    // A abertura fica: é por ela que o cartão reconhece esta frase para a
    // trocar pela sua (carolCardLines.js, FRASE_DO_PLANO).
    msg = `Para hoje tens agendado: ${juntar(nonRest.map((i: any) => treinoFalado(i)))}.`;
  }

  if (waterGoal && waterTotal === 0) {
    // Nunca registou água hoje
    const waterRem = ` Ainda não registaste água hoje.`;
    msg = msg ? `${msg}${waterRem}` : waterRem.trim();
  } else if (waterGoal && waterTotal < waterGoal / 2) {
    // Registou, mas ainda abaixo de metade da meta
    const waterRem = ` Registaste ${waterTotal} ml de água — ainda não é metade da tua meta.`;
    msg = msg ? `${msg}${waterRem}` : waterRem.trim();
  }

  // Alerta RED-S: gordura corporal abaixo do limiar de segurança (ACSM)
  if (bodyMetrics?.hasRedSRisk && bodyMetrics.latestBodyFat !== null) {
    const threshold = isFemale(bodyMetrics.gender) ? 16 : 8;
    const redSMsg = ` A tua gordura corporal está em ${virgula(bodyMetrics.latestBodyFat)}%, abaixo dos ${threshold}% de segurança. É risco de RED-S. Fala com um profissional de saúde.`;
    msg = msg ? `${msg}${redSMsg}` : redSMsg.trim();
  }

  // Alerta de perda de peso rápida — limiar por nível, delega em
  // ../_shared/formulas/weightLossRate.ts (T1). Era um valor absoluto fixo
  // (0,9 kg/semana para toda a gente); a doutrina é sempre relativa à
  // massa corporal e ao nível (ver specs/formulas-checklist.md Fase C).
  // A causa (revisão de 2026-09-26): "não comes o suficiente para o treino"
  // pressupõe treino recente E pouca comida — sem treinos (ex.: 30 dias
  // parado) ou com refeições acima do gasto, a perda tem outra causa que a
  // app não conhece; a frase fica neutra, para o chat.
  if (bodyMetrics?.weightLossTooFast && bodyMetrics.weightLossPct != null) {
    const kg = virgula(Math.abs(bodyMetrics.weeklyWeightChange ?? 0));
    const pct = virgula(bodyMetrics.weightLossPct);
    const causaDoTreino = !!weightLossEvidence?.trainedRecently && !!weightLossEvidence?.ateBelowGasto;
    const wlMsg = causaDoTreino
      ? ` Perda de peso rápida (${kg} kg/semana, ${pct}% do peso). Não estás a comer o suficiente para o treino que fazes.`
      : ` Estás a perder ${kg} kg por semana, ${pct}% do peso. É rápido demais. Vemos a alimentação no chat.`;
    msg = msg ? `${msg}${wlMsg}` : wlMsg.trim();
  }

  // A carga (ACWR) já não entra aqui (pedido 2026-09-24): "Considera um dia
  // de recuperação ativa" era mudar o plano a partir do cartão, e dizia-o a
  // quem só tinha feito o que o plano mandava. Quando a carga pede conversa,
  // abre-se um assunto por resolver que leva ao chat — ver
  // _shared/formulas/runLoadAlert.ts e o handler, mais abaixo.

  return msg || null;
}

// A partir daqui uma rodagem longa já pede abastecimento a meio.
const LONGA_COM_ABASTECIMENTO_KM = 15;

// A dica só quando o treino a pede (revisão de 2026-09-26): "Deixa o teu
// equipamento de corrida pronto." escolhia-se só por haver corrida amanhã,
// sem dizer nada do treino.
// deno-lint-ignore no-explicit-any
export function buildTomorrowPrepMessage(tomorrowPlanItems: any[]): string | null {
  const treino = (tomorrowPlanItems || []).filter((i: any) => i.kind !== "descanso" && i.status !== "concluido");
  if (treino.length === 0) return null;
  const longa = treino.some((i: any) =>
    i.kind === "corrida" && i.training_type === "longo" && Number(String(i.target_distance_km ?? "").replace(",", ".")) >= LONGA_COM_ABASTECIMENTO_KM);
  return `Amanhã: ${juntar(treino.map((i: any) => treinoFalado(i, false)))}.${longa ? " Leva água ou um gel." : ""}`;
}

// ── Métricas calculadas ──────────────────────────────────────────────────────

// ACWR (Acute:Chronic Workload Ratio) — rácio de carga treino aguda/crónica.
// Aguda = média diária dos últimos 7 dias; Crónica = média diária dos últimos 28.
// ACWR > 1,5 indica risco elevado de lesão por sobrecarga (Foster 1998, Gabbett 2016).
// Usa distância de corrida como proxy de carga (simplificação conservadora).
// O ratio delega em ../_shared/formulas/acwr.ts (T1) — a mesma fórmula que
// coach-chat e biEngine.js usam desde a Fase C (specs/formulas-checklist.md).
// A agregação por data fica aqui (impura, específica desta runtime).
function computeACWR(runsIn: any[], today: string): { acute_km_per_day: number; chronic_km_per_day: number; ratio: number | null } {
  // Caminhadas fora da carga (e do custo de treino do TDEE) — runKinds.ts, 2026-10-05.
  const runs = runsOnly(runsIn);
  const day7  = addDaysISO(today, -6);   // início da janela aguda (7 dias)
  const day28 = addDaysISO(today, -27);  // início da janela crónica (28 dias)
  const acuteKm   = (runs || []).filter((r: any) => r.date >= day7)
    .reduce((s: number, r: any) => s + (Number(r.distance_km) || 0), 0);
  const chronicKm = (runs || []).filter((r: any) => r.date >= day28)
    .reduce((s: number, r: any) => s + (Number(r.distance_km) || 0), 0);
  const acutePerDay   = acuteKm / 7;
  const chronicPerDay = chronicKm / 28;
  // computeAcwr espera a média SEMANAL crónica (chronicPerDay × 7), não a
  // diária — só o formato de entrada muda, o rácio resultante é o mesmo.
  const { ratio } = sharedComputeAcwr(acuteKm, chronicPerDay * 7);
  return {
    acute_km_per_day:   Math.round(acutePerDay   * 10) / 10,
    chronic_km_per_day: Math.round(chronicPerDay * 10) / 10,
    ratio:              ratio !== null ? Math.round(ratio * 100) / 100 : null,
  };
}

// profiles.gender só grava 'M'/'F' (ver Perfil.jsx) — antes esta função
// comparava com "masculino"/"feminino", que nunca batiam certo, e o TMB
// caía sempre no ramo feminino (ver specs/formulas-checklist.md P0-1).
// normalizeGender() (../_shared/formulas/vocabulary.ts, T0) já aceita os
// valores por extenso por defensividade — Fase B substitui a comparação
// manual daqui pelo vocabulário partilhado (specs/formulas-checklist.md
// Fase B).
export function isFemale(gender: string | null | undefined): boolean {
  return normalizeGender(gender) === "F";
}

// Métricas de composição corporal — RED-S e tendência de peso.
// Limiares RED-S: < 8 % homem, < 16 % mulher (ACSM Position Stand 2007).
// Perda rápida: ritmo sustentado > limiar por nível (Bloco 4.1 #5/4.2 #3 —
// ver ../_shared/formulas/weightLossRate.ts). Era um valor absoluto fixo
// (0,9 kg/semana, igual para toda a gente) — a doutrina é sempre relativa
// à massa corporal e ao nível do atleta, nunca um kg/semana fixo (Fase C,
// specs/formulas-checklist.md).
// weeklyWeightChange delega em ../_shared/formulas/weightTrend.ts (T1,
// EWMA α≈0,25) — antes usava uma regressão só entre o ponto mais recente e
// o mais antigo, ignorando todos os intermédios (Fase C escolheu a EWMA,
// já usada em src/utils/biEngine.js, como fórmula única — ver
// specs/formulas-centralizacao.md §5.3, specs/formulas-checklist.md Fase C).
// Recência (ponto 4, 2026-10-05): com `todayISO`, a última pesagem com mais
// de WEIGHT_TREND_WINDOW_DAYS (14) dias está desatualizada — sem ritmo
// semanal e sem aviso de perda rápida, como o pilar Corpo do ecrã
// (src/store/evolution/views/hub.js, `stale`) e o insight de biEngine.js. A
// consulta lê 30 dias e o cartão avisava "Estás a perder 0,9 kg por semana"
// com pesagens de há 3 semanas. Sem `todayISO` (testes antigos) não há corte.
export function computeBodyMetrics(bodyAssessments: any[], gender: string | null, experienceLevel?: string | null, todayISO?: string | null): {
  latestBodyFat: number | null;
  latestWeight: number | null;
  hasRedSRisk: boolean;
  weeklyWeightChange: number | null;
  weightLossTooFast: boolean;
  weightLossPct: number | null;
  /** Data (YYYY-MM-DD) da última avaliação COM peso; null sem nenhuma. */
  latestWeightDate: string | null;
  /** Dias desde essa pesagem até hoje; null sem pesagem ou sem `todayISO`. */
  weightAgeDays: number | null;
  /** Última pesagem há mais de 14 dias: o ritmo e a perda rápida não se dizem. */
  weightStale: boolean;
} {
  if (!bodyAssessments || bodyAssessments.length === 0) {
    return {
      latestBodyFat: null, latestWeight: null, hasRedSRisk: false, weeklyWeightChange: null, weightLossTooFast: false, weightLossPct: null,
      latestWeightDate: null, weightAgeDays: null, weightStale: false,
    };
  }
  const latest = bodyAssessments[0]; // mais recente (ORDER BY date DESC)
  const latestBodyFat = latest.body_fat_pct != null ? Math.round(Number(latest.body_fat_pct) * 10) / 10 : null;
  const latestWeight  = latest.weight_kg      != null ? Math.round(Number(latest.weight_kg)      * 10) / 10 : null;
  const redSThreshold = isFemale(gender) ? 16 : 8;
  const hasRedSRisk   = latestBodyFat !== null && latestBodyFat < redSThreshold;

  // computeWeightTrend espera ordem ascendente (mais antigo primeiro) —
  // bodyAssessments vem DESC da query.
  const rawPoints = [...bodyAssessments]
    .filter((a) => a.weight_kg != null && Number(a.weight_kg) > 0 && a.date)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((a) => ({ date: String(a.date), weight: Number(a.weight_kg) }));
  const latestWeightDate = rawPoints.length > 0 ? rawPoints[rawPoints.length - 1].date.slice(0, 10) : null;
  const weightAgeDays = latestWeightDate && todayISO ? daysBetweenISO(latestWeightDate, todayISO) : null;
  const weightStale = weightAgeDays != null && weightAgeDays > WEIGHT_TREND_WINDOW_DAYS;
  const trend = rawPoints.length >= 2 && !weightStale ? computeWeightTrend(rawPoints) : null;
  // C1/C2 (2026-10-04): weeklyRate vem null sem pesagens que cheguem (≥3
  // nos 14 dias até à última, a abranger ≥10 dias). Antes eram 2 pesagens
  // quaisquer, sem dividir pelos dias — e o cartão podia avisar "perda de
  // peso rápida" com base em 2 pesagens a 3 dias. Sem ritmo, sem aviso.
  const weeklyWeightChange = trend?.weeklyRate != null ? Math.round(trend.weeklyRate * 10) / 10 : null;

  const lossRate = (trend?.weeklyRate != null && latestWeight)
    ? sharedAssessWeightLossRate(trend.weeklyRate, latestWeight, experienceLevel ?? null)
    : null;

  return {
    latestBodyFat, latestWeight, hasRedSRisk, weeklyWeightChange,
    weightLossTooFast: lossRate?.isTooFast ?? false,
    weightLossPct: lossRate ? Math.round(lossRate.lossPct * 10) / 10 : null,
    latestWeightDate, weightAgeDays, weightStale,
  };
}

/** A última pesagem quando está desatualizada (>WEIGHT_TREND_WINDOW_DAYS dias
 *  até hoje) — `{ weight_kg, data, dias }` para o contexto do resumo; null
 *  com o peso em dia ou sem pesagem nenhuma (2026-10-05). */
// deno-lint-ignore no-explicit-any
export function weightStaleness(bodyAssessments: any[] | null | undefined, todayISO: string): { weight_kg: number; data: string; dias: number } | null {
  const m = computeBodyMetrics(bodyAssessments || [], null, null, todayISO);
  if (!m.weightStale || !m.latestWeightDate || m.weightAgeDays == null) return null;
  // deno-lint-ignore no-explicit-any
  const row = (bodyAssessments || []).find((a: any) => String(a?.date ?? "").slice(0, 10) === m.latestWeightDate && Number(a?.weight_kg) > 0);
  if (!row) return null;
  return { weight_kg: Math.round(Number(row.weight_kg) * 10) / 10, data: m.latestWeightDate, dias: m.weightAgeDays };
}

/** A regra do prompt para o peso desatualizado — só quando o contexto o traz. */
export function staleWeightPromptSection(ctx: Record<string, unknown>): string {
  const p = ctx.peso_desatualizado as { weight_kg: number; data: string; dias: number } | undefined;
  if (!p) return "";
  return `PESO DESATUALIZADO ("peso_desatualizado"): a última pesagem é de ${p.data}, há ${p.dias} dias (mais de ` +
    `${WEIGHT_TREND_WINDOW_DAYS}). Não tires de "composicao_corporal_30_dias" tendência de peso, ritmo por semana nem ` +
    `perda de peso rápida. Se o peso vier ao caso, diz o último (${virgula(p.weight_kg)} kg) com a data e que está ` +
    `desatualizado.\n\n`;
}

// TDEE (GETD) estimado via Mifflin-St Jeor — delega em
// ../_shared/formulas/tdee.ts (T1), fator único ×1,3 + custo do treino
// (Bloco 4.1 #4). Era ×1,55 sem custo de treino nenhum — divergia ~400+
// kcal do coach-chat para o mesmo perfil no mesmo dia (P0-4,
// specs/formulas-checklist.md, resolvido na Fase C).
// weeklyVolumeKm: km corridos nos últimos 7 dias, para somar o custo do
// treino em vez de o ignorar.
export function computeTDEE(profile: any, weeklyVolumeKm: number | null = null): number | null {
  const { weight_kg, height_cm, gender, birth_date } = profile || {};
  if (!weight_kg || !height_cm || !gender || !birth_date) return null;
  // ageFromBirthDate (calendário, ação 5.4) em vez do ms/365,25 desta linha:
  // era a terceira cópia da conta da idade no servidor.
  const age = ageFromBirthDate(birth_date);
  if (age === null) return null;
  const bmr = sharedComputeBMR(Number(weight_kg), Number(height_cm), age, isFemale(gender));
  return sharedComputeTDEE(bmr, weeklyVolumeKm, Number(weight_kg));
}

/* A rede de segurança do recap (P0 da crítica de design, 2026-11-25): o
   resumo escreveu «Acordaste com o sono e a energia no máximo» num dia sem
   check-in. O prompt já o proíbe; isto tira a frase se ainda assim vier.
   - Sem check-in hoje: as frases que dizem como dormiu ou acordou HOJE —
     não um alarme de vários dias do bloco de memória («há dias que dormes
     mal»), que o prompt manda manter (revisão do 1eb00de1).
   - Prova hoje: as frases sobre treinos do plano (rodagem, séries…).
   Devolve null se não sobrar nada. */
// Fronteiras de palavra com letras acentuadas (revisão do 8edeefa7): o `\b`
// do JS não vê «ú» nem «ã» como letra — «últimas noites» e «esta manhã»
// nunca batiam. (?<!\p{L}) / (?!\p{L}) com a flag `u`.
const SLEEP_WORDS = /(?<!\p{L})(dorm\p{L}*|acord\p{L}*|sono|energia|descansad[oa]|noite)(?!\p{L})/iu;
// Marcas fortes de hoje: «acordaste», «esta noite», «esta manhã», a energia no presente.
// Sem «acordas»: «Há dias que acordas cansado» é um alarme de vários dias.
const SLEEP_TODAY_STRONG = /(?<!\p{L})(acordaste|esta noite|esta manhã|energia no máximo|cheio de energia)(?!\p{L})/iu;
const TODAY_WORD = /(?<!\p{L})hoje(?!\p{L})/iu;
// Um alarme de vários dias não é uma afirmação sobre hoje.
const MULTI_DAY = /(?<!\p{L})(há (?:\d+ |uns |alguns )?dias|dias seguidos|noites seguidas|últimas noites|nos últimos|esta semana|há uma semana)(?!\p{L})/iu;
function isSleepClaimToday(s: string): boolean {
  if (!SLEEP_WORDS.test(s)) return false;
  if (SLEEP_TODAY_STRONG.test(s)) return true;
  return TODAY_WORD.test(s) && !MULTI_DAY.test(s);
}
const PLAN_TRAINING_TODAY = /(?<!\p{L})(rodagem|rodagens|séries|intervalos|treino (?:previsto )?(?:de|para) hoje|plano (?:de|para) hoje)(?!\p{L})/iu;

export function guardRecap(text: string | null, opts: { hasCheckin: boolean; raceToday: boolean }): string | null {
  if (!text) return text;
  const sentences = text.split(/(?<=[.!?…])\s+/);
  const kept = sentences.filter((s) =>
    !(!opts.hasCheckin && isSleepClaimToday(s)) && !(opts.raceToday && PLAN_TRAINING_TODAY.test(s))
  );
  if (kept.length === sentences.length) return text;
  const out = kept.join(" ").trim();
  return out || null;
}

// O check-in de hoje como a Carol o lê no recap: as escalas em palavras (as
// mesmas do cartão, src/utils/checkin.js) e o veredicto já decidido —
// `dia_em_baixo` com sono ≤2 ou energia ≤2, `dor_alta` a partir do limiar
// dos alarmes G2/G5 (PAIN_ALARM_THRESHOLD). O modelo não tem de adivinhar
// onde fica a linha.
const CHECKIN_WORDS: Record<string, string[]> = {
  sono: ["péssimo", "mau", "razoável", "bom", "ótimo"],
  energia: ["sem energia", "em baixo", "normal", "com energia", "cheio"],
  stress: ["calmo", "tranquilo", "normal", "tenso", "muito tenso"],
};
// deno-lint-ignore no-explicit-any
export function checkinForSummary(c: any): Record<string, unknown> | null {
  const sleep = Number(c?.sleep), energy = Number(c?.energy), stress = Number(c?.stress);
  if (![sleep, energy, stress].every((v) => v >= 1 && v <= 5)) return null;
  const pain = Math.max(0, Number(c?.pain) || 0);
  return {
    sono: CHECKIN_WORDS.sono[sleep - 1],
    energia: CHECKIN_WORDS.energia[energy - 1],
    stress: CHECKIN_WORDS.stress[stress - 1],
    dor: pain,
    dor_local: pain > 0 ? (c?.pain_location || null) : null,
    dia_em_baixo: sleep <= 2 || energy <= 2,
    dor_alta: pain >= PAIN_ALARM_THRESHOLD,
  };
}

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    recap:            { type: "STRING", nullable: true },
    meal_suggestion:  { type: "STRING", nullable: true },
    // Avaliação de prontidão para a próxima prova (semáforo green/yellow/red).
    // null se não houver prova agendada.
    race_readiness: {
      type: "OBJECT",
      nullable: true,
      properties: {
        race_date: { type: "STRING" },
        level:     { type: "STRING" },  // "green" | "yellow" | "red"
        reason:    { type: "STRING" },
      },
      required: ["race_date", "level", "reason"],
    },
    // Corpo do conceito educativo do dia (key+title são determinísticos, vêm do servidor).
    daily_concept_body: { type: "STRING", nullable: true },
  },
  required: ["recap", "meal_suggestion", "race_readiness", "daily_concept_body"],
};

// As caminhadas no cartão diário (feature "Caminhada", 2026-10-05). Exportada
// para o teste do prompt.
export const WALKS_SUMMARY_RULE =
  `CAMINHADAS: "caminhadas_ultimos_30_dias" (quando existe) são caminhadas, não corridas — recuperação de lesão ou ` +
  `cirurgia, pós-prova, regresso, descanso ativo ou indicação médica para não correr. Não contam para a carga de corrida ` +
  `(o ACWR e os km já vêm sem elas). Fala delas como caminhadas: a regularidade, a duração, a FC baixa; nunca julgues o ` +
  `ritmo como corrida lenta nem lhes chames corrida. Uma "caminhada" no plano de hoje é para andar, não para correr. `;

// seriesBlock: o bloco da competição por jornadas (fetchSeriesBlock) — null
// sem inscrição, e aí o prompt fica igual byte a byte.
// deno-lint-ignore no-explicit-any
async function generateSummary(ctx: Record<string, unknown>, geminiKey: string, todayConceptTitle: string, memoryBlock: string | null = null, seriesBlock: string | null = null, deadline = Number.POSITIVE_INFINITY): Promise<any> {
  const prompt =
    `És a Carol, a treinadora deste atleta amador numa app de corrida/fitness/nutrição. Geras quatro ` +
    `conteúdos independentes para o cartão diário da Home, em primeira pessoa. Nunca genérico. ` +
    `Devolve null nos campos onde não tens nada útil a dizer.\n\n` +
    `${CAROL_TONE_RULES_SHORT}\n\n` +
    // Linguagem por nível (bug #40) — ctx.perfil.experience_level.
    `${carolLanguageRule((ctx.perfil as { experience_level?: string | null } | undefined)?.experience_level ?? null)}\n\n` +
    memoryPromptSection(memoryBlock) +
    seriesPromptSection(seriesBlock) +
    `Contexto do atleta:\n${JSON.stringify(ctx, null, 2)}\n\n` +
    // Ponto 4 (2026-10-05): só com "peso_desatualizado" no contexto.
    staleWeightPromptSection(ctx) +
    // Bug #50 — sem os quatro dados não há GETD (objetivos_diarios_tdee_kcal null).
    ((ctx.perfil as { em_falta?: string[] } | undefined)?.em_falta?.length
      ? `DADOS DO PERFIL EM FALTA ("perfil.em_falta"): sem género, idade, altura e peso não há gasto estimado — ` +
        `não o estimes nem digas quantas calorias ele gasta. Se o que escreves hoje depender disso (calorias, peso, ` +
        `energia), uma frase a dizer que, pondo o que falta no Perfil → Pessoal, as contas passam a ser as dele.\n\n`
      : "") +
    `CAMPOS A PREENCHER:\n\n` +
    `1. recap — mensagem do Coach ao atleta (máx. 3 frases). ` +
    `Combina: (a) balanço honesto dos treinos recentes — consistência, volume, tendências; ` +
    `(b) se "proxima_prova" existir, inclui uma observação concreta sobre a preparação para a prova ` +
    `(o que está bem, o que precisa de atenção — usa os dados de ACWR, pace, RPE/exertion, volume); ` +
    // Só com provas de preparação antes do objetivo (2026-09-26): a lista vem no contexto.
    (ctx.provas_antes_do_objetivo ? `"proxima_prova" é o objetivo (a próxima prova principal); as de "provas_antes_do_objetivo" são provas de preparação a caminho dele — podes referi-las, nunca como o objetivo; ` : "") +
    `(c) uma dica prática para cumprir bem o que já está previsto nos próximos dias. ` +
    `ESTE CARTÃO NÃO MUDA O PLANO: nunca sugiras trocar um treino por descanso, cortar volume ou mudar dias ` +
    `(a única exceção é o check-in de hoje, abaixo). Mudanças ao plano discutem-se no chat — quando é preciso, ` +
    `a app chama-o lá. ` +
    `REGISTOS DE HOJE: se "corridas_ultimos_30_dias", "caminhadas_ultimos_30_dias" ou "ginasio_ultimos_30_dias" tiverem um registo com a data de hoje, ` +
    `esse treino JÁ ESTÁ FEITO — fala dele no passado e nunca como algo que ainda tem pela frente. ` +
    `CARGA (ACWR): lê o bloco "acwr". Só é risco se "conta_como_risco" for true. Se "segue_o_plano" for true, a carga ` +
    `é a que tu prescreveste — não a trates como excesso. Se "ratio" for null, há poucos registos nas últimas 4 semanas ` +
    `("semanas_com_corridas_de_4") para o rácio dizer alguma coisa: não o cites nem tires conclusões dele. ` +
    `PERFIL DE CARGA: se o bloco "acwr" tiver "perfil_de_carga", segue-o — a escolha do atleta manda e o cartão nunca a ` +
    `contradiz. Se disser CONFLITO, o cartão não dá nenhum dos dois avisos (nem carga a mais, nem volume a menos): diz numa ` +
    `frase que há uma escolha à espera dele no chat, entre Prudente e Mais volume. ` +
    WALKS_SUMMARY_RULE +
    `EXECUÇÃO DO PLANO: se existir "treinos_do_plano_feitos", é o planeado vs feito dos últimos dias, tal como a análise do treino o registou — ` +
    `usa-o para dizer o que ficou de fora ou foi trocado, sem sermão. Um treino livre contado como o do plano diz-se como tal. ` +
    `Isto não muda o plano: se justificar adaptá-lo, convida-o a falar contigo no chat. ` +
    `Se existir "semana_passada_plano" (só à segunda-feira) e com_registo for igual a itens, abres com UMA frase de ` +
    `reconhecimento — uma só, específica — e segues. Se ficou abaixo dos 100%, não elogias a parte cumprida: dizes o que ficou por fazer, sem sermão. ` +
    `GINÁSIO E MINUTOS: no ginásio, os minutos do plano são uma ESTIMATIVA do tempo da sessão, não uma meta — o treino é o ` +
    `conteúdo (os exercícios, os grupos). Nunca digas "X dos Y minutos planeados" nem trates uma sessão mais curta como ` +
    `falha; só falas do tempo se "prescrito_vs_feito" disser "abaixo do previsto". ` +
    `Lê "fase_do_plano" e calibra o tom. Se existir "prescrito_vs_feito", usa-o no balanço: um padrão (treinos a meio, ` +
    `descanso não respeitado, proteína abaixo) diz-se com o número; um dia isolado não. ` +
    `Se existir "o_que_ja_viu_na_app", não repitas como novidade nem contradigas o que já lhe disseste ao abrir a app, ` +
    `e se lhe fizeste uma pergunta, retoma-a. ` +
    `Se existir "tempo_treinos" e o tempo mudar alguma coisa no treino de hoje ou de amanhã (calor, chuva, vento), ` +
    `a dica prática (c) pode ser essa — roupa, água, a hora, abrandar com calor —, em palavras e com o número; o plano e ` +
    `os ritmos não mudam por causa do tempo. Se não mudar nada, não fales do tempo. ` +
    `Só preenches se houver histórico — caso contrário null.\n` +
    `CHECK-IN DE HOJE — se existir "checkin_hoje", o recap abre por ele (mesmo sem histórico, aí preenches o recap):\n` +
    `  - "dor_alta" true: hoje nada de impacto (corrida, saltos) — e pedes-lhe que fale contigo no chat. ` +
    `Sem diagnosticar e sem prometer quando volta: isso decide-se no chat, pela hierarquia de alarmes.\n` +
    `  - "dia_em_baixo" true: se "plano_treino_hoje" tiver corrida ou ginásio, baixas a intensidade de hoje — ` +
    `séries/intervalos passam a rodagem fácil ou o treino encurta ~1/3 — e dizes PORQUÊ, com o que ele respondeu ` +
    `("dormiste mal", "estás sem energia"). Sem treino hoje, uma frase sobre descansar bem. Nunca sermão. ` +
    `EXCEÇÃO: se existir "vespera_da_prova" (a prova é hoje ou amanhã), não mexes na prova nem no treino da véspera — ` +
    `uma noite mal dormida antes da prova é normal e não estraga a prova; diz-lho, com calma.\n` +
    `  - Stress "tenso"/"muito tenso" sozinho: uma frase a lembrar que o treino leve também conta, sem mexer no plano.\n` +
    `  - Tudo bem: uma frase curta a confirmar que o dia está a favor do treino previsto. Não repitas os valores todos.\n` +
    `  SEM CHECK-IN HOJE (existe "sem_checkin_hoje"): não digas como ele dormiu, como acordou nem como está de sono ou de ` +
    `energia hoje — nem a partir das médias da semana do bloco de memória, que são de OUTROS dias. Podes pedir-lhe o ` +
    `check-in numa frase. Os alarmes do bloco de memória continuam a valer.\n` +
    `PROVA HOJE (existe "plano_treino_hoje.prova_hoje"): a prova manda — não fales de treinos do plano para hoje (nada ` +
    `de rodagens, séries ou do treino previsto); o dia é a prova.\n` +
    `ENQUADRAMENTO OBRIGATÓRIO — lê "modo_acompanhamento" antes de escrever:\n` +
    `  - PROVA_COM_PLANO: podes falar de plano, de dias previstos e de fase de preparação.\n` +
    `  - MANUTENCAO_COM_PLANO: há plano mas NÃO há prova. Fala do plano, mas nunca de taper, ` +
    `pico de forma ou contagem decrescente — o critério é consistência e progressão sustentável.\n` +
    `  - PROVA_SEM_PLANO: há prova mas NÃO há plano. NUNCA menciones plano, dias previstos, ` +
    `"desvio" ou "atraso" — não existe plano. A referência é a prova e o histórico.\n` +
    `  - LIVRE: não há prova nem plano. É acompanhamento pontual: o pressuposto é que o atleta ` +
    `quer MANTER hábitos. Comenta o que vês e o que é risco real; NUNCA fales de plano, prova, ` +
    `"desvio" ou "atraso", e não o pressiones para definir objetivos neste cartão (esse convite ` +
    `é da conversa no chat, não daqui).\n\n` +
    `2. meal_suggestion — SE existir "vespera_da_prova", é sobre isso e com os números dele: o jantar de hoje ` +
    `(hidratos complexos, as gramas, pouca fibra e gordura, até à hora indicada) ou, no dia, o pequeno-almoço à hora ` +
    `indicada e a água até à hora de parar; carga de hidratos só se "carga_hidratos_g_dia" não for null. Caso contrário: ` +
    `insight ou estratégia nutricional de valor acrescentado para hoje ` +
    `(ex: timing de ingestão peri-treino, reforço de hidratação cruzada com o treino, ou importância de um macronutriente face à carga agendada). ` +
    `CRÍTICO: NÃO sugiras ingredientes ou pratos específicos (ex: frango grelhado, arroz), pois o atleta já tem um plano alimentar detalhado a cumprir. ` +
    `Foca-te exclusivamente no *porquê* e na estratégia fisiológica. Respeita SEMPRE restrições alimentares do contexto.\n\n` +
    `3. race_readiness — avalia a prontidão para "proxima_prova". Devolve null se não houver prova. ` +
    `Se existir "meteorologia_prova", tem-na em conta aqui e no recap (calor, chuva, vento), com os números dela. ` +
    `Critérios de level:\n` +
    `  "green" — preparação adequada: semanas suficientes, volume ok, ACWR < 1.3, ` +
    `paces (se disponíveis) dentro do intervalo necessário para o target_time, exertion controlada.\n` +
    `  "yellow" — 1-2 alertas: ex. volume ok mas paces longe do alvo, ACWR 1.3-1.5, ` +
    `semanas no limite, exertion elevada mas isolada.\n` +
    `  "red" — múltiplos fatores em risco, ACWR > 1.5 com "conta_como_risco" true, tempo claramente insuficiente, ` +
    `ou exertion cronicamente muito alta.\n` +
    `  "race_date": copia de "proxima_prova.date" (formato yyyy-mm-dd).\n` +
    `  "reason": 1-2 frases com os fatores determinantes, usando números reais do contexto.\n\n` +
    `4. daily_concept_body — explica o conceito "${todayConceptTitle}" em 2-4 frases. ` +
    `Tom de coach que quer que o atleta perceba o porquê, não apenas o quê. ` +
    `Inclui um exemplo prático ou número concreto. Termina com uma dica de aplicação imediata.\n\n` +
    MEAL_DOCTRINE;

  const res = await geminiWithFallback((model, withThinking, attemptDeadline) => fetch(
    geminiUrl(model),
    {
      method: "POST",
      headers: geminiHeaders(geminiKey),
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          response_mime_type: "application/json",
          response_schema: RESPONSE_SCHEMA,
          // O raciocínio define-se em _shared/geminiModel.ts, com fallback
          // que repete sem thinkingConfig se o modelo o recusar (o 400 entre
          // gerações era a razão para antes não se mandar o campo).
          ...thinkingConfig("low", withThinking),
        },
      }),
      signal: AbortSignal.timeout(attemptTimeoutMs(GEMINI_TIMEOUT_MS, attemptDeadline)),
    },
  ), deadline);
  if (!res.ok) {
    throw new Error(`Gemini ${res.status}: ${await res.text()}`);
  }
  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini devolveu resposta vazia.");
  // O consumo vai junto com o resultado para a resposta o poder devolver ao
  // cliente, que é quem o regista em app_logs (ver invokeEdgeFunctionWithTimeout
  // em src/lib/supabase.js — regista sempre que a resposta traz `usage`).
  return {
    parsed: JSON.parse(text),
    // Inclui o raciocínio interno (thoughts) — ver _shared/geminiUsage.ts.
    usage: usageFromGemini(json),
  };
}

// O consumo do Gemini que a resposta traz fica gravado em ai_usage pelo
// servidor (_shared/usageRecorder.ts), não pela app.
Deno.serve(withUsageRecording("coach-daily-summary", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Método não suportado" }, 405);
  const deadline = Date.now() + SUMMARY_BUDGET_MS;

  try {
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    if (!geminiKey) return jsonResponse({ error: "GEMINI_API_KEY não configurada no servidor" }, 500);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return jsonResponse({ error: "Sem autorização" }, 401);
    const sb = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: userData, error: userError } = await sb.auth.getUser();
    if (userError || !userData?.user) return jsonResponse({ error: "Sessão inválida" }, 401);
    const userId = userData.user.id;
    // Conta para apagar (M6, 2026-11-30): sem resumo enquanto o pedido está
    // pendente — 409 com o código, o login continua para ele poder cancelar.
    if (await isAccountDeletionPending(sb, userId)) return jsonResponse(accountDeletionPendingBody(), 409);

    let body: { force?: boolean } = {};
    try {
      body = await req.json();
    } catch {
      // corpo vazio é válido — equivale a force=false
    }
    const force = body?.force === true;

    const today = todayISO();
    // A hora a que os dados foram lidos é a que o resumo grava: com a do fim
    // (o Gemini leva até 40 s), uma corrida criada entretanto contava como já
    // vista no resumo seguinte e o assunto da carga nunca a avaliava.
    const snapshotAt = new Date().toISOString();

    // ── Cache: devolve já se existir e não for pedido forçado ──────────
    if (!force) {
      const { data: cached } = await sb
        .from("coach_daily_summary")
        .select("*")
        .eq("user_id", userId)
        .eq("date", today)
        .maybeSingle();
      if (cached) return jsonResponse({ summary: cached, cached: true });
    }

    // A quota do Gemini (revisão do lote de segurança, 2026-11-14): também o
    // «Atualizar» (force=true) a respeita. Passada, devolve o resumo de hoje
    // que já houver (como a cache, com a janela da quota); sem nenhum, o 429.
    const geminiQuota = await checkGeminiQuota(userId, { fn: "coach-daily-summary" });
    if (!geminiQuota.ok) {
      const { data: cachedToday } = await sb.from("coach_daily_summary").select("*")
        .eq("user_id", userId).eq("date", today).maybeSingle();
      if (cachedToday) return jsonResponse({ summary: cachedToday, cached: true, ...geminiQuotaNotice(geminiQuota) });
      return jsonResponse(geminiQuotaBody(geminiQuota), 429);
    }

    // A memória durável e a conversa recente do chat (Fase 1, ação 1.3): o
    // cartão não pode contradizer o que a Carol combinou ontem no chat. Com
    // o retrato da época (5.3): o cartão via só 30 dias de tendência.
    // v1 lite (2026-11-22): o que está desligado não entra no resumo.
    const flags = await getFeatureFlags();
    const memoryPromise = fetchSharedMemoryBlock(sb, userId, { portrait: true, todayISO: today, ...memoryFlagOpts(flags) });
    // O bloco da competição por jornadas (specs/trofeu.md §5, Fase 2): uma
    // leitura e null para quem não está inscrito. Nunca rejeita.
    const seriesPromise = flags.cup ? fetchSeriesBlock(sb, userId, today, { channel: "daily" }) : Promise.resolve(null);

    // ── Contexto: perfil, refeições/água de hoje, atividade recente, plano ──
    // `status`: ver RACE_COLUMNS no coach-chat (2026-09-26, revisão da Fase 0).
    const DAILY_RACE_COLUMNS = "id, name, date, race_type, distance_km, race_priority, status, target_time, target_time_seconds, target_pace_seconds_per_km, start_time, location, course_start:course_profile->start";
    const [
      { data: profile },
      { data: todayMeals },
      { data: todayWater },
      { data: loadRuns },
      { data: recentGym },
      { data: acceptedPlans },
      { data: firstRaces },
      { data: principalRows },
      { data: bodyAssessments },
      { data: todayCheckin },
      { data: previousSummary },
    ] = await Promise.all([
      sb.from("profiles")
        .select("calorie_goal, protein_goal, carbs_goal, fat_goal, water_goal_ml, water_reminder_enabled, dietary_restrictions, dietary_notes, experience_level, weight_kg, height_cm, gender, birth_date, resting_hr_bpm, coach_intervention_status")
        .eq("id", userId).maybeSingle(),
      sb.from("meals").select("meal_type, meal_time, meal_items(quantity_grams, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g)")
        .eq("user_id", userId).eq("date", today),
      sb.from("water_logs").select("amount_ml").eq("user_id", userId).eq("date", today),
      // Janela alargada a 30 dias para calcular ACWR (precisa de 28 dias de histórico crónico)
      // start_time / assessment_time: as horas a que as coisas aconteceram
      // (pedido 2026-09-13) — a Carol lê-as tal como vêm, nas listas abaixo.
      // 35 dias e não 30: o assunto da carga relê os 7 dias anteriores, cada
      // um com a sua janela de 28 (runLoadInterventionToOpen). O resto do
      // resumo só vê os 30 (recentRuns, abaixo).
      sb.from("runs").select("date, start_time, training_type, distance_km, duration_seconds, effort_rpe, details, kind, created_at, race_id")
        .eq("user_id", userId).gte("date", addDaysISO(today, -34)).lte("date", today).order("date", { ascending: false }),
      sb.from("workout_sessions").select("date, start_time, categories, duration_seconds, avg_hr, exertion")
        .eq("user_id", userId).gte("date", addDaysISO(today, -29)).lte("date", today).order("date", { ascending: false }),
      sb.from("coach_plans")
        .select("id, period_start, period_end, created_at")
        .eq("user_id", userId)
        .eq("status", "aceite")
        .order("created_at", { ascending: false }),
      // 3 próximas provas com prioridade e distância para alertas de taper corretos
      sb.from("race_events").select(DAILY_RACE_COLUMNS)
        .eq("user_id", userId).gte("date", today)
        .order("date", { ascending: true }).order("id", { ascending: true }).limit(3),
      // E SEMPRE a próxima principal (2026-09-26, Fase 0 do Troféu): com três
      // provas de treino ou jornadas à frente, ficava fora das 3.
      sb.from("race_events").select(DAILY_RACE_COLUMNS)
        .eq("user_id", userId).gte("date", today).eq("race_priority", "a")
        .or("status.is.null,status.neq.concluida")
        .order("date", { ascending: true }).order("id", { ascending: true }).limit(1),
      // Composição corporal: 30 dias para RED-S e tendência de peso
      sb.from("body_assessments").select("date, assessment_time, weight_kg, body_fat_pct, lean_body_mass_kg, visceral_fat, body_water_pct")
        .eq("user_id", userId).gte("date", addDaysISO(today, -29)).lte("date", today).order("date", { ascending: false }),
      // O check-in de hoje, para a regra explícita do recap (2026-09-23).
      // Gravar um check-in regenera este resumo (saveDailyCheckin no store).
      sb.from("daily_checkins").select("sleep, energy, stress, pain, pain_location")
        .eq("user_id", userId).eq("date", today).maybeSingle(),
      // Quando foi feito o resumo anterior: o assunto da carga só se abre
      // pelas corridas registadas depois dele (runLoadInterventionToOpen).
      sb.from("coach_daily_summary").select("generated_at")
        .eq("user_id", userId).order("generated_at", { ascending: false }).limit(1).maybeSingle(),
    ]);

    // deno-lint-ignore no-explicit-any
    const recentRuns = (loadRuns || []).filter((r: any) => r.date >= addDaysISO(today, -29));
    /* A prova-objetivo é a próxima PRINCIPAL, não a próxima por data
       (2026-09-26, Fase 0 do Troféu): o modo, a "proxima_prova" com a fase do
       plano e a prontidão são dela. A véspera e o dia da prova são da mais
       próxima, principal ou não (nearestRace) — uma prova de treino amanhã
       continua a ter as horas e os gramas. As provas de preparação antes do
       objetivo vão à parte, como provas. */
    const raceSelection = selectRaces(firstRaces || [], principalRows?.[0] ?? null, today);
    // deno-lint-ignore no-explicit-any
    const upcomingRaces: any[] = raceSelection.upcoming;
    const nextRace = raceSelection.focus;
    const nearestRace = raceSelection.nearest;
    const racesBefore = raceSelection.before;

    // Encontra os treinos de todos os planos aceites relevantes para os próximos dias
    const acceptedPlanIds = (acceptedPlans || []).map((p: any) => p.id);
    let planItems: any[] = [];
    let lastWeekItems: any[] = [];
    // O plano aceite de 13 dias para trás até depois de amanhã: 7 de janela
    // da carga e 7 de histórico para saber se o alerta já vinha de trás.
    let loadPlanItems: LoadPlanItem[] = [];
    if (acceptedPlanIds.length > 0) {
      const { data: fetchedItems } = await sb
        .from("coach_plan_items")
        .select("id, plan_id, planned_date, kind, training_type, categories, target_distance_km, target_duration_min, notes, meal_suggestion, status, actual_date, execution_note")
        .eq("user_id", userId)
        .in("plan_id", acceptedPlanIds)
        // Semana passada incluída só para a regra de segunda-feira (CAROL.md
        // §3: "semana cumprida a 100% → uma frase de reconhecimento"); o resto
        // do resumo continua a olhar de hoje para a frente (planItems). Os 13
        // dias para trás são do assunto da carga (loadPlanItems, abaixo).
        .gte("planned_date", addDaysISO(today, -13))
        .lte("planned_date", addDaysISO(today, 2))
        .neq("status", "cancelado");
      const allItems = fetchedItems || [];
      planItems = allItems.filter((i: any) => i.planned_date >= today);
      lastWeekItems = allItems.filter((i: any) => i.planned_date >= addDaysISO(today, -7) && i.planned_date < today);
      // Todos, também os de amanhã e depois: um plano cujas corridas ficam
      // fora da janela continua a ser um plano de treino (runLoadReading
      // recorta as janelas).
      loadPlanItems = allItems;
    }

    const tomorrow = addDaysISO(today, 1);
    const todayPlanItems    = planItems.filter((i: any) => i.planned_date === today);
    const tomorrowPlanItems = planItems.filter((i: any) => i.planned_date === tomorrow);
    const waterTotal = (todayWater || []).reduce((s: number, w: any) => s + (w.amount_ml || 0), 0);

    // ── O perfil de carga (2026-11-09, loadProfile.ts) ─────────────────
    // Manda o da próxima prova principal. Com Mais volume, um sinal vermelho
    // desde a escolha (dor no check-in, RPE ≥ 9 em 2 corridas fáceis
    // seguidas, recuperação em crítico) volta-o a Prudente sozinho, e a Carol
    // diz-lho uma vez (o assunto por resolver, como o da carga).
    const [profileRaces, { data: profileCheckins }] = await Promise.all([
      fetchLoadProfileRaces(sb, userId, addDaysISO(today, -6)),
      sb.from("daily_checkins").select("date, sleep, energy, stress, pain, created_at, updated_at")
        .eq("user_id", userId).gte("date", addDaysISO(today, -14)).lte("date", today),
    ]);
    let loadProfileRace = governingRace(profileRaces, today);
    let profileRevertOpened: { status: string; reason: string } | null = null;
    const redFlag = loadProfileRedFlag({ race: loadProfileRace, runs: loadRuns || [], checkins: profileCheckins || [] });
    if (redFlag && loadProfileRace?.id) {
      const nowISO = new Date().toISOString();
      const { data: reverted, error: revertError } = await sb.from("race_events")
        .update({ load_profile: "prudente", load_profile_reverted_at: nowISO, load_profile_revert_reason: redFlag.reason })
        .eq("id", loadProfileRace.id).eq("user_id", userId).eq("load_profile", "mais_volume")
        .select("id");
      if (revertError) console.warn("coach-daily-summary: falha a voltar o perfil de carga a Prudente:", revertError);
      else if (reverted?.length) {
        loadProfileRace = { ...loadProfileRace, load_profile: "prudente", load_profile_reverted_at: nowISO, load_profile_revert_reason: redFlag.reason };
        const raceId = loadProfileRace.id;
        for (let i = 0; i < profileRaces.length; i++) if (profileRaces[i].id === raceId) profileRaces[i] = loadProfileRace;
        const reason = loadProfileRevertReason(loadProfileRace.name, redFlag.reason);
        // Sem origem: o motivo pode ser uma dor ou o RPE, não a carga (revisão
        // de 5fea1e4e). O Início reconhece-o pela etiqueta [perfil].
        const { data: opened, error: openError } = await sb.from("profiles")
          .update({ coach_intervention_status: "needed", coach_intervention_reason: reason, coach_intervention_origin: null })
          .eq("id", userId)
          .or("coach_intervention_status.is.null,coach_intervention_status.in.(none,resolved)")
          .select("id");
        if (openError) console.warn("coach-daily-summary: falha a abrir o aviso da volta a Prudente:", openError);
        else if (opened?.length) profileRevertOpened = { status: "needed", reason };
      }
    }
    const loadProfile = raceLoadProfile(loadProfileRace);

    // Métricas calculadas para alertas determinísticos e contexto do Gemini
    const acwr        = computeACWR(recentRuns || [], today);
    // O ACWR lido com o plano, o histórico e o perfil de carga (runLoadAlert.ts).
    const load        = runLoadReading({ runs: recentRuns, planItems: loadPlanItems, today, profile: loadProfile });
    // Até onde os planos aceites vão (o period_end mais tardio): depois disso,
    // as semanas estão por planear e não contam como zero.
    // deno-lint-ignore no-explicit-any
    const plannedUntilISO = (acceptedPlans || []).reduce((m: string | null, p: any) => {
      const end = String(p?.period_end ?? "").slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(end) && (!m || end > m) ? end : m;
    }, null);
    const loadProfileLine = loadProfileContextLine(loadVolumeState({
      races: profileRaces, runs: recentRuns || [], planItems: loadPlanItems, todayISO: today,
      profileLevel: (profile?.experience_level as string | null) ?? null, plannedUntilISO,
    }), today);
    const bodyMetrics = computeBodyMetrics(bodyAssessments || [], profile?.gender ?? null, profile?.experience_level ?? null, today);
    // acute_km_per_day × 7 = km dos últimos 7 dias, para o TDEE somar o
    // custo do treino (ver computeTDEE acima).
    const tdee        = computeTDEE(profile, acwr.acute_km_per_day * 7);

    const isMonday = new Date(today + "T00:00:00Z").getUTCDay() === 1;
    // A véspera e o dia da prova com horas: só quando a prova é amanhã ou hoje
    // (specs/plano-de-prova.md, "O plano tem de saber da prova").
    let raceEveForSummary: Record<string, unknown> | null = null;
    let raceEveObj: RaceEve | null = null;
    let raceEveDays: number | null = null;
    if (nearestRace?.date) {
      const daysToRace = Math.round((Date.parse(nearestRace.date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000);
      if (daysToRace >= 0 && daysToRace <= 1) {
        const eve = computeRaceEve({ startTime: nearestRace.start_time ?? null, weightKg: profile?.weight_kg ?? null, plannedFinishSeconds: nearestRace.target_time_seconds ?? null, distanceKm: nearestRace.distance_km ?? null });
        raceEveObj = eve;
        raceEveDays = daysToRace;
        raceEveForSummary = {
          quando: daysToRace === 0 ? "hoje" : "amanhã",
          prova: nearestRace.name,
          partida: eve.schedule?.start ?? "hora por marcar",
          horario: eve.schedule,
          jantar_hidratos_g: eve.dinnerCarbsG,
          jantar_proteina_g: eve.dinnerProteinG,
          pequeno_almoco_hidratos_g: eve.breakfastCarbsG,
          agua_antes_ml: eve.preRaceWaterMl,
          agua_dia_l: eve.dayWaterL,
          carga_hidratos_g_dia: eve.carbLoading,
          sono_h: eve.sleepHours,
        };
      }
    }
    const lastWeekPlan = isMonday && lastWeekItems.length > 0
      ? computeLastWeekAdherence(lastWeekItems, recentRuns || [], recentGym || [])
      : null;
    // A meteorologia da prova, se for nos próximos 7 dias (ação 4.2), o que
    // ela prescreveu nos últimos 14 dias face ao que aconteceu (Fase 3) e o
    // que o atleta já viu na app (5.1): as boas-vindas ao abrir, os avisos e
    // o que dispensou. As impressões levam o dia de Lisboa, como o cliente
    // as grava; `today` (todayISO acima) já o é. Ficam fora do
    // fetchSharedMemoryBlock de propósito: as quatro análises não as leem.
    const [raceWeather, adherence, impressions, trainingWeather] = await Promise.all([
      // A do objetivo, ou a de hoje/amanhã quando há uma (raceOfTheMoment).
      fetchRaceWeatherContext(raceSelection.moment, today),
      fetchAdherenceBlock(sb, userId, today),
      fetchImpressionsBlock(sb, userId, today),
      // O tempo para os treinos de hoje e amanhã, na cidade dele (5.6).
      fetchTrainingWeatherBlock(sb, userId, today),
    ]);
    const series = await seriesPromise;
    const ctx = buildDailySummaryContext({
      water: flags.water,
      raceTodayName: raceEveDays === 0 ? (nearestRace?.name ?? "a prova") : null,
      today, profile, todayMeals: todayMeals || [], todayWater: todayWater || [],
      recentRuns: recentRuns || [], recentGym: recentGym || [], planItems, nextRace, racesBefore,
      bodyAssessments: bodyAssessments || [],
      acwr: {
        ...acwr,
        // Com corridas em menos de 3 das 4 semanas a média crónica é falta
        // de registos, não a forma dele: o rácio não vai ao modelo.
        ratio: load.enoughHistory ? load.ratio : null,
        semanas_com_corridas_de_4: load.historyWeeks,
        km_ultimos_7_dias: load.acuteKm,
        // A comparação com o plano é só dos dias dele: um plano que começou a
        // meio da semana não responde pelas corridas de antes.
        plano_desde: load.planFrom,
        km_nos_dias_do_plano: load.kmOnPlanDays,
        km_previstos_no_plano: load.prescribedKm,
        segue_o_plano: load.followsPlan,
        conta_como_risco: load.alert,
        // O perfil de carga escolhido pelo atleta e o conflito carga/volume.
        ...(loadProfileLine ? { perfil_de_carga: loadProfileLine } : {}),
      },
      tdee,
      // Calculado logo acima mas nunca passado: a regra de segunda-feira
      // ("semana_passada_plano") era código morto e a janela extra de 7 dias
      // da query era lida em vão (apanhado na revisão pré-deploy 2026-09-12).
      lastWeekPlan,
      execucaoRecente: recentExecutionLines(loadPlanItems, today, 3),
      vesperaDaProva: raceEveForSummary,
      seriesIntents: series?.active ? series.intentByRaceId : null,
    });
    if (raceWeather) (ctx as Record<string, unknown>).meteorologia_prova = raceWeather;
    if (trainingWeather) (ctx as Record<string, unknown>).tempo_treinos = trainingWeather;
    if (adherence) (ctx as Record<string, unknown>).prescrito_vs_feito = adherence;
    if (impressions) (ctx as Record<string, unknown>).o_que_ja_viu_na_app = impressions;
    const checkinHoje = checkinForSummary(todayCheckin);
    if (checkinHoje) (ctx as Record<string, unknown>).checkin_hoje = checkinHoje;
    // Sem check-in hoje, di-lo às claras: o modelo lia as médias da semana como hoje.
    else (ctx as Record<string, unknown>).sem_checkin_hoje = true;

    // No dia da prova o aviso é a prova (o cliente escreve-a): listar aqui
    // "Corrida (contínuo, 10 km)" era o item do plano a contradizer o dia. E
    // a água só se cobra a quem ligou os lembretes de água — sem eles, o
    // registo é opcional e o aviso era ruído (pedido 2026-09-13).
    // As duas provas da causa do peso: treinou nos últimos 7 dias (o mesmo
    // km da carga, load.acuteKm) e comeu abaixo do gasto estimado num dia
    // fechado — o de ontem. As refeições de hoje, a meio do dia, ficavam
    // quase sempre abaixo (revisão pré-deploy de 2026-09-26). E ontem tem de
    // ter o registo COMPLETO (2026-11-01): por isso lêem-se os 28 dias
    // fechados, o perfil de registo dele (dayCompleteness.ts). Só se lê
    // quando o alerta de perda de peso vai mesmo sair.
    let ateBelowGasto = false;
    if (bodyMetrics.weightLossTooFast && tdee != null) {
      const [{ data: profileMeals }, { data: goalHistoryRows }] = await Promise.all([
        sb.from("meals")
          .select("date, meal_type, meal_items(quantity_grams, calories_per_100g)")
          .eq("user_id", userId).gte("date", mealProfileStartISO(today)).lte("date", addDaysISO(today, -1)),
        // O objetivo de cada dia, como o ecrã (@formulas/goalHistory.ts, 2026-11-02).
        sb.from("profile_goal_history").select(GOAL_HISTORY_SELECT).eq("user_id", userId).order("valid_from", { ascending: true }),
      ]);
      const calorieGoalFor = calorieGoalResolver(goalHistoryRows || [], profile, today);
      ateBelowGasto = yesterdayIntakeEvidence(profileMeals || [], today, tdee, calorieGoalFor).ateBelowGasto;
    }
    const weightLossEvidence = {
      trainedRecently: (load.acuteKm || 0) > 0,
      ateBelowGasto,
    };
    const warningsMsg = buildWarningsMessage(
      raceEveDays === 0 ? [] : todayPlanItems,
      waterTotal,
      flags.water && profile?.water_reminder_enabled ? (profile?.water_goal_ml ?? null) : null,
      { ...bodyMetrics, gender: profile?.gender ?? null },
      checkinHoje ? { dorAlta: !!checkinHoje.dor_alta, diaEmBaixo: !!checkinHoje.dia_em_baixo } : null,
      weightLossEvidence,
    );
    // Na véspera, "Preparar amanhã" é a prova (horas da fórmula partilhada),
    // não o item do plano — o cliente também deixa de sobrepor este texto
    // com o plano nesse dia. No dia da prova, o aviso abre com ela.
    const tomorrowPrepMsg = raceEveObj && nearestRace && raceEveDays === 1
      ? describeRaceEveShort(raceEveObj, nearestRace.name, nearestRace.distance_km ? Number(nearestRace.distance_km) : null, lisbonMinutesNow())
      : buildTomorrowPrepMessage(tomorrowPlanItems);
    // No dia da prova é o cliente que abre o aviso com a prova (tem o ritmo
    // do primeiro km, que aqui não há); prefixar também aqui duplicava a
    // frase (apanhado na revisão pré-deploy).

    // Conceito educativo do dia — determinístico, sem risco de repetição a curto prazo
    const todayConcept = DAILY_CONCEPTS[dayOfYear(today) % DAILY_CONCEPTS.length];

    let generated: {
      recap: string | null;
      meal_suggestion: string | null;
      race_readiness: { race_date: string; level: string; reason: string } | null;
      daily_concept_body: string | null;
    } = { recap: null, meal_suggestion: null, race_readiness: null, daily_concept_body: null };

    // Fica a null quando o Gemini falha ou quando a resposta vem da cache —
    // nesses casos não houve chamada, e não há consumo para registar.
    let usage: GeminiUsage | null = null;

    try {
      const result = await generateSummary(ctx, geminiKey, todayConcept.title, await memoryPromise, series?.text ?? null, deadline);
      generated = result.parsed;
      usage = result.usage;
    } catch (e) {
      console.error("coach-daily-summary generation failed:", e);
      // Se Gemini falhar, continuamos com as mensagens determinísticas sem crashar
    }

    const row = {
      user_id: userId,
      date: today,
      // A rede de segurança (P0 da crítica de design): o que o prompt proíbe não chega ao ecrã.
      recap: guardRecap(generated.recap || null, { hasCheckin: !!checkinHoje, raceToday: raceEveDays === 0 }),
      warnings: warningsMsg,
      meal_suggestion: generated.meal_suggestion || null,
      tomorrow_prep: tomorrowPrepMsg,
      race_readiness: generated.race_readiness || null,
      daily_concept: generated.daily_concept_body
        ? { key: todayConcept.key, title: todayConcept.title, body: generated.daily_concept_body }
        : null,
      generated_at: snapshotAt,
    };

    // A carga que pede conversa vira assunto por resolver: o Início leva-o ao
    // chat, onde a Carol discute o plano com ele (pedido 2026-09-24). O
    // filtro no update repete a guarda de runLoadInterventionToOpen do lado
    // da base de dados — um assunto aberto entretanto não é substituído.
    let interventionOpened: { status: string; reason: string } | null = null;
    const loadToOpen = runLoadInterventionToOpen({
      runs: loadRuns || [],
      planItems: loadPlanItems,
      today,
      previousSummaryAt: previousSummary?.generated_at ?? null,
      // Aberto agora o aviso da volta a Prudente: só há um assunto de cada vez.
      interventionStatus: profileRevertOpened ? profileRevertOpened.status : profile?.coach_intervention_status ?? null,
      profile: loadProfile,
    });
    if (loadToOpen) {
      const reason = runLoadInterventionReason(loadToOpen, today);
      const { data: opened, error: openError } = await sb.from("profiles")
        // A origem vai com a abertura (5.5, coach_interventions).
        .update({ coach_intervention_status: "needed", coach_intervention_reason: reason, coach_intervention_origin: INTERVENTION_ORIGIN.LOAD })
        .eq("id", userId)
        .or("coach_intervention_status.is.null,coach_intervention_status.in.(none,resolved)")
        .select("id");
      if (openError) console.warn("coach-daily-summary: falha a abrir o assunto da carga:", openError);
      else if (opened?.length) interventionOpened = { status: "needed", reason };
    }

    const { data: saved, error: saveError } = await sb
      .from("coach_daily_summary")
      .upsert(row, { onConflict: "user_id,date" })
      .select()
      .single();
    if (saveError) return jsonResponse({ error: `Falha a gravar resumo: ${saveError.message}` }, 500);

    return jsonResponse({ summary: saved, cached: false, usage, intervention: interventionOpened ?? profileRevertOpened });
  } catch (e) {
    console.error("Erro inesperado:", e);
    return jsonResponse({ error: "Erro inesperado no servidor" }, 500);
  }
}));
