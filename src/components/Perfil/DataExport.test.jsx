import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

/* Exportar os dados (RGPD, 2026-11-30): o ficheiro com o nome certo, o 429 e o erro genérico. */

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {},
  QUOTA_FALLBACK_TEXT: 'Por hoje já não consigo ler mais nada. Amanhã continuamos.',
  invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
}));

const { ToastProvider } = await import('../shared/ToastProvider');
const { default: DataExportSection } = await import('./DataExportSection');
const { exportFileName, EXPORT_TIMEOUT_MS } = await import('../../utils/dataExport');

const withToast = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const DATA = { exported_at: '2026-11-30T10:00:00Z', user: { id: 'u1' }, tables: { runs: [{ id: 'r1' }] }, files: [{ bucket: 'run-photos', path: 'u1/a.jpg', url: 'https://signed/a' }] };

let blobs; let clicks;
beforeEach(() => {
  mocks.invoke.mockReset();
  blobs = []; clicks = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T10:00:00'));
  URL.createObjectURL = vi.fn((b) => { blobs.push(b); return 'blob:x'; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { clicks.push(this.download); });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Perfil · Os teus dados', () => {
  it('a secção, a linha que explica e o botão', () => {
    withToast(<DataExportSection />);
    expect(screen.getByRole('heading', { name: 'Os teus dados' })).toBeInTheDocument();
    expect(screen.getByText('Um ficheiro com os teus registos, provas e a conversa com a Carol. As fotos vêm como ligações válidas durante 7 dias.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descarregar os meus dados' })).toBeEnabled();
  });

  it('sucesso: «A preparar…», chama export-my-data e descarrega ironcoach-dados-AAAA-MM-DD.json', async () => {
    let resolve;
    mocks.invoke.mockImplementation(() => new Promise((r) => { resolve = r; }));
    withToast(<DataExportSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Descarregar os meus dados' }));
    expect(await screen.findByRole('button', { name: 'A preparar…' })).toBeDisabled();
    expect(mocks.invoke).toHaveBeenCalledWith('export-my-data', { body: {} }, EXPORT_TIMEOUT_MS);
    expect(EXPORT_TIMEOUT_MS).toBeGreaterThanOrEqual(60000);

    await act(async () => { resolve({ data: DATA, error: null }); });
    await waitFor(() => expect(clicks).toEqual(['ironcoach-dados-2026-11-30.json']));
    expect(exportFileName('2026-11-30')).toBe('ironcoach-dados-2026-11-30.json');
    expect(blobs).toHaveLength(1);
    expect(blobs[0].name).toBe('ironcoach-dados-2026-11-30.json');
    expect(blobs[0].type).toBe('application/json');
    expect(JSON.parse(await blobs[0].text())).toEqual(DATA);
    expect(screen.getByRole('button', { name: 'Descarregar os meus dados' })).toBeEnabled();
  });

  it('429: o texto do servidor (a janela é de 24 horas), sem ficheiro', async () => {
    const texto = 'Já descarregaste os dados 3 vezes nas últimas 24 horas. Tenta mais tarde.';
    mocks.invoke.mockResolvedValue({ data: null, error: texto, serverText: texto, isQuota: true, status: 429 });
    withToast(<DataExportSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Descarregar os meus dados' }));
    expect(await screen.findByText(texto)).toBeInTheDocument();
    expect(screen.queryByText(/Tenta amanhã/)).toBeNull();
    expect(clicks).toEqual([]);
    expect(screen.getByRole('button', { name: 'Descarregar os meus dados' })).toBeEnabled();
  });

  it('429 sem texto do servidor: o de reserva, nunca o «Amanhã continuamos» genérico', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Por hoje já não consigo ler mais nada. Amanhã continuamos.', serverText: 'Por hoje já não consigo ler mais nada. Amanhã continuamos.', isQuota: true, status: 429 });
    withToast(<DataExportSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Descarregar os meus dados' }));
    expect(await screen.findByText('Já descarregaste os dados 3 vezes nas últimas 24 horas. Tenta mais tarde.')).toBeInTheDocument();
    expect(screen.queryByText(/Amanhã continuamos/)).toBeNull();
    expect(clicks).toEqual([]);
    expect(screen.getByRole('button', { name: 'Descarregar os meus dados' })).toBeEnabled();
  });

  it('com tabelas cortadas (truncated), o aviso de sucesso diz que vêm cortadas', async () => {
    mocks.invoke.mockResolvedValue({ data: { ...DATA, truncated: ['coach_messages'] }, error: null });
    withToast(<DataExportSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Descarregar os meus dados' }));
    expect(await screen.findByText('Os teus dados estão nas transferências. Algumas tabelas muito grandes vêm cortadas nas linhas mais recentes.')).toBeInTheDocument();
    expect(clicks).toEqual(['ironcoach-dados-2026-11-30.json']);
  });

  it('sem truncated, o aviso de sucesso não fala de tabelas cortadas', async () => {
    mocks.invoke.mockResolvedValue({ data: DATA, error: null });
    withToast(<DataExportSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Descarregar os meus dados' }));
    expect(await screen.findByText('Os teus dados estão nas transferências.')).toBeInTheDocument();
    expect(screen.queryByText(/vêm cortadas/)).toBeNull();
  });

  it('outro erro: um aviso claro, sem ficheiro', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Edge Function returned a non-2xx status code', status: 500 });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    withToast(<DataExportSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Descarregar os meus dados' }));
    expect(await screen.findByText('Não consegui preparar os teus dados. Tenta outra vez daqui a pouco.')).toBeInTheDocument();
    expect(clicks).toEqual([]);
  });

  it('na PWA do iPhone, a partilha do sistema com o ficheiro', async () => {
    mocks.invoke.mockResolvedValue({ data: DATA, error: null });
    const share = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    try {
      withToast(<DataExportSection />);
      fireEvent.click(screen.getByRole('button', { name: 'Descarregar os meus dados' }));
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      expect(share.mock.calls[0][0].files[0].name).toBe('ironcoach-dados-2026-11-30.json');
      expect(clicks).toEqual([]);
    } finally {
      delete navigator.standalone;
      delete navigator.share;
    }
  });
});
