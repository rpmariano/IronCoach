import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../store';
import { EXERCISES } from './technique/exercises';
import { TECHNIQUE_IDS } from './technique/ids';
import { POINT_TEXTS, adviceText } from './technique/texts';
import { clearTechniqueAdvice, dropTechniqueAdvice, readTechniqueAdvice, saveTechniqueAdvice } from './techniqueAdvice';

const A = { point: 'tempo', date: '2026-12-26' };
beforeEach(() => { localStorage.clear(); clearTechniqueAdvice(); });
afterEach(() => vi.restoreAllMocks());

describe('O conselho para a próxima vez', () => {
  it('é por conta e por exercício; o seguinte substitui o anterior', () => {
    saveTechniqueAdvice('u1', 'curl-biceps', A);
    saveTechniqueAdvice('u1', 'agachamento', { point: 'agachamento_fundo', date: '2026-12-25' });
    expect(readTechniqueAdvice('u1', 'curl-biceps')).toEqual(A);
    expect(readTechniqueAdvice('u2', 'curl-biceps')).toBeNull();
    saveTechniqueAdvice('u1', 'curl-biceps', { ...A, point: 'curl_cima' });
    expect(readTechniqueAdvice('u1', 'curl-biceps').point).toBe('curl_cima');
    dropTechniqueAdvice('u1', 'curl-biceps');
    expect(readTechniqueAdvice('u1', 'curl-biceps')).toBeNull();
    expect(readTechniqueAdvice('u1', 'agachamento')).not.toBeNull();
  });

  it('guarda só o ponto e o dia, venha o que vier', () => {
    saveTechniqueAdvice('u1', 'curl-biceps', { ...A, image: 'data:…', value: 0.9 });
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/image|value|data:/);
  });

  it('sai ao terminar a sessão, o de todas as contas', () => {
    saveTechniqueAdvice('u1', 'curl-biceps', A);
    saveTechniqueAdvice('u2', 'curl-biceps', A);
    useAppStore.getState().setSession(null);
    expect(Object.keys(localStorage).filter((k) => k.includes('tecnica'))).toEqual([]);
  });

  it('sem storage vale até a app fechar, e um valor estragado não parte nada', () => {
    localStorage.setItem('ironcoach:tecnica:u1', '{estragado');
    expect(readTechniqueAdvice('u1', 'curl-biceps')).toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('cheio'); });
    saveTechniqueAdvice('u1', 'curl-biceps', A);
    expect(readTechniqueAdvice('u1', 'curl-biceps')).toEqual(A);
  });
});

it('a lista leve dos exercícios é a de quem os mede', () => {
  expect([...TECHNIQUE_IDS].sort()).toEqual(Object.keys(EXERCISES).sort());
});

it('a frase guardada não leva o número daquele dia; um ponto que já não existe não diz nada', () => {
  expect(adviceText('tempo')).toEqual({ title: 'Desce mais devagar', detail: 'Conta até 2 na descida.' });
  expect(adviceText('curl_cotovelo')).toEqual({ title: 'Deixa o cotovelo quieto', detail: 'Ele avança quando sobes o peso.' });
  Object.keys(POINT_TEXTS).forEach((id) => expect(JSON.stringify(adviceText(id))).not.toContain('{s}'));
  expect(adviceText('outro')).toBeNull();
});
