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
  /* Com a revisão de 985ef58c, 16, tirar um alimento que já estava na lista quando a leitura começou faz a leitura não
     valer (não entra nada dela). Este caso usa o Feijão juntado durante a leitura, que não a invalida. */
  it('tirar um alimento escrito durante a leitura (juntado durante ela): quando ela entra, o «Anular» sai', async () => {
    let soltar; mocks.preview.mockReturnValue(new Promise((r) => { soltar = r; }));
    monta(); await foto();
    juntar('Arroz', 150); await T(10);
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ })); await T(10);
    juntar('Feijão', 100); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover Feijão' })); await T(10);
    expect(screen.getByText('Feijão saiu da lista.')).toBeInTheDocument();
    await act(async () => { soltar(LIDO); await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.getByRole('button', { name: 'Tirar Tosta mista' })).toBeInTheDocument();
    expect(anular()).toBeNull();
  });

  // 16: tirar um alimento que já lá estava faz a leitura não valer; a lista fica como estava, e o «Anular» ainda a repõe.
  it('tirar um alimento que já estava na lista durante a leitura: ela não entra, e o «Anular» fica e repõe-no', async () => {
    let soltar; mocks.preview.mockReturnValue(new Promise((r) => { soltar = r; }));
    monta(); await foto();
    juntar('Arroz', 150); juntar('Feijão', 100); await T(10);
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ })); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover Feijão' })); await T(10);
    await act(async () => { soltar(LIDO); await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.queryByRole('button', { name: 'Tirar Tosta mista' })).toBeNull();
    fireEvent.click(anular()); await T(10);
    expect(screen.getByRole('button', { name: 'Remover Feijão' })).toBeInTheDocument();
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

/* Revisão de 4f6a946d, 15: um «Anular» só vive enquanto o que ele repõe ainda assenta no que está no ecrã. Mexer nas
   fotos tira os dos alimentos; tirar ou corrigir um alimento tira os das fotos e o «Li as fotos outra vez.». Dois
   «Anular» de tipos diferentes à vista mandavam um pedido errado. Os testes tocam no «Anular» que ainda houver, guardam
   (relendo se o guardar o pedir) e conferem o pedido enviado. */
describe('refeição: dois «Anular» de tipos diferentes não mandam um pedido errado', () => {
  const avisoDe = (msg) => screen.queryAllByTestId('toast').find((t) => t.textContent.includes(msg)) || null;
  const anularSeHouver = async (msg) => {
    const t = avisoDe(msg);
    const b = t?.querySelector('.toast-action');
    if (b) { fireEvent.click(b); await T(20); }
    return !!b;
  };
  const fotos = async (n) => {
    for (let i = 1; i <= n; i++) {
      fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File([String(i)], `f${i}.jpg`, { type: 'image/jpeg' })] } });
      await screen.findByAltText(`Foto da refeição ${i}`);
    }
  };
  const guardarRelendo = async () => {
    if (screen.queryByRole('button', { name: 'Ler e preencher' })) await ler();
    await guardar();
  };
  const semDobrar = (lista) => expect(lista.length).toBe(new Set(lista.map((n) => n.toLowerCase())).size);
  const lidos = (...xs) => ({ data: { items: xs.map(([n, g]) => ITEM(n, g)), questions: [], facts: [], readable: true }, error: null });

  it('ler, reler, tirar o Sumo, «Anular» na releitura e depois no Sumo: o Sumo vai uma vez só', async () => {
    mocks.preview.mockResolvedValue(LIDO);
    monta(); await foto(); await ler(); await ler();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Sumo de laranja' })); await T(10);
    // Tirar um alimento tira o «Li as fotos outra vez.».
    expect(avisoDe('Li as fotos outra vez.')).toBeNull();
    await anularSeHouver('Li as fotos outra vez.');
    await anularSeHouver('Sumo de laranja saiu da lista.');
    await guardarRelendo();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    const n = nomes(envios()[0]);
    semDobrar(n);
    expect(n.sort()).toEqual(['Sumo de laranja', 'Tosta mista']);
  });

  it('duas fotos e Arroz 100 escrito, ler, tirar a foto 2, corrigir para 150, «Anular» na foto: o Arroz vai uma vez, com 150', async () => {
    mocks.preview.mockResolvedValueOnce(lidos(['Arroz', 100], ['Tosta mista', 120])).mockResolvedValue(lidos(['Arroz', 150], ['Tosta mista', 120]));
    monta(); juntar('Arroz', 100); await T(10); await fotos(2); await ler();
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 2' })); await T(10);
    fireEvent.change(screen.getByLabelText('Gramas de Arroz'), { target: { value: '150' } }); await T(10);
    // Corrigir um alimento tira o «Anular» da foto.
    expect(avisoDe('Foto removida.')).toBeNull();
    await anularSeHouver('Foto removida.');
    await guardarRelendo();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    const corpo = envios()[0];
    const arroz = [...(corpo.items || []), ...(corpo.items_new || [])].filter((i) => i.name === 'Arroz');
    expect(arroz.length).toBe(1);
    expect(arroz[0].quantity_grams ?? arroz[0].grams).toBe(150);
  });

  it('ler, tirar o Sumo, trocar a foto por outra, «Anular» no Sumo: não se guarda com a leitura da foto antiga', async () => {
    mocks.preview.mockResolvedValue(LIDO);
    monta(); await foto(); await ler();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Sumo de laranja' })); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 1' })); await T(10);
    await foto();
    // Mexer nas fotos tira o «Anular» do alimento.
    expect(avisoDe('Sumo de laranja saiu da lista.')).toBeNull();
    const leiturasAntes = mocks.preview.mock.calls.length;
    await anularSeHouver('Sumo de laranja saiu da lista.');
    await guardar();
    // A foto nova está por ler: o guardar pede a leitura e não manda nada.
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.preview.mock.calls.length).toBe(leiturasAntes);
  });

  it('tirar o Sumo, tirar uma foto e anular os dois: o pedido leva o que está no ecrã, sem nada a dobrar', async () => {
    mocks.preview.mockResolvedValue(LIDO);
    monta(); await fotos(2); await ler();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Sumo de laranja' })); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 2' })); await T(10);
    expect(avisoDe('Sumo de laranja saiu da lista.')).toBeNull();
    await anularSeHouver('Sumo de laranja saiu da lista.');
    await anularSeHouver('Foto removida.');
    expect(screen.getByAltText('Foto da refeição 2')).toBeInTheDocument();
    await guardarRelendo();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    const n = nomes(envios()[0]);
    semDobrar(n);
    expect(n).toEqual(['Tosta mista']);
  });

  it('tirar uma foto, tirar o Arroz escrito e anular só a foto: o Arroz não volta no pedido', async () => {
    mocks.preview.mockResolvedValueOnce(lidos(['Arroz', 100], ['Tosta mista', 120])).mockResolvedValue(lidos(['Tosta mista', 120]));
    monta(); juntar('Arroz', 100); await T(10); await fotos(2); await ler();
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 2' })); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover Arroz' })); await T(10);
    expect(avisoDe('Foto removida.')).toBeNull();
    await anularSeHouver('Foto removida.');
    await guardarRelendo();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(nomes(envios()[0])).not.toContain('Arroz');
  });

  it('o contrário: dois alimentos tirados seguidos, os dois «Anular» funcionam', async () => {
    monta();
    juntar('Arroz', 150); juntar('Feijão', 100); juntar('Pão', 50); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover Feijão' })); await T(10);
    fireEvent.click(screen.getByRole('button', { name: 'Remover Pão' })); await T(10);
    expect(await anularSeHouver('Feijão saiu da lista.')).toBe(true);
    expect(await anularSeHouver('Pão saiu da lista.')).toBe(true);
    await guardar();
    expect(nomes(envios()[0]).sort()).toEqual(['Arroz', 'Feijão', 'Pão']);
  });

  it('o contrário: juntar um alimento novo não tira o «Anular» da foto nem o do alimento', async () => {
    mocks.preview.mockResolvedValue(LIDO);
    monta(); await foto(); await ler();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Sumo de laranja' })); await T(10);
    juntar('Pão', 50); await T(10);
    expect(avisoDe('Sumo de laranja saiu da lista.')).not.toBeNull();
    await fotos(0);
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['z'], 'z.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Foto da refeição 2');
    juntar('Queijo', 30); await T(10);
    expect(avisoDe('Foto juntada.')).not.toBeNull();
  });
});
