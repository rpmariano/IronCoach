import { quantile } from './geometry';
import { REPS, TEMPO_EDGES } from './limits';

/* Repetições e descidas, a partir do sinal principal de cada exercício (já suavizado e sem buracos). */

/** Os pontos de viragem (máximos e mínimos à vez). `edge`: é a ponta do vídeo, não uma viragem. */
export function turningPoints(signal, minRange) {
  const idx = signal.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
  if (idx.length < 5) return [];
  const range = quantile(signal, 0.95) - quantile(signal, 0.05);
  if (range < minRange) return [];
  const step = range * REPS.hysteresis;
  const turns = [];
  let hi = idx[0];
  let lo = idx[0];
  let dir = 0;
  idx.forEach((i) => {
    if (signal[i] > signal[hi]) hi = i;
    if (signal[i] < signal[lo]) lo = i;
    if (dir >= 0 && signal[hi] - signal[i] >= step) {
      turns.push({ i: hi, type: 'max' }); dir = -1; lo = i;
    } else if (dir <= 0 && signal[i] - signal[lo] >= step) {
      turns.push({ i: lo, type: 'min' }); dir = 1; hi = i;
    }
  });
  if (!turns.length) return [];
  turns.push(dir > 0 ? { i: hi, type: 'max' } : { i: lo, type: 'min' });
  const first = idx[0];
  const last = idx[idx.length - 1];
  return turns.map((t) => ({ ...t, value: signal[t.i], edge: t.i <= first + 1 || t.i >= last - 1 }));
}

/** Os movimentos entre viragens. `down`: é a descida do peso (downTo diz para que lado ela vai). */
export function movements(turns, downTo) {
  return turns.slice(1).map((to, k) => ({ from: turns[k], to, down: to.type === downTo }));
}

/** Uma repetição é uma subida e uma descida, comece por onde começar. */
export const countReps = (moves) => Math.min(moves.filter((m) => m.down).length, moves.filter((m) => !m.down).length);

/* Quando a descida começa e acaba. Não se conta de viragem a viragem: quem espera em cima antes de
   descer ficava com uma descida lenta. Parte-se do momento mais rápido para cada lado, até o
   movimento quase parar; uma pausa a meio, com caminho ainda por fazer, não o acaba. */
export function moveSpan(signal, times, { from, to }) {
  const a = from.i;
  const b = to.i;
  const range = Math.abs(to.value - from.value);
  const speed = (i) => {
    const p = Math.max(a, i - 1);
    const n = Math.min(b, i + 1);
    return n > p ? ((signal[n] - signal[p]) * Math.sign(to.value - from.value)) / (times[n] - times[p]) : 0;
  };
  let peak = a;
  for (let i = a; i <= b; i += 1) if (speed(i) > speed(peak)) peak = i;
  const slow = Math.max(speed(peak) * TEMPO_EDGES.ofPeak, range * TEMPO_EDGES.ofRangePerS);
  const walk = (dir, end) => {
    let i = peak;
    while (i !== end) {
      const stopped = speed(i) < slow && (i + dir === end || speed(i + dir) < slow);
      if (stopped && Math.abs(signal[end] - signal[i]) < range * TEMPO_EDGES.pausedLeft) break;
      i += dir;
    }
    return i;
  };
  const start = walk(-1, a);
  const stop = walk(1, b);
  return { start, stop, seconds: times[stop] - times[start] };
}

/* As descidas que se podem cronometrar: inteiras, e sem um buraco grande no meio. */
export function timedDescents(signal, times, moves, hasGap) {
  const size = quantile(moves.map((m) => Math.abs(m.to.value - m.from.value)), 0.5);
  return moves
    .filter((m) => m.down && !hasGap(m.from.i, m.to.i))
    .filter((m) => !(m.from.edge || m.to.edge) || Math.abs(m.to.value - m.from.value) >= size * REPS.complete)
    .map((m) => moveSpan(signal, times, m));
}
