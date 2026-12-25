import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi, onTestFinished } from 'vitest';
import { format, addMonths } from 'date-fns';
import { pt } from 'date-fns/locale';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import Calendar from './Calendar';

/* Auditoria a11y (passagem "harden"): eliminar uma prova passava por um
   window.confirm — popup do sistema, fora da linguagem da app, sem dizer o
   que se perde e sem os 44px de toque. Passou a um popup da app (hoje o
   RaceRemoveDialog, o mesmo do hub). Este teste fixa as duas metades: o
   confirm do browser nunca é chamado, e nada é apagado enquanto o atleta não
   confirmar no popup da app.

   Bug de 2026-11-15 (regras do Rui): o botão diz sempre «Eliminar prova», e
   numa prova com resultado a confirmação diz o que se perde. Refazer só o
   tempo faz-se no editar registo («Eliminar registo»). */

const mocks = vi.hoisted(() => ({ deleted: [], ops: [] }));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      const op = { table, kind: null, patch: null, filters: {} };
      const q = {
        delete: () => { op.kind = 'delete'; return q; },
        update: (patch) => { op.kind = 'update'; op.patch = patch; return q; },
        eq: (col, val) => { op.filters[col] = val; return q; },
        select: () => q,
        maybeSingle: () => { mocks.ops.push(op); return Promise.resolve({ data: { id: op.filters.id }, error: null }); },
        then: (res, rej) => {
          mocks.ops.push(op);
          if (op.kind === 'delete') mocks.deleted.push(op.filters.id);
          return Promise.resolve({ error: null }).then(res, rej);
        },
      };
      return q;
    },
  },
}));

/* O relógio parado a meio de um mês (2026-12-01): os dias «de ontem» e «há N dias» caíam no mês
   anterior no dia 1 e o mês à vista ficava sem eles. Parado antes de se calcularem as datas do
   ficheiro; volta ao normal no fim. */
vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date(2026, 10, 18, 12, 0, 0));
afterAll(() => vi.useRealTimers());

const HOJE = new Date();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const PROVA = {
  id: 'race-1',
  name: 'Meia de Lisboa',
  date: iso(HOJE),
  distance_km: 21.1,
  status: 'planeada',
  race_type: 'estrada',
};
const PROVA_FEITA = { ...PROVA, status: 'concluida', coach_balance: 'Boa prova.', coach_balance_at: '2026-11-15T20:00:00Z' };
const CORRIDA = { id: 'run-1', user_id: 'user-1', date: iso(HOJE), distance_km: 21.2, duration_minutes: 110, race_id: 'race-1', run_kind: 'competicao' };

const renderCalendario = () => render(<ToastProvider><Calendar /></ToastProvider>);
const abrirCartao = () => fireEvent.click(screen.getByRole('button', { name: /Ver detalhes da prova/ }));

describe('Calendário — eliminar prova', () => {
  let confirmSpy;

  beforeEach(() => {
    mocks.deleted.length = 0;
    mocks.ops.length = 0;
    confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    useAppStore.setState({
      runs: [], gymSessions: [], meals: [], bodyAssessments: [],
      raceEvents: [PROVA], coachPlans: [],
      profile: { id: 'user-1' }, session: { user: { id: 'user-1' } },
      pendingCalendarDate: null,
    });
  });

  afterEach(() => confirmSpy.mockRestore());

  it('pede confirmação no popup da app, não no window.confirm', async () => {
    renderCalendario();
    abrirCartao();
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar prova' }));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(await screen.findByTestId('race-remove-race')).toHaveTextContent('«Meia de Lisboa» sai do calendário');
    expect(mocks.deleted).toEqual([]);
  });

  it('"Cancelar" fecha o popup e não apaga nada', async () => {
    renderCalendario();
    abrirCartao();
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar prova' }));
    await screen.findByTestId('race-remove-race');

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByTestId('race-remove-race')).not.toBeInTheDocument());
    expect(mocks.deleted).toEqual([]);
    expect(useAppStore.getState().raceEvents).toHaveLength(1);
  });

  it('só sai depois de confirmar, com «Anular», que a traz de volta', async () => {
    renderCalendario();
    abrirCartao();
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar prova' }));
    const popup = await screen.findByRole('dialog');

    fireEvent.click(within(popup).getByRole('button', { name: 'Eliminar prova' }));
    await waitFor(() => expect(useAppStore.getState().raceEvents).toHaveLength(0));
    expect(mocks.deleted).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(useAppStore.getState().raceEvents).toHaveLength(1);
    expect(mocks.deleted).toEqual([]);
  });

  describe('prova com resultado (concluída, com a corrida ligada)', () => {
    beforeEach(() => {
      useAppStore.setState({ raceEvents: [PROVA_FEITA], runs: [CORRIDA] });
    });

    it('o botão diz «Eliminar prova» e a confirmação diz o que se perde', async () => {
      renderCalendario();
      abrirCartao();
      expect(screen.queryByRole('button', { name: /^Eliminar$/ })).not.toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: 'Eliminar prova' }));
      const aviso = await screen.findByTestId('race-remove-race');
      expect(aviso).toHaveTextContent('perdes o resultado, o diploma, as fotos e a ligação à corrida');
      expect(aviso).toHaveTextContent('«Eliminar registo»');
      expect(mocks.ops).toEqual([]);

      fireEvent.click(within(aviso).getByRole('button', { name: 'Eliminar prova' }));
      await waitFor(() => expect(useAppStore.getState().raceEvents).toHaveLength(0));
      // Até o aviso acabar, a corrida e a ligação ficam: o «Anular» repõe tudo.
      expect(mocks.ops).toEqual([]);
      expect(useAppStore.getState().runs).toEqual([CORRIDA]);
    });
  });
});

/* A ordem do dia (pedido 2026-09-13): pela hora, entre tipos — o ginásio
   das 07:00 antes do almoço, a corrida das 18:30 depois. */
describe('Calendário — o dia por ordem cronológica', () => {
  it('intercala corridas, treinos e refeições pela hora', () => {
    useAppStore.setState({
      raceEvents: [],
      runs: [{ id: 'run-1', kind: 'treino', name: 'Corrida da tarde', date: iso(HOJE), start_time: '18:30:00', distance_km: 10, duration_seconds: 3000, details: {} }],
      gymSessions: [{ id: 'gym-1', name: 'Ginásio da manhã', date: iso(HOJE), start_time: '07:00:00', categories: ['Pernas'], exercises: [] }],
      meals: [{ id: 'meal-1', date: iso(HOJE), meal_type: 'almoco', name: 'Almoço', meal_items: [], total_calories: 600 }],
      bodyAssessments: [],
      pendingCalendarDate: null,
    });
    renderCalendario();

    const ginasio = screen.getByText('Ginásio da manhã');
    const almoco = screen.getByText('Almoço');
    const corrida = screen.getByText('Corrida da tarde');
    const antes = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(antes(ginasio, almoco)).toBe(true);
    expect(antes(almoco, corrida)).toBe(true);
  });
});

/* O filtro da agenda (pedido 2026-09-27): por tipo de registo e, nas
   provas, por estado — por realizar ou concluídas. A grelha e a lista do
   dia leem a mesma régua (utils/calendarFilter.js). */
describe('Calendário — filtro', () => {
  const HOJE_ISO = iso(HOJE);
  const PROVAS = [
    { id: 'race-a', name: 'Prova por fazer', date: HOJE_ISO, distance_km: 10, status: 'agendada', race_type: 'estrada' },
    { id: 'race-b', name: 'Prova feita', date: HOJE_ISO, distance_km: 5, status: 'concluida', race_type: 'estrada' },
  ];

  beforeEach(() => {
    useAppStore.setState({
      raceEvents: PROVAS,
      runs: [{ id: 'run-1', kind: 'treino', name: 'Corrida da tarde', date: HOJE_ISO, start_time: '18:30:00', distance_km: 10, duration_seconds: 3000, details: {} }],
      gymSessions: [{ id: 'gym-1', name: 'Ginásio da manhã', date: HOJE_ISO, start_time: '07:00:00', categories: ['Pernas'], exercises: [] }],
      meals: [{ id: 'meal-1', date: HOJE_ISO, meal_type: 'almoco', name: 'Almoço', meal_items: [], total_calories: 600 }],
      bodyAssessments: [],
      pendingCalendarDate: null,
      calendarView: null,
      activeTab: 'calendario',
      navGuard: null,
      session: { user: { id: 'u1' } },
    });
  });

  // 19.ª crítica, P2: depois de guardar, o Calendário abria no topo e o cartão novo ficava fora do ecrã.
  it('vindo de guardar um registo, o scroll e o foco vão para o cartão dele', async () => {
    const sobe = vi.fn();
    Element.prototype.scrollIntoView = sobe;
    onTestFinished(() => { delete Element.prototype.scrollIntoView; });
    useAppStore.setState({ pendingCalendarDate: HOJE_ISO, newlyCreatedRecord: { type: 'meal', record: { id: 'meal-1' } } });
    renderCalendario();
    const cartao = document.querySelector('[data-record-key="meal-meal-1"]').firstElementChild;
    // O aviso «Registo guardado» abre primeiro; fechado, o foco vai para o cartão.
    fireEvent.click(within(await screen.findByRole('dialog')).getAllByRole('button', { name: 'Fechar' }).at(-1));
    await waitFor(() => expect(cartao).toHaveFocus());
    expect(sobe.mock.contexts).toContain(cartao);
    useAppStore.setState({ newlyCreatedRecord: null });
  });

  it('sem filtro, "Tudo" está escolhido e o dia mostra tudo', () => {
    renderCalendario();
    expect(screen.getByTestId('calendar-filter-todos')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Prova por fazer')).toBeInTheDocument();
    expect(screen.getByText('Corrida da tarde')).toBeInTheDocument();
    expect(screen.getByText('Almoço')).toBeInTheDocument();
    expect(screen.queryByTestId('calendar-filter-clear')).not.toBeInTheDocument();
  });

  it('"Corrida" deixa só as corridas; tocar outra vez volta a "Tudo"', () => {
    renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-corrida'));
    expect(screen.getByTestId('calendar-filter-corrida')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('calendar-filter-todos')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Corrida da tarde')).toBeInTheDocument();
    expect(screen.queryByText('Almoço')).not.toBeInTheDocument();
    expect(screen.queryByText('Ginásio da manhã')).not.toBeInTheDocument();
    expect(screen.queryByText('Prova por fazer')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('calendar-filter-corrida'));
    expect(screen.getByTestId('calendar-filter-todos')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Almoço')).toBeInTheDocument();
  });

  /* Pedido 2026-09-27: na "Prova" só há "Por realizar" e "Concluídas" —
     abre em "Por realizar" — e a agenda lista todas as provas desse estado
     em vez das do dia escolhido. */
  it('"Prova" tem só "Por realizar" e "Concluídas", e abre em "Por realizar"', () => {
    renderCalendario();
    expect(screen.queryByTestId('calendar-filter-prova-concluida')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('calendar-filter-prova'));
    expect(screen.getByTestId('calendar-filter-prova-por_realizar')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('calendar-filter-prova-concluida')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('calendar-filter-prova-todas')).not.toBeInTheDocument();
    expect(screen.getByText('Prova por fazer')).toBeInTheDocument();
    expect(screen.queryByText('Prova feita')).not.toBeInTheDocument();
    expect(screen.queryByText('Corrida da tarde')).not.toBeInTheDocument();
    expect(screen.getByTestId('calendar-filter-clear')).toHaveTextContent('Provas por realizar');
    // Bloco C da 20.ª (área 1, P3 7): o × não encolhe, mesmo com o nome em duas linhas.
    expect(screen.getByTestId('calendar-filter-clear').querySelector('svg')).toHaveClass('shrink-0');

    fireEvent.click(screen.getByTestId('calendar-filter-prova-concluida'));
    expect(screen.queryByText('Prova por fazer')).not.toBeInTheDocument();
    expect(screen.getByText('Prova feita')).toBeInTheDocument();

    // Sair da "Prova" esquece o estado: voltar a ela começa em "Por realizar".
    fireEvent.click(screen.getByTestId('calendar-filter-corrida'));
    fireEvent.click(screen.getByTestId('calendar-filter-prova'));
    expect(screen.getByTestId('calendar-filter-prova-por_realizar')).toHaveAttribute('aria-pressed', 'true');
  });

  // 18.ª crítica, P2: «5 provas por realizar» contava as que já passaram sem resultado.
  it('as que passaram sem resultado dizem-se «por registar» no título', () => {
    useAppStore.setState({ raceEvents: [
      { id: 'a', name: 'Futura', date: iso(addMonths(HOJE, 1)), distance_km: 10, status: 'agendada', race_type: 'estrada' },
      { id: 'b', name: 'Passada', date: iso(addMonths(HOJE, -1)), distance_km: 10, status: 'agendada', race_type: 'estrada' },
    ] });
    renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-prova'));
    expect(screen.getByTestId('calendar-list-title').textContent).toBe('1 prova por realizar e 1 por registar');
  });

  it('lista todas as provas do estado, não só as do dia, 5 de cada vez', () => {
    // 7 por realizar em meses diferentes e 2 concluídas.
    const porFazer = Array.from({ length: 7 }, (_, i) => ({
      id: `pf-${i}`, name: `Prova futura ${i + 1}`, date: iso(addMonths(HOJE, i + 1)), distance_km: 10, status: 'agendada', race_type: 'estrada',
    }));
    const feitas = [
      { id: 'f-1', name: 'Feita antiga', date: iso(addMonths(HOJE, -6)), distance_km: 10, status: 'concluida', race_type: 'estrada' },
      { id: 'f-2', name: 'Feita recente', date: iso(addMonths(HOJE, -1)), distance_km: 10, status: 'concluida', race_type: 'estrada' },
    ];
    useAppStore.setState({ raceEvents: [...porFazer, ...feitas] });
    renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-prova'));

    expect(screen.getByTestId('calendar-list-title').textContent).toBe('7 provas por realizar');
    // Da mais próxima para a mais distante: as 5 primeiras.
    // Só o nome (o primeiro nó de texto): o resto do parágrafo são as pílulas.
    const nomes = () => screen.queryAllByText(/^Prova futura \d$/).map((n) => n.firstChild.textContent);
    expect(nomes()).toEqual(['Prova futura 1', 'Prova futura 2', 'Prova futura 3', 'Prova futura 4', 'Prova futura 5']);
    expect(screen.getByTestId('race-list-pager')).toHaveTextContent('Página 1 de 2');
    expect(screen.getByRole('button', { name: /Anteriores/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Seguintes/ }));
    expect(nomes()).toEqual(['Prova futura 6', 'Prova futura 7']);
    expect(screen.getByTestId('race-list-pager')).toHaveTextContent('Página 2 de 2');
    expect(screen.getByRole('button', { name: /Seguintes/ })).toBeDisabled();
    // O "Seguintes" desativou-se: o foco foi para o título da lista.
    expect(screen.getByTestId('calendar-list-title')).toHaveFocus();

    // Mudar de estado volta à primeira página; as concluídas, da mais recente.
    fireEvent.click(screen.getByTestId('calendar-filter-prova-concluida'));
    expect(screen.getByTestId('calendar-list-title').textContent).toBe('2 provas concluídas');
    expect(screen.queryAllByText(/^Feita /).map((n) => n.firstChild.textContent)).toEqual(['Feita recente', 'Feita antiga']);
    // Até 5 não há paginação.
    expect(screen.queryByTestId('race-list-pager')).not.toBeInTheDocument();
  });

  it('sem provas no estado, o vazio diz qual', () => {
    useAppStore.setState({ raceEvents: [PROVAS[0]] });
    renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-prova'));
    fireEvent.click(screen.getByTestId('calendar-filter-prova-concluida'));
    expect(screen.getByText('Ainda sem provas concluídas')).toBeInTheDocument();
    expect(screen.getByTestId('calendar-list-title').textContent).toBe('0 provas concluídas');
  });

  it('o dia vazio diz porquê, e o nome do filtro ao lado do dia tira-o', () => {
    renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-corpo'));
    expect(screen.getByText('Sem avaliações neste dia')).toBeInTheDocument();

    const chip = screen.getByTestId('calendar-filter-clear');
    expect(chip).toHaveAccessibleName('Tirar o filtro: Corpo');
    fireEvent.click(chip);
    expect(screen.getByText('Almoço')).toBeInTheDocument();
    expect(screen.queryByTestId('calendar-filter-clear')).not.toBeInTheDocument();
  });

  // 19.ª crítica, P2: o botão sai com o filtro e o foco caía no body.
  it('tirar o filtro leva o foco ao «Tudo»', async () => {
    renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-corpo'));
    const chip = screen.getByTestId('calendar-filter-clear');
    chip.focus();
    fireEvent.click(chip);
    await waitFor(() => expect(screen.getByTestId('calendar-filter-todos')).toHaveFocus());
  });

  it('a grelha só acende o dia de prova com o que o filtro deixa ver', () => {
    const outro = new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate() === 1 ? 2 : 1);
    useAppStore.setState({
      raceEvents: [{ id: 'race-c', name: 'Outra prova', date: iso(outro), distance_km: 10, status: 'agendada', race_type: 'estrada' }],
    });
    renderCalendario();
    const dia = () => screen.getByTestId(`calendar-day-${iso(outro)}`);

    expect(dia().className).toContain('--race-from');
    fireEvent.click(screen.getByTestId('calendar-filter-corrida'));
    expect(dia().className).not.toContain('--race-from');

    fireEvent.click(screen.getByTestId('calendar-filter-prova'));
    fireEvent.click(screen.getByTestId('calendar-filter-prova-concluida'));
    expect(dia().className).not.toContain('--race-from');
    fireEvent.click(screen.getByTestId('calendar-filter-prova-por_realizar'));
    expect(dia().className).toContain('--race-from');
  });

  it('voltar do hub repõe o mês, o dia e o filtro; mudar de separador esquece-os', () => {
    const proximoMes = addMonths(HOJE, 1);
    const dia15 = iso(new Date(proximoMes.getFullYear(), proximoMes.getMonth(), 15));

    const { unmount } = renderCalendario();
    fireEvent.click(screen.getByRole('button', { name: 'Mês seguinte' }));
    fireEvent.click(screen.getByTestId(`calendar-day-${dia15}`));
    fireEvent.click(screen.getByTestId('calendar-filter-corrida'));

    // O hub tapa o Calendário: o separador continua a ser o Calendário.
    unmount();
    expect(useAppStore.getState().calendarView).toEqual({
      month: iso(proximoMes),
      selected: dia15,
      filter: { type: 'corrida', raceStatus: 'todas' },
      racePage: 0,
    });

    renderCalendario();
    expect(screen.getByText(format(proximoMes, 'MMMM yyyy', { locale: pt }))).toBeInTheDocument();
    expect(screen.getByText(format(new Date(`${dia15}T00:00:00`), 'dd MMMM yyyy', { locale: pt }))).toBeInTheDocument();
    expect(screen.getByTestId('calendar-filter-corrida')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('calendar-filter-clear')).toHaveTextContent('Corridas');

    // Mudar de separador esquece o sítio: a visita seguinte começa em hoje.
    expect(useAppStore.getState().setActiveTab('home')).toBe(true);
    expect(useAppStore.getState().calendarView).toBeNull();
  });

  it('voltar do hub repõe também a página da lista de provas', () => {
    const porFazer = Array.from({ length: 7 }, (_, i) => ({
      id: `pf-${i}`, name: `Prova futura ${i + 1}`, date: iso(addMonths(HOJE, i + 1)), distance_km: 10, status: 'agendada', race_type: 'estrada',
    }));
    useAppStore.setState({ raceEvents: porFazer });
    const { unmount } = renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-prova'));
    fireEvent.click(screen.getByRole('button', { name: /Seguintes/ }));
    unmount();
    expect(useAppStore.getState().calendarView).toMatchObject({ filter: { type: 'prova', raceStatus: 'por_realizar' }, racePage: 1 });

    renderCalendario();
    expect(screen.getByTestId('race-list-pager')).toHaveTextContent('Página 2 de 2');
    expect(screen.getByText('Prova futura 6')).toBeInTheDocument();
  });

  it('a lista encolheu: a página guardada acompanha a que se vê', () => {
    const porFazer = Array.from({ length: 6 }, (_, i) => ({
      id: `pf-${i}`, name: `Prova futura ${i + 1}`, date: iso(addMonths(HOJE, i + 1)), distance_km: 10, status: 'agendada', race_type: 'estrada',
    }));
    useAppStore.setState({ raceEvents: porFazer });
    const { unmount } = renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-prova'));
    fireEvent.click(screen.getByRole('button', { name: /Seguintes/ }));
    // A única prova da página 2 sai (concluída noutro ecrã).
    act(() => { useAppStore.setState({ raceEvents: porFazer.slice(0, 5) }); });
    expect(screen.queryByTestId('race-list-pager')).not.toBeInTheDocument();
    expect(screen.getByText('Prova futura 1')).toBeInTheDocument();
    unmount();
    expect(useAppStore.getState().calendarView.racePage).toBe(0);
  });

  it('sem sessão (saiu-se da conta com o Calendário aberto), não guarda nada', () => {
    const { unmount } = renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-corrida'));
    useAppStore.setState({ session: null });
    unmount();
    expect(useAppStore.getState().calendarView).toBeNull();
  });

  it('desmontado por uma mudança de separador, não guarda nada', () => {
    const { unmount } = renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-corrida'));
    useAppStore.getState().setActiveTab('home');
    unmount();
    expect(useAppStore.getState().calendarView).toBeNull();
  });

  it('a data de um registo acabado de gravar manda, e tira o filtro para ele não ficar escondido', () => {
    useAppStore.setState({
      calendarView: { month: iso(addMonths(HOJE, 3)), selected: iso(addMonths(HOJE, 3)), filter: { type: 'nutricao' } },
      pendingCalendarDate: HOJE_ISO,
    });
    renderCalendario();
    expect(screen.getByTestId('calendar-filter-todos')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(format(HOJE, 'MMMM yyyy', { locale: pt }))).toBeInTheDocument();
    expect(screen.getByText('Prova por fazer')).toBeInTheDocument();
  });
});

/* Apagar a corrida que cumpriu um treino do plano, ou que concluiu uma
   prova, solta-os na BD (trigger 20260928205037 e seguinte): o store tem de
   trazer o plano e as provas de novo, senão o Início continuava a dá-los por
   feitos até recarregar. */
describe('Calendário — apagar uma corrida recarrega o plano e as provas', () => {
  beforeEach(() => {
    mocks.deleted.length = 0;
  });

  it('«Editar» abre o registo sem rebentar (havia um hook depois de um return)', async () => {
    useAppStore.setState({
      runs: [{ id: 'run-1', date: iso(HOJE), name: 'Rodagem', kind: 'treino', training_type: 'continuo', distance_km: 5, duration_seconds: 1800 }],
      gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], pendingCalendarDate: null,
    });
    renderCalendario();
    fireEvent.click(screen.getByRole('button', { name: /Ver tudo da corrida/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Editar$/ }));
    await waitFor(() => expect(screen.queryByTestId('calendar-filter')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Fechar/ })).toBeInTheDocument();
  });

  it('depois de apagar, pede o plano e as provas outra vez', async () => {
    const reloadAfterRunDeleted = vi.fn(() => Promise.resolve());
    const original = useAppStore.getState().reloadAfterRunDeleted;
    useAppStore.setState({
      runs: [{ id: 'run-1', date: iso(HOJE), name: 'Rodagem', kind: 'treino', training_type: 'continuo', distance_km: 5, duration_seconds: 1800 }],
      gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], pendingCalendarDate: null,
      reloadAfterRunDeleted,
    });
    try {
      renderCalendario();
      fireEvent.click(screen.getByRole('button', { name: /Ver tudo da corrida/ }));
      fireEvent.click(await screen.findByRole('button', { name: /^Eliminar$/ }));
      const popup = await screen.findByRole('dialog');
      fireEvent.click(within(popup).getByRole('button', { name: /Eliminar/ }));
      // Com «Anular» à vista, o servidor ainda não sabe; tocar no aviso acaba-o e elimina.
      const aviso = await screen.findByText('Corrida eliminada.');
      expect(useAppStore.getState().runs).toEqual([]);
      expect(mocks.deleted).toEqual([]);
      fireEvent.click(aviso);
      await waitFor(() => expect(mocks.deleted).toEqual(['run-1']));
      await waitFor(() => expect(reloadAfterRunDeleted).toHaveBeenCalledTimes(1));
    } finally {
      useAppStore.setState({ reloadAfterRunDeleted: original });
    }
  });
});

/* Bug #117 (2026-11-09, o Rui): «Porque aparece duas vezes a mesma prova?» — no dia de uma prova
   concluída, o cartão da prova e o da corrida que a registou (kind 'competicao', race_id da prova).
   Agora é um cartão só (com o resultado) e uma marca só no dia. */
describe('Calendário — a prova aparece uma vez só (#117)', () => {
  const ONTEM = new Date(HOJE); ONTEM.setDate(HOJE.getDate() - 1);
  const DIA = iso(HOJE);
  const CONCLUIDA = { ...PROVA, id: 'race-cascais', name: 'Cascais Oeiras Lisboa', distance_km: 10, status: 'concluida' };
  const CORRIDA_DA_PROVA = { id: 'run-prova', date: DIA, name: 'Cascais Oeiras Lisboa', kind: 'competicao', race_id: 'race-cascais', distance_km: 10, duration_seconds: 2832, details: { official_time_seconds: 2830 } };
  const AQUECIMENTO = { id: 'run-aquec', date: DIA, name: 'Aquecimento', kind: 'treino', training_type: 'recuperacao', distance_km: 2, duration_seconds: 720 };

  beforeEach(() => {
    useAppStore.setState({ gymSessions: [], meals: [], bodyAssessments: [], pendingCalendarDate: null, calendarView: null });
  });

  it('a corrida ligada vai no cartão da prova (com o resultado), não num cartão à parte; a grelha tem uma marca de prova', () => {
    useAppStore.setState({ runs: [CORRIDA_DA_PROVA], raceEvents: [CONCLUIDA] });
    renderCalendario();
    expect(screen.getAllByText('Cascais Oeiras Lisboa')).toHaveLength(1);
    expect(screen.getByTestId('race-card-result')).toHaveTextContent(/^Resultado: 47:10 · /);
    const dia = screen.getByTestId(`calendar-day-${DIA}`);
    expect(dia.querySelectorAll('span.flex-1')).toHaveLength(1);
  });

  it('uma corrida desse dia que não é a da prova continua com o seu cartão e a sua marca', () => {
    useAppStore.setState({ runs: [CORRIDA_DA_PROVA, AQUECIMENTO], raceEvents: [CONCLUIDA] });
    renderCalendario();
    expect(screen.getByText('Aquecimento')).toBeInTheDocument();
    expect(screen.getAllByText('Cascais Oeiras Lisboa')).toHaveLength(1);
    expect(screen.getByTestId(`calendar-day-${DIA}`).querySelectorAll('span.flex-1')).toHaveLength(2);
  });

  it('no filtro «Corrida» (a prova escondida) a corrida da prova volta a aparecer', () => {
    useAppStore.setState({ runs: [CORRIDA_DA_PROVA], raceEvents: [CONCLUIDA] });
    renderCalendario();
    fireEvent.click(screen.getByRole('button', { name: /^Corrida$/ }));
    expect(screen.getAllByText('Cascais Oeiras Lisboa')).toHaveLength(1);
    expect(screen.queryByTestId('race-card-result')).toBeNull();
  });

  it('noutro dia que não o da prova, a corrida tem o seu cartão', () => {
    useAppStore.setState({ runs: [{ ...CORRIDA_DA_PROVA, date: iso(ONTEM) }], raceEvents: [CONCLUIDA] });
    renderCalendario();
    expect(screen.getByTestId(`calendar-day-${iso(ONTEM)}`).querySelectorAll('span.flex-1').length).toBeGreaterThan(0);
  });
});

describe('Calendário — a folha da análise ao guardar', () => {
  const HOJE_ISO = iso(HOJE);
  beforeEach(() => {
    useAppStore.setState({ raceEvents: [], runs: [], gymSessions: [], bodyAssessments: [], meals: [{ id: 'meal-1', date: HOJE_ISO, meal_type: 'almoco', name: 'Almoço', meal_items: [], total_calories: 600 }], pendingCalendarDate: null, calendarView: null, activeTab: 'calendario', navGuard: null, session: { user: { id: 'u1' } } });
  });

  /* A análise ao guardar: a folha da análise não fecha sozinha. Lida durante mais de um minuto, ao fechar o foco
     continua a ir para o cartão (a espera era de ~1 min e desistia). */
  it('com a folha da análise aberta mais de um minuto, ao fechar o foco vai para o cartão', async () => {
    const { setDesignV2 } = await import('../../utils/designV2');
    act(() => setDesignV2(true));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => { vi.useRealTimers(); act(() => setDesignV2(false)); useAppStore.setState({ newlyCreatedRecord: null }); });
    Element.prototype.scrollIntoView = vi.fn();
    onTestFinished(() => { delete Element.prototype.scrollIntoView; });
    useAppStore.setState({ pendingCalendarDate: HOJE_ISO, newlyCreatedRecord: { type: 'meal', record: { id: 'meal-1', date: HOJE_ISO, meal_items: [], coach_notes: 'Bom almoço.' }, analysis: true, label: 'Refeição registada' } });
    renderCalendario();
    const cartao = document.querySelector('[data-record-key="meal-meal-1"]').firstElementChild;
    const folha = await screen.findByRole('dialog', { name: 'Refeição registada' });
    await act(async () => { vi.advanceTimersByTime(90000); });
    fireEvent.click(within(folha).getByTestId('created-record-close'));
    await act(async () => { vi.advanceTimersByTime(2000); });
    await waitFor(() => expect(cartao).toHaveFocus());
  });

});
