import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setDesignV2 } from '../../utils/designV2';
import PremiumModal from './PremiumModal';
import { Sheet, closeTopOverlay } from './Sheet';

/* Acessibilidade de base no v2 (2.ª crítica, 2026-11-28): o PremiumModal fecha com Escape, leva o
   foco para dentro ao abrir, prende-o lá e devolve-o a quem o abriu. A v1 saiu (lote 3): é assim com a chave desligada também. */

afterEach(() => act(() => setDesignV2(false)));

function Abridor({ onClose = () => {} }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Abrir</button>
      <PremiumModal isOpen={open} onClose={() => { setOpen(false); onClose(); }} title="Eliminar prova" variant="dialog">
        <div>
          <button type="button">Eliminar prova</button>
          <button type="button">Cancelar</button>
        </div>
      </PremiumModal>
    </>
  );
}

describe('PremiumModal — o foco no v2', () => {
  it('ao abrir o foco vai para o diálogo (não para o botão de eliminar)', () => {
    act(() => setDesignV2(true));
    render(<Abridor />);
    const abrir = screen.getByRole('button', { name: 'Abrir' });
    abrir.focus();
    fireEvent.click(abrir);
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);
    expect(dialog).toHaveAttribute('tabindex', '-1');
  });

  it('o Tab fica preso lá dentro: do último volta ao primeiro, e o Shift+Tab do primeiro vai ao último', () => {
    act(() => setDesignV2(true));
    render(<Abridor />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    const dialog = screen.getByRole('dialog');
    const botoes = [...dialog.querySelectorAll('button')];
    const ultimo = botoes[botoes.length - 1];
    ultimo.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(botoes[0]);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(ultimo);
  });

  it('o Escape fecha e o foco volta a quem o abriu', async () => {
    act(() => setDesignV2(true));
    const onClose = vi.fn();
    render(<Abridor onClose={onClose} />);
    const abrir = screen.getByRole('button', { name: 'Abrir' });
    abrir.focus();
    fireEvent.click(abrir);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 1500 });
    await waitFor(() => expect(document.activeElement).toBe(abrir));
  });

  it('o ramo v1 saiu: mesmo com a chave do v2 desligada, o foco entra e o Escape fecha', async () => {
    act(() => setDesignV2(false));
    const onClose = vi.fn();
    render(<Abridor onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 1500 });
  });
});

describe('v2.css — nada abaixo de 12 px e a bolha que não tapa texto', () => {
  const css = readFileSync(resolve(__dirname, '../../styles/v2.css'), 'utf8');
  it('o --text-xs e os tamanhos fixos de 9 a 11,5 px sobem a 12 px (menos os .v2-num)', () => {
    expect(css).toMatch(/html\.design-v2 \{ --text-xs: 12px; \}/);
    expect(css).toMatch(/\.text-\\\[11px\\\][\s\S]*?:not\(\.v2-num\) \{ font-size: 12px !important; \}/);
  });
  it('o botão da Carol vive numa faixa opaca por cima da navegação, com 44 px ou mais de toque (12.ª crítica)', () => {
    const faixa = css.match(/html\.design-v2 \.v2-carol-dock \{[^}]*\}/)[0];
    expect(faixa).toMatch(/bottom: calc\(var\(--nav-h\) \+ env\(safe-area-inset-bottom, 0px\)\)/);
    expect(faixa).toMatch(/background: var\(--v2-bg\)/);
    const botao = css.match(/html\.design-v2 \[data-testid="coach-insight-button"\] \{[^}]*\}/)[0];
    expect(Number(botao.match(/width: (\d+)px/)[1])).toBeGreaterThanOrEqual(44);
    expect(Number(botao.match(/height: (\d+)px/)[1])).toBeGreaterThanOrEqual(44);
    // Com uma barra de ações, assenta nela.
    expect(css).toMatch(/body:has\(\[data-testid="action-bar"\]\) \.v2-carol-dock \{\s*bottom: calc\(var\(--actionbar-bottom\)/);
  });
});

describe('PremiumModal — o Escape pela pilha partilhada (Sheet.jsx)', () => {
  it('um Sheet aberto por cima de um PremiumModal fecha primeiro com o Escape; depois o modal', async () => {
    act(() => setDesignV2(true));
    const fecharModal = vi.fn();
    const fecharSheet = vi.fn();
    function Ambos() {
      const [sheet, setSheet] = useState(true);
      return (
        <>
          <PremiumModal isOpen onClose={fecharModal} title="Modal de baixo" variant="dialog"><button type="button">Dentro</button></PremiumModal>
          {sheet && <Sheet title="Persiana de cima" onClose={() => { setSheet(false); fecharSheet(); }}><p>conteúdo</p></Sheet>}
        </>
      );
    }
    /* Timers falsos (revisão de 2026-11-28): o fecho passa por animações (o Sheet e o PremiumModal
       esperam ~400 ms); sob a carga da suite completa, depender do relógio real falhava às vezes. */
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    try {
      render(<Ambos />);
      act(() => { vi.advanceTimersByTime(50); });
      fireEvent.keyDown(window, { key: 'Escape' });
      act(() => { vi.advanceTimersByTime(1000); });
      expect(fecharSheet).toHaveBeenCalledTimes(1);
      expect(fecharModal).not.toHaveBeenCalled();
      fireEvent.keyDown(window, { key: 'Escape' });
      act(() => { vi.advanceTimersByTime(1000); });
      expect(fecharModal).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('o voltar do telemóvel (closeTopOverlay) também fecha o PremiumModal do v2', async () => {
    act(() => setDesignV2(true));
    const fechar = vi.fn();
    render(<PremiumModal isOpen onClose={fechar} title="Sozinho" variant="dialog"><button type="button">Dentro</button></PremiumModal>);
    expect(closeTopOverlay()).toBe(true);
    await waitFor(() => expect(fechar).toHaveBeenCalled(), { timeout: 1500 });
  });

  it('o ramo v1 saiu: com a chave do v2 desligada, o PremiumModal entra na pilha na mesma', async () => {
    act(() => setDesignV2(false));
    const fechar = vi.fn();
    render(<PremiumModal isOpen onClose={fechar} title="Sem chave" variant="dialog"><button type="button">Dentro</button></PremiumModal>);
    expect(closeTopOverlay()).toBe(true);
    await waitFor(() => expect(fechar).toHaveBeenCalled(), { timeout: 1500 });
  });

  it('o foco programático na caixa não leva o contorno global', () => {
    const css = readFileSync(resolve(__dirname, '../../styles/v2.css'), 'utf8');
    expect(css).toMatch(/html\.design-v2 \.v2-modal:focus, html\.design-v2 \.v2-modal:focus-visible \{ outline: none !important; \}/);
  });
});


/* Revisão da análise ao guardar, 6: uma folha sem rodapé leva a área segura no fundo (o pb-safe não existia). */
describe('PremiumModal: a área segura', () => {
  it('sem rodapé, a folha leva v2-pm-safe; com rodapé, vai nele', () => {
    const { unmount } = render(<PremiumModal isOpen onClose={() => {}} title="Sem rodapé"><p>x</p></PremiumModal>);
    expect(screen.getByRole('dialog', { name: 'Sem rodapé' })).toHaveClass('v2-pm-safe');
    unmount();
    render(<PremiumModal isOpen onClose={() => {}} title="Com rodapé" footer={<button type="button">Fechar</button>}><p>x</p></PremiumModal>);
    expect(screen.getByRole('dialog', { name: 'Com rodapé' })).not.toHaveClass('v2-pm-safe');
    expect(screen.getByTestId('premium-modal-footer')).toHaveClass('v2-pm-foot');
  });
});
