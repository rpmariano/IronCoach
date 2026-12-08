import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi, onTestFinished } from 'vitest';
import { useAppStore } from '../../store';
import { invokeEdgeFunctionWithTimeout, supabase } from '../../lib/supabase';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Coach from './Coach';

/* O chat da Carol no Design v2 (fase 2): as mesmas ações, outro desenho. Desligado, o de sempre. */

vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn() },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));
vi.mock('../../lib/image', () => ({
  compressImage: vi.fn(async (f) => ({ dataUrl: `data:image/jpeg;base64,${f.name}`, base64: f.name })),
}));

Element.prototype.scrollIntoView = vi.fn();

const renderCoach = () => render(<ToastProvider><Coach /></ToastProvider>);

function baseState() {
  return {
    profile: { id: 'user-1', display_name: 'Rui' },
    coachMessages: [],
    coachLoading: false,
    coachSuggestions: [],
    coachPlans: [],
    coachPlanItems: [],
    coachGoalProposals: [],
    coachIntent: null,
    runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], shoes: [], insightStates: {},
    session: { user: { id: 'user-1' } },
    setCoachIntent: (intent) => useAppStore.setState({ coachIntent: intent }),
    reloadCoachPlans: vi.fn().mockResolvedValue([]),
    reloadCoachGoalProposals: vi.fn().mockResolvedValue([]),
    respondToPlan: vi.fn().mockResolvedValue(true),
    respondToGoalProposal: vi.fn().mockResolvedValue(true),
  };
}

const now = () => new Date().toISOString();
const conversa = () => [
  { id: 'a', role: 'model', content: 'A prova de domingo subiu a tua carga.', created_at: now() },
  { id: 'b', role: 'model', content: 'Agora é afinar, não acumular.', created_at: now() },
  { id: 'c', role: 'user', content: 'E o longo de amanhã?', created_at: now() },
  { id: 'd', role: 'model', content: 'Faz 14, fácil.', created_at: now() },
];

describe('Coach — Design v2', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.localStorage.clear();
    invokeEdgeFunctionWithTimeout.mockReset();
    supabase.from.mockReset();
    useAppStore.setState(baseState());
    // Sem animação: as bolhas novas entram logo (sem o compasso do «a escrever»).
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    act(() => setDesignV2(true));
  });

  afterEach(() => {
    act(() => setDesignV2(false));
    window.matchMedia = originalMatchMedia;
    window.localStorage.clear();
  });

  it('lote 6 (r32 §2): o cabeçalho é a moldura comum, o h1 «Carol» de 30 px, sem o avatar nem a legenda de 11 px', () => {
    renderCoach();
    const titulo = screen.getByTestId('coach-title');
    expect(within(titulo).getByRole('heading', { level: 1, name: 'Carol' })).toHaveClass('v2-title');
    expect(within(titulo).getByText('A tua treinadora')).toHaveClass('v2-sub');
    expect(titulo.querySelector('[data-mood]')).toBeNull();
    expect(screen.queryByText('a tua treinadora')).toBeNull();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
  });

  it('sem a cara em cada bolha; o nome dela uma vez por grupo seguido', () => {
    useAppStore.setState({ coachMessages: conversa() });
    renderCoach();
    const dela = screen.getAllByTestId('coach-message-carol');
    expect(dela).toHaveLength(3);
    for (const el of dela) expect(el.querySelector('[data-mood]')).toBeNull();
    // Dois grupos (a+b, d): dois nomes, e o da segunda mensagem seguida não se repete.
    expect(dela[0].querySelector('.v2-chat-who')).toHaveTextContent('Carol');
    expect(dela[1].querySelector('.v2-chat-who')).toBeNull();
    expect(dela[2].querySelector('.v2-chat-who')).toHaveTextContent('Carol');
    expect(document.querySelectorAll('.v2-chat-who')).toHaveLength(2);
    expect(screen.getByText('A prova de domingo subiu a tua carga.').closest('.v2-chat-msg')).toHaveClass('is-her');
  });

  it('a bolha do atleta é a do v2 (ciano)', () => {
    useAppStore.setState({ coachMessages: conversa() });
    renderCoach();
    const minha = screen.getByText('E o longo de amanhã?');
    expect(minha).toHaveClass('v2-chat-msg', 'is-me');
    expect(minha).not.toHaveClass('coach-bubble-user');
  });

  it('as respostas rápidas são botões do v2 e enviam o mesmo', async () => {
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: { model_message: { id: 'r1', content: 'Combinado.' }, suggestions: [] }, error: null });
    useAppStore.setState({ coachMessages: conversa(), coachSuggestions: ['Fico com Prudente', 'Agora não'] });
    renderCoach();
    const chip = screen.getByRole('button', { name: 'Fico com Prudente' });
    expect(chip).toHaveClass('v2-chat-chip');
    fireEvent.click(chip);
    await waitFor(() => expect(invokeEdgeFunctionWithTimeout).toHaveBeenCalledTimes(1));
    expect(JSON.parse(invokeEdgeFunctionWithTimeout.mock.calls[0][1].body).message).toBe('Fico com Prudente');
  });

  it('as sugestões do ecrã vazio também são botões do v2', async () => {
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: { model_message: { id: 'r1', content: 'Vamos ver.' }, suggestions: [] }, error: null });
    renderCoach();
    const chip = screen.getByRole('button', { name: 'Como está a minha nutrição hoje?' });
    expect(chip).toHaveClass('v2-chat-chip');
    fireEvent.click(chip);
    await waitFor(() => expect(invokeEdgeFunctionWithTimeout).toHaveBeenCalledTimes(1));
  });

  it('a escolha do perfil de carga fica no desenho do v2 e grava como sempre', async () => {
    const { TRAIL, MEIA, PATTY_RUNS, PATTY_PLANS, PATTY_PLAN_ITEMS, freezeAtPattyToday } = await import('../../test/pattyLoad');
    freezeAtPattyToday();
    const setRaceLoadProfile = vi.fn().mockResolvedValue({ ok: true });
    useAppStore.setState({ raceEvents: [TRAIL, MEIA], runs: PATTY_RUNS, coachPlans: PATTY_PLANS, coachPlanItems: PATTY_PLAN_ITEMS, setRaceLoadProfile });
    invokeEdgeFunctionWithTimeout.mockResolvedValue({
      data: { model_message: { id: 'm1', content: 'Prudente ou Mais volume?' }, suggestions: [], load_topic_shown: true, load_profile_choice: { race_id: 'meia', current: 'prudente', chosen: false } },
      error: null,
    });
    useAppStore.setState({ coachIntent: { kind: 'load_topic', raceId: 'meia', state: 'conflito', signature: 'load:meia:conflito' } });
    renderCoach();
    const choice = await screen.findByTestId('coach-load-choice');
    expect(choice).toHaveClass('hide-when-keyboard', 'v2-chat-load');
    fireEvent.click(choice.querySelector('[data-testid="load-profile-choose-prudente"]'));
    await waitFor(() => expect(setRaceLoadProfile).toHaveBeenCalledWith('meia', 'prudente'));
  });

  it('o campo de escrita envia texto e aceita uma foto', async () => {
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: { model_message: { id: 'r1', content: 'Ok.' }, suggestions: [] }, error: null });
    renderCoach();
    const send = screen.getByRole('button', { name: 'Enviar pergunta à Carol' });
    expect(send).toHaveClass('v2-chat-send');
    expect(send).toBeDisabled();

    fireEvent.change(screen.getByTestId('coach-photo-input'), { target: { files: [new File(['x'], 'prato.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByAltText('Foto 1 por enviar')).toBeInTheDocument();
    expect(send).not.toBeDisabled();

    fireEvent.change(screen.getByLabelText('Mensagem para a Carol'), { target: { value: 'Quantas calorias?' } });
    fireEvent.click(send);
    await waitFor(() => expect(invokeEdgeFunctionWithTimeout).toHaveBeenCalledTimes(1));
    const body = JSON.parse(invokeEdgeFunctionWithTimeout.mock.calls[0][1].body);
    expect(body.message).toBe('Quantas calorias?');
    expect(body.images).toEqual([{ mime_type: 'image/jpeg', data: 'prato.jpg' }]);
  });

  it('desligado, o chat é o de sempre: a cara ao lado de cada mensagem dela', () => {
    act(() => setDesignV2(false));
    useAppStore.setState({ coachMessages: conversa(), coachSuggestions: ['Agora não'] });
    renderCoach();
    const dela = screen.getAllByTestId('coach-message-carol');
    expect(dela).toHaveLength(3);
    for (const el of dela) expect(el.querySelector('[data-mood]')).not.toBeNull();
    expect(document.querySelector('[class*="v2-chat"]')).toBeNull();
    expect(screen.getByText('E o longo de amanhã?')).toHaveClass('coach-bubble-user');
  });
});

/* 4.ª crítica do Design v2: a data sem o zero à esquerda, e não repetida em cada bolha do mesmo minuto. */
describe('Coach v2 · a hora das mensagens', () => {
  const originalMatchMedia = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    act(() => setDesignV2(true));
  });
  afterEach(() => {
    act(() => setDesignV2(false));
    window.matchMedia = originalMatchMedia;
  });

  it('«1 dez às 22:12», uma vez por minuto do mesmo lado', () => {
    /* O relógio parado a 1 dez 2026, 22:20 (2026-12-04, o CI do master): o chat só mostra as últimas
       24 horas, e com o relógio real as mensagens de 1 dez já tinham saído. As horas na hora local
       (new Date(ano, mês, …)): o texto é o mesmo em qualquer fuso. */
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 1, 22, 20, 0));
    onTestFinished(() => vi.useRealTimers());
    const at = (s) => new Date(2026, 11, 1, 22, 12, s).toISOString();
    useAppStore.setState({ coachMessages: [
      { id: 'a', role: 'model', content: 'Primeira.', created_at: at(30) },
      { id: 'b', role: 'model', content: 'Segunda, no mesmo minuto.', created_at: at(50) },
      { id: 'c', role: 'user', content: 'Resposta.', created_at: at(55) },
    ] });
    renderCoach();
    const horas = [...document.querySelectorAll('.v2-chat-time')].map((e) => e.textContent);
    // Duas: a do fim do grupo dela e a do atleta; nenhuma com o zero à esquerda.
    expect(horas).toHaveLength(2);
    for (const h of horas) expect(h).toBe('1 dez às 22:12');
  });
});

