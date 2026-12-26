import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/* O hub da prova no Design v2 (2026-11-24), nos três momentos antes da prova. A lógica é a do
   RaceHubView (o mesmo momento, o mesmo plano para o dia); só a forma muda. */

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => { throw new Error('sem rede nos testes'); },
    storage: { from: () => ({ createSignedUrl: (p) => Promise.resolve({ data: { signedUrl: `https://s/${p}` }, error: null }) }) },
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const { default: RaceHubView } = await import('./RaceHubView');
const { useAppStore } = await import('../../store');
const { setDesignV2 } = await import('../../utils/designV2');

const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const PROFILE = { experience_level: 'medio' };
const race = (days, over = {}) => ({
  id: 'r1', name: 'Meia do Porto', date: inDays(days), distance_km: 21.0975, race_type: 'estrada', race_priority: 'a',
  target_time: '1:45:00', target_time_seconds: 6300, status: 'agendada', location: 'Porto', created_at: `${inDays(-120)}T10:00:00Z`, ...over,
});
const TREINO = [
  { id: 'a', kind: 'normal', date: inDays(-20), distance_km: 10, duration_seconds: 3000 },
  { id: 'b', kind: 'normal', date: inDays(-10), distance_km: 15, duration_seconds: 4700 },
];
const SIGLAS = /Z[1-5]\b|VDOT/;

beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, raceEvents: [], coachPlans: [], coachPlanItems: [], runs: [] });
  act(() => setDesignV2(true));
});
afterEach(() => act(() => setDesignV2(false)));

describe('RaceHubView — Design v2', () => {
  it('desligado: o hub de sempre', () => {
    act(() => setDesignV2(false));
    render(<RaceHubView race={race(70)} runs={TREINO} profile={PROFILE} />);
    expect(screen.getByTestId('race-hub-prerace')).not.toHaveAttribute('data-design');
    expect(screen.getByTestId('race-hub-summary')).toBeInTheDocument();
  });

  it('longe: o herói é a contagem a âmbar, com o objetivo; o objetivo e a previsão em grelha de dois', async () => {
    render(<RaceHubView race={race(70)} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    const hub = screen.getByTestId('race-hub-prerace');
    expect(hub).toHaveAttribute('data-design', 'v2');
    expect(hub).toHaveAttribute('data-moment', 'longe');
    expect(screen.getByTestId('race-hub-countdown')).toHaveTextContent('70 dias');
    expect(screen.getByTestId('race-hub-countdown')).toHaveClass('is-race');
    // Com os dois, ficam na grelha de baixo, não repetidos à direita do herói.
    expect(screen.getByTestId('race-hub-v2-hero')).not.toHaveTextContent('1:45:00');
    expect(screen.getByTestId('race-hub-v2-forecast')).toHaveTextContent('previsão');
    expect(screen.queryByTestId('race-hub-v2-splits')).toBeNull();
    expect(screen.getByTestId('race-hub-v2-carol')).toHaveTextContent(/^Carol\. /);
    // O resto recolhido, nas secções de sempre.
    expect(within(screen.getByTestId('race-hub-macro')).getAllByRole('button')[0]).toHaveAttribute('aria-expanded', 'false');
    // 19.ª crítica, A2-4: sem volume, perfil de carga nem alertas, «Como chegaste aqui» é uma linha que não abre.
    const comoChegaste = screen.getByTestId('race-hub-carol-section');
    expect(comoChegaste).toHaveAttribute('data-empty', 'true');
    expect(within(comoChegaste).queryByRole('button')).toBeNull();
    expect(comoChegaste).toHaveTextContent(/Prontidão/);
    expect(hub.textContent).not.toMatch(SIGLAS);
    expect(screen.getByTestId('race-hub-v2-main').textContent).not.toMatch(/—/);
  });

  it('longe sem objetivo: «Marcar o objetivo de tempo» leva aos Detalhes', async () => {
    const onGoToEdit = vi.fn();
    render(<RaceHubView race={race(70, { target_time: null, target_time_seconds: null })} runs={TREINO} profile={PROFILE} onGoToEdit={onGoToEdit} />);
    await screen.findByTestId('race-hub-v2-main');
    fireEvent.click(screen.getByTestId('race-forecast-set-target'));
    expect(onGoToEdit).toHaveBeenCalled();
  });

  it('última semana, com objetivo: o herói é o objetivo, a chegada planeada numa linha, e os troços todos à vista', async () => {
    render(<RaceHubView race={race(4)} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-prerace')).toHaveAttribute('data-moment', 'semana');
    // Decisão do Rui (2026-11-26): com objetivo, o número grande é o objetivo.
    expect(screen.getByTestId('race-hub-target-hero')).toHaveTextContent(/^1:45:00$/);
    expect(screen.getByTestId('race-hub-phase')).toHaveTextContent('Objetivo, daqui a 4 dias');
    expect(screen.queryByTestId('race-pacing-finish')).toBeNull();
    // O objetivo é ambicioso: o plano monta-se sobre a previsão e a chegada dele difere; diz-se numa linha.
    const plano = screen.getByTestId('race-hub-plan-finish');
    expect(plano).toHaveTextContent(/^Plano de ritmos: \d/);
    // As secções têm título: o hub só tinha o h1.
    expect(screen.getByRole('heading', { level: 2, name: /As fases do plano/ })).toBeInTheDocument();
    // A chegada do plano é a do treino (o objetivo é ambicioso): dita uma vez, nesta linha (7.ª crítica, P2).
    expect(plano).toHaveTextContent(/^Plano de ritmos: \d:\d\d:\d\d, a previsão$/);
    const chegada = plano.textContent.match(/\d:\d\d:\d\d/)[0];
    const troços = screen.getAllByTestId('race-hub-v2-split');
    expect(troços.length).toBeGreaterThan(3);
    // Sem «Ver todos os km»: estão todos.
    expect(screen.queryByTestId('race-pacing-all-rows')).toBeNull();
    // O último troço chega à meta (21,1 km) com a chegada planeada.
    expect(troços[troços.length - 1]).toHaveTextContent(/a 21,1/);
    expect(troços[troços.length - 1]).toHaveTextContent(chegada);
    expect(screen.queryByTestId('race-hub-register')).toBeNull();
    // A frase inteira do objetivo ambicioso num ⓘ, recolhida.
    const why = screen.getByTestId('race-pacing-ambitious');
    expect(why).not.toBeVisible();
    const i = screen.getByRole('button', { name: 'Porque é que o objetivo é ambicioso' });
    fireEvent.click(i);
    expect(i).toHaveAttribute('aria-expanded', 'true');
    expect(why).toBeVisible();
    expect(why).toHaveTextContent(/Se no fim sobrar força, acelera/);
    // Decisão do Rui (2026-12-14): num objetivo ambicioso não há ponto de decisão.
    expect(screen.getByTestId('race-hub-v2-main').textContent).not.toMatch(/decid[ei]/i);
  });

  it('17.ª crítica (P2): o plano de ritmos tem cabeçalho com as unidades, e cada troço um nome que as diz', async () => {
    render(<RaceHubView race={race(4)} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-v2-splits-head')).toHaveTextContent('KmRitmo /kmAcumulado');
    const botao = within(screen.getAllByTestId('race-hub-v2-split')[0]).getByRole('button');
    expect(botao).toHaveAccessibleName(/^Do km 0 ao 1: \d:\d\d por km, Arranque controlado\. Ao fim deste troço, \d+:\d\d\.$/);
  });

  it('os troços: uma etiqueta curta (2 a 4 palavras); a instrução inteira a um toque', async () => {
    render(<RaceHubView race={race(4)} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    const etiquetas = screen.getAllByTestId('race-hub-v2-split-label').map((e) => e.textContent);
    expect(etiquetas[0]).toBe('Arranque controlado');
    expect(etiquetas).not.toContain('Decide aqui');
    expect(etiquetas[etiquetas.length - 1]).toBe('Final');
    etiquetas.forEach((t) => expect(t.split(/\s+/).length).toBeLessThanOrEqual(4));
    const primeira = screen.getAllByTestId('race-hub-v2-split')[0];
    const botao = within(primeira).getByRole('button');
    const mais = within(primeira).getByTestId('race-hub-v2-split-more');
    expect(mais).not.toBeVisible();
    fireEvent.click(botao);
    expect(botao).toHaveAttribute('aria-expanded', 'true');
    expect(mais).toBeVisible();
    expect(mais).toHaveTextContent(/mais lento do que o ritmo alvo/);
  });

  it('no próprio dia, sem hora de partida, já não fala da véspera (11.ª crítica)', async () => {
    // De manhã: à tarde o hub já trata a prova de outra maneira, e o teste dependia da hora a que corria.
    const manha = new Date(); manha.setHours(7, 0, 0, 0);
    vi.useFakeTimers({ toFake: ['Date'], now: manha });
    render(<RaceHubView race={race(0)} runs={TREINO} profile={PROFILE} onGoToEdit={vi.fn()} />);
    const aviso = await screen.findByTestId('race-pacing-start-time-missing');
    expect(aviso).toHaveTextContent('A hora de partida está por marcar.');
    expect(aviso).not.toHaveTextContent(/véspera/);
    vi.useRealTimers();
  });

  it('o cabeçalho diz o que são «Principal» e «Médio» (11.ª crítica)', async () => {
    render(<RaceHubView race={race(4, { experience_level: 'medio' })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-meta')).toHaveTextContent('prova principal · nível médio');
    expect(document.body).not.toHaveTextContent(/Macrociclo/);
  });

  it('o resto do Plano para o dia: guardar como imagem, e o atalho para a hora de partida', async () => {
    const onGoToEdit = vi.fn();
    useAppStore.setState({ raceHubFocus: null });
    render(<RaceHubView race={race(4)} runs={TREINO} profile={PROFILE} onGoToEdit={onGoToEdit} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-pacing-save-image')).toHaveTextContent('Guardar como imagem');
    expect(screen.getByTestId('race-pacing-start-time-missing')).toBeInTheDocument();
    // Revisão da 20.ª: um só «Marcar a hora», com o destino do Início (os Detalhes, com o foco na hora).
    expect(screen.getAllByRole('button', { name: 'Marcar a hora' })).toHaveLength(1);
    fireEvent.click(screen.getByTestId('race-pacing-edit'));
    expect(useAppStore.getState().raceHubFocus).toEqual({ raceId: race(4).id, focus: 'hora' });
  });

  it('no dia, sem hora: um só «Marcar a hora»', async () => {
    render(<RaceHubView race={race(0)} runs={TREINO} profile={PROFILE} onGoToEdit={vi.fn()} canRegister onRegister={vi.fn()} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getAllByRole('button', { name: 'Marcar a hora' })).toHaveLength(1);
  });

  it('com hora de partida e um site sem percurso lido: «Partida às» e «Buscar o percurso»', async () => {
    const onFetchWebInfo = vi.fn();
    render(<RaceHubView race={race(4, { start_time: '09:30:00', website: 'https://prova.pt' })} runs={TREINO} profile={PROFILE} onFetchWebInfo={onFetchWebInfo} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-pacing-start-time')).toHaveTextContent('Partida às 9:30');
    fireEvent.click(screen.getByTestId('race-pacing-fetch-route'));
    expect(onFetchWebInfo).toHaveBeenCalled();
  });

  it('com o GPX carregado, «Buscar o percurso» não aparece (o percurso já é conhecido)', async () => {
    const { sanitizeCourseProfile, COURSE_PROFILE_VERSION } = await import('@formulas/courseProfile.ts');
    const course_profile = { v: COURSE_PROFILE_VERSION, source: 'gpx', distance_km: 21.1, gain_m: 120, loss_m: 120, min_alt_m: 20, max_alt_m: 25, km: [], climbs: [], track: [], start: [41.15, -8.61], finish: [41.16, -8.62] };
    expect(sanitizeCourseProfile(course_profile)).toBeTruthy();
    render(<RaceHubView race={race(4, { website: 'https://prova.pt', course_profile })} runs={TREINO} profile={PROFILE} onFetchWebInfo={vi.fn()} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.queryByTestId('race-pacing-fetch-route')).toBeNull();
  });

  it('no trail: «por esforço» no herói e na nota', async () => {
    render(<RaceHubView race={race(4, { race_type: 'trail', distance_km: 21, elevation_gain_m: 900 })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-phase')).toHaveTextContent('por esforço');
    expect(screen.getByTestId('race-pacing-effort')).toBeInTheDocument();
  });

  it('última semana sem objetivo nem previsão: o pedido do objetivo, uma vez', async () => {
    render(<RaceHubView race={race(4, { target_time: null, target_time_seconds: null })} runs={[]} profile={PROFILE} onGoToEdit={vi.fn()} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-pacing-card')).toHaveTextContent('Marca um objetivo de tempo para eu montar o plano.');
    expect(screen.queryByTestId('race-forecast-set-target')).toBeNull();
  });

  it('dia, antes da hora de partida: os troços e a frase da Carol do dia, sem «Registar a prova»', async () => {
    // Antes da partida (às 23:59, para o relógio real estar sempre antes dela).
    render(<RaceHubView race={race(0, { start_time: '23:59' })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-prerace')).toHaveAttribute('data-moment', 'dia');
    expect(screen.queryByTestId('race-hub-register')).toBeNull();
    expect(screen.getAllByTestId('race-hub-v2-split').length).toBeGreaterThan(3);
    expect(screen.getByTestId('race-hub-day-line').textContent).toMatch(/^Carol\. .*prova/i);
    expect(screen.getByTestId('race-hub-v2-main').textContent).not.toMatch(/—/);
  });

  it('dia, sem hora marcada: «Registar a prova» a âmbar', async () => {
    render(<RaceHubView race={race(0, { start_time: null })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-register')).toHaveClass('is-race');
  });

  // 19.ª crítica, A2-12: «Registar a prova» abre o registo por cima do hub e o ✕ volta a ele.
  it('«Registar a prova» guarda o hub como regresso: fechado o registo, volta-se ao hub', async () => {
    useAppStore.setState({ editingRaceId: 'r1', openCreationMode: 'race', runRegistrationReturn: null, navGuard: null });
    render(<RaceHubView race={race(0, { start_time: null })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    fireEvent.click(screen.getByTestId('race-hub-register'));
    expect(useAppStore.getState().openCreationMode).toBe('run');
    expect(useAppStore.getState().runRegistrationReturn).toMatchObject({ editingRaceId: 'r1' });
    act(() => { useAppStore.getState().closeRunRegistration(); });
    expect(useAppStore.getState().editingRaceId).toBe('r1');
  });

  /* 6.ª crítica, P1: às 10:33 de uma prova das 09:00 o hub abria com «Parte a 5:09 /km e decide ao
     km 7» e o «regista-a» ficava no fundo. Partida às 00:00: o relógio real está sempre depois. */
  it('dia, depois da partida: abre com «Registar a prova» e a fala pós-prova; o plano fica recolhido', async () => {
    render(<RaceHubView race={race(0, { start_time: '00:00' })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    const registar = screen.getByTestId('race-hub-register');
    const hero = screen.getByTestId('race-hub-v2-hero');
    // Antes do herói: é o que há a fazer.
    expect(!!(registar.compareDocumentPosition(hero) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(screen.getAllByTestId('race-hub-register')).toHaveLength(1);
    const fala = screen.getByTestId('race-hub-day-line');
    expect(fala.textContent).toMatch(/regista/i);
    expect(fala.textContent).not.toMatch(/Parte a/);
    expect(!!(fala.compareDocumentPosition(hero) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    // O plano dos ritmos recolhido, num <details> fechado.
    const recolhido = screen.getByTestId('race-hub-plan-collapsed');
    expect(recolhido.tagName).toBe('DETAILS');
    expect(recolhido).not.toHaveAttribute('open');
    for (const s of screen.getAllByTestId('race-hub-v2-split')) expect(recolhido.contains(s)).toBe(true);
    expect(screen.queryByTestId('race-hub-v2-plan-tools')).toBeNull();
  });
});

describe('O herói do hub: o objetivo é o número grande (decisão do Rui, 2026-11-26)', () => {
  it('sem objetivo: fica a chegada planeada, como estava', async () => {
    render(<RaceHubView race={race(4, { target_time: null, target_time_seconds: null })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.queryByTestId('race-hub-target-hero')).toBeNull();
    expect(screen.getByTestId('race-pacing-finish').textContent).toMatch(/^\d:\d\d:\d\d$/);
    expect(screen.getByTestId('race-hub-phase')).toHaveTextContent('chegada planeada, daqui a 4 dias');
    expect(screen.queryByTestId('race-hub-plan-finish')).toBeNull();
  });

  it('plano igual ao objetivo (até 5 s): o objetivo em grande e nenhuma linha do plano', async () => {
    // Um objetivo folgado: o plano monta-se sobre ele e a chegada planeada é o próprio objetivo.
    render(<RaceHubView race={race(4, { target_time: '2:20:00', target_time_seconds: 8400 })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-target-hero')).toHaveTextContent(/^2:20:00$/);
    expect(screen.queryByTestId('race-hub-plan-finish')).toBeNull();
  });

  it('no dia, com objetivo: «Objetivo» como etiqueta', async () => {
    render(<RaceHubView race={race(0)} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-target-hero')).toHaveTextContent(/^1:45:00$/);
    expect(screen.getByTestId('race-hub-phase')).toHaveTextContent(/^Objetivo$/);
  });

  it('v1: o hub de sempre, sem o herói do objetivo', () => {
    act(() => setDesignV2(false));
    render(<RaceHubView race={race(4)} runs={TREINO} profile={PROFILE} />);
    expect(screen.queryByTestId('race-hub-target-hero')).toBeNull();
    expect(screen.queryByTestId('race-hub-plan-finish')).toBeNull();
    expect(screen.getByTestId('race-hub-prerace')).not.toHaveAttribute('data-design');
  });
});

describe('Depois da prova: o tempo feito contra o objetivo', () => {
  const props = (delta, finalSeconds) => ({
    race: { id: 'r1', name: 'Corrida do Tejo', distance_km: 10 },
    finalSeconds,
    breakdown: { real: { seconds: finalSeconds }, rows: [{ key: 'objetivo', label: 'Objetivo', timeLabel: '47:00', seconds: 2820, delta }] },
    details: {},
  });

  it('mais lento: «objetivo 47:00, +1:12» por baixo do tempo', async () => {
    const { RaceDoneV2 } = await import('./RaceHubV2');
    render(<RaceDoneV2 {...props(72, 2892)} />);
    expect(screen.getByTestId('race-final-time')).toHaveTextContent('48:12');
    expect(screen.getByTestId('race-done-v2-vs-target')).toHaveTextContent(/^objetivo 47:00, \+1:12$/);
    expect(screen.getByTestId('race-done-v2-vs-target')).toHaveClass('is-worse');
  });

  it('a cor da prova (Proposta A): o tempo, a posição e o escalão a âmbar, o ritmo na cor da corrida, e «Marcar a próxima prova» é o botão âmbar', async () => {
    const { RaceDoneV2 } = await import('./RaceHubV2');
    render(<RaceDoneV2 {...props(72, 2892)} details={{ position: 412, participants: 1873, age_group_position: 38, age_group: 'M40' }} onNext={() => {}} onTalk={() => {}} />);
    expect(screen.getByTestId('race-final-time')).toHaveClass('v2-res-n', 'is-done');
    const nums = screen.getByTestId('race-done-v2-hero').querySelectorAll('.v2-row3 b');
    expect(nums[0]).toHaveClass('is-race');
    expect(nums[1]).toHaveClass('is-race');
    expect(nums[2]).toHaveClass('is-run');
    expect(screen.getByTestId('race-done-next')).toHaveClass('v2-btn', 'is-race');
    expect(screen.getByTestId('race-done-talk')).toHaveClass('is-quiet');
  });

  it('sem posição nem escalão, o traço fica neutro', async () => {
    const { RaceDoneV2 } = await import('./RaceHubV2');
    render(<RaceDoneV2 {...props(72, 2892)} />);
    const nums = screen.getByTestId('race-done-v2-hero').querySelectorAll('.v2-row3 b');
    expect(nums[0]).not.toHaveClass('is-race');
    expect(nums[1]).not.toHaveClass('is-race');
  });

  it('mais rápido: com o sinal de menos', async () => {
    const { RaceDoneV2 } = await import('./RaceHubV2');
    render(<RaceDoneV2 {...props(-30, 2790)} />);
    expect(screen.getByTestId('race-done-v2-vs-target')).toHaveTextContent(/^objetivo 47:00, −0:30$/);
    expect(screen.getByTestId('race-done-v2-vs-target')).toHaveClass('is-better');
  });

  it('sem objetivo, não há a linha', async () => {
    const { RaceDoneV2 } = await import('./RaceHubV2');
    render(<RaceDoneV2 race={{ id: 'r1', name: 'X', distance_km: 10 }} finalSeconds={2892} breakdown={{ real: { seconds: 2892 }, rows: [] }} details={{}} />);
    expect(screen.queryByTestId('race-done-v2-vs-target')).toBeNull();
  });
});

describe('A prontidão no hub: a v1 com o texto de sempre', () => {
  it('v1, no dia da prova: «Prontidão X (N%)» ou «Prontidão a calibrar», nunca a frase do v2', () => {
    act(() => setDesignV2(false));
    render(<RaceHubView race={race(0)} runs={TREINO} profile={PROFILE} />);
    const sec = screen.getByTestId('race-hub-carol-section');
    expect(sec.textContent).toMatch(/Prontidão (a calibrar|(Alta|Média|Baixa) \(\d+%\))/);
    expect(sec.textContent).not.toMatch(/Prontidão (alta|média|baixa), \d+%/);
  });

  it('v2: a frase única', async () => {
    render(<RaceHubView race={race(0)} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-carol-section').textContent).toMatch(/Prontidão (a calibrar|(alta|média|baixa), \d+%)/);
  });
});

/* 4.ª crítica (P2): quando o objetivo e o plano diferem, a leitura da Carol com os números reais. */
describe('O hub · a leitura do objetivo contra o plano', () => {
  it('objetivo ambicioso: a frase aprovada pelo Rui, com o que o treino aponta e sem ponto de decisão', async () => {
    render(<RaceHubView race={race(4)} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    const chegada = screen.getByTestId('race-hub-plan-finish').textContent.match(/\d:\d\d:\d\d/)[0];
    const leitura = screen.getByTestId('race-hub-plan-reading');
    expect(leitura.textContent).toMatch(/^Carol\. Os 1:45:00 pedem 4:59 \/km, e o treino aponta \d:\d\d:\d\d\. Parte a \d:\d\d \/km e, se no fim sobrar força, acelera\.$/);
    // 7.ª crítica, P2: no herói, a chegada do treino diz-se uma vez (fora a nota do ⓘ, que está fechada).
    expect(screen.getByTestId('race-hub-v2-hero').textContent.replace(screen.getByTestId('race-pacing-ambitious').textContent, '').split(chegada)).toHaveLength(2);
    // Na leitura ela volta de propósito: é a frase aprovada (2026-12-14).
    expect(leitura).toHaveTextContent(`o treino aponta ${chegada}`);
  });

  it('plano sobre o objetivo: «Decide aqui» continua nos troços', async () => {
    render(<RaceHubView race={race(4, { target_time: '2:20:00', target_time_seconds: 8400 })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getAllByTestId('race-hub-v2-split-label').map((e) => e.textContent)).toContain('Decide aqui');
  });

  it('plano igual ao objetivo: sem leitura', async () => {
    render(<RaceHubView race={race(4, { target_time: '2:20:00', target_time_seconds: 8400 })} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.queryByTestId('race-hub-plan-reading')).toBeNull();
  });
});


describe('19.ª crítica (P1): o plano de abastecimento quebra em linhas, uma por tipo', () => {
  it('fuelLines junta os km por tipo, pela ordem', async () => {
    const { fuelLines } = await import('./RaceHubV2');
    expect(fuelLines([{ km: 5, what: 'agua' }, { km: 7, what: 'hidratos' }, { km: 10, what: 'agua' }, { km: 14, what: 'hidratos' }]))
      .toEqual([{ label: 'Água', kms: ['5', '10'] }, { label: 'Hidratos', kms: ['7', '14'] }]);
  });

  it('na meia, cada tipo tem a sua linha com todos os km', async () => {
    render(<RaceHubView race={race(4)} runs={TREINO} profile={PROFILE} />);
    await screen.findByTestId('race-hub-v2-main');
    const linhas = screen.getAllByTestId('race-hub-v2-fuel-line');
    expect(linhas.length).toBeGreaterThan(0);
    linhas.forEach((l) => expect(l.textContent).toMatch(/^(Água|Hidratos): km \d+(,\d)?(, \d+(,\d)?)*$/));
  });
});

/* 21.ª crítica, n.º 29: sem distância, o hub inventava «10 km». Agora não diz quilómetros, diz que falta, e o toque
   leva aos Detalhes com o foco na distância. */
describe('Hub v2 — sem distância (21.ª crítica, n.º 29)', () => {
  beforeEach(() => act(() => setDesignV2(true)));
  afterEach(() => act(() => setDesignV2(false)));
  it('não inventa «10 km», diz «Falta a distância da prova.», e o toque leva ao campo', async () => {
    const sem = race(30, { distance_km: null });
    render(<RaceHubView race={sem} runs={TREINO} profile={PROFILE} onGoToEdit={vi.fn()} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-meta')).not.toHaveTextContent(/\bkm\b/);
    fireEvent.click(screen.getByRole('button', { name: 'Falta a distância da prova.' }));
    expect(useAppStore.getState().raceHubFocus).toEqual({ raceId: sem.id, focus: 'distancia' });
  });
  it('o contrário: com a distância, os quilómetros dela e sem o aviso', async () => {
    render(<RaceHubView race={race(30, { distance_km: 21.1 })} runs={TREINO} profile={PROFILE} onGoToEdit={vi.fn()} />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-meta')).toHaveTextContent('21,1');
    expect(screen.queryByTestId('race-hub-no-distance')).toBeNull();
  });
});
