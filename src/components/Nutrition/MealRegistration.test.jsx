import React from 'react';
import { render as rtlRender, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import MealRegistration from './MealRegistration';
import { dispensarConfirmacao } from '../../test/recordConfirmation';

// O momento do primeiro registo (3 s de leitura) testa-se em utils/firstRecord
// e em RecordConfirmation; aqui o registo de todos os dias sai como sempre.
/* Acertos do «Guardar e sair», 1: `primeiro.falha` faz o fecho rebentar depois de gravado, uma vez por unidade. */
const primeiro = vi.hoisted(() => ({ falha: 0 }));
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => { if (primeiro.falha > 0) { primeiro.falha -= 1; throw new Error('rebentou depois de gravar'); } return null; } }));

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

describe('MealRegistration — Guardar refeição por foto (analyze-meal)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, meals: [] });
  });

  it('envia o payload correto (imagens, data, tipo de refeição, observações)', async () => {
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-1' }, items: [] }, error: null });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/i }));
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'Big Mac' } });
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-meal');
    expect(body.images).toEqual(['AAA']);
    expect(body.mime_type).toBe('image/jpeg');
    expect(body.meal_type).toBe('almoco');
    expect(body.notes).toBe('Big Mac');
  });

  /* A hora da refeição (pedido 2026-09-13): é a hora a que se comeu, não a
     de introdução — sugerida pelo tipo, segue o tipo até ser tocada. Desde
     2026-09-28 vai no pedido à analyze-meal (para a Carol a ler); o update à
     parte fica como rede de segurança quando a resposta não a traz (servidor
     antigo) — é o caso deste mock. */
  it('a hora é sugerida pelo tipo, segue-o até ser tocada, e grava-se em meals.meal_time a seguir à análise', async () => {
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-1' }, items: [] }, error: null });
    mocks.updateMeal.mockReset().mockResolvedValue({ error: null });
    // Num dia passado: hoje, a sugestão nunca é uma hora que ainda não chegou (13.ª crítica, P3).
    render(<MealRegistration onClose={onClose} dateIso="2026-01-10" />);
    fireEvent.click(screen.getByRole('button', { name: /^Jantar$/i }));
    expect(screen.getByLabelText('Hora da refeição')).toHaveValue('20:00');
    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/i }));
    expect(screen.getByLabelText('Hora da refeição')).toHaveValue('13:00');
    fireEvent.change(screen.getByLabelText('Hora da refeição'), { target: { value: '13:10' } });
    // Tocada, deixa de seguir o tipo.
    fireEvent.click(screen.getByRole('button', { name: /^Jantar$/i }));
    expect(screen.getByLabelText('Hora da refeição')).toHaveValue('13:10');
    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/i }));
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));

    await waitFor(() => expect(mocks.updateMeal).toHaveBeenCalledWith({ meal_time: '13:10' }, 'meal-1'));
    expect(mocks.invoke.mock.calls[0][1].body.meal_time).toBe('13:10');
    await waitFor(() => expect(useAppStore.getState().meals.find(m => m.id === 'meal-1')?.meal_time).toBe('13:10'));
  });

  it('com a hora já gravada pela analyze-meal, não repete o update à parte', async () => {
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-2', meal_time: '20:00:00' }, items: [] }, error: null });
    mocks.updateMeal.mockReset().mockResolvedValue({ error: null });
    render(<MealRegistration onClose={onClose} dateIso="2026-01-10" />);
    fireEvent.click(screen.getByRole('button', { name: /^Jantar$/i }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));

    await waitFor(() => expect(useAppStore.getState().meals.find(m => m.id === 'meal-2')).toBeTruthy());
    expect(mocks.invoke.mock.calls[0][1].body.meal_time).toBe('20:00');
    expect(mocks.updateMeal).not.toHaveBeenCalled();
  });

  it('acrescenta a refeição devolvida (meal + items combinados) ao store e fecha o formulário', async () => {
    const newMeal = { id: 'meal-1', coach_notes: 'Boa proporção de proteína.' };
    const items = [{ id: 'item-1', name: 'Frango' }];
    mocks.invoke.mockResolvedValue({ data: { meal: newMeal, items }, error: null });
    render(<MealRegistration onClose={onClose} />);
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    // A hora (meal_time) junta-se por update à parte — parte da hora atual.
    expect(useAppStore.getState().meals).toEqual([{ ...newMeal, meal_items: items, meal_time: expect.stringMatching(/^\d{2}:\d{2}$/) }]);
  });

  it('mostra o erro da Edge Function e não fecha o formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na análise.' });
    render(<MealRegistration onClose={onClose} />);
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));

    await screen.findByText('Falha na análise.');
    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().meals).toEqual([]);
  });
});

/* Bug #47 (2026-10-03): já não há Foto OU Manual — fotos, alimentos escritos
   e observações no mesmo ecrã, e um só "Guardar refeição". */
describe('MealRegistration — um só ecrã: fotos e alimentos juntos', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, meals: [] });
  });

  const addItem = (name, grams) => {
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: name } });
    if (grams != null) fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: String(grams) } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));
  };

  it('fotos, alimentos e observações à vista ao mesmo tempo, sem seletor Foto/Manual', () => {
    render(<MealRegistration onClose={onClose} />);
    expect(screen.getByTestId('meal-photos')).toBeInTheDocument();
    expect(screen.getByText('Tirar foto')).toBeInTheDocument();
    expect(screen.getByText('Da galeria')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/peito de frango grelhado/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/)).toBeInTheDocument();
    expect(screen.queryByText('Como queres registar?')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Manual$/ })).not.toBeInTheDocument();
  });

  /* O caso do backlog (specs/carol-frases-contexto.md, MealRegistration:710): o
     registo por foto nomeava «a IA» ao lado da Carol. Aqui fala só ela. */
  it('fala na voz da Carol, sem nomear a IA', () => {
    render(<MealRegistration onClose={onClose} />);
    expect(screen.getByText(/Tira foto ao prato, escreve os alimentos, ou as duas coisas: eu junto tudo\./)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\bIA\b/);
  });

  it('sem foto nem alimento, "Guardar refeição" fica desativado; uma das duas chega', async () => {
    render(<MealRegistration onClose={onClose} />);
    expect(screen.getByRole('button', { name: /Guardar refeição/i })).toBeDisabled();
    await selectPhoto();
    expect(screen.getByRole('button', { name: /Guardar refeição/i })).toBeEnabled();
  });

  it('tirar uma foto e juntar outra da galeria: ficam as duas', async () => {
    render(<MealRegistration onClose={onClose} />);
    await selectPhoto();
    const galeria = document.querySelectorAll('input[type="file"]')[1];
    expect(galeria).toHaveAttribute('multiple');
    await fireEvent.change(galeria, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Foto da refeição 2');
  });

  it('fotos + alimentos escritos + observações vão no mesmo pedido', async () => {
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-1' }, items: [{ id: 'i1' }] }, error: null });
    render(<MealRegistration onClose={onClose} />);
    mocks.preview.mockResolvedValue(PREVIEW_FAILS);
    await addPhoto();
    // Com foto, a ajuda do campo diz que é para o que ela não mostra.
    expect(screen.getByText(/Junta o que a foto não mostra/)).toBeInTheDocument();
    addItem('café com açúcar');
    addItem('Arroz', 150);
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'frito em azeite' } });
    // #106: a leitura vem depois dos escritos (juntar um escrito depois dela volta a pedi-la).
    await readPhotos();
    expect(mocks.preview.mock.calls.at(-1)[1].body.items).toEqual([{ name: 'café com açúcar', grams: null }, { name: 'Arroz', grams: 150 }]);

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/i }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-meal');
    expect(body.mode).toBeUndefined();
    expect(body.images).toEqual(['AAA']);
    expect(body.items).toEqual([{ name: 'café com açúcar', grams: null }, { name: 'Arroz', grams: 150 }]);
    expect(body.notes).toBe('frito em azeite');
  });

  it('só fotos: o pedido de sempre, sem lista de alimentos', async () => {
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-1' }, items: [] }, error: null });
    render(<MealRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/i }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect('items' in mocks.invoke.mock.calls[0][1].body).toBe(false);
  });
});

describe('MealRegistration — registo manual: adicionar é local, análise só no fim (analyze-meal)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, meals: [] });
  });

  const addItem = (name, grams) => {
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: name } });
    fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: String(grams) } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));
  };

  it('#100: o alimento mais recente aparece primeiro na lista', () => {
    render(<MealRegistration onClose={onClose} />);
    addItem('Arroz', 100);
    addItem('Peito de frango', 150);
    const gramas = screen.getAllByLabelText(/^Gramas de /);
    expect(gramas.map(g => g.getAttribute('aria-label'))).toEqual(['Gramas de Peito de frango', 'Gramas de Arroz']);
  });

  it('"Adicionar alimento" só junta à lista local, sem chamar o Gemini/Coach', () => {
    render(<MealRegistration onClose={onClose} />);
    addItem('Peito de frango', 150);

    expect(screen.getByText('Peito de frango')).toBeInTheDocument();
    expect(screen.getByLabelText('Gramas de Peito de frango')).toHaveValue('150');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('gramas sem nome: o erro fica ligado ao campo do nome, com o foco nele; e o «+» desativado diz porquê', () => {
    render(<MealRegistration onClose={vi.fn()} />);
    const nome = screen.getByLabelText('Nome do alimento a adicionar');
    const gramas = screen.getByLabelText(/^Gramas do alimento a adicionar/);
    expect(screen.getByRole('button', { name: 'Adicionar alimento' })).toHaveAccessibleDescription('Escreve primeiro o nome do alimento.');
    fireEvent.change(gramas, { target: { value: '100' } });
    fireEvent.keyDown(gramas, { key: 'Enter' });
    expect(nome).toHaveFocus();
    expect(nome).toHaveAttribute('aria-invalid', 'true');
    expect(nome).toHaveAccessibleDescription('Escreve o nome do alimento.');
    expect(gramas).not.toHaveAttribute('aria-invalid');
  });

  it('permite adicionar um alimento sem indicar as gramas — o Coach estima a porção', async () => {
    const finalMeal = { id: 'meal-9', meal_items: [{ id: 'item-9' }] };
    mocks.invoke.mockResolvedValue({ data: { meal: finalMeal }, error: null });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: '1 fatia de fiambre' } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));

    expect(screen.getByText('1 fatia de fiambre')).toBeInTheDocument();
    expect(screen.getByText('eu estimo a porção')).toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/i }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.items).toEqual([{ name: '1 fatia de fiambre', grams: null }]);
  });

  it('permite adicionar e remover vários alimentos, sempre localmente', () => {
    render(<MealRegistration onClose={onClose} />);
    addItem('Arroz', 100);
    addItem('Feijão', 80);

    expect(screen.getByText('Arroz')).toBeInTheDocument();
    expect(screen.getByText('Feijão')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Remover Arroz/i }));
    expect(screen.queryByText('Arroz')).not.toBeInTheDocument();
    expect(screen.getByText('Feijão')).toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  // 19.ª crítica: tirar um alimento escrito tem «Anular», que o repõe no mesmo lugar; o foco vai ao vizinho.
  it('tirar um alimento escrito: «Anular» repõe-no, e o foco vai ao «Remover» do vizinho', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    addItem('Arroz', 100);
    addItem('Feijão', 80);
    fireEvent.click(screen.getByRole('button', { name: /Remover Feijão/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Remover Arroz/i })).toHaveFocus());
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    expect(screen.getByText('Feijão')).toBeInTheDocument();
    expect(screen.getByText('Arroz')).toBeInTheDocument();
  });

  // 4.ª revisão: fechado o registo, o «Anular» sai com ele (dizia «Anulado.» sem repor nada).
  it('o «Anular» de um alimento tirado sai com o registo', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    const r = render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    addItem('Arroz', 100);
    addItem('Feijão', 80);
    fireEvent.click(screen.getByRole('button', { name: /Remover Feijão/i }));
    expect(await screen.findByRole('button', { name: 'Anular' })).toBeInTheDocument();
    r.rerender(<ToastProvider><div /></ToastProvider>);
    const anular = screen.queryByRole('button', { name: 'Anular' });
    if (anular) fireEvent.click(anular);
    expect(anular).toBeNull();
    expect(screen.queryByText('Anulado.')).toBeNull();
  });

  // 4.ª revisão: tirado o último, o foco vai ao título «Adicionar alimento», não ao campo (abria o teclado).
  it('tirado o último alimento, o foco vai ao título de juntar, não ao campo do nome', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    addItem('Arroz', 100);
    fireEvent.click(screen.getByRole('button', { name: /Remover Arroz/i }));
    await waitFor(() => expect(screen.getByTestId('meal-add-title')).toHaveFocus());
    expect(screen.getByLabelText('Nome do alimento a adicionar')).not.toHaveFocus();
  });

  it('ao "Guardar refeição", envia todos os alimentos numa só chamada em modo manual', async () => {
    const finalMeal = { id: 'meal-2', coach_notes: 'Boa fonte de proteína.', meal_items: [{ id: 'item-1' }, { id: 'item-2' }] };
    mocks.invoke.mockResolvedValue({ data: { meal: finalMeal }, error: null });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/i }));
    addItem('Ovos', 100);
    addItem('Aveia', 40);

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/i }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-meal');
    expect(body.mode).toBe('manual');
    expect(body.meal_type).toBe('almoco');
    expect(body.items).toEqual([
      { name: 'Ovos', grams: 100 },
      { name: 'Aveia', grams: 40 },
    ]);

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useAppStore.getState().meals).toEqual([{ ...finalMeal, meal_time: expect.stringMatching(/^\d{2}:\d{2}$/) }]);
  });

  it('mostra o erro da Edge Function e não fecha o formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha a analisar a refeição.' });
    render(<MealRegistration onClose={onClose} />);
    addItem('Ovos', 100);

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/i }));

    await screen.findByText('Falha a analisar a refeição.');
    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().meals).toEqual([]);
  });

  it('não deixa finalizar sem nenhum alimento adicionado', () => {
    render(<MealRegistration onClose={onClose} />);

    expect(screen.getByRole('button', { name: /Guardar refeição/i })).toBeDisabled();
  });
});

/* Editar: alimentos e observações são dados ANALÍTICOS — mudá-los regenera a
   análise do Coach (as observações entram no prompt de estimação: um
   "hambúrguer" caseiro e um do McDonald's não dão os mesmos valores). Mudar
   só a data ou o tipo de refeição é um update direto, sem custo de API. */
describe('MealRegistration — editar refeição existente', () => {
  const onClose = vi.fn();
  const loadInitialData = vi.fn().mockResolvedValue();
  const EXISTING_MEAL = {
    id: 'meal-3',
    date: '2026-01-10',
    meal_type: 'jantar',
    notes: 'nota antiga',
    meal_items: [
      { id: 'item-1', name: 'Arroz', quantity_grams: 100 },
      { id: 'item-2', name: 'Frango', quantity_grams: 150 },
    ],
  };

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { meal: EXISTING_MEAL }, error: null });
    mocks.updateMeal.mockReset().mockResolvedValue({ error: null });
    mocks.updateItem.mockReset().mockResolvedValue({ error: null });
    mocks.deleteItem.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    loadInitialData.mockClear();
    useAppStore.setState({ profile: PROFILE, meals: [EXISTING_MEAL], loadInitialData });
  });

  // 19.ª crítica, P2: apagar o nome e guardar ia com name:"", e o servidor deitava o alimento fora.
  it('apagar o nome de um alimento e guardar: trava, com a frase no campo', async () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    fireEvent.change(screen.getByDisplayValue('Arroz'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(screen.getAllByText('Falta o nome deste alimento: escreve-o, ou tira-o da lista.').length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Nome do alimento' })).toHaveFocus());
  });

  it('pré-preenche os campos, sem fotos novas mas a deixar acrescentar alimentos', () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);

    expect(screen.getByText('Editar Refeição')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Jantar/i })).toBeInTheDocument();
    expect(screen.queryByText('Como queres registar?')).not.toBeInTheDocument();
    expect(screen.queryByTestId('meal-photos')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Arroz')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Frango')).toBeInTheDocument();
    // Acrescentar um alimento novo ao editar passou a ser possível: guardar
    // chama o Coach, e é ele que estima os valores nutricionais do novo item.
    expect(screen.getByRole('button', { name: /Adicionar alimento/i })).toBeInTheDocument();
    // Sem nada alterado ainda, guardar não precisa do Coach.
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
  });

  /* Desde 2026-09-28 qualquer mudança num registo regenera a análise — o
     tipo incluído: a Carol usa-o para decidir que refeições ainda podem vir. */
  it('mudar só o tipo de refeição reanalisa com o tipo novo', async () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);

    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-meal');
    expect(body).toMatchObject({ mode: 'manual', meal_id: 'meal-3', meal_type: 'almoco', date: '2026-01-10' });
  });

  /* Desde 2026-09-28 a hora é analítica (a Carol lê-a): corrigi-la reanalisa
     e vai no pedido à analyze-meal, que a grava com a refeição. */
  it('a editar, a hora vem da refeição e mudá-la reanalisa com a hora nova', async () => {
    useAppStore.setState({ meals: [{ ...EXISTING_MEAL, meal_time: '20:00:00' }] });
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-3', meal_time: '20:30:00' }, items: [] }, error: null });
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    expect(screen.getByLabelText('Hora da refeição')).toHaveValue('20:00');
    // A hora gravada, só reformatada ('HH:MM:SS' → 'HH:MM'), não conta como mudança.
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Hora da refeição'), { target: { value: '20:30' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-meal');
    expect(body).toMatchObject({ mode: 'manual', meal_id: 'meal-3', meal_time: '20:30' });
    // A resposta já traz a hora gravada: sem update à parte.
    expect(mocks.updateMeal).not.toHaveBeenCalled();
  });

  it('a editar, apagar a hora reanalisa com meal_time null; sem hora gravada abre sem reanálise', async () => {
    useAppStore.setState({ meals: [{ ...EXISTING_MEAL, meal_time: null }] });
    const { unmount } = render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    expect(screen.getByLabelText('Hora da refeição')).toHaveValue('');
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
    unmount();

    useAppStore.setState({ meals: [{ ...EXISTING_MEAL, meal_time: '20:00:00' }] });
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-3', meal_time: null }, items: [] }, error: null });
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    fireEvent.change(screen.getByLabelText('Hora da refeição'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body.meal_time).toBeNull();
  });

  // Decisão 15 do registo unificado: as observações chegam para a Carol
  // tirar delas os alimentos — antes, uma refeição sem alimentos ficava presa.
  it('numa refeição sem alimentos, mudar as observações reanalisa a partir delas', async () => {
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-3', meal_items: [] } }, error: null });
    useAppStore.setState({ meals: [{ ...EXISTING_MEAL, meal_items: [] }] });
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    fireEvent.change(screen.getByDisplayValue('nota antiga'), { target: { value: 'bife com arroz e salada' } });
    const btn = screen.getByRole('button', { name: /Guardar alterações/ });
    expect(btn).not.toBeDisabled();
    fireEvent.click(btn);
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body).toMatchObject({ mode: 'manual', meal_id: 'meal-3', items: [], notes: 'bife com arroz e salada' });
  });

  it('sem alimentos e sem observações continua bloqueado', async () => {
    useAppStore.setState({ meals: [{ ...EXISTING_MEAL, meal_items: [] }] });
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    fireEvent.change(screen.getByDisplayValue('nota antiga'), { target: { value: '' } });
    expect(screen.getByRole('button', { name: /Guardar alterações/ })).toBeDisabled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('reescrever as mesmas gramas não conta como mudança', async () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    const grams = screen.getByDisplayValue('150');
    fireEvent.change(grams, { target: { value: '' } });
    fireEvent.change(grams, { target: { value: '150' } });
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
  });

  it('numa refeição sem alimentos, mudar o tipo grava por update direto', async () => {
    useAppStore.setState({ meals: [{ ...EXISTING_MEAL, meal_items: [] }] });
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));

    await waitFor(() => expect(mocks.updateMeal).toHaveBeenCalledTimes(1));
    expect(mocks.updateMeal.mock.calls[0]).toEqual([{ date: '2026-01-10', meal_type: 'almoco' }, 'meal-3']);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('numa refeição sem alimentos, mudar só a hora grava por update direto', async () => {
    useAppStore.setState({ meals: [{ ...EXISTING_MEAL, meal_items: [], meal_time: '17:00:00' }] });
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    fireEvent.change(screen.getByLabelText('Hora da refeição'), { target: { value: '16:30' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));

    await waitFor(() => expect(mocks.updateMeal).toHaveBeenCalledTimes(2));
    expect(mocks.updateMeal.mock.calls[1]).toEqual([{ meal_time: '16:30' }, 'meal-3']);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('mudar as gramas de um alimento passa pelo Coach e reanalisa', async () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);

    fireEvent.change(screen.getByDisplayValue('100'), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-meal');
    expect(body.mode).toBe('manual');
    expect(body.meal_id).toBe('meal-3');
    expect(body.items).toEqual([
      { name: 'Arroz', grams: 120 }, // em número, não texto (17.ª crítica, P1)
      { name: 'Frango', grams: 150 },
    ]);
    // O update direto não é usado neste caminho — quem grava é a Edge Function.
    expect(mocks.updateMeal).not.toHaveBeenCalled();
    await waitFor(() => expect(loadInitialData).toHaveBeenCalledWith('user-1'));
    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('mudar só as observações também passa pelo Coach — mudam a análise', async () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);

    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), {
      target: { value: 'hambúrguer do McDonald\'s, não caseiro' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.meal_id).toBe('meal-3');
    expect(body.notes).toBe('hambúrguer do McDonald\'s, não caseiro');
  });

  it('acrescentar um alimento novo ao editar envia-o para o Coach estimar', async () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);

    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'Brócolos' } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    // Sem gramas indicadas, o Coach estima a porção típica.
    expect(body.items).toContainEqual({ name: 'Brócolos', grams: null });
    expect(body.items).toHaveLength(3);
  });

  it('remover um alimento passa pelo Coach com a lista já sem ele', async () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);

    fireEvent.click(screen.getByRole('button', { name: /Remover Frango/i }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.items).toEqual([{ name: 'Arroz', grams: 100 }]);
    // Já não há delete item-a-item: a Edge Function substitui a lista toda.
    expect(mocks.deleteItem).not.toHaveBeenCalled();
  });

  it('não deixa gravar uma refeição sem alimento nenhum e sem observações', async () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);

    fireEvent.click(screen.getByRole('button', { name: /Remover Arroz/i }));
    fireEvent.click(screen.getByRole('button', { name: /Remover Frango/i }));
    fireEvent.change(screen.getByDisplayValue('nota antiga'), { target: { value: '' } });

    expect(screen.getByRole('button', { name: /Guardar alterações/ })).toBeDisabled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('um erro do Coach não fecha o formulário nem perde as alterações', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na estimativa.' });
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);

    fireEvent.change(screen.getByDisplayValue('100'), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await screen.findByText('Falha na estimativa.');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('120')).toBeInTheDocument();
  });
});

// Regressão dupla: (1) trocar de separador pela barra de navegação com o
// formulário sujo desmontava-o sem aviso — só o X do próprio ecrã estava
// protegido; (2) isFormDirty aqui não tinha NENHUM produtor além do
// useState(false) inicial — nenhum onChange chamava setIsFormDirty(true),
// por isso o aviso nunca disparava, nem pelo X nem pela barra de navegação.
// Corrigido nos pontos onde o atleta perde trabalho real: data, tipo de
// refeição, observações, e adicionar/editar/remover alimentos — nunca no
// efeito que carrega uma refeição existente (é inicialização, não edição).
describe('MealRegistration — guarda de navegação com formulário sujo', () => {
  const onClose = vi.fn();
  const loadInitialData = vi.fn().mockResolvedValue();
  const EXISTING_MEAL = {
    id: 'meal-3',
    date: '2026-01-10',
    meal_type: 'jantar',
    notes: 'nota antiga',
    meal_items: [
      { id: 'item-1', name: 'Arroz', quantity_grams: 100 },
    ],
  };

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { meal: EXISTING_MEAL }, error: null });
    mocks.updateMeal.mockReset().mockResolvedValue({ error: null });
    mocks.updateItem.mockReset().mockResolvedValue({ error: null });
    mocks.deleteItem.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    loadInitialData.mockClear();
    useAppStore.setState({
      profile: PROFILE,
      meals: [EXISTING_MEAL],
      loadInitialData,
      activeTab: 'nutricao',
      navGuard: null,
    });
  });

  const dirtyTheForm = () => {
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), {
      target: { value: 'com molho extra' },
    });
  };

  // navGuard corre fora de qualquer evento React (é chamado diretamente na
  // store, tal como Layout.jsx faria ao tocar num separador) — sem act(),
  // o setShowUnsavedModal(true) lá dentro não fica refletido no DOM a tempo.
  const attemptLeave = (target) => {
    let navigated;
    act(() => { navigated = useAppStore.getState().setActiveTab(target); });
    return navigated;
  };

  it('sem alterações, não regista navGuard nenhum', () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    expect(useAppStore.getState().navGuard).toBeNull();
  });

  it('regista um navGuard assim que o formulário fica sujo', () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    dirtyTheForm();
    expect(useAppStore.getState().navGuard).toBeInstanceOf(Function);
  });

  it('trocar de separador com o formulário sujo mostra o aviso em vez de navegar logo', () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    dirtyTheForm();

    const navigated = attemptLeave('home');

    expect(navigated).toBe(false);
    expect(useAppStore.getState().activeTab).toBe('nutricao');
    expect(screen.getByText('Tens alterações por guardar')).toBeInTheDocument();
  });

  it('"Sair sem gravar" descarta o formulário E completa a navegação pendente', () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    dirtyTheForm();
    attemptLeave('home');

    fireEvent.click(screen.getByRole('button', { name: 'Sair sem guardar' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    // Sem limpar o navGuard antes de navegar, este setActiveTab ficava preso
    // a bloquear-se a ele mesmo (o guard só é limpo no cleanup do useEffect,
    // que só corre num render seguinte a onClose(), não já a seguir).
    expect(useAppStore.getState().activeTab).toBe('home');
    expect(useAppStore.getState().navGuard).toBeNull();
  });

  it('"Cancelar" fecha o aviso e mantém o formulário aberto, sem navegar', async () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    dirtyTheForm();
    attemptLeave('home');

    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().activeTab).toBe('nutricao');
    await waitFor(() => {
      expect(screen.queryByText('Tens alterações por guardar')).not.toBeInTheDocument();
    });
    expect(attemptLeave('coach')).toBe(false);
  });

  it('adicionar ou remover um alimento também marca o formulário como sujo', () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);
    expect(useAppStore.getState().navGuard).toBeNull();

    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'Brócolos' } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));

    expect(useAppStore.getState().navGuard).toBeInstanceOf(Function);
  });

  it('fechar pelo botão X sem alterações não deixa navGuard nenhum registado', () => {
    render(<MealRegistration onClose={onClose} mealIdToEdit="meal-3" />);

    fireEvent.click(screen.getByLabelText('Fechar'));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().navGuard).toBeNull();
  });
});

// Bug relatado 2026-08-30: formulários perdiam todo o texto ao trocar de app
// e voltar — o Android descarta a página em segundo plano e recarrega do
// zero, apagando o estado em memória. Ver src/utils/formDraftPersistence.js
// e a mesma correção em RunAgenda.jsx (RunAgenda.test.jsx tem o padrão).
describe('MealRegistration — BUG CORRIGIDO (2026-08-30) — rascunho sobrevive a voltar de outra app', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, meals: [] });
  });

  it('refeição NOVA: texto escrito sobrevive a um "recarregamento" (remount) da app', () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<MealRegistration onClose={onClose} />);
      fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'A meio de escrever' } });

      // Debounce da persistência (formDraftPersistence.js).
      vi.advanceTimersByTime(700);

      unmount();

      // "Reabrir a app" — nova instância do componente, tal como acontece
      // quando o Android recarrega a página ao voltar de outra app e apaga
      // todo o estado em memória.
      render(<MealRegistration onClose={onClose} />);

      expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/).value).toBe('A meio de escrever');
    } finally {
      vi.useRealTimers();
    }
  });

  it('gravar com sucesso limpa o rascunho — a próxima refeição nova não vem com texto antigo', async () => {
    // Simula um rascunho já persistido de uma sessão anterior (poupa esperar
    // pelo debounce real de formDraftPersistence.js).
    localStorage.setItem('ironcoach:refeicao-rascunho:nova', JSON.stringify({ notes: 'Rascunho Antigo' }));
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-1' }, items: [] }, error: null });

    const { unmount } = render(<MealRegistration onClose={onClose} />);
    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/).value).toBe('Rascunho Antigo');

    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    unmount();

    expect(localStorage.getItem('ironcoach:refeicao-rascunho:nova')).toBeNull();

    // Próxima refeição nova: sem vestígios do rascunho gravado.
    render(<MealRegistration onClose={onClose} />);
    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/).value).toBe('');
  });
});


// Ponto 2 do handoff: a ação primária de cada ecrã de registo vive na barra
// de ação fixa (ActionBar), não no fim do formulário — antes ficava sempre
// abaixo da dobra.
describe('MealRegistration — ação primária na ActionBar', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, meals: [] });
  });

  it('renderiza o botão primário dentro da barra de ação fixa', () => {
    render(<MealRegistration onClose={() => {}} />);
    const bar = screen.getByTestId('action-bar');
    expect(bar).toContainElement(screen.getByRole('button', { name: /Guardar refeição/i }));
  });
});


/* Ponto 7 do redesenho 6c — os dois estados que faltavam (auditoria, achado
   10: "nenhum estado de espera ou de erro"). Handoff, "Interactions &
   Behavior": «Espera: esqueleto + spinner no botão ("A analisar…"). Erro:
   Warning coral com "Tentar de novo" e alternativa manual; dados do
   utilizador nunca se perdem.» O texto do erro é o do mock "Refeição ·
   análise falhou", na voz da Carol (CAROL.md: nunca "Desculpa, não consegui
   analisar"). */
describe('MealRegistration — espera e erro da análise (ponto 7)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, meals: [] });
  });

  // (a) ESPERA
  it('enquanto analisa: botão «A guardar…» desativado, esqueleto à vista e formulário bloqueado mas visível', async () => {
    let resolveInvoke;
    mocks.invoke.mockReturnValue(new Promise((resolve) => { resolveInvoke = resolve; }));

    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'Bife com arroz' } });
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));

    const busyButton = await screen.findByRole('button', { name: /A guardar/ });
    expect(busyButton).toBeDisabled();
    expect(screen.getByTestId('analysis-skeleton')).toBeInTheDocument();

    // O formulário não desaparece: continua lá, com o que o atleta escreveu.
    const fields = screen.getByTestId('meal-form-fields');
    expect(fields).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/).value).toBe('Bife com arroz');
    expect(screen.getByAltText('Foto da refeição 1')).toBeInTheDocument();

    await act(async () => {
      resolveInvoke({ data: { meal: { id: 'meal-1' }, items: [] }, error: null });
    });
  });

  it('na quota do dia, gravar com fotografias não oferece «Tentar de novo»', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<MealRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));

    expect(await screen.findByTestId('analysis-failure')).toHaveAttribute('data-cause', 'quota');
    expect(screen.queryByRole('button', { name: /Tentar de novo/ })).toBeNull();
  });

  // (b) ERRO + "Tentar de novo"
  it('ao falhar: aviso com o texto do mock e "Tentar de novo" que repete a chamada com os mesmos dados', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na análise.' });

    render(<MealRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));

    await screen.findByTestId('analysis-failure');
    expect(screen.getByText('Não consegui analisar.')).toBeInTheDocument();
    expect(screen.getByText(/As fotos continuam aqui/)).toBeInTheDocument();
    // Nunca pede desculpa (CAROL.md, "O que evitar").
    expect(screen.queryByText(/Desculpa/i)).not.toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);

    const retryButton = screen.getByRole('button', { name: /Tentar de novo/ });
    // Um só botão para repetir, na barra (11.ª crítica): nem um segundo no aviso, nem «Guardar» ao lado.
    expect(screen.getByTestId('action-bar')).toContainElement(retryButton);
    expect(screen.queryByRole('button', { name: /Guardar refeição/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Escrever' })).toHaveClass('v2-btn', 'is-sm');

    const firstBody = mocks.invoke.mock.calls[0][1].body;
    fireEvent.click(retryButton);

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    // Mesmos dados: a mesma foto, a mesma data, o mesmo tipo de refeição.
    expect(mocks.invoke.mock.calls[1][1].body).toEqual(firstBody);
    expect(onClose).not.toHaveBeenCalled();
  });

  // (b) ERRO + "Escrever" (bug #47: no mesmo ecrã, já não há modo manual)
  it('"Escrever" leva ao campo dos alimentos e preserva foto, data, tipo e observações', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na análise.' });

    render(<MealRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/i }));
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'Big Mac' } });
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));
    await screen.findByTestId('analysis-failure');

    fireEvent.click(screen.getByRole('button', { name: 'Escrever' }));

    // O foco vai para o nome do alimento…
    expect(screen.getByPlaceholderText(/peito de frango grelhado/)).toHaveFocus();
    // …e nada se perdeu: a foto, as observações e o tipo de refeição.
    expect(screen.getByAltText('Foto da refeição 1')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/).value).toBe('Big Mac');
    expect(screen.getByRole('button', { name: /^Almoço$/i })).toBeInTheDocument();
    // O aviso sai assim que há um caminho novo à frente.
    expect(screen.queryByTestId('analysis-failure')).not.toBeInTheDocument();
  });

  // (c) O texto escrito sobrevive ao erro
  it('o que o atleta escreveu sobrevive a uma análise falhada, no ecrã e no rascunho persistido', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Timeout na análise.' });

    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'com molho extra' } });
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'Ovos' } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));

    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));
    const falha = await screen.findByTestId('save-error-line');

    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/).value).toBe('com molho extra');
    expect(screen.getByText('Ovos')).toBeInTheDocument();
    expect(useAppStore.getState().meals).toEqual([]);

    // Uma só mensagem (12.ª crítica): dizia «O que escreveste ficou guardado» por cima de «Não consegui guardar».
    expect(falha).toHaveTextContent(/^Timeout na análise\.$/);
    expect(screen.queryByText(/ficou guardado/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();

    // E o rascunho persistido cobre o erro: fechar e reabrir não perde nada.
    await waitFor(() => {
      const raw = localStorage.getItem('ironcoach:refeicao-rascunho:nova');
      expect(raw).toBeTruthy();
      expect(JSON.parse(raw).notes).toBe('com molho extra');
    }, { timeout: 2000 });
  });
});

/* 20.ª crítica, P2 (o mesmo defeito da corrida e do ginásio): as gramas «15o» voltavam vazias. */
describe('MealRegistration — o rascunho guarda as gramas que não se leem', () => {
  const KEY = 'ironcoach:refeicao-rascunho:nova';
  beforeEach(() => { localStorage.removeItem(KEY); });
  afterEach(() => { localStorage.removeItem(KEY); });

  it('«15o» por juntar volta como estava escrito; o nome, como sempre', async () => {
    const { unmount } = render(<MealRegistration onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'Arroz' } });
    fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: '15o' } });
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY) || '{}').numberTexts).toEqual({ 'mr-gramas-novo': '15o' }), { timeout: 2000 });
    unmount();
    render(<MealRegistration onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByLabelText('Gramas do alimento a adicionar (opcional)')).toHaveValue('15o'));
    expect(screen.getByPlaceholderText(/peito de frango grelhado/)).toHaveValue('Arroz');
  });
});

/* Bugs #48/#52 (fase C): a despensa no registo — sugestões enquanto se
   escreve, os habituais desta refeição, e um alimento conhecido não é
   analisado (mockup "Despensa e perguntas da Carol", ecrã 4). */
describe('MealRegistration — a despensa ao escrever', () => {
  const onClose = vi.fn();
  // Completos (2026-10-05): os 7 micronutrientes dados. O iogurte natural
  // não tem nenhum — vai à análise buscá-los.
  const MICROS = { fiber_per_100g: 0.1, sugar_per_100g: 3.6, sodium_per_100g: 36, iron_mg_per_100g: 0.1, calcium_mg_per_100g: 110, vitamin_c_mg_per_100g: 0.5, potassium_mg_per_100g: 141 };
  const FOODS = [
    { id: 'i', name: 'Iogurte grego 0%', name_key: 'iogurte grego 0%', times_seen: 6, portion_grams: 170, calories_per_100g: 59, ...MICROS },
    { id: 'n', name: 'Iogurte natural', name_key: 'iogurte natural', times_seen: 2, portion_grams: 125, calories_per_100g: 63 },
    { id: 'a', name: 'Aveia em flocos', name_key: 'aveia em flocos', times_seen: 5, portion_grams: 40, calories_per_100g: 372, ...MICROS },
    { id: 'r', name: 'Arroz branco cozido', name_key: 'arroz branco cozido', times_seen: 3, portion_grams: 90, calories_per_100g: 130, ...MICROS },
  ];
  const ontem = (d) => { const x = new Date(); x.setDate(x.getDate() - d); return x.toISOString().slice(0, 10); };

  beforeEach(() => {
    mocks.invoke.mockReset();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, meals: [], pantryFoods: FOODS, foodRules: [], pantryLoaded: true, pantryUserId: PROFILE.id });
  });

  // Revisão pré-master: outra conta no mesmo separador não herda a despensa.
  const realLoadPantry = useAppStore.getState().loadPantry;
  afterEach(() => useAppStore.setState({ loadPantry: realLoadPantry }));

  it('a despensa de outra conta não aparece nas sugestões', () => {
    useAppStore.setState({ pantryUserId: 'outra-conta', loadPantry: vi.fn() });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'io' } });
    expect(screen.queryByTestId('pantry-suggestions')).not.toBeInTheDocument();
    expect(useAppStore.getState().loadPantry).toHaveBeenCalled();
  });

  it('ao escrever, sugere da despensa; tocar junta com a porção habitual e diz que não é analisado', () => {
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'io' } });
    const lista = screen.getByTestId('pantry-suggestions');
    expect(lista).toHaveTextContent('Iogurte grego 0%');
    expect(lista).toHaveTextContent('170 g · 100 kcal');
    fireEvent.click(screen.getByRole('option', { name: /Iogurte grego 0%/ }));
    expect(screen.getByLabelText('Gramas de Iogurte grego 0%')).toHaveValue('170');
    expect(screen.getByText('já conhecido, não é analisado')).toBeInTheDocument();
    expect(screen.queryByTestId('pantry-suggestions')).not.toBeInTheDocument();
  });

  it('bug #87: um genérico com variantes pergunta qual era, sem API; o item fica com a variante', () => {
    const coxa = { id: 'p', name: 'Coxa de frango', name_key: 'coxa de frango', times_seen: 8, portion_grams: 120, calories_per_100g: 216 };
    const com = { id: 'v1', parent_id: 'p', variant_label: 'com pele', name: 'Coxa de frango com pele', name_key: 'coxa de frango com pele', times_seen: 6, portion_grams: 120, calories_per_100g: 216 };
    const sem = { id: 'v2', parent_id: 'p', variant_label: 'sem pele', name: 'Coxa de frango sem pele', name_key: 'coxa de frango sem pele', times_seen: 2, portion_grams: 100, calories_per_100g: 144 };
    useAppStore.setState({ pantryFoods: [...FOODS, coxa, com, sem] });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'coxa' } });
    const lista = screen.getByTestId('pantry-suggestions');
    expect(within(lista).getAllByRole('option')).toHaveLength(1); // só o genérico
    fireEvent.click(screen.getByRole('option', { name: /Coxa de frango/ }));
    // Ainda nada na refeição: pergunta qual era.
    const pergunta = screen.getByTestId('meal-variant-pick');
    expect(pergunta).toHaveTextContent('qual era?');
    expect(screen.queryByTestId('meal-items')).not.toBeInTheDocument();
    fireEvent.click(within(pergunta).getByRole('button', { name: /sem pele/ }));
    expect(screen.queryByTestId('meal-variant-pick')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Gramas de Coxa de frango sem pele')).toHaveValue('100');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  // 20.ª crítica, P1 11: com uma variante por escolher, guardar ia-se sem esse alimento, calado.
  it('uma variante por escolher trava o guardar, com a frase junto da escolha; escolhida, guarda-se', async () => {
    const coxa = { id: 'p', name: 'Coxa de frango', name_key: 'coxa de frango', times_seen: 8, portion_grams: 120, calories_per_100g: 216 };
    const com = { id: 'v1', parent_id: 'p', variant_label: 'com pele', name: 'Coxa de frango com pele', name_key: 'coxa de frango com pele', times_seen: 6, portion_grams: 120, calories_per_100g: 216 };
    useAppStore.setState({ pantryFoods: [...FOODS, coxa, com] });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'Arroz' } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'coxa' } });
    fireEvent.click(screen.getByRole('option', { name: /Coxa de frango/ }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(screen.getByTestId('meal-food-error')).toHaveTextContent('Ainda não escolheste qual era «Coxa de frango»');
    expect(document.activeElement).toBe(within(screen.getByTestId('meal-variant-pick')).getAllByRole('button')[0]);
    fireEvent.click(within(screen.getByTestId('meal-variant-pick')).getByRole('button', { name: /com pele/ }));
    expect(screen.queryByTestId('meal-food-error')).not.toBeInTheDocument();
    mocks.invoke.mockResolvedValue({ data: null, error: 'falhou' });
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
  });

  // Revisão da 20.ª: «Cancelar» a variante deixava o foco no botão que saiu; vai para o campo do alimento.
  it('cancelar a variante leva o foco ao campo do alimento', () => {
    const coxa = { id: 'p', name: 'Coxa de frango', name_key: 'coxa de frango', times_seen: 8, portion_grams: 120, calories_per_100g: 216 };
    const com = { id: 'v1', parent_id: 'p', variant_label: 'com pele', name: 'Coxa de frango com pele', name_key: 'coxa de frango com pele', times_seen: 6, portion_grams: 120, calories_per_100g: 216 };
    useAppStore.setState({ pantryFoods: [...FOODS, coxa, com] });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'coxa' } });
    fireEvent.click(screen.getByRole('option', { name: /Coxa de frango/ }));
    const cancelar = within(screen.getByTestId('meal-variant-pick')).getByRole('button', { name: 'Cancelar' });
    cancelar.focus();
    fireEvent.click(cancelar);
    expect(screen.queryByTestId('meal-variant-pick')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByPlaceholderText(/peito de frango grelhado/));
  });

  // 20.ª crítica, P2: gramas escritas sem nome perdiam-se ao guardar, sem aviso.
  it('só gramas, sem nome, trava o guardar com o foco no nome; apagadas, guarda', async () => {
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'Arroz' } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));
    fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: '150' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(screen.getByTestId('meal-food-error')).toHaveTextContent('Escreve o nome do alimento.');
    expect(document.activeElement).toBe(screen.getByPlaceholderText(/peito de frango grelhado/));
    // O caminho contrário: sem as gramas soltas, guarda-se.
    fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: '' } });
    mocks.invoke.mockResolvedValue({ data: null, error: 'falhou' });
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
  });

  it('bug #87: cancelar a pergunta da variante não junta nada; as gramas escritas valem para a variante', () => {
    const coxa = { id: 'p', name: 'Coxa de frango', name_key: 'coxa de frango', times_seen: 8, portion_grams: 120, calories_per_100g: 216 };
    const com = { id: 'v1', parent_id: 'p', variant_label: 'com pele', name: 'Coxa de frango com pele', name_key: 'coxa de frango com pele', times_seen: 6, portion_grams: 120, calories_per_100g: 216 };
    useAppStore.setState({ pantryFoods: [...FOODS, coxa, com] });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: '200' } });
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'coxa' } });
    fireEvent.click(screen.getByRole('option', { name: /Coxa de frango/ }));
    fireEvent.click(within(screen.getByTestId('meal-variant-pick')).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByTestId('meal-items')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: '200' } });
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'coxa' } });
    fireEvent.click(screen.getByRole('option', { name: /Coxa de frango/ }));
    fireEvent.click(within(screen.getByTestId('meal-variant-pick')).getByRole('button', { name: /com pele/ }));
    expect(screen.getByLabelText('Gramas de Coxa de frango com pele')).toHaveValue('200');
  });

  describe('bug #87: pergunta sempre, também nas predefinidas e nos hábitos', () => {
    const coxa = { id: 'p', name: 'Coxa de frango', name_key: 'coxa de frango', times_seen: 8, portion_grams: 120, calories_per_100g: 216 };
    const com = { id: 'v1', parent_id: 'p', variant_label: 'com pele', name: 'Coxa de frango com pele', name_key: 'coxa de frango com pele', times_seen: 6, portion_grams: 120, calories_per_100g: 216 };
    const sem = { id: 'v2', parent_id: 'p', variant_label: 'sem pele', name: 'Coxa de frango sem pele', name_key: 'coxa de frango sem pele', times_seen: 2, portion_grams: 100, calories_per_100g: 144 };
    beforeEach(() => useAppStore.setState({ pantryFoods: [...FOODS, coxa, com, sem] }));

    it('uma predefinida com uma variante dentro pergunta qual era; o resto junta-se logo; repetida não volta a perguntar', () => {
      useAppStore.setState({ mealTemplates: [{ id: 't9', name: 'Frango e iogurte', items: [{ name: 'Coxa de frango com pele', grams: 150 }, { name: 'Iogurte grego 0%', grams: 170 }], times_used: 1 }] });
      render(<MealRegistration onClose={onClose} />);
      fireEvent.click(screen.getByRole('button', { name: /Juntar a refeição Frango e iogurte/ }));
      // O iogurte entra logo; a coxa pergunta.
      expect(screen.getByLabelText('Gramas de Iogurte grego 0%')).toHaveValue('170');
      const pergunta = screen.getByTestId('meal-variant-pick');
      expect(pergunta).toHaveTextContent('Coxa de frango');
      fireEvent.click(within(pergunta).getByRole('button', { name: /sem pele/ }));
      // As gramas da predefinida valem para a variante escolhida.
      expect(screen.getByLabelText('Gramas de Coxa de frango sem pele')).toHaveValue('150');
      expect(screen.queryByTestId('meal-variant-pick')).not.toBeInTheDocument();
      // Já tem a coxa (outra variante): não volta a perguntar nem a juntar.
      fireEvent.blur(screen.getByLabelText('Nome do alimento a adicionar')); // o foco fica no campo e esconde os atalhos
      fireEvent.click(screen.getByRole('button', { name: /Juntar a refeição Frango e iogurte/ }));
      expect(screen.queryByTestId('meal-variant-pick')).not.toBeInTheDocument();
      expect(screen.getByTestId('meal-items')).toHaveTextContent('Nesta refeição · 2');
    });

    it('um hábito que é uma variante pergunta qual era, em vez de entrar com ela', () => {
      const hoje = new Date().toISOString().slice(0, 10);
      const dia = (d) => { const x = new Date(); x.setDate(x.getDate() - d); return x.toISOString().slice(0, 10); };
      const refeicao = (data) => ({ id: `m${data}`, date: data, meal_type: 'almoco', meal_items: [{ name: 'Coxa de frango com pele' }] });
      useAppStore.setState({ meals: [refeicao(dia(1)), refeicao(dia(2))] });
      render(<MealRegistration onClose={onClose} />);
      fireEvent.click(screen.getByRole('button', { name: /^Almoço$/ }));
      const habitos = screen.getByTestId('meal-habituals');
      fireEvent.click(within(habitos).getByRole('button', { name: /Coxa de frango com pele/ }));
      expect(screen.getByTestId('meal-variant-pick')).toBeInTheDocument();
      expect(screen.queryByTestId('meal-items')).not.toBeInTheDocument();
      expect(hoje).toBeTruthy();
    });
  });

  it('um da despensa com micronutrientes por confirmar diz que a Carol os completa (não que não é analisado)', () => {
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'iog nat' } });
    fireEvent.click(screen.getByRole('option', { name: /Iogurte natural/ }));
    expect(screen.getByLabelText('Gramas de Iogurte natural')).toHaveValue('125');
    expect(screen.getByText('já conhecido · eu completo os micronutrientes')).toBeInTheDocument();
  });

  it('as gramas já escritas ganham à porção habitual', () => {
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: '200' } });
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'iog gr' } });
    fireEvent.click(screen.getByRole('option', { name: /Iogurte grego 0%/ }));
    expect(screen.getByLabelText('Gramas de Iogurte grego 0%')).toHaveValue('200');
  });

  it('as tuas refeições: um toque junta os alimentos com as gramas, sem repetir os que já lá estão (bug #63)', async () => {
    useAppStore.setState({ mealTemplates: [
      { id: 't1', name: 'Pequeno-almoço de treino', items: [{ name: 'Aveia em flocos', grams: 50 }, { name: 'Iogurte grego 0%', grams: 170 }], times_used: 2 },
    ] });
    render(<MealRegistration onClose={onClose} />);
    expect(screen.getByTestId('meal-templates')).toHaveTextContent('As tuas refeições');
    // Já há aveia na lista: a refeição não a repete.
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'aveia' } });
    // Tocar numa sugestão também não tira o foco ao campo (revisão pré-master, Safari).
    expect(fireEvent.mouseDown(screen.getByRole('option', { name: /Aveia em flocos/ }))).toBe(false);
    fireEvent.click(screen.getByRole('option', { name: /Aveia em flocos/ }));
    // A escrever, os atalhos escondem-se (bug #64); voltam ao sair do campo.
    fireEvent.blur(screen.getByLabelText('Nome do alimento a adicionar'));
    fireEvent.click(screen.getByRole('button', { name: 'Juntar a refeição Pequeno-almoço de treino (2 alimentos)' }));
    expect(screen.getByLabelText('Gramas de Iogurte grego 0%')).toHaveValue('170');

    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'm9', meal_items: [] } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/i }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    expect(mocks.invoke.mock.calls[0][1].body.items).toEqual([{ name: 'Aveia em flocos', grams: 40 }, { name: 'Iogurte grego 0%', grams: 170 }]);
  });

  it('bug #64 (2.º print): o bloco volta ao topo quando o teclado abre (resize) e quando aparecem sugestões', () => {
    const vvTarget = new EventTarget();
    const originalVV = window.visualViewport;
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vvTarget });
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    try {
      render(<MealRegistration onClose={onClose} />);
      const nome = screen.getByLabelText('Nome do alimento a adicionar');
      fireEvent.focus(nome);
      scroll.mockClear();
      // O teclado a abrir: a área visível muda de tamanho.
      act(() => { vvTarget.dispatchEvent(new Event('resize')); });
      expect(scroll).toHaveBeenCalledWith({ block: 'start' });
      expect(scroll.mock.contexts.at(-1)).toBe(screen.getByTestId('meal-add-food'));
      scroll.mockClear();
      // Aparecem sugestões da despensa: volta a subir.
      fireEvent.change(nome, { target: { value: 'io' } });
      expect(screen.getByTestId('pantry-suggestions')).toBeInTheDocument();
      expect(scroll).toHaveBeenCalledWith({ block: 'start' });
      // Fora do campo, o resize já não mexe no scroll.
      fireEvent.blur(nome);
      scroll.mockClear();
      act(() => { vvTarget.dispatchEvent(new Event('resize')); });
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
      Object.defineProperty(window, 'visualViewport', { configurable: true, value: originalVV });
    }
  });

  // Um teste que falhe a meio não deixa o <html> com o teclado "aberto".
  afterEach(() => document.documentElement.removeAttribute('data-keyboard'));

  it('bug #85: ao almoço, uma predefinida de jantar junta-se sem mudar o tipo; a de pequeno-almoço nem aparece; repetida não junta nem conta', () => {
    useAppStore.setState({ mealTemplates: [
      { id: 't1', name: 'Jantar leve', default_meal_type: 'jantar', items: [{ name: 'Iogurte grego 0%', grams: 170 }], times_used: 4 },
      { id: 't2', name: 'Pequeno-almoço de treino', default_meal_type: 'pequeno-almoco', items: [{ name: 'Aveia em flocos', grams: 50 }], times_used: 9 },
    ] });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/ }));
    const horaAoAlmoco = screen.getByLabelText('Hora da refeição').value;
    expect(screen.queryByRole('button', { name: /Juntar a refeição Pequeno-almoço de treino/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Juntar a refeição Jantar leve/ }));
    expect(screen.getByRole('button', { name: /^Almoço$/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Hora da refeição')).toHaveValue(horaAoAlmoco);
    expect(useAppStore.getState().mealTemplates[0].times_used).toBe(4); // a contagem chega depois (assíncrona)
    fireEvent.click(screen.getByRole('button', { name: /Juntar a refeição Jantar leve/ }));
    expect(screen.getByTestId('meal-items')).toHaveTextContent('Nesta refeição · 1');
  });

  it('Android: fechar o teclado com o "voltar" (foco fica no campo) mostra de novo os atalhos; reabrir esconde-os', async () => {
    useAppStore.setState({ mealTemplates: [{ id: 't1', name: 'Pequeno-almoço de treino', items: [{ name: 'Aveia em flocos', grams: 50 }], times_used: 1 }] });
    const root = document.documentElement;
    render(<MealRegistration onClose={onClose} />);
    const nome = screen.getByLabelText('Nome do alimento a adicionar');
    nome.focus();
    root.setAttribute('data-keyboard', 'open');
    await waitFor(() => expect(screen.queryByTestId('meal-templates')).not.toBeInTheDocument());
    // "Voltar": o teclado fecha, o foco continua no campo.
    root.removeAttribute('data-keyboard');
    expect(document.activeElement).toBe(nome);
    await waitFor(() => expect(screen.getByTestId('meal-templates')).toBeInTheDocument());
    // Tocar no campo outra vez reabre o teclado: volta o modo "a escrever".
    root.setAttribute('data-keyboard', 'open');
    await waitFor(() => expect(screen.queryByTestId('meal-templates')).not.toBeInTheDocument());
    root.removeAttribute('data-keyboard');
  });

  it('0 g e Enter: o erro aparece junto aos campos (a barra está escondida com o teclado) e sai ao corrigir', () => {
    render(<MealRegistration onClose={onClose} />);
    const gramas = screen.getByLabelText('Gramas do alimento a adicionar (opcional)');
    fireEvent.change(screen.getByLabelText('Nome do alimento a adicionar'), { target: { value: 'Arroz' } });
    fireEvent.change(gramas, { target: { value: '0' } });
    fireEvent.keyDown(gramas, { key: 'Enter' });
    const erro = screen.getByTestId('meal-food-error');
    expect(erro).toHaveTextContent('Escreve as gramas entre 1 e 5000.');
    expect(screen.getByTestId('meal-add-food')).toContainElement(erro);
    expect(screen.getByTestId('action-bar')).not.toContainElement(erro);
    expect(gramas).toHaveFocus();
    expect(gramas).toHaveAccessibleDescription('Escreve as gramas entre 1 e 5000.');
    fireEvent.change(gramas, { target: { value: '80' } });
    expect(screen.queryByTestId('meal-food-error')).toBeNull();
  });

  it('99999 g não entra na lista; posto depois na lista, não se grava e o foco vai ao campo (9.ª crítica)', async () => {
    render(<MealRegistration onClose={onClose} />);
    const nome = screen.getByLabelText('Nome do alimento a adicionar');
    const gramas = screen.getByLabelText('Gramas do alimento a adicionar (opcional)');
    fireEvent.change(nome, { target: { value: 'Arroz' } });
    fireEvent.change(gramas, { target: { value: '99999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar alimento' }));
    expect(screen.getByTestId('meal-food-error')).toHaveTextContent('Escreve as gramas entre 1 e 5000.');
    expect(screen.queryByTestId('meal-items')).toBeNull();
    fireEvent.change(gramas, { target: { value: '150' } });
    document.activeElement.blur(); // sem um campo com o foco, como depois de fechar o teclado
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar alimento' }));
    const naLista = screen.getByLabelText('Gramas de Arroz');
    // O foco não cai no topo da página: vai para o alimento que entrou.
    expect(screen.getByRole('group', { name: 'Arroz' })).toHaveFocus();
    fireEvent.change(naLista, { target: { value: '99999' } });
    fireEvent.blur(naLista);
    expect(naLista).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar refeição' }));
    expect(screen.getByTestId('save-error-line')).toHaveTextContent('Revê as gramas de «Arroz»: entre 1 e 5000 g.');
    await waitFor(() => expect(naLista).toHaveFocus());
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('bug #79: sem espaço vazio por baixo; a barra só sai a escrever um alimento; foco nas Observações liberta-a', () => {
    render(<MealRegistration onClose={onClose} />);
    const barra = screen.getByTestId('action-bar');
    expect(barra.className).not.toMatch(/hide-when-keyboard/);
    const nome = screen.getByLabelText('Nome do alimento a adicionar');
    fireEvent.focus(nome);
    fireEvent.focusIn(nome);
    expect(screen.getByTestId('action-bar').className).toMatch(/hide-when-keyboard/);
    // O espaço fixo de 45vh / 420 px já não existe.
    expect(screen.queryByTestId('meal-typing-spacer')).not.toBeInTheDocument();
    // Ir para as Observações (focusin fora do bloco) desliga o modo de escrita.
    const obs = screen.getByPlaceholderText(/Detalhes que mudam os valores nutricionais/);
    fireEvent.focusIn(obs);
    expect(screen.getByTestId('action-bar').className).not.toMatch(/hide-when-keyboard/);
  });

  it('bug #64: a escrever, os atalhos e a ajuda escondem-se; Enter adiciona; "+" na mesma linha', () => {
    useAppStore.setState({ mealTemplates: [{ id: 't1', name: 'Pequeno-almoço de treino', items: [{ name: 'Aveia em flocos', grams: 50 }], times_used: 1 }] });
    render(<MealRegistration onClose={onClose} />);
    expect(screen.getByTestId('meal-templates')).toBeInTheDocument();
    expect(screen.getByText(/Sem gramas indicadas, estimo/)).toBeInTheDocument();
    const nome = screen.getByLabelText('Nome do alimento a adicionar');
    fireEvent.focus(nome);
    expect(screen.queryByTestId('meal-templates')).not.toBeInTheDocument();
    expect(screen.queryByText(/Sem gramas indicadas, estimo/)).not.toBeInTheDocument();
    fireEvent.change(nome, { target: { value: 'banana' } });
    fireEvent.keyDown(nome, { key: 'Enter' });
    expect(within(screen.getByTestId('meal-items')).getByText('banana')).toBeInTheDocument();
    expect(screen.getByTestId('meal-items')).toHaveTextContent('Nesta refeição · 1');
    expect(nome).toHaveValue('');
    // O "+" está no mesmo bloco do campo, e carregar nele não tira o foco ao
    // campo (Safari: o blur antes do click fazia perder o 1.º toque).
    const mais = within(screen.getByTestId('meal-add-food')).getByRole('button', { name: 'Adicionar alimento' });
    fireEvent.change(nome, { target: { value: 'maçã' } });
    expect(fireEvent.mouseDown(mais)).toBe(false);
    fireEvent.click(mais);
    expect(screen.getByTestId('meal-items')).toHaveTextContent('Nesta refeição · 2');
    fireEvent.blur(nome);
    expect(screen.getByTestId('meal-templates')).toBeInTheDocument();
  });

  it('bug #75: as gramas de um alimento já na lista editam-se antes de gravar', async () => {
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'arroz' } });
    fireEvent.click(screen.getByRole('option', { name: /Arroz branco cozido/ }));
    const gramas = screen.getByLabelText('Gramas de Arroz branco cozido');
    expect(gramas).toHaveValue('90');
    fireEvent.change(gramas, { target: { value: '150' } });
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'm9', meal_items: [] } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/i }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    expect(mocks.invoke.mock.calls[0][1].body.items).toEqual([{ name: 'Arroz branco cozido', grams: 150 }]);
  });

  it('bug #81: ao focar as gramas de um alimento da lista, o campo vai para o meio da área visível', () => {
    vi.useFakeTimers();
    try {
      render(<MealRegistration onClose={onClose} />);
      fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'arroz' } });
      fireEvent.click(screen.getByRole('option', { name: /Arroz branco cozido/ }));
      const gramas = screen.getByLabelText('Gramas de Arroz branco cozido');
      const scroll = vi.fn();
      gramas.scrollIntoView = scroll;
      gramas.focus();
      act(() => { vi.advanceTimersByTime(350); });
      expect(scroll).toHaveBeenCalledWith({ block: 'center' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('bug #75: com o peso habitual confirmado (duas vezes 150 g), é esse que entra e que se mostra', () => {
    useAppStore.setState({ foodRules: [{ id: 'r1', topic: 'Arroz branco cozido · quantidade', topic_key: 'arroz branco cozido quantidade', value: '150 g', status: 'confirmado', source: 'observacao', confirmations: 2 }] });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'arroz' } });
    expect(screen.getByTestId('pantry-suggestions')).toHaveTextContent('150 g · o teu habitual');
    fireEvent.click(screen.getByRole('option', { name: /Arroz branco cozido/ }));
    expect(screen.getByLabelText('Gramas de Arroz branco cozido')).toHaveValue('150');
  });

  it('o que costuma comer nesta refeição aparece por cima, com um toque', async () => {
    const tipo = 'almoco';
    useAppStore.setState({
      meals: [1, 2].map((d) => ({ id: `m${d}`, date: ontem(d), meal_type: tipo, meal_items: [{ name: 'Aveia em flocos' }] })),
    });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/i }));
    const chips = screen.getByTestId('meal-habituals');
    expect(chips).toHaveTextContent('O que costumas comer ao almoço');
    fireEvent.click(screen.getByRole('button', { name: /\+ Aveia em flocos · 40 g/ }));
    expect(screen.getByLabelText('Gramas de Aveia em flocos')).toHaveValue('40');

    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'm9', meal_items: [] } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/i }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    // Vai com o nome da despensa: é por aí que o servidor o reconhece.
    expect(mocks.invoke.mock.calls[0][1].body.items).toEqual([{ name: 'Aveia em flocos', grams: 40 }]);
  });

  /* Pedido do Rui (2026-11-09): um alimento fora da despensa com 3 refeições também aparece, com as
     gramas da última vez, e entra como um alimento escrito; o que já está na lista sai das sugestões. */
  it('fora da despensa: «da última vez: X g», entra como escrito, e sai das sugestões depois de entrar', async () => {
    const tipo = 'almoco';
    useAppStore.setState({
      meals: [1, 2, 3].map((d) => ({ id: `m${d}`, date: ontem(d), meal_type: tipo, meal_items: [{ name: 'Salada de grão', quantity_grams: 180 + d }] })),
    });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Almoço$/i }));
    // A mais recente (ontem(1)) dá as gramas.
    fireEvent.click(within(screen.getByTestId('meal-habituals')).getByRole('button', { name: '+ Salada de grão · da última vez: 181 g' }));
    expect(screen.getByLabelText('Gramas de Salada de grão')).toHaveValue('181');
    expect(screen.queryByTestId('meal-habituals')).toBeNull();

    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'm9', meal_items: [] } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/i }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    expect(mocks.invoke.mock.calls[0][1].body).toMatchObject({ mode: 'manual', items: [{ name: 'Salada de grão', grams: 181 }] });
  });
});

describe('MealRegistration — refeição só com observações (decisão 15)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, meals: [] });
  });

  it('sem nada, o botão está desligado e a dica convida a escrever a refeição', () => {
    render(<MealRegistration onClose={onClose} />);
    expect(screen.getByRole('button', { name: /Guardar refeição/ })).toBeDisabled();
    expect(screen.getByText(/Escreve aqui o que comeste e eu trato do resto/)).toBeInTheDocument();
  });

  it('só com observações: liga o botão e manda o registo manual sem alimentos, com as notas', async () => {
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-9', meal_items: [] } }, error: null });
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: '2 ovos mexidos e um café' } });
    expect(screen.getByText(/Vou ler o que escreveste/)).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: /Guardar refeição/ });
    expect(btn).not.toBeDisabled();
    fireEvent.click(btn);
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fn, { body }] = mocks.invoke.mock.calls[0];
    expect(fn).toBe('analyze-meal');
    expect(body).toMatchObject({ mode: 'manual', items: [], notes: '2 ovos mexidos e um café' });
  });

  it('observações curtas demais não chegam', () => {
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: ' ab ' } });
    expect(screen.getByRole('button', { name: /Guardar refeição/ })).toBeDisabled();
  });
});

describe('MealRegistration — a refeição sugerida no plano', () => {
  const onClose = vi.fn();
  const today = new Date();
  const DAY = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const PLAN_ITEM = {
    id: 'd1', plan_id: 'p1', planned_date: DAY, kind: 'descanso', status: 'pendente', created_at: '2026-10-18T10:00:00Z',
    meal_macros: { kcal: 2200, items: [
      { tipo: 'pequeno-almoco', texto: '60 g de aveia e 170 g de skyr' },
      { tipo: 'almoco', texto: '150 g de frango, arroz e salada' },
      { tipo: 'jantar', texto: '150 g de peixe e legumes' },
      { tipo: 'lanche', texto: '1 iogurte e 1 peça de fruta' },
      { tipo: 'lanche-manha', texto: '1 banana' },
      { tipo: 'ceia', texto: '1 chá' },
    ] },
  };

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, meals: [], coachPlans: [{ id: 'p1', status: 'aceite' }], coachPlanItems: [PLAN_ITEM] });
  });

  afterEach(() => useAppStore.setState({ coachPlans: [], coachPlanItems: [] }));

  it('"Usar a sugestão" põe o texto nas observações e o tipo da refeição; a análise leva-o', async () => {
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-1', meal_items: [] } }, error: null });
    render(<MealRegistration onClose={onClose} />);
    const region = screen.getByRole('region', { name: 'Refeição do plano' });
    expect(within(region).getByText(/Sugeri-te esta refeição para hoje/)).toBeInTheDocument();
    fireEvent.click(within(region).getByRole('button', { name: /^Usar a sugestão/ }));
    expect(within(region).getByText(/A usar a sugestão/)).toBeInTheDocument();
    const notes = screen.getByPlaceholderText(/Detalhes que mudam os valores/);
    const tipo = within(region).getByText(/A usar a sugestão/).textContent.split(': ')[1];
    expect(tipo).toBeTruthy();
    expect(notes.value).not.toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Guardar refeição/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const { body } = mocks.invoke.mock.calls[0][1];
    expect(body.notes).toBe(notes.value);
  });

  it('"Comi outra coisa" deixa as observações como estavam e não deixa nada por gravar', () => {
    render(<MealRegistration onClose={onClose} />);
    const region = screen.getByRole('region', { name: 'Refeição do plano' });
    fireEvent.click(within(region).getByRole('button', { name: 'Comi outra coisa' }));
    expect(within(region).getByText(/Comeste outra coisa/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/).value).toBe('');
    expect(useAppStore.getState().navGuard).toBeNull();
  });

  it('"Mudar" tira o texto que a sugestão pôs; outra sugestão troca-o em vez de o juntar', () => {
    render(<MealRegistration onClose={onClose} />);
    const notes = screen.getByPlaceholderText(/Detalhes que mudam os valores/);
    fireEvent.change(notes, { target: { value: 'com pouco sal' } });
    const region = screen.getByRole('region', { name: 'Refeição do plano' });
    fireEvent.click(within(region).getAllByRole('button', { name: /^Usar a sugestão/ })[0]);
    const first = notes.value;
    expect(first.startsWith('com pouco sal\n')).toBe(true);
    fireEvent.click(within(region).getByRole('button', { name: 'Mudar' }));
    expect(notes.value).toBe('com pouco sal');
  });

  it('a editar não há banner', () => {
    useAppStore.setState({ meals: [{ id: 'm-edit', date: DAY, meal_type: 'jantar', notes: '', meal_items: [] }] });
    render(<MealRegistration onClose={onClose} mealIdToEdit="m-edit" />);
    expect(screen.queryByRole('region', { name: 'Refeição do plano' })).toBeNull();
  });

  it('as refeições já registadas hoje deixam de aparecer', () => {
    useAppStore.setState({ meals: ['pequeno-almoco', 'lanche-manha', 'almoco', 'lanche', 'jantar', 'ceia'].map((t, i) => ({ id: `m${i}`, date: DAY, meal_type: t, meal_items: [] })) });
    render(<MealRegistration onClose={onClose} />);
    expect(screen.queryByRole('region', { name: 'Refeição do plano' })).toBeNull();
  });
});

describe('MealRegistration — bug #100 (o mais recente primeiro; cursor no fim das gramas)', () => {
  it('caretToEnd põe o cursor no fim do campo das gramas', async () => {
    const { caretToEnd } = await import('../shared/registration/Field');
    const el = document.createElement('input');
    el.type = 'text';
    el.value = '150';
    document.body.appendChild(el);
    el.focus();
    const pos = [];
    el.setSelectionRange = function (a, b) { pos.push([this.type, a, b]); };
    vi.useFakeTimers();
    try {
      caretToEnd(el);
      vi.advanceTimersByTime(1);
      expect(pos).toEqual([['text', 3, 3]]);
    } finally {
      vi.useRealTimers();
      el.remove();
    }
  });
});

describe('MealRegistration — as gramas com decimais não se juntam (revisão do #100)', () => {
  it('as gramas seguem a regra dos outros campos: milhares, vírgula e o sinal (13.ª crítica)', async () => {
    const { numberFromText } = await import('../../utils/numberText');
    expect(['12,5', '1 200', '1.200', '-5', ''].map((t) => numberFromText('carga', t))).toEqual(['12.5', '1200', '1200', '-5', '']);
    expect(numberFromText('carga', '1,200')).toBeNull();
  });

  it('escrever ou colar «12,5» no campo das gramas fica 12,5 g, não 125', () => {
    render(<MealRegistration onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'Azeite' } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));
    const gramas = screen.getByLabelText('Gramas de Azeite');
    fireEvent.change(gramas, { target: { value: '12,5' } });
    expect(gramas).toHaveValue('12,5');
    expect(gramas).not.toHaveAttribute('data-problem');
    // Colado com a unidade: lê-se na mesma.
    fireEvent.change(gramas, { target: { value: '12,5 g' } });
    fireEvent.blur(gramas);
    expect(gramas).not.toHaveAttribute('aria-invalid');
    fireEvent.change(gramas, { target: { value: '-5' } });
    expect(gramas).toHaveAttribute('data-problem');
  });
});

/* #106 nas refeições (2026-11-07, pedido do Rui; dev-back 8aaa3eb9): com fotos, primeiro «Ler e
   preencher» — enche os alimentos e faz as perguntas (podem ser mais de 3) — e só depois se grava,
   com reviewed: true e os alimentos revistos. Mexer nas fotos ou nos escritos volta a pedir a leitura. */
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

  // 19.ª crítica, P2
  it('depois de ler, o botão diz «Ler outra vez»; reler tem «Anular», que repõe as gramas corrigidas', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    await readPhotos();
    expect(screen.getByRole('button', { name: 'Ler outra vez' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '250' } });
    await readPhotos();
    expect(screen.getByLabelText('Gramas de Tosta mista')).toHaveValue('120');
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(screen.getByLabelText('Gramas de Tosta mista')).toHaveValue('250'));
  });

  // 20.ª crítica, P2 7: juntar outra foto depois de ler e corrigir apagava tudo sem «Anular».
  it('juntar uma foto depois de ler tem «Anular»: sai a foto, voltam a leitura e as correções', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '250' } });
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Foto da refeição 2');
    expect(screen.queryByLabelText('Gramas de Tosta mista')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(screen.getByLabelText('Gramas de Tosta mista')).toHaveValue('250'));
    expect(screen.queryByAltText('Foto da refeição 2')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ler outra vez' })).toBeInTheDocument();
  });

  // A regra do ponto 7: depois de reler com a foto nova, «Anular» tira a foto mas não repõe a leitura antiga.
  it('juntar uma foto e reler: «Anular» tira a foto e pede nova leitura, sem a leitura antiga', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '250' } });
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Foto da refeição 2');
    const anular = await screen.findByRole('button', { name: 'Anular' });
    await readPhotos();
    fireEvent.click(anular);
    await waitFor(() => expect(screen.queryByAltText('Foto da refeição 2')).toBeNull());
    expect(screen.queryByLabelText('Gramas de Tosta mista')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ler e preencher' })).toBeInTheDocument();
  });

  // 20.ª crítica, P2 (a regra do ponto 7 na refeição): «Anular» de uma foto tirada, depois de reler, repunha a leitura antiga.
  it('tirar uma foto e reler: «Anular» repõe a foto por ler, sem a leitura antiga', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Foto da refeição 2');
    await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 2' }));
    const anular = await screen.findByRole('button', { name: 'Anular' });
    await readPhotos();
    fireEvent.click(anular);
    await screen.findByAltText('Foto da refeição 2');
    expect(screen.queryByDisplayValue('250')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ler e preencher' })).toBeInTheDocument();
  });

  /* Revisão do bloco B, dados e registos, 3: uma releitura que FALHOU contava como outra leitura, e o «Anular»
     deitava fora a leitura corrigida. Contam só as leituras com êxito. */
  it.each([
    ['sem rede', PREVIEW_FAILS],
    ['o limite do dia', { data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 }],
  ])('tirar uma foto e a releitura falha (%s): «Anular» repõe a foto e a leitura, com as correções', async (_n, falha) => {
    mocks.preview.mockResolvedValueOnce(PREVIEW_OK).mockResolvedValue(falha);
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Foto da refeição 2');
    await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 2' }));
    const anular = await screen.findByRole('button', { name: 'Anular' });
    await readPhotos();
    fireEvent.click(anular);
    await screen.findByAltText('Foto da refeição 2');
    await waitFor(() => expect(screen.getByLabelText('Gramas de Tosta mista')).toHaveValue('250'));
  });

  it('tirar uma foto sem reler: «Anular» repõe a foto e a leitura, com as correções', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(screen.getByLabelText('Gramas de Tosta mista')).toHaveValue('250'));
  });

  /* Revisão dos dados e registos: «Anular» com a releitura a meio. As gramas corrigidas voltavam, mas a leitura em
     curso acabava depois e substituía tudo. O «Anular» que repõe a leitura de antes cancela a que está a meio. */
  it('tirar uma foto, reler e «Anular» com a releitura a meio: ficam as correções, e a leitura que acaba não conta', async () => {
    mocks.preview.mockResolvedValueOnce(PREVIEW_OK);
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Foto da refeição 2');
    await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 2' }));
    const anular = await screen.findByRole('button', { name: 'Anular' });
    let acabar;
    mocks.preview.mockImplementationOnce(() => new Promise((r) => { acabar = r; }));
    const antes = mocks.preview.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ }));
    await waitFor(() => expect(mocks.preview.mock.calls.length).toBe(antes + 1));
    fireEvent.click(anular);
    await screen.findByAltText('Foto da refeição 2');
    await waitFor(() => expect(screen.getByLabelText('Gramas de Tosta mista')).toHaveValue('250'));
    await act(async () => { acabar(PREVIEW_OK); await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.getByLabelText('Gramas de Tosta mista')).toHaveValue('250');
    expect(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ })).not.toHaveAttribute('aria-busy');
  });

  it('reler e depois juntar uma foto: o «Anular» de reler sai, porque a leitura de antes já não é destas fotos', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    await readPhotos();
    await readPhotos();
    expect(await screen.findByText('Li as fotos outra vez.')).toBeInTheDocument();
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Foto da refeição 2');
    // Já, e não com waitFor: o aviso acaba sozinho aos 8 s, e a espera chegava lá.
    expect(screen.queryByText('Li as fotos outra vez.')).toBeNull();
  });

  it('tirar um alimento lido: as perguntas sobre ele saem, o foco vai para o «Tirar» seguinte e há «Anular»', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    await readPhotos();
    expect(screen.getByTestId('meal-read-questions')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Tosta mista' }));
    expect(screen.queryByLabelText('Gramas de Tosta mista')).toBeNull();
    expect(screen.queryByTestId('meal-read-questions')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tirar Sumo de laranja' })));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(screen.getByLabelText('Gramas de Tosta mista')).toBeInTheDocument());
    expect(screen.getByTestId('meal-read-questions')).toBeInTheDocument();
  });

  it('o rascunho guarda a leitura e as correções: ao recarregar, voltam', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    // As fotos do rascunho vivem em IndexedDB (não há no jsdom): aqui, num Map.
    const { draftMediaStore } = await import('../../utils/draftMediaPersistence');
    const mem = new Map();
    const spies = [
      vi.spyOn(draftMediaStore, 'load').mockImplementation(async (k) => mem.get(k)),
      vi.spyOn(draftMediaStore, 'save').mockImplementation(async (k, v) => { mem.set(k, v); }),
      vi.spyOn(draftMediaStore, 'remove').mockImplementation(async (k) => { mem.delete(k); }),
    ];
    const { unmount } = render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '250' } });
    await waitFor(() => {
      const raw = JSON.parse(localStorage.getItem('ironcoach:refeicao-rascunho:nova') || '{}');
      expect(raw.readState?.items?.[0]?.quantity_grams).toBe(250);
    }, { timeout: 2000 });
    unmount();
    render(<MealRegistration onClose={onClose} />);
    expect(await screen.findByLabelText('Gramas de Tosta mista')).toHaveValue('250');
    spies.forEach((sp) => sp.mockRestore());
  });

  // 19.ª crítica, P1
  it('as observações escritas depois de ler vão no pedido revisto, com a leitura', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-n' }, items: [] }, error: null });
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'sem açúcar' } });
    fireEvent.click(analyzeBtn());
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const { body } = mocks.invoke.mock.calls[0][1];
    expect(body.reviewed).toBe(true);
    expect(body.notes).toBe('sem açúcar');
  });

  it('um alimento escrito e não juntado trava o guardar, com a frase no campo', async () => {
    render(<MealRegistration onClose={onClose} />);
    addItem('Arroz', 150);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'ovo cozido' } });
    fireEvent.click(analyzeBtn());
    expect(screen.getByTestId('meal-food-error')).toHaveTextContent('Ainda não juntaste «ovo cozido»');
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByPlaceholderText(/peito de frango grelhado/));
  });

  it('com a lista vazia e um nome no campo, o botão diz o que falta em vez de pedir um alimento', async () => {
    render(<MealRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: 'arroz' } });
    expect(analyzeBtn()).toBeEnabled();
    fireEvent.click(analyzeBtn());
    expect(screen.getByTestId('meal-food-error')).toHaveTextContent('Ainda não juntaste «arroz»');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('só com fotos, o ✕ pergunta antes de sair', async () => {
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    fireEvent.click(screen.getByLabelText('Fechar'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sair sem guardar' })).toBeInTheDocument();
  });

  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.preview.mockReset();
    mocks.updateMeal.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, meals: [] });
  });

  /* A4-3 (contrato items_new, Backend c592f2f0/a5652c2a): juntar, mudar ou tirar um alimento escrito
     depois de ler já não deita a leitura fora; o que mudou vai em items_new, e items_written fica com os
     que a leitura tinha. */
  // 21.ª crítica, n.º 24: «Juntar ou mudar um escrito volta a pedir a leitura» era falso, e a frase vinha sem escritos lidos.
  // A leitura devolve o escrito na lista (o servidor junta os escritos à leitura).
  const PREVIEW_COM_PAO = { ...PREVIEW_OK, data: { ...PREVIEW_OK.data, items: [ITEM('Pão', 60, 160), ...PREVIEW_OK.data.items] } };
  it('com escritos que entraram na leitura: só «Os alimentos que escreveste já estão nesta lista.»', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_COM_PAO);
    render(<MealRegistration onClose={onClose} />);
    addItem('Pão', 60);
    await addPhoto();
    await readPhotos();
    expect(screen.getByText('Os alimentos que escreveste já estão nesta lista.')).toBeInTheDocument();
    expect(screen.queryByText(/volta a pedir a leitura/)).toBeNull();
  });
  // Revisão de ed380ec4: tirado o escrito da lista lida, a frase ficava.
  it('tirado da lista lida o alimento escrito, a frase sai', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_COM_PAO);
    render(<MealRegistration onClose={onClose} />);
    addItem('Pão', 60);
    await addPhoto();
    await readPhotos();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Pão' }));
    expect(screen.queryByText(/já estão nesta lista/)).toBeNull();
  });
  it('o contrário: escritos só depois de ler, a frase não aparece', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    addItem('Café', 50);
    expect(screen.getByTestId('meal-items')).toHaveTextContent('Juntado depois de ler · 1');
    expect(screen.queryByText(/já estão nesta lista/)).toBeNull();
  });

  it('A4-3: um alimento juntado, outro mudado e outro tirado depois de ler vão em items_new, sem reler', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    const pergunta = { id: 'qn1', item_id: 'it-cafe', question: 'O café tinha açúcar?', options: ['Sim', 'Não'], answer: null };
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-n', carol_questions: [pergunta] }, items: [{ id: 'it-cafe', name: 'Café' }], unapplied_question_ids: [] }, error: null });
    render(<MealRegistration onClose={onClose} />);
    addItem('Pão', 60);
    addItem('Queijo', 30);
    await addPhoto();
    await readPhotos();
    const leituras = mocks.preview.mock.calls.length;
    addItem('Café', 50);
    addItem('Bolo', 40);
    expect(screen.getByTestId('meal-items')).toHaveTextContent('Juntado depois de ler · 2');
    fireEvent.change(screen.getByLabelText('Gramas de Café'), { target: { value: '60' } });
    const bolo = screen.getByRole('group', { name: 'Bolo' });
    fireEvent.click(within(bolo).getAllByRole('button').at(-1));
    expect(screen.getByTestId('meal-read-items')).toBeInTheDocument();
    expect(screen.queryByText(/a leitura das fotos fica por refazer/)).toBeNull();
    expect(analyzeBtn()).toBeEnabled();
    fireEvent.click(analyzeBtn());
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const { body } = mocks.invoke.mock.calls[0][1];
    expect(mocks.preview.mock.calls.length).toBe(leituras);
    expect(body.reviewed).toBe(true);
    expect(body.items_new).toEqual([{ name: 'Café', grams: 60 }]);
    expect(body.items_written).toEqual([{ name: 'Pão', grams: 60 }, { name: 'Queijo', grams: 30 }]);
    expect(body.items.map((i) => i.name)).toEqual(['Tosta mista', 'Sumo de laranja']);
    // As perguntas da Carol sobre um alimento novo chegam na refeição, por responder.
    await waitFor(() => expect(useAppStore.getState().meals[0]?.carol_questions).toEqual([pergunta]));
  });

  // Revisão 2 da 19.ª, médio 4: tirar todos os lidos e escrever outro deixa guardar (o servidor estima-o).
  it('médio 4: sem lidos e com um escrito depois, guarda com items_new', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-n', carol_questions: [] }, items: [], unapplied_question_ids: [] }, error: null });
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Tosta mista' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Sumo de laranja' }));
    addItem('Café', 50);
    fireEvent.click(analyzeBtn());
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/pelo menos um alimento/)).toBeNull();
    expect(mocks.invoke.mock.calls[0][1].body.items_new).toEqual([{ name: 'Café', grams: 50 }]);
  });

  // 19.ª crítica, A4-9: a leitura bateu na quota; a barra já não promete «A análise vem logo a seguir».
  it('A4-9: leitura na quota do dia, sem a promessa da análise na barra', async () => {
    mocks.preview.mockResolvedValue({ data: null, error: 'Por hoje já chegámos ao limite. Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    expect(analyzeBtn()).toBeEnabled();
    expect(screen.queryByTestId('reg-analysis-note')).toBeNull();
  });

  it('A4-3: acima de 30 alimentos, contando os lidos, diz-se no campo e não se junta', async () => {
    const muitos = { ...PREVIEW_OK, data: { ...PREVIEW_OK.data, items: Array.from({ length: 29 }, (_, i) => ITEM(`Alimento ${i + 1}`, 50, 100)) } };
    mocks.preview.mockResolvedValue(muitos);
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    addItem('Café', 50);
    expect(screen.queryByTestId('meal-food-error')).toBeNull();
    addItem('Bolacha', 20);
    expect(screen.getByTestId('meal-food-error')).toHaveTextContent('No máximo 30 alimentos por refeição, contando os lidos das fotos.');
    expect(screen.getByPlaceholderText(/peito de frango grelhado/)).toHaveValue('Bolacha');
  });

  it('17.ª crítica (P2): tirar uma foto lida traz «Anular», que a repõe com a leitura', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    render(<ToastProvider><MealRegistration onClose={onClose} /></ToastProvider>);
    await addPhoto();
    await readPhotos();
    fireEvent.click(screen.getByRole('button', { name: /Remover foto 1/ }));
    expect(screen.queryByAltText('Foto da refeição 1')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    expect(await screen.findByAltText('Foto da refeição 1')).toBeInTheDocument();
    await waitFor(() => expect(analyzeBtn()).toBeEnabled());
  });

  it('gate: com fotos por ler, «Guardar refeição» fica desativado e a leitura está junto das fotos', async () => {
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    expect(analyzeBtn()).toBeDisabled();
    expect(screen.getByText(/Primeiro lê as fotos/)).toBeInTheDocument();
    expect(within(screen.getByTestId('meal-photos')).getByRole('button', { name: /Ler e preencher/ })).toBeEnabled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('a leitura preenche os alimentos e faz as perguntas (mais de 3); o pedido é um preview com fotos, escritos e notas', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    addItem('Iogurte natural', 150);
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'sem açúcar' } });
    await readPhotos();

    const [, { body }] = mocks.preview.mock.calls[0];
    expect(body).toMatchObject({ mode: 'preview', images: ['AAA'], mime_type: 'image/jpeg', items: [{ name: 'Iogurte natural', grams: 150 }], notes: 'sem açúcar' });
    const lidos = screen.getByTestId('meal-read-items');
    expect(within(lidos).getByText('Tosta mista')).toBeInTheDocument();
    expect(within(lidos).getByLabelText('Gramas de Tosta mista')).toHaveValue('120');
    expect(screen.queryByTestId('meal-items')).toBeNull(); // os escritos já vêm na lista lida
    const perguntas = screen.getByTestId('meal-read-questions');
    expect(within(perguntas).getAllByRole('group')).toHaveLength(4);
    expect(screen.getByTestId('meal-read-note')).toHaveTextContent('Li 2 alimentos. Revê as quantidades e responde ao que souberes antes de guardar.');
    expect(analyzeBtn()).toBeEnabled();
  });

  it('gravar com reviewed: os alimentos revistos, as respostas, os facts e os escritos — sem voltar a ler', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-r' }, items: [] }, error: null });
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    addItem('Iogurte natural', 150);
    await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '150' } });
    fireEvent.click(screen.getByRole('button', { name: /Tirar Sumo de laranja/ }));
    fireEvent.click(screen.getByRole('button', { name: '2 fatias (~40 g)' }));

    fireEvent.click(analyzeBtn());
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-meal');
    expect(body.mode).toBeUndefined();
    expect(body.reviewed).toBe(true);
    expect(body.client_request_id).toBeTruthy();
    expect(body.images).toEqual(['AAA']);
    // As gramas da leitura vão com cada alimento: a edição (120 → 150) e a resposta de quantidade
    // não se somam no servidor (revisão do 50f7dc88).
    expect(body.items).toEqual([{ ...ITEM('Tosta mista', 150, 260), preview_grams: 120 }]);
    expect(body.carol_questions).toHaveLength(4);
    expect(body.carol_questions[0]).toMatchObject({ id: 'q1', answer: '2 fatias (~40 g)' });
    expect(body.carol_questions[0].answered_at).toBeTruthy();
    expect(body.carol_questions[1]).toMatchObject({ id: 'q2', answer: null, answered_at: null });
    expect(body.facts).toEqual([{ topic: 'pão', value: 'de forma' }]);
    expect(body.items_written).toEqual([{ name: 'Iogurte natural', grams: 150 }]);
    expect(mocks.preview).toHaveBeenCalledTimes(1);
  });

  it('dev-back 33fccf8a: as respostas por aplicar (unapplied_question_ids) seguem para o Registo Guardado', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-u', carol_questions: [] }, items: [], unapplied_question_ids: ['q1'] }, error: null });
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    fireEvent.click(screen.getByRole('button', { name: '2 fatias (~40 g)' }));
    fireEvent.click(analyzeBtn());
    await dispensarConfirmacao();
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord?.unappliedQuestionIds).toEqual(['q1']));
  });

  it('gramas inválidas num alimento lido: não grava e diz qual', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    fireEvent.change(screen.getByLabelText('Gramas de Tosta mista'), { target: { value: '' } });
    fireEvent.click(analyzeBtn());
    expect(await screen.findAllByText(/Revê as gramas de «Tosta mista»/)).toHaveLength(2); // no campo e na barra
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('trocar as fotos depois da leitura volta a pedi-la; os escritos e as observações não', async () => {
    mocks.preview.mockResolvedValue(PREVIEW_OK);
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    expect(analyzeBtn()).toBeEnabled();

    // Um alimento escrito novo já não deita a leitura fora (A4-3): vai em items_new ao guardar.
    addItem('Café', null);
    expect(analyzeBtn()).toBeEnabled();
    expect(screen.getByTestId('meal-read-items')).toBeInTheDocument();

    // 19.ª crítica, P1: as observações escritas depois de ler já não deitam a leitura fora (o ecrã convida
    // a escrevê-las); vão no pedido ao guardar.
    const leiturasAntes = mocks.preview.mock.calls.length;
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'sem açúcar' } });
    expect(analyzeBtn()).toBeEnabled();
    expect(screen.getByTestId('meal-read-items')).toBeInTheDocument();
    expect(mocks.preview.mock.calls.length).toBe(leiturasAntes);

    // Tirar a foto e pôr outra (o mesmo número): volta a pedir.
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto 1' }));
    await addPhoto();
    expect(analyzeBtn()).toBeDisabled();
    expect(screen.queryByTestId('meal-read-questions')).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('leitura falhada: diz porquê, abre o gravar, e grava pelo caminho de antes (a Carol lê ao gravar)', async () => {
    // 18.ª crítica: num 5xx, a frase é a da app, não a do servidor.
    mocks.preview.mockResolvedValue({ data: null, error: 'Internal error', serverText: 'Internal error', status: 502, isNetwork: false });
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-f' }, items: [] }, error: null });
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    expect(screen.getByTestId('meal-read-note')).toHaveTextContent('Não consegui ler as fotos agora. Podes tentar outra vez, ou guardar assim');
    expect(screen.queryByTestId('meal-read-items')).toBeNull();
    expect(analyzeBtn()).toBeEnabled();

    fireEvent.click(analyzeBtn());
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const { body } = mocks.invoke.mock.calls[0][1];
    expect(body.reviewed).toBeUndefined();
    expect(body.carol_questions).toBeUndefined();
    expect(body.images).toEqual(['AAA']);
  });

  it('a rede a falhar na leitura nunca mostra «Edge Function»', async () => {
    mocks.preview.mockResolvedValue({ data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true });
    render(<MealRegistration onClose={onClose} />);
    await addPhoto();
    await readPhotos();
    expect(screen.getByTestId('meal-read-note')).toHaveTextContent(/^A ligação falhou\./);
    expect(screen.queryByText(/Edge Function/)).toBeNull();
  });

  it('sem fotos, a gravação manual não muda (sem leitura)', async () => {
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-m' } }, error: null });
    render(<MealRegistration onClose={onClose} />);
    addItem('Banana', 120);
    expect(screen.queryByRole('button', { name: /Ler e preencher/ })).toBeNull();
    fireEvent.click(analyzeBtn());
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body.mode).toBe('manual');
    expect(mocks.preview).not.toHaveBeenCalled();
  });
});

// 19.ª crítica, P2: «Guardar e sair» com fotos por ler, ou a ler, deixava o diálogo aberto, calado.
describe('MealRegistration — «Guardar e sair» com fotos por ler', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.preview.mockReset();
    useAppStore.setState({ profile: PROFILE, meals: [] });
  });
  it('fecha o diálogo, começa a ler e diz que primeiro lê as fotos', async () => {
    let acabar;
    mocks.preview.mockReturnValue(new Promise((r) => { acabar = r; }));
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><MealRegistration onClose={vi.fn()} /></ToastProvider>);
    await addPhoto();
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull());
    expect(screen.getByText('Primeiro leio as fotos. Depois revês e guardas.')).toBeInTheDocument();
    expect(mocks.preview).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).not.toHaveBeenCalled();
    await act(async () => { acabar(PREVIEW_FAILS); });
    await waitFor(() => expect(screen.queryByText('Primeiro leio as fotos. Depois revês e guardas.')).toBeNull());
  });
});

/* Revisão do bloco A: «Guardar e sair» gravava a dobrar (o aviso ficava por cima da confirmação, com os botões
   ativos). */
describe('MealRegistration — «Guardar e sair» grava uma vez só', () => {
  const addItem = (name, grams) => {
    fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: name } });
    if (grams != null) fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: String(grams) } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i }));
  };
  const gravacoes = () => mocks.invoke.mock.calls.length;
  beforeEach(() => {
    localStorage.clear(); mocks.invoke.mockReset(); mocks.preview.mockReset();
    useAppStore.setState({ profile: PROFILE, meals: [], activeTab: 'nutricao', navGuard: null });
    mocks.invoke.mockResolvedValue({ data: { meal: { id: 'meal-1' } }, error: null });
  });

  it('dois toques seguidos em «Guardar e sair»: um só pedido', async () => {
    render(<MealRegistration onClose={vi.fn()} />);
    addItem('Arroz', 100);
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    const b = await screen.findByRole('button', { name: 'Guardar e sair' });
    fireEvent.click(b);
    fireEvent.click(b);
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    expect(gravacoes()).toBe(1);
  });

  it('gravado, o aviso sai; com a confirmação à vista, nenhum guardar volta a enviar', async () => {
    render(<MealRegistration onClose={vi.fn()} />);
    addItem('Arroz', 100);
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    const deNovo = screen.queryByRole('button', { name: 'Guardar e sair' });
    if (deNovo) fireEvent.click(deNovo);
    const barra = screen.queryAllByRole('button', { name: /Guardar refeição/ }).at(-1);
    if (barra) fireEvent.click(barra);
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(deNovo).toBeNull();
    expect(gravacoes()).toBe(1);
  });

  /* Acertos do «Guardar e sair», 1: uma exceção depois de a trava fechar prendia-o. */
  const pedidos = () => mocks.invoke.mock.calls.map((c) => c[1]?.body?.client_request_id);
  it('rebentou depois de gravada: «Tentar de novo» volta a enviar, com o mesmo pedido', async () => {
    primeiro.falha = 1;
    render(<MealRegistration onClose={vi.fn()} />);
    addItem('Arroz', 100);
    fireEvent.click(screen.getAllByRole('button', { name: /Guardar refeição/ }).at(-1));
    fireEvent.click(await screen.findByRole('button', { name: /Tentar (de novo|outra vez)/ }, { timeout: 3000 }));
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    const ids = pedidos();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });
  it('rebentou depois de gravada: o ✕ volta a perguntar, e «Guardar e sair» envia o mesmo pedido', async () => {
    primeiro.falha = 1;
    render(<MealRegistration onClose={vi.fn()} />);
    addItem('Arroz', 100);
    fireEvent.click(screen.getAllByRole('button', { name: /Guardar refeição/ }).at(-1));
    await screen.findByRole('button', { name: /Tentar (de novo|outra vez)/ }, { timeout: 3000 });
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    const ids = pedidos();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  /* Revisão da navegação, 4 (f71e54ba): aberta pelo «+» d'O plano, guardar deixava O plano por cima do Calendário. */
  it("aberta a partir d'O plano, guardar leva ao Calendário; O plano não volta por cima", async () => {
    useAppStore.setState({ openCreationMode: 'meal', runRegistrationReturn: { openCreationMode: 'plano', editingRaceId: null }, activeTab: 'dashboard' });
    try {
      render(<MealRegistration onClose={(o) => useAppStore.getState().closeCreationV2(o)} />);
      addItem('Arroz', 100);
      fireEvent.click(screen.getAllByRole('button', { name: /Guardar refeição/ }).at(-1));
      await dispensarConfirmacao({ timeout: 3000 });
      await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
      expect(useAppStore.getState().openCreationMode).toBeNull();
    } finally { useAppStore.setState({ openCreationMode: null, runRegistrationReturn: null }); }
  });
  it("o caminho contrário: aberta a partir d'O plano, fechar sem mexer volta a O plano", () => {
    useAppStore.setState({ openCreationMode: 'meal', runRegistrationReturn: { openCreationMode: 'plano', editingRaceId: null }, activeTab: 'dashboard' });
    try {
      render(<MealRegistration onClose={(o) => useAppStore.getState().closeCreationV2(o)} />);
      fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
      expect(useAppStore.getState().openCreationMode).toBe('plano');
    } finally { useAppStore.setState({ openCreationMode: null, runRegistrationReturn: null }); }
  });

  it('a saída para outro separador chega ao destino depois de gravar', async () => {
    render(<MealRegistration onClose={vi.fn()} />);
    addItem('Arroz', 100);
    act(() => { useAppStore.getState().setActiveTab('perfil'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await dispensarConfirmacao({ timeout: 3000 });
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('perfil'));
    expect(gravacoes()).toBe(1);
  });
});
