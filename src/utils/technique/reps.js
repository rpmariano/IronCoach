import { median, quantile } from './geometry';
import { REPS, TEMPO, TEMPO_EDGES } from './limits';

/* Repetições e descidas, a partir do sinal principal de cada exercício (já suavizado e sem buracos).

   Quem se filma sozinho apanha os pesos, anda até ao sítio e volta. A série é só a parte em que o
   mesmo movimento se repete: nada do que está antes ou depois entra nas contas. */

/** Os máximos e mínimos à vez, com movimentos de pelo menos `step`. As pontas são os extremos do
 *  tempo que sobra, não viragens. */
export function turningPoints(signal, step) {
  const idx = signal.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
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
  if (turns.length) turns.push(dir > 0 ? { i: hi, type: 'max' } : { i: lo, type: 'min' });
  return turns.map((t) => ({ ...t, value: signal[t.i] }));
}

const size = (a, b) => Math.abs(b.value - a.value);

/** Os troços de viragens seguidas em que os movimentos têm todos mais ou menos o mesmo tamanho. */
function evenRuns(turns, minRange) {
  const sizes = turns.slice(1).map((t, k) => size(turns[k], t));
  return sizes.map((_, from) => {
    let small = Infinity;
    let big = 0;
    let to = from;
    while (to < sizes.length) {
      small = Math.min(small, sizes[to]);
      big = Math.max(big, sizes[to]);
      if (small < minRange || small < big * REPS.alike) break;
      to += 1;
    }
    return { turns, from, to };
  }).filter((run) => run.to > run.from);
}

/* Subir os halteres do chão e empurrá-los logo é um só movimento, maior do que os outros: corta-se à
   altura em que os outros viram. */
function trimmed(signal, { turns, from, to }) {
  const list = turns.slice(from, to + 1);
  const amp = median(list.slice(1).map((t, k) => size(list[k], t)));
  const inner = list.length > 2 ? list.slice(1, -1) : list;
  const cut = (near, far) => {
    const level = median(inner.filter((t) => t.type === far.type).map((t) => t.value));
    const over = level == null ? 0 : Math.sign(far.value - near.value) * (far.value - level);
    if (over <= amp * REPS.stray) return null;
    const dir = Math.sign(far.i - near.i);
    let i = near.i;
    while (i !== far.i && Math.abs(signal[i] - level) > amp * REPS.reached) i += dir;
    return { ...far, i, value: signal[i], cut: true };
  };
  const last = list.length - 1;
  const head = (turns[from - 1] && cut(list[0], turns[from - 1])) || null;
  const tail = (turns[to + 1] && cut(list[last], turns[to + 1])) || null;
  return [
    ...(head ? [head, list[0]] : [cut(list[1], list[0]) || list[0]]),
    ...list.slice(1, -1),
    ...(tail ? [list[last], tail] : [cut(list[last - 1], list[last]) || list[last]]),
  ];
}

/**
 * A série: as viragens do primeiro ao último movimento, com as pontas onde ele começa e onde acaba
 * (`edge`), e não algures no tempo parado. `rest`: a posição em que se começa e acaba, quando só pode
 * ser uma; meio movimento a mais nas pontas é apanhar ou pousar o peso.
 */
export function findSeries(signal, times, { minRange, rest }) {
  /* Procura-se com vários tamanhos de movimento, porque o maior do vídeo pode ser o de apanhar os
     pesos. Fica o troço com repetições que cheguem e, entre esses, o que tem mais movimento. */
  const range = quantile(signal, 1) - quantile(signal, 0);
  let list = [];
  let best = 0;
  for (let step = range * 0.5; step >= minRange * 0.5; step *= 0.8) {
    evenRuns(turningPoints(signal, step), minRange).forEach((run) => {
      const found = trimmed(signal, run);
      const moved = found.slice(1).reduce((s, t, k) => s + size(found[k], t) ** 2, 0) / range ** 2;
      const score = moved + (found.length > REPS.min * 2 ? 1000 : 0);
      if (score > best * 1.02) { best = score; list = found; }
    });
  }
  if (rest && list.length && list[0].type !== rest) list = list.slice(1);
  if (rest && list.length && list[list.length - 1].type !== rest) list = list.slice(0, -1);
  if (list.length < 2) return [];

  const last = list.length - 1;
  const start = list[0].cut ? list[0].i : moveSpan(signal, times, { from: list[0], to: list[1] }).start;
  const stop = list[last].cut ? list[last].i : moveSpan(signal, times, { from: list[last - 1], to: list[last] }).stop;
  const ends = [{ ...list[0], i: start }, { ...list[last], i: stop }].map((t) => ({ ...t, value: signal[t.i], edge: true }));

  /* Lá dentro, contam também as viragens mais pequenas: quem só abre a meio entre duas repetições não
     fez uma só, grande. */
  const amp = median(list.slice(1).map((t, k) => size(list[k], t)));
  const inside = turningPoints(signal.map((v, i) => (i < start || i > stop ? null : v)), amp * REPS.hysteresis).slice(1, -1);
  if (inside.length < last - 1) return [ends[0], ...list.slice(1, -1), ends[1]].map((t) => ({ edge: false, ...t }));
  return [ends[0], ...inside.map((t) => ({ ...t, edge: false })), ends[1]];
}

/** Os movimentos entre viragens. `down`: é a descida do peso (downTo diz para que lado ela vai). */
export function movements(turns, downTo) {
  return turns.slice(1).map((to, k) => ({ from: turns[k], to, down: to.type === downTo }));
}

/** Uma repetição é uma subida e uma descida, comece por onde começar. */
export const countReps = (moves) => Math.min(moves.filter((m) => m.down).length, moves.filter((m) => !m.down).length);

/* Quando um movimento começa e acaba. Não se conta de viragem a viragem: quem espera em cima antes de
   descer ficava com uma descida lenta. Parte-se do momento mais rápido para cada lado, até o
   movimento quase parar; uma pausa a meio, com caminho ainda por fazer, não o acaba. */
export function moveSpan(signal, times, { from, to }) {
  const a = from.i;
  const b = to.i;
  const range = Math.abs(to.value - from.value);
  const sign = Math.sign(to.value - from.value);
  const speed = (i) => {
    const p = Math.max(a, i - 2);
    const n = Math.min(b, i + 2);
    return n > p ? ((signal[n] - signal[p]) * sign) / (times[n] - times[p]) : 0;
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
  // A outra conta: de sair de uma ponta a chegar à outra. Quem cai depressa e trava no fim engana a
  // velocidade, mas esta não.
  const near = range * TEMPO_EDGES.off;
  let leaves = a;
  let arrives = b;
  while (leaves < b && Math.abs(signal[leaves] - from.value) < near) leaves += 1;
  for (let i = leaves; i < b; i += 1) if (Math.abs(signal[i] - from.value) < near) leaves = i;
  for (let i = b; i > leaves; i -= 1) if (Math.abs(signal[i] - to.value) < near) arrives = i;
  return {
    start,
    stop,
    seconds: (times[stop] - times[start]) * TEMPO.whole,
    crossing: (times[arrives] - times[leaves]) * TEMPO.crossed,
  };
}

/* As descidas que se podem cronometrar: inteiras, com as duas pontas à vista e sem um buraco grande
   no meio. */
export function timedDescents(signal, times, moves, { hasGap, isBlind }) {
  const usual = median(moves.map((m) => size(m.from, m.to)));
  return moves
    .filter((m) => m.down && !m.from.cut && !m.to.cut && !hasGap(m.from.i, m.to.i))
    .filter((m) => size(m.from, m.to) >= usual * (m.from.edge || m.to.edge ? REPS.complete : REPS.alike))
    .map((m) => moveSpan(signal, times, m))
    .filter((d) => !isBlind(d.start) && !isBlind(d.stop));
}
