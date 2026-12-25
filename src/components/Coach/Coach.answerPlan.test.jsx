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

  it.each([
    ['lenta, e vazia', (f) => { setTimeout(() => f.res({ data: [], error: null }), 800); }],
    ['com erro', (f) => act(async () => { f.rej(new Error('rede')); })],
    ['com uma parte (a mesma que o botão dizia)', (f) => act(async () => { f.res({ data: [{ id: 'm1', role: 'model', plan_continuation: CONT }], error: null }); })],
  ])('tocar durante a procura %s: «A guardar…» e depois responde à parte à vista', async (_n, acabar) => {
    const f = procuraPendente();
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const answerPlan = await tocarDurante();
    await acabar(f);
    await waitFor(() => expect(answerPlan).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect(answerPlan).toHaveBeenCalledWith('p1', true);
    aviso.mockRestore();
  });

  it('a procura pendurada: ao fim de 3 s responde-se à parte à vista', async () => {
    procuraPendente();
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const answerPlan = await tocarDurante();
    await espera(2500);
    expect(answerPlan).not.toHaveBeenCalled();
    await espera(800);
    await waitFor(() => expect(answerPlan).toHaveBeenCalledWith('p1', true), { timeout: 2000 });
    aviso.mockRestore();
  }, 15000);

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

  /* Revisão de e0525e9c, 2 (substitui a de bc039036, 3): fechar a folha ou sair da Carol com um toque à espera não
     acaba a procura; vai até ao prazo. Só responde se ela souber que é uma só parte. Com mais partes, sem resposta da
     rede ou com erro, não responde nem escreve nada, a folha não reabre e, sendo aceitar, sai o aviso. */
  const AMEIO = 'O plano ficou a meio. Aceita outra vez para o acabar.';
  const fechar = async () => {
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  };
  it.each([
    ['fechar a folha', 'folha'],
    ['sair da Carol', 'sair'],
  ])('%s a meio da procura que acha uma só parte: a decisão segue', async (_n, como) => {
    const f = procuraPendente();
    const answerPlan = await tocarDurante();
    if (como === 'folha') await fechar(); else await sairDaCarol();
    await act(async () => { f.res({ data: [], error: null }); });
    await waitFor(() => expect(answerPlan).toHaveBeenCalledWith('p1', true), { timeout: 2000 });
  });
  it.each([
    ['fechar a folha, a procura acha duas partes', 'folha', 'partes'],
    ['fechar a folha, a procura dá erro', 'folha', 'erro'],
    ['fechar a folha, a rede não responde', 'folha', 'nada'],
    ['sair da Carol, a procura acha duas partes', 'sair', 'partes'],
    ['sair da Carol, a rede não responde', 'sair', 'nada'],
  ])('%s: não responde, a folha não reabre, e diz que o plano ficou a meio', async (_n, como, fim) => {
    const f = procuraPendente();
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    if (fim === 'partes') useAppStore.setState({ coachPlans: [PLAN, PLAN2], coachPlanItems: [...ITENS, ...ITENS2] });
    const answerPlan = await tocarDurante(fim === 'partes' ? 2 : 1);
    if (como === 'folha') await fechar(); else await sairDaCarol();
    if (fim === 'partes') await act(async () => { f.res({ data: [{ id: 'm1', role: 'model', plan_continuation: CONT }], error: null }); });
    if (fim === 'erro') await act(async () => { f.rej(new Error('rede')); });
    await espera(fim === 'nada' ? 3300 : 80);
    expect(answerPlan).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText(AMEIO)).toBeInTheDocument();
    aviso.mockRestore();
  }, 15000);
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
