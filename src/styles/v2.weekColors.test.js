import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* As cores da faixa da semana (6.ª crítica, P2, decisão do Rui de 2026-12-09): o ginásio longe do
   ciano da Carol, em todos os temas. Desde a dose forte (2026-12-20) são a cor cheia da área; no Claro,
   onde o néon sobre o branco não se lê, o contraste vem do aro escuro (--v2-mark-ring). */

const css = readFileSync(resolve(__dirname, 'v2.css'), 'utf8');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => p - q); return (y + 0.05) / (x + 0.05); };
function lab(h) {
  const [r, g, b] = hex(h).map(lin);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const Y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const Z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
const deltaE = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

// A cor cheia do ginásio em cada tema, com o painel e o ciano da Carol desse tema.
const TEMAS = [
  { gym: '#78acff', painel: '#2a3441', carol: '#22d3ee' },
  { gym: '#93bdff', painel: '#383c42', carol: '#3ee0f7' },
  { gym: '#7db0ff', painel: '#ffffff', carol: '#0b6a83', aro: '#0f1410' },
];

describe('as cores da faixa da semana', () => {
  it('a faixa usa a cor cheia da área, e estes são os ginásios dos temas', () => {
    expect(css).toMatch(/--v2-week-run: var\(--fill-run\);/);
    expect(css).toMatch(/--v2-week-gym: var\(--fill-gym\);/);
    const gyms = [...css.matchAll(/--fill-gym:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1].toLowerCase());
    expect(gyms).toEqual(TEMAS.map((t) => t.gym));
  });

  it('só o Claro tem o aro escuro nas marcas', () => {
    expect([...css.matchAll(/--v2-mark-ring: (.+);/g)].map((m) => m[1])).toEqual(['none', '0 0 0 1.5px var(--fill-ink)']);
  });

  it.each(TEMAS)('ginásio $gym: lê-se contra o painel $painel e fica longe da Carol $carol', ({ gym, painel, carol, aro }) => {
    expect(contraste(aro || gym, painel)).toBeGreaterThanOrEqual(4.5);
    expect(deltaE(gym, carol)).toBeGreaterThan(25);
  });
});
