import { create } from 'zustand';
import { supabase, invokeEdgeFunctionWithTimeout } from '../lib/supabase';
import { planAcceptanceMode, closeOldBlock, isTrainingPlan, doneItemKeys } from '../utils/planAcceptance';
import { planPartsOf } from '../utils/planContinuation';
import { isRacePlanItem } from '../utils/homeModels';
import { isMealsPlan, overlaps, MEALS_PLAN_SUMMARY } from '../utils/planMeals';
import { isMealOnlyItem } from '@formulas/mealSuggestions.ts';
import { absorbMeals, acceptMeals, carryMeals, dropKept } from './planMealsFlow';
import { quotaNotice } from '../utils/quotaNotice';
import { clearAllDrafts, purgeUnscopedDrafts } from '../utils/draftScope';
import { clearTechniqueAdvice } from '../utils/techniqueAdvice';
import { todayISO, lisbonTodayISO, addDaysISO } from '../lib/utils';
import { markOnboardingDoneLocally } from '../utils/onboarding';
import { newCheckinAlarms, interventionReasonFor, mergeCheckin, readCheckinReason, checkinReasonNow } from '../utils/checkin';
import { TABELAS_POLICY_VERSION } from '../utils/percentile';
import { RACE_BALANCE_CACHE_PREFIX } from '../utils/coachProactive';
import { isDesignV2 } from '../utils/designV2';
import { isGoalsIntervention } from '@formulas/goalsIntervention.ts';
import { INTERVENTION_OUTCOME, INTERVENTION_ORIGIN } from '@formulas/interventionOutcomes.ts';
import { createCupSlice, CUP_EMPTY } from './cupSlice';
import { createFeatureFlagsSlice } from './featureFlagsSlice';
import { loadProfileUpdate } from '../utils/loadProfileState';
import { accountGuard, accountIdOf } from '../utils/accountId';
import { looseRaceRun } from '../utils/raceLooseRun';
import { raceOfDay } from '../utils/raceDayPhase';
import { adoptOldSilences, releasePassedInsights, silenceFor } from '../utils/insightState';

/* As respostas a propostas de plano em curso: planId → { accept, user, at, promise, expire } (ver
   answerPlan). O ecrã lê-as em `planAnswering`. */
const planAnswers = new Map();
const PLAN_ANSWER_MAX_MS = 60000;
/* As respostas que aqui acabaram em 'falhou' ou 'a_meio' (`answerKey`) já com a escrita que as grava
   enviada: podem ter ficado gravadas sem se saber. A repetição que as encontra feitas é a primeira a saber disso, e vem sem `already`. */
const lostAnswers = new Set();
const answerKey = (user, planId, accept) => JSON.stringify([user, planId, accept]);
/** A conta mudou: as respostas das outras contas acabam já, e a trava delas sai. */
const dropPlanAnswers = (userId) => {
  [...planAnswers.values()].filter((e) => e.user !== userId).forEach((e) => e.expire());
  lostAnswers.clear();
};
/* A ordem das releituras dos planos (revisão de cfd45c37; revista na de 04d2c65d): uma releitura antiga que chegava
   depois da resposta voltava a pôr o plano em «proposto». Conta-se cada pedido e guarda-se a última que ESCREVEU:
   - uma pedida antes dela não escreve e devolve o que essa escrita trouxe (nunca espera por uma posterior: se essa
     falhasse ou ficasse pendurada, a folha dizia «Plano aceite» com o store em «proposto», ou ficava em «A guardar…»);
   - uma pedida antes de uma resposta confirmada também não escreve (devolve null). A marca põe-se só com a escrita da
     resposta confirmada, nas releituras da própria resposta (`depoisDaResposta`): uma resposta que falha, ou um
     segundo answerPlan igual, não deita fora uma releitura legítima. */
const releiturasDosPlanos = { pedidas: 0, antesDaResposta: 0, escrita: { seq: 0, plans: null } };

/* O que ficou de uma resposta a uma proposta (answerPlan). */
const PLAN_ANSWER = Object.freeze({
  ACEITE: 'aceite', // está no plano, por este pedido ou por outro
  RECUSADA: 'recusada', // recusada, ou já não está ativa
  FALHOU: 'falhou', // nada mudou no plano: a proposta continua à espera
  A_MEIO: 'a_meio', // o aceite começou e não acabou: só aceitar outra vez o acaba
  PARTES: 'partes', // nada mudou: o plano tem outras partes, que o ecrã ainda não mostrou
});
/* Outro aparelho mudou a proposta entre ler e escrever: lê-se tudo outra vez. */
const PLAN_CHANGED = Object.freeze({ again: true });

/* Um objeto guardado neste telemóvel. Lê-se ao criar o store: um JSON cortado a meio impedia a app de arrancar. */
const readStoredObject = (key) => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
};

const getInitialDashboardTab = () => {
  try {
    const saved = localStorage.getItem('ironcoach_last_module');
    if (['hub', 'corrida', 'ginasio', 'nutricao', 'corpo', 'holistica'].includes(saved)) {
      return saved;
    }
  } catch (err) {
    // ignore
  }
  return 'hub';
};

// ── Paginação do carregamento (F4, 2026-10-04) ───────────────────────────
/* O PostgREST corta cada resposta em max_rows (1000 no projeto): quem tem mais
   de 1000 refeições (~6-7 meses) ou registos de água perdia as mais antigas
   SEM aviso. fetchAllPaged lê página a página com .range() até vir uma página
   curta.
   - `queryBuilderFactory` devolve um builder NOVO a cada chamada (um builder do
     supabase-js não se reutiliza depois de executado) já com select/eq/order.
     A ordem tem de ser total — desempate por `id` ao fim (nas refeições, antes
     dele `created_at`, para a ordem dentro do dia seguir a de registo) —,
     senão linhas com a mesma data podiam repetir-se ou faltar entre páginas.
   - O limite conta linhas do recurso principal: workout_sessions com os sets
     embutidos pagina por sessões, não por sets.
   - Mesmo contrato de erro do pedido simples: { data, error }. Um erro em
     qualquer página devolve { data: null, error } — nunca uma lista a meio
     (o carregamento não escreve em erro e fica o que já lá estava).
   - Se outra linha entrar entre duas páginas (o offset desliza), uma linha
     pode vir duas vezes: deduplica-se por `id`.
   - Pressuposto: pageSize <= max_rows do servidor; uma página curta é o fim. */
export const FETCH_PAGE_SIZE = 1000;
/* A troca do treino forte da véspera (14.ª crítica, P1): a ativação pré-prova, 25 min. */
const EASE_PATCH = Object.freeze({ training_type: 'ativacao', target_distance_km: null, target_duration_min: 25, notes: null, prescription: null });

const FETCH_MAX_PAGES = 200; // trava de segurança: 200 mil linhas

export async function fetchAllPaged(queryBuilderFactory, pageSize = FETCH_PAGE_SIZE) {
  const all = [];
  const seen = new Set();
  for (let page = 0; page < FETCH_MAX_PAGES; page += 1) {
    const from = page * pageSize;
    const { data, error } = await queryBuilderFactory().range(from, from + pageSize - 1);
    if (error) return { data: null, error };
    const rows = data || [];
    for (const row of rows) {
      const id = row?.id;
      if (id !== undefined && id !== null) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      all.push(row);
    }
    if (rows.length < pageSize) break;
  }
  return { data: all, error: null };
}

// ── Partilha estrutural no carregamento (2026-10-04) ─────────────────────
/* Numa recarga sem alterações (voltar à app) cada fatia chega como arrays e
   objetos novos, e a cache de vistas da Evolução (impressão digital por
   referência, numa WeakMap) invalidava tudo. Aqui, uma fatia cujo conteúdo é
   igual à que já está no store mantém a referência anterior.
   Sem JSON.stringify e SEM comparação profunda dos dados pesados (revisão
   2026-10-04): por linha compara-se o id (sai logo à primeira diferença) e as
   colunas escalares do nível de topo. Os recursos embutidos (meal_items,
   workout_session_sets: arrays de objetos com id) comparam-se só por
   comprimento, ids e updated_at — são escritos uma vez pela Edge Function e
   não se editam no sítio. O que sobra (colunas jsonb) compara-se por valor.
   O custo tem um teto REAL: um orçamento POR FATIA (SAME_SLICE_BUDGET) que
   desconta cada folha, cada chave e cada elemento. Se acabar, a fatia conta
   como «diferente» — falha segura (referência nova, como antes desta
   otimização), nunca partilha uma fatia que mudou. Consequência assumida: um
   histórico enorme (> ~100 mil comparações, ordem de 2000 refeições) perde a
   partilha, mas nunca paga mais do que o teto. */
const SAME_SLICE_BUDGET = 100000;

function sameValue(a, b, budget) {
  if (--budget.n < 0) return false;
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return a !== a && b !== b; // NaN
  }
  const arrA = Array.isArray(a);
  if (arrA !== Array.isArray(b)) return false;
  if (arrA) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!sameValue(a[i], b[i], budget)) return false;
    return true;
  }
  let nA = 0;
  for (const k in a) {
    nA += 1;
    if (!(k in b) || !sameValue(a[k], b[k], budget)) return false;
  }
  let nB = 0;
  for (const _k in b) nB += 1; // eslint-disable-line no-unused-vars
  budget.n -= nA + nB;
  return nA === nB && budget.n >= 0;
}

// Uma coluna do nível de topo: escalar (===), recurso embutido (comprimento +
// ids + updated_at) ou, no resto, comparação por valor sob o orçamento.
// Atenção (revisão pré-deploy de 2026-10-04): o atalho id + updated_at nos
// recursos embutidos assume que não se editam no sítio. O analyze-meal faz
// UPDATE de meal_items por id ao responder às perguntas da Carol; hoje fica
// certo só porque o mesmo pedido muda meals.carol_questions (comparado por
// valor). Uma nova edição no sítio de linhas embutidas tem de mexer numa
// coluna de topo da linha-mãe, ou os totais ficam com a referência antiga.
function sameColumn(a, b, budget) {
  if (--budget.n < 0) return false;
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      const x = a[i];
      const y = b[i];
      if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && 'id' in x) {
        budget.n -= 2;
        if (budget.n < 0 || x.id !== y.id || x.updated_at !== y.updated_at) return false;
      } else if (!sameValue(x, y, budget)) return false;
    }
    return true;
  }
  return sameValue(a, b, budget);
}

export function sameRow(a, b, budget = { n: SAME_SLICE_BUDGET }) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if ('id' in a && a.id !== b.id) return false;
  let nA = 0;
  for (const k in a) {
    nA += 1;
    if (!(k in b) || !sameColumn(a[k], b[k], budget)) return false;
  }
  let nB = 0;
  for (const _k in b) nB += 1; // eslint-disable-line no-unused-vars
  budget.n -= nB;
  return nA === nB && budget.n >= 0;
}

// O orçamento é da lista inteira (por fatia), não de cada linha.
export function sameList(a, b, budget = { n: SAME_SLICE_BUDGET }) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (!sameRow(a[i], b[i], budget)) return false;
  return true;
}

/** Fatias do store que se partilham: listas de linhas e objetos únicos de BD
 *  (o profile compara-se campo a campo, o que sameRow já faz). `shoes`,
 *  `raceEvents`… são linhas simples; `impressions` não é uma fatia de dados
 *  (escreve conjuntos) e fica de fora. */
const SHARED_LIST_KEYS = ['meals', 'runs', 'gymSessions', 'bodyAssessments', 'waterLogs', 'coachMessages', 'raceEvents',
  'coachPlans', 'coachGoalProposals', 'coachPlanItems', 'shoes', 'dailyCheckins', 'percentileSnapshots', 'leaderboardEntries', 'goalHistory'];
const SHARED_ROW_KEYS = ['profile', 'dailySummary'];

/** Devolve `patch` com as fatias iguais às do estado `current` trocadas pela
 *  referência que lá está. Não muda `patch` (cria um novo se preciso). */
export function shareUnchanged(patch, current) {
  if (!patch || typeof patch !== 'object') return patch;
  let out = patch;
  const keep = (key, prev) => { if (out === patch) out = { ...patch }; out[key] = prev; };
  for (const key of SHARED_LIST_KEYS) {
    if (key in patch && Array.isArray(patch[key]) && sameList(current?.[key], patch[key])) keep(key, current[key]);
  }
  for (const key of SHARED_ROW_KEYS) {
    if (patch[key] && current?.[key] && sameRow(current[key], patch[key])) keep(key, current[key]);
  }
  return out;
}

// ── O histórico de objetivos (#51, F3) ───────────────────────────────────
const GOAL_KEYS = ['calorie_goal', 'protein_goal', 'carbs_goal', 'fat_goal', 'water_goal_ml'];
const queryGoalHistory = (userId) => supabase
  .from('profile_goal_history')
  .select('valid_from, calorie_goal, protein_goal, carbs_goal, fat_goal, water_goal_ml, source')
  .eq('user_id', userId)
  .order('valid_from', { ascending: true });
const goalsDiffer = (a, b) => GOAL_KEYS.some((k) => (a?.[k] ?? null) !== (b?.[k] ?? null));
let goalHistoryReloadSeq = 0;

/* Para onde volta um registo ao fechar. A sair para outro separador, a nenhum. Guardado a partir d'O
   plano, também não: segue para o Calendário, onde está a confirmação com a leitura da Carol, e O plano
   por cima escondia-a (revisão da 9.ª crítica). O hub da prova fica: é lá que está o balanço dela. */
const registrationReturn = (s, opts) => {
  const ret = opts?.navigating ? null : s.runRegistrationReturn;
  return opts?.saved && ret?.openCreationMode === 'plano' ? null : ret;
};

// O pedido do resumo diário em curso, se houver — ver loadDailySummary.
// Fora do estado do store porque não é coisa que a UI leia; é só a trava.
let dailySummaryInFlight = null;
// Cada copo de água desta sessão: a atividade que pôs no perfil e a de antes, para o «Anular».
const waterActivityByLog = new Map();
// A de antes de cada copo já anulado, pela hora dele (em ms).
const undoneWaterActivity = new Map();
// Uma de cada vez: dois copos quase ao mesmo tempo liam a mesma hora de antes, e a mais velha podia ficar por cima.
let waterActivityQueue = Promise.resolve();
const queueWaterActivity = (job) => { const run = waterActivityQueue.then(job); waterActivityQueue = run.catch(() => {}); return run; };

// ── As impressões que já contam como vistas ou dispensadas (ação 5.1) ────
/* Os últimos 14 dias de coach_impressions, pela data de Lisboa que
   logImpression grava. Devolve a consulta por correr: loadInitialData põe-na
   no Promise.all e refreshImpressionKeys corre-a sozinha. */
const IMPRESSION_KEYS_DAYS = 14;
function queryImpressionKeys(userId) {
  return supabase.from('coach_impressions')
    .select('kind, key, dismissed_at, shown_at')
    .eq('user_id', userId)
    .gte('date', addDaysISO(lisbonTodayISO(), -IMPRESSION_KEYS_DAYS));
}

/* Das linhas aos dois conjuntos. A chave é composta, kind + ':' + key, para
   um 'alert' e um 'insights' com a mesma chave não se confundirem. O que foi
   dispensado também foi mostrado, por isso entra nos dois. `lastWelcomeAt`
   (epoch ms, ou null) é a última vez que as boas-vindas apareceram, em
   qualquer dispositivo — o intervalo mínimo entre saudações (ação P.11).
   Pura, exportada para os testes. */
export function impressionKeySets(rows) {
  const shown = new Set();
  const dismissed = new Set();
  let lastWelcomeAt = null;
  for (const r of rows || []) {
    if (!r?.kind || !r?.key) continue;
    const k = `${r.kind}:${r.key}`;
    shown.add(k);
    if (r.dismissed_at) dismissed.add(k);
    if (r.kind === 'welcome') {
      const at = Date.parse(r.shown_at);
      if (Number.isFinite(at) && (lastWelcomeAt == null || at > lastWelcomeAt)) lastWelcomeAt = at;
    }
  }
  return { shown, dismissed, lastWelcomeAt };
}

/* Aplica as linhas ao store: os dois conjuntos e, para os insights
   postos de lado noutro dispositivo, o estado 'ignored' pelo mesmo caminho do
   "Agora não" (setInsightState; era "Ignorar" — renomeado a 2026-09-27, e
   este comentário atualizado a 2026-10-05) — sem isto a leitura era só de
   escrita. Sem a data do adiamento (insightSnoozes), um 'ignored' daqui não
   esconde o insight: "Agora não" é só até amanhã (utils/insightState.js).
   Nunca por cima de um estado que já exista. */
function applyImpressionRows(set, get, rows) {
  const { shown, dismissed, lastWelcomeAt } = impressionKeySets(rows);
  set({ impressionShown: shown, impressionDismissed: dismissed, lastWelcomeAt });
  for (const r of rows || []) {
    if (r?.kind !== 'insights' || !r.dismissed_at || !r.key) continue;
    if (!(r.key in (get().insightStates || {}))) get().setInsightState(r.key, 'ignored');
  }
}

/* O que o atleta disse dos avisos, guardado neste telemóvel. Os «Percebi» da energia e da carga de antes não tinham
   dia: contam de há 3 dias e gravam-se logo, para o dia não andar a cada abertura. */
function saveInsightMarks(states, silences) {
  try {
    localStorage.setItem('ironcoach_insight_states', JSON.stringify(states));
    localStorage.setItem('ironcoach_insight_silences', JSON.stringify(silences || {}));
  } catch { /* sem storage */ }
}
function readInsightMarks() {
  const insightStates = readStoredObject('ironcoach_insight_states');
  const insightSilences = readStoredObject('ironcoach_insight_silences');
  const adopted = adoptOldSilences(insightStates, insightSilences, todayISO());
  if (!adopted) return { insightStates, insightSilences };
  saveInsightMarks(adopted.states, adopted.silences);
  return { insightStates: adopted.states, insightSilences: adopted.silences };
}

export const useAppStore = create((set, get) => ({
  // Auth & Profile State
  session: null,
  profile: null,
  isAdmin: false,
  
  // App Data State (mimicking the legacy 'state' object)
  meals: [],
  bodyAssessments: [],
  gymSessions: [],
  runs: [],
  waterLogs: [],
  /* Histórico de objetivos (profile_goal_history, bug #51), por valid_from
     ascendente. Lido no carregamento inicial (fatia 'goalHistory') e relido
     quando o perfil muda de objetivos — ver reloadGoalHistory. Quem precisa do
     objetivo de um dia usa goalsResolver (utils/goalHistory.js). */
  goalHistory: [],
  raceEvents: [],
  coachPlans: [],
  coachPlanItems: [],
  /* As propostas a que se está a responder agora: { [planId]: true (aceitar) | false (recusar) }.
     Posto e tirado com a trava da answerPlan; a chave não existe quando não há nada a correr. */
  planAnswering: {},
  coachGoalProposals: [],
  // A despensa do atleta e como ele cozinha (bugs #48/#52, fase C): o
  // Armário no Perfil e as sugestões ao escrever no registo da refeição.
  // Lida a pedido (loadPantry), não no arranque.
  pantryFoods: [],
  foodRules: [],
  // As refeições predefinidas (bug #63, fase D): lidas com a despensa.
  mealTemplates: [],
  pantryLoaded: false,
  // De quem é a despensa carregada — outra conta no mesmo separador não
  // herda as sugestões da anterior (revisão pré-master).
  pantryUserId: null,
  // O Armário de Exercícios (registo unificado, F1 — athlete_exercises):
  // o catálogo pessoal que a analyze-gym enche sozinha. Lido a pedido
  // (loadExerciseLocker), pelo registo de ginásio.
  exerciseLocker: [],
  exerciseLockerUserId: null,
  // Check-ins diários (Fase 2 de specs/carol-omnisciencia-omnipresenca.md):
  // os últimos 120 dias, para o ciclo ter margem. Um por dia.
  dailyCheckins: [],
  // A Vitrina (2026-09-25): as distribuições publicadas do "Onde estás" (só as
  // colunas que o cliente pode ler — nunca o `n`) e as linhas DO PRÓPRIO
  // atleta nas tabelas com nomes. Decidem se a entrada "Onde estás" aparece e
  // os avisos da Carol "já há números" / "entraste nas tabelas".
  percentileSnapshots: [],
  leaderboardEntries: [],
  // Resumo diário do Coach (card rotativo do Início) — null até carregar,
  // depois {recap, warnings, meal_suggestion, tomorrow_prep, date, ...}.
  // Ver specs/plano-de-treino.md §11.
  dailySummary: null,
  dailySummaryLoading: false,
  // A quota (dev-back fd125f9e): { text, scope: 'hour'|'day'|null, until, day } — a frase da Carol a
  // dizer porque é que o «Atualizar» não trouxe um resumo novo; expira sozinha (utils/quotaNotice).
  // null sem quota.
  dailySummaryNotice: null,
  // De que conta são as corridas e o ginásio que estão no store — posto
  // quando chegam, no mesmo set. O dailySummaryRefresh espera por ele para
  // tomar o ponto de partida: uma lista vazia de antes do carregamento não
  // é "sem treinos" (revisão pré-deploy de 90bfa9b).
  trainingLoadedFor: null,
  // Item do plano em vias de ser concluído — posto pelo Início mesmo antes de
  // navegar para o registo (RunRegistration/GymRegistration), que o consome
  // ao montar para se pré-preencher. Ver specs/plano-de-treino.md §5.2.
  planItemPrefill: null,
  // Prova que o registo de corrida vai concluir — posto por quem abre o
  // "modo prova" do RunRegistration (hub, cartão do Início, agenda) mesmo
  // antes de navegar para lá, e consumido UMA vez ao montar. Campo próprio
  // em vez de mais uma chave no planItemPrefill: esse pertence ao plano de
  // treino e é ele que dispara completePlanItem() ao gravar — uma prova da
  // agenda não é um item de plano e não pode acabar a marcar um.
  // Ver specs/prova-concluida.md §3.
  runRacePrefill: null,
  /* Design v2 (2.ª crítica, 2026-11-25): o ecrã de onde se abriu o registo da prova (o hub da prova,
     tipicamente), para fechar ou cancelar voltar lá e não ao separador de baixo. null na v1. */
  runRegistrationReturn: null,

  // Coach State
  coachMessages: [],
  coachLoading: false,
  coachSuggestions: [],
  
  // UI State
  activeTab: 'home',
  lastDashboardTab: getInitialDashboardTab(),
  ...readInsightMarks(), // insightStates: { [insightId]: 'ignored' | 'understood' }; insightSilences: { energia: { level, since, pressed }, carga: … }
  setInsightState: (insightId, state) => set((s) => {
    // «Percebi» na energia e na carga cala a família, com o nível e o dia (utils/insightFamilies.js).
    const calado = state === 'understood' ? silenceFor(insightId, todayISO()) : null;
    const next = { ...s.insightStates, [insightId]: state };
    if (calado) delete next[insightId];
    const silences = calado ? { ...s.insightSilences, [calado.key]: calado.silence } : s.insightSilences;
    // Guarda na cache local tambem para nao se perder ao fechar a app
    saveInsightMarks(next, silences);
    return { insightStates: next, insightSilences: silences };
  }),
  // Passada a condição, o «Percebi» sai (21.ª crítica, n.º 7; utils/insightState.js, releasePassedInsights).
  // `silences`: os da energia e da carga já descidos (silencesNow).
  releaseInsightStates: (activeIds, { loaded, silences } = {}) => set((s) => {
    const next = releasePassedInsights(s.insightStates, activeIds, { loaded }) || s.insightStates;
    const calados = silences || s.insightSilences;
    if (next === s.insightStates && calados === s.insightSilences) return {};
    saveInsightMarks(next, calados);
    return { insightStates: next, insightSilences: calados };
  }),
  // "Agora não" (pedido 2026-09-27): o insight sai do botão e da janela até
  // amanhã, e volta se ainda se aplicar. O estado 'ignored' continua em
  // insightStates — a Carol lê-o (utils/insightState.js); aqui fica só o
  // dia em que foi posto de lado. { [insightId]: 'YYYY-MM-DD' }
  insightSnoozes: readStoredObject('ironcoach_insight_snoozes'),
  snoozeInsight: (insightId, dayISO) => set((s) => {
    const next = { ...s.insightSnoozes, [insightId]: dayISO };
    try { localStorage.setItem('ironcoach_insight_snoozes', JSON.stringify(next)); } catch { /* sem storage */ }
    return { insightSnoozes: next };
  }),
  dismissedInterventions: readStoredObject('ironcoach_dismissed_interventions'),
  dismissIntervention: (recordId, notes) => set((s) => {
    if (!recordId) return {};
    const next = { ...s.dismissedInterventions, [recordId]: notes || 'dismissed' };
    try {
      localStorage.setItem('ironcoach_dismissed_interventions', JSON.stringify(next));
    } catch (e) {
      // ignore
    }
    return { dismissedInterventions: next };
  }),
  clearDismissedIntervention: (recordId) => set((s) => {
    if (!recordId) return {};
    const next = { ...s.dismissedInterventions };
    delete next[recordId];
    try {
      localStorage.setItem('ironcoach_dismissed_interventions', JSON.stringify(next));
    } catch (e) {
      // ignore
    }
    return { dismissedInterventions: next };
  }),
  // 'plano' não é um registo — é o ecrã "O plano" (o plano acordado dia a
  // dia), que entra por aqui para ser ecrã de topo como os outros.
  openCreationMode: null, // null | 'meal' | 'assessment' | 'run' | 'workout' | 'race' | 'plano'
  editingRaceId: null,
  // Corrida a abrir em EDIÇÃO no ecrã de topo (openCreationMode === 'run').
  // Só o hub da prova a usa, para reabrir o registo já gravado quando o
  // atleta quer acrescentar as memórias; o Calendário continua a ter o seu
  // próprio estado local para editar corridas de dentro do calendário.
  editingRunId: null,
  // Data (YYYY-MM-DD) a abrir no Calendário — posto por RunAgenda ao gravar
  // uma prova NOVA, para o Calendário abrir logo nesse dia em vez do de
  // hoje. Consumido uma vez por Calendar.jsx ao montar; ver
  // clearPendingCalendarDate.
  pendingCalendarDate: null,
  // Dia (YYYY-MM-DD) a abrir na Nutrição, na vista "Dia" (bug #51) — posto
  // pelo "Ver dias anteriores" do Início; consumido uma vez pelo
  // NutritionDashboard.
  nutritionDayFocus: null,
  // Onde o Calendário estava — mês, dia escolhido e filtro — quando um ecrã
  // de topo o tapou (o hub de uma prova, um registo): ao voltar, o atleta
  // encontra-o como o deixou, com o filtro ligado (pedido 2026-09-27). É o
  // próprio Calendar.jsx que o guarda ao desmontar; sair do separador
  // Calendário apaga-o (setActiveTab), por isso uma visita nova começa
  // sempre em hoje e sem filtro.
  calendarView: null,
  // Ecrãs com alterações por gravar registam aqui uma função que decide se a
  // navegação prossegue — devolve false para a travar e mostrar o seu aviso.
  navGuard: null,
  // O botão "Fazer o check-in" das boas-vindas pede ao cartão do Início
  // que abra a persiana do check-in (CheckinCard consome e limpa).
  checkinRequested: false,

  // Competições por jornadas (specs/trofeu.md, Fase 1): a fatia `cup` e as
  // ações que chamam as RPCs da M1. Vive à parte (cupSlice.js) e nunca é
  // lida no carregamento inicial — sem inscrição, nada muda no resto.
  ...createCupSlice(set, get),
  // Os interruptores por funcionalidade («v1 lite», 2026-11-22) — ver featureFlagsSlice.js.
  ...createFeatureFlagsSlice(set, get),
  
  // Actions
  setSession: (session) => {
    if (session) { set({ session }); return; }
    /* Sair limpa também os dados de quem saiu (perfil, registos, conversa, plano): ficavam no store até
       outra conta entrar, e um pedido dele ainda a meio escrevia por cima (revisão de 5502beaf). */
    forgetLoadedAccount();
    dropPlanAnswers(null);
    // O pedido de abrir o ecrã do Troféu (cupSlice.js) também não passa para
    // quem entra a seguir.
    set({ cupScreenRequest: null });
    // Sem sessão não há de quem ler impressões (ação 5.1): os conjuntos
    // voltam a vazios, para quem entrar a seguir neste telemóvel não herdar
    // os de quem saiu. O mesmo para a cache dos insights, que a sementeira
    // das impressões passou a escrever com o que outro dispositivo
    // dispensou: sem a limpar, esse 'ignored' ficava para o utilizador
    // seguinte. Os 'ignored' do próprio voltam do servidor ao entrar.
    try { localStorage.removeItem('ironcoach_insight_states'); localStorage.removeItem('ironcoach_insight_silences'); } catch { /* sem storage */ }
    try { localStorage.removeItem('ironcoach_insight_snoozes'); } catch { /* sem storage */ }
    // Os rascunhos (texto e fotos) também não passam para quem entra a seguir (auditoria B2).
    clearAllDrafts();
    clearTechniqueAdvice();
    // proactiveKeyRequested (P.9): uma chave pedida antes do sign-out não é
    // para o próximo utilizador deste telemóvel.
    // A competição (cupSlice.js) também: a inscrição de quem saiu não passa
    // para quem entra.
    set({ ...EMPTY_DATA, dataPending: false, session, impressionShown: new Set(), impressionDismissed: new Set(), lastWelcomeAt: null, insightStates: {}, insightSilences: {}, insightSnoozes: {}, proactiveKeyRequested: null, cup: CUP_EMPTY, calendarView: null });
  },
  setProfile: (profile) => set({ profile, isAdmin: profile?.is_admin || false }),

  /* Relê o perfil da BD. Serve para quando é o SERVIDOR a mexer no perfil e
     o cliente não tem como saber: a analyze-body repõe `weight_kg` a partir
     de uma avaliação recente e pode levantar uma intervenção da Carol
     (syncProfileAfterAssessment). Sem isto o Perfil continuava a mostrar o
     peso antigo até ao próximo arranque da app. Best-effort: falhar aqui
     nunca pode estragar um registo que já ficou gravado. */
  refreshProfile: async () => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return null;
    const still = accountGuard(get);
    try {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
      if (error || !data || !still()) return null;
      set({ profile: data, isAdmin: data?.is_admin || false });
      return data;
    } catch (err) {
      console.warn('refreshProfile falhou:', err);
      return null;
    }
  },
  setNavGuard: (fn) => set({ navGuard: fn }),
  setCalendarView: (view) => set({ calendarView: view || null }),
  requestCheckin: () => set({ checkinRequested: true }),
  clearCheckinRequest: () => set({ checkinRequested: false }),
  // Devolve false quando o guard recusa, para quem chama não seguir com
  // efeitos secundários (ex.: abrir um formulário de registo) numa navegação
  // que não aconteceu.
  setActiveTab: (tab) => {
    const guard = get().navGuard;
    if (guard && !guard(tab)) return false;
    // Fora do Calendário, o sítio onde ele estava deixa de valer (ver
    // calendarView, acima).
    if (tab !== 'calendario' && get().calendarView) set({ calendarView: null });
    // 'hub' tem de constar aqui: é o que grava ironcoach_last_module, e
    // getInitialDashboardTab (acima) já aceita 'hub' de volta do localStorage.
    // Sem isto o Hub nunca chegava a ser o módulo memorizado — sair dele e
    // voltar pelo botão Dashboard levava ao módulo ANTERIOR ao Hub.
    if (['hub', 'corrida', 'ginasio', 'nutricao', 'corpo', 'holistica'].includes(tab)) {
      try {
        localStorage.setItem('ironcoach_last_module', tab);
      } catch (e) {
        // ignore
      }
      set({ activeTab: tab, lastDashboardTab: tab });
    } else {
      set({ activeTab: tab });
    }
    return true;
  },
  // Trocar de ecrã de topo larga a corrida em edição: só o registo de
  // corrida a usa. Sem isto, o "+" a abrir outro registo por cima de uma
  // corrida em edição deixava o editingRunId preso — e a app "ocupada" para
  // sempre aos olhos da atualização (revisão pré-deploy de 5ce5f31).
  /* 'race' é SEMPRE «Nova prova»: abre o formulário em branco. O hub de uma prova existente abre-se por
     setEditingRaceId (que põe o modo 'race' por si). Sem largar o editingRaceId, «+» → «Nova prova» a
     partir do hub de uma prova ficava no hub dela (bug de produção, 2026-10-26: o RunAgenda não remonta
     e lê o id). raceFormKey muda para o formulário remontar de raiz (estado, rascunho, página). */
  raceFormKey: 0,
  /* runRegistrationReturn (Design v2) só vale para o registo que o openRaceRun abriu, e esse não
     passa por aqui: qualquer outra abertura ou fecho esquece-o. */
  setOpenCreationMode: (mode) => set((s) => {
    if (mode === 'race') return { registerDay: null, openCreationMode: mode, editingRunId: null, editingRaceId: null, raceFormKey: s.raceFormKey + 1, runRegistrationReturn: null };
    return mode === 'run' ? { registerDay: null, openCreationMode: mode, runRegistrationReturn: null } : { registerDay: null, openCreationMode: mode, editingRunId: null, runRegistrationReturn: null };
  }),
  // A confirmação de gravação à vista (RecordConfirmation): o registo já
  // está gravado, e o ecrã deixa de contar como aberto para a reposição.
  recordSaved: false,
  setRecordSaved: (v) => set({ recordSaved: !!v }),
  // Fechar a prova limpa também o foco do hub: não fica preso para a próxima (revisão de 489e743d).
  setEditingRaceId: (id) => set({ editingRaceId: id, openCreationMode: id ? 'race' : null, runRegistrationReturn: null, ...(id ? {} : { raceHubFocus: null }) }),
  /* Onde o hub da prova abre (utils/raceActions.js): { raceId, focus }, com focus 'plano' (o plano
     dos ritmos) ou 'objetivo' (os Detalhes), ou null. Leva a prova: o RunAgenda só o aplica a ela
     (se o hub não abriu, p. ex. pelo navGuard, não passa à próxima prova aberta), e limpa-o. */
  raceHubFocus: null,
  // Recebe o objeto inteiro (revisão de d2a09171): a forma antiga, só o foco, perdia-se sem sinal.
  setRaceHubFocus: (value) => {
    const ok = value && typeof value === 'object' && value.raceId && value.focus;
    if (value && !ok && import.meta.env?.DEV) console.warn('setRaceHubFocus: espera { raceId, focus } ou null; recebeu', value);
    set({ raceHubFocus: ok ? { raceId: value.raceId, focus: value.focus } : null });
  },
  /* Abre o registo de corrida em MODO PROVA (specs/prova-concluida.md §3).
     Ponto único das três entradas — hub da prova, cartão do Início e cartão
     da agenda — para o prefill, o separador e o ecrã de topo ficarem sempre
     no mesmo estado. setActiveTab pode ser recusado por um navGuard (um
     formulário com alterações por gravar); nesse caso não se abre nada, tal
     como o "+" da barra inferior já faz (Layout.jsx). */
  openRaceRun: (raceId, runIdArg = null) => {
    if (!raceId) return false;
    /* Sem corrida dada, a corrida solta desse dia (looseRaceRun) abre-se em edição, em modo prova: guardar liga-a e
       conclui a prova, sem uma segunda corrida. Só com os treinos lidos mesmo: sem eles não se sabe se existe. */
    let runId = runIdArg;
    if (!runId && sliceRead(get(), ['runs'])) {
      const race = (get().raceEvents || []).find((r) => r?.id === raceId);
      runId = looseRaceRun(race, get().runs, get().raceEvents)?.id || null;
    }
    /* Design v2: abre-se por cima do ecrã onde se está, sem trocar de separador (a v1 ia para
       'corrida', a Evolução), e lembra-se de onde se veio para lá voltar ao fechar. Com um
       formulário por gravar à frente (navGuard), segue o caminho de sempre, que pergunta. */
    if (isDesignV2() && !get().navGuard) {
      const s = get();
      set({
        runRegistrationReturn: { openCreationMode: s.openCreationMode, editingRaceId: s.editingRaceId },
        runRacePrefill: { raceId }, editingRunId: runId, editingRaceId: null, openCreationMode: 'run',
      });
      return true;
    }
    set({ runRacePrefill: { raceId }, editingRunId: runId, editingRaceId: null, openCreationMode: null });
    if (!get().setActiveTab('corrida')) { set({ runRacePrefill: null, editingRunId: null }); return false; }
    set({ openCreationMode: 'run' });
    return true;
  },
  setEditingRunId: (id) => set({ editingRunId: id || null }),
  /* Fecha o registo de corrida. No v2 volta ao ecrã de onde se abriu (o hub da prova, se foi daí);
     na v1 (sem regresso guardado) fica como sempre: o registo fecha e fica o separador de baixo. */
  closeRunRegistration: (opts) => {
    // A sair para outro separador (ou para a raiz do ativo), não se repõe o hub: fecha só.
    const ret = registrationReturn(get(), opts);
    set({
      registerDay: null,
      openCreationMode: ret ? (ret.openCreationMode === 'run' ? null : ret.openCreationMode) : null,
      editingRaceId: ret ? ret.editingRaceId : get().editingRaceId,
      editingRunId: null,
      runRegistrationReturn: null,
    });
  },
  /* Design v2 (4.ª crítica, P1): os modos de criação são exclusivos. O + abre o registo SEM deixar o
     hub da prova montado por baixo (antes ficavam os dois: o editingRaceId não se limpava); o hub
     guarda-se como regresso (runRegistrationReturn, o mesmo do openRaceRun, agora para todos os modos)
     e fechar volta a ele. */
  /* O dia de um registo aberto a partir de um dia vazio do Calendário (10.ª crítica, P2).
     registerSheetDay: a folha do «+» a abrir com esse dia; registerDay: o dia do registo aberto. */
  registerSheetDay: null,
  registerDay: null,
  openRegistrationV2: (mode, day = null) => set((s) => ({
    registerDay: day,
    /* O regresso: o hub da prova, ou O plano (revisão da navegação, 4: o «+» aberto em O plano voltava ao
       Início). Um registo aberto por baixo não: fechar o novo não o reabre. */
    runRegistrationReturn: s.editingRaceId || s.openCreationMode === 'plano' ? { openCreationMode: s.openCreationMode, editingRaceId: s.editingRaceId } : null,
    editingRunId: null,
    editingRaceId: null,
    openCreationMode: mode,
    // «Nova prova» remonta o formulário de raiz (o mesmo do setOpenCreationMode('race')).
    ...(mode === 'race' ? { raceFormKey: s.raceFormKey + 1 } : {}),
  })),
  /* «Registar» num treino do plano (9.ª crítica, P2): o registo abre com a data e o item já ligados, por
     cima do ecrã onde se está (Início, O plano, Calendário), e ao fechar volta-se a ele. Com um
     formulário por guardar à frente (navGuard), segue o caminho que pergunta. */
  registerPlanItem: (item) => {
    if (!item) return false;
    /* O item de prova do plano com a prova na agenda vai pelo registo da prova (openRaceRun): sem isto era um registo
       novo, e com uma corrida solta nesse dia ficavam duas. O registo da prova conclui o item do plano desse dia
       (completeRacePlanItem). */
    if (isRacePlanItem(item)) {
      const prova = raceOfDay(get().raceEvents, String(item.planned_date || '').slice(0, 10));
      if (prova?.id) return get().openRaceRun(prova.id);
    }
    const run = item.kind === 'corrida';
    const mode = run ? 'run' : 'workout';
    get().setPlanItemPrefill(item);
    if (isDesignV2() && !get().navGuard) {
      const s = get();
      set({
        runRegistrationReturn: s.openCreationMode || s.editingRaceId ? { openCreationMode: s.openCreationMode, editingRaceId: s.editingRaceId } : null,
        editingRunId: null, editingRaceId: null, openCreationMode: mode,
      });
      return true;
    }
    if (!get().setActiveTab(run ? 'corrida' : 'ginasio')) { get().setPlanItemPrefill(null); return false; }
    get().setOpenCreationMode(mode);
    return true;
  },
  /* O «voltar» do telemóvel sobre um registo do v2 aberto por cima de outro ecrã de topo (o hub, O plano):
     volta a esse ecrã, como o ✕, e diz 'stay' (continua um ecrã de topo). O plano ficava de fora e o voltar
     ia ao Início (18.ª crítica, P2). Sem regresso, null: quem chama fecha tudo. */
  backFromRegistrationV2: () => {
    const st = get();
    const r = st.runRegistrationReturn;
    if (!r || !(r.editingRaceId || r.openCreationMode)) return null;
    if (st.openCreationMode === 'run') st.closeRunRegistration();
    else st.closeCreationV2();
    return 'stay';
  },
  /* O fecho de qualquer registo no v2: volta ao regresso guardado (o hub), ou fecha tudo. */
  closeCreationV2: (opts) => {
    const ret = registrationReturn(get(), opts);
    set({ registerDay: null });
    set(ret
      ? { openCreationMode: ret.openCreationMode === 'run' ? null : ret.openCreationMode, editingRaceId: ret.editingRaceId, editingRunId: null, runRegistrationReturn: null }
      : { openCreationMode: null, editingRaceId: null, editingRunId: null, runRegistrationReturn: null });
  },
  /* Design v2: tocar no separador ativo volta à raiz dele (fecha o registo ou o hub por cima). */
  resetToTabRootV2: () => set({
    registerDay: null,
    openCreationMode: null, editingRaceId: null, editingRunId: null, runRacePrefill: null, runRegistrationReturn: null,
  }),
  // Onboarding (ponto 8 do redesenho 2026-09). No primeiro acesso é App.jsx
  // que o decide sozinho, a partir do perfil e dos registos (ver
  // utils/onboarding.js) — esta flag é só a REENTRADA de propósito, pelo
  // cartão "Rever o arranque com a Carol" em Perfil · Coach.
  onboardingOpen: false,
  setOnboardingOpen: (open) => set({ onboardingOpen: !!open }),
  // Tutorial da App ("A Carol mostra-te a casa", specs/onboarding-tutorial.md).
  // Abre o guia visual de 5 passos a partir do Perfil, fecho do Onboarding
  // ou parâmetro ?tutorial=1 em DEV.
  tutorialOpen: false,
  setTutorialOpen: (open) => set({ tutorialOpen: !!open }),
  // Campos do passo 6 do arranque à espera do formulário de Prova, que os
  // consome uma vez ao montar (RunAgenda.jsx). race_events exige local,
  // objetivo de tempo e ritmo-alvo — o arranque não os pergunta, por isso
  // entrega o que tem e o formulário que já existe recolhe o resto.
  racePrefill: null,
  setRacePrefill: (values) => set({ racePrefill: values || null }),
  // Persiana de registar água (Home/WaterSheet.jsx), aberta pelo FAB —
  // redesenho 2026-09: a órbita do Início é só leitura, o registo vive aqui.
  waterSheetOpen: false,
  setWaterSheetOpen: (open) => set({ waterSheetOpen: !!open }),

  /* A cancela dos momentos da Carol (utils/useMomentOnce.js): 'pending'
     enquanto o App decide se mostra as boas-vindas, 'open' enquanto estão
     abertas, 'clear' quando os momentos da Home podem acontecer. */
  welcomeGate: 'pending',
  setWelcomeGate: (gate) => set({ welcomeGate: gate }),
  coachIntent: null,
  setCoachIntent: (intent) => set({ coachIntent: intent }),
  /* A chave de uma notificação tocada (P.9) para um momento que o cliente
     não sabe montar sozinho (só o servidor gera race_after/block_end/silence/week_review
     com os dados todos) — NÃO é um coachIntent: o efeito passivo do Coach
     (Coach.jsx) cede a qualquer intent explícito, e isto é só uma preferência
     de ordem dentro da lista normal de candidatos (listProactiveTriggers).
     Consumida (e limpa) por esse efeito assim que o Coach monta ou recebe. */
  proactiveKeyRequested: null,
  setProactiveKeyRequested: (key) => set({ proactiveKeyRequested: key }),

  // Coach Actions
  // A mesma mensagem (mesmo id da BD) nunca entra duas vezes: a resposta que
  // chega pela sondagem de handleAsyncFallback pode já ter vindo no
  // recarregamento dos dados ao voltar à app (incidente 2026-09-23 — a
  // Carol aparecia a repetir-se).
  addCoachMessage: (msg) => set((state) => (
    msg?.id != null && state.coachMessages.some((m) => m.id === msg.id)
      ? {}
      : { coachMessages: [...state.coachMessages, msg] }
  )),
  // Usado para retirar a mensagem placeholder "isto está a demorar…" depois
  // de resolvida (com a resposta real ou com o erro final) — ver
  // handleAsyncFallback em Coach.jsx.
  removeCoachMessage: (id) => set((state) => ({ coachMessages: state.coachMessages.filter((m) => m.id !== id) })),
  setCoachLoading: (loading) => set({ coachLoading: loading }),
  clearCoachChat: () => set({ coachMessages: [], coachSuggestions: [] }),
  setCoachSuggestions: (suggestions) => set({ coachSuggestions: suggestions }),

  // Data Actions
  setMeals: (meals) => set({ meals }),
  setRuns: (runs) => set({ runs }),
  setGymSessions: (sessions) => set({ gymSessions: sessions }),
  setBodyAssessments: (assessments) => set({ bodyAssessments: assessments }),
  setRaceEvents: (events) => set({ raceEvents: events }),
  setCoachPlans: (plans) => set({ coachPlans: plans }),
  setCoachPlanItems: (items) => set({ coachPlanItems: items }),
  setPlanItemPrefill: (item) => set({ planItemPrefill: item }),
  clearPlanItemPrefill: () => set({ planItemPrefill: null }),
  setRunRacePrefill: (value) => set({ runRacePrefill: value || null }),
  clearRunRacePrefill: () => set({ runRacePrefill: null }),
  setPendingCalendarDate: (dateIso) => set({ pendingCalendarDate: dateIso }),
  clearPendingCalendarDate: () => set({ pendingCalendarDate: null }),
  setNutritionDayFocus: (dateIso) => set({ nutritionDayFocus: dateIso }),
  newlyCreatedRecord: null,
  setNewlyCreatedRecord: (recordInfo) => set({ newlyCreatedRecord: recordInfo }),
  clearNewlyCreatedRecord: () => set({ newlyCreatedRecord: null }),

  // Recarrega planos e itens — usado pelo Coach quando a resposta criou uma
  // proposta (plan_proposed), para o Início a mostrar sem refrescar a página.
  reloadCoachPlans: ({ depoisDaResposta = false } = {}) => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return Promise.resolve(undefined);
    const seq = ++releiturasDosPlanos.pedidas;
    if (depoisDaResposta) releiturasDosPlanos.antesDaResposta = seq - 1;
    return (async () => {
    const [{ data: plans, error: plansError }, { data: items, error: itemsError }] = await Promise.all([
      supabase.from('coach_plans').select('*').eq('user_id', userId).order('period_start', { ascending: false }),
      supabase.from('coach_plan_items').select('*').eq('user_id', userId).order('planned_date', { ascending: true }),
    ]);
    // Um pedido que falha (a rede, logo depois de apagar um registo) não
    // é um plano vazio: fica o que lá estava (revisão pré-deploy). E a
    // resposta de uma conta que entretanto saiu não se escreve na seguinte.
    // Devolve null, não o que está no store: o Coach abre a proposta
    // pendente do que recebe, e a do store pode ser a que o coach-chat
    // acabou de recusar — aceitá-la ficava 'aceite' (revisão de fdd212f).
    if (plansError || itemsError) return null;
    if ((get().session?.user?.id || get().profile?.id) !== userId) return null;
    // Uma pedida depois desta já escreveu: vale o que essa trouxe.
    if (seq < releiturasDosPlanos.escrita.seq) return releiturasDosPlanos.escrita.plans;
    // Pedida antes de uma resposta confirmada: pode trazer a proposta ainda por responder.
    if (seq <= releiturasDosPlanos.antesDaResposta) return null;
    set({ coachPlans: plans || [], coachPlanItems: items || [] });
    releiturasDosPlanos.escrita = { seq, plans };
      return plans;
    })();
  },

  /* Depois de apagar uma corrida. O trigger da BD
     (20260928205037 e a migration seguinte) soltou os treinos do plano
     que ela cumpria e pôs a prova dela de volta a agendada: relê os planos
     e as provas, senão o Início e a lista de provas continuavam a dá-los
     por feitos até recarregar. Um pedido que falha deixa o que lá estava. */
  reloadAfterRunDeleted: async () => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return;
    const before = new Map((get().raceEvents || []).map((r) => [r.id, r.status]));
    const [races] = await Promise.allSettled([
      supabase.from('race_events').select('*').eq('user_id', userId).order('date', { ascending: true }),
      get().reloadCoachPlans(),
    ]);
    const { data, error } = races.status === 'fulfilled' ? races.value : { data: null, error: races.reason };
    const now = get().session?.user?.id || get().profile?.id;
    if (error || !data || now !== userId) return;
    // A prova que voltou a agendada perdeu o balanço na BD; a cópia local
    // deste dispositivo também sai, senão o hub mostrava-o outra vez.
    for (const r of data) {
      if (before.get(r.id) === 'concluida' && r.status === 'agendada') {
        try { window.localStorage.removeItem(`${RACE_BALANCE_CACHE_PREFIX}${r.id}`); } catch { /* sem storage */ }
      }
    }
    set({ raceEvents: data });
  },

  /* Perfil de carga por prova (2026-11-09): Prudente ou Mais volume (utils/loadProfileState.js).
     Update direto da prova do próprio (RLS «own rows»), que limpa a volta sozinha a Prudente. Sem
     a migration, a coluna não existe e o pedido falha: devolve o erro e a prova fica como estava.
     Em demo não há BD — muda só aqui. */
  setRaceLoadProfile: async (raceId, profile) => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId || !raceId) return { ok: false, error: { message: 'Sem sessão' } };
    const patch = loadProfileUpdate(profile);
    const apply = (row) => set((state) => ({ raceEvents: (state.raceEvents || []).map((r) => (r?.id === raceId ? { ...r, ...row } : r)) }));
    if (userId === 'demo-user') { apply(patch); return { ok: true }; }
    let res;
    try {
      res = await supabase.from('race_events').update(patch).eq('id', raceId).eq('user_id', userId).select().maybeSingle();
    } catch (err) {
      return { ok: false, error: err };
    }
    if (res?.error || !res?.data) {
      console.warn('[perfil de carga] gravar:', res?.error?.message || 'sem linha');
      return { ok: false, error: res?.error || { message: 'Não encontrei a prova.' } };
    }
    if ((get().session?.user?.id || get().profile?.id) === userId) apply(res.data);
    return { ok: true, data: res.data };
  },

  // ── Armário de sapatilhas (tabela shoes) ───────────────────────────────
  // O acumulado de km de cada par NÃO vive aqui: é derivado das corridas com
  // runs.shoe_id a apontar para o par (ver src/utils/shoes.js). Guardar um
  // contador seria mais uma coisa a dessincronizar sempre que uma corrida é
  // editada ou apagada.
  shoes: [],

  reloadShoes: async () => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return [];
    const still = accountGuard(get);
    const { data, error } = await supabase
      .from('shoes')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) { console.error('Error loading shoes:', error); return []; }
    if (!still()) return [];
    set({ shoes: data || [] });
    return data || [];
  },

  addShoe: async (shoe) => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return false;
    const { error } = await supabase.from('shoes').insert({ ...shoe, user_id: userId });
    if (error) { console.error('Error adding shoe:', error); return false; }
    await get().reloadShoes();
    return true;
  },

  updateShoe: async (id, patch) => {
    const { error } = await supabase.from('shoes').update(patch).eq('id', id);
    if (error) { console.error('Error updating shoe:', error); return false; }
    set(s => ({ shoes: s.shoes.map(sh => (sh.id === id ? { ...sh, ...patch } : sh)) }));
    return true;
  },

  deleteShoe: async (id, userId = null) => {
    // Com a conta de quem apagou (18.ª crítica): o «Anular» pode acabar já com outra conta.
    let q = supabase.from('shoes').delete().eq('id', id);
    if (userId) q = q.eq('user_id', userId);
    const { error } = await q;
    if (error) { console.error('Error deleting shoe:', error); return false; }
    if (userId && accountIdOf(get()) !== userId) return true;
    // runs.shoe_id é ON DELETE SET NULL — as corridas sobrevivem, só ficam
    // sem par associado. Espelhar isso já em memória evita que a UI continue
    // a contar km para um par que deixou de existir.
    set(s => ({
      shoes: s.shoes.filter(sh => sh.id !== id),
      runs: s.runs.map(r => (r.shoe_id === id ? { ...r, shoe_id: null } : r)),
    }));
    return true;
  },

  // ── Memória de longo prazo do Coach (tabela coach_notes) ────────────────
  // Factos duradouros sobre o atleta que a Carol tem sempre no prompt. Ao
  // contrário do histórico de conversa, não caem fora de nenhuma janela.
  // A Carol escreve-os pela ferramenta save_coach_note; o atleta lê, corrige
  // e acrescenta os seus aqui — é memória partilhada, não um registo dela.
  coachNotes: [],
  coachNotesReadFor: null,

  reloadCoachNotes: async () => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return [];
    const still = accountGuard(get);
    const { data, error } = await supabase
      .from('coach_notes')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });
    // Uma falha conta como lida, como antes: o aviso de falha é o n.º 2, à espera do Rui.
    if (error) { console.error('Error loading coach notes:', error); if (still()) set({ coachNotesReadFor: userId }); return []; }
    if (!still()) return [];
    // De que conta já se leram (21.ª crítica, n.º 1 e 12): até lá, a Memória diz «A carregar…», não «Ainda sem notas».
    set({ coachNotes: data || [], coachNotesReadFor: userId });
    return data || [];
  },

  addCoachNote: async ({ category, note }) => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return false;
    const { error } = await supabase.from('coach_notes').insert({
      user_id: userId,
      category,
      note: (note || '').trim(),
      source: 'atleta',
    });
    // 23505 = o mesmo facto já lá está (índice único por categoria+texto).
    // Para quem está a escrever isso não é um erro: o resultado é o que queria.
    if (error && error.code !== '23505') { console.error('Error adding coach note:', error); return false; }
    await get().reloadCoachNotes();
    return true;
  },

  updateCoachNote: async (id, { category, note }) => {
    // Esta ação só existe no ecrã do atleta, por isso editar transfere a
    // autoria: sem isto, o texto que ele escreveu por cima de uma nota da
    // Carol continuava a aparecer com a cor e o rótulo dela. A cor serve
    // para distinguir o que a Carol inferiu (e pode estar errado) do que o
    // atleta confirmou — ao editar, ele passa a responder pela nota.
    const patch = { updated_at: new Date().toISOString(), source: 'atleta' };
    if (category !== undefined) patch.category = category;
    if (note !== undefined) patch.note = (note || '').trim();
    const { error } = await supabase.from('coach_notes').update(patch).eq('id', id);
    /* 23505: outra nota já tem este texto nesta categoria (índice único). O facto está guardado: esta, que
       o repetiria, sai (revisão da 19.ª, grave 5: com dois objetivos, trocar para o da outra prendia o fim
       do arranque). Se nem sair, fica como estava, e o facto continua guardado na outra. */
    if (error?.code === '23505') {
      await Promise.resolve(supabase.from('coach_notes').delete().eq('id', id)).catch(() => null);
      await get().reloadCoachNotes();
      return true;
    }
    if (error) { console.error('Error updating coach note:', error); return false; }
    await get().reloadCoachNotes();
    return true;
  },

  // `userId`: a conta de quem pediu (o «Anular» da Memória acaba 8 s depois): não apaga noutra conta.
  deleteCoachNote: async (id, userId = null) => {
    const still = accountGuard(get);
    let q = supabase.from('coach_notes').delete().eq('id', id);
    if (userId) q = q.eq('user_id', userId);
    const { error } = await q;
    if (error) { console.error('Error deleting coach note:', error); return false; }
    if (!still()) return true;
    set((state) => ({ coachNotes: (state.coachNotes || []).filter(n => n.id !== id) }));
    return true;
  },

  loadPantry: async () => {
    const whoIsIn = () => get().session?.user?.id || get().profile?.id;
    const userId = whoIsIn();
    if (!userId) return;
    // Modo demo (bug #87): a despensa fictícia, sem Supabase. Lê-se uma vez;
    // depois o que o atleta mexer fica no store até recarregar.
    if (userId === 'demo-user') {
      if (get().pantryUserId !== userId) {
        const { DEMO_PANTRY_FOODS } = await import('../utils/pantryDemo');
        set({ pantryFoods: DEMO_PANTRY_FOODS, foodRules: [], mealTemplates: [], pantryUserId: userId });
      }
      set({ pantryLoaded: true });
      return;
    }
    // Nunca rejeita: sem despensa (modo demo, sem rede), o Armário fica vazio
    // e o registo da refeição só não sugere nada.
    try {
      const [foods, rules, templates] = await Promise.all([
        supabase.from('athlete_foods').select('*').eq('user_id', userId).eq('in_pantry', true).order('times_seen', { ascending: false }),
        supabase.from('athlete_food_rules').select('*').eq('user_id', userId).order('updated_at', { ascending: false }),
        // Refeições predefinidas (bug #63): uma falha aqui não estraga a
        // despensa — fica a lista que havia (ou vazia).
        Promise.resolve(supabase.from('athlete_meal_templates').select('*').eq('user_id', userId).order('times_used', { ascending: false }))
          .catch(() => ({ data: null, error: true })),
      ]);
      // A sessão mudou entretanto: esta resposta já não é de quem está.
      if (whoIsIn() !== userId) return;
      const same = get().pantryUserId === userId;
      set({
        pantryFoods: foods?.error ? (same ? get().pantryFoods : []) : (foods?.data || []),
        foodRules: rules?.error ? (same ? get().foodRules : []) : (rules?.data || []),
        mealTemplates: templates?.error ? (same ? get().mealTemplates : []) : (templates?.data || []),
        pantryLoaded: !foods?.error && !rules?.error,
        pantryUserId: userId,
      });
    } catch (e) {
      console.warn('Despensa não lida', e);
      if (whoIsIn() !== userId) return;
      // Por ler: o registo da refeição volta a tentar (revisão pré-master).
      set(get().pantryUserId === userId
        ? { pantryLoaded: false }
        : { pantryFoods: [], foodRules: [], mealTemplates: [], pantryLoaded: false, pantryUserId: userId });
    }
  },
  setPantryFoods: (pantryFoods) => set({ pantryFoods }),

  /* O Armário de Exercícios. Nunca rejeita: sem ele (modo demo, sem rede) o
     registo de ginásio só não sugere "da última vez" nem a pesquisa. */
  loadExerciseLocker: async () => {
    const whoIsIn = () => get().session?.user?.id || get().profile?.id;
    const userId = whoIsIn();
    if (!userId) return;
    try {
      const { data, error } = await supabase
        .from('athlete_exercises')
        .select('*')
        .eq('user_id', userId)
        .order('last_performed_at', { ascending: false, nullsFirst: false })
        .limit(500);
      if (whoIsIn() !== userId) return;
      if (error) throw error;
      set({ exerciseLocker: data || [], exerciseLockerUserId: userId });
    } catch (e) {
      console.warn('Armário de Exercícios não lido', e);
      if (whoIsIn() !== userId) return;
      if (get().exerciseLockerUserId !== userId) set({ exerciseLocker: [], exerciseLockerUserId: userId });
    }
  },

  setFoodRules: (foodRules) => set({ foodRules }),

  reloadCoachGoalProposals: async () => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return;
    const still = accountGuard(get);
    const { data, error } = await supabase
      .from('coach_goal_proposals')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'proposto')
      .order('created_at', { ascending: false });
    if (!error && data && still()) {
      set({ coachGoalProposals: data });
      return data;
    }
  },

  /* Relê o histórico de objetivos. Corre sozinho quando o perfil muda de
     objetivos (subscrição no fim deste ficheiro): o trigger da BD escreve a
     linha nova ao gravar o perfil, e a vista Dia do Nutrição lia-a ao abrir —
     agora lê-se do store, por isso tem de ser o store a mantê-lo. Em erro
     (modo demo, rede, tabela ainda por migrar) fica o que lá estava. */
  reloadGoalHistory: async () => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return null;
    const seq = ++goalHistoryReloadSeq;
    try {
      const { data, error } = await queryGoalHistory(userId);
      if (error || !data || seq !== goalHistoryReloadSeq) return null;
      // Outra conta entrou entretanto: não escrever o histórico da anterior.
      if ((get().session?.user?.id || get().profile?.id) !== userId) return null;
      const next = shareUnchanged({ goalHistory: data }, get()).goalHistory;
      if (next !== get().goalHistory) set({ goalHistory: next });
      return next;
    } catch (err) {
      console.warn('reloadGoalHistory falhou:', err);
      return null;
    }
  },

  respondToGoalProposal: async (proposalId, accept) => {
    const still = accountGuard(get);
    const proposal = (get().coachGoalProposals || []).find(p => p.id === proposalId);
    const updates = accept
      ? { status: 'aceite', accepted_at: new Date().toISOString() }
      : { status: 'recusado' };

    /* Aceitar grava PRIMEIRO os objetivos no perfil (bug #46, revisão): o
       erro desse update não era lido — se falhasse (ex.: uma coluna nova
       ainda por migrar, como a goals_target_date), a proposta ficava
       "aceite", o toast dizia "atualizados" e o perfil ficava como estava.
       Agora, falhando, nada muda: a proposta continua por decidir. */
    if (accept && proposal?.goals) {
      const userId = get().session?.user?.id || get().profile?.id;
      if (userId) {
        const { error: profileError } = await supabase.from('profiles').update(proposal.goals).eq('id', userId);
        if (profileError) { console.error('Error applying accepted goals:', profileError); return false; }
        const { data: updatedProfile } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
        if (!still()) return true;
        if (updatedProfile) {
          set({ profile: updatedProfile });
        }
      }
    }

    const { error } = await supabase.from('coach_goal_proposals').update(updates).eq('id', proposalId);
    if (error) { console.error('Error responding to goal proposal:', error); return false; }

    /* A conversa sobre objetivos que a análise corporal abriu (bug #41)
       fecha-se com a decisão do atleta na proposta — aceitar OU recusar. A
       Carol não chama resolve_intervention nesse caso (ver coach-chat,
       buildGoalsInterventionInstruction); sem isto o botão "a Carol precisa
       de falar contigo" ficava aceso depois de ele já ter decidido. As
       intervenções de desvio ao plano não se tocam: essas fecham-se no chat. */
    /* Lido no servidor, não do store: um registo posterior pode ter trocado o
       motivo por um desvio ao plano sem o store saber — e fechar esse por
       engano era apagar a razão pela qual ela precisa de falar com ele. O
       update só pega se o motivo ainda for o mesmo que se leu. */
    if (!still()) return true;
    const profileId = get().profile?.id;
    if (profileId) {
      const { data: fresh } = await supabase
        .from('profiles')
        .select('coach_intervention_status, coach_intervention_reason')
        .eq('id', profileId)
        .maybeSingle();
      if (!still()) return true;
      if (fresh && ['needed', 'in_progress'].includes(fresh.coach_intervention_status)
        && isGoalsIntervention(fresh.coach_intervention_reason)) {
        const resolved = { coach_intervention_status: 'resolved', coach_intervention_reason: null };
        const { data: rows, error: resolveError } = await supabase
          .from('profiles')
          // O desfecho vai só no update (5.5): o trigger consome-o.
          .update({ ...resolved, coach_intervention_outcome: INTERVENTION_OUTCOME.OBJETIVOS_DECIDIDOS })
          .eq('id', profileId)
          .eq('coach_intervention_reason', fresh.coach_intervention_reason)
          .select('id');
        if (!still()) return true;
        if (resolveError) console.error('Error resolving goals intervention:', resolveError);
        // Nenhuma linha: o motivo mudou entre a leitura e a escrita — o
        // servidor não mexeu, o store também não.
        else if ((rows || []).length > 0) set({ profile: withProfileFields(get().profile, resolved) });
      } else if (fresh) {
        set({ profile: withProfileFields(get().profile, fresh) });
      }
    }

    set((state) => ({
      coachGoalProposals: (state.coachGoalProposals || []).filter(p => p.id !== proposalId),
    }));

    return true;
  },

  // Aceitar/recusar uma proposta do coach. Enquanto 'proposto', os itens não
  // contam para nada — nem aparecem como treinos a fazer, nem ajustam
  // objetivos de nutrição. Ver specs/plano-de-treino.md §5.1.
  //
  // Se a proposta vinha para substituir um plano ativo (supersedes_plan_id),
  // é AQUI que a substituição se concretiza — nunca no momento da proposta.
  // Recusar tem de deixar o plano antigo intacto: o atleta pediu para ver uma
  // alternativa, não para deitar fora o microciclo que estava a cumprir.
  /* Uma resposta de cada vez por proposta (2026-12-24): aceitar, fechar a folha a
     meio e aceitar outra vez corria a aceitação duas vezes, e a segunda apagava os
     treinos que a primeira tinha acabado de passar para o plano. A mesma resposta
     partilha a promessa que já corre; a contrária espera por ela, e só segue se
     ela falhou. A trava vive aqui, e não na folha, que se fecha a meio. */
  respondToPlan: (planId, accept) => get().answerPlan(planId, accept).then((answer) => answer.ok),

  /* A mesma resposta, com o motivo: { ok, reason }. `ok` é o booleano da respondToPlan (ficou
     como ele pediu); `reason` é o que ficou: 'aceite', 'recusada', 'falhou' ou 'a_meio'. Com
     `already: true`, a proposta já estava aceite, ou recusada: não foi este pedido que o fez,
     nem outro igual deste aparelho cuja resposta se perdeu. Com `shared: true`, a resposta é a de outro pedido deste aparelho, que já corria: só esse, que não
     traz a marca, a diz à Carol.
     `partes`: os ids das partes que o ecrã mostrou, por ordem, a mesma lista em todas as chamadas da
     mesma resposta. Ao aceitar, se a base tiver outras, nada se grava e o motivo é 'partes': o ecrã relê e
     mostra-as. Recusar recusa todas as que houver. */
  answerPlan: (planId, accept, { partes = null } = {}) => {
    // Os temporizadores param com o telemóvel bloqueado: o que já passou do limite acaba aqui.
    [...planAnswers.values()].filter((e) => Date.now() - e.at >= PLAN_ANSWER_MAX_MS).forEach((e) => e.expire());
    const running = planAnswers.get(planId);
    if (running) {
      if (running.accept === accept) return running.promise.then((answer) => ({ ...answer, shared: true }));
      const still = accountGuard(get);
      return running.promise.catch(() => null).then((answer) => {
        if (!still()) return { ok: false, reason: PLAN_ANSWER.FALHOU };
        if (answer?.ok) return { ok: false, reason: answer.reason, already: true, shared: true };
        return get().answerPlan(planId, accept, { partes });
      });
    }
    /* Outra proposta a ser respondida (treino e refeições, uma a seguir à outra): espera-se por
       ela. Ao mesmo tempo, nenhuma via o plano da outra, e ficavam dois por cima dos mesmos dias. */
    const user = get().session?.user?.id;
    const others = [...planAnswers.values()].filter((e) => e.user === user);
    /* O que se sabe da resposta enquanto corre: `started`, o aceite já mexeu no plano; `answer`, já
       está respondida e só falta reler; `sent`, a escrita que aceita ou recusa já foi enviada;
       `expired`, passou do limite e não escreve mais nada. */
    const run = { started: false, answer: null, sent: false, expired: false };
    const entry = { accept, user, at: Date.now() };
    let timer;
    const release = () => {
      clearTimeout(timer);
      if (planAnswers.get(planId) !== entry) return;
      planAnswers.delete(planId);
      set((state) => { const { [planId]: _done, ...rest } = state.planAnswering; return { planAnswering: rest }; });
    };
    /* Um pedido pendurado (sem resposta e sem erro) não prende a proposta: ao fim do limite
       responde-se com o que se sabe, e se a base ainda vier a responder, ele não continua. */
    const expired = new Promise((resolve) => {
      entry.expire = () => {
        run.expired = true;
        release();
        resolve(run.answer || { ok: false, reason: run.started ? PLAN_ANSWER.A_MEIO : PLAN_ANSWER.FALHOU });
      };
    });
    const startClock = () => { entry.at = Date.now(); clearTimeout(timer); timer = setTimeout(entry.expire, PLAN_ANSWER_MAX_MS); };
    const answered = async () => {
      if (others.length) {
        const still = accountGuard(get);
        // Cada uma acaba dentro do limite dela, e o desta só conta a partir daí.
        await Promise.allSettled(others.map((e) => e.promise));
        if (!still() || run.expired) return { ok: false, reason: PLAN_ANSWER.FALHOU };
      }
      startClock();
      let answer = PLAN_CHANGED;
      for (let turn = 0; turn < 3 && answer.again; turn += 1) answer = await get().applyPlanAnswer(planId, accept, run, partes);
      return answer.again ? { ok: false, reason: PLAN_ANSWER.A_MEIO } : answer;
    };
    /** O que se diz: uma resposta igual que se perdeu aqui, e que afinal ficou gravada, é deste aparelho. */
    const mine = accountGuard(get);
    const told = (answer) => {
      if (!mine()) return answer;
      const key = answerKey(user, planId, accept);
      if ([PLAN_ANSWER.FALHOU, PLAN_ANSWER.A_MEIO, PLAN_ANSWER.PARTES].includes(answer.reason)) { if (run.sent) lostAnswers.add(key); return answer; }
      const lost = lostAnswers.delete(key);
      if (!answer.ok) return answer;
      lostAnswers.delete(answerKey(user, planId, !accept));
      const { already: _already, ...rest } = answer;
      return lost ? rest : answer;
    };
    planAnswers.set(planId, entry);
    set((state) => ({ planAnswering: { ...state.planAnswering, [planId]: accept } }));
    entry.promise = Promise.race([answered(), expired])
      .then(told, (e) => { if (mine() && run.sent) lostAnswers.add(answerKey(user, planId, accept)); throw e; })
      .finally(release);
    return entry.promise;
  },

  /* A resposta em si. Só a answerPlan a chama, com a trava posta. A trava não
     chega a outro aparelho nem a outra aba: aí conta o que está na base. */
  applyPlanAnswer: async (planId, accept, run, partes = null) => {
    // Se a conta mudar a meio, acaba sem recarregar nada nem pedir um resumo (pago) na de quem entrou.
    const sameAccount = accountGuard(get);
    const still = () => sameAccount() && !run.expired;
    // Os treinos que a proposta tem na base (lidos mais abaixo).
    let itemIds = [];
    /* Um aceite desta proposta já mexeu no plano, neste pedido ou noutro que falhou. Fica escrito
       na própria proposta (accepted_at, ainda 'proposto'): sobrevive a recarregar a página e vê-se
       noutro aparelho. Aqui é o `run.started`. */
    const failed = () => ({ ok: false, reason: run.started ? PLAN_ANSWER.A_MEIO : PLAN_ANSWER.FALHOU });

    /* A proposta já não está por responder: não se escreve nada, relê-se o plano, e
       diz-se o que ficou. Uma proposta que já não existe foi aceite: fundiu-se num
       plano, e só a aceitação apaga uma proposta que o atleta chegou a ver. */
    const answeredElsewhere = async () => {
      if (!still()) return failed();
      const { data: plan, error } = await supabase.from('coach_plans').select('status').eq('id', planId).maybeSingle();
      if (error) { console.error('Error reading what the proposal became:', error); return failed(); }
      if (!still()) return failed();
      const accepted = !plan || plan.status === 'aceite';
      if (plan?.status === 'proposto') run.answer = { ok: false, reason: PLAN_ANSWER.A_MEIO };
      else run.answer = accepted ? { ok: accept, reason: PLAN_ANSWER.ACEITE, already: true } : { ok: !accept, reason: PLAN_ANSWER.RECUSADA, already: true };
      await get().reloadCoachPlans({ depoisDaResposta: true });
      return still() ? run.answer : failed();
    };
    /* Antes de escrever: a proposta ainda está por responder, e ainda tem os treinos
       que vão mudar de plano? Devolve null se sim; senão, o que há a responder. */
    const stopIfAnswered = async () => {
      if (!still()) return failed();
      const { data, error } = await supabase
        .from('coach_plans')
        .select('id, status, coach_plan_items(id)')
        .eq('id', planId)
        .maybeSingle();
      if (error) { console.error('Error rechecking proposal:', error); return failed(); }
      if (!still()) return failed();
      if (data?.status !== 'proposto') return answeredElsewhere();
      const inside = new Set((data.coach_plan_items || []).map((i) => i.id));
      return itemIds.every((id) => inside.has(id)) ? null : PLAN_CHANGED;
    };
    /* Mesmo antes da primeira escrita que apaga ou fecha: daqui para a frente a recusa já não
       segue, porque deixava o atleta sem os treinos antigos e sem os novos. */
    const markStarted = async () => {
      if (!still()) return failed();
      const { data, error } = await supabase.from('coach_plans')
        .update({ accepted_at: new Date().toISOString() }).eq('id', planId).eq('status', 'proposto').select('id');
      if (error) { console.error('Error marking the acceptance as started:', error); return failed(); }
      if (Array.isArray(data) && data.length === 0) return answeredElsewhere();
      run.started = true;
      return still() ? null : failed();
    };

    const userId = get().session?.user?.id || get().profile?.id;
    /* As partes pendentes na base, lidas como o ecrã as refaz (planPartsOf). null sem conseguir ler. */
    const readParts = async () => {
      const [plansRes, messagesRes] = await Promise.all([
        supabase.from('coach_plans').select('id, status, race_id, period_start, period_end, created_at, coach_plan_items(kind)')
          .eq('user_id', userId).eq('status', 'proposto'),
        supabase.from('coach_messages').select('plan_continuation')
          .eq('user_id', userId).eq('role', 'model').not('plan_continuation', 'is', null).order('created_at', { ascending: false }).limit(30),
      ]);
      const readErr = plansRes.error || messagesRes.error;
      if (readErr) { console.error('Error reading the parts of the plan:', readErr); return null; }
      const plans = plansRes.data || [];
      const items = plans.flatMap((p) => (p.coach_plan_items || []).map((i) => ({ plan_id: p.id, kind: i.kind })));
      // As mesmas 30 que o ecrã lê, da mais antiga para a mais recente.
      const messages = [...(messagesRes.data || [])].reverse();
      return { pending: plans.map((p) => p.id), ...planPartsOf(planId, plans, messages, items) };
    };

    if (!accept) {
      const { data: proposal, error: readErr } = await supabase.from('coach_plans').select('status, supersedes_plan_id, accepted_at, coach_plan_items(kind)').eq('id', planId).maybeSingle();
      if (readErr) { console.error('Error reading proposal to reject:', readErr); return failed(); }
      // Já aceite noutro aparelho, por exemplo: recusar agora tirava ao atleta o plano que ele tem.
      if (proposal?.status !== 'proposto') return answeredElsewhere();
      if (proposal.accepted_at) return { ok: false, reason: PLAN_ANSWER.A_MEIO };
      if (!still()) return failed();
      // Com `partes`, recusa-se o plano todo que está na base, também a parte que o ecrã ainda não mostrou.
      let refused = [planId];
      if (partes && isTrainingPlan(proposal)) {
        const parts = await readParts();
        if (!parts || !still()) return failed();
        refused = [...new Set([planId, ...parts.sameChain])];
      }
      /* Se um aceite anterior falhou a meio, os treinos já FEITOS do bloco
         antigo podem já estar nesta proposta (a mudança vem antes do fecho —
         ver mais abaixo). Recusá-la levava-os com ela, e o plano deixava de
         mostrar esses dias como cumpridos. Voltam ao bloco de onde vieram
         antes de a proposta ser recusada (revisão pré-master de 2026-09-18).
         Só acontece a um aceite de antes da marca (accepted_at). */
      if (proposal.supersedes_plan_id) {
        const { error: backErr } = await supabase
          .from('coach_plan_items')
          .update({ plan_id: proposal.supersedes_plan_id })
          .eq('plan_id', planId)
          .eq('status', 'concluido');
        if (backErr) { console.error('Error returning done items to old block:', backErr); return failed(); }
      }
      run.sent = true;
      const { data: rejected, error } = await supabase.from('coach_plans')
        .update({ status: 'recusado' }).in('id', refused).eq('status', 'proposto').is('accepted_at', null).select('id');
      if (error) { console.error('Error rejecting plan:', error); return failed(); }
      if (Array.isArray(rejected) && !rejected.some((p) => p.id === planId)) return answeredElsewhere();
      if (!still()) return failed();
      run.answer = { ok: true, reason: PLAN_ANSWER.RECUSADA };
      await get().reloadCoachPlans({ depoisDaResposta: true });
      return run.answer;
    }

    if (!userId) return failed();

    // Obter dados da proposta a aceitar
    const { data: newPlan, error: fetchErr } = await supabase
      .from('coach_plans')
      .select('id, status, period_start, period_end, summary, supersedes_plan_id, race_id, accepted_at, coach_plan_items(id, kind, training_type, status, planned_date, categories, meal_suggestion, meal_macros, created_at)')
      .eq('id', planId)
      .maybeSingle();

    if (fetchErr) {
      console.error('Error fetching proposal plan:', fetchErr);
      return failed();
    }
    if (newPlan?.status !== 'proposto') {
      // Aceite, mas a resposta perdeu-se: só falta limpar a marca das refeições guardadas.
      if (newPlan?.status === 'aceite') await dropKept(planId, still);
      return answeredElsewhere();
    }
    itemIds = (newPlan.coach_plan_items || []).map((i) => i.id).filter(Boolean);
    run.started = !!newPlan.accepted_at;
    /* Os treinos da proposta ficam sempre fora do que se apaga ou cancela no plano
       antigo, estejam já lá ou não: se outro aparelho os mudou entretanto, nenhum
       pedido atrasado lhes toca. É isto, e não a pergunta feita antes, que fecha a
       porta: entre a pergunta e a escrita passa sempre tempo. */
    const keepingNewItems = (query) => (itemIds.length > 0 ? query.not('id', 'in', `(${itemIds.join(',')})`) : query);

    /** Está aceite na base. O que falta (reler) já não muda a resposta. */
    const markAccepted = () => { run.answer = { ok: true, reason: PLAN_ANSWER.ACEITE }; };
    /** Tudo feito: relê os planos e pede o resumo do dia com o plano novo. `trainingId`: o plano onde
     *  ficaram os treinos da proposta. */
    const finish = async (trainingId = null) => {
      if (!still()) return failed();
      markAccepted();
      if (trainingId) await dropKept(trainingId, still);
      await get().reloadCoachPlans({ depoisDaResposta: true });
      if (!still()) return failed();
      get().loadDailySummary({ force: true }).catch(() => {});
      return run.answer;
    };
    const readAccepted = () => supabase
      .from('coach_plans')
      .select('id, period_start, period_end, summary, race_id, coach_plan_items(kind, categories)')
      .eq('user_id', userId)
      .eq('status', 'aceite')
      .neq('id', planId);

    /* Um aceite de refeições falhou só a apagar a proposta, já vazia: é o que falta. Sem os itens
       conhece-se pelo resumo, que a coach-chat escreve sempre igual; seguir em frente punha esse
       resumo no plano de treino. */
    if (run.started && itemIds.length === 0 && newPlan.summary === MEALS_PLAN_SUMMARY) {
      run.sent = true;
      const { error: emptyErr } = await supabase.from('coach_plans').delete().eq('id', planId);
      if (emptyErr) { console.error('Error deleting the emptied proposal:', emptyErr); return failed(); }
      return finish();
    }

    /* Refeições e treino nunca se substituem: uma proposta só de refeições entra nos dias do
       plano que há, sem apagar nem cancelar treinos (utils/planMeals.js). */
    if (isMealsPlan(newPlan)) {
      const { data: acceptedPlansNow, error: acceptedReadErr } = await readAccepted();
      if (acceptedReadErr) { console.error('Error reading active plans:', acceptedReadErr); return failed(); }
      const outcome = await acceptMeals(newPlan, acceptedPlansNow, async () => await stopIfAnswered() || markStarted(), still, () => { run.sent = true; });
      if (outcome) {
        if (!('done' in outcome)) return outcome;
        return outcome.done ? finish() : failed();
      }
    }

    /* Grava-se exatamente o que a folha mostrou: ao aceitar a primeira parte, as da base têm de ser `partes`,
       sem outra prometida por pedir. Nas seguintes, as anteriores já estão respondidas; parar por uma parte
       nova é que deixava o plano por metade. */
    if (partes && !run.started && isTrainingPlan(newPlan)) {
      const parts = await readParts();
      if (!parts || !still()) return failed();
      const at = partes.indexOf(planId);
      const shown = at === 0
        ? !parts.promised && parts.ids.length === partes.length && parts.ids.every((id, i) => id === partes[i])
        : at > 0 && !partes.slice(0, at).some((id) => parts.pending.includes(id));
      if (!shown) return { ok: false, reason: PLAN_ANSWER.PARTES };
    }

    // Identificar se esta proposta adapta um plano ativo existente
    let targetPlanId = isMealsPlan(newPlan) ? null : newPlan.supersedes_plan_id;
    /* Um supersedes que já não está aceite (apagado, ou recusado — por exemplo o
       bloco que a parte 1 recusou por inteiro porque nem tinha começado; um bloco
       que só foi FECHADO continua aceite, com o fim encurtado) não serve de alvo:
       ignora-se e procura-se o plano aceite sobreposto — a parte 1, já aceite e
       esticada até à prova —, para a parte 2 se fundir nele (Caso A) e ficar um
       só bloco aceite. Um erro a LER o supersedes não é "não está aceite": não se
       adivinha, devolve-se false (como as escritas do Caso A) e a proposta fica
       pendente. */
    if (targetPlanId) {
      const { data: sup, error: supErr } = await supabase.from('coach_plans').select('id, status, period_start, period_end, summary, coach_plan_items(kind, categories)').eq('id', targetPlanId).maybeSingle();
      if (supErr) { console.error('Error reading superseded plan:', supErr); return failed(); }
      // Um aceite que falhou já o tinha fechado: voltar a ele esticava-o outra vez.
      const closedBefore = run.started && sup && !overlaps(sup, newPlan);
      if (!sup || sup.status !== 'aceite' || isMealsPlan(sup) || closedBefore) targetPlanId = null;
    }
    if (!targetPlanId) {
      const { data: activePlans, error: activeErr } = await readAccepted();
      // Sem esta lista não se sabe se há um plano por baixo: aceitar à parte deixava dois.
      if (activeErr) { console.error('Error reading active plans:', activeErr); return failed(); }

      // Havendo mais de um plano sobreposto, o de TREINO é o que conta: é
      // ele que tem objetivo. Com um .find() simples, um plano só de
      // refeições que viesse primeiro na lista ganhava, a proposta fundia-se
      // nele e o race_id dela perdia-se — e a mudança de objetivo depende
      // deste caminho (observação da segunda revisão pré-deploy).
      // Um plano só de refeições nunca é alvo de uma proposta de treino: fundida
      // nele, a proposta apagava-lhe as refeições e perdia o race_id.
      const overlappingAll = (activePlans || []).filter((p) => !isMealsPlan(p) && overlaps(p, newPlan));
      // Do mesmo tipo da proposta: uma de treino vai ter com o plano de treino,
      // uma só de descansos com um só de descansos, se o houver.
      const overlapping = overlappingAll.find((p) => isTrainingPlan(p) === isTrainingPlan(newPlan)) || overlappingAll[0];
      if (overlapping) {
        targetPlanId = overlapping.id;
      }
    }

    // O plano sobreposto, se houver — é ele que decide entre ajuste e bloco novo.
    let originalPlan = null;
    if (targetPlanId) {
      const { data, error: originalErr } = await supabase
        .from('coach_plans')
        .select('id, period_start, period_end, summary, race_id, coach_plan_items(kind)')
        .eq('id', targetPlanId)
        .single();
      // Sem ele não há onde fundir: seguia até ao fim e dizia «aceite» sem ter aceite nada.
      if (originalErr || !data) { console.error('Error reading the plan to adjust:', originalErr); return failed(); }
      originalPlan = data;
    }

    /* Um plano vinculado a uma prova acaba no dia dela, mesmo que a proposta seja de uma semana: só o
       período, sem criar itens. Lê-se antes de escrever, e grava-se com o próprio aceite: esticado
       depois, uma falha deixava de fora do plano as refeições que já tinham entrado nele. */
    let newEnd = newPlan.period_end;
    if (newPlan.race_id) {
      const { data: race, error: raceErr } = await supabase.from('race_events').select('date').eq('id', newPlan.race_id).maybeSingle();
      if (raceErr) { console.error('Error reading the race of the plan:', raceErr); return failed(); }
      const raceDay = typeof race?.date === 'string' ? race.date.slice(0, 10) : null;
      if (raceDay && raceDay > newEnd) newEnd = raceDay;
    }

    const stop = await stopIfAnswered();
    if (stop) return stop;

    /* As refeições já aceites, nos dias que o plano novo passa a cobrir, entram nele. `hosts`: a
       proposta e, num ajuste, o plano que ela ajusta. Lidas agora, para serem as de agora. */
    const takeInMeals = async (hosts, start, end) => {
      const { data, error } = await readAccepted();
      if (error) { console.error('Error reading accepted meals plans:', error); return failed(); }
      const inTheWay = (data || []).filter((p) => isMealsPlan(p) && overlaps(p, { period_start: start, period_end: end }));
      if (!inTheWay.length) return null;
      const halt = run.started ? null : await markStarted();
      if (halt) return halt;
      return await absorbMeals(hosts, start, end, inTheWay, userId, still) ? null : failed();
    };
    /** As refeições dos treinos que a proposta substitui passam para ela, antes de eles saírem. */
    const keepMeals = async (where) => {
      if (await carryMeals({ planId, userId, still, ...where })) return still() ? null : failed();
      // Outro aparelho pode ter acabado entretanto, e já não há proposta onde as pôr.
      return await stopIfAnswered() || failed();
    };

    // Objetivo novo (a prova-objetivo muda, ou aparece, ou desaparece) não é
    // um ajuste: é um plano novo de raiz, e o bloco antigo fecha na véspera
    // do novo — ver src/utils/planAcceptance.js, e o bug que isto corrige.
    if (originalPlan && planAcceptanceMode(originalPlan, newPlan) === 'new_block') {
      const halt = await markStarted();
      if (halt) return halt;
      const fecho = closeOldBlock(originalPlan, newPlan);
      /* Cada escrita verifica o erro e PÁRA antes de aceitar o plano novo:
         sem transação no cliente, aceitar depois de um fecho falhado deixava
         dois planos aceites sobrepostos com objetivos diferentes — o conflito
         outra vez (M-1 da segunda revisão pré-deploy). Se falhar só o aceite,
         recupera-se sozinho: à segunda tentativa já não há sobreposição e cai
         no caso B. */

      /* Os treinos já FEITOS do bloco antigo a partir do primeiro dia do
         novo passam para o bloco novo, que é o que cobre esses dias. Sem isto
         perdiam-se das vistas do plano: no ramo `reject` o bloco inteiro ia a
         "recusado" — e com ele o treino de hoje, já registado —, e no `close`
         ficavam num bloco que acaba antes deles. O registo da corrida nunca se
         perdia, mas o plano deixava de mostrar que aquele dia foi cumprido
         (observação da terceira revisão pré-deploy de 2026-09-18).

         Vem ANTES do fecho de propósito: se o fecho falhar a seguir, os
         treinos já estão no plano novo e a segunda tentativa não os perde; ao
         contrário, ficavam presos num bloco já fechado.

         Leem-se também os que já estão na proposta: se falhou logo depois de os
         passar, à segunda ainda falta cancelar os repetidos. */
      const { data: feitos, error: feitosErr } = await supabase
        .from('coach_plan_items')
        .select('id, plan_id, planned_date, actual_date, kind')
        .in('plan_id', [originalPlan.id, planId])
        .eq('status', 'concluido')
        .gte('planned_date', newPlan.period_start);
      if (feitosErr) { console.error('Error reading done items of old block:', feitosErr); return failed(); }
      if ((feitos || []).length > 0) {
        const { error: moveErr } = await supabase
          .from('coach_plan_items')
          .update({ plan_id: planId })
          .in('id', feitos.map((i) => i.id));
        if (moveErr) { console.error('Error moving done items to new block:', moveErr); return failed(); }
        /* O dia que conta é o em que o treino foi FEITO: uma corrida de
           quarta feita na terça cancela a de terça do bloco novo, não a de
           quarta (revisão pré-master de 2026-09-18). */
        const feitosPorDia = feitos.map((i) => ({ ...i, planned_date: i.actual_date || i.planned_date }));
        for (const { planned_date, kind } of doneItemKeys(feitosPorDia)) {
          const { error: dupErr } = await supabase
            .from('coach_plan_items')
            .update({ status: 'cancelado' })
            .eq('plan_id', planId)
            .eq('status', 'pendente')
            .eq('planned_date', planned_date)
            .eq('kind', kind);
          if (dupErr) { console.error('Error cancelling redundant item:', dupErr); return failed(); }
        }
      }

      const haltKeep = await keepMeals({ sources: [originalPlan.id], from: newPlan.period_start, end: newEnd, moved: (feitos || []).filter((i) => i.plan_id === planId).map((i) => i.id) });
      if (haltKeep) return haltKeep;

      if (fecho.action === 'reject') {
        const { error: rejectErr } = await supabase.from('coach_plans').update({ status: 'recusado' }).eq('id', originalPlan.id);
        if (rejectErr) { console.error('Error rejecting old block:', rejectErr); return failed(); }
      } else {
        /* O bloco fecha E desvincula-se. Com o race_id lá, ficava vinculado a
           uma prova que já não prepara e a acabar antes dela — e se a data
           dessa prova mudasse depois, o trigger sync_plan_end_to_race_date
           voltava a esticá-lo até ela: dois planos ativos e o conflito de
           volta (B-B da segunda revisão pré-deploy). Primeiro o fecho, depois
           o cancelamento: se o segundo falhar, o bloco já não está ativo, e
           repetir cancela o que faltou (Caso B). */
        const { error: closeErr } = await supabase
          .from('coach_plans')
          .update({ period_end: fecho.period_end, race_id: null })
          .eq('id', originalPlan.id);
        if (closeErr) { console.error('Error closing old block:', closeErr); return failed(); }
        // Os treinos do bloco antigo a partir do dia em que o novo começa
        // cancelam-se — ficariam pendentes fora do período, e o bloco novo
        // tem os seus. O que já passou fica tal como estava.
        const { error: cancelErr } = await keepingNewItems(supabase
          .from('coach_plan_items')
          .update({ status: 'cancelado' })
          .eq('plan_id', originalPlan.id)
          .eq('status', 'pendente')
          .gte('planned_date', fecho.cancelFrom));
        if (cancelErr) { console.error('Error cancelling old block items:', cancelErr); return failed(); }
      }
      const haltMeals = await takeInMeals([planId], newPlan.period_start, newEnd);
      if (haltMeals) return haltMeals;
      if (!still()) return failed();
      /* Sem exigir 'proposto': o bloco antigo já fechou. Se outro aparelho a recusou
         nestes segundos, ficar pela recusa deixava o atleta sem plano nenhum. Nenhuma
         linha é outra coisa: outro aparelho já fundiu a proposta e apagou-a. */
      run.sent = true;
      const { data: accepted, error: acceptErr } = await supabase
        .from('coach_plans')
        .update({ status: 'aceite', accepted_at: new Date().toISOString(), period_end: newEnd })
        .eq('id', planId)
        .select('id');
      if (acceptErr) {
        console.error('Error accepting new-objective plan:', acceptErr);
        return failed();
      }
      if (Array.isArray(accepted) && accepted.length === 0) return answeredElsewhere();
      return finish(planId);
    }

    if (targetPlanId) {
      // ── CASO A: Adaptação In-Place do Plano Ativo ──────────────────────────
      // Só para o MESMO objetivo (ou nenhum dos dois com prova): o vínculo do
      // original mantém-se, e o fim do bloco também.
      if (originalPlan) {
        const finalStart = newPlan.period_start < originalPlan.period_start ? newPlan.period_start : originalPlan.period_start;
        const finalEnd = newEnd > originalPlan.period_end ? newEnd : originalPlan.period_end;
        const finalSummary = newPlan.summary || originalPlan.summary;

        // 1. O que se apaga do plano original: os treinos nas datas que a proposta
        //    SUBSTITUI — menos os já FEITOS: o plano deixava de mostrar esse dia
        //    como cumprido (o registo da corrida em si nunca se perdia).
        //    O fim do que se substitui é o último dia com itens da proposta, não
        //    o period_end dela: com race_id o period_end é o dia da prova, e uma
        //    proposta de 7 dias levava consigo as semanas seguintes do bloco
        //    (plano em partes / "plano ajustado"). O item da prova também não o
        //    alarga: mudar 1 e 3/1 com a prova a 7/2 apagava os de 5 e 7/1. O dia dela
        //    trata-se à parte, só esse dia. Sem itens datados, não se apaga nada.
        //    As refeições que uma aceitação falhada já lhe juntou também não contam.
        const datasDe = (which) => (newPlan.coach_plan_items || []).filter((i) => !isMealOnlyItem(i) && which(i))
          .map((i) => (typeof i?.planned_date === 'string' ? i.planned_date.slice(0, 10) : null))
          .filter(Boolean).sort();
        const propostaDatas = datasDe((i) => !isRacePlanItem(i));
        const ultimoTreino = propostaDatas.length
          ? (propostaDatas.at(-1) < newPlan.period_end ? propostaDatas.at(-1) : newPlan.period_end)
          : null;
        const substitui = [
          ...(ultimoTreino ? [[newPlan.period_start, ultimoTreino]] : []),
          ...[...new Set(datasDe(isRacePlanItem))].filter((d) => d <= newPlan.period_end && !(ultimoTreino && d <= ultimoTreino)).map((d) => [d, d]),
        ];
        const ultimoDia = substitui.at(-1)?.[1] ?? null;
        const substituido = (i) => substitui.some(([de, ate]) => i.planned_date.slice(0, 10) >= de && i.planned_date.slice(0, 10) <= ate);
        // Um a um, e não só pelo intervalo: um pedido atrasado apagava as refeições que outro já lá tinha posto.
        let velhos = [];
        if (ultimoDia) {
          /* Um treino já feito que fica, e um item novo da proposta no mesmo dia
             e tipo, apareciam os dois: cancela-se o novo (como no bloco novo,
             pelo dia em que o treino foi FEITO). Antes de os itens mudarem de
             plano, enquanto ainda são da proposta. */
          const { data: ateAoFim, error: feitosReadErr } = await supabase
            .from('coach_plan_items')
            .select('id, planned_date, actual_date, kind, status')
            .eq('plan_id', targetPlanId)
            .gte('planned_date', newPlan.period_start)
            .lte('planned_date', ultimoDia);
          if (feitosReadErr) { console.error('Error reading the items of the plan:', feitosReadErr); return failed(); }
          const doIntervalo = (ateAoFim || []).filter(substituido);
          const feitos = doIntervalo.filter((i) => i.status === 'concluido');
          velhos = doIntervalo.filter((i) => i.status !== 'concluido').map((i) => i.id);
          const feitosPorDia = feitos.map((i) => ({ ...i, planned_date: i.actual_date || i.planned_date }));
          for (const { planned_date, kind } of doneItemKeys(feitosPorDia)) {
            const { error: dupErr } = await supabase
              .from('coach_plan_items')
              .update({ status: 'cancelado' })
              .eq('plan_id', planId)
              .eq('status', 'pendente')
              .eq('planned_date', planned_date)
              .eq('kind', kind);
            if (dupErr) { console.error('Error cancelling redundant item:', dupErr); return failed(); }
          }
        }
        /* Vários pedidos depois da primeira pergunta: repete-se, mesmo antes de mexer no plano.
           Os limites também esperam por ela: escritos por quem chegou tarde, sobrepunham-se a um
           bloco que o outro aparelho já tinha fechado. */
        const stopNow = await stopIfAnswered() || await markStarted();
        if (stopNow) return stopNow;

        // 2. Atualizar limites e resumo do plano original. trimmed_at e
        //    race_lost_at limpam-se: se o plano tinha encurtado, ou perdido a
        //    prova, este ajuste é a resposta da Carol a isso — o aviso deixa
        //    de ter razão de ser (M-2 da segunda revisão pré-deploy).
        /* Cada escrita verifica o erro e PÁRA (devolve false): uma falha a meio
           não pode contar como aceite. A proposta fica pendente e voltar a
           aceitar repete o que falta — os passos são idempotentes. */
        const { error: limitsErr } = await supabase.from('coach_plans').update({
          period_start: finalStart,
          period_end: finalEnd,
          summary: finalSummary,
          trimmed_at: null,
          race_lost_at: null,
        }).eq('id', targetPlanId);
        if (limitsErr) { console.error('Error updating original plan limits:', limitsErr); return failed(); }

        // 3. Apagar, agora que a proposta está confirmada (ver o intervalo no passo 1).
        if (!still()) return failed();
        // As refeições primeiro, e também sem nada a apagar: um dia já feito tem as dele.
        // `moved`: os que um bloco novo que falhou a meio já tinha passado para a proposta.
        const moved = (newPlan.coach_plan_items || []).filter((i) => i.status === 'concluido').map((i) => i.id);
        for (const [from, last] of substitui) {
          const haltKeep = await keepMeals({ sources: [targetPlanId], from, last, moved });
          if (haltKeep) return haltKeep;
        }
        if (velhos.length > 0) {
          const { error: delErr } = await keepingNewItems(supabase
            .from('coach_plan_items')
            .delete()
            .eq('plan_id', targetPlanId)
            .neq('status', 'concluido')
            .in('id', velhos)
            .gte('planned_date', newPlan.period_start)
            .lte('planned_date', ultimoDia));
          if (delErr) { console.error('Error replacing plan items:', delErr); return failed(); }
        }

        // 4. As refeições já aceites que este plano passa a cobrir.
        const haltMeals = await takeInMeals([planId, targetPlanId], finalStart, finalEnd);
        if (haltMeals) return haltMeals;

        // 5. Mover os novos itens da proposta para o plano original
        const { error: moveErr } = await supabase
          .from('coach_plan_items')
          .update({ plan_id: targetPlanId })
          .eq('plan_id', planId);
        if (moveErr) { console.error('Error moving proposal items:', moveErr); return failed(); }
        if (!still()) return failed();

        // 6. Apagar o contentor temporário da proposta
        run.sent = true;
        const { error: containerErr } = await supabase
          .from('coach_plans')
          .delete()
          .eq('id', planId);
        if (containerErr) { console.error('Error deleting proposal container:', containerErr); return failed(); }
        if (still()) markAccepted();

        /* 7. Aceitar o ajuste é aceitar o plano outra vez: os treinos da proposta que já tinham passado
           não são faltas (utils/missedTrainings.js). Só agora, com tudo feito: uma aceitação que falhou
           a meio não muda a data. Se só isto falhar, o ajuste está aceite à mesma. */
        const { error: acceptedErr } = await supabase
          .from('coach_plans')
          .update({ accepted_at: new Date().toISOString() })
          .eq('id', targetPlanId);
        if (acceptedErr) console.error('Error updating accepted_at of the plan:', acceptedErr);
      }
    } else {
      // ── CASO B: Novo Plano Independente ────────────────────────────────────
      const { data: oldPlans, error: oldPlansErr } = await readAccepted();
      if (oldPlansErr) { console.error('Error reading old plans:', oldPlansErr); return failed(); }
      /* Apareceu um plano por baixo desde a primeira leitura (aceite noutro aparelho): recomeça, e a
         proposta junta-se a ele ou abre um bloco novo. Recusá-lo aqui tirava ao atleta o que ele
         acabou de aceitar. Os de refeições entram já a seguir (takeInMeals). */
      if ((oldPlans || []).some((old) => overlaps(old, newPlan) && (isMealsPlan(newPlan) || !isMealsPlan(old)))) return get().applyPlanAnswer(planId, accept, run);

      /* Um bloco novo que falhou depois de fechar o antigo chega aqui à segunda: os treinos que
         faltou cancelar ficavam por fazer no Início, ao lado dos novos. */
      const closed = (oldPlans || []).filter((old) => !isMealsPlan(old) && old.period_end < newPlan.period_start).map((old) => old.id);
      if (run.started && closed.length && !isMealsPlan(newPlan)) {
        const { error: lateErr } = await keepingNewItems(supabase
          .from('coach_plan_items')
          .update({ status: 'cancelado' })
          .in('plan_id', closed)
          .eq('status', 'pendente')
          .gte('planned_date', newPlan.period_start));
        if (lateErr) { console.error('Error cancelling items of the closed block:', lateErr); return failed(); }
      }
      const haltMeals = isMealsPlan(newPlan) ? null : await takeInMeals([planId], newPlan.period_start, newEnd);
      if (haltMeals) return haltMeals;
      if (!still()) return failed();

      run.sent = true;
      const { data: accepted, error: updateErr } = await supabase
        .from('coach_plans')
        .update({ status: 'aceite', accepted_at: new Date().toISOString(), period_end: newEnd })
        .eq('id', planId)
        .eq('status', 'proposto')
        .select('id');

      if (updateErr) {
        console.error('Error accepting new plan:', updateErr);
        return failed();
      }
      if (Array.isArray(accepted) && accepted.length === 0) return answeredElsewhere();
    }

    return finish(originalPlan ? targetPlanId : planId);
  },

  // Marca um item como concluído — chamado pelo próprio ecrã de registo
  // (RunRegistration/GymRegistration) depois de gravar a corrida/sessão que
  // o cumpre. actualDate pode divergir de planned_date; é essa divergência
  // que corrige os objetivos de nutrição dos dois dias (ver
  // src/utils/nutrition.js e specs/plano-de-treino.md §4).
  // `source` (registo unificado, F3): 'plano' = o atleta escolheu o treino do
  // plano ("Usar o plano" ou "Registar sessão"); 'auto' = um treino livre que
  // riscou o item do dia (decisão 3). Sem `source`, a coluna não muda.
  /* `onlyIfFree`: só se o item ainda não estiver ligado a outro registo (revisão de 58a521d7, 5: «Guardar à
     parte» tirava a ligação ao primeiro). A condição vai na base de dados: o store pode não ter a ligação (feita
     noutro aparelho, ou antes de recarregar). Quem liga o treino ao registo é sempre o cliente, aqui, depois de
     gravar: as analyze-* não o fazem. */
  completePlanItem: async (itemId, { actualDate, runId = null, sessionId = null, source = undefined, onlyIfFree = false }) => {
    const updates = {
      status: 'concluido',
      actual_date: actualDate,
      completed_run_id: runId,
      completed_session_id: sessionId,
      ...(source ? { completion_source: source } : {}),
    };
    let query = supabase.from('coach_plan_items').update(updates).eq('id', itemId);
    if (onlyIfFree) query = query.is('completed_run_id', null).is('completed_session_id', null).select('id');
    const { data, error } = await query;
    if (error) { console.error('Error completing plan item:', error); return false; }
    if (onlyIfFree && (!Array.isArray(data) || data.length === 0)) return false;
    set((state) => ({
      coachPlanItems: state.coachPlanItems.map(i => i.id === itemId ? { ...i, ...updates } : i),
    }));
    return true;
  },

  // Desfaz o completePlanItem: o registo ligado deixou de ser deste item (a
  // data da corrida mudou depois de ela ficar ligada, ou passou a prova).
  reopenPlanItem: async (itemId) => {
    const updates = { status: 'pendente', actual_date: null, completed_run_id: null, completed_session_id: null, completion_source: null, execution_note: null };
    const { error } = await supabase.from('coach_plan_items').update(updates).eq('id', itemId);
    if (error) { console.error('Error reopening plan item:', error); return false; }
    set((state) => ({
      coachPlanItems: state.coachPlanItems.map(i => i.id === itemId ? { ...i, ...updates } : i),
    }));
    return true;
  },

  // Cancelar não apaga — sai da lista ativa e deixa de contar para
  // objetivos de nutrição, mas fica no histórico do plano.
  // Pede as linhas mudadas (revisão da 7.ª crítica): um update que a RLS
  // filtra não dá erro, dá 0 linhas. Sem a linha de volta não mudou nada, e o
  // ecrã não pode dar o item por cancelado (o aviso do Início sumia só ali).
  cancelPlanItem: async (itemId) => {
    const { data, error } = await supabase.from('coach_plan_items').update({ status: 'cancelado' }).eq('id', itemId).select('id');
    if (error) { console.error('Error cancelling plan item:', error); return false; }
    if (!Array.isArray(data) || data.length === 0) { console.error('Error cancelling plan item: nenhuma linha mudou', itemId); return false; }
    set((state) => ({
      coachPlanItems: state.coachPlanItems.map(i => i.id === itemId ? { ...i, status: 'cancelado' } : i),
    }));
    return true;
  },

  /* Troca um treino forte da véspera por corrida leve (14.ª crítica, P1): a ativação de 25 minutos que
     a véspera pede, sem a distância nem a prescrição do treino que lá estava. Devolve o que estava
     (para o «Anular»), ou null. */
  easePlanItem: async (itemId) => {
    const before = (get().coachPlanItems || []).find((i) => i.id === itemId);
    if (!before) return null;
    const patch = EASE_PATCH;
    const ok = await get().updatePlanItem(itemId, patch);
    if (!ok) return null;
    return Object.fromEntries(Object.keys(patch).map((k) => [k, before[k] ?? null]));
  },
  /* O «Anular» da troca (revisão de 1087aa58): só repõe se o item ainda for a ativação que lá pusemos;
     se entretanto mudou (outro dispositivo, a Carol), fica como está. Na BD, o mesmo filtro. Devolve
     true (reposto), 'mudou' ou false (falhou). */
  undoEasePlanItem: async (itemId, before) => {
    const now = (get().coachPlanItems || []).find((i) => i.id === itemId);
    const eased = (i) => !!i && i.status === 'pendente' && i.training_type === EASE_PATCH.training_type
      && Number(i.target_duration_min) === EASE_PATCH.target_duration_min && i.target_distance_km == null;
    if (!eased(now)) return 'mudou';
    const still = accountGuard(get);
    const { data, error } = await supabase.from('coach_plan_items').update(before).eq('id', itemId).eq('status', 'pendente')
      .eq('training_type', EASE_PATCH.training_type).eq('target_duration_min', EASE_PATCH.target_duration_min).select('id');
    if (error) { console.error('Error undoing ease:', error); return false; }
    if (!Array.isArray(data) || data.length === 0) return 'mudou';
    if (!still()) return false;
    set((state) => ({ coachPlanItems: state.coachPlanItems.map((i) => (i.id === itemId ? { ...i, ...before } : i)) }));
    return true;
  },
  /* Muda campos de um treino por fazer do plano. */
  updatePlanItem: async (itemId, patch) => {
    const still = accountGuard(get);
    const { data, error } = await supabase.from('coach_plan_items').update(patch).eq('id', itemId).eq('status', 'pendente').select('id');
    if (error || !Array.isArray(data) || data.length === 0) { console.error('Error updating plan item:', error || itemId); return false; }
    if (!still()) return false;
    set((state) => ({ coachPlanItems: state.coachPlanItems.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) }));
    return true;
  },

  /* Desfaz o cancelPlanItem (o «Anular» do aviso). Só um item que ainda esteja cancelado, e com a
     linha de volta, como ao cancelar. */
  restorePlanItem: async (itemId) => {
    const { data, error } = await supabase.from('coach_plan_items').update({ status: 'pendente' }).eq('id', itemId).eq('status', 'cancelado').select('id');
    if (error || !Array.isArray(data) || data.length === 0) { console.error('Error restoring plan item:', error || itemId); return false; }
    set((state) => ({
      coachPlanItems: state.coachPlanItems.map(i => i.id === itemId ? { ...i, status: 'pendente' } : i),
    }));
    return true;
  },

  // Resumo diário do Coach — 1x por dia, cacheado no servidor
  // (coach_daily_summary). Não refaz o pedido se já houver um resumo de HOJE
  // em memória, a não ser que force=true (botão "Atualizar" do card) ou
  // reload=true (montagem do Início, para apanhar o resumo gerado por outra
  // sessão/dispositivo no mesmo dia). Ver specs/plano-de-treino.md §11.
  //
  // Um pedido de cada vez: enquanto um está em curso, uma segunda chamada
  // (sem force) junta-se a ele em vez de disparar outro. Em desenvolvimento o
  // StrictMode monta o CarolCard duas vezes e saíam DOIS pedidos ao
  // coach-daily-summary a 3 s um do outro — duas chamadas ao modelo, pagas,
  // pelo mesmo resumo (app_logs, 2026-09-11 23:18). Com force, espera-se
  // que o em curso acabe e pede-se de novo — o "Atualizar" não deve ficar
  // com a resposta de um pedido que já ia a meio.
  loadDailySummary: async ({ force = false, reload = false } = {}) => {
    // O dia de Lisboa, o que o servidor escreve no resumo.
    const today = lisbonTodayISO();
    const current = get().dailySummary;
    if (!force && !reload && current?.date === today) return current;

    // O pedido de quem saiu não serve a quem entrou: nem se junta a ele, nem espera por ele.
    const still = accountGuard(get);
    const owner = accountIdOf(get());
    if (dailySummaryInFlight && dailySummaryInFlight.owner === owner) {
      if (!force) return dailySummaryInFlight.promise;
      await dailySummaryInFlight.promise.catch(() => null);
      if (!still()) return null;
    }

    const run = (async () => {
      set({ dailySummaryLoading: true, dailySummaryNotice: null });
      try {
        const { data, error, isQuota, quotaScope, retryAfterMinutes, isDeletionPending } = await invokeEdgeFunctionWithTimeout('coach-daily-summary', { body: { force } });
        // A conta mudou ou saiu: nem o resumo, nem os avisos, nem a intervenção são de quem está.
        if (!still()) return null;
        if (error) {
          /* O pedido para apagar a conta (409, 2026-11-30): sem resumo; o perfil fica com o pedido e
             o Início mostra a linha com a data e o cancelar (CarolDeletionLine). */
          if (isDeletionPending) {
            const cur = get().profile;
            if (cur && !cur.deletion_requested_at) set({ profile: { ...cur, deletion_requested_at: new Date().toISOString() } });
            return null;
          }
          /* A quota sem resumo de hoje (429): a frase dela, em vez de o cartão não dizer nada. */
          if (isQuota) {
            set({ dailySummaryNotice: quotaNotice({ text: error, scope: quotaScope, retryAfterMinutes, nowMs: Date.now(), todayISO: today }) });
            return null;
          }
          console.error('Error loading daily summary:', error);
          return null;
        }
        /* Com force e a quota passada, o servidor devolve o resumo guardado (200, cached) com
           quota + quota_message: sem esta frase, o «Atualizar» parecia não fazer nada. */
        if (data?.quota && typeof data.quota_message === 'string' && data.quota_message.trim()) {
          set({ dailySummaryNotice: quotaNotice({ text: data.quota_message, scope: data.quota, retryAfterMinutes: data.retry_after_minutes, nowMs: Date.now(), todayISO: today }) });
        }
        // A carga que pede conversa abre um assunto por resolver no servidor
        // (runLoadAlert.ts): o Início mostra-o já, sem esperar pela próxima
        // carga do perfil.
        const opened = data?.intervention;
        const profile = get().profile;
        if (opened?.status === 'needed' && profile && !['needed', 'in_progress'].includes(profile.coach_intervention_status)) {
          set({ profile: { ...profile, coach_intervention_status: 'needed', coach_intervention_reason: opened.reason || null } });
        }
        if (data?.summary) {
          set({ dailySummary: data.summary });
          return data.summary;
        }
        return null;
      } finally {
        if (still()) set({ dailySummaryLoading: false });
        if (dailySummaryInFlight === entry) dailySummaryInFlight = null;
      }
    })();
    const entry = { owner, promise: run };
    dailySummaryInFlight = entry;
    return run;
  },

  // Hydration Actions
  /* Tira um copo registado há instantes (o «Anular» do aviso da água). */
  removeWaterLog: async (id) => {
    const still = accountGuard(get);
    const { data, error } = await supabase.from('water_logs').delete().eq('id', id).select('id');
    if (error || !Array.isArray(data) || data.length === 0) { console.error('Error removing water log:', error || id); return false; }
    set((state) => ({ waterLogs: state.waterLogs.filter((w) => w.id !== id) }));
    /* O copo adiou o lembrete seguinte: sem ele, a última atividade volta a ser a de antes. Só se
       ainda for a deste copo (um copo ou um lembrete mais recente não se apaga). Sem esperar: o copo
       já saiu. */
    const activity = waterActivityByLog.get(id);
    waterActivityByLog.delete(id);
    if (activity) queueWaterActivity(async () => {
      const a = await activity;
      if (!a) return;
      // A de antes pode ser a de outro copo já anulado (A e B registados, anula-se A e depois B): recua
      // até à de um que ainda conte. Não se recalcula só pelos copos: o «Adiar» do lembrete também a escreve.
      let before = a.before;
      for (let t = Date.parse(before); undoneWaterActivity.has(t); t = Date.parse(before)) {
        before = undoneWaterActivity.get(t);
        undoneWaterActivity.delete(t);
      }
      undoneWaterActivity.set(Date.parse(a.at), before);
      const { data: back, error: backError } = await supabase.from('profiles')
        .update({ water_last_activity_at: before }).eq('id', a.userId).eq('water_last_activity_at', a.at).select('id');
      if (backError) { console.error('Error restoring water activity:', backError); return; }
      if (back?.length && still()) set((state) => ({ profile: withProfileFields(state.profile, { water_last_activity_at: before }) }));
    }).catch((err) => console.error('Error restoring water activity:', err));
    return true;
  },
  addWaterLog: async (amount, userId) => {
    const still = accountGuard(get);
    try {
      const now = new Date();
      // lisbon timezone date string
      const dateStr = now.toLocaleDateString('en-CA', { timeZone: 'Europe/Lisbon' }); 
      const newLog = {
        user_id: userId,
        amount_ml: amount,
        date: dateStr,
        created_at: now.toISOString()
      };
      
      // Update profile last activity (fire and forget to not block UI; ver a fila acima)
      const at = now.toISOString();
      const local = get().profile?.water_last_activity_at ?? null;
      const recordActivity = async () => {
        // A de antes lê-se da BD: o cron dos lembretes também a escreve, e a do store pode ser velha.
        let before = local;
        try {
          const { data: row, error: readError } = await supabase.from('profiles').select('water_last_activity_at').eq('id', userId).maybeSingle();
          if (!readError && row) before = row.water_last_activity_at ?? null;
        } catch { /* fica a do store */ }
        const { error: err } = await supabase.from('profiles').update({ water_last_activity_at: at }).eq('id', userId);
        if (err) return null;
        if (still()) set(state => ({ profile: withProfileFields(state.profile, { water_last_activity_at: at }) }));
        return { userId, at, before };
      };
      // Um pedido só, com o lugar na fila guardado já: a ordem é a dos toques, e não a das respostas.
      const saved = Promise.resolve(supabase.from('water_logs').insert(newLog).select().single());
      const activity = queueWaterActivity(async () => {
        const { error: insertError } = await saved;
        if (insertError) return null;
        return recordActivity();
      }).catch((e) => { console.error('Error updating water activity:', e); return null; });
      const { data, error } = await saved;
      if (error) throw error;
      waterActivityByLog.set(data.id, activity);
      
      // Update local store for immediate feedback
      if (still()) set(state => ({ waterLogs: [data, ...state.waterLogs] }));
      
      return data;
    } catch (err) {
      console.error('Error in addWaterLog:', err);
      return null;
    }
  },
  
  /* Fecha o arranque: grava as respostas do onboarding no perfil e marca-o
     como feito. Serve dois casos — o fim dos seis passos (com `updates`) e a
     marcação silenciosa de quem já tinha dados antes desta coluna existir
     (sem `updates`, ver utils/onboarding.js).

     Tolerância deliberada ao erro: `profiles.onboarding_done` pode ainda não
     existir na base de dados quando este código chega ao browser (a migração
     20260911180000 e o deploy do frontend são independentes). Nesse caso o
     UPDATE inteiro falha — e com ele perdiam-se também as respostas. Por isso
     repete-se o UPDATE sem a coluna nova, e a marca fica na mesma em
     localStorage por utilizador: o arranque não volta a aparecer neste
     dispositivo, que é o que o atleta nota. O store é atualizado sempre,
     mesmo com a base de dados a recusar, para a interface seguir em frente.

     `confirmar` (o fim do arranque, 19.ª crítica, P1): só se marca (store e localStorage) depois de o
     servidor aceitar as respostas, com ou sem a coluna. Recusadas, devolve false e não marca nada: o
     arranque fica aberto com o rascunho, em vez de abrir o Início e as perder em silêncio. A marcação
     silenciosa do App continua otimista e não insiste. */
  markOnboardingDone: async (updates = {}, { confirmar = false } = {}) => {
    const userId = get().session?.user?.id || get().profile?.id;
    // Trocada a conta durante a gravação, não se marca nem se põe no perfil de outra (revisão da 19.ª, médio 15).
    const still = accountGuard(get);
    const marcar = () => {
      if (!still()) return;
      markOnboardingDoneLocally(userId);
      set((state) => ({ profile: withProfileFields(state.profile, { ...updates, onboarding_done: true }) }));
    };
    if (!confirmar) marcar();
    if (!userId) return false;

    const { error } = await supabase.from('profiles').update({ ...updates, onboarding_done: true }).eq('id', userId);
    if (!error) {
      // O set otimista acima corre ANTES do UPDATE: a releitura que a subscrição
      // do fim do ficheiro dispara ainda não vê a linha que o trigger escreve
      // agora. Relê-se depois da gravação (a guarda de sequência descarta a
      // anterior). (2026-10-04)
      if (confirmar) marcar();
      if (GOAL_KEYS.some((k) => k in updates)) get().reloadGoalHistory?.();
      return true;
    }

    console.error('Erro a gravar onboarding_done (a coluna já existe?):', error);
    if (Object.keys(updates).length === 0) return false;
    const { error: fallbackError } = await supabase.from('profiles').update(updates).eq('id', userId);
    if (fallbackError) {
      console.error('Erro a gravar as respostas do arranque:', fallbackError);
      return false;
    }
    // A coluna falta mas as respostas ficaram: a marca local é a rede deste dispositivo.
    if (confirmar) marcar();
    if (GOAL_KEYS.some((k) => k in updates)) get().reloadGoalHistory?.();
    return true;
  },

  // scope: 'next' (o próximo lembrete), 'today' (hoje) ou 'off' (volta a lembrar: o «Anular»).
  snoozeWaterReminder: async (userId, scope = 'next') => {
    const still = accountGuard(get);
    try {
      // lisbon time helper
      const lisbonDateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Lisbon' }); 
      const updates = scope === 'next'
        ? { water_last_activity_at: new Date().toISOString() }
        : scope === 'off' ? { water_reminder_muted_date: null }
        : { water_reminder_muted_date: lisbonDateStr };
        
      const { error } = await supabase.from('profiles').update(updates).eq('id', userId);
      if (error) throw error;
      
      if (still()) set(state => ({ profile: withProfileFields(state.profile, updates) }));
      return true;
    } catch (err) {
      console.error('Error snoozing water reminder:', err);
      return false;
    }
  },

  // ── Check-in diário (Fase 2, ações 2.1 a 2.3) ───────────────────────────
  /* Grava o check-in de hoje (um por dia; editar substitui). Se trouxer um
     alarme novo — dor ≥ 4, sono mau persistente, ciclo parado —, abre uma
     intervenção: é o mesmo canal que as análises usam, o Início mostra "A
     Carol precisa de falar contigo" e o chat abre já com o motivo. Não se
     sobrepõe a uma intervenção que já esteja em curso. Devolve
     { ok, alarms } com os alarmes NOVOS. */
  saveDailyCheckin: async (values) => {
    const profile = get().profile;
    const userId = get().session?.user?.id || profile?.id;
    if (!userId) return { ok: false, alarms: [] };
    const still = accountGuard(get);
    const date = values.date || todayISO();
    const row = {
      user_id: userId,
      date,
      sleep: values.sleep ?? null,
      energy: values.energy ?? null,
      stress: values.stress ?? null,
      pain: values.pain ?? null,
      pain_location: values.pain > 0 && values.pain_location ? String(values.pain_location).trim().slice(0, 80) || null : null,
      // Sem consentimento, o campo nem sai do telemóvel.
      period_today: profile?.cycle_tracking_consent_at ? (values.period_today ?? null) : null,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from('daily_checkins')
      .upsert(row, { onConflict: 'user_id,date' })
      .select()
      .single();
    if (error) { console.error('Erro a gravar o check-in:', error); return { ok: false, alarms: [] }; }

    // Gravado, mas a conta já é outra: nada disto é de quem está (nem as listas, nem o alarme, nem o resumo).
    if (!still()) return { ok: true, alarms: [], opened: false };

    const before = get().dailyCheckins;
    const after = mergeCheckin(before, data || row);
    set({ dailyCheckins: after });

    const alarms = newCheckinAlarms(before, after, date, profile);
    /* Com o perfil por ler, decide pelo que está no servidor (revisão de ed155713): sem isto, uma dor 6 posta por
       engano e corrigida antes de o perfil chegar deixava a intervenção 'needed', e uma dor 6 substituía uma conversa
       'in_progress'. Sem resposta, não abre nem fecha nada. */
    let estado = profile?.id ? profile : null;
    if (!estado) {
      const { data: lido, error: lerErr } = await supabase
        .from('profiles')
        .select('id, coach_intervention_status, coach_intervention_reason')
        .eq('id', userId)
        .maybeSingle();
      if (!still()) return { ok: true, alarms: [], opened: false };
      if (lerErr || !lido) {
        if (lerErr) console.error('Erro a ler a intervenção antes do check-in:', lerErr);
        /* A dor não se perde por uma leitura falhada (revisões de 9df9c5cb e 64b1faab): o dia fica por decidir, a
           sobreviver a recarregar, e decide-se quando o perfil chegar (decidePendingIntervention), com os check-ins
           de então. Só o dia: a dor e o motivo releem-se na decisão. */
        if (alarms.length) addPendingInterventionDay(userId, date);
        get().loadDailySummary({ force: true }).catch(() => {});
        if (pendingInterventionDays(userId).length) get().decidePendingIntervention?.();
        return { ok: true, alarms, opened: false };
      }
      estado = lido;
    }
    const pending = ['needed', 'in_progress'].includes(estado.coach_intervention_status);
    /* Corrigido o check-in que abriu a intervenção — uma dor 5 posta por
       engano e corrigida para 0 —, a intervenção fecha-se: o chat já não
       abre sobre uma dor que o atleta retirou (revisão de 2026-09-26). Só a
       deste dia e ainda por falar ('needed'): uma conversa já em curso fica.
       A régua é a do popup (checkinReasonNow), e o update só pega se o
       motivo ainda for o mesmo, como no fecho das metas. */
    let fechou = false;
    const aberto = estado.coach_intervention_status === 'needed' ? readCheckinReason(estado.coach_intervention_reason) : null;
    if (aberto?.date === date && checkinReasonNow(aberto, after, date, profile).corrigido) {
      const resolved = { coach_intervention_status: 'resolved', coach_intervention_reason: null };
      const { data: rows, error: fechoErr } = await supabase
        .from('profiles')
        // O desfecho vai só no update (5.5): o trigger consome-o.
        .update({ ...resolved, coach_intervention_outcome: INTERVENTION_OUTCOME.FALSO_POSITIVO })
        .eq('id', userId)
        .eq('coach_intervention_reason', estado.coach_intervention_reason)
        .select('id');
      if (!still()) return { ok: true, alarms, opened: false };
      if (fechoErr) console.error('Erro a fechar a intervenção do check-in corrigido:', fechoErr);
      else if ((rows || []).length > 0) { fechou = true; set({ profile: withProfileFields(get().profile, resolved) }); }
    }
    /* Com um dia por decidir, decide sempre a mesma função (decidePendingIntervention), com os check-ins de agora:
       corrigir esse check-in não limpa a marca. */
    if (pendingInterventionDays(userId).length) {
      if (alarms.length) addPendingInterventionDay(userId, date);
      const opened = await get().decidePendingIntervention?.();
      get().loadDailySummary({ force: true }).catch(() => {});
      return { ok: true, alarms, opened: !!opened };
    }
    // Um alarme novo no mesmo check-in pode abrir a sua, depois de a antiga fechar.
    // `opened`: se abriu de facto — com outra pendente, o alarme não abre
    // conversa nenhuma, e o aviso não a pode prometer (revisão de 2026-09-26).
    let opened = false;
    if (alarms.length && (!pending || fechou)) {
      // Com a data do check-in (pedido 2026-09-26): o popup lido na quinta
      // dizia "o teu check-in de hoje" de um check-in de terça.
      const reason = interventionReasonFor(alarms, date);
      const { error: upErr } = await supabase
        .from('profiles')
        // A origem vai com a abertura (5.5): o trigger guarda-a em
        // coach_interventions e limpa-a — não entra no perfil do store.
        .update({ coach_intervention_status: 'needed', coach_intervention_reason: reason, coach_intervention_origin: INTERVENTION_ORIGIN.CHECKIN })
        .eq('id', userId);
      if (!still()) return { ok: true, alarms, opened: !upErr };
      if (upErr) console.error('Erro a abrir a intervenção do check-in:', upErr);
      else {
        opened = true;
        set({ profile: withProfileFields(get().profile, { coach_intervention_status: 'needed', coach_intervention_reason: reason }) });
      }
    }
    // O cartão diário é gerado uma vez por dia, muitas vezes antes do
    // check-in: refaz-se para a Carol do Início saber como ele acordou.
    get().loadDailySummary({ force: true }).catch(() => {});
    return { ok: true, alarms, opened };
  },

  /* A intervenção do check-in que ficou por decidir (revisões de 9df9c5cb e 64b1faab): a leitura do perfil falhou ao
     gravar um check-in com alarme. Com o perfil e os check-ins lidos, relê os alarmes de cada dia marcado nos check-ins
     de agora e abre pelo mais recente que ainda tiver um, com o motivo escrito nesse momento. O pedido só pega sem
     conversa em curso (filtro no update). As marcas só saem depois de o servidor responder: sem alarme nenhum, saem
     logo. Devolve true se abriu. O App chama isto quando o perfil chega e ao voltar à app. */
  decidePendingIntervention: async () => {
    const s = get();
    const userId = s.session?.user?.id || null;
    if (!userId || s.profile?.id !== userId || userId === 'demo-user') return false;
    const dias = pendingInterventionDays(userId);
    if (!dias.length || decidingIntervention) return false;
    if (!sliceRead(s, ['checkins'])) return false;
    decidingIntervention = true;
    try {
      const checkins = s.dailyCheckins || [];
      // Só os alarmes desse dia que não existiam sem ele: um sono já falado não volta (revisão de 99ea62b6).
      const comAlarme = [...dias].sort().reverse().map((d) => ({ d, alarms: newCheckinAlarms(checkins.filter((c) => c?.date !== d), checkins, d, s.profile) })).find((x) => x.alarms.length);
      if (!comAlarme) { clearPendingInterventionDays(userId, dias); return false; }
      const reason = interventionReasonFor(comAlarme.alarms, comAlarme.d);
      const still = accountGuard(get);
      const { data: rows, error } = await Promise.resolve(supabase
        .from('profiles')
        .update({ coach_intervention_status: 'needed', coach_intervention_reason: reason, coach_intervention_origin: INTERVENTION_ORIGIN.CHECKIN })
        .eq('id', userId)
        .or('coach_intervention_status.is.null,coach_intervention_status.not.in.(needed,in_progress)')
        .select('id')).catch((err) => ({ data: null, error: err }));
      if (error) { console.error('Erro a abrir a intervenção por decidir:', error); return false; }
      // Respondeu: os dias lidos estão decididos (os que entraram entretanto ficam).
      clearPendingInterventionDays(userId, dias);
      if (!still() || !(rows || []).length) return false;
      set({ profile: withProfileFields(get().profile, { coach_intervention_status: 'needed', coach_intervention_reason: reason }) });
      // Corrigido enquanto o pedido ia a caminho: fecha-se já, como em saveDailyCheckin (revisão de 99ea62b6).
      if (checkinReasonNow(readCheckinReason(reason), get().dailyCheckins, comAlarme.d, get().profile).corrigido) {
        const resolved = { coach_intervention_status: 'resolved', coach_intervention_reason: null };
        const { error: e2 } = await supabase.from('profiles').update({ ...resolved, coach_intervention_outcome: INTERVENTION_OUTCOME.FALSO_POSITIVO }).eq('id', userId).eq('coach_intervention_reason', reason).select('id');
        if (!e2 && still()) set({ profile: withProfileFields(get().profile, resolved) });
        return false;
      }
      return true;
    } finally {
      decidingIntervention = false;
    }
  },

  /* O consentimento para registar o ciclo (ação 2.3). Retirá-lo apaga o
     ciclo de todos os check-ins no servidor (trigger da migration
     daily_checkins) — aqui limpa-se também a cópia local. */
  setCycleConsent: async (on) => {
    const profile = get().profile;
    if (!profile?.id) return false;
    const still = accountGuard(get);
    const value = on ? new Date().toISOString() : null;
    const { error } = await supabase.from('profiles').update({ cycle_tracking_consent_at: value }).eq('id', profile.id);
    if (error) { console.error('Erro a gravar o consentimento do ciclo:', error); return false; }
    if (!still()) return true;
    set((s) => ({
      profile: withProfileFields(s.profile, { cycle_tracking_consent_at: value }),
      dailyCheckins: on ? s.dailyCheckins : s.dailyCheckins.map((c) => ({ ...c, period_today: null })),
    }));
    return true;
  },

  /* Os consentimentos de privacidade da comparação por percentil
     (gamificação, Fase 5). Dois âmbitos INDEPENDENTES:
       'stats_pool'  — entrar no denominador das distribuições, sem nome;
       'leaderboard' — aparecer com nome abreviado nas tabelas.
     Conceder um nunca implica o outro.

     A ordem das duas escritas não é indiferente: PRIMEIRO o livro
     (privacy_consents), só DEPOIS a cache no perfil. O livro é o que o art.
     7.º/1 do RGPD obriga a poder demonstrar; se a segunda escrita falhar,
     fica um livro certo e uma cache atrasada — o contrário deixava um estado
     ativo que ninguém consegue provar ter sido consentido.

     RETIRAR 'stats_pool' RETIRA TAMBÉM 'leaderboard', e é a única cascata
     que existe: a tabela com nomes mostra a métrica, e a métrica vem do
     denominador. Sair do denominador e continuar numa tabela era impossível
     de cumprir. Cascata só a retirar, nunca a conceder — e o ecrã diz-lo
     antes de acontecer. */
  setPrivacyConsent: async (kind, on, { policyVersion = TABELAS_POLICY_VERSION, source = 'app' } = {}) => {
    const profile = get().profile;
    if (!profile?.id) return false;
    if (kind !== 'stats_pool' && kind !== 'leaderboard') return false;

    const still = accountGuard(get);
    const agora = new Date().toISOString();
    const retiraTambemTabelas = kind === 'stats_pool' && !on && !!profile.leaderboard_consent_at;
    const kinds = retiraTambemTabelas ? [kind, 'leaderboard'] : [kind];

    const { error: erroLivro } = await supabase.from('privacy_consents').insert(
      kinds.map((k) => ({
        user_id: profile.id,
        kind: k,
        granted_at: on ? agora : null,
        revoked_at: on ? null : agora,
        policy_version: policyVersion,
        source,
      })),
    );
    if (erroLivro) { console.error('Erro a registar o consentimento:', erroLivro); return false; }

    const patch = {};
    for (const k of kinds) patch[`${k === 'stats_pool' ? 'stats_pool' : 'leaderboard'}_consent_at`] = on ? agora : null;
    /* O nome abreviado só existe com o consentimento das tabelas. A retirar,
       é o trigger clear_leaderboard_name_on_consent_revoked que o limpa no
       servidor — aqui espelha-se, para a UI não ficar a mostrar um nome que
       já não há. */
    if (kind === 'leaderboard' && on) patch.leaderboard_display_name = profile.leaderboard_display_name || null;
    if (kinds.includes('leaderboard') && !on) patch.leaderboard_display_name = null;

    const { error } = await supabase.from('profiles').update(patch).eq('id', profile.id);
    if (error) { console.error('Erro a gravar o consentimento no perfil:', error); return false; }
    if (!still()) return true;
    set((s) => ({ profile: withProfileFields(s.profile, patch) }));
    return true;
  },

  /* O nome abreviado das tabelas. Só se grava com o consentimento
     'leaderboard' ativo — sem ele não há nome para mostrar em lado nenhum. */
  setLeaderboardDisplayName: async (nome) => {
    const profile = get().profile;
    if (!profile?.id || !profile.leaderboard_consent_at) return false;
    const still = accountGuard(get);
    const valor = (nome || '').trim() || null;
    const { error } = await supabase.from('profiles').update({ leaderboard_display_name: valor }).eq('id', profile.id);
    if (error) { console.error('Erro a gravar o nome das tabelas:', error); return false; }
    if (!still()) return true;
    set((s) => ({ profile: withProfileFields(s.profile, { leaderboard_display_name: valor }) }));
    return true;
  },

  /* Apagar todos os check-ins do atleta (privacidade, pendente da Fase 2).
     O RLS "own daily_checkins" é FOR ALL: só apaga as linhas dele. */
  deleteAllCheckins: async () => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return false;
    const still = accountGuard(get);
    const { error } = await supabase.from('daily_checkins').delete().eq('user_id', userId);
    if (error) { console.error('Erro a apagar os check-ins:', error); return false; }
    clearPendingInterventions(userId);
    if (still()) set({ dailyCheckins: [] });
    return true;
  },

  // ── O que o Início mostrou (ação 2.4) ───────────────────────────────────
  /* Uma linha por dia, tipo e chave em coach_impressions — a Carol lê-as
     para saber o que o atleta já viu. Best-effort e silencioso: uma falha
     aqui nunca pode estragar o Início.

     A data é a de Lisboa (lisbonTodayISO), a mesma que o servidor usa ao
     ler as impressões do dia (fetchImpressionsBlock em carolMemory.ts). Com
     a data local do telemóvel, uma abertura à meia-noite e meia noutro fuso
     caía no dia errado e o cartão não a via.

     Os dois conjuntos (ação 5.1) são o que já foi mostrado e o que já foi
     dispensado nos últimos 14 dias, em qualquer dispositivo: chaves
     compostas kind + ':' + key. Vazios até loadInitialData os encher; os
     decisores (boas-vindas, momentos, balanço) recebem-nos por parâmetro. */
  impressionShown: new Set(),
  impressionDismissed: new Set(),
  lastWelcomeAt: null,

  logImpression: async ({ kind, key, title = null }) => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId || !kind || !key) return;
    const k = String(key).slice(0, 200);
    const still = accountGuard(get);
    try {
      const { error } = await supabase.from('coach_impressions').upsert(
        { user_id: userId, date: lisbonTodayISO(), kind, key: k, title: title ? String(title).slice(0, 200) : null },
        { onConflict: 'user_id,date,kind,key', ignoreDuplicates: true },
      );
      if (error) { console.warn('coach_impressions:', error.message); return; }
      if (!still()) return;
      // Gravou: este telemóvel fica coerente sem reler (ação 5.1).
      set((s) => ({ impressionShown: new Set(s.impressionShown).add(`${kind}:${k}`) }));
    } catch (e) {
      console.warn('coach_impressions:', e);
    }
  },

  logImpressionDismissed: async ({ kind, key, title = null }) => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId || !kind || !key) return;
    const k = String(key).slice(0, 200);
    const still = accountGuard(get);
    try {
      const { error } = await supabase.from('coach_impressions').upsert(
        { user_id: userId, date: lisbonTodayISO(), kind, key: k, title: title ? String(title).slice(0, 200) : null, dismissed_at: new Date().toISOString() },
        { onConflict: 'user_id,date,kind,key' },
      );
      if (error) { console.warn('coach_impressions:', error.message); return; }
      if (!still()) return;
      // Dispensado também foi mostrado: entra nos dois conjuntos (ação 5.1).
      set((s) => ({
        impressionShown: new Set(s.impressionShown).add(`${kind}:${k}`),
        impressionDismissed: new Set(s.impressionDismissed).add(`${kind}:${k}`),
      }));
    } catch (e) {
      console.warn('coach_impressions:', e);
    }
  },

  /* Volta a ler só as impressões (ação 5.1): ao regressar à app, antes de
     decidir as boas-vindas, porque o outro telemóvel pode ter saudado esta
     faixa entretanto e loadInitialData corre no máximo uma vez por minuto.
     Sem sessão não há nada a ler. Nunca rejeita: quem chama segue em frente,
     e em erro os conjuntos ficam como estavam. */
  refreshImpressionKeys: async () => {
    const userId = get().session?.user?.id || get().profile?.id;
    if (!userId) return;
    const still = accountGuard(get);
    try {
      const { data, error } = await queryImpressionKeys(userId);
      if (error) { console.warn('coach_impressions:', error.message); return; }
      if (!still()) return;
      applyImpressionRows(set, get, data);
    } catch (e) {
      console.warn('coach_impressions:', e);
    }
  },

  // Fetch initial user data (called after login)
  /* O carregamento inicial (e o de cada regresso à app).

     Arranque preso no logo (relatado 2026-09-24, 19:36): um pedido
     (coach_plan_items) ficou 37 s preso na rede do telemóvel; o servidor
     respondeu em milissegundos quando o pedido lá chegou. Isto esperava por
     tudo sem limite, o isInitializing não descia e o logo não saía — e a
     rede de segurança de 30 s do index.html já estava desligada, porque a
     app adota o logo. Agora:
     - espera no máximo INITIAL_LOAD_BUDGET_MS; o que não chegou continua em
       segundo plano e entra no store quando chegar (dataPending fica true
       até lá — o Início, o onboarding e as boas-vindas não tiram conclusões
       de listas que ainda não vieram);
     - todos os pedidos saem juntos (o perfil ia primeiro, sozinho);
     - num recarregamento do mesmo utilizador, um pedido que falha ou chega
       atrasado mantém o que já lá estava; ao mudar de conta, as listas da
       anterior limpam-se logo, para nada passar de uma conta para a outra;
     - com { join: true } (arranque, eventos de sessão, regresso à app), uma
       chamada para o mesmo utilizador enquanto outra corre junta-se a ela:
       o INITIAL_SESSION e o getSession do arranque disparavam dois
       carregamentos no mesmo segundo. Sem join (depois de gravar ou apagar
       um registo) é sempre um carregamento novo — o que já corria pode ter
       começado antes da gravação; o mais recente ganha, fatia a fatia. */
  dataPending: false,
  /* Que fatias do carregamento inicial já chegaram (ou já falharam — nada mais
     há a esperar), por nome do pedido: { meals: true, training: true, ... }.
     Escrito em runInitialLoad no mesmo set que aplica a fatia. Serve a quem
     só precisa de uma parte dos dados (o separador da Evolução que vai
     animar os gráficos) e não deve esperar pelo `dataPending` global, que
     pode durar até 45 s por uma fatia sem nada a ver. Ler SEMPRE por
     sliceReady(state, [...]) — que também trata o demo e os dados já
     carregados (dataPending desligado). Só se limpa ao mudar de conta.
     Atenção ao tempo (2026-10-05): o que chega dentro do orçamento de 10 s
     só entra aqui no set único do fim do orçamento (ou quando tudo chega,
     se for antes). Até lá isto fica vazio — ver sliceReady. */
  loadedSlices: {},
  /* As fatias do carregamento inicial que falharam (21.ª crítica, n.º 2), { fatia: true }. Uma falha conta como
     chegada para os gráficos (loadedSlices), mas a conta não se dá por nova enquanto houver alguma (isFirstDay). */
  failedSlices: {},
  /* As fatias já lidas nesta conta, { fatia: true } (revisão de c4295d30): posta só numa resposta boa, limpa ao trocar
     de conta. Uma releitura que falha com os dados bons no store não tira a marca: «não se sabe» quer dizer
     «nunca lida» (sliceKnown). failedSlices fica para o «Tentar de novo». */
  readSlices: {},
  /* O dia da última leitura boa de cada fatia, { fatia: 'AAAA-MM-DD' }: ao voltar à app dias depois, os dados são os de
     então até à releitura, e um «Percebi» não se larga com eles (utils/insightState.js, freshSlices). */
  sliceDays: {},
  /** Repete só as fatias que falharam. Com um carregamento a meio, espera por ele. */
  retryFailedSlices: () => {
    const userId = get().session?.user?.id;
    if (!userId) return Promise.resolve();
    if (initialLoad && initialLoad.userId === userId) return initialLoad.promise;
    const only = new Set(Object.keys(get().failedSlices || {}));
    if (!only.size) return Promise.resolve();
    const promise = runInitialLoad(set, get, userId, { only })
      .catch((err) => console.error('Error retrying failed slices:', err))
      .finally(() => { if (initialLoad?.promise === promise) initialLoad = null; });
    initialLoad = { userId, promise, retry: true };
    return promise;
  },
  loadInitialData: (userId, { join = false } = {}) => {
    // Uma gravação que acabou depois de outra conta entrar pedia os dados de quem saiu, e limpava os de quem está.
    const active = get().session?.user?.id;
    if (active && userId !== active) return Promise.resolve();
    /* Uma repetição a meio não é um carregamento (revisão de 3d4bf6bc): voltar à app juntava-se a ela e não relia
       nada. Só se junta a um carregamento inteiro. */
    if (join && initialLoad && initialLoad.userId === userId && !initialLoad.retry) return initialLoad.promise;
    const promise = runInitialLoad(set, get, userId)
      .catch((err) => console.error('Error loading initial data:', err))
      .finally(() => { if (initialLoad?.promise === promise) initialLoad = null; });
    initialLoad = { userId, promise };
    return promise;
  }
}));

export const INITIAL_LOAD_BUDGET_MS = 10000;

// A intervenção do check-in por decidir, por conta (ver decidePendingIntervention): só os dias.
let decidingIntervention = false;
const pendingInterventionKey = (userId) => `ironcoach:u:${userId}:intervencao-por-decidir`;
// Com o localStorage cheio ou bloqueado, a marca fica em memória nesta sessão.
const pendingInterventionMemory = new Map();
const DIA_MARCADO = /^\d{4}-\d{2}-\d{2}$/;
export function pendingInterventionDays(userId) {
  if (!userId) return [];
  if (pendingInterventionMemory.has(userId)) return [...pendingInterventionMemory.get(userId)];
  let raw = null;
  try { raw = localStorage.getItem(pendingInterventionKey(userId)); } catch { return []; }
  if (raw == null) return [];
  let v = null;
  try { v = JSON.parse(raw); } catch { v = null; }
  const lista = Array.isArray(v?.days) ? v.days : [];
  const dias = lista.filter((d) => typeof d === 'string' && DIA_MARCADO.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)));
  // Estragada (ou de outra versão): ignora-se e sai.
  if (!dias.length || dias.length !== lista.length) writePendingInterventionDays(userId, dias);
  return [...new Set(dias)];
}
function writePendingInterventionDays(userId, dias) {
  try {
    if (dias.length) localStorage.setItem(pendingInterventionKey(userId), JSON.stringify({ days: dias }));
    else localStorage.removeItem(pendingInterventionKey(userId));
    pendingInterventionMemory.delete(userId);
  } catch {
    if (dias.length) pendingInterventionMemory.set(userId, new Set(dias)); else pendingInterventionMemory.delete(userId);
  }
}
function addPendingInterventionDay(userId, date) {
  if (!userId || !DIA_MARCADO.test(date || '')) return;
  const dias = pendingInterventionDays(userId);
  if (!dias.includes(date)) writePendingInterventionDays(userId, [...dias, date]);
}
function clearPendingInterventionDays(userId, dias) {
  writePendingInterventionDays(userId, pendingInterventionDays(userId).filter((d) => !dias.includes(d)));
}
/** Sem nada por decidir nesta conta: ao sair, ao pedir para apagar a conta, e com «Eliminar todos» os check-ins. */
export function clearPendingInterventions(userId) {
  if (!userId) return;
  pendingInterventionMemory.delete(userId);
  try { localStorage.removeItem(pendingInterventionKey(userId)); } catch { /* sem storage */ }
}
let initialLoad = null; // { userId, promise } — o carregamento em curso
let loadedDataUserId = null; // de quem são as listas que estão no store
let completeUserId = null; // de quem foi o último carregamento que chegou todo
let loadSeq = 0;
const sliceSeq = {}; // por fatia, o pedido que a escreveu por último (writeTok)
/* Um número por pedido, carregamento ou repetição (revisão de 3d4bf6bc): duas repetições seguidas partilhavam o
   número do carregamento, e a primeira, atrasada, repunha dados velhos por cima da segunda (o <= deixava). */
let writeTok = 0;

const EMPTY_DATA = {
  profile: null, isAdmin: false, meals: [], runs: [], gymSessions: [], bodyAssessments: [], waterLogs: [], goalHistory: [],
  coachMessages: [], coachSuggestions: [], coachLoading: false, coachIntent: null, coachNotes: [], coachNotesReadFor: null, dailySummaryLoading: false, raceEvents: [], coachPlans: [], coachGoalProposals: [], coachPlanItems: [], shoes: [], dailyCheckins: [], dailySummary: null, dailySummaryNotice: null,
  percentileSnapshots: [], leaderboardEntries: [],
  trainingLoadedFor: null,
  loadedSlices: {},
  failedSlices: {},
  readSlices: {},
  sliceDays: {},
  cup: CUP_EMPTY,
};
// Para os testes: o que se limpa ao trocar de conta (revisão do af9d2cb4 — o aviso de quota do A ao B).
export const __emptyDataForTests = EMPTY_DATA;
/* Sair da conta: as listas vão-se embora (setSession) e o que se sabia delas também. Sem isto, voltar a
   entrar com a mesma conta contava como já carregado e o arranque concluía sobre listas vazias; e um
   carregamento dela ainda a meio escrevia no store sem ninguém lá. */
function forgetLoadedAccount() {
  loadedDataUserId = null;
  completeUserId = null;
  initialLoad = null;
  loadSeq += 1;
}
/** O dataPending nunca dura mais do que isto: um pedido que nunca responde
 *  não pode deixar o onboarding, as boas-vindas e o primeiro dia à espera
 *  para sempre (revisão pré-deploy de 90bfa9b). */
export const DATA_PENDING_MAX_MS = 45000;

/** Resolve quando os dados do primeiro carregamento chegaram todos (ou o
 *  dataPending passou do prazo). Para o que só pode decidir com tudo: o
 *  ecrã reposto depois de o Android matar a app, a notificação que a abriu. */
export function whenDataReady() {
  return new Promise((resolve) => {
    if (!useAppStore.getState().dataPending) { resolve(); return; }
    const unsubscribe = useAppStore.subscribe((s) => {
      if (!s.dataPending) { unsubscribe(); resolve(); }
    });
  });
}

/* Os nomes por que os ecrãs conhecem os dados → o pedido (fatia) que os traz
   em runInitialLoad. Corridas e ginásio vêm no mesmo pedido de propósito
   (ver o comentário em 'training'); o corpo, a água e os planos têm o nome da
   tabela. Um nome que não está aqui conta como o nome do próprio pedido. */
export const SLICE_ALIASES = {
  runs: 'training',
  gym: 'training',
  gymSessions: 'training',
  body: 'bodyAssessments',
  water: 'waterLogs',
  races: 'raceEvents',
  plans: 'coachPlans',
  planItems: 'coachPlanItems',
  checkins: 'dailyCheckins',
};

/* Que fatias cada separador da Evolução espera antes de animar os gráficos
   (2026-10-04), em vez do `dataPending` global.
   Quando é que isto pesa, de facto (2026-10-05, revisão do A2): numa
   abertura a frio, o que chega dentro do orçamento de 10 s só entra no store
   no set único do fim do orçamento — por isso, até lá, nenhum separador fica
   pronto, tenha a lista que tiver (a não ser que chegue tudo antes, e então
   o dataPending desce). A lista só decide DEPOIS do orçamento: o separador
   espera pelas fatias dela que ainda faltam, e as que não estão na lista
   deixam de contar. O teto é o DATA_PENDING_MAX_MS (45 s).
   2026-10-05 (A2): só o que os GRÁFICOS desenham — não tudo o que o
   separador lê. Planos, itens do plano, sapatilhas e provas só mudam textos
   (veredicto, "plano em vigor") ou têm a sua própria espera (a previsão de
   prova espera por `races` no RacePredictionChart; a Prontidão pelos
   check-ins): com `coach_plan_items` a demorar 37 s (incidente de
   2026-09-24) a Corrida, o Geral e a Nutrição ficavam na base esse tempo
   todo; agora soltam-se aos 10 s.
   - hub: as fatias da vista do Geral, COM goalHistory (os pilares da
     Nutrição medem contra o objetivo de cada dia; sem ele contavam até um
     valor provisório e saltavam) — as mesmas de views/hub.js `slices`. Um
     goalHistory que chegue depois dos 10 s segura o Geral até chegar;
   - corrida: corridas + perfil (o nível de experiência define as zonas da
     distribuição);
   - ginasio/corpo: só a sua tabela (as outras listas só contam em textos);
   - nutricao: refeições, água, objetivos (perfil + histórico) e treinos
     (o "Comer para treinar" desenha os dias de treino). Os dias com registo
     parcial inferem-se das refeições (opção B, 2026-11-01). */
export const EVOLUTION_TAB_SLICES = {
  hub: ['profile', 'runs', 'gym', 'meals', 'body', 'goalHistory'],
  corrida: ['profile', 'runs'],
  ginasio: ['gym'],
  nutricao: ['profile', 'meals', 'water', 'goalHistory', 'runs'],
  corpo: ['body'],
};

/** Os dados dessas fatias já chegaram? (`slices`: nomes de ecrã ou de
 *  pedido — ver SLICE_ALIASES.) Função pura do estado: serve de seletor
 *  (`useAppStore((s) => sliceReady(s, ['runs']))`) e fora do React
 *  (`sliceReady(useAppStore.getState(), [...])`).
 *  - `dataPending` desligado → verdadeiro: o carregamento acabou (tudo
 *    chegou, ou passou o prazo de 45 s), e é também o estado do modo demo e
 *    de um recarregamento em que os dados já lá estão.
 *  - Com `dataPending` ligado, cada fatia listada tem de estar em
 *    `loadedSlices`. Na prática (2026-10-05): até ao fim do orçamento de
 *    10 s isso nunca acontece (as fatias a tempo só entram no set do fim);
 *    daí em diante espera só pelas listadas que ainda faltam — as outras não
 *    contam. Sem teto próprio: o gráfico espera pelos dados que desenha (não
 *    anima vazio para depois saltar), até o dataPending descer (≤ 45 s).
 *  Lista vazia → verdadeiro. */
/* Junta campos ao perfil só se houver um perfil lido, com id (revisão de 3d4bf6bc). Com o perfil a falhar,
   `{ ...null, coach_intervention_status }` criava um perfil sem id, e com as listas vazias o arranque de conta
   nova abria a quem tem dados e gravava por cima do perfil dele. Sem perfil, fica como está; o servidor já tem
   o campo, e a próxima leitura do perfil trá-lo. */
export function withProfileFields(profile, fields) {
  return profile?.id ? { ...profile, ...fields } : profile;
}

export function sliceReady(state, slices) {
  if (!state.dataPending) return true;
  const loaded = state.loadedSlices || {};
  return (slices || []).every((name) => !!loaded[SLICE_ALIASES[name] || name]);
}

/* Se o que está no store vale (revisão de c4295d30): já lida nesta conta, ou chegada sem falhar. Uma releitura que
   falha não a torna incerta: os dados bons continuam lá. Só uma fatia nunca lida, por chegar ou falhada, é «não se
   sabe». */
export function sliceKnown(state, slices) {
  const read = state.readSlices || {};
  const failed = state.failedSlices || {};
  return (slices || []).every((name) => {
    const k = SLICE_ALIASES[name] || name;
    return !!read[k] || (!failed[k] && sliceReady(state, [k]));
  });
}

/* Estrito, para decisões que não se desfazem (o arranque de conta nova): só o que chegou mesmo. Fora do prazo
   (dataPending desligado aos 45 s) uma fatia presa não conta. */
export function sliceRead(state, slices) {
  const read = state.readSlices || {};
  const loaded = state.loadedSlices || {};
  const failed = state.failedSlices || {};
  return (slices || []).every((name) => {
    const k = SLICE_ALIASES[name] || name;
    return !!read[k] || (!!loaded[k] && !failed[k]);
  });
}

/* Os avisos da Carol que só existem no ecrã — "estou a pensar nisto…" e a
   frase de falha sem id da BD (`transient`) — não se perdem quando a app
   recarrega as mensagens ao voltar ao primeiro plano: antes, o aviso de
   demora sumia e a conversa parecia parada (2026-10-06). Ficam no fim, a
   seguir às gravadas. */
export function keepTransientCoachMessages(fromDb, current) {
  const saved = new Set(fromDb.map((m) => m.id));
  const keep = (current || []).filter((m) => m?.transient && !saved.has(m.id));
  return keep.length ? [...fromDb, ...keep] : fromDb;
}

async function runInitialLoad(set, get, userId, { only = null } = {}) {
  /* Repetir as fatias que falharam (`only`) não é um carregamento novo (revisão de 3d4bf6bc): não mexe no dataPending
     nem no completeUserId, e partilha o número do carregamento em curso, para o fim deste (ou o prazo) continuar a
     valer. Antes, a repetição desligava o dataPending com outras fatias ainda presas. */
  const retry = !!only;
  const seq = retry ? loadSeq : ++loadSeq;
  const tok = ++writeTok;
  // Só se limpa quando havia OUTRA conta carregada. No arranque a frio o
  // store já está vazio, e um set de listas vazias (arrays novos) fazia o
  // dailySummaryRefresh tomá-las como ponto de partida: as corridas que
  // chegavam a seguir pareciam novas e cada arranque pedia um resumo novo,
  // pago (revisão pré-deploy de 90bfa9b).
  const switching = loadedDataUserId !== null && loadedDataUserId !== userId;
  loadedDataUserId = userId;

  const list = (data) => data || [];
  const both = (a, b) => Promise.all([a, b]).then(([x, y]) => ({ data: [x.data, y.data], error: x.error || y.error }));

  // [fatia, pedido, o que escrever com o resultado]. Um erro nunca escreve:
  // fica o que já lá estava (vazio, se a conta mudou).
  const allJobs = [
    ['profile', () => (supabase.from('profiles').select('*').eq('id', userId).single()),
      (data) => (data ? { profile: data, isAdmin: data.is_admin } : null)],
    /* meals, runs, workout_sessions, body_assessments e water_logs paginam
       (fetchAllPaged): o PostgREST corta em 1000 linhas. A ordem é a de
       sempre, com `id` como desempate para as páginas não se sobreporem. */
    ['meals', () => (fetchAllPaged(() => supabase.from('meals').select('*, meal_items(*)').eq('user_id', userId).order('date', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false }))),
      (data) => ({ meals: list(data) })],
    // Corridas e ginásio juntos: o dailySummaryRefresh toma a primeira lista
    // que chega como ponto de partida — uma sem a outra fazia a segunda
    // parecer treinos novos e pedia um resumo ao modelo em vão.
    ['training', () => (both(
      fetchAllPaged(() => supabase.from('runs').select('*').eq('user_id', userId).order('date', { ascending: false }).order('id', { ascending: false })),
      fetchAllPaged(() => supabase.from('workout_sessions').select('*, workout_session_sets(*)').eq('user_id', userId).order('date', { ascending: false }).order('id', { ascending: false })),
    )), (data) => ({ runs: list(data[0]), gymSessions: list(data[1]), trainingLoadedFor: userId })],
    ['bodyAssessments', () => (fetchAllPaged(() => supabase.from('body_assessments').select('*').eq('user_id', userId).order('date', { ascending: false }).order('id', { ascending: false }))),
      (data) => ({ bodyAssessments: list(data) })],
    ['waterLogs', () => (fetchAllPaged(() => supabase.from('water_logs').select('*').eq('user_id', userId).order('created_at', { ascending: false }).order('id', { ascending: false }))),
      (data) => ({ waterLogs: list(data) })],
    // O histórico de objetivos (#51, F3): lido uma vez com o resto, para a
    // Nutrição (e as vistas pré-calculadas) o terem pronto antes de entrar.
    // Poucas linhas (uma por mudança de objetivos): sem paginação.
    ['goalHistory', () => (queryGoalHistory(userId)), (data) => ({ goalHistory: list(data) })],
    ['coachMessages', () => (supabase.from('coach_messages').select('*').eq('user_id', userId).order('created_at', { ascending: true })),
      (data) => ({ coachMessages: keepTransientCoachMessages(list(data), get().coachMessages) })],
    ['raceEvents', () => (supabase.from('race_events').select('*').eq('user_id', userId).order('date', { ascending: true })),
      (data) => ({ raceEvents: list(data) })],
    ['coachPlans', () => (supabase.from('coach_plans').select('*').eq('user_id', userId).order('period_start', { ascending: false })),
      (data) => ({ coachPlans: list(data) })],
    /* As propostas de objetivos chegam com as mensagens. Relatado a
       2026-10-01: o atleta saiu da app com a Carol a pensar; ao voltar, a
       recarga trouxe a mensagem dela ("enviei uma proposta…") mas não a
       proposta — só o Coach a lia, ao montar — e o "Objetivos por rever"
       não aparecia. Mesma consulta de reloadCoachGoalProposals. */
    ['coachGoalProposals', () => (supabase.from('coach_goal_proposals').select('*').eq('user_id', userId).eq('status', 'proposto').order('created_at', { ascending: false })),
      (data) => ({ coachGoalProposals: list(data) })],
    ['coachPlanItems', () => (supabase.from('coach_plan_items').select('*').eq('user_id', userId).order('planned_date', { ascending: true })),
      (data) => ({ coachPlanItems: list(data) })],
    ['shoes', () => (supabase.from('shoes').select('*').eq('user_id', userId).order('created_at', { ascending: false })),
      (data) => ({ shoes: list(data) })],
    /* O resumo é o do dia de Lisboa, o mesmo que o servidor grava; sem o
       de hoje, o de outro dia sai do store — não fica lá a passar por o de
       hoje (pedido 2026-09-26; o cartão da Carol já o ignora). */
    ['dailySummary', () => (supabase.from('coach_daily_summary').select('*').eq('user_id', userId).eq('date', lisbonTodayISO()).maybeSingle()),
      (data) => (data ? { dailySummary: data } : (get().dailySummary && get().dailySummary.date !== lisbonTodayISO() ? { dailySummary: null } : null))],
    // 120 dias: o ciclo precisa de 90 para dizer alguma coisa.
    ['dailyCheckins', () => (supabase.from('daily_checkins').select('*').eq('user_id', userId)
      .gte('date', new Date(Date.now() - 119 * 86400000).toISOString().slice(0, 10))
      .order('date', { ascending: true })),
      (data) => ({ dailyCheckins: list(data) })],
    // O que já foi mostrado e dispensado, em qualquer dispositivo (ação 5.1).
    // Em erro ficam os conjuntos que já havia: um falhanço passageiro numa
    // recarga não pode fazer a app esquecer o que já saudou.
    ['impressions', () => (queryImpressionKeys(userId)), (data) => () => applyImpressionRows(set, get, data)],
    // A Vitrina. Separados: um erro nas tabelas (ex.: antes da migração) não
    // pode apagar as distribuições. As colunas nomeadas são obrigatórias — os
    // GRANTs por coluna recusam um select('*') em percentile_snapshots.
    ['percentileSnapshots', () => (supabase.from('percentile_snapshots')
      .select('metric, age_band, gender, terrain, window_start, window_end, n_band, boundaries, computed_at')
      .eq('metric', 'plan_execution').order('window_start', { ascending: false }).limit(400)),
      (data) => ({ percentileSnapshots: list(data) })],
    ['leaderboardEntries', () => (supabase.from('leaderboard_entries')
      .select('window_start, window_end, rank, score, age_band, gender, terrain')
      .eq('user_id', userId).order('window_start', { ascending: false }).limit(8)),
      (data) => ({ leaderboardEntries: list(data) })],
  ];
  /* Os pedidos só se fazem aqui (21.ª crítica, n.º 2): repetir as fatias que falharam (`only`) não volta a pedir as
     que chegaram bem. */
  const jobs = allJobs
    .filter(([slice]) => !only || only.has(slice))
    .map(([slice, request, toPatch]) => [slice, request(), toPatch]);

  // dataPending só no primeiro carregamento completo de cada conta: num
  // regresso à app os dados que já lá estão chegam para tirar conclusões, e
  // fazê-lo subir e descer voltava a disparar o que espera por ele.
  // Uma troca de conta é sempre um primeiro carregamento, mesmo que essa
  // conta já tenha estado completa antes (A → B → A).
  const firstForUser = !retry && (completeUserId !== userId || switching);
  if (switching) dropPlanAnswers(userId);
  if (switching || firstForUser) set({ ...(switching ? EMPTY_DATA : {}), ...(firstForUser ? { dataPending: true } : {}) });
  // Auditoria B2: na troca de conta, os rascunhos da anterior saem; ao entrar, os antigos sem conta na chave também.
  if (switching) { clearAllDrafts(); clearTechniqueAdvice(); }
  else if (firstForUser) purgeUnscopedDrafts();
  if (firstForUser) {
    setTimeout(() => {
      if (seq !== loadSeq || !get().dataPending) return;
      // Passado o prazo, a conta conta como carregada para o dataPending: um
      // regresso à app com o pedido ainda preso não o volta a subir (o
      // onboarding do primeiro uso desmontava-se e voltava a montar).
      completeUserId = userId;
      set({ dataPending: false });
    }, DATA_PENDING_MAX_MS);
  }
  let pending = jobs.length;
  const readDay = todayISO(); // o dia em que se pediu
  let inTime = true;
  const onTime = {};
  const settledOnTime = new Set(); // fatias que responderam (bem ou mal) dentro do prazo
  const failedOnTime = new Set(); // e, dessas, as que falharam
  /* As fatias que falharam (21.ª crítica, n.º 2): continuam a contar como chegadas para os gráficos (loadedSlices),
     mas a conta não se dá por nova (isFirstDay) e retryFailedSlices repete só estas. */
  const markFailed = (slice, failed) => {
    if (!canWrite(slice)) return;
    const atual = get().failedSlices || {};
    if (!!atual[slice] === failed) return;
    const next = { ...atual };
    if (failed) next[slice] = true; else delete next[slice];
    set({ failedSlices: next });
  };
  const canWrite = (slice) => loadedDataUserId === userId && (sliceSeq[slice] || 0) <= tok;
  const done = () => {
    if (seq !== loadSeq || retry) return {};
    completeUserId = userId;
    return firstForUser ? { dataPending: false } : {};
  };
  // Escreve uma fatia que chegou depois do prazo — se este carregamento
  // ainda for o mais recente a escrevê-la e a conta não tiver mudado.
  const writeLate = (slice, patch, ok = false) => {
    if (!canWrite(slice)) return;
    // A fatia chegou (mesmo sem nada a escrever — ex.: sem resumo de hoje):
    // vai para loadedSlices no mesmo set do que escreve (ver sliceReady).
    const loadedSlices = { ...get().loadedSlices, [slice]: true };
    if (ok) set({ sliceDays: { ...get().sliceDays, [slice]: readDay } });
    if (ok && !get().readSlices?.[slice]) set({ readSlices: { ...(get().readSlices || {}), [slice]: true } });
    if (!patch) { set({ loadedSlices }); return; }
    sliceSeq[slice] = tok;
    if (typeof patch === 'function') { patch(); set({ loadedSlices }); }
    else set({ ...shareUnchanged(patch, get()), loadedSlices });
  };

  const tasks = jobs.map(([slice, request, toPatch]) => Promise.resolve(request)
    .then((res) => {
      if (res?.error) {
        console.warn(`Carregamento inicial (${slice}):`, res.error.message || res.error);
        // Fica o que lá está — mas uma resposta atrasada de um carregamento
        // anterior (pedida antes de uma gravação) já não a pode substituir.
        if (canWrite(slice)) sliceSeq[slice] = tok;
        // Falhou: não há mais nada a esperar desta fatia — conta como
        // chegada (o gráfico anima com o que há, não fica 45 s à espera).
        if (inTime) { settledOnTime.add(slice); failedOnTime.add(slice); }
        else { writeLate(slice, null); markFailed(slice, true); }
        return;
      }
      if (inTime) { onTime[slice] = toPatch(res?.data); settledOnTime.add(slice); }
      else { writeLate(slice, toPatch(res?.data), true); markFailed(slice, false); }
    })
    .catch((err) => {
      console.warn(`Carregamento inicial (${slice}):`, err);
      // 2026-10-05 (A2): uma promessa rejeitada (ou um `toPatch` que lança)
      // também é "nada mais a esperar desta fatia" — igual ao caminho de
      // erro acima. Antes ficava fora de loadedSlices e o gráfico esperava
      // que o dataPending descesse (até 45 s).
      if (inTime) { settledOnTime.add(slice); failedOnTime.add(slice); }
      else {
        try { writeLate(slice, null); markFailed(slice, true); } catch { /* nada a fazer */ }
      }
    })
    .finally(() => {
      pending -= 1;
      if (!inTime && pending === 0) { const patch = done(); if (Object.keys(patch).length) set(patch); }
    }));

  let timer;
  const budget = new Promise((resolve) => { timer = setTimeout(resolve, INITIAL_LOAD_BUDGET_MS); });
  await Promise.race([Promise.all(tasks), budget]);
  clearTimeout(timer);
  inTime = false;

  // O que chegou a tempo entra num só set, como antes (o dailySummaryRefresh
  // e os ecrãs veem uma mudança, não treze).
  const merged = {};
  let loadedSlices = null;
  let failedSlices = null;
  let readSlices = null;
  let sliceDays = null;
  for (const [slice] of jobs) {
    const patch = onTime[slice];
    if (settledOnTime.has(slice) && canWrite(slice)) {
      loadedSlices = loadedSlices || { ...get().loadedSlices };
      loadedSlices[slice] = true;
      failedSlices = failedSlices || { ...(get().failedSlices || {}) };
      if (failedOnTime.has(slice)) failedSlices[slice] = true; else delete failedSlices[slice];
      if (!failedOnTime.has(slice)) { readSlices = readSlices || { ...(get().readSlices || {}) }; readSlices[slice] = true; sliceDays = sliceDays || { ...get().sliceDays }; sliceDays[slice] = readDay; }
    }
    if (!patch || !canWrite(slice)) continue;
    sliceSeq[slice] = tok;
    if (typeof patch === 'function') patch();
    else Object.assign(merged, shareUnchanged(patch, get()));
  }
  if (loadedSlices) merged.loadedSlices = loadedSlices;
  if (failedSlices) merged.failedSlices = failedSlices;
  if (readSlices) { merged.readSlices = readSlices; merged.sliceDays = sliceDays; }
  if (pending === 0) Object.assign(merged, done());
  set(merged);
}

// ── Seletores ────────────────────────────────────────────────────────────
// "Assuntos a resolver" com a Carol (handoff 2026-09, State Management:
// coachHasPendingTopic liga o halo e o cartão "A Carol precisa de falar
// contigo"): uma intervenção em aberto conta um; cada proposta de plano ou
// de objetivos por decidir conta mais um.
export const selectCoachPendingTopics = (state) => {
  const intervention = ['needed', 'in_progress'].includes(state.profile?.coach_intervention_status) ? 1 : 0;
  const plans = (state.coachPlans || []).filter((p) => p.status === 'proposto').length;
  const goals = (state.coachGoalProposals || []).filter((g) => g.status === 'proposto').length;
  return intervention + plans + goals;
};
export const selectCoachHasPendingTopic = (state) => selectCoachPendingTopics(state) > 0;

/* Quando o perfil muda de objetivos (Perfil, proposta aceite, onboarding,
   refreshProfile…) o trigger da BD escreve uma linha nova em
   profile_goal_history; relê-se aqui, num só sítio, em vez de em cada
   caminho que grava o perfil. Só conta uma mudança do MESMO utilizador (a
   chegada do perfil, null → dados, ou a troca de conta, já trazem o
   histórico pelo carregamento inicial). (2026-10-04) */
useAppStore.subscribe((state, prev) => {
  const a = prev.profile;
  const b = state.profile;
  if (!a || !b || a === b || a.id !== b.id) return;
  if (!goalsDiffer(a, b)) return;
  state.reloadGoalHistory?.();
});
