import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { video as movimento } from '../utils/technique/testkit';

/* O motor é falso, e o vídeo também: o jsdom não descodifica. O motor a sério prova-se no Chrome, com
   o build servido (ver o commit). Aqui prova-se o que o rodeia. */
const motor = vi.hoisted(() => ({ criar: null }));
vi.mock('@mediapipe/tasks-vision', () => ({ PoseLandmarker: { createFromOptions: (...a) => motor.criar(...a) } }));

import { grabVideoFrames, measurePoseVideo } from './poseVideo';
import { evaluateTechnique } from './techniqueVideo';

const ficheiro = new Blob(['x'], { type: 'video/quicktime' });
const PESSOA = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));

let v;        // o comportamento do vídeo falso
let criados;  // os elementos criados
let motores;  // os motores abertos
const originais = {};

const sobre = (proto, nome, desc) => {
  originais[nome] = [proto, nome, Object.getOwnPropertyDescriptor(proto, nome)];
  Object.defineProperty(proto, nome, { configurable: true, ...desc });
};

beforeEach(() => {
  v = { duration: 2, width: 1080, height: 1920, readyState: 4, seeked: () => true, erro: false, play: () => Promise.resolve() };
  criados = { video: [], canvas: [] };
  motores = [];
  motor.criar = vi.fn(async (_, { baseOptions }) => {
    const m = { delegate: baseOptions.delegate, stamps: [], close: vi.fn(), detectForVideo: vi.fn((_c, ms) => { m.stamps.push(ms); return { landmarks: [PESSOA] }; }) };
    motores.push(m);
    return m;
  });
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag, o) => { const el = create(tag, o); criados[tag]?.push(el); return el; });
  URL.createObjectURL = vi.fn(() => 'blob:video');
  URL.revokeObjectURL = vi.fn();
  const M = HTMLMediaElement.prototype;
  sobre(M, 'load', { value() { if (this.getAttribute('src')) setTimeout(() => this.dispatchEvent(new Event(v.erro ? 'error' : 'loadeddata'))); } });
  sobre(M, 'play', { value() { return v.play(); } });
  sobre(M, 'pause', { value() {} });
  sobre(M, 'duration', { get: () => v.duration });
  sobre(M, 'readyState', { get: () => v.readyState });
  sobre(M, 'seeking', { get() { return !!this.aProcurar; } });
  sobre(M, 'currentTime', {
    get() { return this.agora ?? 0; },
    set(t) {
      this.agora = t;
      if (v.aoProcurar) v.aoProcurar(this, t);
      if (v.seeked(t)) setTimeout(() => this.dispatchEvent(new Event('seeked')));
    },
  });
  sobre(HTMLVideoElement.prototype, 'videoWidth', { get: () => v.width });
  sobre(HTMLVideoElement.prototype, 'videoHeight', { get: () => v.height });
  sobre(HTMLCanvasElement.prototype, 'getContext', { value: () => ({ drawImage: vi.fn() }) });
  sobre(HTMLCanvasElement.prototype, 'toDataURL', { value() { return `data:image/jpeg;${this.width}x${this.height}@${criados.video.at(-1).currentTime}`; } });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  Object.values(originais).forEach(([proto, nome, desc]) => { if (desc) Object.defineProperty(proto, nome, desc); else delete proto[nome]; });
});

/** Com os relógios parados: adianta-os até a promessa acabar. */
async function adianta(promessa) {
  let acabou = false;
  const fim = promessa.finally(() => { acabou = true; });
  fim.catch(() => {});
  for (let i = 0; i < 5000 && !acabou; i += 1) await vi.advanceTimersByTimeAsync(100);
  return fim;
}

const tudoLiberto = () => {
  motores.forEach((m) => expect(m.close).toHaveBeenCalledTimes(1));
  criados.video.forEach((el) => expect(el.hasAttribute('src')).toBe(false));
  criados.canvas.forEach((el) => expect([el.width, el.height]).toEqual([0, 0]));
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(URL.createObjectURL.mock.calls.length);
};

describe('measurePoseVideo', () => {
  it('percorre o vídeo a 15 imagens por segundo, com progresso, e liberta tudo', async () => {
    const progresso = [];
    const r = await measurePoseVideo(ficheiro, { onProgress: (f) => progresso.push(f) });
    expect(r).toMatchObject({ delegate: 'GPU', width: 405, height: 720 });
    expect(r.frames).toHaveLength(30);
    expect(r.frames[15].t).toBeCloseTo(1);
    expect(r.frames[0].points).toHaveLength(33);
    expect(progresso[0]).toBe(0);
    expect(progresso.at(-1)).toBe(1);
    expect(progresso).toEqual([...progresso].sort((a, b) => a - b));
    expect(motores[0].stamps).toEqual([...new Set(motores[0].stamps)].sort((a, b) => a - b));
    tudoLiberto();
  });

  it('o vídeo abre como o iPhone precisa: calado, no sítio e com play()', async () => {
    const play = vi.fn(() => Promise.reject(new DOMException('não', 'NotAllowedError')));
    v.play = play;
    const r = await measurePoseVideo(ficheiro);
    const el = criados.video[0];
    expect(play).toHaveBeenCalled();
    expect(el.muted).toBe(true);
    expect(el.hasAttribute('playsinline')).toBe(true);
    expect(r.frames).toHaveLength(30); // o play() recusado não impede a medição
  });

  it('o motor e o modelo vêm da própria app, debaixo do base path', async () => {
    await measurePoseVideo(ficheiro);
    const [files, { baseOptions, runningMode, numPoses }] = motor.criar.mock.calls[0];
    expect(files.wasmLoaderPath).toMatch(/^\/pose\/[\d.]+\/vision_wasm_internal\.js$/);
    expect(files.wasmBinaryPath).toMatch(/^\/pose\/[\d.]+\/vision_wasm_internal\.wasm$/);
    expect(baseOptions.modelAssetPath).toBe('/pose/pose_landmarker_full.task');
    expect([runningMode, numPoses]).toEqual(['VIDEO', 1]);
  });

  it('um seeked que não chega: se a imagem está lá, usa-a; não fica à espera', async () => {
    vi.useFakeTimers();
    v.duration = 0.4;
    v.seeked = (t) => t < 0.1 || t > 0.15;
    const r = await adianta(measurePoseVideo(ficheiro));
    expect(r.frames).toHaveLength(6);
    tudoLiberto();
  });

  it('um vídeo que não se deixa percorrer acaba em erro, e não em espera sem fim', async () => {
    vi.useFakeTimers();
    v.seeked = () => false;
    v.readyState = 1;
    await expect(adianta(measurePoseVideo(ficheiro))).rejects.toMatchObject({ code: 'video' });
    tudoLiberto();
  });

  it('sem placa gráfica passa a CPU: ao arrancar, ao medir, e se ela não vê ninguém', async () => {
    const normal = motor.criar;
    const casos = {
      arrancar: async (f, o) => { if (o.baseOptions.delegate === 'GPU') throw new Error('webgl'); return normal(f, o); },
      medir: async (f, o) => { const m = await normal(f, o); if (m.delegate === 'GPU') m.detectForVideo = vi.fn(() => { throw new Error('gl'); }); return m; },
      ninguem: async (f, o) => { const m = await normal(f, o); if (m.delegate === 'GPU') m.detectForVideo = vi.fn(() => ({ landmarks: [] })); return m; },
    };
    for (const criar of Object.values(casos)) {
      motor.criar = criar;
      const r = await measurePoseVideo(ficheiro);
      expect(r.delegate).toBe('CPU');
      expect(r.frames).toHaveLength(30);
      tudoLiberto();
    }
  });

  it('sem ninguém no vídeo, também a CPU não vê: devolve as imagens vazias, sem erro', async () => {
    motor.criar = async () => { const m = { close: vi.fn(), detectForVideo: () => ({ landmarks: [] }) }; motores.push(m); return m; };
    const r = await measurePoseVideo(ficheiro);
    expect(r.delegate).toBe('CPU');
    expect(r.frames.every((f) => f.points === null)).toBe(true);
  });

  it('o motor que não arranca, o vídeo que não abre e o vídeo comprido têm cada um o seu código', async () => {
    motor.criar = async () => { throw new Error('404'); };
    await expect(measurePoseVideo(ficheiro)).rejects.toMatchObject({ code: 'motor' });
    v.duration = 16;
    await expect(measurePoseVideo(ficheiro)).rejects.toMatchObject({ code: 'longo' });
    v.duration = NaN;
    v.width = 0;
    v.erro = true;
    await expect(measurePoseVideo(ficheiro)).rejects.toMatchObject({ code: 'video' });
    tudoLiberto();
  });

  it('um vídeo de 15,3 s aceita-se, e medem-se os primeiros 15', async () => {
    vi.useFakeTimers();
    v.duration = 15.3;
    const r = await adianta(measurePoseVideo(ficheiro));
    expect(r.frames).toHaveLength(225);
  });

  it('o motor que nunca mais arranca tem prazo, e fecha-se se chegar depois', async () => {
    vi.useFakeTimers();
    const m = { close: vi.fn() };
    let chega;
    motor.criar = () => new Promise((resolve) => { chega = () => resolve(m); });
    await expect(adianta(measurePoseVideo(ficheiro))).rejects.toMatchObject({ code: 'motor' });
    // Um motor encravado não prende a tentativa seguinte.
    motor.criar = async () => ({ close: vi.fn(), detectForVideo: () => ({ landmarks: [PESSOA] }) });
    expect((await adianta(measurePoseVideo(ficheiro))).frames).toHaveLength(30);
    chega();
    await vi.advanceTimersByTimeAsync(10);
    expect(m.close).toHaveBeenCalledTimes(1);
  });

  it('cancelar a meio para logo e liberta tudo; antes de começar, nem abre o vídeo', async () => {
    const c = new AbortController();
    await expect(measurePoseVideo(ficheiro, { signal: c.signal, onProgress: (f) => { if (f > 0.3) c.abort(); } })).rejects.toMatchObject({ code: 'cancelado' });
    expect(motores[0].stamps.length).toBeLessThan(12);
    tudoLiberto();
    URL.createObjectURL.mockClear();
    await expect(measurePoseVideo(ficheiro, { signal: c.signal })).rejects.toMatchObject({ code: 'cancelado' });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('cancelar enquanto descarrega e tentar outra vez: os motores não arrancam ao mesmo tempo', async () => {
    const normal = motor.criar;
    let abertos = 0;
    let maximo = 0;
    motor.criar = async (...a) => { abertos += 1; maximo = Math.max(maximo, abertos); await new Promise((r) => { setTimeout(r, 30); }); abertos -= 1; return normal(...a); };
    const c = new AbortController();
    const primeiro = measurePoseVideo(ficheiro, { signal: c.signal });
    setTimeout(() => c.abort(), 15);
    await expect(primeiro).rejects.toMatchObject({ code: 'cancelado' });
    const segundo = await measurePoseVideo(ficheiro);
    expect(segundo.frames).toHaveLength(30);
    expect(maximo).toBe(1);
    tudoLiberto();
  });

  it('não vai à rede nem guarda nada', async () => {
    const rede = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('rede'));
    const guarda = vi.spyOn(Storage.prototype, 'setItem');
    await measurePoseVideo(ficheiro);
    expect(rede).not.toHaveBeenCalled();
    expect(guarda).not.toHaveBeenCalled();
  });
});

describe('grabVideoFrames', () => {
  it('uma imagem por momento, pela ordem pedida, com os repetidos e os vazios no sítio', async () => {
    const [a, b, vazio, c] = await grabVideoFrames(ficheiro, [1.5, 0.5, null, 1.5]);
    expect(a).toContain('@1.5');
    expect(b).toContain('@0.5');
    expect(b).toContain('405x720');
    expect(vazio).toBeNull();
    expect(c).toBe(a);
    tudoLiberto();
  });
});

describe('evaluateTechnique', () => {
  // O motor falso devolve o boneco dos testes da medição, imagem a imagem.
  const filma = (o) => {
    const m = movimento('curl-biceps', o);
    v.duration = Math.min(15, m.frames.at(-1).t);
    v.width = 720;
    v.height = 1280;
    vi.useFakeTimers();
    motor.criar = async () => { let k = 0; const e = { close: vi.fn(), detectForVideo: () => ({ landmarks: [m.frames[k++].points] }) }; motores.push(e); return e; };
  };

  it('do vídeo aos pontos, cada um com a sua imagem', async () => {
    filma({ down: 0.9, reps: 3 });
    const r = await adianta(evaluateTechnique(ficheiro, 'curl-biceps'));
    expect(r).toMatchObject({ ok: true, reps: 3, width: 405, height: 720 });
    expect(r.points[0]).toMatchObject({ id: 'tempo', status: 'afinar' });
    r.points.forEach((p) => expect(p.image).toContain(`@${p.time}`));
    tudoLiberto();
  });

  it('o que não deu volta com o motivo e o texto; só o cancelar é que rejeita', async () => {
    filma({ reps: 1 });
    expect(await adianta(evaluateTechnique(ficheiro, 'curl-biceps'))).toMatchObject({ ok: false, reason: 'uma_repeticao', text: 'Só contei uma repetição. Faz 3 a 5.' });
    v.duration = 40;
    expect(await adianta(evaluateTechnique(ficheiro, 'curl-biceps'))).toMatchObject({ ok: false, reason: 'longo', text: 'O vídeo tem mais de 15 segundos. Escolhe um mais curto.' });
    await expect(evaluateTechnique(ficheiro, 'curl-biceps', { signal: AbortSignal.abort() })).rejects.toMatchObject({ code: 'cancelado' });
  });
});
