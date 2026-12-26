import { describe, it, expect, vi, afterEach } from 'vitest';
import { detectCoachInsights } from './biEngine';
import { adoptOldSilences, insightStateForCarol, isInsightHidden, silenceFor, silencesNow } from './insightState';
import { INSIGHT_FAMILIES, isSilenced, knownFamilyDays, settleSilence } from './insightFamilies';

/* «Percebi» esconde um aviso até a condição passar (decisão do Rui). A primeira regra (3 dias fechados) falhou na
   revisão: um aviso nascido hoje não se calava, e um mais grave do que o calado nunca chegava a aparecer. */
afterEach(() => { vi.useRealTimers(); });
const D = (n) => new Date(Date.UTC(2026, 10, 2 + n)).toISOString().slice(0, 10); // D(0) é uma segunda-feira

/* A tabela: um sinal por dia. R reds_risk, L ea_low, S ea_subclinical, P acwr_danger, C acwr_caution, . sem aviso,
   ? dia que não se conhece. `hoje`: o que está ativo durante o dia, se for diferente do que fica ao fechar. */
const SINAL = { R: 'reds_risk', L: 'ea_low', S: 'ea_subclinical', P: 'acwr_danger', C: 'acwr_caution', '.': null };
const semEspacos = (s) => s.replace(/\s/g, '');
/* O atleta abre a app todos os dias e carrega em «Percebi» sempre que vê o aviso. Devolve os dias em que o viu.
   `abre(i)`: os dias em que abre a app. */
function vistos(key, fechados, { hoje = fechados, abre = () => true, vezes = 1 } = {}) {
  const f = semEspacos(fechados); const h = semEspacos(hoje);
  let silence = null; const out = [];
  for (let i = 0; i < h.length; i += 1) {
    if (!abre(i)) continue;
    const days = [...f.slice(0, i)].map((c, n) => ({ day: D(n), c })).filter((d) => d.c !== '?').map((d) => ({ day: d.day, level: SINAL[d.c] }));
    const active = h[i] === '?' ? null : SINAL[h[i]];
    for (let v = 0; v < vezes; v += 1) {
      if (silence) silence = settleSilence(key, silence, days, active);
      if (active && !isSilenced(key, silence, days, active)) { out.push(`${i}${h[i]}`); silence = { level: active, since: D(i) }; }
    }
  }
  return out.join(' ');
}

describe('a regra, dia a dia: em que dias o atleta vê o aviso, se o calar sempre', () => {
  const casos = [
    // nome, família, o nível ao fechar cada dia, os dias em que o vê, e o que está ativo durante o dia
    ['um aviso que nasce hoje fica calado', 'energia', 'LLLLLLLLLL', '0L'],
    ['o mesmo na carga', 'carga', 'CCCCCCCCCC', '0C'],
    ['nasce hoje e o dia fecha sem ele: calado na mesma', 'energia', '.......', '0L', 'L......'],
    ['1. passa com 7 dias sem aviso, e volta quando a condição volta', 'carga', 'C ....... C', '0C 8C'],
    ['o contrário: 6 dias sem aviso ainda não chegam', 'carga', 'C ...... CC', '0C'],
    ['1. na energia: passou, e um aviso novo aparece logo', 'energia', 'L ....... . L', '0L 9L'],
    ['7 dias sem aviso, mas ativo hoje a meio: só no dia seguinte, se o dia fechar assim', 'energia', 'L ....... L L', '0L 9L'],
    ['7 dias sem aviso, ativo hoje a meio e o dia fecha bem: não aparece', 'energia', 'L ....... . .', '0L', 'L ....... L .'],
    ['acwr_caution calado, a carga em perigo dia sim, dia não: aparece no primeiro', 'carga', 'C P . P . P . P . P', '0C 1P'],
    ['reds_risk calado, um mês em ea_subclinical, e volta: aparece', 'energia', `RRR ${'S'.repeat(30)} RRR`, '0R 34R'],
    ['o contrário: desce só 6 dias e volta, continua calado', 'energia', 'RRR SSSSSS RRR', '0R'],
    ['2. desce para o pior dos 7 dias, não para o último', 'energia', 'R SLSSSSS L R R', '0R 10R'],
    ['3. na energia, o mais grave só hoje a meio não aparece', 'energia', 'LLLLLL', '0L', 'LRRRRR'],
    ['3. na energia, visto num dos 3 últimos dias e ativo hoje: aparece', 'energia', 'L R L L R', '0L 4R', 'L L L L R'],
    ['3. o contrário: visto há 4 dias', 'energia', 'L R L L L R', '0L', 'L L L L L R'],
    ['3. na carga, o mais grave aparece no próprio dia', 'carga', 'C C P', '0C 2P'],
    ['longo todos os domingos: aviso ao domingo, uma vez só', 'carga', '......C ......C ......C ......C', '6C'],
    ['longo todos os domingos, com perigo num deles', 'carga', '......C ......C ......P ......P ......C', '6C 20P'],
    ['pausa de 3 dias sem registos', 'energia', 'LL ??? LLLL', '0L'],
    ['pausa de 5 dias', 'energia', 'LL ????? LLLL', '0L'],
    ['pausa de 7 dias', 'energia', 'LL ??????? LLLL', '0L'],
    ['pausa de 10 dias: os dias sem registos não dizem que passou', 'energia', 'LL ?????????? .. LLLL', '0L'],
    ['4 dias bons, 7 sem registos, 3 bons: são 7 conhecidos seguidos', 'energia', 'L .... ??????? ... . L', '0L 16L'],
    ['o mais grave visto antes da pausa conta nos 3 últimos conhecidos', 'energia', 'L R ????? R', '0L 7R', 'L L ????? R'],
  ];
  it.each(casos)('%s', (_nome, key, fechados, espera, hoje) => {
    expect(vistos(key, fechados, { hoje })).toBe(espera);
  });

  it('montar o ecrã duas vezes com os mesmos dados não muda nada', () => {
    for (const [nome, key, fechados, espera, hoje] of casos) expect(vistos(key, fechados, { hoje, vezes: 3 }), nome).toBe(espera);
  });

  it('ao acaso: quem abre a app só no fim encontra o mesmo silêncio de quem a abriu todos os dias', () => {
    let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let n = 0; n < 3000; n += 1) {
      const key = n % 2 ? 'energia' : 'carga';
      const letras = key === 'energia' ? [...'RLS....?'] : [...'PC....'];
      const days = Array.from({ length: 25 }, (_, i) => ({ day: D(i), c: letras[Math.floor(rnd() * rnd() * letras.length)] }))
        .filter((d) => d.c !== '?').map((d) => ({ day: d.day, level: SINAL[d.c] }));
      const inicio = { level: INSIGHT_FAMILIES[key][0], since: D(2) };
      let passo = inicio;
      for (let i = 1; i <= days.length && passo; i += 1) passo = settleSilence(key, passo, days.slice(0, i), 'x');
      expect(settleSilence(key, inicio, days, 'x')).toEqual(passo);
    }
  });

  it('sem nada calado nada se esconde; calar uma família não cala a outra', () => {
    expect(isSilenced('energia', undefined, [], 'ea_low')).toBe(false);
    expect(isInsightHidden('acwr_caution', { silences: { energia: { level: 'reds_risk', since: D(0) } }, days: {} })).toBe(false);
  });
});

/* Com registos a sério: os níveis de cada dia saem do motor dos avisos. */
const prof = { id: 'u', experience_level: 'intermedio', gender: 'M', calorie_goal: 2600 };
const body = [{ date: D(-90), weight_kg: 72, body_fat_pct: 16, lean_body_mass_kg: 60 }];
const vazio = { gymSessions: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [], meals: [], runs: [], bodyAssessments: body };
const PRINCIPAIS = ['pequeno-almoco', 'almoco', 'jantar'];
const refeicao = (n, kcal, tipo) => ({ id: `m${n}${tipo}`, date: D(n), calories: kcal, protein: 20, carbs: 20, fat: 10, meal_type: tipo });
const diaDe = (n, kcal) => PRINCIPAIS.map((t) => refeicao(n, kcal / 3, t));
const corrida = (n, km) => ({ id: `r${n}`, date: D(n), distance_km: km, duration_seconds: km * 330, rpe: 6, kind: 'treino' });
const goalsFor = () => ({ goals: { calorie_goal: 2600 } });

function abrir(silences, data, dia, hora = '20:30') {
  vi.setSystemTime(new Date(`${dia}T${hora}:00Z`));
  const ids = detectCoachInsights(data, prof).map((x) => x.id);
  return { ids, ...silencesNow(data, ids, silences, { today: dia, goalsFor }) };
}
function carregar(silences, data, dia, re, hora) {
  const r = abrir(silences, data, dia, hora);
  const vis = r.ids.filter((id) => re.test(id) && !isInsightHidden(id, { silences: r.silences, days: r.days }));
  let next = r.silences;
  for (const id of vis) { const s = silenceFor(id, dia); next = { ...next, [s.key]: s.silence }; }
  return { silences: next, vis, ativos: r.ids.filter((id) => re.test(id)) };
}

describe('com registos: energia', () => {
  const ENERGIA = /^(reds_risk$|ea_)/;
  for (const [nome, refs, km, temAviso = true] of [
    ['come 2100, corre 8 km/dia', [450, 650, 300, 700], [8]],
    ['come 2300, corre 8 km em dias alternados', [450, 750, 300, 800], [8, 0]],
    ['come 2500, corre 10 km em dias alternados', [500, 800, 350, 850], [10, 0]],
    ['come 2700, 10 km alternados (o contrário: come o que chega, nunca há aviso)', [500, 900, 400, 900], [10, 0], false],
  ]) {
    it(`14 dias, quatro refeições por dia, ${nome}: carrega em «Percebi» no máximo uma vez por nível`, () => {
      vi.useFakeTimers();
      const TIPOS = ['pequeno-almoco', 'almoco', 'lanche', 'jantar'];
      const kmd = (n) => km[((n % km.length) + km.length) % km.length];
      const meals = []; const runs = [];
      for (let n = -14; n < 0; n++) { refs.forEach((k, i) => meals.push(refeicao(n, k, TIPOS[i]))); if (kmd(n)) runs.push(corrida(n, kmd(n))); }
      let st = {}; const vistos = []; let ativo = false;
      for (let n = 0; n < 14; n++) {
        for (const [i, h] of ['08:10', '13:10', '17:10', '20:10'].entries()) {
          if (i === 2 && kmd(n)) runs.push(corrida(n, kmd(n)));
          meals.push(refeicao(n, refs[i], TIPOS[i]));
          const r = carregar(st, { ...vazio, runs: [...runs], meals: [...meals] }, D(n), ENERGIA, h);
          st = r.silences; vistos.push(...r.vis); ativo = ativo || r.ativos.length > 0;
        }
      }
      expect(ativo).toBe(temAviso);
      expect(new Set(vistos).size).toBe(vistos.length);
    });
  }

  it('um dia sem refeições ou com o registo a meio não se conhece; os outros sim', () => {
    const meals = [];
    for (let n = -28; n < 6; n++) if (n !== 2) meals.push(...(n === 3 ? [refeicao(3, 300, 'pequeno-almoco')] : diaDe(n, 2700)));
    const days = knownFamilyDays({ ...vazio, meals }, { energia: { since: D(-1) } }, D(6), goalsFor);
    expect(days.energia.map((d) => d.day)).toEqual([D(0), D(1), D(4), D(5)]);
    expect(days.carga).toEqual([]); // sem silêncio na carga não se calcula nada
  });

  it('na carga, um dia sem corrida é descanso e conhece-se', () => {
    const days = knownFamilyDays({ ...vazio, runs: [corrida(0, 10)] }, { carga: { since: D(-1) } }, D(4), goalsFor);
    expect(days.carga.map((d) => d.day)).toEqual([D(0), D(1), D(2), D(3)]);
  });

  it('um dia já fechado que ele corrige passa a contar com o valor novo', () => {
    vi.useFakeTimers();
    const st = { energia: { level: 'reds_risk', since: D(0), pressed: 'reds_risk' } };
    const meals = []; for (let n = -28; n <= 13; n++) meals.push(...diaDe(n, n < 1 ? 1300 : 3200));
    const runs = []; for (let n = -28; n <= 13; n++) runs.push(corrida(n, 6));
    const bom = { ...vazio, meals, runs };
    const niveis = knownFamilyDays(bom, st, D(13), goalsFor).energia;
    const errado = { ...bom, meals: meals.map((m) => (m.date > D(0) ? { ...m, calories: 430 } : m)) };
    expect(abrir(st, errado, D(13)).silences).toBe(st);
    const depois = abrir(st, bom, D(13)).silences;
    expect(niveis.length).toBe(12);
    expect(depois).not.toBe(st);
    expect(depois.energia?.level).not.toBe('reds_risk');
  });

  it('os dias fechados não leem o que foi registado depois deles', () => {
    const meals = []; for (let n = -28; n < 6; n++) meals.push(...diaDe(n, 2700));
    const antes = knownFamilyDays({ ...vazio, meals }, { energia: { since: D(-1) } }, D(6), goalsFor).energia;
    const hoje = knownFamilyDays({ ...vazio, meals: [...meals, refeicao(6, 200, 'pequeno-almoco')], runs: [corrida(6, 30)] }, { energia: { since: D(-1) } }, D(6), goalsFor).energia;
    expect(hoje).toEqual(antes);
  });
});

describe('com registos: carga', () => {
  const correr = (kmDoDia, dias) => {
    vi.useFakeTimers();
    const runs = []; for (let n = -35; n < 0; n++) if (kmDoDia(n)) runs.push(corrida(n, kmDoDia(n)));
    let st = {}; const vistos = []; const ativos = [];
    for (let n = 0; n < dias; n++) {
      if (kmDoDia(n)) runs.push(corrida(n, kmDoDia(n)));
      const r = carregar(st, { ...vazio, runs: [...runs] }, D(n), /acwr/);
      st = r.silences; vistos.push(...r.vis); ativos.push(...r.ativos);
    }
    return { vistos, ativos };
  };
  it('corre dia sim, dia não, a subir: uma vez por nível, no máximo', () => {
    const { vistos, ativos } = correr((n) => (n % 2 ? 0 : n > -8 ? 14 : 8), 14);
    expect(ativos.length).toBeGreaterThan(0);
    expect(new Set(vistos).size).toBe(vistos.length);
  });
  it('longo todos os domingos: não volta de semana em semana', () => {
    const { vistos, ativos } = correr((n) => { const d = ((n % 7) + 7) % 7; return d === 6 ? 12 + 1.35 ** ((n + 36) / 7) * 2 : d === 2 ? 5 : 0; }, 56);
    expect(ativos.length).toBeGreaterThan(0);
    expect(new Set(vistos).size).toBe(vistos.length);
  });
});

describe('o que se guarda e o que a Carol lê', () => {
  it('um «Percebi» antigo, sem dia, conta como de hoje, no mais grave da família', () => {
    expect(adoptOldSilences({ ea_low: 'understood', reds_risk: 'understood', bf_low: 'understood', acwr_danger: 'ignored' }, {}, D(0)))
      .toEqual({ states: { bf_low: 'understood', acwr_danger: 'ignored' }, silences: { energia: { level: 'reds_risk', since: D(0), pressed: 'reds_risk' } } });
    expect(adoptOldSilences({ bf_low: 'understood' }, {}, D(0))).toBeNull();
  });

  it('as fatias por chegar não largam nada', () => {
    const st = { carga: { level: 'acwr_danger', since: D(0), pressed: 'acwr_danger' } };
    expect(silencesNow(vazio, [], st, { loaded: ['meals', 'bodyAssessments'], today: D(20) }).silences).toBe(st);
    expect(silencesNow(vazio, [], st, { loaded: ['training'], today: D(7) }).silences).toBe(st); // só 6 dias fechados
    expect(silencesNow(vazio, [], st, { loaded: ['training'], today: D(8) }).silences).toEqual({});
  });

  it('com só um mais leve calado, não diz que o mais grave está tratado', () => {
    const carga = { level: 'acwr_caution', since: D(0), pressed: 'acwr_caution' };
    const le = (id, silences) => insightStateForCarol(id, { silences });
    expect(le('acwr_caution', { carga })).toMatch(/^Tratado pelo atleta/);
    expect(le('acwr_danger', { carga })).toMatch(/^Ativo .*mais leve.*ainda não o viu/);
    expect(le('acwr_danger', {})).toBe('Ativo (pendente)');
  });

  it('o silêncio desceu e volta o mesmo que ele calou: não diz que não o viu', () => {
    const carga = { level: 'acwr_caution', since: D(0), pressed: 'acwr_danger' };
    expect(insightStateForCarol('acwr_danger', { silences: { carga } })).toBe('Ativo (pendente)');
  });

  it('na energia, um mais grave só de hoje ainda não aparece ao atleta: a Carol não o dá por tratado', () => {
    const silences = { energia: { level: 'ea_low', since: D(0), pressed: 'ea_low' } };
    expect(isInsightHidden('reds_risk', { silences, days: {} })).toBe(true);
    expect(insightStateForCarol('reds_risk', { silences })).toMatch(/ainda não o viu/);
  });
});
