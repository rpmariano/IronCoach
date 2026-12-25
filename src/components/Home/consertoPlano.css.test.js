import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* Bloco C da 20.ª (área 1, P2 8): os consertos n'O plano («Trocar por ativação pré-prova», «Tirar a rodagem do dia da
   prova») eram negrito igual aos títulos, sem aspeto de ação. Sublinhados, como as ações do Início. */
describe('O plano: o conserto parece uma ação', () => {
  const css = readFileSync(resolve(__dirname, '../../styles/v2-plano.css'), 'utf8');
  const regra = (sel) => (css.match(new RegExp(`${sel.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`)) || [])[1] || '';

  it('o conserto (.v2-plano-act.is-fix) é sublinhado', () => {
    expect(regra('.v2-plano-act.is-fix')).toMatch(/text-decoration:\s*underline/);
  });
  it('o caminho contrário: as outras ações do dia (.v2-plano-act) continuam sem sublinhado', () => {
    expect(regra('.v2-plano-act')).not.toMatch(/text-decoration:\s*underline/);
  });
});
