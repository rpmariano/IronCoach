import { invokeEdgeFunctionWithTimeout, logAppEvent } from '../lib/supabase';
import { useAppStore, whenDataReady } from '../store';
import { todayISO, addDaysISO } from '../lib/utils';
import { detectPlanGap, planGapKey, PLAN_GAP_REFUSED_DAYS } from '@formulas/planGap.ts';
import { wasProactiveSent, markProactiveSent } from './coachProactive';
import { accountGuard } from './accountId';

/* A falha de plano antes da prova, do lado da app (pedido do Rui, 2026-12-07: «com prova planeada,
   a carol deve de propor a continuação de plano»). A régua é a do servidor (@formulas/planGap.ts,
   detectPlanGap): há prova a 3 dias ou mais, os treinos aceites acabam até depois de amanhã e
   não há proposta pendente nem recusada há pouco. A oferta (plan_resume) só chegava por
   notificação, e sem push_subscriptions nunca chegava: agora a app pede-a ao abrir, uma vez por
   chave (plan_resume:gap:<prova>:<fim do plano>, os descansos contam: tem de ser a do servidor, que salta
   qualquer outra como plan_resume_gone). O servidor volta a verificar a regra e responde
   plan_resume_gone se a chave já não valer. */

const isTraining = (i) => i?.kind === 'corrida' || i?.kind === 'ginasio';

/** O PlanGapInput a partir do store (os mesmos factos que o servidor lê da base). */
export function planGapInputFromStore({ raceEvents = [], coachPlans = [], coachPlanItems = [] } = {}, today = todayISO()) {
  const itemsOf = new Map();
  for (const i of coachPlanItems || []) {
    if (!i?.plan_id) continue;
    if (!itemsOf.has(i.plan_id)) itemsOf.set(i.plan_id, []);
    itemsOf.get(i.plan_id).push({
      planned_date: typeof i.planned_date === 'string' ? i.planned_date.slice(0, 10) : i.planned_date,
      kind: i.kind, status: i.status, training_type: i.training_type ?? null, categories: i.categories ?? null,
    });
  }
  const plans = coachPlans || [];
  const refusedFrom = Date.parse(`${addDaysISO(today, -PLAN_GAP_REFUSED_DAYS)}T00:00:00Z`);
  return {
    races: (raceEvents || [])
      .filter((r) => r?.id && (r.status ?? 'agendada') === 'agendada' && typeof r.date === 'string')
      .map((r) => ({ id: r.id, name: r.name ?? null, date: r.date.slice(0, 10), status: r.status ?? 'agendada', race_priority: r.race_priority ?? null })),
    acceptedPlans: plans.filter((p) => p?.status === 'aceite')
      .map((p) => ({ race_id: p.race_id ?? null, period_end: p.period_end ? String(p.period_end).slice(0, 10) : null, items: itemsOf.get(p.id) || [] })),
    pendingTrainingPlans: plans.filter((p) => p?.status === 'proposto' && (itemsOf.get(p.id) || []).some(isTraining)).length,
    recentlyRefusedTrainingPlans: plans.filter((p) => p?.status === 'recusado' && Date.parse(p.created_at) >= refusedFrom).length,
  };
}

/** O candidato plan_resume da falha de plano, ou null (sem falha). Não olha ao «já enviado». */
export function planGapCandidate(state, today = todayISO()) {
  const gap = detectPlanGap(planGapInputFromStore(state, today), today);
  if (!gap) return null;
  return { trigger: 'plan_resume', key: planGapKey(gap.raceId, gap.planEnd), details: '', gap };
}

const inFlight = new Set();

/** Este pedido (a chave) já está a caminho do servidor? O botão do Início e o efeito do Coach
 *  saltam-no: mandá-lo outra vez dava 409 (o lock do coach-chat) e uma bolha de erro. */
export const isPlanGapInFlight = (key) => !!key && inFlight.has(key);

/**
 * Ao abrir a app: se há falha de plano e esta chave ainda não foi dita, pede a oferta à Carol (o
 * mesmo turno plan_resume da notificação, sem furar as quiet hours). A resposta entra no chat com
 * os chips («Manda a próxima semana» / «Agora não»).
 *
 * Não pede quando o chat está aberto (activeTab 'coach') ou a meio de um turno (coachLoading): aí
 * o efeito proativo do Coach é que decide, e dois turnos ao mesmo tempo davam 409 e trocavam os
 * chips da conversa aberta. Como na silenciosa do Coach: um turno saltado não mexe em nada, e uma
 * resposta repetida (replayed) que já está no chat não entra outra vez.
 *
 * A chave fica marcada quando a oferta é entregue ou o servidor diz que já foi (already_sent).
 * plan_resume_gone NÃO a marca: a falha deixou de valer agora (uma cadeia a meio, por exemplo), e
 * tem de poder ser oferecida quando voltar. Quiet hours ou a rede em falha: na próxima abertura.
 * @returns {Promise<'sent'|'skipped'|'retry'|null>} null quando não havia nada a pedir.
 */
export async function offerPlanGapOnOpen({ today = todayISO() } = {}) {
  const s = useAppStore.getState();
  if (s.coachLoading || s.activeTab === 'coach') return null;
  const userId = s.profile?.id || s.session?.user?.id || null;
  if (!userId) return null;
  let candidate;
  try {
    // Dados estranhos no store não podem rebentar o arranque.
    candidate = planGapCandidate(s, today);
  } catch (err) {
    logPlanGapFailure(err);
    return null;
  }
  if (!candidate || wasProactiveSent(userId, candidate) || inFlight.has(candidate.key)) return null;
  inFlight.add(candidate.key);
  const still = accountGuard(() => useAppStore.getState());
  try {
    const { data, error } = await invokeEdgeFunctionWithTimeout('coach-chat', {
      body: JSON.stringify({
        message: '',
        proactive_trigger: candidate.trigger,
        proactive_details: candidate.details,
        proactive_key: candidate.key,
        userData: s.profile || {},
      }),
    });
    // A conta mudou ou saiu entretanto: a oferta não entra na conversa de outra pessoa.
    if (!still()) return null;
    if (error || !data) return 'retry';
    if (data.skipped) {
      if (data.reason === 'already_sent') { markProactiveSent(userId, candidate); return 'skipped'; }
      return data.reason === 'plan_resume_gone' ? 'skipped' : 'retry';
    }
    markProactiveSent(userId, candidate);
    const store = useAppStore.getState();
    const msg = data.model_message;
    const replayedHere = data.replayed && msg?.id && (store.coachMessages || []).some((m) => m.id === msg.id);
    if (msg?.content && !replayedHere) {
      store.addCoachMessage({ id: msg.id || `${Date.now()}`, role: 'assistant', content: msg.content, mood: msg.mood });
    }
    // Os chips só se o chat não abriu entretanto com outra conversa a meio.
    const agora = useAppStore.getState();
    if (Array.isArray(data.suggestions) && !agora.coachLoading && agora.activeTab !== 'coach') {
      agora.setCoachSuggestions(data.suggestions.filter((x) => typeof x === 'string' && x.trim()));
    }
    return 'sent';
  } catch (err) {
    logPlanGapFailure(err);
    return 'retry';
  } finally {
    inFlight.delete(candidate.key);
  }
}

/* As falhas inesperadas da oferta (uma exceção, não a rede: essa o invokeEdgeFunctionWithTimeout
   já regista) vão para app_logs, para se verem — uma vez por sessão da página, para uma falha que
   se repete a cada abertura ou login não encher a tabela. Nunca lança. */
let failureLogged = false;
export function logPlanGapFailure(err) {
  if (failureLogged) return;
  failureLogged = true;
  try {
    const message = String(err?.message || err || 'Falha na oferta da falha de plano').slice(0, 200);
    Promise.resolve(logAppEvent('error', 'plan_gap_offer_failed', message, { errorName: err?.name || null })).catch(() => {});
  } catch {
    // sem registo possível: fica por aqui
  }
}
/** Só para os testes: volta a deixar registar. */
export function resetPlanGapFailureLog() { failureLogged = false; }

/**
 * Depois de um carregamento de dados (o arranque com sessão, ou um login novo): espera pelos dados
 * todos (whenDataReady) e oferece a semana seguinte, se houver falha (offerPlanGapOnOpen). `skip`
 * é lido no fim: uma notificação tocada vai primeiro. Nunca rejeita; uma falha fica em app_logs.
 */
export function offerPlanGapAfterLoad(loading, { skip = () => false } = {}) {
  return Promise.resolve(loading)
    .then(() => whenDataReady())
    .then(() => (skip() ? null : offerPlanGapOnOpen()))
    .catch((err) => { logPlanGapFailure(err); return null; });
}
