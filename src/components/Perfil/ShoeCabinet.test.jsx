import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { useAppStore } from '../../store';
import { invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { ToastProvider } from '../shared/ToastProvider';
import ShoeCabinet from './ShoeCabinet';

vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn() },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const addShoe = vi.fn().mockResolvedValue(true);
const updateShoe = vi.fn().mockResolvedValue(true);
const deleteShoe = vi.fn().mockResolvedValue(true);

const SHOE = {
  id: 'shoe-1', brand: 'Nike', model: 'Pegasus 40',
  started_on: '2026-03-01', initial_km: 100, lifespan_km: 700,
  lifespan_source: 'carol', shoe_category: 'treino diário', status: 'ativa',
};

function seed(over = {}) {
  useAppStore.setState({
    profile: { id: 'u1', weight_kg: 70 },
    shoes: [SHOE],
    runs: [],
    addShoe, updateShoe, deleteShoe,
    ...over,
  });
}

const renderCabinet = () => render(<ToastProvider><ShoeCabinet /></ToastProvider>);

describe('ShoeCabinet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    addShoe.mockResolvedValue(true);
    updateShoe.mockResolvedValue(true);
    deleteShoe.mockResolvedValue(true);
    seed();
  });

  it('mostra o estado vazio quando não há sapatilhas', () => {
    seed({ shoes: [] });
    renderCabinet();
    expect(screen.getByText(/Ainda não tens sapatilhas no armário/)).toBeInTheDocument();
  });

  it('mostra os km acumulados = km iniciais + corridas do par', () => {
    seed({ runs: [
      { id: 'r1', shoe_id: 'shoe-1', distance_km: 50 },
      { id: 'r2', shoe_id: 'outro-par', distance_km: 999 },
    ] });
    renderCabinet();
    // 100 iniciais + 50 da corrida = 150 de 700 km
    expect(screen.getByText('150')).toBeInTheDocument();
    expect(screen.getByText(/\/ 700 km/)).toBeInTheDocument();
    expect(screen.getByText('21%')).toBeInTheDocument();
  });

  it('avisa quando o par passou a vida útil', () => {
    seed({ runs: [{ id: 'r1', shoe_id: 'shoe-1', distance_km: 700 }] });
    renderCabinet();
    expect(screen.getByText('Vida útil excedida')).toBeInTheDocument();
    expect(screen.getByText(/Está na hora de trocar/)).toBeInTheDocument();
  });

  it('ajusta a vida útil mostrada ao peso do atleta', () => {
    seed({ profile: { id: 'u1', weight_kg: 90 } });
    renderCabinet();
    // 700 * (70/90) = 544
    expect(screen.getByText(/\/ 544 km/)).toBeInTheDocument();
  });

  it('não mostra desgaste para um par sem vida útil definida', () => {
    seed({ shoes: [{ ...SHOE, lifespan_km: null, lifespan_source: null }] });
    renderCabinet();
    expect(screen.getByText(/sem vida útil definida/)).toBeInTheDocument();
    expect(screen.queryByText(/% /)).not.toBeInTheDocument();
  });

  it('separa os pares aposentados dos ativos', () => {
    seed({ shoes: [SHOE, { ...SHOE, id: 'shoe-2', model: 'Vaporfly 3', status: 'aposentada' }] });
    renderCabinet();
    expect(screen.getByText('Aposentadas')).toBeInTheDocument();
    expect(screen.getByText('Nike Vaporfly 3')).toBeInTheDocument();
  });

  // 21.ª crítica, n.º 31: a guardar, o «Guardar» desativava-se e o foco caía no início da página.
  it('a guardar, o «Guardar» continua focável e não grava duas vezes', async () => {
    let fim;
    addShoe.mockImplementationOnce(() => new Promise((r) => { fim = r; }));
    seed({ shoes: [] });
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
    fireEvent.change(screen.getByPlaceholderText('Nike'), { target: { value: 'Asics' } });
    fireEvent.change(screen.getByPlaceholderText('Pegasus 40'), { target: { value: 'Novablast 4' } });
    const botao = screen.getByRole('button', { name: 'Guardar' });
    fireEvent.click(botao);
    await waitFor(() => expect(botao).toHaveAttribute('aria-disabled', 'true'));
    expect(botao).not.toBeDisabled();
    fireEvent.click(botao);
    expect(addShoe).toHaveBeenCalledTimes(1);
    await act(async () => { fim(true); });
  });

  it('grava um par novo com os campos do formulário', async () => {
    seed({ shoes: [] });
    renderCabinet();

    fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
    fireEvent.change(screen.getByPlaceholderText('Nike'), { target: { value: 'Asics' } });
    fireEvent.change(screen.getByPlaceholderText('Pegasus 40'), { target: { value: 'Novablast 4' } });
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '80' } });
    fireEvent.change(screen.getByPlaceholderText('ex.: 700'), { target: { value: '650' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(addShoe).toHaveBeenCalledTimes(1));
    expect(addShoe).toHaveBeenCalledWith(expect.objectContaining({
      brand: 'Asics',
      model: 'Novablast 4',
      initial_km: 80,
      lifespan_km: 650,
      lifespan_source: 'manual',
    }));
  });

  // 20.ª crítica, P2: o Escape e o ✕ fechavam o par por guardar, sem aviso.
  it('com o par por guardar, o Escape pergunta; «Continuar» fica, «Guardar e sair» guarda', async () => {
    seed({ shoes: [] });
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
    fireEvent.change(screen.getByPlaceholderText('Nike'), { target: { value: 'Asics' } });
    fireEvent.change(screen.getByPlaceholderText('Pegasus 40'), { target: { value: 'Novablast 4' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(await screen.findByText('Tens alterações por guardar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(screen.queryByText('Tens alterações por guardar')).toBeNull());
    expect(screen.getByPlaceholderText('Nike')).toHaveValue('Asics');
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await waitFor(() => expect(addShoe).toHaveBeenCalledWith(expect.objectContaining({ brand: 'Asics', model: 'Novablast 4' })));
    await waitFor(() => expect(screen.queryByPlaceholderText('Nike')).toBeNull());
  });

  it('sem nada mudado, o Escape fecha sem perguntar; «Sair sem guardar» fecha sem guardar', async () => {
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByPlaceholderText('Nike')).toBeNull());
    expect(screen.queryByText('Tens alterações por guardar')).toBeNull();
    // A editar: mudar e sair sem guardar.
    fireEvent.click(screen.getByRole('button', { name: /Editar/ }));
    fireEvent.change(screen.getByPlaceholderText('Pegasus 40'), { target: { value: 'Pegasus 41' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(await screen.findByRole('button', { name: 'Sair sem guardar' }));
    await waitFor(() => expect(screen.queryByPlaceholderText('Nike')).toBeNull());
    expect(updateShoe).not.toHaveBeenCalled();
  });

  // 20.ª crítica, P2: a falha era um aviso que tapava «Cancelar» e «Guardar», com o foco no body.
  it('a falha ao guardar diz-se dentro da folha, com o foco no «Guardar»; ao repetir com êxito, sai', async () => {
    seed({ shoes: [] });
    addShoe.mockResolvedValueOnce(false);
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
    fireEvent.change(screen.getByPlaceholderText('Nike'), { target: { value: 'Asics' } });
    fireEvent.change(screen.getByPlaceholderText('Pegasus 40'), { target: { value: 'Novablast 4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    const folha = screen.getByRole('dialog');
    expect(await within(folha).findByTestId('save-error-text')).toHaveTextContent('Não consegui guardar as sapatilhas. Tenta novamente.');
    await waitFor(() => expect(document.activeElement).toBe(within(folha).getByRole('button', { name: 'Guardar' })));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(addShoe).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId('save-error-text')).toBeNull());
  });

  it('recusa gravar sem marca e modelo', async () => {
    seed({ shoes: [] });
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    // No campo, como no Perfil (17.ª crítica, P2), e o foco vai ao primeiro.
    expect(screen.getByText('Escreve a marca.')).toBeInTheDocument();
    expect(screen.getByText('Escreve o modelo.')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Nike')).toHaveAttribute('aria-invalid', 'true');
    expect(document.activeElement).toBe(screen.getByPlaceholderText('Nike'));
    expect(addShoe).not.toHaveBeenCalled();
  });

  it('os km fora do possível dizem-se no campo e não se gravam (17.ª crítica, P2)', () => {
    seed({ shoes: [] });
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
    fireEvent.change(screen.getByPlaceholderText('Nike'), { target: { value: 'Nike' } });
    fireEvent.change(screen.getByPlaceholderText('Pegasus 40'), { target: { value: 'Pegasus 40' } });
    fireEvent.change(screen.getByLabelText('Vida útil (km)'), { target: { value: '99999' } });
    fireEvent.change(screen.getByLabelText(/Km que já tinham/), { target: { value: '9000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByText('Escreve um valor entre 100 e 3000 km.')).toBeInTheDocument();
    expect(screen.getByText('Escreve um valor entre 0 e 5000 km.')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText(/Km que já tinham/));
    expect(addShoe).not.toHaveBeenCalled();
  });

  describe('estimativa da Carol', () => {
    const openForm = () => {
      renderCabinet();
      fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
      fireEvent.change(screen.getByPlaceholderText('Nike'), { target: { value: 'Nike' } });
      fireEvent.change(screen.getByPlaceholderText('Pegasus 40'), { target: { value: 'Vaporfly 3' } });
    };

    it('preenche a vida útil com o que a Carol devolve', async () => {
      seed({ shoes: [] });
      invokeEdgeFunctionWithTimeout.mockResolvedValue({
        data: { estimate: { lifespan_km: 300, category: 'competição', rationale: 'Placa de carbono, espuma que perde rápido.' } },
        error: null,
      });
      openForm();
      fireEvent.click(screen.getByRole('button', { name: /Perguntar à Carol/ }));

      await waitFor(() => expect(screen.getByPlaceholderText('ex.: 700')).toHaveValue('300'));
      expect(screen.getByText(/Placa de carbono/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
      await waitFor(() => expect(addShoe).toHaveBeenCalledWith(expect.objectContaining({
        lifespan_km: 300,
        lifespan_source: 'carol',
        shoe_category: 'competição',
      })));
    });

    it('a autoria passa a manual se o atleta corrigir o número da Carol', async () => {
      seed({ shoes: [] });
      invokeEdgeFunctionWithTimeout.mockResolvedValue({
        data: { estimate: { lifespan_km: 300, category: 'competição', rationale: 'x' } },
        error: null,
      });
      openForm();
      fireEvent.click(screen.getByRole('button', { name: /Perguntar à Carol/ }));
      await waitFor(() => expect(screen.getByPlaceholderText('ex.: 700')).toHaveValue('300'));

      fireEvent.change(screen.getByPlaceholderText('ex.: 700'), { target: { value: '420' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await waitFor(() => expect(addShoe).toHaveBeenCalledWith(expect.objectContaining({
        lifespan_km: 420,
        lifespan_source: 'manual',
      })));
    });

    it('quando a Carol não conhece o modelo, avisa e deixa gravar à mão', async () => {
      seed({ shoes: [] });
      invokeEdgeFunctionWithTimeout.mockResolvedValue({
        data: { estimate: null, message: 'Não conheço o modelo "Nike Vaporfly 3".' },
        error: null,
      });
      openForm();
      fireEvent.click(screen.getByRole('button', { name: /Perguntar à Carol/ }));

      expect(await screen.findByText(/Não conheço o modelo/)).toBeInTheDocument();
      // O campo continua editável e vazio — nada foi imposto ao atleta.
      expect(screen.getByPlaceholderText('ex.: 700')).toHaveValue('');
    });

    it('exige marca e modelo antes de chamar a Carol', async () => {
      seed({ shoes: [] });
      renderCabinet();
      fireEvent.click(screen.getByRole('button', { name: /Adicionar/ }));
      fireEvent.click(screen.getByRole('button', { name: /Perguntar à Carol/ }));

      expect(await screen.findByText('Escreve a marca e o modelo primeiro.')).toBeInTheDocument();
      expect(invokeEdgeFunctionWithTimeout).not.toHaveBeenCalled();
    });
  });

  it('aposenta um par sem o apagar', async () => {
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: /Aposentar/ }));

    await waitFor(() => expect(updateShoe).toHaveBeenCalledWith('shoe-1', expect.objectContaining({
      status: 'aposentada',
    })));
    expect(deleteShoe).not.toHaveBeenCalled();
  });

  // 21.ª crítica, n.º 44: aposentar ou reativar falhava em silêncio.
  it('aposentar que falha diz «Não consegui guardar. Tenta de novo.»', async () => {
    updateShoe.mockResolvedValueOnce(false);
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: /Aposentar/ }));
    expect(await screen.findByText('Não consegui guardar. Tenta de novo.')).toBeInTheDocument();
    expect(screen.queryByText('Par aposentado')).toBeNull();
  });

  it('o contrário: aposentar que guarda não diz que falhou', async () => {
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: /Aposentar/ }));
    expect(await screen.findByText('Par aposentado')).toBeInTheDocument();
    expect(screen.queryByText('Não consegui guardar. Tenta de novo.')).toBeNull();
  });

  // 18.ª crítica, P2: com «Anular», como a Despensa e a Memória; era uma janela e um DELETE imediato.
  it('apagar sai já do armário com «Anular» e o nome no aviso; só se apaga quando o aviso acaba', async () => {
    vi.useFakeTimers();
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(screen.queryByText('Nike Pegasus 40')).toBeNull();
    expect(screen.getByText('«Nike Pegasus 40» eliminado do armário.')).toBeInTheDocument();
    expect(deleteShoe).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(9000); });
    expect(deleteShoe).toHaveBeenCalledWith('shoe-1', 'u1');
    vi.useRealTimers();
  });
  it('«Anular» repõe o par sem o apagar', async () => {
    vi.useFakeTimers();
    renderCabinet();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(screen.getByText('Nike Pegasus 40')).toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(9000); });
    expect(deleteShoe).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

/* 21.ª crítica, n.º 1 e 12: com as sapatilhas ainda a carregar, o armário dizia-se vazio. */
describe('ShoeCabinet — a carregar', () => {
  afterEach(() => useAppStore.setState({ dataPending: false, loadedSlices: {} }));

  it('até as sapatilhas chegarem: «A carregar…», sem «Ainda não tens sapatilhas»', () => {
    seed({ shoes: [], dataPending: true, loadedSlices: {} });
    renderCabinet();
    expect(screen.getByTestId('shoes-loading')).toHaveTextContent('A carregar…');
    expect(screen.queryByText(/Ainda não tens sapatilhas/)).toBeNull();
  });

  it('o contrário: lidas e sem nenhuma, o vazio de sempre', () => {
    seed({ shoes: [], dataPending: true, loadedSlices: { shoes: true } });
    renderCabinet();
    expect(screen.queryByTestId('shoes-loading')).toBeNull();
    expect(screen.getByText(/Ainda não tens sapatilhas/)).toBeInTheDocument();
  });
});
