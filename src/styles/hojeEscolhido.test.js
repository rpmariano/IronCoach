import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

/* 20.ª crítica, P2 (bloco C): «hoje» e «escolhido» tinham os sinais trocados entre a faixa do Início e o
   Calendário. Uma regra só: hoje é o contorno, escolhido é o fundo. O jsdom não desenha: fica a regra. */
const ler = (f) => readFileSync(resolve(__dirname, f), 'utf8');
const regra = (css, sel) => {
  const i = css.indexOf(`${sel} {`);
  return i < 0 ? null : css.slice(i, css.indexOf('}', i));
};

describe('hoje = contorno, escolhido = fundo', () => {
  it('na faixa da semana do Início', () => {
    const css = ler('./v2-inicio-semana.css');
    expect(regra(css, '.v2-week-track .v2-week-d.is-today')).toMatch(/box-shadow:\s*inset 0 0 0 1px/);
    expect(regra(css, '.v2-week-track .v2-week-d.is-today')).not.toMatch(/background/);
    expect(regra(css, '.v2-week-track .v2-week-d.is-selected')).toMatch(/background:\s*var\(--v2-rule\)/);
    expect(regra(css, '.v2-week-track .v2-week-d.is-selected')).not.toMatch(/outline/);
    expect(regra(ler('./v2-components.css'), '.v2-week-d.is-today')).not.toMatch(/background/);
  });
  it('n\'O plano, o dia de hoje é contorno', () => {
    expect(regra(ler('./v2-plano.css'), '.v2-plano-day.is-today')).toMatch(/box-shadow:\s*inset 0 0 0 1px/);
    expect(regra(ler('./v2-plano.css'), '.v2-plano-day.is-today')).not.toMatch(/background/);
  });
  it('no Calendário (a referência)', () => {
    const css = ler('./v2-calendar.css');
    expect(regra(css, '.v2-cal-day.is-today')).toMatch(/border-color/);
    expect(regra(css, '.v2-cal-day.is-selected')).toMatch(/background/);
  });
});
