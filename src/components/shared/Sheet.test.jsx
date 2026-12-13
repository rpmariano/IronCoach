import React from 'react';
import { render, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Sheet, Dialog, useEscapeClose, closeTopOverlay } from './Sheet';

/* Achado 2026-09-15: duas persianas empilhadas (ex.: a lista de registos de
   um medalhão aberta por cima da persiana do medalhão) tinham CADA UMA o
   seu próprio listener de Escape — a tecla fechava as duas de uma vez, em
   vez de só a de cima. A pilha em Sheet.jsx garante que só a última a abrir
   (a de cima, visualmente) responde. */
describe('Sheet — Escape com duas persianas empilhadas', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('só a Sheet de cima fecha; a de baixo fica, e uma segunda Escape fecha essa', () => {
    const onCloseFundo = vi.fn();
    const onCloseTopo = vi.fn();
    const { rerender } = render(
      <>
        <Sheet onClose={onCloseFundo} testId="fundo">fundo</Sheet>
        <Sheet onClose={onCloseTopo} testId="topo">topo</Sheet>
      </>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => { vi.runAllTimers(); });
    expect(onCloseTopo).toHaveBeenCalledTimes(1);
    expect(onCloseFundo).not.toHaveBeenCalled();

    // A de cima já fechou (quem a montava deixou de a renderizar) — só a de
    // baixo continua na pilha, e é ela que a próxima Escape fecha.
    rerender(<Sheet onClose={onCloseFundo} testId="fundo">fundo</Sheet>);
    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => { vi.runAllTimers(); });
    expect(onCloseFundo).toHaveBeenCalledTimes(1);
  });
});

/* Revisão pré-deploy do bug #43: um ecrã inteiro com onClose inline (novo a
   cada render) voltava a empilhar-se a cada render e passava para cima da
   persiana que tinha aberto — o "voltar"/Escape fechava o ecrã inteiro. */
describe('closeTopOverlay — a ordem da pilha não muda com re-renders', () => {
  function Ecra({ tick, aberta, onCloseEcra, onCloseSheet }) {
    useEscapeClose(() => onCloseEcra(tick));
    return aberta ? <Sheet title="Seletor" onClose={() => onCloseSheet(tick)}><p>x</p></Sheet> : null;
  }

  it('depois de um re-render do ecrã, o voltar fecha a persiana de cima, não o ecrã', () => {
    vi.useFakeTimers();
    const onCloseEcra = vi.fn();
    const onCloseSheet = vi.fn();
    // O ecrã abre primeiro; a persiana abre-se depois, por cima dele.
    const { rerender, unmount } = render(<Ecra tick={1} aberta={false} onCloseEcra={onCloseEcra} onCloseSheet={onCloseSheet} />);
    rerender(<Ecra tick={1} aberta onCloseEcra={onCloseEcra} onCloseSheet={onCloseSheet} />);
    // Um re-render qualquer (ex.: a store mudou) dá ao ecrã um onClose novo.
    rerender(<Ecra tick={2} aberta onCloseEcra={onCloseEcra} onCloseSheet={onCloseSheet} />);

    act(() => { expect(closeTopOverlay()).toBe(true); });
    act(() => { vi.advanceTimersByTime(1000); });

    expect(onCloseSheet).toHaveBeenCalledWith(2);
    expect(onCloseEcra).not.toHaveBeenCalled();
    unmount();
    vi.useRealTimers();
  });

  it('sem nada aberto, devolve false', () => {
    expect(closeTopOverlay()).toBe(false);
  });
});

/* 9.ª crítica: o foco ficava atrás da persiana, e o Tab passeava pela app tapada. */
describe.each([['Sheet', Sheet], ['Dialog', Dialog]])('%s — o foco', (_, Box) => {
  const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement, { key: 'Tab', shiftKey });
  function Ecra({ aberto, segundo, children = <><button type="button">Um</button><button type="button">Dois</button></> }) {
    return (
      <>
        <button type="button">Abrir</button>
        {aberto && <Box title="A" testId="a" onClose={() => {}}>{children}</Box>}
        {segundo && <Box title="B" testId="b" onClose={() => {}}><button type="button">Três</button></Box>}
      </>
    );
  }

  it('entra na caixa ao abrir, o Tab dá a volta lá dentro, e volta ao botão ao fechar', () => {
    const { getByText, getByTestId, getByLabelText, rerender } = render(<Ecra />);
    getByText('Abrir').focus();
    rerender(<Ecra aberto />);
    expect(getByTestId('a')).toHaveFocus();
    tab(true);
    expect(getByText('Dois')).toHaveFocus();
    tab();
    expect(getByLabelText('Fechar')).toHaveFocus();
    rerender(<Ecra />);
    expect(getByText('Abrir')).toHaveFocus();
  });

  it('um campo com autoFocus fica com ele, e ao fechar volta ao botão na mesma', () => {
    const campo = <input aria-label="Nome" autoFocus />;
    const { getByText, getByLabelText, rerender } = render(<Ecra />);
    getByText('Abrir').focus();
    rerender(<Ecra aberto>{campo}</Ecra>);
    expect(getByLabelText('Nome')).toHaveFocus();
    rerender(<Ecra />);
    expect(getByText('Abrir')).toHaveFocus();
  });

  it('com dois abertos só o de cima prende o Tab, e fechar devolve o foco ao de baixo', () => {
    const { getByText, getByTestId, rerender } = render(<Ecra />);
    getByText('Abrir').focus();
    rerender(<Ecra aberto />);
    getByText('Dois').focus();
    rerender(<Ecra aberto segundo />);
    expect(getByTestId('b')).toHaveFocus();
    getByText('Três').focus();
    tab();
    expect(getByTestId('b')).toContainElement(document.activeElement);
    rerender(<Ecra aberto />);
    expect(getByText('Dois')).toHaveFocus();
  });

  it('um que troca com outro: ao fechar o segundo, volta ao botão que abriu o primeiro', () => {
    const { getByText, getByTestId, rerender } = render(<Ecra />);
    getByText('Abrir').focus();
    rerender(<Ecra aberto />);
    getByText('Dois').focus();
    rerender(<Ecra segundo />);
    expect(getByTestId('b')).toHaveFocus();
    rerender(<Ecra />);
    expect(getByText('Abrir')).toHaveFocus();
  });

  it('se quem fechou levou o foco para outro sítio, não o tira de lá', () => {
    const { getByText, rerender } = render(<><Ecra aberto /><button type="button">Outro</button></>);
    getByText('Outro').focus();
    rerender(<><Ecra /><button type="button">Outro</button></>);
    expect(getByText('Outro')).toHaveFocus();
  });
});

describe('Sheet — o nome do diálogo', () => {
  it('com um título em JSX, o nome é o texto do título, não «[object Object]»', () => {
    const { getByRole } = render(<Sheet onClose={() => {}} title={<span>Água <b>de hoje</b></span>}>x</Sheet>);
    const dialog = getByRole('dialog');
    expect(dialog.getAttribute('aria-label')).toBeNull();
    expect(getByRole('dialog', { name: 'Água de hoje' })).toBe(dialog);
  });

  it('sem título, o nome vem do sobretítulo', () => {
    const { getByRole } = render(<Sheet onClose={() => {}} eyebrow="Ginásio">x</Sheet>);
    expect(getByRole('dialog', { name: 'Ginásio' })).toBeInTheDocument();
  });
});
