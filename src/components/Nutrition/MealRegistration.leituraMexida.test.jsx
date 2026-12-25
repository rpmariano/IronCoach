/* Revisão de 985ef58c, 16 (vinha de 4091c36f, items_new; o comportamento de master): um alimento que já estava na lista
   quando a leitura começou, corrigido (nome ou gramas) ou tirado enquanto ela corria. A leitura trazia-o como estava no
   início: o pedido levava o Arroz 100 nos lidos e o Arroz 150 nos novos, ou o Arroz tirado voltava. Agora a leitura que
   chega não vale: não entra nada dela e a lista fica como a pessoa a deixou. Numa 1.ª leitura, o guardar volta a pedir
   «Ler e preencher»; ao reler, fica a leitura de antes com as mudanças dela. Juntar um alimento, ou tirar e anular,
   não a invalida. Os testes vão pelo pedido enviado. */
import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';

vi.setConfig({ testTimeout: 20000 });
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), preview: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
    }),
  },
  invokeEdgeFunctionWithTimeout: (...a) => (a[1]?.body?.mode === 'preview' ? mocks.preview(...a) : mocks.invoke(...a)),
}));
vi.mock('../../lib/image', () => ({ compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }) }));
import MealRegistration from './MealRegistration';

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
  mocks.invoke.mockImplementation(() => new Promise(() => {}));
  calar = vi.spyOn(console, 'warn').mockImplementation(() => {});
  useAppStore.setState({ profile: { id: 'user-1' }, meals: [], loadInitialData: vi.fn().mockResolvedValue() });
});
afterEach(() => { cleanup(); calar.mockRestore(); });

// O servidor devolve os escritos que recebeu (como estavam no início da leitura), mais o que viu nas fotos.
const lidos = (...xs) => ({ data: { items: xs.map(([n, g]) => ITEM(n, g)), questions: [], facts: [], readable: true }, error: null });
let soltar;
const lerPendente = async () => {
  mocks.preview.mockImplementationOnce(() => new Promise((r) => { soltar = r; }));
  const n = mocks.preview.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ }));
  await waitFor(() => expect(mocks.preview.mock.calls.length).toBe(n + 1));
};
const chega = async (res) => { await act(async () => { soltar(res); await new Promise((r) => setTimeout(r, 50)); }); };
const anularDe = async (msg) => {
  const b = screen.queryAllByTestId('toast').find((t) => t.textContent.includes(msg))?.querySelector('.toast-action');
  fireEvent.click(b); await T(20);
};
// Os alimentos do pedido (os lidos e os juntados depois), com as gramas.
const doPedido = () => {
  const b = envios()[0];
  return [...(b.items || []), ...(b.items_new || [])].map((i) => `${i.name} ${i.quantity_grams ?? i.grams}`).sort();
};
// Uma 1.ª leitura que não valeu: o guardar pede «Ler e preencher» e não manda nada.
const pedeParaLer = async () => {
  expect(screen.getByRole('button', { name: 'Ler e preencher' })).toBeInTheDocument();
  await guardar();
  expect(mocks.invoke).not.toHaveBeenCalled();
};

describe('1.ª leitura, com um alimento escrito', () => {
  it('corrigir o Arroz para 150 enquanto lê: a leitura não entra, e o pedido leva só o Arroz 150', async () => {
    monta(); await foto(); juntar('Arroz', 100); await T(10);
    await lerPendente();
    fireEvent.change(screen.getByLabelText('Gramas de Arroz'), { target: { value: '150' } }); await T(10);
    await chega(lidos(['Arroz', 100], ['Tosta mista', 120]));
    expect(screen.queryByRole('button', { name: 'Tirar Tosta mista' })).toBeNull();
    expect(screen.getByLabelText('Gramas de Arroz')).toHaveValue('150');
    await pedeParaLer();
    mocks.preview.mockResolvedValueOnce(lidos(['Arroz', 150], ['Tosta mista', 120]));
    await ler(); await guardar();
    expect(doPedido()).toEqual(['Arroz 150', 'Tosta mista 120']);
  });

  it('tirar o Arroz enquanto lê: não volta com a leitura, nem no pedido', async () => {
    monta(); await foto(); juntar('Arroz', 100); await T(10);
    await lerPendente();
    fireEvent.click(screen.getByRole('button', { name: 'Remover Arroz' })); await T(10);
    await chega(lidos(['Arroz', 100], ['Tosta mista', 120]));
    expect(screen.queryByRole('button', { name: 'Remover Arroz' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tirar Arroz' })).toBeNull();
    await pedeParaLer();
    mocks.preview.mockResolvedValueOnce(lidos(['Tosta mista', 120]));
    await ler(); await guardar();
    expect(doPedido()).toEqual(['Tosta mista 120']);
  });

  it('o contrário: tirar o Arroz e anular antes de a leitura chegar: a leitura vale', async () => {
    monta(); await foto(); juntar('Arroz', 100); await T(10);
    await lerPendente();
    fireEvent.click(screen.getByRole('button', { name: 'Remover Arroz' })); await T(10);
    await anularDe('Arroz saiu da lista.');
    await chega(lidos(['Arroz', 100], ['Tosta mista', 120]));
    expect(screen.getByRole('button', { name: 'Tirar Tosta mista' })).toBeInTheDocument();
    await guardar();
    expect(doPedido()).toEqual(['Arroz 100', 'Tosta mista 120']);
  });

  it('o contrário: juntar o Pão enquanto lê: a leitura vale, e o Pão vai nos novos', async () => {
    monta(); await foto(); juntar('Arroz', 100); await T(10);
    await lerPendente();
    juntar('Pão', 50); await T(10);
    await chega(lidos(['Arroz', 100], ['Tosta mista', 120]));
    expect(screen.getByRole('button', { name: 'Tirar Tosta mista' })).toBeInTheDocument();
    await guardar();
    expect(doPedido()).toEqual(['Arroz 100', 'Pão 50', 'Tosta mista 120']);
  });
});

// A 1.ª leitura traz a Tosta e o Sumo; a releitura traz a Tosta e o Café (para se ver de qual vem o pedido).
describe('ao reler, com um alimento lido', () => {
  const primeira = async () => {
    mocks.preview.mockResolvedValueOnce(lidos(['Tosta mista', 120], ['Sumo de laranja', 200]));
    monta(); await foto(); await ler();
  };
  const RELIDA = lidos(['Tosta mista', 120], ['Café', 50]);

  it('corrigir a Tosta para 300 enquanto relê: fica a 1.ª leitura com a correção, sem nada da releitura', async () => {
    await primeira();
    await lerPendente();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '300' } }); await T(10);
    await chega(RELIDA);
    await guardar();
    expect(doPedido()).toEqual(['Sumo de laranja 200', 'Tosta mista 300']);
  });

  it('tirar o Sumo enquanto relê: não volta, e nada da releitura entra', async () => {
    await primeira();
    await lerPendente();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Sumo de laranja' })); await T(10);
    await chega(RELIDA);
    await guardar();
    expect(doPedido()).toEqual(['Tosta mista 120']);
  });

  it('o contrário: tirar o Sumo e anular antes de a releitura chegar: a releitura vale', async () => {
    await primeira();
    await lerPendente();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Sumo de laranja' })); await T(10);
    await anularDe('Sumo de laranja saiu da lista.');
    await chega(RELIDA);
    await guardar();
    expect(doPedido()).toEqual(['Café 50', 'Tosta mista 120']);
  });

  it('o contrário: juntar o Pão enquanto relê: a releitura vale, com o Pão nos novos', async () => {
    await primeira();
    await lerPendente();
    juntar('Pão', 50); await T(10);
    await chega(RELIDA);
    await guardar();
    expect(doPedido()).toEqual(['Café 50', 'Pão 50', 'Tosta mista 120']);
  });
});

describe('ao reler, com um alimento escrito depois da 1.ª leitura', () => {
  it('corrigir o Pão para 80 enquanto relê: fica a 1.ª leitura, e o Pão vai uma vez, com 80', async () => {
    mocks.preview.mockResolvedValueOnce(lidos(['Tosta mista', 120], ['Sumo de laranja', 200]));
    monta(); await foto(); await ler();
    juntar('Pão', 50); await T(10);
    await lerPendente();
    fireEvent.change(screen.getByLabelText('Gramas de Pão'), { target: { value: '80' } }); await T(10);
    await chega(lidos(['Pão', 50], ['Tosta mista', 120], ['Café', 50]));
    await guardar();
    expect(doPedido()).toEqual(['Pão 80', 'Sumo de laranja 200', 'Tosta mista 120']);
  });
});
