import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetPantryHidden } from '../../utils/pantryHidden';
import { useAppStore } from '../../store';
import PantrySection from './PantrySection';
import { ToastProvider } from '../shared/ToastProvider';
import { act } from '@testing-library/react';

/* Bugs #48/#52, fase C: a despensa no Armário do Perfil (mockup "Despensa e
   perguntas da Carol", ecrãs 6 a 9). */

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), calls: [], load: null }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      const chain = {
        upsert: (row, opts) => { mocks.calls.push({ table, op: 'upsert', row, opts }); return chain; },
        update: (row) => { mocks.calls.push({ table, op: 'update', row }); return chain; },
        insert: (row) => { mocks.calls.push({ table, op: 'insert', row }); return chain; },
        delete: () => { mocks.calls.push({ table, op: 'delete' }); return chain; },
        eq: (k, v) => { const last = mocks.calls.at(-1); if (last) (last.eq ||= []).push([k, v]); return chain; },
        select: () => chain,
        order: () => (mocks.load ? mocks.load(table) : Promise.resolve({ data: [], error: null })),
        single: () => Promise.resolve({ data: { id: 'novo' }, error: null }),
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        then: (resolve) => resolve({ error: mocks.calls.at(-1)?.op === 'delete' ? (mocks.deleteError || null) : null }),
      };
      return chain;
    },
  },
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));
vi.mock('../../lib/image', () => ({ compressImage: () => Promise.resolve({ dataUrl: 'x', base64: 'AAA' }) }));

const FOODS = [
  { id: 'a', name: 'Aveia em flocos', name_key: 'aveia em flocos', times_seen: 5, portion_grams: 40, calories_per_100g: 372, protein_per_100g: 13, carbs_per_100g: 60, fat_per_100g: 7 },
  { id: 'i', name: 'Iogurte grego 0%', name_key: 'iogurte grego 0%', times_seen: 6, portion_grams: 170, calories_per_100g: 59, protein_per_100g: 10, carbs_per_100g: 3.6, fat_per_100g: 0.4 },
];
const RULES = [
  { id: 'r1', topic: 'fritos', value: 'na air fryer', status: 'confirmado', source: 'resposta', confirmations: 3 },
  { id: 'r2', topic: 'batata', value: 'cozida', status: 'varia', source: 'observacao', confirmations: 1 },
  { id: 'r3', topic: 'leite', value: 'magro', status: 'por_confirmar', source: 'observacao', confirmations: 1 },
];

const realLoadPantry = useAppStore.getState().loadPantry;

describe('PantrySection', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.calls.length = 0;
    resetPantryHidden();
    useAppStore.setState({ profile: { id: 'u1' }, pantryFoods: FOODS, foodRules: RULES, pantryLoaded: true, pantryUserId: 'u1', loadPantry: vi.fn() });
  });

  it('v2 (lote 3): um painel plano do Perfil, as linhas por filete, sem cores fixas nem cartões', () => {
    render(<PantrySection />);
    const sec = screen.getByTestId('pantry-section');
    expect(sec).toHaveClass('v2-pfs-sec');
    expect(sec.className).not.toMatch(/module-card/);
    expect(sec.innerHTML).not.toMatch(/rgba\(|#[0-9a-f]{6}|uppercase/i);
    expect(screen.getByRole('list', { name: 'Alimentos da despensa' })).toHaveClass('v2-dsp-list');
  });

  // Revisão pré-master: outra conta no mesmo separador.
  it('a despensa de outra conta não aparece no Armário', () => {
    useAppStore.setState({ pantryUserId: 'outra-conta' });
    render(<PantrySection />);
    expect(screen.queryByText('Aveia em flocos')).not.toBeInTheDocument();
    expect(screen.queryByText('Iogurte grego 0%')).not.toBeInTheDocument();
  });

  it('os alimentos, os mais usados primeiro, sem distinguir de onde vieram; procura pelo nome', () => {
    render(<PantrySection />);
    const lista = screen.getByRole('list', { name: 'Alimentos da despensa' });
    expect(within(lista).getAllByRole('button').map((b) => b.textContent)).toEqual([
      expect.stringContaining('Iogurte grego 0%'), expect.stringContaining('Aveia em flocos'),
    ]);
    expect(lista).toHaveTextContent('170 g · 59 kcal/100 g');
    fireEvent.change(screen.getByPlaceholderText('Procurar alimento'), { target: { value: 'ave' } });
    expect(within(screen.getByRole('list', { name: 'Alimentos da despensa' })).getAllByRole('button')).toHaveLength(1);
  });

  describe('variantes (bug #87)', () => {
    const COXA = { id: 'p', name: 'Coxa de frango', name_key: 'coxa de frango', times_seen: 8, portion_grams: 120, calories_per_100g: 216, protein_per_100g: 17, carbs_per_100g: 0, fat_per_100g: 16 };
    const COM = { id: 'v1', parent_id: 'p', variant_label: 'com pele', name: 'Coxa de frango com pele', name_key: 'coxa de frango com pele', times_seen: 6, portion_grams: 120, calories_per_100g: 216 };
    const SEM = { id: 'v2', parent_id: 'p', variant_label: 'sem pele', name: 'Coxa de frango sem pele', name_key: 'coxa de frango sem pele', times_seen: 2, portion_grams: 100, calories_per_100g: 144 };
    beforeEach(() => useAppStore.setState({ pantryFoods: [...FOODS, COXA, COM, SEM] }));

    it('o genérico mostra as variantes por baixo; só ele conta e se lista; a procura encontra-o por elas', () => {
      render(<PantrySection />);
      expect(screen.getByRole('tab', { name: /Alimentos · 3/ })).toBeInTheDocument();
      // Lote 4 do r32: o seletor plano (.v2-seg) do Perfil e do Armário, o escolhido com .is-on.
      expect(screen.getByRole('tablist', { name: 'Despensa' })).toHaveClass('v2-seg', 'v2-dsp-tabs');
      expect(screen.getByRole('tab', { name: /Alimentos · 3/ })).toHaveClass('is-on');
      expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'despensa-tab-alimentos');
      const lista = screen.getByRole('list', { name: 'Alimentos da despensa' });
      expect(within(lista).queryByText('Coxa de frango com pele')).not.toBeInTheDocument();
      const variantes = screen.getByRole('list', { name: 'Variantes de Coxa de frango' });
      expect(variantes).toHaveTextContent('sem pele');
      expect(variantes).toHaveTextContent('144 kcal/100 g');
      expect(variantes).toHaveTextContent('com pele');
      fireEvent.change(screen.getByPlaceholderText('Procurar alimento'), { target: { value: 'sem pele' } });
      expect(screen.getByText('Coxa de frango')).toBeInTheDocument();
      expect(screen.queryByText('Aveia em flocos')).not.toBeInTheDocument();
    });

    it('editar os valores de uma variante grava só essa linha, com o nome a seguir ao rótulo', async () => {
      render(<PantrySection />);
      fireEvent.click(within(screen.getByRole('list', { name: 'Variantes de Coxa de frango' })).getByRole('button', { name: /sem pele/ }));
      const sheet = await screen.findByTestId('pantry-food-sheet');
      expect(within(sheet).getByLabelText('Variante')).toHaveValue('sem pele');
      fireEvent.change(within(sheet).getByLabelText('kcal por 100 g'), { target: { value: '150' } });
      fireEvent.click(within(sheet).getByRole('button', { name: 'Guardar alterações' }));
      await waitFor(() => expect(mocks.calls.find((c) => c.table === 'athlete_foods' && c.op === 'update')).toBeTruthy());
      expect(mocks.calls.find((c) => c.op === 'update').row).toMatchObject({ name: 'Coxa de frango sem pele', variant_label: 'sem pele', calories_per_100g: 150, parent_id: 'p' });
    });

    it('acrescentar uma variante: parte dos valores do genérico, sem chamar a Carol', async () => {
      render(<PantrySection />);
      fireEvent.click(within(screen.getByRole('list', { name: 'Variantes de Coxa de frango' })).getByRole('button', { name: '+ Variante' }));
      const sheet = await screen.findByTestId('pantry-food-sheet');
      expect(within(sheet).getByLabelText('kcal por 100 g')).toHaveValue('216');
      fireEvent.change(within(sheet).getByLabelText('Variante'), { target: { value: 'assada' } });
      fireEvent.click(within(sheet).getByRole('button', { name: 'Guardar' }));
      await waitFor(() => expect(mocks.calls.find((c) => c.table === 'athlete_foods' && c.op === 'insert')).toBeTruthy());
      expect(mocks.calls.find((c) => c.op === 'insert').row).toMatchObject({ parent_id: 'p', variant_label: 'assada', name: 'Coxa de frango assada', calories_per_100g: 216 });
      expect(mocks.invoke).not.toHaveBeenCalled();
    });

    it('apagar uma variante apaga só essa linha, quando o aviso acaba', async () => {
      vi.useFakeTimers();
      try {
        render(<ToastProvider><PantrySection /></ToastProvider>);
        fireEvent.click(within(screen.getByRole('list', { name: 'Variantes de Coxa de frango' })).getByRole('button', { name: /com pele/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Eliminar variante' }));
        expect(screen.getByRole('button', { name: /Coxa de frango/ })).toBeInTheDocument();
        await act(async () => { vi.advanceTimersByTime(12000); });
        expect(mocks.calls.filter((c) => c.table === 'athlete_foods' && c.op === 'delete')).toHaveLength(1);
      } finally { vi.useRealTimers(); }
    });

    it('um alimento normal também pode ganhar uma variante, a partir da ficha dele', async () => {
      render(<PantrySection />);
      fireEvent.click(within(screen.getByRole('list', { name: 'Alimentos da despensa' })).getByRole('button', { name: /Aveia em flocos/ }));
      fireEvent.click(await screen.findByRole('button', { name: '+ Acrescentar variante' }));
      expect(await screen.findByLabelText('Variante')).toBeInTheDocument();
    });
  });

  it('"Como cozinhas" mostra as confirmadas e as que variam — não as por confirmar', () => {
    render(<PantrySection />);
    fireEvent.click(screen.getByRole('tab', { name: /Como cozinhas · 2/ }));
    const lista = screen.getByRole('list', { name: 'Como cozinhas' });
    expect(lista).toHaveTextContent('na air fryer');
    expect(lista).toHaveTextContent('Respondeste 3 vezes igual');
    expect(lista).toHaveTextContent('Varia');
    expect(lista).not.toHaveTextContent('magro');
  });

  it('#109: as regras aprendidas de manteiga, azeite, óleo e molhos não aparecem; as manuais, a quantidade da manteiga e a manteiga de amendoim sim', () => {
    useAppStore.setState({ foodRules: [
      ...RULES,
      { id: 'a1', topic: 'sandes de fiambre', value: 'com manteiga', status: 'confirmado', source: 'resposta', confirmations: 2 },
      { id: 'a2', topic: 'ovos estrelados', value: 'em azeite', status: 'varia', source: 'resposta', confirmations: 1 },
      { id: 'a3', topic: 'hambúrguer', value: 'com ketchup', status: 'confirmado', source: 'observacao', confirmations: 2 },
      { id: 'a4', topic: 'salada', value: 'azeite e vinagre', status: 'confirmado', source: 'manual', confirmations: 2 },
      { id: 'a5', topic: 'manteiga · quantidade', value: 'camada fina (~5 g)', status: 'confirmado', source: 'resposta', confirmations: 2 },
      { id: 'a6', topic: 'tosta', value: 'com manteiga de amendoim', status: 'confirmado', source: 'resposta', confirmations: 2 },
      // dfad1095: um alimento composto com o ingrediente no nome, e a quantidade dos molhos à parte.
      { id: 'a7', topic: 'atum em azeite', value: 'escorrido', status: 'confirmado', source: 'resposta', confirmations: 2 },
      { id: 'a8', topic: 'molhos · quantidade', value: '1 colher de sopa', status: 'confirmado', source: 'resposta', confirmations: 2 },
    ] });
    render(<PantrySection />);
    fireEvent.click(screen.getByRole('tab', { name: /Como cozinhas · 7/ }));
    expect(screen.getByRole('list', { name: 'Como cozinhas' })).toHaveTextContent('escorrido');
    expect(screen.getByRole('list', { name: 'Quanto costumas pôr' })).toHaveTextContent('1 colher de sopa');
    const cozinha = screen.getByRole('list', { name: 'Como cozinhas' });
    expect(cozinha).not.toHaveTextContent('sandes de fiambre');
    expect(cozinha).not.toHaveTextContent('ovos estrelados');
    expect(cozinha).not.toHaveTextContent('ketchup');
    expect(cozinha).toHaveTextContent('azeite e vinagre');
    expect(cozinha).toHaveTextContent('com manteiga de amendoim');
    expect(screen.getByRole('list', { name: 'Quanto costumas pôr' })).toHaveTextContent('camada fina (~5 g)');
    expect(screen.getByTestId('pantry-additions-note')).toHaveTextContent('Manteiga, azeite, óleo e molhos pergunto sempre');
  });

  it('os hábitos de quantidade aparecem à parte, só com o nome do alimento (fase C dos #58/#66)', () => {
    useAppStore.setState({ foodRules: [...RULES, { id: 'r4', topic: 'manteiga · quantidade', value: 'camada fina, um lado (~5 g)', status: 'confirmado', source: 'resposta', confirmations: 2 }] });
    render(<PantrySection />);
    fireEvent.click(screen.getByRole('tab', { name: /Como cozinhas · 3/ }));
    const cozinha = screen.getByRole('list', { name: 'Como cozinhas' });
    expect(cozinha).not.toHaveTextContent('manteiga');
    const quanto = screen.getByRole('list', { name: 'Quanto costumas pôr' });
    expect(quanto).toHaveTextContent('manteiga');
    expect(quanto).not.toHaveTextContent('quantidade');
    expect(quanto).toHaveTextContent('camada fina, um lado (~5 g)');
    expect(screen.getByRole('button', { name: 'Corrigir manteiga (quantidade)' })).toBeInTheDocument();
    // Lote 7: os dois grupos são subtítulos (13/600, tinta 2), abaixo do título da secção.
    for (const t of ['Como cozinhas', 'Quanto costumas pôr']) {
      const h = screen.getByRole('heading', { level: 4, name: t });
      expect(h).toHaveClass('v2-sec-sub');
      expect(h).not.toHaveClass('v2-sec-h');
    }
    const comp = readFileSync(resolve(__dirname, '../../styles/v2-components.css'), 'utf8');
    expect(comp).toMatch(/\.v2-sec-sub \{ margin: 0; font: 600 13px\/1\.3 var\(--v2-font\); color: var\(--v2-ink2\); \}/);
  });

  it('dizer-lhe quanto ponho: grava com o tema "<alimento> · quantidade" (fase C dos #58/#66)', async () => {
    render(<PantrySection />);
    fireEvent.click(screen.getByRole('tab', { name: /Como cozinhas/ }));
    fireEvent.click(screen.getByRole('button', { name: /Dizer-lhe como cozinho/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Quanto ponho' }));
    fireEvent.change(screen.getByLabelText(/De quê/), { target: { value: 'Fiambre' } });
    fireEvent.change(screen.getByLabelText(/Quanto \(ex\./), { target: { value: '3 fatias finas (~35 g)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.calls.find((c) => c.table === 'athlete_food_rules' && c.op === 'upsert')).toBeTruthy());
    expect(mocks.calls.find((c) => c.table === 'athlete_food_rules').row).toMatchObject({
      topic: 'Fiambre · quantidade', topic_key: 'fiambre quantidade', value: '3 fatias finas (~35 g)', status: 'confirmado', source: 'manual',
    });
  });

  it('"Quanto ponho" com "quantidade" escrito no nome não duplica o sufixo; o título diz o que é', async () => {
    render(<PantrySection />);
    fireEvent.click(screen.getByRole('tab', { name: /Como cozinhas/ }));
    fireEvent.click(screen.getByRole('button', { name: /Dizer-lhe como cozinho/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Quanto ponho' }));
    expect(screen.getByText('Quanto costumas pôr')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/De quê/), { target: { value: 'manteiga quantidade' } });
    fireEvent.change(screen.getByLabelText(/Quanto \(ex\./), { target: { value: 'pouca' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.calls.find((c) => c.table === 'athlete_food_rules' && c.op === 'upsert')).toBeTruthy());
    expect(mocks.calls.find((c) => c.table === 'athlete_food_rules').row.topic).toBe('manteiga · quantidade');
  });

  // Revisão de 055df76e: a refeição guardada elimina-se, e o botão e o aviso dizem-no («Apagar» era o verbo de antes).
  it('Refeições: «Eliminar refeição» numa guardada, com «Refeição eliminada»', async () => {
    useAppStore.setState({ mealTemplates: [{ id: 't1', name: 'Pequeno-almoço de treino', items: [{ name: 'Aveia em flocos', grams: 40 }], default_meal_type: 'pequeno-almoco', times_used: 3 }] });
    render(<ToastProvider><PantrySection /></ToastProvider>);
    fireEvent.click(screen.getByRole('tab', { name: /Refeições · 1/ }));
    fireEvent.click(screen.getByText('Pequeno-almoço de treino'));
    expect(screen.queryByRole('button', { name: /Apagar/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar refeição' }));
    expect(await screen.findByText('Refeição eliminada')).toBeInTheDocument();
  });

  it('Refeições: lista as predefinidas e cria uma com alimentos da despensa (bug #63)', async () => {
    useAppStore.setState({ mealTemplates: [{ id: 't1', name: 'Pequeno-almoço de treino', items: [{ name: 'Aveia em flocos', grams: 40 }, { name: 'Iogurte grego 0%', grams: 170 }], default_meal_type: 'pequeno-almoco', times_used: 3 }] });
    render(<PantrySection />);
    fireEvent.click(screen.getByRole('tab', { name: /Refeições · 1/ }));
    const lista = screen.getByRole('list', { name: 'Refeições predefinidas' });
    // 40 × 3,72 + 170 × 0,59 = 148,8 + 100,3 → 249 kcal
    expect(lista).toHaveTextContent('Pequeno-almoço de treino');
    expect(lista).toHaveTextContent('2 alimentos · 249 kcal · Pequeno-almoço');

    fireEvent.click(screen.getByTestId('pantry-add-template'));
    fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: 'Lanche rápido' } });
    fireEvent.change(screen.getByLabelText('Juntar alimento da despensa'), { target: { value: 'iog' } });
    fireEvent.click(screen.getByRole('option', { name: /Iogurte grego 0%/ }));
    expect(screen.getByLabelText('Gramas de Iogurte grego 0%')).toHaveValue('170');
    fireEvent.change(screen.getByLabelText('Gramas de Iogurte grego 0%'), { target: { value: '200' } });
    expect(screen.getByTestId('meal-template-totals')).toHaveTextContent('118 kcal');
    fireEvent.click(screen.getByRole('button', { name: 'Lanche' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.calls.find((c) => c.table === 'athlete_meal_templates' && c.op === 'insert')).toBeTruthy());
    expect(mocks.calls.find((c) => c.table === 'athlete_meal_templates').row).toMatchObject({
      name: 'Lanche rápido', default_meal_type: 'lanche', items: [{ food_id: 'i', name: 'Iogurte grego 0%', grams: 200 }],
    });
  });

  it('adicionar por descrição: a Carol confirma, o atleta ajusta e grava', async () => {
    mocks.invoke.mockResolvedValue({ data: { food: { name: 'Pão de mistura (Lidl)', portion_grams: 40, portion_label: '1 fatia', from_label: false, calories_per_100g: 245, protein_per_100g: 9, carbs_per_100g: 45, fat_per_100g: 3 } }, error: null });
    render(<PantrySection />);
    fireEvent.click(screen.getByTestId('pantry-add-food'));
    fireEvent.change(screen.getByPlaceholderText(/pão de mistura do Lidl/), { target: { value: 'Pão de mistura do Lidl, uma fatia de 40 g' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar com a Carol' }));

    await screen.findByText(/Confirmado pela Carol · ajusta se precisares/);
    expect(mocks.invoke.mock.calls[0][1].body).toMatchObject({ mode: 'pantry_food', description: 'Pão de mistura do Lidl, uma fatia de 40 g' });
    // 2026-10-05: a Carol não deu micronutrientes — diz quais faltam, sem inventar zeros.
    expect(screen.getByTestId('pantry-micros')).toHaveTextContent('Micronutrientes por confirmar: fibra, açúcar, sódio, ferro, cálcio, vitamina C e potássio. A Carol completa-os quando registares este alimento numa refeição.');
    fireEvent.change(screen.getByLabelText('proteína g por 100 g'), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(mocks.calls.find((c) => c.op === 'upsert')).toBeTruthy());
    expect(mocks.calls.find((c) => c.op === 'upsert').row).toMatchObject({ name: 'Pão de mistura (Lidl)', protein_per_100g: 11, edited_by_athlete: true, in_pantry: true, fiber_per_100g: null });
  });

  it('a ajustar: diz que micronutrientes faltam — um só, no singular; todos, "os 7 conhecidos"', () => {
    const micros = { fiber_per_100g: 10, sugar_per_100g: 1, sodium_per_100g: 6, iron_mg_per_100g: 4, calcium_mg_per_100g: 50, vitamin_c_mg_per_100g: null, potassium_mg_per_100g: 400 };
    useAppStore.setState({ pantryFoods: [{ ...FOODS[0], ...micros }] });
    const { unmount } = render(<PantrySection />);
    fireEvent.click(screen.getByRole('button', { name: /Aveia em flocos/ }));
    expect(screen.getByTestId('pantry-micros')).toHaveTextContent('Micronutriente por confirmar: vitamina C. A Carol completa-o quando');
    unmount();
    // Um 0 numa linha marcada é dado.
    const NOW = '2026-10-05T10:00:00.000Z';
    useAppStore.setState({ pantryFoods: [{ ...FOODS[0], ...micros, vitamin_c_mg_per_100g: 0, micros_checked_at: NOW, updated_at: NOW }] });
    render(<PantrySection />);
    fireEvent.click(screen.getByRole('button', { name: /Aveia em flocos/ }));
    expect(screen.getByTestId('pantry-micros')).toHaveTextContent('Micronutrientes: os 7 conhecidos.');
  });

  it('tocar num alimento abre-o para ajustar, e dá para o tirar da despensa: sai logo, apaga-se quando o aviso acaba', async () => {
    vi.useFakeTimers();
    try {
      render(<ToastProvider><PantrySection /></ToastProvider>);
      fireEvent.click(screen.getByRole('button', { name: /Aveia em flocos/ }));
      expect(screen.getByDisplayValue('Aveia em flocos')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Tirar da despensa' }));
      expect(screen.queryByRole('button', { name: /Aveia em flocos/ })).toBeNull();
      expect(mocks.calls.some((c) => c.op === 'delete')).toBe(false);
      act(() => { vi.advanceTimersByTime(500); });
      // O foco vai à linha seguinte, e não ao body.
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /Iogurte grego/ }));
      await act(async () => { vi.advanceTimersByTime(12000); });
      expect(mocks.calls.some((c) => c.op === 'delete' && c.table === 'athlete_foods')).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('o ✕ da ficha com alterações avisa, como o Perfil (17.ª crítica, P2)', async () => {
    render(<PantrySection />);
    fireEvent.click(screen.getByRole('button', { name: /Aveia em flocos/ }));
    fireEvent.change(screen.getByLabelText('kcal por 100 g'), { target: { value: '380' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(await screen.findByText('Tens alterações por guardar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sair sem guardar' }));
    await waitFor(() => expect(screen.queryByLabelText('kcal por 100 g')).toBeNull());
  });

  it('valores fora do possível dizem-se no campo e não se gravam (17.ª crítica, P2)', () => {
    render(<PantrySection />);
    fireEvent.click(screen.getByRole('button', { name: /Aveia em flocos/ }));
    fireEvent.change(screen.getByLabelText('kcal por 100 g'), { target: { value: '5000' } });
    fireEvent.change(screen.getByLabelText('gordura g por 100 g'), { target: { value: '-3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar alterações' }));
    expect(screen.getByText('Escreve um valor entre 0 e 900 kcal por 100 g.')).toBeInTheDocument();
    expect(screen.getByText('Escreve um valor entre 0 e 100 g por 100 g.')).toBeInTheDocument();
    expect(screen.getByLabelText('kcal por 100 g')).toHaveAttribute('aria-invalid', 'true');
    expect(mocks.calls.some((c) => c.op === 'upsert' || c.op === 'update')).toBe(false);
  });

  describe('revisão da 17.ª: tirar da despensa à espera do «Anular»', () => {
    const tira = () => {
      render(<ToastProvider><PantrySection /></ToastProvider>);
      fireEvent.click(screen.getByRole('button', { name: /Aveia em flocos/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Tirar da despensa' }));
    };
    afterEach(() => { mocks.deleteError = null; vi.useRealTimers(); });

    it('um loadPantry a meio não o traz de volta; «Anular» repõe-no com a versão nova dos outros', () => {
      vi.useFakeTimers();
      tira();
      act(() => { useAppStore.setState({ pantryFoods: [{ ...FOODS[0] }, { ...FOODS[1], name: 'Iogurte grego novo' }] }); });
      expect(useAppStore.getState().pantryFoods.map((f) => f.id)).toEqual(['i']);
      fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
      expect(useAppStore.getState().pantryFoods.map((f) => [f.id, f.name])).toEqual([['a', 'Aveia em flocos'], ['i', 'Iogurte grego novo']]);
    });

    it('apaga só na conta de quem tirou (user_id no DELETE)', async () => {
      vi.useFakeTimers();
      tira();
      await act(async () => { vi.advanceTimersByTime(12000); });
      const del = mocks.calls.find((c) => c.op === 'delete');
      expect(del.eq).toEqual(expect.arrayContaining([['id', 'a'], ['user_id', 'u1']]));
    });

    it('mudada a conta antes de o aviso acabar, nada se apaga e nada volta à lista da outra conta', async () => {
      vi.useFakeTimers();
      tira();
      act(() => { useAppStore.setState({ profile: { id: 'u2' }, pantryFoods: [{ id: 'b2', name: 'Da outra conta' }], pantryUserId: 'u2' }); });
      await act(async () => { vi.advanceTimersByTime(12000); });
      expect(mocks.calls.some((c) => c.op === 'delete')).toBe(false);
      expect(useAppStore.getState().pantryFoods.map((f) => f.id)).toEqual(['b2']);
    });
  });

  it('«Tirar da despensa» com variantes diz quantas, e «Anular» repõe tudo sem apagar (17.ª crítica, P1)', () => {
    vi.useFakeTimers();
    try {
      useAppStore.setState({ pantryFoods: [...FOODS, { id: 'v1', parent_id: 'a', name: 'Aveia em flocos', variant_label: 'fina', name_key: 'aveia fina' }] });
      render(<ToastProvider><PantrySection /></ToastProvider>);
      fireEvent.click(screen.getByRole('button', { name: /^Aveia em flocos/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Tirar da despensa' }));
      expect(screen.getByText('Tirado da despensa, com a variante.')).toBeInTheDocument();
      expect(useAppStore.getState().pantryFoods.map((f) => f.id)).toEqual(['i']);
      fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
      expect(useAppStore.getState().pantryFoods.map((f) => f.id)).toEqual(['a', 'i', 'v1']);
      act(() => { vi.advanceTimersByTime(12000); });
      expect(mocks.calls.some((c) => c.op === 'delete')).toBe(false);
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Aveia em flocos/ }));
    } finally { vi.useRealTimers(); }
  });
});

describe('loadPantry', () => {
  beforeEach(() => {
    mocks.load = null;
    useAppStore.setState({ session: null, profile: { id: 'u1' }, pantryFoods: FOODS, foodRules: RULES, pantryLoaded: true, pantryUserId: 'u1', loadPantry: realLoadPantry });
  });

  it('uma resposta que chega depois de trocar de conta é ignorada', async () => {
    const pending = [];
    mocks.load = () => new Promise((r) => { pending.push(() => r({ data: [{ id: 'z', name: 'De outra conta' }], error: null })); });
    const p = useAppStore.getState().loadPantry();
    useAppStore.setState({ profile: { id: 'u2' } });
    pending.forEach((release) => release());
    await p;
    expect(useAppStore.getState().pantryFoods).toBe(FOODS);
    expect(useAppStore.getState().pantryUserId).toBe('u1');
  });

  it('uma falha deixa-a por ler, para o registo voltar a tentar; de outra conta, limpa', async () => {
    mocks.load = () => Promise.reject(new Error('sem rede'));
    await useAppStore.getState().loadPantry();
    expect(useAppStore.getState()).toMatchObject({ pantryLoaded: false, pantryFoods: FOODS, pantryUserId: 'u1' });
    useAppStore.setState({ profile: { id: 'u2' }, pantryLoaded: true });
    await useAppStore.getState().loadPantry();
    expect(useAppStore.getState()).toMatchObject({ pantryLoaded: false, pantryFoods: [], foodRules: [], pantryUserId: 'u2' });
  });
});
