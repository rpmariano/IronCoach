import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const ler = (p) => readFileSync(resolve(__dirname, p), 'utf8');

// 19.ª crítica, consistência: a escolha marcada é a mesma nos registos (tinta e filete da área).
describe('a escolha marcada nos registos', () => {
  it('o esforço da corrida e o tipo de refeição usam a tinta da área, e o esforço do ginásio já não enche', () => {
    expect(ler('v2-components.css')).toMatch(/\.v2-btn\.is-quiet\.is-pick\[aria-pressed="true"\] \{ background: var\(--pick-bg\); border-color: var\(--pick-bd\)/);
    expect(ler('../components/Run/RunRegistration.jsx')).toMatch(/className="v2-btn is-quiet is-pick is-area-run is-sm v2-num"/);
    expect(ler('../components/Nutrition/MealRegistration.jsx')).toMatch(/className="v2-btn is-quiet is-pick is-area-nutrition is-sm is-auto"/);
    expect(ler('v2-registo-ginasio.css')).toMatch(/\.v2-rgym-effort > button\[aria-pressed="true"\] \{ background: var\(--tint-gym-bg\)/);
  });
});
