import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useAppStore } from '../../store';
import RaceBalanceCard from './RaceBalanceCard';
import { raceBalanceFingerprintFor } from '../../utils/raceBalance';

/* O balanço completo da Carol no hub (pedido 2026-09-13): pedido ao
   coach-chat à primeira abertura, guardado na prova, com as respostas do
   "perto" a levarem ao chat. */

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {},
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));

const RACE = { id: 'race-1', name: 'Corrida do Tejo', date: '2026-09-13', distance_km: 10, status: 'concluida', target_time: '50:00', target_time_seconds: 3000 };
const RUN = { id: 'run-1', kind: 'competicao', race_id: 'race-1', date: '2026-09-13', distance_km: 10.11, duration_seconds: 3088 };
const PROFILE = { id: 'user-1', display_name: 'Rui' };

const BALANCO = 'Foi por pouco, Rui: 51:28 a 1:28 do objetivo.\n\nOs parciais mostram o arranque a 4:50, rápido de mais.\n\nPara a próxima é para fazer melhor?';

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset();
  useAppStore.setState({ profile: PROFILE, raceEvents: [RACE], runs: [RUN], coachMessages: [], coachIntent: null, activeTab: 'calendario', editingRaceId: null });
});

describe('RaceBalanceCard', () => {
  it('v2: a nota da Carol com o fio, sem avatar, e as respostas com os botões dela (a primeira cheia, a segunda com contorno)', async () => {
    mocks.invoke.mockResolvedValue({ data: { model_message: { id: 'm1', content: BALANCO }, suggestions: ['Sim, para a próxima quero melhor', 'Agora não'] }, error: null });
    render(<RaceBalanceCard v2 race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} numbersLine="51:28 (5:05/km)." />);
    const carol = await screen.findByTestId('race-balance-carol');
    const card = screen.getByTestId('race-balance-card');
    expect(card).toHaveClass('v2-balance');
    expect(card.querySelector(':scope > i[aria-hidden="true"]')).not.toBeNull();
    expect(carol.querySelector('.v2-who')).toHaveTextContent('Carol.');
    expect(carol.querySelectorAll('p')).toHaveLength(3);
    expect(card.querySelector('img')).toBeNull();
    const sim = screen.getByRole('button', { name: 'Sim, para a próxima quero melhor' });
    const nao = screen.getByRole('button', { name: 'Agora não' });
    expect(sim).toHaveClass('v2-btn', 'is-coach', 'is-sm');
    expect(nao).toHaveClass('v2-btn', 'is-quiet', 'is-sm');
    expect(sim.getAttribute('style')).toBeNull();
    expect(screen.getByTestId('race-hub-balance')).toHaveClass('v2-res-note');
    expect(carol).not.toContainElement(screen.getByTestId('race-hub-balance'));
    fireEvent.click(nao);
    expect(useAppStore.getState().coachIntent).toEqual({ kind: 'say', text: 'Agora não' });
    expect(useAppStore.getState().activeTab).toBe('coach');
  });

  it('v2: a linha dos números fica com o estilo de nota (12,5 px, ink2): nenhuma regra do texto da Carol a apanha (aviso do hook, 2026-12-08)', async () => {
    mocks.invoke.mockResolvedValue({ data: { model_message: { id: 'm1', content: BALANCO }, suggestions: [] }, error: null });
    render(<RaceBalanceCard v2 race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} numbersLine="51:28 (5:05/km)." />);
    await screen.findByTestId('race-balance-carol');
    const nota = screen.getByTestId('race-hub-balance');
    const texto = screen.getByTestId('race-balance-carol').querySelector('p');
    const src = readFileSync(resolve(__dirname, '../../styles/v2-components.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    // As regras que mexem no tamanho ou na cor de um elemento, por seletor que o apanha.
    const regrasDe = (el) => [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , corpo]) => /(^|;)\s*(font-size|color)\s*:/.test(corpo))
      .filter(([, sel]) => sel.split(',').some((s) => { try { return el.matches(s.trim()); } catch { return false; } }))
      .map(([, sel, corpo]) => `${sel.trim()} {${corpo}}`);
    const daNota = regrasDe(nota);
    expect(daNota.length).toBeGreaterThan(0);
    for (const r of daNota) {
      expect(r).not.toMatch(/font-size:\s*15px/);
      expect(r).not.toMatch(/color:\s*var\(--v2-ink\)/);
    }
    expect(daNota.join('\n')).toMatch(/\.v2-res-note \{[^}]*font-size: 12\.5px[^}]*color: var\(--v2-ink2\)/);
    // O texto da Carol continua a 15 px na tinta.
    expect(regrasDe(texto).join('\n')).toMatch(/font-size: 15px[^}]*color: var\(--v2-ink\)/);
  });

  it('v2: «a escrever» com a classe do texto da Carol', () => {
    mocks.invoke.mockReturnValue(new Promise(() => {}));
    render(<RaceBalanceCard v2 race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} numbersLine="51:28." />);
    expect(screen.getByTestId('race-balance-loading')).toHaveClass('v2-balance-loading');
  });

  it('pede o balanço ao montar e mostra-o em parágrafos, com a linha de números por baixo', async () => {
    mocks.invoke.mockResolvedValue({ data: { model_message: { id: 'm1', content: BALANCO }, suggestions: ['Sim, para a próxima quero melhor', 'Por agora fico por aqui'] }, error: null });
    render(<RaceBalanceCard race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} numbersLine="51:28 (5.05/km). Ficaste a 1:28 do objetivo — foi por pouco." />);

    expect(screen.getByTestId('race-balance-loading')).toBeInTheDocument();
    const carol = await screen.findByTestId('race-balance-carol');
    expect(carol.querySelectorAll('p')).toHaveLength(3);
    expect(carol).toHaveTextContent('Os parciais mostram o arranque a 4:50');
    expect(screen.getByTestId('race-hub-balance')).toHaveTextContent('Ficaste a 1:28 do objetivo');

    // O pedido é o turno race_after, forçado, com os números da régua.
    const body = JSON.parse(mocks.invoke.mock.calls[0][1].body);
    expect(body.proactive_trigger).toBe('race_after');
    expect(body.proactive_force).toBe(true);
    expect(body.race_outcome.race_id).toBe('race-1');
    expect(body.race_outcome.official_seconds).toBe(3088);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);

    // Fica no chat; na prova só por quem monta o hub (onSaved), nunca por
    // escrita direta no store — isso repunha o rascunho do RunAgenda.
    expect(useAppStore.getState().coachMessages[0].content).toBe(BALANCO);
    expect(useAppStore.getState().raceEvents[0].coach_balance).toBeUndefined();
  });

  /* A corrida da prova apagada e registada outra vez (trigger de 2026-09-28,
     noutro dispositivo): a cópia local deste é da corrida antiga. */
  it('uma cópia local de outra corrida não conta: pede o balanço desta, e guarda-o com ela', async () => {
    window.localStorage.setItem('ironcoach:balanco:race-1', JSON.stringify({ text: 'Balanço velho.', runId: 'run-velha' }));
    mocks.invoke.mockResolvedValue({ data: { model_message: { id: 'm1', content: BALANCO }, suggestions: [] }, error: null });
    render(<RaceBalanceCard race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} />);
    await screen.findByTestId('race-balance-carol');
    expect(screen.queryByText('Balanço velho.')).not.toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(JSON.parse(window.localStorage.getItem('ironcoach:balanco:race-1'))).toMatchObject({ text: BALANCO, runId: 'run-1' });
  });

  const FP = () => raceBalanceFingerprintFor({ race: RACE, run: RUN, runs: [RUN], raceEvents: [RACE], profile: PROFILE });

  it('a cópia local desta corrida, feita com esta versão da prova, mostra-se logo, sem pedir outra vez', async () => {
    window.localStorage.setItem('ironcoach:balanco:race-1', JSON.stringify({ text: 'Balanço guardado.', runId: 'run-1', fingerprint: FP() }));
    render(<RaceBalanceCard race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} />);
    expect(await screen.findByText('Balanço guardado.')).toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  /* Regra do Rui (2026-11-15): se a prova muda (tempo, distância, objetivo,
     tipo), o balanço refaz-se — mesmo que o chat já o tenha dado. */
  it('a cópia local de outra versão da prova (o tempo foi corrigido) não se mostra: pede-se outra vez', async () => {
    window.localStorage.setItem('ironcoach:balanco:race-1', JSON.stringify({ text: 'Balanço com o tempo errado.', runId: 'run-1', fingerprint: 'v1|83|10|3000|' }));
    window.localStorage.setItem('ironcoach:carol-proativa:user-1', JSON.stringify({ race_after: 'race_after:race-1:run-1' }));
    mocks.invoke.mockResolvedValue({ data: { model_message: { id: 'm9', content: 'Refeito.' }, suggestions: [] }, error: null });
    render(<RaceBalanceCard race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} />);
    expect(await screen.findByText('Refeito.')).toBeInTheDocument();
    expect(screen.queryByText('Balanço com o tempo errado.')).not.toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(JSON.parse(window.localStorage.getItem('ironcoach:balanco:race-1')).fingerprint).toBe(FP());
  });

  it('uma cópia sem impressão digital (de antes) mostra-se logo e confirma-se uma vez, em silêncio', async () => {
    window.localStorage.setItem('ironcoach:balanco:race-1', JSON.stringify({ text: 'Balanço guardado.', runId: 'run-1' }));
    mocks.invoke.mockResolvedValue({ data: { replayed: true, model_message: { id: 'm1', content: 'Balanço guardado.' }, suggestions: [] }, error: null });
    render(<RaceBalanceCard race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} />);
    expect(screen.getByText('Balanço guardado.')).toBeInTheDocument();
    expect(screen.queryByTestId('race-balance-loading')).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('ironcoach:balanco:race-1')).fingerprint).toBe(FP()));
    // O repetido não volta a entrar no chat.
    expect(useAppStore.getState().coachMessages).toHaveLength(0);
  });

  it('entrega o balanço a quem monta o hub, para o gravar pelo caminho do RunAgenda', async () => {
    mocks.invoke.mockResolvedValue({ data: { model_message: { id: 'm1', content: BALANCO }, suggestions: [] }, error: null });
    const onSaved = vi.fn();
    render(<RaceBalanceCard race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} onSaved={onSaved} />);
    await screen.findByTestId('race-balance-carol');
    expect(onSaved).toHaveBeenCalledWith({ coach_balance: BALANCO, coach_balance_at: expect.any(String) });
  });

  it('a resposta do "perto" vai para o chat como se o atleta a tivesse escrito', async () => {
    mocks.invoke.mockResolvedValue({ data: { model_message: { id: 'm1', content: BALANCO }, suggestions: ['Sim, para a próxima quero melhor'] }, error: null });
    const onLeave = vi.fn();
    render(<RaceBalanceCard race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} onLeave={onLeave} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sim, para a próxima quero melhor' }));
    expect(onLeave).toHaveBeenCalled();
    expect(useAppStore.getState().coachIntent).toEqual({ kind: 'say', text: 'Sim, para a próxima quero melhor' });
    expect(useAppStore.getState().activeTab).toBe('coach');
  });

  it('com o balanço já na prova mostra-o logo; sem saber com que versão foi feito, confirma-o uma vez', async () => {
    mocks.invoke.mockResolvedValue({ data: { replayed: true, model_message: { id: 'm1', content: 'Já feito.' }, suggestions: [] }, error: null });
    render(<RaceBalanceCard race={{ ...RACE, coach_balance: 'Já feito.' }} run={RUN} runs={[RUN]} profile={PROFILE} />);
    expect(screen.getByTestId('race-balance-carol')).toHaveTextContent('Já feito.');
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('race-balance-carol')).toHaveTextContent('Já feito.');
  });

  it('com o balanço na prova e a cópia local desta versão: não pede nada', () => {
    window.localStorage.setItem('ironcoach:balanco:race-1', JSON.stringify({ text: 'Já feito.', runId: 'run-1', fingerprint: FP() }));
    render(<RaceBalanceCard race={{ ...RACE, coach_balance: 'Já feito.' }} run={RUN} runs={[RUN]} profile={PROFILE} />);
    expect(screen.getByTestId('race-balance-carol')).toHaveTextContent('Já feito.');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('se o chat já fez este balanço neste dispositivo, oferece pedi-lo em vez de o repetir', async () => {
    window.localStorage.setItem('ironcoach:carol-proativa:user-1', JSON.stringify({ race_after: 'race_after:race-1:run-1' }));
    mocks.invoke.mockResolvedValue({ data: { model_message: { id: 'm2', content: 'De novo.' }, suggestions: [] }, error: null });
    render(<RaceBalanceCard race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} />);
    expect(mocks.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('race-balance-ask'));
    expect(await screen.findByTestId('race-balance-carol')).toHaveTextContent('De novo.');
  });

  it.each([[false], [true]])('se a Carol não responder, di-lo, com a linha de números e «Tentar de novo» (v2: %s)', async (v2) => {
    mocks.invoke.mockResolvedValueOnce({ data: null, error: new Error('rede') })
      .mockResolvedValueOnce({ data: { model_message: { id: 'm3', content: 'Agora sim.' }, suggestions: [] }, error: null });
    render(<RaceBalanceCard race={RACE} run={RUN} runs={[RUN]} profile={PROFILE} numbersLine="51:28." v2={v2} />);
    const retry = await screen.findByTestId('race-balance-ask');
    expect(retry).toHaveTextContent(/^Tentar de novo$/);
    expect(screen.getByRole('alert')).toHaveTextContent('Não consegui ler a prova agora. Tenta outra vez.');
    expect(screen.getByTestId('race-hub-balance')).toHaveTextContent('51:28.');
    await act(async () => { fireEvent.click(retry); });
    await waitFor(() => expect(screen.getByTestId('race-balance-carol')).toHaveTextContent('Agora sim.'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sem corrida registada não pede nem oferece — só a linha do motor', () => {
    render(<RaceBalanceCard race={RACE} run={null} runs={[]} profile={PROFILE} numbersLine="Sem corrida." />);
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(screen.queryByTestId('race-balance-ask')).not.toBeInTheDocument();
    expect(screen.getByTestId('race-hub-balance')).toHaveTextContent('Sem corrida.');
  });
});
