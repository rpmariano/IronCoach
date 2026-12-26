import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Check, Target } from 'lucide-react';
import { buildPlanDays, diffDaysISO, PlanDayCard, DisclaimerNutricional, diaTemSugestao } from '../Home/WeeklyPlanCard';
import { formatDayMonth, formatDayRange } from '../../utils/homeModels';
import { fmtNumber } from '../../utils/verdicts/shared';
import { PLAN_PART_DAYS } from '../../utils/planContinuation';
import PremiumModal from '../shared/PremiumModal';
import { isWalkPlanItem } from '@formulas/runKinds.ts';
import { formatTargetDate, goalHorizonSummary } from '../../utils/goalHorizon';
import { plural } from '../../utils/premios';
import '../../styles/v2-folhas.css';

const GOAL_LABELS = {
  calorie_goal: { label: 'Calorias', unit: 'kcal/dia' },
  protein_goal: { label: 'Proteína', unit: 'g/dia' },
  carbs_goal: { label: 'Hidratos de carbono', unit: 'g/dia' },
  fat_goal: { label: 'Gordura', unit: 'g/dia' },
  water_goal_ml: { label: 'Água', unit: 'ml/dia' },
  goal_weight_kg: { label: 'Peso-alvo', unit: 'kg' },
  goal_body_fat_pct: { label: 'Gordura corporal alvo', unit: '%' },
  goal_muscle_mass_kg: { label: 'Massa muscular alvo', unit: 'kg' },
  goal_lean_body_mass_kg: { label: 'Massa magra alvo', unit: 'kg' },
  goals_target_date: { label: 'Data-alvo', unit: '', format: formatTargetDate },
};

/* Persiana única para propostas do Coach pendentes de decisão do atleta.
   Um plano de treino/refeições e uma proposta de objetivos podem estar
   pendentes ao mesmo tempo (ex.: a Carol propõe primeiro os objetivos e só
   depois, na conversa seguinte, o plano que deles depende) — por isso as
   duas secções aparecem juntas aqui, cada uma com o seu próprio par
   Aceitar/Recusar independente. `onClose` só cobre o fecho da persiana
   inteira (X, arrastar, backdrop); responder a uma secção não fecha a
   outra — ver Coach.jsx, que só desmonta a persiana quando ambas ficarem
   resolvidas. */
export const PART_SWITCH_PAUSE_MS = 700;

export function PlanProposalBottomSheet({
  plan,
  items = [],
  onRespondPlan,
  goalProposal,
  profile,
  onRespondGoal,
  onClose,
  // O fecho começou (antes da animação): quem espera por um toque conta a folha como fechada desde aí.
  onClosing = null,
  raceEvents = [],
  bodyAssessments = [],
  /* Plano longo em partes: { part, of, last, nextDays, from, to } quando esta
     proposta é uma parte (Coach.jsx). Nada se aplica até à última parte
     ser aceite: aceitar uma que não é a última pede já a seguinte. */
  partInfo = null,
  /* O pedido em curso, vindo de quem monta a folha (revisão do bloco B, D): o Coach guarda-o, para que
     fechar a folha a meio e reabri-la não perca a trava (o 2.º «Aceitar plano» repetia o pedido).
     `undefined`: a folha guarda-o ela própria. */
  busy: busyFromParent,
}) {
  /* Responder espera pelo pedido (20.ª crítica, P2): «Aceitar plano» ficava igual durante a resposta, e um
     segundo toque enviava outro pedido. O botão tocado diz «A guardar…», e os dois da secção ficam
     travados até acabar. `busy`: { kind: 'plan' | 'goal', accept }. */
  const [ownBusy, setBusy] = useState(null);
  const controlled = busyFromParent !== undefined;
  const busy = controlled ? busyFromParent : ownBusy;
  const busyRef = useRef(null);
  const mountedRef = useRef(true);
  // De volta a true ao montar: com o StrictMode, o desmontar de ensaio deixava-o preso em false.
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const respond = async (kind, accept, fn) => {
    if (controlled) { if (!busy) fn(); return; }
    if (busyRef.current) return;
    busyRef.current = { kind, accept };
    setBusy(busyRef.current);
    try { await fn(); } finally {
      busyRef.current = null;
      if (mountedRef.current) setBusy(null);
    }
  };
  /* Os quatro travados, à vista (revisão do bloco B, D): com plano e objetivos na mesma folha, só os dois da
     secção tocada o mostravam, e os outros dois também não respondiam. */
  const busyProps = (kind, accept) => ({
    'aria-disabled': busy ? true : undefined,
    'aria-busy': busy?.kind === kind && busy.accept === accept ? true : undefined,
  });
  const saying = (kind, accept, label) => (busy?.kind === kind && busy.accept === accept ? 'A guardar…' : label);

  if (!plan && !goalProposal) return null;

  /* A data-alvo que vale depois de aceitar: a da proposta, ou a que o perfil
     já tem (uma proposta só de valores corporais mantém a data de antes). */
  const goalHorizonDate = goalProposal?.goals?.goals_target_date ?? profile?.goals_target_date ?? null;
  const goalHorizon = goalProposal
    ? goalHorizonSummary({
      targetDate: goalHorizonDate,
      goals: { ...(profile || {}), ...(goalProposal.goals || {}) },
      profile,
      bodyAssessments,
      raceEvents,
    })
    : null;

  /* A prova a que o plano se destina. `plan.period_end` é sempre o dia da
     prova, quando há uma vinculada (coach-chat, runProposeTrainingPlan) —
     por isso "Plano de 69 dias com 8 corridas" não dizia a que prova se
     referia, e um atleta com mais do que uma prova agendada não tinha como
     adivinhar: 69 dias não bate com a prova mais próxima, é a prova A lá
     mais à frente (relatado 2026-09-21, "a que se refere?"). */
  const raceTarget = plan?.race_id ? (raceEvents || []).find((r) => r?.id === plan.race_id) : null;

  const planItems = useMemo(() => (items || []).filter(i => plan && i.plan_id === plan.id), [items, plan?.id]);
  const days = useMemo(
    () => {
      if (!plan) return [];
      return buildPlanDays(planItems, plan.period_start, diffDaysISO(plan.period_start, plan.period_end) + 1).filter(d => d.items.length > 0);
    },
    [planItems, plan?.period_start, plan?.period_end],
  );

  /* Ao trocar de parte (revisão de e0525e9c, 1): «Aceitar plano» aparecia onde estava «Aceitar e ver próximos 7 dias»,
     e um toque duplo aceitava também a parte seguinte. A folha vai ao topo e os botões ignoram toques 700 ms. */
  const rootRef = useRef(null);
  const pausaRef = useRef(false);
  const planoAntesRef = useRef(plan?.id ?? null);
  useEffect(() => {
    const antes = planoAntesRef.current;
    planoAntesRef.current = plan?.id ?? null;
    if (!antes || !plan?.id || antes === plan.id) return undefined;
    const rola = rootRef.current?.closest('.data-form') || rootRef.current?.parentElement;
    if (rola) rola.scrollTop = 0;
    pausaRef.current = true;
    const t = setTimeout(() => { pausaRef.current = false; }, PART_SWITCH_PAUSE_MS);
    return () => { clearTimeout(t); pausaRef.current = false; };
  }, [plan?.id]);
  // Enter preso (revisão de 3c267d8b, 7): a repetição da tecla não volta a tocar no botão.
  const semRepetir = (e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); };
  const handleRespondPlanAction = (accept) => {
    if (pausaRef.current) return;
    if (plan && onRespondPlan) respond('plan', accept, () => onRespondPlan(plan.id, accept));
  };
  const handleRespondGoalAction = (accept) => {
    if (goalProposal && onRespondGoal) respond('goal', accept, () => onRespondGoal(goalProposal.id, accept));
  };

  const both = !!plan && !!goalProposal;
  const title = both
    ? 'Propostas da Carol'
    : goalProposal
      ? 'Proposta de objetivos'
      : 'Nova proposta de plano';
  const subtitle = both
    ? 'Objetivos e plano por rever'
    : plan
      // «23 dez a 19 jan», e não as datas em bruto (19.ª crítica, P2).
      ? `Período: ${formatDayRange(plan.period_start, plan.period_end) || `${plan.period_start} a ${plan.period_end}`}${raceTarget ? `, para ${raceTarget.name}` : ''}`
      : undefined;

  // O que o plano traz, numa frase (caminhadas contadas à parte das corridas, runKinds.ts, 2026-10-05).
  const planCounts = () => {
    const walks = planItems.filter(i => isWalkPlanItem(i)).length;
    const runs = planItems.filter(i => i.kind === 'corrida' && !isWalkPlanItem(i)).length;
    const gym = planItems.filter(i => i.kind === 'ginasio').length;
    const parts = [];
    if (runs > 0) parts.push(`${runs} ${runs === 1 ? 'corrida' : 'corridas'}`);
    if (walks > 0) parts.push(`${walks} ${walks === 1 ? 'caminhada' : 'caminhadas'}`);
    if (gym > 0) parts.push(`${gym} ${gym === 1 ? 'sessão' : 'sessões'} de ginásio`);
    return parts.length > 0 ? parts.join(' e ') : 'refeições e descanso';
  };
  /* O bloco pode ir até ao dia da prova sem ainda ter os treinos todos
     detalhados — só o troço mais próximo costuma vir concreto, o resto
     define-se mais perto da data. Sem isto, "69 dias com 8 corridas" lia-se
     como o plano inteiro, e a conta não batia certo (relatado 2026-09-21). A
     data vai como "25 set", não em ISO cru (revisão de 2026-09-26). */
  const planDetailNote = () => {
    /* Numa parte, ou num plano de até 7 dias, a frase não se aplica: o resto vem na parte seguinte, ou não há resto
       (21.ª crítica, n.º 37: «o resto defino mais perto da data» num plano de 7 dias). */
    if (partInfo || diffDaysISO(plan.period_start, plan.period_end) + 1 <= 7) return '';
    const lastItemDate = planItems.reduce((max, i) => (i.planned_date > max ? i.planned_date : max), plan.period_start);
    return lastItemDate < plan.period_end
      ? `, com os treinos detalhados até ${formatDayMonth(lastItemDate)}; o resto defino mais perto da data`
      : '';
  };

  /* Design v2 (lote 2, 2026-12-07): a persiana é o painel; cada proposta é uma secção plana (filetes,
     sem caixas), a Carol fala com o filete ciano, os números em Barlow. «Aceitar» é o botão da Carol
     (ciano liso) nas duas propostas e «Recusar» diz o que recusa. */
  return (
    <PremiumModal
      isOpen={true}
      onClose={onClose}
      onClosing={onClosing}
      title={title}
      subtitle={subtitle}
      icon={both ? Sparkles : goalProposal ? Target : Sparkles}
      theme="coach"
      variant="bottom-sheet"
      maxWidth="max-w-md"
    >
      <div className="v2-fol" ref={rootRef}>
        {/* Secção 1: Proposta de Objetivos — mostra-se primeiro porque o
            plano costuma depender destes valores serem aceites. */}
        {goalProposal && (
          <section className="v2-fol-sec" data-testid="goal-proposal-section">
            <h3 className="v2-fol-sec-t">Alteração de objetivos</h3>

            {goalProposal.rationale && (
              <div className="v2-fol-say">
                <i aria-hidden="true" />
                <p>{goalProposal.rationale}</p>
              </div>
            )}

            <ul className="v2-fol-diff">
              {Object.entries(goalProposal.goals || {})
                .filter(([k]) => !k.endsWith('_set_by_coach'))
                .map(([k, newVal]) => {
                  const meta = GOAL_LABELS[k] || { label: k, unit: '' };
                  /* Os números à portuguesa (19.ª crítica, P2): «71,5 kg», «2 650 kcal/dia», e não «71.5» nem «2650». */
                  const num = (v) => (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))
                    ? fmtNumber(v, Number.isInteger(Number(v)) ? 0 : 1) : v);
                  const show = (v) => (v == null || v === '' ? 'sem valor' : `${meta.format ? meta.format(v) : num(v)}${meta.unit ? ` ${meta.unit}` : ''}`);
                  return (
                    <li key={k}>
                      <span style={{ color: 'var(--v2-ink2)' }}>{meta.label}</span>
                      <span className="v2-fol-vals">
                        <span className="v2-fol-was">
                          <span className="sr-only">Antes: </span>{show(profile?.[k])}
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--v2-ink2)' }}>→</span>
                        <span className="v2-fol-now">
                          <span className="sr-only">Proposta: </span>{show(newVal)}
                        </span>
                      </span>
                    </li>
                  );
                })}
            </ul>

            {/* O horizonte (bug #46): até quando, quantas semanas e a que
                ritmo — a mesma conta que o servidor fez ao aceitar a
                proposta da Carol. */}
            {goalHorizon && (
              <div data-testid="goal-proposal-horizon" className="v2-fol-horizon">
                <b>
                  Até {formatTargetDate(goalHorizonDate)} · <span className="v2-fol-num">{goalHorizon.weeks}</span> semanas
                </b>
                {goalHorizon.lines.map((l) => (
                  <span key={l.text} className={l.ok ? undefined : 'is-warn'}>{l.text}</span>
                ))}
                {goalHorizon.windows.map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </div>
            )}

            <div className="v2-fol-actions is-row">
              <button type="button" className="v2-fol-btn is-coach" {...busyProps('goal', true)} onKeyDown={semRepetir} onClick={() => handleRespondGoalAction(true)}>
                {busy?.kind === 'goal' && busy.accept ? 'A guardar…' : <><Check size={18} aria-hidden="true" /> Aceitar objetivos</>}
              </button>
              <button type="button" className="v2-fol-btn is-quiet" {...busyProps('goal', false)} onKeyDown={semRepetir} onClick={() => handleRespondGoalAction(false)}>
                {saying('goal', false, 'Recusar objetivos')}
              </button>
            </div>
          </section>
        )}

        {/* Secção 2: Proposta de Plano (Treino / Refeições) */}
        {plan && (
          <section className="v2-fol-sec" data-testid="plan-proposal-section">
            {(plan.summary || planItems?.length > 0) && (
              <div className="v2-fol-say">
                <i aria-hidden="true" />
                <div>
                  {planItems?.length > 0 && (
                    <p>
                      {/* «Plano de 1 dia», no singular (revisão do «Como se faz», 8). */}
                      Plano de {diffDaysISO(plan.period_start, plan.period_end) + 1} {plural(diffDaysISO(plan.period_start, plan.period_end) + 1, 'dia', 'dias')}
                      {/* «até» só quando o período acaba no dia da prova; antes disso, «a preparar» (21.ª crítica, n.º 37). */}
                      {raceTarget ? (raceTarget.date === plan.period_end ? ` até ${raceTarget.name}` : `, a preparar a ${raceTarget.name}`) : ''}, com{' '}
                      {planCounts()}
                      {planDetailNote()}.
                    </p>
                  )}
                  {plan.summary && (
                    <p className="v2-fol-summary" style={planItems?.length > 0 ? { marginTop: 6, color: 'var(--v2-ink2)' } : undefined}>
                      {plan.summary}
                    </p>
                  )}
                </div>
              </div>
            )}

            {partInfo && (
              <p role="note" data-testid="plan-part-note" className="v2-fol-part">
                <b>Parte {partInfo.part} de {partInfo.of}</b>. Recebes o plano {PLAN_PART_DAYS} dias de cada vez.
                {' '}Esta parte: {formatDayMonth(partInfo.from)} a {formatDayMonth(partInfo.to)}.
                {' '}{partInfo.last
                  ? 'É a última: ao aceitar, o plano todo fica guardado.'
                  : 'Só fica tudo guardado quando aceitares a última; se recusares uma parte, recusas todas e o teu plano atual fica como está.'}
              </p>
            )}

            <div className="v2-fol-days">
              <h3 className="v2-fol-h">
                Sessões e refeições planeadas (<span className="v2-fol-num">{days.length}</span> {plural(days.length, 'dia', 'dias')})
              </h3>
              {days.map(day => (
                <PlanDayCard
                  key={day.dateISO}
                  dateISO={day.dateISO}
                  dayNumber={day.dayNumber}
                  items={day.items}
                  isToday={false}
                  isOverdue={false}
                  profile={profile}
                  readOnly
                />
              ))}
              {/* Uma vez por proposta, abaixo dos dias — dentro de cada dia
                  repetia-se em todos os que tinham refeição (revisão de
                  2026-09-26). */}
              {days.some((d) => diaTemSugestao(d.items)) && <DisclaimerNutricional />}
            </div>

            {/* "Aceitar plano" igual a "Aceitar objetivos" (2026-10-05,
                convenção única dos botões da Carol). */}
            <div className="v2-fol-actions is-row">
              <button type="button" className="v2-fol-btn is-coach" {...busyProps('plan', true)} onKeyDown={semRepetir} onClick={() => handleRespondPlanAction(true)}>
                {busy?.kind === 'plan' && busy.accept ? 'A guardar…' : (
                  <>
                    <Check size={18} aria-hidden="true" />
                    {partInfo && !partInfo.last
                      // Singular aprovado pelo Rui (2026-12-24): «Aceitar e ver o próximo dia».
                      ? ((partInfo.nextDays || PLAN_PART_DAYS) === 1 ? 'Aceitar e ver o próximo dia' : `Aceitar e ver próximos ${partInfo.nextDays || PLAN_PART_DAYS} dias`)
                      : 'Aceitar plano'}
                  </>
                )}
              </button>
              <button type="button" className="v2-fol-btn is-quiet" {...busyProps('plan', false)} onKeyDown={semRepetir} onClick={() => handleRespondPlanAction(false)}>
                {saying('plan', false, partInfo ? 'Recusar todas as partes' : 'Recusar plano')}
              </button>
            </div>
          </section>
        )}
      </div>
    </PremiumModal>
  );
}

export default PlanProposalBottomSheet;
