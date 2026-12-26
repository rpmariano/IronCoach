/**
 * biEngine.js
 * Todas as funções de cálculo para os dashboards de BI do IronHealth.
 */
import { subDays, subWeeks, subMonths, subYears, isAfter, startOfWeek, differenceInDays, differenceInCalendarDays, parseISO, isValid, format } from 'date-fns';
import { isFeatureOn } from './features';
import { dayLabel } from './dayLabel';
import * as Constants from './biConstants';
import { shoesNeedingAttention, shoeLabel } from './shoes';
import { assessRaceViability, knownRecentWeeklyVolume } from './raceViability';
import { getRecommendedPrepWeeks, resolveExperienceLevel, calculateRaceTrainingPlan } from './racePlanEngine';
import { getRacePrediction as sharedGetRacePrediction, computeEffectivePrepStart } from '@formulas/racePlanning.ts';
import { buildRacePacingPlan } from '@formulas/racePacing.ts';
import { formatDistanceKm } from './paceMath';
import { parseDurationToSeconds } from './run';
import { withoutRaceDoneToday } from './raceDayPhase';
import { missedTrainings } from './missedTrainings';
import { todayISO } from '../lib/utils';
// mealNutrients removido daqui — as duas únicas chamadas migraram para
// @formulas/macroAdherence.ts e @formulas/energyAvailabilityWindow.ts (Fase E).
import { normalizeGender } from '@formulas/vocabulary.ts';
import { focusRace } from '@formulas/mainRace.ts';
import { mondayOf, addDaysISO } from '@formulas/calendarPeriod.ts';
import { computeAcwr, classifyAcwrZone } from '@formulas/acwr.ts';
import { classifyVisceralFat, VISCERAL_FAT_ALERT_MIN, VISCERAL_FAT_HIGH_RISK_MIN } from '@formulas/bodyComposition.ts';
import { computeWeightTrend } from '@formulas/weightTrend.ts';
import { getTaperDays } from '@formulas/taper.ts';
import { assessWeightLossRate } from '@formulas/weightLossRate.ts';
import { computeTrainingDistribution } from '@formulas/trainingDistribution.ts';
import { computeVdotTrend } from '@formulas/vdotTrend.ts';
import { computeSessionVolumeKg } from '@formulas/sessionVolumeKg.ts';
import { computeGymVolumeLoad } from '@formulas/volumeLoad.ts';
import { computeMuscleGroupVolume as sharedComputeMuscleGroupVolume } from '@formulas/muscleGroupVolume.ts';
import { computeMacroAdherence as sharedComputeMacroAdherence } from '@formulas/macroAdherence.ts';
import { computeEnergyAvailabilityWindow } from '@formulas/energyAvailabilityWindow.ts';
import { computeCompositionTrend } from '@formulas/compositionTrend.ts';
import { computeRunAcwr, RUN_ACWR_MIN_HISTORY_WEEKS } from '@formulas/runAcwr.ts';
import { computeCrossMetrics } from '@formulas/crossMetrics.ts';
import { computeReadinessIndex as sharedComputeReadinessIndex } from '@formulas/readinessIndex.ts';
import { calorieGoalResolver } from '@formulas/goalHistory.ts';
import { runsOnly } from '@formulas/runKinds.ts';
import { loadStateFor, filterLoadInsights } from './loadProfileState';
import { eaInsightId, acwrInsightId } from './insightFamilies';

/**
 * Filtra dados por um intervalo de datas relativo à data atual.
 * @param {Array} data - Lista de objetos.
 * @param {string} range - 'dia' | 'semana' | 'mes' | 'trimestre' | '6meses' | 'ano'
 * @param {string} dateField - Campo de data no objeto.
 * @returns {Array}
 */
export function filterByDateRange(data, range, dateField = 'date') {
  if (!Array.isArray(data)) return [];
  const now = new Date();
  let startDate = now;

  switch (range) {
    case 'dia': startDate = subDays(now, 1); break;
    case 'semana': startDate = subWeeks(now, 1); break;
    case 'mes': startDate = subMonths(now, 1); break;
    case 'trimestre': startDate = subMonths(now, 3); break;
    case '6meses': startDate = subMonths(now, 6); break;
    case 'ano': startDate = subYears(now, 1); break;
    default: return data;
  }

  return data.filter(item => {
    try {
      if (!item[dateField]) return false;
      const d = typeof item[dateField] === 'string' ? parseISO(item[dateField]) : item[dateField];
      return isValid(d) && isAfter(d, startDate);
    } catch (e) {
      return false;
    }
  });
}

/**
 * Classifica um rácio agudo:crónico nos 4 estados da doutrina — usada tanto
 * pelo ACWR de corrida (km) como por calculateVolumeLoad (ginásio, kg): a
 * classificação por zona é a mesma fórmula independentemente da grandeza
 * de carga, só o rácio de entrada muda. Delega em
 * @formulas/acwr.ts (T1), a mesma fórmula que as Edge Functions usam — ver
 * specs/formulas-checklist.md Fase C (P0-2 já estava corrigido aqui na
 * Fase A; esta migração só move a fórmula de casa).
 */
function resolveAcwrStatus(ratio) {
  return classifyAcwrZone(ratio);
}

const ACWR_STATUS_COLOR = { safe: 'green', undertrained: 'yellow', caution: 'orange', danger: 'red', unknown: 'gray' };

/**
 * Traduz um estado de ACWR para algo que a UI possa mostrar sem inventar
 * "Perigo" para quem não tem dados. Auditoria de 23/08: o RunDashboard
 * mostrava "ACWR Status: Perigo" a um atleta com zero corridas, porque
 * `undertrained` (carga baixa — estado seguro) e `unknown` (sem dados)
 * caíam no "senão" de um ternário que só cobria safe/caution. `undertrained`
 * é tratado à parte de `safe`: informar "carga baixa" é útil, mas não é o
 * mesmo que dizer "estás no ponto ideal".
 */
export function acwrStatusLabel(status, hasEnoughData = true) {
  if (!hasEnoughData || status === 'unknown') return { label: 'Sem dados', tone: 'neutral' };
  if (status === 'undertrained') return { label: 'Carga baixa', tone: 'neutral' };
  if (status === 'danger') return { label: 'Perigo', tone: 'danger' };
  if (status === 'caution') return { label: 'Atenção', tone: 'caution' };
  return { label: 'Ideal', tone: 'safe' };
}

/**
 * Quantas semanas com corridas faltam para o ACWR existir (runAcwr.ts: em 3
 * das últimas 4). "Sem dados" sozinho não diz o que fazer (auditoria de
 * onboarding, 2026-09-27). null quando já há histórico ou não se sabe.
 */
export function acwrMissingWeeks(acwr) {
  if (!acwr || acwr.hasEnoughData || !Number.isFinite(acwr.historyWeeks)) return null;
  return Math.max(1, RUN_ACWR_MIN_HISTORY_WEEKS - acwr.historyWeeks);
}

/**
 * Running Analytics: Calcula ACWR (Acute:Chronic Workload Ratio) em km —
 * agudo: total dos últimos 7 dias (hoje incluído); crónico: média semanal
 * dos últimos 28 dias. Era sRPE (duração×RPE) até à Fase C — grandeza
 * diferente da usada pelas Edge Functions e da doutrina, que enquadra o
 * ACWR em volume (ver specs/formulas-centralizacao.md §5.1,
 * specs/formulas-checklist.md P0-3/Fase C). `today` usa todayISO() local
 * por omissão, não UTC (mesma razão do P0-5).
 */
// Delega em @formulas/runAcwr.ts (T1.5) — única implementação, partilhada
// com a Carol (specs/formulas-checklist.md Fase E, P0-3 finalmente
// resolvido: o coach-chat tinha uma janela 8/29 dias diferente desta,
// unificadas nesta migração na janela exata de 7/28 dias que já era esta).
export function calculateACWR(runs, today = todayISO()) {
  try {
    const { acuteKm, chronicWeeklyKm, ratio, status, hasEnoughData, historyWeeks } = computeRunAcwr(runs, today);
    const color = ACWR_STATUS_COLOR[status] || ACWR_STATUS_COLOR.unknown;
    return { acuteKm, chronicWeeklyKm, ratio, status, color, hasEnoughData, historyWeeks };
  } catch (e) {
    return { acuteKm: 0, chronicWeeklyKm: 0, ratio: 0, status: 'unknown', color: 'gray', hasEnoughData: false, historyWeeks: 0 };
  }
}

/**
 * Calcula o histórico de ACWR (para as últimas 12 semanas) para apresentar
 * no gráfico. Carga = distância (km) — era duração×RPE até à Fase C, mesma
 * migração de calculateACWR acima (specs/formulas-checklist.md Fase C).
 */
export function calculateACWRHistory(runs, weeksCount = 12) {
  try {
    const now = new Date();
    
    // Gerar as últimas `weeksCount` semanas
    const weeks = [];
    for (let i = weeksCount - 1; i >= 0; i--) {
      const wStart = startOfWeek(subWeeks(now, i), { weekStartsOn: 1 });
      weeks.push({ start: wStart, label: dayLabel(format(wStart, 'yyyy-MM-dd')), load: 0 });
    }

    // Gerar as 3 semanas anteriores para ter base para a Carga Crónica da primeira semana
    const historyWeeks = [];
    for (let i = weeksCount + 2; i >= weeksCount; i--) {
      const wStart = startOfWeek(subWeeks(now, i), { weekStartsOn: 1 });
      historyWeeks.push({ start: wStart, load: 0 });
    }
    
    const allWeeks = [...historyWeeks, ...weeks];

    // Caminhadas fora da carga (runKinds.ts, 2026-10-05).
    runsOnly(runs).forEach(run => {
      const d = parseISO(run.date);
      if (!isValid(d)) return;

      const load = Number(run.distance_km) || 0;

      const wStart = startOfWeek(d, { weekStartsOn: 1 }).getTime();
      const targetWeek = allWeeks.find(w => w.start.getTime() === wStart);
      if (targetWeek) {
        targetWeek.load += load;
      }
    });

    const result = [];
    for (let i = historyWeeks.length; i < allWeeks.length; i++) {
      const acuteLoad = allWeeks[i].load;
      const w1 = allWeeks[i].load;
      const w2 = allWeeks[i-1].load;
      const w3 = allWeeks[i-2].load;
      const w4 = allWeeks[i-3].load;

      const chronicLoad = (w1 + w2 + w3 + w4) / 4;
      const { ratio } = computeAcwr(acuteLoad, chronicLoad);
      // A mesma regra do ACWR de hoje (runAcwr.ts): sem corridas em 3 das 4
      // semanas, o rácio dessa semana não existe — a linha do gráfico fica
      // com um buraco em vez de um pico que só diz "registaste pouco".
      const hasEnoughData = [w1, w2, w3, w4].filter((v) => v > 0).length >= RUN_ACWR_MIN_HISTORY_WEEKS;

      result.push({
        weekLabel: allWeeks[i].label,
        acuteLoad: Math.round(acuteLoad * 10) / 10,
        chronicLoad: Math.round(chronicLoad * 10) / 10,
        ratio: hasEnoughData && ratio !== null ? Math.round(ratio * 100) / 100 : null,
        hasEnoughData,
      });
    }

    return result;
  } catch (e) {
    return [];
  }
}

/**
 * Calcula a distribuição de treino em zonas de intensidade.
 */
// Delega em @formulas/trainingDistribution.ts (T1.5) — única implementação,
// partilhada com a Carol (specs/formulas-checklist.md Fase E).
// A omissão é 'medio', a mesma do servidor PARA A DISTRIBUIÇÃO: coach-chat
// chama computeTrainingDistribution(runs, experienceLevel || "medio") e o
// default de trainingDistribution.ts é 'medio'. (2026-09-26, revisão da Fase
// 0: tinha passado a 'iniciante' por analogia com resolveExperienceLevel de
// racePlanning.ts — mas essa omissão é a da PREVISÃO, não a do 80/20, e o BI
// e a Carol passavam a dar alvos diferentes a quem não tem nível declarado.
// Mudar esta omissão é mudar os três sítios no mesmo commit.)
export function calculateTrainingDistribution(runs, level = 'medio') {
  try {
    return computeTrainingDistribution(runs, level);
  } catch (e) {
    return { lowIntensityPct: 0, highIntensityPct: 0, z1Minutes: 0, z2Minutes: 0, z3Minutes: 0, z4Minutes: 0, z5Minutes: 0, isCompliant: false, targetLowPct: 80 };
  }
}

/**
 * Calcula Pace vs Frequência Cardíaca para gráficos de dispersão.
 */
export function calculatePaceVsHR(runs) {
  try {
    // Eficiência aeróbica é de corrida: uma caminhada (ritmo lento, FC baixa)
    // era um ponto fora da nuvem (runKinds.ts, 2026-10-05).
    return runsOnly(runs).filter(r => r.distance_km > 0 && r.duration_seconds > 0 && r.details?.avg_heart_rate_bpm > 0)
      .map(r => ({
        date: r.date,
        paceSecondsPerKm: r.duration_seconds / r.distance_km,
        avgHR: r.details.avg_heart_rate_bpm,
        label: r.kind || 'Corrida'
      }));
  } catch (e) {
    return [];
  }
}

/**
 * Previsão de tempo/pace para UMA prova (race_events ou rascunho do
 * RunAgenda) — ponto único que resolve nível de experiência e distância
 * equivalente ITRA antes de chamar predictRaceTime, para todos os
 * consumidores (RaceHubView, RunDashboard, insights do Dashboard, semáforo
 * de prontidão) lerem sempre o mesmo número. Antes disto, cada um repetia
 * essa resolução à sua maneira e divergia sem ninguém reparar — foi assim
 * que o gráfico de Evolução VDOT do Dashboard e a "Previsão (VDOT)" do
 * RaceHubView chegaram a mostrar tempos diferentes para a mesma prova.
 */
// Delega em @formulas/racePlanning.ts (T1.5) — única implementação,
// partilhada com a Carol (specs/formulas-checklist.md Fase E).
export function getRacePrediction(race, profile, runs) {
  return sharedGetRacePrediction(race, profile, runs || []);
}

/**
 * Calcula a tendência de VDOT ao longo do tempo.
 * Filtra apenas corridas que qualificam como "time trials" (competição ou treinos de qualidade >= 3km).
 */
// Delega em @formulas/vdotTrend.ts (T1.5) — única implementação, partilhada
// com a Carol (specs/formulas-checklist.md Fase E).
export function getVDOTTrend(runs) {
  try {
    return computeVdotTrend(runs);
  } catch (e) {
    return [];
  }
}

/**
 * Volume-carga (kg) de uma sessão de ginásio: Σ peso × repetições de todas
 * as séries. `workout_session_sets` é o campo real gravado pelo registo
 * (GymRegistration.jsx); `volume_kg` existe como coluna no esquema
 * (migração 20260815155000_gym_advanced_metrics.sql) mas nenhum caminho de
 * gravação alguma vez lá escreveu — ficava sempre NULL. Por isso o KPI
 * "Vol. Carga", o ACWR de ginásio e a Análise Cruzada mostravam sempre 0/
 * "—", mesmo com sessões registadas (ver Visão Geral, cartão Ginásio).
 * Calcular a partir das séries reais evita depender de uma coluna morta e
 * de uma migração de backfill — `volume_kg` fica só como atalho, caso
 * algum dia passe a ser escrito.
 */
// Delega em @formulas/sessionVolumeKg.ts (T1.5) — única implementação,
// partilhada com a Carol (specs/formulas-checklist.md Fase E).
export function sessionVolumeKg(session) {
  return computeSessionVolumeKg(session);
}

/** Gym Analytics */
// Delega em @formulas/volumeLoad.ts (T1.5) — única implementação, partilhada
// com a Carol (specs/formulas-checklist.md Fase E). `todayISO()` (fuso
// local) substitui o `new Date()` impuro do original — ver o comentário em
// relativeDateRange.ts sobre a simplificação para granularidade de dia.
export function calculateVolumeLoad(gymSessions, dateRange) {
  try {
    return computeGymVolumeLoad(gymSessions || [], todayISO(), dateRange);
  } catch (e) {
    return { totalVolumeLoad: 0, weeklyBreakdown: [], acwr: 0, acwrStatus: 'unknown', acwrHasEnoughData: false };
  }
}

// partilhada com a Carol (specs/formulas-checklist.md Fase E).
export function calculateMuscleGroupVolume(gymSessions, dateRange) {
  try {
    return sharedComputeMuscleGroupVolume(gymSessions || [], todayISO(), dateRange);
  } catch (e) {
    return {};
  }
}

/** Body Analytics */

/**
 * Calcula a tendência real de peso com Média Móvel Exponencialmente Ponderada (EWMA).
 * Suaviza o ruído diário (retenção de água, glicogénio) para mostrar a tendência real.
 * @param {Array} bodyAssessments - Avaliações corporais do store.
 * @returns {{ rawPoints, movingAverage, trend, weeklyRate }}
 */
// Delega em @formulas/weightTrend.ts (T1) — a mesma fórmula EWMA α≈0,25
// que a Fase C escolheu como única (era a já usada aqui; coach-chat usava
// média simples de 7 dias e coach-daily-summary regressão de 2 pontos —
// ver specs/formulas-centralizacao.md §5.3, specs/formulas-checklist.md
// Fase C). Esta função só prepara os pontos (filtra/ordena, que é leitura
// de dados, não fórmula) e devolve `rawPoints` a par do resultado — os
// consumidores existentes (gráfico de peso) precisam dos pontos brutos,
// não só da série suavizada.
export function calculateWeightTrend(bodyAssessments) {
  try {
    if (!bodyAssessments || bodyAssessments.length === 0) return null;
    const sorted = [...bodyAssessments]
      .filter(a => a.weight_kg > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length === 0) return null;

    const rawPoints = sorted.map(a => ({ date: a.date, weight: a.weight_kg }));
    const result = computeWeightTrend(rawPoints);
    if (!result) return null;

    return { rawPoints, ...result };
  } catch (e) {
    return null;
  }
}

// Delega em @formulas/compositionTrend.ts (T1.5) — única implementação,
// partilhada com a Carol (specs/formulas-checklist.md Fase E).
export function calculateCompositionTrend(bodyAssessments) {
  try {
    return computeCompositionTrend(bodyAssessments);
  } catch(e) {
    return { dates: [], fatMassKg: [], leanMassKg: [] };
  }
}

/** Nutrition Analytics */

/**
 * Calcula a aderência real às macros usando os dados de refeições.
 * Delega em @formulas/macroAdherence.ts (T1.5) — única implementação,
 * partilhada com a Carol (specs/formulas-checklist.md Fase E, resolve o
 * P0-6 original de uma vez por todas).
 */
export function calculateMacroAdherence(meals, profile, bodyAssessments, dateRange) {
  try {
    return sharedComputeMacroAdherence(meals, profile, bodyAssessments || [], todayISO(), dateRange);
  } catch (e) {
    return null;
  }
}

/**
 * Calcula a Disponibilidade Energética (EA) para deteção de RED-S.
 * EA = (Kcal Ingeridas - Kcal Gasto Exercício) / Massa Magra (kg)
 * Limiar crítico: < 30 kcal/kg FFM/dia
 *
 * Delega em @formulas/energyAvailabilityWindow.ts (T1.5) — única
 * implementação, partilhada com a Carol (specs/formulas-checklist.md Fase
 * E). A limitação de doutrina do denominador (massa magra por BIA) já
 * estava documentada em @formulas/energyAvailability.ts desde a Fase C e
 * continua a aplicar-se — não é resolvida por esta migração de casa.
 */
export function calculateEnergyAvailability(meals, bodyAssessments, runs, gymSessions, dateRange) {
  try {
    return computeEnergyAvailabilityWindow(meals, bodyAssessments || [], runs || [], gymSessions || [], todayISO(), dateRange);
  } catch (e) {
    return { daily: [], average: 0, isAtRisk: false, daysAtRisk: 0, leanMass: 0 };
  }
}

/**
 * Calcula métricas cruzadas entre módulos para a vista holística.
 * Delega em @formulas/crossMetrics.ts (T1.5) — única implementação,
 * partilhada com a Carol (specs/formulas-checklist.md Fase E). `meals` não
 * é usado por este cálculo (nunca foi — mantido no parâmetro só para não
 * quebrar os chamadores existentes).
 */
export function calculateCrossMetrics(runs, gymSessions, meals, bodyAssessments, dateRange) {
  try {
    return computeCrossMetrics(runs, gymSessions, bodyAssessments, todayISO(), dateRange);
  } catch (e) {
    return { weightVsPace: [], gymLoadVsRunRPE: [], combinedACWR: 0 };
  }
}

// 2026-10-04: um alerta de saúde diz de que avaliação vem e deixa de existir
// quando essa avaliação já é velha — "gordura criticamente baixa" sobre uma
// medição de há três meses é um facto de há três meses, não de agora.
const MAX_ASSESSMENT_AGE_DAYS_FOR_ALERT = 30;
// Perda de peso rápida: a mesma recência dos alertas de gordura (30 dias, 2026-10-04,
// Geral). Antes eram 14 dias só aqui, e três avaliações de composição corporal
// podiam alertar enquanto a perda de peso — com a mensagem já a dizer até que
// pesagem vai a janela — calava-se: duas réguas de "ainda é recente" no mesmo
// bloco. A janela da tendência continua a ser de 14 dias, ancorada na última
// pesagem; o que são 30 dias é a idade a partir da qual essa pesagem já não conta.
const MAX_WEIGHING_AGE_DAYS_FOR_RATE_ALERT = MAX_ASSESSMENT_AGE_DAYS_FOR_ALERT;
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** '2026-09-28' → '28 set' (sem ano: o alerta só vale se for recente). */
function fmtDiaMes(iso) {
  const [, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${MESES_CURTOS[m - 1]}`;
}

/** Idade em dias de calendário de uma data ISO face a hoje; NaN se inválida. */
function ageInDays(iso) {
  return Math.round((Date.parse(`${todayISO()}T00:00:00Z`) - Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`)) / 86400000);
}

/** Vírgula decimal pt-PT (toFixed dá ponto). */
function fmtDec(n, casas = 1) {
  return Number(n).toFixed(casas).replace('.', ',');
}

/**
 * Deteta insights proativos do Coach baseados nos limiares da doutrina.
 * Verifica múltiplas dimensões e retorna alertas ordenados por severidade.
 * @param {{ runs, gymSessions, meals, bodyAssessments, raceEvents, coachPlans, coachPlanItems }} data
 * @param {object} profile
 * @returns {Array<{ id, severity, title, message, metric, value, threshold, module }>}
 */
export function detectCoachInsights(dataIn, profile) {
  try {
    const insights = [];
    /* Caminhadas (runKinds.ts, 2026-10-05): fora de tudo o que é corrida —
       carga, 80/20, polimento, viabilidade, previsão. Ficam na lista completa
       (allRuns) só o que é atividade/gasto: o "treinou nesse dia" da adesão,
       a EA e o desgaste das sapatilhas (andar com elas também as gasta). */
    const allRuns = dataIn?.runs || [];
    const data = { ...dataIn, runs: runsOnly(allRuns) };
    // Sem nível declarado, 'medio' — o mesmo que a Carol usa na distribuição
    // 80/20 (ver calculateTrainingDistribution acima).
    const level = profile?.experience_level || 'medio';
    // Sem género declarado, o piso de gordura corporal é o masculino, IGUAL
    // ao do servidor (coach-chat: isFem só com 'F'; coach-daily-summary:
    // isFemale(...) ? 16 : 8). 2026-09-26, revisão da Fase 0: o cliente tinha
    // passado sozinho ao limiar feminino sem género — e um homem sem género
    // declarado com 10-15% (normal num corredor) via no BI um alerta CRÍTICO
    // de RED-S que a Carol e o cartão diário não davam. Se o limiar mais
    // sensível vier a ser a decisão de produto, muda-se nos três sítios de
    // uma vez (idealmente numa regra única em @formulas).
    const gender = normalizeGender(profile?.gender) || 'M';

    // 0. Adesão ao Plano (treinos por registar)
    if (data.coachPlanItems?.length > 0 && data.coachPlans?.length > 0) {
      // Os mesmos treinos falhados do ajuste do plano (missedTrainings.js). Aqui o estado procurado era
      // 'ativo', que a base de dados não tem: o aviso nunca aparecia (2026-12-13).
      const overdueWorkouts = missedTrainings({ ...data, runs: allRuns, lookbackDays: 14 });

      if (overdueWorkouts.length >= 3) {
        insights.push({
          id: 'low_adherence', severity: 'warning',
          title: 'Baixa adesão ao plano',
          message: `Tens ${overdueWorkouts.length} treinos por registar das últimas 2 semanas. O plano atual pode estar desajustado da tua rotina. Avalia se precisas de reduzir o volume.`,
          metric: 'Treinos pendentes', value: overdueWorkouts.length, threshold: 3, module: 'coach'
        });
      }
    }

    // 1. ACWR de Corrida
    if (data.runs?.length > 0) {
      const acwr = calculateACWR(data.runs);
      // O nível vem de acwrInsightId, o mesmo que conta os dias fechados (insightFamilies.js).
      const acwrId = acwrInsightId(acwr);
      if (acwrId === 'acwr_danger') {
        insights.push({
          id: 'acwr_danger', severity: 'critical',
          title: 'Carga de treino perigosa',
          // Até à Fase C isto dizia "ACWR (sRPE)" — o ACWR do frontend usava
          // carga sRPE (min × RPE), grandeza diferente do ACWR em km do
          // backend, e o rótulo evitava que os dois se confundissem no
          // prompt da Carol (P0-3, Fase A). A Fase C unificou os dois em km
          // (specs/formulas-centralizacao.md §5.1) — já não há grandezas
          // distintas para rotular.
          // 2026-10-04: "1,60 vezes acima do habitual" lia-se como se a carga
          // fosse 1,6 vezes ACIMA do habitual (2,6×). É 1,6× o habitual, ou
          // seja, +60%: diz-se das duas maneiras, com vírgula e uma casa.
          message: `A carga desta semana está em ${fmtDec(acwr.ratio, 1)}× o habitual (+${Math.round((acwr.ratio - 1) * 100)}%). Esta semana, o próximo treino forte passa a fácil.`,
          metric: 'ACWR', value: acwr.ratio, threshold: Constants.ACWR_DANGER, module: 'corrida'
        });
      } else if (acwrId === 'acwr_caution') {
        insights.push({
          id: 'acwr_caution', severity: 'warning',
          title: 'Carga de treino elevada',
          message: `O teu ACWR está em ${fmtDec(acwr.ratio, 2)}, na zona de cautela. Monitoriza a fadiga e não aumentes a intensidade.`,
          metric: 'ACWR', value: acwr.ratio, threshold: Constants.ACWR_CAUTION_MAX, module: 'corrida'
        });
      }

      // 2. Distribuição 80/20
      // 2026-10-04 (Geral): sobre as últimas 4 semanas FECHADAS (seg–dom, até ao
      // domingo passado), e a frase diz o intervalo. Antes era sobre TODO o histórico: uma
      // fase de intensidade de há um ano pesava como a de agora, e a frase
      // "estás com X%" apresentava isso como o presente. A semana em curso fica de
      // fora (ainda a meio) — é a mesma régua dos separadores de período.
      // Só o insight muda: a distribuição que a Carol usa (computeTrainingDistribution)
      // não se mexe.
      const lastClosedSunday = addDaysISO(mondayOf(todayISO()), -1);
      const windowStart = addDaysISO(lastClosedSunday, -27);
      const closedRuns = data.runs.filter((r) => {
        const d = String(r?.date || '').slice(0, 10);
        return d >= windowStart && d <= lastClosedSunday;
      });
      // Bug #59 (2026-10-08): duas semanas parado e o alerta saía na mesma, a
      // partir de dois treinos do início da janela — uma percentagem de poucas
      // corridas soltas não é a distribuição do treino. A mesma régua do ACWR:
      // corridas em pelo menos 3 das 4 semanas fechadas.
      const weeksWithRuns = [0, 1, 2, 3].filter((k) => {
        const start = addDaysISO(windowStart, 7 * k);
        const end = addDaysISO(start, 6);
        return closedRuns.some((r) => {
          const d = String(r?.date || '').slice(0, 10);
          return d >= start && d <= end;
        });
      }).length;
      const dist = calculateTrainingDistribution(closedRuns, level);
      const totalMinutes = dist.z1Minutes + dist.z2Minutes + dist.z3Minutes + dist.z4Minutes + dist.z5Minutes;
      if (weeksWithRuns >= 3 && totalMinutes > 60 && !dist.isCompliant && dist.highIntensityPct > 30) {
        insights.push({
          id: 'intensity_imbalance', severity: 'warning',
          title: 'Demasiada intensidade',
          message: `Nas últimas 4 semanas fechadas (${fmtDiaMes(windowStart)} – ${fmtDiaMes(lastClosedSunday)}), ${Math.round(dist.highIntensityPct)}% do tempo foi em intensidade média/alta. O objetivo para o teu nível é no máximo ${Math.round(100 - dist.targetLowPct)}%. Treina mais em Z1/Z2.`,
          metric: '80/20', value: dist.highIntensityPct, threshold: 100 - dist.targetLowPct, module: 'corrida'
        });
      }
    }

    // 3. Composição Corporal — Gordura demasiado baixa
    if (data.bodyAssessments?.length > 0) {
      const byDateDesc = [...data.bodyAssessments].sort((x, y) => String(y.date).localeCompare(String(x.date)));
      /* Alertas de gordura (corporal e visceral): sobre a ÚLTIMA AVALIAÇÃO QUE TEM
         ESSA MÉTRICA, com no máximo 30 dias, e a mensagem diz a data dela
         (2026-10-04, Geral). Antes lia-se a última avaliação à cabeça, fosse o que
         fosse: uma pesagem de hoje só com peso apagava o alerta de uma avaliação
         de bioimpedância de há 10 dias — e, ao contrário, uma pesagem sem gordura
         nunca devia dar "gordura 0". */
      const recentWith = (hasMetric) => {
        const a = byDateDesc.find(hasMetric);
        if (!a) return null;
        const age = ageInDays(a.date);
        return Number.isFinite(age) && age <= MAX_ASSESSMENT_AGE_DAYS_FOR_ALERT ? a : null;
      };
      const bfAssessment = recentWith((a) => a.body_fat_pct != null && Number(a.body_fat_pct) > 0);
      const bfAlarm = gender === 'F' ? Constants.BF_ALARM_WOMEN : Constants.BF_ALARM_MEN;
      if (bfAssessment && bfAssessment.body_fat_pct < bfAlarm) {
        insights.push({
          id: 'bf_low', severity: 'critical',
          title: 'Gordura corporal criticamente baixa',
          message: `Na avaliação de ${fmtDiaMes(bfAssessment.date)}, a tua gordura corporal estava em ${fmtDec(bfAssessment.body_fat_pct, 1).replace(/,0$/, '')}%, abaixo do limiar seguro de ${bfAlarm}%. Risco hormonal e de saúde óssea (RED-S).`,
          metric: 'BF%', value: bfAssessment.body_fat_pct, threshold: bfAlarm, module: 'corpo'
        });
      }

      // Gordura visceral elevada. Delega em @formulas/bodyComposition.ts
      // (T1) — antes só verificava `>= 14` (VISCERAL_FAT_ALERT_MAX), saltando
      // a faixa de alerta 10-13 por completo e sem distinguir "risco
      // elevado" (≥15) do simples "alerta" (10-14) que coach-chat já tinha
      // certo (ver specs/formulas-checklist.md Fase C).
      const visceralAssessment = recentWith((a) => a.visceral_fat != null && Number(a.visceral_fat) > 0);
      const visceralZone = visceralAssessment ? classifyVisceralFat(Number(visceralAssessment.visceral_fat)) : null;
      if (visceralZone === 'high_risk') {
        insights.push({
          id: 'visceral_high', severity: 'critical',
          title: 'Gordura visceral em risco elevado',
          message: `Na avaliação de ${fmtDiaMes(visceralAssessment.date)}, a tua gordura visceral estava em ${visceralAssessment.visceral_fat}, na faixa de risco elevado (≥${VISCERAL_FAT_HIGH_RISK_MIN}, escala Renpho). Risco cardiovascular aumentado.`,
          metric: 'Visceral', value: visceralAssessment.visceral_fat, threshold: VISCERAL_FAT_HIGH_RISK_MIN, module: 'corpo'
        });
      } else if (visceralZone === 'alert') {
        insights.push({
          id: 'visceral_alert', severity: 'warning',
          title: 'Gordura visceral em alerta',
          message: `Na avaliação de ${fmtDiaMes(visceralAssessment.date)}, a tua gordura visceral estava em ${visceralAssessment.visceral_fat}, na faixa de alerta (${VISCERAL_FAT_ALERT_MIN}-${VISCERAL_FAT_HIGH_RISK_MIN - 1}, escala Renpho).`,
          metric: 'Visceral', value: visceralAssessment.visceral_fat, threshold: VISCERAL_FAT_ALERT_MIN, module: 'corpo'
        });
      }

      // Perda de peso rápida demais — delega em @formulas/weightLossRate.ts
      // (T1), já correta aqui (só mudou de casa, specs/formulas-checklist.md
      // Fase C). Distinto de propósito do "Sinal #1" do coach-chat (queda
      // súbita >1,5-2% em 48-72h, Bloco 5 #11) — este é o ritmo sustentado
      // de défice calórico (Bloco 4.2 #3), não um sinal agudo.
      // 2026-10-04 (O4/C1): só com o contrato de weightTrend a dar a tendência
      // como suficiente (≥3 pesagens em ≥10 dias → declive por dia × 7). Antes
      // o "kg/semana" era a diferença bruta entre 2 pontos (2 pesagens com 3
      // dias de intervalo e −0,6 kg davam "0,6 kg/semana") e o alerta disparava
      // com isso; sem dados que cheguem, não há alerta.
      const weightTrend = calculateWeightTrend(data.bodyAssessments);
      // Revisão 2026-10-04: a janela da tendência acaba na ÚLTIMA PESAGEM, não
      // em hoje — sem porta de recência, 3 pesagens de há 3 meses davam "nas
      // últimas duas semanas estás a perder…". Agora só alerta com a última
      // pesagem de há ≤30 dias (como os alertas de gordura), e o texto diz até
      // que pesagem vai a janela.
      const lastWeighingOfTrend = weightTrend?.rawPoints?.[weightTrend.rawPoints.length - 1];
      const lastWeighingAge = lastWeighingOfTrend ? ageInDays(lastWeighingOfTrend.date) : NaN;
      if (weightTrend && weightTrend.sufficient === true && weightTrend.weeklyRate != null
          && Number.isFinite(lastWeighingAge) && lastWeighingAge <= MAX_WEIGHING_AGE_DAYS_FOR_RATE_ALERT) {
        const currentWeight = lastWeighingOfTrend?.weight || 70;
        const rate = assessWeightLossRate(weightTrend.weeklyRate, currentWeight, level);
        if (rate && rate.isTooFast) {
          insights.push({
            id: 'weight_loss_fast', severity: 'warning',
            title: 'Perda de peso demasiado rápida',
            message: `Nas duas semanas até à pesagem de ${fmtDiaMes(lastWeighingOfTrend.date)} estás a perder ~${fmtDec(Math.abs(weightTrend.weeklyRate), 1)} kg/semana (${fmtDec(rate.lossPct, 1)}% do peso). O máximo seguro para o teu nível é ${fmtDec(rate.maxPct, 1).replace(/,0$/, '')}%.`,
            metric: 'Peso', value: rate.lossPct, threshold: rate.maxPct, module: 'corpo'
          });
        }
      }
    }

    // 4. Disponibilidade Energética (RED-S)
    // 2026-10-04 (revisão no browser): a média ia em cru para a frase —
    // "19.8 kcal/kg FFM" com ponto, ao lado do pilar da Nutrição com "23,8".
    // Agora sai com vírgula decimal (fmtDec), como o resto da app.
    if (data.meals?.length > 0 && data.bodyAssessments?.length > 0) {
      const ea = calculateEnergyAvailability(data.meals, data.bodyAssessments, allRuns, data.gymSessions || [], 'semana');
      // As duas frases aprovadas pelo Rui (2026-12-22): a da média e a dos dias.
      const fraseDaMedia = (e) => `Esta semana ficaram-te em média ${Math.round(e.average) === Constants.EA_CRITICAL ? fmtDec(e.average, 1) : Math.round(e.average)} kcal por quilo de massa magra, e o mínimo é ${Constants.EA_CRITICAL}. A manter-se, pode afetar as hormonas e os ossos. Come mais, sobretudo nos dias de treino.`;
      const fraseDosDias = (e) => `Em ${e.daysAtRisk} dias desta semana comeste menos de ${Constants.EA_CRITICAL} kcal por quilo de massa magra, que é o mínimo. A repetir-se, pode afetar as hormonas e os ossos. Come mais nesses dias, sobretudo se treinas.`;
      // O nível vem de eaInsightId, o mesmo que conta os dias fechados (insightFamilies.js).
      const eaId = eaInsightId(ea);
      if (eaId === 'reds_risk') {
        insights.push({
          id: 'reds_risk', severity: 'critical',
          // Frases aprovadas pelo Rui (2026-12-22). À unidade; com uma casa se a unidade der o próprio mínimo.
          title: 'Estás a comer pouco para o que treinas',
          /* O alerta dispara com os dias abaixo do mínimo, não com a média (revisão 2 da 19.ª, médio 2): com
             a média no mínimo ou acima, a frase da média contradizia-se. Para esse caso, a frase dos dias,
             aprovada pelo Rui em 2026-12-22. O alerta nunca se cala. */
          message: ea.average < Constants.EA_CRITICAL ? fraseDaMedia(ea) : fraseDosDias(ea),
          metric: 'EA', value: ea.average, threshold: Constants.EA_CRITICAL, module: 'nutricao'
        });
      } else if (eaId === 'ea_low') {
        /* De 2 a 4 dias abaixo do mínimo, com a média também abaixo (20.ª crítica, P1 3): dizia «entre 30 e
           45. Aceitável a curto prazo». Aviso (não o alerta, que pede 5 dias), com a frase aprovada: a da
           média, ou a dos dias quando a média não diz nada (≤ 0). */
        insights.push({
          id: 'ea_low', severity: 'warning',
          title: 'Estás a comer pouco para o que treinas',
          message: ea.average > 0 ? fraseDaMedia(ea) : fraseDosDias(ea),
          metric: 'EA', value: ea.average, threshold: Constants.EA_CRITICAL, module: 'nutricao'
        });
      } else if (eaId === 'ea_subclinical') {
        /* Só com a média entre 30 e 45. Frase aprovada pelo Rui (2026-12-23): à unidade, com uma casa se a
           unidade der o próprio mínimo ou o próprio 45. Com a média exatamente no mínimo, «acima do mínimo»
           seria falso: sai a frase dos dias. */
        const r = Math.round(ea.average);
        const media = r === Constants.EA_CRITICAL || r === Constants.EA_OPTIMAL ? fmtDec(ea.average, 1) : r;
        insights.push({
          id: 'ea_subclinical', severity: 'info',
          title: ea.average === Constants.EA_CRITICAL ? 'Estás a comer pouco para o que treinas' : 'Comeste um pouco menos do que precisas',
          message: ea.average === Constants.EA_CRITICAL ? fraseDosDias(ea)
            : `Esta semana ficaram-te em média ${media} kcal por quilo de massa magra. Está acima do mínimo, que é ${Constants.EA_CRITICAL}, mas abaixo das ${Constants.EA_OPTIMAL} que o treino pede. Junta um pouco mais nos dias de treino.`,
          metric: 'EA', value: ea.average, threshold: Constants.EA_OPTIMAL, module: 'nutricao'
        });
      }
    }

    // 5. Marcos de Preparação e Volume para Provas Futuras
    if (data.raceEvents?.length > 0) {
      const now = new Date();
      // Acabada a prova de hoje, com outra amanhã, a leitura passa à véspera dela: sem isto ficava o
      // «Parte com calma» da de hoje depois da meta (5.ª crítica, P1).
      const futureRaces = withoutRaceDoneToday(data.raceEvents, data.runs, now)
        .filter(r => r.status === 'agendada' && (isAfter(parseISO(r.date), now) || format(parseISO(r.date), 'yyyy-MM-dd') === format(now, 'yyyy-MM-dd')))
        .sort((a, b) => a.date.localeCompare(b.date));

      if (futureRaces.length > 0) {
        // 2026-09-26 (Fase 0 do Troféu): a "Reta Final" seguia sempre a
        // próxima prova por DATA — uma prova de treino (race_priority 'c')
        // marcada para amanhã escondia a maratona-objetivo de daqui a 10
        // dias, que é a que precisa mesmo do aviso de tapering. Quando há
        // uma PRINCIPAL no futuro, é ela que conta; sem nenhuma principal,
        // mantém-se a mais próxima por data (comportamento anterior). A régua
        // é a de @formulas/mainRace.ts (focusRace), a mesma do servidor —
        // incluindo race_priority em falta contar como 'a', o default da
        // coluna (revisão da Fase 0: antes reimplementava-se aqui à mão).
        const next = focusRace(futureRaces, format(now, 'yyyy-MM-dd')) || futureRaces[0];
        const raceDate = parseISO(next.date);
        // Em DIAS DE CALENDÁRIO: differenceInDays truncava as horas, e na
        // véspera às 10h (14 h para a meia-noite da prova) dava 0 — "Chegou
        // o grande dia" aparecia um dia antes (bug relatado 2026-09-12).
        const daysLeft = Math.max(0, differenceInCalendarDays(raceDate, now));
        const dist = Number(next.distance_km) || 10;
        // Só a distância registada entra no texto — o 10 acima é um recurso
        // de cálculo, e dito ao atleta inventava "(10 km)" (revisão de 2026-09-26).
        const distLabel = formatDistanceKm(next.distance_km);
        const raceName = next.name || 'a prova';
        const priority = next.race_priority || 'a';
        const todayStr = format(now, 'yyyy-MM-dd');
        const faltam = (n) => (n === 1 ? 'Falta 1 dia' : `Faltam ${n} dias`);
        // A mesma cascata do hub (raceTimes.targetLine): a coluna numérica,
        // e o texto livre da agenda como recurso.
        const targetSeconds = Number(next.target_time_seconds) > 0
          ? Number(next.target_time_seconds)
          : (parseDurationToSeconds(next.target_time) || 0);
        // Usado no ramo de Tapering abaixo — calculado aqui para não
        // repetir a chamada (resolveExperienceLevel/getTaperDays são
        // baratas, mas uma só chamada é mais claro que duas).
        const taperDaysForNext = getTaperDays(dist, priority, resolveExperienceLevel(next, profile), next.race_type || 'estrada');

        // 5a. Marcos Temporais da Preparação (Timeline da Prova)
        if (daysLeft === 0) {
          // Sem objetivo nem previsão não há plano km a km no hub — a mesma
          // régua (buildRacePacingPlan) que o hub e o CarolCard usam.
          const prediction = getRacePrediction(next, profile, data.runs || []);
          const pacingPlan = buildRacePacingPlan({
            distanceKm: next.distance_km,
            raceType: next.race_type,
            targetSeconds: targetSeconds > 0 ? targetSeconds : null,
            predictedSeconds: Number(prediction?.predictedSeconds) > 0 ? Math.round(prediction.predictedSeconds) : null,
          });
          insights.push({
            id: `race_day_${next.id || 'next'}`,
            severity: 'info',
            title: `Dia da prova: ${raceName}`,
            message: `Hoje é dia de prova${next.name ? `: ${next.name}` : ''}. Parte com calma: a primeira metade é para guardar.${pacingPlan ? ' O plano km a km está no hub da prova.' : ''}`,
            metric: 'Prova', value: 'hoje', threshold: 0, module: 'corrida'
          });
        } else if (daysLeft >= 1 && daysLeft <= 7) {
          // Prova C é treino: nem o destaque nem o polimento de uma A/B. Numa
          // B o polimento só cobre os últimos dias (getTaperDays).
          const polimento = priority !== 'c' && daysLeft <= taperDaysForNext
            ? ' Esta semana é polimento: menos quilómetros e nada de novo.'
            : '';
          insights.push({
            id: `race_final_week_${next.id || 'next'}`,
            severity: priority === 'c' ? 'info' : 'warning',
            title: `Reta final: ${raceName}`,
            message: `${faltam(daysLeft)} para ${raceName}${distLabel ? ` (${distLabel})` : ''}.${polimento}`,
            metric: 'Prova', value: daysLeft, threshold: 7, module: 'corrida'
          });
        } else if (daysLeft >= 8 && daysLeft <= taperDaysForNext) {
          // Limiar delega em @formulas/taper.ts (T1) — eram 3 limiares fixos
          // em km (35/15) que nem batiam com categorizeDistance e ignoravam
          // nível/prioridade por completo (ver specs/formulas-checklist.md
          // Fase C). daysLeft 1-7 fica coberto pelo ramo "Reta Final" acima,
          // por isso o limiar inferior aqui mantém-se em 8.
          // Sem corridas nas últimas 3 semanas não há carga que desça.
          const desde = format(subDays(now, 21), 'yyyy-MM-dd');
          const correuNoBloco = (data.runs || []).some((r) => {
            const d = String(r?.date || '').slice(0, 10);
            return d > desde && d <= todayStr;
          });
          insights.push({
            id: `race_tapering_${next.id || 'next'}`,
            severity: 'info',
            title: `Fase de polimento (tapering): ${raceName}`,
            message: `Faltam ${daysLeft} dias para ${raceName}: começou o polimento.${correuNoBloco ? ' O volume desce a partir daqui.' : ''}`,
            metric: 'Tapering', value: daysLeft, threshold: taperDaysForNext, module: 'corrida'
          });
        } else {
          // O início real do ciclo é o do hub (racePlanEngine): pela
          // distância, um avançado a 100 dias de uma maratona recebia
          // "Arranque" já na semana 10 do plano (revisão de 2026-09-26).
          // Comprimido, nem são totalWeeks semanas nem começa pela base.
          const plan = calculateRaceTrainingPlan({ race: next, profile: profile || {}, runs: data.runs || [], todayISO: todayStr });
          if (!plan.isCompressed && plan.daysToStart <= 0 && plan.daysToStart >= -6) {
            insights.push({
              id: `race_cycle_start_${next.id || 'next'}`,
              severity: 'info',
              title: `Início da preparação: ${raceName}`,
              message: `O ciclo para ${raceName} começa esta semana: ${plan.totalWeeks} semanas, a começar pela base.`,
              metric: 'Ciclo', value: daysLeft, threshold: plan.totalWeeks * 7, module: 'corrida'
            });
          }
        }

        // 5b. Avaliação Tática Completa (Viabilidade + Ritmo)
        if (data.runs?.length > 0) {
          const weeklyVol = knownRecentWeeklyVolume(data.runs, format(now, 'yyyy-MM-dd'));
          const expLevel = resolveExperienceLevel(next, profile);
          // dist em bruto para semanas de preparação e viabilidade — as
          // tabelas MIN_PREP_WEEKS/MIN_VOLUME_KM não têm categoria de trail
          // própria, e usar o equivalente ITRA cria um "penhasco" de
          // categoria por poucos km de D+ convertido (ver racePlanEngine.js).
          const totalWeeks = getRecommendedPrepWeeks(dist, expLevel);
          // effectiveStartISO/effectiveWeeksAvailable tratam o caso da prova
          // ter sido registada depois do início ideal do macrociclo — usar
          // sempre totalWeeks quando "em curso" fabricava semanas de
          // preparação que nunca existiram e escondia 'tempo_insuficiente'
          // num ciclo comprimido (bug relatado 2026-08-29, ver
          // racePlanEngine.js e specs/formulas-checklist.md P0-7).
          const { effectiveStartISO, effectiveWeeksAvailable } = computeEffectivePrepStart(next.date, totalWeeks, next.created_at || null);
          const inProgress = effectiveStartISO <= format(now, 'yyyy-MM-dd');
          const prepWeeksForViability = inProgress ? effectiveWeeksAvailable : Math.floor(daysLeft / 7);

          const viability = assessRaceViability({
            distanceKm: dist,
            experienceLevel: expLevel,
            weeksToRace: prepWeeksForViability,
            weeklyVolumeKm: weeklyVol,
            racePriority: next.race_priority || 'a',
          });

          // getRacePrediction já resolve nível (prioriza next.experience_level,
          // não só o do perfil) e distância equivalente ITRA — ponto único,
          // mesmo usado em RaceHubView/RunDashboard, para não voltar a
          // divergir por cada chamador repetir a lógica à sua maneira.
          const prediction = getRacePrediction(next, profile, data.runs);
          const predictedPaceReal = prediction.predictedPaceReal;
          const targetPace = next.target_pace_seconds_per_km;

          /* Dentro do polimento (e no próprio dia) já não se mexe na carga nem na distância (20.ª crítica,
             P1 4): «Recomendo-te aumentar a carga» na véspera. A mesma guarda do calendário apertado, abaixo. */
          const antesDoPolimento = daysLeft > taperDaysForNext;
          const kmTexto = (n) => `${Number.isInteger(Number(n)) ? Number(n) : fmtDec(n, 1)}\u00a0km`;
          if (viability.flags.includes('ultra_para_iniciante')) {
            if (antesDoPolimento) insights.push({
              id: `race_tactic_ultra_${next.id || 'next'}`, severity: 'critical',
              title: 'Risco elevado: ultra-trail',
              message: `Falta-te histórico de corrida de fundo (maratona) para suportar as cargas de uma Ultra. Recomendo-te reduzir a distância para evitar sobrecargas articulares.`,
              metric: 'Viabilidade', value: 0, threshold: 0, module: 'corrida'
            });
          } else if (viability.flags.includes('tempo_insuficiente')) {
            // Dentro do polimento (e no próprio dia) já não há preparação
            // para encurtar — "o plano fica na adaptação" contradizia o
            // "começou o polimento" do insight ao lado.
            if (daysLeft > taperDaysForNext) {
              // Semanas só quando são certas: arredondar para baixo dava
              // "Falta 1 semana" aos 13 dias, ao lado de "Faltam 13 dias".
              const quanto = daysLeft >= 14 && daysLeft % 7 === 0 ? `Faltam ${daysLeft / 7} semanas` : faltam(daysLeft);
              // Sem objetivo de tempo não há expectativa nenhuma a baixar.
              const temObjetivo = targetSeconds > 0 || Number(next.target_pace_seconds_per_km) > 0;
              insights.push({
                id: `race_tactic_time_${next.id || 'next'}`, severity: 'warning',
                title: `Calendário apertado: ${raceName}`,
                message: `${quanto} para ${distLabel || raceName}, menos do que a distância pede. O plano fica na adaptação${temObjetivo ? ', e o objetivo de tempo tem de baixar' : ''}.`,
                metric: 'Tempo', value: daysLeft, threshold: 0, module: 'corrida'
              });
            }
          } else if (viability.flags.includes('volume_insuficiente')) {
            if (antesDoPolimento) insights.push({
              id: `race_volume_${next.id || 'next'}`, severity: 'warning',
              title: `Volume de treino insuficiente: ${raceName}`,
              message: `O teu volume semanal médio (${kmTexto(weeklyVol)}) não suporta em segurança a distância de ${kmTexto(dist)}. Recomendo-te aumentar a carga gradualmente (regra dos 10%/semana) ou rever a distância.`,
              metric: 'Volume', value: weeklyVol, threshold: 0, module: 'corrida', raceId: next.id || null
            });
          } else if (targetPace && predictedPaceReal > 0) {
            const paceDiffPct = (predictedPaceReal - targetPace) / targetPace;
            if (paceDiffPct > 0.10) {
              insights.push({
                id: `race_tactic_pace_${next.id || 'next'}`, severity: 'warning',
                title: `Ritmo-alvo irrealista: ${raceName}`,
                message: `O teu alvo de ritmo é excessivamente otimista face ao teu VDOT atual. Aviso-te desde já: manter esse ritmo vai causar quebra a meio da prova. Recalcula o alvo.`,
                metric: 'Pace', value: predictedPaceReal, threshold: targetPace, module: 'corrida'
              });
            }
          }
        }
      }
    }

    // 6. Desgaste das sapatilhas
    // Correr com a entressola gasta aumenta o risco de lesão. O limiar é por
    // par e já vem ajustado ao peso do atleta (ver utils/shoes.js); aqui só
    // se escolhe o par mais gasto — avisar sobre três pares ao mesmo tempo
    // enterrava os outros insights.
    // As sapatilhas têm interruptor (v1 lite): desligadas, sem o aviso do desgaste.
    if (isFeatureOn('shoes') && data.shoes?.length > 0) {
      const [worst] = shoesNeedingAttention(data.shoes, allRuns, profile?.weight_kg);
      // 'atencao' (75%) fica de fora de propósito: dá para o armário mostrar
      // a barra a amarelo, mas não chega para ocupar um insight do Coach.
      if (worst && worst.wear.level !== 'atencao') {
        const excedida = worst.wear.level === 'excedida';
        insights.push({
          id: `shoe_wear_${worst.shoe.id}`,
          severity: excedida ? 'warning' : 'info',
          title: excedida ? 'Sapatilhas fora de prazo' : 'Sapatilhas perto do fim',
          message: excedida
            ? `As ${shoeLabel(worst.shoe)} já levam ${String(worst.wear.km).replace('.', ',')} km: passaste os ${worst.wear.lifespanKm} km de vida útil estimada para o teu peso. A entressola já não absorve como devia; trocar de par é das formas mais baratas de evitar uma lesão.`
            : `As ${shoeLabel(worst.shoe)} vão em ${String(worst.wear.km).replace('.', ',')} km dos ~${worst.wear.lifespanKm} km estimados para o teu peso. Faltam cerca de ${String(worst.wear.remainingKm).replace('.', ',')} km. Compra já o par seguinte, para o amaciares antes de estas acabarem.`,
          metric: 'Km das sapatilhas', value: worst.wear.km, threshold: worst.wear.lifespanKm, module: 'corrida'
        });
      }
    }

    // Ordenar por severidade: critical > warning > info
    const severityOrder = { critical: 0, warning: 1, info: 2 };
    // Perfil de carga (2026-11-09): os avisos de carga e de volume da prova que manda seguem um só
    // estado (utils/loadProfileState.js) — nunca os dois juntos; em conflito, o cartão das duas opções.
    const loadState = loadStateFor({ raceEvents: dataIn?.raceEvents, runs: allRuns, coachPlans: dataIn?.coachPlans, coachPlanItems: dataIn?.coachPlanItems, profile, todayISO: todayISO() });
    const shown = [...filterLoadInsights(insights, loadState)];
    insights.length = 0;
    insights.push(...shown);
    insights.sort((a, b) => (severityOrder[a.severity] ?? 3) - (severityOrder[b.severity] ?? 3));

    return insights;
  } catch (e) {
    return [];
  }
}

/**
 * Índice de Prontidão — composto de 3 pilares (sempre) + o de carga (só com
 * histórico de corrida) + 1 pilar tático (só com prova agendada) + o
 * check-in de hoje, quando existe (`dailyCheckins`
 * do store; só se usa a linha de hoje). Delega em @formulas/readinessIndex.ts (T1.5) —
 * única implementação, partilhada com a Carol (specs/formulas-checklist.md
 * Fase E, o gap original que motivou toda a fase).
 */
export function calculateReadinessIndex(runs, meals, bodyAssessments, gymSessions, profile, nextRace = null, dailyCheckins = [], trainingToday = undefined, goalHistory = null) {
  try {
    const today = todayISO();
    const todayCheckin = (dailyCheckins || []).find((c) => c?.date === today) || null;
    // O objetivo calórico de CADA dia (2026-11-02, como o servidor — dev-back 197683ee): um dia
    // completo ou parcial julga-se com o objetivo desse dia, não com o de hoje.
    const calorieGoalFor = calorieGoalResolver(goalHistory || [], profile, today);
    return sharedComputeReadinessIndex(runs || [], meals || [], bodyAssessments || [], gymSessions || [], profile, today, nextRace, todayCheckin, trainingToday, calorieGoalFor);
  } catch (e) {
    return { score: 0, pillars: [], level: 'low', calibrating: true };
  }
}
