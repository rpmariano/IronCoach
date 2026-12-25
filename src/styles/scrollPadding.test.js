import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

/* 20.ª crítica, P2: com o teclado aberto, a barra tapava o campo em uso. O jsdom não faz layout: a prova de
   que o browser deixa de pôr o campo por baixo da barra é a medida no Chrome (scrollIntoView «nearest», o
   mesmo que o browser faz ao focar e ao escrever: campo a 452 px, barra a 427 → 391 px). Aqui fica a regra. */
describe('o campo em uso nunca fica por baixo da barra', () => {
  const css = readFileSync(resolve(__dirname, './globals.css'), 'utf8');
  it('o html tem scroll-padding-bottom com a altura da barra e o que está por baixo dela', () => {
    const regra = css.match(/(^|\n)html\s*\{[^}]*scroll-padding-bottom:\s*([^;]+);/);
    expect(regra).not.toBeNull();
    expect(regra[2]).toContain('var(--action-bar-h');
    expect(regra[2]).toContain('var(--actionbar-bottom');
  });
});
