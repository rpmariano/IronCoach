import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* O «?» do «Como se faz» (pedido do Rui, 2026-12-23) é a cores, a exceção à regra dos botões
   neutros: a cor numa só variável (--howto-bg), a tinta ≥ 4,5:1 sobre ela e o círculo ≥ 3:1 sobre
   o fundo e o painel, nos três temas. */
const css = readFileSync(resolve(__dirname, 'v2.css'), 'utf8');
const howto = readFileSync(resolve(__dirname, 'v2-como-se-faz.css'), 'utf8');
const tokens = (text) => Object.fromEntries([...text.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]));
const block = (src, selector) => { const i = src.indexOf(`${selector} {`); if (i < 0) throw new Error(`sem ${selector}`); return src.slice(i, src.indexOf('}', i)); };
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

const baseText = css.split('\nhtml.design-v2 {').slice(1).map((b) => b.slice(0, b.indexOf('\n}'))).join('\n');
const ardosia = tokens(baseText);
const cinza = { ...ardosia, ...tokens(block(css, 'html.design-v2[data-ui-theme="cinza"]')) };
const claro = { ...ardosia, ...tokens(block(css, 'html.design-v2[data-ui-theme="claro"]')) };
const inkDark = tokens(block(howto, 'html.design-v2'))['--howto-ink'];
const inkClaro = tokens(block(howto, 'html.design-v2[data-ui-theme="claro"]'))['--howto-ink'];

describe('Como se faz: o «?» a cores', () => {
  it('uma só variável para a cor, o azul do ginásio', () => {
    expect(block(howto, 'html.design-v2')).toMatch(/--howto-bg:\s*var\(--gym\)/);
    expect(howto.match(/background:\s*var\(--howto-bg\)/g)).toHaveLength(1);
  });
  it.each([['ardosia', ardosia, inkDark], ['cinza', cinza, inkDark], ['claro', claro, inkClaro]])('%s: tinta ≥ 4,5:1, círculo ≥ 3:1', (_, t, ink) => {
    const bg = t['--gym'];
    expect(ratio(ink, bg)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(bg, t['--v2-bg'])).toBeGreaterThanOrEqual(3);
    expect(ratio(bg, t['--v2-panel'])).toBeGreaterThanOrEqual(3);
  });
});
