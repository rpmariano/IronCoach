import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useAppStore } from '../../store';
import Admin from './Admin';

/* O Admin no v2 (lote 3, 2026-12-07): as peças .v2-adm-*, os rótulos em frase, o separador atual
   marcado (aria-current), os números em .v2-num, nada da v1 (cartões de vidro, maiúsculas, travessões). */

vi.mock('../../store', () => ({ useAppStore: vi.fn() }));
vi.mock('./Competitions', () => ({ default: () => null }));

const USERS = [{ id: 'u1', display_name: 'Ana', email: 'ana@x.pt', created_at: '2026-01-01T00:00:00Z', tier: 'free' }];
const LOGS = [{ id: 'g1', level: 'error', event: 'analyze-meal', message: 'Falhou.', created_at: '2026-10-20T12:00:00Z' }];

vi.mock('../../lib/supabase', () => {
  const chain = (data) => {
    const p = Promise.resolve({ data, error: null });
    const c = { select: () => c, order: () => c, limit: () => p, eq: () => c, in: () => c, then: (...a) => p.then(...a) };
    return c;
  };
  return {
    supabase: {
      rpc: vi.fn(() => Promise.resolve({ data: USERS, error: null })),
      from: (table) => chain(table === 'app_logs' ? LOGS : []),
      storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null, error: null }) }) },
    },
  };
});

describe('Admin no v2', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 20, 13, 0));
    useAppStore.mockReturnValue({ profile: { id: 'admin-1', is_admin: true } });
  });
  afterEach(() => { vi.useRealTimers(); });

  it('os separadores em frase, o atual marcado, os números em .v2-num', async () => {
    const { container } = render(<Admin />);
    const atual = await screen.findByRole('button', { name: 'Visão geral' });
    expect(atual).toHaveAttribute('aria-current', 'page');
    expect(atual).toHaveClass('v2-adm-tab');
    expect(screen.getByRole('button', { name: 'Relatórios de erros' })).not.toHaveAttribute('aria-current');
    expect(screen.getByText('Utilizadores registados').closest('.v2-adm-stat').querySelector('b')).toHaveClass('v2-num');
    expect(container.querySelector('.card, .uppercase, [class*="rounded-2xl"], [class*="text-[11px]"]')).toBeNull();
    expect(container.textContent).not.toMatch(/[—–]/);
  });

  it('os utilizadores e os registos numa lista plana, com o plano e o nível em português', async () => {
    const { container } = render(<Admin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Utilizadores' }));
    expect(screen.getByText('Gratuito')).toHaveClass('v2-adm-tag');
    expect(screen.queryByText('FREE')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Registos' }));
    expect(screen.getByText('analyze-meal')).toHaveClass('v2-adm-tag', 'is-danger');
    expect(container.querySelector('.v2-adm-list')).not.toBeNull();
    expect(container.textContent).not.toMatch(/[—–]/);
  });
});
