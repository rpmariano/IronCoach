/* Medir o corpo num vídeo, no próprio telemóvel (specs/avaliar-tecnica.md). O vídeo e as imagens
   nunca saem daqui: nem rede, nem armazenamento.

   Nada disto entra no arranque: quem chama importa este ficheiro com import(), e ele só vai buscar o
   motor e o modelo (cerca de 23 MB) quando mede. As contas são de src/utils/technique, sem DOM.

   Safari no iPhone, que manda no desenho disto:
   - o vídeo só descodifica imagens fora do ecrã depois de um play(), calado e com playsInline; se o
     play() for recusado (modo de poupança), segue-se na mesma;
   - `seeked` às vezes não chega: olha-se também para `video.seeking`, e cada salto tem um prazo;
   - `seeked` pode chegar antes de a imagem nova estar pronta: espera-se por ela, com um teto curto;
   - a rotação já vem aplicada em videoWidth/videoHeight e no drawImage. Mede-se sempre sobre um
     canvas, por isso a largura e a altura que saem daqui são as da imagem direita;
   - as páginas têm pouca memória, e poucos contextos WebGL: um canvas só para as imagens, um para o
     motor, e tudo libertado no fim. */

const MAX_SECONDS = 15;
const SPARE_SECONDS = 0.5;     // um vídeo «de 15 s» do telemóvel traz mais uns décimos
const FPS = 15;
const MAX_SIDE = 720;          // o modelo reduz para 256: mais do que isto só gasta memória
const OPEN_MS = 20000;
const DOWNLOAD_MS = 120000;    // 12 MB comprimidos, numa rede fraca
const ENGINE_MS = 60000;       // já descarregado: compilar e carregar o modelo
const WORK_MS = 150000;        // tudo o que vem depois de descarregar, num telemóvel lento
const GRAB_MS = 20000;         // as imagens do resultado
const RETRY_MS = 1000;         // quanto um motor cancelado ainda faz esperar o seguinte
const SEEK_MS = 2000;
const POLL_MS = 40;
const PAINT_MS = 120;
const MAX_LOST = 8;            // saltos seguidos sem imagem: o vídeo não se consegue percorrer
const PROBE = 8;               // imagens em que a CPU confirma que não há mesmo ninguém

/** `code`: 'video', 'longo', 'motor', 'rede' ou 'cancelado'. Todos menos o último têm texto em
 *  technique/texts.js. */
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

/** Espera que o salto acabe, pelo evento ou por `seeking`: no iPhone o evento às vezes não chega. */
function seekEnd(video) {
  let stop;
  const done = new Promise((resolve, reject) => {
    const check = setInterval(() => { if (!video.seeking) resolve(); }, POLL_MS);
    const fail = () => reject(video.error || new Error('video'));
    video.addEventListener('seeked', resolve);
    video.addEventListener('error', fail);
    stop = () => {
      clearInterval(check);
      video.removeEventListener('seeked', resolve);
      video.removeEventListener('error', fail);
    };
  });
  done.catch(() => {}); // sem salto por fazer, ninguém está à espera
  return { done, stop };
}

/** Leva o vídeo a `t`. Devolve o tempo da imagem que ficou, ou null se não há imagem. */
async function seekTo(video, t, signal) {
  let painted = null;
  let onPaint = () => {};
  const paint = new Promise((resolve) => { onPaint = resolve; });
  const handle = video.requestVideoFrameCallback?.((_, meta) => { painted = meta?.mediaTime ?? null; onPaint(); });
  const end = seekEnd(video);
  try {
    if (Math.abs(video.currentTime - t) > 1e-4 || video.seeking) {
      video.currentTime = t;
      try {
        await within(end.done, SEEK_MS, 'video', signal);
      } catch (e) {
        if (e.code === 'cancelado' || video.error) throw e;
      }
      if (video.seeking || video.readyState < 2) return null;
      if (handle != null) await Promise.race([paint, pause(PAINT_MS)]);
    }
    // O tempo verdadeiro da imagem, se for desta: a do salto anterior pode chegar atrasada.
    return painted != null && painted > t - 0.05 && painted < t + 0.02 ? painted : t;
  } finally {
    end.stop();
    if (handle != null) video.cancelVideoFrameCallback?.(handle);
  }
}

// O Safari guarda a memória de um canvas até lhe tirarem o tamanho.
const emptyCanvas = (canvas) => { canvas.width = 0; canvas.height = 0; };

function canvasFor(video, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext('2d');
  return {
    canvas,
    draw: () => {
      if (!context) throw new PoseVideoError('motor'); // sem memória para mais um canvas
      try {
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch (e) {
        throw new PoseVideoError('video', e);
      }
    },
    free: () => emptyCanvas(canvas),
  };
}

const enginePath = () => `${import.meta.env.BASE_URL}${__POSE_ENGINE_PATH__}/vision_wasm_internal`;

/* O código do motor que não chega dá um TypeError do browser, com a frase de cada um; um que chega e falha a correr, não. */
const NOT_LOADED = /dynamically imported module|importing a module script failed/i;
export const codeFailure = (e) => new PoseVideoError(NOT_LOADED.test(e?.message) ? 'rede' : 'motor', e);

/* Descarregar é a parte demorada e a que depende da rede: faz-se aqui, e não dentro do motor, para se
   poder cancelar a sério e para uma falha de rede não parecer um telemóvel que não dá. O modelo e o
   WebAssembly entregam-se já ao motor: são 23 MB, e não se podem descarregar outra vez se o browser não
   os guardar. O arranque (vision_wasm_internal.js, 0,3 MB) é o motor que o põe na página. */
async function download(signal) {
  const stop = new AbortController();
  const get = async (url) => {
    const res = await fetch(url, { signal: stop.signal });
    if (!res.ok) throw new PoseVideoError('motor', new Error(`${res.status} ${url}`));
    return res.arrayBuffer();
  };
  const files = Promise.all([
    get(`${import.meta.env.BASE_URL}pose/pose_landmarker_full.task`),
    get(`${enginePath()}.js`),
    get(`${enginePath()}.wasm`),
  ]);
  // Se um dos ficheiros também falha, é esse o motivo que conta.
  const code = import('@mediapipe/tasks-vision').catch(async (e) => { await files; throw codeFailure(e); });
  try {
    const [{ PoseLandmarker }, [model, , wasm]] = await within(Promise.all([code, files]), DOWNLOAD_MS, 'rede', signal);
    return { PoseLandmarker, model: new Uint8Array(model), wasm };
  } finally {
    stop.abort(); // cancelado, sem tempo ou falhado: o que ainda vinha a caminho para já
  }
}

/* O motor põe-se em variáveis globais enquanto arranca: dois ao mesmo tempo (cancelar e tentar outra
   vez) trocavam-se. Arrancam um de cada vez, mas um que encrave não prende os seguintes: cancelado,
   deixa de contar ao fim de um instante. */
let starting = Promise.resolve();

function startEngine({ PoseLandmarker, model, wasm }, delegate, surface, signal) {
  const mine = starting.then(async () => {
    stopIfCancelled(signal);
    const engine = enginePath();
    const before = new Set(document.body.querySelectorAll('script'));
    let fail;
    const failed = new Promise((_, reject) => { fail = reject; });
    const given = {
      instantiateWasm: (imports, done) => {
        WebAssembly.instantiate(wasm, imports).then(({ instance, module }) => done(instance, module)).catch(fail);
        return {};
      },
    };
    window.Module = given; // é daqui que o motor o lê ao arrancar
    try {
      return await Promise.race([failed, PoseLandmarker.createFromOptions(
        { wasmLoaderPath: `${engine}.js`, wasmBinaryPath: `${engine}.wasm` },
        { baseOptions: { modelAssetBuffer: model, delegate }, canvas: surface, runningMode: 'VIDEO', numPoses: 1 },
      )]);
    } finally {
      if (window.Module === given) delete window.Module;
      document.body.querySelectorAll('script').forEach((s) => { if (!before.has(s) && s.src.includes(engine)) s.remove(); });
    }
  });
  const dropped = new Promise((resolve) => { signal?.addEventListener('abort', () => setTimeout(resolve, RETRY_MS), { once: true }); });
  starting = Promise.race([mine.catch(() => {}), pause(ENGINE_MS), dropped]);
  return mine;
}

/** Fecha o motor e larga o contexto WebGL: o browser só deixa ter uns poucos, e o close() não o faz. */
function closeEngine(engine, surface) {
  try { engine?.close(); } catch { /* já estava fechado */ }
  try {
    (surface.getContext('webgl2') || surface.getContext('webgl'))?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* sem WebGL não há nada a largar */ }
  emptyCanvas(surface);
}

async function openEngine(kit, delegate, signal, deadline) {
  const surface = document.createElement('canvas');
  const work = startEngine(kit, delegate, surface, signal);
  try {
    const engine = await within(work, Math.min(ENGINE_MS, Math.max(0, deadline - Date.now())), 'motor', signal);
    return { engine, close: () => closeEngine(engine, surface) };
  } catch (e) {
    work.then((late) => closeEngine(late, surface), () => closeEngine(null, surface)); // chegou tarde: ninguém o vai usar
    throw e;
  }
}

/** Percorre o vídeo com um motor, nos momentos dados. Lança 'gpu' (interno) se a placa gráfica falhar. */
async function walk({ video, picture, kit, delegate, moments, signal, onProgress, deadline }) {
  const { engine, close } = await openEngine(kit, delegate, signal, deadline);
  try {
    const frames = [];
    let lost = 0;
    let stamp = 0;
    for (let k = 0; k < moments.length; k += 1) {
      stopIfCancelled(signal);
      if (Date.now() > deadline) throw new PoseVideoError('motor');
      const t = await seekTo(video, moments[k], signal);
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
        frames.push({ t, points: points && points.map(({ x, y, visibility }) => ({ x, y, visibility })) });
      }
      onProgress?.((k + 1) / moments.length);
      await pause(0); // o ecrã respira, e o botão de cancelar responde
    }
    return frames;
  } finally {
    close();
  }
}

const anyone = (frames) => frames.some((f) => f.points);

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
    onProgress?.(0);
    const kit = await download(signal);
    const deadline = Date.now() + WORK_MS;
    const total = Math.max(1, Math.floor(Math.min(video.duration, MAX_SECONDS) * FPS));
    const all = Array.from({ length: total }, (_, k) => k / FPS);
    const run = (delegate, moments = all, progress = onProgress) => walk({ video, picture, kit, delegate, moments, signal, onProgress: progress, deadline });
    const onCpu = async () => {
      onProgress?.(0);
      return { frames: await run('CPU'), width, height, delegate: 'CPU' };
    };
    let frames;
    try {
      frames = await run('GPU');
    } catch (e) {
      // Só se tenta outra vez pelo que a placa gráfica pode ter causado.
      if (e.code !== 'gpu' && !(e.code === 'motor' && e.cause)) throw e;
      return await onCpu();
    }
    /* Ninguém no vídeo todo: ou não há mesmo, ou a placa gráfica não dá conta. A CPU confirma em
       poucas imagens. Desistir da placa logo no início não serve: quem se filma sozinho demora a
       chegar ao lugar. */
    if (!anyone(frames)) {
      const some = Array.from({ length: Math.min(PROBE, total) }, (_, k) => all[Math.floor(((k + 0.5) * total) / Math.min(PROBE, total))]);
      const seen = await run('CPU', some, null).catch((e) => { if (e.code === 'cancelado') throw e; return []; });
      if (anyone(seen)) return await onCpu();
    }
    return { frames, width, height, delegate: 'GPU' };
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
    const deadline = Date.now() + GRAB_MS;
    for (const t of [...new Set(times)].filter((x) => x != null).sort((a, b) => a - b)) {
      if (Date.now() < deadline && await seekTo(video, t, signal) != null) {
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
