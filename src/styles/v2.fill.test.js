import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* A dose forte (decisão do Rui, 2026-12-20): a cor cheia das áreas só em blocos marcados com
   data-fill, sempre com a tinta --fill-ink, e nunca nos botões nem na navegação. */

const ler = (f) => readFileSync(resolve(__dirname, f), 'utf8').replace(/\r\n/g, '\n');
const css = ler('v2.css');

describe('Os blocos cheios na cor da área', () => {
  it('cada área tem a cor de traço e a cor cheia', () => {
    for (const [area, token] of [['corrida', 'run'], ['ginasio', 'gym'], ['nutricao', 'nutrition'], ['corpo', 'body']]) {
      expect(css).toContain(`html.design-v2 [data-fill="${area}"] { --area: var(--${token}); --area-fill: var(--fill-${token}); }`);
    }
  });

  it('quem enche com a cor da área põe a tinta escura por cima', () => {
    const cheios = [...css.matchAll(/^html[^\n{]*\{[^}]*background: var\(--area-fill\);[^}]*\}/gm)].map((m) => m[0]);
    expect(cheios).toHaveLength(4);
    expect(cheios.join('\n')).not.toMatch(/v2-btn|vbar|fab/);
    expect(css).toMatch(/\.v2-hero\[data-fill\] :is\([^)]*\) \{ color: var\(--fill-ink\); \}/);
    expect(css).toMatch(/\.v2-today-head :is\(\.v2-today-t, \.v2-today-state\) \{ color: var\(--fill-ink\); \}/);
  });

  it('texto sobre a lavagem do ginásio e botões: na tinta, sem a cor da área', () => {
    // --gym sobre --tint-gym-bg ficava a 4,1:1 na Ardósia (revisão pré-deploy de cc8b25a9).
    const reg = ler('v2-registo-ginasio.css');
    expect(reg).toMatch(/\.v2-rgym-kind > button\[aria-pressed="true"\] \{[^}]*color: var\(--v2-ink\); \}/);
    for (const f of ['v2-registo-ginasio.css', 'v2-evo-corpo.css']) {
      expect(ler(f), f).not.toMatch(/--v2-btn-bg: var\(--(run|gym|nutrition|body)\)/);
    }
  });

  it('os componentes marcam a área: o herói e o separador da Evolução, o treino do dia, os cartões', () => {
    const evo = ler('../components/Dashboard/DashboardV2.jsx');
    expect(evo).toMatch(/className="v2-hero" data-fill=\{area\}/);
    expect(evo).toMatch(/data-fill=\{on && a\.key !== 'hub' \? a\.key : undefined\}/);
    expect(ler('../components/Home/HomeV2.jsx').match(/data-fill=\{fillOf\(item\)\}/g)).toHaveLength(3);
    expect(ler('../components/Dashboard/OverviewDashboard.jsx').match(/area="(corrida|ginasio|nutricao|corpo)"/g)).toHaveLength(4);
  });
});
