import { dist, fillGaps, median, quantile, smooth } from './geometry';
import { EXERCISES } from './exercises';
import { FRAMING, MAX_POINTS, MIN_RANGE, REPS, SEEN, TEMPO } from './limits';
import { countReps, findSeries, movements, timedDescents } from './reps';
import { pointText, reasonText } from './texts';

/* Avaliar a técnica por vídeo: dos pontos do corpo às repetições, às medidas e ao que se diz
   (specs/avaliar-tecnica.md). Funções puras: nem DOM, nem vídeo, nem relógio. */

// Os índices do MediaPipe: [lado esquerdo da pessoa, lado direito].
const JOINTS = {
  shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16], hip: [23, 24], knee: [25, 26],
  ankle: [27, 28], heel: [29, 30], toe: [31, 32], ear: [7, 8], nose: [0, 0],
};
const SIDES = ['esquerdo', 'direito'];

const isSeen = (q) => !!q && q.visibility >= SEEN.visibility
  && q.x >= -SEEN.outside && q.x <= 1 + SEEN.outside && q.y >= -SEEN.outside && q.y <= 1 + SEEN.outside;

const share = (list, test) => (list.length ? list.filter(test).length / list.length : 0);

/** Os pontos de uma imagem, de um lado, em píxeis reais; `seen` diz se uma articulação conta. */
function sideOf(frame, side, width, height) {
  if (!frame.points) return null;
  const p = { seen: {} };
  Object.entries(JOINTS).forEach(([name, ids]) => {
    const q = frame.points[ids[side]];
    p[name] = q ? { x: q.x * width, y: q.y * height } : null;
    p.seen[name] = isSeen(q);
  });
  return p;
}

const sees = (p, joints) => !!p && joints.every((j) => p.seen[j]);

/** Quanto uma articulação passeia, em troncos, sem contar uma ou outra imagem má. */
function drift(frames, joint, torso) {
  const pts = frames.filter((p) => sees(p, [joint])).map((p) => p[joint]);
  if (pts.length < frames.length * (1 - SEEN.maxUnseen)) return null;
  const spread = (k) => quantile(pts.map((q) => q[k]), 0.95) - quantile(pts.map((q) => q[k]), 0.05);
  return Math.hypot(spread('x'), spread('y')) / torso;
}

/* A câmara mexeu-se se os pés, que nestes exercícios não saem do sítio, passeiam pela imagem. Têm de
   ser os dois, e o tornozelo e a ponta: quem ajusta um pé ou levanta os calcanhares não mexeu o
   telemóvel. Sem pés à vista, a anca, só onde ela não entra no movimento. */
function cameraMoved(byside, kind, torso) {
  const feet = byside.flatMap((frames) => ['ankle', 'toe'].map((j) => drift(frames, j, torso))).filter((d) => d != null);
  if (feet.length) return Math.min(...feet) > FRAMING.maxFeetDrift;
  if (kind !== 'curl' && kind !== 'press') return false;
  const hips = byside.map((frames) => drift(frames, 'hip', torso)).filter((d) => d != null);
  return hips.length > 0 && Math.min(...hips) > FRAMING.maxHipDrift;
}

/* 'afinar' | 'bem' | 'margem'. Mais de metade das repetições têm de estar mal para se afinar, e mais
   de metade bem, sem nenhuma do lado errado do limite, para se dizer que está bem. `held` é a posição
   em si, onde o ponto só mede o que mudou: estar sempre torto não é estar bem. `calm` e `best` são a
   mesma medida feita de outra maneira, a mais severa e a mais branda: só se afirma com as duas. */
function judge(values, { bad, good, held = Infinity }) {
  const value = median(values.map((v) => v.value));
  const calm = (v) => v.calm ?? v.value;
  const upIsBad = good != null && bad > good;
  const beyond = (v, limit) => (upIsBad ? v >= limit : v <= limit);
  const most = (test) => values.filter(test).length > values.length / 2;
  if (most((v) => beyond(v.best ?? v.value, bad))) return { status: 'afinar', value };
  const isGood = good != null
    && most((v) => (upIsBad ? calm(v) <= good : calm(v) >= good))
    && !values.some((v) => beyond(calm(v), (bad + good) / 2) || v.held > held);
  return { status: isGood ? 'bem' : 'margem', value };
}

/** A repetição mais parecida com a mediana: é a que se mostra. */
const typical = (values, value) => values.reduce((a, b) => (Math.abs(b.value - value) < Math.abs(a.value - value) ? b : a));

const refuse = (reason, extra = {}) => ({ ok: false, reason, text: reasonText(reason), ...extra });

/**
 * @param {{ t: number, points: {x: number, y: number, visibility: number}[] | null }[]} frames
 *   as imagens por ordem, `t` em segundos, `points` os 33 do MediaPipe (0 a 1) ou null
 * @param {number} width  largura da imagem, já rodada, em píxeis
 * @param {number} height
 * @param {string} exerciseId  o id do catálogo (src/data/exerciseGuide.js)
 */
export function analyzeTechnique({ frames, width, height, exerciseId }) {
  const exercise = EXERCISES[exerciseId];
  if (!exercise) throw new Error(`Exercício sem avaliação da técnica: ${exerciseId}`);

  const times = frames.map((f) => f.t);
  const both = [0, 1].map((side) => frames.map((f) => sideOf(f, side, width, height)));

  // O lado que melhor se vê: primeiro em quantas imagens, depois com que certeza.
  const certainty = (side) => {
    const seen = frames.filter((f) => f.points);
    return seen.reduce((s, f) => s + Math.min(...exercise.needs.map((j) => f.points[JOINTS[j][side]]?.visibility ?? 0)), 0) / (seen.length || 1);
  };
  const score = [0, 1].map((side) => share(both[side], (p) => sees(p, exercise.needs)) + certainty(side) / 100);
  const side = score[0] > score[1] ? 0 : 1;
  const mine = both[side];

  const torsos = both.flat().filter((p) => sees(p, ['shoulder', 'hip'])).map((p) => dist(p.shoulder, p.hip));
  if (!torsos.length) return refuse('corpo');
  const torso = median(torsos);

  /* Uma série: o que `measure` dá em cada imagem em que as articulações se veem, com os buracos
     preenchidos e suavizada `rounds` vezes. */
  const seriesOf = (joints) => (measure, rounds = 1) => {
    let s = fillGaps(mine.map((p) => (sees(p, joints) ? measure(p) : null)), times);
    for (let k = 0; k < rounds; k += 1) s = smooth(s);
    return s;
  };
  /* A média dos dois lados. Uma mão mais perto do telemóvel do que o ombro vê-se mais alta ou mais
     baixa do que está; na outra o erro é o contrário. */
  const bothSides = (joints) => (measure) => {
    const [a, b] = both.map((frames) => frames.map((p) => (sees(p, joints) ? measure(p) : null)));
    return smooth(fillGaps(a.map((v, i) => (v == null || b[i] == null ? null : (v + b[i]) / 2)), times));
  };
  /* O tamanho do tronco à volta de cada momento (cerca de 1 s): quem anda para o telemóvel cresce na
     imagem, e isso não é movimento. */
  const trunk = fillGaps(mine.map((p) => (sees(p, ['shoulder', 'hip']) ? dist(p.shoulder, p.hip) : null)), times);
  const scale = trunk.map((_, i) => median(trunk.slice(Math.max(0, i - 7), i + 8)) || torso);
  const signal = seriesOf(exercise.needs)(exercise.signal).map((v, i) => (v != null && exercise.inTorsos ? v / scale[i] : v));
  let turns = findSeries(signal, times, { minRange: MIN_RANGE[exercise.kind], rest: exercise.rest });
  const reps = countReps(movements(turns, exercise.downTo));

  /* Só interessa a série: quem carrega em gravar e vai para o lugar aparece cortado e a andar, e isso
     não estraga a medição. Sem repetições suficientes, procura-se o motivo no vídeo todo. */
  const during = (list, set = turns) => (reps >= REPS.min ? list.slice(set[0].i, set[set.length - 1].i + 1) : list);

  if (torso / Math.min(width, height) < FRAMING.minTorso) return refuse('longe');
  if (1 - share(during(mine), (p) => sees(p, exercise.needs)) > SEEN.maxUnseen) return refuse('corpo');
  const moved = (list) => cameraMoved(both.map(list), exercise.kind, torso);
  if (reps < REPS.min) {
    // As pontas do vídeo são de quem anda até ao sítio: olha-se só para o meio.
    if (moved((list) => list.slice(Math.floor(list.length / 4), Math.ceil((list.length * 3) / 4)))) return refuse('camara');
  } else if (moved((list) => during(list))) {
    // Se só se mexe no primeiro ou no último movimento, foi a pessoa a chegar ou a sair: ficam de fora.
    const inner = turns.slice(1, -1).map((t, k, all) => ({ ...t, edge: k === 0 || k === all.length - 1 }));
    if (inner.length < 3 || moved((list) => during(list, inner))) return refuse('camara');
    turns = inner;
  }
  const moves = movements(turns, exercise.downTo);
  const shoulders = during(both[0]).map((p, k) => {
    const q = during(both[1])[k];
    return sees(p, ['shoulder']) && sees(q, ['shoulder']) ? Math.abs(p.shoulder.x - q.shoulder.x) / torso : null;
  });
  if (median(shoulders) > FRAMING.maxShoulders) return refuse('de_lado');
  if (reps < REPS.min) return refuse(reps === 1 ? 'uma_repeticao' : 'sem_repeticoes', { reps });

  const hasGap = (a, b) => {
    let last = times[a];
    for (let i = a; i <= b; i += 1) {
      if (sees(mine[i], exercise.needs)) last = times[i];
      else if (times[i] - last > SEEN.maxGapS) return true;
    }
    return false;
  };

  /* Perto de um buraco, a curva é uma conta a direito: a viragem verdadeira pode ter sido lá dentro.
     Uma imagem má sozinha não chega para isso. */
  const blindTo = (joints) => {
    const holes = [];
    let last = -Infinity;
    [...mine.map((p, i) => (sees(p, joints) ? times[i] : null)), Infinity].forEach((t, i) => {
      if (t == null) return;
      if (t - last > SEEN.blinkS && !(i > 0 && mine[i - 1] && sees(mine[i - 1], joints))) holes.push([last, t]);
      last = t;
    });
    return (i) => holes.some(([from, to]) => times[i] > from - SEEN.nearS && times[i] < to + SEEN.nearS);
  };

  const toImage = (q) => ({ x: q.x / width, y: q.y / height });
  const segmentsAt = (i, joints, draw) => {
    // O momento pode calhar numa imagem em que a articulação falhou: mostra-se a mais próxima.
    const near = mine.map((p, k) => (sees(p, joints) ? Math.abs(k - i) : Infinity));
    const k = near.indexOf(Math.min(...near));
    return { time: times[k], segments: draw(mine[k]).map((s) => ({ ...s, from: toImage(s.from), to: toImage(s.to) })) };
  };
  const results = [];
  const add = (id, status, value, rest) => results.push({ id, status, value, ...pointTextOf(id, status, value), ...rest });

  const descents = timedDescents(signal, times, moves, { hasGap, isBlind: blindTo(exercise.needs) })
    .map((d) => ({ ...d, i: Math.round((d.start + d.stop) / 2), value: d.seconds, calm: Math.min(d.seconds * 0.95, d.crossing), best: Math.max(d.seconds, d.crossing) }));
  if (descents.length >= TEMPO.minCount) {
    const { status, value } = judge(descents, TEMPO);
    const shown = typical(descents, value);
    add('tempo', status, value, { span: [times[shown.start], times[shown.stop]], ...segmentsAt(shown.i, exercise.needs, exercise.draw) });
  }

  exercise.points.forEach((point) => {
    const joints = [...exercise.needs, ...(point.needs || [])];
    const visible = 1 - share(during(mine), (p) => sees(p, joints)) <= SEEN.maxUnseen;
    const seenFrames = during(mine).filter((p) => sees(p, joints));
    const values = visible ? point.values({ turns, series: seriesOf(joints), bothSides, scale, frames: seenFrames }) : null;
    if (values === null) { add(point.id, 'nao_vi', null, { time: null, segments: [] }); return; }
    const isBlind = blindTo(joints);
    const real = values.filter((v) => Number.isFinite(v.value) && !isBlind(v.i));
    if (real.length <= values.length / 2) return; // o que sobra pode ser só apanhar o peso
    const { status, value } = judge(real, point);
    add(point.id, status, value, segmentsAt(typical(real, value).i, joints, point.draw));
  });

  const order = ['afinar', 'bem', 'nao_vi'];
  return {
    ok: true,
    reps,
    side: SIDES[side],
    points: order.flatMap((status) => results.filter((r) => r.status === status)).slice(0, MAX_POINTS),
    measures: results.map(({ id, status, value }) => ({ id, status, value })),
  };
}

const pointTextOf = (id, status, value) => (status === 'margem' ? {} : pointText(id, status, value));
