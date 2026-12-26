import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ToastProvider, useToast, TOASTS_VISIVEIS, TOAST_MS, TOAST_ACTION_MS } from './ToastProvider';

/* Os avisos curtos da app. Saem sozinhos (bug #44, 2026-09-22: "devem
   desaparecer sozinhas, como estava originalmente desenhado"); o toque, o
   "Limpar tudo" e a região viva ficaram do período em que esperavam. */

function Disparador({ quantos = 1, tipo = 'success' }) {
  const { showToast } = useToast();
  return (
    <button type="button" onClick={() => { for (let i = 1; i <= quantos; i += 1) showToast(`Aviso ${i}`, tipo); }}>
      disparar
    </button>
  );
}

const montar = (props) => render(
  <ToastProvider>
    <Disparador {...props} />
  </ToastProvider>,
);

const disparar = () => fireEvent.click(screen.getByRole('button', { name: 'disparar' }));

describe('ToastProvider', () => {
  afterEach(() => vi.useRealTimers());

  it('o aviso sai sozinho ao fim de 3 s', () => {
    vi.useFakeTimers();
    montar();
    disparar();
    expect(screen.getByTestId('toast')).toHaveTextContent('Aviso 1');
    act(() => { vi.advanceTimersByTime(TOAST_MS.success - 1); });
    expect(screen.getByTestId('toast')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument();
  });

  it('um erro fica o dobro do tempo, para dar para o ler', () => {
    vi.useFakeTimers();
    montar({ tipo: 'error' });
    disparar();
    act(() => { vi.advanceTimersByTime(TOAST_MS.success); });
    expect(screen.getByTestId('toast')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(TOAST_MS.error - TOAST_MS.success); });
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument();
  });

  it('sai ao toque', () => {
    montar();
    disparar();
    fireEvent.click(screen.getByTestId('toast'));
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument();
  });

  it('"Limpar tudo" só aparece a partir do terceiro, e diz quantos são', () => {
    montar({ quantos: 2 });
    disparar();
    expect(screen.queryByTestId('toast-clear-all')).not.toBeInTheDocument();

    disparar(); // mais dois: quatro ao todo
    expect(screen.getByTestId('toast-clear-all')).toHaveTextContent('Limpar tudo (4)');

    fireEvent.click(screen.getByTestId('toast-clear-all'));
    expect(screen.queryAllByTestId('toast')).toHaveLength(0);
  });

  /* Sem teto, uma dúzia de avisos enchia o ecrã e empurrava o próprio
     "Limpar tudo" para fora — a saída desaparecia quando passava a ser
     precisa (2.ª revisão pré-deploy). */
  it('só ficam à vista os mais recentes; os outros contam-se', () => {
    montar({ quantos: TOASTS_VISIVEIS + 3 });
    disparar();

    expect(screen.getAllByTestId('toast')).toHaveLength(TOASTS_VISIVEIS);
    expect(screen.getByTestId('toast-more')).toHaveTextContent('+3 avisos mais antigos');
    // Os visíveis são os últimos a chegar.
    expect(screen.getAllByTestId('toast')[TOASTS_VISIVEIS - 1]).toHaveTextContent(`Aviso ${TOASTS_VISIVEIS + 3}`);
  });

  /* Revisão de 81ee7ce8: o fixo («Tentar de novo» de um «Anular» que falhou) saía com quatro avisos por cima. */
  it('o fixo fica à vista com quatro avisos por cima, e não sai com o tempo', () => {
    vi.useFakeTimers();
    function Fixo() {
      const { showToast } = useToast();
      return <button type="button" onClick={() => showToast('Não consegui guardar. Tenta de novo.', { type: 'error', sticky: true, action: { label: 'Tentar de novo', onClick: () => {} } })}>fixo</button>;
    }
    render(<ToastProvider><Fixo /><Disparador quantos={4} /></ToastProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'fixo' }));
    disparar();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(60000); });
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    expect(screen.queryByText('Aviso 1')).toBeNull();
  });
  it('o contrário: um aviso simples sai da pilha com quatro por cima', () => {
    montar({ quantos: 5 });
    disparar();
    expect(screen.queryByText('Aviso 1')).toBeNull();
    expect(screen.getByText('Aviso 5')).toBeInTheDocument();
  });

  it('com um só escondido, o plural acerta', () => {
    montar({ quantos: TOASTS_VISIVEIS + 1 });
    disparar();
    expect(screen.getByTestId('toast-more')).toHaveTextContent('+1 aviso mais antigo');
  });

  /* `role="status"` assume `aria-atomic: true`: sem o desligar, cada aviso
     novo — e cada aviso dispensado — mandava reler a pilha inteira. */
  it('a região viva existe desde o início e não relê a pilha toda', () => {
    const { container } = montar();
    const viva = container.querySelector('.toast-live');
    expect(viva).toHaveAttribute('role', 'status');
    expect(viva).toHaveAttribute('aria-live', 'polite');
    expect(viva).toHaveAttribute('aria-atomic', 'false');
  });

  it('a mensagem é o nome do botão — o "Dispensar" não passa à frente dela', () => {
    montar();
    disparar();
    expect(screen.getByRole('button', { name: /^Aviso 1/ })).toBeInTheDocument();
  });
  // 2026-10-05: toasts com ação (ex.: "Falar com a Carol" no check-in).
  describe('com ação', () => {
    function ComAcao({ onClick }) {
      const { showToast } = useToast();
      return (
        <button type="button" onClick={() => showToast('Guardado.', { type: 'coach', action: { label: 'Falar com a Carol', onClick } })}>
          disparar
        </button>
      );
    }

    it('o botão da ação executa o onClick e fecha o aviso', () => {
      const onClick = vi.fn();
      render(<ToastProvider><ComAcao onClick={onClick} /></ToastProvider>);
      disparar();
      expect(screen.getByRole('status')).toContainElement(screen.getByTestId('toast'));
      fireEvent.click(screen.getByRole('button', { name: 'Falar com a Carol' }));
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('toast')).not.toBeInTheDocument();
    });

    it('tocar no texto só dispensa, sem executar a ação', () => {
      const onClick = vi.fn();
      render(<ToastProvider><ComAcao onClick={onClick} /></ToastProvider>);
      disparar();
      fireEvent.click(screen.getByRole('button', { name: /Guardado\./ }));
      expect(onClick).not.toHaveBeenCalled();
      expect(screen.queryByTestId('toast')).not.toBeInTheDocument();
    });

    it('fica mais tempo do que um aviso simples (8 s)', () => {
      vi.useFakeTimers();
      render(<ToastProvider><ComAcao onClick={() => {}} /></ToastProvider>);
      disparar();
      act(() => { vi.advanceTimersByTime(TOAST_ACTION_MS - 1); });
      expect(screen.getByTestId('toast')).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(1); });
      expect(screen.queryByTestId('toast')).not.toBeInTheDocument();
    });

    it('a assinatura antiga (mensagem, tipo) continua a funcionar', () => {
      montar({ tipo: 'error' });
      disparar();
      expect(screen.getByTestId('toast')).toHaveClass('toast-error');
      expect(screen.queryByTestId('toast-action')).not.toBeInTheDocument();
    });
  });

  // 9.ª crítica, P2: o tempo para com o foco ou o toque em cima, e o foco volta a um sítio útil.
  describe('parar e voltar', () => {
    const passa = (ms) => act(() => { vi.advanceTimersByTime(ms); });
    it.each([['foco', 'focus', 'blur'], ['rato', 'mouseEnter', 'mouseLeave'], ['dedo', 'touchStart', 'touchEnd']])('com o %s em cima o tempo para; ao largar, continua', (_, entra, sai) => {
      vi.useFakeTimers();
      montar({ tipo: 'error' });
      disparar();
      passa(1000);
      fireEvent[entra](screen.getByTestId('toast'));
      passa(60000);
      expect(screen.getByTestId('toast')).toBeInTheDocument();
      fireEvent[sai](screen.getByTestId('toast'));
      passa(TOAST_MS.error - 1001);
      expect(screen.getByTestId('toast')).toBeInTheDocument();
      passa(1);
      expect(screen.queryByTestId('toast')).not.toBeInTheDocument();
    });

    it('ao fechar com o foco nele, o foco volta ao botão de onde veio', async () => {
      montar();
      disparar();
      const origem = screen.getByRole('button', { name: 'disparar' });
      act(() => origem.focus());
      act(() => screen.getByTestId('toast').focus());
      fireEvent.click(screen.getByTestId('toast'));
      await waitFor(() => expect(origem).toHaveFocus());
    });

    it('sem botão para onde voltar, o foco vai para o título do ecrã', async () => {
      render(<main><h1>Corrida</h1><ToastProvider><Disparador /></ToastProvider></main>);
      disparar();
      act(() => screen.getByTestId('toast').focus());
      fireEvent.click(screen.getByTestId('toast'));
      await waitFor(() => expect(screen.getByRole('heading', { name: 'Corrida' })).toHaveFocus());
    });

    it('a pilha fica em baixo, por cima da navegação (11.ª crítica)', () => {
      const css = readFileSync(resolve(__dirname, 'Toast.css'), 'utf8');
      expect(css).toMatch(/\.toast-container \{[^}]*top: auto;\s*bottom: calc\(var\(--nav-h/);
    });
  });
});
