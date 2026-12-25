import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

/* Revisão do bloco B, D: a folha do plano responde pela answerPlan do store ({ ok, reason, already?, shared? }) e
   lê em `planAnswering` que respostas estão a correr. A answerPlan verdadeira vive na dev-back (src/store/index.js);
   aqui simula-se essa forma. */
vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), auth: { getSession: vi.fn() } },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));
const { supabase, invokeEdgeFunctionWithTimeout } = await import('../../lib/supabase');
const { useAppStore } = await import('../../store');
const { default: Coach } = await import('./Coach');
const { ToastProvider } = await import('../shared/ToastProvider');

Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});

const CONT = { of: 5, to: '2026-11-08', from: '2026-11-02', part: 2, until: '2026-11-29' };
const PLAN = { id: 'p1', status: 'proposto', race_id: 'race-meia', period_start: '2026-10-26', period_end: '2026-11-01', summary: 'Semana 1' };
const ITENS = Array.from({ length: 7 }, (_, n) => ({ id: 'i' + n, plan_id: 'p1', kind: 'corrida', planned_date: '2026-10-2' + (6 + n) }));
const semConversa = (continuation = null) => supabase.from.mockImplementation((table) => (table !== 'coach_messages'
  ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
  : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => Promise.resolve({ data: continuation ? [{ id: 'm1', role: 'model', plan_continuation: continuation }] : [], error: null }) }) }) }) }) }) }));

/* A forma da answerPlan da dev-back: a chave em planAnswering enquanto corre; a mesma resposta a meio partilha a
   promessa e volta com `shared: true`. `solta(resposta)` acaba a primeira que está a correr. */
function answerPlanFalsa() {
  const running = new Map();
  const fila = [];
  const answerPlan = vi.fn((planId, accept) => {
    const r = running.get(planId);
    if (r && r.accept === accept) return r.promise.then((a) => ({ ...a, shared: true }));
    let fim;
    const promise = new Promise((res) => { fim = res; }).finally(() => {
      running.delete(planId);
      useAppStore.setState((st) => { const { [planId]: _x, ...rest } = st.planAnswering; return { planAnswering: rest }; });
    });
    running.set(planId, { accept, promise });
    useAppStore.setState((st) => ({ planAnswering: { ...st.planAnswering, [planId]: accept } }));
    fila.push(fim);
    return promise;
  });
  const solta = (resposta, depois) => act(async () => { fila.shift()(resposta); await Promise.resolve(); depois?.(); await new Promise((r) => setTimeout(r, 0)); });
  return { answerPlan, solta };
}
const enviadas = (frase) => invokeEdgeFunctionWithTimeout.mock.calls.filter((c) => JSON.stringify(c[1] || {}).includes(frase)).length;
const abre = async () => { await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]1[)]/ })); }); };

describe('Coach: a resposta a uma proposta de plano (answerPlan)', () => {
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: { reply: 'Boa.' }, error: null });
    supabase.from.mockReset();
    window.localStorage.clear();
    semConversa();
    useAppStore.setState({
      profile: { id: 'user-1', display_name: 'P' }, session: { user: { id: 'user-1' } },
      coachMessages: [], coachLoading: false, coachSuggestions: [], coachPlans: [PLAN], coachPlanItems: ITENS, coachGoalProposals: [],
      runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], shoes: [], insightStates: {},
      reloadCoachPlans: vi.fn().mockResolvedValue([PLAN]), reloadCoachGoalProposals: vi.fn().mockResolvedValue([]),
      respondToPlan: vi.fn().mockResolvedValue(true), planAnswering: {}, answerPlan: undefined,
    });
  });

  it.each([
    ['já estava aceite', true, { ok: true, reason: 'aceite', already: true }, 'Este plano já estava aceite.'],
    ['recusar uma que já estava aceite', false, { ok: false, reason: 'aceite', already: true }, 'Este plano já estava aceite.'],
    ['aceitar uma que já foi recusada', true, { ok: false, reason: 'recusada' }, 'Esta proposta já não está ativa.'],
    // Revisão do bloco B, folha da proposta, 5: com a marca `already` (a dev-back ainda não a põe nas recusadas).
    ['recusar uma que já estava recusada', false, { ok: true, reason: 'recusada', already: true }, 'Esta proposta já não está ativa.'],
  ])('%s: diz o que ficou, fecha a folha e não escreve à Carol', async (_n, accept, resposta, texto) => {
    const f = answerPlanFalsa();
    useAppStore.setState({ answerPlan: f.answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: accept ? 'Aceitar plano' : 'Recusar plano' })); });
    await f.solta(resposta);
    expect(await screen.findByText(texto)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(enviadas('Aceitei o plano.') + enviadas('Recusei o plano.')).toBe(0);
  });

  it.each([['Aceitar plano', true], ['Recusar plano', false]])('a meio, «%s»: diz que só aceitar outra vez o acaba, e a folha fica', async (nome, accept) => {
    const f = answerPlanFalsa();
    useAppStore.setState({ answerPlan: f.answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: nome })); });
    await f.solta({ ok: false, reason: 'a_meio' });
    expect(await screen.findByText('O plano ficou a meio. Aceita outra vez para o acabar.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: nome })).toBeInTheDocument();
    expect(f.answerPlan).toHaveBeenCalledWith('p1', accept);
    expect(enviadas('Aceitei o plano.') + enviadas('Recusei o plano.')).toBe(0);
  });

  it('falhou: o aviso de sempre, e a folha fica', async () => {
    const f = answerPlanFalsa();
    useAppStore.setState({ answerPlan: f.answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    await f.solta({ ok: false, reason: 'falhou' });
    expect(await screen.findByText('Não consegui guardar a tua decisão. A proposta continua aqui. Tenta outra vez.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aceitar plano' })).toBeInTheDocument();
  });

  it('o caminho contrário: aceite por este pedido, «Aceitei o plano.» segue uma vez', async () => {
    const f = answerPlanFalsa();
    useAppStore.setState({ answerPlan: f.answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    await f.solta({ ok: true, reason: 'aceite' }, () => useAppStore.setState({ coachPlans: [{ ...PLAN, status: 'aceite' }] }));
    await waitFor(() => expect(enviadas('Aceitei o plano.')).toBe(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Aceitar plano|Recusar plano/ })).toBeNull());
  });

  it('a resposta partilhada (shared) não escreve à Carol nem mostra outro aviso', async () => {
    const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: 'aceite', shared: true });
    useAppStore.setState({ answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(answerPlan).toHaveBeenCalledTimes(1);
    expect(enviadas('Aceitei o plano.')).toBe(0);
    expect(screen.queryByText('Plano aceite')).toBeNull();
  });

  /* D: a trava (respondBusyRef) morria com a mudança de separador. Agora vem do store. */
  it('mudar de separador a meio: o Coach novo mostra «A guardar…» e não repete o pedido; «Aceitei o plano.» segue uma vez, e a folha fecha-se', async () => {
    const f = answerPlanFalsa();
    useAppStore.setState({ answerPlan: f.answerPlan });
    const primeiro = render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    primeiro.unmount();
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    const aGuardar = await screen.findByRole('button', { name: 'A guardar…' });
    expect(aGuardar).toHaveAttribute('aria-busy', 'true');
    await act(async () => { fireEvent.click(aGuardar); });
    expect(f.answerPlan).toHaveBeenCalledTimes(1);
    await f.solta({ ok: true, reason: 'aceite' }, () => useAppStore.setState({ coachPlans: [{ ...PLAN, status: 'aceite' }] }));
    // A folha fecha-se; o que fica é o cartão do plano aceite (folha da proposta, 4: antes perdia-se com o Coach antigo).
    await waitFor(() => expect(screen.queryByRole('button', { name: /Aceitar plano|A guardar/ })).toBeNull());
    expect(await screen.findByRole('dialog', { name: 'Plano aceite' })).toBeInTheDocument();
    await waitFor(() => expect(enviadas('Aceitei o plano.')).toBe(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(enviadas('Aceitei o plano.')).toBe(1);
  });

  it('a proposta aceite noutro sítio (deixa de estar por responder): a folha aberta fecha-se sozinha', async () => {
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await screen.findByRole('button', { name: 'Aceitar plano' });
    await act(async () => { useAppStore.setState({ coachPlans: [] }); });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  /* Parte 1 com um aceite começado (accepted_at, ainda proposta): «Aceitar plano», não «Aceitar e ver próximos 7 dias». */
  it('plano em partes com a 1.ª a meio: o botão é «Aceitar plano»', async () => {
    semConversa(CONT);
    useAppStore.setState({ coachPlans: [{ ...PLAN, accepted_at: '2026-10-25T10:00:00Z' }] });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    expect(await screen.findByTestId('plan-part-note')).toHaveTextContent('Parte 1 de 5');
    expect(screen.getByRole('button', { name: 'Aceitar plano' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aceitar e ver próximos 7 dias' })).toBeNull();
  });
});

/* Revisão do bloco B, folha da proposta, 3 e 4. */
describe('Coach: a folha da proposta, depois de sair e voltar', () => {
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: { reply: 'Boa.' }, error: null });
    supabase.from.mockReset();
    window.localStorage.clear();
    semConversa();
    useAppStore.setState({
      profile: { id: 'user-1', display_name: 'P' }, session: { user: { id: 'user-1' } },
      coachMessages: [], coachLoading: false, coachSuggestions: [], coachPlans: [PLAN], coachPlanItems: ITENS, coachGoalProposals: [],
      runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], shoes: [], insightStates: {},
      reloadCoachPlans: vi.fn().mockResolvedValue([PLAN]), reloadCoachGoalProposals: vi.fn().mockResolvedValue([]),
      respondToPlan: vi.fn().mockResolvedValue(true), planAnswering: {}, answerPlan: undefined,
    });
  });

  it('sem saber ainda se é parte de uma cadeia, outra resposta em curso trava a folha', async () => {
    useAppStore.setState({ planAnswering: { 'outra-parte': true } });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    expect(await screen.findByRole('button', { name: 'A guardar…' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('button', { name: 'Aceitar plano' })).toBeNull();
  });

  /* Revisão do bloco B, folha da proposta: responder antes de a cadeia ser encontrada aplicava uma parte sozinha.
     Enquanto a procura corre, os botões ficam travados; soltam-se no fim, também se a procura falhar. */
  const procuraPendente = () => {
    let fim;
    const promessa = new Promise((res, rej) => { fim = { res, rej }; });
    supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => promessa }) }) }) }) }) }));
    return fim;
  };
  it.each([
    ['chega', (fim) => fim.res({ data: [], error: null })],
    ['falha', (fim) => fim.rej(new Error('rede'))],
  ])('enquanto a cadeia se procura, os botões estão travados; a procura %s e soltam-se', async (_n, acabar) => {
    const fim = procuraPendente();
    const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: 'aceite' });
    useAppStore.setState({ answerPlan });
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    const aceitar = await screen.findByRole('button', { name: 'Aceitar plano' });
    expect(aceitar).toHaveAttribute('aria-disabled', 'true');
    await act(async () => { fireEvent.click(aceitar); });
    expect(answerPlan).not.toHaveBeenCalled();
    await act(async () => { acabar(fim); await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Aceitar plano' })).not.toHaveAttribute('aria-disabled'));
    aviso.mockRestore();
  });

  it('o caminho contrário: sem nenhuma resposta em curso, a folha está livre', async () => {
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    expect(await screen.findByRole('button', { name: 'Aceitar plano' })).not.toBeDisabled();
  });

  it('sair a meio e voltar: o cartão do plano aceite aparece no Coach novo', async () => {
    const f = answerPlanFalsa();
    const aceite = { ...PLAN, status: 'aceite', period_start: '2030-01-07', period_end: '2030-01-13' };
    useAppStore.setState({ answerPlan: f.answerPlan });
    const primeiro = render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    primeiro.unmount();
    render(<ToastProvider><Coach /></ToastProvider>);
    await f.solta({ ok: true, reason: 'aceite' }, () => useAppStore.setState({ coachPlans: [aceite], coachPlanItems: [] }));
    expect(await screen.findByRole('dialog', { name: 'Plano aceite' })).toBeInTheDocument();
  });

  it('e sem nenhum Coach aberto quando acaba, o cartão espera pelo próximo', async () => {
    const f = answerPlanFalsa();
    const aceite = { ...PLAN, status: 'aceite', period_start: '2030-01-07', period_end: '2030-01-13' };
    useAppStore.setState({ answerPlan: f.answerPlan });
    const primeiro = render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    primeiro.unmount();
    await f.solta({ ok: true, reason: 'aceite' }, () => useAppStore.setState({ coachPlans: [aceite], coachPlanItems: [] }));
    render(<ToastProvider><Coach /></ToastProvider>);
    expect(await screen.findByRole('dialog', { name: 'Plano aceite' })).toBeInTheDocument();
    fireEvent.click(document.querySelector('#record-confirmation-close') || screen.getByRole('button', { name: /Fechar|Continuar|OK/i }));
  });
});
