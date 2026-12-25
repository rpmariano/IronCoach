import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { saveNewRecord, KEPT_OLD_TEXT, NO_ANSWER_TEXT } from './saveResend';
import { saveError } from './saveFailure';
import { useAppStore } from '../store';

vi.mock('../lib/supabase', () => ({ invokeEdgeFunctionWithTimeout: vi.fn() }));

/* 20.ª crítica, P1 5b (contrato do Backend): num `replayed`, os valores mudados entre tentativas
   perdiam-se. Corpo diferente → reenvio do corpo de registo novo, com o id e `resend: true`. */
let n = 0;
const novoId = () => `req-${++n}`;
const ok = (data) => ({ data, error: null });
const rede = { data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, status: null };

describe('saveNewRecord', () => {
  it('sem client_request_id (uma edição): o invoke de sempre', async () => {
    const invoke = vi.fn().mockResolvedValue(ok({ run: { id: 'r' } }));
    await saveNewRecord('analyze-run', { body: { mode: 'manual', run_id: 'r' } }, 1000, invoke);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('replayed com todos os corpos iguais: registado, sem mais pedidos', async () => {
    const id = novoId();
    const invoke = vi.fn().mockResolvedValueOnce(rede).mockResolvedValueOnce(ok({ run: { id: 'r1' }, replayed: true }));
    const body = { client_request_id: id, mode: 'manual', date: '2026-12-20', distance_km: 10 };
    await saveNewRecord('analyze-run', { body }, 1000, invoke);
    const res = await saveNewRecord('analyze-run', { body: { ...body } }, 1000, invoke);
    expect(res.data.run.id).toBe('r1');
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('replayed com um corpo diferente: reenvia o corpo de agora, com o id e resend', async () => {
    const id = novoId();
    const invoke = vi.fn()
      .mockResolvedValueOnce(rede)
      .mockResolvedValueOnce(ok({ session: { id: 's1' }, sets: [{ id: 1 }], replayed: true }))
      .mockResolvedValueOnce(ok({ session: { id: 's1', exertion: 7 }, sets: [{ id: 2 }] }));
    const body = { client_request_id: id, mode: 'manual', exertion: null, sets: [{ reps: 8 }] };
    await saveNewRecord('analyze-gym', { body }, 1000, invoke);
    const res = await saveNewRecord('analyze-gym', { body: { ...body, exertion: 7 } }, 1000, invoke);
    expect(invoke.mock.calls[2][1].body).toEqual({ ...body, exertion: 7, resend: true, session_id: 's1' });
    expect(res.data.session.exertion).toBe(7);
    // Agora o registo tem este corpo: outra repetição igual não reenvia.
    invoke.mockResolvedValueOnce(ok({ session: { id: 's1' }, sets: [{ id: 2 }], replayed: true }));
    await saveNewRecord('analyze-gym', { body: { ...body, exertion: 7 } }, 1000, invoke);
    expect(invoke).toHaveBeenCalledTimes(4);
  });

  it('mandou alimentos e a resposta repetida veio sem nenhum: reenvia', async () => {
    const invoke = vi.fn()
      .mockResolvedValueOnce(ok({ meal: { id: 'm1', meal_items: [] }, replayed: true }))
      .mockResolvedValueOnce(ok({ meal: { id: 'm1', meal_items: [{ id: 'i' }] } }));
    await saveNewRecord('analyze-meal', { body: { client_request_id: novoId(), mode: 'manual', items_written: [{ name: 'Arroz' }] } }, 1000, invoke);
    expect(invoke.mock.calls[1][1].body).toMatchObject({ resend: true, meal_id: 'm1' });
  });

  it('o reenvio falha: diz que ficou com os valores de antes; um 404 manda como registo novo', async () => {
    const id = novoId();
    const invoke = vi.fn()
      .mockResolvedValueOnce(rede)
      .mockResolvedValueOnce(ok({ assessment: { id: 'a1' }, replayed: true }))
      .mockResolvedValueOnce({ data: null, error: 'x', status: 500 });
    const body = { client_request_id: id, mode: 'manual', metrics: { weight_kg: 70 } };
    await saveNewRecord('analyze-body', { body }, 1000, invoke);
    const res = await saveNewRecord('analyze-body', { body: { ...body, metrics: { weight_kg: 71 } } }, 1000, invoke);
    expect(res).toMatchObject({ keptOld: true, error: KEPT_OLD_TEXT });

    invoke.mockResolvedValueOnce(ok({ assessment: { id: 'a1' }, replayed: true }))
      .mockResolvedValueOnce({ data: null, error: 'não existe', status: 404 })
      .mockResolvedValueOnce(ok({ assessment: { id: 'a2' } }));
    const r2 = await saveNewRecord('analyze-body', { body: { ...body, metrics: { weight_kg: 72 } } }, 1000, invoke);
    expect(r2.data.assessment.id).toBe('a2');
    expect(invoke.mock.calls.at(-1)[1].body).not.toHaveProperty('resend');
    expect(invoke.mock.calls.at(-1)[1].body.client_request_id).toBe(id);
  });

  /* Revisão da 20.ª, ponto 4: sem resposta ao reenvio não se sabe se gravou; a quota, a sessão e o tamanho
     não são «Tenta de novo» sem fim. */
  it('o reenvio sem resposta (rede ou timeout): «Não sei se…», com o registo antigo existente', async () => {
    for (const falha of [rede, { data: null, error: 'demorou', isTimeout: true, status: null }]) {
      const id = novoId();
      const invoke = vi.fn().mockResolvedValueOnce(rede).mockResolvedValueOnce(ok({ assessment: { id: 'a1' }, replayed: true })).mockResolvedValueOnce(falha);
      const body = { client_request_id: id, mode: 'manual', metrics: { weight_kg: 70 } };
      await saveNewRecord('analyze-body', { body }, 1000, invoke);
      const res = await saveNewRecord('analyze-body', { body: { ...body, metrics: { weight_kg: 71 } } }, 1000, invoke);
      expect(res).toMatchObject({ keptOld: true, unknownOutcome: true, error: NO_ANSWER_TEXT });
      expect(saveError(res).message).toBe(NO_ANSWER_TEXT);
    }
  });

  /* Revisão do bloco A, 5: um 502/503/504/546 sem texto do servidor vem do caminho; dizer que ficou com os
     valores de antes podia ser falso. */
  it('o reenvio com 502, 503, 504 ou 546 sem texto do servidor: «Não sei se…»', async () => {
    for (const status of [502, 503, 504, 546]) {
      const id = novoId();
      const invoke = vi.fn().mockResolvedValueOnce(rede).mockResolvedValueOnce(ok({ assessment: { id: 'a1' }, replayed: true }))
        .mockResolvedValueOnce({ data: null, error: 'Edge Function returned a non-2xx status code', serverText: null, status });
      const body = { client_request_id: id, mode: 'manual', metrics: { weight_kg: 70 } };
      await saveNewRecord('analyze-body', { body }, 1000, invoke);
      const res = await saveNewRecord('analyze-body', { body: { ...body, metrics: { weight_kg: 71 } } }, 1000, invoke);
      expect(res).toMatchObject({ keptOld: true, unknownOutcome: true, error: NO_ANSWER_TEXT });
    }
  });
  it('o caminho contrário: o mesmo status com texto do servidor, ou um 500, fica com os valores de antes', async () => {
    for (const falha of [{ data: null, error: 'Falhou a gravar.', serverText: 'Falhou a gravar.', status: 503 }, { data: null, error: 'x', status: 500 }]) {
      const id = novoId();
      const invoke = vi.fn().mockResolvedValueOnce(rede).mockResolvedValueOnce(ok({ assessment: { id: 'a1' }, replayed: true })).mockResolvedValueOnce(falha);
      const body = { client_request_id: id, mode: 'manual', metrics: { weight_kg: 70 } };
      await saveNewRecord('analyze-body', { body }, 1000, invoke);
      const res = await saveNewRecord('analyze-body', { body: { ...body, metrics: { weight_kg: 71 } } }, 1000, invoke);
      expect(res).toMatchObject({ keptOld: true, error: KEPT_OLD_TEXT });
      expect(res.unknownOutcome).toBeUndefined();
    }
  });

  it('a quota, a sessão e o tamanho no reenvio: a resposta como veio, sem repetir, e o registo existe', async () => {
    const casos = [
      [{ data: null, error: 'Por hoje já chega.', isQuota: true, quotaScope: 'day', serverText: 'Por hoje já chega.', status: 429 }, (e) => { expect(e.quota).toBe(true); expect(e.noRetry).toBe(true); }],
      [{ data: null, error: 'Imagem grande.', serverText: 'Imagem grande.', status: 413 }, (e) => expect(e.noRetry).toBe(true)],
      [{ data: null, error: 'Sessão expirada.', serverText: 'Sessão expirada.', status: 401 }, (e) => expect(e.message).toBe('Sessão expirada.')],
    ];
    for (const [resposta, confere] of casos) {
      const id = novoId();
      const invoke = vi.fn().mockResolvedValueOnce(rede).mockResolvedValueOnce(ok({ run: { id: 'r1' }, replayed: true })).mockResolvedValueOnce(resposta);
      const body = { client_request_id: id, mode: 'manual', distance_km: 10 };
      await saveNewRecord('analyze-run', { body }, 1000, invoke);
      const res = await saveNewRecord('analyze-run', { body: { ...body, distance_km: 11 } }, 1000, invoke);
      expect(res).toMatchObject({ ...resposta, keptOld: true });
      const e = saveError(res);
      expect(e.keptOld).toBe(true);
      confere(e);
    }
  });

  it('409 { retry: true }: repete o pedido com o id', async () => {
    vi.useFakeTimers();
    const invoke = vi.fn()
      .mockResolvedValueOnce({ data: null, error: 'em curso', status: 409, serverRetry: true })
      .mockResolvedValueOnce(ok({ run: { id: 'r9' } }));
    const p = saveNewRecord('analyze-run', { body: { client_request_id: novoId(), mode: 'manual' } }, 1000, invoke);
    await vi.advanceTimersByTimeAsync(2000);
    expect((await p).data.run.id).toBe('r9');
    vi.useRealTimers();
  });

  // Contrato 6e6c0509: o reenvio também pode responder 409 { retry: true }; caía em KEPT_OLD_TEXT.
  it('409 { retry: true } no reenvio: repete o mesmo reenvio, sem o mostrar como falha', async () => {
    vi.useFakeTimers();
    const id = novoId();
    const r409 = { data: null, error: 'Esta gravação ainda não ficou feita. Tenta outra vez.', status: 409, serverRetry: true };
    const invoke = vi.fn()
      .mockResolvedValueOnce(rede)
      .mockResolvedValueOnce(ok({ run: { id: 'r1' }, replayed: true }))
      .mockResolvedValueOnce(r409)
      .mockResolvedValueOnce(ok({ run: { id: 'r1', distance_km: 11 } }));
    const body = { client_request_id: id, mode: 'manual', distance_km: 10 };
    await saveNewRecord('analyze-run', { body }, 1000, invoke);
    const p = saveNewRecord('analyze-run', { body: { ...body, distance_km: 11 } }, 1000, invoke);
    await vi.advanceTimersByTimeAsync(2000);
    const res = await p;
    expect(res.error).toBeFalsy();
    expect(res.data.run.distance_km).toBe(11);
    expect(invoke.mock.calls[3][1].body).toMatchObject({ resend: true, run_id: 'r1', distance_km: 11 });
    vi.useRealTimers();
  });

  it('409 { retry: true } no reenvio sempre: ao fim das tentativas, NO_ANSWER_TEXT', async () => {
    vi.useFakeTimers();
    const id = novoId();
    const r409 = { data: null, error: 'x', status: 409, serverRetry: true };
    const invoke = vi.fn().mockResolvedValueOnce(rede).mockResolvedValueOnce(ok({ run: { id: 'r1' }, replayed: true })).mockResolvedValue(r409);
    const body = { client_request_id: id, mode: 'manual', distance_km: 10 };
    await saveNewRecord('analyze-run', { body }, 1000, invoke);
    const p = saveNewRecord('analyze-run', { body: { ...body, distance_km: 11 } }, 1000, invoke);
    await vi.advanceTimersByTimeAsync(10000);
    expect(await p).toMatchObject({ error: NO_ANSWER_TEXT, keptOld: true });
    // 1 + 1 + o reenvio e 3 repetições.
    expect(invoke).toHaveBeenCalledTimes(6);
    vi.useRealTimers();
  });

  it('um reenvio antigo não se repete depois de começar um mais novo', async () => {
    vi.useFakeTimers();
    const id = novoId();
    const r409 = { data: null, error: 'x', status: 409, serverRetry: true };
    const body = { client_request_id: id, mode: 'manual', distance_km: 10 };
    const invoke = vi.fn()
      .mockResolvedValueOnce(rede)
      .mockResolvedValueOnce(ok({ run: { id: 'r1' }, replayed: true }))   // o antigo: replayed
      .mockResolvedValueOnce(r409)                                         // o reenvio antigo: 409
      .mockResolvedValueOnce(ok({ run: { id: 'r1' }, replayed: true }))   // o novo: replayed
      .mockResolvedValueOnce(ok({ run: { id: 'r1', distance_km: 12 } })); // o reenvio novo
    await saveNewRecord('analyze-run', { body }, 1000, invoke);
    const antigo = saveNewRecord('analyze-run', { body: { ...body, distance_km: 11 } }, 1000, invoke);
    await vi.advanceTimersByTimeAsync(0);
    const novo = saveNewRecord('analyze-run', { body: { ...body, distance_km: 12 } }, 1000, invoke);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await novo).data.run.distance_km).toBe(12);
    await antigo;
    const reenviados = invoke.mock.calls.filter((c) => c[1].body.resend).map((c) => c[1].body.distance_km);
    expect(reenviados).toEqual([11, 12]);
    vi.useRealTimers();
  });
});

/* Revisão da 20.ª, ponto 3: o id e os resumos só viviam em memória; depois de um reenvio falhado,
   recarregar e guardar criava um segundo registo. Agora vivem no rascunho. */
describe('o pedido no rascunho', () => {
  const KEY = 'ironcoach:u:user-1:corrida-rascunho:nova';
  beforeEach(() => { localStorage.clear(); });

  it('recarregar a meio: o mesmo id, e os resumos de antes fazem o reenvio', async () => {
    localStorage.setItem(KEY, JSON.stringify({ distance: '10' }));
    const m1 = await import('./clientRequestId');
    const h1 = renderHook(() => m1.useClientRequestId(KEY));
    const id = h1.result.current.get();
    const body = { client_request_id: id, mode: 'manual', distance_km: 10 };
    const inv1 = vi.fn().mockResolvedValueOnce(rede);
    await saveNewRecord('analyze-run', { body }, 1000, inv1);
    h1.unmount();
    expect(JSON.parse(localStorage.getItem(`${KEY}:pedido`))).toMatchObject({ id, sums: [expect.any(String)] });

    // Recarregar: os módulos de novo, sem nada em memória.
    vi.resetModules();
    const m2 = await import('./clientRequestId');
    const s2 = await import('./saveResend');
    // Reaberto com valores mudados: pergunta-se (revisão de 58a521d7, 1: sem quem pergunte, não grava).
    const largar = s2.setSameRecordAsker(vi.fn().mockResolvedValue('fix'));
    const h2 = renderHook(() => m2.useClientRequestId(KEY));
    expect(h2.result.current.get()).toBe(id);
    const inv2 = vi.fn().mockResolvedValueOnce(ok({ run: { id: 'r1' }, replayed: true })).mockResolvedValueOnce(ok({ run: { id: 'r1', distance_km: 11 } }));
    const res = await s2.saveNewRecord('analyze-run', { body: { ...body, distance_km: 11 } }, 1000, inv2);
    expect(inv2.mock.calls[1][1].body).toEqual({ ...body, distance_km: 11, resend: true, run_id: 'r1' });
    expect(res.data.run.distance_km).toBe(11);
    expect(JSON.parse(localStorage.getItem(`${KEY}:pedido`)).recordId).toBe('r1');
    largar();
  });

  it('o caminho contrário: renew() e o rascunho apagado levam o pedido; sem rascunho, um id novo', async () => {
    const { useClientRequestId } = await import('./clientRequestId');
    const { clearPersistedFormDraft } = await import('./formDraftPersistence');
    localStorage.setItem(KEY, '{}');
    const h = renderHook(() => useClientRequestId(KEY));
    const id = h.result.current.get();
    h.result.current.renew();
    expect(localStorage.getItem(`${KEY}:pedido`)).toBeNull();
    expect(h.result.current.get()).not.toBe(id);
    clearPersistedFormDraft(KEY);
    expect(localStorage.getItem(`${KEY}:pedido`)).toBeNull();
    // Um pedido que ficou sem o rascunho dele não passa o id antigo a um registo novo.
    localStorage.setItem(`${KEY}:pedido`, JSON.stringify({ id: 'velho', sums: ['x'], recordId: 'r0' }));
    const h2 = renderHook(() => useClientRequestId(KEY));
    const novo = h2.result.current.get();
    expect(novo).not.toBe('velho');
    expect(JSON.parse(localStorage.getItem(`${KEY}:pedido`))).toEqual({ id: novo, sums: [], recordId: null });
  });

  it('rascunho antigo, sem pedido: como hoje (um id novo, guardado)', async () => {
    const { useClientRequestId } = await import('./clientRequestId');
    localStorage.setItem(KEY, JSON.stringify({ distance: '10' }));
    const h = renderHook(() => useClientRequestId(KEY));
    const id = h.result.current.get();
    expect(id).toMatch(/[0-9a-f-]{36}/);
    expect(JSON.parse(localStorage.getItem(`${KEY}:pedido`)).id).toBe(id);
  });
});

/* Revisão do bloco A, 1 (bloqueava): um rascunho reaberto com uma tentativa já gravada fazia um registo
   NOVO substituir o antigo (a pesagem de 20/12 passou a 24/12). Pergunta-se: «Corrigir esse» reenvia por
   cima; «Guardar à parte» grava com um id novo, sem resend; fechar não grava nada. */
describe('«É o mesmo registo?»', () => {
  const KEY = 'ironcoach:u:user-1:avaliacao-rascunho:nova';
  beforeEach(() => { localStorage.clear(); });

  // A 1.ª tentativa gravou e a resposta perdeu-se; o registo reabre (sem recarregar: novo get()).
  async function reaberto() {
    vi.resetModules();
    const m = await import('./clientRequestId');
    const s = await import('./saveResend');
    localStorage.setItem(KEY, JSON.stringify({ weight: '80' }));
    const h1 = renderHook(() => m.useClientRequestId(KEY));
    const id = h1.result.current.get();
    const body = { client_request_id: id, mode: 'manual', date: '2026-12-20', weight_kg: 80 };
    await s.saveNewRecord('analyze-body', { body }, 1000, vi.fn().mockResolvedValueOnce(rede));
    h1.unmount();
    const h2 = renderHook(() => m.useClientRequestId(KEY));
    expect(h2.result.current.get()).toBe(id);
    return { m, s, h2, id, body };
  }
  const replayed = ok({ assessment: { id: 'a1', date: '2026-12-20' }, replayed: true });

  it('corpo diferente: pergunta, com o tipo e o dia guardados; «Corrigir esse» reenvia por cima', async () => {
    const { s, id, body } = await reaberto();
    const asker = vi.fn().mockResolvedValue('fix');
    s.setSameRecordAsker(asker);
    const inv = vi.fn().mockResolvedValueOnce(replayed).mockResolvedValueOnce(ok({ assessment: { id: 'a1', date: '2026-12-24' } }));
    const novo = { ...body, date: '2026-12-24', weight_kg: 79 };
    await s.saveNewRecord('analyze-body', { body: novo }, 1000, inv);
    expect(asker).toHaveBeenCalledWith({ tipo: 'avaliação', data: '20 de dezembro' });
    expect(inv.mock.calls[1][1].body).toEqual({ ...novo, resend: true, assessment_id: 'a1' });
    expect(id).toBe(novo.client_request_id);
    // Respondida uma vez, não volta a perguntar neste formulário.
    const inv2 = vi.fn().mockResolvedValueOnce(replayed).mockResolvedValueOnce(ok({ assessment: { id: 'a1' } }));
    await s.saveNewRecord('analyze-body', { body: { ...novo, weight_kg: 78 } }, 1000, inv2);
    expect(asker).toHaveBeenCalledTimes(1);
  });

  it('«Guardar à parte»: um id novo, sem resend, e o formulário passa a usá-lo', async () => {
    const { s, h2, id, body } = await reaberto();
    s.setSameRecordAsker(vi.fn().mockResolvedValue('apart'));
    const inv = vi.fn().mockResolvedValueOnce(replayed).mockResolvedValueOnce(ok({ assessment: { id: 'a2', date: '2026-12-24' } }));
    const novo = { ...body, date: '2026-12-24', weight_kg: 79 };
    const res = await s.saveNewRecord('analyze-body', { body: novo }, 1000, inv);
    const segundo = inv.mock.calls[1][1].body;
    expect(segundo.client_request_id).not.toBe(id);
    expect(segundo.resend).toBeUndefined();
    expect(segundo.assessment_id).toBeUndefined();
    expect(res.data.assessment.id).toBe('a2');
    expect(h2.result.current.get()).toBe(segundo.client_request_id);
    expect(JSON.parse(localStorage.getItem(`${KEY}:pedido`)).id).toBe(segundo.client_request_id);
  });

  it('fechar a pergunta: nada mais se envia, e o rascunho e o pedido ficam', async () => {
    const { s, id, body } = await reaberto();
    s.setSameRecordAsker(vi.fn().mockResolvedValue(null));
    const inv = vi.fn().mockResolvedValueOnce(replayed);
    await expect(s.saveNewRecord('analyze-body', { body: { ...body, weight_kg: 79 } }, 1000, inv)).rejects.toMatchObject({ silent: true });
    expect(inv).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(KEY)).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(`${KEY}:pedido`)).id).toBe(id);
  });

  it('o caminho contrário: corpo igual, ou o mesmo formulário sem reabrir, não pergunta', async () => {
    const { s, body } = await reaberto();
    const asker = vi.fn().mockResolvedValue('fix');
    s.setSameRecordAsker(asker);
    const res = await s.saveNewRecord('analyze-body', { body: { ...body } }, 1000, vi.fn().mockResolvedValueOnce(replayed));
    expect(res.data.assessment.id).toBe('a1');
    // Sem reabrir: a tentativa e o «Tentar de novo» no mesmo formulário reenviam como hoje.
    localStorage.clear();
    const m = await import('./clientRequestId');
    localStorage.setItem(KEY, '{}');
    const h = renderHook(() => m.useClientRequestId(KEY));
    const b = { client_request_id: h.result.current.get(), mode: 'manual', weight_kg: 80 };
    await s.saveNewRecord('analyze-body', { body: b }, 1000, vi.fn().mockResolvedValueOnce(rede));
    const inv = vi.fn().mockResolvedValueOnce(replayed).mockResolvedValueOnce(ok({ assessment: { id: 'a1' } }));
    await s.saveNewRecord('analyze-body', { body: { ...b, weight_kg: 79 } }, 1000, inv);
    expect(inv.mock.calls[1][1].body.resend).toBe(true);
    expect(asker).not.toHaveBeenCalled();
  });
});

/* Revisão de 58a521d7: os casos em que o registo anterior ainda era substituído sem pergunta. */
describe('«É o mesmo registo?» — sem pergunta, nunca substitui', () => {
  const KEY = 'ironcoach:u:user-1:ginasio-rascunho:nova';
  beforeEach(() => { localStorage.clear(); });
  async function reaberto(extra = {}) {
    vi.resetModules();
    const m = await import('./clientRequestId');
    const s = await import('./saveResend');
    localStorage.setItem(KEY, JSON.stringify({ name: 'x' }));
    const h1 = renderHook(() => m.useClientRequestId(KEY));
    const id = h1.result.current.get();
    const body = { client_request_id: id, mode: 'manual', date: '2026-12-20', name: 'Pernas', ...extra };
    await s.saveNewRecord('analyze-gym', { body }, 1000, vi.fn().mockResolvedValueOnce(rede));
    h1.unmount();
    const h2 = renderHook(() => m.useClientRequestId(KEY));
    expect(h2.result.current.get()).toBe(id);
    return { m, s, h2, id, body };
  }
  const replayed = (sets = [{ id: 1 }]) => ok({ session: { id: 's1', date: '2026-12-20' }, sets, replayed: true });

  // 1. O registo saiu a meio do guardar (a pergunta desmontou): ninguém pergunta, e o reenvio substituía.
  it('1. reaberto, corpo diferente e ninguém a quem perguntar: não grava nada', async () => {
    const { s, body } = await reaberto();
    const inv = vi.fn().mockResolvedValueOnce(replayed()).mockResolvedValue(ok({ session: { id: 's1' } }));
    await expect(s.saveNewRecord('analyze-gym', { body: { ...body, name: 'Costas' } }, 1000, inv)).rejects.toMatchObject({ silent: true });
    expect(inv).toHaveBeenCalledTimes(1);
  });

  // 2. «Corrigir esse» valia para sempre nesse id: reaberto o rascunho sem recarregar, substituía sem perguntar.
  it('2. «Corrigir esse» vale só para o formulário aberto: reaberto, pergunta outra vez', async () => {
    const { m, s, h2, body } = await reaberto();
    const asker = vi.fn().mockResolvedValue('fix');
    s.setSameRecordAsker(asker);
    await s.saveNewRecord('analyze-gym', { body: { ...body, name: 'Costas' } }, 1000,
      vi.fn().mockResolvedValueOnce(replayed()).mockResolvedValueOnce({ data: null, error: 'Por hoje já chega.', serverText: 'Por hoje já chega.', isQuota: true, status: 429 }));
    expect(asker).toHaveBeenCalledTimes(1);
    // O mesmo formulário: não volta a perguntar.
    await s.saveNewRecord('analyze-gym', { body: { ...body, name: 'Ombros' } }, 1000,
      vi.fn().mockResolvedValueOnce(replayed()).mockResolvedValueOnce(ok({ session: { id: 's1' }, sets: [{ id: 1 }] })));
    expect(asker).toHaveBeenCalledTimes(1);
    // Sai com o rascunho e reabre, sem recarregar: pergunta.
    h2.unmount();
    const h3 = renderHook(() => m.useClientRequestId(KEY));
    asker.mockResolvedValue(null);
    await expect(s.saveNewRecord('analyze-gym', { body: { ...body, client_request_id: h3.result.current.get(), name: 'Bíceps' } }, 1000,
      vi.fn().mockResolvedValueOnce(replayed()))).rejects.toMatchObject({ silent: true });
    expect(asker).toHaveBeenCalledTimes(2);
    s.setSameRecordAsker(null);
  });

  // 3. Corpo igual e o servidor devolve o treino sem séries: é o mesmo registo; reenvia sem perguntar.
  it('3. corpo igual, resposta sem séries: reenvia sem perguntar', async () => {
    const { s, body } = await reaberto({ sets: [{ exercise_name: 'Prensa', reps: 10 }] });
    const asker = vi.fn().mockResolvedValue('apart');
    const largar = s.setSameRecordAsker(asker);
    const inv = vi.fn().mockResolvedValueOnce(replayed([])).mockResolvedValueOnce(ok({ session: { id: 's1' }, sets: [{ id: 1 }] }));
    await s.saveNewRecord('analyze-gym', { body: { ...body } }, 1000, inv);
    expect(asker).not.toHaveBeenCalled();
    expect(inv.mock.calls[1][1].body).toMatchObject({ resend: true, session_id: 's1', client_request_id: body.client_request_id });
    largar();
  });

  // 5. «Guardar à parte» diz que é outro registo (quem liga o plano não o tira ao primeiro).
  it('5. «Guardar à parte» devolve apart, com o registo de onde se partiu; «Corrigir esse» não', async () => {
    const { s, body } = await reaberto();
    const largar = s.setSameRecordAsker(vi.fn().mockResolvedValue('apart'));
    const res = await s.saveNewRecord('analyze-gym', { body: { ...body, name: 'Costas' } }, 1000,
      vi.fn().mockResolvedValueOnce(replayed()).mockResolvedValueOnce(ok({ session: { id: 's2' }, sets: [{ id: 2 }] })));
    expect(res).toMatchObject({ apart: true, apartFrom: 's1' });
    largar();
    // Gravado, o registo faz renew() e o :pedido sai (com a marca do à parte).
    localStorage.clear();
    const r2 = await reaberto();
    const l2 = r2.s.setSameRecordAsker(vi.fn().mockResolvedValue('fix'));
    const res2 = await r2.s.saveNewRecord('analyze-gym', { body: { ...r2.body, name: 'Costas' } }, 1000,
      vi.fn().mockResolvedValueOnce(replayed()).mockResolvedValueOnce(ok({ session: { id: 's1' }, sets: [{ id: 1 }] })));
    expect(res2.apart).toBeUndefined();
    l2();
  });

  /* Revisão do bloco A: um «Guardar à parte» que falhava por rede e se repetia («Tentar de novo», com o id novo)
     perdia a marca apart. Fica no :pedido. */
  it('«Guardar à parte» que falha por rede: a repetição continua à parte', async () => {
    const { s, h2, body } = await reaberto();
    const largar = s.setSameRecordAsker(vi.fn().mockResolvedValue('apart'));
    const falhou = await s.saveNewRecord('analyze-gym', { body: { ...body, name: 'Costas' } }, 1000,
      vi.fn().mockResolvedValueOnce(replayed()).mockResolvedValueOnce({ data: null, error: 'rede', isNetwork: true, status: null }));
    expect(falhou.error).toBeTruthy();
    const novoId = h2.result.current.get();
    expect(novoId).not.toBe(body.client_request_id);
    const res = await s.saveNewRecord('analyze-gym', { body: { ...body, client_request_id: novoId, name: 'Costas' } }, 1000,
      vi.fn().mockResolvedValueOnce(ok({ session: { id: 's2' }, sets: [{ id: 2 }] })));
    expect(res).toMatchObject({ apart: true, apartFrom: 's1' });
    largar();
  });

  it('o caminho contrário: um registo novo sem «Guardar à parte» não sai como apart', async () => {
    const { s, body } = await reaberto();
    const res = await s.saveNewRecord('analyze-gym', { body: { ...body } }, 1000,
      vi.fn().mockResolvedValueOnce(ok({ session: { id: 's3' }, sets: [{ id: 3 }] })));
    expect(res.apart).toBeUndefined();
  });

  // Trocar de conta com um rascunho reaberto: o rascunho é da conta; a outra começa com um id novo, sem pergunta.
  it('trocar de conta com um rascunho reaberto: a outra conta não o herda', async () => {
    const { m, id } = await reaberto();
    const outra = 'ironcoach:u:user-2:ginasio-rascunho:nova';
    const h = renderHook(() => m.useClientRequestId(outra));
    const id2 = h.result.current.get();
    expect(id2).not.toBe(id);
    expect(m.isReopenedRequest(id2)).toBe(false);
    expect(JSON.parse(localStorage.getItem(`${outra}:pedido`))).toEqual({ id: id2, sums: [], recordId: null });
  });
});

/* Revisão do bloco A, 6: a conta muda entre dois pedidos do mesmo guardar; o seguinte ia com a sessão da outra. */
describe('saveNewRecord — a conta muda a meio', () => {
  const conta = (id) => useAppStore.setState({ session: { user: { id } }, profile: { id } });
  it('o reenvio não sai se a conta mudou depois da primeira resposta; pára sem frase', async () => {
    conta('u-a');
    const id = novoId();
    const body = { client_request_id: id, mode: 'manual', metrics: { weight_kg: 70 } };
    const invoke = vi.fn().mockResolvedValueOnce(rede);
    await saveNewRecord('analyze-body', { body }, 1000, invoke);
    invoke.mockImplementationOnce(async () => { conta('u-b'); return ok({ assessment: { id: 'a1' }, replayed: true }); })
      .mockResolvedValue(ok({ assessment: { id: 'a1' } }));
    const err = await saveNewRecord('analyze-body', { body: { ...body, metrics: { weight_kg: 71 } } }, 1000, invoke).catch((e) => e);
    expect(err?.silent).toBe(true);
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it('o 409 que repete também pára', async () => {
    vi.useFakeTimers();
    try {
      conta('u-a');
      const invoke = vi.fn().mockImplementationOnce(async () => { conta('u-b'); return { data: null, error: 'x', status: 409, serverRetry: true }; })
        .mockResolvedValue(ok({ assessment: { id: 'a1' } }));
      const p = saveNewRecord('analyze-body', { body: { client_request_id: novoId(), mode: 'manual' } }, 1000, invoke).catch((e) => e);
      await vi.advanceTimersByTimeAsync(2000);
      expect((await p)?.silent).toBe(true);
      expect(invoke).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it('o caminho contrário: com a mesma conta, o reenvio sai', async () => {
    conta('u-a');
    const id = novoId();
    const body = { client_request_id: id, mode: 'manual', metrics: { weight_kg: 70 } };
    const invoke = vi.fn().mockResolvedValueOnce(rede);
    await saveNewRecord('analyze-body', { body }, 1000, invoke);
    invoke.mockResolvedValueOnce(ok({ assessment: { id: 'a1' }, replayed: true })).mockResolvedValue(ok({ assessment: { id: 'a1' } }));
    const res = await saveNewRecord('analyze-body', { body: { ...body, metrics: { weight_kg: 71 } } }, 1000, invoke);
    expect(res.data.assessment.id).toBe('a1');
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(invoke.mock.calls[2][1].body.resend).toBe(true);
  });
});
