import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';

/* Os avisos da Carol viviam só no Início e nos Dashboards: quem estivesse
   no Calendário, nas Provas ou no Perfil não tinha como saber que havia
   alguma coisa a dizer (relatado pelo utilizador). Este componente é o que
   os leva a esses ecrãs — a todos menos ao Chat, onde a conversa já está
   aberta. Desde 2026-09-27 é também o do Início e da Evolução, e mostra o
   mesmo em todo o lado (useCarolNotices).

   O motor de regras é mockado de propósito: o que aqui se testa é o dock
   (o que mostra, quando se cala, onde se põe), não que regra dispara — isso
   é de biEngine.test.js. */
const INSIGHTS = [
  { id: 'i1', severity: 'warning', title: 'Calendário apertado', message: 'Falta tempo de preparação.', metric: 'Tempo', value: 34, module: 'corrida' },
  { id: 'i2', severity: 'info', title: 'Sapatilhas perto do fim', message: 'Vai pensando no par seguinte.', metric: 'Km', value: 700, module: 'corrida' },
];
vi.mock('../../utils/biEngine', () => ({ detectCoachInsights: vi.fn(() => INSIGHTS) }));

const { detectCoachInsights } = await import('../../utils/biEngine');
const { default: CoachInsightsDock } = await import('./CoachInsightsDock');
const { default: SmartInsightsBanner, resetBannerShown } = await import('./SmartInsightsBanner');
const { TabPageContext, setSettledIndex, resetSettledTab } = await import('../../utils/settledTab');

// Calados há muito, sem aviso desde então.
const ANTIGOS = {
  energia: { level: 'ea_low', since: '2026-01-01', pressed: 'ea_low' },
  carga: { level: 'acwr_danger', since: '2026-01-01', pressed: 'acwr_danger' },
};

const seed = (over = {}) => useAppStore.setState({
  runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [],
  coachPlans: [], coachPlanItems: [], coachGoalProposals: [], shoes: [],
  profile: { id: 'u1' },
  insightStates: {},
  insightSilences: {},
  insightSnoozes: {},
  impressionShown: new Set(),
  impressionDismissed: new Set(),
  logImpression: vi.fn(),
  ...over,
});

describe('CoachInsightsDock', () => {
  beforeEach(() => {
    window.localStorage.clear();
    detectCoachInsights.mockImplementation(() => INSIGHTS);
    seed();
  });

  it('mostra o botão com o número por ver, e abre o popup', () => {
    render(<CoachInsightsDock />);
    const botao = screen.getByTestId('coach-insight-button');
    expect(botao).toHaveTextContent('2');
    fireEvent.click(botao);
    expect(screen.getByTestId('insights-dialog')).toHaveTextContent('Calendário apertado');
  });

  it('o que já foi percebido não conta', () => {
    seed({ insightStates: { i1: 'understood' } });
    render(<CoachInsightsDock />);
    expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('1');
  });

  // 21.ª crítica, n.º 7: «Percebi» só até a condição passar.
  const TODAS = { training: todayISO(), meals: todayISO(), bodyAssessments: todayISO(), raceEvents: todayISO(), coachPlans: todayISO(), coachPlanItems: todayISO(), shoes: todayISO() };
  it('percebido e com a condição passada, larga o «Percebi»: se a condição voltar, o aviso volta', () => {
    seed({ dataPending: false, failedSlices: {}, sliceDays: TODAS, insightStates: { i1: 'understood', velho: 'understood' } });
    render(<CoachInsightsDock />);
    expect(useAppStore.getState().insightStates).toEqual({ i1: 'understood' });
  });

  it('o contrário: com os dados por chegar ou uma fatia falhada, nada se larga', () => {
    seed({ dataPending: true, failedSlices: {}, sliceDays: {}, insightStates: { velho: 'understood' } });
    const { unmount } = render(<CoachInsightsDock />);
    expect(useAppStore.getState().insightStates).toEqual({ velho: 'understood' });
    unmount();
    seed({ dataPending: false, failedSlices: { training: true }, sliceDays: TODAS, insightStates: { velho: 'understood' } });
    render(<CoachInsightsDock />);
    expect(useAppStore.getState().insightStates).toEqual({ velho: 'understood' });
    useAppStore.setState({ failedSlices: {}, sliceDays: {} });
  });

  /* Revisão de 99d45160: refeições presas, aos 45 s o dataPending desliga sem nada falhado. A energia não se larga
     (lê as refeições); a carga, com os treinos lidos, larga. */
  it('com o dataPending desligado e as refeições por chegar, o «Percebi» da energia fica, e o da carga sai', () => {
    const { meals: _m, ...semRefeicoes } = TODAS;
    seed({ dataPending: false, failedSlices: {}, sliceDays: semRefeicoes, insightSilences: ANTIGOS });
    render(<CoachInsightsDock />);
    expect(useAppStore.getState().insightSilences).toEqual({ energia: ANTIGOS.energia });
    expect(JSON.parse(localStorage.getItem('ironcoach_insight_silences'))).toEqual({ energia: ANTIGOS.energia });
    useAppStore.setState({ sliceDays: {}, insightSilences: {} });
  });

  it('de volta à app dias depois, com os dados de então: nada se larga até à releitura de hoje', () => {
    const antigas = Object.fromEntries(Object.keys(TODAS).map((k) => [k, addDaysISO(todayISO(), -8)]));
    seed({ dataPending: false, failedSlices: {}, sliceDays: antigas, insightStates: { velho: 'understood' }, insightSilences: ANTIGOS });
    render(<CoachInsightsDock />);
    expect(useAppStore.getState().insightSilences).toEqual(ANTIGOS);
    expect(useAppStore.getState().insightStates).toEqual({ velho: 'understood' });
    act(() => useAppStore.setState({ sliceDays: TODAS })); // sem refeições, a energia não se conhece
    expect(useAppStore.getState().insightSilences).toEqual({ energia: ANTIGOS.energia });
    expect(useAppStore.getState().insightStates).toEqual({});
    useAppStore.setState({ sliceDays: {}, insightSilences: {} });
  });

  /* Simulação do revisor: calado um aviso nascido hoje, voltava ao mudar de ecrã, porque os dias fechados estavam limpos. */
  it('um aviso da carga calado hoje continua calado ao montar outro ecrã, e um mais grave aparece logo', () => {
    seed({ dataPending: false, failedSlices: {}, sliceDays: TODAS, insightSilences: {} });
    detectCoachInsights.mockImplementation(() => [{ ...INSIGHTS[0], id: 'acwr_caution' }]);
    useAppStore.getState().setInsightState('acwr_caution', 'understood');
    expect(useAppStore.getState().insightStates).toEqual({});
    const { unmount } = render(<CoachInsightsDock />);
    expect(screen.queryByTestId('coach-insight-button')).not.toBeInTheDocument();
    unmount();
    const outra = render(<CoachInsightsDock />);
    expect(screen.queryByTestId('coach-insight-button')).not.toBeInTheDocument();
    expect(useAppStore.getState().insightSilences.carga).toEqual({ level: 'acwr_caution', since: todayISO(), pressed: 'acwr_caution' });
    outra.unmount();
    detectCoachInsights.mockImplementation(() => [{ ...INSIGHTS[0], id: 'acwr_danger' }]);
    render(<CoachInsightsDock />);
    expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('1');
    useAppStore.setState({ sliceDays: {}, insightSilences: {} });
  });

  it('com tudo percebido, não ocupa espaço nenhum', () => {
    seed({ insightStates: { i1: 'understood', i2: 'understood' } });
    render(<CoachInsightsDock />);
    expect(screen.queryByTestId('coach-insight-button')).not.toBeInTheDocument();
  });

  /* O Perfil tem barra de ação fixa: a 100px o botão caía em cima do
     "Guardar alterações". */
  it('aceita uma altura, para não colidir com a barra de ação', () => {
    render(<CoachInsightsDock bottom={168} />);
    expect(screen.getByTestId('coach-insight-button')).toHaveStyle({ bottom: '168px' });
  });

  /* "Agora não" (pedido 2026-09-27): sai até amanhã e volta se ainda se
     aplicar. */
  it('posto de lado hoje não conta; de ontem, volta', () => {
    seed({ insightStates: { i1: 'ignored' }, insightSnoozes: { i1: todayISO() } });
    const { unmount } = render(<CoachInsightsDock />);
    expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('1');
    unmount();

    seed({ insightStates: { i1: 'ignored' }, insightSnoozes: { i1: addDaysISO(todayISO(), -1) } });
    render(<CoachInsightsDock />);
    expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('2');
  });

  it('"Agora não" na janela tira-o do botão até amanhã', () => {
    render(<CoachInsightsDock />);
    fireEvent.click(screen.getByTestId('coach-insight-button'));
    fireEvent.click(screen.getByTestId('insight-snooze-i1'));
    expect(useAppStore.getState().insightSnoozes).toEqual({ i1: todayISO() });
    expect(useAppStore.getState().insightStates.i1).toBe('ignored');
    expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('1');
  });

  /* Pedido 2026-09-27: os mesmos avisos em todos os ecrãs. Antes este dock
     (Provas, Calendário, Perfil) não tinha os avisos em que a Carol pede
     para falar, e a Evolução não tinha o insight do plano. */
  describe('o mesmo conteúdo em todos os ecrãs', () => {
    it('inclui os avisos em que a Carol pede para falar', () => {
      seed({ profile: { id: 'u1', coach_intervention_status: 'needed', coach_intervention_reason: 'carga a subir' } });
      render(<CoachInsightsDock />);
      const botao = screen.getByTestId('coach-insight-button');
      expect(botao).toHaveAttribute('data-alerts', '1');
      expect(botao).toHaveTextContent('3');
      expect(botao).toHaveAccessibleName(/^A Carol quer falar contigo/);

      fireEvent.click(botao);
      expect(screen.getByTestId('carol-alert-assuntos')).toHaveTextContent('Preciso de falar contigo');
      expect(screen.getByTestId('insight-i1')).toBeInTheDocument();
    });

    it('inclui o insight do plano, que antes só o Início mostrava', () => {
      detectCoachInsights.mockImplementation(() => [
        ...INSIGHTS,
        { id: 'low_adherence', severity: 'warning', title: 'Adesão baixa ao plano', message: 'Falhaste metade das sessões.', module: 'coach' },
      ]);
      render(<CoachInsightsDock />);
      expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('3');
      fireEvent.click(screen.getByTestId('coach-insight-button'));
      expect(screen.getByTestId('insight-low_adherence')).toBeInTheDocument();
    });

    it('abrir a janela regista o que ela mostrou, em qualquer ecrã', () => {
      const logImpression = vi.fn();
      seed({ logImpression });
      render(<CoachInsightsDock />);
      fireEvent.click(screen.getByTestId('coach-insight-button'));
      expect(logImpression).toHaveBeenCalledWith({ kind: 'insights', key: 'i1', title: 'Calendário apertado' });
      expect(logImpression).toHaveBeenCalledWith({ kind: 'insights', key: 'i2', title: 'Sapatilhas perto do fim' });
    });

    const comIntervencao = (over = {}) => seed({
      profile: { id: 'u1', coach_intervention_status: 'needed', coach_intervention_reason: 'carga a subir' },
      ...over,
    });
    const pedirDispensa = () => {
      render(<CoachInsightsDock />);
      fireEvent.click(screen.getByTestId('coach-insight-button'));
      // Pelo nome que o leitor de ecrã ouve — o dismissLabel real do hook.
      fireEvent.click(screen.getByRole('button', { name: 'Dispensar este assunto' }));
      return screen.getByRole('dialog', { name: 'Dispensar este assunto?' });
    };

    /* Revisão pré-deploy 2026-09-27: a confirmação diz qual é o assunto e
       o que fica — "O aviso deixa de aparecer" não era verdade com planos
       ou objetivos à espera. */
    it('dispensar uma intervenção pede confirmação e diz qual é o assunto', () => {
      comIntervencao();
      const dialogo = pedirDispensa();
      expect(screen.getByTestId('dismiss-topic').textContent).toBe('«Há um registo teu que quero ver contigo.»');
      expect(dialogo).toHaveTextContent('Deixo de te chamar por isto. Podes voltar a falar comigo no chat sempre que quiseres.');
      expect(dialogo).not.toHaveTextContent('continua no aviso');
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    });

    it('com um plano à espera, a confirmação diz que ele fica no aviso', () => {
      comIntervencao({ coachPlans: [{ id: 'p1', status: 'proposto' }] });
      const dialogo = pedirDispensa();
      expect(dialogo).toHaveTextContent('O que tens à espera da tua decisão continua no aviso.');
      // Cita a intervenção — a que sai —, não a frase do plano, que fica.
      expect(screen.getByTestId('dismiss-topic').textContent).toBe('«Há um registo teu que quero ver contigo.»');
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    });

    it('resolvida a intervenção com a confirmação aberta, a confirmação fecha-se', () => {
      comIntervencao();
      pedirDispensa();
      act(() => { useAppStore.setState({ profile: { id: 'u1', coach_intervention_status: 'resolved' } }); });
      expect(screen.queryByRole('dialog', { name: 'Dispensar este assunto?' })).not.toBeInTheDocument();

      // Uma intervenção nova não a reabre sozinha: só o "Dispensar" a abre.
      act(() => { useAppStore.setState({ profile: { id: 'u1', coach_intervention_status: 'needed', coach_intervention_reason: 'outra' } }); });
      expect(screen.queryByRole('dialog', { name: 'Dispensar este assunto?' })).not.toBeInTheDocument();
    });
  });

  /* Um só código de cores e símbolos (noticeTones.js): o botão pinta-se do
     aviso mais grave, tal como o cartão dele na janela. */
  describe('o código de cores e símbolos', () => {
    it('a gravidade mais alta pinta o botão, com o símbolo no lugar da cara dela', () => {
      render(<CoachInsightsDock />);
      const botao = screen.getByTestId('coach-insight-button');
      expect(botao).toHaveAttribute('data-severity', 'warning');
      expect(botao.querySelector('.carol-face')).toBeNull();
    });

    it('um crítico passa à frente de tudo', () => {
      detectCoachInsights.mockImplementation(() => [
        ...INSIGHTS,
        { id: 'acwr_danger', severity: 'critical', title: 'Carga excessiva', message: 'ACWR alto.', module: 'corrida' },
      ]);
      render(<CoachInsightsDock />);
      expect(screen.getByTestId('coach-insight-button')).toHaveAttribute('data-severity', 'critical');
    });

    it('só informação: a cara da Carol, sem símbolo de aviso', () => {
      detectCoachInsights.mockImplementation(() => [INSIGHTS[1]]);
      render(<CoachInsightsDock />);
      const botao = screen.getByTestId('coach-insight-button');
      expect(botao).toHaveAttribute('data-severity', 'info');
      expect(botao.querySelector('.carol-face')).not.toBeNull();
    });
  });

  /* 2026-10-04 (Geral): o botão não repete o que o banner do Geral já mostra. Só
     enquanto o separador assente é o do banner; noutro (ou fora da Evolução) diz
     tudo, e os avisos da Carol nunca se escondem. */
  describe('deduplicação com o banner do Geral', () => {
    const withBanner = (page = 0) => (
      <>
        <TabPageContext.Provider value={page}>
          <SmartInsightsBanner data={{}} profile={{}} maxItems={1} />
        </TabPageContext.Provider>
        <CoachInsightsDock />
      </>
    );

    beforeEach(() => {
      resetBannerShown();
      resetSettledTab();
    });

    it('o banner mostra 1 (maxItems) e o botão conta só o que sobra', () => {
      setSettledIndex(0);
      render(withBanner(0));
      // INSIGHTS = [i1 (warning), i2 (info)]; o banner mostra o i1
      expect(screen.getByText('Calendário apertado', { selector: 'p, span, div, h3, h4' })).toBeInTheDocument();
      expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('1');
      fireEvent.click(screen.getByTestId('coach-insight-button'));
      const dialog = screen.getByTestId('insights-dialog');
      expect(dialog).toHaveTextContent('Sapatilhas perto do fim');
      expect(dialog).not.toHaveTextContent('Calendário apertado');
    });

    it('com tudo à vista no banner, o botão desaparece (e volta noutro separador)', () => {
      setSettledIndex(0);
      render(<>
        <TabPageContext.Provider value={0}><SmartInsightsBanner data={{}} profile={{}} maxItems={5} /></TabPageContext.Provider>
        <CoachInsightsDock />
      </>);
      expect(screen.queryByTestId('coach-insight-button')).not.toBeInTheDocument();
      // o atleta desliza para a Corrida: o banner já não se vê, o botão diz tudo
      act(() => setSettledIndex(1));
      expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('2');
      act(() => setSettledIndex(0));
      expect(screen.queryByTestId('coach-insight-button')).not.toBeInTheDocument();
    });

    it('sem banner (outros ecrãs) nada muda: o botão diz tudo', () => {
      setSettledIndex(0);
      render(<CoachInsightsDock />);
      expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('2');
    });

    it('um banner fora do carrossel (sem página) esconde sempre o que mostra', () => {
      render(<>
        <SmartInsightsBanner data={{}} profile={{}} maxItems={1} />
        <CoachInsightsDock />
      </>);
      expect(screen.getByTestId('coach-insight-button')).toHaveTextContent('1');
    });
  });

  /* O plano ficou a meio (plan_resume, 2026-10-25): o aviso da Carol, com o
     detetor de verdade (coachProactive) e a frase dela (carolPlanResume). */
  describe('o plano em partes que ficou a meio', () => {
    const MSG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const CONT = { from: '2026-11-02', to: '2026-11-08', part: 2, of: 5, until: '2026-11-29' };
    const meio = (over = {}) => seed({
      coachPlans: [{ id: 'p1', status: 'aceite', race_id: 'meia', period_start: '2026-10-26', period_end: '2026-11-29' }],
      coachPlanItems: [26, 28, 30].map((d, i) => ({ id: `i${i}`, plan_id: 'p1', kind: 'corrida', planned_date: `2026-10-${d}` })),
      coachMessages: [{ id: MSG_ID, role: 'model', content: 'Aqui tens a semana 1.', created_at: '2026-10-25T20:43:22Z', plan_continuation: CONT }],
      raceEvents: [{ id: 'meia', name: 'Meia de Lisboa', date: '2026-11-29', status: 'agendada' }],
      logImpressionDismissed: vi.fn(),
      ...over,
    });

    beforeEach(() => {
      detectCoachInsights.mockImplementation(() => []);
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-02T14:00:00Z'));
    });
    afterEach(() => vi.useRealTimers());

    it('com a semana anterior no calendário, diz que ele já a tem', () => {
      meio();
      render(<CoachInsightsDock />);
      fireEvent.click(screen.getByTestId('coach-insight-button'));
      const janela = screen.getByTestId('insights-dialog');
      expect(janela).toHaveTextContent('O plano ficou a meio');
      expect(janela).toHaveTextContent('Já tens a semana de 26 out a 1 nov no calendário, mas faltam as seguintes até 8 nov.');
    });

    it('sem nada aplicado, não diz que ele já tem nada', () => {
      meio({ coachPlans: [], coachPlanItems: [] });
      render(<CoachInsightsDock />);
      fireEvent.click(screen.getByTestId('coach-insight-button'));
      const janela = screen.getByTestId('insights-dialog');
      expect(janela).toHaveTextContent('O teu plano até 8 nov ficou a meio e ainda não está no calendário.');
      expect(janela).not.toHaveTextContent('Já tens');
    });

    it('A6 — com treinos falhados, o ajuste do plano fica por cima do plano a meio', () => {
      meio({ coachPlanItems: [26, 28, 30].map((d, i) => ({ id: `i${i}`, plan_id: 'p1', kind: 'corrida', status: 'pendente', planned_date: `2026-10-${d}` })) });
      render(<CoachInsightsDock />);
      fireEvent.click(screen.getByTestId('coach-insight-button'));
      const janela = screen.getByTestId('insights-dialog');
      expect(janela).toHaveTextContent('O plano precisa de um ajuste');
      expect(janela).not.toHaveTextContent('O plano ficou a meio');
    });

    it('dispensar cala-o aqui e regista a impressão com a chave da mensagem', () => {
      meio();
      render(<CoachInsightsDock />);
      fireEvent.click(screen.getByTestId('coach-insight-button'));
      fireEvent.click(screen.getByRole('button', { name: 'Dispensar este aviso' }));
      expect(useAppStore.getState().logImpressionDismissed).toHaveBeenCalledWith({ kind: 'alert', key: `plan_resume:${MSG_ID}`, title: 'O plano ficou a meio' });
      // O que estava por baixo (o ajuste do plano) passa a ser o aviso.
      fireEvent.click(screen.getByTestId('coach-insight-button'));
      expect(screen.getByTestId('insights-dialog')).not.toHaveTextContent('O plano ficou a meio');
      expect(screen.getByTestId('insights-dialog')).toHaveTextContent('O plano precisa de um ajuste');
    });
  });
});
