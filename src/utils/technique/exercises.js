import { angleAt, dist, leanDown, leanUp, median, quantile } from './geometry';
import { CURL, HALF_HINGE, HALF_PRESS, HINGE, PRESS, SQUAT } from './limits';

/* O que se mede em cada exercício (specs/avaliar-tecnica.md). Cada medida devolve um valor por
   repetição, com a imagem em que aconteceu; analyze.js junta-as e decide.

   `p` são os pontos de uma imagem, do lado escolhido, em píxeis reais.

   O que ficou de fora, por não se medir com honestidade de lado:
   - «Esticas os braços em cima» (press). Um braço dobrado para o lado, com os cotovelos abertos,
     vê-se direito de perfil. O contrário já é seguro: um braço direito nunca se vê dobrado, por isso
     «Estica os braços em cima» fica. */

const at = (turns, type, { edges = true } = {}) => turns.filter((t) => t.type === type && (edges || !t.edge));
const bar = (from, to, kind = 'body') => ({ from, to, kind });

/** De cada viragem do tipo `type`, a viragem anterior e a seguinte. */
const withSides = (turns, type) => turns
  .map((t, k) => ({ turn: t, before: turns[k - 1], after: turns[k + 1] }))
  .filter((r) => r.turn.type === type && (r.before || r.after));

const arm = (p) => [bar(p.shoulder, p.elbow), bar(p.elbow, p.wrist)];
const leg = (p) => [bar(p.hip, p.knee), bar(p.knee, p.ankle)];
const vertical = (from, length) => bar(from, { x: from.x, y: from.y - length }, 'reference');

/** Para que lado a pessoa está virada: 1 direita, -1 esquerda, null se não dá para saber. */
function facingBy(frames, pair) {
  const votes = frames.map(pair).filter((v) => v != null && v !== 0).map(Math.sign);
  const sum = votes.reduce((s, v) => s + v, 0);
  return votes.length && Math.abs(sum) >= votes.length * 0.6 ? Math.sign(sum) : null;
}

const elbowAngle = (p) => angleAt(p.shoulder, p.elbow, p.wrist);
/* O cotovelo só dobra para a frente: o lado para onde o antebraço vira diz para onde a pessoa olha, tenha o braço
   avançado o que tiver. A posição da mão não chega: com o cotovelo muito à frente, ela fica atrás dele. */
const bendsTo = (p) => (p.wrist.x - p.elbow.x) * (p.elbow.y - p.shoulder.y) - (p.wrist.y - p.elbow.y) * (p.elbow.x - p.shoulder.x);
const kneeAngle = (p) => angleAt(p.hip, p.knee, p.ankle);
const hipAngle = (p) => angleAt(p.shoulder, p.hip, p.knee);
const trunkLean = (p) => leanUp(p.hip, p.shoulder);

const handHeight = (p) => p.shoulder.y - p.wrist.y;

const curl = {
  kind: 'curl',
  needs: ['shoulder', 'elbow', 'wrist', 'hip'],
  signal: elbowAngle,
  downTo: 'max',
  draw: arm,
  points: [
    {
      id: 'curl_baixo',
      ...CURL.bottom,
      // Só onde volta a subir: a primeira e a última posição do vídeo não dizem nada.
      values: ({ turns }) => at(turns, 'max', { edges: false }).map((t) => ({ i: t.i, value: t.value })),
      draw: (p) => {
        const u = dist(p.shoulder, p.elbow) || 1;
        const l = dist(p.elbow, p.wrist) / u;
        const straight = { x: p.elbow.x + (p.elbow.x - p.shoulder.x) * l, y: p.elbow.y + (p.elbow.y - p.shoulder.y) * l };
        return [...arm(p), bar(p.elbow, straight, 'reference')];
      },
    },
    {
      id: 'curl_cima',
      ...CURL.top,
      values: ({ turns }) => at(turns, 'min', { edges: false }).map((t) => ({ i: t.i, value: t.value })),
      draw: arm,
    },
    {
      id: 'curl_cotovelo',
      ...CURL.elbow,
      /* O avanço do braço, de baixo para cima, face à vertical e face ao tronco. Contam os dois: quem
         se dobra para a frente muda o segundo sem o cotovelo avançar. Para afirmar que avança vale o
         menor; para afirmar que está quieto, o que mais mudou. */
      values: ({ turns, series, frames }) => {
        const front = facingBy(frames, (p) => (elbowAngle(p) < 120 ? bendsTo(p) : null));
        if (!front) return [];
        const upper = series((p) => leanDown(p.shoulder, p.elbow) * front);
        const trunk = series((p) => trunkLean(p) * front);
        return withSides(turns, 'min').filter((r) => !r.turn.edge).map(({ turn, before, after }) => {
          const rest = [before, after].filter(Boolean).map((t) => t.i);
          const moved = (s) => s[turn.i] - Math.min(...rest.map((i) => s[i]));
          const alone = moved(upper);
          const toTrunk = moved(upper.map((v, i) => (v == null || trunk[i] == null ? null : v + trunk[i])));
          const there = [turn.i, ...rest].map((i) => Math.max(Math.abs(upper[i]), Math.abs(upper[i] + trunk[i])));
          return { i: turn.i, value: Math.min(alone, toTrunk), calm: Math.max(Math.abs(alone), Math.abs(toTrunk)), held: Math.max(...there) };
        });
      },
      draw: (p) => [...arm(p), bar(p.shoulder, p.hip, 'reference')],
    },
    {
      id: 'curl_tronco',
      ...CURL.trunk,
      values: ({ turns, series }) => {
        const lean = series(trunkLean, 2);
        const swing = (from, to) => {
          const part = lean.slice(from, to + 1);
          const hi = Math.max(...part);
          const lo = Math.min(...part);
          const mid = median(part);
          return { i: from + part.indexOf(hi - mid > mid - lo ? hi : lo), value: hi - lo, held: Math.max(Math.abs(hi), Math.abs(lo)) };
        };
        /* Baixar-se para o peso só acontece antes da primeira repetição e depois da última. Nessas, um vaivém tão
           grande mede-se só do lado de dentro; se ainda assim for tão grande, só conta se as do meio também balançam. */
        const reps = withSides(turns, 'min').filter((r) => r.before && r.after);
        const inner = median(reps.filter((r) => !r.before.edge && !r.after.edge).map((r) => swing(r.before.i, r.after.i).value));
        return reps.map(({ turn, before, after }) => {
          const whole = swing(before.i, after.i);
          if (whole.value <= CURL.trunk.most || (!before.edge && !after.edge)) return whole;
          const half = before.edge && after.edge ? whole : swing(before.edge ? turn.i : before.i, after.edge ? turn.i : after.i);
          return half.value > CURL.trunk.most && !(inner >= CURL.trunk.bad) ? { ...half, value: null } : half;
        });
      },
      draw: (p) => [bar(p.hip, p.shoulder), vertical(p.hip, dist(p.hip, p.shoulder))],
    },
  ],
};

const squat = {
  kind: 'squat',
  needs: ['hip', 'knee', 'ankle'],
  signal: kneeAngle,
  downTo: 'min',
  rest: 'max',
  draw: leg,
  points: [
    {
      id: 'agachamento_fundo',
      ...SQUAT.depth,
      // A altura da anca face ao joelho, pelo comprimento da coxa medido de pé: com os joelhos
      // abertos, a coxa vê-se mais curta de lado, mas a diferença de altura é a verdadeira.
      values: ({ turns, series }) => {
        const thigh = quantile(series((p) => dist(p.hip, p.knee)), 0.9);
        const up = series((p) => Math.asin(Math.max(-1, Math.min(1, (p.knee.y - p.hip.y) / thigh))) * (180 / Math.PI));
        return at(turns, 'min', { edges: false }).map((t) => ({ i: t.i, value: up[t.i] }));
      },
      draw: (p) => [...leg(p), bar({ x: p.hip.x, y: p.knee.y }, p.knee, 'reference')],
    },
    {
      id: 'agachamento_calcanhar',
      ...SQUAT.heel,
      needs: ['heel', 'toe'],
      // O pé tem de se inclinar e o calcanhar de subir: um só dos dois é erro do modelo.
      values: ({ turns, series }) => {
        const thigh = quantile(series((p) => dist(p.hip, p.knee)), 0.9);
        const tilt = series((p) => Math.atan2(p.toe.y - p.heel.y, Math.abs(p.toe.x - p.heel.x)) * (180 / Math.PI));
        const height = series((p) => p.toe.y - p.heel.y);
        const standing = at(turns, 'max').map((t) => t.i);
        const tilt0 = median(standing.map((i) => tilt[i]));
        const height0 = median(standing.map((i) => height[i]));
        return at(turns, 'min', { edges: false }).map((t) => {
          const rise = (height[t.i] - height0) / thigh;
          const turned = tilt[t.i] - tilt0;
          return {
            i: t.i,
            value: rise >= SQUAT.heelRise.bad ? turned : Math.min(turned, SQUAT.heel.bad - 1),
            held: Math.abs(tilt[t.i]),
            calm: rise <= SQUAT.heelRise.good ? Math.abs(turned) : Math.max(turned, SQUAT.heel.good + 1),
          };
        });
      },
      draw: (p) => [bar(p.heel, p.toe), bar(p.ankle, p.heel), bar({ x: p.heel.x, y: p.toe.y }, p.toe, 'reference')],
    },
  ],
};

const lockout = {
  id: 'morto_cima',
  ...HINGE.lockout,
  values: ({ turns }) => at(turns, 'max', { edges: false }).map((t) => ({ i: t.i, value: t.value })),
  draw: (p) => [bar(p.shoulder, p.hip), bar(p.hip, p.knee), vertical(p.hip, dist(p.hip, p.shoulder))],
};

const deadlift = {
  kind: 'hinge',
  needs: ['shoulder', 'hip', 'knee'],
  signal: hipAngle,
  half: HALF_HINGE,
  downTo: 'min',
  draw: (p) => [bar(p.shoulder, p.hip), bar(p.hip, p.knee)],
  points: [lockout],
};

const romanian = {
  ...deadlift,
  rest: 'max', // começa e acaba de pé: o que passa disso é apanhar ou pousar a barra
  points: [
    lockout,
    {
      id: 'morto_joelho',
      ...HINGE.knee,
      needs: ['ankle'],
      values: ({ turns, series }) => {
        const knee = series(kneeAngle);
        return at(turns, 'min', { edges: false }).map((t) => ({ i: t.i, value: knee[t.i] }));
      },
      draw: leg,
    },
  ],
};

const press = {
  kind: 'press',
  needs: ['shoulder', 'elbow', 'wrist', 'hip'],
  // A altura da mão acima do ombro, em troncos: com os cotovelos abertos, o ângulo do cotovelo visto
  // de lado não acompanha o movimento.
  signal: handHeight,
  inTorsos: true,
  half: HALF_PRESS,
  downTo: 'min',
  draw: arm,
  points: [
    {
      id: 'press_cima',
      ...PRESS.top,
      values: ({ turns, series }) => {
        const elbow = series(elbowAngle);
        return at(turns, 'max', { edges: false }).map((t) => ({ i: t.i, value: elbow[t.i] }));
      },
      draw: arm,
    },
    {
      id: 'press_baixo',
      ...PRESS.bottom,
      /* A média das duas mãos: uma mais perto do telemóvel do que o ombro vê-se mais alta ou mais baixa do que está, e
         na outra o erro é o contrário. Os dois ombros, que estão à mesma altura, mostram quanto é esse erro: a mão de cá
         está algures entre a altura a que se vê e essa menos o erro. Só se afirma com as duas pontas.
         A média só vale com as mãos à mesma altura, tirando esse erro. Quem empurra um braço de cada vez tem uma em cima
         e outra em baixo, e a média dava meio caminho: aí, e sem se ver a de lá, conta só a de cá. */
      values: ({ turns, series, bothSides, nearHigher, scale }) => {
        const mean = bothSides(['shoulder', 'wrist'])(handHeight);
        const mine = series(handHeight);
        const { reach, noise, level } = PRESS.oneHand;
        const error = (nearHigher ?? 0) * reach;
        const values = at(turns, 'min', { edges: false }).map((t) => {
          if (mine[t.i] == null) return { i: t.i, value: null };
          const seen = mine[t.i] / scale[t.i];
          const [low, high] = [seen - Math.max(0, error) - noise, seen - Math.min(0, error) + noise];
          const value = mean[t.i] == null ? null : mean[t.i] / scale[t.i];
          const higher = 2 * (seen - value); // a de cá acima da de lá
          if (value != null && higher >= Math.min(0, 2 * error) - level && higher <= Math.max(0, 2 * error) + level) {
            return { i: t.i, value, best: Math.min(value, high), calm: Math.max(value, low) };
          }
          return { i: t.i, value: nearHigher == null ? null : (low + high) / 2, best: low, calm: high };
        });
        // Sem se ver, diz-se que não se viu, em vez de calar.
        return values.filter((v) => v.value != null).length > values.length / 2 ? values : null;
      },
      draw: (p) => [...arm(p), bar({ x: p.wrist.x, y: p.shoulder.y }, p.shoulder, 'reference')],
    },
    {
      id: 'press_tronco',
      ...PRESS.trunk,
      needs: ['nose', 'ear'],
      values: ({ turns, series, frames }) => {
        const front = facingBy(frames, (p) => p.nose.x - p.ear.x);
        if (!front) return null; // sem saber para que lado olha, não se sabe o que é «para trás»
        const back = series((p) => -trunkLean(p) * front, 2);
        return withSides(turns, 'max').filter((r) => !r.turn.edge).map(({ turn, before, after }) => {
          const rest = [before, after].filter(Boolean).map((t) => back[t.i]);
          const value = back[turn.i] - median(rest);
          return { i: turn.i, value, calm: Math.abs(value), held: Math.max(Math.abs(back[turn.i]), ...rest.map(Math.abs)) };
        });
      },
      draw: (p) => [bar(p.hip, p.shoulder), vertical(p.hip, dist(p.hip, p.shoulder))],
    },
  ],
};

export const EXERCISES = {
  'curl-biceps': curl,
  agachamento: squat,
  'agachamento-barra': squat,
  'agachamento-goblet': squat,
  'peso-morto': deadlift,
  'peso-morto-romeno': romanian,
  'press-ombros': press,
};

export const hasTechnique = (exerciseId) => Object.hasOwn(EXERCISES, exerciseId);
