import { describe, it, expect } from 'vitest';
import { isFocusLost, refocusIfLost } from './usefulFocus';

const w = (ms) => new Promise((r) => setTimeout(r, ms));

// Revisão 2 da 19.ª, médio 5: a rede do foco leva-o ao título aos 80 ms; quem devolve o foco ao botão
// depois de uma falha mais lenta tem de contar o título como foco perdido.
describe('o foco perdido', () => {
  it('body, h1, h2 e main contam; um campo não', () => {
    document.body.innerHTML = '<main tabindex="-1"><h1 tabindex="-1">A</h1><h2 tabindex="-1">B</h2><input id="i"></main>';
    document.body.focus();
    expect(isFocusLost()).toBe(true);
    for (const s of ['h1', 'h2', 'main']) { document.querySelector(s).focus(); expect(isFocusLost()).toBe(true); }
    document.getElementById('i').focus();
    expect(isFocusLost()).toBe(false);
  });
  it('uma gravação de 1 s que falha devolve o foco ao botão, mesmo depois de a rede o ter levado ao título', async () => {
    document.body.innerHTML = '<main><h1 tabindex="-1">Perfil</h1><button id="g">Guardar</button></main>';
    const g = document.getElementById('g');
    g.focus(); g.click(); g.blur(); g.disabled = true; // o Chrome tira o foco a um botão desativado
    await w(1000);
    g.disabled = false; refocusIfLost('g'); await w(200);
    expect(document.activeElement).toBe(g);
  });
});
