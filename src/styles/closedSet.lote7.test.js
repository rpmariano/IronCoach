import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseAst } from 'rolldown/parseAst';

/* Lote 7 (r32 §1, 2026-12-08): os <button> soltos passam ao conjunto fechado (.v2-btn, .v2-act,
   .v2-row). Aqui: os papéis que o conjunto ganhou, e os ficheiros do 7a sem um botão fora dele. */

const css = (f) => readFileSync(resolve(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const SRC = resolve(__dirname, '..');

/* Os <button> de um ficheiro cujo className não tem nenhuma classe v2 (nem uma constante com uma).
   Os que só existem no ramo da v1 (morto na app, sai na limpeza da v1) passam-se pela linha. */
function loose(file, v1Lines = []) {
  const src = readFileSync(resolve(SRC, file), 'utf8');
  const consts = new Set([...src.matchAll(/const\s+(\w+)\s*=\s*['"`]([^'"`]*)/g)].filter((m) => /v2-/.test(m[2])).map((m) => m[1]));
  const lineOf = (i) => src.slice(0, i).split('\n').length;
  const out = [];
  const visit = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(visit); return; }
    if (n.type === 'JSXOpeningElement' && n.name?.name === 'button') {
      const cls = n.attributes.find((a) => a.name?.name === 'className');
      const txt = cls ? src.slice(cls.start, cls.end) : '';
      const ids = [...txt.matchAll(/([A-Za-z_]\w*)/g)].map((m) => m[1]);
      const line = lineOf(n.start);
      if (!/v2-/.test(txt) && !ids.some((i) => consts.has(i)) && !v1Lines.some((l) => Math.abs(l - line) <= 2)) out.push(`${file}:${line}`);
    }
    for (const k in n) if (n[k] && typeof n[k] === 'object') visit(n[k]);
  };
  visit(parseAst(src, { lang: 'jsx' }));
  return out;
}

describe('o conjunto fechado (lote 7)', () => {
  it('ganhou o botão só com ícone, o quadrado com filete, a escolha e o X por cima de uma imagem', () => {
    const c = css('v2-components.css');
    expect(c).toMatch(/\.v2-act\.is-icon \{ width: 44px; flex-shrink: 0; justify-content: center; padding: 0; border-radius: var\(--v2-radius\); \}/);
    expect(c).toMatch(/\.v2-btn\.is-sq \{ display: inline-grid; place-items: center; width: 44px; padding: 0; \}/);
    expect(c).toMatch(/\.v2-btn\.is-quiet\[aria-pressed="true"\] \{ background: var\(--v2-rule\); border-color: var\(--v2-ink2\); color: var\(--v2-ink\); font-weight: 700; \}/);
    expect(c).toMatch(/\.v2-act\.is-icon\.is-over \{ position: absolute; top: -6px; right: -6px; \}/);
    // O all: unset da .v2-act ganha aos utilitários: o espaço do ícone tem de vir da própria regra.
    expect(c).toMatch(/\.v2-act, \.v2-say \.v2-act \{[^}]*gap: 6px;/);
    expect(css('v2.css')).toMatch(/--on-scrim: #ffffff;/);
  });

  it('o wpc-btn e as fichas da refeição saíram: são .v2-btn', () => {
    expect(readFileSync(resolve(SRC, 'components/Home/WeeklyPlanCard.css'), 'utf8')).not.toMatch(/\.wpc-btn/);
    const meal = css('v2-mealreg.css');
    for (const k of ['mealreg-chip {', 'mealreg-plus', 'mealreg-thumb-x', 'mealreg-clear', 'mealreg-manual']) expect(meal).not.toContain(`.${k}`);
  });

  it('nos ficheiros do 7a não fica nenhum <button> fora do conjunto (só os da v1, listados)', () => {
    const files = {
      'components/Home/CheckinCard.jsx': [],
      'components/Run/RaceHubView.jsx': [],
      'components/Run/AddToCalendar.jsx': [],
      'components/Run/RunRegistration.jsx': [],
      'components/Perfil/CoachMemoryCard.jsx': [],
      'components/shared/registration/ExerciseEditor.jsx': [],
      'components/Home/WeeklyPlanCard.jsx': [],
      'components/Nutrition/MealRegistration.jsx': [],
    };
    const fora = Object.entries(files).flatMap(([f, v1]) => loose(f, v1));
    // O hub ainda tem as miniaturas das memórias (o botão é a própria imagem, abre em ecrã inteiro).
    expect(fora.filter((x) => !x.startsWith('components/Run/RaceHubView.jsx'))).toEqual([]);
    expect(fora.filter((x) => x.startsWith('components/Run/RaceHubView.jsx'))).toHaveLength(2);
  });
});
