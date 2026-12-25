import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

/* Regressão do caso de pssmartins (25/10): o turno que propõe a semana 1 demora
   91 s, chega por sondagem, e a linha do modelo traz o plan_continuation. */
vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), auth: { getSession: vi.fn() } },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));
const { supabase, invokeEdgeFunctionWithTimeout } = await import('../../lib/supabase');
const { useAppStore } = await import('../../store');
const { default: Coach } = await import('./Coach');
const { ToastProvider } = await import('../shared/ToastProvider');

/* O Coach responde pela answerPlan ({ ok, reason, already?, shared? }) quando o store a tem (revisão do bloco B,
   folha da proposta, 1). Com o store da dev-back ela existe sempre, e um mock só da respondToPlan deixava a
   verdadeira a responder: aqui a answerPlan passa pela respondToPlan do teste, com a forma dela. */
const answerPlanDoTeste = (planId, accept) => Promise.resolve(useAppStore.getState().respondToPlan(planId, accept))
  .then((ok) => ({ ok: !!ok, reason: ok ? (accept ? 'aceite' : 'recusada') : 'falhou' }));
beforeEach(() => { useAppStore.setState({ answerPlan: answerPlanDoTeste, planAnswering: {} }); });

const CONT = { of: 5, to: '2026-11-08', from: '2026-11-02', part: 2, until: '2026-11-29' };
const PLAN = { id: 'p1', status: 'proposto', race_id: 'race-meia', period_start: '2026-10-26', period_end: '2026-11-01', summary: 'Semana 1' };

function chain(result) {
  return { select: () => ({ eq: () => ({ eq: () => ({ gt: () => ({ order: () => ({ limit: () => Promise.resolve(result()) }) }) }) }) }) };
}

Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});

describe('repro pssmartins 25/10', () => {
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    supabase.from.mockReset();
    window.localStorage.clear();
    useAppStore.setState({
      profile: { id: 'user-1', display_name: 'P' }, session: { user: { id: 'user-1' } },
      coachMessages: [], coachLoading: false, coachSuggestions: [], coachPlans: [], coachPlanItems: [], coachGoalProposals: [],
      runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], shoes: [], insightStates: {},
      reloadCoachPlans: vi.fn().mockImplementation(() => Promise.resolve([PLAN])),
      reloadCoachGoalProposals: vi.fn().mockResolvedValue([]),
      respondToPlan: vi.fn().mockResolvedValue(true),
    });
  });

  it('91 s por sondagem: abre «Parte 1 de 5» com «Aceitar e ver próximos 7 dias»', async () => {
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: null, error: 'timeout', isTimeout: true });
    let rowReady = false;
    supabase.from.mockImplementation((table) => {
      if (table === 'coach_messages') {
        return chain(() => (rowReady
          ? { data: [{ id: 'm1', role: 'model', content: 'Aqui tens a primeira semana.', created_at: new Date().toISOString(), plan_continuation: CONT }], error: null }
          : { data: [], error: null }));
      }
      // O lock continua ocupado enquanto o servidor trabalha.
      return { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: { coach_chat_busy_since: new Date().toISOString() }, error: null }) }) }) };
    });
    vi.useFakeTimers();
    try {
      render(<ToastProvider><Coach /></ToastProvider>);
      fireEvent.change(screen.getByPlaceholderText('Escreve a tua pergunta...'), { target: { value: 'Quero um plano até à meia' } });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Enviar pergunta à Carol/i })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(46000); });
      rowReady = false;
      await act(async () => { await vi.advanceTimersByTimeAsync(45000); });
      rowReady = true;
      await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
      expect(useAppStore.getState().coachMessages.map((m) => m.content)).toContain('Aqui tens a primeira semana.');
      expect(screen.getByTestId('plan-part-note')).toHaveTextContent('Parte 1 de 5');
      expect(screen.getByRole('button', { name: 'Aceitar e ver próximos 7 dias' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  const ITENS = Array.from({ length: 7 }, (_, n) => ({ id: 'i' + n, plan_id: 'p1', kind: 'corrida', planned_date: '2026-10-2' + (6 + n) }));

  it('sem cadeia em memória (sondagem desistiu / página recarregada): abrir a folha pelo botão vai buscar o plan_continuation à base → «Parte 1 de 2», também numa cadeia guardada até à prova', async () => {
    supabase.from.mockImplementation((table) => {
      if (table !== 'coach_messages') return { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) };
      // select().eq(user).eq(role).not(plan_continuation).order().limit()
      return { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [{ id: 'm1', role: 'model', plan_continuation: CONT }], error: null }) }) }) }) }) }) };
    });
    // Uma proposta pendente, nada na conversa do store (a linha nunca lá chegou).
    useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, coachMessages: [] });
    render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]1[)]/ })); });
    expect(await screen.findByTestId('plan-part-note')).toHaveTextContent('Parte 1 de 2');
    expect(screen.getByRole('button', { name: 'Aceitar e ver próximos 7 dias' })).toBeInTheDocument();
    expect(useAppStore.getState().respondToPlan).not.toHaveBeenCalled();
  });

  it('sem plan_continuation na base: proposta normal, «Aceitar plano»', async () => {
    supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) }) }) }) }));
    useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, coachMessages: [] });
    render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]1[)]/ })); });
    expect(await screen.findByRole('button', { name: 'Aceitar plano' })).toBeInTheDocument();
    expect(screen.queryByTestId('plan-part-note')).not.toBeInTheDocument();
  });

  // 20.ª crítica, P2: ao fechar a proposta, o foco voltava à caixa de texto e o teclado escondia o botão.
  it('fechar a proposta leva o foco a «Proposta de plano por rever», e não à caixa de texto', async () => {
    supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) }) }) }) }));
    useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, coachMessages: [] });
    render(<ToastProvider><Coach /></ToastProvider>);
    const botao = await screen.findByRole('button', { name: /Proposta de plano por rever [(]1[)]/ });
    screen.getByPlaceholderText('Escreve a tua pergunta...').focus();
    await act(async () => { fireEvent.click(botao); });
    await screen.findByRole('button', { name: 'Aceitar plano' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Fechar' })); });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /Proposta de plano por rever [(]1[)]/ })));
  });

  // 19.ª crítica, P1: recusar ou aceitar com o servidor a falhar fechava a folha sem uma palavra.
  it.each([['Recusar plano', false], ['Aceitar plano', true]])('«%s» que falha avisa e a folha fica aberta', async (nome) => {
    supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) }) }) }) }));
    useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, coachMessages: [], respondToPlan: vi.fn().mockResolvedValue(false) });
    render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]1[)]/ })); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: nome })); });
    expect(await screen.findByText('Não consegui guardar a tua decisão. A proposta continua aqui. Tenta outra vez.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: nome })).toBeInTheDocument();
    expect(invokeEdgeFunctionWithTimeout).not.toHaveBeenCalled();
  });

  // A5-1 ajustado: com os objetivos a falhar, a folha também fica aberta (fechava, com o aviso «continua aqui»).
  it.each([['Recusar objetivos'], ['Aceitar objetivos']])('«%s» que falha avisa e a folha fica aberta', async (nome) => {
    supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) }) }) }) }));
    useAppStore.setState({
      coachPlans: [], coachPlanItems: [], coachMessages: [],
      coachGoalProposals: [{ id: 'g1', status: 'pendente', goals: { goals_target_date: null, calorie_target: 2400 }, rationale: 'Mais energia nos longos.' }],
      respondToGoalProposal: vi.fn().mockResolvedValue(false),
    });
    render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Objetivos por rever [(]1[)]/ })); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: nome })); });
    expect(await screen.findByText('Não consegui guardar a tua decisão. A proposta continua aqui. Tenta outra vez.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: nome })).toBeInTheDocument();
    expect(invokeEdgeFunctionWithTimeout).not.toHaveBeenCalled();
  });

  /* Revisão do bloco B, D: a trava vivia na folha. Com plano e objetivos, só dois dos quatro botões a mostravam;
     e fechar a folha a meio e reabri-la perdia-a: o 2.º «Aceitar plano» repetia o pedido. */
  describe('a resposta em curso sobrevive à folha', () => {
    const semConversa = () => supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) }) }) }) }));
    const GOAL = { id: 'g1', status: 'pendente', goals: { goals_target_date: null, calorie_target: 2400 }, rationale: 'Mais energia nos longos.' };

    it('com plano e objetivos, os quatro botões mostram-se travados', async () => {
      semConversa();
      let fim;
      useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, coachMessages: [], coachGoalProposals: [GOAL],
        respondToPlan: vi.fn(() => new Promise((r) => { fim = r; })) });
      render(<ToastProvider><Coach /></ToastProvider>);
      await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Propostas por rever [(]2[)]/ })); });
      await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
      for (const nome of ['A guardar…', 'Recusar plano', 'Aceitar objetivos', 'Recusar objetivos']) {
        expect(screen.getByRole('button', { name: nome })).toHaveAttribute('aria-disabled', 'true');
      }
      await act(async () => { fim(false); });
    });

    it('fechar a meio e reabrir: diz «A guardar…» e um 2.º toque não repete o pedido', async () => {
      semConversa();
      let fim;
      const respondToPlan = vi.fn(() => new Promise((r) => { fim = r; }));
      useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, coachMessages: [], respondToPlan });
      render(<ToastProvider><Coach /></ToastProvider>);
      await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]1[)]/ })); });
      await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Aceitar plano' })); });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Fechar' })); });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Proposta de plano por rever [(]1[)]/ })); });
      const aGuardar = await screen.findByRole('button', { name: 'A guardar…' });
      expect(aGuardar).toHaveAttribute('aria-busy', 'true');
      await act(async () => { fireEvent.click(aGuardar); });
      expect(respondToPlan).toHaveBeenCalledTimes(1);
      await act(async () => { fim(false); });
      expect(await screen.findByRole('button', { name: 'Aceitar plano' })).not.toHaveAttribute('aria-disabled');
    });
  });

  it('a sondagem desiste (lock livre) e a resposta chega depois: a leitura tardia mostra-a e abre «Parte 1 de 5»', async () => {
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: null, error: 'timeout', isTimeout: true });
    let rowReady = false;
    supabase.from.mockImplementation((table) => {
      if (table === 'coach_messages') {
        return chain(() => (rowReady
          ? { data: [{ id: 'm1', role: 'model', content: 'Aqui tens a primeira semana.', created_at: new Date().toISOString(), plan_continuation: CONT }], error: null }
          : { data: [], error: null }));
      }
      // O lock aparece livre: a sondagem desiste ao fim de duas leituras.
      return { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: { coach_chat_busy_since: null }, error: null }) }) }) };
    });
    vi.useFakeTimers();
    try {
      render(<ToastProvider><Coach /></ToastProvider>);
      fireEvent.change(screen.getByPlaceholderText('Escreve a tua pergunta...'), { target: { value: 'Quero um plano até à meia' } });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Enviar pergunta à Carol/i })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
      // Desistiu: sem resposta no ecrã.
      expect(useAppStore.getState().coachMessages.map((m) => m.content)).not.toContain('Aqui tens a primeira semana.');
      expect(screen.queryByTestId('plan-part-note')).not.toBeInTheDocument();
      // A resposta chega mais tarde: a leitura tardia apanha-a.
      rowReady = true;
      await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
      expect(useAppStore.getState().coachMessages.map((m) => m.content)).toContain('Aqui tens a primeira semana.');
      expect(screen.getByTestId('plan-part-note')).toHaveTextContent('Parte 1 de 5');
    } finally {
      vi.useRealTimers();
    }
  });

  it('um envio novo cancela as leituras tardias: a resposta ao pedido seguinte não passa pelo pós-sondagem antigo', async () => {
    let n = 0;
    invokeEdgeFunctionWithTimeout.mockImplementation(() => {
      n += 1;
      return Promise.resolve(n === 1
        ? { data: null, error: 'timeout', isTimeout: true }
        : { data: { model_message: { id: 'r2', content: 'Resposta ao segundo pedido.' }, suggestions: [] }, error: null });
    });
    let rowReady = false;
    supabase.from.mockImplementation((table) => {
      if (table === 'coach_messages') {
        return chain(() => (rowReady
          ? { data: [{ id: 'm1', role: 'model', content: 'Resposta tardia ao primeiro.', created_at: new Date().toISOString(), plan_continuation: CONT }], error: null }
          : { data: [], error: null }));
      }
      return { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: { coach_chat_busy_since: null }, error: null }) }) }) };
    });
    vi.useFakeTimers();
    try {
      render(<ToastProvider><Coach /></ToastProvider>);
      fireEvent.change(screen.getByPlaceholderText('Escreve a tua pergunta...'), { target: { value: 'Primeiro pedido' } });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Enviar pergunta à Carol/i })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
      // O atleta não espera e envia outra: as releituras do primeiro caem.
      fireEvent.change(screen.getByPlaceholderText('Escreve a tua pergunta...'), { target: { value: 'Segundo pedido' } });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Enviar pergunta à Carol/i })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      rowReady = true;
      await act(async () => { await vi.advanceTimersByTimeAsync(100000); });
      const falas = useAppStore.getState().coachMessages.map((m) => m.content);
      expect(falas).toContain('Resposta ao segundo pedido.');
      expect(falas).not.toContain('Resposta tardia ao primeiro.');
      expect(screen.queryByTestId('plan-part-note')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a resposta tardia retira a bolha de falha («Não consegui responder»)', async () => {
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: null, error: 'timeout', isTimeout: true });
    let rowReady = false;
    supabase.from.mockImplementation((table) => {
      if (table === 'coach_messages') {
        return chain(() => (rowReady
          ? { data: [{ id: 'm1', role: 'model', content: 'Aqui tens a primeira semana.', created_at: new Date().toISOString(), plan_continuation: CONT }], error: null }
          : { data: [], error: null }));
      }
      return { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: { coach_chat_busy_since: null }, error: null }) }) }) };
    });
    vi.useFakeTimers();
    try {
      render(<ToastProvider><Coach /></ToastProvider>);
      fireEvent.change(screen.getByPlaceholderText('Escreve a tua pergunta...'), { target: { value: 'Quero um plano' } });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Enviar pergunta à Carol/i })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
      expect(useAppStore.getState().coachMessages.some((m) => /Não consegui responder/.test(m.content))).toBe(true);
      rowReady = true;
      await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
      const falas = useAppStore.getState().coachMessages.map((m) => m.content);
      expect(falas).toContain('Aqui tens a primeira semana.');
      expect(falas.some((c) => /Não consegui responder/.test(c))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('o select ao abrir a folha devolve erro: avisa na consola e a proposta fica normal', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    supabase.from.mockImplementation((table) => (table !== 'coach_messages'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ not: () => ({ order: () => ({ limit: () => Promise.resolve({ data: null, error: { message: 'rls' } }) }) }) }) }) }) }));
    useAppStore.setState({ coachPlans: [PLAN], coachPlanItems: ITENS, coachMessages: [] });
    render(<ToastProvider><Coach /></ToastProvider>);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever [(]1[)]/ })); });
    expect(await screen.findByRole('button', { name: 'Aceitar plano' })).toBeInTheDocument();
    await vi.waitFor(() => expect(aviso).toHaveBeenCalledWith(expect.stringContaining('procura da continuação'), expect.anything()));
    aviso.mockRestore();
  });
});

describe('19.ª crítica (P1): o chat de quem não fala há dias', () => {
  beforeEach(() => {
    supabase.from.mockReset();
    supabase.from.mockImplementation(() => ({ select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }), eq: () => ({ not: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) }) }) }) }));
    window.localStorage.clear();
  });
  const antiga = (i, dias) => ({ id: `m${i}`, role: i % 2 ? 'model' : 'user', content: `Mensagem ${i}`, created_at: new Date(Date.now() - dias * 86400000 - (100 - i) * 60000).toISOString() });

  it('a última mensagem há 6 dias: mostra as últimas, e «Carregar» junta mais de uma vez', async () => {
    const msgs = Array.from({ length: 30 }, (_, i) => antiga(i, 6));
    useAppStore.setState({ coachMessages: msgs, coachPlans: [], coachPlanItems: [], coachGoalProposals: [] });
    render(<ToastProvider><Coach /></ToastProvider>);
    expect(await screen.findByText('Mensagem 29')).toBeInTheDocument();
    expect(screen.getByText('Mensagem 10')).toBeInTheDocument();
    expect(screen.queryByText('Mensagem 9')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Carregar mensagens anteriores' })); });
    expect(screen.getByText('Mensagem 0')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carregar mensagens anteriores' })).toBeNull();
  });
});
