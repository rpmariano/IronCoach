/* Contas sobre pontos em píxeis reais ({ x, y }, y para baixo) e sobre séries no tempo. */

const DEG = 180 / Math.PI;

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** O ângulo em b, entre a e c (0 a 180). */
export function angleAt(a, b, c) {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const m = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
  if (!m) return null;
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / m))) * DEG;
}

/** Quanto a linha de `from` para `to` se afasta da vertical, para a direita (com sinal). */
export const leanUp = (from, to) => Math.atan2(to.x - from.x, from.y - to.y) * DEG;
export const leanDown = (from, to) => Math.atan2(to.x - from.x, to.y - from.y) * DEG;

export function quantile(values, q) {
  const s = values.filter((v) => v != null).sort((a, b) => a - b);
  if (!s.length) return null;
  const k = (s.length - 1) * q;
  const lo = Math.floor(k);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (k - lo);
}

export const median = (values) => quantile(values, 0.5);

/** Preenche os buracos do meio a direito; as pontas sem valor ficam a null. */
export function fillGaps(series, times) {
  const out = series.slice();
  let last = -1;
  out.forEach((v, i) => {
    if (v == null) return;
    if (last >= 0 && i - last > 1) {
      for (let k = last + 1; k < i; k += 1) {
        out[k] = series[last] + ((v - series[last]) * (times[k] - times[last])) / (times[i] - times[last]);
      }
    }
    last = i;
  });
  return out;
}

/** Mediana de 3 (tira uma imagem má) e depois média 1-2-1. */
export function smooth(series) {
  const near = (s, i) => [s[i - 1], s[i], s[i + 1]];
  const med = series.map((v, i) => {
    const n = near(series, i);
    return v == null || n.some((x) => x == null) ? v : median(n);
  });
  return med.map((v, i) => {
    const [a, b, c] = near(med, i);
    return v == null || a == null || c == null ? v : (a + 2 * b + c) / 4;
  });
}
