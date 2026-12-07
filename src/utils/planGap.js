import { invokeEdgeFunctionWithTimeout } from '../lib/supabase';
import { useAppStore } from '../store';
import { todayISO, addDaysISO } from '../lib/utils';
import { detectPlanGap, planGapKey, PLAN_GAP_REFUSED_DAYS } from '@formulas/planGap.ts';
import { wasProactiveSent, markProactiveSent } from './coachProactive';

/* A falha de plano antes da prova, do lado da app (pedido do Rui, 2026-12-07: «com prova planeada,
   a carol deve de propor a continuação de plano»). A régua é a do servidor (@formulas/planGap.ts,
   detectPlanGap): há prova a mais de uma semana, os treinos aceites acabam até depois de amanhã e
   não há proposta pendente nem recusada há pouco. A oferta (plan_resume) só chegava por
   notificação, e sem push_subscriptions nunca chegava: agora a app pede-a ao abrir, uma vez por
   chave (plan_resume:gap:<prova>:<último treino>). O servidor volta a verificar a regra e responde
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
      kind: i.kind, status: i.status, training_type: i.training_type ?? null,
    });
  }
  const plans = coachPlans || [];
  const refusedFrom = Date.parse(`${addDaysISO(today, -PLAN_GAP_REFUSED_DAYS)}T00:00:00Z`);
  return {
    races: (raceEvents || [])
      .filter((r) => r?.id && (r.status ?? 'agendada') === 'agendada' && typeof r.date === 'string')
      .map((r) => ({ id: r.id, name: r.name ?? null, date: r.date.slice(0, 10), status: r.status ?? 'agendada' })),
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
  return { trigger: 'plan_resume', key: planGapKey(gap.raceId, gap.lastTraining), details: '', gap };
}

const inFlight = new Set();

/**
 * Ao abrir a app: se há falha de plano e esta chave ainda não foi dita, pede a oferta à Carol (o
 * mesmo turno plan_resume da notificação, sem furar as quiet hours). A resposta entra no chat com
 * os chips («Manda a próxima semana» / «Agora não»). Fica marcada como enviada quando o servidor
 * a dá, ou quando diz que já foi dada (already_sent) ou que já não vale (plan_resume_gone); com as
 * quiet hours ou a rede em falha, tenta-se na próxima abertura.
 * @returns {Promise<'sent'|'skipped'|'retry'|null>} null quando não havia nada a pedir.
 */
export async function offerPlanGapOnOpen({ today = todayISO() } = {}) {
  const s = useAppStore.getState();
  const userId = s.profile?.id || s.session?.user?.id || null;
  if (!userId) return null;
  const candidate = planGapCandidate(s, today);
  if (!candidate || wasProactiveSent(userId, candidate) || inFlight.has(candidate.key)) return null;
  inFlight.add(candidate.key);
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
    if (error || !data) return 'retry';
    if (data.skipped) {
      if (data.reason === 'already_sent' || data.reason === 'plan_resume_gone') { markProactiveSent(userId, candidate); return 'skipped'; }
      return 'retry';
    }
    markProactiveSent(userId, candidate);
    const store = useAppStore.getState();
    if (data.model_message?.content) {
      store.addCoachMessage({
        id: data.model_message.id || `${Date.now()}`,
        role: 'assistant',
        content: data.model_message.content,
        mood: data.model_message.mood,
      });
    }
    if (Array.isArray(data.suggestions)) {
      store.setCoachSuggestions(data.suggestions.filter((x) => typeof x === 'string' && x.trim()));
    }
    return 'sent';
  } catch {
    return 'retry';
  } finally {
    inFlight.delete(candidate.key);
  }
}
