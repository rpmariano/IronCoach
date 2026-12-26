import { describe, expect, it } from 'vitest';
import { analyzeTechnique } from './analyze';
import { body, cena, DOWN_FIRST, ease, ID, mix, phase, POSE, shoot } from './simkit';

/* A medição contra um corpo em 3D filmado em perspetiva, onde se sabe a verdade. O critério é do Rui:
   nenhum «está bem» falso, e menos de 1 % de «a afinar» falsos nas filmagens dentro das regras.
   Por omissão correm 150 casos por movimento; antes de mexer nos limites ou nas contas:
   TECNICA_CASOS=1500 npx vitest run src/utils/technique/simkit.test.js */
const CASOS = Number(process.env.TECNICA_CASOS) || 150;
// Abaixo disto a diferença não se vê: graus, troncos (press_baixo) e segundos (tempo).
const conta = (id) => ({ press_baixo: 0.05, tempo: 0.1 })[id] ?? 2;

const analisa = (kind, poseAt, T, o = {}) => analyzeTechnique({ ...shoot(poseAt, { T, ...o }), exerciseId: ID[kind] });
const limpa = (kind, pose = {}, tempo = {}, o = {}) => {
  const df = DOWN_FIRST[kind];
  const ph = phase({ there: df ? 2.4 : 1, back: df ? 1 : 2.4, reps: 3, ...tempo });
  return analisa(kind, (t) => POSE[kind](pose)(ph(t)), ph.end + 0.6, o);
};
const diz = (r, status) => { expect(r.reason).toBeUndefined(); return r.measures.filter((m) => m.status === status).map((m) => m.id); };
const sementes = [97, 194, 291, 388, 485, 582];

describe.each(Object.keys(ID))('casos ao acaso: %s', (kind) => {
  it(`em ${CASOS} filmagens dentro das regras, não diz o que não é`, () => {
    const falsos = { bem: [], afinar: new Set() };
    let aceites = 0;
    for (let n = 1; n <= CASOS; n += 1) {
      const c = cena(kind, n * 7);
      const r = analyzeTechnique(c);
      if (r.ok) aceites += 1;
      (r.measures || []).forEach((m) => {
        const { mau, bom } = c.truth[m.id];
        if (m.status === 'bem' && bom > conta(m.id)) falsos.bem.push(`#${n} ${m.id} passa ${bom.toFixed(2)}`);
        if (m.status === 'afinar' && mau < 0) falsos.afinar.add(n);
      });
    }
    expect(falsos.bem).toEqual([]);
    expect(falsos.afinar.size).toBeLessThan(Math.max(2, CASOS / 100));
    expect(aceites / CASOS).toBeGreaterThan(0.8);
  }, 120000);

  it('mais de lado do que a regra: ou recusa, ou continua certo', () => {
    let errados = 0;
    for (let n = 1; n <= CASOS / 3; n += 1) {
      const c = cena(kind, n * 7, { yaw: [25, 45] });
      const r = analyzeTechnique(c);
      errados += (r.measures || []).some((m) => m.status === 'bem' && c.truth[m.id].bom > conta(m.id)) ? 1 : 0;
    }
    expect(errados).toBe(0);
  }, 120000);
});

describe('o que uma pessoa sozinha faz antes e depois da série', () => {
  it('apanhar e pousar os halteres não é balançar o tronco', () => {
    const ph = phase({ lead: 3, there: 1, back: 2, hold: 0.1, rest: 0.2, reps: 3 });
    const poseAt = (t) => {
      const b = Math.max(t < 2 ? 1 - ease((t - 0.6) / 1.2) : 0, t > ph.end + 0.5 ? ease((t - ph.end - 0.5) / 1.2) : 0);
      return b ? { trunk: 75 * b, shank: 15 * b, thigh: 88 - 40 * b, arm: { fwd: 0, flex: 8 } } : POSE.curl()(ph(t));
    };
    sementes.forEach((seed) => {
      const r = analisa('curl', poseAt, ph.end + 2.1, { seed });
      expect(diz(r, 'afinar')).toEqual([]);
      expect(r.reps).toBe(3);
    });
  });

  it.each([3, 4])('press com os halteres trazidos de baixo: conta as %i repetições', (reps) => {
    const ph = phase({ lead: 1.8, there: 1, back: 1.9, hold: 0.1, rest: 0.2, reps });
    const poseAt = (t) => {
      const g = t < 1.8 ? ease((t - 0.6) / 1) : 1 - ease((t - ph.end - 0.2) / 1);
      return g < 1 ? { trunk: 0, thigh: 88, shank: 0, arm: { fwd: 25 * g, flex: 5 + 130 * g } } : POSE.press()(ph(t));
    };
    sementes.forEach((seed) => {
      const r = analisa('press', poseAt, Math.min(15, ph.end + 1.8), { seed });
      expect(r).toMatchObject({ ok: true, reps });
      expect(diz(r, 'afinar')).toEqual([]);
    });
  });

  it.each(Object.keys(ID))('andar até ao sítio e voltar, com o telemóvel parado: %s', (kind) => {
    const df = DOWN_FIRST[kind];
    const ph = phase({ lead: 2.4, there: df ? 2.2 : 1, back: df ? 1 : 2.2, reps: 3 });
    const T = Math.min(15, ph.end + 2);
    const fora = (t) => { if (t < 1.8) return 1 - t / 1.8; return t > ph.end + 0.4 ? Math.min(1, (t - ph.end - 0.4) / 1.6) : 0; };
    const passo = (t) => { const s = Math.abs(Math.sin(t * 5.6)); return { ...POSE[kind]()(0), trunk: 5, shank: -20 * s, thigh: 90 - 25 * s }; };
    const r = analisa(kind, (t) => (fora(t) ? passo(t) : POSE[kind]()(ph(t))), T, { offset: (t) => [0.9 * fora(t), 0, fora(t)], turn: (t) => (fora(t) ? 60 : 0) });
    expect(r.ok).toBe(true);
    expect(diz(r, 'afinar')).toEqual([]);
  });
});

describe('uma posição sempre errada nunca está bem', () => {
  it.each([
    ['curl', { trunk0: -30, trunk1: -30 }, 'curl_tronco'],
    ['curl', { fwd0: 35, fwd1: 37 }, 'curl_cotovelo'],
    ['press', { back0: 30, back1: 31 }, 'press_tronco'],
    ['squat', { heel0: 20, heel: 20 }, 'agachamento_calcanhar'],
  ])('%s %o', (kind, pose, id) => {
    sementes.forEach((seed) => {
      const r = limpa(kind, pose, {}, { seed });
      if (r.ok) expect(diz(r, 'bem')).not.toContain(id);
    });
  });
});

describe('a descida e o que está tapado', () => {
  it.each([0.05, 0.3, 1])('press com a câmara a %s m, a descer em 2,0 s: não manda contar até 2', (h) => {
    [40, 50].forEach((elev0) => sementes.forEach((seed) => {
      const r = limpa('press', { elev0 }, { back: 2 }, { seed, cam: { h } });
      if (r.ok) expect(diz(r, 'afinar')).not.toContain('tempo');
    }));
  });

  it('uma descida de 1,2 s continua a ser depressa demais', () => {
    ['curl', 'press'].forEach((kind) => expect(diz(limpa(kind, {}, { back: 1.2 }), 'afinar')).toContain('tempo'));
    ['squat', 'hinge'].forEach((kind) => expect(diz(limpa(kind, {}, { there: 1.2 }), 'afinar')).toContain('tempo'));
  });

  it.each([['hip', 30], ['hip', 20], ['knee', 30], ['knee', 20]])('agachamento fundo, com %s tapado abaixo de %i°: não manda descer mais', (joint, abaixo) => {
    const ph = phase({ there: 2.2, back: 1.1, hold: 0.1, rest: 1.2, reps: 3 });
    const poseAt = (t) => POSE.squat({ depth: -5 })(ph(t));
    sementes.forEach((seed) => {
      const r = analisa('squat', poseAt, ph.end + 0.5, { seed, hide: (name, t) => name === joint && poseAt(t).thigh < abaixo });
      if (r.ok) expect(diz(r, 'afinar')).toEqual([]);
    });
  });
});

// A verdade de cada filmagem do press está na pose: 40° deixa a mão ao nível do ombro, 100° a 0,6 troncos acima.
describe('o lado de lá, que de perfil se vê mal', () => {
  const press = (pose, seed, hide, o = {}) => {
    const ph = phase({ there: 1, back: 2.4, reps: 3 });
    const poseAt = (t) => POSE.press(pose)(ph(t));
    const mao = (t) => { const j = body(poseAt(t))[-1]; return (j.wrist[1] - j.shoulder[1]) / 0.5; };
    return analisa('press', poseAt, ph.end + 0.6, { seed, hide: (name, t, lado) => lado === -1 && hide(name, mao(t)), ...o });
  };
  const TAPADA = [
    ['abaixo de 0,3 troncos', (name, h) => name === 'wrist' && h < 0.3],
    ['abaixo de 0,5 troncos', (name, h) => name === 'wrist' && h < 0.5],
    ['abaixo de 0,8 troncos', (name, h) => name === 'wrist' && h < 0.8],
    ['sempre', (name) => name === 'wrist'],
  ];

  it.each(TAPADA)('press certo, com a mão de lá por ver %s: não manda descer mais', (_, hide) => {
    [30, 40, 50].forEach((elev0) => [-15, 0, 15].forEach((yaw) => sementes.forEach((seed) => {
      const r = press({ elev0 }, seed, hide, { cam: { yaw } });
      expect(r.ok).toBe(true);
      expect(diz(r, 'afinar')).not.toContain('press_baixo');
    })));
  });

  it.each(TAPADA)('press que para muito acima dos ombros, com a mão de lá por ver %s: diz para descer', (_, hide) => {
    sementes.forEach((seed) => expect(diz(press({ elev0: 110 }, seed, hide), 'afinar')).toContain('press_baixo'));
  });

  it('sem a mão nem o ombro de lá, diz que não deu para ver', () => {
    const r = press({}, 97, (name) => name === 'wrist' || name === 'shoulder');
    expect(diz(r, 'nao_vi')).toEqual(['press_baixo']);
  });

  it.each(Object.keys(ID))('%s: sem o ombro de lá, a 40° do perfil continua a pedir para se virar', (kind) => {
    [40, -40].forEach((yaw) => expect(limpa(kind, {}, {}, { cam: { yaw }, hide: (name, t, lado) => lado === -1 && name === 'shoulder' })).toMatchObject({ ok: false, reason: 'de_lado' }));
    expect(limpa(kind, {}, {}, { hide: (name, t, lado) => lado === -1 && name === 'shoulder' }).ok).toBe(true);
  });

  it.each(Object.keys(ID))('%s: sem ombro nem anca de lá, não diz que está bem', (kind) => {
    const r = limpa(kind, {}, {}, { hide: (name, t, lado) => lado === -1 && (name === 'shoulder' || name === 'hip') });
    expect(diz(r, 'bem')).toEqual([]);
  });

  it.each(Object.keys(ID))('%s: os lados trocados por umas imagens não inventam nada', (kind) => {
    const what = [['bracos'], ['pernas'], ['bracos', 'pernas']];
    // Com a câmara baixa, as duas mãos do press veem-se a alturas muito diferentes: cada troca parecia uma repetição.
    sementes.forEach((seed, k) => [1.2, 1.6, 2, 2.4].forEach((first) => {
      const swap = (t) => ([0, 1.9, 3.8, 5.7].some((a) => t >= first + a && t < first + a + 0.3) ? what[k % 3] : []);
      const r = limpa(kind, {}, {}, { seed, swap, cam: { yaw: 15, h: 0.3 } });
      expect(r).toMatchObject({ ok: true, reps: 3 });
      expect(diz(r, 'afinar')).toEqual([]);
    }));
  });
});

describe('os erros claros também se dizem', () => {
  it.each([
    ['curl', { trunk1: -45 }, 'curl_tronco'],
    ['curl', { trunk1: -58 }, 'curl_tronco'],
    ['curl', { fwd1: 55 }, 'curl_cotovelo'],
    ['press', { elev0: 100 }, 'press_baixo'],
    ['press', { elev0: 115, elev1: 165 }, 'press_baixo'],
  ])('%s %o: %s', (kind, pose, id) => {
    sementes.forEach((seed) => expect(diz(limpa(kind, pose, {}, { seed }), 'afinar')).toContain(id));
  });

  it('no meio press não se cronometra a descida', () => {
    const r = limpa('press', { elev0: 118, elev1: 165 }, { back: 1.2 });
    expect(diz(r, 'afinar')).toEqual(['press_baixo']);
  });

  it('parado com os pesos em cima não são repetições', () => {
    sementes.forEach((seed) => expect(limpa('press', { elev0: 160, elev1: 165 }, {}, { seed })).toMatchObject({ ok: false, reason: 'sem_repeticoes' }));
  });
});

describe('repetições e enquadramento', () => {
  it('romeno com duas repetições por acabar em cima: diz para abrir a anca', () => {
    const semi = 0.45;
    sementes.forEach((seed) => {
      const r = limpa('hinge', {}, { reps: 2, rest: 0.4, semi }, { seed });
      expect(mix(177, 88, semi)).toBeLessThan(140);
      expect(r.reps).toBe(2);
      expect(diz(r, 'bem')).not.toContain('morto_cima');
      expect(diz(r, 'afinar')).toContain('morto_cima');
    });
  });

  it('de lado aceita; a 35° do perfil pede para se virar', () => {
    Object.keys(ID).forEach((kind) => {
      expect(limpa(kind).ok).toBe(true);
      [35, -35].forEach((yaw) => expect(limpa(kind, {}, {}, { cam: { yaw } })).toMatchObject({ ok: false, reason: 'de_lado' }));
    });
  });

  it('o corpo do gerador tem as medidas que diz ter', () => {
    const { shoulder, elbow, wrist } = body(POSE.curl({ bottom: 170 })(0))[1];
    expect(Math.hypot(...shoulder.map((v, i) => v - elbow[i]))).toBeCloseTo(0.29, 1);
    expect(Math.hypot(...elbow.map((v, i) => v - wrist[i]))).toBeCloseTo(0.26, 5);
  });
});
