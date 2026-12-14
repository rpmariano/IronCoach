import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';

/* O registo corporal v2 começa pelo print, como a Nova corrida e o Ginásio (#120): a criar, só a
   área dos prints e «Preencher à mão»; um print, um rascunho ou esse botão abrem o formulário; a
   editar, abre logo. As secções são planas, sem círculos numerados. */

vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('../../utils/bodyGoal', () => ({ bodyGoalMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), compress: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: () => ({ update: () => ({ eq: () => Promise.resolve({ error: null }) }) }) },
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));
vi.mock('../../lib/image', () => ({
  compressImage: (...args) => mocks.compress(...args),
}));

const { useAppStore } = await import('../../store');
const { default: BodyRegistration } = await import('./BodyRegistration');

const selectPhoto = async () => {
  const input = document.querySelector('input[type="file"]');
  await fireEvent.change(input, { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } });
  await screen.findByAltText('Print 1');
};
const sectionTitles = () => [...document.querySelectorAll('h2')].map((h) => h.textContent.trim());

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset();
  mocks.compress.mockReset();
  mocks.compress.mockImplementation(() => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }));
  useAppStore.setState({ profile: { id: 'user-1' }, bodyAssessments: [] });
});

describe('Corpo v2 — começa pelo print', () => {
  it('a criar, só a área dos prints e «Preencher à mão»; tocar abre o formulário com os prints à cabeça', () => {
    render(<BodyRegistration onClose={() => {}} />);
    expect(screen.getByTestId('body-reg-shot')).toBeInTheDocument();
    expect(screen.getByText('Prints da balança')).toBeInTheDocument();
    expect(screen.queryByText('Quando')).toBeNull();
    expect(screen.queryByText('Outras medidas')).toBeNull();
    // Sem prints, o «Analisar» da barra não grava uma avaliação vazia.
    expect(screen.getByRole('button', { name: /Guardar avaliação/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' }));
    expect(screen.queryByTestId('body-reg-manual')).toBeNull();
    expect(screen.queryByTestId('body-reg-shot')).toBeNull();
    expect(sectionTitles()).toEqual(['Prints da balança', 'Peso', 'Quando', 'Outras medidas', 'Condições e observações']);
    // Vazio, o botão está inativo e diz porquê; com um valor, abre (8.ª crítica, P2).
    expect(screen.getByRole('button', { name: /Guardar avaliação/ })).toBeDisabled();
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent('Escreve pelo menos um valor');
    fireEvent.change(screen.getByLabelText(/^Peso/), { target: { value: '70.5' } });
    expect(screen.getByRole('button', { name: /Guardar avaliação/ })).toBeEnabled();
  });

  it('juntar um print na área tracejada abre o formulário com o «Ler os prints e preencher»', async () => {
    render(<BodyRegistration onClose={() => {}} />);
    await selectPhoto();
    expect(screen.getByText('Outras medidas')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ler os prints e preencher' })).toBeInTheDocument();
  });

  it('ler os prints com sucesso preenche o formulário', async () => {
    render(<BodyRegistration onClose={() => {}} />);
    await selectPhoto();
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { metrics: { weight_kg: 72.4 } } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler os prints e preencher' }));
    await waitFor(() => expect(screen.getByLabelText('Peso (kg)')).toHaveValue('72,4'));
    expect(mocks.invoke.mock.calls[0][1].body.mode).toBe('preview');
  });

  it('com um rascunho, abre logo o formulário (a app recarregou a meio)', () => {
    window.localStorage.setItem('ironcoach:avaliacao-rascunho:nova', JSON.stringify({ metrics: { weight_kg: '78.5' } }));
    render(<BodyRegistration onClose={() => {}} />);
    expect(screen.queryByTestId('body-reg-manual')).toBeNull();
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('78,5');
  });

  it('a editar, vai direto ao formulário, sem prints nem «Preencher à mão»', () => {
    const a = { id: 'a-1', date: '2026-01-08', assessment_time: '07:30:00', weight_kg: 78.5 };
    useAppStore.setState({ bodyAssessments: [a], loadInitialData: vi.fn().mockResolvedValue() });
    render(<BodyRegistration onClose={() => {}} assessmentIdToEdit="a-1" />);
    expect(screen.queryByTestId('body-reg-manual')).toBeNull();
    expect(screen.queryByText('Prints da balança')).toBeNull();
    expect(sectionTitles()).toEqual(['Peso', 'Quando', 'Outras medidas', 'Condições e observações']);
  });

  // 10.ª crítica, P2: um esqueleto para os quatro registos, com os passos numerados e «opcional».
  it('os passos numerados da Corrida e do Ginásio, e os números em .v2-num', () => {
    render(<BodyRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('body-reg-manual'));
    expect([...document.querySelectorAll('.v2-regsh-step')].map((n) => n.textContent)).toEqual(['1', '2', '3', '4', '5']);
    expect(document.querySelectorAll('.v2-sh-optional')).toHaveLength(3);
    expect(screen.getByLabelText('Peso (kg)')).toHaveClass('v2-num');
  });

  it('«Outras medidas» fechado por omissão; com valores, aberto', () => {
    const { unmount } = render(<BodyRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('body-reg-manual'));
    const abrir = screen.getByRole('button', { name: 'Juntar outras medidas' });
    expect(abrir).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText(/Massa gorda|Gordura/)).toBeNull();
    fireEvent.click(abrir);
    expect(screen.getAllByLabelText(/Massa gorda|Gordura/).length).toBeGreaterThan(0);
    unmount();
    useAppStore.setState({ bodyAssessments: [{ id: 'a-1', date: '2026-01-08', assessment_time: '07:30:00', weight_kg: 78.5, body_fat_pct: 18 }], loadInitialData: vi.fn().mockResolvedValue() });
    render(<BodyRegistration onClose={() => {}} assessmentIdToEdit="a-1" />);
    expect(screen.getByTestId('body-reg-others')).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('Corpo v2 — um print que não abre', () => {
  it('mostra um erro na primeira fase, em vez de ficar calado', async () => {
    mocks.compress.mockRejectedValueOnce(new Error('heic'));
    render(<BodyRegistration onClose={() => {}} />);
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['x'], 'p.heic', { type: 'image/heic' })] } });
    expect(await screen.findByText('Não consegui abrir esta imagem. Tenta outra.')).toBeInTheDocument();
    expect(screen.getByTestId('body-reg-shot')).toBeInTheDocument();
  });
});
