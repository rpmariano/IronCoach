import React, { useState, useRef, useEffect } from 'react';
import { scrollBehavior } from '../../utils/scrollBehavior';
import CarolDeletionLine from '../shared/CarolDeletionLine';
import { UnsavedChangesModal } from '../shared/UnsavedChangesModal';
import { markDeletionPending } from '../../utils/accountDeletion';
import { useAppStore, selectCoachHasPendingTopic } from '../../store';
import { scopedDraftKey } from '../../utils/draftScope';
import { useDraftUserId } from '../../utils/useDraftUserId';
import { invokeEdgeFunctionWithTimeout, supabase } from '../../lib/supabase';
import { Send, Loader2, Sparkles, RotateCcw, ImagePlus, X } from 'lucide-react';
import { compressImage } from '../../lib/image';
import { MAX_CHAT_PHOTOS, addChatPhotos, photoMarker, toPayloadImages } from '../../utils/chatPhotos';
import { format } from 'date-fns';
import { pt } from 'date-fns/locale';
import '../Home/WeeklyPlanCard.css';
import { useToast } from '../shared/ToastProvider';
import { detectCoachInsights } from '../../utils/biEngine';
import { computeBadges } from '../../utils/badges';
import CoachText from '../shared/CoachText';
import PlanProposalBottomSheet from './PlanProposalBottomSheet';
import CoachAvatar from './CoachAvatar';
import { messageMood } from '@formulas/carolMood.ts';
import RecordConfirmation from '../shared/RecordConfirmation';
import { planStartMoment } from '../../utils/planStart';
import { todayISO } from '../../lib/utils';
import { insightStateForCarol, arrivedSlices, silencesNow } from '../../utils/insightState';
import { goalsResolver } from '../../utils/goalHistory';
import { splitIntoBubbles, typingDelayFor, prefersReducedMotion, BUBBLE_GAP_MS } from '../../utils/coachBubbles';
import { listProactiveTriggers, wasProactiveSent, markProactiveSent, writeRaceBalanceCache } from '../../utils/coachProactive';
import { isPlanGapInFlight } from '../../utils/planGap';
import { markDivergenceHandled, MAX_DIVERGENCE_TEXTS, withoutCoveredAdherence } from '../../utils/planDivergence';
import { markCupMapHandled } from '../../utils/cupMap';
import { markLoadTopicHandled } from '../../utils/loadTopic';
import { LoadProfileChoice } from '../Run/LoadProfileCard';
import { nextPlanContinuation, rebuildPlanChain, findPromisedContinuation, PLAN_PART_DAYS } from '../../utils/planContinuation';
import { usePersistedFormDraft, restorePersistedFormDraft, clearPersistedFormDraft } from '../../utils/formDraftPersistence';
import { hasAnyRecord } from '../../utils/homeModels';
import { isOnboardingDoneLocally } from '../../utils/onboarding';
import { useDesignV2 } from '../../utils/designV2';
import ScreenTitleV2 from '../shared/ScreenTitleV2';
import { useRaceDayVoice, raceDaySuggestions, mergeSuggestions } from '../../utils/raceDayVoice';
import { V2Message, V2Typing, V2Chip, V2ComposerRow } from './CoachV2Parts';
import { haptic } from '../../utils/haptics';
import { sameAccount } from '../../utils/accountScope';
import { accountIdOf } from '../../utils/accountId';

// Chave única — o chat da Carol é uma conversa só, não um registo por id
// como os formulários (RunAgenda, MealRegistration, ...), por isso não há
// aqui um sufixo de id a acrescentar.
const COACH_CHAT_DRAFT_KEY = 'ironcoach:carol-chat-rascunho';

// Quando invokeEdgeFunctionWithTimeout falha (rede ou o timeout de 45s do
// cliente), não sabemos se o pedido chegou ou não a ser processado no
// servidor — um incidente investigado em 2026-08-20 mostrou que SIM: o
// coach-chat pode legitimamente demorar mais de 45s quando encadeia várias
// rondas de function-calling (desde 2026-09-24, até 125 s por pedido — ver
// CHAT_BUDGET_MS no coach-chat), só a resposta é que não chegava a tempo ao
// cliente. Mostrar logo um erro
// definitivo e destravar o campo levava a reformular a mesma pergunta
// enquanto o pedido original ainda estava em curso, gerando duas respostas
// (e duas propostas de plano) concorrentes para a mesma pergunta. Por isso
// aguardamos de forma assíncrona em vez de desistir logo — ver
// handleAsyncFallback abaixo.
const POLL_INTERVAL_MS = 4000;
/* O prazo da procura da cadeia de uma proposta (revisão de c7be6244): um toque durante a procura espera no máximo isto. */
export const CHAIN_LOOKUP_MS = 3000;
/* A procura continua depois do prazo do toque (revisão de 4a62157b, 1; bloqueava): com a rede lenta, cada toque
   cancelava a que ia chegar e nunca se respondia. Só desiste ao fim deste limite, com a rede pendurada. */
export const CHAIN_LOOKUP_MAX_MS = 20000;
// Quantas mensagens antigas se mostram de cada vez (no mínimo, as últimas destas).
export const MSGS_PAGE = 20;

// Quanto tempo a cara do cabeçalho guarda a emoção da última mensagem dela.
const HEADER_MOOD_TTL_MS = 6 * 60 * 60 * 1000;

/** A hora de uma mensagem: a gravada, ou a do id local (Date.now()). */
function messageTime(msg) {
  if (msg.created_at) {
    const t = new Date(msg.created_at).getTime();
    if (!isNaN(t)) return t;
  }
  if (msg.id && !isNaN(msg.id)) return parseInt(msg.id, 10);
  return null;
}

/** A emoção de uma mensagem da Carol; o aviso de demora é ela a pensar. */
function carolMoodOf(msg) {
  if (typeof msg.id === 'string' && msg.id.startsWith('waiting-')) return 'thinking';
  return messageMood(msg);
}
const POLL_MAX_MS = 180000; // cobre o pior caso de latência do coach-chat
const OFFLINE_POLLS_MAX = 3; // voltas seguidas sem rede até desistir (ver waitForAsyncReply)
/* Uma leitura da sondagem que não responde neste prazo conta como falhada (19.ª crítica, P1): sem rede, o
   cliente repetia cada leitura com esperas crescentes e a app levava 107 s a admitir a falha. */
const POLL_READ_TIMEOUT_MS = 6000;

// Mesma extração que firstNameOf em coach-chat/index.ts — duplicada porque
// vive noutro runtime (cliente vs. Edge Function), não porque a lógica seja
// diferente. Usada para tratar o atleta pelo nome no aviso de demora abaixo.
function getFirstName(displayName) {
  if (!displayName || typeof displayName !== 'string') return null;
  const trimmed = displayName.trim();
  return trimmed ? trimmed.split(/\s+/)[0] : null;
}

// As frases fixas de falha, na voz dela (ação P.12) — exportadas para o
// teste de voz (src/utils/carolVoice.test.js) as verificar sem ter de
// montar o componente inteiro e simular cada caminho de erro.
export const COACH_ASYNC_FALLBACK_TEXT = 'Não consegui responder. Tenta outra vez.';
// Sem "responder" (nem sempre houve pergunta — um "Falar com a Carol" não é
// uma) e sem "ligação ao servidor" (revisão de 2026-09-26).
export const COACH_IMMEDIATE_FAILURE_TEXT = 'A rede falhou e não te consegui dizer nada. Tenta outra vez daqui a bocado.';
export const COACH_EMPTY_REPLY_TEXT = 'Não consegui responder agora. Tenta outra vez.';
// O assunto da carga que o servidor já não vê (#123): sem «tenta outra vez», que prendia o aviso.
export const LOAD_TOPIC_UNAVAILABLE_TEXT = 'A tua carga está tranquila agora. Se quiseres mudar o perfil, está no hub da prova.';

// A conversa que ela pediu a partir de um aviso do Início (assunto por
// resolver, conflito de provas, ajuste do plano, balanço, fim de bloco): o
// aviso fica lá até a conversa acontecer, por isso é aí que se volta a
// tentar — "Tenta outra vez" não dizia onde (revisão de 2026-09-26).
export const COACH_INITIATED_FALLBACK_TEXT = 'Não consegui acabar o que te queria dizer. Volta a tocar em Falar com a Carol, no Início.';
export const COACH_INITIATED_NETWORK_TEXT = 'A rede falhou. Volta a tocar em Falar com a Carol, no Início.';
const HOME_ALERT_FAILURE = { timeout: COACH_INITIATED_FALLBACK_TEXT, network: COACH_INITIATED_NETWORK_TEXT };
// As outras conversas que ela abre (insights, cartões e registos, o fim do
// arranque, o "Adaptar Plano"): não houve pergunta, por isso nada de "Não
// consegui responder", e não há um aviso no Início a que voltar — os
// insights, por exemplo, saem de lá como entendidos ao abrir a conversa
// (revisão de 2026-09-26). Na rede fica o genérico, que já não presume
// pergunta.
export const COACH_INITIATED_LATER_TEXT = 'Não consegui acabar o que te queria dizer. Tenta outra vez daqui a bocado.';
const COACH_INITIATED_FAILURE = { timeout: COACH_INITIATED_LATER_TEXT };

// Variantes do aviso de demora (handleAsyncFallback), escolhida ao acaso a
// cada aviso. Na voz dela (CAROL.md): sem emoji, sem exclamação, e nunca a
// pedir desculpa pelo sistema. Nenhuma sugere um movimento — saíam à sorte
// "alonga os gémeos" com uma dor no gémeo em aberto, ou uma prancha à 01:30
// — nem fala de servidor, ligação ou dados, nem promete que a resposta "vem
// a caminho" (revisão de 2026-09-26). Sem nome não há vocativo: "atleta,
// isto está a demorar" lia-se como um formulário.
const WAITING_MESSAGES = [
  (n) => `${n ? `${n}, esta` : 'Esta'} resposta está a levar-me mais tempo do que contava. Não precisas de mandar nada outra vez: respondo-te aqui quando acabar.`,
  (n) => `${n ? `${n}, estou` : 'Estou'} a pensar nisto, preciso de mais tempo. Respondo-te aqui.`,
];

/* Com o pedido falhado por rede, a espera diz o que se passa (frase aprovada pelo Rui, 2026-12-22): ela
   não sabe se a mensagem lhe chegou. Numa demora simples fica a de sempre. */
export const COACH_NETWORK_WAITING_TEXT = 'A ligação falhou e não sei se a tua mensagem me chegou. Estou a verificar. Se não chegou, digo-te para a reenviares.';

function pickWaitingMessage(firstName) {
  const variant = WAITING_MESSAGES[Math.floor(Math.random() * WAITING_MESSAGES.length)];
  return variant(firstName);
}

// O aviso enquanto o servidor ainda responde à mensagem anterior (409 `busy`):
// a frase do servidor manda "outra vez daqui a um instante", mas é a app que
// espera e volta a mandar — por isso aqui não se pede nada ao atleta.
export const busyWaitingMessage = (n) =>
  `${n ? `${n}, ainda` : 'Ainda'} estou a acabar de te responder à mensagem anterior. Respondo a esta logo a seguir.`;

const NADA_A_RESPONDER = Object.freeze({});
/* Os avisos de uma resposta a uma proposta de plano que não ficou como ele pediu (revisão do bloco B, D). */
const PLAN_ERRO_TEXT = 'Não consegui guardar a tua decisão. A proposta continua aqui. Tenta outra vez.';
const PLAN_JA_ACEITE_TEXT = 'Este plano já estava aceite.';
/* O cartão do plano aceite, fora do Coach: a resposta acaba às vezes com ele desmontado (saiu a meio). Com um Coach
   aberto vai para ele; sem nenhum, espera pelo próximo, que o leva. Por conta: o de outra conta não aparece. */
const planStartBox = (() => {
  let held = null;
  const subs = new Set();
  return {
    peek: (user) => (held && held.user === (user ?? null) ? held.moment : null),
    // Um Coach montado já o tem no estado dele: daqui para a frente é ele que o guarda.
    listen: (f) => { held = null; subs.add(f); return () => subs.delete(f); },
    put: (moment, user) => {
      held = moment && !subs.size ? { moment, user: user ?? null } : null;
      subs.forEach((f) => f(moment || null));
    },
  };
})();
const PLAN_INATIVA_TEXT = 'Esta proposta já não está ativa.';
const PLAN_A_MEIO_TEXT = 'O plano ficou a meio. Aceita outra vez para o acabar.';

export default function Coach() {
  // Design v2 (fase 2): só as peças de apresentação mudam (CoachV2Parts.jsx); desligado, o DOM é o de sempre.
  const v2 = useDesignV2();
  // No v2, as sugestões seguem a fase da prova (utils/raceDayVoice.js; 3.ª crítica, 2026-11-30).
  const raceVoice = useRaceDayVoice();
  const phaseSuggestions = v2 ? raceDaySuggestions(raceVoice?.phase) : [];
  const {
    coachMessages,
    addCoachMessage,
    removeCoachMessage,
    coachLoading,
    setCoachLoading,
    coachSuggestions,
    setCoachSuggestions,
    clearCoachChat,
    profile,
    setProfile,
    session,
    reloadCoachPlans,
    coachPlans,
    coachPlanItems,
    respondToPlan,
    coachGoalProposals,
    reloadCoachGoalProposals,
    respondToGoalProposal,
    coachIntent,
    setCoachIntent,
    runs, gymSessions, meals, bodyAssessments, raceEvents, insightStates, insightSnoozes, shoes, dailyCheckins
  } = useAppStore();
  /* A resposta a uma proposta de plano, com o motivo (revisão do bloco B, D): o store diz o que ficou
     ({ ok, reason: 'aceite' | 'recusada' | 'a_meio' | 'falhou', already?, shared? }) e, em `planAnswering`, que
     respostas estão a correr. A trava vive lá: sobrevive a fechar a folha e a mudar de separador. Sem a
     answerPlan (um store mais antigo), o booleano da respondToPlan. */
  const planAnswering = useAppStore((st) => st.planAnswering) || NADA_A_RESPONDER;
  const answerPlanFromStore = useAppStore((st) => st.answerPlan);
  /* `partes` (revisão de 917c1758; bloqueava): os ids que a folha mostrou, por ordem, a mesma lista em todas as chamadas
     da mesma resposta. O store confere-as na base antes da primeira escrita; com outras, não grava nada e devolve
     reason 'partes'. */
  const answerPlan = (planId, accept, partes) => (answerPlanFromStore
    ? answerPlanFromStore(planId, accept, { partes })
    : respondToPlan(planId, accept).then((ok) => ({ ok, reason: ok ? (accept ? 'aceite' : 'recusada') : 'falhou' })));
  const { showToast } = useToast();
  // Liga o halo do avatar (ponto 9, animação 7).
  const hasPendingTopic = useAppStore(selectCoachHasPendingTopic);

  const pendingPlans = (coachPlans || []).filter(p => p.status === 'proposto');
  const pendingGoalProposals = coachGoalProposals || [];

  const [activeProposalSheetPlan, setActiveProposalSheetPlan] = useState(null);
  // A folha à vista agora, para quem espera (o toque durante a procura da cadeia).
  const sheetPlanRef = useRef(null);
  sheetPlanRef.current = activeProposalSheetPlan;
  /* Plano longo em partes: a resposta traz `plan_continuation: { from, to,
     part, of }` (a Carol avisou e propôs a 1.ª semana). Só pode haver uma
     proposta pendente — o servidor recusa a anterior quando grava outra —, por
     isso a continuação fica pendente (`armed: false`) e só sai DEPOIS de o
     atleta aceitar a parte que está na folha (handleRespond a arma). Recusar
     pára a cadeia. Armada, com o chat livre o cliente manda sozinho o pedido da
     parte seguinte, sem texto do atleta; cada resposta pode trazer a seguinte.
     Se o atleta escrever entretanto (coachLoading), espera a vez — nunca se
     perde a mensagem dele. */
  const [pendingContinuation, setPendingContinuation] = useState(null);
  const continuationRunsRef = useRef(0);
  const lastProposedPlanIdRef = useRef(null);
  // O último coachIntent tratado (o efeito dos pedidos não trata o mesmo duas vezes).
  const handledIntentRef = useRef(null);
  /* «Pedir outra vez» repete a função original (revisão 2 da 19.ª, médio 8), não só o payload: o pedido
     vindo do Início volta a passar pelo intent (e o assunto fica tratado como da primeira vez), e a parte
     seguinte de um plano longo volta com a cadeia. As funções ficam aqui, pelo token da bolha. */
  const againRef = useRef(null);
  const retryFnsRef = useRef(new Map());
  /* A cadeia das partes de um plano longo (tudo-ou-nada): { of, parts: [{ planId,
     part }] } com as propostas já recebidas. Nada se aplica até a última ser
     aceite; recusar uma recusa todas. Vive aqui (recarregar a página deixa as
     propostas pendentes como sempre, sem aplicar). Estado + ref: a ref serve a
     lógica, o estado serve a folha. */
  const [planChain, setPlanChainState] = useState(null);
  const planChainRef = useRef(null);
  const setPlanChain = (chain) => { planChainRef.current = chain; setPlanChainState(chain); };
  // O pedido de continuação em curso: se a resposta chegar por sondagem, é daqui
  // que se deriva a parte seguinte (handleAsyncFallback).
  const inflightContinuationRef = useRef(null);
  /* Depois de um plano ficar aplicado (proposta normal, ou a cadeia toda na
     última parte) a Carol revê se os objetivos ainda batem certo: um turno
     iniciado { targets_review: { reason: 'plan_accepted', plan_id } }, pelo canal
     do cup_map. Com os objetivos em dia o servidor salta (skipped: 'targets_ok')
     e nada aparece; senão vem uma mensagem dela, com as sugestões «Atualiza os
     objetivos» / «Mantém». Fica pendente até o chat estar livre (depois do
     «Aceitei o plano.»); em silêncio, uma falha não mostra nada. Nunca nas partes
     intermédias de uma cadeia. */
  const [pendingTargetsReview, setPendingTargetsReview] = useState(null); // { reason, plan_id | race_id }
  /* O mesmo pedido depois do balanço da prova (reason 'race_after'): a revisão
     dos objetivos já não vem dentro do balanço. Só com o balanço mesmo entregue
     e um resultado válido (candidate.raceOutcome, que só existe com a corrida
     registada e ligada à prova: sem ele — sem_registo, por ligar — não se pede). */
  const queueRaceTargetsReview = (candidate, data) => {
    const outcome = candidate?.raceOutcome;
    const raceId = candidate?.raceId ?? outcome?.race_id ?? null;
    if (!data || data.skipped || !data.model_message?.content) return;
    if (!outcome || !outcome.verdict || outcome.verdict === 'sem_registo' || !raceId) return;
    // O balanço «perto» traz duas respostas próprias («para a próxima é para
    // fazer melhor?»): a revisão dos objetivos ficaria por cima dos chips. Fica
    // retida (hold) até o atleta responder, e sai depois do turno seguinte dele
    // (sendUserMessage larga-a). Nos outros veredictos sai logo.
    setPendingTargetsReview({ reason: 'race_after', race_id: raceId, ...(outcome.verdict === 'perto' ? { hold: true } : null) });
  };
  const [activeGoalProposal, setActiveGoalProposal] = useState(null);

  useEffect(() => {
    reloadCoachGoalProposals();
  }, []);

  // A conversa silenciosa ainda em curso (a mensagem proativa ao abrir o
  // chat, abaixo): o que o atleta pedir entretanto espera a vez em vez de
  // sair já — o servidor ainda a tem em mãos e recusava o pedido dele com
  // 409 `busy`.
  const silentRunRef = useRef(null);
  const afterSilentRun = async () => {
    while (silentRunRef.current) await silentRunRef.current.catch(() => null);
  };

  // Motor partilhado das conversas que a própria Carol inicia sem o atleta
  // escrever nada (handleProactiveIntervention, handleAdaptPlanCheckin e a
  // mensagem proativa ao abrir o chat, abaixo) — só o payload muda.
  // `silent`: numa falha imediata não deixa bolha nenhuma. É para a mensagem
  // proativa: o atleta não enviou nada, e "A tua mensagem não saiu" a
  // aparecer sozinha ao abrir o chat era exatamente o incidente de
  // 2026-09-12 (o servidor recusou com 409 `busy` a segunda de duas chamadas
  // gémeas ao montar, e o cliente anunciou uma falha de rede que não houve).
  // Num timeout também: nem aviso de demora nem erro no fim, só a resposta
  // se chegar (ver handleAsyncFallback). E não toma o ecrã enquanto espera:
  // sem "a escrever…", com o ecrã vazio e as sugestões à vista e o campo
  // livre — a revisão semanal que dava timeout deixava a bolha "a escrever…"
  // até 3 minutos e depois sumia sem nada (revisão de 2026-09-26). Ela
  // "escreve" quando a mensagem chega, como sempre (revealMessage).
  // `failure`: as frases do fim — as de um aviso do Início
  // (HOME_ALERT_FAILURE) só quando esse aviso lá está.
  const validContinuation = (c) => !!c && typeof c.from === 'string' && typeof c.to === 'string'
    && Number.isFinite(Number(c.part)) && Number.isFinite(Number(c.of)) && Number(c.part) <= Number(c.of);

  /* Abre a folha da proposta que acabou de chegar e regista-a na cadeia. Com
     várias pendentes (as partes da cadeia ficam todas pendentes), a nova é a
     que a cadeia ainda não conhece. `continuation` é a PRÓXIMA parte (a
     proposta é a parte c.part - 1); sem ela, num turno de continuação, é a
     última. Fora de uma cadeia é uma proposta normal. */
  const openProposalSheet = (freshPlans, { continuation = null, continuationTurn = false } = {}) => {
    const pending = (freshPlans || []).filter((p) => p.status === 'proposto');
    if (pending.length === 0) return null;
    const chain = continuationTurn ? planChainRef.current : null;
    const known = new Set((chain?.parts || []).map((p) => p.planId));
    /* Num turno de continuação sem proposta nova fora da cadeia (a Carol não gravou a parte seguinte), não se abre a
       folha nem se mexe na cadeia (revisão de 0500edbb, 14): recorrer a pending[0] reabria a parte 1 como «Parte 2 de 2
       … ao aceitar, o plano todo fica guardado», e «Aceitar plano» gravava só a semana 1. A parte 1 fica por rever,
       como quando a resposta vem direta; abri-la depois mostra «Parte 1 de 2» e volta a pedir a seguinte. */
    if (chain && !pending.some((p) => !known.has(p.id))) return null;
    const plan = pending.find((p) => !known.has(p.id)) || pending[0];
    lastProposedPlanIdRef.current = plan.id;
    const next = validContinuation(continuation) ? continuation : null;
    if (next || chain) {
      const of = chain?.of ?? Number(next.of);
      const part = next ? Number(next.part) - 1 : (chain.parts.length + 1);
      setPlanChain({ of, parts: [...(chain?.parts || []).filter((p) => p.planId !== plan.id), { planId: plan.id, part }] });
    } else {
      setPlanChain(null);
    }
    setActiveProposalSheetPlan(plan);
    return plan;
  };

  /* Recarregar a página perde a cadeia em memória, mas as partes continuam
     pendentes na base: reconstrói-se das propostas pendentes seguidas do mesmo
     plano (rebuildPlanChain), para aceitar uma só parte nunca aplicar um plano
     parcial. Só quando não há cadeia viva. */
  useEffect(() => {
    if (planChainRef.current) return;
    const rebuilt = rebuildPlanChain(coachPlans, (coachMessages || []).filter((m) => m.role !== 'user'), coachPlanItems);
    if (!rebuilt) return;
    setPlanChain({ of: rebuilt.of, parts: rebuilt.parts });
    if (rebuilt.continuation) setPendingContinuation((c) => c || rebuilt.continuation);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coachPlans, coachMessages, coachPlanItems]);

  // Uma continuação válida: { from, to } (datas) e a parte x de y. No máximo
  // 12 seguidas sem o atleta escrever — rede de segurança contra um ciclo.
  const queuePlanContinuation = (data, { fromAthlete = false } = {}) => {
    if (fromAthlete) continuationRunsRef.current = 0;
    const c = data?.plan_continuation;
    const valid = validContinuation(c);
    if (valid && continuationRunsRef.current < 12) {
      // Desarmada, atada à proposta desta resposta: só o aceite dela a arma.
      setPendingContinuation({
        from: c.from, to: c.to, part: Number(c.part), of: Number(c.of),
        ...(typeof c.until === 'string' ? { until: c.until } : null),
        planId: lastProposedPlanIdRef.current, armed: false,
      });
    } else if (!fromAthlete) {
      // A resposta da continuação sem a seguinte: acabou.
      setPendingContinuation(null);
    }
  };

  const sendCoachInitiatedPayload = (payload, options = {}) => {
    if (coachLoading) return Promise.resolve(null);
    const run = runCoachInitiatedPayload(payload, options);
    if (options.silent) {
      silentRunRef.current = run;
      const release = () => { if (silentRunRef.current === run) silentRunRef.current = null; };
      run.then(release, release);
    }
    return run;
  };

  const runCoachInitiatedPayload = async (payload, { silent = false, failure = COACH_INITIATED_FAILURE, retryLabel = null, again = null } = {}) => {
    cancelLateReplyChecks();
    /* Uma conversa aberta por ela que falha pode pedir-se outra vez (19.ª crítica, A6-11): depois de uma falha
       no «Combinar o meu plano» ficava uma bolha sem botão nenhum. */
    const outraVez = again || againRef.current?.fn || null;
    againRef.current = null;
    let retry = null;
    if (!silent) {
      const token = `ri-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      if (outraVez) retryFnsRef.current.set(token, outraVez);
      retry = { retryInitiated: { payload, failure, retryLabel, token } };
    }
    if (!silent) {
      setCoachLoading(true);
      setCoachSuggestions([]);
      await sameAccount(afterSilentRun());
    }
    const requestStartedAt = new Date().toISOString();

    try {
      const { data, error, isTimeout, isNetwork, isQuota, serverText, isDeletionPending } = await sameAccount(invokeEdgeFunctionWithTimeout('coach-chat', {
        body: JSON.stringify(payload)
      }));

      if (error) {
        // O pedido para apagar a conta (409): a linha com a data e o cancelar, não um erro.
        if (isDeletionPending) {
          markDeletionPending();
          setCoachLoading(false);
        } else if (isTimeout) {
          await handleAsyncFallback(requestStartedAt, { silent, failureText: failure?.timeout, retry });
        } else if (isNetwork) {
          // A ligação pode ter caído com o pedido já no servidor (ver
          // handleImmediateFailure): espera-se pela resposta como num timeout.
          await handleAsyncFallback(requestStartedAt, { silent, failureText: failure?.network || COACH_IMMEDIATE_FAILURE_TEXT, retry });
        } else if (!silent) {
          // O servidor respondeu com uma frase dela (ação P.12): mostra-a
          // (409 busy, 429, 5xx…). Sem frase — um erro do gateway que só traz
          // o texto em inglês da supabase-js — cai no aviso genérico.
          // Na quota (429) pedir outra vez dava o mesmo erro: sem botão, como nas mensagens dele.
          handleImmediateFailure(serverText || failure?.network, undefined, isQuota ? undefined : retry);
        }
        return null;
      }

      // live: entra bolha a bolha, precedida de "a escrever…" (ver revealMessage).
      // Um turno silencioso que o servidor saltou (targets_ok, already_sent,
      // quiet_hours…) manda suggestions: [] — e isso apagava os chips da
      // conversa que o atleta tem à frente (os do «Aceitei o plano.»). Salta-se
      // sem tocar em nada.
      if (silent && data?.skipped) return data;
      /* Um assunto já dito que o servidor repete (replayed, o already_sent do load_topic): a bolha
         dela já está na conversa se o id já cá estiver — não se repete; os botões aparecem por baixo. */
      const replayedHere = data?.replayed && data?.model_message?.id
        && (useAppStore.getState().coachMessages || []).some((m) => m.id === data.model_message.id);
      if (data?.model_message?.content && !replayedHere) {
        addCoachMessage({
          id: data.model_message.id || (Date.now() + 1).toString(),
          role: 'assistant',
          content: data.model_message.content,
          mood: data.model_message.mood,
          live: true,
        });
      }
      if (Array.isArray(data?.suggestions)) {
        setCoachSuggestions(data.suggestions);
      } else if (silent && data?.model_message?.content) {
        // Na silenciosa as sugestões não se limparam à partida: as que lá
        // estavam eram da conversa anterior.
        setCoachSuggestions([]);
      }
      if (data?.plan_proposed) {
        const freshPlans = await sameAccount(reloadCoachPlans());
        // Cada parte de um plano longo abre a folha como proposta própria (o
        // atleta acabou de aceitar a anterior: nada fica por cima).
        if (freshPlans && freshPlans.length > 0) {
          openProposalSheet(freshPlans, { continuation: data?.plan_continuation, continuationTurn: !!payload?.plan_continuation });
        }
      }
      if (data?.goal_proposed) {
        const freshGoals = await sameAccount(reloadCoachGoalProposals());
        if (freshGoals && freshGoals.length > 0) {
          const pendingGoals = freshGoals.filter(g => g.status === 'proposto');
          if (pendingGoals.length > 0) setActiveGoalProposal(pendingGoals[0]);
        }
      }
      await refreshAfterTurn(data);
      queuePlanContinuation(data);
      // A silenciosa não o ligou — e o pedido do atleta que esteja à espera
      // dela ainda está em curso.
      if (!silent) setCoachLoading(false);
      return data;
    } catch (err) {
      // Mesma rede de segurança de sendUserMessage: a espera não pode deixar
      // o coachLoading preso.
      try {
        await handleAsyncFallback(requestStartedAt, { silent, failureText: failure?.timeout, retry });
      } catch (fallbackErr) {
        console.warn('[Coach] a espera pela resposta falhou', fallbackErr);
        if (!silent) handleImmediateFailure(failure?.network, undefined, retry);
      }
      return null;
    }
  };

  const activeInsightsPayload = () => {
    const data = { runs, gymSessions, meals, bodyAssessments, raceEvents, coachPlans, coachPlanItems, shoes };
    const active = detectCoachInsights(data, profile);
    const allInsights = withoutCoveredAdherence(active, data, profile?.id);
    const today = todayISO();
    const { insightSilences, loadedSlices, failedSlices, goalHistory } = useAppStore.getState();
    const { silences } = silencesNow(data, active.map((i) => i.id), insightSilences, {
      loaded: arrivedSlices(loadedSlices, failedSlices), today, goalsFor: goalsResolver(goalHistory, profile, today),
    });
    return allInsights.map(i => ({
      title: i.title,
      message: i.message,
      metric: i.metric,
      value: i.value,
      state: insightStateForCarol(i.id, { states: insightStates, snoozes: insightSnoozes, today, silences }),
    }));
  };

  /* O contexto do badge que o atleta abriu ao carregar em "Falar com a
     Carol" (Perfil/BadgeDetailSheet.jsx) — mesmo molde do activeInsights
     acima: o cliente manda, o servidor injeta no prompt
     (_shared/carolMemory.ts, buildBadgeQuestionContext).

     Isto é a ÚNICA via por onde o progresso de um badge chega à Carol: o
     bloco geral da vitrina nunca o leva, e é essa ausência que cumpre o R1 e
     o R3 da doutrina 6 #6. A porta abre-se aqui porque quem perguntou foi o
     atleta, e a própria regra prevê o caso — vale para ESTE badge e mais
     nenhum, e é o servidor que junta o aviso que o diz.

     Os números não vêm do `coachIntent` (que leva a identificação do badge,
     não o estado dele): recalculam-se das mesmas regras que desenharam o
     ecrã, para o que vai ao servidor ser o que o atleta estava a ver. Se
     falhar, vai só a identificação — a conversa continua, com menos. */
  const badgeContextPayload = (intent) => {
    const key = intent?.badgeKey;
    if (!key) return null;
    let badge = null;
    try {
      const { badges } = computeBadges({
        runs, raceEvents, profile: profile || {}, planItems: coachPlanItems, gymSessions, today: todayISO(),
      });
      badge = (badges || []).find((b) => b.key === key) || null;
    } catch {
      badge = null;
    }
    return {
      key,
      name: badge?.name || intent.badgeName || null,
      familia: badge?.familia || intent.familia || null,
      estado: badge?.state || intent.estado || null,
      regra: badge?.rule || null,
      progresso: badge?.linha || null,
      niveis: Array.isArray(badge?.niveis)
        ? badge.niveis.map((n) => ({ label: n.label, limiar: n.limiar, ganho: !!n.ganho }))
        : null,
      repeticoes: badge?.count || null,
    };
  };

  /* Este intent chega de muitos lados: do aviso "Preciso de falar contigo" no
     Início (e do toque na notificação desse assunto), mas também da janela
     dos insights (que os deixa como entendidos, e o Início deixa de os
     mostrar), dos cartões e dos ecrãs de registo. Só o primeiro tem no
     Início um "Falar com a Carol" a que voltar — o assunto por resolver do
     perfil, com o mesmo motivo e sem registo por trás (revisão de
     2026-09-26). */
  const interventionAlertOnHome = (intentData) => (
    !intentData?.recordType
    && (profile?.coach_intervention_status === 'needed' || profile?.coach_intervention_status === 'in_progress')
    && (intentData?.reason || null) === (profile?.coach_intervention_reason || null)
  );

  const handleProactiveIntervention = (intentData) => sendCoachInitiatedPayload({
    message: '',
    is_intervention_start: true,
    intervention_details: intentData?.reason ? `Motivo/Análise: "${intentData.reason}"` : null,
    userData: profile || {},
    activeInsights: activeInsightsPayload(),
  }, interventionAlertOnHome(intentData) ? { failure: HOME_ALERT_FAILURE } : {});

  // "Adaptar Plano" (WeeklyPlanCard): o atleta é que veio ter com a Carol —
  // ao contrário da intervenção proativa acima (disparada por um alerta que
  // surgiu sozinho na análise de um registo), aqui não há nada para
  // "confrontar" à partida. is_plan_checkin diz ao servidor para a Carol
  // atender como quem abre a porta: cumprimentar/retomar consoante já
  // tenham falado hoje, perguntar como pode ajudar, e só trazer um alerta
  // ativo à conversa como hipótese — nunca como acusação.
  /* `divergence` só vem do Início, quando a app detetou sozinha que o plano
     e a realidade se afastaram (utils/planDivergence.js): é o MESMO
     check-in, mas com os motivos concretos no corpo — o servidor aceita até
     seis textos em `plan_divergence` e a Carol explica o que muda e propõe o
     plano ajustado. Recebida a resposta, a assinatura fica marcada como
     tratada e a mesma deteção não volta a chamar enquanto o plano não mudar.
     specs/plano-de-prova.md, "O plano tem de saber da prova". */
  /* O que o turno mudou na base de dados volta para o store: metas ou
     intervenção resolvida → perfil; prova atualizada (update_race_event) →
     provas. Sem isto o Início ficava a dizer "1 assunto a resolver" com a
     intervenção já resolvida, e o hub a planear sobre o objetivo antigo. */
  const refreshAfterTurn = async (data) => {
    if (!profile?.id) return;
    if (data?.goals_updated || data?.intervention_resolved) {
      const { data: freshProfile } = await sameAccount(supabase.from('profiles').select('*').eq('id', profile.id).single());
      if (freshProfile) setProfile(freshProfile);
    }
    if (data?.race_updated) {
      const { data: freshRaces } = await sameAccount(supabase.from('race_events').select('*').eq('user_id', profile.id).order('date', { ascending: true }));
      if (freshRaces) useAppStore.getState().setRaceEvents(freshRaces);
      // Ela gravou a escolha do perfil de carga (escrita por ele): os botões já não fazem falta.
      setLoadChoice(null);
    }
    // A Carol gravou numa jornada ou no objetivo da época (set_cup_*, só a
    // um inscrito — specs/trofeu.md §5): relê a competição, as provas (a
    // sincronização mexe na prova da jornada) e, se mudaram, os planos.
    if (data?.cup_updated) await sameAccount(useAppStore.getState().refreshCupAfterChat?.());
  };

  const handleAdaptPlanCheckin = ({ divergence = null, signature = null } = {}) => sendCoachInitiatedPayload({
    message: '',
    is_plan_checkin: true,
    ...(divergence?.length ? { plan_divergence: divergence.slice(0, MAX_DIVERGENCE_TEXTS) } : {}),
    userData: profile || {},
    activeInsights: activeInsightsPayload(),
    // Só a divergência vem de um aviso do Início; o "Adaptar Plano" é um
    // botão do cartão do plano, e lá não há "Falar com a Carol" a que voltar.
  }, divergence?.length ? { failure: HOME_ALERT_FAILURE } : {}).then((data) => {
    if (data && signature) markDivergenceHandled(profile?.id, signature);
    return data;
  });

  /* Vindo do fim do arranque (onboarding): a Carol prometeu lá o plano e o
     arranque acabava sem plano nenhum e sem conversa. Agora é ela que abre,
     pelo canal do check-in do plano — o único onde as ferramentas de propor
     estão abertas; o guião do arranque é montado no servidor
     (onboarding_start). */
  const handleOnboardingStart = () => sendCoachInitiatedPayload({
    message: '',
    is_plan_checkin: true,
    onboarding_start: true,
    userData: profile || {},
    activeInsights: activeInsightsPayload(),
  }, { retryLabel: 'Pedir o plano outra vez' });

  /* Vindo do Início, aviso "A Carol precisa de falar contigo" por conflito
     de provas principais (specs/plano-vinculado-a-prova.md §4.4). Vai pelo
     canal do check-in do plano — é lá que as ferramentas de propor estão
     abertas — mas com o guião do conflito, que o servidor monta a partir das
     provas que aqui seguem. Ao contrário da divergência, não se marca nada
     como tratado no fim: o que fecha o assunto é a decisão do atleta gravada
     na prova (conflict_acknowledged_at), não o facto de terem falado. */
  const handleRaceConflictCheckin = ({ races = [], target = null } = {}) => sendCoachInitiatedPayload({
    message: '',
    is_plan_checkin: true,
    race_conflict: { races, target },
    userData: profile || {},
    activeInsights: activeInsightsPayload(),
  }, { failure: HOME_ALERT_FAILURE });

  /* Vindo do Início, aviso "O mapa da época" (specs/trofeu.md §5, Fase 2;
     utils/cupMap.js): o atleta inscrito numa competição por jornadas abre a
     conversa em que a Carol lhe mostra o papel de cada jornada ao lado das
     provas principais. Vai pelo canal do check-in do plano — o do caso E,
     onde propor o plano ajustado e gravar as jornadas estão abertos — e o
     servidor monta o guião do mapa a partir do bloco da competição; `first`
     (o mapa da inscrição) junta as perguntas da época que ainda faltem.
     A assinatura só fica tratada — aqui e, pela impressão 'moment' (sem
     título: fica fora do prompt), nos outros dispositivos — quando o
     servidor diz que o turno foi mesmo o do mapa (`cup_map_shown`): sem
     isso, uma leitura da competição que falhou ou um servidor que não
     conhece o mapa (o guião do "Adaptar Plano") davam-no por tratado sem
     nunca o ter mostrado, e as perguntas da época perdiam-se (revisão da
     Fase 2). Sem bloco ativo o servidor salta o turno
     (`cup_map_unavailable`): uma frase para o toque não ficar sem resposta,
     e a competição relê-se — se a inscrição já não está ativa (saiu noutro
     dispositivo), o aviso do Início desaparece. */
  const cupMapPendingRef = useRef(null);
  const markCupMapDone = (signature) => {
    markCupMapHandled(profile?.id, signature);
    useAppStore.getState().logImpression?.({ kind: 'moment', key: signature, title: null });
  };
  /* Vindo do Início, o aviso da carga (bug #123, utils/loadTopic.js): ela explica a carga e o
     volume com os números e oferece a escolha. Pelo canal do check-in do plano, com o pedido
     load_topic (o servidor recalcula o estado — a mesma fórmula, @formulas/loadProfile.ts). A
     assinatura só fica tratada quando o servidor diz que o turno foi este (load_topic_shown) ou que
     já o tinha mostrado; com load_profile_choice, os dois botões aparecem por baixo da conversa e o
     toque grava pelo caminho de sempre (setRaceLoadProfile). Sem o assunto no servidor
     (load_topic_unavailable), uma frase curta e nada fica tratado. */
  const [loadChoice, setLoadChoice] = useState(null);
  const handleLoadTopicCheckin = ({ raceId = null, state = null, signature = null } = {}) => sendCoachInitiatedPayload({
    message: '',
    is_plan_checkin: true,
    load_topic: { race_id: raceId, state, signature },
    userData: profile || {},
    activeInsights: activeInsightsPayload(),
  }, { failure: HOME_ALERT_FAILURE }).then((data) => {
    if ((data?.load_topic_shown === true || data?.skipped === 'already_sent') && signature) {
      markLoadTopicHandled(profile?.id, signature);
      useAppStore.getState().logImpression?.({ kind: 'moment', key: signature, title: null });
    } else if (data?.skipped && data.reason === 'load_topic_unavailable') {
      /* O servidor já não vê o assunto (a carga acalmou, ou já não há prova que mande): «Tenta outra
         vez» deixava o aviso preso no Início. A assinatura fica tratada e a frase diz onde está o perfil. */
      if (signature) markLoadTopicHandled(profile?.id, signature);
      addCoachMessage({ id: (Date.now() + 1).toString(), role: 'assistant', content: LOAD_TOPIC_UNAVAILABLE_TEXT, notice: true });
    }
    const choice = data?.load_profile_choice;
    if (choice && typeof choice.race_id === 'string') setLoadChoice({ raceId: choice.race_id });
    return data;
  });
  // Escolhido no chat: a escolha fica dita na conversa, por ele, e a Carol responde.
  const handleLoadChoiceDone = (profileName) => {
    setLoadChoice(null);
    handleSend(profileName === 'mais_volume' ? 'Fico com Mais volume.' : 'Fico com Prudente.');
  };

  const handleCupMapCheckin = ({ signature = null, first = false } = {}) => {
    // Se o turno passar dos 45 s a resposta chega por sondagem, sem os sinais
    // do servidor: a assinatura fica pendente para o handleAsyncFallback.
    if (!coachLoading) cupMapPendingRef.current = signature;
    return sendCoachInitiatedPayload({
    message: '',
    is_plan_checkin: true,
    cup_map: { first: !!first, signature },
    userData: profile || {},
    activeInsights: activeInsightsPayload(),
  }).then((data) => {
    cupMapPendingRef.current = null;
    // Mostrado agora, ou "already_sent" (o servidor já o tinha mostrado a esta
    // assinatura): tratado nos dois casos. Chegado por sondagem fica em
    // handleAsyncFallback, que lê a assinatura pendente.
    if ((data?.cup_map_shown === true || data?.skipped === 'already_sent') && signature) {
      markCupMapDone(signature);
    } else if (data?.skipped && data.reason === 'cup_map_unavailable') {
      addCoachMessage({ id: (Date.now() + 1).toString(), role: 'assistant', content: COACH_EMPTY_REPLY_TEXT, notice: true });
      useAppStore.getState().loadCup?.({ force: true })?.catch?.(() => {});
    }
    return data;
  });
  };

  // Vindo do Início, botão "Falar com a Carol" no aviso "O balanço da
  // prova" (utils/coachProactive.js, pendingRaceBalanceCandidate): ao
  // contrário do efeito passivo abaixo (que cede sempre que ela tiver
  // falado há menos de 6h, para não empilhar duas mensagens não pedidas),
  // isto é um pedido explícito do atleta — vai com `proactive_force` para
  // não ficar silenciosamente sem resposta nenhuma (bug 2026-09-14).
  //
  // O mesmo para o aviso "O bloco está a acabar" (ação P.11, coachIntent
  // 'proactive_moment'): o servidor honra o force em qualquer momento. Um
  // "already_sent" (a conversa já aconteceu noutro dispositivo) marca-se
  // como dita, para o aviso do Início desaparecer em vez de ficar a pedir
  // uma conversa que o chat já mostra.
  const handleRaceBalanceCheckin = (candidate) => sendCoachInitiatedPayload({
    message: '',
    proactive_trigger: candidate.trigger,
    proactive_details: candidate.details,
    proactive_key: candidate.key,
    ...(candidate.raceOutcome ? { race_outcome: candidate.raceOutcome } : {}),
    proactive_force: true,
    userData: profile || {},
    activeInsights: activeInsightsPayload(),
  }, { failure: HOME_ALERT_FAILURE }).then((data) => {
    // «Já não há nada a retomar» (plan_resume_gone) conta como já dito: o aviso sai.
    if (data?.skipped && (data.reason === 'already_sent' || data.reason === 'plan_resume_gone')) markProactiveSent(profile?.id, candidate);
    queueRaceTargetsReview(candidate, data);
    if (data && !data.skipped) {
      markProactiveSent(profile?.id, candidate);
      // O hub (RaceBalanceCard) tem o mesmo balanço — pedido lá, marca-se
      // aqui e o aviso do Início desaparece (wasProactiveSent, partilhado);
      // pedido aqui, é esta cópia local que faz o hub mostrar o que a Carol
      // já disse em vez de convidar a pedir-lho outra vez.
      if (candidate.raceId && data.model_message?.content) {
        writeRaceBalanceCache(candidate.raceId, {
          text: data.model_message.content,
          suggestions: Array.isArray(data.suggestions) ? data.suggestions.filter((s) => typeof s === 'string' && s.trim()) : [],
          runId: candidate.runId,
        });
      }
    }
    return data;
  });

  /* O toque na notificação "Saiu a classificação" do Troféu (specs/trofeu.md
     §8, Fase 5; App.jsx, cupPushRoute): a conversa da classificação dessa
     jornada. Só a chave vai ao servidor — é ele que lê a linha do atleta
     (nada de lugar, pontos ou clube sai do telemóvel) — e com
     `proactive_force`, como os outros toques numa notificação: prometeu-se
     uma conversa. Se ela já aconteceu (outro dispositivo), o servidor diz
     `already_sent` e o chat já a mostra. */
  const handleCupResultsCheckin = ({ key }) => sendCoachInitiatedPayload({
    message: '',
    proactive_trigger: 'cup_results',
    proactive_key: key,
    proactive_force: true,
    userData: profile || {},
    activeInsights: activeInsightsPayload(),
  });

  useEffect(() => {
    /* Um pedido trata-se uma vez (2026-11-01): o efeito podia correr duas vezes com o MESMO
       intent antes de o `setCoachIntent(null)` chegar (o StrictMode em desenvolvimento, ou um
       re-render pelo meio) — e um `say` ia duas vezes para o chat. O ref volta a null quando o
       intent é consumido, para um pedido igual mais tarde ser tratado. */
    if (!coachIntent) { handledIntentRef.current = null; return; }
    if (handledIntentRef.current === coachIntent) return;
    handledIntentRef.current = coachIntent;
    // O mesmo pedido outra vez é o mesmo intent: o handler e o que faz depois (marcar o assunto) repetem-se.
    const intent = coachIntent;
    againRef.current = { fn: () => setCoachIntent(intent), intent };
    setTimeout(() => { if (againRef.current?.intent === intent) againRef.current = null; }, 0);
    if (coachIntent && coachIntent.kind === 'proactive_intervention') {
      setCoachIntent(null);
      handleProactiveIntervention(coachIntent);
      return;
    }
    if (coachIntent && (coachIntent.kind === 'race_balance' || coachIntent.kind === 'proactive_moment')) {
      const { candidate } = coachIntent;
      setCoachIntent(null);
      handleRaceBalanceCheckin(candidate);
      return;
    }
    if (coachIntent && coachIntent.kind === 'race_conflict') {
      const { races, target } = coachIntent;
      setCoachIntent(null);
      handleRaceConflictCheckin({ races, target });
      return;
    }
    if (coachIntent && coachIntent.kind === 'cup_results') {
      const { key } = coachIntent;
      setCoachIntent(null);
      if (typeof key === 'string' && key.startsWith('cup_results:')) handleCupResultsCheckin({ key });
      return;
    }
    if (coachIntent && coachIntent.kind === 'load_topic') {
      const { raceId, state, signature } = coachIntent;
      setCoachIntent(null);
      handleLoadTopicCheckin({ raceId, state, signature });
      return;
    }
    if (coachIntent && coachIntent.kind === 'cup_map') {
      const { signature, first } = coachIntent;
      setCoachIntent(null);
      handleCupMapCheckin({ signature, first });
      return;
    }
    if (coachIntent === 'onboarding_start' || (coachIntent && coachIntent.kind === 'onboarding_start')) {
      setCoachIntent(null);
      handleOnboardingStart();
      return;
    }
    // Os botões "Adaptar plano" mandam a string; o Início, quando detetou uma
    // divergência, manda o objeto com os motivos.
    if (coachIntent === 'adapt_plan') {
      setCoachIntent(null);
      handleAdaptPlanCheckin();
      return;
    }
    if (coachIntent && coachIntent.kind === 'adapt_plan') {
      const { divergence, signature } = coachIntent;
      setCoachIntent(null);
      handleAdaptPlanCheckin({ divergence, signature });
      return;
    }
    // Vindo do hub da prova: o atleta respondeu à pergunta do balanço ("Sim,
    // para a próxima quero melhor") — a resposta entra no chat como se a
    // tivesse escrito aqui (specs/gamificacao-provas.md §6).
    if (coachIntent && coachIntent.kind === 'say' && typeof coachIntent.text === 'string') {
      const { text } = coachIntent;
      setCoachIntent(null);
      handleSend(text);
      return;
    }
    /* Vindo do ecrã de um badge (Perfil > Vitrina, ou o painel "o que há
       para ganhar"): o atleta pediu que ela lhe explicasse o badge. A
       pergunta dele entra na conversa como se a tivesse escrito — é o molde
       do `say` — mas leva atrás, fora da mensagem, o contexto deste badge.
       Ver badgeContextPayload acima. */
    if (coachIntent && coachIntent.kind === 'badge') {
      const intent = coachIntent;
      setCoachIntent(null);
      handleSend(intent.pergunta, { badgeContext: badgeContextPayload(intent) });
      return;
    }
    // Vindo de Perfil > Memória do Coach: o atleta não edita por cima do
    // que a Carol escreveu — pede-lhe que altere, e a conversa abre já
    // centrada nessa nota para ele explicar o que está errado. A bolha é o
    // que ele diria; o pedido de atualizar a nota vai à parte, no corpo do
    // pedido — "atualiza a nota" era vocabulário de implementação na boca
    // do atleta (revisão de 2026-09-26).
    if (coachIntent && coachIntent.kind === 'discuss_note') {
      const { note } = coachIntent;
      setCoachIntent(null);
      handleSend(`Há uma coisa que tens anotada sobre mim que já não está certa: "${note}"`, {
        noteDiscussion: {
          note,
          instruction: 'O atleta quer mudar esta nota da memória: pergunta-lhe o que precisares e atualiza-a quando estiverem de acordo.',
        },
      });
    }
  }, [coachIntent]);

  // ── Mensagens por iniciativa dela (CAROL.md §3 e §7) ────────────────────
  // 3 dias sem registo, véspera/manhã/depois da prova: ao abrir o chat, se
  // houver um destes momentos e ainda não tiver sido dito, a Carol escreve
  // primeiro. Decisão em utils/coachProactive.js; o texto é do coach-chat
  // (proactive_trigger). Corre uma vez por montagem e cede a vez a qualquer
  // intenção já em curso (intervenção, adaptar plano, nota da memória). Só
  // fica marcado como enviado quando o servidor responde de facto — se ele
  // saltar (ela falou há pouco), volta a tentar na próxima abertura.
  // Uma tentativa por montagem, a sério: em desenvolvimento o StrictMode
  // corre este efeito duas vezes seguidas e o `coachLoading` do fecho ainda é
  // o do primeiro render (false nas duas) — saíam dois pedidos gémeos, o
  // segundo levava 409 do lock do servidor. O ref sobrevive à dupla
  // invocação porque a instância do componente é a mesma.
  const proactiveAttempted = useRef(false);
  useEffect(() => {
    if (coachIntent || coachLoading || proactiveAttempted.current) return;
    const { percentileSnapshots, leaderboardEntries } = useAppStore.getState();
    // plan_resume (a Carol retoma um plano partido) não está na lista do cliente:
    // decide-o o servidor. Uma notificação tocada traz a chave (plan_resume:<id
    // da mensagem>) e o servidor lê os factos por ela — entra à frente.
    const tapped = useAppStore.getState().proactiveKeyRequested;
    // A mesma chave já a caminho pela abertura da app (utils/planGap.js) não sai outra vez.
    const resume = typeof tapped === 'string' && /^plan_resume:/.test(tapped) && !isPlanGapInFlight(tapped)
      ? [{ trigger: 'plan_resume', key: tapped, details: '' }].filter((c) => !wasProactiveSent(profile?.id, c))
      : [];
    const list = [...resume, ...listProactiveTriggers({ runs, meals, gymSessions, bodyAssessments, raceEvents, profile, coachPlans, coachPlanItems, dailyCheckins, percentileSnapshots, leaderboardEntries })
      .filter((c) => !wasProactiveSent(profile?.id, c))];
    if (!list.length) return;
    // Uma notificação tocada com a app já a carregar os dados (ação P.9):
    // este candidato vai primeiro. Se a chave já não estiver na lista
    // (resolvido entretanto, ou já enviado por outro dispositivo), segue-se
    // a ordem normal — consome-se sempre, para não voltar a pedir prioridade
    // numa montagem futura por engano.
    const requestedKey = useAppStore.getState().proactiveKeyRequested;
    if (requestedKey) useAppStore.getState().setProactiveKeyRequested(null);
    const requested = requestedKey ? list.find((c) => c.key === requestedKey) : null;
    const ordered = requested
      ? [requested, ...list.filter((c) => c.key !== requestedKey)]
      : list;
    proactiveAttempted.current = true;

    // Uma tentativa de cada vez, à espera da resposta: "already_sent" (outro
    // dispositivo já a deu) passa ao candidato seguinte — barato, o
    // coach-chat recusa antes de ler ou chamar o modelo; "quiet_hours" (ela
    // falou há pouco por qualquer motivo) para a lista inteira, não só este
    // candidato — não é ele que está errado, é o momento.
    (async () => {
      for (const candidate of ordered) {
        // Ele escreveu entretanto (a silenciosa não trava o campo): a vez é
        // dele, e os outros momentos ficam para a próxima abertura.
        if (useAppStore.getState().coachLoading) return;
        const data = await sendCoachInitiatedPayload({
          message: '',
          proactive_trigger: candidate.trigger,
          proactive_details: candidate.details,
          // A chave vai para o servidor (coach_proactive_log): se outro
          // dispositivo já recebeu esta mensagem, ela não se repete aqui.
          proactive_key: candidate.key,
          // Só no balanço da prova com a corrida registada: o veredicto calculado
          // pela app (utils/raceOutcome.js), para o servidor escrever o balanço
          // com os números certos — superado / perto / aquém.
          ...(candidate.raceOutcome ? { race_outcome: candidate.raceOutcome } : {}),
          // O toque numa notificação fura as quiet hours (ação P.9), como o
          // botão "Falar com a Carol" do balanço já fazia: prometeu-se uma
          // conversa, e recusá-la em silêncio por ela ter falado por
          // qualquer outro motivo há menos de 6h deixava o toque sem
          // resposta nenhuma. Só o candidato pedido pelo toque, nunca a
          // tentativa silenciosa normal ao abrir o chat.
          ...(candidate === requested ? { proactive_force: true } : {}),
          userData: profile || {},
          activeInsights: activeInsightsPayload(),
        }, { silent: true });
        if (!data) return; // erro de rede — não martela os candidatos seguintes
        if (!data.skipped) { markProactiveSent(profile?.id, candidate); queueRaceTargetsReview(candidate, data); return; }
        // already_sent, ou plan_resume_gone (a retoma deixou de valer: o plano seguiu): marca-se e
        // passa-se ao candidato seguinte, para não bloquear os outros momentos da abertura.
        if (data.reason === 'already_sent' || data.reason === 'plan_resume_gone') { markProactiveSent(profile?.id, candidate); continue; }
        return; // quiet_hours (ou outro motivo global) — tenta-se tudo de novo na próxima abertura
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fecha só a secção respondida — se a outra proposta (objetivos/plano)
  // ainda estiver pendente, a persiana continua aberta a mostrá-la (ver
  // PlanProposalBottomSheet, que já não fecha a persiana sozinho ao
  // responder a uma secção).
  /* O plano aceite (utils/planStart.js): em vez do aviso "Plano aceite", o
     arranque do bloco dito por ela — quantas semanas, quando começa, o
     primeiro treino —, no cartão da confirmação. Recusar continua a ser só
     o aviso: não há nada a começar. */
  /* Guarda-se fora do componente (revisão do bloco B, folha da proposta, 4): quem sai a meio da resposta e volta
     encontra o cartão; antes ia para o Coach desmontado e perdia-se. */
  const [planStart, setPlanStartState] = useState(() => planStartBox.peek(profile?.id));
  useEffect(() => planStartBox.listen(setPlanStartState), []);
  const setPlanStart = (moment) => planStartBox.put(moment, profile?.id);
  /* Aplica (ou recusa) as propostas da cadeia por ordem de parte. Pára à primeira
     que falhar e deixa na cadeia só as que ficaram por tratar. */
  const applyChain = async (accept) => {
    const chain = planChainRef.current;
    const ordered = [...chain.parts].sort((a, b) => a.part - b.part);
    // As que faltam, por ordem: depois de uma parte gravada e a seguinte falhada, a nova tentativa leva só estas.
    const partes = ordered.map((p) => p.planId);
    const done = [];
    // As partes que já estavam assim noutro aparelho (`already`): todas assim, não há nada a dizer à Carol.
    let jaEstavam = 0;
    for (const { planId } of ordered) {
      const answer = await sameAccount(answerPlan(planId, accept, partes));
      // A resposta é a de um pedido que já corria: é esse que trata da cadeia, dos avisos e da Carol.
      if (answer.shared) return { ok: false, done, shared: true };
      // A base tem outras partes: nada se gravou, e a cadeia fica como estava até a procura nova a refazer.
      if (!answer.ok && answer.reason === 'partes') return { ok: false, done, answer };
      if (!answer.ok) {
        /* Uma parte já recusada noutro aparelho sai da cadeia (revisão do bloco B, folha da proposta, 2): ficava, e
           cada «Aceitar plano» voltava a tropeçar nela; agora a seguinte pode ser aceite. */
        /* E o espelho, ao recusar (revisão do bloco B, folha da proposta): uma parte já aceite noutro aparelho sai da
           cadeia; ficava, e «Recusar todas as partes» fechava com a 2.ª por rever. */
        const saiuNoutro = accept ? answer.reason === 'recusada' : answer.reason === 'aceite';
        // Fica na cadeia só o que falta; o que já se gravou fica registado para
        // a decisão seguinte não mentir sobre o estado do plano.
        const sai = saiuNoutro ? [...done, planId] : done;
        setPlanChain({ ...chain, parts: chain.parts.filter((p) => !sai.includes(p.planId)), applied: [...(chain.applied || []), ...(accept ? done : [])] });
        return { ok: false, done, answer, saiuNoutro };
      }
      if (answer.already) jaEstavam += 1;
      done.push(planId);
    }
    return { ok: true, done, jaEstavam: jaEstavam === done.length && done.length > 0 };
  };

  /* A continuação desta parte: a pendente (se for desta proposta) ou, se se
     perdeu (o pedido falhou, ou recarregou-se a página), a que a mensagem do
     modelo prometeu para a semana a seguir. Sem nenhuma, a parte trata-se como
     a última: «Aceitar plano» e aplica-se a cadeia que existe. */
  const continuationFor = (plan) => {
    if (!plan) return null;
    /* Um aceite desta parte começou e não acabou (accepted_at, ainda proposta): só aceitar outra vez o acaba.
       «Aceitar plano», e aplica-se a cadeia que existe; «Aceitar e ver próximos 7 dias» só armava a seguinte. */
    if (plan.status === 'proposto' && plan.accepted_at) return null;
    if (pendingContinuation && pendingContinuation.planId === plan.id) return pendingContinuation;
    const promised = findPromisedContinuation((coachMessages || []).filter((m) => m.role !== 'user'), plan);
    return promised ? { ...promised, planId: plan.id, armed: false } : null;
  };

  /* A parte seguinte da cadeia, quando já existe e está por responder (revisão de bc039036, 2): aceitar esta não a
     aplica, abre a seguinte, como com uma continuação. Uma parte com o aceite a meio acaba-se com «Aceitar plano». */
  const nextPartPlan = (plan, chain = planChainRef.current) => {
    if (!plan || (plan.status === 'proposto' && plan.accepted_at)) return null;
    const mine = chain?.parts.find((p) => p.planId === plan.id);
    const next = mine && chain.parts.find((p) => p.part === mine.part + 1);
    const nextPlan = next && (coachPlans || []).find((p) => p.id === next.planId);
    return nextPlan && nextPlan.status === 'proposto' ? nextPlan : null;
  };

  /* A base tem outras partes do que a folha mostrou (revisão de 917c1758; bloqueava): a parte 2 chegou depois da procura,
     noutro aparelho ou a meio do turno da Carol. Nada se gravou nem foi à Carol. Diz-se o aviso de sempre, deita-se fora
     o que se sabia e procura-se logo outra vez, para a folha passar a mostrar as partes certas. */
  /* Deita fora o que se sabia e começa outra procura, sem ninguém esperar por ela (revisão de 0500edbb, 13): a procura
     relê os planos e as mensagens, juntos, com os prazos dela (b78501d9, 11: com os planos velhos, cada toque voltava
     a dar 'partes'). */
  const partesMudaram = (planId) => {
    showToast(PLAN_ERRO_TEXT, 'error');
    const ids = new Set([planId, ...(planChainRef.current?.parts || []).map((p) => p.planId)]);
    const feitas = { ...procuraFeitaRef.current };
    ids.forEach((id) => { delete feitas[id]; });
    procuraFeitaRef.current = feitas;
    chainLookupRef.current?.cancel?.(); chainLookupRef.current = null;
    if (planChainRef.current?.parts.some((p) => p.planId === planId)) setPlanChain(null);
    const plan = sheetPlanRef.current?.id === planId ? sheetPlanRef.current : (useAppStore.getState().coachPlans || []).find((p) => p.id === planId);
    if (plan && profile?.id) iniciarProcura(plan);
  };
  const handleRespond = async (planId, accept) => {
    // Plano longo em partes — tudo-ou-nada: aceitar uma parte que não é a última
    // NÃO aplica nada, arma o pedido da seguinte; na última, aplica-se a cadeia
    // inteira por ordem; recusar qualquer uma recusa todas.
    const chain = planChainRef.current;
    const mine = chain?.parts.find((p) => p.planId === planId);
    if (mine) {
      const findPlan = (id) => (activeProposalSheetPlan?.id === id ? activeProposalSheetPlan : (coachPlans || []).find((p) => p.id === id));
      /* A seguinte já existente vem antes da continuação (revisão de e0525e9c, 4): aberta na 1.ª parte depois de
         recarregar, a continuação da mensagem pedia outra vez a parte 2, que já estava por rever. */
      const seguinte = accept && mine.part < chain.of ? nextPartPlan(findPlan(planId), chain) : null;
      if (seguinte) { setActiveProposalSheetPlan(seguinte); return; }
      const cont = accept && mine.part < chain.of ? continuationFor(findPlan(planId)) : null;
      if (cont) {
        // Arma (ou volta a armar, regenerada da mensagem) o pedido da seguinte.
        setPendingContinuation({ ...cont, planId, armed: true });
        setActiveProposalSheetPlan(null);
        return;
      }
      // Sem continuação possível, a parte é a última: aplica a cadeia que existe.
      const before = chain.applied || [];
      const firstPlan = findPlan([...chain.parts].sort((a, b) => a.part - b.part)[0].planId);
      const r = await applyChain(accept);
      if (r.shared) return;
      if (!r.ok && r.answer?.reason === 'partes') { partesMudaram(planId); return; }
      if (!r.ok) {
        const gravadas = (accept ? [...before, ...r.done] : before).length;
        const reason = r.answer?.reason;
        // Já respondida noutro sítio: diz-se o que ficou, e a folha fecha-se (o efeito mais abaixo).
        if (reason === 'aceite' || reason === 'recusada') {
          showToast(reason === 'aceite' ? PLAN_JA_ACEITE_TEXT : PLAN_INATIVA_TEXT);
          // A parte respondida noutro saiu da cadeia: com as outras ainda por responder, a folha fica para elas.
          const resta = r.saiuNoutro && (planChainRef.current?.parts || []).some((p) => p.planId === planId);
          if (!resta) setActiveProposalSheetPlan(null);
          return;
        }
        // «Guardei N partes…» só quando é verdade; uma parte a meio diz que só aceitar outra vez a acaba.
        showToast(gravadas > 0
          ? `Guardei ${gravadas} ${gravadas === 1 ? 'parte' : 'partes'} do plano, mas falhou a seguinte. A proposta continua aqui. Tenta outra vez.`
          : reason === 'a_meio' ? PLAN_A_MEIO_TEXT : PLAN_ERRO_TEXT, 'error');
        return;
      }
      setPlanChain(null);
      setPendingContinuation(null);
      /* Todas as partes já estavam assim noutro aparelho (revisão do bloco B, folha da proposta, 5): diz-se, sem
         mensagem nova à Carol (a resposta foi dada lá). */
      if (r.jaEstavam) {
        showToast(accept ? PLAN_JA_ACEITE_TEXT : PLAN_INATIVA_TEXT);
        setActiveProposalSheetPlan(null);
        return;
      }
      if (accept) {
        // As partes fundem-se num só bloco e a proposta apagada já não existe:
        // o início do plano procura-se no bloco aceite que cobre a 1.ª parte.
        const st = useAppStore.getState();
        const alvo = (st.coachPlans || []).find((p) => p.status === 'aceite' && firstPlan
          && p.period_start <= firstPlan.period_start && p.period_end >= firstPlan.period_end
          && (p.race_id ?? null) === (firstPlan.race_id ?? null))
          || (st.coachPlans || []).find((p) => p.id === planId);
        const moment = planStartMoment(alvo, st.coachPlanItems, todayISO());
        if (moment) setPlanStart(moment);
        else showToast('Plano aceite');
        setPendingTargetsReview({ reason: 'plan_accepted', plan_id: alvo?.id || planId });
      } else if (before.length > 0) {
        // Recusar depois de partes já gravadas: não se diz «Plano recusado».
        showToast(`Recusei o que faltava, mas ${before.length === 1 ? 'a parte que já tinha guardado fica' : `as ${before.length} partes que já tinha guardado ficam`} no teu plano.`);
      } else {
        showToast('Plano recusado');
      }
      setActiveProposalSheetPlan(null);
      // Depois de partes já gravadas, recusar o resto não é «Recusei o plano.» (a
      // frase que a Carol lê como o plano todo recusado): não se envia.
      if (accept || before.length === 0) handleSend(accept ? 'Aceitei o plano.' : 'Recusei o plano.');
      return;
    }
    const answer = await sameAccount(answerPlan(planId, accept, [planId]));
    if (!answer.ok && answer.reason === 'partes') { partesMudaram(planId); return; }
    /* A resposta de um pedido que já corria (a folha reaberta, ou outro separador): é esse que diz à Carol e
       mostra o aviso. Aqui não se diz nada; a folha fecha-se quando a proposta deixar de estar por responder. */
    if (answer.shared) return;
    /* Falhou (19.ª crítica, P1): a folha fechava sem uma palavra e o atleta julgava que tinha decidido.
       O mesmo aviso dos objetivos, e a proposta fica aberta. A meio, também fica: só aceitar outra vez acaba. */
    if (answer.reason === 'falhou' || answer.reason === 'a_meio') {
      showToast(answer.reason === 'a_meio' ? PLAN_A_MEIO_TEXT : PLAN_ERRO_TEXT, 'error');
      return;
    }
    // Já estava aceite (noutro aparelho, ou um pedido anterior): diz-se, sem «Aceitei o plano.» à Carol.
    if ((answer.already && answer.reason !== 'recusada') || (!accept && answer.reason === 'aceite')) {
      showToast(PLAN_JA_ACEITE_TEXT);
      setActiveProposalSheetPlan(null);
      return;
    }
    // Recusar uma que já estava recusada: também não se diz nada à Carol.
    if (answer.already && answer.reason === 'recusada') {
      showToast(PLAN_INATIVA_TEXT);
      setActiveProposalSheetPlan(null);
      return;
    }
    // Aceitar uma proposta que já foi recusada.
    if (!answer.ok) {
      showToast(PLAN_INATIVA_TEXT);
      setActiveProposalSheetPlan(null);
      return;
    }
    const ok = true;
    if (ok && !accept) setPendingContinuation(null);
    if (ok && accept) {
      const st = useAppStore.getState();
      const plan = (st.coachPlans || []).find((p) => p.id === planId);
      const moment = planStartMoment(plan, st.coachPlanItems, todayISO());
      if (moment) setPlanStart(moment);
      else showToast('Plano aceite');
      setPendingTargetsReview({ reason: 'plan_accepted', plan_id: planId });
    } else if (ok) {
      showToast('Plano recusado');
    }
    setActiveProposalSheetPlan(null);
    // Mesmo problema que os objetivos (ver handleRespondGoal): decidir na
    // persiana só grava o estado, não é uma troca de mensagens — sem isto a
    // Carol nunca sabia se o atleta tinha aceitado ou recusado, e a
    // conversa ficava suspensa sem reação nenhuma da parte dela.
    if (ok) {
      handleSend(accept ? 'Aceitei o plano.' : 'Recusei o plano.');
    }
  };

  /* O pedido da resposta em curso (revisão do bloco B, D): vivia na folha, e fechá-la a meio e reabri-la perdia
     a trava; o 2.º «Aceitar plano» repetia o pedido, e «Aceitei o plano.» ia duas vezes à Carol. Aqui
     sobrevive à folha: reaberta, mostra «A guardar…» até acabar. `{ kind: 'plan' | 'goal', accept }`. */
  const [respondBusy, setRespondBusy] = useState(null);
  /* A procura da cadeia na base (revisão do bloco B, folha da proposta): responder antes de a cadeia chegar aplicava
     uma parte sozinha. Os botões não ficam travados por ela (revisão de c7be6244: sem rede nunca se soltavam): um toque
     durante a procura mostra «A guardar…» e espera por ela, com prazo (CHAIN_LOOKUP_MS). `{ planId, promise }`. */
  const chainLookupRef = useRef(null);
  // O plano de um toque à espera da procura (revisão de bc039036, 3): fechar a folha não a acaba.
  const toqueEsperaRef = useRef(null);
  // Como acabou a última procura de cada proposta: 'uma', 'partes' ou 'falhou' (falhou não conta como sabido).
  const procuraFeitaRef = useRef({});
  // A folha começou a fechar (PremiumModal, onClosing): conta como fechada desde aí.
  const fechandoRef = useRef(false);
  /* O que a folha diz das partes desta proposta: 'uma' sem cadeia, ou «partes/de». O botão tocado leva-o, e a resposta
     só segue se ainda for o mesmo. Uma continuação só prometida conta como cadeia (de > 1). */
  const vistaDaCadeia = (planId) => {
    const c = planChainRef.current;
    return c && (c.parts || []).some((p) => p.planId === planId) ? `${c.parts.length}/${c.of}` : 'uma';
  };
  // O que a folha mostra agora (do estado desenhado, não do ref): o botão tocado diz isto.
  const vistaNoEcra = activeProposalSheetPlan && (planChain?.parts || []).some((p) => p.planId === activeProposalSheetPlan.id)
    ? `${planChain.parts.length}/${planChain.of}` : 'uma';
  const respondBusyRef = useRef(null);
  /* A folha do plano lê do store se a resposta dela (ou, num plano em partes, a de qualquer parte) está a
     correr: «A guardar…» e os botões travados, mesmo depois de mudar de separador. */
  const sheetPlanIds = (() => {
    const id = activeProposalSheetPlan?.id;
    if (!id) return [];
    const parts = planChain?.parts || [];
    return parts.some((p) => p.planId === id) ? parts.map((p) => p.planId) : [id];
  })();
  /* Enquanto não se sabe se a proposta é parte de uma cadeia (revisão do bloco B, folha da proposta, 3: recarregou-se,
     e a cadeia ainda se está a montar), qualquer resposta em curso trava a folha: podia ser a de outra parte. */
  const chainKnown = !!activeProposalSheetPlan && (planChain?.parts || []).some((p) => p.planId === activeProposalSheetPlan.id);
  const answeringNow = sheetPlanIds.map((id) => planAnswering[id]).find((v) => v !== undefined)
    ?? (activeProposalSheetPlan && !chainKnown ? Object.values(planAnswering).find((v) => v !== undefined) : undefined);
  const sheetBusy = respondBusy || (answeringNow !== undefined ? { kind: 'plan', accept: answeringNow } : null);
  /* A proposta da folha deixou de estar por responder (aqui, noutro separador ou noutro aparelho): a folha
     fecha-se. Uma proposta aceite funde-se num plano e deixa de existir; conta só depois de a termos visto. */
  const sheetPlanSeenRef = useRef(null);
  useEffect(() => {
    const plan = activeProposalSheetPlan;
    if (!plan) return;
    const now = (coachPlans || []).find((p) => p.id === plan.id);
    if (now) sheetPlanSeenRef.current = plan.id;
    if ((now && now.status !== 'proposto') || (!now && sheetPlanSeenRef.current === plan.id)) setActiveProposalSheetPlan(null);
  }, [coachPlans, activeProposalSheetPlan]);
  /* A conta mudou com um toque à espera (revisão de e0525e9c, 5): o sameAccount nunca acaba, e o finally do respondOnce
     não corria; a conta nova via «A guardar…» para sempre. */
  const contaId = useAppStore((st) => accountIdOf(st));
  const contaRef = useRef(contaId);
  useEffect(() => {
    if (contaRef.current === contaId) return;
    contaRef.current = contaId;
    respondBusyRef.current = null; toqueEsperaRef.current = null;
    setRespondBusy(null);
    // A procura da outra conta não serve: o toque seguinte começa outra.
    chainLookupRef.current?.cancel?.(); chainLookupRef.current = null; procuraFeitaRef.current = {};
  }, [contaId]);
  const respondOnce = async (kind, accept, fn) => {
    if (respondBusyRef.current) return;
    respondBusyRef.current = { kind, accept };
    setRespondBusy(respondBusyRef.current);
    try { await fn(); } finally {
      respondBusyRef.current = null;
      if (mountedRef.current) setRespondBusy(null);
    }
  };

  /* Uma só regra para responder (revisão de 3c267d8b; bloqueava), igual com a folha aberta, a fechar, fechada ou fora da
     Carol: um toque só responde se a app souber ao certo que partes há E o botão tocado dizia isso. Em todos os outros
     casos não escreve nada, não manda nada à Carol, e a proposta fica por rever.
     · A procura acabou em «uma só parte» e o botão era de uma parte: responde.
     · Acabou com mais partes, ou com uma continuação prometida que ainda não está na base: não responde. Com a folha
       aberta, ela mostra as partes, sem aviso; a fechar ou fechada, sai o aviso.
     · Erro, sem rede ou fim do prazo: não responde, sai o aviso, e a folha aberta fica aberta. Ao fim do prazo do toque
       a procura continua (revisão de 4a62157b, 1): um toque com ela em curso espera por essa, e quando ela chega o
       resultado fica; o toque seguinte responde se o botão disser o que ela confirmou. Só uma procura que falhou (erro,
       sem rede, o limite) obriga a começar outra; nunca fica presa num erro antigo.
     `vista` é o que o botão dizia: 'uma' ou «partes/de» da cadeia (vistaDaCadeia). */
  const respondAfterLookup = async (planId, accept, vista) => {
    const conhecida = () => (planChainRef.current?.parts || []).some((p) => p.planId === planId);
    const sabeQueEUma = () => procuraFeitaRef.current[planId] === 'uma';
    let busca = chainLookupRef.current?.planId === planId ? chainLookupRef.current : null;
    if (!busca && !conhecida() && !sabeQueEUma()) {
      const plan = sheetPlanRef.current?.id === planId ? sheetPlanRef.current : (coachPlans || []).find((p) => p.id === planId);
      if (plan) busca = iniciarProcura(plan);
    }
    let achou = null;
    if (busca) {
      toqueEsperaRef.current = planId;
      // O prazo é do toque: solta o botão e diz o aviso, mas a procura continua.
      let prazo;
      const fimDoPrazo = new Promise((res) => { prazo = setTimeout(() => res('prazo'), CHAIN_LOOKUP_MS); });
      // Não passa para outra conta (revisão de bc039036, 4): com a conta trocada, nunca acaba.
      try { achou = await sameAccount(Promise.race([busca.promise, fimDoPrazo])); } finally {
        clearTimeout(prazo);
        if (toqueEsperaRef.current === planId) toqueEsperaRef.current = null;
      }
    } else if (!conhecida() && !sabeQueEUma()) achou = 'falhou';
    // A folha conta como fechada desde o início do fecho, não no fim da animação.
    const aberta = mountedRef.current && sheetPlanRef.current?.id === planId && !fechandoRef.current;
    if (achou === 'falhou' || achou === 'prazo') { showToast(PLAN_ERRO_TEXT, 'error'); return; }
    if (vistaDaCadeia(planId) !== vista) { if (!aberta) showToast(PLAN_ERRO_TEXT, 'error'); return; }
    await handleRespond(planId, accept);
  };

  const handleRespondGoal = async (proposalId, accept) => {
    const ok = await sameAccount(respondToGoalProposal(proposalId, accept));
    // Falhou: diz-se, e a folha fica aberta com a proposta (A5-1 ajustado: fechava, e o aviso dizia «continua aqui»).
    if (!ok) {
      showToast('Não consegui guardar a tua decisão. A proposta continua aqui. Tenta outra vez.', 'error');
      return;
    }
    showToast(accept ? 'Objetivos aceites e atualizados' : 'Proposta de objetivos recusada');
    setActiveGoalProposal(null);
    // Aceitar na persiana só grava no perfil — não é uma troca de mensagens,
    // por isso a Carol nunca fica a saber que pode agora avançar com o que
    // tinha ficado pendente (ex.: sugestões de refeições, ver regra
    // SEQUÊNCIA DE DEPENDÊNCIA no prompt do coach-chat). Dispara uma
    // mensagem automática, tal como já se faz para coachIntent==='adapt_plan'.
    // Mantida deliberadamente curta e natural — o texto que instruía a Carol
    // a não repropor objetivos e a "avançar com o que tinha dito que faria"
    // aparecia no chat como uma bolha do atleta, o que lia mal (ninguém
    // escreve assim). Essa instrução está no servidor, no ESQUEMA DE DECISÃO
    // do prompt do coach-chat, que classifica exatamente estas quatro frases
    // (casos A a D) e fixa que ferramentas podem ser chamadas em cada caso.
    // As frases têm de bater certo com as do esquema — não as reformules sem
    // atualizar o prompt.
    if (ok) {
      handleSend(accept ? 'Aceitei os novos objetivos.' : 'Recusei os novos objetivos.');
    }
  };

  // Fecho total da persiana (X, backdrop, arrastar) — abandona as duas
  // propostas por decidir agora; continuam pendentes na base de dados e
  // reaparecem no botão flutuante.
  /* Ao fechar a folha, o foco vai a «Propostas por rever», que se vê (20.ª crítica, P2): voltava à caixa de
     texto, o teclado abria, e o botão ficava escondido por ele (hide-when-keyboard). Num efeito: corre na
     mesma ronda e depois da limpeza da folha que desmonta, que devolve o foco a quem a abriu. Sem propostas
     por rever, o botão já não existe e fica o de sempre. */
  const proposalsNudgeRef = useRef(null);
  const [focusNudge, setFocusNudge] = useState(false);
  useEffect(() => {
    if (!focusNudge) return;
    setFocusNudge(false);
    /* Com a caixa de texto focada, o modo teclado esconde o botão (display: none) e ele não recebe o foco:
       sai-se da caixa primeiro, e foca-se depois de o modo teclado fechar (utils/softKeyboard.js, também
       num setTimeout(0), registado antes deste). */
    const at = document.activeElement;
    if (at && at !== proposalsNudgeRef.current && at.matches?.('input, textarea, [contenteditable="true"]')) at.blur();
    setTimeout(() => {
      const el = proposalsNudgeRef.current;
      if (!el?.isConnected || el.disabled) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView?.({ block: 'nearest' });
    }, 0);
  }, [focusNudge]);
  const handleCloseProposalsSheet = () => {
    setActiveProposalSheetPlan(null);
    setActiveGoalProposal(null);
    setFocusNudge(true);
  };

  const [inputStr, setInputStr] = useState('');
  // Fotos por enviar (embalagens, comida — decisões 16/17): só em memória, vão neste pedido e mais nada.
  const [photos, setPhotos] = useState([]);
  const [photoNote, setPhotoNote] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  /* Sair do chat com fotos por enviar perdia-as sem aviso (21.ª crítica, n.º 46): a navegação pergunta, como no Perfil. */
  const [photosLeaveTarget, setPhotosLeaveTarget] = useState(null);
  const hasPhotos = photos.length > 0;
  useEffect(() => {
    const { setNavGuard } = useAppStore.getState();
    if (!hasPhotos) return undefined;
    /* Uma notificação da Carol tocada já dentro do chat (setActiveTab('coach')) não é uma saída: não pergunta
       (revisão de 9ee627df). */
    setNavGuard((intendedTab) => {
      if (intendedTab === 'coach') return true;
      setPhotosLeaveTarget(intendedTab);
      return false;
    });
    /* Fechar ou recarregar o separador também as perdia sem perguntar: o aviso do browser, como no Perfil. */
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => { setNavGuard(null); window.removeEventListener('beforeunload', onBeforeUnload); };
  }, [hasPhotos]);
  /* Quantas mensagens antes das últimas 24 h se mostram (19.ª crítica, P1): o chat abria em branco a quem
     não falava com a Carol há mais de um dia, e cada «Carregar» juntava 24 h, muitas vezes vazias. Agora
     mostra-se sempre pelo menos as últimas MSGS_PAGE, e cada toque junta mais MSGS_PAGE. */
  const [countToShow, setCountToShow] = useState(MSGS_PAGE);
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  // Bug relatado 2026-08-30 (mesma causa dos formulários de registo — ver
  // formDraftPersistence.js): o Android descarta a página em segundo plano
  // sob pressão de memória e recarrega-a do zero ao voltar, apagando este
  // texto por escrever tal como qualquer outro estado em memória. Restaura
  // uma única vez ao montar — este ecrã desmonta/remonta ao trocar de
  // separador, por isso não precisa do guard restoredForKeyRef usado nos
  // formulários (que ficam montados durante várias sessões de edição).
  // Por conta (auditoria B2): o texto por enviar do atleta anterior não aparece ao seguinte.
  const chatDraftKey = scopedDraftKey(COACH_CHAT_DRAFT_KEY, useDraftUserId());
  useEffect(() => {
    const persisted = restorePersistedFormDraft(chatDraftKey);
    if (persisted?.inputStr) setInputStr(persisted.inputStr);
  }, [chatDraftKey]);

  // Grava o rascunho (com debounce) enquanto houver texto por enviar —
  // handleSend limpa-o assim que a mensagem é enviada (ver abaixo).
  usePersistedFormDraft(chatDraftKey, { inputStr }, { isDirty: true });

  const cutoffTime = Date.now() - (24 * 60 * 60 * 1000);
  const allMessages = coachMessages || [];
  // A primeira das últimas 24 h (uma sem hora conta como recente, como antes).
  const firstRecent = allMessages.findIndex((msg) => {
    let msgTime;
    if (msg.created_at) {
      msgTime = new Date(msg.created_at).getTime();
    } else if (msg.id && !isNaN(msg.id)) {
      msgTime = parseInt(msg.id, 10);
    }
    return !msgTime || isNaN(msgTime) || msgTime >= cutoffTime;
  });
  const firstShown = Math.max(0, Math.min(firstRecent === -1 ? allMessages.length : firstRecent, allMessages.length - countToShow));
  const visibleMessages = allMessages.slice(firstShown);
  const hasMoreMessages = firstShown > 0;


  const isFirstRender = useRef(true);

  // ── Ritmo humano (CAROL.md §5) ──────────────────────────────────────────
  // reveal[id] = nº de bolhas já visíveis de uma mensagem nova da Carol; sem
  // entrada = mensagem inteira (histórico, avisos, e o que já cá estava ao
  // montar — trocar de separador não a faz "escrever" outra vez). Uma
  // mensagem é UM registo em coach_messages; a divisão em bolhas é só de
  // apresentação (splitIntoBubbles). revealMessage mostra "a escrever…" e vai
  // soltando as bolhas, uma mensagem de cada vez (revealQueue).
  const [reveal, setReveal] = useState({});
  const revealRef = useRef({});
  const [typingActive, setTypingActive] = useState(false);
  const revealQueue = useRef(Promise.resolve());
  const mountedRef = useRef(true);
  const seenIds = useRef(null);
  if (seenIds.current === null) seenIds.current = new Set((coachMessages || []).map((m) => m.id));
  // Volta a true no efeito (18.ª crítica, P1): no StrictMode o efeito corre duas vezes e ficava false, preso em «a escrever…».
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  const setVisibleChunks = (id, n) => {
    revealRef.current = { ...revealRef.current, [id]: n };
    setReveal(revealRef.current);
  };
  /* O que o leitor de ecrã ouve (10.ª crítica): só a mensagem que acabou de chegar, inteira e uma vez.
     Uma região viva na própria conversa lia o histórico ao carregar, e cada bolha aos pedaços. */
  const [announced, setAnnounced] = useState(null);
  const announce = (msg) => setAnnounced({ id: msg.id, text: `Carol: ${String(msg.content || '').replace(/[*_#`]+/g, '').replace(/\s+/g, ' ').trim()}` });
  useEffect(() => {
    if (!announced) return undefined;
    // Depois de lida sai, para não se encontrar a mesma frase duas vezes ao percorrer o ecrã.
    const t = setTimeout(() => setAnnounced(null), 10000);
    return () => clearTimeout(t);
  }, [announced]);
  const revealMessage = async (msg) => {
    const chunks = splitIntoBubbles(msg.content);
    if (prefersReducedMotion() || chunks.length === 0) {
      setVisibleChunks(msg.id, chunks.length);
      announce(msg);
      return;
    }
    setVisibleChunks(msg.id, 0);
    setTypingActive(true);
    for (let i = 0; i < chunks.length; i++) {
      await sameAccount(new Promise((resolve) => setTimeout(resolve, i === 0 ? typingDelayFor(chunks[i]) : BUBBLE_GAP_MS)));
      if (!mountedRef.current) return;
      setVisibleChunks(msg.id, i + 1);
    }
    setTypingActive(false);
    announce(msg);
  };
  useEffect(() => {
    for (const m of coachMessages || []) {
      if (m.role === 'user' || seenIds.current.has(m.id)) continue;
      // Os avisos de espera e os erros entram inteiros, sem «a escrever…», mas também se anunciam.
      if (!m.live) {
        if (m.transient || m.notice) { seenIds.current.add(m.id); announce(m); }
        continue;
      }
      seenIds.current.add(m.id);
      revealQueue.current = revealQueue.current.then(() => revealMessage(m));
    }
  }, [coachMessages]);

  // Auto-scroll to bottom when messages or loading state changes
  useEffect(() => {
    if (isFirstRender.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'auto' });
      isFirstRender.current = false;
    } else {
      bottomRef.current?.scrollIntoView({ behavior: scrollBehavior() });
    }
  }, [coachMessages, coachLoading, coachSuggestions, reveal, typingActive]);

  // Adjust textarea height on input change
  const handleInputChange = (e) => {
    setInputStr(e.target.value);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
      // Bug #56 (2026-10-05): ao crescer, a caixa e o botão de enviar
      // ficavam por baixo do teclado. Com interactive-widget=resizes-content
      // (index.html) a página encolhe acima do teclado; isto traz a caixa
      // inteira de volta à vista a cada linha nova.
      textareaRef.current.scrollIntoView?.({ block: 'nearest' });
    }
  };

  // Sonda coach_messages à procura da resposta do modelo criada DEPOIS do
  // início deste pedido — usado quando o cliente não conseguiu resposta
  // síncrona mas o pedido pode ainda estar em processamento no servidor.
  //
  // Pára cedo quando o servidor já acabou sem resposta: ele liberta o lock
  // (profiles.coach_chat_busy_since) no fim de qualquer pedido, DEPOIS de
  // gravar a resposta. Por isso lê-se o lock primeiro e as mensagens depois:
  // lock livre e nenhuma resposta quer dizer que não vem nenhuma. Antes
  // esperava-se sempre os 3 minutos — a 2026-09-24 o servidor desistiu aos
  // 80 s e a atleta só soube quase 2 minutos depois. Um lock que não se lê
  // (erro) ou que ficou preso (a função morta a meio) mantém a sondagem, e
  // só se desiste com DUAS leituras seguidas de lock livre sem resposta: o
  // pedido que chegou tarde ao servidor ainda não o tinha reservado na
  // primeira. (Um pedido que falhou a reservar o lock corre sem ele do
  // princípio ao fim — esse caso raro continua sem cobertura.)
  //
  // Sem rede, desiste ao fim de OFFLINE_POLLS_MAX voltas seguidas (~12 s):
  // esperar os 3 minutos com o campo travado era pior do que avisar e deixar
  // o "Reenviar" (revisões pré-deploy de 3a00a815 e 82852b22). "Sem rede" é
  // navigator.onLine falso, OU as duas leituras falharem na mesma volta — o
  // telemóvel pode dizer que tem rede sem ter internet (Wi-Fi sem saída,
  // portal cativo, dados sem sinal útil). Só o lock a falhar não conta: a
  // sondagem continua (ver acima). A resposta, se o servidor a gravou,
  // aparece ao recarregar.
  //
  // Nunca lança: uma leitura que rebente conta como leitura falhada — quem
  // chama (handleAsyncFallback) tem de chegar sempre ao fim e destravar o
  // campo.
  /* A espera é de propósito, também com o POST falhado por rede (incidente de 2026-10-11): o pedido
     pode ter chegado. Sem rede, cada leitura desiste ao fim de POLL_READ_TIMEOUT_MS, e as duas vão juntas. */
  const waitForAsyncReply = async (afterIso) => {
    const deadline = Date.now() + POLL_MAX_MS;
    let freeReads = 0;
    let offlineReads = 0;
    const safeRead = async (read) => {
      let timer;
      try {
        return await Promise.race([
          read(),
          new Promise((resolve) => { timer = setTimeout(() => resolve({ data: null, error: new Error('timeout') }), POLL_READ_TIMEOUT_MS); }),
        ]);
      } catch (err) {
        return { data: null, error: err };
      } finally {
        clearTimeout(timer);
      }
    };
    while (Date.now() < deadline) {
      await sameAccount(new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS)));
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        offlineReads += 1;
        if (offlineReads >= OFFLINE_POLLS_MAX) return null;
        continue;
      }
      // As duas leituras ao mesmo tempo: sem rede, cada uma espera o seu prazo, e em série eram dois.
      const [{ data: lock, error: lockError }, { data: rows, error: rowsError }] = await sameAccount(Promise.all([safeRead(() => supabase
        .from('profiles')
        .select('coach_chat_busy_since')
        .eq('id', profile?.id)
        .single()),
      // '*' e não a lista das colunas: a `mood` pode ainda não existir na
      // base (migration por aplicar), e pedi-la pelo nome partia a sondagem.
      safeRead(() => supabase
        .from('coach_messages')
        .select('*')
        .eq('user_id', profile?.id)
        .eq('role', 'model')
        .gt('created_at', afterIso)
        .order('created_at', { ascending: true })
        .limit(1))]));
      if (rows && rows.length > 0) return rows[0];
      if (lockError && rowsError) {
        offlineReads += 1;
        if (offlineReads >= OFFLINE_POLLS_MAX) return null;
        continue;
      }
      offlineReads = 0;
      freeReads = lock && lock.coach_chat_busy_since === null ? freeReads + 1 : 0;
      if (freeReads >= 2) return null;
    }
    return null;
  };

  // Chamado quando invokeEdgeFunctionWithTimeout falha — ver comentário
  // grande sobre POLL_MAX_MS acima. Mostra um aviso de demora (sem
  // destravar o campo, para não convidar a reformular a mesma pergunta) e
  // só desiste de vez se a sondagem não encontrar nada no prazo.
  // `silent` (a mensagem proativa ao abrir o chat): ninguém pediu nada, por
  // isso nem aviso nem erro — só a resposta, se chegar. À segunda-feira, a
  // revisão semanal que dava timeout deixava as duas bolhas sozinhas no
  // chat, sem contexto nenhum (revisão de 2026-09-26). Também não mexe no
  // coachLoading, que não é dela (ver sendCoachInitiatedPayload), e uma
  // sondagem que falhe acaba calada.
  // `retry`: o que o botão "Reenviar" volta a mandar (ver handleSend) — fica
  // na bolha de falha do fim, ou na frase de falha que o servidor gravou.
  // `chained`: há mais trabalho depois desta espera (o reenvio a seguir a um
  // 409 `busy`) — sem bolha de falha no fim e sem destravar o campo.
  /* O que se faz depois de a resposta de um turno chegar por sondagem (ou tarde):
     recarrega planos e objetivos e abre a folha da proposta pendente, com a
     cadeia (o servidor grava o plan_continuation na linha da resposta; sem ele,
     numa continuação deriva-se da que se pediu). */
  const afterPolledReply = async (modelRow, sent) => {
    const freshPlans = await sameAccount(reloadCoachPlans());
    if (freshPlans && freshPlans.length > 0) {
      const fromRow = validContinuation(modelRow?.plan_continuation) ? modelRow.plan_continuation : null;
      const next = fromRow || (sent ? nextPlanContinuation(sent) : null);
      const plan = openProposalSheet(freshPlans, { continuation: next, continuationTurn: !!sent });
      if (plan) queuePlanContinuation({ plan_continuation: next }, { fromAthlete: !sent });
    }
    const freshGoals = await sameAccount(reloadCoachGoalProposals());
    if (freshGoals && freshGoals.length > 0) {
      const pendingGoals = freshGoals.filter(g => g.status === 'proposto');
      if (pendingGoals.length > 0) setActiveGoalProposal(pendingGoals[0]);
    }
    if (profile?.id) {
      const { data: freshProfile } = await sameAccount(supabase.from('profiles').select('*').eq('id', profile.id).single());
      if (freshProfile) setProfile(freshProfile);
    }
  };

  /* A sondagem desistiu e a resposta chegou depois: volta a ler a resposta (às 15,
     45 e 90 s) e, se já lá estiver e ainda não estiver no ecrã, trata-a como se
     tivesse chegado por sondagem. Idempotente: a primeira leitura que a encontra
     mostra-a, as seguintes já a vêem no store. */
  const lateReplyTimersRef = useRef([]);
  // Cada pedido novo (envio, «Reenviar», turno iniciado) muda a época: uma
  // leitura tardia de um pedido anterior já não vale — apanharia a resposta do
  // seguinte e correria o pós-sondagem com o `sent` antigo.
  const requestEpochRef = useRef(0);
  const cancelLateReplyChecks = () => {
    requestEpochRef.current += 1;
    lateReplyTimersRef.current.forEach(clearTimeout);
    lateReplyTimersRef.current = [];
  };
  useEffect(() => () => { lateReplyTimersRef.current.forEach(clearTimeout); }, []);
  const scheduleLateReplyCheck = (afterIso, sent, failureId = null) => {
    if (!profile?.id) return;
    lateReplyTimersRef.current.forEach(clearTimeout);
    const epoch = requestEpochRef.current;
    lateReplyTimersRef.current = [15000, 45000, 90000].map((ms) => setTimeout(async () => {
      // Outro pedido começou (ou está em curso): esta leitura já não é desta conversa.
      if (epoch !== requestEpochRef.current || useAppStore.getState().coachLoading) return;
      try {
        const { data: rows } = await sameAccount(supabase
          .from('coach_messages')
          .select('*')
          .eq('user_id', profile.id)
          .eq('role', 'model')
          .gt('created_at', afterIso)
          .order('created_at', { ascending: true })
          .limit(1));
        const row = rows?.[0];
        if (!row || epoch !== requestEpochRef.current) return;
        if ((useAppStore.getState().coachMessages || []).some((m) => m.id === row.id)) return;
        // A resposta chegou: sai a bolha de falha («Reenviar») que a sondagem deixou.
        if (failureId) removeCoachMessage(failureId);
        addCoachMessage({ id: row.id, role: 'assistant', content: row.content, mood: row.mood, live: true });
        await afterPolledReply(row, sent);
      } catch (err) {
        console.warn('[Coach] a leitura tardia da resposta falhou', err);
      }
    }, ms));
  };

  /* Uma proposta pendente de treino aberta SEM cadeia (a sondagem desistiu, a
     página recarregou, abriu-se pelo botão flutuante): vai-se buscar à base a
     linha do modelo com o plan_continuation que prometeu a semana a seguir a
     esta proposta, e monta-se a cadeia na hora («Parte 1 de N»). Independe de a
     linha estar no store. */
  useEffect(() => { if (activeProposalSheetPlan) fechandoRef.current = false; }, [activeProposalSheetPlan?.id]);
  useEffect(() => {
    const plan = activeProposalSheetPlan;
    if (!plan || !profile?.id) return undefined;
    if (planChainRef.current?.parts.some((p) => p.planId === plan.id)) return undefined;
    // Já sabida, ou com uma procura desta proposta em curso (a folha reaberta): não começa outra.
    if (procuraFeitaRef.current[plan.id] === 'uma' || chainLookupRef.current?.planId === plan.id) return undefined;
    /* Fechar a folha não acaba a procura (revisão de 4a62157b, 1): o resultado fica para quando a reabrir ou tocar. */
    iniciarProcura(plan);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProposalSheetPlan?.id, profile?.id]);
  /* A procura da cadeia de uma proposta. Corre ao abrir a folha e, depois de uma que falhou, outra vez no toque
     seguinte (revisão de 3c267d8b, 3). Lê sempre os planos e as mensagens, juntos (revisão de 0500edbb, 13): só dá
     resultado se as duas leituras correrem bem, e uma falha em qualquer delas é uma procura falhada. Assim a releitura
     dos planos tem os prazos da procura (3 s por toque, CHAIN_LOOKUP_MAX_MS de limite) e o toque seguinte volta a ler. A
     folha só fecha com a releitura se a proposta deixou mesmo de estar por responder (o efeito de sheetPlanSeenRef). */
  function iniciarProcura(plan) {
    let cancelled = false;
    /* Sem repetições (o postgrest-js tenta até 4 vezes). O prazo de 3 s é de cada toque (respondAfterLookup); a procura
       só desiste ao fim de CHAIN_LOOKUP_MAX_MS. */
    const ctrl = new AbortController();
    let resolver;
    const fim = new Promise((res) => { resolver = res; });
    let acabou = false;
    const acabar = (r) => { if (acabou) return; acabou = true; procuraFeitaRef.current = { ...procuraFeitaRef.current, [plan.id]: r }; resolver(r); };
    // Diz como acabou (revisão de e0525e9c, 2): 'uma' (sem cadeia), 'partes' ou 'falhou' (erro, limite ou cancelada).
    const prazo = setTimeout(() => { ctrl.abort(); acabar('falhou'); }, CHAIN_LOOKUP_MAX_MS);
    const busca = { planId: plan.id, promise: fim };
    chainLookupRef.current = busca;
    busca.cancel = () => { cancelled = true; clearTimeout(prazo); ctrl.abort(); acabar('falhou'); if (chainLookupRef.current === busca) chainLookupRef.current = null; };
    (async () => {
      try {
        let q = supabase
          .from('coach_messages')
          .select('id, role, plan_continuation')
          .eq('user_id', profile.id)
          .eq('role', 'model')
          .not('plan_continuation', 'is', null)
          .order('created_at', { ascending: false })
          .limit(30);
        if (typeof q.retry === 'function') q = q.retry(false);
        if (typeof q.abortSignal === 'function') q = q.abortSignal(ctrl.signal);
        const tempo = new Promise((res) => { ctrl.signal.addEventListener('abort', () => res([{ data: null, error: 'prazo' }, 'prazo'])); });
        // A releitura dos planos (null quando falha, como a do store) não se cancela: o prazo deixa-a para trás.
        const planos = Promise.resolve().then(() => reloadCoachPlans()).then((p) => (p ? null : 'planos'), (e) => e || 'planos');
        const [{ data, error: lookupError }, planosError] = await sameAccount(Promise.race([Promise.all([q, planos]), tempo]));
        if (lookupError || planosError) { console.warn('[Coach] a procura da continuação da proposta falhou', lookupError || planosError); acabar('falhou'); return; }
        if (cancelled) return;
        if (planChainRef.current) { acabar(planChainRef.current.parts.some((p) => p.planId === plan.id) ? 'partes' : 'uma'); return; }
        const st = useAppStore.getState();
        const messages = [...(data || []), ...(st.coachMessages || []).filter((m) => m.role !== 'user')];
        const rebuilt = rebuildPlanChain(st.coachPlans, messages, st.coachPlanItems);
        if (!rebuilt || !rebuilt.parts.some((p) => p.planId === plan.id)) { acabar('uma'); return; }
        setPlanChain({ of: rebuilt.of, parts: rebuilt.parts });
        if (rebuilt.continuation) setPendingContinuation((c) => c || rebuilt.continuation);
        acabar('partes');
      } catch (err) {
        console.warn('[Coach] a procura da continuação da proposta falhou', err);
        acabar('falhou');
      } finally {
        // Acaba sempre: também com erro ou no fim do prazo.
        clearTimeout(prazo);
        acabar('falhou');
        if (chainLookupRef.current === busca) chainLookupRef.current = null;
      }
    })();
    return busca;
  }
  useEffect(() => () => {
    const b = chainLookupRef.current;
    if (b && toqueEsperaRef.current !== b.planId) b.cancel?.();
  }, []);

  const handleAsyncFallback = async (requestStartedAt, { silent = false, failureText = COACH_ASYNC_FALLBACK_TEXT, retry = null, waitingText = null, chained = false } = {}) => {
    const waitingId = `waiting-${Date.now()}`;
    if (!silent) {
      addCoachMessage({
        id: waitingId,
        role: 'assistant',
        content: waitingText || pickWaitingMessage(getFirstName(profile?.display_name)),
        transient: true,
      });
    }

    // O aviso de espera sai sempre, mesmo se a sondagem lançar uma exceção.
    let modelRow;
    try {
      modelRow = silent
        ? await waitForAsyncReply(requestStartedAt).catch(() => null)
        : await waitForAsyncReply(requestStartedAt);
    } finally {
      if (!silent) removeCoachMessage(waitingId);
    }

    if (modelRow) {
      // A resposta do mapa da época chegou por sondagem: sem cup_map_shown, mas
      // foi o turno do mapa — marca-se (uma resposta de erro não conta).
      if (cupMapPendingRef.current && !modelRow.is_error) {
        markCupMapDone(cupMapPendingRef.current);
        cupMapPendingRef.current = null;
      }
      addCoachMessage({
        id: modelRow.id, role: 'assistant', content: modelRow.content, mood: modelRow.mood, live: true,
        ...(modelRow.is_error && retry ? retry : {}),
      });
      // As da conversa anterior, que a silenciosa deixou ficar.
      if (silent) setCoachSuggestions([]);
      // Chegados por sondagem, não temos os flags plan_proposed/goal_proposed/
      // goals_updated do payload síncrono (nem as sugestões rápidas, que só
      // vêm nesse payload e não ficam persistidas) — por isso verificamos
      // sempre se apareceu algo pendente, em vez de confiar num flag que
      // aqui não existe. A resposta já está no ecrã: se recarregar falhar,
      // o que faltar entra no próximo carregamento — não é uma falha da
      // conversa, e não pode impedir quem chama de destravar o campo.
      try {
        await afterPolledReply(modelRow, inflightContinuationRef.current);
      } catch (err) {
        console.warn('[Coach] recarregar depois da resposta falhou', err);
      }
    } else if (!silent && !chained) {
      // A sondagem desistiu (o lock pareceu livre, a rede caiu…), mas a resposta
      // pode ainda chegar: volta a ler mais tarde (caso pssmartins, 25/10).
      const failureId = (Date.now() + 1).toString();
      scheduleLateReplyCheck(requestStartedAt, inflightContinuationRef.current, failureId);
      addCoachMessage({
        id: failureId,
        role: 'assistant',
        content: failureText,
        transient: true,
        ...(retry || {}),
      });
    }
    if (!silent && !chained) setCoachLoading(false);
    return modelRow;
  };

  // Chamado quando o servidor respondeu já com erro (4xx/5xx). Ao contrário
  // de handleAsyncFallback, NÃO há nada em curso para esperar: informa já e
  // liberta o campo para o atleta poder tentar de novo de imediato.
  // A falha de REDE (FunctionsFetchError) já não vem para aqui: a ligação
  // pode cair a meio, com o pedido já no servidor. Incidente 2026-10-11: a
  // rede caiu 6 s depois do envio, a app disse "A rede falhou" e destravou o
  // campo, a atleta reenviou e levou o 409 `busy` — e a resposta, gravada
  // 61 s depois, só apareceu quando voltou à app, uma hora mais tarde.
  // `message` opcional: o texto QUE ELA disse quando o servidor respondeu
  // (mesmo com erro — 409 `busy`, 502, 503...), para mostrar tal e qual em
  // vez de o esconder atrás de um aviso genérico (ação P.12: antes só o 409
  // `busy` mostrava o texto do servidor; qualquer outra resposta HTTP, por
  // exemplo "Estou com muitos pedidos. Dá-me uns minutos.", ficava presa
  // atrás deste aviso). Sem `message` (um erro do gateway, que não traz
  // frase dela) fica o genérico: nem sempre há "uma mensagem" —
  // um pedido por iniciativa dela (balanço, plano) não é escrito pelo
  // atleta, por isso o texto não presume isso.
  // `messageId`: a frase já gravada no histórico pelo coach-chat — com o id
  // da BD não se repete ao recarregar; sem ele, só existe no ecrã.
  // `retry`: ver handleSend.
  const handleImmediateFailure = (message, messageId, retry) => {
    addCoachMessage({
      id: messageId || (Date.now() + 1).toString(),
      role: 'assistant',
      content: message || COACH_IMMEDIATE_FAILURE_TEXT,
      notice: true,
      ...(messageId ? {} : { transient: true }),
      ...(retry || {}),
    });
    setCoachLoading(false);
  };

  /* `extras`: campos que vão para o corpo do pedido a acompanhar esta
     mensagem — o `badgeContext` (ver badgeContextPayload) e o
     `noteDiscussion` (a nota da memória a mudar). Fica de
     fora da mensagem de propósito: o que o atleta escreve tem de ser o que
     ele diria, e o contexto é do servidor. */
  const handleSelectPhotos = async (e) => {
    /* Copiar ANTES de limpar o campo: o e.target.files é uma lista viva, e o value = '' esvazia-a.
       Sem o Array.from, a foto escolhida chegava vazia e nada acontecia (bug do Rui, 2026-11-28). */
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    // Enquanto comprime, anexar e enviar ficam parados: duas seleções seguidas apagavam-se uma à outra.
    setPhotoBusy(true);
    setPhotoNote('A preparar a foto…');
    let next = photos;
    let skipped = 0;
    try {
      ({ photos: next, skipped } = await addChatPhotos(photos, files, compressImage));
    } finally {
      setPhotoBusy(false);
    }
    setPhotos(next);
    setPhotoNote(skipped > 0
      ? `Só cabem ${MAX_CHAT_PHOTOS} fotos por mensagem, ou algum ficheiro não era uma imagem.`
      : `${next.length === 1 ? '1 foto pronta' : `${next.length} fotos prontas`} a enviar.`);
  };

  const handleSend = async (textToSend, extras) => {
    // Só o envio da caixa de texto leva as fotos; as frases automáticas (decisões de plano, etc.) não.
    const fromComposer = typeof textToSend !== 'string';
    const sendPhotos = fromComposer ? photos : [];
    const typed = (fromComposer ? inputStr : textToSend).trim();
    // Um "Reenviar" de só fotos volta com as imagens nos extras (retryExtras).
    const retriedImages = Array.isArray(extras?.images) && extras.images.length > 0;
    if ((!typed && !sendPhotos.length && !retriedImages) || coachLoading) return;
    haptic('tap');
    // Mudou de assunto (ou disse a escolha por escrito): os botões do perfil de carga saem (#123).
    setLoadChoice(null);
    // Só fotos: o servidor responde a "olha para estas fotos"; aqui a bolha mostra só a linha das fotos.
    const text = typed;
    if (sendPhotos.length) {
      extras = { ...(extras && typeof extras === 'object' ? extras : null), images: toPayloadImages(sendPhotos) };
      setPhotos([]);
      setPhotoNote('');
    }
    const nPhotos = Array.isArray(extras?.images) ? extras.images.length : 0;

    setInputStr('');
    clearPersistedFormDraft(chatDraftKey);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    // Add user message to state
    const localUserId = Date.now().toString();
    addCoachMessage({ id: localUserId, role: 'user', content: (text + photoMarker(nPhotos)).trim() });
    setCoachLoading(true);
    setCoachSuggestions([]);

    // A pergunta dele fica à vista, mas só sai quando a conversa silenciosa
    // dela acabar (silentRunRef) — e a hora do pedido conta a partir daí,
    // para a sondagem não tomar a mensagem dela pela resposta a ele.
    await sameAccount(afterSilentRun());
    await sendUserMessage(text, extras, localUserId);
  };

  /* O pedido de handleSend, com a bolha do atleta já no ecrã.
     `retry` vai em toda a bolha de falha que fecha este pedido: é o que o
     botão "Reenviar" (no fim da conversa) volta a mandar, para o atleta não
     ter de escrever tudo outra vez. Se a pergunta afinal já tinha resposta, o
     servidor devolve essa (`duplicate`) em vez de responder duas vezes.
     `afterBusy`: já é o reenvio automático a seguir a um 409 `busy`. */
  const sendUserMessage = async (text, extras, localUserId, { afterBusy = false } = {}) => {
    cancelLateReplyChecks();
    const requestStartedAt = new Date().toISOString();
    const retry = { retryText: text, ...(extras && typeof extras === 'object' ? { retryExtras: extras } : null) };

    try {
      // Injeta os insights biométricos ativos no payload para a Carol
      // ter contexto dos alertas que o atleta viu/ignorou/entendeu.
      const insightsContext = activeInsightsPayload();

      const payload = {
        message: text,
        userData: profile || {},
        activeInsights: insightsContext,
        ...(extras && typeof extras === 'object' ? extras : null),
      };

      const { data, error, isTimeout, isNetwork, isBusy, isQuota, serverText, serverMessageId, isDeletionPending } = await sameAccount(invokeEdgeFunctionWithTimeout('coach-chat', {
        body: JSON.stringify(payload)
      }));

      if (error) {
        if (isDeletionPending) {
          // O pedido para apagar a conta (409): a linha com a data e o cancelar, não um erro.
          markDeletionPending();
          setCoachLoading(false);
        } else if (isQuota) {
          // A quota do dia (429): a frase dela, como uma resposta normal — sem «Reenviar», que
          // repetir dava o mesmo 429.
          handleImmediateFailure(serverText, serverMessageId);
        } else if (isBusy && !afterBusy) {
          // Ela ainda está a responder à mensagem anterior, e esta não foi
          // gravada: espera essa resposta, mostra-a e manda esta a seguir —
          // em vez de devolver ao atleta o "manda outra vez".
          // Uma exceção nesta espera (a sondagem, ou recarregar planos e
          // objetivos depois da resposta anterior) não pode engolir a
          // mensagem dele: o reenvio sai na mesma (revisão pré-deploy de
          // 3a00a815 — antes caía no catch de baixo e acabava sem reenvio,
          // sem falha e sem "Reenviar").
          try {
            await handleAsyncFallback(requestStartedAt, {
              waitingText: busyWaitingMessage(getFirstName(profile?.display_name)),
              chained: true,
            });
          } catch (err) {
            console.warn('[Coach] a espera depois do 409 falhou; reenvia na mesma', err);
          }
          await sendUserMessage(text, extras, localUserId, { afterBusy: true });
        } else if (isTimeout || isNetwork) {
          // A rede pode ter caído com o pedido já no servidor (ver
          // handleImmediateFailure): espera-se pela resposta como num
          // timeout. Se ele afinal não chegou lá, o servidor não está ocupado
          // e a sondagem desiste em segundos; sem rede nenhuma, desiste ao
          // fim de ~12 s (waitForAsyncReply).
          await handleAsyncFallback(requestStartedAt, {
            failureText: isTimeout ? COACH_ASYNC_FALLBACK_TEXT : COACH_IMMEDIATE_FAILURE_TEXT,
            retry,
            ...(isNetwork && !isTimeout ? { waitingText: COACH_NETWORK_WAITING_TEXT } : {}),
          });
        } else {
          // O servidor respondeu com uma frase dela (ação P.12): mostra-a,
          // não só no caso 409 busy. Sem frase — um erro do gateway que só
          // traz o texto em inglês da supabase-js — cai no aviso genérico, que não é o da rede: um 500
          // dizia «A rede falhou» (18.ª crítica, P2).
          handleImmediateFailure(serverText || COACH_ASYNC_FALLBACK_TEXT, serverMessageId, retry);
        }
        return;
      }

      // A função devolve a resposta em model_message.content — `data.reply`
      // nunca existiu no payload, o que fazia cair sempre no texto de
      // fallback e esconder a resposta real do coach.
      // Pedido repetido (o servidor devolveu a resposta que já tinha dado):
      // a pergunta não voltou a ser gravada, por isso a bolha repetida sai.
      if (data?.duplicate) removeCoachMessage(localUserId);
      // O id da BD, quando vem: se esta resposta já estiver no ecrã (chegou
      // num recarregamento), o store não a mostra outra vez.
      addCoachMessage({
        id: data?.model_message?.id || (Date.now() + 1).toString(),
        role: 'assistant',
        content: data?.model_message?.content || COACH_EMPTY_REPLY_TEXT,
        mood: data?.model_message?.mood,
        live: true,
        ...(data?.model_message?.content ? null : retry),
      });
      if (Array.isArray(data?.suggestions)) {
        setCoachSuggestions(data.suggestions);
      }
      // O coach criou um plano nesta resposta — recarrega os itens para a
      // proposta aparecer no Início sem ser preciso refrescar a página.
      if (data?.plan_proposed) {
        const freshPlans = await sameAccount(reloadCoachPlans());
        if (freshPlans && freshPlans.length > 0) {
          openProposalSheet(freshPlans, { continuation: data?.plan_continuation });
        }
      }
      if (data?.goal_proposed) {
        const freshGoals = await sameAccount(reloadCoachGoalProposals());
        if (freshGoals && freshGoals.length > 0) {
          const pending = freshGoals.filter(g => g.status === 'proposto');
          if (pending.length > 0) setActiveGoalProposal(pending[0]);
        }
      }
      await refreshAfterTurn(data);
      queuePlanContinuation(data, { fromAthlete: true });
      // O atleta respondeu e a Carol já falou: larga a revisão retida (balanço «perto»).
      setPendingTargetsReview((r) => (r?.hold ? { ...r, hold: false } : r));
      setCoachLoading(false);
    } catch (err) {
      // Se a própria espera rebentar (recarregar planos/objetivos depois de
      // a resposta chegar), acaba aqui: com o campo destravado e o
      // "Reenviar", nunca com o coachLoading preso.
      try {
        await handleAsyncFallback(requestStartedAt, { retry });
      } catch (fallbackErr) {
        console.warn('[Coach] a espera pela resposta falhou', fallbackErr);
        handleImmediateFailure(undefined, undefined, retry);
      }
    }
  };

  // A continuação do plano longo: com o chat livre, manda a parte seguinte
  // (sem texto do atleta). Limpa-se ANTES de enviar: se falhar, não insiste —
  // a Carol já disse o que vem e o atleta pode pedir "e a semana seguinte?".
  useEffect(() => {
    if (!pendingContinuation?.armed || coachLoading) return;
    const { from, to, part, of, until } = pendingContinuation;
    const sent = { from, to, part, of, ...(until ? { until } : null) };
    setPendingContinuation(null);
    continuationRunsRef.current += 1;
    const mandar = () => {
      inflightContinuationRef.current = sent;
      return sendCoachInitiatedPayload({
        message: '',
        // `until` (o dia da prova) volta tal como veio no turno da parte.
        plan_continuation: sent,
        userData: profile || {},
        activeInsights: activeInsightsPayload(),
      }, { again: () => mandar() }).finally(() => { inflightContinuationRef.current = null; });
    };
    mandar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingContinuation, coachLoading]);

  // A revisão dos objetivos depois de um plano aceite (ver pendingTargetsReview).
  useEffect(() => {
    if (!pendingTargetsReview || pendingTargetsReview.hold || coachLoading) return;
    const { hold, ...review } = pendingTargetsReview;
    setPendingTargetsReview(null);
    sendCoachInitiatedPayload({
      message: '',
      targets_review: review,
      userData: profile || {},
      activeInsights: activeInsightsPayload(),
    }, { silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTargetsReview, coachLoading]);

  // O botão "Reenviar": só na última bolha, e só se for uma falha a uma
  // mensagem do atleta (`retryText`, ver sendUserMessage) — depois de outra
  // mensagem qualquer, já não é "a última" que falhou.
  const lastVisibleMsg = visibleMessages[visibleMessages.length - 1];
  const retryMsg = lastVisibleMsg?.retryText || lastVisibleMsg?.retryExtras?.images?.length ? lastVisibleMsg : null;
  const retryInitiatedMsg = !retryMsg && lastVisibleMsg?.retryInitiated ? lastVisibleMsg : null;
  const pedirOutraVez = () => {
    if (!retryInitiatedMsg) return;
    const { payload, failure, retryLabel, token } = retryInitiatedMsg.retryInitiated;
    removeCoachMessage(retryInitiatedMsg.id);
    const fn = token ? retryFnsRef.current.get(token) : null;
    if (token) retryFnsRef.current.delete(token);
    // Depois de recarregar, a função já não existe: fica o payload, como antes.
    if (fn) fn();
    else sendCoachInitiatedPayload(payload, { failure, retryLabel });
  };
  /* Reenviar (18.ª crítica, P2): a mensagem saía duas vezes, com a bolha de falha no meio, e o foco caía no
     body. Saem a falha e a mensagem que falhou (vai de novo já a seguir), e o foco fica no campo. */
  const reenviar = () => {
    if (!retryMsg) return;
    const i = visibleMessages.indexOf(retryMsg);
    const antes = [...visibleMessages.slice(0, i)].reverse().find((m) => m.role === 'user');
    removeCoachMessage(retryMsg.id);
    // Só com texto: sem ele (só imagens), startsWith('') apagava a mensagem anterior, fosse qual fosse.
    const texto = String(retryMsg.retryText || '').trim();
    if (texto && antes && String(antes.content || '').startsWith(texto)) removeCoachMessage(antes.id);
    handleSend(retryMsg.retryText, retryMsg.retryExtras);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  // A cara dela no chat (CAROL.md §4). Enquanto pensa ou escreve, "a pensar";
  // depois, a emoção do que acabou de dizer — a que o modelo escolheu junto
  // com o texto, ou a que o texto sugere nas mensagens antigas (messageMood).
  // Ao fim de umas horas volta à neutra: quem abre o chat no dia seguinte não
  // é recebido com a preocupação de ontem.
  const lastCarolMsg = [...visibleMessages].reverse().find((m) => m.role !== 'user');
  const lastCarolAt = lastCarolMsg ? messageTime(lastCarolMsg) : null;
  const headerMood = coachLoading || typingActive
    ? 'thinking'
    : lastCarolMsg && (lastCarolAt == null || Date.now() - lastCarolAt < HEADER_MOOD_TTL_MS)
      ? carolMoodOf(lastCarolMsg)
      : 'neutral';

  // O ecrã vazio conforme o que já existe: "uma meia maratona" fixa saía a
  // quem tinha marcado um 10 km, e "ou a prova" a quem não tinha prova
  // nenhuma; e depois dos seis ecrãs do arranque, onde ela já se
  // apresentou, não volta a dizer quem é (revisão de 2026-09-26).
  const hoje = todayISO();
  const temPlanoAceite = (coachPlans || []).some((p) => p?.status === 'aceite' && String(p.period_end || '').slice(0, 10) >= hoje);
  const temProva = (raceEvents || []).some((e) => e.status !== 'concluida' && e.date >= hoje);
  const temRegistos = hasAnyRecord({ runs, meals, gymSessions, bodyAssessments });
  const jaSeApresentou = profile?.onboarding_done === true || isOnboardingDoneLocally(profile?.id);
  const emptyStateText = !temRegistos
    ? 'Ainda não tenho registos teus. Diz-me o que queres preparar e começamos por aí.'
    : `Tenho os teus dados de hoje e o teu perfil à frente. Pergunta-me sobre ${temProva ? 'o treino, a alimentação ou a prova' : 'o treino ou a alimentação'}.`;

  const defaultSuggestions = phaseSuggestions.length ? phaseSuggestions : [
    'Como está a minha nutrição hoje?',
    temPlanoAceite
      ? 'Como está a correr o meu plano?'
      : temProva ? 'Cria-me um plano para a minha prova' : 'Cria-me um plano de treino',
    'Que alimentos devo comer antes de treinar?'
  ];
  // Depois de uma resposta, no v2: as da fase da prova primeiro, e as do servidor a seguir.
  const shownSuggestions = phaseSuggestions.length && coachSuggestions.length ? mergeSuggestions(phaseSuggestions, coachSuggestions) : coachSuggestions;

  // O botão fica desativado ao enviar e levava o foco com ele: volta à caixa de escrever. Só com
  // fotos, não: ninguém estava a escrever, e o teclado abria por cima da conversa.
  const sendFromButton = () => {
    const escreveu = !!inputStr.trim();
    handleSend();
    if (escreveu) textareaRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="flex flex-col coach-screen tab-enter-fade">
      <UnsavedChangesModal
        isOpen={!!photosLeaveTarget}
        title="Tens fotos por enviar"
        message="Se saíres, perdem-se."
        onDiscardAndLeave={() => {
          const target = photosLeaveTarget;
          setPhotosLeaveTarget(null);
          useAppStore.getState().setNavGuard(null);
          setPhotos([]);
          useAppStore.getState().setActiveTab(target);
        }}
        onCancel={() => setPhotosLeaveTarget(null)}
      />
      <div role="log" aria-live="polite" aria-label="Última mensagem da Carol" className="sr-only" data-testid="coach-live">
        {announced && <p key={announced.id}>{announced.text}</p>}
      </div>
      {/* Header section. No v2 (lote 6, r32 §2): a moldura comum, sem o avatar nem a legenda de 11 px. */}
      {v2 ? (
        <div className="shrink-0">
          <ScreenTitleV2 title="Carol" subtitle="A tua treinadora" testId="coach-title" />
        </div>
      ) : (
      <div className="flex items-center justify-between mb-3 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* Ponto 9, animação 7: o halo só respira quando há assunto por
              resolver — três ciclos e para. */}
          <CoachAvatar size={48} radius={15} mood={headerMood} breathing={hasPendingTopic} draw />
          <div>
            <h2 className="text-base font-bold leading-none tracking-tight" style={{ color: 'var(--coach-soft)' }}>Carol</h2>
            <p className="text-[11px] leading-none mt-1" style={{ color: 'var(--text-4)' }}>a tua treinadora</p>
          </div>
        </div>
      </div>
      )}



      {/* Messages Scroll Area */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pb-2 pr-1 no-scrollbar">
        {/* Empty State */}
        {coachMessages.length === 0 && !coachLoading && (
          <div className="flex flex-col items-center justify-center h-full text-center px-6 py-8">
            <CoachAvatar size={64} radius={24} className="mb-4" />
            <h2 className="text-sm font-bold text-[var(--text-1)] mb-1">{jaSeApresentou ? 'Estou aqui.' : 'Sou a Carol, a tua treinadora.'}</h2>
            <p className="text-xs text-[var(--text-3)] leading-relaxed mb-5 max-w-xs">
              {emptyStateText}
            </p>
            {v2 ? (
              <div className="v2-chat-chips is-stack w-full max-w-xs">
                {defaultSuggestions.map((s, idx) => (
                  <V2Chip key={idx} onClick={() => handleSend(s)}>{s}</V2Chip>
                ))}
              </div>
            ) : (
            <div className="space-y-2 w-full max-w-xs text-left">
              {defaultSuggestions.map((s, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSend(s)}
                  className="w-full min-h-[44px] text-left text-xs rounded-xl px-3.5 py-2.5 transition font-medium"
                  style={{
                    color: 'var(--mod-coach-to)',
                    border: '1px solid color-mix(in srgb, var(--mod-coach-to) 30%, transparent)',
                    background: 'color-mix(in srgb, var(--mod-coach-to) 5%, transparent)'
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
            )}
          </div>
        )}

        {/* Load More Button */}
        {hasMoreMessages && (
          <div className="flex justify-center mb-4 mt-2">
            {v2 ? (
              <V2Chip onClick={() => setCountToShow(prev => prev + MSGS_PAGE)}>Carregar mensagens anteriores</V2Chip>
            ) : (
            <button
              onClick={() => setCountToShow(prev => prev + MSGS_PAGE)}
              className="tap-h-44 text-xs rounded-xl px-4 py-2.5 transition font-medium"
              style={{
                color: 'var(--mod-coach-to)',
                border: '1px solid color-mix(in srgb, var(--mod-coach-to) 30%, transparent)',
                background: 'color-mix(in srgb, var(--mod-coach-to) 5%, transparent)'
              }}
            >
              Carregar mensagens anteriores
            </button>
            )}
          </div>
        )}

        {/* Bolhas — CAROL.md §5: uma ideia por bolha. Uma mensagem dela é UM
            registo em coach_messages; a divisão em 2-3 bolhas é só de
            apresentação (splitIntoBubbles), por isso o histórico recarregado
            lê-se igual ao que chegou ao vivo. As novas entram uma bolha de
            cada vez, precedidas de "a escrever…" (ver revealMessage). */}
        {visibleMessages.map((msg, idx) => {
          const isUser = msg.role === 'user';
          let msgDate = null;
          if (msg.created_at) {
            msgDate = new Date(msg.created_at);
          } else if (msg.id && !isNaN(msg.id)) {
            msgDate = new Date(parseInt(msg.id, 10));
          }
          /* No v2 (4.ª crítica): «1 dez às 22:12», sem o zero, e só na última bolha de cada minuto do
             mesmo lado (não repetida em cada uma). */
          let timeStr = msgDate && !isNaN(msgDate) ? format(msgDate, v2 ? "d MMM 'às' H:mm" : "dd MMM 'às' HH:mm", { locale: pt }) : '';
          if (v2 && timeStr) {
            const next = visibleMessages[idx + 1];
            const nextAt = next?.created_at ? new Date(next.created_at) : null;
            if (next && next.role === msg.role && nextAt && !isNaN(nextAt) && format(nextAt, 'yyyy-MM-dd HH:mm') === format(msgDate, 'yyyy-MM-dd HH:mm')) timeStr = '';
          }
          // Ancorada por id (waiting-*) em vez do texto — o conteúdo varia
          // entre reformulações do aviso de demora (ver WAITING_MESSAGES).
          const isWaiting = typeof msg.id === 'string' && msg.id.startsWith('waiting-');
          const chunks = isUser ? [msg.content] : splitIntoBubbles(msg.content);
          const shown = reveal[msg.id] === undefined ? chunks.length : Math.min(reveal[msg.id], chunks.length);
          if (shown === 0) return null;
          if (v2) {
            // Sem a cara em cada bolha: o nome dela só na primeira de cada grupo seguido.
            const prev = visibleMessages[idx - 1];
            return (
              <V2Message
                key={idx}
                isUser={isUser}
                chunks={chunks}
                shown={shown}
                isWaiting={isWaiting}
                withName={!prev || prev.role === 'user'}
                timeStr={timeStr}
              />
            );
          }

          const bubbles = (
            <div className={`flex flex-col gap-1.5 ${isUser ? 'items-end' : 'items-start min-w-0 flex-1'}`}>
              {chunks.slice(0, shown).map((chunk, cIdx) => (
                <div
                  key={cIdx}
                  data-testid={isWaiting ? 'coach-waiting-message' : undefined}
                  className={`${isUser ? 'max-w-[85%]' : 'max-w-[92%]'} px-[15px] py-[13px] text-[13px] leading-normal ${isUser ? 'coach-bubble-user font-semibold' : 'coach-bubble-model'}`}
                >
                  {isUser ? chunk : <CoachText>{chunk}</CoachText>}
                </div>
              ))}
              {timeStr && shown === chunks.length && (
                <span className="text-[11px] mt-0.5 mx-1 px-1" style={{ color: 'var(--text-muted)' }}>
                  {timeStr}
                </span>
              )}
            </div>
          );
          if (isUser) return <React.Fragment key={idx}>{bubbles}</React.Fragment>;
          // A cara dela ao lado do que diz, com a emoção dessa mensagem — é
          // aí que o atleta está a olhar. Só a mais recente pisca. 36 px: a
          // 24 as emoções confundiam-se (feedback de produto 2026-09-24).
          return (
            <div key={idx} className="flex items-start gap-2" data-testid="coach-message-carol">
              <CoachAvatar
                size={36}
                mood={isWaiting ? 'thinking' : carolMoodOf(msg)}
                alive={msg === lastCarolMsg}
                style={{ marginTop: 2 }}
              />
              {bubbles}
            </div>
          );
        })}

        {/* "a escrever…" — CAROL.md §5: precede cada mensagem dela, 600 a
            900 ms; some com prefers-reduced-motion (as bolhas entram logo). */}
        {(coachLoading || typingActive) && v2 && (
          <V2Typing withName={(() => {
            // A última mensagem já à vista (a que está a entrar ainda tem 0 bolhas).
            const last = [...visibleMessages].reverse().find((m) => reveal[m.id] !== 0);
            return !last || last.role === 'user';
          })()} />
        )}
        {(coachLoading || typingActive) && !v2 && (
          <div className="flex justify-start items-start gap-2" data-testid="coach-typing">
            <CoachAvatar size={36} talking style={{ marginTop: 2 }} />
            <div className="coach-bubble-model px-[15px] py-3 flex items-center gap-2">
              <span className="text-[11px] font-semibold" style={{ color: 'var(--coach-soft)' }}>a escrever…</span>
              <span className="flex items-center gap-1" aria-hidden="true">
                <span className="coach-typing-dot" />
                <span className="coach-typing-dot" style={{ animationDelay: '150ms' }} />
                <span className="coach-typing-dot" style={{ animationDelay: '300ms' }} />
              </span>
            </div>
          </div>
        )}

        {/* Pedir outra vez a conversa que ela abriu e falhou (19.ª crítica, A6-11). */}
        {!coachLoading && !typingActive && retryInitiatedMsg && (
          <div className={v2 ? 'v2-chat-chips' : 'flex pl-11'}>
            <V2Chip data-testid="coach-retry-initiated" onClick={pedirOutraVez}>
              <RotateCcw size={14} aria-hidden="true" />
              {retryInitiatedMsg.retryInitiated.retryLabel || 'Tentar outra vez'}
            </V2Chip>
          </div>
        )}
        {/* Reenviar a mensagem que falhou, sem a escrever outra vez. */}
        {!coachLoading && !typingActive && retryMsg && v2 && (
          <div className="v2-chat-chips">
            <V2Chip data-testid="coach-retry" onClick={reenviar}>
              <RotateCcw size={14} aria-hidden="true" />
              Reenviar a mensagem
            </V2Chip>
          </div>
        )}
        {!coachLoading && !typingActive && retryMsg && !v2 && (
          <div className="flex pl-11">
            <button
              type="button"
              data-testid="coach-retry"
              onClick={reenviar}
              className="min-h-[44px] inline-flex items-center gap-2 text-xs rounded-xl px-3.5 py-2 transition font-semibold"
              style={{
                color: 'var(--mod-coach-to)',
                border: '1px solid color-mix(in srgb, var(--mod-coach-to) 30%, transparent)',
                background: 'color-mix(in srgb, var(--mod-coach-to) 5%, transparent)'
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              Reenviar a mensagem
            </button>
          </div>
        )}

        {/* Contextual Suggestions after response */}
        {!coachLoading && !typingActive && coachSuggestions.length > 0 && v2 && (
          <div className="v2-chat-chips" data-testid="coach-suggestions">
            {shownSuggestions.map((s, idx) => (
              <V2Chip key={idx} onClick={() => handleSend(s)}>{s}</V2Chip>
            ))}
          </div>
        )}
        {!coachLoading && !typingActive && coachSuggestions.length > 0 && !v2 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {coachSuggestions.map((s, idx) => (
              <button
                key={idx}
                onClick={() => handleSend(s)}
                className="min-h-[44px] text-left text-xs rounded-xl px-3 py-2 transition font-medium"
                style={{
                  color: 'var(--mod-coach-to)',
                  border: '1px solid color-mix(in srgb, var(--mod-coach-to) 30%, transparent)',
                  background: 'color-mix(in srgb, var(--mod-coach-to) 5%, transparent)'
                }}
              >
                {s}
              </button>
            ))}
          </div>
        )}

        <div ref={bottomRef} className="h-1" />
      </div>

      {/* Input Box Footer */}
      {/* paddingBottom: --keyboard-inset (utils/softKeyboard.js, bug #56,
          2026-10-05) sobe a caixa acima do teclado no Safari iOS, onde ele
          tapa o layout viewport. 0px no Chrome Android (resizes-content) e
          sem teclado — por isso nada muda aí. */}
      <div className="shrink-0 border-t border-[var(--border-glass)] pt-3 mt-1 relative" style={{ paddingBottom: 'var(--keyboard-inset, 0px)' }} data-testid="coach-composer">
        {/* A escolha do perfil de carga (#123): só depois de ela acabar de escrever (os botões
            respondem ao que ela perguntou), escondida com o teclado aberto, e sai com «Agora não»
            ou quando ele escreve outra coisa (handleSend). */}
        {loadChoice && !typingActive && (
          <div className={v2 ? 'hide-when-keyboard mb-2 px-1 v2-chat-load' : 'hide-when-keyboard mb-2 px-1'} data-testid="coach-load-choice">
            <LoadProfileChoice raceId={loadChoice.raceId} disabled={coachLoading} onDone={handleLoadChoiceDone} onLater={() => setLoadChoice(null)} />
          </div>
        )}
        {/* Sugestões pendentes (Planos / Objetivos) — botão único: as duas
            propostas podem coexistir e abrem sempre a MESMA persiana, para
            o atleta decidir ambas sem trocar de ecrã. */}
        {(pendingPlans.length > 0 || pendingGoalProposals.length > 0) && (
          /* No fluxo, por cima do campo (19.ª crítica, P2): fixo a 140 px do fundo tapava 20 px do campo
             e do «Enviar», nos três temas. */
          <div className="hide-when-keyboard mb-2 px-1 flex flex-col gap-2 items-end" data-testid="coach-proposals-slot">
            <button
              type="button"
              // disabled={coachLoading} é o único guard aqui — impede mesmo o
              // clique de acontecer, não só o efeito. Necessário porque aceitar
              // objetivos dispara um handleSend automático (ver
              // handleRespondGoal), e handleSend descarta silenciosamente
              // qualquer envio se coachLoading já for true; sem isto, a
              // persiana continuaria a abrir mas a mensagem de seguimento
              // perdia-se.
              disabled={coachLoading}
              ref={proposalsNudgeRef}
              onClick={() => {
                /* Com uma cadeia viva, abre sempre na 1.ª parte por responder (revisão de e0525e9c, 4): abria na mais recente,
                   e aceitar a «Parte 2 de 2» gravava as duas sem ele ter visto a 1.ª outra vez. */
                const primeiraId = planChain?.parts?.length
                  ? [...planChain.parts].sort((a, b) => a.part - b.part).find((p) => pendingPlans.some((x) => x.id === p.planId))?.planId
                  : null;
                setActiveProposalSheetPlan(pendingPlans.find((p) => p.id === primeiraId) || pendingPlans[0] || null);
                setActiveGoalProposal(pendingGoalProposals[0] || null);
              }}
              className={v2 ? 'v2-chat-nudge' : 'text-[var(--coach-ink)] font-bold text-xs rounded-xl px-4 py-2.5 min-h-[44px] shadow-[0_8px_30px_rgb(0,0,0,0.12)] flex items-center gap-2 transition active:scale-95 coach-nudge hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed'}
              style={v2 ? undefined : { background: 'var(--grad-coach-legible)' }}
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {pendingGoalProposals.length > 0 && pendingPlans.length > 0
                  ? `Propostas por rever (${pendingGoalProposals.length + pendingPlans.length})`
                  : pendingGoalProposals.length > 0
                    ? `Objetivos por rever (${pendingGoalProposals.length})`
                    : `Proposta de plano por rever (${pendingPlans.length})`}
              </span>
            </button>
          </div>
        )}
        {photos.length > 0 && (
          <div className="flex gap-2 mb-2 px-1" data-testid="coach-photos">
            {photos.map((p, i) => (
              <div key={i} className="relative w-16 h-16 shrink-0">
                <img src={p.dataUrl} alt={`Foto ${i + 1} por enviar`} className="w-full h-full object-cover rounded-xl border border-[var(--border-glass)]" />
                <button
                  type="button"
                  aria-label={`Tirar a foto ${i + 1}`}
                  disabled={photoBusy}
                  onClick={() => setPhotos(prev => prev.filter((_, j) => j !== i))}
                  className="v2-act is-icon is-over"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
        {photoNote && <p role="status" className="text-[12px] text-[var(--text-2)] mb-2 px-1">{photoNote}</p>}
        {/* O pedido para apagar a conta: a Carol não responde até cancelar (409 do servidor). */}
        <CarolDeletionLine className="mb-2 px-1" testId="coach-deletion-line" />
        {v2 ? (
          <V2ComposerRow
            photosCount={photos.length}
            coachLoading={coachLoading}
            photoBusy={photoBusy}
            onSelectPhotos={handleSelectPhotos}
            textareaRef={textareaRef}
            value={inputStr}
            onChange={handleInputChange}
            onSend={sendFromButton}
          />
        ) : (
        <div className="flex gap-2 items-end">
          {photos.length < MAX_CHAT_PHOTOS && (
            <label
              className={`shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center border border-[var(--border-glass)] bg-[var(--bg-sheet)] text-[var(--text-3)] transition focus-within:ring-2 focus-within:ring-[var(--mod-coach-to)] ${coachLoading ? 'opacity-50' : 'cursor-pointer active:scale-95'}`}
            >
              <input type="file" accept="image/*" multiple aria-label="Anexar foto (embalagem ou comida)" disabled={coachLoading || photoBusy} className="sr-only" onChange={handleSelectPhotos} data-testid="coach-photo-input" />
              <ImagePlus className="w-5 h-5" />
            </label>
          )}
          <textarea
            ref={textareaRef}
            rows={1}
            value={inputStr}
            onChange={handleInputChange}
            // Enter faz sempre quebra de linha, nunca envia — só o botão
            // envia. Pedido explícito do utilizador 2026-08-31: uma
            // mensagem mais longa (várias linhas) enviava-se a meio sem
            // querer ao carregar em Enter para mudar de linha.
            aria-label="Mensagem para a Carol"
            placeholder="Escreve a tua pergunta..."
            className="flex-1 bg-[var(--bg-sheet)] border border-[var(--border-glass)] rounded-2xl px-4 py-3 text-base text-[var(--text-3)] placeholder-[var(--text-muted)] outline-none focus:border-[var(--mod-coach-to)] resize-none leading-tight shadow-sm"
            style={{ minHeight: '44px' }}
          />
          <button
            onClick={sendFromButton}
            disabled={(!inputStr.trim() && !photos.length) || coachLoading || photoBusy}
            aria-label="Enviar pergunta à Carol"
            className={`shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center transition active:scale-95 ${
              coachLoading || (!inputStr.trim() && !photos.length)
                ? 'bg-[var(--surface-strong)] text-[var(--text-3)] cursor-not-allowed'
                : 'text-[var(--coach-ink)] font-bold'
            }`}
            style={{
              background: (!inputStr.trim() && !photos.length) || coachLoading ? undefined : 'var(--mod-coach-to)'
            }}
          >
            {coachLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Send className="w-5 h-5" />
            )}
          </button>
        </div>
        )}
      </div>


      {/* Modal Bottom Sheet (Persiana de baixo para cima) — Objetivos e/ou
          Plano, o que estiver pendente. Ver comentário no componente sobre
          porque as duas propostas partilham a mesma persiana. */}
      {(activeProposalSheetPlan || activeGoalProposal) && (
        <PlanProposalBottomSheet
          plan={activeProposalSheetPlan}
          items={coachPlanItems}
          onRespondPlan={(planId, accept) => (sheetBusy ? undefined : respondOnce('plan', accept, () => respondAfterLookup(planId, accept, vistaNoEcra)))}
          busy={sheetBusy}
          partInfo={(() => {
            const mine = planChain?.parts.find((p) => p.planId === activeProposalSheetPlan?.id);
            if (!mine || !activeProposalSheetPlan) return null;
            // A parte seguinte já existente também a faz não ser a última (revisão de bc039036, 2); vem antes da continuação.
            const seguinte = mine.part < planChain.of ? nextPartPlan(activeProposalSheetPlan, planChain) : null;
            const c = !seguinte && mine.part < planChain.of ? continuationFor(activeProposalSheetPlan) : null;
            const last = !c && !seguinte;
            const dias = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;
            const days = c ? dias(c.from, c.to) : seguinte?.period_start && seguinte?.period_end ? dias(seguinte.period_start, seguinte.period_end) : null;
            return { part: mine.part, of: planChain.of, last, nextDays: days, from: activeProposalSheetPlan.period_start, to: activeProposalSheetPlan.period_end };
          })()}
          goalProposal={activeGoalProposal}
          profile={profile}
          onRespondGoal={(proposalId, accept) => respondOnce('goal', accept, () => handleRespondGoal(proposalId, accept))}
          onClose={handleCloseProposalsSheet}
          onClosing={() => { fechandoRef.current = true; }}
          raceEvents={raceEvents}
          bodyAssessments={bodyAssessments}
        />
      )}
      {planStart && <RecordConfirmation label="Plano aceite" first={planStart} onDone={() => setPlanStart(null)} />}
    </div>
  );
}
