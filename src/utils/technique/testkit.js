/* Movimentos sintéticos para os testes da avaliação da técnica: um boneco visto de lado, com as
   proporções de um adulto (em troncos), projetado numa imagem como o MediaPipe a devolve. */

const RAD = Math.PI / 180;
const LEN = { upper: 0.58, fore: 0.5, thigh: 0.84, shank: 0.82, foot: 0.45, ankle: 0.13 };

/* A partir da vertical para cima, `deg` graus para a frente. */
const go = (from, deg, length) => ({ x: from.x + Math.sin(deg * RAD) * length, y: from.y + Math.cos(deg * RAD) * length });

/** Uma fase: 0 é a posição de partida, 1 a do esforço. `mix(a, b)` interpola. */
const POSES = {
  curl: (mix, o) => ({
    trunk: mix(0, -(o.trunkBack ?? 1)),
    arm: { forward: mix(4, 4 + (o.elbowForward ?? 3)), elbow: mix(o.bottom ?? 172, o.top ?? 45) },
  }),
  squat: (mix, o) => ({
    trunk: mix(0, 35), shank: mix(0, 25), thigh: mix(88, o.depth ?? -8), heel: mix(0, o.heel ?? 0),
    arm: { forward: 30, elbow: 60 },
  }),
  hinge: (mix, o) => {
    const knee = mix(176, o.knee ?? 155);
    return { trunk: 180 - mix(o.lockout ?? 178, o.bottom ?? 85) - (180 - knee), shank: 0, thigh: 90 - (180 - knee), heel: 0, arm: { forward: 0, elbow: 175 } };
  },
  // A mão sobe quase a direito, de `low` (altura acima do ombro) até onde o cotovelo faz `top` graus.
  press: (mix, o) => {
    const reach = Math.sqrt(LEN.upper ** 2 + LEN.fore ** 2 - 2 * LEN.upper * LEN.fore * Math.cos((o.top ?? 174) * RAD));
    return { trunk: mix(0, -(o.trunkBack ?? 1)), arm: { hand: { x: 0.12, y: mix(o.low ?? 0.12, reach * 0.99) } } };
  },
};
const KIND = {
  'curl-biceps': 'curl', agachamento: 'squat', 'agachamento-barra': 'squat', 'agachamento-goblet': 'squat',
  'peso-morto': 'hinge', 'peso-morto-romeno': 'hinge', 'press-ombros': 'press',
};
// No agachamento e no peso morto vai-se para o esforço a descer; no curl e no press, a subir.
const DOWN_FIRST = { squat: true, hinge: true };

/** Os ângulos do braço que põem a mão em `hand`, a partir do ombro, com o cotovelo à frente. */
function reachFor(hand) {
  const d = Math.min(Math.hypot(hand.x, hand.y), LEN.upper + LEN.fore - 1e-6);
  const cos = (a, b, c) => Math.acos((a * a + b * b - c * c) / (2 * a * b)) / RAD;
  const toHand = 180 - Math.atan2(hand.x, hand.y) / RAD;
  return { forward: toHand - cos(LEN.upper, d, LEN.fore), elbow: cos(LEN.upper, LEN.fore, d) };
}

function skeleton({ trunk = 0, shank = 0, thigh = 88, heel = 0, arm }) {
  const toe = { x: LEN.foot, y: 0 };
  const back = { x: toe.x - Math.cos(heel * RAD) * LEN.foot, y: Math.sin(heel * RAD) * LEN.foot };
  const ankle = { x: back.x + 0.06, y: back.y + LEN.ankle };
  const knee = go(ankle, shank, LEN.shank);
  const hip = { x: knee.x - Math.cos(thigh * RAD) * LEN.thigh, y: knee.y + Math.sin(thigh * RAD) * LEN.thigh };
  const shoulder = go(hip, trunk, 1);
  const { forward, elbow: bend } = arm.hand ? reachFor(arm.hand) : arm;
  const elbow = go(shoulder, 180 - forward, LEN.upper);
  const wrist = go(elbow, bend - forward, LEN.fore);
  const ear = go(shoulder, trunk, 0.45);
  return { shoulder, elbow, wrist, hip, knee, ankle, heel: back, toe, ear, nose: { x: ear.x + 0.2, y: ear.y - 0.03 } };
}

const IDS = { ear: [7, 8], shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16], hip: [23, 24], knee: [25, 26], ankle: [27, 28], heel: [29, 30], toe: [31, 32] };

/** Ruído repetível (−1 a 1). */
function noiseFrom(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s / 2147483647) * 2 - 1; };
}

/**
 * Um vídeo sintético: { frames, width, height, exerciseId }, pronto para analyzeTechnique.
 * `o` leva os erros do movimento (ver POSES) e: reps, down, up, hold (segundos), fps, facing (1
 * direita, -1 esquerda), width, height, size (tronco / lado menor), noise (em troncos), shoulders
 * (largura dos ombros vista, em troncos), hidden (articulações do lado visível que não se veem, com
 * de/até em segundos), pan (segundos → {x, y} em troncos), cut (segundos a tirar no fim).
 */
export function video(exerciseId, o = {}) {
  const kind = KIND[exerciseId];
  const { reps = 4, down = 2.4, up = 1, hold = 0.3, fps = 15, facing = 1, width = 720, height = 1280, size = 0.22, noise = 0.008, shoulders = 0.2, hidden = [], pan, cut = 0 } = o;
  const [there, back] = DOWN_FIRST[kind] ? [down, up] : [up, down];
  const cycle = there + hold + back + hold;
  const lead = 0.6;
  const total = lead + reps * cycle + 0.4 - cut;
  const ease = (x) => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, x)))) / 2;
  const phase = (t) => {
    if (t < lead || t >= lead + reps * cycle) return 0;
    const u = (t - lead) % cycle;
    if (u < there) return ease(u / there);
    return u < there + hold ? 1 : 1 - ease((u - there - hold) / back);
  };
  const rnd = noiseFrom(o.seed || 7);
  const unit = size * Math.min(width, height);
  const near = facing === 1 ? 1 : 0; // virado para a direita, a câmara vê o lado direito dele
  const frames = [];
  for (let i = 0; i / fps < total; i += 1) {
    const t = i / fps;
    const f = phase(t);
    const body = skeleton(POSES[kind]((a, b) => a + (b - a) * f, o));
    const shift = pan ? pan(t) : { x: 0, y: 0 };
    const put = (q, dx = 0) => ({
      x: (width * 0.5 + ((q.x + dx) * facing + shift.x + rnd() * noise) * unit) / width,
      y: (height * 0.92 - (q.y + shift.y + rnd() * noise) * unit) / height,
      visibility: 0.98,
    });
    const points = Array.from({ length: 33 }, () => put(body.hip));
    points[0] = put(body.nose);
    Object.entries(IDS).forEach(([name, ids]) => {
      points[ids[near]] = put(body[name]);
      points[ids[1 - near]] = { ...put(body[name], shoulders), visibility: 0.7 };
      hidden.filter((h) => h.joint === name && t >= (h.from ?? 0) && t < (h.to ?? Infinity)).forEach(() => {
        points[ids[0]].visibility = 0.2;
        points[ids[1]].visibility = 0.2;
      });
    });
    frames.push({ t, points });
  }
  return { frames, width, height, exerciseId };
}
