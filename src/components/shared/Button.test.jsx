import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import Button, { resolveModuleInk, v2ButtonRole } from './Button';
import { setDesignV2 } from '../../utils/designV2';

/* O variant="module" pinta-se com a cor cheia do módulo, e essas seis cores
   são todas claras: sobre elas o handoff manda texto ESCURO ("o texto sobre a
   cor cheia é escuro — --race-ink, --coach-ink"). Até ao impeccable polish o
   variant tinha `text-white` fixo, o que dava 1,59:1 sobre --run e 2,83:1
   sobre --body. A tinta certa é resolvida a partir do moduleColor recebido. */
describe('Button — variant="module" escolhe a tinta a partir do moduleColor', () => {
  it.each([
    ['var(--mod-corrida)', 'var(--run-ink)'],
    ['var(--mod-corrida-to)', 'var(--run-ink)'],
    ['var(--run)', 'var(--run-ink)'],
    ['var(--mod-ginasio-to)', 'var(--gym-ink)'],
    ['var(--mod-nutricao)', 'var(--nutrition-ink)'],
    ['var(--mod-corpo-to)', 'var(--body-ink)'],
    ['var(--mod-prova)', 'var(--race-ink)'],
    ['var(--grad-race)', 'var(--race-ink)'],
    ['var(--mod-coach-to)', 'var(--coach-ink)'],
    ['var(--grad-coach-legible)', 'var(--coach-ink)'],
    ['var(--ok)', 'var(--ok-ink)'],
  ])('%s → %s', (moduleColor, ink) => {
    expect(resolveModuleInk(moduleColor)).toBe(ink);
  });

  it('um gradiente do Coach continua a resolver para a tinta do Coach', () => {
    expect(resolveModuleInk('linear-gradient(135deg, var(--mod-coach-from), var(--mod-coach-to))'))
      .toBe('var(--coach-ink)');
  });

  it('uma cor desconhecida cai na tinta do Coach (omissão segura: as cores desta app são todas claras)', () => {
    expect(resolveModuleInk('#ff00ff')).toBe('var(--coach-ink)');
  });

  it('sem moduleColor o botão não tem fundo próprio — fica com o texto normal', () => {
    expect(resolveModuleInk(undefined)).toBe('var(--text-1)');
  });

  it('aplica a tinta por style e já não força text-white', () => {
    render(<Button variant="module" moduleColor="var(--mod-corrida)">Nova corrida</Button>);
    const btn = screen.getByRole('button', { name: /nova corrida/i });
    expect(btn.style.color).toBe('var(--run-ink)');
    expect(btn.style.background).toBe('var(--mod-corrida)');
    expect(btn.className).not.toMatch(/\btext-white\b/);
  });

  it('o "primary" pede a tinta do --accent, não o texto claro que dava 2,06:1', () => {
    render(<Button variant="primary">Fechar</Button>);
    const btn = screen.getByRole('button', { name: /fechar/i });
    expect(btn.className).toMatch(/bg-\[var\(--accent\)\]/);
    expect(btn.className).toMatch(/text-\[var\(--accent-on\)\]/);
  });
});

/* Design v2, o conjunto fechado (r32, lote 3, 2026-12-08): o Button devolve a classe do papel. */
describe('Button — v2: a classe do papel', () => {
  afterEach(() => act(() => setDesignV2(false)));
  const v2 = (props, name = 'Ação') => {
    act(() => setDesignV2(true));
    render(<Button {...props}>{name}</Button>);
    return screen.getByRole('button', { name });
  };

  it.each([
    [{ variant: 'primary' }, ['v2-btn'], ['is-quiet', 'is-danger', 'is-race']],
    [{ variant: 'secondary' }, ['v2-btn', 'is-quiet'], []],
    [{ variant: 'light' }, ['v2-btn', 'is-quiet'], []],
    [{ variant: 'danger' }, ['v2-btn', 'is-danger'], ['is-danger-quiet']],
    [{ variant: 'light-danger' }, ['v2-btn', 'is-danger-quiet'], []],
    [{ variant: 'danger-ghost' }, ['v2-btn', 'is-danger-quiet'], []],
    [{ variant: 'ghost' }, ['v2-act'], ['v2-btn']],
    [{ variant: 'module', moduleColor: 'var(--mod-prova)' }, ['v2-btn', 'is-race'], []],
    [{ variant: 'module', moduleColor: 'var(--grad-coach-legible)' }, ['v2-btn', 'is-coach'], []],
    [{ variant: 'module', moduleColor: 'var(--mod-ginasio-to)' }, ['v2-btn', 'is-quiet'], []],
    [{ variant: 'module', moduleColor: 'var(--v2-ink)' }, ['v2-btn'], ['is-race', 'is-quiet']],
    [{ variant: 'secondary', size: 'sm' }, ['v2-btn', 'is-quiet', 'is-sm'], []],
  ])('%o → %o', (props, tem, naoTem) => {
    const b = v2(props);
    expect(b).toHaveClass(...tem);
    for (const c of naoTem) expect(b).not.toHaveClass(c);
    // Nada da v1: nem raios, nem sombras, nem gradientes, nem cores inline.
    expect(b.className).not.toMatch(/rounded-|shadow|active:scale|bg-\[/);
    expect(b.getAttribute('style') || '').not.toMatch(/background|gradient/);
  });

  it('a caixa vem de quem chama (w-full ganha ao is-auto) e o ícone vai ao lado do texto', () => {
    const b = v2({ variant: 'primary', className: 'w-full', icon: <svg data-testid="ic" /> });
    expect(b).toHaveClass('w-full', 'is-ic');
    expect(screen.getByTestId('ic').parentElement.tagName).toBe('SPAN');
  });

  it('a cor de um módulo fica só no ícone', () => {
    v2({ variant: 'module', moduleColor: 'var(--mod-corrida-to)', icon: <svg data-testid="ic" /> });
    expect(screen.getByTestId('ic').parentElement.style.color).toBe('var(--mod-corrida-to)');
  });

  it('desligado e a carregar: disabled, com o indicador no lugar do ícone', () => {
    const b = v2({ variant: 'primary', isLoading: true, icon: <svg data-testid="ic" /> });
    expect(b).toBeDisabled();
    expect(screen.queryByTestId('ic')).toBeNull();
  });

  it('v2ButtonRole: o mapa completo', () => {
    expect(v2ButtonRole('outline').cls).toBe('v2-btn is-quiet');
    expect(v2ButtonRole('danger-outline').cls).toBe('v2-btn is-danger-quiet');
    expect(v2ButtonRole('qualquer').cls).toBe('v2-btn');
    expect(v2ButtonRole('module', 'var(--run)')).toEqual({ cls: 'v2-btn is-quiet', iconColor: 'var(--run)' });
  });
});
