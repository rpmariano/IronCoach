import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ExerciseEditor, { exerciseSummary } from './ExerciseEditor';
import { lockerIndex, newExercise, newSet } from '../../../utils/gymSets';

function Harness({ initial = [], lockerRows = [] }) {
  const [exercises, setExercises] = useState(initial);
  return (
    <>
      <ExerciseEditor exercises={exercises} onChange={setExercises} locker={lockerIndex(lockerRows)} lockerRows={lockerRows} />
      <pre data-testid="state">{JSON.stringify(exercises)}</pre>
    </>
  );
}
const abrir = (nome) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^(?:Concluído:\\s*)?${nome}`), expanded: false }));
const state = () => JSON.parse(screen.getByTestId('state').textContent);
// O editor é só v2: os campos opcionais vazios fecham-se num «Detalhes»; o resto vive no ⋯.
const detalhes = () => fireEvent.click(screen.getByRole('button', { name: /^Detalhes/ }));
// O objetivo vive na persiana «Como se faz» (2026-12-23): abre-a e, se pedido, a caixa do objetivo.
const comoSeFaz = (nome) => fireEvent.click(screen.getByRole('button', { name: `Como se faz: ${nome}` }));
const objetivo = (nome) => {
  comoSeFaz(nome);
  fireEvent.click(screen.getByRole('button', { name: /^(Alterar|Escrever)$/ }));
  return screen.getByLabelText(`Objetivo, ${nome}`);
};
const menu = (nome, item) => {
  fireEvent.click(screen.getByRole('button', { name: `Mais opções, ${nome}` }));
  fireEvent.click(screen.getByRole('button', { name: item }));
};

const LOCKER = [{ id: 'l1', name: 'Leg Press', name_key: 'leg press', category: 'Pernas Inferiores', block_type: 'forca', last_weight: 100, last_reps: 10 },
  { id: 'l2', name: 'Remo', name_key: 'remo', category: 'Cardio', block_type: 'cardio', cardio_fields: ['duration', 'distance'] }];

describe('ExerciseEditor', () => {
  it('sem exercícios mostra o estado vazio e deixa adicionar', () => {
    render(<Harness />);
    expect(screen.getByText('Sem exercícios ainda.')).toBeTruthy();
    fireEvent.click(screen.getByText('Adicionar exercício'));
    expect(state()).toHaveLength(1);
    expect(state()[0].type).toBe('forca');
  });

  it('bug #69: um exercício novo entra no TOPO da lista, não no fundo', () => {
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca' })]} lockerRows={LOCKER} />);
    fireEvent.click(screen.getByText('Adicionar exercício'));
    expect(state().map(e => e.name)).toEqual(['', 'Prensa']);
    // Da biblioteca também: o último a entrar fica por cima.
    fireEvent.click(screen.getByRole('button', { name: /Da biblioteca/ }));
    fireEvent.click(screen.getByRole('button', { name: /Leg Press/ }));
    expect(state().map(e => e.name)).toEqual(['Leg Press', '', 'Prensa']);
  });

  it('#91: − / + nas reps (1 em 1) e no peso (2,5 em 2,5 kg), com alvos de 44 px, e continua a escrever-se', () => {
    render(<Harness initial={[newExercise({ name: 'Leg Press', type: 'forca' })]} lockerRows={LOCKER} />);
    abrir('Leg Press');
    fireEvent.click(screen.getByRole('button', { name: /^Mais 1 repetição da série 1/ }));
    expect(state()[0].sets[0].reps).toBe('11'); // a sugestão da última vez (10) + 1
    fireEvent.click(screen.getByRole('button', { name: /^Menos 1 repetição da série 1/ }));
    expect(state()[0].sets[0].reps).toBe('10');
    fireEvent.click(screen.getByRole('button', { name: /^Mais 2,5 kg da série 1/ }));
    expect(state()[0].sets[0].weight).toBe('102.5');
    fireEvent.click(screen.getByRole('button', { name: /^Menos 2,5 kg da série 1/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Menos 2,5 kg da série 1/ }));
    expect(state()[0].sets[0].weight).toBe('97.5');
    for (const b of screen.getAllByRole('button', { name: /^(Mais|Menos) \d/ })) expect(b).toHaveClass('v2-btn', 'is-sm', 'is-sq'); // 44×44 pelo conjunto fechado (lote 7)
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '8' } });
    expect(state()[0].sets[0].reps).toBe('8');
  });

  it('#91: os exercícios vêm colapsados, com o nome e o resumo na linha; tocar abre e fecha', () => {
    const ex = newExercise({ name: 'Leg Press', type: 'forca', sets: [{ ...newSet(), reps: '12', weight: '40' }, { ...newSet(), reps: '12', weight: '40' }, { ...newSet(), reps: '10', weight: '45' }] });
    render(<Harness initial={[ex]} />);
    const bloco = screen.getByTestId('exercicio-bloco');
    expect(bloco).toHaveAttribute('data-open', 'false');
    expect(screen.getByTestId('exercicio-resumo')).toHaveTextContent('3 séries × 10–12 reps × 40–45 kg');
    expect(screen.queryByRole('button', { name: /^Série 1 de Leg Press feita$/ })).toBeNull();
    abrir('Leg Press');
    expect(bloco).toHaveAttribute('data-open', 'true');
    expect(screen.getByRole('button', { name: /^Série 1 de Leg Press feita$/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Leg Press/, expanded: true }));
    expect(bloco).toHaveAttribute('data-open', 'false');
  });

  it('exerciseSummary: valores iguais, alvo do plano e cardio', () => {
    expect(exerciseSummary(newExercise({ name: 'A', type: 'forca', sets: [{ ...newSet(), reps: '12', weight: '40' }, { ...newSet(), reps: '12', weight: '40' }] }))).toBe('2 séries × 12 reps × 40 kg');
    expect(exerciseSummary(newExercise({ name: 'B', type: 'forca', sets: [{ ...newSet(), plan: { reps: '10' } }] }))).toBe('1 série × 10 reps');
    expect(exerciseSummary(newExercise({ name: 'C', type: 'cardio', sets: [{ ...newSet(), durationMin: '20', distance: '2' }] }))).toBe('20 min · 2 km');
  });

  // Revisão do bloco B, pequenos: o cardio com várias linhas mostrava só a primeira.
  it('exerciseSummary: cardio com várias linhas soma-as (o escrito, ou o alvo do plano)', () => {
    expect(exerciseSummary(newExercise({ name: 'D', type: 'cardio', sets: [{ ...newSet(), durationMin: '20', distance: '2' }, { ...newSet(), durationMin: '10', distance: '1,5' }] }))).toBe('30 min · 3,5 km');
    expect(exerciseSummary(newExercise({ name: 'E', type: 'cardio', sets: [{ ...newSet(), durationMin: '20' }, { ...newSet(), plan: { durationMin: '5' } }] }))).toBe('25 min');
  });

  it('#92: «Adicionar exercício» abre o novo e põe o foco no nome dele, à vista', () => {
    vi.useFakeTimers();
    const rolar = vi.fn();
    vi.stubGlobal('matchMedia', () => ({ matches: false })); // sem movimento reduzido
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = rolar;
    try {
      render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca' })]} />);
      fireEvent.click(screen.getByText('Adicionar exercício'));
      const campo = screen.getAllByLabelText('Nome do exercício')[0];
      expect(campo).toHaveValue('');
      expect(document.activeElement).toBe(campo);
      expect(screen.getAllByTestId('exercicio-bloco')[0]).toHaveAttribute('data-open', 'true');
      expect(screen.getAllByTestId('exercicio-bloco')[1]).toHaveAttribute('data-open', 'false');
      vi.advanceTimersByTime(400);
      expect(rolar).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
    } finally {
      vi.unstubAllGlobals();
      Element.prototype.scrollIntoView = orig;
      vi.useRealTimers();
    }
  });

  it('#92: ao focar qualquer caixa de texto, fica à vista (centrada) quando o teclado abre', () => {
    vi.useFakeTimers();
    const rolar = vi.fn();
    vi.stubGlobal('matchMedia', () => ({ matches: false })); // sem movimento reduzido
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = rolar;
    try {
      render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca' })]} />);
      abrir('Prensa');
      detalhes();
      fireEvent.focus(screen.getByLabelText(/^Afinação da máquina, Prensa/));
      vi.advanceTimersByTime(400);
      expect(rolar).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
    } finally {
      vi.unstubAllGlobals();
      Element.prototype.scrollIntoView = orig;
      vi.useRealTimers();
    }
  });

  it('#93: objetivo e afinação são caixas de texto com etiqueta (quebram a linha, sem scroll lateral)', () => {
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca', goal: 'descida controlada em 3 segundos, pausa de 1 s em baixo e subida rápida' })]} />);
    abrir('Prensa');
    detalhes();
    expect(screen.getByLabelText(/^Afinação da máquina, Prensa/).tagName).toBe('TEXTAREA');
    expect(objetivo('Prensa').tagName).toBe('TEXTAREA');
  });

  it('nome, objetivo, reps e kg', () => {
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca' })]} />);
    abrir('Prensa');
    fireEvent.change(objetivo('Prensa'), { target: { value: 'descida em 3 s' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText(/^Peso da série 1 \(kg\),/), { target: { value: '85' } });
    expect(state()[0]).toMatchObject({ goal: 'descida em 3 s', sets: [{ reps: '12', weight: '85' }] });
  });

  it('o ✓ de uma série vazia usa a última vez do Armário; desmarcar não apaga', () => {
    render(<Harness initial={[newExercise({ name: 'Leg Press', type: 'forca' })]} lockerRows={LOCKER} />);
    abrir('Leg Press');
    expect(screen.getByText('da última vez: 100 kg × 10')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Série 1 de .* feita$/ }));
    expect(state()[0].sets[0]).toMatchObject({ done: true, reps: '10', weight: '100' });
    fireEvent.click(screen.getByRole('button', { name: /^Série 1 de .* feita$/ }));
    expect(state()[0].sets[0]).toMatchObject({ done: false, reps: '10', weight: '100' });
  });

  it('trocar para cardio mostra os campos do exercício e "+ voltas"', () => {
    render(<Harness initial={[newExercise({ name: 'Remo', type: 'forca', sets: [newSet()] })]} />);
    abrir('Remo');
    menu('Remo', 'Mudar para cardio');
    expect(screen.getByLabelText('Tempo (min), Remo')).toBeTruthy();
    expect(screen.getByLabelText('Distância (m), Remo')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '+ voltas' }));
    expect(screen.getByLabelText('Voltas, Remo')).toBeTruthy();
  });

  it('remover exercício e série', () => {
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca', sets: [newSet(), newSet()] })]} />);
    abrir('Prensa');
    fireEvent.click(screen.getByLabelText(/^Remover série 2 /));
    expect(state()[0].sets).toHaveLength(1);
    menu('Prensa', 'Eliminar Prensa');
    expect(state()).toHaveLength(0);
  });

  it('o Armário: procura, filtra e junta', () => {
    render(<Harness lockerRows={LOCKER} />);
    fireEvent.click(screen.getByRole('button', { name: /Da biblioteca/ }));
    fireEvent.change(screen.getByLabelText('Procurar na biblioteca'), { target: { value: 'leg' } });
    expect(screen.queryByRole('button', { name: /^Remo/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Leg Press/ }));
    expect(state()[0]).toMatchObject({ name: 'Leg Press', type: 'forca' });
    expect(state()[0].sets).toHaveLength(3);
  });

  it('o Armário vazio explica como se enche', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /Da biblioteca/ }));
    expect(screen.getByText(/A biblioteca enche-se sozinha/)).toBeTruthy();
  });

  it('afinação (decisão 10): mostra a do Armário e só vai no registo se a mudar', () => {
    const LOCKER2 = [{ id: 'l1', name: 'Leg Press', name_key: 'leg press', category: 'Pernas', block_type: 'forca', last_weight: 100, last_reps: 10, machine_settings: 'banco furo 3' }];
    render(<Harness initial={[newExercise({ name: 'Leg Press', type: 'forca' })]} lockerRows={LOCKER2} />);
    const campo = screen.getByLabelText(/^Afinação da máquina, Leg Press/);
    expect(campo).toHaveValue('banco furo 3');
    expect(state()[0].machineSettings).toBeUndefined();
    fireEvent.change(campo, { target: { value: 'banco furo 5' } });
    expect(state()[0].machineSettings).toBe('banco furo 5');
  });

  it('objetivo qualitativo (decisão 9): o "Cumpriste?" confirma-se com um toque e desfaz-se', () => {
    render(<Harness initial={[newExercise({ name: 'Supino', type: 'forca', goal: 'descida em 3 s' })]} />);
    abrir('Supino');
    // Fora do ecrã do exercício: só na persiana.
    expect(screen.queryByText('Cumpriste o objetivo?')).toBeNull();
    comoSeFaz('Supino');
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));
    expect(state()[0].goalMet).toBe(true);
    expect(screen.getByRole('button', { name: 'Sim' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Não' }));
    expect(state()[0].goalMet).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Não' }));
    expect(state()[0].goalMet).toBe(null);
  });

  it('objetivo mensurável ou sem objetivo: não pergunta', () => {
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca', goal: 'chegar às 12 reps' }), newExercise({ name: 'Remo sentado', type: 'forca' })]} />);
    abrir('Prensa');
    comoSeFaz('Prensa');
    expect(screen.getByText('chegar às 12 reps')).toBeInTheDocument();
    expect(screen.queryByText('Cumpriste o objetivo?')).toBeNull();
  });

  // 20.ª crítica, P2: com duas linhas, o editor só mostrava a primeira; a segunda seguia sem se ver.
  it('cardio com duas linhas: as duas veem-se, corrigem-se e tiram-se', () => {
    const ex = newExercise({ name: 'Remo', type: 'cardio', fields: ['duration', 'distance'], sets: [{ ...newSet(), durationMin: '10', distance: '5' }, { ...newSet(), durationMin: '20', distance: '10' }] });
    render(<Harness initial={[ex]} />);
    abrir('Remo');
    expect(screen.getByLabelText('Tempo (min), série 1, Remo')).toHaveValue('10');
    expect(screen.getByLabelText('Tempo (min), série 2, Remo')).toHaveValue('20');
    fireEvent.change(screen.getByLabelText(/^Distância \((km|m)\), série 2, Remo$/), { target: { value: '9' } });
    expect(state()[0].sets.map((x) => x.distance)).toEqual(['5', '9']);
    fireEvent.click(screen.getByRole('button', { name: 'Remover série 1 de Remo' }));
    expect(state()[0].sets.map((x) => x.durationMin)).toEqual(['20']);
    // Com uma só linha, como sempre: sem «Série 1» nem «Remover».
    expect(screen.getByLabelText('Tempo (min), Remo')).toHaveValue('20');
    expect(screen.queryByRole('button', { name: /^Remover série/ })).toBeNull();
  });

  it('afinação: no cardio não há campo', () => {
    render(<Harness initial={[newExercise({ name: 'Remo', type: 'cardio', sets: [newSet()] })]} />);
    expect(screen.queryByLabelText(/Afinação da máquina/)).toBeNull();
  });
});

describe('ExerciseEditor — stepper sem valores absurdos', () => {
  const abrirEx = (nome) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^(?:Concluído:\\s*)?${nome}`), expanded: false }));
  it('«−» sem valor nem sugestão não faz nada (não grava 0)', () => {
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca' })]} />);
    abrirEx('Prensa');
    fireEvent.click(screen.getByRole('button', { name: /^Menos 1 repetição da série 1/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Menos 2,5 kg da série 1/ }));
    expect(state()[0].sets[0]).toMatchObject({ reps: '', weight: '' });
  });
  it('descer até 0 limpa o campo; «-5» não passa a 5 (13.ª crítica)', () => {
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca', sets: [{ ...newSet(), reps: '1', weight: '2.5' }] })]} />);
    abrirEx('Prensa');
    fireEvent.click(screen.getByRole('button', { name: /^Menos 1 repetição da série 1/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Menos 2,5 kg da série 1/ }));
    expect(state()[0].sets[0]).toMatchObject({ reps: '', weight: '' });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '-5' } });
    expect(state()[0].sets[0].reps).toBe('-5');
    const kg = screen.getByLabelText(/^Peso da série 1 \(kg\),/);
    fireEvent.change(kg, { target: { value: '-62,5' } });
    expect(state()[0].sets[0].weight).toBe('-62.5');
    fireEvent.change(kg, { target: { value: '1.200' } });
    expect(state()[0].sets[0].weight).toBe('1200');
  });
});

describe('ExerciseEditor — um aberto de cada vez e séries feitas (#95, #108)', () => {
  it('abrir um exercício fecha o outro; o aberto e o concluído marcam-se no bloco', () => {
    const feito = newExercise({ name: 'Supino', type: 'forca', sets: [{ ...newSet(), reps: '10', weight: '50', done: true }] });
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca' }), feito]} />);
    const [prensa, supino] = screen.getAllByTestId('exercicio-bloco');
    expect(supino).toHaveAttribute('data-concluido', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^Prensa/, expanded: false }));
    expect(prensa).toHaveAttribute('data-open', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^Concluído: ?Supino/, expanded: false }));
    expect(prensa).toHaveAttribute('data-open', 'false');
    expect(supino).toHaveAttribute('data-open', 'true');
    // A série feita é uma linha verde com os valores.
    expect(screen.getByTestId('serie-feita')).toHaveTextContent('Série 1 · 10 reps × 50 kg');
  });
});

describe('ExerciseEditor — o foco depois do ✓', () => {
  it('marcar o ✓ fecha a série e o foco fica no ✓ da linha verde; desmarcar volta ao ✓ dos campos', () => {
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca', sets: [{ ...newSet(), reps: '10', weight: '50' }] })]} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prensa/, expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Série 1 de Prensa feita' }));
    expect(screen.getByTestId('serie-feita')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Série 1 de Prensa feita' }));
    fireEvent.click(screen.getByRole('button', { name: 'Série 1 de Prensa feita' }));
    expect(screen.queryByTestId('serie-feita')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Série 1 de Prensa feita' }));
  });
});

/* #118 (2026-11-10, o Rui: «No hollow não são 30 reps mas sim segundos»). */
describe('ExerciseEditor — isométricos em segundos (#118)', () => {
  it('o hollow vem em «Segundos» (5 em 5); pode trocar para reps', () => {
    render(<Harness initial={[newExercise({ name: 'Hollow hold', sets: [newSet()] })]} />);
    abrir('Hollow hold');
    const campo = screen.getByLabelText('Segundos da série 1, Hollow hold');
    fireEvent.change(campo, { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mais 5 segundos da série 1, Hollow hold' }));
    expect(state()[0].sets[0].reps).toBe('35');
    expect(screen.getByText(/1 série × 35 s/)).toBeTruthy();
    menu('Hollow hold', 'Contar em repetições');
    expect(state()[0].repUnit).toBe('reps');
    expect(screen.getByLabelText('Repetições da série 1, Hollow hold')).toBeTruthy();
  });

  it('um exercício de força normal vem em reps, e pode passar a segundos', () => {
    render(<Harness initial={[newExercise({ name: 'Supino', sets: [newSet()] })]} />);
    abrir('Supino');
    expect(screen.getByLabelText('Repetições da série 1, Supino')).toBeTruthy();
    menu('Supino', 'Contar em segundos');
    expect(state()[0].repUnit).toBe('s');
    expect(screen.getByLabelText('Segundos da série 1, Supino')).toBeTruthy();
  });
});

// 19.ª crítica: juntar uma série leva o foco ao campo dela; remover leva-o ao «Remover» da vizinha, ou a «Série».
describe('o foco nas séries', () => {
  it('juntar vai às reps da série nova; remover vai à vizinha e, sem séries, a «Série»', async () => {
    render(<Harness initial={[newExercise({ name: 'Leg Press', type: 'forca' })]} />);
    abrir('Leg Press');
    fireEvent.click(screen.getByTestId('exed-add-set'));
    const n = state()[0].sets.length;
    await new Promise((r) => setTimeout(r, 5));
    expect(document.activeElement?.id).toBe(`gs-reps-${state()[0].sets[n - 1].key}`);
    fireEvent.click(screen.getByRole('button', { name: `Remover série ${n} de Leg Press` }));
    await new Promise((r) => setTimeout(r, 5));
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`Remover série ${n - 1} de Leg Press`);
    for (let i = n - 1; i >= 1; i -= 1) fireEvent.click(screen.getByRole('button', { name: `Remover série ${i} de Leg Press` }));
    await new Promise((r) => setTimeout(r, 5));
    expect(screen.getByTestId('exed-add-set')).toHaveFocus();
  });
});

describe('o foco ao eliminar um exercício', () => {
  it('vai ao vizinho; sem nenhum, a «Adicionar exercício»', async () => {
    render(<Harness initial={[newExercise({ name: 'Prensa', type: 'forca' }), newExercise({ name: 'Remo', type: 'forca' })]} />);
    abrir('Prensa');
    menu('Prensa', 'Eliminar Prensa');
    await new Promise((r) => setTimeout(r, 5));
    expect(document.activeElement?.textContent).toMatch(/Remo/);
    abrir('Remo');
    menu('Remo', 'Eliminar Remo');
    await new Promise((r) => setTimeout(r, 5));
    expect(screen.getByTestId('exed-add')).toHaveFocus();
  });
});
