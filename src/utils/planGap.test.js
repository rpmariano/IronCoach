import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { invoke, logAppEvent } = vi.hoisted(() => ({ invoke: vi.fn(), logAppEvent: vi.fn() }));
vi.mock('../lib/supabase', () => ({
  supabase: {},
  invokeEdgeFunctionWithTimeout: (...args) => invoke(...args),
  logAppEvent: (...args) => logAppEvent(...args),
}));

import { useAppStore } from '../store';
import { planGapCandidate, planGapInputFromStore, offerPlanGapOnOpen, isPlanGapInFlight, offerPlanGapAfterLoad, logPlanGapFailure, resetPlanGapFailureLog } from './planGap';
import { wasProactiveSent } from './coachProactive';

/* O caso do Rui (2026-12-07): o plano aceite de 30/11 vai até à Meia de Cascais (7/2), mas os
   treinos acabaram a 4/12 (os descansos «pendente» seguem até 6/12). Hoje, segunda 7/12, há uma
   falha de plano e a Carol oferece a semana seguinte, uma vez. Relógio congelado. */

const HOJE = '2026-12-07';
const MEIA = { id: 'race-cascais', name: 'Meia de Cascais', date: '2027-02-07', status: 'agendada' };
const PLANO = { id: 'p1', status: 'aceite', race_id: MEIA.id, period_start: '2026-11-30', period_end: MEIA.date, created_at: '2026-11-29T20:00:00Z' };
const ITENS = [
  { id: 'i1', plan_id: 'p1', planned_date: '2026-11-30', kind: 'corrida', training_type: 'continuo', status: 'concluido' },
  { id: 'i2', plan_id: 'p1', planned_date: '2026-12-02', kind: 'ginasio', status: 'concluido' },
  { id: 'i3', plan_id: 'p1', planned_date: '2026-12-04', kind: 'corrida', training_type: 'intervalado', status: 'concluido' },
  { id: 'd1', plan_id: 'p1', planned_date: '2026-12-05', kind: 'descanso', status: 'pendente' },
  { id: 'd2', plan_id: 'p1', planned_date: '2026-12-06', kind: 'descanso', status: 'pendente' },
  { id: 'r', plan_id: 'p1', planned_date: MEIA.date, kind: 'corrida', training_type: 'prova', status: 'pendente' },
];
const RUI = { coachPlans: [PLANO], coachPlanItems: ITENS, raceEvents: [MEIA] };
// O fim do plano (o último descanso, 6/12), como no servidor (planGap.test.ts, o mesmo caso).
const KEY = `plan_resume:gap:${MEIA.id}:2026-12-06`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 7, 10, 0));
  window.localStorage.clear();
  invoke.mockReset();
  logAppEvent.mockReset();
  resetPlanGapFailureLog();
  useAppStore.setState({ ...RUI, profile: { id: 'rui' }, coachMessages: [], coachSuggestions: [], coachLoading: false, activeTab: 'home' });
});
afterEach(() => vi.useRealTimers());

describe('a falha de plano, a partir do store', () => {
  it('um dia só de refeições não conta para o fim do plano, como no servidor', () => {
    const refeicoes = { id: 'm', plan_id: 'p1', planned_date: '2026-12-09', kind: 'descanso', categories: ['so-refeicoes'], status: 'pendente' };
    expect(planGapCandidate({ ...RUI, coachPlanItems: [...ITENS, refeicoes] }, HOJE)?.key).toBe(KEY);
  });

  it('no caso do Rui, a 7/12, há falha com a chave do fim do plano', () => {
    const c = planGapCandidate(RUI, HOJE);
    expect(c).toMatchObject({ trigger: 'plan_resume', key: KEY });
    expect(c.gap).toMatchObject({ raceId: MEIA.id, from: '2026-12-08', to: '2026-12-14' });
  });

  it('uma proposta de treino pendente, ou uma recusada há menos de 3 dias, cala a oferta', () => {
    const proposta = { id: 'p2', status: 'proposto', created_at: '2026-12-07T08:00:00Z' };
    const itemProposto = { id: 'x', plan_id: 'p2', planned_date: '2026-12-09', kind: 'corrida', status: 'pendente' };
    expect(planGapCandidate({ ...RUI, coachPlans: [PLANO, proposta], coachPlanItems: [...ITENS, itemProposto] }, HOJE)).toBeNull();
    const recusada = { id: 'p3', status: 'recusado', created_at: '2026-12-06T20:00:00Z' };
    expect(planGapInputFromStore({ ...RUI, coachPlans: [PLANO, recusada] }, HOJE).recentlyRefusedTrainingPlans).toBe(1);
    expect(planGapCandidate({ ...RUI, coachPlans: [PLANO, recusada] }, HOJE)).toBeNull();
    const antiga = { ...recusada, created_at: '2026-12-01T20:00:00Z' };
    expect(planGapCandidate({ ...RUI, coachPlans: [PLANO, antiga] }, HOJE)).not.toBeNull();
  });

  it('na semana da prova oferece até 3 dias antes, de amanhã à véspera; a 2 dias, na véspera, no dia e depois não', () => {
    const com = (date, extra = []) => planGapCandidate({
      ...RUI, coachPlanItems: ITENS.filter((i) => i.id !== 'r'), raceEvents: [{ ...MEIA, date }, ...extra],
    }, HOJE);
    for (const [date, to] of [['2026-12-15', '2026-12-14'], ['2026-12-14', '2026-12-13'], ['2026-12-12', '2026-12-11'], ['2026-12-10', '2026-12-09']]) {
      expect(com(date)).toMatchObject({ key: KEY, gap: { from: '2026-12-08', to } });
    }
    for (const date of ['2026-12-09', '2026-12-08', '2026-12-07', '2026-12-06']) expect(com(date)).toBeNull();
    // Outra prova amanhã: a conversa é a véspera dela.
    expect(com('2027-02-07', [{ id: 'r2', name: 'Troféu', date: '2026-12-08', status: 'agendada', race_priority: 'c' }])).toBeNull();
  });

  it('com treinos para lá de depois de amanhã não há falha', () => {
    const mais = [...ITENS, { id: 'i4', plan_id: 'p1', planned_date: '2026-12-10', kind: 'corrida', status: 'pendente' }];
    expect(planGapCandidate({ ...RUI, coachPlanItems: mais }, HOJE)).toBeNull();
  });
});

describe('offerPlanGapOnOpen', () => {
  it('pede a oferta uma vez: a mensagem e os chips entram no chat, e a chave fica guardada', async () => {
    invoke.mockResolvedValue({ data: { model_message: { id: 'm1', content: 'Os treinos acabaram. Mando a próxima semana?' }, suggestions: ['Manda a próxima semana', 'Agora não'] }, error: null });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBe('sent');
    expect(invoke).toHaveBeenCalledTimes(1);
    const body = JSON.parse(invoke.mock.calls[0][1].body);
    expect(body).toMatchObject({ proactive_trigger: 'plan_resume', proactive_key: KEY, message: '' });
    expect(body.proactive_force).toBeUndefined();
    const s = useAppStore.getState();
    expect(s.coachMessages.map((m) => m.content)).toEqual(['Os treinos acabaram. Mando a próxima semana?']);
    expect(s.coachSuggestions).toEqual(['Manda a próxima semana', 'Agora não']);
    expect(wasProactiveSent('rui', { trigger: 'plan_resume', key: KEY })).toBe(true);
    // Reabrir a app (ou chamar outra vez) não repete.
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('dois pedidos ao mesmo tempo saem uma vez só; enquanto corre, a chave está «a caminho»', async () => {
    let resolve;
    invoke.mockReturnValue(new Promise((r) => { resolve = r; }));
    const a = offerPlanGapOnOpen({ today: HOJE });
    const b = offerPlanGapOnOpen({ today: HOJE });
    expect(isPlanGapInFlight(KEY)).toBe(true);
    resolve({ data: { model_message: { id: 'm1', content: 'Olá' }, suggestions: [] }, error: null });
    await Promise.all([a, b]);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(isPlanGapInFlight(KEY)).toBe(false);
  });

  it('com o chat aberto, ou a meio de um turno, não pede (fica para o efeito do Coach)', async () => {
    useAppStore.setState({ activeTab: 'coach' });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBeNull();
    useAppStore.setState({ activeTab: 'home', coachLoading: true });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('uma resposta repetida (replayed) que já está no chat não entra outra vez', async () => {
    useAppStore.setState({ coachMessages: [{ id: 'm1', role: 'assistant', content: 'Mando a próxima semana?' }] });
    invoke.mockResolvedValue({ data: { replayed: true, model_message: { id: 'm1', content: 'Mando a próxima semana?' }, suggestions: ['Manda a próxima semana', 'Agora não'] }, error: null });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBe('sent');
    expect(useAppStore.getState().coachMessages).toHaveLength(1);
  });

  it('already_sent marca a chave', async () => {
    invoke.mockResolvedValue({ data: { skipped: true, reason: 'already_sent' }, error: null });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBe('skipped');
    expect(wasProactiveSent('rui', { trigger: 'plan_resume', key: KEY })).toBe(true);
  });

  it('um erro a ler os dados ou a chamar não rebenta: devolve null ou retry, e fica uma linha em app_logs', async () => {
    invoke.mockRejectedValue(new Error('boom'));
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBe('retry');
    expect(logAppEvent).toHaveBeenCalledWith('error', 'plan_gap_offer_failed', 'boom', { errorName: 'Error' });
    useAppStore.setState({ coachPlans: [{ get status() { throw new Error('mau'); } }] });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBeNull();
  });

  it('plan_resume_gone (já não vale agora) não escreve nada nem marca a chave: pode voltar a ser oferecida', async () => {
    invoke.mockResolvedValue({ data: { skipped: true, reason: 'plan_resume_gone', model_message: null, suggestions: [] }, error: null });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBe('skipped');
    expect(useAppStore.getState().coachMessages).toEqual([]);
    expect(wasProactiveSent('rui', { trigger: 'plan_resume', key: KEY })).toBe(false);
  });

  it('quiet_hours ou a rede em falha: tenta outra vez na próxima abertura', async () => {
    invoke.mockResolvedValueOnce({ data: { skipped: true, reason: 'quiet_hours' }, error: null });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBe('retry');
    invoke.mockResolvedValueOnce({ data: null, error: 'Sem rede' });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBe('retry');
    expect(wasProactiveSent('rui', { trigger: 'plan_resume', key: KEY })).toBe(false);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('sem falha de plano não pede nada', async () => {
    useAppStore.setState({ raceEvents: [] });
    expect(await offerPlanGapOnOpen({ today: HOJE })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('offerPlanGapAfterLoad (o arranque e o login novo)', () => {
  it('espera pelos dados todos e só então pede a oferta, uma vez', async () => {
    invoke.mockResolvedValue({ data: { model_message: { id: 'm1', content: 'Mando a próxima semana?' }, suggestions: [] }, error: null });
    useAppStore.setState({ dataPending: true });
    const p = offerPlanGapAfterLoad(Promise.resolve());
    await Promise.resolve(); await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();
    useAppStore.setState({ dataPending: false });
    expect(await p).toBe('sent');
    expect(await offerPlanGapAfterLoad(Promise.resolve())).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('com uma notificação tocada (skip), não pede', async () => {
    useAppStore.setState({ dataPending: false });
    expect(await offerPlanGapAfterLoad(Promise.resolve(), { skip: () => true })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('um carregamento que falha não rejeita: fica em app_logs, uma vez por sessão', async () => {
    useAppStore.setState({ dataPending: false });
    await expect(offerPlanGapAfterLoad(Promise.reject(new Error('dados')))).resolves.toBeNull();
    await expect(offerPlanGapAfterLoad(Promise.reject(new Error('outra vez')))).resolves.toBeNull();
    logPlanGapFailure(new Error('e mais uma'));
    expect(logAppEvent).toHaveBeenCalledTimes(1);
    expect(logAppEvent).toHaveBeenCalledWith('error', 'plan_gap_offer_failed', 'dados', { errorName: 'Error' });
  });

  it('o registo nunca lança, mesmo com o logAppEvent a falhar', () => {
    logAppEvent.mockImplementation(() => { throw new Error('sem rede'); });
    expect(() => logPlanGapFailure('x'.repeat(500))).not.toThrow();
  });
});
