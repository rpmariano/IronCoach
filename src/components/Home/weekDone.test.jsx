import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAppStore } from '../../store';
import { weekDone, weekDoneLine, wasWeekCelebrated } from './weekDone';
import WeekDoneRibbon from './WeekDoneRibbon';
import { expectCarolVoice } from '../../test/carolVoice';
import { lisbonParts } from '../../utils/carolWelcome';

/* A semana cumprida: a semana do PLANO (a do "semana N de M"), todos os
   treinos dela concluídos, pelo menos dois. CAROL.md: uma frase. */

const plan = { id: 'p1', status: 'aceite', period_start: '2026-09-14', period_end: '2026-10-11' };
const item = (id, planned_date, o = {}) => ({ id, plan_id: 'p1', planned_date, kind: 'corrida', status: 'concluido', ...o });

describe('weekDone', () => {
  // Revisão de 2026-09-26: um plano de recuperação já aceite para depois da
  // prova não "escreve" os dias que o plano da prova ainda não escreveu.
  it('com um plano seguinte já aceite no mesmo bloco, a semana só fecha quando o plano dela está escrito', () => {
    const planoProva = { id: 'A', status: 'aceite', race_id: 'r', period_start: '2026-09-21', period_end: '2026-10-04' };
    const recuperacao = { id: 'B', status: 'aceite', period_start: '2026-10-05', period_end: '2026-10-11' };
    const doA = (id, d, o = {}) => ({ id, plan_id: 'A', planned_date: d, kind: 'corrida', status: 'concluido', ...o });
    const items = [
      doA('a1', '2026-09-21'), doA('a2', '2026-09-23'), doA('a3', '2026-09-25'),
      doA('prova', '2026-10-04', { training_type: 'prova', status: 'pendente' }),
      { id: 'b1', plan_id: 'B', planned_date: '2026-10-06', kind: 'corrida', status: 'pendente' },
    ];
    // Sábado 26: sábado e domingo ainda por escrever no plano da prova.
    expect(weekDone({ plans: [planoProva, recuperacao], planItems: items, today: '2026-09-26' })).toBeNull();
    // Com a tranche escrita até domingo (um descanso no dia 27), fecha.
    const escrita = [...items, doA('d27', '2026-09-27', { kind: 'descanso', status: 'pendente' })];
    expect(weekDone({ plans: [planoProva, recuperacao], planItems: escrita, today: '2026-09-26' })).toMatchObject({ week: 1, count: 3 });
  });

  it('a semana 1 com os três treinos feitos: cumprida', () => {
    const items = [item('a', '2026-09-14'), item('b', '2026-09-16', { kind: 'ginasio' }), item('c', '2026-09-18'), item('r', '2026-09-15', { kind: 'descanso', status: 'pendente' })];
    const d = weekDone({ plans: [plan], planItems: items, today: '2026-09-19' });
    expect(d).toMatchObject({ week: 1, count: 3, weekStart: '2026-09-14' });
    expect(d.days.map((x) => x.state)).toEqual(['done', 'rest', 'done', 'rest', 'done', 'rest', 'rest']);
    expect(d.days[5]).toMatchObject({ dateISO: '2026-09-19', isToday: true, initial: 'S' });
  });

  it('um treino por fazer: ainda não', () => {
    const items = [item('a', '2026-09-14'), item('b', '2026-09-18', { status: 'pendente' })];
    expect(weekDone({ plans: [plan], planItems: items, today: '2026-09-19' })).toBeNull();
  });

  it('os cancelados não contam, mas um treino sozinho não faz semana', () => {
    const items = [item('a', '2026-09-14'), item('b', '2026-09-18', { status: 'cancelado' })];
    expect(weekDone({ plans: [plan], planItems: items, today: '2026-09-19' })).toBeNull();
  });

  it('conta pela semana de segunda a domingo, a de O plano; e pelo dia em que foi feito', () => {
    // Semana 2 do plano: 21 a 27. O treino de dia 20 feito a 21 conta na semana 2.
    const items = [item('a', '2026-09-20', { actual_date: '2026-09-21' }), item('b', '2026-09-23'), item('c', '2026-09-14')];
    const d = weekDone({ plans: [plan], planItems: items, today: '2026-09-24' });
    expect(d).toMatchObject({ week: 2, count: 2, weekStart: '2026-09-21' });
  });

  it('um plano só proposto não conta', () => {
    const items = [item('a', '2026-09-14'), item('b', '2026-09-16')];
    expect(weekDone({ plans: [{ ...plan, status: 'proposto' }], planItems: items, today: '2026-09-19' })).toBeNull();
  });
});

/* Pedido 2026-09-26: cumprida só quando a semana já não pode ganhar
   treinos, e a prova não é um treino. O plano de uma prova vai até ao dia
   dela, e os treinos entram por tranches (coach-chat). No código antigo, a
   semana de quarta a terça era celebrada no domingo, com a tranche escrita
   só até lá, e a prova contava como «três treinos». */
describe('weekDone — só com a semana toda escrita (o último dia decidido, ou já passado)', () => {
  /* Plano para a prova de 15 nov, a começar na quarta, 16 set. Desde a 19.ª crítica (A1-7) a semana é de
     segunda a domingo, como em O plano: a semana 1 vai de quarta, 16, a domingo, 20. */
  const bloco = { id: 'b1', status: 'aceite', race_id: 'r1', period_start: '2026-09-16', period_end: '2026-11-15' };
  const doBloco = (id, d, o = {}) => item(id, d, { plan_id: 'b1', ...o });
  // A primeira tranche: quarta e sexta — e o dia da prova, que o servidor põe logo. Sábado e domingo por planear.
  const provaLonge = doBloco('prova', '2026-11-15', { training_type: 'prova', status: 'pendente' });
  const tranche1 = [doBloco('a', '2026-09-16'), doBloco('b', '2026-09-18', { kind: 'ginasio' }), provaLonge];
  // A seguinte, escrita no sábado: sábado feito, domingo por fazer, e a semana 2.
  const tranche2 = (domingo = 'pendente') => [
    doBloco('c', '2026-09-19'),
    doBloco('e', '2026-09-20', { kind: 'ginasio', status: domingo }),
    doBloco('f', '2026-09-22', { status: 'pendente' }),
  ];

  it('o caso do relato: tranche escrita só até sexta, tudo feito — sexta e sábado não a dão por cumprida', () => {
    for (const today of ['2026-09-18', '2026-09-19']) {
      expect(weekDone({ plans: [bloco], planItems: tranche1, today }), today).toBeNull();
    }
  });

  // O último dia sozinho não fecha a semana: com o domingo «Por planear», a fita não aparece.
  it('dos dois lados da meia-noite (hora de Lisboa), de sábado a segunda: o domingo «Por planear» não fecha a semana', () => {
    const em = (instante, items = tranche1) => weekDone({ plans: [bloco], planItems: items, today: lisbonParts(new Date(instante)).date });
    for (const instante of [
      '2026-09-18T22:59:00Z', // sexta, 23:59
      '2026-09-18T23:01:00Z', // sábado, 00:01
      '2026-09-19T22:59:00Z', // sábado, 23:59
      '2026-09-19T23:01:00Z', // domingo, 00:01 — o último dia da semana 1, por planear
      '2026-09-20T22:59:00Z', // domingo, 23:59
      '2026-09-20T23:01:00Z', // segunda, 00:01 — já é a semana 2, sem nada feito
    ]) expect(em(instante), instante).toBeNull();
    // O domingo decidido (um descanso escrito pela Carol na tranche de sábado): fecha.
    const domingoDescanso = [...tranche1, doBloco('c', '2026-09-19'), doBloco('e', '2026-09-20', { kind: 'descanso', status: 'pendente' })];
    expect(em('2026-09-18T23:01:00Z', domingoDescanso)).toMatchObject({ week: 1, count: 3, prova: null });
    const domingo = em('2026-09-19T23:01:00Z', domingoDescanso);
    expect(domingo).toMatchObject({ week: 1, count: 3, weekStart: '2026-09-16' });
    expect(weekDoneLine(domingo)).toBe('Semana 1 cumprida. Três treinos, três feitos.');
    expect(em('2026-09-20T23:01:00Z', domingoDescanso)).toBeNull(); // segunda: a semana 2 ainda não tem nada feito
  });

  it('o domingo «Por planear» que recebe um treino nesse dia: a fita não aparece antes de ele estar feito', () => {
    const comSabado = [...tranche1, doBloco('c', '2026-09-19')];
    expect(weekDone({ plans: [bloco], planItems: comSabado, today: '2026-09-20' })).toBeNull();
    const comDomingo = [...comSabado, doBloco('e', '2026-09-20', { status: 'pendente' })];
    expect(weekDone({ plans: [bloco], planItems: comDomingo, today: '2026-09-20' })).toBeNull();
    const feito = [...comSabado, doBloco('e', '2026-09-20')];
    expect(weekDone({ plans: [bloco], planItems: feito, today: '2026-09-20' })).toMatchObject({ week: 1, count: 4 });
  });

  it('chega a tranche seguinte com os dois dias que faltavam: cumpre-se quando os dois estão feitos', () => {
    expect(weekDone({ plans: [bloco], planItems: [...tranche1, ...tranche2()], today: '2026-09-19' })).toBeNull();
    const d = weekDone({ plans: [bloco], planItems: [...tranche1, ...tranche2('concluido')], today: '2026-09-20' });
    expect(d).toMatchObject({ week: 1, count: 4, weekStart: '2026-09-16' });
    expect(weekDoneLine(d)).toBe('Semana 1 cumprida. Quatro treinos, quatro feitos.');
    // A fita mostra a semana de segunda a domingo; a segunda e a terça, antes do arranque, são descanso.
    expect(d.days.map((x) => x.dateISO)[0]).toBe('2026-09-14');
  });

  it('com a semana toda escrita, os dias vazios são descanso: cumpre-se antes do fim', () => {
    // A tranche 2 sem o domingo (descanso): sábado feito, e já está escrita até terça.
    const semDomingo = tranche2().filter((i) => i.id !== 'e');
    expect(weekDone({ plans: [bloco], planItems: [...tranche1, ...semDomingo], today: '2026-09-19' })).toMatchObject({ week: 1, count: 3 });
  });

  it('um plano sem prova escreve-se inteiro: acaba no domingo, e no domingo, com tudo feito, está cumprido', () => {
    const micro = { id: 'm1', status: 'aceite', period_start: '2026-09-16', period_end: '2026-09-20' };
    const items = [...tranche1.filter((i) => i.id !== 'prova'), doBloco('c', '2026-09-20')].map((i) => ({ ...i, plan_id: 'm1' }));
    expect(weekDone({ plans: [micro], planItems: items, today: '2026-09-20' })).toMatchObject({ week: 1, count: 3 });
  });
});

describe('weekDone — a semana da prova', () => {
  // Plano de quarta, 16, até à prova, no sábado, 26: a semana 2 (23 a 29) acaba na prova.
  const bloco = { id: 'p2', status: 'aceite', race_id: 'r2', period_start: '2026-09-16', period_end: '2026-09-26' };
  const doBloco = (id, d, o = {}) => item(id, d, { plan_id: 'p2', ...o });
  const semana = (provaStatus) => [
    doBloco('a', '2026-09-23'),
    doBloco('b', '2026-09-24', { kind: 'ginasio' }),
    doBloco('r', '2026-09-26', { training_type: 'prova', target_distance_km: 21.0975, status: provaStatus }),
  ];

  it('dia a dia até à prova: nada; com a prova feita, a frase é da prova, e ela não conta como treino', () => {
    for (const today of ['2026-09-23', '2026-09-24', '2026-09-25', '2026-09-26']) {
      expect(weekDone({ plans: [bloco], planItems: semana('pendente'), today }), today).toBeNull();
    }
    const d = weekDone({ plans: [bloco], planItems: semana('concluido'), today: '2026-09-26' });
    expect(d).toMatchObject({ week: 2, count: 2, prova: 'fim' });
    expect(d.days.find((x) => x.dateISO === '2026-09-26').state).toBe('done');
    const frase = weekDoneLine(d);
    expect(frase).toBe('Semana 2 cumprida, com a prova no fim.');
    expectCarolVoice(frase);
  });

  /* Revisão do bloco B (weekDone.js:93): um plano só de refeições aceite a partir de domingo juntava-se ao bloco
     (computeAcceptedWindow), a semana passava a acabar no domingo, e a da prova nunca se dava por cumprida. Só
     os planos de treino contam. */
  it('prova no sábado e um plano só de refeições a partir de domingo: no dia da prova, cumprida', () => {
    const refeicoes = { id: 'mr', status: 'aceite', period_start: '2026-09-27', period_end: '2026-10-03' };
    const comida = ['2026-09-27', '2026-09-28'].map((d, n) => ({ id: `m${n}`, plan_id: 'mr', planned_date: d, kind: 'descanso', categories: ['so-refeicoes'], meal_suggestion: 'Arroz', status: 'pendente' }));
    const d = weekDone({ plans: [bloco, refeicoes], planItems: [...semana('concluido'), ...comida], today: '2026-09-26' });
    expect(d).toMatchObject({ week: 2, count: 2, prova: 'fim' });
    // Com a prova por fazer, nada (o caminho de sempre).
    expect(weekDone({ plans: [bloco, refeicoes], planItems: [...semana('pendente'), ...comida], today: '2026-09-26' })).toBeNull();
  });

  it('um plano seguinte de treino continua a contar: a semana fecha só quando ele a escreve', () => {
    const seguinte = { id: 'tr', status: 'aceite', period_start: '2026-09-27', period_end: '2026-10-03' };
    const treinoSeguinte = { id: 't1', plan_id: 'tr', planned_date: '2026-09-29', kind: 'corrida', status: 'pendente' };
    expect(weekDone({ plans: [bloco, seguinte], planItems: [...semana('concluido'), treinoSeguinte], today: '2026-09-26' })).toBeNull();
  });

  it('a prova com um só treino na semana chega; a prova sozinha, não', () => {
    const [a, , r] = semana('concluido');
    expect(weekDone({ plans: [bloco], planItems: [a, r], today: '2026-09-26' })).toMatchObject({ count: 1, prova: 'fim' });
    expect(weekDone({ plans: [bloco], planItems: [r], today: '2026-09-26' })).toBeNull();
  });

  it('uma prova B no último dia de uma semana a meio do bloco: no dia dela, a prova decide o dia', () => {
    // O bloco da prova de 15 nov; a semana 1 vai de quarta, 16, a domingo, 20, e a tranche só está escrita até sexta.
    const longo = { id: 'b1', status: 'aceite', race_id: 'r1', period_start: '2026-09-16', period_end: '2026-11-15' };
    const doLongo = (id, d, o = {}) => item(id, d, { plan_id: 'b1', ...o });
    const semana = (provaStatus) => [
      doLongo('a', '2026-09-16'), doLongo('b', '2026-09-18', { kind: 'ginasio' }),
      doLongo('b-race', '2026-09-20', { training_type: 'prova', status: provaStatus }),
      doLongo('prova', '2026-11-15', { training_type: 'prova', status: 'pendente' }),
    ];
    expect(weekDone({ plans: [longo], planItems: semana('concluido'), today: '2026-09-19' })).toBeNull();
    expect(weekDone({ plans: [longo], planItems: semana('pendente'), today: '2026-09-20' })).toBeNull();
    const d = weekDone({ plans: [longo], planItems: semana('concluido'), today: '2026-09-20' });
    expect(d).toMatchObject({ week: 1, count: 2, prova: 'fim' });
    expect(weekDoneLine(d)).toBe('Semana 1 cumprida, com a prova no fim.');
  });

  it('uma prova a meio da semana, com treino depois dela: «pelo meio»', () => {
    const items = [item('a', '2026-09-21'), item('r', '2026-09-23', { training_type: 'prova' }), item('c', '2026-09-26')];
    const d = weekDone({ plans: [plan], planItems: items, today: '2026-09-26' });
    expect(d).toMatchObject({ week: 2, count: 2, prova: 'meio' });
    expect(weekDoneLine(d)).toBe('Semana 2 cumprida, com a prova pelo meio.');
  });
});

describe('weekDoneLine', () => {
  it('uma frase, o número por extenso, sem exclamação', () => {
    expect(weekDoneLine({ week: 6, count: 5 })).toBe('Semana 6 cumprida. Cinco treinos, cinco feitos.');
    expect(weekDoneLine({ week: 2, count: 12 })).toBe('Semana 2 cumprida. 12 treinos, 12 feitos.');
    for (const f of [weekDoneLine({ week: 6, count: 5 }), weekDoneLine({ week: 3, count: 2, prova: 'meio' })]) expectCarolVoice(f);
  });
});

/* Visto noutro dispositivo (ação 5.1): a impressão 'moment:weekdone:<semana>'
   lida do servidor conta como visto, mesmo sem a marca local. */
describe('wasWeekCelebrated', () => {
  const semStorage = { getItem: () => null, setItem: () => {} };

  it('a impressão desta semana conta como visto; outra semana ou nenhuma, não', () => {
    expect(wasWeekCelebrated('u1', '2026-09-14', new Set(['moment:weekdone:2026-09-14']), semStorage)).toBe(true);
    expect(wasWeekCelebrated('u1', '2026-09-14', new Set(['moment:weekdone:2026-09-07']), semStorage)).toBe(false);
    expect(wasWeekCelebrated('u1', '2026-09-14', null, semStorage)).toBe(false);
  });
});

describe('WeekDoneRibbon', () => {
  const done = weekDone({ plans: [plan], planItems: [item('a', '2026-09-14'), item('b', '2026-09-16')], today: '2026-09-19' });
  let logImpression;
  beforeEach(() => {
    window.localStorage.clear();
    logImpression = vi.fn();
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, welcomeGate: 'clear', logImpression, impressionShown: new Set() });
  });

  it('celebrada noutro dispositivo: fica só lá, sem momento nem nova impressão', () => {
    useAppStore.setState({ impressionShown: new Set(['moment:weekdone:2026-09-14']) });
    render(<WeekDoneRibbon done={done} />);
    expect(screen.getByTestId('week-done')).not.toHaveAttribute('data-celebrate');
    expect(screen.getByText('Semana 1 cumprida. Dois treinos, dois feitos.')).toBeInTheDocument();
    expect(logImpression).not.toHaveBeenCalled();
  });

  it('a primeira vez é o momento; da segunda, fica só lá', () => {
    const { unmount } = render(<WeekDoneRibbon done={done} />);
    expect(screen.getByTestId('week-done')).toHaveAttribute('data-celebrate', 'true');
    expect(screen.getByText('Semana 1 cumprida. Dois treinos, dois feitos.')).toBeInTheDocument();
    // 11.ª crítica: só a frase; os sete dias estão na faixa da semana, logo acima.
    expect(screen.getByTestId('week-done').textContent).toBe('Semana 1 cumprida. Dois treinos, dois feitos.');
    expect(screen.queryByRole('list')).toBeNull();
    // O momento fica em coach_impressions (ação 5.1): a chave da semana, sem título.
    expect(logImpression).toHaveBeenCalledWith({ kind: 'moment', key: 'weekdone:2026-09-14', title: null });
    unmount();
    render(<WeekDoneRibbon done={done} />);
    expect(screen.getByTestId('week-done')).not.toHaveAttribute('data-celebrate');
    expect(logImpression).toHaveBeenCalledTimes(1);
  });
});
