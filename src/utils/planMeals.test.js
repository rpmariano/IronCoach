import { describe, it, expect } from 'vitest';
import { mergeSingleMeal, MEAL_ONLY_CATEGORY } from '@formulas/mealSuggestions.ts';
import { isMealsPlan, MEALS_PLAN_SUMMARY, mergeDayMeal, mealIntoDay, placeMeals, splitMeals } from './planMeals';
import { dayTitle, dayStatus, mealsForDay, pendingSession } from './homeModels';

const refeicao = (planned_date, over = {}) => ({ id: `m-${planned_date}`, planned_date, kind: 'descanso', status: 'pendente', categories: [MEAL_ONLY_CATEGORY], created_at: '2026-12-12', ...over });
const corrida = (planned_date, over = {}) => ({ id: `t-${planned_date}`, planned_date, kind: 'corrida', status: 'pendente', training_type: 'rodagem', distance_km: 10, created_at: '2026-12-01', meal_suggestion: null, meal_macros: null, ...over });
const diaInteiro = (texto) => ({ meal_suggestion: `Almoço: ${texto}`, meal_macros: { items: [{ tipo: 'almoco', texto }], kcal: 2000, protein_g: 100, carbs_g: 200, fat_g: 60 } });
const plano = (id, period_start, period_end, over = {}) => ({ id, period_start, period_end, race_id: null, coach_plan_items: [{ kind: 'corrida' }], ...over });
const deRefeicoes = (id, period_start, period_end, dias = [period_start, period_end]) => plano(id, period_start, period_end, { coach_plan_items: dias.map((d) => refeicao(d)) });

describe('isMealsPlan', () => {
  it('só com a marca em todos os itens: um plano de descansos não é, nem um vazio', () => {
    expect(isMealsPlan({ coach_plan_items: [refeicao('2026-12-14')] })).toBe(true);
    expect(isMealsPlan({ coach_plan_items: [refeicao('2026-12-14'), { kind: 'descanso' }] })).toBe(false);
    expect(isMealsPlan({ coach_plan_items: [refeicao('2026-12-14'), { kind: 'corrida' }] })).toBe(false);
    expect(isMealsPlan({ coach_plan_items: [] })).toBe(false);
    expect(isMealsPlan({ coach_plan_items: [], summary: MEALS_PLAN_SUMMARY })).toBe(true);
    expect(isMealsPlan(null)).toBe(false);
  });
});

describe('mergeDayMeal', () => {
  const jantar = mergeSingleMeal(null, 'jantar', 'peixe');

  it('troca só as refeições que a proposta traz, e o resto do dia fica', () => {
    const atual = { meal_suggestion: 'x', meal_macros: { items: [{ tipo: 'almoco', texto: 'arroz' }, { tipo: 'jantar', texto: 'massa' }], kcal: 1900 } };
    expect(mergeDayMeal(atual, jantar).meal_macros.items).toEqual([{ tipo: 'almoco', texto: 'arroz' }, { tipo: 'jantar', texto: 'peixe' }]);
    // Um dia com totais, ou só texto: a lista e o texto dizem o mesmo, e os totais já não servem.
    const misto = { meal_suggestion: 'Almoço: sopa\nJantar: massa', meal_macros: { items: [{ tipo: 'almoco', texto: 'sopa' }, { tipo: 'jantar', texto: 'massa' }], kcal: null, protein_g: null, carbs_g: null, fat_g: null } };
    expect(mergeDayMeal(atual, diaInteiro('sopa'))).toEqual(misto);
    expect(mergeDayMeal(atual, { meal_suggestion: 'Almoço: sopa', meal_macros: null })).toEqual(misto);
    expect(mergeDayMeal({ meal_suggestion: '- **Almoço:** arroz\n- **Jantar:** massa', meal_macros: null }, diaInteiro('sopa'))).toEqual(misto);
  });

  it('os totais são os do dia que fica', () => {
    const atual = { meal_suggestion: 'Almoço: arroz\nCeia: chá', meal_macros: { items: [{ tipo: 'almoco', texto: 'arroz' }, { tipo: 'ceia', texto: 'chá' }], kcal: 1900 } };
    // Nenhuma das antigas sobra: os da proposta.
    expect(mergeDayMeal({ meal_suggestion: 'Almoço: arroz', meal_macros: null }, diaInteiro('sopa'))).toEqual(diaInteiro('sopa'));
    // A mesma refeição outra vez: nada muda, e os totais ficam.
    expect(mergeDayMeal(atual, diaInteiro('arroz'))).toEqual(atual);
  });

  it('só troca o dia inteiro quando não se sabe de que refeição se trata', () => {
    const atual = { meal_suggestion: 'x', meal_macros: { items: [{ tipo: 'almoco', texto: 'arroz' }], kcal: 1900 } };
    const semNome = { meal_suggestion: 'Come leve o dia todo', meal_macros: null };
    expect(mergeDayMeal(atual, semNome)).toEqual(semNome);
    const tipoNovo = { meal_suggestion: 'x', meal_macros: { items: [{ tipo: 'brunch', texto: 'ovos' }], kcal: null } };
    expect(mergeDayMeal(atual, tipoNovo)).toEqual(tipoNovo);
    const dois = { meal_suggestion: 'Almoço: sopa\nJantar: peixe', meal_macros: null };
    expect(mergeDayMeal(semNome, dois)).toEqual(dois);
    // Uma refeição só por cima de um texto sem nomes: o texto fica, para a Carol o ler.
    expect(mergeDayMeal(semNome, jantar)).toEqual({ meal_suggestion: 'Come leve o dia todo\nJantar: peixe', meal_macros: null });
  });

  it('num dia sem refeições entra tal e qual', () => {
    expect(mergeDayMeal(null, jantar)).toEqual(jantar);
  });

  it.each([
    'Almoço: arroz\nJantar: massa', 'Arroz ao almoço e massa ao jantar', '- **Almoço:** arroz', 'Lanche da tarde: fruta\nLanche: pão', 'Pequeno-almoço: ovos\n\nCeia: chá',
  ])('repetir dá o mesmo, também sobre um texto antigo: %s', (texto) => {
    for (const nova of [jantar, mergeSingleMeal(null, 'lanche', 'iogurte'), mergeSingleMeal(null, 'jantar', 'sobras do Almoço: arroz')]) {
      const uma = mergeDayMeal({ meal_suggestion: texto, meal_macros: null }, nova);
      expect(mergeDayMeal(uma, nova)).toEqual(uma);
    }
  });

  it('uma refeição parecida com a que lá está troca-a', () => {
    expect(mergeDayMeal({ meal_suggestion: 'Jantar: peixe com arroz', meal_macros: null }, jantar).meal_suggestion).toBe('Jantar: peixe');
  });
});

describe('mealIntoDay', () => {
  const D = '2026-12-14';

  it('entra no treino do dia, antes do descanso e nunca num cancelado', () => {
    const treino = corrida(D);
    expect(mealIntoDay([{ id: 'f', planned_date: D, kind: 'descanso', status: 'pendente' }, treino], D, refeicao(D, diaInteiro('sopa'))).target).toBe(treino);
    expect(mealIntoDay([corrida(D, { status: 'cancelado' })], D, refeicao(D, diaInteiro('sopa'))).target).toBeNull();
    expect(mealIntoDay([], D, refeicao(D, diaInteiro('sopa'))).target).toBeNull();
  });

  it('um treino feito noutro dia não leva a refeição com ele', () => {
    const adiantado = corrida(D, { status: 'concluido', actual_date: '2026-12-13' });
    expect(mealIntoDay([adiantado], D, refeicao(D, diaInteiro('sopa'))).target).toBeNull();
  });

  it('com refeições antigas noutro item do dia, a app lê as novas', () => {
    const velho = corrida(D, { id: 'velho', status: 'cancelado', created_at: '2026-12-20', ...diaInteiro('velha') });
    const vivo = corrida(D, { id: 'vivo', kind: 'ginasio' });
    const nova = refeicao(D, diaInteiro('nova'));
    const { target, meal, clear } = mealIntoDay([velho, vivo], D, nova);
    expect(target).toBe(vivo);
    const depois = [velho, { ...vivo, ...meal }].map((i) => (clear.includes(i.id) ? { ...i, meal_suggestion: null, meal_macros: null } : i));
    expect(mealsForDay(depois).meals.map((m) => m.texto)).toEqual(['nova']);
  });
});

describe('placeMeals', () => {
  const onde = (r) => [...r.hostOf.entries()];
  const limites = (r) => Object.fromEntries(r.limits);

  it('nada por baixo: null', () => {
    expect(placeMeals(deRefeicoes('m', '2026-12-20', '2026-12-22'), [plano('t', '2026-12-01', '2026-12-19')])).toBeNull();
  });

  it('dentro do plano não mexe nos limites', () => {
    const r = placeMeals(deRefeicoes('m', '2026-12-10', '2026-12-12'), [plano('t', '2026-12-01', '2026-12-19', { race_id: 'r' })]);
    expect(onde(r)).toEqual([['2026-12-10', 't'], ['2026-12-12', 't']]);
    expect(limites(r)).toEqual({});
  });

  it('estica só até ao dia preciso, e nunca para lá da prova', () => {
    const m = deRefeicoes('m', '2026-12-10', '2026-12-25', ['2026-12-10', '2026-12-15', '2026-12-22']);
    const semProva = placeMeals(m, [plano('t', '2026-12-12', '2026-12-19')]);
    expect(limites(semProva)).toEqual({ t: { period_start: '2026-12-10', period_end: '2026-12-22' } });
    const comProva = placeMeals(m, [plano('t', '2026-12-12', '2026-12-19', { race_id: 'r' })]);
    expect(onde(comProva)).toEqual([['2026-12-10', 't'], ['2026-12-15', 't'], ['2026-12-22', null]]);
    expect(limites(comProva)).toEqual({ t: { period_start: '2026-12-10', period_end: '2026-12-19' } });
  });

  it('entre dois planos não os deixa sobrepostos, nem por cima de um de refeições que já lá esteja', () => {
    const m = deRefeicoes('m', '2026-12-05', '2026-12-25', ['2026-12-05', '2026-12-12', '2026-12-25']);
    const planos = [plano('a', '2026-12-01', '2026-12-08', { race_id: 'r' }), plano('b', '2026-12-20', '2026-12-30')];
    expect(limites(placeMeals(m, planos))).toEqual({ b: { period_start: '2026-12-12', period_end: '2026-12-30' } });
    const r = placeMeals(m, [plano('a', '2026-12-01', '2026-12-08'), planos[1], deRefeicoes('outro', '2026-12-14', '2026-12-15')]);
    expect(onde(r)).toEqual([['2026-12-05', 'a'], ['2026-12-12', 'outro'], ['2026-12-25', 'b']]);
    expect(limites(r)).toEqual({ outro: { period_start: '2026-12-12', period_end: '2026-12-15' } });
  });
});

it('splitMeals separa o que fica dentro e fora do plano de treino', () => {
  const r = splitMeals(['2026-12-10', '2026-12-14', '2026-12-20', '2026-12-21'].map((d) => refeicao(d)), '2026-12-14', '2026-12-20');
  expect(Object.values(r).map((l) => l.length)).toEqual([2, 1, 1]);
});

/* O Início, O plano e o Calendário leem os itens do dia por aqui. */
describe('um dia com treino e refeições continua a ser um dia de treino', () => {
  const D = '2026-12-14';
  const nova = refeicao(D, diaInteiro('sopa'));
  const juntar = (items) => {
    const { target, meal, clear } = mealIntoDay(items, D, nova);
    const resto = items.map((i) => (i === target ? { ...i, ...meal } : i)).map((i) => (clear.includes(i.id) ? { ...i, meal_suggestion: null, meal_macros: null } : i));
    return target ? resto : [...resto, { ...nova, ...meal }];
  };

  it.each([['por fazer', { status: 'pendente' }], ['feito', { status: 'concluido', actual_date: D }]])('treino %s: o título, o estado e o «Registar» ficam iguais, e as refeições aparecem', (_n, over) => {
    const antes = [corrida(D, over)];
    const depois = juntar(antes);
    expect(depois).toHaveLength(1);
    expect(dayTitle(depois)).toBe(dayTitle(antes));
    expect(dayStatus({ dateISO: D, items: depois }, D)).toEqual(dayStatus({ dateISO: D, items: antes }, D));
    expect(pendingSession({ dateISO: D, items: depois }, D)?.id).toBe(pendingSession({ dateISO: D, items: antes }, D)?.id);
    expect(mealsForDay(depois).meals.map((m) => m.texto)).toEqual(['sopa']);
  });

  it('um treino cancelado continua a dizer-se cancelado, com as refeições', () => {
    const antes = [corrida(D, { status: 'cancelado' })];
    const depois = juntar(antes);
    expect(dayTitle(depois)).toBe(dayTitle(antes));
    expect(dayStatus({ dateISO: D, items: depois }, D).label).toBe('Cancelado');
    expect(mealsForDay(depois).meals.map((m) => m.texto)).toEqual(['sopa']);
  });

  it('um descanso marcado continua a ser um descanso', () => {
    expect(dayTitle(juntar([{ id: 'f', planned_date: D, kind: 'descanso', status: 'pendente' }]))).toBe('Descanso');
  });
});
