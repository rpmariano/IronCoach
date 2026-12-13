import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { setDesignV2 } from '../../utils/designV2';
import { semTravessao } from '../../utils/noDash';
import { ToastProvider, useToast } from './ToastProvider';
import ConfirmDeleteModal from './ConfirmDeleteModal';
import CarolActions from './CarolActions';
import RunCardV2 from '../Run/RunCardV2';
import CoachMemoryCard from '../Perfil/CoachMemoryCard';
import { useAppStore } from '../../store';

/* Os menores da 10.ª crítica. O CSS lê-se do ficheiro: o jsdom não faz layout. */
const css = (f) => readFileSync(resolve(__dirname, '../../styles', f), 'utf8');
const regra = (texto, seletor) => texto.slice(texto.indexOf(`${seletor} {`)).split('}')[0];

beforeEach(() => act(() => setDesignV2(true)));
afterEach(() => act(() => setDesignV2(false)));

describe('sem dois «:» seguidos numa frase', () => {
  it('o percurso desconhecido, no hub da prova', () => {
    expect(semTravessao('Não conheço o percurso desta prova: os ritmos são para terreno plano — nas subidas desacelera.'))
      .toBe('Não conheço o percurso desta prova: os ritmos são para terreno plano; nas subidas desacelera.');
  });
  it('uma frase sem dois pontos fica como estava; cada frase conta a sua', () => {
    expect(semTravessao('Hoje: descanso. Amanhã — 8 km — fácil.')).toBe('Hoje: descanso. Amanhã: 8 km; fácil.');
    expect(semTravessao(null)).toBeNull();
  });
});

describe('«Confirmar eliminação» diz o que se elimina', () => {
  it('o título pergunta pelo registo', () => {
    render(<ConfirmDeleteModal isOpen onClose={() => {}} onConfirm={() => {}} confirmLabel="Eliminar corrida" message="m" />);
    expect(screen.getByRole('dialog', { name: 'Eliminar corrida?' })).toBeInTheDocument();
  });
});

describe('«Percebi» e «Agora não» dizem o que fazem', () => {
  it('no nome de cada botão', () => {
    render(<CarolActions understood={{ onClick: vi.fn() }} snooze={{ onClick: vi.fn() }} />);
    expect(screen.getByRole('button', { name: 'Percebi, tirar este aviso de vez' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Agora não, volta amanhã/ })).toBeInTheDocument();
  });
});

describe('o aviso com «Anular» não tapa o título', () => {
  const Botoes = () => {
    const { showToast } = useToast();
    return (
      <>
        <button type="button" onClick={() => showToast('Guardado.')}>simples</button>
        <button type="button" onClick={() => showToast('Corrida eliminada.', { action: { label: 'Anular', onClick: () => {} } })}>anular</button>
      </>
    );
  };
  it('vai para baixo; um aviso simples fica em cima', () => {
    const { container } = render(<ToastProvider><Botoes /></ToastProvider>);
    fireEvent.click(screen.getByText('simples'));
    expect(container.querySelector('.toast-container')).not.toHaveClass('has-action');
    fireEvent.click(screen.getByText('anular'));
    expect(container.querySelector('.toast-container')).toHaveClass('has-action');
    const folha = css('../components/shared/Toast.css');
    expect(regra(folha, '.toast-container.has-action')).toMatch(/top: auto;[^}]*bottom: calc\(var\(--nav-h/);
  });
});

describe('«Ver tudo» e «Editar» no cartão da corrida', () => {
  it('o aria-controls só aponta para os detalhes quando eles existem', () => {
    const run = { id: 'r1', date: '2026-12-01', distance_km: 8, duration_seconds: 2400, details: {} };
    const props = { run, details: {}, chips: [], toggleExpand: vi.fn(), setShowDeleteConfirm: vi.fn(), onEdit: vi.fn() };
    const { rerender } = render(<ToastProvider><RunCardV2 {...props} expanded={false} /></ToastProvider>);
    expect(screen.getByRole('button', { name: 'Ver detalhes da corrida' })).not.toHaveAttribute('aria-controls');
    rerender(<ToastProvider><RunCardV2 {...props} expanded /></ToastProvider>);
    const id = screen.getByRole('button', { name: 'Fechar detalhes da corrida' }).getAttribute('aria-controls');
    expect(document.getElementById(id)).not.toBeNull();
  });
  it('as ações de texto têm 44 px de largura mínima', () => {
    expect(css('v2-components.css')).toMatch(/\.v2-act \{ min-height: 44px; min-width: 44px;/);
  });
});

describe('contornos e cheios', () => {
  it('«Período» tem o contorno dos controlos e «Adicionar exercício» não leva a cor do ginásio', () => {
    expect(regra(css('v2-evolucao.css'), '.v2-evo-select select')).toContain('1px solid var(--v2-ctl-bd)');
    const add = regra(css('v2-armario.css'), '.v2-arm-add');
    expect(add).not.toContain('--gym');
    expect(add).toContain('1px solid var(--v2-ctl-bd)');
  });
});

describe('a memória da Carol no Perfil', () => {
  it('a caixa de escrever tem nome e o «Guardar» desativado diz porquê', () => {
    useAppStore.setState({ coachNotes: [{ id: 'n1', note: 'Corro de manhã', category: 'outro', source: 'athlete' }], reloadCoachNotes: vi.fn() });
    render(<ToastProvider><CoachMemoryCard /></ToastProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Acrescentar um facto/ }));
    expect(screen.getByRole('textbox', { name: 'Nota da memória' })).toBeInTheDocument();
    const guardar = screen.getByRole('button', { name: 'Guardar' });
    expect(guardar).toBeDisabled();
    expect(guardar).toHaveAccessibleDescription('Escreve a nota para a guardares.');
    fireEvent.change(screen.getByRole('textbox', { name: 'Nota da memória' }), { target: { value: 'Sem glúten' } });
    expect(guardar).toBeEnabled();
    expect(guardar).not.toHaveAccessibleDescription();
  });
});
