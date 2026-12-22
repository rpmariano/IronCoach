import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { useAppStore } from '../../store';
import Armario from './Armario';

const mocks = vi.hoisted(() => ({ calls: [], error: null, toast: null }));
vi.mock('../../lib/supabase', () => {
  const chainFor = (table, op) => {
    const chain = {
      eq: (k, v) => { if (op === 'delete') mocks.calls.push({ table, op: 'eq', k, v }); return chain; },
      select: () => chain,
      single: () => Promise.resolve(mocks.error ? { data: null, error: mocks.error } : { data: { id: 'novo' }, error: null }),
      then: (resolve) => resolve({ error: mocks.error }),
    };
    return chain;
  };
  return {
    supabase: {
      from: (table) => ({
        select: () => ({ eq: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }), then: (r) => r({ data: [], error: null }) }), then: (r) => r({ data: [], error: null }) }),
        insert: (row) => { mocks.calls.push({ table, op: 'insert', row }); return chainFor(table, 'insert'); },
        update: (row) => { mocks.calls.push({ table, op: 'update', row }); return chainFor(table, 'update'); },
        delete: () => { mocks.calls.push({ table, op: 'delete' }); return chainFor(table, 'delete'); },
      }),
    },
    invokeEdgeFunctionWithTimeout: vi.fn(),
  };
});
vi.mock('../shared/ToastProvider', () => ({ useToast: () => ({ showToast: mocks.toast }) }));

const ROWS = [
  { id: 'e1', name: 'Leg Press', name_key: 'leg press', category: 'Pernas Inferiores', block_type: 'forca', last_weight: 100, last_reps: 10, personal_record_weight: 120, times_performed: 4, machine_settings: 'banco furo 3', last_performed_at: '2026-10-17T12:00:00.000Z' },
  { id: 'e2', name: 'Supino', name_key: 'supino', category: 'Peito', block_type: 'forca', last_weight: 60, last_reps: 8, personal_record_weight: 70, times_performed: 2, machine_settings: null, last_performed_at: '2026-10-10T12:00:00.000Z' },
  { id: 'e3', name: 'Bicicleta', name_key: 'bicicleta', category: 'Cardio', block_type: 'cardio', times_performed: 1, last_performed_at: '2026-10-12T12:00:00.000Z' },
];

describe('Armário — submenus por secção (decisão 14)', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    mocks.error = null;
    mocks.toast = vi.fn();
    localStorage.clear();
    useAppStore.setState({
      profile: { id: 'u1' }, session: { user: { id: 'u1' } },
      exerciseLocker: ROWS, exerciseLockerUserId: 'u1', loadExerciseLocker: vi.fn(),
      pantryFoods: [], foodRules: [], mealTemplates: [], pantryLoaded: true, pantryUserId: 'u1', loadPantry: vi.fn(),
      loadExerciseLockerCalls: 0,
    });
  });

  it('três secções, a primeira (Treino) aberta; cada uma mostra só o seu painel', () => {
    render(<Armario />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map(t => t.textContent)).toEqual(['Treino', 'Alimentação', 'Equipamento']);
    expect(screen.getByRole('tab', { name: 'Treino' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('exercise-locker-section')).toBeInTheDocument();
    expect(screen.queryByTestId('pantry-section')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Alimentação' }));
    expect(screen.getByTestId('pantry-section')).toBeInTheDocument();
    expect(screen.queryByTestId('exercise-locker-section')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Equipamento' }));
    expect(screen.getByRole('button', { name: 'Adicionar sapatilhas' })).toBeInTheDocument();
  });

  it('lote 4 do r32: os separadores são o seletor plano (.v2-seg), o escolhido com .is-on; as setas mudam', () => {
    render(<Armario />);
    const seg = screen.getByRole('tablist', { name: 'Secções do Armário' });
    expect(seg).toHaveClass('v2-seg');
    const treino = screen.getByRole('tab', { name: 'Treino' });
    expect(treino).toHaveClass('is-on');
    expect(treino).toHaveAttribute('tabindex', '0');
    expect(treino).toHaveAttribute('aria-controls', 'armario-painel');
    expect(screen.getByRole('tab', { name: 'Alimentação' })).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(treino, { key: 'ArrowRight' });
    const alim = screen.getByRole('tab', { name: 'Alimentação' });
    expect(alim).toHaveClass('is-on');
    expect(alim).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(alim);
    expect(document.getElementById('armario-painel')).toHaveAttribute('aria-labelledby', 'armario-tab-alimentacao');
    fireEvent.keyDown(alim, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Equipamento' })).toHaveClass('is-on');
  });

  it('v2 (lote 3): Treino num painel plano; a ficha sem cores fixas', () => {
    render(<Armario />);
    const sec = screen.getByTestId('exercise-locker-section');
    expect(sec).toHaveClass('v2-pfs-sec');
    expect(sec.innerHTML).not.toMatch(/rgba\(|#[0-9a-f]{6}|module-card/i);
    fireEvent.click(screen.getByText('Supino'));
    expect(screen.getByTestId('exercise-sheet').innerHTML).not.toMatch(/rgba\(|#[0-9a-f]{6}/i);
  });

  it('lembra a secção aberta da última vez', () => {
    const { unmount } = render(<Armario />);
    fireEvent.click(screen.getByRole('tab', { name: 'Alimentação' }));
    unmount();
    render(<Armario />);
    expect(screen.getByRole('tab', { name: 'Alimentação' })).toHaveAttribute('aria-selected', 'true');
  });

  it('Treino: os exercícios com a última carga, o recorde e a afinação; os mais recentes primeiro', () => {
    render(<Armario />);
    const items = screen.getAllByRole('listitem').map(li => li.textContent);
    expect(items[0]).toMatch(/Leg Press.*Pernas inferiores.*100 kg × 10.*recorde 120 kg.*4 vezes.*Afinação: banco furo 3/);
    expect(items[1]).toMatch(/Bicicleta.*Cardio/);
    expect(items[2]).toMatch(/Supino/);
  });

  it('Treino: procura por nome e filtra por grupo muscular', () => {
    render(<Armario />);
    fireEvent.change(screen.getByPlaceholderText('Procurar exercício'), { target: { value: 'sup' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.change(screen.getByPlaceholderText('Procurar exercício'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Peito' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Supino')).toBeInTheDocument();
  });

  it('Treino vazio explica como se enche', () => {
    useAppStore.setState({ exerciseLocker: [] });
    render(<Armario />);
    expect(screen.getByText(/Ainda vazio\. Cada exercício que registares fica cá/)).toBeInTheDocument();
  });

  it('o Armário de outra conta não aparece', () => {
    useAppStore.setState({ exerciseLockerUserId: 'outra' });
    render(<Armario />);
    expect(screen.queryByText('Leg Press')).not.toBeInTheDocument();
  });

  it('tocar num exercício abre a ficha; guardar a afinação grava só nesse exercício', async () => {
    render(<Armario />);
    fireEvent.click(screen.getByText('Supino'));
    expect(screen.getByTestId('exercise-sheet')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Afinação da máquina/), { target: { value: ' banco furo 5, pino 2 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.calls).toHaveLength(1));
    expect(mocks.calls[0]).toMatchObject({ table: 'athlete_exercises', op: 'update', row: { name: 'Supino', machine_settings: 'banco furo 5, pino 2', category: 'Peito', block_type: 'forca' } });
    expect(mocks.calls[0].row.user_id).toBeUndefined();
  });

  it('o ✕ com alterações avisa, como o Perfil; sem alterações fecha logo (17.ª crítica, P2)', async () => {
    render(<Armario />);
    fireEvent.click(screen.getByText('Supino'));
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByTestId('exercise-sheet')).toBeNull());
    fireEvent.click(screen.getByText('Supino'));
    fireEvent.change(screen.getByLabelText(/Afinação da máquina/), { target: { value: 'furo 5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(await screen.findByText('Tens alterações por guardar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(screen.getByLabelText(/Afinação da máquina/)).toHaveValue('furo 5');
    expect(mocks.calls).toHaveLength(0);
  });

  it('"+" junta um exercício novo à mão (0 vezes) e o nome repetido avisa', async () => {
    render(<Armario />);
    fireEvent.click(screen.getByTestId('locker-add-exercise'));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Remada baixa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Costas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Juntar ao Armário' }));
    await waitFor(() => expect(mocks.calls).toHaveLength(1));
    expect(mocks.calls[0]).toMatchObject({ op: 'insert', row: { name: 'Remada baixa', name_key: 'remada baixa', category: 'Costas', user_id: 'u1', times_performed: 0 } });
  });

  it('um nome que já existe mostra a frase certa', async () => {
    mocks.error = { code: '23505', message: 'duplicate' };
    render(<Armario />);
    fireEvent.click(screen.getByTestId('locker-add-exercise'));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Supino' } });
    fireEvent.click(screen.getByRole('button', { name: 'Juntar ao Armário' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Já tens um exercício com esse nome.');
  });

  // 18.ª crítica, P2: com «Anular», como a Despensa; o aviso diz qual; só se apaga no fim, na conta de quem tirou.
  it('tirar do Armário sai já da lista com «Anular», e só se apaga quando o aviso acaba', async () => {
    render(<Armario />);
    fireEvent.click(screen.getByText('Supino'));
    fireEvent.click(screen.getByRole('button', { name: 'Tirar do Armário' }));
    expect(screen.queryByText('Supino')).toBeNull();
    expect(mocks.calls.filter((c) => c.op === 'delete')).toHaveLength(0);
    const [msg, opts] = mocks.toast.mock.calls.at(-1);
    expect(msg).toBe('«Supino» tirado do Armário.');
    expect(opts.action.label).toBe('Anular');
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-exercise-id'));
    await opts.onExpire();
    expect(mocks.calls).toEqual(expect.arrayContaining([{ table: 'athlete_exercises', op: 'delete' }, { table: 'athlete_exercises', op: 'eq', k: 'user_id', v: 'u1' }]));
  });
  it('«Anular» repõe o exercício sem o apagar', async () => {
    render(<Armario />);
    fireEvent.click(screen.getByText('Supino'));
    fireEvent.click(screen.getByRole('button', { name: 'Tirar do Armário' }));
    const [, opts] = mocks.toast.mock.calls.at(-1);
    act(() => opts.action.onClick());
    expect(screen.getByText('Supino')).toBeInTheDocument();
    await opts.onExpire();
    expect(mocks.calls.filter((c) => c.op === 'delete')).toHaveLength(0);
  });
  it('sem nome, o erro fica no campo, com o foco nele', async () => {
    render(<Armario />);
    fireEvent.click(screen.getByTestId('locker-add-exercise'));
    fireEvent.click(screen.getByRole('button', { name: 'Juntar ao Armário' }));
    const nome = screen.getByLabelText('Nome');
    expect(nome).toHaveAttribute('aria-invalid', 'true');
    expect(nome).toHaveAccessibleDescription('Escreve o nome do exercício.');
    await waitFor(() => expect(nome).toHaveFocus());
    expect(mocks.calls).toHaveLength(0);
  });
});

describe('Armário — navegação por setas nos separadores', () => {
  it('as setas, Home e End movem entre as secções e o foco acompanha', () => {
    render(<Armario />);
    const tabs = screen.getAllByRole('tab');
    tabs[0].focus();
    fireEvent.keyDown(tabs[0].parentElement, { key: 'ArrowRight' });
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(tabs[1]);
    fireEvent.keyDown(tabs[1].parentElement, { key: 'End' });
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(tabs[2].parentElement, { key: 'ArrowRight' });
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    // Só o separador ativo está na ordem de tabulação.
    expect(tabs[0]).toHaveAttribute('tabindex', '0');
    expect(tabs[1]).toHaveAttribute('tabindex', '-1');
  });
});
