/* O registo de corrida ao acaso (revisão do print trocado, 3.ª ronda): sementes fixas, cada uma uma sequência de
   toques (juntar, tirar e ler prints, leituras vazias, com erro e sem alguns campos, escrever, trocar de plano e de
   prova, recarregar, começar de novo, «Seguir sem os prints» e «Anular», guardar), comparada passo a passo com o
   modelo da regra em src/test/aoAcaso/corrida.jsx. Para correr muitas: FZ_N=500 (FZ_DE, FZ_CEN, FZ_OUT). */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';

// Folga larga: um teste que passe do limite deixa a app montada e faz falhar todos os seguintes.
vi.setConfig({ testTimeout: 120000 });
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('@formulas/runRecord.ts', () => ({ runRecordMoment: () => null }));
// `lento`: a compressão fica pendente até o modelo a soltar (`lentos`, revisão de b3283fdb).
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), updates: [], diploma: null, lento: false, lentos: [] }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (t) => ({
      select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
      update: (p) => { mocks.updates.push([t, p]); return { eq: () => Promise.resolve({ error: null }) }; },
      delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ error: null }) }) }),
    }),
    storage: { from: () => ({
      upload: (path) => Promise.resolve({ data: { path }, error: null }),
      createSignedUrl: (path) => Promise.resolve({ data: { signedUrl: `https://signed/${path}` }, error: null }),
      createSignedUrls: (paths) => Promise.resolve({ data: paths.map((p) => ({ signedUrl: `https://signed/${p}` })), error: null }),
      remove: () => Promise.resolve({ data: null, error: null }),
    }) },
  },
  invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
}));
vi.mock('../../lib/image', () => ({ compressImage: () => (mocks.lento ? new Promise((res) => { mocks.lentos.push(() => res({ dataUrl: 'data:image/jpeg;base64,AAAA', base64: 'AAA' })); }) : Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAAA', base64: 'AAA' })) }));
import { corre, gera, rnd, encolhe, tipoDe } from '../../test/aoAcaso/corrida';

const CENARIOS = ['livre', 'planos', 'provas', 'hub', 'inicio'];
const ops = (s, cen) => gera(rnd(s * 7919), cen, 4 + (s % 12));
let calar;
beforeAll(() => { calar = [vi.spyOn(console, 'error').mockImplementation(() => {}), vi.spyOn(console, 'warn').mockImplementation(() => {})]; });
afterAll(() => calar.forEach((s) => s.mockRestore()));

describe('registo de corrida ao acaso: sementes fixas', () => {
  for (const [k, cen] of CENARIOS.entries()) {
    it(`${cen}: cinco sementes`, async () => {
      for (let i = 0; i < 5; i++) {
        const s = 1000 + k + i * CENARIOS.length;
        const o = ops(s, cen);
        const falha = await corre(mocks, cen, o);
        expect(falha, `semente ${s} (${cen}): ${JSON.stringify(o)}`).toBeNull();
      }
    });
  }
});

describe('registo de corrida: sequências escritas à mão', () => {
  /* Revisão de fbad03ca, a (bloqueava): abrir e fechar «Mais dados do relógio» à mão, e o D+ do plano que chega a seguir
     ia no pedido sem se ver. */
  it('ler, abrir e fechar «Mais dados do relógio», «Usar o plano» com D+, guardar: o D+ está à vista', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { dist: 10, dur: 3000 } }, { t: 'ler', ja: true }, { t: 'secao', id: 'v2-reg-more' }, { t: 'secao', id: 'v2-reg-more' },
      { t: 'plano', q: 'A' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Revisão de b3283fdb (bloqueava): o «Anular» sai quando a imagem entra, e não ao escolher o ficheiro. Um 3.º print
     a comprimir, «Seguir sem os prints» logo a seguir, o 3.º entra: o «Anular» já não está. */
  it('ler 2 prints, a gravação falha, um 3.º a comprimir, «Seguir sem os prints», o 3.º entra: o «Anular» sai', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { dist: 12.3, dur: 4000 } }, { t: 'junta', c: { fc: 150 } }, { t: 'ler', ja: true },
      { t: 'junta', c: { dplus: 80 }, lento: true }, { t: 'segue' }, { t: 'entra' }, { t: 'anula' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  it('com prints, um a comprimir, tirar um e «Anular» antes de ele entrar: repõe; depois entra', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { dist: 12.3 } }, { t: 'junta', c: { fc: 150 } }, { t: 'junta', c: {}, lento: true }, { t: 'tira', i: 0 }, { t: 'desfaz' }, { t: 'entra' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Revisão do print trocado, 4: o «Anular» do «Seguir sem os prints» não apaga o que se escreveu entretanto. */
  it('«Seguir sem os prints», escrever a distância e «Anular»: a distância escrita fica', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { dist: 12.3, fc: 150, dur: 4000 } }, { t: 'ler', ja: true }, { t: 'segue' }, { t: 'escreve', f: 'dist', v: '11' },
      { t: 'anula' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Revisão de 7674f3f8 (bloqueava): o «Anular» vale só enquanto nada mudou nos prints. Juntar outro print tira-o. */
  it('«Seguir sem os prints», juntar outro print: o «Anular» já não está', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { dist: 12.3, dur: 4000 } }, { t: 'ler', ja: true }, { t: 'segue' }, { t: 'junta', c: { fc: 150 } }, { t: 'ler', ja: true },
      { t: 'anula' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Revisão de e3847db8 (bloqueava): nunca se envia o que não se vê. Do Início, sem campos à vista, o «Guardar» não
     envia os alvos do plano; o D+ do plano numa secção fechada abre-a. */
  it.each([
    ['do Início, sem tocar em nada', [{ t: 'guarda' }]],
    ['do Início, juntar e tirar um print', [{ t: 'junta', c: {} }, { t: 'tira', i: 0 }, { t: 'guarda' }]],
    ['do Início, ler um print com a distância e o tempo (o D+ do plano fica na secção fechada)', [{ t: 'junta', c: { dist: 15.2, dur: 5500 } }, { t: 'ler', ja: true }, { t: 'guarda' }]],
  ])('%s: tudo o que vai no pedido está à vista', async (_n, seq) => {
    expect(await corre(mocks, 'inicio', seq)).toBeNull();
  });
  /* Revisão de 7674f3f8, 2 e 6: dois prints lidos tirados seguidos dão um só aviso, que repõe os dois e o que foi lido. */
  it('ler dois prints, tirar os dois, escrever a FC e «Anular»: voltam os prints e os lidos, e a FC escrita fica', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { dist: 12.3, dur: 4000 } }, { t: 'junta', c: { fc: 150, dplus: 80 } }, { t: 'ler', ja: true }, { t: 'tira', i: 0 }, { t: 'tira', i: 0 },
      { t: 'escreve', f: 'fc', v: '140' }, { t: 'desfaz' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Revisão de 8fd41e9c, 1 e 2: dois treinos hoje, «Usar o plano» no segundo, «Prova» por engano e de volta a «Treino»:
     conclui-se o segundo, e não o primeiro. */
  it('dois treinos hoje, «Usar o plano» no segundo, «Prova» e «Treino»: conclui o segundo', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'plano', q: 'B' }, { t: 'prova', q: null }, { t: 'treino' }, { t: 'escreve', f: 'dist', v: '8' }, { t: 'escreve', f: 'dur', v: '48:00' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Achado pela prova ao acaso (semente 5197): uma prova fora da agenda concluía o treino do dia com 'auto'. */
  it('«Prova» sem escolher prova, ler e guardar: nenhum treino do plano se conclui', async () => {
    const f = await corre(mocks, 'provas', [{ t: 'junta', c: { dist: 12.6, of: 4960 } }, { t: 'prova', q: null }, { t: 'ler', ja: true }, { t: 'guarda' }]);
    expect(f).toBeNull();
  });
  /* Regra fechada (coordenador): uma corrida registada como prova só conclui um dia de prova do plano, nunca um treino.
     Escolher «Prova» desfaz a ligação ao treino, venha do Início ou de «Usar o plano». */
  it.each([
    ['do Início', 'inicio', []],
    ['com «Usar o plano»', 'planos', [{ t: 'plano', q: 'A' }]],
  ])('treino ligado %s e depois «Prova» sem a escolher: nenhum treino se conclui', async (_n, cen, antes) => {
    const f = await corre(mocks, cen, [...antes, { t: 'prova', q: null }, { t: 'escreve', f: 'dist', v: '10' }, { t: 'escreve', f: 'of', v: '48:00' }, { t: 'guarda' }]);
    expect(f).toBeNull();
  });
  it('as parciais lidas saem com o print de onde vieram', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { dist: 12.3, parc: 3 } }, { t: 'junta', c: { dur: 4000 } }, { t: 'ler', ja: true }, { t: 'tira', i: 0 },
      { t: 'escreve', f: 'dist', v: '12' }, { t: 'ler', ja: true }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  it('do Início, «Prova», escolher a prova e recarregar: o treino do plano não se conclui', async () => {
    const f = await corre(mocks, 'inicio', [
      { t: 'prova', q: 'B' }, { t: 'escreve', f: 'of', v: '48:00' }, { t: 'recarrega' }, { t: 'escreve', f: 'pos', v: '120' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  it('ler dois prints, recarregar, tirar um, a releitura vem vazia e depois com erro: o valor que saiu não volta', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { dist: 12.3, fc: 150 } }, { t: 'junta', c: { dur: 4000, dplus: 80 } }, { t: 'ler', ja: true }, { t: 'recarrega' },
      { t: 'tira', i: 0 }, { t: 'ler', ja: true, vazia: true }, { t: 'ler', ja: true, erro: true }, { t: 'escreve', f: 'dist', v: '12' },
      { t: 'escreve', f: 'dur', v: '1:05:00' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  it('uma releitura sem um campo, «Seguir sem os prints» e «Anular»', async () => {
    const f = await corre(mocks, 'planos', [
      { t: 'plano', q: 'A' }, { t: 'junta', c: { dist: 14.2, fc: 150, dur: 5000 } }, { t: 'ler', ja: true }, { t: 'ler', ja: true, menos: ['fc'] },
      { t: 'escreve', f: 'dplus', v: '90' }, { t: 'segue' }, { t: 'anula' }, { t: 'recarrega' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  /* Achado do teste ao acaso (semente 5301): com a leitura a correr, mudar de treino do plano fazia o tipo lido
     seguir o plano de quando ela foi pedida. */
  it('a leitura a correr e ele tira o treino do plano: o tipo lido entra', async () => {
    const f = await corre(mocks, 'planos', [
      { t: 'plano', q: 'A' }, { t: 'junta', c: { tipo: 'subidas' } }, { t: 'ler', ja: false }, { t: 'plano', q: null }, { t: 'fim' },
    ]);
    expect(f).toBeNull();
  });
  it('o caminho contrário: a leitura a correr e ele escolhe um treino do plano: o tipo fica o do plano', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'junta', c: { tipo: 'subidas', dist: 8 } }, { t: 'ler', ja: false }, { t: 'plano', q: 'A' }, { t: 'fim' }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
  it('treino do plano, depois uma prova: os alvos da prova substituem todos', async () => {
    const f = await corre(mocks, 'livre', [
      { t: 'plano', q: 'A' }, { t: 'prova', q: 'B' }, { t: 'recarrega' }, { t: 'prova', q: 'A' }, { t: 'junta', c: { dur: 6000, of: 5990 } }, { t: 'ler', ja: true }, { t: 'guarda' },
    ]);
    expect(f).toBeNull();
  });
});

const env = process.env;
describe.runIf(env.FZ_N)('registo de corrida ao acaso: muitas sementes', () => {
  it('corre e conta', async () => {
    const out = env.FZ_OUT; const w = (s) => (out ? fs.appendFileSync(out, `${s}\n`) : process.stdout.write(`${s}\n`));
    if (out) fs.writeFileSync(out, '');
    const cens = (env.FZ_CEN || CENARIOS.join(',')).split(','); const de = +(env.FZ_DE || 1); const n = +env.FZ_N;
    const vistos = new Map(); const t0 = Date.now(); let feitas = 0;
    for (let s = de; s < de + n; s++) {
      const cen = cens[s % cens.length]; const o = ops(s, cen); const um = (x) => corre(mocks, cen, x);
      const f = await um(o).catch((e) => `EXC ${String(e.stack).slice(0, 300)}`); feitas++;
      if (f) {
        const k = `${cen} ${tipoDe(f)}`; vistos.set(k, (vistos.get(k) || 0) + 1);
        if (vistos.get(k) === 1) { const e = f.startsWith('EXC') ? { ops: o, falha: f } : await encolhe(um, o, f); w(`#${s} ${cen}: ${e.falha}\n   ${e.ops.map((x) => JSON.stringify(x)).join('\n   ')}`); }
      }
    }
    w(`FEITAS ${feitas} em ${Math.round((Date.now() - t0) / 1000)} s; falhas ${JSON.stringify([...vistos])}`);
  }, 24 * 3600 * 1000);
});
