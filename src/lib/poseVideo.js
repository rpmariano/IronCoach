/* Medir o corpo num vídeo, no próprio telemóvel (specs/avaliar-tecnica.md). O vídeo e as imagens
   nunca saem daqui: nem rede, nem armazenamento.

   Nada disto entra no arranque: quem chama importa este ficheiro com import(), e ele só vai buscar o
   motor e o modelo (cerca de 23 MB) quando mede. As contas são de src/utils/technique, sem DOM.

   Safari no iPhone, que manda no desenho disto:
   - o vídeo só descodifica imagens fora do ecrã depois de um play(), calado e com playsInline; se o
     play() for recusado (modo de poupança), segue-se na mesma;
   - `seeked` às vezes não chega: cada salto tem um prazo, e a imagem aproveita-se se estiver lá;
   - `seeked` pode chegar antes de a imagem nova estar pronta: espera-se por ela, com um teto curto;
   - a rotação já vem aplicada em videoWidth/videoHeight e no drawImage. Mede-se sempre sobre um
     canvas, por isso a largura e a altura que saem daqui são as da imagem direita;
   - as páginas têm pouca memória: um canvas só, pequeno, e tudo libertado no fim. */

const MAX_SECONDS = 15;
const SPARE_SECONDS = 0.5;     // um vídeo «de 15 s» do telemóvel traz mais uns décimos
const FPS = 15;
const MAX_SIDE = 720;          // o modelo reduz para 256: mais do que isto só gasta memória
const OPEN_MS = 20000;
const ENGINE_MS = 120000;      // inclui descarregar 23 MB numa rede fraca
const MEASURE_MS = 120000;
const SEEK_MS = 2000;
const PAINT_MS = 120;
const MAX_LOST = 8;            // saltos seguidos sem imagem: o vídeo não se consegue percorrer
const GPU_TRIAL = 12;          // sem ninguém nestas primeiras imagens, desconfia-se da placa gráfica

/** `code`: 'video', 'longo', 'motor' ou 'cancelado'. Os três primeiros têm texto em technique/texts.js. */
export class PoseVideoError extends Error {
  constructor(code, cause) {
    super(code, { cause });
    this.name = 'PoseVideoError';
    this.code = code;
  }
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const stopIfCancelled = (signal) => { if (signal?.aborted) throw new PoseVideoError('cancelado'); };

/** Uma promessa com prazo e com cancelamento. O trabalho por trás não para: quem chama limpa-o. */
function within(promise, ms, code, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => { finish(reject, new PoseVideoError('cancelado')); };
    const timer = setTimeout(() => finish(reject, new PoseVideoError(code)), ms);
    function finish(settle, value) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      settle(value);
    }
    if (signal?.aborted) { cancel(); return; }
    signal?.addEventListener('abort', cancel);
    promise.then((v) => finish(resolve, v), (e) => finish(reject, e instanceof PoseVideoError ? e : new PoseVideoError(code, e)));
  });
}

/** Espera por um destes eventos do vídeo; 'error' rejeita. */
function videoEvent(video, names) {
  return new Promise((resolve, reject) => {
    const done = (e) => {
      [...names, 'error'].forEach((n) => video.removeEventListener(n, done));
      if (e.type === 'error') reject(video.error || new Error('video')); else resolve();
    };
    [...names, 'error'].forEach((n) => video.addEventListener(n, done));
  });
}

async function openVideo(file, signal) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  const close = () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  };
  try {
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.preload = 'auto';
    const ready = videoEvent(video, ['loadeddata']);
    video.src = url;
    video.load();
    // O iPhone só carrega a primeira imagem depois do play(): não se espera por uma para pedir o outro.
    Promise.resolve(video.play()).then(() => video.pause(), () => {});
    await within(ready, OPEN_MS, 'video', signal);
    video.pause();
    if (!Number.isFinite(video.duration)) {
      // Gravado no browser, sem duração no ficheiro: só se sabe depois de ir ao fim.
      const known = videoEvent(video, ['durationchange']);
      video.currentTime = 1e7;
      await within(known, OPEN_MS, 'video', signal);
    }
    if (!(video.videoWidth && video.videoHeight && video.duration > 0 && Number.isFinite(video.duration))) throw new PoseVideoError('video');
    return { video, close };
  } catch (e) {
    close();
    throw e;
  }
}

/** Leva o vídeo a `t`. Devolve o tempo da imagem que ficou, ou null se não há imagem. */
async function seekTo(video, t, signal) {
  let painted = null;
  let onPaint = () => {};
  const paint = new Promise((resolve) => { onPaint = resolve; });
  const handle = video.requestVideoFrameCallback?.((_, meta) => { painted = meta?.mediaTime ?? null; onPaint(); });
  try {
    if (Math.abs(video.currentTime - t) > 1e-4 || video.seeking) {
      const arrived = videoEvent(video, ['seeked']);
      video.currentTime = t;
      try {
        await within(arrived, SEEK_MS, 'video', signal);
      } catch (e) {
        if (e.code === 'cancelado' || video.error) throw e;
        if (video.seeking || video.readyState < 2) return null;
      }
      if (handle != null) await Promise.race([paint, pause(PAINT_MS)]);
    }
    // O tempo verdadeiro da imagem, se for desta: a do salto anterior pode chegar atrasada.
    return painted != null && painted > t - 0.05 && painted < t + 0.02 ? painted : t;
  } finally {
    if (handle != null) video.cancelVideoFrameCallback?.(handle);
  }
}

function canvasFor(video, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext('2d');
  return {
    canvas,
    draw: () => context.drawImage(video, 0, 0, canvas.width, canvas.height),
    // O Safari guarda a memória de um canvas até lhe tirarem o tamanho.
    free: () => { canvas.width = 0; canvas.height = 0; },
  };
}

/* O motor põe-se em variáveis globais enquanto arranca: dois ao mesmo tempo (cancelar e tentar outra
   vez) trocavam-se. Arrancam um de cada vez, mas um que encrave não prende os seguintes para sempre. */
let starting = Promise.resolve();

function startEngine(delegate) {
  const mine = starting.then(async () => {
    const { PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const base = import.meta.env.BASE_URL;
    const engine = `${base}${__POSE_ENGINE_PATH__}/vision_wasm_internal`;
    const before = new Set(document.body.querySelectorAll('script'));
    try {
      return await PoseLandmarker.createFromOptions(
        { wasmLoaderPath: `${engine}.js`, wasmBinaryPath: `${engine}.wasm` },
        { baseOptions: { modelAssetPath: `${base}pose/pose_landmarker_full.task`, delegate }, runningMode: 'VIDEO', numPoses: 1 },
      );
    } finally {
      document.body.querySelectorAll('script').forEach((s) => { if (!before.has(s) && s.src.includes(engine)) s.remove(); });
    }
  });
  starting = Promise.race([mine.catch(() => {}), pause(ENGINE_MS)]);
  return mine;
}

const closeQuietly = (engine) => { try { engine.close(); } catch { /* já estava fechado */ } };

async function openEngine(delegate, signal) {
  const work = startEngine(delegate);
  try {
    return await within(work, ENGINE_MS, 'motor', signal);
  } catch (e) {
    work.then(closeQuietly, () => {}); // chegou tarde: ninguém o vai usar
    throw e;
  }
}

/** Percorre o vídeo com um motor. Lança 'gpu' (interno) se a placa gráfica não der conta. */
async function walk({ video, picture, delegate, seconds, signal, onProgress, deadline }) {
  const engine = await openEngine(delegate, signal);
  try {
    const total = Math.max(1, Math.floor(seconds * FPS));
    const frames = [];
    let lost = 0;
    let stamp = 0;
    let found = 0;
    for (let k = 0; k < total; k += 1) {
      stopIfCancelled(signal);
      if (Date.now() > deadline) throw new PoseVideoError('motor');
      const t = await seekTo(video, k / FPS, signal);
      if (t == null) {
        lost += 1;
        if (lost >= MAX_LOST) throw new PoseVideoError('video');
      } else if (!frames.length || t > frames[frames.length - 1].t) {
        // Um vídeo com menos imagens por segundo devolve a mesma duas vezes: conta uma.
        lost = 0;
        picture.draw();
        stamp = Math.max(stamp + 1, Math.round(t * 1000));
        let points = null;
        try {
          points = engine.detectForVideo(picture.canvas, stamp).landmarks[0] || null;
        } catch (e) {
          throw new PoseVideoError(delegate === 'GPU' ? 'gpu' : 'motor', e);
        }
        if (points) found += 1;
        frames.push({ t, points: points && points.map(({ x, y, visibility }) => ({ x, y, visibility })) });
        if (delegate === 'GPU' && frames.length === GPU_TRIAL && !found) throw new PoseVideoError('gpu');
      }
      onProgress?.((k + 1) / total);
      await pause(0); // o ecrã respira, e o botão de cancelar responde
    }
    return frames;
  } finally {
    closeQuietly(engine);
  }
}

/**
 * Os pontos do corpo ao longo do vídeo, prontos para analyzeTechnique.
 *
 * @param {Blob} file  o vídeo escolhido ou filmado
 * @param {{ signal?: AbortSignal, onProgress?: (fraction: number) => void }} [options]
 *   onProgress vai de 0 a 1; enquanto o motor descarrega fica em 0
 * @returns {Promise<{ frames: object[], width: number, height: number, delegate: 'GPU' | 'CPU' }>}
 * @throws {PoseVideoError}
 */
export async function measurePoseVideo(file, { signal, onProgress } = {}) {
  stopIfCancelled(signal);
  const { video, close } = await openVideo(file, signal);
  const picture = canvasFor(video, MAX_SIDE);
  try {
    if (video.duration > MAX_SECONDS + SPARE_SECONDS) throw new PoseVideoError('longo');
    const { width, height } = picture.canvas;
    const run = (delegate) => {
      onProgress?.(0);
      return walk({ video, picture, delegate, signal, onProgress, seconds: Math.min(video.duration, MAX_SECONDS), deadline: Date.now() + ENGINE_MS + MEASURE_MS });
    };
    try {
      return { frames: await run('GPU'), width, height, delegate: 'GPU' };
    } catch (e) {
      // Só se tenta outra vez pelo que a placa gráfica pode ter causado.
      if (e.code !== 'gpu' && !(e.code === 'motor' && e.cause)) throw e;
      return { frames: await run('CPU'), width, height, delegate: 'CPU' };
    }
  } finally {
    picture.free();
    close();
  }
}

/**
 * As imagens do vídeo nestes momentos (segundos), para pôr as linhas por cima. Só em memória.
 * @returns {Promise<(string | null)[]>} um data: URL por momento, pela mesma ordem; null se não deu
 */
export async function grabVideoFrames(file, times, { signal, maxSide = MAX_SIDE } = {}) {
  stopIfCancelled(signal);
  const { video, close } = await openVideo(file, signal);
  const picture = canvasFor(video, maxSide);
  try {
    const images = new Map();
    for (const t of [...new Set(times)].filter((x) => x != null).sort((a, b) => a - b)) {
      if (await seekTo(video, t, signal) != null) {
        picture.draw();
        images.set(t, picture.canvas.toDataURL('image/jpeg', 0.85));
      }
    }
    return times.map((t) => images.get(t) ?? null);
  } finally {
    picture.free();
    close();
  }
}
