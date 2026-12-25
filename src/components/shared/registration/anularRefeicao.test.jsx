import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../../store';
import { ToastProvider } from '../ToastProvider';

/* Revisão final do lote, 12 (a regra de b6fe3542, que esqueceu a refeição): os «Anular» da refeição (fotos, alimentos
   tirados, «Li as fotos outra vez.») saem quando o guardar começa mesmo, quando começa uma leitura e quando os valores
   dela entram. Tirar o Feijão, «Guardar refeição» e «Anular» enquanto se analisava dizia «Anulado.», e o pedido só
   levava o Arroz. Um guardar travado pelo formulário não tira nada. Os testes vão pelo pedido enviado. */
vi.setConfig({ testTimeout: 20000 });
vi.mock('../../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), preview: vi.fn() }));
vi.mock('../../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
    }),
  },
  invokeEdgeFunctionWithTimeout: (...a) => (a[1]?.body?.mode === 'preview' ? mocks.preview(...a) : mocks.invoke(...a)),
}));
vi.mock('../../../lib/image', () => ({ compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }) }));
import MealRegistration from '../../Nutrition/MealRegistration';

const T = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));
const anular = () => screen.queryByRole('button', { name: 'Anular' });
const envios = () => mocks.invoke.mock.calls.map((c) => c[1]?.body);
const nomes = (b) => [...(b.items || []), ...(b.items_new || [])].map((i) => i.name);
const ITEM = (name, grams) => ({ name, quantity_grams: grams, calories_per_100g: 100, protein_per_100g: 10, carbs_per_100g: 20, fat_per_100g: 5, fiber_per_100g: 1, sugar_per_100g: 1, sodium_per_100g: 100, iron_mg_per_100g: null, calcium_mg_per_100g: null, vitamin_c_mg_per_100g: null, potassium_mg_per_100g: null, from_label: false });
const LIDO = { data: { items: [ITEM('Tosta mista', 120), ITEM('Sumo de laranja', 200)], questions: [], facts: [], readable: true }, error: null };
const EXISTING = { id: 'meal-3', date: '2026-01-10', meal_type: 'jantar', notes: '', meal_items: [{ id: 'item-1', name: 'Arroz', quantity_grams: 100 }, { id: 'item-2', name: 'Frango', quantity_grams: 150 }] };

const monta = (props = {}) => {
  render(<ToastProvider><MealRegistration onClose={vi.fn()} {...props} /></ToastProvider>);
  const manual = screen.queryByTestId('meal-reg-manual');
  if (manual) fireEvent.click(manual);
};
const juntar = (name, grams) => {
  fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: String(grams) } });
  fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));
};
const foto = async () => {
  fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'r.jpg', { type: 'image/jpeg' })] } });
  await screen.findByAltText('Foto da refeição 1');
};
const ler = async () => {
  const n = mocks.preview.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ }));
  await waitFor(() => expect(mocks.preview.mock.calls.length).toBe(n + 1));
  await T(50);
};
const guardar = async (nome = /Guardar refeição/) => { fireEvent.click(screen.getByRole('button', { name: nome })); await T(50); };

let calar;
beforeEach(() => {
  localStorage.clear(); mocks.invoke.mockReset(); mocks.preview.mockReset();
  // O guardar fica pendente: o ecrã de análise à vista, onde se tocava em «Anular».
  mocks.invoke.mockImplementation(() => new Promise(() => {}));
  calar = vi.spyOn(console, 'warn').mockImplementation(() => {});
  useAppStore.setState({ profile: { id: 'user-1' }, meals: [EXISTING], loadInitialData: vi.fn().mockResolvedValue() });
});
afterEach(() => { cleanup(); calar.mockRestore(); });

describe('refeição: os «Anular» saem quando o guardar começa', () => {
  it('nova, escrita: tirar o Feijão e «Guardar refeição»: já não há «Anular», e o pedido leva só o Arroz', async () => {
    monta();
    juntar('Arroz', 150); juntar('Feijão', 100); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover Feijão' })); await T(10);
    expect(screen.getByText('Feijão saiu da lista.')).toBeInTheDocument();
    await guardar();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(anular()).toBeNull();
    expect(nomes(envios()[0])).toEqual(['Arroz']);
  });

  it('com alimentos lidos: tirar o sumo e guardar: já não há «Anular», e o pedido vai sem ele', async () => {
    mocks.preview.mockResolvedValue(LIDO);
    monta(); await foto(); await ler();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Sumo de laranja' })); await T(10);
    expect(screen.getByText('Sumo de laranja saiu da lista.')).toBeInTheDocument();
    await guardar();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(anular()).toBeNull();
    expect(nomes(envios()[0])).toEqual(['Tosta mista']);
  });

  it('a editar: tirar o Frango e «Guardar alterações»: já não há «Anular», e o pedido leva só o Arroz', async () => {
    monta({ mealIdToEdit: 'meal-3' });
    fireEvent.click(screen.getByRole('button', { name: 'Remover Frango' })); await T(10);
    expect(screen.getByText('Frango saiu da lista.')).toBeInTheDocument();
    await guardar(/Guardar alterações/);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(anular()).toBeNull();
    expect(nomes(envios()[0])).toEqual(['Arroz']);
  });

  it('«Li as fotos outra vez.» e guardar: já não há «Anular»', async () => {
    mocks.preview.mockResolvedValue(LIDO);
    monta(); await foto(); await ler(); await ler();
    expect(screen.getByText('Li as fotos outra vez.')).toBeInTheDocument();
    await guardar();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(anular()).toBeNull();
  });

  // Na refeição, tirar uma foto lida pede outra leitura antes de guardar: a foto tirada é a única, ainda por ler.
  it('foto tirada e guardar: já não há o «Anular» da foto, e o pedido vai sem fotos', async () => {
    monta();
    juntar('Arroz', 150); await T(10);
    await foto();
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 1' })); await T(10);
    expect(screen.getByText('Foto removida.')).toBeInTheDocument();
    await guardar();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(anular()).toBeNull();
    expect(envios()[0].images || []).toEqual([]);
  });

  it('o contrário: um guardar travado pelo formulário (um alimento por juntar) não tira o «Anular», e repõe o Feijão', async () => {
    monta();
    juntar('Arroz', 150); juntar('Feijão', 100); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover Feijão' })); await T(10);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'Pão' } });
    await guardar();
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(anular()).not.toBeNull();
    fireEvent.click(anular()); await T(10);
    expect(screen.getByRole('button', { name: 'Remover Feijão' })).toBeInTheDocument();
  });
});

/* Ao ler, os das fotos ficam (decisão do coordenador: o «Anular» de uma foto sabe repor ou cancelar a leitura; os
   testes dessas regras vivem em Nutrition/MealRegistration.test.jsx). */
describe('refeição: os «Anular» dos alimentos saem quando os valores de uma leitura entram', () => {
  it('tirar um alimento escrito durante a leitura: quando ela entra, o «Anular» sai', async () => {
    let soltar; mocks.preview.mockReturnValue(new Promise((r) => { soltar = r; }));
    monta(); await foto();
    juntar('Arroz', 150); juntar('Feijão', 100); await T(10);
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ })); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover Feijão' })); await T(10);
    expect(screen.getByText('Feijão saiu da lista.')).toBeInTheDocument();
    await act(async () => { soltar(LIDO); await new Promise((r) => setTimeout(r, 50)); });
    expect(anular()).toBeNull();
  });

  it('o contrário: a foto tirada e a leitura que começa e entra: o «Anular» da foto fica', async () => {
    mocks.preview.mockResolvedValue(LIDO);
    monta(); await foto();
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['y'], 's.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Foto da refeição 2');
    await ler();
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 2' })); await T(10);
    await ler();
    expect(screen.getByText('Foto removida.')).toBeInTheDocument();
    expect(anular()).not.toBeNull();
  });
});
