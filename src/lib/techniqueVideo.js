import { analyzeTechnique, reasonText } from '../utils/technique';
import { grabVideoFrames, measurePoseVideo, PoseVideoError } from './poseVideo';

/* A avaliação inteira, para o ecrã: vídeo → pontos do corpo → o que se diz → as imagens de cada
   ponto. Chama-se com import(), para não pesar no arranque (ver poseVideo.js). */

/* Com a app em segundo plano ou o ecrã apagado, o telemóvel para o vídeo e pode tirar a placa gráfica
   ao motor: a medição acaba ali, como se a pessoa tivesse cancelado, e a seguinte começa do zero. */
function watchApp(signal) {
  const stop = new AbortController();
  const cancel = () => stop.abort();
  const onVisibility = () => { if (document.visibilityState === 'hidden') cancel(); };
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel);
  document.addEventListener('visibilitychange', onVisibility);
  // O ecrã não se apaga a meio, onde o browser o deixa pedir.
  let lock = null;
  Promise.resolve(navigator.wakeLock?.request('screen')).then((l) => { if (stop.signal.aborted) l?.release(); else lock = l; }).catch(() => {});
  return {
    signal: stop.signal,
    end: () => {
      signal?.removeEventListener('abort', cancel);
      document.removeEventListener('visibilitychange', onVisibility);
      cancel(); // o que ficou para trás para, e um ecrã preso tarde demais solta-se
      lock?.release().catch(() => {});
    },
  };
}

/**
 * @param {Blob} file
 * @param {string} exerciseId
 * @param {{ signal?: AbortSignal, onProgress?: (fraction: number) => void }} [options]
 * @returns {Promise<object>} o resultado de analyzeTechnique, com `image` (data: URL ou null) em cada
 *   ponto e `width`/`height` da imagem; ou { ok: false, reason, text }. Nunca rejeita, a não ser que se
 *   cancele ou que a app saia do ecrã a meio: aí rejeita com code 'cancelado'.
 */
export async function evaluateTechnique(file, exerciseId, { signal, onProgress } = {}) {
  const app = watchApp(signal);
  const options = { signal: app.signal };
  try {
    const { frames, width, height, delegate } = await measurePoseVideo(file, { ...options, onProgress });
    const result = analyzeTechnique({ frames, width, height, exerciseId });
    if (!result.ok) return result;
    // Com as medidas feitas, faltar uma imagem não deita fora o resultado.
    const images = await grabVideoFrames(file, result.points.map((p) => p.time), options).catch((e) => { if (app.signal.aborted) throw e; return []; });
    return { ...result, width, height, delegate, points: result.points.map((p, i) => ({ ...p, image: images[i] ?? null })) };
  } catch (e) {
    if (app.signal.aborted) throw e instanceof PoseVideoError && e.code === 'cancelado' ? e : new PoseVideoError('cancelado', e);
    // O que não se previu (um browser sem memória, por exemplo) também tem de chegar ao ecrã com texto.
    const reason = e instanceof PoseVideoError && reasonText(e.code) ? e.code : 'motor';
    return { ok: false, reason, text: reasonText(reason) };
  } finally {
    app.end();
  }
}
