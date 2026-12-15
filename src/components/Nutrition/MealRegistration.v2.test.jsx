import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/* v2 (como o ginásio, #120): o registo de refeição começa pelas fotos do prato, com «Preencher à mão»
   por baixo. A leitura das fotos (mesmo falhada), o rascunho e a edição vão direto ao formulário,
   em secções planas e sem números. */

vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), compress: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: () => ({}) },
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));
vi.mock('../../lib/image', () => ({
  compressImage: (...args) => mocks.compress(...args),
}));

const { useAppStore } = await import('../../store');
const { default: MealRegistration } = await import('./MealRegistration');

const selectPhoto = async () => {
  const input = document.querySelector('input[type="file"]');
  await fireEvent.change(input, { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } });
  await screen.findByAltText('Foto da refeição 1');
};
const titles = () => [...document.querySelectorAll('h2')].map((h) => h.textContent.trim()).join(' | ');

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset();
  mocks.compress.mockReset();
  mocks.compress.mockImplementation(() => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }));
  useAppStore.setState({ profile: { id: 'user-1' }, session: null, meals: [], coachPlans: [], coachPlanItems: [] });
});

describe('Refeição v2 — começa pelas fotos', () => {
  it('a criar, só as fotos e «Preencher à mão»; tocar abre o formulário com as fotos à cabeça', () => {
    render(<MealRegistration onClose={() => {}} />);
    expect(screen.getByText('Fotos da refeição')).toBeInTheDocument();
    expect(screen.getByTestId('meal-reg-shot')).toBeInTheDocument();
    expect(screen.getByText('Tirar foto')).toBeInTheDocument();
    expect(screen.getByText('Da galeria')).toBeInTheDocument();
    expect(screen.queryByText('Que refeição')).toBeNull();
    expect(screen.queryByText('O que comeste')).toBeNull();
    // Sem fotos, o «Analisar» da barra não grava uma refeição vazia.
    expect(screen.getByRole('button', { name: /Guardar refeição/ })).toBeDisabled();

    fireEvent.click(screen.getByTestId('meal-reg-manual'));
    expect(screen.queryByRole('button', { name: 'Preencher à mão' })).toBeNull();
    const t = titles();
    expect(t.indexOf('Fotos da refeição')).toBeGreaterThanOrEqual(0);
    expect(t.indexOf('Fotos da refeição')).toBeLessThan(t.indexOf('Que refeição'));
    expect(t.indexOf('Que refeição')).toBeLessThan(t.indexOf('O que comeste'));
    expect(t.indexOf('O que comeste')).toBeLessThan(t.indexOf('Observações'));
  });

  // 10.ª crítica, P2: os passos numerados são os mesmos dos quatro registos.
  it('os passos numerados e «opcional», como na Corrida e no Ginásio', () => {
    render(<MealRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('meal-reg-manual'));
    expect([...document.querySelectorAll('.v2-regsh-step')].map((n) => n.textContent)).toEqual(['1', '2', '3', '4']);
  });

  it('com uma foto por ler, continua no passo das fotos, com «Ler e preencher»', async () => {
    render(<MealRegistration onClose={() => {}} />);
    await selectPhoto();
    expect(within(screen.getByTestId('meal-photos')).getByRole('button', { name: /Ler e preencher/ })).toBeEnabled();
    expect(screen.queryByText('Que refeição')).toBeNull();
    expect(screen.getByRole('button', { name: 'Preencher à mão' })).toBeInTheDocument();
  });

  it('ler as fotos com sucesso abre o formulário com o que a Carol leu', async () => {
    render(<MealRegistration onClose={() => {}} />);
    await selectPhoto();
    mocks.invoke.mockResolvedValueOnce({ data: { items: [{ name: 'arroz', quantity_grams: 150, calories_per_100g: 130 }] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText('Que refeição');
    expect(mocks.invoke.mock.calls[0][1].body.mode).toBe('preview');
    expect(screen.getByTestId('meal-read-items')).toHaveTextContent('arroz');
    expect(screen.queryByRole('button', { name: 'Preencher à mão' })).toBeNull();
    expect(screen.getByRole('button', { name: /Guardar refeição/ })).toBeEnabled();
  });

  it('uma leitura que falha também abre o formulário (grava-se assim), com a nota à vista', async () => {
    render(<MealRegistration onClose={() => {}} />);
    await selectPhoto();
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'Não consegui ler as fotos.', serverText: 'Não consegui ler as fotos.', status: 502 });
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText('Que refeição');
    expect(screen.getByTestId('meal-read-note')).toHaveTextContent(/guardar assim/);
    expect(screen.getByRole('button', { name: /Guardar refeição/ })).toBeEnabled();
  });

  it('com um rascunho, abre logo o formulário (a app recarregou a meio)', () => {
    window.localStorage.setItem('ironcoach:refeicao-rascunho:nova', JSON.stringify({ notes: 'dois ovos mexidos' }));
    render(<MealRegistration onClose={() => {}} />);
    expect(screen.getByText('Que refeição')).toBeInTheDocument();
    expect(screen.queryByTestId('meal-reg-manual')).toBeNull();
  });

  it('a editar, vai direto ao formulário, sem fotos nem «Preencher à mão»', () => {
    useAppStore.setState({ meals: [{ id: 'm1', date: '2026-12-01', meal_type: 'almoco', meal_time: '13:00:00', notes: '', meal_items: [{ id: 'i1', name: 'arroz', quantity_grams: 150 }] }] });
    render(<MealRegistration onClose={() => {}} mealIdToEdit="m1" />);
    expect(screen.getByText('Que refeição')).toBeInTheDocument();
    expect(screen.queryByTestId('meal-photos')).toBeNull();
    expect(screen.queryByTestId('meal-reg-manual')).toBeNull();
  });
});

describe('Refeição v2 — tipo de refeição em fichas', () => {
  it('as fichas são botões de 44 px com aria-pressed; tocar troca a escolhida', () => {
    render(<MealRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('meal-reg-manual'));
    const group = screen.getByRole('group', { name: 'Tipo de refeição' });
    const chips = within(group).getAllByRole('button');
    expect(chips.map((c) => c.textContent)).toEqual(['Pequeno-almoço', 'Lanche da manhã', 'Almoço', 'Lanche', 'Jantar', 'Ceia']);
    chips.forEach((c) => expect(c).toHaveClass('v2-btn', 'is-quiet', 'is-sm')); // lote 7: o conjunto fechado
    fireEvent.click(within(group).getByRole('button', { name: 'Jantar' }));
    expect(within(group).getByRole('button', { name: 'Jantar' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getAllByRole('button', { pressed: true })).toHaveLength(1);
  });
});

describe('Refeição v2 — só tokens', () => {
  it('sem cores fixas nem tintas brancas do Tailwind no registo', async () => {
    const { container } = render(<MealRegistration onClose={() => {}} />);
    await selectPhoto();
    fireEvent.click(screen.getByTestId('meal-reg-manual'));
    const html = container.innerHTML;
    expect(html).not.toMatch(/bg-white|text-white|border-white|text-slate|text-zinc|bg-black/);
    await waitFor(() => expect(screen.getByText('O que comeste')).toBeInTheDocument());
  });
});

describe('Refeição v2 — respostas na primeira fase', () => {
  afterEach(() => vi.useRealTimers());

  it('uma foto que não abre (HEIC, por exemplo) mostra um erro, em vez de ficar calada', async () => {
    mocks.compress.mockRejectedValueOnce(new Error('heic'));
    render(<MealRegistration onClose={() => {}} />);
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['x'], 'p.heic', { type: 'image/heic' })] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Não consegui abrir esta foto. Tenta outra.');
    expect(screen.getByTestId('meal-reg-shot')).toBeInTheDocument();
  });

  it('«Comi outra coisa» na sugestão do plano abre o formulário, sem nada por gravar', () => {
    // O tipo de refeição por omissão vem da hora (12:00–15:00 é o almoço) e o banner só mostra
    // a sugestão desse tipo: o relógio fica nas 13:00 locais, seja qual for o fuso.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 20, 13, 0));
    const DAY = '2026-10-20';
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite' }],
      coachPlanItems: [{ id: 'd1', plan_id: 'p1', planned_date: DAY, kind: 'descanso', status: 'pendente', created_at: '2026-10-18T10:00:00Z',
        meal_macros: { kcal: 2200, items: [{ tipo: 'almoco', texto: '150 g de frango, arroz e salada' }] } }],
    });
    render(<MealRegistration onClose={() => {}} />);
    expect(screen.queryByText('Que refeição')).toBeNull();
    const region = screen.getByRole('region', { name: 'Refeição do plano' });
    fireEvent.click(within(region).getByRole('button', { name: 'Comi outra coisa' }));
    expect(screen.getByText('Que refeição')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/).value).toBe('');
    expect(useAppStore.getState().navGuard).toBeNull();
  });
});

/* 15.ª crítica, P1: o cartão com overflow-hidden prendia o cabeçalho fixo a ele (tapava o passo 1 e o ×
   saía de vista ao rolar). Nenhum antepassado do cabeçalho pode cortar com overflow: hidden. */
describe('Refeição v2 — o cabeçalho fixo', () => {
  it('nenhum antepassado do cabeçalho tem overflow-hidden', async () => {
    const { setDesignV2 } = await import('../../utils/designV2');
    setDesignV2(true);
    render(<MealRegistration onClose={() => {}} />);
    let p = screen.getByTestId('reg-head-sticky').parentElement;
    while (p) { expect(p.className || '').not.toMatch(/\boverflow-hidden\b/); p = p.parentElement; }
    setDesignV2(false);
  });
});
