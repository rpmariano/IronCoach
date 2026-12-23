import { describe, it, expect, vi } from 'vitest';
import { saveNewRecord, KEPT_OLD_TEXT } from './saveResend';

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
});
