import { describe, it, expect } from 'vitest';
import { planChainHasGap } from './planContinuation';

/* A cadeia pelas mensagens (planContinuation.js): `dele` é uma mensagem do atleta, `dela` uma resposta (com a parte
   que promete), `plano` uma proposta. A ordem em que se escrevem é a do tempo. */
function historia(...passos) {
  const plans = []; const messages = [];
  passos.forEach((p, i) => {
    const created_at = new Date(Date.UTC(2026, 11, 24, 20, i)).toISOString();
    if (p.plano) plans.push({ id: p.plano, status: p.status || 'proposto', accepted_at: p.accepted_at || null, period_start: p.de, period_end: p.ate, race_id: 'r1', created_at });
    else messages.push({ role: p.dele ? 'user' : 'model', content: typeof p.dele === 'string' ? p.dele : 'Texto', created_at, plan_continuation: p.promete ? { from: p.promete, to: p.promete, part: 2, of: 7, until: '2027-02-06' } : null });
  });
  return [plans, messages];
}
const dele = { dele: true };
const dela = (promete) => ({ promete });
const p = (plano, de, over) => ({ plano, de, ...over });
const S1 = '2026-12-25'; const S2 = '2027-01-01'; const S3 = '2027-01-08'; const S4 = '2027-01-15';
const recusado = { status: 'recusado' };

describe('planChainHasGap', () => {
  it('a cadeia inteira por aceitar: a primeira pode, as outras só depois dela', () => {
    const h = historia(dele, p('p1', S1), dela(S2), p('p2', S2), dela(S3), p('p3', S3), dela());
    expect(planChainHasGap('p1', ...h)).toBe(false);
    expect(planChainHasGap('p2', ...h)).toBe(true);
    // Aceite a primeira: fundiu-se (a proposta apaga-se) ou ficou aceite.
    expect(planChainHasGap('p2', h[0].filter((x) => x.id !== 'p1'), h[1])).toBe(false);
    expect(planChainHasGap('p2', h[0].map((x) => (x.id === 'p1' ? { ...x, status: 'aceite' } : x)), h[1])).toBe(false);
  });

  it('o caso dele: a primeira proposta recusada, a parte 1 recusada no servidor', () => {
    const h = historia(dele, p('p0', S1, recusado), dela(S2), dele, dela(), dele, p('p1', S1, recusado), dela(S2), p('p2', S2), dela(S3), p('p3', S3), dela());
    expect(planChainHasGap('p2', ...h)).toBe(true);
    // A mesma história com a parte 1 já fundida: a proposta antiga, recusada por ele, não conta.
    expect(planChainHasGap('p2', h[0].filter((x) => x.id !== 'p1'), h[1])).toBe(false);
  });

  it('uma parte do meio recusada: nem a primeira se aceita', () => {
    const h = historia(dele, p('p1', S1), dela(S2), p('p2', S2, recusado), dela(S3), p('p3', S3), dela(S4), p('p4', S4), dela());
    expect(planChainHasGap('p1', ...h)).toBe(true);
    expect(planChainHasGap('p3', ...h)).toBe(true);
  });

  it('a parte 2 refeita (a anterior recusada pela nova): vale a última', () => {
    const h = historia(dele, p('p1', S1), dela(S2), p('p2', S2, recusado), dela(), p('p2b', S2), dela());
    expect(planChainHasGap('p1', ...h)).toBe(false);
    expect(planChainHasGap('p2b', h[0].filter((x) => x.id !== 'p1'), h[1])).toBe(false);
  });

  it('um plano novo que ele pediu, a começar no dia que uma cadeia antiga prometia: não é parte dela', () => {
    const h = historia(dele, p('p1', S1, recusado), dela(S2), dele, dela(), dele, p('novo', S2), dela());
    expect(planChainHasGap('novo', ...h)).toBe(false);
  });

  it('a parte 1 aceite, saiu, escreveu, aceitou-a outra vez: a parte 2 antiga recusada não é uma semana perdida', () => {
    const h = historia(dele, p('p1', S1), dela(S2), p('p2', S2, recusado), dela(), dele, dela(), p('p2b', S2), dela());
    expect(planChainHasGap('p1', ...h)).toBe(false);
    expect(planChainHasGap('p2b', ...h)).toBe(true);
    expect(planChainHasGap('p2b', h[0].filter((x) => x.id !== 'p1'), h[1])).toBe(false);
  });

  it('escrever a meio não esconde a semana que ele aceitou e o servidor de antes recusou', () => {
    const h = historia(dele, p('p1', S1, recusado), dela(S2), p('p2', S2, recusado), dela(), dele, p('p2b', S2), dela());
    expect(planChainHasGap('p2b', ...h)).toBe(true);
    // Com a semana 1 refeita e ainda por aceitar, aceita-se essa primeiro.
    const refeita = historia(dele, p('p1', S1, recusado), dela(S2), p('p2', S2, recusado), dela(), dele, p('p1b', S1), dela(S2), p('p2b', S2), dela());
    expect(planChainHasGap('p1b', ...refeita)).toBe(false);
    expect(planChainHasGap('p2b', ...refeita)).toBe(true);
  });

  it.each(['Aceitei o plano.', 'Recusei o plano.'])('depois de «%s», a cadeia antiga acabou: a semana 2 pedida de novo aceita-se', (fim) => {
    const h = historia(dele, p('p1', S1, recusado), dela(S2), p('p2', S2, recusado), dela(), { dele: fim }, dela(), dele, p('novo', S2), dela());
    expect(planChainHasGap('novo', ...h)).toBe(false);
  });

  it('a semana anterior da mesma prova por responder aceita-se primeiro, também sem promessa', () => {
    const h = historia(dele, p('p1', S1, { ate: '2026-12-31' }), dela(), dele, p('p2', S2, { ate: '2027-01-07' }), dela());
    expect(planChainHasGap('p1', ...h)).toBe(false);
    expect(planChainHasGap('p2', ...h)).toBe(true);
    expect(planChainHasGap('p2', h[0].map((x) => (x.id === 'p1' ? { ...x, race_id: 'r2' } : x)), h[1])).toBe(false);
  });

  it('um bloco que já esteve aceite e foi substituído não é uma semana perdida', () => {
    const h = historia(dele, p('p1', S1, { status: 'recusado', accepted_at: '2026-12-24T21:00:00Z' }), dela(S2), p('p2', S2), dela());
    expect(planChainHasGap('p2', ...h)).toBe(false);
  });

  it('sem mensagens, sem datas ou sem a proposta: não trava', () => {
    expect(planChainHasGap('p1', [{ id: 'p1', status: 'proposto', period_start: S1 }], [])).toBe(false);
    expect(planChainHasGap('x', ...historia(dele, p('p1', S1), dela()))).toBe(false);
    expect(planChainHasGap('p1', null, null)).toBe(false);
  });
});
