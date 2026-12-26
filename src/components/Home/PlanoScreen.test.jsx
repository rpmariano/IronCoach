import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO, addDaysISO } from '../../lib/utils';
import PlanoScreen, { convitePlanear, pedidoPlanear, propostaNoChat } from './PlanoScreen';
import { expectCarolVoice } from '../../test/carolVoice';
import { usePlanoScreenStore } from '../../store/planoScreenStore';

/* "O plano" — o ecrã cheio que herdou o trabalho do carrossel que vivia
   dentro de "O que faço hoje": o plano acordado dia a dia, agrupado por
   semana, com o resumo da semana em curso e a porta para a conversa com a
   Carol (que continua a ser o único sítio onde o plano muda). */

const today = todayISO();
// A janela do teste é exatamente a semana ISO em curso, para as contas do
// resumo ("sessões feitas", "km esta semana") não dependerem do dia em que
// os testes correm.
const monday = (() => {
  const d = new Date(`${today}T00:00:00Z`);
  return addDaysISO(today, -((d.getUTCDay() + 6) % 7));
})();
const sunday = addDaysISO(monday, 6);
// Um dia da mesma semana que nunca é hoje (hoje pode ser segunda-feira).
const outroDia = today === monday ? addDaysISO(monday, 1) : monday;

const plan = { id: 'p1', status: 'aceite', period_start: monday, period_end: sunday };

const feito = { id: 'i1', plan_id: 'p1', planned_date: outroDia, kind: 'corrida', training_type: 'regenerativo', target_distance_km: 6, status: 'concluido', notes: '6 km bem lentos, sem pressa nenhuma.' };
const hoje = {
  id: 'i2', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'intervalos', target_distance_km: 8, status: 'pendente',
  notes: '8×400 m a 4:15/km, 90 s de trote entre séries.',
  meal_macros: { kcal: 2300, items: [{ tipo: 'almoco', texto: 'Atum com grão-de-bico' }] },
};

// A segunda-feira da semana de uma data qualquer — igual à do componente.
const weekStartOf = (dateISO) => {
  const d = new Date(`${dateISO}T00:00:00Z`);
  return addDaysISO(dateISO, -((d.getUTCDay() + 6) % 7));
};

/* Os testes correm em qualquer dia da semana, e "amanhã" tanto pode cair
   na semana em curso (aberta) como na seguinte (fechada). Este ajudante
   garante que a semana do dia em causa está aberta, sem presumir qual é. */
const abrirSemanaDe = (dateISO) => {
  const cabecalho = screen.getByTestId(`plano-semana-${weekStartOf(dateISO)}`);
  if (cabecalho.getAttribute('aria-expanded') === 'false') fireEvent.click(cabecalho);
};

let setActiveTab;
let setCoachIntent;
let onClose;

const setup = (state = {}) => {
  setActiveTab = vi.fn();
  setCoachIntent = vi.fn();
  onClose = vi.fn();
  useAppStore.setState({
    coachPlans: [plan], coachPlanItems: [feito, hoje], raceEvents: [],
    // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
    loadedSlices: { training: true },
    setActiveTab, setCoachIntent, ...state,
  });
  return render(<PlanoScreen onClose={onClose} />);
};

describe('PlanoScreen', () => {
  beforeEach(() => {
    useAppStore.setState({ coachPlans: [], coachPlanItems: [], raceEvents: [] });
  });

  it('o cabeçalho diz o período e a prova a que o plano leva, e volta para trás', () => {
    setup({
      coachPlans: [{ ...plan, race_id: 'r1' }],
      raceEvents: [{ id: 'r1', date: sunday, name: 'Corrida do Tejo', status: 'agendada' }],
    });
    expect(screen.getByText('O plano')).toBeInTheDocument();
    // Pelo nome, sem artigo (pedido 2026-09-26): "para a" dava "para a Trail do Sicó".
    expect(screen.getByTestId('plano-screen')).toHaveTextContent('Corrida do Tejo');
    expect(screen.getByTestId('plano-screen')).not.toHaveTextContent('para a');
    fireEvent.click(screen.getByLabelText('Voltar'));
    expect(onClose).toHaveBeenCalled();
  });

  /* A prova do cabeçalho é a do plano (race_id), não a primeira da agenda que
     cai dentro da janela (pedido 2026-09-26). */
  it('o cabeçalho diz a prova do plano, não uma prova de treino que caia a meio', () => {
    setup({
      coachPlans: [{ ...plan, race_id: 'porto' }],
      raceEvents: [
        { id: 'lisboa', date: outroDia, name: 'Meia de Lisboa', status: 'agendada' },
        { id: 'porto', date: sunday, name: 'Maratona do Porto', status: 'agendada' },
      ],
    });
    expect(document.querySelector('.v2-plano-sub')).toHaveTextContent('Maratona do Porto');
    expect(document.querySelector('.v2-plano-sub')).not.toHaveTextContent('Meia de Lisboa');
  });

  it('um plano sem prova não ganha a prova de ninguém', () => {
    setup({ raceEvents: [{ id: 'r1', date: sunday, name: 'Trail do Sicó', status: 'agendada' }] });
    expect(document.querySelector('.v2-plano-sub')).not.toHaveTextContent('Trail do Sicó');
  });

  // 19.ª crítica, A1-7: a «semana» conta as da lista (de segunda a domingo), não blocos de 7 dias.
  it('a semana do resumo é a da lista: um plano que começou num domingo', () => {
    const inicio = addDaysISO(monday, -8);
    const antigo = { id: 'i0', plan_id: 'p1', planned_date: inicio, kind: 'corrida', training_type: 'regenerativo', target_distance_km: 5, status: 'concluido' };
    setup({ coachPlans: [{ ...plan, period_start: inicio }], coachPlanItems: [antigo, feito, hoje] });
    expect(document.querySelectorAll('.v2-plano-week')).toHaveLength(3);
    expect(screen.getByTestId('plano-semana')).toHaveTextContent('3/3');
  });

  /* Revisão de 3d4bf6bc: com os treinos falhados, a corrida feita hoje parecia por fazer e o plano dizia 0/3; com os
     itens falhados, «Vamos planear estes dias» era falso. O que não se sabe fica de fora. */
  it('treinos falhados: sem contagens, sem estados e sem «Registar»; itens falhados: sem «Vamos planear»', () => {
    const { unmount } = setup({ dataPending: false, failedSlices: { training: true } });
    expect(screen.queryByTestId('plano-sessoes')).toBeNull();
    expect(screen.queryByTestId('plano-km')).toBeNull();
    expect(screen.getByTestId('plano-screen').textContent).not.toMatch(/do plano\b.*\d\/\d|\d\/\d do plano|Por registar/);
    abrirSemanaDe(today);
    expect(screen.queryByTestId(`plano-registar-${hoje.id}`)).toBeNull();
    unmount();
    const amanha = addDaysISO(today, 1);
    const curto = { id: 'p1', status: 'aceite', race_id: 'r1', period_start: today, period_end: addDaysISO(today, 2) };
    setup({ coachPlans: [curto], coachPlanItems: [hoje], dataPending: false, failedSlices: { coachPlanItems: true } });
    abrirSemanaDe(amanha);
    expect(screen.queryByTestId(`plano-pedir-${amanha}`)).toBeNull();
    expect(screen.getByTestId('plano-screen')).not.toHaveTextContent('Vamos planear');
    useAppStore.setState({ failedSlices: {} });
  });

  // Revisão de c4295d30: com os itens nunca lidos, os dias vazios não são «Por planear» (nem «Sem treino»).
  /* Revisão de aa1aa603: presos sem falhar (dataPending desligado e nada carregado), o sliceKnown dava os treinos como
     conhecidos e voltava a contar «0/3» e a pôr «Registar». E o que se sabe feito continua «Feito». */
  it('treinos presos: sem contagens nem «Registar», e o item concluído continua «Feito»', () => {
    setup({ dataPending: false, loadedSlices: {}, failedSlices: {}, readSlices: {} });
    expect(screen.queryByTestId('plano-sessoes')).toBeNull();
    expect(screen.queryByTestId('plano-km')).toBeNull();
    abrirSemanaDe(today);
    expect(screen.queryByTestId(`plano-registar-${hoje.id}`)).toBeNull();
    abrirSemanaDe(outroDia);
    expect(screen.getByTestId(`plano-dia-${outroDia}`)).toHaveTextContent('Feito');
  });

  it('itens nunca lidos: sem «Por planear» nem «Sem treino»; o contrário, lidos, «Por planear»', () => {
    const amanha = addDaysISO(today, 1);
    const curto = { id: 'p1', status: 'aceite', race_id: 'r1', period_start: today, period_end: addDaysISO(today, 2) };
    const { unmount } = setup({ coachPlans: [curto], coachPlanItems: [hoje], dataPending: false, failedSlices: { coachPlanItems: true } });
    abrirSemanaDe(amanha);
    expect(screen.getByTestId('plano-screen').textContent).not.toMatch(/Por planear|Sem treino\b/);
    unmount();
    useAppStore.setState({ failedSlices: {} });
    setup({ coachPlans: [curto], coachPlanItems: [hoje], dataPending: false, failedSlices: {} });
    abrirSemanaDe(amanha);
    expect(screen.getByTestId(`plano-dia-${amanha}`)).toHaveTextContent('Por planear');
  });

  // Revisão de c4295d30: lidos nesta conta e com a releitura falhada, as contagens ficam.
  it('treinos lidos nesta conta e releitura falhada: as contagens e os «Registar» ficam', () => {
    setup({ dataPending: false, readSlices: { training: true, coachPlanItems: true }, failedSlices: { training: true, coachPlanItems: true } });
    expect(screen.getByTestId('plano-sessoes')).toHaveTextContent('1/2');
    useAppStore.setState({ failedSlices: {}, readSlices: {} });
  });

  it('o resumo conta as sessões e os quilómetros já dados desta semana', () => {
    setup();
    expect(screen.getByTestId('plano-sessoes')).toHaveTextContent('1/2');
    expect(screen.getByTestId('plano-km')).toHaveTextContent('6 km');
    expect(screen.getByTestId('plano-semana')).toHaveTextContent('1/1');
  });

  /* Quando está errado: os km do resumo eram sempre o ALVO do plano, nunca
     o que a corrida ligada diz de facto — 14 km reais contra um alvo de
     10 km só contava 10 (pedido 2026-09-26). */
  it('os km do resumo são os da corrida ligada, não o alvo, quando diferem', () => {
    const feitoComCorrida = { ...feito, id: 'i3', target_distance_km: 10, completed_run_id: 'run-1' };
    setup({ coachPlanItems: [feitoComCorrida, hoje], runs: [{ id: 'run-1', distance_km: 14 }] });
    expect(screen.getByTestId('plano-km')).toHaveTextContent('14 km');
  });

  it('sem corrida ligada ao treino feito, os km do resumo caem no alvo do plano', () => {
    setup({ runs: [{ id: 'run-outro', distance_km: 99 }] });
    expect(screen.getByTestId('plano-km')).toHaveTextContent('6 km');
  });

  /* 8.ª crítica, P2: o rótulo diz de que km se trata, e a linha do dia da prova mostra a prova. */
  it('os km do resumo dizem-se do plano', () => {
    setup();
    expect(screen.getByTestId('plano-km').parentElement).toHaveTextContent('6 kmdo plano');
  });

  it('no dia da prova com uma rodagem no plano: a prova, o treino e o «Tirar a rodagem»', async () => {
    const cancelPlanItem = vi.fn(() => Promise.resolve(true));
    setup({
      cancelPlanItem,
      coachPlanItems: [{ id: 'longo', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'longo', target_distance_km: 18, status: 'pendente' }],
      raceEvents: [{ id: 'r1', date: today, name: 'Corrida do Tejo', status: 'agendada', distance_km: 10, start_time: '23:59' }],
    });
    const dia = screen.getByTestId(`plano-dia-${today}`);
    expect(dia.querySelector('.v2-plano-day-t')).toHaveTextContent('Prova · Corrida do Tejo · 10 km');
    expect(dia).toHaveTextContent(/O plano ainda tem neste dia: .*18 km/);
    expect(dia.querySelector('.v2-plano-pill')).toHaveTextContent('Prova');
    fireEvent.click(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' }));
    expect(cancelPlanItem).toHaveBeenCalledWith('longo');
  });

  it('cada dia leva o treino, a instrução da Carol e o estado', () => {
    setup();
    expect(screen.getByText('Esta semana')).toBeInTheDocument();
    const diaDeHoje = screen.getByTestId(`plano-dia-${today}`);
    expect(diaDeHoje).toHaveTextContent('Intervalos · 8 km');
    expect(diaDeHoje).toHaveTextContent('8×400 m a 4:15/km, 90 s de trote entre séries.');
    expect(diaDeHoje).toHaveTextContent('Hoje');
    const diaFeito = screen.getByTestId(`plano-dia-${outroDia}`);
    expect(diaFeito).toHaveTextContent('Regenerativo · 6 km');
    expect(diaFeito).toHaveTextContent('Feito');
  });

  // 19.ª crítica, P2: um ginásio fora do plano e o treino do plano por registar davam «0 de 1 feito».
  it('nada do plano feito, com um treino fora dele: «Por registar»', () => {
    setDesignV2(true);
    const ontem = addDaysISO(today, -1);
    setup({
      coachPlans: [{ ...plan, period_start: addDaysISO(today, -7), period_end: addDaysISO(today, 7) }],
      coachPlanItems: [{ ...feito, planned_date: ontem, status: 'pendente' }],
      runs: [], gymSessions: [{ id: 'gx', date: ontem, categories: ['Pernas'] }], openCreationMode: 'plano',
    });
    abrirSemanaDe(ontem);
    const dia = screen.getByTestId(`plano-dia-${ontem}`);
    expect(dia).toHaveTextContent('Por registar');
    expect(dia).not.toHaveTextContent(/0 de 1/);
  });

  // 9.ª crítica, P2: o mesmo estado da faixa e do Calendário, e o «Registar» em cada treino por registar.
  it('um feito e outro por registar: «1 de 2 feitos» e o «Registar» só do que falta, que volta ao plano', () => {
    setDesignV2(true);
    const ontem = addDaysISO(today, -1);
    setup({
      coachPlans: [{ ...plan, period_start: addDaysISO(today, -7), period_end: addDaysISO(today, 7) }],
      coachPlanItems: [{ ...feito, planned_date: ontem, status: 'pendente' }, { id: 'g1', plan_id: 'p1', planned_date: ontem, kind: 'ginasio', categories: ['Pernas'], status: 'pendente' }],
      runs: [{ id: 'r1', date: ontem, distance_km: 6 }], gymSessions: [], openCreationMode: 'plano',
    });
    abrirSemanaDe(ontem);
    const dia = screen.getByTestId(`plano-dia-${ontem}`);
    expect(dia).toHaveTextContent('1 de 2 feitos');
    expect(screen.getByTestId(`plano-semana-${weekStartOf(ontem)}`)).toHaveTextContent('1/2 do plano');
    expect(screen.queryByTestId('plano-registar-i1')).toBeNull();
    fireEvent.click(screen.getByTestId('plano-registar-g1'));
    expect(useAppStore.getState()).toMatchObject({ openCreationMode: 'workout', planItemPrefill: { id: 'g1' } });
    useAppStore.getState().closeCreationV2();
    expect(useAppStore.getState().openCreationMode).toBe('plano');
    useAppStore.setState({ openCreationMode: null, planItemPrefill: null, runs: [] });
  });

  it('as refeições sugeridas abrem a persiana DESSE dia', () => {
    setup();
    expect(screen.queryByTestId(`plano-refeicoes-${outroDia}`)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`plano-refeicoes-${today}`));
    const persiana = screen.getByTestId('meal-sheet');
    expect(persiana).toHaveTextContent('Atum com grão-de-bico');
    expect(persiana).toHaveTextContent('2300');
  });

  it('"Adaptar o plano com a Carol" fecha o ecrã e entra no chat com a intenção', () => {
    setup();
    fireEvent.click(screen.getByTestId('plano-adaptar'));
    expect(setCoachIntent).toHaveBeenCalledWith('adapt_plan');
    expect(onClose).toHaveBeenCalled();
    expect(setActiveTab).toHaveBeenCalledWith('coach');
  });

  /* Um plano de várias semanas abria com dezenas de linhas de dias e a
     semana em curso perdida no meio. Fechadas por omissão, menos a de hoje. */
  it('só a semana em curso abre; as outras ficam fechadas até serem tocadas', () => {
    const proximaSegunda = addDaysISO(monday, 7);
    const longo = { id: 'p1', status: 'aceite', period_start: monday, period_end: addDaysISO(proximaSegunda, 6) };
    const amanhaNaProxima = { id: 'i3', plan_id: 'p1', planned_date: proximaSegunda, kind: 'corrida', training_type: 'longo', target_distance_km: 14, status: 'pendente' };
    setup({ coachPlans: [longo], coachPlanItems: [feito, hoje, amanhaNaProxima] });

    // A semana de hoje está aberta: os dias dela veem-se.
    expect(screen.getByTestId(`plano-dia-${today}`)).toBeInTheDocument();
    // A seguinte está fechada: o cabeçalho existe, os dias não.
    const cabecalho = screen.getByTestId(`plano-semana-${proximaSegunda}`);
    expect(cabecalho).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId(`plano-dia-${proximaSegunda}`)).not.toBeInTheDocument();
    // E o resumo diz o que lá está sem ser preciso abrir.
    expect(cabecalho).toHaveTextContent('0/1 do plano');

    fireEvent.click(cabecalho);
    expect(cabecalho).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId(`plano-dia-${proximaSegunda}`)).toBeInTheDocument();

    // E volta a fechar.
    fireEvent.click(cabecalho);
    expect(screen.queryByTestId(`plano-dia-${proximaSegunda}`)).not.toBeInTheDocument();
  });

  /* Um dia sem NENHUMA linha não é descanso a sério — a Carol não escreve
     linhas para dias sem nada a dizer, e a lista fabrica-os. Mas também não
     é "Sem plano" (pedido 2026-09-26): depois do último dia que o plano de
     uma prova já decidiu, está "Por planear", e é aí que ela convida. */
  it('depois do último dia escrito, os dias estão "Por planear" e o convite fica no primeiro', () => {
    // Plano para uma prova (escreve-se por tranches), com treino só hoje.
    const amanha = addDaysISO(today, 1);
    const depois = addDaysISO(today, 2);
    const curto = { id: 'p1', status: 'aceite', race_id: 'r1', period_start: today, period_end: depois };
    setup({ coachPlans: [curto], coachPlanItems: [hoje] });
    abrirSemanaDe(amanha);
    abrirSemanaDe(depois);

    expect(screen.getByTestId(`plano-dia-${amanha}`)).toHaveTextContent('Por planear');
    expect(screen.getByTestId(`plano-dia-${depois}`)).toHaveTextContent('Por planear');
    expect(screen.getByTestId('plano-screen')).not.toHaveTextContent('Sem plano');

    // O convite aparece só no primeiro dia do bloco vazio, não em todos, e
    // no plural só quando são vários.
    expect(screen.getByTestId(`plano-pedir-${amanha}`)).toHaveTextContent('Vamos planear estes dias');
    expect(screen.queryByTestId(`plano-pedir-${depois}`)).not.toBeInTheDocument();

    // O pedido entra no chat como dele, com os dias (o `say`): ela propõe o
    // plano desses dias, e não abre a falar de um desvio que a app não
    // detetou (revisão de 2026-09-26 — era o canal plan_divergence).
    fireEvent.click(screen.getByTestId(`plano-pedir-${amanha}`));
    expect(setCoachIntent).toHaveBeenCalledTimes(1);
    const intent = setCoachIntent.mock.calls[0][0];
    expect(intent.kind).toBe('say');
    expect(intent.divergence).toBeUndefined();
    expect(intent.text).toMatch(/^Vamos planear os dias de \d{1,2} de [a-zç]+ a \d{1,2} de [a-zç]+\.$/);
    expect(setActiveTab).toHaveBeenCalledWith('coach');
  });

  it('o convite fala com a voz dela: sem exclamação, sem "talvez", sem se nomear', () => {
    [1, 2, 7].forEach((n) => expectCarolVoice(convitePlanear(n)));
    expect(convitePlanear(1)).toBe('Vamos planear este dia');
    expect(convitePlanear(3)).toBe('Vamos planear estes dias');
  });

  // O que entra no chat, como dele, quando toca no convite (revisão de 2026-09-26).
  it('o pedido que entra no chat diz os dias por extenso, no singular e no plural', () => {
    expect(pedidoPlanear('2026-09-30', '2026-09-30')).toBe('Vamos planear o dia 30 de setembro.');
    expect(pedidoPlanear('2026-09-30')).toBe('Vamos planear o dia 30 de setembro.');
    expect(pedidoPlanear('2026-09-30', '2026-10-17')).toBe('Vamos planear os dias de 30 de setembro a 17 de outubro.');
  });

  it('um só dia por planear: o convite no singular', () => {
    const amanha = addDaysISO(today, 1);
    const curto = { id: 'p1', status: 'aceite', race_id: 'r1', period_start: today, period_end: amanha };
    setup({ coachPlans: [curto], coachPlanItems: [hoje] });
    abrirSemanaDe(amanha);
    expect(screen.getByTestId(`plano-pedir-${amanha}`)).toHaveTextContent('Vamos planear este dia');
    fireEvent.click(screen.getByTestId(`plano-pedir-${amanha}`));
    expect(setCoachIntent.mock.calls[0][0]).toEqual({ kind: 'say', text: expect.stringMatching(/^Vamos planear o dia \d{1,2} de [a-zç]+\.$/) });
  });

  /* A quarta deixada livre de propósito a meio do plano: ela não se oferece
     para planear um dia que deixou vazio (pedido 2026-09-26). */
  it('um dia livre a meio do plano diz "Sem treino", sem convite', () => {
    const amanha = addDaysISO(today, 1);
    const depois = addDaysISO(today, 2);
    const plano3 = { id: 'p1', status: 'aceite', race_id: 'r1', period_start: today, period_end: depois };
    const longo = { id: 'i7', plan_id: 'p1', planned_date: depois, kind: 'corrida', training_type: 'longo', target_distance_km: 14, status: 'pendente' };
    setup({ coachPlans: [plano3], coachPlanItems: [hoje, longo] });
    abrirSemanaDe(amanha);
    expect(screen.getByTestId(`plano-dia-${amanha}`)).toHaveTextContent('Sem treino');
    expect(screen.queryByTestId(`plano-pedir-${amanha}`)).not.toBeInTheDocument();
    expect(screen.getByTestId('plano-screen')).not.toHaveTextContent('Por planear');
  });

  it('um plano sem prova escreve-se inteiro: os dias vazios do fim não são convite', () => {
    const amanha = addDaysISO(today, 1);
    const curto = { id: 'p1', status: 'aceite', period_start: today, period_end: amanha };
    setup({ coachPlans: [curto], coachPlanItems: [hoje] });
    abrirSemanaDe(amanha);
    expect(screen.getByTestId(`plano-dia-${amanha}`)).toHaveTextContent('Sem treino');
    expect(screen.queryByTestId(`plano-pedir-${amanha}`)).not.toBeInTheDocument();
  });

  /* Um bloco novo aceite a meio do antigo (planAcceptance.js): o antigo fecha
     na véspera e os treinos dele dali em diante ficam cancelados. O dia
     juntava o velho ao novo e contava-os aos dois (pedido 2026-09-26). */
  it('bloco novo a meio do antigo: o dia mostra só o treino do novo, e as contas também', () => {
    const ontem = addDaysISO(today, -1);
    const antigo = { id: 'old', status: 'aceite', period_start: addDaysISO(today, -6), period_end: ontem };
    const novo = { id: 'new', status: 'aceite', race_id: 'r1', period_start: today, period_end: addDaysISO(today, 6) };
    const velhoHoje = { id: 'o1', plan_id: 'old', planned_date: today, kind: 'corrida', training_type: 'intervalos', target_distance_km: 8, status: 'cancelado', notes: 'Séries do bloco antigo.' };
    const novoHoje = { id: 'n1', plan_id: 'new', planned_date: today, kind: 'corrida', training_type: 'longo', target_distance_km: 12, status: 'concluido' };
    setup({ coachPlans: [antigo, novo], coachPlanItems: [velhoHoje, novoHoje] });
    const dia = screen.getByTestId(`plano-dia-${today}`);
    expect(dia).toHaveTextContent('Rodagem longa · 12 km');
    expect(dia).not.toHaveTextContent('Intervalos');
    expect(dia).not.toHaveTextContent('Séries do bloco antigo.');
    expect(dia).not.toHaveTextContent('Cancelado');
    expect(screen.getByTestId(`plano-semana-${weekStartOf(today)}`)).not.toHaveTextContent('/2 do plano');
    expect(screen.getByTestId('plano-sessoes')).toHaveTextContent('1/1');
  });

  it('o treino feito que passou para o bloco novo fecha o dia, mesmo com o redundante cancelado ao lado', () => {
    const feitoHoje = { id: 'f1', plan_id: 'p1', planned_date: outroDia, kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'concluido' };
    const redundante = { id: 'f2', plan_id: 'p1', planned_date: outroDia, kind: 'corrida', training_type: 'continuo', target_distance_km: 10, status: 'cancelado' };
    setup({ coachPlanItems: [feitoHoje, redundante, hoje] });
    const dia = screen.getByTestId(`plano-dia-${outroDia}`);
    expect(dia).toHaveTextContent('Corrida contínua · 8 km');
    expect(dia).not.toHaveTextContent('10 km');
    expect(dia).toHaveTextContent('Feito');
  });

  /* Quando está errado: um dia só com o treino que o atleta cancelou
     continuava a contar no denominador — liveItems devolve-o por ser a
     única coisa no dia — e dava "1/2" sessões com um só treino vivo
     (revisão de 2026-09-26). O dia continua a dizer-se "Cancelado". */
  it('o treino que o atleta cancelou, sozinho no dia, não conta nas sessões da semana', () => {
    const cancelado = { ...feito, id: 'c1', status: 'cancelado' };
    const feitoHoje = { ...hoje, status: 'concluido' };
    setup({ coachPlanItems: [cancelado, feitoHoje] });
    expect(screen.getByTestId('plano-sessoes')).toHaveTextContent('1/1');
    expect(screen.getByTestId(`plano-semana-${weekStartOf(today)}`)).toHaveTextContent('1/1 do plano');
    expect(screen.getByTestId(`plano-dia-${outroDia}`)).toHaveTextContent('Cancelado');
  });

  it('um dia com linha de descanso continua a dizer "Descanso", sem convite', () => {
    const amanha = addDaysISO(today, 1);
    const curto = { id: 'p1', status: 'aceite', period_start: today, period_end: amanha };
    const descanso = { id: 'i9', plan_id: 'p1', planned_date: amanha, kind: 'descanso', status: 'pendente' };
    setup({ coachPlans: [curto], coachPlanItems: [hoje, descanso] });
    abrirSemanaDe(amanha);

    expect(screen.getByTestId(`plano-dia-${amanha}`)).toHaveTextContent('Descanso');
    expect(screen.queryByTestId(`plano-pedir-${amanha}`)).not.toBeInTheDocument();
  });

  /* ── Os dois lados da meia-noite de Lisboa (pedido 2026-09-26) ────────────
     O ecrã conta os dias pelo relógio do telemóvel (todayISO); num telemóvel
     em Lisboa, é a hora de Lisboa — setembro, UTC+1. Às 23:59 de sábado o
     sábado ainda está por planear; às 00:01 já passou, e o convite passa
     para domingo. Um relógio em UTC diria sábado nas duas. */
  describe('à meia-noite de Lisboa', () => {
    let tzAntes;
    beforeAll(() => { tzAntes = process.env.TZ; process.env.TZ = 'Europe/Lisbon'; });
    afterAll(() => { process.env.TZ = tzAntes; });
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
    afterEach(() => { vi.useRealTimers(); });

    // Plano para uma prova a 11 out, escrito até sexta, 25 set.
    const maratona = { id: 'm', status: 'aceite', race_id: 'porto', period_start: '2026-09-21', period_end: '2026-10-11' };
    const sexta = { id: 's', plan_id: 'm', planned_date: '2026-09-25', kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'concluido' };
    const abrir = (instante) => {
      vi.setSystemTime(new Date(instante));
      return setup({ coachPlans: [maratona], coachPlanItems: [sexta], raceEvents: [{ id: 'porto', date: '2026-10-11', name: 'Maratona do Porto', status: 'agendada' }] });
    };

    it('às 23:59 de sábado, sábado está por planear e o convite está nele', () => {
      abrir('2026-09-26T22:59:00Z');
      const sabado = screen.getByTestId('plano-dia-2026-09-26');
      expect(sabado).toHaveTextContent('Por planear');
      expect(sabado).toHaveTextContent('Hoje');
      expect(screen.getByTestId('plano-pedir-2026-09-26')).toHaveTextContent('Vamos planear estes dias');
      // O que entra no chat quando ele toca: o pedido dele, com os dias.
      fireEvent.click(screen.getByTestId('plano-pedir-2026-09-26'));
      expect(setCoachIntent).toHaveBeenCalledWith({ kind: 'say', text: 'Vamos planear os dias de 26 de setembro a 11 de outubro.' });
    });

    it('às 00:01 de domingo, sábado já passou: "Sem treino", e o convite passa para domingo', () => {
      abrir('2026-09-26T23:01:00Z');
      const sabado = screen.getByTestId('plano-dia-2026-09-26');
      expect(sabado).toHaveTextContent('Sem treino');
      expect(sabado).not.toHaveTextContent('Por planear');
      expect(screen.queryByTestId('plano-pedir-2026-09-26')).not.toBeInTheDocument();
      expect(screen.getByTestId('plano-dia-2026-09-27')).toHaveTextContent('Hoje');
      expect(screen.getByTestId('plano-pedir-2026-09-27')).toBeInTheDocument();
      // E o pedido começa em domingo: sábado já não se planeia.
      fireEvent.click(screen.getByTestId('plano-pedir-2026-09-27'));
      expect(setCoachIntent).toHaveBeenCalledWith({ kind: 'say', text: 'Vamos planear os dias de 27 de setembro a 11 de outubro.' });
    });

    /* Dias seguidos, ao meio-dia de Lisboa: o convite está sempre no dia de
       hoje, nenhum dia que já passou fica "por planear", e o cabeçalho diz
       sempre a prova do plano. */
    it('dia a dia, o convite acompanha o hoje', () => {
      ['2026-09-26', '2026-09-27', '2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01'].forEach((hojeLx) => {
        abrir(`${hojeLx}T12:00:00+01:00`);
        abrirSemanaDe(hojeLx);
        expect(screen.getByTestId(`plano-dia-${hojeLx}`)).toHaveTextContent('Por planear');
        expect(screen.getAllByTestId(/^plano-pedir-/).map((b) => b.dataset.testid)).toEqual([`plano-pedir-${hojeLx}`]);
        screen.getAllByTestId(/^plano-dia-/).forEach((linha) => {
          const iso = linha.dataset.testid.slice('plano-dia-'.length);
          if (iso < hojeLx) expect(linha).not.toHaveTextContent('Por planear');
        });
        expect(screen.getByTestId('plano-screen')).toHaveTextContent('Maratona do Porto');
        cleanup();
      });
    });

    /* A tranche seguinte já escrita e por decidir no chat (revisão de
       2026-09-26): é o estado normal de um plano de prova entre a proposta e
       o aceite. O convite pedia-lhe que planeasse o que ela tinha acabado de
       planear, e o motivo que seguia fazia-a escrever outra proposta por cima.
       Aponta para a que lá está — dia a dia, e dos dois lados da meia-noite. */
    it('com a tranche seguinte por decidir no chat, o convite aponta para a proposta', () => {
      const proposta = { id: 'pp', status: 'proposto', race_id: 'porto', supersedes_plan_id: 'm', period_start: '2026-09-26', period_end: '2026-10-11' };
      const longo = { id: 'pl', plan_id: 'pp', planned_date: '2026-09-27', kind: 'corrida', training_type: 'longo', target_distance_km: 16, status: 'pendente' };
      [
        ['2026-09-26T22:59:00Z', '2026-09-26'], // 23:59 de sábado em Lisboa
        ['2026-09-26T23:01:00Z', '2026-09-27'], // 00:01 de domingo
        ['2026-09-28T12:00:00+01:00', '2026-09-28'],
        ['2026-09-29T12:00:00+01:00', '2026-09-29'],
        ['2026-09-30T12:00:00+01:00', '2026-09-30'],
      ].forEach(([instante, hojeLx]) => {
        vi.setSystemTime(new Date(instante));
        setup({ coachPlans: [maratona, proposta], coachPlanItems: [sexta, longo] });
        abrirSemanaDe(hojeLx);
        expect(screen.getByTestId(`plano-dia-${hojeLx}`)).toHaveTextContent('Por planear');
        expect(screen.queryAllByTestId(/^plano-pedir-/)).toHaveLength(0);
        expect(screen.getAllByTestId(/^plano-proposta-/).map((b) => b.dataset.testid)).toEqual([`plano-proposta-${hojeLx}`]);
        const link = screen.getByTestId(`plano-proposta-${hojeLx}`);
        expect(link).toHaveTextContent('A proposta está no chat');
        expectCarolVoice(link.textContent);
        // Leva ao chat, onde a proposta está, sem lhe pedir outro plano.
        fireEvent.click(link);
        expect(setCoachIntent).not.toHaveBeenCalled();
        expect(setActiveTab).toHaveBeenCalledWith('coach');
        cleanup();
      });
    });

    /* O último dia escrito conta-se pelo plano que cobre o dia (revisão de
       2026-09-26): um plano aceite mais à frente, noutro bloco, fazia a conta
       de todos juntos passar para lá da prova, e o convite desaparecia. */
    it('um plano aceite mais à frente, noutro bloco, não apaga o convite', () => {
      const recuperacao = { id: 'rec', status: 'aceite', race_id: null, period_start: '2026-10-19', period_end: '2026-10-25' };
      const rodagem = { id: 'rr', plan_id: 'rec', planned_date: '2026-10-20', kind: 'corrida', training_type: 'regenerativo', target_distance_km: 6, status: 'pendente' };
      vi.setSystemTime(new Date('2026-09-26T12:00:00+01:00'));
      setup({ coachPlans: [maratona, recuperacao], coachPlanItems: [sexta, rodagem] });
      expect(screen.getByTestId('plano-dia-2026-09-26')).toHaveTextContent('Por planear');
      expect(screen.getByTestId('plano-pedir-2026-09-26')).toHaveTextContent('Vamos planear estes dias');
    });
  });

  // As sugestões só de refeições não planeiam treino nenhum: não tiram o convite.
  it('só uma proposta de treino que toque nos dias conta como "a proposta está no chat"', () => {
    const proposta = { id: 'pp', status: 'proposto', period_start: '2026-09-26', period_end: '2026-10-11' };
    const longo = { id: 'a', plan_id: 'pp', planned_date: '2026-09-27', kind: 'corrida', training_type: 'longo', status: 'pendente' };
    const jantar = { id: 'b', plan_id: 'pp', planned_date: '2026-09-27', kind: 'descanso', categories: ['so-refeicoes'], meal_suggestion: 'Jantar: arroz.', status: 'pendente' };
    expect(propostaNoChat([proposta], [longo, jantar], '2026-09-30', '2026-10-10')).toBe(true);
    expect(propostaNoChat([proposta], [jantar], '2026-09-30', '2026-10-10')).toBe(false);
    // Sem os itens carregados, na dúvida, conta.
    expect(propostaNoChat([proposta], [], '2026-09-30', '2026-10-10')).toBe(true);
    // Fora dos dias do bloco, ou já decidida, não conta.
    expect(propostaNoChat([proposta], [longo], '2026-10-12', '2026-10-17')).toBe(false);
    expect(propostaNoChat([{ ...proposta, status: 'recusado' }], [longo], '2026-09-30', '2026-10-10')).toBe(false);
    expect(propostaNoChat([{ ...proposta, status: 'aceite' }], [longo], '2026-09-30', '2026-10-10')).toBe(false);
  });

  it('sem plano aceite não há lista nenhuma — há o convite a pedir um', () => {
    setup({ coachPlans: [], coachPlanItems: [] });
    expect(screen.getByText('Sem plano acordado')).toBeInTheDocument();
    expect(screen.queryByTestId('plano-adaptar')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Pedir um plano'));
    expect(setActiveTab).toHaveBeenCalledWith('coach');
    // 2026-10-05: o pedido vai ao chat com a origem (o check-in do plano).
    expect(setCoachIntent).toHaveBeenCalledWith('adapt_plan');
  });

  it('com uma proposta à espera, "Ver a proposta" só leva ao chat (a proposta está lá)', () => {
    setup({ coachPlans: [{ id: 'pp', status: 'proposto' }], coachPlanItems: [] });
    fireEvent.click(screen.getByText('Ver a proposta'));
    expect(setActiveTab).toHaveBeenCalledWith('coach');
    expect(setCoachIntent).not.toHaveBeenCalled();
  });

  it('"Adaptar o plano com a Carol" e "Pedir um plano" são o botão da Carol: a cor dela e o balão', () => {
    const { unmount } = setup({ coachPlans: [], coachPlanItems: [] });
    const pedir = screen.getByTestId('plano-pedir-plano');
    expect(pedir).toHaveClass('v2-btn', 'is-coach', 'is-sm');
    expect(pedir.querySelector('svg.lucide-message-circle')).not.toBeNull();
    unmount();
    setup();
    const adaptar = screen.getByTestId('plano-adaptar');
    expect(adaptar).toHaveClass('v2-btn', 'is-coach', 'is-sm');
    expect(adaptar.querySelector('svg.lucide-message-circle')).not.toBeNull();
  });

  // Pedido 2026-09-26: com uma proposta por decidir, ela não pede outra.
  it('com uma proposta por decidir, aponta para ela em vez de pedir outro plano', () => {
    setup({ coachPlans: [{ id: 'px', status: 'proposto', period_start: '2026-09-28', period_end: '2026-10-04' }], coachPlanItems: [] });
    expect(screen.getByText('A proposta está no chat')).toBeInTheDocument();
    expect(screen.queryByText('Pedir um plano')).not.toBeInTheDocument();
    expect(screen.getByTestId('plano-screen')).not.toHaveTextContent('à Carol');
  });
});

describe('PlanoScreen — abre no dia de hoje (bug #90)', () => {
  it('rola para o dia de hoje, centrado', async () => {
    const original = Element.prototype.scrollIntoView;
    const chamadas = [];
    Element.prototype.scrollIntoView = function scrollIntoView(opts) { chamadas.push({ id: this.getAttribute('data-testid'), opts }); };
    try {
      setup();
      await vi.waitFor(() => expect(chamadas.length).toBeGreaterThan(0));
      expect(chamadas[0].id).toBe(`plano-dia-${today}`);
      expect(chamadas[0].opts).toMatchObject({ block: 'center' });
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

/* Design v2 (2026-12-07): o título como os outros ecrãs v2, secções planas (um painel por bloco,
   sem caixas lá dentro), os números em .v2-num, rótulos em frase, nada de cores fixas, e a folha das
   refeições também plana. */
describe('PlanoScreen — Design v2', () => {
  beforeEach(() => {
    useAppStore.setState({ coachPlans: [], coachPlanItems: [], raceEvents: [] });
  });

  it('o título é o ScreenTitleV2 e o período não leva travessões', () => {
    setup();
    expect(screen.getByRole('heading', { level: 1, name: 'O plano' })).toBeInTheDocument();
    expect(screen.getByTestId('plano-screen')).not.toHaveTextContent(/[–—]/);
  });

  it('os números do resumo em .v2-num, e nada de cores fixas nem maiúsculas forçadas', () => {
    setup();
    ['plano-sessoes', 'plano-km', 'plano-semana'].forEach((id) => expect(screen.getByTestId(id)).toHaveClass('v2-num'));
    const html = screen.getByTestId('plano-screen').innerHTML;
    expect(html).not.toMatch(/rgba\(|#[0-9a-f]{6}\b|uppercase|rounded-\[(12|24)px\]/i);
    expect(screen.getByTestId(`plano-dia-${today}`)).toHaveClass('v2-plano-day', 'is-today');
  });

  it('a folha das refeições: o total em .v2-num, as refeições planas e sem cores fixas', () => {
    setup();
    fireEvent.click(screen.getByTestId(`plano-refeicoes-${today}`));
    const persiana = screen.getByTestId('meal-sheet');
    expect(persiana.querySelector('.v2-plano-kcal .v2-num')).toHaveTextContent('~2300');
    const corpo = persiana.querySelector('.data-form');
    expect(corpo.innerHTML).not.toMatch(/rgba\(|#[0-9a-f]{6}\b|uppercase/i);
    expect(corpo.querySelector('.v2-plano-meal.is-main')).toHaveTextContent('Atum com grão-de-bico');
  });
});

/* 15.ª crítica, P3: na véspera, o Início oferecia trocar o treino forte de hoje e o plano não. */
describe('PlanoScreen — o conserto da véspera', () => {
  it('o treino forte de hoje, na véspera de uma prova, tem o mesmo conserto do Início', () => {
    const easePlanItem = vi.fn(async () => ({ training_type: 'intervalos' }));
    const amanha = addDaysISO(today, 1);
    setup({
      coachPlans: [{ ...plan, period_end: addDaysISO(sunday, 7) }],
      coachPlanItems: [hoje, { id: 'ip', plan_id: 'p1', planned_date: amanha, kind: 'corrida', training_type: 'prova', status: 'pendente' }],
      raceEvents: [{ id: 'r1', name: 'Corrida do Tejo', date: amanha, status: 'agendada', distance_km: 10, race_priority: 'a' }],
      runs: [], gymSessions: [], easePlanItem,
    });
    const botao = screen.getByTestId('plano-vespera-i2');
    expect(botao).toHaveTextContent('Trocar por ativação pré-prova');
    fireEvent.click(botao);
    expect(easePlanItem).toHaveBeenCalledWith('i2');
  });
});

/* 20.ª crítica, P2: registar um dia de uma semana fechada e voltar fechava-a, rolava para hoje e punha o
   foco no título; quem põe vários treinos em dia recomeçava a cada um. */
describe('PlanoScreen — de volta de um registo', () => {
  const semanaPassada = addDaysISO(monday, -7);
  const diaPassado = addDaysISO(semanaPassada, 2);
  const porFazer = { id: 'ip', plan_id: 'p1', planned_date: diaPassado, kind: 'corrida', training_type: 'leve', target_distance_km: 5, status: 'pendente' };
  const estado = () => ({
    coachPlans: [{ ...plan, period_start: semanaPassada }], coachPlanItems: [porFazer, hoje], raceEvents: [],
    setActiveTab: vi.fn(), setCoachIntent: vi.fn(), registerPlanItem: vi.fn(),
  });

  it('a semana aberta continua aberta, e o foco volta ao «Registar» de onde se saiu', async () => {
    useAppStore.setState(estado());
    const { unmount } = render(<PlanoScreen onClose={vi.fn()} />);
    abrirSemanaDe(diaPassado);
    fireEvent.click(screen.getByTestId('plano-registar-ip'));
    expect(useAppStore.getState().registerPlanItem).toHaveBeenCalled();
    unmount();
    render(<PlanoScreen onClose={vi.fn()} />);
    expect(screen.getByTestId(`plano-semana-${semanaPassada}`)).toHaveAttribute('aria-expanded', 'true');
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('plano-registar-ip')));
  });

  it('noutro dia, abre como sempre: só a semana de hoje', () => {
    usePlanoScreenStore.getState().save({ today: addDaysISO(today, -1), openWeeks: [semanaPassada], back: 'plano-registar-ip' });
    useAppStore.setState(estado());
    render(<PlanoScreen onClose={vi.fn()} />);
    expect(screen.getByTestId(`plano-semana-${semanaPassada}`)).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId(`plano-semana-${monday}`)).toHaveAttribute('aria-expanded', 'true');
  });
});

/* Revisão do bloco B, B: o lembrado aplicava-se sempre, e não só no regresso de um registo. */
describe('PlanoScreen — o lembrado só vale no regresso de um registo', () => {
  const semanaPassada = addDaysISO(monday, -7);
  const diaPassado = addDaysISO(semanaPassada, 2);
  const porFazer = { id: 'ip', plan_id: 'p1', planned_date: diaPassado, kind: 'corrida', training_type: 'leve', target_distance_km: 5, status: 'pendente' };
  const estado = (extra = {}) => ({
    coachPlans: [{ ...plan, period_start: semanaPassada }], coachPlanItems: [porFazer, hoje], raceEvents: [],
    setActiveTab: vi.fn(), setCoachIntent: vi.fn(), registerPlanItem: vi.fn(), ...extra,
  });
  const comScroll = async (fn) => {
    const original = Element.prototype.scrollIntoView;
    const chamadas = [];
    Element.prototype.scrollIntoView = function scrollIntoView() { chamadas.push(this.getAttribute('data-testid')); };
    try { await fn(chamadas); } finally { Element.prototype.scrollIntoView = original; }
  };

  it('a 2.ª abertura do dia, sem registo pelo meio, rola outra vez para hoje (bug #90)', async () => {
    useAppStore.setState(estado());
    const { unmount } = render(<PlanoScreen onClose={vi.fn()} />);
    abrirSemanaDe(diaPassado);
    unmount();
    await comScroll(async (chamadas) => {
      render(<PlanoScreen onClose={vi.fn()} />);
      await vi.waitFor(() => expect(chamadas).toContain(`plano-dia-${today}`));
      expect(screen.getByTestId(`plano-semana-${semanaPassada}`)).toHaveAttribute('aria-expanded', 'false');
    });
  });

  it('consome-se uma vez: a abertura seguinte já não leva o foco ao «Registar» antigo', async () => {
    useAppStore.setState(estado());
    const um = render(<PlanoScreen onClose={vi.fn()} />);
    abrirSemanaDe(diaPassado);
    fireEvent.click(screen.getByTestId('plano-registar-ip'));
    um.unmount();
    const dois = render(<PlanoScreen onClose={vi.fn()} />);
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('plano-registar-ip')));
    dois.unmount();
    expect(usePlanoScreenStore.getState().saved).toBeNull();
    render(<PlanoScreen onClose={vi.fn()} />);
    expect(screen.getByTestId(`plano-semana-${semanaPassada}`)).toHaveAttribute('aria-expanded', 'false');
  });

  it('um plano trocado: as semanas lembradas que já não existem saem, e abre com a de hoje', async () => {
    usePlanoScreenStore.getState().save({ today, openWeeks: ['2020-01-06'], back: 'plano-registar-velho' });
    useAppStore.setState(estado());
    await comScroll(async (chamadas) => {
      render(<PlanoScreen onClose={vi.fn()} />);
      expect(screen.getByTestId(`plano-semana-${monday}`)).toHaveAttribute('aria-expanded', 'true');
      await vi.waitFor(() => expect(chamadas).toContain(`plano-dia-${today}`));
    });
  });

  it('mudar de separador ou de conta esquece o lembrado', () => {
    const real = useAppStore.getInitialState();
    useAppStore.setState({ activeTab: 'inicio', session: { user: { id: 'u1' } } });
    usePlanoScreenStore.getState().save({ today, openWeeks: [], back: 'x' });
    useAppStore.setState({ openCreationMode: 'run' });
    expect(usePlanoScreenStore.getState().saved).not.toBeNull();
    useAppStore.setState({ activeTab: 'calendario' });
    expect(usePlanoScreenStore.getState().saved).toBeNull();
    usePlanoScreenStore.getState().save({ today, openWeeks: [], back: 'x' });
    useAppStore.setState({ session: { user: { id: 'u2' } } });
    expect(usePlanoScreenStore.getState().saved).toBeNull();
    useAppStore.setState({ activeTab: real.activeTab, session: real.session });
  });
});

/* 21.ª crítica, n.º 1 e 12: com os planos ainda a carregar, o ecrã dizia «Sem plano acordado» e pedia um plano. */
describe('PlanoScreen — a carregar', () => {
  afterEach(() => useAppStore.setState({ dataPending: false, loadedSlices: {} }));

  it('até os planos chegarem: «A carregar…», ocupado, sem «Sem plano acordado» nem o pedido', () => {
    setup({ coachPlans: [], coachPlanItems: [], dataPending: true, loadedSlices: {} });
    const bloco = screen.getByTestId('plano-loading');
    expect(bloco).toHaveTextContent('A carregar…');
    expect(bloco).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('Sem plano acordado')).toBeNull();
    expect(screen.queryByRole('button', { name: /Pedir um plano/ })).toBeNull();
  });

  // Revisão de 77a398b4: com os planos lidos e as provas presas, o plano que já chegou mostra-se.
  it('com os planos lidos e as provas presas: o plano à vista, sem «A carregar…»', () => {
    setup({ dataPending: true, loadedSlices: { coachPlans: true, coachPlanItems: true } });
    expect(screen.queryByTestId('plano-loading')).toBeNull();
    expect(screen.queryByText('Sem plano acordado')).toBeNull();
  });

  it('sem plano e com as provas presas: «A carregar…»', () => {
    setup({ coachPlans: [], coachPlanItems: [], dataPending: true, loadedSlices: { coachPlans: true, coachPlanItems: true } });
    expect(screen.getByTestId('plano-loading')).toBeInTheDocument();
  });

  // Revisão de 77a398b4: o título montava outra vez quando os dados chegavam, e o foco caía no body.
  it('quando os planos chegam, o foco fica no «Voltar»', () => {
    setup({ dataPending: true, loadedSlices: {} });
    const voltar = screen.getByRole('button', { name: /Voltar/ });
    voltar.focus();
    act(() => useAppStore.setState({ loadedSlices: { coachPlans: true, coachPlanItems: true, raceEvents: true } }));
    expect(screen.queryByTestId('plano-loading')).toBeNull();
    expect(document.activeElement).toBe(voltar);
  });

  it('o contrário: lidos e sem plano, o vazio de sempre', () => {
    setup({ coachPlans: [], coachPlanItems: [], dataPending: true, loadedSlices: { coachPlans: true, coachPlanItems: true, raceEvents: true } });
    expect(screen.queryByTestId('plano-loading')).toBeNull();
    expect(screen.getByText('Sem plano acordado')).toBeInTheDocument();
  });
});
