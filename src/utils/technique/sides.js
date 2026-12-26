import { SIDES } from './limits';

/* De perfil, o motor troca por vezes os dois lados do corpo durante umas imagens: o braço de cá passa a ser o de lá, e
   volta. Na curva isso é um salto que parece uma repetição. Aqui escolhe-se, para o vídeo todo, em que imagens os lados
   estão trocados, para o corpo se mover o mínimo de uma imagem para a seguinte. Braços e pernas trocam cada um por si. */
const GROUPS = [
  [[11, 12], [13, 14], [15, 16]],
  [[23, 24], [25, 26], [27, 28], [29, 30], [31, 32]],
];

/** As imagens com os lados no sítio. `torso`: o tamanho do tronco, em píxeis. */
export function steadySides(frames, width, height, torso) {
  const out = frames.map((f) => (f.points ? { ...f, points: f.points.slice() } : f));
  const seen = frames.map((f, i) => (f.points ? i : -1)).filter((i) => i >= 0);
  const apart = (a, b) => (a && b ? Math.hypot((a.x - b.x) * width, (a.y - b.y) * height) / torso : 0);
  GROUPS.forEach((pairs) => {
    // O caminho mais curto por dois estados: como veio (0) e trocado (1).
    let cost = [0, SIDES.swapped];
    const back = [];
    for (let k = 1; k < seen.length; k += 1) {
      const p = frames[seen[k - 1]].points;
      const q = frames[seen[k]].points;
      let same = 0;
      let crossed = 0;
      pairs.forEach(([l, r]) => {
        same += apart(p[l], q[l]) + apart(p[r], q[r]);
        crossed += apart(p[l], q[r]) + apart(p[r], q[l]);
      });
      const from = [0, 1].map((s) => (cost[s] + same <= cost[1 - s] + crossed ? s : 1 - s));
      cost = [0, 1].map((s) => cost[from[s]] + (from[s] === s ? same : crossed) + s * SIDES.swapped);
      back.push(from);
    }
    let state = cost[0] <= cost[1] ? 0 : 1;
    for (let k = seen.length - 1; k >= 0; k -= 1) {
      if (state) {
        const { points } = out[seen[k]];
        // Troca o sítio; a certeza é de cada lado e fica onde estava.
        pairs.forEach(([l, r]) => {
          const [a, b] = [points[l], points[r]];
          if (a && b) { points[l] = { ...b, visibility: a.visibility }; points[r] = { ...a, visibility: b.visibility }; }
        });
      }
      if (k > 0) state = back[k - 1][state];
    }
  });
  return out;
}
