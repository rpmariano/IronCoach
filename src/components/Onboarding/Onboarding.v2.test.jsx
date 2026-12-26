import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import Onboarding from './Onboarding';
import { StepFecho, StepAlertas, StepMemorias } from './OnboardingSteps';

vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn(() => ({ select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) })) },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

/* O lote 2 da migração v2: o arranque passa às peças do v2 (.v2-arr-*, .v2-btn). Os passos, os
   dados e o que fica gravado são os mesmos (Onboarding.test.jsx). */
function seed() {
  localStorage.clear();
  useAppStore.setState({
    profile: { id: 'user-v2' },
    session: { user: { id: 'user-v2' } },
    coachNotes: [], raceEvents: [],
    activeTab: 'home', openCreationMode: null, racePrefill: null, onboardingOpen: false,
  });
}

const clicar = (nome) => fireEvent.click(screen.getByRole('button', { name: nome }));

/* Nada de cores fixas nem maiúsculas forçadas nos estilos inline do que está no ecrã. */
function semCoresFixas(root) {
  for (const el of root.querySelectorAll('[style]')) {
    const st = el.getAttribute('style');
    expect(st).not.toMatch(/rgba?\(|#[0-9a-fA-F]{3,8}\b|gradient|uppercase|box-shadow/);
  }
}

describe('Onboarding no Design v2', () => {
  beforeEach(seed);

  it('o primeiro passo: o botão do v2 e a saída secundária', () => {
    render(<ToastProvider><Onboarding /></ToastProvider>);
    const raiz = screen.getByTestId('onboarding');
    expect(raiz).toHaveClass('v2-arr-onb');
    expect(screen.getByRole('button', { name: 'Vamos a isso' })).toHaveClass('v2-btn');
    expect(screen.getByRole('button', { name: 'Já uso a app noutro dispositivo' })).toHaveClass('v2-arr-link');
    semCoresFixas(raiz);
  });

  it('a barra de progresso e o contador em Barlow, a Carol sem maiúsculas', () => {
    render(<ToastProvider><Onboarding /></ToastProvider>);
    clicar('Vamos a isso');
    const barra = screen.getByRole('progressbar');
    expect(barra).toHaveClass('v2-arr-prog');
    expect(barra.querySelectorAll('.is-done')).toHaveLength(1);
    expect(screen.getByText('1/7')).toHaveClass('v2-num');
    expect(screen.getByText('Carol')).not.toHaveAttribute('style');
    expect(screen.getByLabelText(/Como te chamo/)).toHaveClass('v2-arr-ctl');
    // O sexo por indicar não é um travessão.
    expect(screen.getByRole('option', { name: 'Por indicar' })).toBeInTheDocument();
    semCoresFixas(screen.getByTestId('onboarding'));
  });

  it('as opções do objetivo são botões do v2 com aria-pressed', () => {
    render(<ToastProvider><Onboarding /></ToastProvider>);
    clicar('Vamos a isso');
    clicar('Continuar');
    const opcao = screen.getByRole('button', { name: /Preparar uma prova/ });
    expect(opcao).toHaveClass('v2-arr-opt', 'is-race');
    fireEvent.click(opcao);
    expect(opcao).toHaveAttribute('aria-pressed', 'true');
    semCoresFixas(screen.getByTestId('onboarding'));
  });
});

describe('Os passos do arranque no Design v2', () => {
  beforeEach(seed);

  it('memórias: as categorias em frase, a lista num painel só', () => {
    const set = vi.fn();
    const draft = { coach_notes_list: [{ category: 'limitacao_fisica', note: 'Joelho direito' }] };
    const { container } = render(<StepMemorias draft={draft} set={set} />);
    for (const nome of ['Horários e dias', 'Lesões e doenças', 'Rotina e vida', 'Preferência de treino']) {
      expect(screen.getByRole('button', { name: nome })).toHaveClass('v2-arr-chip');
    }
    expect(screen.getByText('Escrever nova memória')).toBeInTheDocument();
    const lista = screen.getByTestId('onboarding-memorias-lista');
    expect(lista.querySelector('ul.v2-arr-rows')).not.toBeNull();
    const remover = screen.getByRole('button', { name: 'Remover memória: Joelho direito' });
    expect(remover).toHaveClass('v2-arr-del');
    fireEvent.click(remover);
    expect(set).toHaveBeenCalledWith('coach_notes_list', []);
    semCoresFixas(container);
  });

  it('alertas: os interruptores do v2, com o estado no aria-checked', () => {
    const set = vi.fn();
    const draft = { carol_push_enabled: true, carol_welcome_enabled: false, water_reminder_enabled: false };
    const { container } = render(<StepAlertas draft={draft} set={set} />);
    const push = screen.getByRole('switch', { name: 'Notificações da Carol' });
    expect(push).toHaveClass('v2-arr-switch');
    expect(push).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Boas-vindas' })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(push);
    expect(set).toHaveBeenCalledWith('carol_push_enabled', false);
    semCoresFixas(container);
  });

  it('fecho: os títulos das secções em frase e o resumo num painel', () => {
    const resumo = [{ label: 'Nome', value: 'Rui' }, { label: 'À mesa', value: 'Como de tudo' }];
    const { container } = render(<StepFecho titulo="Está feito." resumo={resumo} semanas={null} raceName="" />);
    // Ainda nada está guardado no fecho (21.ª crítica, n.º 50): «O que vou guardar», não «O que ficou registado».
    expect(screen.getByText('O que vou guardar')).toHaveClass('v2-arr-sec');
    expect(screen.queryByText('O que ficou registado')).toBeNull();
    expect(screen.getByText('Onde me encontras')).toHaveClass('v2-arr-sec');
    expect(screen.getByTestId('onboarding-resumo')).toHaveClass('v2-arr-rows');
    semCoresFixas(container);
  });

  it('fecho com prova: as semanas sem cores fixas', () => {
    const { container } = render(<StepFecho titulo="Está feito." resumo={[]} semanas={4} raceName="Meia de Lisboa" />);
    const semanas = screen.getByTestId('onboarding-semanas');
    expect(semanas.querySelectorAll('.v2-arr-week')).toHaveLength(4);
    expect(semanas).toHaveAccessibleName('4 semanas até à prova Meia de Lisboa'); // 16.ª crítica, P3
    expect(semanas.querySelector('.v2-arr-week-race')).not.toBeNull();
    semCoresFixas(container);
  });
});
