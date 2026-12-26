/* Filmagens simuladas para os testes da avaliação da técnica: um corpo em 3D (metros) visto por uma
   câmara em perspetiva. O gerador é o do revisor da primeira versão; os casos ao acaso (`cena`)
   juntam o que uma pessoa sozinha faz: apanhar e pousar os pesos, andar até ao sítio e voltar, pousar
   o telemóvel no chão, e articulações tapadas a meio. */

const R = Math.PI / 180;
const S = Math.sin;
const C = Math.cos;
const L = { shank: 0.43, thigh: 0.42, torso: 0.5, upper: 0.29, fore: 0.26, hipZ: 0.1, shZ: 0.18 };

const clamp = (x) => Math.min(1, Math.max(0, x));
export const ease = (x) => (1 - C(Math.PI * clamp(x))) / 2;
export const mix = (a, b, x) => a + (b - a) * x;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const down = (a, l) => [S(a * R) * l, -C(a * R) * l, 0];

/** pose: { trunk (graus para a frente), thigh (acima da horizontal), shank, splay, heel,
 *  arm: { fwd, flex } no plano do corpo | { elev, plane, inward } para cima, farArm: o de lá, se não vai com o de cá }
 *  → as articulações de cada lado (1: perto) */
export function body(p) {
  const J = {};
  [1, -1].forEach((s) => {
    const splay = (p.splay ?? 0) * R;
    const heelUp = (p.heel ?? 0) * R;
    const toe = [0.2, 0.02, s * 0.13];
    const heel = [toe[0] - 0.25 * C(heelUp), 0.02 + 0.25 * S(heelUp), s * 0.13];
    const ankle = [heel[0] + 0.05, heel[1] + 0.06, s * 0.11];
    const shank = (p.shank ?? 0) * R;
    const lat = S(splay) * L.thigh * C(Math.max(-60, p.thigh) * R);
    const knee = [ankle[0] + S(shank) * L.shank, ankle[1] + C(shank) * L.shank, s * (L.hipZ + lat)];
    const hip = [knee[0] - C(p.thigh * R) * L.thigh * C(splay), knee[1] + S(p.thigh * R) * L.thigh, s * L.hipZ];
    const shoulder = [hip[0] + S(p.trunk * R) * L.torso, hip[1] + C(p.trunk * R) * L.torso, s * L.shZ];
    const arm = (s === -1 && p.farArm) || p.arm;
    let elbow;
    let wrist;
    if (arm.elev != null) {
      const e = arm.elev * R;
      const pl = arm.plane * R;
      const inw = (arm.inward ?? 0) * R;
      elbow = add(shoulder, [S(e) * L.upper * C(pl), -C(e) * L.upper, s * S(e) * L.upper * S(pl)]);
      wrist = add(elbow, [-S(inw) * L.fore * C(pl), C(inw) * L.fore, -s * S(inw) * L.fore * S(pl)]);
    } else {
      elbow = add(shoulder, down(arm.fwd, L.upper));
      elbow[2] = s * (L.shZ + 0.03);
      wrist = add(elbow, down(arm.fwd + arm.flex, L.fore));
    }
    const ear = [shoulder[0] + S(p.trunk * R) * 0.22, shoulder[1] + C(p.trunk * R) * 0.22, s * 0.07];
    const nose = [ear[0] + 0.11, ear[1] - 0.01, 0];
    J[s] = { shoulder, elbow, wrist, hip, knee, ankle, heel, toe, ear, nose };
  });
  return J;
}

/** O ângulo verdadeiro em b, em 3D. */
export function angle3(a, b, c) {
  const u = a.map((v, i) => v - b[i]);
  const w = c.map((v, i) => v - b[i]);
  return Math.acos(u.reduce((t, v, i) => t + v * w[i], 0) / (Math.hypot(...u) * Math.hypot(...w))) / R;
}

function camera({ h = 1, d = 2.6, yaw = 0, roll = 0, width = 720, height = 1280, fovLong = 66, aimY = 1 }) {
  const y = yaw * R;
  const r = roll * R;
  const pos = [S(y) * d, h, C(y) * d];
  const th = Math.atan2(aimY - h, d);
  const f = Math.max(width, height) / 2 / Math.tan((fovLong / 2) * R);
  const right = [C(y), 0, -S(y)];
  const fwd = [-S(y) * C(th), S(th), -C(y) * C(th)];
  const up = [S(y) * S(th), C(th), C(y) * S(th)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return {
    width,
    height,
    project: (q) => {
      const v = q.map((c, i) => c - pos[i]);
      const z = dot(v, fwd);
      const X = (f * dot(v, right)) / z;
      const Y = (-f * dot(v, up)) / z;
      return { x: (width / 2 + X * C(r) - Y * S(r)) / width, y: (height / 2 + X * S(r) + Y * C(r)) / height };
    },
  };
}

const IDS = { ear: [7, 8], shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16], hip: [23, 24], knee: [25, 26], ankle: [27, 28], heel: [29, 30], toe: [31, 32] };

/** Números ao acaso, repetíveis. */
export function sorte(seed) {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Os lados que o motor troca por vezes, cada grupo por si. */
const SWAPS = { bracos: ['shoulder', 'elbow', 'wrist'], pernas: ['hip', 'knee', 'ankle', 'heel', 'toe'] };

/** Filma `poseAt(t)` durante T segundos: { frames, width, height }, como o MediaPipe os devolve.
 *  `hide(articulação, t, lado)`: true se não se vê (lado 1: o de cá, -1: o de lá). `swap(t)`: os grupos com os lados
 *  trocados nesse momento.
 *  `offset(t)`: onde a pessoa está, em metros; `turn(t)`: quanto se vira para a câmara, em graus. */
export function shoot(poseAt, { T, fps = 15, facing = 1, noise = 0.004, cam = {}, seed = 3, hide, swap, offset, turn } = {}) {
  const rnd = sorte(seed);
  const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * C(2 * Math.PI * rnd());
  const c = camera(cam);
  const tall = Math.max(1, c.height / c.width) * 0.6;
  const near = facing === 1 ? 1 : 0; // virado para a direita, a câmara vê o lado direito
  const frames = Array.from({ length: Math.floor(T * fps) }, (_, i) => {
    const t = i / fps;
    const J = body(poseAt(t));
    const off = offset ? offset(t) : [0, 0, 0];
    const a = turn ? turn(t) * R : 0;
    const put = (q, visibility) => {
      const w = [q[0] * C(a) - q[2] * S(a), q[1], q[0] * S(a) + q[2] * C(a)];
      const p = facing === 1 ? w : [-w[0], w[1], w[2]];
      const o = c.project(add(p, off));
      return { x: o.x + g() * noise * tall, y: o.y + g() * noise, visibility };
    };
    const points = Array.from({ length: 33 }, () => put(J[1].hip, 0.9));
    points[0] = put(J[1].nose, 0.95);
    Object.entries(IDS).forEach(([name, ids]) => {
      points[ids[near]] = put(J[1][name], hide && hide(name, t, 1) ? 0.3 : 0.97);
      points[ids[1 - near]] = put(J[-1][name], hide && hide(name, t, -1) ? 0.2 : 0.62);
    });
    ((swap && swap(t)) || []).flatMap((group) => SWAPS[group]).forEach((name) => {
      const [a, b] = IDS[name].map((id) => points[id]);
      points[IDS[name][0]] = { ...b, visibility: a.visibility };
      points[IDS[name][1]] = { ...a, visibility: b.visibility };
    });
    return { t, points };
  });
  return { frames, width: c.width, height: c.height };
}

/* As poses de cada movimento: x = 0 em repouso, 1 no fim do esforço. */
export const POSE = {
  curl: (o = {}) => (x) => ({ trunk: mix(o.trunk0 ?? 0, o.trunk1 ?? 0, x), thigh: 88, shank: 0, arm: { fwd: mix(o.fwd0 ?? 2, o.fwd1 ?? 5, x), flex: mix(180 - (o.bottom ?? 172), 180 - (o.top ?? 45), x) } }),
  squat: (o = {}) => (x) => ({ trunk: mix(2, 35, x), thigh: mix(88, o.depth ?? -5, x), shank: mix(0, 28, x), splay: mix(0, o.splay ?? 25, x), heel: mix(o.heel0 ?? 0, o.heel ?? 0, x), arm: { fwd: 40, flex: 100 } }),
  hinge: (o = {}) => (x) => {
    const knee = mix(o.kneeTop ?? 176, o.knee ?? 155, x);
    const hip = mix(o.lock ?? 177, o.low ?? 88, x);
    const shank = (180 - knee) * 0.2;
    const thigh = 90 - (180 - knee - shank);
    return { shank, thigh, trunk: 180 - hip - (90 - thigh), arm: { fwd: 0, flex: 3 } };
  },
  press: (o = {}) => (x) => ({
    trunk: mix(-(o.back0 ?? 0), -(o.back1 ?? 0), x), thigh: 88, shank: 0,
    arm: { elev: Math.acos(mix(C((o.elev0 ?? 40) * R), C((o.elev1 ?? 170) * R), x)) / R, plane: o.plane ?? 60 },
  }),
};
export const ID = { curl: 'curl-biceps', squat: 'agachamento', hinge: 'peso-morto-romeno', press: 'press-ombros' };
export const DOWN_FIRST = { squat: true, hinge: true };

/** A fase no tempo. Entre repetições volta-se só até `semi`: quem não estica a meio da série, mas
 *  começa e acaba direito. */
export function phase({ lead = 0.7, there, back, hold = 0.25, rest = 0.25, reps, f = ease, fb = ease, semi = 0 }) {
  const cycle = there + hold + back + rest;
  const end = lead + reps * cycle - rest;
  const at = (t) => {
    if (t < lead || t >= end) return 0;
    const k = Math.floor((t - lead) / cycle);
    const u = t - lead - k * cycle;
    const from = k === 0 ? 0 : semi;
    const to = k === reps - 1 ? 0 : semi;
    if (u < there) return mix(from, 1, f(u / there));
    if (u < there + hold) return 1;
    return u < there + hold + back ? mix(1, to, fb((u - there - hold) / back)) : to;
  };
  at.end = end;
  return at;
}

/** A fase de quem começa e acaba no fim do esforço (dobrado, a pegar na barra; ou com os pesos em cima) e aí ajusta a
 *  pega `times` vezes, antes e depois de `reps` repetições inteiras. `amp`: o tamanho do ajuste, em fração do movimento. */
export function fidgets({ before = 0, after = 0, amp = 0.13, period = 1.5, reps, away, back, hold = 0.3, from = 1 }) {
  const first = 0.5 + before * period;
  const cycle = away + hold + back + hold;
  const last = first + reps * cycle;
  const wobble = (t, times) => (t > 0 && t < times * period ? amp * S(Math.PI * (t / period)) ** 2 : 0);
  const at = (t) => {
    if (t < first) return from - wobble(t - 0.5, before);
    if (t >= last) return from - wobble(t - last, after);
    const u = (t - first) % cycle;
    if (u < away) return mix(from, 1 - from, ease(u / away));
    if (u < away + hold) return 1 - from;
    return u < away + hold + back ? mix(1 - from, from, ease((u - away - hold) / back)) : from;
  };
  at.end = last + after * period;
  return at;
}

/** A pose com o braço de lá noutro momento do movimento (`farPhase`). */
export const uneven = (pose, ph, farPhase) => (t) => ({ ...pose(ph(t)), farArm: pose(farPhase(t)).arm });

const jerk = (v) => { const x = clamp(v); return 10 * x ** 3 - 15 * x ** 4 + 6 * x ** 5; };
const trap = (v) => { const x = clamp(v); const a = 0.15; const k = 1 / (1 - a); if (x < a) return (k * x * x) / 2 / a; return x > 1 - a ? 1 - (k * (1 - x) ** 2) / 2 / a : k * (x - a / 2); };
const travada = (v) => { const x = clamp(v); return x < 0.35 ? (0.55 * x) / 0.35 : 0.55 + (x - 0.35) * (0.45 / 0.65); };
const PROFILES = [ease, ease, ease, jerk, trap, travada];

const BEND = { trunk: 75, shank: 15, thigh: 48 };
const NEEDS = { curl: ['shoulder', 'elbow', 'wrist', 'hip'], squat: ['hip', 'knee', 'ankle'], hinge: ['shoulder', 'hip', 'knee'], press: ['shoulder', 'elbow', 'wrist', 'hip'] };

/** Um caso ao acaso: o vídeo, e a verdade de cada ponto. `yaw`: [mínimo, máximo] da câmara, em graus. */
export function cena(kind, seed, { yaw = [0, 15] } = {}) {
  const rnd = sorte(seed + 1);
  const u = (a, b) => mix(a, b, rnd());
  const odds = (p) => rnd() < p;
  const good = odds(0.5);
  const constant = !good && odds(0.3); // a posição errada, mas sempre a mesma
  const make = {
    curl: () => (good
      ? { bottom: u(166, 178), top: u(35, 54), fwd0: u(0, 6), fwd1: u(4, 10), trunk0: u(-3, 3) }
      : { bottom: u(125, 178), top: u(35, 95), fwd0: constant ? u(0, 60) : u(0, 6), fwd1: u(0, 45), trunk0: constant ? -u(0, 32) : 0, trunk1: -u(0, 28) }),
    squat: () => (good
      ? { depth: u(-20, 0), splay: u(0, 40), heel: 0 }
      : { depth: u(-20, 40), splay: u(0, 40), heel: odds(0.5) ? 0 : u(0, 30) }),
    hinge: () => (good
      ? { lock: u(171, 179), knee: u(142, 170), low: u(70, 100) }
      : { lock: u(135, 179), knee: u(100, 170), low: u(70, 100) }),
    press: () => (good
      ? { elev0: u(20, 55), elev1: u(160, 175), plane: u(10, 90), back0: u(-3, 3) }
      : { elev0: u(20, 100), elev1: u(130, 175), plane: u(10, 90), back0: constant ? u(0, 32) : 0, back1: u(0, 28) }),
  };
  const o = make[kind]();
  if (kind === 'curl' && (good || constant)) { o.trunk1 = o.trunk0 - u(0, 3); if (constant) o.fwd1 = o.fwd0 + u(0, 3); }
  if (kind === 'press' && (good || constant)) o.back1 = o.back0 + u(0, 3);
  if (kind === 'squat' && constant) { o.heel0 = u(0, 30); o.heel = o.heel0; }

  const descent = good ? u(1.8, 3) : u(0.8, 3);
  const ascent = u(0.7, 1.3);
  const df = !!DOWN_FIRST[kind];
  const semi = !good && odds(0.25) ? u(0.1, 0.4) : 0;
  const hold = u(0.1, 0.7);
  const rest = u(0.1, 0.7);
  const entry = ['quieto', 'pega', 'anda'][Math.floor(rnd() * 3)];
  const exit = ['quieto', 'pega', 'anda'][Math.floor(rnd() * 3)];
  // Metade das vezes o vídeo apanha-o ainda de pé, antes de se baixar, e outra vez de pé no fim.
  const [stoops, rises] = [odds(0.5), odds(0.5)];
  const before = { quieto: 0, pega: stoops ? u(2.2, 3.2) : u(1.6, 2.4), anda: u(1.2, 2.2) }[entry];
  const after = { quieto: 0, pega: rises ? u(2, 3) : u(1.2, 1.8), anda: u(1, 1.8) }[exit];
  const idle0 = u(0.1, 1.5);
  const idle1 = u(0.1, 1.2);
  const cycle = descent + ascent + hold + rest;
  const reps = Math.max(2, Math.min(2 + Math.floor(rnd() * 4), Math.floor((15 - before - after - idle0 - idle1) / cycle)));
  const lead = before + idle0;
  const profile = PROFILES[Math.floor(rnd() * PROFILES.length)];
  const ph = phase({ lead, there: df ? descent : ascent, back: df ? ascent : descent, hold, rest, reps, semi, f: df ? profile : ease, fb: df ? ease : profile });
  const T = Math.min(15, ph.end + idle1 + after);
  const pose = POSE[kind](o);
  const still = pose(0);
  const fromFloor = odds(0.5);
  const grab = still.arm.elev != null ? null : still.arm;

  // Quanto falta para estar em posição: 1 longe dela (dobrado, ou junto ao telemóvel), 0 pronto.
  const away = (t) => {
    if (t < before) return { how: entry, k: 1 - clamp(t / before), first: stoops };
    return t > ph.end + idle1 ? { how: exit, k: clamp((t - ph.end - idle1) / after), first: rises } : { k: 0 };
  };
  const bent = (b, arm) => ({ ...still, trunk: mix(still.trunk, BEND.trunk, b), shank: mix(still.shank, BEND.shank, b), thigh: mix(still.thigh, BEND.thigh, b), arm });
  const poseAt = (t) => {
    const { how, k: far, first } = away(t);
    if (!far) return lag ? uneven(pose, ph, (s) => ph(s - lag))(t) : pose(ph(t));
    // De pé, em baixo a meio do caminho, e outra vez de pé, de mãos vazias.
    const [k, up] = how === 'pega' && first ? [clamp(far * 2), clamp(far * 2 - 1)] : [far, 0];
    if (how === 'anda') {
      const st = Math.abs(S(t * Math.PI * 1.8));
      return { ...still, trunk: 5, shank: -20 * st, thigh: 90 - 25 * st, arm: kind === 'press' || kind === 'squat' ? still.arm : { fwd: 15 * S(t * 5.6), flex: 12 } };
    }
    if (kind === 'press') { // das ancas (ou do chão) aos ombros
      const bend = fromFloor ? ease(clamp((k - 0.5) * 2)) : 0;
      if (up) return bent(fromFloor ? ease(1 - up) : 0, { fwd: 0, flex: 5 });
      const lift = ease(clamp((1 - k) * (fromFloor ? 2 : 1.3) - (fromFloor ? 1 : 0.3)));
      return bent(bend, { fwd: 25 * lift, flex: 5 + 130 * lift });
    }
    if (up) return bent(ease(1 - up), { fwd: 0, flex: 4 });
    const b = ease(clamp(k * 1.3));
    return bent(b, { fwd: mix(grab.fwd, 0, b), flex: kind === 'squat' ? mix(grab.flex, 10, b) : mix(grab.flex, 4, b) });
  };
  const walk = (t) => { const { how, k } = away(t); return how === 'anda' ? k : 0; };

  const needs = NEEDS[kind];
  const joint = needs[Math.floor(rnd() * needs.length)];
  const hideHow = odds(0.3) ? ['fundo', 'cima', 'janela'][Math.floor(rnd() * 3)] : null;
  const level = u(0.6, 0.92);
  const windowAt = u(0, T);
  const windowFor = u(0.2, 0.7);
  const hides = {
    fundo: (t) => (df ? ph(t) > level : ph(t) < 1 - level && t > lead && t < ph.end),
    cima: (t) => (df ? ph(t) < 1 - level && t > lead && t < ph.end : ph(t) > level),
    janela: (t) => t > windowAt && t < windowAt + windowFor,
  };
  /* O lado de lá por sua conta: a mão tapa-se em baixo ou em cima e o ombro ou a anca nem sempre se veem. E os lados
     trocados por umas imagens. Com outra sorte, para os casos de antes ficarem iguais. */
  const rnd2 = sorte(seed + 5003);
  const u2 = (a, b) => mix(a, b, rnd2());
  const farHow = ['nada', 'nada', 'fundo', 'cima', 'sempre'][Math.floor(rnd2() * 5)];
  const farJoint = [...needs, 'shoulder', 'hip'][Math.floor(rnd2() * (needs.length + 2))];
  const farLevel = u2(0.2, 0.7);
  const farHides = { nada: () => false, sempre: () => true, fundo: (t) => (df ? ph(t) > farLevel : ph(t) < 1 - farLevel), cima: (t) => (df ? ph(t) < 1 - farLevel : ph(t) > farLevel) };
  const swaps = Array.from({ length: Math.floor(rnd2() * 4) }, () => { const a = u2(0, T); return { a, b: a + u2(0.13, 0.55), what: [['bracos'], ['pernas'], ['bracos', 'pernas']][Math.floor(rnd2() * 3)] }; });
  // Um braço de cada vez, ou só desfasados. Quem pousa os pesos ou sai a seguir acaba com os dois.
  const lag = !df && exit === 'quieto' && rnd2() < 0.5 ? [u2(0.3, 0.8), cycle / 2][Math.floor(rnd2() * 2)] : 0;
  const cam = { h: odds(0.3) ? u(0.05, 0.3) : u(0.3, 1.4), d: u(2.1, 3.2), yaw: (odds(0.5) ? -1 : 1) * u(...yaw), roll: u(-3, 3) };
  const side = odds(0.5) ? 1 : -1;
  const video = shoot(poseAt, {
    T, seed: seed + 7, cam, facing: odds(0.5) ? 1 : -1, noise: u(0.002, 0.005),
    hide: (name, t, lado) => (!!hideHow && name === joint && hides[hideHow](t)) || (lado === -1 && name === farJoint && farHides[farHow](t)),
    swap: (t) => swaps.filter((s) => t >= s.a && t < s.b).flatMap((s) => s.what),
    offset: (t) => [0.9 * walk(t) * side, 0, walk(t)],
    turn: (t) => (walk(t) ? 60 : 0),
  });

  const rested = pose(semi);
  const [b0, b1] = [body(rested)[1], body(pose(1))[1]];
  const elbow = (b) => angle3(b.shoulder, b.elbow, b.wrist);
  /* Cada ponto: quanto a verdade passa do limite (> 0: errado). `mau` é para «a afinar», `bom` para
     «está bem», que também depende da posição absoluta. */
  const over = (v) => ({ mau: v, bom: v });
  const both = (moved, held) => ({ mau: moved, bom: Math.max(moved, held) });
  const worst = Math.max(...[semi, 1].map((x) => Math.abs(pose(x).trunk)));
  const swing = Math.abs(pose(1).trunk - pose(0).trunk);
  const truth = {
    curl: () => ({
      curl_baixo: over(155 - (180 - rested.arm.flex)),
      curl_cima: over(180 - pose(1).arm.flex - 65),
      curl_cotovelo: both(o.fwd1 - rested.arm.fwd - 20, Math.max(o.fwd1, rested.arm.fwd) - 20),
      curl_tronco: both(swing - 10, worst - 10),
    }),
    squat: () => ({
      agachamento_fundo: over(o.depth - 10),
      agachamento_calcanhar: both(o.heel - (o.heel0 ?? 0) - 10, o.heel - 10),
    }),
    hinge: () => ({ morto_cima: over(160 - mix(o.lock, o.low, semi)), morto_joelho: over(130 - o.knee) }),
    press: () => ({
      press_cima: over(155 - elbow(b1)),
      press_baixo: over((b0.wrist[1] - b0.shoulder[1]) / L.torso - 0.4),
      press_tronco: both(o.back1 - o.back0 - 10, worst - 10),
    }),
  }[kind]();
  truth.tempo = over(1.7 - descent);
  return { ...video, exerciseId: ID[kind], reps, truth, o: { ...o, semi, descent, ascent, hold, rest, entry, exit, idle0, idle1, joint: hideHow && `${joint} ${hideHow}`, lado: farHow !== 'nada' && `${farJoint} ${farHow}`, trocas: swaps.length, lag, cam, profile: profile.name } };
}
