import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/* Revisão de 2026-09-26: uma dor posta por engano no check-in abre a
   intervenção ("Preciso de falar contigo"); corrigida no mesmo dia, a
   intervenção fecha-se — senão o chat abria sobre uma dor que o atleta
   retirou. Só a desse dia e ainda por falar ('needed'); o update só pega se
   o motivo ainda for o mesmo, como no fecho das metas. */

const db = { updates: [], rowsMatched: 1, servidor: null, leituras: 0, falhaLeitura: false };
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table) => ({
      upsert: (row) => ({ select: () => ({ single: () => Promise.resolve({ data: row, error: null }) }) }),
      // O perfil no servidor (revisão de ed155713): o que se lê com o perfil por ler no store.
      select: () => {
        const chain = { eq: () => chain, maybeSingle: () => { db.leituras += 1; if (db.falhaLeitura) return Promise.resolve({ data: null, error: { message: 'sem rede' } }); return Promise.resolve({ data: db.servidor ? { ...db.servidor } : null, error: null }); } };
        return chain;
      },
      update: (row) => {
        const filters = {};
        const chain = {
          eq: (col, val) => { filters[col] = val; return chain; },
          select: () => chain,
          then: (resolve) => {
            db.updates.push({ table, row, filters });
            if (table === 'profiles' && db.servidor && (!filters.coach_intervention_reason || filters.coach_intervention_reason === db.servidor.coach_intervention_reason)) {
              const { coach_intervention_outcome, coach_intervention_origin, ...campos } = row;
              Object.assign(db.servidor, campos);
            }
            resolve({ data: Array.from({ length: db.rowsMatched }, () => ({ id: 'u1' })), error: null });
          },
        };
        return chain;
      },
    }),
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const { useAppStore, readPendingIntervention } = await import('./index');

const D = '2026-09-26';
const MOTIVO = `Check-in de ${D}: Dor 6/10 (joelho).`;
const dia = (o = {}) => ({ date: D, sleep: 3, energy: 3, stress: 2, pain: 0, pain_location: null, ...o });
const fechos = () => db.updates.filter((u) => u.table === 'profiles' && u.row.coach_intervention_status === 'resolved');

describe('saveDailyCheckin — o check-in corrigido fecha a intervenção que abriu', () => {
  beforeEach(() => {
    db.updates.length = 0;
    db.rowsMatched = 1;
  });

  const cenario = ({ status = 'needed', motivo = MOTIVO, antes = dia({ pain: 6, pain_location: 'joelho' }) } = {}) => {
    useAppStore.setState({
      session: { user: { id: 'u1' } },
      profile: { id: 'u1', gender: 'M', coach_intervention_status: status, coach_intervention_reason: motivo },
      dailyCheckins: [antes],
      loadDailySummary: vi.fn(() => Promise.resolve(null)),
    });
  };

  it('a dor corrigida para 0 no mesmo dia fecha a intervenção como falso positivo', async () => {
    cenario();
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 0 });
    expect(fechos()).toHaveLength(1);
    expect(fechos()[0].row.coach_intervention_outcome).toBe('falso_positivo');
    // Só se o motivo no servidor ainda for o que se leu.
    expect(fechos()[0].filters.coach_intervention_reason).toBe(MOTIVO);
    expect(useAppStore.getState().profile).toMatchObject({ coach_intervention_status: 'resolved', coach_intervention_reason: null });
  });

  it('com a conversa já em curso, fica como está', async () => {
    cenario({ status: 'in_progress' });
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 0 });
    expect(fechos()).toHaveLength(0);
  });

  it('a intervenção de outro dia não se fecha com o check-in de hoje', async () => {
    cenario({ motivo: 'Check-in de 2026-09-24: Dor 6/10 (joelho).' });
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 0 });
    expect(fechos()).toHaveLength(0);
  });

  it('uma dor que continua acima do alarme não é correção', async () => {
    cenario();
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 5, pain_location: 'joelho' });
    expect(fechos()).toHaveLength(0);
    expect(useAppStore.getState().profile.coach_intervention_status).toBe('needed');
  });

  it('se o motivo mudou no servidor entretanto, o store não mexe', async () => {
    cenario();
    db.rowsMatched = 0;
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 0 });
    expect(useAppStore.getState().profile.coach_intervention_status).toBe('needed');
  });
});

describe('saveDailyCheckin — diz se abriu a conversa', () => {
  beforeEach(() => {
    db.updates.length = 0;
    db.rowsMatched = 1;
  });

  const estado = (profile) => useAppStore.setState({
    session: { user: { id: 'u1' } },
    profile: { id: 'u1', gender: 'M', ...profile },
    dailyCheckins: [],
    loadDailySummary: vi.fn(() => Promise.resolve(null)),
  });

  it('uma dor nova, sem nada pendente, abre a conversa', async () => {
    estado({ coach_intervention_status: null, coach_intervention_reason: null });
    const r = await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    expect(r).toMatchObject({ ok: true, opened: true });
    expect(r.alarms.length).toBeGreaterThan(0);
  });

  it('com outra conversa em curso, o alarme não abre nada', async () => {
    estado({ coach_intervention_status: 'in_progress', coach_intervention_reason: '[carga] Carga acima do plano.' });
    const r = await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    expect(r.alarms.length).toBeGreaterThan(0);
    expect(r.opened).toBe(false);
    expect(useAppStore.getState().profile.coach_intervention_status).toBe('in_progress');
  });
});

/* Revisão de ed155713: com o perfil por ler (profile null), a decisão era tomada como se não houvesse intervenção. */
describe('saveDailyCheckin — com o perfil por ler, decide pelo servidor', () => {
  beforeEach(() => {
    db.updates.length = 0;
    db.rowsMatched = 1;
    db.leituras = 0;
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: null, dailyCheckins: [], loadDailySummary: vi.fn(() => Promise.resolve(null)) });
  });

  it('dor 6 por engano, corrigida para 0 antes de o perfil chegar: a intervenção fecha no servidor', async () => {
    db.servidor = { id: 'u1', coach_intervention_status: null, coach_intervention_reason: null };
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    expect(db.servidor.coach_intervention_status).toBe('needed');
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 0 });
    expect(db.servidor.coach_intervention_status).toBe('resolved');
    expect(useAppStore.getState().profile).toBeNull();
  });

  it('dor 6 com uma conversa em curso no servidor: não a substitui', async () => {
    db.servidor = { id: 'u1', coach_intervention_status: 'in_progress', coach_intervention_reason: 'Outra conversa.' };
    const r = await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    expect(db.servidor).toMatchObject({ coach_intervention_status: 'in_progress', coach_intervention_reason: 'Outra conversa.' });
    expect(r.opened).toBe(false);
  });

  it('o contrário: sem nada no servidor, a dor 6 abre a intervenção; com o perfil lido, não volta a ler', async () => {
    db.servidor = { id: 'u1', coach_intervention_status: 'resolved', coach_intervention_reason: null };
    const r = await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    expect(r.opened).toBe(true);
    expect(db.servidor.coach_intervention_status).toBe('needed');
    useAppStore.setState({ profile: { id: 'u1', gender: 'M', coach_intervention_status: null }, dailyCheckins: [] });
    db.leituras = 0;
    await useAppStore.getState().saveDailyCheckin({ date: '2026-09-27', sleep: 3, energy: 3, stress: 2, pain: 0 });
    expect(db.leituras).toBe(0);
  });
});

/* Revisão de 9df9c5cb: com a leitura do perfil falhada, uma dor 6 não abria nada e perdia-se. Fica por decidir (a
   sobreviver a recarregar) e decide-se uma vez quando o perfil chega. */
describe('saveDailyCheckin — a leitura falhou: a dor fica por decidir', () => {
  const aberturas = () => db.updates.filter((u) => u.table === 'profiles' && u.row.coach_intervention_status === 'needed');
  beforeEach(() => {
    localStorage.clear();
    db.updates.length = 0;
    db.falhaLeitura = true;
    db.servidor = null;
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: null, dailyCheckins: [], dataPending: false, loadedSlices: {}, failedSlices: {}, readSlices: {}, loadDailySummary: vi.fn(() => Promise.resolve(null)) });
  });
  afterEach(() => { db.falhaLeitura = false; });
  const chegaPerfil = (status = null) => useAppStore.setState({ profile: { id: 'u1', gender: 'M', coach_intervention_status: status } });

  it('dor 6 com a leitura falhada: guarda a marca (no localStorage) e, com o perfil, abre uma só vez', async () => {
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    expect(aberturas()).toHaveLength(0);
    expect(readPendingIntervention('u1')).toMatchObject({ date: D, pain: 6 });
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(1);
    expect(aberturas()[0].row.coach_intervention_reason).toMatch(/Dor 6/);
    expect(useAppStore.getState().profile.coach_intervention_status).toBe('needed');
    expect(readPendingIntervention('u1')).toBeNull();
  });

  it('a dor corrigida para baixo antes de o perfil chegar: não abre, e a marca sai', async () => {
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    useAppStore.setState({ dailyCheckins: [dia({ pain: 1 })] });
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(0);
    expect(readPendingIntervention('u1')).toBeNull();
  });

  it('o check-in eliminado: não abre, e a marca sai', async () => {
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    useAppStore.setState({ dailyCheckins: [] });
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(0);
    expect(readPendingIntervention('u1')).toBeNull();
  });

  it('com uma conversa em curso: não abre, e a marca sai', async () => {
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    chegaPerfil('in_progress');
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(0);
    expect(readPendingIntervention('u1')).toBeNull();
  });

  it('sem os check-ins sabidos, espera: a marca fica', async () => {
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    useAppStore.setState({ failedSlices: { dailyCheckins: true } });
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(0);
    expect(readPendingIntervention('u1')).toMatchObject({ date: D });
  });

  it('o contrário: com a leitura boa, nada fica por decidir', async () => {
    db.falhaLeitura = false;
    db.servidor = { id: 'u1', coach_intervention_status: null, coach_intervention_reason: null };
    await useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 6, pain_location: 'joelho' });
    expect(readPendingIntervention('u1')).toBeNull();
    expect(aberturas()).toHaveLength(1);
  });
});

