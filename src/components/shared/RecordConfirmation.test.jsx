import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import React from 'react';
import RecordConfirmation, { DUR_FIRST_IN, DUR_CONFIRM_EXIT_FIRST, DUR_CONFIRM_AUTO_CLOSE } from './RecordConfirmation';
import { useAppStore } from '../../store';

/* "Registo confirmado" — animação 6 de `IronCoach - Animacoes.dc.html`:
   impulso elástico de 420 ms, sai aos 900 ms e devolve o atleta ao seu
   caminho. Com prefers-reduced-motion o check aparece e sai aos 120 ms. */

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  vi.useRealTimers();
  window.matchMedia = originalMatchMedia;
});

describe('RecordConfirmation', () => {
  beforeEach(() => {
    window.matchMedia = () => ({ matches: false });
  });

  it('mostra o check e a etiqueta do registo, anunciado a leitores de ecrã', () => {
    render(<RecordConfirmation label="Corrida registada" onDone={() => {}} />);
    const overlay = screen.getByTestId('record-confirmation');
    expect(overlay).toBeInTheDocument();
    // Passou a diálogo: já não se anuncia e passa — espera por uma ação.
    expect(overlay).toHaveAttribute('role', 'dialog');
    expect(overlay).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Corrida registada')).toBeInTheDocument();
  });

  it('o check tem a classe do impulso elástico; no v2, sem o halo e num painel só', () => {
    const { container } = render(<RecordConfirmation onDone={() => {}} />);
    expect(container.querySelector('.record-confirm-check')).not.toBeNull();
    expect(container.querySelector('.record-confirm-label')).not.toBeNull();
    // Design v2 (lote 2): sem brilho (o halo) nem desfoque; o painel do v2 com o botão do v2.
    expect(container.querySelector('.record-confirm-halo')).toBeNull();
    expect(screen.getByTestId('record-confirmation-panel')).toHaveClass('v2-mom-panel');
    expect(screen.getByTestId('record-confirmation').getAttribute('style')).not.toMatch(/blur/);
    expect(screen.getByTestId('record-confirmation-close')).toHaveClass('v2-mom-btn');
  });

  it('na prova, o visto e o botão são da prova (âmbar)', () => {
    const { container } = render(<RecordConfirmation label="Meia concluída" tone="race" onDone={() => {}} />);
    expect(container.querySelector('.v2-mom-check')).toHaveClass('is-race');
    expect(screen.getByTestId('record-confirmation-close')).toHaveClass('v2-mom-btn', 'is-race');
  });

  /* Bug #49 (2026-10-02): «a mensagem de conclusão 3 seg depois». O visto
     simples volta a sair sozinho, mas aos 3 s — os 900 ms de antes de
     2026-09-21 não davam para o ler. Os parabéns continuam à espera. */
  it('o visto simples sai sozinho aos 3 s, uma vez só', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation label="Treino registado" onDone={onDone} />);

    act(() => { vi.advanceTimersByTime(DUR_CONFIRM_AUTO_CLOSE - 1); });
    expect(onDone).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(onDone).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(60000); });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('o "Continuar" antes dos 3 s não faz o temporizador chamar outra vez', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation onDone={onDone} />);
    fireEvent.click(screen.getByTestId('record-confirmation-close'));
    act(() => { vi.advanceTimersByTime(DUR_CONFIRM_AUTO_CLOSE); });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('com prefers-reduced-motion também são 3 s — o movimento é que muda, não o tempo de leitura', () => {
    window.matchMedia = () => ({ matches: true });
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation onDone={onDone} />);

    act(() => { vi.advanceTimersByTime(DUR_CONFIRM_AUTO_CLOSE - 1); });
    expect(onDone).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('sai no botão "Continuar"', () => {
    const onDone = vi.fn();
    render(<RecordConfirmation label="Treino registado" onDone={onDone} />);
    fireEvent.click(screen.getByTestId('record-confirmation-close'));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('sai no clique fora da mensagem, e não no clique nela', () => {
    const onDone = vi.fn();
    render(<RecordConfirmation label="Treino registado" onDone={onDone} />);
    fireEvent.click(screen.getByText('Treino registado'));
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('record-confirmation'));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('desmontar não deixa um onDone órfão para trás', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const { unmount } = render(<RecordConfirmation onDone={onDone} />);
    unmount();
    act(() => { vi.advanceTimersByTime(60000); });
    expect(onDone).not.toHaveBeenCalled();
  });
});

/* A conquista nova (specs/gamificacao-provas.md §1): entra 300 ms depois do
   check e prolonga a confirmação até 1,6 s, porque há mais para ler. */
describe('RecordConfirmation — a conquista nova da prova', () => {
  const Medalha = (props) => <svg data-testid="icone-conquista" {...props} />;
  const CONQUISTA = {
    key: 'recorde_pessoal',
    name: 'Recorde pessoal',
    detail: 'Meia: 1:53:42, 4:04 abaixo do anterior',
    tone: 'run',
    Icon: Medalha,
  };

  beforeEach(() => {
    window.matchMedia = () => ({ matches: false });
  });

  it('o cartão só entra aos 300 ms, depois do check', () => {
    vi.useFakeTimers();
    render(<RecordConfirmation label="Meia de Lisboa concluída" tone="race" achievement={CONQUISTA} onDone={() => {}} />);

    expect(screen.queryByTestId('record-confirmation-achievement')).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(300); });

    const cartao = screen.getByTestId('record-confirmation-achievement');
    expect(cartao).toHaveTextContent('Nova conquista');
    expect(cartao).toHaveTextContent('Recorde pessoal');
    expect(cartao).toHaveTextContent('Meia: 1:53:42, 4:04 abaixo do anterior');
  });

  /* Relatado pelo utilizador: os parabéns da prova saíam antes de dar tempo
     de os ler. Uma mensagem com texto a sério espera pelo atleta. */
  it('com conquista, a confirmação não sai sozinha — espera pela dispensa', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation tone="race" achievement={CONQUISTA} onDone={onDone} />);

    act(() => { vi.advanceTimersByTime(60000); });
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByTestId('record-confirmation')).toHaveAttribute('data-dismissible', 'true');
  });

  it('o botão "Continuar" fecha, e só uma vez', () => {
    const onDone = vi.fn();
    render(<RecordConfirmation tone="race" achievement={CONQUISTA} onDone={onDone} />);
    const fechar = screen.getByTestId('record-confirmation-close');
    fireEvent.click(fechar);
    fireEvent.click(fechar);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('clicar FORA da mensagem fecha; clicar na mensagem não', () => {
    const onDone = vi.fn();
    render(<RecordConfirmation label="Meia de Lisboa concluída" tone="race" achievement={CONQUISTA} onDone={onDone} />);
    // O cartão da conquista só entra aos 300 ms; o rótulo está lá desde já.
    fireEvent.click(screen.getByText('Meia de Lisboa concluída'));
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('record-confirmation'));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('o foco vai para o botão e o Tab não sai da mensagem', () => {
    const onDone = vi.fn();
    render(<RecordConfirmation tone="race" achievement={CONQUISTA} onDone={onDone} />);
    const fechar = screen.getByTestId('record-confirmation-close');
    expect(document.activeElement).toBe(fechar);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(fechar);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('Escape fecha', () => {
    const onDone = vi.fn();
    render(<RecordConfirmation tone="race" achievement={CONQUISTA} onDone={onDone} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  /* A prova concluída é por si só uma mensagem de parabéns, mesmo sem
     conquista nova — o rótulo traz o nome da prova e o tempo. */
  it('a prova concluída sem conquista também espera pela dispensa', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation label="Meia de Lisboa concluída · 1:53:42" tone="race" onDone={onDone} />);
    act(() => { vi.advanceTimersByTime(60000); });
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByTestId('record-confirmation-close')).toBeInTheDocument();
  });

  it('havendo mais do que uma, mostra a primeira e conta o resto', () => {
    vi.useFakeTimers();
    render(<RecordConfirmation tone="race" achievement={{ ...CONQUISTA, extra: '+1 conquista' }} onDone={() => {}} />);
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.getByTestId('record-confirmation-achievement')).toHaveTextContent('+1 conquista');
  });

  it('sem conquista nenhuma, o registo de todos os dias sai sozinho (bug #49)', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation onDone={onDone} />);
    expect(screen.queryByTestId('record-confirmation-achievement')).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(DUR_CONFIRM_AUTO_CLOSE); });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('com prefers-reduced-motion o cartão não espera pelos 300 ms — mas continua a exigir dispensa', () => {
    window.matchMedia = () => ({ matches: true });
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation tone="race" achievement={CONQUISTA} onDone={onDone} />);

    // Com movimento reduzido a conquista já lá está no primeiro render.
    expect(screen.getByTestId('record-confirmation-achievement')).toBeInTheDocument();
    // O movimento reduzido tira a animação, não o tempo de leitura.
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('RecordConfirmation — o primeiro registo de um tipo', () => {
  const FIRST = { title: 'A primeira corrida.', sub: 'Agora já sei por onde começar.' };
  beforeEach(() => { window.matchMedia = () => ({ matches: false }); });

  it('a Carol entra depois do visto e diz o que ele quer dizer', () => {
    vi.useFakeTimers();
    render(<RecordConfirmation label="Corrida registada" first={FIRST} onDone={vi.fn()} />);
    expect(screen.queryByTestId('record-confirmation-first')).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(DUR_FIRST_IN); });
    expect(screen.getByTestId('record-confirmation-first')).toHaveTextContent('A primeira corrida.');
  });

  it('fica até ser dispensada — e o toque no fundo segue logo, uma vez só', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation first={FIRST} onDone={onDone} />);
    act(() => { vi.advanceTimersByTime(DUR_CONFIRM_EXIT_FIRST * 2); });
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('record-confirmation'));
    expect(onDone).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('record-confirmation'));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('com movimento reduzido não encurta — é tempo de leitura, não de animação', () => {
    window.matchMedia = () => ({ matches: true });
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation first={FIRST} onDone={onDone} />);
    expect(screen.getByTestId('record-confirmation-first')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(DUR_CONFIRM_EXIT_FIRST * 2); });
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('record-confirmation-close'));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe('RecordConfirmation — o registo já está gravado', () => {
  // Com ela à vista, o ecrã deixa de contar como aberto para a reposição
  // depois de o Android matar a app (utils/navigationRestore.js).
  it('liga o recordSaved ao aparecer e desliga-o ao sair', () => {
    useAppStore.setState({ recordSaved: false });
    const { unmount } = render(<RecordConfirmation label="Refeição registada" onDone={() => {}} />);
    expect(useAppStore.getState().recordSaved).toBe(true);
    unmount();
    expect(useAppStore.getState().recordSaved).toBe(false);
  });
});

describe('RecordConfirmation — com uma ação (18.ª crítica, P2)', () => {
  beforeEach(() => { window.matchMedia = () => ({ matches: false }); });
  it('não se fecha sozinha: espera pela escolha', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<RecordConfirmation label="Corrida registada" action={{ label: 'Juntar mais dados', onClick: () => {} }} onDone={onDone} />);
    act(() => { vi.advanceTimersByTime(60000); });
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Juntar mais dados' })).toBeInTheDocument();
  });
});
