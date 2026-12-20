import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* Os três temas da v2 (decisão do Rui, 2026-12-06): os tokens existem em cada um e o texto e os
   acentos passam AA (4,5:1) sobre o fundo e o painel do tema. */

const css = readFileSync(resolve(__dirname, 'v2.css'), 'utf8');

function block(selector) {
  const i = css.indexOf(`${selector} {`);
  if (i < 0) throw new Error(`sem bloco ${selector}`);
  return css.slice(i, css.indexOf('\n}', i));
}
function tokens(text) {
  const out = {};
  for (const m of text.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)) out[m[1]] = m[2].toLowerCase();
  return out;
}
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// A Ardósia é o bloco base (o primeiro html.design-v2) mais o bloco da corrida; os outros dois
// herdam dela o que não redefinem.
const baseText = css.split('\nhtml.design-v2 {').slice(1).map((b) => b.slice(0, b.indexOf('\n}'))).join('\n');
const ardosia = { ...tokens(baseText), '--coach': '#22d3ee', '--race': '#fbbf24', '--ok': '#34d399' };
const cinza = { ...ardosia, ...tokens(block('html.design-v2[data-ui-theme="cinza"]')) };
const claro = { ...ardosia, ...tokens(block('html.design-v2[data-ui-theme="claro"]')) };
const THEMES = { ardosia, cinza, claro };

const TEXT = ['--v2-ink', '--v2-ink2', '--text-2', '--text-4', '--text-muted', '--text-placeholder'];
const ACCENTS = ['--coach', '--race', '--v2-run', '--warn', '--danger', '--ok', '--gym', '--nutrition', '--body'];

describe('Os temas da v2', () => {
  it('as cores de base pedidas (fundo, painel, filete, tinta)', () => {
    expect([ardosia['--v2-bg'], ardosia['--v2-panel'], ardosia['--v2-rule'], ardosia['--v2-ink'], ardosia['--v2-ink2']])
      .toEqual(['#1b222c', '#2a3441', '#475466', '#f3f6f9', '#c6cfda']);
    expect([cinza['--v2-bg'], cinza['--v2-panel'], cinza['--v2-rule'], cinza['--v2-ink'], cinza['--v2-ink2']])
      .toEqual(['#26292d', '#383c42', '#555a62', '#f7f8f9', '#d2d6db']);
    expect([claro['--v2-bg'], claro['--v2-panel'], claro['--v2-rule'], claro['--v2-ink'], claro['--v2-ink2']])
      .toEqual(['#e6e8eb', '#ffffff', '#c4cad1', '#121417', '#3f4650']);
  });

  it('o claro é color-scheme light', () => {
    expect(block('html.design-v2[data-ui-theme="claro"]')).toMatch(/color-scheme: light;/);
  });

  for (const [name, t] of Object.entries(THEMES)) {
    it(`${name}: texto e acentos ≥ 4,5:1 sobre o fundo, o painel e o hover`, () => {
      const surfaces = [t['--v2-bg'], t['--v2-panel'], t['--surface-glass-hover']];
      for (const k of [...TEXT, ...ACCENTS]) {
        for (const s of surfaces) {
          expect(ratio(t[k], s), `${name} ${k} ${t[k]} sobre ${s}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  it('claro: a tinta branca sobre cada acento cheio passa AA', () => {
    for (const k of ['--coach', '--race', '--v2-run', '--warn', '--danger', '--ok', '--gym', '--nutrition', '--body']) {
      expect(ratio('#ffffff', claro[k]), k).toBeGreaterThanOrEqual(4.5);
    }
    for (const k of ['--coach-ink', '--race-ink', '--v2-run-ink', '--warn-ink', '--danger-ink', '--ok-ink', '--gym-ink', '--nutrition-ink', '--body-ink']) {
      expect(claro[k], k).toBe('#ffffff');
    }
  });

  /* A dose forte (2026-12-20): a cor cheia das áreas leva sempre a tinta escura por cima. */
  for (const [name, t] of Object.entries(THEMES)) {
    it(`${name}: a tinta sobre a cor cheia de cada área ≥ 7:1`, () => {
      for (const k of ['--fill-run', '--fill-gym', '--fill-nutrition', '--fill-body']) {
        expect(ratio(t['--fill-ink'], t[k]), `${name} ${k} ${t[k]}`).toBeGreaterThanOrEqual(7);
      }
    });
  }

  it('o scrim do botão + segue o tema, sem rgba fixo', () => {
    expect(css).toMatch(/\.v2-fab-scrim \{ background: var\(--bg-scrim\); \}/);
  });

  it('a rede do Claro: o branco fixo da v1 passa aos tokens, menos sobre cor cheia', () => {
    const rede = css.slice(css.indexOf('/* A rede do Claro'), css.indexOf('/* As cenas escuras'));
    expect(rede).toMatch(/:is\(\.text-white, \.hover\\:text-white:hover\):not\(\[class\*="bg-"\]\):not\(\[style\*="background"\]\):not\(\[data-tinta-branca\] \*\)/);
    expect(rede).toMatch(/color: var\(--v2-ink\);/);
    expect(rede).toMatch(/\.border-white\\\/60/);
    expect(rede).toMatch(/border-color: var\(--v2-rule\);/);
    expect(rede).toMatch(/\.bg-white\\\/20/);
    // Tudo dentro do bloco do Claro.
    for (const m of rede.matchAll(/^html[^{]*\{/gm)) expect(m[0]).toMatch(/^html\.design-v2\[data-ui-theme="claro"\]/);
  });

  it('as cenas escuras (boas-vindas, momento do badge) voltam aos tokens da Ardósia em qualquer tema', () => {
    const ilha = css.slice(css.indexOf('html.design-v2 .v2-cena-escura {'));
    expect(ilha).toMatch(/color-scheme: dark;/);
    for (const [k, v] of [['--text-1', '#f3f6f9'], ['--text-3', '#c6cfda'], ['--text-4', '#a9b4c1'], ['--coach', '#22d3ee'], ['--race', '#fbbf24'],
      // Os que o html calcula a partir de outros: sem eles, um .v2-btn saía escuro no Claro (nota da Carol).
      ['--v2-bg', '#1b222c'], ['--v2-acc', '#f3f6f9'], ['--v2-acc-ink', '#1b222c'], ['--v2-carol', '#22d3ee'], ['--v2-focus', '#22d3ee']]) {
      expect(ilha).toContain(`${k}: ${v};`);
    }
  });

  it('o editor de exercícios já não tem cores fixas (só tokens)', () => {
    const exed = readFileSync(resolve(__dirname, 'v2-exed.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(exed).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});
