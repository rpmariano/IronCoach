import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useAppStore } from '../../store';
import { supabase } from '../../lib/supabase';
import { ToastProvider } from './ToastProvider';
import ReportIssueButton, { clampBottom } from './ReportIssueButton';

vi.mock('../../store', () => ({
  useAppStore: vi.fn(),
}));

// O insert devolve o id do report (.select('id').maybeSingle()): é o que liga o rasto do arranque.
const inserted = (res) => ({ select: () => ({ maybeSingle: () => Promise.resolve(res.error ? { data: null, error: res.error } : { data: { id: 'rep-1' }, error: null }) }) });
const insertMock = vi.fn(() => inserted({ error: null }));
const uploadMock = vi.fn(() => Promise.resolve({ error: null }));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({ insert: insertMock })),
    storage: {
      from: vi.fn(() => ({
        upload: uploadMock,
      })),
    },
  },
}));

// Auditoria M4: os anexos vão comprimidos (JPEG) — a compressão real precisa de canvas.
const compressMock = vi.fn(async () => ({ dataUrl: 'data:image/jpeg;base64,QUJD', base64: 'QUJD' }));
vi.mock('../../lib/image', () => ({ compressImage: (...a) => compressMock(...a) }));

function renderButton() {
  return render(
    <ToastProvider>
      <ReportIssueButton />
    </ToastProvider>,
  );
}

function fillTitle(value) {
  fireEvent.change(screen.getByPlaceholderText(/Resume o problema/), {
    target: { value },
  });
}

describe('ReportIssueButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertMock.mockImplementation(() => inserted({ error: null }));

    useAppStore.mockReturnValue({
      session: { user: { id: 'user-1', email: 'atleta@ironcoach.app' } },
      profile: { id: 'user-1', full_name: 'Atleta Teste' },
      activeTab: 'coach',
      openCreationMode: null,
      editingRaceId: null,
    });
  });

  it('mostra o botão discreto e mantém o modal fechado por omissão', () => {
    renderButton();
    expect(screen.getByLabelText('Reportar um problema')).toBeInTheDocument();
    expect(screen.queryByText('O que aconteceu?')).not.toBeInTheDocument();
  });

  it('v2 (lote 3): o botão e a folha do v2, sem vidro, sombra nem cores fixas; enviar à esquerda, cancelar à direita', () => {
    renderButton();
    const fab = screen.getByTestId('report-issue-button');
    expect(fab).toHaveClass('v2-rep-fab');
    expect(fab.className).not.toMatch(/backdrop-blur|shadow|bg-white/);
    fireEvent.click(fab);
    expect(screen.getByLabelText(/Título/)).toBe(screen.getByPlaceholderText(/Resume o problema/));
    expect(screen.getByLabelText('O que aconteceu?')).toBe(screen.getByPlaceholderText(/Descreve o problema/));
    const enviar = screen.getByRole('button', { name: 'Enviar à equipa' });
    const cancelar = screen.getByRole('button', { name: 'Cancelar' });
    expect(enviar).toHaveClass('v2-rep-btn');
    expect(enviar.nextElementSibling).toBe(cancelar);
    const folha = enviar.closest('.v2-rep');
    expect(folha.innerHTML).not.toMatch(/rgba\(|uppercase|tracking-|bg-\[var\(--bg-app\)\]/);
  });

  it('ao clicar, abre a caixa de descrição sem pedir mais nada (sem screenshot)', () => {
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));

    expect(screen.getByPlaceholderText(/Resume o problema/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Descreve o problema/)).toBeInTheDocument();
    expect(screen.queryByText(/screenshot/i)).not.toBeInTheDocument();
  });

  it('recusa submeter sem título e não chama o Supabase', async () => {
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));

    fireEvent.change(screen.getByPlaceholderText(/Descreve o problema/), {
      target: { value: 'O botão de guardar não responde.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enviar à equipa/ }));

    expect(await screen.findByText('Dá um título ao problema antes de enviar.')).toBeInTheDocument();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('recusa submeter sem descrição e não chama o Supabase', async () => {
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));

    fillTitle('Botão não responde');
    fireEvent.click(screen.getByRole('button', { name: /Enviar à equipa/ }));

    expect(await screen.findByText('Descreve o problema antes de enviar.')).toBeInTheDocument();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('submete título e descrição e regista utilizador/página/data — sem qualquer screenshot', async () => {
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));

    fillTitle('Botão de guardar sem resposta');
    fireEvent.change(screen.getByPlaceholderText(/Descreve o problema/), {
      target: { value: 'O botão de guardar não responde.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enviar à equipa/ }));

    await waitFor(() => expect(insertMock).toHaveBeenCalledTimes(1));

    const payload = insertMock.mock.calls[0][0];
    expect(payload).toEqual({
      user_id: 'user-1',
      title: 'Botão de guardar sem resposta',
      description: 'O botão de guardar não responde.',
      page: 'Carol',
      user_agent: expect.any(String),
      attachment_urls: null,
    });
    expect(payload).not.toHaveProperty('screenshot_path');
    // O email e o nome preenche-os o servidor.
    expect(payload).not.toHaveProperty('user_email');
    expect(payload).not.toHaveProperty('user_name');
    // Os limites do servidor: título curto, descrição até 5000.
    expect(screen.getByPlaceholderText(/Resume o problema/).maxLength).toBeLessThanOrEqual(200);
    expect(screen.getByPlaceholderText(/Descreve o problema/).maxLength).toBe(5000);

    expect(await screen.findByText('Obrigado! O teu report foi enviado à equipa.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('O que aconteceu?')).not.toBeInTheDocument());
  });

  it('mostra o motivo real do erro e não fecha o modal quando o Supabase falha', async () => {
    insertMock.mockImplementationOnce(() => inserted({ error: { message: 'new row violates row-level security policy' } }));
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));

    fillTitle('Dashboard não carrega');
    fireEvent.change(screen.getByPlaceholderText(/Descreve o problema/), {
      target: { value: 'Falha ao carregar o dashboard.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enviar à equipa/ }));

    // O motivo concreto tem de chegar ao utilizador — um "tenta novamente"
    // genérico esconde exatamente a informação necessária para diagnosticar.
    expect(
      await screen.findByText(/new row violates row-level security policy/),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Descreve o problema/)).toBeInTheDocument();
  });

  it('guarda o report mesmo quando o upload do anexo falha, avisando o utilizador', async () => {
    uploadMock.mockResolvedValueOnce({ error: { message: 'RLS: not allowed' } });
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));

    fillTitle('Erro ao guardar treino');
    fireEvent.change(screen.getByPlaceholderText(/Descreve o problema/), {
      target: { value: 'O treino não guarda.' },
    });

    const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });
    const fileInput = document.querySelector('input[type="file"]');
    if (!fileInput) return;

    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => {
      expect(screen.getByText('1 ficheiro(s) selecionado(s)')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Enviar à equipa/ }));

    // A descrição escrita pelo utilizador não se perde por causa do anexo.
    await waitFor(() => expect(insertMock).toHaveBeenCalledTimes(1));
    expect(insertMock.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        title: 'Erro ao guardar treino',
        description: 'O treino não guarda.',
        attachment_urls: null,
      }),
    );
    expect(await screen.findByText(/1 ficheiro\(s\) não foram anexados/)).toBeInTheDocument();
  });

  it('o bucket a recusar o tamanho: o aviso diz porquê', async () => {
    uploadMock.mockResolvedValueOnce({ error: { statusCode: '413', message: 'The object exceeded the maximum allowed size' } });
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));
    fillTitle('Título');
    fireEvent.change(screen.getByPlaceholderText(/Descreve o problema/), { target: { value: 'Algo.' } });
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(screen.getByText('1 ficheiro(s) selecionado(s)')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Enviar à equipa/ }));
    expect(await screen.findByText(/não foram anexados\. A imagem é demasiado grande para guardar\./)).toBeInTheDocument();
  });

  it('permite selecionar imagens', async () => {
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));

    const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });
    const fileInput = document.querySelector('input[type="file"]');

    if (fileInput) {
      fireEvent.change(fileInput, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByText('1 ficheiro(s) selecionado(s)')).toBeInTheDocument();
        expect(screen.getByText('test.jpg')).toBeInTheDocument();
      });
    }
  });

  it('rejeita ficheiros com tipo não suportado', async () => {
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));

    const file = new File(['test'], 'test.txt', { type: 'text/plain' });
    const fileInput = document.querySelector('input[type="file"]');

    if (fileInput) {
      fireEvent.change(fileInput, { target: { files: [file] } });

      expect(await screen.findByText(/Só dá para anexar imagens/)).toBeInTheDocument();
    }
  });

  it('auditoria M4: vídeos e GIF já não entram; um HEIC sem tipo entra pela extensão', async () => {
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));
    const fileInput = document.querySelector('input[type="file"]');
    expect(fileInput.getAttribute('accept')).not.toMatch(/video|gif/);
    fireEvent.change(fileInput, { target: { files: [new File(['v'], 'ecra.mp4', { type: 'video/mp4' }), new File(['g'], 'a.gif', { type: 'image/gif' })] } });
    expect(await screen.findAllByText(/Só dá para anexar imagens/)).toHaveLength(2);
    fireEvent.change(fileInput, { target: { files: [new File(['h'], 'IMG_0001.HEIC', { type: '' }), new File(['w'], 'x.webp', { type: 'image/webp' })] } });
    await waitFor(() => expect(screen.getByText('2 ficheiro(s) selecionado(s)')).toBeInTheDocument());
  });

  it('auditoria M4: uma imagem que não se consegue ler não sobe, e o report vai na mesma', async () => {
    compressMock.mockRejectedValueOnce(new Error('decode'));
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));
    fillTitle('Título');
    fireEvent.change(screen.getByPlaceholderText(/Descreve o problema/), { target: { value: 'Algo.' } });
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['h'], 'a.heic', { type: 'image/heic' })] } });
    await waitFor(() => expect(screen.getByText('1 ficheiro(s) selecionado(s)')).toBeInTheDocument());
    uploadMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Enviar à equipa/ }));
    await waitFor(() => expect(insertMock).toHaveBeenCalled());
    expect(uploadMock).not.toHaveBeenCalled();
    expect(await screen.findByText(/1 ficheiro\(s\) não foram anexados/)).toBeInTheDocument();
  });

  it('submete título, descrição e o caminho do ficheiro anexado no storage', async () => {
    renderButton();
    fireEvent.click(screen.getByLabelText('Reportar um problema'));

    fillTitle('Upload de ficheiro falha');
    fireEvent.change(screen.getByPlaceholderText(/Descreve o problema/), {
      target: { value: 'Problema com upload.' },
    });

    const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });
    const fileInput = document.querySelector('input[type="file"]');

    if (fileInput) {
      fireEvent.change(fileInput, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByText('1 ficheiro(s) selecionado(s)')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /Enviar à equipa/ }));

      await waitFor(() => expect(insertMock).toHaveBeenCalledTimes(1));

      // O upload tem de acontecer com a primeira pasta a ser o id do
      // utilizador (é o que a RLS do bucket exige) — sem prefixo extra.
      // Auditoria M4: sobe a imagem comprimida (um Blob JPEG), nunca o File cru, com o
      // contentType forçado; o nome é nosso.
      expect(compressMock).toHaveBeenCalledWith(file);
      const [path, body, opts] = uploadMock.mock.calls.at(-1);
      expect(path).toMatch(/^user-1\/\d+-[a-z0-9]+\.jpg$/);
      expect(body).not.toBe(file);
      expect(body).toBeInstanceOf(Blob);
      expect(body.type).toBe('image/jpeg');
      expect(opts).toEqual({ contentType: 'image/jpeg' });

      const payload = insertMock.mock.calls[0][0];
      expect(payload).toEqual(
        expect.objectContaining({
          user_id: 'user-1',
          title: 'Upload de ficheiro falha',
          description: 'Problema com upload.',
          attachment_urls: [expect.stringMatching(/^user-1\/.+\.jpg$/)],
        }),
      );
    }
  });
});

describe('ReportIssueButton — arrastar', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.mockReturnValue({
      session: { user: { id: 'user-1' } }, profile: { id: 'user-1' },
      activeTab: 'coach', openCreationMode: null, editingRaceId: null,
    });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 400 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  });

  it('arrastar para a direita encosta-o à margem direita, guarda a posição e não abre o report', () => {
    renderButton();
    const btn = screen.getByTestId('report-issue-button');
    btn.getBoundingClientRect = () => ({ left: 12, top: 668, width: 36, height: 36 });
    fireEvent.pointerDown(btn, { clientX: 30, clientY: 686, pointerId: 1, button: 0 });
    fireEvent.pointerMove(btn, { clientX: 350, clientY: 400, pointerId: 1 });
    fireEvent.pointerUp(btn, { clientX: 350, clientY: 400, pointerId: 1 });
    fireEvent.click(btn);

    expect(screen.queryByPlaceholderText(/Resume o problema/)).not.toBeInTheDocument();
    expect(btn.style.right).toBe('12px');
    const saved = JSON.parse(window.localStorage.getItem('ironcoach_bug_button_pos'));
    expect(saved.side).toBe('right');
    // y do canto = 400 - 18 = 382 → bottom = 800 - 382 - 36 = 382
    expect(saved.bottom).toBe(382);
  });

  it('um toque sem arrastar abre o report como sempre', () => {
    renderButton();
    const btn = screen.getByTestId('report-issue-button');
    fireEvent.pointerDown(btn, { clientX: 30, clientY: 686, pointerId: 1, button: 0 });
    fireEvent.pointerMove(btn, { clientX: 32, clientY: 687, pointerId: 1 });
    fireEvent.pointerUp(btn, { clientX: 32, clientY: 687, pointerId: 1 });
    fireEvent.click(btn);
    expect(screen.getByPlaceholderText(/Resume o problema/)).toBeInTheDocument();
  });

  it('nunca fica por cima da barra de baixo nem do cabeçalho', () => {
    expect(clampBottom(10, 800)).toBe(84);
    expect(clampBottom(5000, 800)).toBe(800 - 85 - 36 - 8);
  });
});
