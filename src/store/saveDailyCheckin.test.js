import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/* Revisão de 2026-09-26: uma dor posta por engano no check-in abre a
   intervenção ("Preciso de falar contigo"); corrigida no mesmo dia, a
   intervenção fecha-se — senão o chat abria sobre uma dor que o atleta
   retirou. Só a desse dia e ainda por falar ('needed'); o update só pega se
   o motivo ainda for o mesmo, como no fecho das metas. */

const db = { updates: [], rowsMatched: 1, servidor: null, leituras: 0, falhaLeitura: false, falhaAbrir: false };
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table) => ({
      delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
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
          or: (expr) => { filters.or = expr; return chain; },
          select: () => chain,
          then: (resolve) => {
            db.updates.push({ table, row, filters });
            if (filters.or && db.falhaAbrir) { resolve({ data: null, error: { message: 'sem rede' } }); return; }
            // «Sem conversa em curso» (o filtro no update): com uma no servidor, nenhuma linha.
            if (filters.or && ['needed', 'in_progress'].includes(db.servidor?.coach_intervention_status)) { resolve({ data: [], error: null }); return; }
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

const { useAppStore, pendingInterventionDays, clearPendingInterventions } = await import('./index');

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

/* Revisões de 9df9c5cb e 64b1faab: com a leitura do perfil falhada, uma dor 6 não abria nada e perdia-se. O dia fica
   por decidir (a sobreviver a recarregar); a decisão relê os alarmes nos check-ins de então e escreve o motivo nesse
   momento. A marca só sai depois de o servidor responder. */
describe('saveDailyCheckin — a leitura falhou: a dor fica por decidir', () => {
  const KEY = 'ironcoach:u:u1:intervencao-por-decidir';
  const aberturas = () => db.updates.filter((u) => u.table === 'profiles' && u.row.coach_intervention_status === 'needed');
  beforeEach(() => {
    localStorage.clear();
    clearPendingInterventions('u1');
    db.updates.length = 0;
    db.rowsMatched = 1;
    db.falhaLeitura = true;
    db.falhaAbrir = false;
    db.servidor = { id: 'u1', coach_intervention_status: null, coach_intervention_reason: null };
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: null, dailyCheckins: [], dataPending: false, loadedSlices: { dailyCheckins: true }, failedSlices: {}, readSlices: {}, loadDailySummary: vi.fn(() => Promise.resolve(null)) });
  });
  afterEach(() => { db.falhaLeitura = false; db.falhaAbrir = false; });
  const chegaPerfil = (status = null) => { db.servidor.coach_intervention_status = status; useAppStore.setState({ profile: { id: 'u1', gender: 'M', coach_intervention_status: status } }); };
  const guardar = (o) => useAppStore.getState().saveDailyCheckin({ date: D, sleep: 3, energy: 3, stress: 2, pain: 0, pain_location: null, ...o });

  it('só o dia fica guardado; com o perfil, abre uma só vez', async () => {
    await guardar({ pain: 6, pain_location: 'joelho' });
    expect(aberturas()).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(KEY))).toEqual({ days: [D] });
    chegaPerfil();
    await Promise.all([useAppStore.getState().decidePendingIntervention(), useAppStore.getState().decidePendingIntervention()]);
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(1);
    expect(aberturas()[0].row.coach_intervention_reason).toMatch(/Dor 6/);
    expect(useAppStore.getState().profile.coach_intervention_status).toBe('needed');
    expect(pendingInterventionDays('u1')).toEqual([]);
  });

  it('6 e depois corrigida para 5 antes de o perfil chegar: a marca fica, e abre com a dor 5', async () => {
    await guardar({ pain: 6, pain_location: 'joelho' });
    await guardar({ pain: 5, pain_location: 'joelho' });
    expect(pendingInterventionDays('u1')).toEqual([D]);
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(1);
    expect(aberturas()[0].row.coach_intervention_reason).toMatch(/Dor 5/);
  });

  it('corrigida com o perfil já lido: decide a mesma função, com a dor de agora', async () => {
    await guardar({ pain: 6, pain_location: 'joelho' });
    db.falhaLeitura = false;
    chegaPerfil();
    db.falhaAbrir = true;
    await useAppStore.getState().decidePendingIntervention();
    expect(pendingInterventionDays('u1')).toEqual([D]);
    db.falhaAbrir = false;
    db.updates.length = 0;
    await guardar({ pain: 5, pain_location: 'joelho' });
    expect(aberturas()).toHaveLength(1);
    expect(aberturas()[0].row.coach_intervention_reason).toMatch(/Dor 5/);
    expect(pendingInterventionDays('u1')).toEqual([]);
  });

  it('a dor corrigida para baixo, ou o check-in eliminado: não abre, e a marca sai', async () => {
    await guardar({ pain: 6, pain_location: 'joelho' });
    useAppStore.setState({ dailyCheckins: [dia({ pain: 1 })] });
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(0);
    expect(pendingInterventionDays('u1')).toEqual([]);
    useAppStore.setState({ profile: null, dailyCheckins: [] });
    await guardar({ pain: 6, pain_location: 'joelho' });
    useAppStore.setState({ dailyCheckins: [] });
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(0);
    expect(pendingInterventionDays('u1')).toEqual([]);
  });

  it('o sono mau persistente também se relê: com o sono corrigido, não abre', async () => {
    const S = (d, sleep) => ({ date: d, sleep, energy: 2, stress: 2, pain: 0 });
    useAppStore.setState({ dailyCheckins: [S('2026-09-24', 1), S('2026-09-25', 2)] });
    await guardar({ sleep: 1, energy: 2 });
    expect(pendingInterventionDays('u1')).toEqual([D]);
    useAppStore.setState((s) => ({ dailyCheckins: s.dailyCheckins.map((c) => (c.date === D ? { ...c, sleep: 4 } : c)) }));
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(0);
  });

  it('vários dias: abre pelo mais recente que ainda tiver alarme', async () => {
    await guardar({ date: '2026-09-24', pain: 7, pain_location: 'anca' });
    await guardar({ pain: 6, pain_location: 'joelho' });
    useAppStore.setState((s) => ({ dailyCheckins: s.dailyCheckins.map((c) => (c.date === D ? { ...c, pain: 0 } : c)) }));
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(1);
    expect(aberturas()[0].row.coach_intervention_reason).toMatch(/^Check-in de 2026-09-24:.*Dor 7/);
    expect(pendingInterventionDays('u1')).toEqual([]);
  });

  it('o pedido leva «sem conversa em curso»: com uma no servidor, não abre, e a marca sai com a resposta', async () => {
    await guardar({ pain: 6, pain_location: 'joelho' });
    // O store ainda não sabe da conversa: quem decide é o filtro no servidor.
    useAppStore.setState({ profile: { id: 'u1', gender: 'M', coach_intervention_status: null } });
    db.servidor.coach_intervention_status = 'in_progress';
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(1);
    expect(aberturas()[0].filters.or).toMatch(/not\.in\.\(needed,in_progress\)/);
    expect(useAppStore.getState().profile.coach_intervention_status).toBeNull();
    expect(pendingInterventionDays('u1')).toEqual([]);
  });

  it('o pedido de abrir falha: a marca fica, e a tentativa seguinte abre', async () => {
    await guardar({ pain: 6, pain_location: 'joelho' });
    chegaPerfil();
    db.falhaAbrir = true;
    await useAppStore.getState().decidePendingIntervention();
    expect(pendingInterventionDays('u1')).toEqual([D]);
    db.falhaAbrir = false;
    await useAppStore.getState().decidePendingIntervention();
    expect(useAppStore.getState().profile.coach_intervention_status).toBe('needed');
    expect(pendingInterventionDays('u1')).toEqual([]);
  });

  it('sem os check-ins lidos, espera: a marca fica', async () => {
    await guardar({ pain: 6, pain_location: 'joelho' });
    useAppStore.setState({ failedSlices: { dailyCheckins: true } });
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(0);
    expect(pendingInterventionDays('u1')).toEqual([D]);
  });

  it('uma marca estragada ignora-se e sai', async () => {
    for (const v of ['{lixo', '[]', '5', '{"date":"2026-09-26"}', '{"days":["2026-13-99"]}', '"x"']) {
      localStorage.setItem(KEY, v);
      expect(pendingInterventionDays('u1')).toEqual([]);
      expect(localStorage.getItem(KEY)).toBeNull();
    }
  });

  it('com o localStorage cheio, a marca fica em memória nesta sessão', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('cheio', 'QuotaExceededError'); });
    try {
      await guardar({ pain: 6, pain_location: 'joelho' });
      expect(pendingInterventionDays('u1')).toEqual([D]);
      chegaPerfil();
      await useAppStore.getState().decidePendingIntervention();
      expect(aberturas()).toHaveLength(1);
      expect(pendingInterventionDays('u1')).toEqual([]);
    } finally {
      set.mockRestore();
    }
  });

  it('um sono já falado não volta com a dor corrigida: só contam os alarmes novos desse dia', async () => {
    const S = (d) => ({ date: d, sleep: 1, energy: 1, stress: 2, pain: 0 });
    useAppStore.setState({ dailyCheckins: ['2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25'].map(S) });
    await guardar({ sleep: 1, energy: 1, pain: 6, pain_location: 'joelho' });
    await guardar({ sleep: 1, energy: 1, pain: 0 });
    chegaPerfil();
    await useAppStore.getState().decidePendingIntervention();
    expect(aberturas()).toHaveLength(0);
    expect(pendingInterventionDays('u1')).toEqual([]);
  });

  it('corrigida enquanto o pedido de abrir ia a caminho: fecha-se como falso positivo', async () => {
    await guardar({ pain: 6, pain_location: 'joelho' });
    chegaPerfil();
    const p = useAppStore.getState().decidePendingIntervention();
    useAppStore.setState({ dailyCheckins: [dia({ pain: 1 })] });
    expect(await p).toBe(false);
    expect(aberturas()).toHaveLength(1);
    expect(fechos()).toHaveLength(1);
    expect(fechos()[0].row.coach_intervention_outcome).toBe('falso_positivo');
    expect(db.servidor.coach_intervention_status).toBe('resolved');
    expect(useAppStore.getState().profile.coach_intervention_status).toBe('resolved');
  });

  it('com outro dia por decidir, corrigir o de hoje fecha na mesma a intervenção de hoje', async () => {
    await guardar({ date: '2026-09-25', pain: 7, pain_location: 'anca' });
    db.falhaLeitura = false;
    Object.assign(db.servidor, { coach_intervention_status: 'needed', coach_intervention_reason: MOTIVO });
    useAppStore.setState((s) => ({
      profile: { id: 'u1', gender: 'M', coach_intervention_status: 'needed', coach_intervention_reason: MOTIVO },
      dailyCheckins: [...s.dailyCheckins, dia({ pain: 6, pain_location: 'joelho' })],
    }));
    await guardar({ pain: 0 });
    expect(fechos()).toHaveLength(1);
    // E a de ontem, por decidir, abre a seguir.
    expect(aberturas().at(-1).row.coach_intervention_reason).toMatch(/^Check-in de 2026-09-25:.*Dor 7/);
  });

  it('«Eliminar todos» os check-ins limpa a marca', async () => {
    await guardar({ pain: 6, pain_location: 'joelho' });
    await useAppStore.getState().deleteAllCheckins();
    expect(pendingInterventionDays('u1')).toEqual([]);
  });

  it('o contrário: com a leitura boa, nada fica por decidir', async () => {
    db.falhaLeitura = false;
    await guardar({ pain: 6, pain_location: 'joelho' });
    expect(pendingInterventionDays('u1')).toEqual([]);
    expect(aberturas()).toHaveLength(1);
  });
});
