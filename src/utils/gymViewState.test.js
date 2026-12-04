import { describe, it, expect, beforeEach } from 'vitest';
import { clearAllGymViewState, clearGymViewState } from './gymViewState';

/* #125: fechar o registo (o X, gravar, ou o voltar do telemóvel → closeTopScreen) tira o exercício
   aberto e o scroll; o resto do localStorage fica. */
beforeEach(() => window.localStorage.clear());

describe('gymViewState', () => {
  it('clearAllGymViewState tira as chaves de vista de todos os rascunhos de ginásio, e só essas', () => {
    const ls = window.localStorage;
    ls.setItem('ironcoach:treino-rascunho:nova', '{}');
    ls.setItem('ironcoach:treino-rascunho:nova:aberto', 'e1');
    ls.setItem('ironcoach:treino-rascunho:nova:scroll', '420');
    ls.setItem('ironcoach:u:user-1:treino-rascunho:sess-9:aberto', 'e2');
    ls.setItem('ironcoach.designV2', '1');
    clearAllGymViewState();
    expect(ls.getItem('ironcoach:treino-rascunho:nova:aberto')).toBeNull();
    expect(ls.getItem('ironcoach:treino-rascunho:nova:scroll')).toBeNull();
    expect(ls.getItem('ironcoach:u:user-1:treino-rascunho:sess-9:aberto')).toBeNull();
    expect(ls.getItem('ironcoach:treino-rascunho:nova')).toBe('{}');
    expect(ls.getItem('ironcoach.designV2')).toBe('1');
  });
  it('clearGymViewState tira as de um rascunho', () => {
    window.localStorage.setItem('k:aberto', 'e1');
    window.localStorage.setItem('k:scroll', '9');
    clearGymViewState('k');
    expect(window.localStorage.length).toBe(0);
  });
});
