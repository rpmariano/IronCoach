import { analyzeTechnique, reasonText } from '../utils/technique';
import { grabVideoFrames, measurePoseVideo, PoseVideoError } from './poseVideo';

/* A avaliação inteira, para o ecrã: vídeo → pontos do corpo → o que se diz → as imagens de cada
   ponto. Chama-se com import(), para não pesar no arranque (ver poseVideo.js). */

/**
 * @param {Blob} file
 * @param {string} exerciseId
 * @param {{ signal?: AbortSignal, onProgress?: (fraction: number) => void }} [options]
 * @returns {Promise<object>} o resultado de analyzeTechnique, com `image` (data: URL ou null) em cada
 *   ponto e `width`/`height` da imagem; ou { ok: false, reason, text }. Nunca rejeita, a não ser que se
 *   cancele: aí rejeita com code 'cancelado'.
 */
export async function evaluateTechnique(file, exerciseId, { signal, onProgress } = {}) {
  try {
    const { frames, width, height, delegate } = await measurePoseVideo(file, { signal, onProgress });
    const result = analyzeTechnique({ frames, width, height, exerciseId });
    if (!result.ok) return result;
    const images = await grabVideoFrames(file, result.points.map((p) => p.time), { signal });
    return { ...result, width, height, delegate, points: result.points.map((p, i) => ({ ...p, image: images[i] })) };
  } catch (e) {
    if (!(e instanceof PoseVideoError) || e.code === 'cancelado') throw e;
    return { ok: false, reason: e.code, text: reasonText(e.code) };
  }
}
