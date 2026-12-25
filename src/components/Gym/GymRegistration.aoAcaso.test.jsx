/* O registo de ginásio ao acaso (revisão do print trocado, 3.ª ronda): sementes fixas, cada uma uma sequência de
   toques (juntar, tirar e ler prints, leituras vazias, com erro, sem alguns campos e sem um bloco, mudar blocos,
   escrever, o plano, recarregar, começar de novo, «Seguir sem os prints» e «Anular», guardar), comparada passo a passo
   com o modelo da regra em src/test/aoAcaso/ginasio.jsx. Para correr muitas: FZ_N=500 (FZ_DE, FZ_CEN, FZ_OUT). */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';

// Folga larga: um teste que passe do limite deixa a app montada e faz falhar todos os seguintes.
vi.setConfig({ testTimeout: 120000 });
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
// `lento`: a compressão fica pendente até o modelo a soltar (`lentos`, revisão de b3283fdb).
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), lento: false, lentos: [] }));
vi.mock('../../lib/supabase', () => {
  const chain = () => { const c = { select: () => c, eq: () => c, order: () => c, limit: () => Promise.resolve({ data: [], error: null }), then: (r) => Promise.resolve({ data: [], error: null }).then(r) }; return c; };
  return { supabase: { from: () => ({ ...chain(), update: () => ({ eq: () => Promise.resolve({ error: null }) }) }) }, invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a) };
});
vi.mock('../../lib/image', () => ({ compressImage: () => (mocks.lento ? new Promise((res) => { mocks.lentos.push(() => res({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' })); }) : Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' })) }));
import { corre, gera } from '../../test/aoAcaso/ginasio';
import { rnd, encolhe, tipoDe } from '../../test/aoAcaso/corrida';

const CENARIOS = ['livre', 'planos', 'inicio'];
const ops = (s, cen) => gera(rnd(s * 7919), cen, 4 + (s % 12));
let calar;
beforeAll(() => { calar = [vi.spyOn(console, 'error').mockImplementation(() => {}), vi.spyOn(console, 'warn').mockImplementation(() => {})]; });
afterAll(() => calar.forEach((s) => s.mockRestore()));

describe('registo de ginásio ao acaso: sementes fixas', () => {
  for (const [k, cen] of CENARIOS.entries()) {
    for (const parte of [0, 1]) {
      it(`${cen}: cinco sementes (${parte + 1}.ª parte)`, async () => {
        for (let i = 0; i < 5; i++) {
          const s = 2000 + k + (parte * 5 + i) * CENARIOS.length;
          const o = ops(s, cen);
          const falha = await corre(mocks, cen, o);
          expect(falha, `semente ${s} (${cen}): ${JSON.stringify(o)}`).toBeNull();
        }
      });
    }
  }
});

describe('registo de ginásio: sequências escritas à mão', () => {
  /* Revisão de b3283fdb (bloqueava): o «Anular» sai quando a imagem entra, e não ao escolher o ficheiro. */
  it('ler 2 prints, a gravação falha, um 3.º a comprimir, «Seguir sem os prints», o 3.º entra: o «Anular» sai', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: {}, ex: [20] }, { t: 'junta', c: {}, ex: [30] }, { t: 'ler', ja: true },
      { t: 'junta', c: {}, ex: [10], lento: true }, { t: 'segue' }, { t: 'entra' }, { t: 'anula' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  it('os casos dos dois blocos com o mesmo nome', async () => {
    const casos = [
      [{ t: 'junta', c: {}, ex: [10, 5] }, { t: 'ler', ja: true }, { t: 'ler', ja: true, menosEx: 1 }, { t: 'guarda' }],
      [{ t: 'junta', c: {}, ex: [10] }, { t: 'junta', c: {}, ex: [5] }, { t: 'ler', ja: true }, { t: 'bloco', i: 1, v: 6 }, { t: 'tira', i: 0 }, { t: 'ler', ja: true }, { t: 'guarda' }],
      [{ t: 'junta', c: {}, ex: [10] }, { t: 'junta', c: {}, ex: [5] }, { t: 'ler', ja: true }, { t: 'bloco', i: 0, v: 11 }, { t: 'tira', i: 0 }, { t: 'ler', ja: true }, { t: 'guarda' }],
      [{ t: 'junta', c: {}, ex: [10] }, { t: 'ler', ja: true }, { t: 'bloco', i: 0, v: 11 }, { t: 'junta', c: {}, ex: [5] }, { t: 'tira', i: 0 }, { t: 'ler', ja: true }, { t: 'guarda' }],
    ];
    for (const o of casos) expect(await corre(mocks, 'livre', o), JSON.stringify(o)).toBeNull();
  });
  it('ler dois prints, recarregar, tirar um, a releitura vem vazia e depois com erro', async () => {
    const f = await corre(mocks, 'planos', [
      { t: 'plano', q: 'A' }, { t: 'junta', c: { dur: 3600, cal: 400 }, ex: [12] }, { t: 'junta', c: { fcm: 130 }, ex: [7] }, { t: 'ler', ja: true },
      { t: 'recarrega' }, { t: 'tira', i: 1 }, { t: 'ler', ja: true, vazia: true }, { t: 'ler', ja: true, erro: true }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Revisão do print trocado, 4: o print saído (readGone) sobrevive a recarregar. Um bloco lido e mudado guarda o
     lugar quando o print dele sai; depois de recarregar, a releitura do que ficou não o ocupa: entra como bloco novo. */
  it('bloco lido e mudado, tirar o print dele, recarregar e reler o outro: o lugar não se ocupa', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: {}, ex: [10] }, { t: 'ler', ja: true }, { t: 'bloco', i: 0, v: 11 }, { t: 'junta', c: { fcm: 130 }, ex: [5] },
      { t: 'tira', i: 0 }, { t: 'recarrega' }, { t: 'ler', ja: true }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Revisão de 7674f3f8 (bloqueava): o «Anular» vale só enquanto nada mudou nos prints. Juntar outro print tira-o. */
  it('«Seguir sem os prints», juntar outro print: o «Anular» já não está', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { cal: 300 }, ex: [10] }, { t: 'ler', ja: true }, { t: 'segue' }, { t: 'junta', c: { fcm: 130 }, ex: [5] }, { t: 'anula' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Revisão de 7674f3f8, 2 e 6: dois prints lidos tirados seguidos dão um só aviso, que repõe os dois e o que foi lido. */
  it('ler dois prints, tirar os dois e «Anular»: voltam os prints, os campos e os blocos lidos', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { cal: 300 }, ex: [10] }, { t: 'junta', c: { fcm: 130 }, ex: [5] }, { t: 'ler', ja: true }, { t: 'tira', i: 0 }, { t: 'tira', i: 0 },
      { t: 'desfaz' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  it('«Seguir sem os prints» e «Anular», com um bloco mudado', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { cal: 300, nome: 'Peito' }, ex: [10, 5] }, { t: 'ler', ja: true }, { t: 'bloco', i: 0, v: 11 }, { t: 'segue' }, { t: 'anula' },
      { t: 'recarrega' }, { t: 'ler', ja: true }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
});

const env = process.env;
describe.runIf(env.FZ_N)('registo de ginásio ao acaso: muitas sementes', () => {
  it('corre e conta', async () => {
    const out = env.FZ_OUT; const w = (s) => (out ? fs.appendFileSync(out, `${s}\n`) : process.stdout.write(`${s}\n`));
    if (out) fs.writeFileSync(out, '');
    const cens = (env.FZ_CEN || CENARIOS.join(',')).split(','); const de = +(env.FZ_DE || 1); const n = +env.FZ_N;
    const vistos = new Map(); const t0 = Date.now(); let feitas = 0;
    for (let s = de; s < de + n; s++) {
      const cen = cens[s % cens.length]; const o = ops(s, cen); const um = (x) => corre(mocks, cen, x);
      const f = await um(o).catch((e) => `EXC ${String(e.stack).slice(0, 400)}`); feitas++;
      if (f) {
        const k = `${cen} ${tipoDe(f)}`; vistos.set(k, (vistos.get(k) || 0) + 1);
        if (vistos.get(k) === 1) { const e = f.startsWith('EXC') ? { ops: o, falha: f } : await encolhe(um, o, f); w(`#${s} ${cen}: ${e.falha}\n   ${e.ops.map((x) => JSON.stringify(x)).join('\n   ')}`); }
      }
    }
    w(`FEITAS ${feitas} em ${Math.round((Date.now() - t0) / 1000)} s; falhas ${JSON.stringify([...vistos])}`);
  }, 24 * 3600 * 1000);
});
