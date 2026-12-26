import { describe, it, expect, vi, afterEach } from 'vitest';
import { detectCoachInsights } from './biEngine';
import { adoptOldSilences, insightStateForCarol, isInsightHidden, silenceFor, silencesNow } from './insightState';
import { INSIGHT_FAMILIES, isSilenced, closedFamilyDays, settleSilence } from './insightFamilies';

/* «Percebi» esconde um aviso até a condição passar (decisão do Rui). A primeira regra (3 dias fechados) falhou na
   revisão: um aviso nascido hoje não se calava, e um mais grave do que o calado nunca chegava a aparecer. */
afterEach(() => { vi.useRealTimers(); });
const D = (n) => new Date(Date.UTC(2026, 10, 2 + n)).toISOString().slice(0, 10); // D(0) é uma segunda-feira

/* A tabela: um sinal por dia. R reds_risk, L ea_low, S ea_subclinical, P acwr_danger, C acwr_caution, . sem aviso,
   ? dia sem registos. Em minúscula, o mesmo nível num dia com registo parcial, que não se conhece. `hoje`: o que está ativo durante o dia, se for diferente do que fica ao fechar. */
const SINAL = { R: 'reds_risk', L: 'ea_low', S: 'ea_subclinical', P: 'acwr_danger', C: 'acwr_caution', '.': null };
const diasDe = (letras) => [...letras].map((c, n) => ({ day: D(n), level: SINAL[c.toUpperCase()] ?? null, known: c !== '?' && c === c.toUpperCase() }));
const semEspacos = (s) => s.replace(/\s/g, '');
/* O atleta abre a app todos os dias e carrega em «Percebi» sempre que vê o aviso. Devolve os dias em que o viu.
   `abre(i)`: os dias em que abre a app. */
function vistos(key, fechados, { hoje = fechados, abre = () => true, vezes = 1 } = {}) {
  const f = semEspacos(fechados); const h = semEspacos(hoje);
  let silence = null; const out = [];
  for (let i = 0; i < h.length; i += 1) {
    if (!abre(i)) continue;
    const days = diasDe(f.slice(0, i));
    const active = SINAL[h[i].toUpperCase()] ?? null;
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
    ['3. na energia, mais grave só em dias parciais: aparece com 5 seguidos', 'energia', 'S rrrrrrrr', '0S 6r'],
    ['3. a meio caminho, ea_low e reds_risk contam os dois como mais graves', 'energia', 'S llrrrr', '0S 6r'],
    ['3. o contrário: só 4 dias seguidos', 'energia', 'S rrrr . S', '0S'],
    ['3. o contrário: um dos 5 dias não é mais grave', 'energia', 'S rrsrrrr', '0S'],
    ['3. o contrário: o mesmo nível em dias parciais fica calado', 'energia', 'L llllllllll', '0L'],
    ['3. o contrário: 5 dias parciais mais graves, mas hoje já não', 'energia', 'S rrrrr s', '0S'],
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
      const days = diasDe(Array.from({ length: 25 }, () => letras[Math.floor(rnd() * rnd() * letras.length)]));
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
    const days = closedFamilyDays({ ...vazio, meals }, { energia: { since: D(-1) } }, D(6), goalsFor);
    expect(days.energia.filter((d) => d.known).map((d) => d.day)).toEqual([D(0), D(1), D(4), D(5)]);
    expect(days.energia.filter((d) => !d.known).map((d) => d.day)).toEqual([D(2), D(3)]);
    expect(days.carga).toEqual([]); // sem silêncio na carga não se calcula nada
  });

  it('na carga, um dia sem corrida é descanso e conhece-se', () => {
    const days = closedFamilyDays({ ...vazio, runs: [corrida(0, 10)] }, { carga: { since: D(-1) } }, D(4), goalsFor);
    expect(days.carga.map((d) => d.day)).toEqual([D(0), D(1), D(2), D(3)]);
  });

  it('um dia já fechado que ele corrige passa a contar com o valor novo', () => {
    vi.useFakeTimers();
    const st = { energia: { level: 'reds_risk', since: D(0), pressed: 'reds_risk' } };
    const meals = []; for (let n = -28; n <= 13; n++) meals.push(...diaDe(n, n < 1 ? 1300 : 3200));
    const runs = []; for (let n = -28; n <= 13; n++) runs.push(corrida(n, 6));
    const bom = { ...vazio, meals, runs };
    const niveis = closedFamilyDays(bom, st, D(13), goalsFor).energia;
    const errado = { ...bom, meals: meals.map((m) => (m.date > D(0) ? { ...m, calories: 430 } : m)) };
    expect(abrir(st, errado, D(13)).silences).toBe(st);
    const depois = abrir(st, bom, D(13)).silences;
    expect(niveis.length).toBe(12);
    expect(depois).not.toBe(st);
    expect(depois.energia?.level).not.toBe('reds_risk');
  });

  it('os dias fechados não leem o que foi registado depois deles', () => {
    const meals = []; for (let n = -28; n < 6; n++) meals.push(...diaDe(n, 2700));
    const antes = closedFamilyDays({ ...vazio, meals }, { energia: { since: D(-1) } }, D(6), goalsFor).energia;
    const hoje = closedFamilyDays({ ...vazio, meals: [...meals, refeicao(6, 200, 'pequeno-almoco')], runs: [corrida(6, 30)] }, { energia: { since: D(-1) } }, D(6), goalsFor).energia;
    expect(hoje).toEqual(antes);
  });
});

/* Com «Percebi» num aviso leve, quem passa a comer pouco e a saltar refeições só tem dias parciais: o risco subia e
   nunca aparecia. */
describe('com registos: o agravamento que só se vê em dias parciais', () => {
  const TIPOS = ['pequeno-almoco', 'almoco', 'lanche', 'jantar'];
  const cheio = [0.22, 0.34, 0.14, 0.3];
  const padroes = [
    ['almoço e jantar, 1000 kcal', [0, 0.45, 0, 0.55], 1000],
    ['almoço e lanche, 900 kcal', [0, 0.8, 0.2, 0], 900],
    ['só o pequeno-almoço, 400 kcal', [1, 0, 0, 0], 400],
  ];
  const seguir = (partes, kcal, silence, dias = 30) => {
    vi.useFakeTimers();
    const meals = []; const junta = (n, total, ps) => ps.forEach((p, i) => { if (p) meals.push(refeicao(n, total * p, TIPOS[i])); });
    for (let n = -28; n < 0; n++) junta(n, 2300, cheio);
    let st = { energia: silence }; const vistos = []; let ativo = 0;
    for (let n = 0; n < dias; n++) {
      junta(n, kcal, partes);
      const r = carregar(st, { ...vazio, meals: [...meals] }, D(n), ENERGIA_RE, '21:10');
      st = r.silences; r.vis.forEach((id) => vistos.push([n, id])); if (r.ativos.includes('reds_risk')) ativo += 1;
    }
    return { vistos, ativo };
  };
  const ENERGIA_RE = /^(reds_risk$|ea_)/;
  it.each(padroes)('%s, com ea_subclinical calado: reds_risk aparece até ao dia 10, uma vez', (_n, partes, kcal) => {
    const { vistos, ativo } = seguir(partes, kcal, { level: 'ea_subclinical', since: D(-1), pressed: 'ea_subclinical' });
    expect(ativo).toBeGreaterThan(20);
    const reds = vistos.filter(([, id]) => id === 'reds_risk');
    expect(reds).toHaveLength(1);
    expect(reds[0][0]).toBeLessThanOrEqual(10);
  });
  it.each(padroes)('%s, com reds_risk já calado: não volta', (_n, partes, kcal) => {
    expect(seguir(partes, kcal, { level: 'reds_risk', since: D(-1), pressed: 'reds_risk' }).vistos).toEqual([]);
  });
  it('um «Percebi» da versão de antes, sem dia, dá o mesmo', () => {
    const { silences } = adoptOldSilences({ ea_subclinical: 'understood' }, {}, D(0));
    for (const [, partes, kcal] of padroes) expect(seguir(partes, kcal, silences.energia).vistos.map(([, id]) => id)).toContain('reds_risk');
  });
  it('relógio adiantado 30 dias: o silêncio passa a contar de hoje, e fica guardado assim', () => {
    const { silences } = silencesNow(vazio, [], { energia: { level: 'ea_subclinical', since: D(30), pressed: 'ea_subclinical' } }, { today: D(0) });
    expect(silences.energia).toEqual({ level: 'ea_subclinical', since: D(0), pressed: 'ea_subclinical' });
    const { vistos } = seguir(padroes[0][1], 1000, { level: 'ea_subclinical', since: D(30), pressed: 'ea_subclinical' });
    expect(vistos[0][0]).toBeLessThanOrEqual(10);
    // Sem dados lidos o dia também se corrige; o de hoje e os de antes ficam como estão.
    const st = { energia: { level: 'ea_low', since: D(0) } };
    expect(silencesNow(vazio, [], st, { today: D(0), loaded: [] }).silences).toBe(st);
  });
  it('dia da atualização: o mais grave que estava à vista continua à vista, e o calado continua calado', () => {
    vi.useFakeTimers();
    const meals = []; for (let n = -28; n <= 0; n++) meals.push(...diaDe(n, n < -10 ? 2300 : 1100));
    const data = { ...vazio, meals };
    for (const [antigos, espera] of [[['ea_subclinical'], ['reds_risk']], [['ea_low'], ['reds_risk']], [['reds_risk'], []], [['ea_subclinical', 'reds_risk'], []]]) {
      const { silences } = adoptOldSilences(Object.fromEntries(antigos.map((id) => [id, 'understood'])), {}, D(0));
      const r = abrir(silences, data, D(0));
      expect(r.silences, antigos.join()).toBe(silences);
      expect(r.ids.filter((id) => ENERGIA_RE.test(id) && !isInsightHidden(id, { silences: r.silences, days: r.days })), antigos.join()).toEqual(espera);
    }
  });
  /* A versão publicada mostrava logo um aviso mais grave do que o do «Percebi». Cada nível calado contra cada nível à
     vista: o mais grave aparece no próprio dia; o mesmo e os mais leves ficam calados, pela regra da família. */
  it.each([['registo completo', cheio], ['almoço e jantar, parcial', [0, 0.6, 0, 0.4]], ['só almoço, parcial', [0, 1, 0, 0]]])('dia da atualização, %s: o que estava à vista continua', (_n, partes) => {
    vi.useFakeTimers();
    const niveis = INSIGHT_FAMILIES.energia; const pares = new Set();
    for (const kcal of [1000, 1700, 2000, 2300]) for (const ha of [4, 7, 14]) for (const calado of niveis) {
      const meals = []; const junta = (n, total, ps) => ps.forEach((p, i) => { if (p) meals.push(refeicao(n, total * p, TIPOS[i])); });
      for (let n = -40; n < 0; n++) junta(n, n < -ha ? 2900 : kcal, n < -ha ? cheio : partes);
      const data = { ...vazio, meals };
      const { silences } = adoptOldSilences({ [calado]: 'understood' }, {}, D(0));
      const r = carregar(silences, data, D(0), ENERGIA_RE, '09:10');
      const [ativo] = r.ativos; if (!ativo) continue;
      pares.add(`${calado} ${ativo}`);
      const maisGrave = niveis.indexOf(ativo) < niveis.indexOf(calado);
      expect(r.vis, `${kcal} kcal há ${ha} dias, calado ${calado}, ativo ${ativo}`).toEqual(maisGrave ? [ativo] : []);
      // O «Percebi» seguinte é um silêncio normal; sem ele, o antigo fica marcado.
      expect(r.silences.energia.old).toBe(maisGrave ? undefined : true);
      if (maisGrave) expect(abrir(r.silences, data, D(0)).silences.energia).toEqual({ level: ativo, since: D(0), pressed: ativo });
    }
    expect([...pares].sort()).toEqual(niveis.flatMap((c) => niveis.map((a) => `${c} ${a}`)).sort());
  });
  it('um silêncio sem data que se leia sai, e não esconde nada', () => {
    vi.useFakeTimers();
    const meals = []; for (let n = -28; n < 0; n++) meals.push(...diaDe(n, 1300));
    for (const mau of ['texto', null, 5, [], {}, { level: 'reds_risk' }, { level: 'reds_risk', since: 'ontem' }, { level: 'reds_risk', since: 20261201 }, { level: 'reds_risk', since: '2026-99-99' }]) {
      const carga = { level: 'acwr_danger', since: D(-1), pressed: 'acwr_danger' };
      const r = abrir({ energia: mau, carga }, { ...vazio, meals }, D(0));
      expect(r.silences, JSON.stringify(mau)).toEqual({ carga });
      expect(isInsightHidden('reds_risk', { silences: r.silences, days: r.days })).toBe(false);
      expect(adoptOldSilences({ ea_low: 'understood' }, { energia: mau }, D(0)).silences.energia).toMatchObject({ level: 'ea_low', old: true });
    }
  });
  it('dia da atualização: com a condição passada, o silêncio antigo não se larga nesse dia', () => {
    const { silences } = adoptOldSilences({ acwr_caution: 'understood' }, {}, D(0));
    expect(silencesNow(vazio, [], silences, { today: D(0) }).silences).toBe(silences);
    expect(silencesNow(vazio, [], silences, { today: D(4) }).silences).toBe(silences);
    expect(silencesNow(vazio, [], silences, { today: D(5) }).silences).toEqual({});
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
  it('um «Percebi» antigo, sem dia, conta de há 3 dias, no mais grave da família', () => {
    expect(adoptOldSilences({ ea_low: 'understood', reds_risk: 'understood', bf_low: 'understood', acwr_danger: 'ignored' }, {}, D(0)))
      .toEqual({ states: { bf_low: 'understood', acwr_danger: 'ignored' }, silences: { energia: { level: 'reds_risk', since: D(-3), pressed: 'reds_risk', old: true } } });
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
