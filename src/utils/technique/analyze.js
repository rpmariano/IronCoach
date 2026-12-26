import { dist, fillGaps, median, quantile, smooth } from './geometry';
import { EXERCISES } from './exercises';
import { FRAMING, MAX_POINTS, MIN_RANGE, REPS, SEEN, TEMPO } from './limits';
import { countReps, findSeries, movements, timedDescents } from './reps';
import { steadySides } from './sides';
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

/** Só o troço seguido mais comprido com valor; o resto a null. */
function longestRun(series) {
  let best = [0, 0];
  let from = 0;
  [...series, null].forEach((v, i) => {
    if (v != null) return;
    if (i - from > best[1] - best[0]) best = [from, i];
    from = i + 1;
  });
  return series.map((v, i) => (i >= best[0] && i < best[1] ? v : null));
}

const refuse = (reason, extra = {}) => ({ ok: false, reason, text: reasonText(reason), ...extra });

/**
 * @param {{ t: number, points: {x: number, y: number, visibility: number}[] | null }[]} frames
 *   as imagens por ordem, `t` em segundos, `points` os 33 do MediaPipe (0 a 1) ou null
 * @param {number} width  largura da imagem, já rodada, em píxeis
 * @param {number} height
 * @param {string} exerciseId  o id do catálogo (src/data/exerciseGuide.js)
 */
export function analyzeTechnique({ frames: raw, width, height, exerciseId }) {
  const exercise = EXERCISES[exerciseId];
  if (!exercise) throw new Error(`Exercício sem avaliação da técnica: ${exerciseId}`);

  const times = raw.map((f) => f.t);
  const sidesOf = (list) => [0, 1].map((side) => list.map((f) => sideOf(f, side, width, height)));
  const torsoOf = (sides) => median(sides.flat().filter((p) => sees(p, ['shoulder', 'hip'])).map((p) => dist(p.shoulder, p.hip)));
  const rough = torsoOf(sidesOf(raw));
  if (!rough) return refuse('corpo');
  const frames = steadySides(raw, width, height, rough);
  const both = sidesOf(frames);

  // O lado que melhor se vê: primeiro em quantas imagens, depois com que certeza.
  const certainty = (side) => {
    const seen = frames.filter((f) => f.points);
    return seen.reduce((s, f) => s + Math.min(...exercise.needs.map((j) => f.points[JOINTS[j][side]]?.visibility ?? 0)), 0) / (seen.length || 1);
  };
  const score = [0, 1].map((side) => share(both[side], (p) => sees(p, exercise.needs)) + certainty(side) / 100);
  const side = score[0] > score[1] ? 0 : 1;
  const mine = both[side];

  const torso = torsoOf(both) || rough;

  /* Uma série: o que `measure` dá em cada imagem em que as articulações se veem, com os buracos
     preenchidos e suavizada `rounds` vezes. */
  const seriesOf = (joints) => (measure, rounds = 1) => {
    let s = fillGaps(mine.map((p) => (sees(p, joints) ? measure(p) : null)), times);
    for (let k = 0; k < rounds; k += 1) s = smooth(s);
    return s;
  };
  /* A média dos dois lados, só onde os dois se viram: perto de uma imagem boa para trás e outra para a frente. Preencher
     um buraco maior ligava a mão em cima à mão em cima, e o fundo do movimento desaparecia. */
  const bothSides = (joints) => (measure) => {
    const [a, b] = both.map((list) => list.map((p) => (sees(p, joints) ? measure(p) : null)));
    const mean = a.map((v, i) => (v == null || b[i] == null ? null : (v + b[i]) / 2));
    const near = (dir) => {
      let last = null;
      const out = [];
      for (let k = dir > 0 ? 0 : mean.length - 1; k >= 0 && k < mean.length; k += dir) {
        if (mean[k] != null) last = times[k];
        out[k] = last != null && Math.abs(times[k] - last) <= SEEN.blinkS;
      }
      return out;
    };
    const [before, after] = [near(1), near(-1)];
    return smooth(fillGaps(mean, times)).map((v, i) => (before[i] && after[i] ? v : null));
  };
  /* O tamanho do tronco à volta de cada momento (cerca de 1 s): quem anda para o telemóvel cresce na
     imagem, e isso não é movimento. */
  const trunk = fillGaps(mine.map((p) => (sees(p, ['shoulder', 'hip']) ? dist(p.shoulder, p.hip) : null)), times);
  const scale = trunk.map((_, i) => median(trunk.slice(Math.max(0, i - 7), i + 8)) || torso);
  const signal = seriesOf(exercise.needs)(exercise.signal).map((v, i) => (v != null && exercise.inTorsos ? v / scale[i] : v));
  let turns = findSeries(signal, times, { minRange: MIN_RANGE[exercise.kind], rest: exercise.rest });
  let reps = countReps(movements(turns, exercise.downTo));
  let half = false;
  /* Quem faz só meio movimento também está a fazer a série: procura-se outra vez, com menos, mas só onde a posição não
     deixa dúvidas. Com uma repetição inteira não: os vaivéns pequenos à volta dela são de quem ajusta a pega. Conta-se
     sem `rest`, que corta as pontas: no peso morto, quem começa e acaba dobrado ficava com zero. */
  const whole = () => countReps(movements(findSeries(signal, times, { minRange: MIN_RANGE[exercise.kind] }), exercise.downTo));
  if (reps === 0 && exercise.half && whole() === 0) {
    const { minRange, inside } = exercise.half;
    const clear = signal.map((v) => (v != null && inside(v) ? v : null));
    const again = findSeries(longestRun(clear), times, { minRange, rest: exercise.rest });
    const found = countReps(movements(again, exercise.downTo));
    if (found >= REPS.min) { turns = again; reps = found; half = true; }
  }

  /* Só interessa a série: quem carrega em gravar e vai para o lugar aparece cortado e a andar, e isso
     não estraga a medição. Sem repetições suficientes, procura-se o motivo no vídeo todo. */
  const during = (list, set = turns) => (reps >= REPS.min ? list.slice(set[0].i, set[set.length - 1].i + 1) : list);

  if (torso / Math.min(width, height) < FRAMING.minTorso) return refuse('longe');
  const unseen = () => 1 - share(during(mine), (p) => sees(p, exercise.needs)) > SEEN.maxUnseen;
  if (unseen()) return refuse('corpo');
  const moved = (list) => cameraMoved(both.map(list), exercise.kind, torso);
  if (reps < REPS.min) {
    // As pontas do vídeo são de quem anda até ao sítio: olha-se só para o meio.
    if (moved((list) => list.slice(Math.floor(list.length / 4), Math.ceil((list.length * 3) / 4)))) return refuse('camara');
  } else if (moved((list) => during(list))) {
    // Se só se mexe no primeiro ou no último movimento, foi a pessoa a chegar ou a sair: ficam de fora.
    const inner = turns.slice(1, -1).map((t, k, all) => ({ ...t, edge: k === 0 || k === all.length - 1 }));
    if (inner.length < 3 || moved((list) => during(list, inner))) return refuse('camara');
    turns = inner;
    if (unseen()) return refuse('corpo'); // o que sobra também tem de se ver
  }
  const moves = movements(turns, exercise.downTo);
  /* De que lado se filma: pela distância entre os ombros; sem o de lá à vista, entre as ancas. Sem nenhum dos pares, não
     se sabe, e então não se diz que nada está bem. */
  const gapOf = (joint, axis) => {
    const [p, q] = both.map((list) => during(list));
    const gaps = p.map((a, k) => (sees(a, [joint]) && sees(q[k], [joint]) ? axis(a[joint], q[k][joint]) / torso : null)).filter((v) => v != null);
    return gaps.length >= p.length * FRAMING.minPairs ? median(gaps) : null;
  };
  const apart = (a, b) => Math.abs(a.x - b.x);
  const wide = { shoulder: gapOf('shoulder', apart), hip: gapOf('hip', apart) };
  if (wide.shoulder != null ? wide.shoulder > FRAMING.maxShoulders : wide.hip > FRAMING.farHips) return refuse('de_lado');
  const fromSide = wide.shoulder != null || (wide.hip != null && wide.hip <= FRAMING.maxHips);
  // Quanto o ombro de cá se vê mais alto do que o de lá, em troncos: é o erro da perspetiva.
  const nearHigher = gapOf('shoulder', side === 0 ? (a, b) => b.y - a.y : (a, b) => a.y - b.y);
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
  const add = (id, said, value, rest) => {
    const status = said === 'bem' && !fromSide ? 'margem' : said;
    results.push({ id, status, value, ...pointTextOf(id, status, value), ...rest });
  };

  const descents = timedDescents(signal, times, moves, { hasGap, isBlind: blindTo(exercise.needs) })
    .map((d) => ({ ...d, i: Math.round((d.start + d.stop) / 2), value: d.seconds, calm: Math.min(d.seconds * 0.95, d.crossing), best: Math.max(d.seconds, d.crossing) }));
  // Num movimento tão curto, o erro da câmara pesa demais para se cronometrar.
  if (descents.length >= TEMPO.minCount && !half) {
    const { status, value } = judge(descents, TEMPO);
    const shown = typical(descents, value);
    add('tempo', status, value, { span: [times[shown.start], times[shown.stop]], ...segmentsAt(shown.i, exercise.needs, exercise.draw) });
  }

  exercise.points.forEach((point) => {
    const joints = [...exercise.needs, ...(point.needs || [])];
    const visible = 1 - share(during(mine), (p) => sees(p, joints)) <= SEEN.maxUnseen;
    const seenFrames = during(mine).filter((p) => sees(p, joints));
    const values = visible ? point.values({ turns, series: seriesOf(joints), bothSides, nearHigher, scale, frames: seenFrames }) : null;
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
