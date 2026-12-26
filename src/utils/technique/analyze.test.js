import { describe, it, expect } from 'vitest';
import { analyzeTechnique, hasTechnique, reasonText } from './index';
import { POINT_TEXTS, REASON_TEXTS } from './texts';
import * as limits from './limits';
import { video } from './testkit';

const run = (id, o) => analyzeTechnique(video(id, o));
const status = (r) => Object.fromEntries((r.measures || []).map((m) => [m.id, m.status]));
const measure = (r, id) => r.measures.find((m) => m.id === id)?.value;

const BONS = {
  'curl-biceps': { tempo: 'bem', curl_baixo: 'bem', curl_cima: 'bem', curl_cotovelo: 'bem', curl_tronco: 'bem' },
  agachamento: { tempo: 'bem', agachamento_fundo: 'bem', agachamento_calcanhar: 'bem' },
  'agachamento-barra': { tempo: 'bem', agachamento_fundo: 'bem', agachamento_calcanhar: 'bem' },
  'agachamento-goblet': { tempo: 'bem', agachamento_fundo: 'bem', agachamento_calcanhar: 'bem' },
  'peso-morto': { tempo: 'bem', morto_cima: 'bem' },
  'peso-morto-romeno': { tempo: 'bem', morto_cima: 'bem', morto_joelho: 'bem' },
  // De lado não se prova que o braço ficou esticado em cima: nunca se diz.
  'press-ombros': { tempo: 'bem', press_cima: 'margem', press_baixo: 'bem', press_tronco: 'bem' },
};

describe('movimento bom', () => {
  Object.entries(BONS).forEach(([id, esperado]) => {
    it(`${id}: tudo certo, com 3 a 5 repetições, dos dois lados, ao alto e deitado`, () => {
      [3, 5].forEach((reps) => [1, -1].forEach((facing) => [[720, 1280], [1280, 720]].forEach(([width, height]) => {
        const r = run(id, { reps, facing, width, height });
        expect(r).toMatchObject({ ok: true, reps, side: facing === 1 ? 'direito' : 'esquerdo' });
        expect(status(r)).toEqual(esperado);
      })));
    });
  });
});

// [exercício, o que se faz mal, o ponto que tem de sair, o mesmo dentro da folga]
const ERROS = [
  ['curl-biceps', { down: 0.9 }, 'tempo', { down: 1.8 }],
  ['curl-biceps', { bottom: 135 }, 'curl_baixo', { bottom: 155 }],
  ['curl-biceps', { top: 90 }, 'curl_cima', { top: 65 }],
  ['curl-biceps', { elbowForward: 42 }, 'curl_cotovelo', { elbowForward: 20 }],
  ['curl-biceps', { trunkBack: 27 }, 'curl_tronco', { trunkBack: 11 }],
  ['agachamento', { down: 0.9 }, 'tempo', { down: 1.8 }],
  ['agachamento', { depth: 30 }, 'agachamento_fundo', { depth: 10 }],
  ['agachamento', { heel: 28 }, 'agachamento_calcanhar', { heel: 12 }],
  ['peso-morto', { down: 0.9 }, 'tempo', { down: 1.8 }],
  ['peso-morto', { lockout: 140 }, 'morto_cima', { lockout: 160 }],
  ['peso-morto-romeno', { knee: 105, bottom: 70 }, 'morto_joelho', { knee: 130 }],
  ['press-ombros', { down: 0.9 }, 'tempo', { down: 1.8 }],
  ['press-ombros', { top: 130 }, 'press_cima', { top: 155 }],
  ['press-ombros', { low: 0.65 }, 'press_baixo', { low: 0.4 }],
  ['press-ombros', { trunkBack: 28 }, 'press_tronco', { trunkBack: 11 }],
];

describe('cada erro', () => {
  ERROS.forEach(([id, mau, ponto, margem]) => {
    it(`${id}, ${ponto}: afina-se só esse, dos dois lados; na folga não se diz nada`, () => {
      [1, -1].forEach((facing) => {
        const r = run(id, { ...mau, facing });
        expect(r.points.filter((p) => p.status === 'afinar').map((p) => p.id)).toEqual([ponto]);
        const [title] = POINT_TEXTS[ponto].afinar;
        expect(r.points[0]).toMatchObject({ id: ponto, title });

        const m = run(id, { ...margem, facing });
        expect(status(m)[ponto]).toBe('margem');
        expect(m.points.some((p) => p.id === ponto)).toBe(false);
      });
    });
  });

  it('no peso morto normal, o joelho dobrado não é erro: só no romeno', () => {
    expect(status(run('peso-morto', { knee: 105, bottom: 70 }))).not.toHaveProperty('morto_joelho');
  });

  it('peso morto a começar e a acabar no chão: cada subida com a sua descida', () => {
    const v = video('peso-morto', { lockout: 140 });
    // Do fundo da 1.ª repetição ao fundo da 4.ª.
    const r = analyzeTechnique({ ...v, frames: v.frames.filter((f) => f.t > 3.1 && f.t < 15.2) });
    expect(r).toMatchObject({ ok: true, reps: 3 });
    expect(r.points[0].id).toBe('morto_cima');
  });

  it('inclinar o tronco para trás, com o braço parado, não é o cotovelo a avançar', () => {
    const r = run('curl-biceps', { trunkBack: 35, elbowForward: 0 });
    expect(status(r)).toMatchObject({ curl_tronco: 'afinar', curl_cotovelo: 'margem' });
  });

  it('press com os cotovelos para o lado: o braço vê-se direito, e não se diz que está', () => {
    expect(status(run('press-ombros')).press_cima).toBe('margem');
    expect(POINT_TEXTS.press_cima).not.toHaveProperty('bem');
  });
});

describe('a descida', () => {
  it('o tempo é o do movimento: esperar em cima não o torna mais lento', () => {
    ['curl-biceps', 'agachamento', 'peso-morto-romeno', 'press-ombros'].forEach((id) => {
      [0.9, 2.4].forEach((down) => [0.1, 1].forEach((hold) => {
        const s = measure(run(id, { down, hold, reps: 3 }), 'tempo');
        expect(Math.abs(s - down), `${id} ${down} ${hold}: ${s}`).toBeLessThan(0.3);
      }));
    });
  });

  it('o texto leva os segundos medidos, com vírgula e uma casa', () => {
    const p = run('curl-biceps', { down: 0.9 }).points[0];
    expect(p.detail).toMatch(/^Desceste em \d,\d s\. Conta até 2 na descida\.$/);
    expect(p.span[1]).toBeGreaterThan(p.span[0]);
    expect(p.time).toBeGreaterThan(p.span[0]);
    expect(p.time).toBeLessThan(p.span[1]);
  });

  it('com uma só descida inteira não se fala do tempo', () => {
    // Acaba a meio da segunda descida.
    const r = run('curl-biceps', { reps: 2, down: 2.4, cut: 1.5 });
    expect(r).toMatchObject({ ok: true, reps: 2 });
    expect(status(r)).not.toHaveProperty('tempo');
  });
});

describe('não se avalia', () => {
  it('poucas repetições: uma, e nenhuma', () => {
    expect(run('curl-biceps', { reps: 1 })).toEqual({ ok: false, reason: 'uma_repeticao', reps: 1, text: REASON_TEXTS.uma_repeticao });
    expect(run('agachamento', { reps: 0, up: 3 })).toMatchObject({ ok: false, reason: 'sem_repeticoes', reps: 0, text: REASON_TEXTS.sem_repeticoes });
  });

  it('a câmara a mexer, com os pés à vista e, no curl, só com a anca', () => {
    const pan = (t) => ({ x: Math.sin(t) * 0.6, y: 0 });
    Object.keys(BONS).forEach((id) => expect(run(id, { pan }).reason, id).toBe('camara'));
    const semPes = [{ joint: 'ankle' }, { joint: 'heel' }, { joint: 'toe' }];
    expect(run('curl-biceps', { pan, hidden: semPes }).reason).toBe('camara');
    expect(run('curl-biceps', { hidden: semPes }).ok).toBe(true);
  });

  it('uma tremura pequena não chega para recusar', () => {
    const pan = (t) => ({ x: Math.sin(t * 9) * 0.03, y: Math.cos(t * 7) * 0.03 });
    Object.keys(BONS).forEach((id) => expect(run(id, { pan }).ok, id).toBe(true));
  });

  it('articulações necessárias tapadas ou fora da imagem em mais de 30 % da série', () => {
    expect(run('curl-biceps', { hidden: [{ joint: 'wrist' }] }).reason).toBe('corpo');
    expect(run('agachamento', { hidden: [{ joint: 'ankle' }] }).reason).toBe('corpo');
    const v = video('press-ombros');
    v.frames.forEach((f) => { f.points.forEach((p) => { p.y -= 0.75; }); });
    expect(analyzeTechnique(v).reason).toBe('corpo');
  });

  /* Revisão de d4cc7a2e: a câmara a mexer só na primeira repetição encurta a série, e na que sobra as articulações
     necessárias também têm de se ver. Saíam pontos por ver sem nome. */
  it('sem a primeira repetição, o que sobra quase não se vê: diz que é o corpo, e nunca um ponto sem nome', () => {
    const NEEDS = { 'curl-biceps': [13, 14, 15, 16], agachamento: [25, 26], 'peso-morto-romeno': [25, 26], 'press-ombros': [13, 14, 15, 16] };
    const motivos = [];
    for (const id of Object.keys(NEEDS)) {
      for (const pan of [0.2, 0.3, 0.45]) {
        for (const edge of [2, 3, 4]) {
          for (const duty of [3, 4]) {
            const v = video(id, { reps: 4 });
            const end = v.frames.at(-1).t;
            const frames = v.frames.map((f, i) => {
              const k = f.t < edge ? (edge - f.t) / edge : 0;
              const tapado = f.t > edge && f.t < end - 1.5 && i % 10 < duty;
              return { ...f, points: f.points.map((p, j) => ({ ...p, x: p.x + pan * k, visibility: tapado && NEEDS[id].includes(j) ? 0 : p.visibility })) };
            });
            const r = analyzeTechnique({ ...v, frames });
            if (r.ok) r.points.forEach((p) => expect(p.title, `${id} ${p.id}`).toBeTruthy());
            else motivos.push(r.reason);
          }
        }
      }
    }
    expect(motivos).toContain('corpo');
  });

  it('ninguém na imagem, ou nenhuma imagem', () => {
    const v = video('curl-biceps');
    expect(analyzeTechnique({ ...v, frames: v.frames.map((f) => ({ ...f, points: null })) }).reason).toBe('corpo');
    expect(analyzeTechnique({ ...v, frames: [] }).reason).toBe('corpo');
  });

  it('longe demais, e virado para a câmara', () => {
    expect(run('curl-biceps', { size: 0.08 })).toMatchObject({ reason: 'longe', text: REASON_TEXTS.longe });
    expect(run('curl-biceps', { shoulders: 0.72 })).toMatchObject({ reason: 'de_lado', text: REASON_TEXTS.de_lado });
  });

  it('todos os motivos têm texto; um que não exista não inventa nenhum', () => {
    ['corpo', 'longe', 'camara', 'sem_repeticoes', 'uma_repeticao', 'video', 'longo', 'motor', 'rede', 'de_lado'].forEach((r) => expect(reasonText(r), r).toBeTruthy());
    expect(reasonText('outro')).toBeNull();
  });
});

describe('o que não se vê', () => {
  it('o calcanhar tapado diz-se, e o resto avalia-se', () => {
    const r = run('agachamento', { hidden: [{ joint: 'heel' }] });
    expect(status(r)).toEqual({ tempo: 'bem', agachamento_fundo: 'bem', agachamento_calcanhar: 'nao_vi' });
    expect(r.points.at(-1)).toMatchObject({ id: 'agachamento_calcanhar', status: 'nao_vi', title: 'Calcanhares', detail: null, time: null, segments: [] });
  });

  it('os discos à frente dos tornozelos só tiram o joelho do romeno', () => {
    expect(status(run('peso-morto-romeno', { hidden: [{ joint: 'ankle' }] }))).toEqual({ tempo: 'bem', morto_cima: 'bem', morto_joelho: 'nao_vi' });
  });

  it('um buraco curto preenche-se; uma descida com um buraco grande não se cronometra', () => {
    const curto = run('curl-biceps', { reps: 3, hidden: [{ joint: 'wrist', from: 3, to: 3.25 }] });
    expect(status(curto)).toEqual(BONS['curl-biceps']);
    const inteiro = run('curl-biceps', { reps: 2 });
    const grande = run('curl-biceps', { reps: 2, hidden: [{ joint: 'wrist', from: 2.6, to: 3.4 }] });
    expect(status(inteiro)).toHaveProperty('tempo');
    expect(grande.ok).toBe(true);
    expect(status(grande)).not.toHaveProperty('tempo');
  });

  it('chegar ao lugar no início, a andar e meio fora da imagem, não estraga a série', () => {
    const v = video('agachamento');
    const antes = Array.from({ length: 30 }, (_, i) => ({ t: i / 15, points: v.frames[0].points.map((p) => ({ ...p, x: p.x - 0.7 + i * 0.023 })) }));
    const r = analyzeTechnique({ ...v, frames: [...antes, ...v.frames.map((f) => ({ ...f, t: f.t + 2 }))] });
    expect(r).toMatchObject({ ok: true, reps: 4 });
    expect(status(r)).toEqual(BONS.agachamento);
  });

  it('uma ou outra imagem disparatada não cria um erro', () => {
    const v = video('curl-biceps');
    [10, 37, 61, 90].forEach((i) => { v.frames[i].points.forEach((p) => { p.x = 1 - p.x; p.y *= 0.5; }); });
    const r = analyzeTechnique(v);
    expect(r).toMatchObject({ ok: true, reps: 4 });
    expect(r.points.filter((p) => p.status === 'afinar')).toEqual([]);
  });
});

describe('o que se entrega ao ecrã', () => {
  it('no máximo quatro pontos, primeiro os que se afinam', () => {
    const r = run('curl-biceps', { down: 0.9, bottom: 135, trunkBack: 27 });
    expect(r.points).toHaveLength(limits.MAX_POINTS);
    expect(r.points.map((p) => p.status)).toEqual(['afinar', 'afinar', 'afinar', 'bem']);
    expect(r.measures).toHaveLength(5);
  });

  it('cada ponto traz o momento e as linhas, em frações da imagem', () => {
    Object.keys(BONS).forEach((id) => {
      const v = video(id, { down: 0.9 });
      const r = analyzeTechnique(v);
      const tempos = v.frames.map((f) => f.t);
      expect(r.points.length).toBeGreaterThan(0);
      r.points.forEach((p) => {
        expect(tempos).toContain(p.time);
        expect(p.segments.length).toBeGreaterThan(0);
        p.segments.forEach((s) => {
          expect(['body', 'reference']).toContain(s.kind);
          [s.from.x, s.from.y, s.to.x, s.to.y].forEach((n) => { expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(1); });
        });
      });
    });
  });

  it('a imagem mostrada é a do erro: o braço em baixo, na viragem', () => {
    const v = video('curl-biceps', { bottom: 135 });
    const p = analyzeTechnique(v).points[0];
    const f = v.frames.find((x) => x.t === p.time);
    expect(f.points[16].y).toBeGreaterThan(f.points[14].y); // a mão abaixo do cotovelo
  });

  it('só os exercícios da spec', () => {
    Object.keys(BONS).forEach((id) => expect(hasTechnique(id)).toBe(true));
    ['agachamento-salto', 'peso-morto-uma-perna', 'chest-press', 'toString', undefined].forEach((id) => expect(hasTechnique(id)).toBe(false));
    expect(() => analyzeTechnique({ ...video('agachamento'), exerciseId: 'leg-press' })).toThrow(/leg-press/);
  });
});

describe('os limites', () => {
  it('entre o que se afirma mal e o que se afirma bem há sempre uma zona calada', () => {
    const { CURL, SQUAT, HINGE, PRESS } = limits;
    const angulos = [CURL.bottom, CURL.top, CURL.elbow, SQUAT.depth, HINGE.lockout, HINGE.knee];
    angulos.forEach(({ bad, good }) => expect(Math.abs(bad - good)).toBeGreaterThanOrEqual(20));
    [CURL.trunk, SQUAT.heel, PRESS.trunk].forEach(({ bad, good }) => expect([bad, good]).toEqual([20, 5]));
  });

  it('aguenta o ruído do modelo: 40 vídeos bons, nenhum erro inventado', () => {
    Object.keys(BONS).forEach((id) => {
      for (let seed = 1; seed <= 40; seed += 1) {
        const r = run(id, { seed, noise: 0.04, reps: 3 });
        expect(r.ok, `${id} ${seed} ${r.reason}`).toBe(true);
        expect(r.points.filter((p) => p.status === 'afinar').map((p) => p.id), `${id} ${seed}`).toEqual([]);
      }
    });
  });
});
