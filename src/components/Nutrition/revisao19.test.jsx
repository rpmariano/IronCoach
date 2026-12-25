import React from 'react';
import { render as rtlRender, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import MealRegistration from './MealRegistration';
import { dispensarConfirmacao } from '../../test/recordConfirmation';

// O momento do primeiro registo (3 s de leitura) testa-se em utils/firstRecord
// e em RecordConfirmation; aqui o registo de todos os dias sai como sempre.
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));

// analyze-meal é a única coisa que estes testes exercitam de facto —
// "Adicionar alimento" no manual é puramente local (sem chamadas ao
// servidor), só "Guardar refeição" toca no Gemini, seja por foto ou manual.
// Editar passa pelo Gemini quando os dados analíticos mudam (alimentos ou
// observações); mudar só a data/tipo é update direto de meals.
const mocks = vi.hoisted(() => ({
  invoke: vi.fn(), updateMeal: vi.fn(), updateItem: vi.fn(), deleteItem: vi.fn(),
  // #106: a leitura das fotos (mode "preview") à parte — por omissão falha, e o gravar abre-se no
  // caminho de antes (a Carol lê as fotos ao gravar), que é o que os testes mais antigos verificam.
  preview: vi.fn(),
}));
const PREVIEW_FAILS = { data: null, error: 'Não consegui ler as fotos.', serverText: 'Não consegui ler as fotos.', status: 502, isNetwork: false };
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'meals') {
        return { update: (payload) => ({ eq: (col, val) => mocks.updateMeal(payload, val) }) };
      }
      if (table === 'meal_items') {
        return {
          update: (payload) => ({ eq: (col, val) => mocks.updateItem(payload, val) }),
          delete: () => ({ eq: (col, val) => mocks.deleteItem(val) }),
        };
      }
      return {};
    },
  },
  invokeEdgeFunctionWithTimeout: (...args) => (args[1]?.body?.mode === 'preview' ? mocks.preview(...args) : mocks.invoke(...args)),
}));

// Evita FileReader/Image/canvas do jsdom — a compressão em si já está fora
// deste ficheiro, em src/lib/image.js.
vi.mock('../../lib/image', () => ({
  compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }),
}));

const PROFILE = { id: 'user-1' };

/* v2 (o print primeiro): uma refeição nova abre só com as fotos e «Preencher à mão». Estes testes
   são do formulário inteiro: abrem-no logo, como quem toca em «Preencher à mão». O passo das fotos
   em si testa-se em MealRegistration.v2.test.jsx. */
const render = (ui, options) => {
  const result = rtlRender(ui, options);
  const manual = screen.queryByTestId('meal-reg-manual');
  if (manual) fireEvent.click(manual);
  return result;
};

const addPhoto = async () => {
  const input = document.querySelector('input[type="file"]');
  const file = new File(['conteudo'], 'refeicao.jpg', { type: 'image/jpeg' });
  await fireEvent.change(input, { target: { files: [file] } });
  await screen.findByAltText('Foto da refeição 1');
};
/** «Ler e preencher» (#106) e espera pelo resultado. */
const readPhotos = async () => {
  const before = mocks.preview.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ }));
  await waitFor(() => expect(mocks.preview.mock.calls.length).toBe(before + 1));
  await waitFor(() => expect(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ })).not.toBeDisabled());
};
/** Junta uma foto e lê-a (por omissão a leitura falha: o gravar segue o caminho de antes). */
const selectPhoto = async () => {
  if (!mocks.preview.getMockImplementation()) mocks.preview.mockResolvedValue(PREVIEW_FAILS);
  await addPhoto();
  await readPhotos();
};

describe('MealRegistration — #106: ler as fotos antes de gravar', () => {
  const onClose = vi.fn();
  const ITEM = (name, grams, kcal) => ({ name, quantity_grams: grams, calories_per_100g: kcal, protein_per_100g: 10, carbs_per_100g: 20, fat_per_100g: 5, fiber_per_100g: 1, sugar_per_100g: 1, sodium_per_100g: 100, iron_mg_per_100g: null, calcium_mg_per_100g: null, vitamin_c_mg_per_100g: null, potassium_mg_per_100g: null, from_label: false });
  const Q = (id, question, options) => ({ id, kind: 'quantidade', topic: id, item_name: 'Tosta mista', question, options, assumed: options[0], impact_kcal: 40, impact_protein_g: 4, answer: null, answered_at: null });
  const PREVIEW_OK = {
    data: {
      items: [ITEM('Tosta mista', 120, 260), ITEM('Sumo de laranja', 200, 45)],
      questions: [
        Q('q1', 'Quanto fiambre levou a tosta?', ['1 fatia (~20 g)', '2 fatias (~40 g)']),
        Q('q2', 'O pão era de forma?', ['De forma', 'Caseiro']),
        Q('q3', 'Levou manteiga?', ['Sim', 'Não']),
        Q('q4', 'O sumo era natural?', ['Natural', 'De pacote']),
      ],
      facts: [{ topic: 'pão', value: 'de forma' }],
      readable: true,
    },
    error: null,
  };
  const addItem = (name, grams) => {
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: name } });
    if (grams != null) fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: String(grams) } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));
  };
  const analyzeBtn = () => screen.getByRole('button', { name: /Guardar refeição/ });


  const monta = async () => { const { ToastProvider } = await import('../shared/ToastProvider'); render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>); };
  it('G: juntar um alimento depois de escrever as observações não as apaga, e a leitura fica', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    await monta(); await addPhoto(); await readPhotos();
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'com um copo de leite' } });
    addItem('Banana', 100);
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
    expect(screen.getByTestId('meal-read-items')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/)).toHaveValue('com um copo de leite');
  });
  it('P: «Ler outra vez» que falha mantém a leitura e as correções', async () => {
    mocks.preview.mockResolvedValueOnce(PREVIEW_OK).mockResolvedValue(PREVIEW_FAILS);
    await monta(); await addPhoto(); await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '250' } });
    await readPhotos();
    expect(screen.getByLabelText('Gramas de Tosta mista')).toHaveValue('250');
  });
  // 20.ª crítica, P1 1: tirar ou juntar uma foto a meio da leitura deixava o «Guardar» morto.
  for (const gesto of ['tirar a foto', 'juntar outra foto']) {
    it(`${gesto} a meio da leitura: o «Guardar» volta, e a leitura ultrapassada não conta`, async () => {
      let acabar;
      mocks.preview.mockReset();
      mocks.preview.mockImplementationOnce(() => new Promise((r) => { acabar = r; }));
      await monta(); await addPhoto();
      addItem('Banana', 100); // há sempre o que guardar, com ou sem foto
      fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
      await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1));
      if (gesto === 'tirar a foto') fireEvent.click(screen.getByRole('button', { name: 'Remover foto 1' }));
      else {
        const file = new File(['outra'], 'outra.jpg', { type: 'image/jpeg' });
        fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [file] } });
        await screen.findByAltText('Foto da refeição 2');
      }
      await act(async () => { acabar(PREVIEW_OK); await new Promise((r) => setTimeout(r, 50)); });
      expect(screen.queryByTestId('meal-read-items')).toBeNull();
      // Sem foto, guarda-se já; com uma foto nova, o «Guardar» espera pela leitura, e «Ler e preencher» está livre.
      if (gesto === 'tirar a foto') expect(analyzeBtn()).not.toBeDisabled();
      else expect(screen.getByRole('button', { name: 'Ler e preencher' })).not.toBeDisabled();
      if (gesto === 'juntar outra foto') {
        // O caminho contrário: ler outra vez funciona e conta.
        mocks.preview.mockResolvedValue(PREVIEW_OK);
        await readPhotos();
        expect(screen.getByTestId('meal-read-items')).toBeInTheDocument();
      }
    });
  }
  it('Q: «Guardar e sair» com alimento por juntar fecha o diálogo', async () => {
    await monta();
    addItem('Arroz', 150);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'ovo cozido' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(mocks.invoke).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull(), { timeout: 2000 });
    expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull();
  });
  it('20: observações escritas depois de ler dizem que, para contar nos valores, se juntam como alimento', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    await monta(); await addPhoto(); await readPhotos();
    const hint = () => document.getElementById('mr-notes-only-hint');
    expect(hint()).toHaveTextContent('');
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'e um copo de leite' } });
    expect(hint()).toHaveTextContent('Para contar nos valores, junta-o como alimento.');
  });
  it('«Anular» de um alimento lido tirado repõe só esse, e as gramas corrigidas nos outros ficam', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    await monta(); await addPhoto(); await readPhotos();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Sumo de laranja' }));
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '180' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    expect(await screen.findByLabelText('Gramas de Sumo de laranja')).toBeInTheDocument();
    expect(screen.getByLabelText('Gramas de Tosta mista')).toHaveValue('180');
  });
});
