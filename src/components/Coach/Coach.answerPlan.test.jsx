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
    expect(f.answerPlan).toHaveBeenCalledWith('p1', accept, { partes: ['p1'] });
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
    expect(await screen.findByTestId('plan-part-note')).toHaveTextContent('Parte 1 de 2');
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

  /* Revisão de c7be6244 (bloqueava): os botões ficavam travados enquanto se procurava a cadeia, e sem rede nunca se
     soltavam. Agora estão livres à partida; um toque durante a procura mostra «A guardar…», espera por ela (prazo de
     3 s, sem repetições) e responde com a cadeia que ficou. Se a cadeia mudar o que o botão dizia, não responde. */
  const procuraPendente = () => {
    let fim;
    const promessa = new Promise((res, rej) => { fim = { res, rej }; });
    const limit = vi.fn(() => promessa);
    supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit }) }) }) }) }) }));
    return { ...fim, limit };
  };
  const PLAN2 = { id: 'p2', status: 'proposto', race_id: 'race-meia', period_start: '2026-11-02', period_end: '2026-11-08', summary: 'Semana 2' };
  const ITENS2 = Array.from({ length: 7 }, (_, n) => ({ id: 'j' + n, plan_id: 'p2', kind: 'corrida', planned_date: '2026-11-0' + (2 + n) }));
  let sairDaCarol = null;
  const tocarDurante = async (n = 1) => {
    const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: 'aceite', already: true } /* sem mensagem à Carol: nada fica para o teste seguinte */);
    useAppStore.setState({ answerPlan });
    const r = render(<ToastProvider><Coach /></ToastProvider>);
    // Sair da Carol: o Coach desmonta, os avisos ficam.
    sairDaCarol = () => act(async () => { r.rerender(<ToastProvider><div /></ToastProvider>); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: new RegExp(`Proposta de plano por rever [(]${n}[)]`) })); });
    const aceitar = await screen.findByRole('button', { name: 'Aceitar plano' });
    // Livre à partida, com a procura a correr.
    expect(aceitar).not.toHaveAttribute('aria-disabled');
    await act(async () => { fireEvent.click(aceitar); });
    expect(await screen.findByRole('button', { name: 'A guardar…' })).toBeInTheDocument();
    expect(answerPlan).not.toHaveBeenCalled();
    return answerPlan;
  };
  // Fora do act: um act longo com a folha aberta deixava o teste seguinte sem render.
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));

  it('a procura acha duas partes: o toque no botão de uma só proposta não aceita nada, e a folha mostra as partes', async () => {
    const f = procuraPendente();
    useAppStore.setState({ coachPlans: [PLAN, PLAN2], coachPlanItems: [...ITENS, ...ITENS2] });
    const answerPlan = await tocarDurante(2);
    await act(async () => { f.res({ data: [{ id: 'm1', role: 'model', plan_continuation: CONT }], error: null }); });
    await espera(50);
    expect(answerPlan).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'A guardar…' })).toBeNull();
    // A folha passa a falar das partes: o atleta vê-as e toca outra vez.
    expect(screen.getByRole('button', { name: 'Recusar todas as partes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recusar plano' })).toBeNull();
  });

  /* Revisão de bc039036, 2: a procura acha mais partes; a folha abre na 1.ª com o fluxo normal («Aceitar e ver
     próximos N dias», «Recusar todas as partes»); «É a última» só na última. Aceitar a 1.ª abre a seguinte. */
  it('com a 2.ª parte já proposta, a 1.ª não é a última: «Aceitar e ver próximos 7 dias», e aceitar abre a 2.ª', async () => {
    const f = procuraPendente();
    useAppStore.setState({ coachPlans: [PLAN, PLAN2], coachPlanItems: [...ITENS, ...ITENS2], answerPlan: vi.fn().mockResolvedValue({ ok: true, reason: 'aceite', already: true }) });
    render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]2[)]/ })); });
    await act(async () => { f.res({ data: [{ id: 'm1', role: 'model', plan_continuation: CONT }], error: null }); });
    const ver = await screen.findByRole('button', { name: 'Aceitar e ver próximos 7 dias' });
    expect(screen.queryByText(/É a última/)).toBeNull();
    await act(async () => { fireEvent.click(ver); });
    expect(await screen.findByText(/Parte 2 de/)).toBeInTheDocument();
    expect(useAppStore.getState().answerPlan).not.toHaveBeenCalled();
  });
  /* Revisão de e0525e9c, 1: ao trocar de parte, «Aceitar plano» aparece onde estava «Aceitar e ver próximos 7 dias». Um
     toque duplo aceitava também a parte seguinte; os botões ignoram toques 700 ms. */
  it.each([[120, false], [300, false], [800, true]])('toque duplo: o 2.º toque a %s ms da troca de parte responde? %s', async (ms, responde) => {
    const f = procuraPendente();
    const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: 'aceite', already: true });
    useAppStore.setState({ coachPlans: [PLAN, PLAN2], coachPlanItems: [...ITENS, ...ITENS2], answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]2[)]/ })); });
    await act(async () => { f.res({ data: [{ id: 'm1', role: 'model', plan_continuation: CONT }], error: null }); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar e ver próximos 7 dias' })); });
    const aceitar = await screen.findByRole('button', { name: 'Aceitar plano' });
    await espera(ms);
    await act(async () => { fireEvent.click(aceitar); });
    await espera(80);
    if (responde) await waitFor(() => expect(answerPlan).toHaveBeenCalled());
    else { expect(answerPlan).not.toHaveBeenCalled(); expect(screen.getByText(/Parte 2 de/)).toBeInTheDocument(); }
  });
  /* Revisão de bc039036, 1: a comparação das partes corre sempre. A cadeia chega e o toque vem antes de o ecrã se
     redesenhar: o botão de uma proposta não responde às duas partes. */
  it('a cadeia chega entre o redesenho e o toque: o botão de uma proposta não responde', async () => {
    const f = procuraPendente();
    const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: 'aceite', already: true });
    useAppStore.setState({ coachPlans: [PLAN, PLAN2], coachPlanItems: [...ITENS, ...ITENS2], answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]2[)]/ })); });
    const aceitar = await screen.findByRole('button', { name: 'Aceitar plano' });
    await act(async () => {
      f.res({ data: [{ id: 'm1', role: 'model', plan_continuation: CONT }], error: null });
      for (let i = 0; i < 10; i++) await Promise.resolve();
      fireEvent.click(aceitar);
    });
    await espera(50);
    expect(answerPlan).not.toHaveBeenCalled();
  });
  /* Revisão de bc039036, 4: o toque à espera não passa para outra conta. */
  it('o toque à espera não responde depois de trocar de conta', async () => {
    const f = procuraPendente();
    const answerPlan = await tocarDurante();
    act(() => { useAppStore.setState({ session: { user: { id: 'user-2' } }, profile: { id: 'user-2', display_name: 'Q' } }); });
    await act(async () => { f.res({ data: [], error: null }); });
    await espera(100);
    expect(answerPlan).not.toHaveBeenCalled();
  });

  /* Revisão de e0525e9c, 5: a conta nova não fica com «A guardar…» para sempre. */
  it('trocar de conta com um toque à espera: o «A guardar…» sai', async () => {
    procuraPendente();
    await tocarDurante();
    expect(screen.getByRole('button', { name: 'A guardar…' })).toBeInTheDocument();
    act(() => { useAppStore.setState({ session: { user: { id: 'user-2' } }, profile: { id: 'user-2', display_name: 'Q' } }); });
    await espera(30);
    expect(screen.queryByRole('button', { name: 'A guardar…' })).toBeNull();
  });
  it('o contrário: na mesma conta, o «A guardar…» fica enquanto a procura corre', async () => {
    procuraPendente();
    await tocarDurante();
    await espera(30);
    expect(screen.getByRole('button', { name: 'A guardar…' })).toBeInTheDocument();
  });
  /* Revisão de e0525e9c, 4: «por rever» abre sempre na 1.ª parte por responder. Abria na mais recente («Parte 2 de 2»), e
     aceitar aí gravava as duas. */
  it('«por rever» à segunda vez abre outra vez na 1.ª parte', async () => {
    const f = procuraPendente();
    useAppStore.setState({ coachPlans: [PLAN, PLAN2], coachPlanItems: [...ITENS, ...ITENS2], answerPlan: vi.fn().mockResolvedValue({ ok: true, reason: 'aceite', already: true }) });
    render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]2[)]/ })); });
    await act(async () => { f.res({ data: [{ id: 'm1', role: 'model', plan_continuation: CONT }], error: null }); });
    expect(await screen.findByText(/Parte 1 de/)).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever/ })); });
    expect(await screen.findByText(/Parte 1 de/)).toBeInTheDocument();
    expect(screen.queryByText(/Parte 2 de/)).toBeNull();
  });
  it('a procura não se repete sozinha e tem prazo: pede retry(false) e abortSignal quando os há', async () => {
    const retry = vi.fn(function () { return this; });
    const abortSignal = vi.fn(function () { return this; });
    const q = { retry, abortSignal, then: (r) => Promise.resolve({ data: [], error: null }).then(r) };
    supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => q }) }) }) }) }) }));
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await waitFor(() => expect(retry).toHaveBeenCalledWith(false));
    expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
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

/* Revisão de 3c267d8b (bloqueava): uma só regra para responder, igual com a folha aberta, a fechar, fechada ou fora da
   Carol. Um toque só responde se a app souber ao certo que partes há e o botão dizia isso; em tudo o resto não grava
   nada, não manda nada à Carol, e a proposta fica por rever. O aviso é um só: PLAN_ERRO_TEXT. */
describe('Coach: a regra única de responder, em tabela', () => {
  const ERRO = 'Não consegui guardar a tua decisão. A proposta continua aqui. Tenta outra vez.';
  const AMEIO = 'O plano ficou a meio. Aceita outra vez para o acabar.';
  const P2 = { id: 'p2', status: 'proposto', race_id: 'race-meia', period_start: '2026-11-02', period_end: '2026-11-08', summary: 'Semana 2' };
  const P3 = { id: 'p3', status: 'proposto', race_id: 'race-meia', period_start: '2026-11-09', period_end: '2026-11-15', summary: 'Semana 3' };
  const I2 = Array.from({ length: 7 }, (_, n) => ({ id: 'j' + n, plan_id: 'p2', kind: 'corrida', planned_date: '2026-11-0' + (2 + n) }));
  const I3 = Array.from({ length: 7 }, (_, n) => ({ id: 'k' + n, plan_id: 'p3', kind: 'corrida', planned_date: '2026-11-' + (9 + n) }));
  const msg = (id, c) => ({ id, role: 'model', plan_continuation: c });
  const C2de2 = { from: '2026-11-02', to: '2026-11-08', part: 2, of: 2, until: '2026-11-08' };
  const C2de3 = { from: '2026-11-02', to: '2026-11-08', part: 2, of: 3, until: '2026-11-15' };
  const C3de3 = { from: '2026-11-09', to: '2026-11-15', part: 3, of: 3, until: '2026-11-15' };
  const PARTES = {
    uma: { plans: [PLAN], itens: ITENS, linhas: [] },
    duas: { plans: [PLAN, P2], itens: [...ITENS, ...I2], linhas: [msg('m1', C2de2)] },
    tres: { plans: [PLAN, P2, P3], itens: [...ITENS, ...I2, ...I3], linhas: [msg('m2', C3de3), msg('m1', C2de3)] },
    prometida: { plans: [PLAN], itens: ITENS, linhas: [msg('m1', CONT)] },
  };
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  let chamadas;
  const procura = () => {
    let fim;
    const promessa = new Promise((res, rej) => { fim = { res, rej }; });
    chamadas = 0;
    supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => { chamadas += 1; return chamadas === 1 ? promessa : Promise.resolve({ data: [], error: null }); } }) }) }) }) }) }));
    return fim;
  };
  const conversa = () => invokeEdgeFunctionWithTimeout.mock.calls.filter(([fn]) => fn === 'coach-chat').length;
  // A resposta à Carol («Aceitei o plano.» ou «Recusei o plano.»; a revisão dos objetivos que se segue a aceitar não conta).
  const respostas = () => enviadas('Aceitei o plano.') + enviadas('Recusei o plano.');
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: { reply: 'Boa.' }, error: null });
    supabase.from.mockReset();
    window.localStorage.clear();
    useAppStore.setState({
      profile: { id: 'user-1', display_name: 'P' }, session: { user: { id: 'user-1' } },
      coachMessages: [], coachLoading: false, coachSuggestions: [], coachGoalProposals: [],
      runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], shoes: [], insightStates: {},
      reloadCoachPlans: vi.fn().mockResolvedValue([PLAN]), reloadCoachGoalProposals: vi.fn().mockResolvedValue([]),
      respondToPlan: vi.fn().mockResolvedValue(true), planAnswering: {},
    });
  });

  const LINHAS = [];
  for (const partes of ['uma', 'duas', 'tres', 'prometida']) {
    for (const como of ['rápida', 'lenta', 'pendurada', '500', 'sem rede']) {
      for (const folha of ['aberta', 'a fechar', 'fechada', 'fora da Carol']) {
        for (const accept of [true, false]) LINHAS.push([partes, como, folha, accept]);
      }
    }
  }
  it.each(LINHAS)('%s parte(s), procura %s, folha %s, aceitar %s', async (partes, como, folha, accept) => {
    const P = PARTES[partes];
    const f = procura();
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: accept ? 'aceite' : 'recusada' });
    useAppStore.setState({ coachPlans: P.plans, coachPlanItems: P.itens, answerPlan });
    const r = render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: new RegExp(`Proposta de plano por rever [(]${P.plans.length}[)]`) })); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: accept ? 'Aceitar plano' : 'Recusar plano' })); });
    if (folha === 'a fechar') await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
    if (folha === 'fechada') {
      await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
    if (folha === 'fora da Carol') await act(async () => { r.rerender(<ToastProvider><div /></ToastProvider>); });
    const resposta = { data: P.linhas, error: null };
    if (como === 'rápida') await act(async () => { f.res(resposta); });
    /* A lenta chega aos 800 ms, depois do prazo do toque. Espera-se que chegue (waitFor), em vez de 1000 ms fixos com
       200 ms de margem: com a máquina carregada, falhava no CI de master (revisão de cfd45c37, 4). */
    let chegou = false;
    if (como === 'lenta') setTimeout(() => { chegou = true; f.res(resposta); }, 800);
    if (como === '500') await act(async () => { f.res({ data: null, error: { message: 'erro do servidor', code: '500' } }); });
    if (como === 'sem rede') await act(async () => { f.rej(new TypeError('Failed to fetch')); });
    if (como === 'lenta') await waitFor(() => expect(chegou).toBe(true), { timeout: 5000 });
    await espera(como === 'pendurada' ? 3400 : 120);

    const sabe = como === 'rápida' || como === 'lenta';
    const responde = sabe && partes === 'uma';
    const avisa = !responde && (!sabe || folha !== 'aberta');
    // O que se gravou.
    if (responde) await waitFor(() => expect(answerPlan).toHaveBeenCalledWith('p1', accept, { partes: ['p1'] }));
    else expect(answerPlan).not.toHaveBeenCalled();
    expect(useAppStore.getState().respondToPlan).not.toHaveBeenCalled();
    // Quantas mensagens foram à Carol: uma com a resposta, nenhuma sem ela.
    if (responde) await waitFor(() => expect(respostas()).toBe(1));
    else expect(conversa()).toBe(0);
    // Que aviso saiu: só o de sempre, e nunca o do plano a meio.
    if (avisa) expect(await screen.findByText(ERRO)).toBeInTheDocument();
    else expect(screen.queryByText(ERRO)).toBeNull();
    expect(screen.queryByText(AMEIO)).toBeNull();
    // A folha aberta fica aberta; com as partes achadas, mostra-as.
    if (folha === 'aberta' && !responde) {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      if (sabe) expect(await screen.findByRole('button', { name: 'Recusar todas as partes' })).toBeInTheDocument();
    }
    aviso.mockRestore();
  }, 15000);

  it.each([['com erro', 'erro'], ['sem rede', 'rede']])('o toque seguinte a uma procura que falhou %s começa uma procura nova, e responde', async (_n, como) => {
    const f = procura();
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: 'aceite' });
    useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    await act(async () => { if (como === 'erro') f.res({ data: null, error: { message: 'x' } }); else f.rej(new TypeError('Failed to fetch')); });
    expect(await screen.findByText(ERRO)).toBeInTheDocument();
    expect(answerPlan).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    await waitFor(() => expect(answerPlan).toHaveBeenCalledWith('p1', true, { partes: ['p1'] }));
    expect(chamadas).toBe(2);
    aviso.mockRestore();
  });
  it('um toque depois de uma procura que já tinha falhado (sem toque à espera) também começa uma nova', async () => {
    const f = procura();
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: 'aceite' });
    useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { f.rej(new TypeError('Failed to fetch')); });
    await espera(30);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    await waitFor(() => expect(answerPlan).toHaveBeenCalledWith('p1', true, { partes: ['p1'] }));
    expect(chamadas).toBe(2);
    expect(screen.queryByText(ERRO)).toBeNull();
    aviso.mockRestore();
  });
  it('o contrário: depois de uma procura que achou uma só parte, o toque responde sem procurar outra vez', async () => {
    const f = procura();
    const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: 'aceite' });
    useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, answerPlan });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    await act(async () => { f.res({ data: [], error: null }); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
    await waitFor(() => expect(answerPlan).toHaveBeenCalledWith('p1', true, { partes: ['p1'] }));
    expect(chamadas).toBe(1);
  });
  /* Revisão de 4a62157b, 1 (bloqueava): com a rede lenta mas a funcionar, cada toque começava uma procura nova e cancelava
     a que ia chegar; nunca se respondia. Agora a procura continua depois do prazo do toque, um toque com ela em curso
     espera por essa, e quando chega o resultado fica. Procuras de 4, 6 e 12 s: responde-se sempre, com uma só mensagem
     e uma só procura. */
  describe('com a rede lenta', () => {
    const LENTAS = [];
    for (const ms of [4000, 6000, 12000]) {
      for (const partes of ['uma', 'duas', 'tres']) {
        for (const folha of ['aberta', 'fechada', 'reaberta']) {
          for (const accept of [true, false]) LENTAS.push([ms, partes, folha, accept]);
        }
      }
    }
    afterEach(() => vi.useRealTimers());
    it.each(LENTAS)('procura de %i ms, %s parte(s), folha %s, aceitar %s: responde, com uma só mensagem', async (ms, partes, folha, accept) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      const P = PARTES[partes];
      let procuras = 0;
      supabase.from.mockImplementation((table) => (table !== 'coach_messages'
        ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
        : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => { procuras += 1; return new Promise((res) => setTimeout(() => res({ data: P.linhas, error: null }), ms)); } }) }) }) }) }) }));
      const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const answerPlan = vi.fn().mockResolvedValue({ ok: true, reason: accept ? 'aceite' : 'recusada' });
      useAppStore.setState({ coachPlans: P.plans, coachPlanItems: P.itens, answerPlan });
      render(<ToastProvider><Coach /></ToastProvider>);
      const abrir = async () => { await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever/ })); }); };
      const fechar = async () => {
        await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
        await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      };
      const tocar = async () => {
        const b = screen.queryAllByRole('button', { name: accept ? /^Aceitar (plano|e ver)/ : /^Recusar (plano|todas as partes)$/ }).find((x) => !x.disabled);
        if (b) await act(async () => { fireEvent.click(b); });
      };
      await abrir();
      await tocar();
      if (folha === 'fechada') { await fechar(); await act(async () => { await vi.advanceTimersByTimeAsync(ms + 200); }); await abrir(); }
      if (folha === 'reaberta') { await fechar(); await abrir(); }
      for (let i = 0; i < 12 && respostas() === 0; i++) {
        await act(async () => { await vi.advanceTimersByTimeAsync(3200); });
        await tocar();
        await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      }
      await waitFor(() => expect(respostas()).toBe(1));
      expect(answerPlan.mock.calls.map((c) => c[1])).toEqual(P.plans.map(() => accept));
      expect(new Set(answerPlan.mock.calls.map((c) => c[0]))).toEqual(new Set(P.plans.map((p) => p.id)));
      expect(procuras).toBe(1);
      aviso.mockRestore();
    }, 30000);
  });

  /* Revisão de 917c1758 (bloqueava): o «uma só parte» guardado não caducava. A parte 2 que chega à base depois da procura
     (outro aparelho, ou recarregar a meio do turno da Carol): «Aceitar plano» gravava só a parte 1. Agora a resposta leva
     as partes que a folha mostrou, e o store (contrato de 501783fa, aqui simulado) não grava nada se a base tiver
     outras: reason 'partes'. A folha diz o aviso, procura outra vez e mostra as duas. */
  describe('a parte 2 chega à base depois da procura', () => {
    let linhas; let planos; let escritas; let pedidos; let itensBase; let falhasReload; let penduraReload;
    const montarStore = () => {
      linhas = []; planos = [PLAN]; escritas = []; pedidos = []; itensBase = ITENS; falhasReload = 0; penduraReload = false;
      supabase.from.mockImplementation((table) => (table !== 'coach_messages'
        ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
        : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => { const agora = [...linhas]; pedidos.push(agora); return new Promise((res) => setTimeout(() => res({ data: agora, error: null }), montarStore.ms || 0)); } }) }) }) }) }) }));
      const answerPlan = vi.fn(async (id, accept, { partes } = {}) => {
        const base = planos.filter((p) => p.status === 'proposto').map((p) => p.id);
        if (partes && id === partes[0] && JSON.stringify(partes) !== JSON.stringify(base)) return { ok: false, reason: 'partes' };
        escritas.push([id, accept]);
        return { ok: true, reason: accept ? 'aceite' : 'recusada' };
      });
      // A releitura dos planos traz a base para o store (falha `falhasReload` vezes, devolvendo null como o store).
      const reloadCoachPlans = vi.fn(async () => {
        if (penduraReload) return new Promise(() => {});
        if (falhasReload > 0) { falhasReload -= 1; return null; }
        useAppStore.setState({ coachPlans: planos, coachPlanItems: itensBase });
        return planos;
      });
      useAppStore.setState({ coachPlans: planos, coachPlanItems: ITENS, answerPlan, reloadCoachPlans });
      return answerPlan;
    };
    const chegaParte2 = () => {
      planos = [PLAN, P2]; itensBase = [...ITENS, ...I2]; linhas = [msg('m1', C2de2)];
      act(() => useAppStore.setState({ coachPlans: planos, coachPlanItems: [...ITENS, ...I2] }));
    };
    const abrir = async () => { await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever/ })); }); };
    const fechar = async () => { await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); }); await espera(400); };
    const tocar = async (accept) => {
      const b = screen.queryAllByRole('button', { name: accept ? /^Aceitar (plano|e ver)/ : /^Recusar (plano|todas as partes)$/ }).find((x) => !x.disabled);
      if (b) await act(async () => { fireEvent.click(b); });
      await espera(150);
    };
    const depois = async (accept) => {
      // 0 escritas, 0 mensagens, o aviso; e uma procura nova, que mostra as duas partes.
      expect(escritas).toEqual([]);
      expect(conversa()).toBe(0);
      expect(await screen.findByText(ERRO)).toBeInTheDocument();
      await waitFor(() => expect(pedidos.at(-1)).toHaveLength(1));
      // A seguir consegue-se responder às duas, com uma só mensagem.
      if (!screen.queryByRole('dialog')) await abrir();
      // Ao trocar de parte, a folha ignora toques 700 ms (PART_SWITCH_PAUSE_MS).
      for (let i = 0; i < 4 && respostas() === 0; i++) { await tocar(accept); await espera(750); }
      await waitFor(() => expect(respostas()).toBe(1));
      expect(escritas.map(([id]) => id).sort()).toEqual(['p1', 'p2']);
    };
    it.each([true, false])('com a folha fechada e reaberta (aceitar %s)', async (accept) => {
      const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
      montarStore.ms = 0; montarStore();
      render(<ToastProvider><Coach /></ToastProvider>);
      await abrir(); await espera(50);
      await fechar();
      chegaParte2();
      await abrir(); await espera(50);
      await tocar(accept);
      await depois(accept);
      aviso.mockRestore();
    }, 20000);
    it.each([true, false])('com a folha aberta (aceitar %s)', async (accept) => {
      const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
      montarStore.ms = 0; montarStore();
      render(<ToastProvider><Coach /></ToastProvider>);
      await abrir(); await espera(50);
      chegaParte2();
      await tocar(accept);
      await depois(accept);
      aviso.mockRestore();
    }, 20000);
    it('com uma procura lenta que leu a base antes de a parte 2 existir', async () => {
      const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
      montarStore.ms = 600; montarStore();
      render(<ToastProvider><Coach /></ToastProvider>);
      await abrir(); await espera(50);
      chegaParte2();
      await espera(700);
      await tocar(true);
      await depois(true);
      montarStore.ms = 0;
      aviso.mockRestore();
    }, 20000);
    /* Revisão de b78501d9, 11: depois de 'partes', a cadeia refazia-se com os planos do store, ainda velhos, e cada toque
       voltava a dar 'partes'. Revisão de 0500edbb, 13: a procura relê os planos e as mensagens, juntos; uma falha em
       qualquer delas é uma procura falhada, e o toque seguinte volta a procurar. A base muda depois de a folha abrir (a
       primeira procura já leu os planos de antes). */
    const P2B = { ...P2, id: 'p2b', created_at: '2026-10-30T10:00:00Z' };
    const I2B = I2.map((i) => ({ ...i, id: `b${i.id}`, plan_id: 'p2b' }));
    // `soNaBase`: a mensagem com a continuação também só existe na base, depois da primeira procura (que acha uma só parte).
    // `sairEVoltar`: depois do primeiro aviso, sai da Carol e volta (uma procura nova ao entrar).
    const pedidosDeParte = () => invokeEdgeFunctionWithTimeout.mock.calls.filter((c) => c[0] === 'coach-chat' && JSON.stringify(c[1] || {}).includes('plan_continuation')).length;
    const caso = async ({ store, itensStore, base, itens, falhas = 0, soNaBase = false, sairEVoltar = false }, esperadas, accept = true) => {
      const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
      montarStore.ms = 0; montarStore();
      planos = store; itensBase = itensStore; linhas = soNaBase ? [] : [msg('m1', C2de2)];
      useAppStore.setState({ coachPlans: store, coachPlanItems: itensStore });
      let vista = render(<ToastProvider><Coach /></ToastProvider>);
      await abrir(); await espera(50);
      // A base muda agora: outro aparelho, ou o servidor que trocou a parte 2.
      planos = base; itensBase = itens; falhasReload = falhas;
      if (soNaBase) linhas = [msg('m1', C2de2)];
      // Até dar 'partes' (uma vez, ou duas com a releitura falhada): nada gravado, nada à Carol.
      for (let i = 0; i < 3 && !screen.queryByText(ERRO); i++) { if (!screen.queryByRole('dialog')) await abrir(); await tocar(accept); await espera(750); }
      expect(await screen.findByText(ERRO)).toBeInTheDocument();
      expect(escritas).toEqual([]);
      expect(conversa()).toBe(0);
      if (sairEVoltar) { vista.unmount(); vista = render(<ToastProvider><Coach /></ToastProvider>); await espera(50); }
      // O toque a seguir responde às partes certas, com uma só mensagem.
      for (let i = 0; i < 8 && respostas() === 0; i++) { if (!screen.queryByRole('dialog')) await abrir(); await tocar(accept); await espera(750); }
      await waitFor(() => expect(respostas()).toBe(1));
      expect(escritas.map(([id]) => id)).toEqual(esperadas);
      expect(useAppStore.getState().answerPlan.mock.calls.every(([, , o]) => Array.isArray(o.partes))).toBe(true);
      // Nenhum pedido de outra parte à Carol: as partes já existiam.
      expect(pedidosDeParte()).toBe(0);
      aviso.mockRestore();
      vista.unmount();
    };
    it.each([true, false])('o store com [p1, p2] e a base com [p1, p2b]: o toque a seguir responde a p1 e p2b (aceitar %s)', async (accept) => {
      await caso({ store: [PLAN, P2], itensStore: [...ITENS, ...I2], base: [PLAN, P2B], itens: [...ITENS, ...I2B] }, ['p1', 'p2b'], accept);
    }, 30000);
    /* Ao recusar. Ao aceitar, p1 fica sozinha com a continuação prometida, e a folha pede a seguinte à Carol (a regra de
       sempre para uma continuação que ainda não chegou). */
    it('p2 deixou de estar pendente na base: recusar a seguir responde só a p1', async () => {
      await caso({ store: [PLAN, P2], itensStore: [...ITENS, ...I2], base: [PLAN, { ...P2, status: 'recusado' }], itens: [...ITENS, ...I2] }, ['p1'], false);
    }, 30000);
    it('a releitura dos planos falha uma vez: o toque seguinte volta a reler, e responde a p1 e p2b', async () => {
      await caso({ store: [PLAN, P2], itensStore: [...ITENS, ...I2], base: [PLAN, P2B], itens: [...ITENS, ...I2B], falhas: 1 }, ['p1', 'p2b']);
      expect(useAppStore.getState().reloadCoachPlans.mock.calls.length).toBeGreaterThanOrEqual(2);
    }, 30000);
    it('a parte 2 só na base: o toque não pede outra à Carol, e responde a p1 e p2', async () => {
      await caso({ store: [PLAN], itensStore: ITENS, base: [PLAN, P2], itens: [...ITENS, ...I2], soNaBase: true }, ['p1', 'p2']);
    }, 30000);
    it.each([
      [1, false], [2, false], [1, true], [2, true],
    ])('a parte 2 só na base e a releitura falha %i vez(es) (sair e voltar: %s): nenhum plan_continuation à Carol, e responde a p1 e p2', async (falhas, sairEVoltar) => {
      await caso({ store: [PLAN], itensStore: ITENS, base: [PLAN, P2], itens: [...ITENS, ...I2], soNaBase: true, falhas, sairEVoltar }, ['p1', 'p2']);
    }, 40000);
    /* A releitura dos planos pendurada: o toque esperava por ela sem limite, e o botão ficava em «A guardar…». Agora é
       parte da procura: o botão solta-se aos 3 s, com o aviso, e passado o limite da procura o toque responde. */
    it('a releitura que nunca acaba: o botão solta-se aos 3 s, e passado o limite o toque responde', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
        montarStore.ms = 0; montarStore();
        planos = [PLAN, P2]; itensBase = [...ITENS, ...I2]; linhas = [msg('m1', C2de2)];
        useAppStore.setState({ coachPlans: planos, coachPlanItems: itensBase });
        render(<ToastProvider><Coach /></ToastProvider>);
        const passa = async (ms) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
        const toque = async () => {
          const b = screen.queryAllByRole('button', { name: /^Aceitar (plano|e ver)/ }).find((x) => !x.disabled);
          if (b) await act(async () => { fireEvent.click(b); });
        };
        await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever/ })); });
        await passa(100);
        // A base troca a parte 2, e a releitura dos planos pendura daqui em diante.
        planos = [PLAN, P2B]; itensBase = [...ITENS, ...I2B]; penduraReload = true;
        for (let i = 0; i < 4 && !screen.queryByText(ERRO); i++) { await toque(); await passa(800); }
        expect(screen.queryByText(ERRO)).not.toBeNull();
        expect(escritas).toEqual([]);
        // O toque seguinte espera pela procura nova, pendurada: aos 3 s o botão solta-se.
        if (!screen.queryByRole('dialog')) await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever/ })); });
        await passa(800);
        await toque();
        await passa(3300);
        expect(screen.queryByRole('button', { name: /A guardar/ })).toBeNull();
        expect(screen.queryAllByRole('button', { name: /^Aceitar (plano|e ver)/ }).some((x) => !x.disabled)).toBe(true);
        // Passado o limite da procura, a rede volta: o toque responde a p1 e p2b, com uma só mensagem.
        penduraReload = false;
        await passa(20000);
        for (let i = 0; i < 10 && respostas() === 0; i++) {
          if (!screen.queryByRole('dialog')) await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever/ })); });
          await toque(); await passa(3300);
        }
        await waitFor(() => expect(respostas()).toBe(1));
        expect(escritas.map(([id]) => id)).toEqual(['p1', 'p2b']);
        aviso.mockRestore();
      } finally { vi.useRealTimers(); }
    }, 60000);
    it('o contrário: com a base igual à folha, responde à primeira, com as partes', async () => {
      montarStore.ms = 0; const answerPlan = montarStore();
      render(<ToastProvider><Coach /></ToastProvider>);
      await abrir(); await espera(50);
      await tocar(true);
      await waitFor(() => expect(respostas()).toBe(1));
      expect(answerPlan).toHaveBeenCalledWith('p1', true, { partes: ['p1'] });
      expect(screen.queryByText(ERRO)).toBeNull();
    });
  });

  /* Revisão de 3c267d8b, 7: Enter preso não volta a tocar nos botões da folha. */
  it.each(['Aceitar plano', 'Recusar plano'])('Enter preso em «%s»: a repetição da tecla não conta; a primeira, sim', async (nome) => {
    procura();
    useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, answerPlan: vi.fn() });
    render(<ToastProvider><Coach /></ToastProvider>);
    await abre();
    const b = await screen.findByRole('button', { name: nome });
    expect(fireEvent.keyDown(b, { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(b, { key: 'Enter' })).toBe(true);
  });
});
