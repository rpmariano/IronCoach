import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import RaceHubView from './RaceHubView';
import { buildCourseProfile } from '@formulas/courseProfile.ts';
import { useAppStore } from '../../store';
import { todayISO } from '../../lib/utils';

// A galeria assina as URLs do bucket privado race-memories na hora; o
// balanço da Carol pede-se ao coach-chat (RaceBalanceCard) — aqui responde
// com um balanço fixo, para os testes do hub não dependerem dele.
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), from: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    // Só para contar: o hub não lê tabelas (as da competição só na prova de
    // uma jornada de quem está inscrito — ver "o bloco Troféu", no fim).
    from: (...args) => mocks.from(...args),
    storage: {
      from: () => ({
        createSignedUrl: (path) => Promise.resolve({ data: { signedUrl: `https://signed/${path}` }, error: null }),
      }),
    },
  },
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));
beforeEach(() => {
  mocks.from.mockReset().mockImplementation(() => { throw new Error('sem rede nos testes'); });
  mocks.invoke.mockReset().mockResolvedValue({ data: { model_message: { id: 'm1', content: 'Balanço de teste.' }, suggestions: [] }, error: null });
});

/* Ponto 7 do redesenho 6c — mock "Hub de prova · depois da prova".
   Uma prova já corrida deixa de mostrar contagem decrescente, previsão e
   macrociclo por cumprir: mostra o tempo final, o balanço da Carol e o
   ciclo fechado. O estado não tem dados no modo demo (não há provas
   passadas com corrida de competição), por isso é aqui que se cobre. */

const pastDateISO = (daysAgo) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
};

const RACE_DATE = pastDateISO(10);

const RACE = {
  id: 'race-1',
  name: 'Meia de Lisboa',
  date: RACE_DATE,
  distance_km: 21.1,
  race_type: 'estrada',
  race_priority: 'a',
  target_time: '1:52:00',
  status: 'concluida',
};

const PROFILE = { experience_level: 'medio' };

// 6822 s = 1:53:42 sobre 21,1 km.
const RACE_RUN = {
  id: 'run-1',
  kind: 'competicao',
  date: RACE_DATE,
  name: 'Meia de Lisboa',
  distance_km: 21.1,
  duration_seconds: 6822,
};

describe('RaceHubView — hub depois da prova', () => {
  /* O resultado edita-se no registo da corrida (pedido 2026-09-13): o hub
     reabre-o em modo prova pelo store, com a corrida ligada. */
  it('"Editar o registo" reabre o registo da corrida em modo prova', () => {
    const originais = { openRaceRun: useAppStore.getState().openRaceRun };
    const openRaceRun = vi.fn();
    useAppStore.setState({ openRaceRun });
    try {
      render(<RaceHubView race={RACE} runs={[{ ...RACE_RUN, race_id: 'race-1' }]} profile={PROFILE} />);

      fireEvent.click(screen.getByTestId('race-hub-edit-run'));
      // openRaceRun fecha a prova em edição por si (store).
      expect(openRaceRun).toHaveBeenCalledWith('race-1', 'run-1');
    } finally {
      useAppStore.setState(originais); // o store é partilhado pelos testes seguintes
    }
  });

  it('sem corrida registada não há registo para editar', () => {
    render(<RaceHubView race={RACE} runs={[]} profile={PROFILE} />);
    expect(screen.queryByTestId('race-hub-edit-run')).not.toBeInTheDocument();
  });

  it('com a corrida da prova registada, mostra "Prova concluída" e o tempo final como número herói', () => {
    render(<RaceHubView race={RACE} runs={[RACE_RUN]} profile={PROFILE} />);

    expect(screen.getByTestId('race-hub-completed')).toBeInTheDocument();
    // O rótulo do herói — a conquista "Prova concluída" da secção das
    // conquistas repete o mesmo texto de propósito.
    expect(screen.getByTestId('race-hub-eyebrow')).toHaveTextContent('Prova concluída');
    expect(screen.getByText('Meia de Lisboa')).toBeInTheDocument();

    const hero = screen.getByTestId('race-final-time');
    expect(hero).toHaveTextContent('1:53:42');
    // Número herói: 44px (--text-num-lg), como o mock.
    expect(hero).toHaveStyle({ fontSize: 'var(--text-num-lg)' });

    // O objetivo fica ao lado do tempo, para se poderem comparar.
    expect(screen.getByText('Objetivo')).toBeInTheDocument();
    expect(screen.getByText('1:52:00')).toBeInTheDocument();

    // O balanço da Carol e o ciclo fechado.
    expect(screen.getByText('Balanço da Carol')).toBeInTheDocument();
    expect(screen.getByText(/^Ciclo de \d+ semanas$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Marcar a próxima prova/ })).toBeInTheDocument();
  });

  /* 2026-10-05: o "Falar com a Carol" da prova concluída leva a prova ao
     chat (era só mudar de separador). */
  it('"Falar com a Carol" na prova concluída leva a prova ao chat', () => {
    const originais = { setActiveTab: useAppStore.getState().setActiveTab, setCoachIntent: useAppStore.getState().setCoachIntent };
    const setActiveTab = vi.fn(() => true);
    const setCoachIntent = vi.fn();
    useAppStore.setState({ setActiveTab, setCoachIntent });
    try {
      render(<RaceHubView race={RACE} runs={[RACE_RUN]} profile={PROFILE} />);
      const falar = screen.getByTestId('race-done-talk');
      expect(falar.querySelector('svg.lucide-message-circle')).not.toBeNull();
      fireEvent.click(falar);
      expect(setCoachIntent).toHaveBeenCalledWith({ kind: 'say', text: `Já fiz a prova «${RACE.name}». O que fazemos a seguir?` });
      expect(setActiveTab).toHaveBeenCalledWith('coach');
    } finally {
      useAppStore.setState(originais);
    }
  });

  it('sem corrida de competição nesse dia, convida a registá-la em vez de inventar um tempo', () => {
    render(<RaceHubView race={RACE} runs={[]} profile={PROFILE} />);

    expect(screen.getByTestId('race-hub-completed')).toBeInTheDocument();
    expect(screen.queryByTestId('race-final-time')).not.toBeInTheDocument();
    expect(screen.getByText(/Não tenho a corrida desta prova/)).toBeInTheDocument();

    const cta = screen.getByRole('button', { name: 'Registar a prova' });
    expect(cta).toBeInTheDocument();
    // Lote 7: o conjunto fechado (48 px pela .v2-btn).
    expect(cta).toHaveClass('v2-btn', 'is-race');
  });

  it('uma corrida de TREINO no dia da prova não conta como o tempo final', () => {
    render(
      <RaceHubView
        race={RACE}
        runs={[{ ...RACE_RUN, kind: 'treino' }]}
        profile={PROFILE}
      />
    );

    expect(screen.queryByTestId('race-final-time')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registar a prova' })).toBeInTheDocument();
  });

  it('o que só faz sentido antes da prova sai do ecrã: contagem, previsão e macrociclo por cumprir', () => {
    render(<RaceHubView race={RACE} runs={[RACE_RUN]} profile={PROFILE} />);

    // Pelos testids do hub de antes da prova (os textos antigos já não existiam: passavam sempre).
    expect(screen.getByTestId('race-hub-completed')).toBeInTheDocument();
    expect(screen.queryByTestId('race-hub-prerace')).not.toBeInTheDocument();
    expect(screen.queryByTestId('race-hub-countdown')).not.toBeInTheDocument();
    expect(screen.queryByTestId('race-forecast')).not.toBeInTheDocument();
  });

  it('uma prova ainda por correr continua no hub normal', () => {
    const future = new Date();
    future.setDate(future.getDate() + 120);
    const futureRace = { ...RACE, date: future.toISOString().slice(0, 10), status: 'planeada' };

    render(<RaceHubView race={futureRace} runs={[]} profile={PROFILE} />);

    expect(screen.queryByTestId('race-hub-completed')).not.toBeInTheDocument();
    expect(screen.getByTestId('race-hub-countdown')).toBeInTheDocument();
    // Ainda falta correr — não há nada para registar.
    expect(screen.queryByTestId('race-hub-register')).not.toBeInTheDocument();
  });
});

/* O parecer antes do ciclo com os planos do store (revisão de 2026-09-26):
   com uma manutenção aceite que já tem intervalos esta semana, "corrida fácil
   e força no ginásio" contradizia o plano real. */
describe('RaceHubView — o parecer antes do ciclo', () => {
  const emDias = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const longe = { ...RACE, date: emDias(180), status: 'planeada' };
  let originais;
  beforeEach(() => {
    const { coachPlans, coachPlanItems } = useAppStore.getState();
    originais = { coachPlans, coachPlanItems };
  });
  afterEach(() => useAppStore.setState(originais)); // o store é partilhado pelos testes seguintes

  it('com um plano de treino aceite em vigor, manda seguir o plano', () => {
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: emDias(-3), period_end: emDias(10) }],
      coachPlanItems: [{ id: 'i1', plan_id: 'p1', kind: 'corrida', training_type: 'intervalos', planned_date: emDias(1), status: 'pendente' }],
    });
    render(<RaceHubView race={longe} runs={[]} profile={PROFILE} />);

    expect(screen.getAllByText(/Até lá, segue o plano que acordámos\./).length).toBeGreaterThan(0);
    expect(screen.queryByText(/a conversar, com regularidade e força no ginásio/)).not.toBeInTheDocument();
  });

  it('sem plano aceite, o conselho de antes do ciclo', () => {
    useAppStore.setState({ coachPlans: [], coachPlanItems: [] });
    render(<RaceHubView race={longe} runs={[]} profile={PROFILE} />);

    expect(screen.getAllByText(/Até lá, corrida fácil, a conversar/).length).toBeGreaterThan(0);
  });
});

/* "Marcar como concluída" no hub (pedido 2026-09-12): no cartão "Prova &
   Recuperação", só ativo a partir do dia da prova, com confirmação; passada
   a data, no estado pós-prova. Some com corrida ligada. */
describe('RaceHubView — marcar como concluída', () => {
  const hoje = todayISO();
  // A fase da prova abre-se pelo botão dela, no macrociclo (recolhido: abre-se primeiro).
  const expandRecovery = () => {
    const macro = screen.getByTestId('race-hub-macro');
    const toggle = macro.querySelector(':scope > h2 > button');
    if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
    fireEvent.click(screen.getByTestId('race-hub-phase-race_recovery').querySelector('button'));
  };

  it('antes do dia da prova o botão existe mas está desativado, com a pista de quando fica disponível', () => {
    const future = new Date();
    future.setDate(future.getDate() + 30);
    const onMarkCompleted = vi.fn();
    render(<RaceHubView race={{ ...RACE, date: future.toISOString().slice(0, 10), status: 'agendada' }} runs={[]} profile={PROFILE} onMarkCompleted={onMarkCompleted} />);

    expandRecovery();
    const btn = screen.getByTestId('race-hub-mark-completed');
    expect(btn).toBeDisabled();
    expect(screen.getByText('Disponível a partir do dia da prova.')).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onMarkCompleted).not.toHaveBeenCalled();
  });

  it('no dia da prova, pede confirmação e só depois avisa o pai', () => {
    useAppStore.setState({ activeTab: 'corrida', navGuard: null, runRacePrefill: null });
    const race = { ...RACE, date: hoje, status: 'agendada' };
    const onMarkCompleted = vi.fn();
    render(<RaceHubView race={race} runs={[]} profile={PROFILE} onMarkCompleted={onMarkCompleted} />);

    expandRecovery();
    const btn = screen.getByTestId('race-hub-mark-completed');
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(screen.getByText('Marcar a prova como concluída?')).toBeInTheDocument();
    expect(onMarkCompleted).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Sim, concluída/i }));
    expect(onMarkCompleted).toHaveBeenCalledWith(race);
  });

  it('passada a data e ainda "agendada", a ação está no estado pós-prova, ao lado de "Registar a prova"', () => {
    const onMarkCompleted = vi.fn();
    render(<RaceHubView race={{ ...RACE, status: 'agendada' }} runs={[]} profile={PROFILE} onMarkCompleted={onMarkCompleted} />);

    expect(screen.getByTestId('race-hub-completed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registar a prova' })).toBeInTheDocument();
    expect(screen.getByTestId('race-hub-mark-completed')).toBeEnabled();
  });

  it('com a corrida da prova ligada, ou já concluída, ou sem callback, não aparece', () => {
    const { unmount } = render(<RaceHubView race={{ ...RACE, date: hoje, status: 'agendada' }} runs={[{ ...RACE_RUN, date: hoje, race_id: 'race-1' }]} profile={PROFILE} onMarkCompleted={vi.fn()} />);
    expect(screen.queryByTestId('race-hub-mark-completed')).not.toBeInTheDocument();
    unmount();

    const second = render(<RaceHubView race={RACE} runs={[]} profile={PROFILE} onMarkCompleted={vi.fn()} />);
    expect(screen.queryByTestId('race-hub-mark-completed')).not.toBeInTheDocument();
    second.unmount();

    render(<RaceHubView race={{ ...RACE, date: hoje, status: 'agendada' }} runs={[]} profile={PROFILE} />);
    expandRecovery();
    expect(screen.queryByTestId('race-hub-mark-completed')).not.toBeInTheDocument();
  });
});

/* Prova concluída (specs/prova-concluida.md): a corrida encontra-se por
   runs.race_id — a data só serve para os registos anteriores a essa coluna —
   e as memórias do dia ganham galeria própria. */
describe('RaceHubView — a corrida da prova e as memórias', () => {
  it('encontra a corrida por race_id mesmo registada noutro dia', () => {
    render(
      <RaceHubView
        race={RACE}
        // Registada três dias DEPOIS da prova: pela data, este hub nunca a
        // encontrava.
        runs={[{ ...RACE_RUN, date: pastDateISO(7), race_id: 'race-1' }]}
        profile={PROFILE}
      />
    );

    // Antes de haver race_id, isto não aparecia: a busca era pela data.
    expect(screen.getByTestId('race-final-time')).toHaveTextContent('1:53:42');
  });

  it('mostra a galeria: medalha, diploma em PDF e as fotografias', async () => {
    render(
      <RaceHubView
        race={{
          ...RACE,
          medal_path: 'u1/race-1/medal.jpg',
          diploma_path: 'u1/race-1/diploma.pdf',
          photo_paths: ['u1/race-1/photo-1.jpg', 'u1/race-1/photo-2.jpg'],
        }}
        runs={[RACE_RUN]}
        profile={PROFILE}
      />
    );

    const galeria = await screen.findByTestId('race-memories-gallery');
    await waitFor(() => expect(screen.getByAltText('A medalha da prova')).toHaveAttribute('src', 'https://signed/u1/race-1/medal.jpg'));
    // Um PDF não se mostra em miniatura — abre-se.
    const diploma = screen.getByRole('link', { name: /Abrir diploma/ });
    expect(diploma).toHaveAttribute('href', 'https://signed/u1/race-1/diploma.pdf');
    expect(galeria).toContainElement(diploma);

    const fotos = screen.getAllByRole('button', { name: /Ver a fotografia \d+ em ecrã inteiro/ });
    expect(fotos).toHaveLength(2);
    // Piso de toque em cada miniatura.
    expect(fotos[0]).toHaveStyle({ minHeight: 'var(--tap)', minWidth: 'var(--tap)' });
  });

  it('sem memórias nenhumas, convida a guardá-las em vez de mostrar uma galeria vazia', () => {
    render(<RaceHubView race={RACE} runs={[RACE_RUN]} profile={PROFILE} />);

    expect(screen.queryByTestId('race-memories-gallery')).not.toBeInTheDocument();
    expect(screen.getByTestId('race-memories-invite')).toHaveTextContent('Guardar as memórias da prova');
  });

  it('sem corrida ligada não há convite às memórias — primeiro regista-se a prova', () => {
    render(<RaceHubView race={RACE} runs={[]} profile={PROFILE} />);

    expect(screen.queryByTestId('race-memories-invite')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registar a prova' })).toBeInTheDocument();
  });

  it('no dia da prova, o hub normal já oferece "Registar a prova"', () => {
    const hoje = todayISO();
    useAppStore.setState({ activeTab: 'corrida', navGuard: null, runRacePrefill: null });

    render(<RaceHubView race={{ ...RACE, date: hoje, status: 'agendada' }} runs={[]} profile={PROFILE} />);

    expect(screen.queryByTestId('race-hub-completed')).not.toBeInTheDocument();
    const cta = screen.getByTestId('race-hub-register');
    expect(cta).toHaveTextContent('Registar a prova');
    // Lote 7: o conjunto fechado (48 px pela .v2-btn).
    expect(cta).toHaveClass('v2-btn', 'is-race');

    cta.click();
    expect(useAppStore.getState().runRacePrefill).toEqual({ raceId: 'race-1' });
    expect(useAppStore.getState().openCreationMode).toBe('run');
  });
});

/* Conquistas no hub (specs/gamificacao-provas.md §2): entre as memórias e o
   balanço, o que esta prova deu — e numa linha discreta o que ficou para a
   próxima. O balanço passa a ser o da prova em si (describeRaceOutcome), não
   o texto genérico do motor do plano. */
describe('RaceHubView — conquistas da prova', () => {
  const COM_OBJETIVO = { ...RACE, target_time_seconds: 6900 };

  it('mostra as conquistas desta prova entre as memórias e o balanço', () => {
    useAppStore.setState({ raceEvents: [COM_OBJETIVO] });
    render(<RaceHubView race={COM_OBJETIVO} runs={[{ ...RACE_RUN, race_id: 'race-1', details: { official_time_seconds: 6822 } }]} profile={PROFILE} />);

    const seccao = screen.getByTestId('race-hub-achievements');
    expect(seccao).toHaveTextContent('Prova concluída');
    expect(seccao).toHaveTextContent('A tua 1.ª prova');
    expect(seccao).toHaveTextContent('Objetivo batido');
    expect(seccao).toHaveTextContent('(objetivo 1:55:00)');
  });

  it('o que ficou por desbloquear fica numa linha discreta, com o número', () => {
    // 6900 + 102 = 7002 → ficou a 1:42 do objetivo.
    useAppStore.setState({ raceEvents: [COM_OBJETIVO] });
    render(<RaceHubView race={COM_OBJETIVO} runs={[{ ...RACE_RUN, race_id: 'race-1', duration_seconds: 7002, details: { official_time_seconds: 7002 } }]} profile={PROFILE} />);

    expect(screen.getByTestId('race-hub-achievements-missed'))
      .toHaveTextContent('Objetivo batido fica para a próxima: ficaste a 1:42');
  });

  it('mostra a classificação do diploma por baixo do tempo, quando existe', () => {
    useAppStore.setState({ raceEvents: [COM_OBJETIVO] });
    const run = { ...RACE_RUN, race_id: 'race-1', details: { official_time_seconds: 6822, position: 312, participants: 1850, age_group: 'M40', age_group_position: 41 } };
    render(<RaceHubView race={COM_OBJETIVO} runs={[run]} profile={{ ...PROFILE, gender: 'M' }} />);
    expect(screen.getByTestId('race-classification')).toHaveTextContent('312.º geral de 1 850 · 41.º M40');
  });

  it('mostra o tempo bruto e os parciais oficiais do diploma', () => {
    useAppStore.setState({ raceEvents: [COM_OBJETIVO] });
    const run = { ...RACE_RUN, race_id: 'race-1', details: { official_time_seconds: 6822, gun_time_seconds: 6850, official_splits: [{ km: 10, seconds: 3200 }] } };
    render(<RaceHubView race={COM_OBJETIVO} runs={[run]} profile={PROFILE} />);
    expect(screen.getByTestId('race-official-times')).toHaveTextContent('tempo bruto 1:54:10 · passagem aos 10 km 53:20');
  });

  it('o balanço é o da prova, com os números da régua única', () => {
    useAppStore.setState({ raceEvents: [COM_OBJETIVO] });
    render(<RaceHubView race={COM_OBJETIVO} runs={[{ ...RACE_RUN, race_id: 'race-1', details: { official_time_seconds: 6822 } }]} profile={PROFILE} />);

    const balanco = screen.getByTestId('race-hub-balance');
    expect(balanco).toHaveTextContent('1:53:42');
    expect(balanco).toHaveTextContent('Objetivo batido por 1:18');
  });

  it('sem corrida registada não há conquistas nenhumas para mostrar', () => {
    useAppStore.setState({ raceEvents: [COM_OBJETIVO] });
    render(<RaceHubView race={COM_OBJETIVO} runs={[]} profile={PROFILE} />);

    expect(screen.queryByTestId('race-hub-achievements')).not.toBeInTheDocument();
    expect(screen.queryByTestId('race-hub-achievements-missed')).not.toBeInTheDocument();
  });
});

/* Plano para o dia (specs/plano-de-prova.md §"Onde aparece" 1): o cartão só
   existe nos últimos 7 dias e no dia da prova, monta-se sobre a régua única
   (@formulas/racePacing.ts) e, sem objetivo nem previsão do treino, pede o
   objetivo em vez de inventar ritmos. */
describe('RaceHubView — plano para o dia', () => {
  const futureDateISO = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // A meia daqui a 3 dias, com objetivo de 1:52:00 gravado.
  const MEIA_PROXIMA = {
    ...RACE,
    date: futureDateISO(3),
    status: 'agendada',
    target_time: '1:52:00',
    target_time_seconds: 6720,
  };

  it('a 3 dias da prova, mostra a tabela com a chegada planeada, os troços e o abastecimento', () => {
    render(<RaceHubView race={MEIA_PROXIMA} runs={[]} profile={PROFILE} />);

    expect(screen.getByText('Plano para o dia')).toBeInTheDocument();
    const cartao = screen.getByTestId('race-pacing-card');

    // A chegada planeada é a soma dos troços — e dá o objetivo (bug #122).
    expect(screen.getByTestId('race-pacing-finish')).toHaveTextContent('1:52:00');
    expect(cartao).toHaveTextContent('sobre o objetivo 1:52:00');

    // Sete troços na meia, do km 0 ao 21,1, com ritmo e tempo de passagem — os primeiros à vista,
    // os outros em «Ver todos os km» (o hub reorganizado, 2026-11-22).
    const linhas = screen.getByTestId('race-pacing-rows');
    fireEvent.click(screen.getByTestId('race-pacing-all-rows'));
    expect(linhas).toHaveTextContent('km 0 a 1');
    // Os km consecutivos com o mesmo ritmo agrupam-se — o último troço fecha
    // na distância real, com vírgula decimal.
    // os últimos 10% (mínimo 1 km): da meia, do km 18 em diante
    expect(linhas).toHaveTextContent('km 18 a 21,1');
    // O arranque: o ritmo do plano + 8 s (o plano ajusta-se para a soma dar o objetivo — bug #122).
    expect(linhas).toHaveTextContent('5:27 /km');
    // Os rótulos do plano, do arranque ao final.
    expect(linhas).toHaveTextContent('controlar');
    expect(linhas).toHaveTextContent('decidir');
    expect(linhas).toHaveTextContent('acelerar');

    // Abastecimento: água de 5 em 5 km a partir da meia.
    const fuel = screen.getByTestId('race-pacing-fuel');
    expect(fuel).toHaveTextContent('km 5 · água');
    expect(fuel).toHaveTextContent('hidratos');

    // Sem percurso, o plano diz que não o conhece em vez de o inventar.
    expect(screen.getByTestId('race-pacing-notes')).toHaveTextContent('Não conheço o percurso');
  });

  it('sem objetivo nem previsão do treino, pede o objetivo e leva à edição', () => {
    const onGoToEdit = vi.fn();
    const semObjetivo = { ...RACE, date: futureDateISO(2), status: 'agendada', target_time: null, target_time_seconds: null };

    render(<RaceHubView race={semObjetivo} runs={[]} profile={PROFILE} onGoToEdit={onGoToEdit} />);

    expect(screen.getByTestId('race-pacing-card')).toHaveTextContent('Marca um objetivo de tempo para eu montar o plano');
    expect(screen.queryByTestId('race-pacing-rows')).not.toBeInTheDocument();

    const botao = screen.getByTestId('race-pacing-edit');
    expect(botao).toHaveStyle({ minHeight: 'var(--tap)' });
    fireEvent.click(botao);
    expect(onGoToEdit).toHaveBeenCalled();
  });

  it('com o percurso do site, a subida cita o troço e ajusta o ritmo', () => {
    const comPercurso = {
      ...MEIA_PROXIMA,
      web_info: {
        route_summary: 'Percurso urbano, plano até Belém.',
        route_segments: [
          { km_marker: 6.2, description: 'subida da Calçada da Ajuda', elevation: 'sobe' },
          { km_marker: 9.5, description: 'descida para Belém', elevation: 'desce' },
        ],
      },
    };

    render(<RaceHubView race={comPercurso} runs={[]} profile={PROFILE} />);

    fireEvent.click(screen.getByTestId('race-pacing-all-rows'));
    const linhas = screen.getByTestId('race-pacing-rows');
    expect(linhas).toHaveTextContent('km 6 a 7');
    expect(linhas).toHaveTextContent('subida da Calçada da Ajuda');
    expect(linhas).toHaveTextContent('descida para Belém');
    expect(linhas).toHaveTextContent('subida');
    expect(linhas).toHaveTextContent('descida');
    // Conhecendo o percurso, a nota de "não conheço" desaparece.
    expect(screen.queryByText(/Não conheço o percurso/)).not.toBeInTheDocument();
  });

  /* Bug 2026-11-14: com o GPX carregado e sem troços no site, o plano do Hub ficava sem subidas,
     enquanto a Carol já usava as do GPX. O Hub segue a mesma regra: GPX primeiro, site depois. */
  it('com o GPX carregado, o plano cita as subidas do GPX mesmo sem troços no site', () => {
    // 21,1 km para norte (≈ 50 m por ponto), plano a 50 m, com uma subida de 60 m no km 7.
    const pts = [];
    for (let i = 0; i <= 422; i += 1) {
      const km = i * 0.05;
      const ele = km <= 6 ? 50 : km <= 7 ? 50 + (km - 6) * 60 : 110;
      pts.push({ lat: 38.7 + km / 111.195, lon: -9.14, ele });
    }
    const built = buildCourseProfile(pts);
    expect(built.ok).toBe(true);
    const comGpx = {
      ...MEIA_PROXIMA,
      web_info: { route_summary: null, route_segments: null },
      course_profile: built.profile,
    };

    render(<RaceHubView race={comGpx} runs={[]} profile={PROFILE} onFetchWebInfo={vi.fn()} />);

    const linhas = screen.getByTestId('race-pacing-rows');
    // A subida é no km 7: fora dos primeiros troços à vista (o hub reorganizado, 2026-11-22).
    fireEvent.click(screen.getByTestId('race-pacing-all-rows'));
    expect(linhas).toHaveTextContent('GPX: sobe');
    expect(screen.queryByText(/Não conheço o percurso/)).not.toBeInTheDocument();
  });

  it('com o GPX carregado e site por extrair, não oferece «Buscar o percurso»', () => {
    const pts = [];
    for (let i = 0; i <= 422; i += 1) pts.push({ lat: 38.7 + (i * 0.05) / 111.195, lon: -9.14, ele: 50 + (i % 40) });
    const built = buildCourseProfile(pts);
    expect(built.ok).toBe(true);
    const base = { ...MEIA_PROXIMA, web_info: null, website: 'https://meiadelisboa.pt' };
    const { unmount } = render(<RaceHubView race={base} runs={[]} profile={PROFILE} onFetchWebInfo={vi.fn()} />);
    expect(screen.queryAllByTestId('race-pacing-fetch-route').length).toBeGreaterThan(0);
    unmount();
    render(<RaceHubView race={{ ...base, course_profile: built.profile }} runs={[]} profile={PROFILE} onFetchWebInfo={vi.fn()} />);
    expect(screen.queryByTestId('race-pacing-fetch-route')).not.toBeInTheDocument();
  });

  it('o site da prova só é link se for http(s); um «javascript:» fica texto', () => {
    const { unmount } = render(<RaceHubView race={{ ...MEIA_PROXIMA, website: 'https://meiadelisboa.pt' }} runs={[]} profile={PROFILE} onFetchWebInfo={vi.fn()} />);
    // O site está recolhido (o hub reorganizado): abre-se.
    fireEvent.click(screen.getByTestId('race-hub-site').querySelector(':scope > h2 > button'));
    expect(screen.getByRole('link', { name: 'https://meiadelisboa.pt' })).toHaveAttribute('href', 'https://meiadelisboa.pt');
    unmount();
    render(<RaceHubView race={{ ...MEIA_PROXIMA, website: 'javascript:alert(1)' }} runs={[]} profile={PROFILE} onFetchWebInfo={vi.fn()} />);
    expect(screen.getByTestId('race-website-text')).toHaveTextContent('javascript:alert(1)');
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
  });

  it('sem informação do site mas com site da prova, oferece buscar o percurso', () => {
    const onFetchWebInfo = vi.fn();
    render(
      <RaceHubView
        race={{ ...MEIA_PROXIMA, website: 'https://meiadelisboa.pt' }}
        runs={[]}
        profile={PROFILE}
        onFetchWebInfo={onFetchWebInfo}
      />
    );

    expect(screen.getByText('Sem o percurso o plano não ajusta subidas e descidas.')).toBeInTheDocument();
    const botao = screen.getByTestId('race-pacing-fetch-route');
    expect(botao).toHaveTextContent('Buscar o percurso');
    fireEvent.click(botao);
    expect(onFetchWebInfo).toHaveBeenCalled();
  });

  it('em trail o plano é por esforço e os ritmos ficam como referência', () => {
    const trail = {
      ...RACE,
      date: futureDateISO(1),
      status: 'agendada',
      race_type: 'trail',
      distance_km: 15,
      elevation_gain_m: 620,
      target_time: '1:45:00',
      target_time_seconds: 6300,
    };

    render(<RaceHubView race={trail} runs={[]} profile={PROFILE} />);

    expect(screen.getByTestId('race-pacing-card')).toHaveTextContent('por esforço');
    expect(screen.getByTestId('race-pacing-notes')).toHaveTextContent('Trail é por esforço, não por ritmo');
  });

  it('a mais de 7 dias da prova o cartão não existe — o que interessa ainda é o treino', () => {
    render(<RaceHubView race={{ ...MEIA_PROXIMA, date: futureDateISO(20) }} runs={[]} profile={PROFILE} />);

    expect(screen.queryByTestId('race-pacing-card')).not.toBeInTheDocument();
    expect(screen.queryByText('Plano para o dia')).not.toBeInTheDocument();
  });

  /* A hora de partida (specs/plano-de-prova.md, "A véspera e a hora"): sem
     ela a Carol planeia a véspera em abstrato, por isso o hub mostra-a junto
     à data e o cartão do plano pede-a quando falta. */
  it('com hora de partida, mostra-a a seguir à data no cabeçalho e "Partida às" no cartão do plano', () => {
    // A BD devolve 'HH:MM:SS' — o hub mostra 'HH:MM'.
    render(<RaceHubView race={{ ...MEIA_PROXIMA, start_time: '09:00:00' }} runs={[]} profile={PROFILE} />);

    expect(screen.getByTestId('race-hub-date')).toHaveTextContent(/· 9:00$/);
    expect(screen.getByTestId('race-pacing-start-time')).toHaveTextContent('Partida às 9:00');
    expect(screen.queryByTestId('race-pacing-start-time-missing')).not.toBeInTheDocument();
  });

  it('sem hora de partida, o cabeçalho fica só com a data e o cartão do plano pede-a, com atalho para a edição', () => {
    const onGoToEdit = vi.fn();
    render(<RaceHubView race={MEIA_PROXIMA} runs={[]} profile={PROFILE} onGoToEdit={onGoToEdit} />);

    expect(screen.getByTestId('race-hub-date').textContent).not.toContain('·');
    expect(screen.getByTestId('race-pacing-start-time-missing'))
      .toHaveTextContent('Sem hora de partida: marca-a para a Carol planear a véspera');

    fireEvent.click(screen.getByTestId('race-pacing-edit'));
    expect(onGoToEdit).toHaveBeenCalled();
  });
});

/* Pedido 2026-09-20: "dar mais relevância aos tempos que o atleta tem como
   objetivo e qual o tempo esperado com os treinos (...) no caso de provas
   concluídas tem de ficar bem claro as diferenças de objetivos pessoais, de
   treino e a realidade. Em todos os casos os objetivos devem sempre surgir
   com o tempo total e o pace." */
describe('RaceHubView — objetivo, previsão e real', () => {
  const futureDateISO = (daysAhead) => {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    return d.toISOString().slice(0, 10);
  };

  // Treino: 10 km em 48:00 (4:48 /km). Riegel sobre a meia dá ~1:40, bem
  // abaixo do objetivo de 1:52 — o objetivo é conservador.
  const TREINO = [
    { id: 'r-a', kind: 'normal', date: pastDateISO(30), distance_km: 10, duration_seconds: 2880 },
    { id: 'r-b', kind: 'normal', date: pastDateISO(20), distance_km: 14, duration_seconds: 4200 },
  ];

  it('antes da prova mostra objetivo e previsão com ritmo, e a diferença entre os dois', () => {
    const race = { ...RACE, date: futureDateISO(30), status: 'planeada', target_time_seconds: 6720 };
    render(<RaceHubView race={race} runs={TREINO} profile={PROFILE} />);

    const bloco = screen.getByTestId('race-forecast');
    expect(bloco).toBeInTheDocument();
    // O objetivo (1:52:00) e o seu ritmo, que antes não existia em lado nenhum.
    expect(bloco.textContent).toContain('1:52:00');
    expect(bloco.textContent).toContain('/km');
    // A diferença deixou de ser um exercício de cabeça do atleta: em número curto («−6:05»), com a
    // leitura por extenso no título (a frase de baixo diz o resto — uma vez só).
    expect(screen.getByTestId('race-forecast-delta').textContent).toMatch(/^\([+−]\d+:\d\d\)$/);
    expect(screen.getByTestId('race-forecast-delta').getAttribute('title')).toMatch(/mais (rápido|lento) do que o objetivo/);
  });

  it('o objetivo aparece mesmo quando só a coluna numérica está preenchida', () => {
    // Uma prova criada pela Carol grava target_time_seconds e deixa o texto
    // livre vazio; antes disso o hub escondia o objetivo que ela acabara de
    // registar, antes e depois da prova.
    const race = { ...RACE, target_time: null, target_time_seconds: 6720 };
    render(<RaceHubView race={race} runs={[{ ...RACE_RUN, race_id: 'race-1' }, ...TREINO]} profile={PROFILE} />);

    const linha = screen.getByTestId('race-times-objetivo');
    expect(linha.textContent).toContain('1:52:00');
  });

  it('depois da prova põe real, objetivo, previsão e melhor anterior lado a lado, todos com ritmo', () => {
    const anterior = { id: 'r-old', kind: 'competicao', date: pastDateISO(200), distance_km: 21.1, duration_seconds: 7200 };
    const race = { ...RACE, target_time_seconds: 6720 };
    render(<RaceHubView race={race} runs={[{ ...RACE_RUN, race_id: 'race-1' }, ...TREINO, anterior]} profile={PROFILE} />);

    const bloco = screen.getByTestId('race-times-breakdown');
    // O real: 6822 s = 1:53:42.
    expect(bloco.textContent).toContain('1:53:42');

    // O objetivo era 1:52:00 — ficou 1:42 mais lento.
    const objetivo = screen.getByTestId('race-times-objetivo');
    expect(objetivo.textContent).toContain('1:52:00');
    expect(objetivo.textContent).toMatch(/1:42 mais lento/);

    // O melhor anterior na mesma distância: 2:00:00, batido por 6:18.
    const melhor = screen.getByTestId('race-times-melhor');
    expect(melhor.textContent).toContain('2:00:00');
    expect(melhor.textContent).toMatch(/6:18 mais rápido/);

    // O que o treino previa continua lá, agora com ritmo e não só como diferença.
    expect(screen.getByTestId('race-times-previsao').textContent).toMatch(/\/km/);
  });

  it('prova concluída sem corrida associada mantém o objetivo à vista', () => {
    const race = { ...RACE, target_time: null, target_time_seconds: 6720 };
    render(<RaceHubView race={race} runs={[]} profile={PROFILE} />);

    expect(screen.queryByTestId('race-times-breakdown')).not.toBeInTheDocument();
    expect(screen.getByTestId('race-times-target-only').textContent).toContain('1:52:00');
  });
});

/* Os dois defeitos que a revisão pré-deploy apanhou na entrega dos tempos.
   Nenhum dos testes acima os via, porque todos injetavam
   `target_time_seconds` à mão — um campo que o hub NUNCA recebe em
   produção. Estes usam a forma real do que a RunAgenda lhe passa. */
describe('RaceHubView — o objetivo do rascunho da agenda', () => {
  const futura = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };

  // Exatamente o `draft` de RunAgenda: só texto livre, sem colunas numéricas.
  const DRAFT = {
    id: 'race-1', name: 'Meia', date: futura(60), distance_km: '21.1',
    race_type: 'estrada', race_priority: 'a', status: 'planeada',
    target_time: '1:52:00', target_pace: '5.18',
  };
  const TREINO = [{ id: 'r1', kind: 'normal', date: pastDateISO(20), distance_km: 10, duration_seconds: 2880 }];

  it('mostra o objetivo do rascunho, com tempo e ritmo, e compara-o com a previsão', () => {
    render(<RaceHubView race={DRAFT} runs={TREINO} profile={PROFILE} />);

    const bloco = screen.getByTestId('race-forecast');
    expect(bloco.textContent).toContain('1:52:00');
    expect(bloco.textContent).toContain('5:18 /km');
    // E deixa de mandar marcar um objetivo que ele acabou de escrever.
    expect(bloco.textContent).not.toContain('Marca um objetivo');
    expect(screen.getByTestId('race-forecast-delta')).toBeInTheDocument();
  });

  it('sem corridas nenhumas o objetivo continua à vista — conta nova é quem mais precisa dele', () => {
    render(<RaceHubView race={DRAFT} runs={[]} profile={PROFILE} />);

    const bloco = screen.getByTestId('race-forecast');
    expect(bloco.textContent).toContain('1:52:00');
    expect(bloco.textContent).toContain('Regista corridas');
    // Sem previsão não há diferença para mostrar.
    expect(screen.queryByTestId('race-forecast-delta')).not.toBeInTheDocument();
  });

  it('uma corrida com distância e sem duração não apaga o bloco', () => {
    // fastestRun só exige distance_km > 0: em primeiro no reduce, esta
    // corrida devolvia NaN e levava o bloco inteiro com ela.
    const corrompida = [{ id: 'mau', kind: 'normal', date: pastDateISO(5), distance_km: 8, duration_seconds: null }, ...TREINO];
    render(<RaceHubView race={DRAFT} runs={corrompida} profile={PROFILE} />);

    const bloco = screen.getByTestId('race-forecast');
    expect(bloco.textContent).toContain('1:52:00');
    /* O objetivo sozinho não chega como prova: passava na mesma com a
       previsão perdida. A diferença só existe se as duas sobreviverem —
       e não pode dizer "Regista corridas" a quem tem corridas. */
    expect(screen.getByTestId('race-forecast-delta')).toBeInTheDocument();
    expect(bloco.textContent).not.toContain('Regista corridas');
  });
});

/* O bloco Troféu (specs/trofeu.md §4.5, Fase 3, 2026-09-27): só na prova de
   uma jornada de quem está inscrito. Em qualquer outra prova o hub é o de
   sempre — o mesmo HTML — e não lê nada da competição. O conteúdo do bloco
   está em CupRaceBlock.test.jsx; aqui, onde entra e o que não muda. */
describe('RaceHubView — o bloco Troféu', () => {
  const inDays = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const EDITION = { id: 'ed-t', edition_no: 34, status: 'aberta', entry_mode: 'por_jornada', counting_rule: 'pct_minima', counting_value: 70, time_zone: 'Europe/Lisbon', competition: { id: 'c-t', name: 'Troféu de Teste', short_name: 'Troféu de Teste', round_label: 'Jornada' } };
  const USER = 'u-hub';
  const jornada = (date) => ({ id: 'race-j', name: 'Corrida da Jornada', date, distance_km: 8, race_type: 'estrada', race_priority: 'b', status: 'agendada', cup_round_id: 'rj' });
  const inscrito = (date) => ({
    status: 'ready', userId: USER, dismissals: [],
    editions: [EDITION],
    enrollments: [{ id: 'enr-h', user_id: USER, edition_id: 'ed-t', team_id: null, season_goal: 'participar', status: 'ativa', bib: '4321' }],
    participations: [{ id: 'p-h', enrollment_id: 'enr-h', round_id: 'rj', decision: 'vou', decision_source: 'atleta' }],
    catalog: { 'ed-t': { status: 'ready', rounds: [{ id: 'rj', edition_id: 'ed-t', round_no: 3, name: 'Corrida da Jornada', date, date_status: 'confirmada', terrain: 'estrada' }], courses: [{ round_id: 'rj', code: 'UNICO', distance_m: 8000, start_time: '10:00:00' }], overrides: [], categories: [], teams: [] } },
    results: { status: 'ready', enrollmentId: 'enr-h', rows: [], teamRows: [] },
  });
  const original = useAppStore.getState();

  afterEach(() => {
    useAppStore.setState({ session: original.session, profile: original.profile, cup: original.cup, raceEvents: original.raceEvents });
  });

  it('numa prova sem jornada, o hub é o mesmo com e sem inscrição (noutra prova), e não lê nada da competição', () => {
    const outra = { ...RACE, id: 'race-normal', date: inDays(20), status: 'agendada' };
    const j = jornada(inDays(3));
    useAppStore.setState({ session: { user: { id: USER } }, profile: { id: USER }, raceEvents: [outra, j] });

    // A cara da Carol pisca com uma duração ao acaso: fora da comparação.
    const html = (el) => el.innerHTML.replace(/--carol-blink-(dur|delay): [^;]+;/g, '');
    const sem = render(<RaceHubView race={outra} runs={[RACE_RUN]} profile={PROFILE} />);
    const antes = html(sem.container);
    sem.unmount();

    useAppStore.setState({ cup: inscrito(inDays(3)) });
    const com = render(<RaceHubView race={outra} runs={[RACE_RUN]} profile={PROFILE} />);
    expect(html(com.container)).toBe(antes);
    expect(screen.queryByTestId('cup-race-block')).not.toBeInTheDocument();
    expect(mocks.from.mock.calls.filter(([t]) => String(t).startsWith('cup_'))).toEqual([]);
  });

  it('sem inscrição nenhuma e numa prova normal, zero leituras da competição', () => {
    useAppStore.setState({ session: { user: { id: USER } }, profile: { id: USER }, cup: original.cup });
    render(<RaceHubView race={{ ...RACE, date: inDays(20), status: 'agendada' }} runs={[]} profile={PROFILE} />);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('numa jornada por correr, o bloco está no hub — na última semana, depois do plano para o dia (o hub reorganizado)', () => {
    const j = jornada(inDays(3));
    useAppStore.setState({ session: { user: { id: USER } }, profile: { id: USER }, raceEvents: [j], cup: inscrito(j.date) });
    render(<RaceHubView race={j} runs={[RACE_RUN]} profile={PROFILE} />);
    const bloco = screen.getByTestId('cup-race-block');
    expect(screen.getByTestId('cup-race-migalha')).toHaveTextContent('Troféu de Teste · J3 de 1');
    const plano = screen.getByTestId('race-pacing-card');
    expect(plano.compareDocumentPosition(bloco) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // O dorsal nunca aparece no hub.
    expect(document.body.textContent).not.toContain('4321');
  });

  it('numa jornada já corrida, o bloco entra logo a seguir ao herói, antes das memórias', () => {
    const j = { ...jornada(pastDateISO(10)), status: 'concluida' };
    useAppStore.setState({ session: { user: { id: USER } }, profile: { id: USER }, raceEvents: [j], cup: inscrito(j.date) });
    render(<RaceHubView race={j} runs={[{ ...RACE_RUN, date: j.date, distance_km: 8, race_id: 'race-j' }]} profile={PROFILE} />);
    const bloco = screen.getByTestId('cup-race-block');
    const heroi = screen.getByTestId('race-final-time');
    const memorias = screen.getByTestId('race-memories-invite');
    expect(heroi.compareDocumentPosition(bloco) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bloco.compareDocumentPosition(memorias) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bloco).toHaveTextContent('Ainda sem classificação oficial.');
  });
});

describe('RaceHubView — «Marcar a próxima prova» passa pelo navGuard', () => {
  afterEach(() => { useAppStore.setState({ navGuard: null, editingRaceId: null, openCreationMode: null }); });

  it('com um guard a recusar (alterações por gravar), fica onde está e não larga a prova', () => {
    const guard = vi.fn(() => false);
    useAppStore.setState({ navGuard: guard, editingRaceId: RACE.id, openCreationMode: 'race', activeTab: 'calendario' });
    render(<RaceHubView race={RACE} runs={[RACE_RUN]} profile={PROFILE} />);
    fireEvent.click(screen.getByRole('button', { name: /Marcar a próxima prova/i }));
    expect(guard).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().editingRaceId).toBe(RACE.id);
  });

  it('sem guard abre a «Nova prova» em branco', () => {
    useAppStore.setState({ navGuard: null, editingRaceId: RACE.id, openCreationMode: 'race' });
    render(<RaceHubView race={RACE} runs={[RACE_RUN]} profile={PROFILE} />);
    fireEvent.click(screen.getByRole('button', { name: /Marcar a próxima prova/i }));
    expect(useAppStore.getState().editingRaceId).toBeNull();
    expect(useAppStore.getState().openCreationMode).toBe('race');
  });
});

/* #113/#114 (2026-11-06): o aviso «volume insuficiente» passa a uma leitura única e neutra do
   volume até à prova — nunca um aviso de falha. */
describe('RaceHubView — volume até à prova (#113/#114)', () => {
  const futureISO = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };
  const pastISO = (days) => { const d = new Date(); d.setDate(d.getDate() - days); return d.toISOString().slice(0, 10); };
  const meia = { id: 'race-2', name: 'Meia dos Descobrimentos', date: futureISO(70), distance_km: 21.1, race_type: 'estrada', race_priority: 'a', status: 'agendada', experience_level: 'basico', created_at: new Date().toISOString() };
  const poucos = [2, 5, 9, 12, 16, 19, 23, 26].map((n, i) => ({ id: `v${i}`, kind: 'treino', training_type: 'continuo', date: pastISO(n), distance_km: 6, duration_seconds: 2100 }));

  // Sem plano até à prova (dev-back 2c5f32b6): as semanas por planear não contam como zero — o
  // atual e o recomendado, uma linha neutra, e nunca o «para completar».
  it('sem plano até à prova: a leitura neutra, «ainda não há plano», sem «para completar» nem alerta de volume', () => {
    render(<RaceHubView race={meia} runs={poucos} profile={{ experience_level: 'basico' }} />);
    expect(screen.getByTestId('volume-outlook-line')).toHaveTextContent(/^Corres 12 km\/semana · a meia pede 35\.$/);
    expect(screen.getByTestId('volume-outlook-note')).toHaveTextContent('Ainda não há plano até à semana da prova.');
    expect(screen.queryByText(/para completar/)).toBeNull();
    expect(screen.queryByText(/volume médio recente/)).toBeNull();
    expect(screen.queryByText(/insuficiente/i)).toBeNull();
  });
});
