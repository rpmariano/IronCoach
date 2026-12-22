import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from '@testing-library/react';
import PremiumModal from './PremiumModal';
import BadgeRing from './BadgeRing';
import { setDesignV2 } from '../../utils/designV2';
import ExperienceLevelHelp from './ExperienceLevelHelp';
import RunTrainingTypeHelp from './RunTrainingTypeHelp';
import UnsavedChangesModal from './UnsavedChangesModal';

/* Lote 2 do v2 (2026-12-07): as folhas de ajuda e o aviso de sair sem gravar. Secções planas (sem
   cartões dentro da persiana), sem maiúsculas forçadas, a ajuda com alvo de 44 px, e os botões a
   dizer o que fazem. */

const semCaixas = (el) => {
  // Nenhum elemento com contorno arredondado (o cartão de vidro de antes) dentro do corpo.
  const caixas = [...el.querySelectorAll('[class*="rounded"][class*="border"]')];
  expect(caixas).toHaveLength(0);
  expect(el.innerHTML).not.toMatch(/uppercase|tracking-|shadow-sm/);
};

describe('ExperienceLevelHelp no v2', () => {
  it('a ajuda é um botão do v2 junto à etiqueta, e a persiana é plana', () => {
    render(<ExperienceLevelHelp label="Nível como corredor" fieldId="n">{<select id="n" />}</ExperienceLevelHelp>);
    expect(screen.getByText('Nível como corredor')).toHaveClass('v2-fol-label');
    const ajuda = screen.getByRole('button', { name: 'O que significa cada nível?' });
    expect(ajuda).toHaveClass('v2-fol-help');
    fireEvent.click(ajuda);
    expect(screen.getByText('Nível de corredor')).toBeInTheDocument();
    semCaixas(screen.getByTestId('experience-level-help'));
  });
});

describe('RunTrainingTypeHelp no v2', () => {
  it('os grupos em frase, sem maiúsculas, as linhas planas e sem inglês nas descrições', () => {
    render(<RunTrainingTypeHelp label="Tipo de treino" fieldId="t">{<select id="t" />}</RunTrainingTypeHelp>);
    fireEvent.click(screen.getByRole('button', { name: 'O que significa cada tipo de treino?' }));
    expect(screen.getByText('Tipos de treino')).toBeInTheDocument();
    const corpo = screen.getByTestId('run-training-type-help');
    expect(within(corpo).getByText('Corrida solta (base)')).toBeInTheDocument();
    semCaixas(corpo);
    expect(corpo.textContent).not.toMatch(/Easy Run|T-Pace|footwork|Endurance/);
  });
});

describe('UnsavedChangesModal no v2', () => {
  it('«Gravar e sair» é o primário, «Sair sem gravar» o destrutivo discreto', () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    const onCancel = vi.fn();
    render(<UnsavedChangesModal isOpen onSaveAndLeave={onSave} onDiscardAndLeave={onDiscard} onCancel={onCancel} />);
    const gravar = screen.getByRole('button', { name: 'Guardar e sair' });
    const sair = screen.getByRole('button', { name: 'Sair sem guardar' });
    expect(gravar).toHaveClass('v2-fol-btn');
    expect(gravar).not.toHaveClass('is-quiet');
    expect(sair).toHaveClass('v2-fol-btn', 'is-danger-quiet');
    fireEvent.click(sair);
    expect(onDiscard).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('com o que falta: sem «Gravar e sair», diz o que falta e fica «Continuar»', () => {
    render(<UnsavedChangesModal isOpen missing="Para guardar, falta o tempo." onSaveAndLeave={vi.fn()} onDiscardAndLeave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull();
    expect(screen.getByTestId('unsaved-missing')).toHaveTextContent('Para guardar, falta o tempo.');
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeInTheDocument();
  });

  it('a gravar, o primário diz que está a guardar e os três ficam parados', () => {
    render(<UnsavedChangesModal isOpen isSaving onSaveAndLeave={vi.fn()} onDiscardAndLeave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'A guardar…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Sair sem guardar' })).toBeDisabled();
  });
});

describe('PremiumModal e BadgeRing no v2: tokens, sem branco translúcido, vidro, sombra nem brilho', () => {
  afterEach(() => act(() => setDesignV2(false)));

  it('o ícone do cabeçalho e o botão de fechar são por tokens', () => {
    act(() => setDesignV2(true));
    render(<PremiumModal isOpen onClose={vi.fn()} title="Atenção" theme="warning" icon={(p) => <svg style={p.style} />}>x</PremiumModal>);
    const dialog = screen.getByRole('dialog');
    const icone = within(dialog).getByTestId('premium-modal-icon');
    expect(icone.className).not.toMatch(/white|blur|shadow/);
    const fechar = within(dialog).getByRole('button', { name: 'Fechar' });
    expect(fechar.innerHTML).not.toMatch(/white/);
    expect(document.body.innerHTML).not.toMatch(/backdrop-blur/);
  });

  it('o anel ganho não tem brilho e a pista é o filete do tema', () => {
    const { container } = render(<BadgeRing badge={{ key: 'k', cor: 'run', state: 'won', ring: 1, centro: '94' }} />);
    expect(container.innerHTML).not.toMatch(/drop-shadow|rgba/);
    expect(container.querySelector('circle').getAttribute('stroke')).toBe('var(--v2-rule)');
    expect(screen.getByText('94')).toHaveClass('v2-num');
  });
});
