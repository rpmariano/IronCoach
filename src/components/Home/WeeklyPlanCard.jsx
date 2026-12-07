import React, { useState, useMemo, useRef } from 'react';
import {
  ChevronDown, ChevronUp, ChevronLeft, Check, X as XIcon, Dumbbell as DumbbellIcon,
  Utensils, Coffee, Salad, Sunrise, Apple, Cherry, UtensilsCrossed, StickyNote, Clock, Flag, PersonStanding
} from 'lucide-react';
import { useAppStore } from '../../store';
import RunIcon from '../shared/RunIcon';
import CoachText from '../shared/CoachText';
import CarouselDots from '../shared/CarouselDots';
import { useCarouselHaptics } from '../../utils/haptics';
import { todayISO, addDaysISO } from '../../lib/utils';
import { isRacePlanItem, raceNameForDate, planItemTitle } from '../../utils/homeModels';
import { isMealOnlyItem } from '@formulas/mealSuggestions.ts';
import './WeeklyPlanCard.css';
import { isWalkPlanItem } from '@formulas/runKinds.ts';
import { describePrescription } from '@formulas/planPrescription.ts';
import PrescriptionExercises from '../shared/PrescriptionExercises';
import { prescriptionExercises } from '../../utils/prescriptionView';

// Mesmos valores por omissão de computeMacroAdherence
// (supabase/functions/_shared/formulas/macroAdherence.ts) — não importados
// de lá porque essa função calcula ADESÃO a partir de refeições REGISTADAS
// (fora de âmbito aqui); isto é só a META do perfil, mas os defaults têm de
// bater certo com os usados no resto da app quando o atleta ainda não os
// definiu.
const DEFAULT_CALORIE_GOAL = 2000;
const DEFAULT_PROTEIN_GOAL = 150;
const DEFAULT_CARBS_GOAL = 200;
const DEFAULT_FAT_GOAL = 70;

// Tipo de refeição → ícone lucide. As keys têm de bater certo com
// MEAL_TYPE_KEYS em supabase/functions/coach-chat/index.ts — mudar aqui
// sem mudar lá deixa a refeição sem ícone (fallback silencioso, não
// crasha), mas não faz sentido.
const MEAL_ICON_BY_TIPO = {
  'pequeno-almoco': Sunrise, 'lanche-manha': Apple, almoco: Salad,
  lanche: Cherry, jantar: UtensilsCrossed, ceia: Coffee,
};
const MEAL_LABEL_BY_TIPO = {
  'pequeno-almoco': 'Pequeno-almoço', 'lanche-manha': 'Lanche da manhã', almoco: 'Almoço',
  lanche: 'Lanche da tarde', jantar: 'Jantar', ceia: 'Ceia',
};

/* Plano do atleta no ecrã Início. Ver specs/plano-de-treino.md e

   Redesenho: aceitar/recusar propostas passou a viver no chat do Coach
   (ver Coach.jsx) — este cartão é só CONSULTA do plano já aceite +
   registo de execução (Concluir/Cancelar). A duração do plano é a que o
   atleta e o Coach acordaram (7, 14 dias, ou outra qualquer — nunca
   assumida), por isso o título e a numeração dos dias seguem o período
   real do(s) plano(s) aceite(s), não um horizonte fixo de 7 dias. */

export const PLAN_HORIZON_DAYS = 7;

/* Planeado / Feito de um treino concluído (registo unificado, F4b): o que a
   Carol prescreveu por exercício e a nota da execução que a análise gravou —
   os mesmos números que ela leu. O selo diz quando o treino foi registado
   como livre e contado como o do plano (completion_source = 'auto'). */
export function PlannedVsDone({ item }) {
  const planned = describePrescription(item.prescription);
  const note = typeof item.execution_note === 'string' ? item.execution_note.trim() : '';
  const auto = item.completion_source === 'auto';
  if (!planned && !note && !auto) return null;
  return (
    <div className="wpc-vs" role="group" aria-label="Planeado e feito">
      {auto && <span className="wpc-auto-seal">Ligado automaticamente</span>}
      {planned && <p className="wpc-vs-line"><strong>Planeado</strong> {planned}</p>}
      {note && <p className="wpc-vs-line"><strong>Feito</strong> {note}</p>}
    </div>
  );
}

export function diffDaysISO(aISO, bISO) {
  return Math.round((new Date(bISO + 'T00:00:00') - new Date(aISO + 'T00:00:00')) / 86400000);
}

/* O fim real de um plano: o último dia com um item que conta como plano. Um plano
   pode ir até à prova (period_end) e ter os treinos a acabar semanas antes: o do
   Rui (2026-12-07) tinha treinos até 6 de dezembro e a prova a 7 de fevereiro, e
   o Início ficava com «plano» sem nada para fazer e sem o pedido da semana
   seguinte. Não contam a prova, os itens cancelados (os estados de um item são
   pendente, concluido e cancelado) nem os que são só refeições (isMealOnlyItem):
   o «Hoje» é sobre treino, e as sugestões continuam no bloco das refeições.
   Sem itens que contem, vale o period_end.
   A janela (computeAcceptedWindow) continua a ir até à prova: os dias por
   escrever aparecem «Por planear», com o convite, na semana e no Plano. */
export function planTrainingEnd(plan, items = []) {
  let end = null;
  for (const i of items || []) {
    if (!i || i.plan_id !== plan.id || isRacePlanItem(i) || isMealOnlyItem(i) || i.status === 'cancelado') continue;
    const d = String(i.planned_date || '').slice(0, 10);
    if (d && (!end || d > end)) end = d;
  }
  return end || String(plan.period_end || '').slice(0, 10);
}

/* Um treino atrasado ainda segura o plano durante 2 dias (ontem e anteontem): é a
   janela em que ainda se regista o treino que ficou por registar, e o destaque de
   atraso ajuda a fazê-lo. Mais velho do que isso, a semana já passou e o pedido
   certo é a semana seguinte. Só corrida e ginásio: um descanso «pendente» não é
   nada por fazer (o Rui tinha 7, de 30 nov a 6 dez, e o Início ficava preso). */
export const OVERDUE_GRACE_DAYS = 2;
function hasRecentOverdueTraining(plan, items, today) {
  const from = addDaysISO(today, -OVERDUE_GRACE_DAYS);
  return (items || []).some((i) => i && i.plan_id === plan.id && i.status === 'pendente'
    && (i.kind === 'corrida' || i.kind === 'ginasio') && !isRacePlanItem(i)
    && String(i.planned_date || '').slice(0, 10) >= from && String(i.planned_date || '').slice(0, 10) < today);
}

/** Este plano aceite ainda está em curso? Com itens de hoje em diante (a prova sozinha não
 *  conta), ou com um treino atrasado de ontem ou anteontem por resolver. */
function isPlanCurrent(plan, items, today) {
  return planTrainingEnd(plan, items) >= today || hasRecentOverdueTraining(plan, items, today);
}

/** Há um plano aceite em curso? (isPlanCurrent) */
export function hasCurrentAcceptedPlan(plans = [], items = [], today = todayISO()) {
  return (plans || []).some((p) => p?.status === 'aceite' && isPlanCurrent(p, items, today));
}

/** A prova que vem aí para o «o plano acabou antes da prova»: a do plano aceite mais recente
 *  (race_id), se ainda estiver à frente; senão, a próxima (`fallback`). */
export function planRaceAhead(plans = [], raceEvents = [], today = todayISO(), fallback = null) {
  const comProva = (plans || [])
    .filter((p) => p?.status === 'aceite' && p.race_id)
    .sort((a, b) => String(b.period_end || '').localeCompare(String(a.period_end || '')));
  for (const p of comProva) {
    const r = (raceEvents || []).find((e) => e?.id === p.race_id);
    const d = String(r?.date || '').slice(0, 10);
    if (r && d > today && r.status !== 'cancelada' && r.status !== 'concluida') return r;
  }
  return fallback;
}

/* Janela de dias a mostrar. Os planos aceites ainda relevantes — em
   curso/futuros (period_end >= hoje: um plano até à prova mostra os dias
   «Por planear» com o convite, que é o «plano acabou» do Início dito no
   Plano) ou já terminados com um treino atrasado de ontem ou anteontem
   (fica visível, com destaque de atraso: hasRecentOverdueTraining, a mesma
   régua do Início). Os descansos pendentes e os atrasos mais velhos já não
   seguram um plano acabado (o do Rui, 2026-12-07) — são agrupados em
   BLOCOS CONTÍGUOS, e mostra-se só o bloco
   em que hoje cai (ou o mais próximo, se hoje ainda não lá chegou).

   Unir todos os períodos às cegas dava planos absurdos: um microciclo de 7
   dias mais uma sugestão alimentar solta daí a um mês virava "Plano de 37
   dias" com 29 dias vazios pelo meio. Dois planos que se tocam continuam a
   contar como um só; um que está a um mês de distância é outro plano.
   Sem planos aceites relevantes, null. */
export function computeAcceptedWindow(plans = [], items = [], today = todayISO()) {
  const accepted = (plans || []).filter(p => p.status === 'aceite');
  if (accepted.length === 0) return null;

  const relevant = accepted.filter((p) => p.period_end >= today || hasRecentOverdueTraining(p, items, today));
  if (relevant.length === 0) return null;

  // Agrupa em blocos: um plano junta-se ao bloco anterior se começar antes
  // (ou logo a seguir) ao fim dele — sobreposto ou contíguo.
  const sorted = [...relevant].sort((a, b) => a.period_start.localeCompare(b.period_start));
  const blocks = [];
  for (const p of sorted) {
    const last = blocks[blocks.length - 1];
    if (last && diffDaysISO(last.end, p.period_start) <= 1) {
      if (p.period_end > last.end) last.end = p.period_end;
    } else {
      blocks.push({ start: p.period_start, end: p.period_end });
    }
  }

  const current = blocks.find(b => today >= b.start && today <= b.end)
    ?? blocks.find(b => b.end >= today)
    ?? blocks[0];
  return { start: current.start, days: diffDaysISO(current.start, current.end) + 1 };
}

/* Título curto de um item, usado na linha fechada: o mesmo `planItemTitle`
   do resto da app (pedido 2026-09-26). Esta cópia imprimia o enum cru e a
   distância da BD — "Continuo · 8 km", "Longo · 16 km", "Prova · 21.0975 km"
   na folha da proposta — e, depois de aceite, o mesmo treino chamava-se
   "Corrida contínua · 8 km" e "21,1 km" no Início. */
const itemTitle = planItemTitle;

/* Tem sugestão alimentar este dia (ou, juntando vários `days`, a proposta
   inteira)? Mesma condição do indicador da linha fechada (`hasMeal` em
   PlanDayCard) — aqui serve para o aviso do nutricionista aparecer uma
   única vez por proposta, não por dia (pedido 2026-09-26): repetido em
   CADA dia com refeição, soava a aviso legal martelado. */
export const diaTemSugestao = (items) => (items || []).some((i) => i.meal_suggestion || i.meal_macros);

/* O aviso, uma única vez, abaixo da lista de dias — nunca por dia. A
   folha da proposta que o atleta vê de facto é a do chat
   (PlanProposalBottomSheet), que monta os PlanDayCard sozinha: é lá que
   este aviso tem de estar, senão desaparece (revisão de 2026-09-26). */
export function DisclaimerNutricional() {
  return (
    <p className="wpc-info-box-disclaimer mt-2">
      Se alguma refeição não te cai bem, diz-me e troco. Em dúvidas clínicas, fala com um nutricionista.
    </p>
  );
}

function itemIcon(item) {
  if (item.isRace || isRacePlanItem(item)) return Flag;
  if (isWalkPlanItem(item)) return PersonStanding; // caminhada (2026-10-05)
  if (item.kind === 'corrida') return RunIcon;
  if (item.kind === 'ginasio') return DumbbellIcon;
  if (isMealOnlyItem(item)) return Utensils;
  return Coffee;
}

function itemKindClass(item) {
  if (item.isRace) return 'coach';
  // O âmbar é da prova, e só da prova (redesenho 6c, ponto 3).
  if (isRacePlanItem(item)) return 'race';
  if (item.kind === 'corrida') return 'run';
  if (item.kind === 'ginasio') return 'gym';
  if (item.kind === 'corpo') return 'corpo';
  if (item.kind === 'nutricao') return 'nutri';
  return 'rest';
}

function MacroRing({ grams, share, color, label }) {
  const R = 31, C = 2 * Math.PI * R; // 194.8
  return (
    <div className="wpc-macro-ring">
      <div className="wpc-macro-ring-svg-wrap">
        <svg width="68" height="68" viewBox="0 0 74 74">
          <circle cx="37" cy="37" r={R} fill="none" stroke="rgba(255,255,255,.09)" strokeWidth="5" />
          <circle cx="37" cy="37" r={R} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round"
            strokeDasharray={C} strokeDashoffset={C * (1 - share)} transform="rotate(-90 37 37)" />
        </svg>
        <div className="wpc-macro-ring-center">
          <span>{grams}</span><small>g</small>
        </div>
      </div>
      <div className="wpc-macro-ring-label">{label}</div>
    </div>
  );
}

/* Objetivos de macros do perfil (meta do atleta, não o realizado do dia —
   isso já existe noutro sítio via computeMacroAdherence, a partir de
   refeições REGISTADAS; aqui é só contexto de referência). share de
   energia (%) por macro — 4 kcal/g proteína e hidratos, 9 kcal/g gordura. */
function macroGoalShares(proteinGoal, carbsGoal, fatGoal) {
  const p = proteinGoal * 4, h = carbsGoal * 4, g = fatGoal * 9;
  const sum = p + h + g || 1;
  return { proteina: p / sum, hidratos: h / sum, gordura: g / sum, kcalFromMacros: Math.round(sum) };
}

/* `mealMacros` (coach_plan_items.meal_macros) é o cálculo real da Carol
   para ESTA sugestão — alimentos/gramas concretos por trás do texto
   generalizado, alinhados ao objetivo diário menos o já registado (ver
   MEAL_MACROS_SCHEMA_PROPERTIES/buildMealMacros em coach-chat/index.ts).
   Opcional e pode faltar (sugestões antigas, anteriores a 2026-09-05, ou
   quando o modelo não o preencheu/a validação falhou) — nesse caso cai
   no objetivo diário do perfil, o mesmo comportamento de antes desta
   funcionalidade. Histórico: uma 1ª tentativa no mesmo dia aninhava isto
   dentro de um OBJECT meal_suggestion à parte e isso partiu o chat
   inteiro (400 do Gemini) — esta forma usa campos irmãos, mais rasos,
   validados contra a API real antes do redeploy (specs/plano-de-treino.md). */
function MacroRings({ profile, mealMacros }) {
  const proteinGoal = mealMacros?.protein_g ?? (profile?.protein_goal || DEFAULT_PROTEIN_GOAL);
  const carbsGoal = mealMacros?.carbs_g ?? (profile?.carbs_goal || DEFAULT_CARBS_GOAL);
  const fatGoal = mealMacros?.fat_g ?? (profile?.fat_goal || DEFAULT_FAT_GOAL);
  const shares = macroGoalShares(proteinGoal, carbsGoal, fatGoal);
  // calorie_goal é anulável (migration make_goals_nullable) — sem ele (e
  // sem mealMacros.kcal), deriva das metas de macro em vez de cair no
  // default fixo, para o número de kcal nunca contradizer os três anéis.
  const calorieGoal = mealMacros?.kcal ?? (profile?.calorie_goal || shares.kcalFromMacros || DEFAULT_CALORIE_GOAL);
  // Sem totais (ex.: trocou-se só uma refeição do dia e a estimativa deixou
  // de bater certo com a lista), os números são os do objetivo — e o rótulo
  // tem de o dizer.
  const hasEstimate = mealMacros?.kcal != null;
  const label = hasEstimate ? 'Estimativa desta sugestão' : 'Objetivo diário de calorias';
  const legend = hasEstimate ? 'anel = % da energia desta sugestão' : 'anel = % da energia do objetivo diário';
  return (
    <>
      <div className="wpc-nutri-total">
        <div className="wpc-nutri-total-value">
          <span>{calorieGoal}</span><small>kcal</small>
        </div>
        <div className="wpc-nutri-total-label">{label}</div>
      </div>
      <div className="wpc-macro-rings">
        <MacroRing grams={proteinGoal} share={shares.proteina} color="var(--data-proteina-ink)" label="Proteína" />
        <MacroRing grams={carbsGoal} share={shares.hidratos} color="var(--data-hidratos-ink)" label="Hidratos" />
        <MacroRing grams={fatGoal} share={shares.gordura} color="var(--data-gordura-ink)" label="Gordura" />
      </div>
      <div className="wpc-nutri-ring-legend">{legend}</div>
    </>
  );
}

/* Um dia do plano. */
export function PlanDayCard({
  dateISO,
  dayNumber,
  items,
  isToday,
  isOverdue,
  onComplete,
  onCancel,
  profile,
  readOnly,
  expanded: controlledExpanded,
  onToggleExpand,
}) {
  const [localExpanded, setLocalExpanded] = useState(false);
  const isExpanded = controlledExpanded !== undefined ? controlledExpanded : localExpanded;

  // O nome da prova desse dia vem da agenda, não do item do plano — que só
  // sabe que é uma prova (training_type 'prova'), não qual.
  const raceEvents = useAppStore((st) => st.raceEvents);
  const raceName = raceNameForDate(raceEvents, dateISO);

  const d = new Date(dateISO + 'T00:00:00');
  const dayLabel = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

  // meal_macros pode vir válido sem meal_suggestion (dia de treino, texto
  // não obrigatório — ver a mesma condição na caixa expandida abaixo) — o
  // indicador da linha fechada tem de acompanhar, senão o atleta não sabe
  // que há sugestão nutricional sem abrir o dia.
  const hasMeal = diaTemSugestao(items);
  const empty = items.length === 0;

  // Um dia vazio não abre — não há detalhe nenhum por trás dele.
  const canExpand = !empty;

  const summary = empty
    ? 'Sem nada planeado'
    : items.map((i) => itemTitle(i, raceName)).join(' + ');

  const HeadIcon = empty ? Utensils : itemIcon(items[0]);
  const kindClass = empty ? 'empty' : itemKindClass(items[0]);

  const toggle = () => {
    if (canExpand) {
      if (onToggleExpand) {
        onToggleExpand(!isExpanded);
      } else {
        setLocalExpanded(e => !e);
      }
    }
  };

  return (
    <div className={`wpc-day-card ${kindClass} ${isToday ? 'is-today' : ''} ${isOverdue ? 'is-overdue' : ''}`}>
      <div className="wpc-day-content">
        <div className="wpc-day-header" onClick={toggle}>
          <div className="wpc-day-left">
            <div className={`wpc-icon-wrap ${kindClass}`}>
              <HeadIcon size={20} />
            </div>
            <div className="wpc-day-info">
              <h4 className="wpc-day-title">
                Dia {dayNumber} <span className="wpc-day-date">{dayLabel}</span>
                {isToday && <span className="wpc-today-tag">Hoje</span>}
                {isOverdue && <span className="wpc-overdue-tag"><Clock size={9} style={{ marginRight: 3, verticalAlign: '-1px' }} />Em atraso</span>}
              </h4>
              <p className="wpc-day-summary">{summary}</p>
            </div>
          </div>

          <div className="wpc-day-right">
            {hasMeal && (
              <span className="wpc-meal-indicator" title="Tem sugestão alimentar">
                <Utensils size={12} />
              </span>
            )}
            {canExpand && (
              <button
                type="button"
                aria-label={isExpanded ? `Fechar detalhes do dia ${dayNumber}` : `Ver detalhes do dia ${dayNumber}`}
                aria-expanded={isExpanded}
                className="tap-44 wpc-chevron"
                onClick={(e) => { e.stopPropagation(); toggle(); }}
              >
                {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
            )}
          </div>
        </div>

        {isExpanded && (
          <div className="wpc-day-details fade-in">
            {items.map(item => (
              <div key={item.id} className="wpc-detail-item">
                {items.length > 1 && (
                  <p className={`wpc-detail-title ${itemKindClass(item)}`}>{itemTitle(item, raceName)}</p>
                )}

                {(item.notes || item.kind !== 'descanso') && (
                  <div className="wpc-info-box">
                    {/* Os exercícios do treino de ginásio (prescription.blocks): nome, séries × reps
                        e objetivo — o que o atleta tem de fazer, não só a nota geral. */}
                    {item.kind === 'ginasio' && prescriptionExercises(item.prescription).length > 0 && (
                      <div style={{ marginBottom: '12px' }}>
                        <PrescriptionExercises prescription={item.prescription} testid="wpc-exercicios" />
                      </div>
                    )}
                    {item.notes && (
                      <div style={{ marginBottom: item.kind !== 'descanso' ? '12px' : 0 }}>
                        <div className={`wpc-info-box-header ${itemKindClass(item)}`}>
                          <StickyNote size={13} /> Instruções da Carol
                        </div>
                        <p className="wpc-info-box-text">{item.notes}</p>
                      </div>
                    )}
                    
                    {item.kind !== 'descanso' && (
                      <>
                        {!readOnly && item.status === 'pendente' && (
                          <div className="wpc-actions" style={{ marginTop: 0 }}>
                            <button onClick={() => onComplete(item)} className="wpc-btn wpc-btn-primary">
                              <Check size={14} /> Concluído
                            </button>
                            <button onClick={() => onCancel(item)} className="wpc-btn wpc-btn-secondary">
                              <XIcon size={14} /> Cancelado
                            </button>
                          </div>
                        )}
                        
                        {item.status === 'concluido' && (
                          <div className="wpc-pill-status success">
                            <Check size={14} /> Concluído{item.actual_date && item.actual_date !== item.planned_date ? ` a ${item.actual_date}` : ''}
                          </div>
                        )}
                        {item.status === 'concluido' && <PlannedVsDone item={item} />}
                        {item.status === 'cancelado' && (
                          <div className="wpc-pill-status danger">
                            <XIcon size={14} /> Cancelado
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* meal_macros é opcional e pode vir preenchido sem
                    meal_suggestion (só dias de descanso exigem
                    meal_suggestion/notes na Edge Function — ver
                    coach-chat/index.ts) — não esconder macros válidos só
                    porque o texto corrido ficou vazio. */}
                {(item.meal_suggestion || item.meal_macros) && (
                  <div className="wpc-info-box" style={{ marginTop: '12px' }}>
                    <details className="wpc-info-box-details">
                      <summary className="wpc-info-box-header nutri" style={{ cursor: 'pointer', outline: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Salad size={14} /> Sugestão alimentar e nutricional
                        </div>
                        <ChevronDown size={14} className="details-chevron" />
                      </summary>

                      {/* Anéis mostram os números REAIS da sugestão (item.
                          meal_macros — cálculo da Carol a partir de
                          alimentos/gramas concretos, alinhado ao objetivo
                          diário menos o já registado nesse dia). Sem isso
                          (sugestões anteriores a 2026-09-05, ou validação
                          do modelo falhou), cai no objetivo do perfil —
                          ver MacroRings. */}
                      <div className="wpc-nutri-body">
                        <MacroRings profile={profile} mealMacros={item.meal_macros} />
                      </div>

                      {item.meal_macros?.items?.length > 0 ? (
                        <div className="wpc-nutri-meals mt-2">
                          {item.meal_macros.items.map((r, idx) => {
                            const Icon = MEAL_ICON_BY_TIPO[r.tipo];
                            const principal = ['pequeno-almoco', 'almoco', 'jantar'].includes(r.tipo);
                            return (
                              <div className="wpc-nutri-meal-row" key={`${r.tipo}-${idx}`}>
                                <span className={`wpc-nutri-meal-icon ${principal ? 'is-main' : ''}`}>
                                  {Icon && <Icon size={18} />}
                                </span>
                                <div>
                                  <div className="wpc-nutri-meal-name">{MEAL_LABEL_BY_TIPO[r.tipo] || r.tipo}</div>
                                  <p className="wpc-nutri-meal-text">{r.texto}</p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        // Sugestão sem estrutura (antiga, ou a Carol não
                        // conseguiu calcular macros válidos) — cai no texto
                        // corrido de sempre. Sem "text-slate-700"/"text-sm"/
                        // "font-normal" do Tailwind aqui: competiam em
                        // especificidade com a cor clara de .wpc-info-box-text
                        // (tema escuro) e venciam por virem depois no CSS
                        // compilado, deixando o texto quase invisível.
                        <div className="wpc-info-box-text mt-2" style={{ whiteSpace: 'pre-wrap' }}>
                          <CoachText>{item.meal_suggestion}</CoachText>
                        </div>
                      )}
                    </details>
                  </div>
                )}

              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const dia = (v) => (v ? String(v).slice(0, 10) : null);

/* ── Até onde o plano já está escrito (pedido 2026-09-26) ───────────────────
   Um dia vazio dentro do plano aceite dizia "Sem plano" e trazia um convite
   para a Carol o planear — também a quarta que ela deixou livre de
   propósito, a meio da "semana 3 de 8". Mas o plano de uma prova vai até ao
   dia dela e os treinos entram por tranches (specs/plano-vinculado-a-
   prova.md, §5 ponto 3: ela escreve as próximas 1-2 semanas e detalha o
   resto à medida que chega). Por isso um dia vazio ANTES do último dia
   que o plano já decidiu é decisão dela ("Sem treino"); DEPOIS dele, está
   por escrever ("Por planear").

   O último dia decidido é o último com um treino ou um descanso, de
   qualquer estado — as refeições sugeridas sozinhas não decidem o treino
   de ninguém. Com os planos à mão, um plano de treino sem prova conta como
   escrito até ao fim do período: esse escreve-se inteiro de uma vez (um
   período maior do que 14 dias encurta-se, não se deixa a meio), e os
   dias vazios do fim são folgas dela, não dias por escrever. Um plano que
   perdeu a prova (race_lost_at) continua a ser um plano por tranches.
   Na dúvida, fica mais cedo "Sem treino" do que um convite para planear o
   que ela já planeou. */
export function planeadoAte(items, plans = null) {
  let ate = null;
  const empurra = (d) => { if (d && (!ate || d > ate)) ate = d; };
  (items || []).forEach((it) => {
    // O item da prova entra no plano logo na primeira tranche, no dia da
    // prova (coach-chat): não conta como dia já decidido, senão o "Por
    // planear" nunca aparecia num plano de prova.
    if (!it || isMealOnlyItem(it) || isRacePlanItem(it)) return;
    empurra(dia(it.planned_date));
    if (it.status === 'concluido') empurra(dia(it.actual_date));
  });
  if (Array.isArray(plans)) {
    const comTreino = new Set((items || []).filter((it) => it && (it.kind === 'corrida' || it.kind === 'ginasio')).map((it) => it.plan_id));
    plans.forEach((p) => {
      if (p && p.status === 'aceite' && !p.race_id && !p.race_lost_at && comTreino.has(p.id)) empurra(dia(p.period_end));
    });
  }
  return ate;
}

/* Um cancelado fora do período do seu plano não é um treino que o atleta
   cancelou: é o sistema a arrumar — o bloco antigo que fechou na véspera de
   um novo (planAcceptance.js, closeOldBlock) ou uma prova antecipada
   (migration plan_race_binding). Ficava no dia como "Cancelado", a
   vermelho, ao lado do plano novo (pedido 2026-09-26). Só se sabe com os
   planos à mão; sem eles, o item fica. */
function arrumadoPeloSistema(it, planoPorId) {
  if (!planoPorId || it.status !== 'cancelado') return false;
  const p = planoPorId.get(it.plan_id);
  const inicio = dia(p?.period_start);
  const fim = dia(p?.period_end);
  const d = dia(it.planned_date);
  if (!inicio || !fim || !d) return false;
  return d < inicio || d > fim;
}

/* O dia ainda está por escrever? Conta-se pelo plano que o cobre, e não pelo
   último dia escrito de todos os planos juntos (revisão de 2026-09-26): com
   um plano aceite mais à frente — a semana de recuperação depois da prova,
   já aceite noutro bloco, ou um bloco a seguir a este —, o "último dia"
   passava para lá do plano de agora, e os dias que ela ainda não escreveu
   ficavam todos "Sem treino", sem convite para os planear. Um dia que
   nenhum plano aceite cobre — o hoje antes de um plano que começa amanhã,
   ou o amanhã depois do fim dele, no cartão de hoje — fica pela conta de
   todos juntos, como dantes: antes do plano, "Sem treino"; depois dele,
   por planear. Sem os planos à mão, é essa conta para todos os dias. */
function porEscrever(items, plans) {
  const ateTodos = planeadoAte(items, plans);
  const pelaContaDeTodos = (d) => !ateTodos || d > ateTodos;
  if (!Array.isArray(plans)) return pelaContaDeTodos;
  const aceites = plans.filter((p) => p && p.status === 'aceite');
  const ateDe = new Map(aceites.map((p) => [p.id, planeadoAte(items.filter((it) => it.plan_id === p.id), [p])]));
  return (d) => {
    const cobrem = aceites.filter((p) => dia(p.period_start) <= d && d <= dia(p.period_end));
    if (cobrem.length === 0) return pelaContaDeTodos(d);
    return cobrem.every((p) => { const ate = ateDe.get(p.id); return !ate || d > ate; });
  };
}

/* Constrói os dias do plano a partir de `from`, ao longo de `horizon` dias.
   Cada dia inclui dayNumber (1-indexed) para a numeração "Dia N", e
   `porPlanear` — vazio, de hoje em diante, e depois do último dia que o
   plano dele já decidiu (ver planeadoAte e porEscrever). Um dia que já
   passou nunca está "por planear": ninguém planeia ontem.
   `plans` (opcional) são os planos dos itens: com eles, os cancelados que
   o sistema arrumou saem, e um plano sem prova conta como escrito até ao
   fim. `today` (opcional) é o hoje de quem chama, para o ecrã e os dias
   dizerem o mesmo. */
export function buildPlanDays(items, from = todayISO(), horizon = PLAN_HORIZON_DAYS, { plans = null, today = todayISO() } = {}) {
  const days = [];
  const planoPorId = Array.isArray(plans) ? new Map(plans.filter(Boolean).map((p) => [p.id, p])) : null;
  const visiveis = (items || []).filter((it) => it && !arrumadoPeloSistema(it, planoPorId));
  const aEscrever = porEscrever(visiveis, plans);
  for (let i = 0; i < horizon; i++) {
    const dateISO = addDaysISO(from, i);
    const dayItems = visiveis
      .filter(it => (it.status === 'concluido' ? (it.actual_date || it.planned_date) : it.planned_date) === dateISO)
      .sort((a, b) => a.kind.localeCompare(b.kind));
    days.push({
      dateISO,
      dayNumber: i + 1,
      isToday: dateISO === today,
      isOverdue: dateISO < today && dayItems.some(it => it.kind !== 'descanso' && it.status === 'pendente'),
      porPlanear: dayItems.length === 0 && dateISO >= today && aEscrever(dateISO),
      items: dayItems,
    });
  }
  return days;
}

/* Proposta ainda por aceitar, em carrossel. Nenhum ecrã a usa hoje: a
   proposta do chat abre em PlanProposalBottomSheet (Coach/), que monta os
   PlanDayCard e o aviso das refeições diretamente — uma mudança feita só
   aqui não chega ao atleta (revisão de 2026-09-26). */
export function PlanProposalCard({ plan, items, onRespond }) {
  const its = useMemo(() => items.filter(i => i.plan_id === plan.id), [items, plan.id]);
  const days = useMemo(
    () => buildPlanDays(its, plan.period_start, diffDaysISO(plan.period_start, plan.period_end) + 1).filter(d => d.items.length > 0),
    [its, plan.period_start, plan.period_end],
  );
  const hasMeal = useMemo(() => days.some((d) => diaTemSugestao(d.items)), [days]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const scrollRef = useRef(null);
  const { handleScroll, handleTouchMove, scrollTo } = useCarouselHaptics(
    scrollRef,
    days.length,
    currentIndex,
    setCurrentIndex
  );

  return (
    <div className="flex flex-col gap-3">

      
      <div className="wpc-card">
        <div className="wpc-glow-coach"></div>
        <div className="wpc-content">
          <h2 className="wpc-proposal-title">A Carol propôs um plano</h2>
          {plan.summary && <p className="wpc-proposal-summary">{plan.summary}</p>}

          <div 
            className="wpc-carousel"
            ref={scrollRef}
            onScroll={handleScroll}
            onTouchMove={handleTouchMove}
            style={{ scrollBehavior: 'smooth' }}
          >
            {days.map(day => (
              <PlanDayCard key={day.dateISO} dateISO={day.dateISO} dayNumber={day.dayNumber} items={day.items} isToday={false} isOverdue={false} readOnly />
            ))}
          </div>

          {hasMeal && <DisclaimerNutricional />}

          <div className="wpc-actions" style={{ marginTop: '16px' }}>
            <button onClick={() => onRespond(plan.id, true)} className="wpc-btn wpc-btn-primary">
              <Check size={15} /> Aceitar
            </button>
            <button onClick={() => onRespond(plan.id, false)} className="wpc-btn wpc-btn-secondary">
              <XIcon size={15} /> Recusar
            </button>
          </div>
          
          <div style={{ height: '32px' }} className="shrink-0" />
        </div>
        
        {days.length > 1 && (
          <div className="absolute bottom-4 left-0 right-0 flex justify-center pointer-events-none">
            <div className="flex items-center gap-1.5 pointer-events-auto bg-[var(--surface-strong)] border border-[var(--border-faint)] shadow-sm px-2 py-1.5 rounded-full backdrop-blur-md">
              <CarouselDots count={days.length} currentIndex={currentIndex} onSelect={scrollTo} ariaLabelPrefix="Ver dia" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* O cartão "Plano de N dias" do Início (o export por omissão deste ficheiro)
   saiu a 2026-10-05: já ninguém o importava — o Início usa o DayPlanCard e o
   ecrã do plano o PlanoScreen — e era o último sítio com um "Adaptar Plano"
   fora da convenção dos botões da Carol. Ficam as peças que os outros usam
   (PlanDayCard, PlanProposalCard, buildPlanDays, computeAcceptedWindow…). */
