import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi, onTestFinished } from 'vitest';
import { useAppStore } from '../../store';
import RunRegistration from './RunRegistration';
import MissingMetricsBottomSheet from './MissingMetricsBottomSheet';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO } from '../../lib/utils';

/* 2.ª crítica do Design v2 (2026-11-25), P1.2: registar sem print criava uma corrida vazia. No v2,
   «Guardar corrida» fica desativado sem imagem (o caminho sem print é «Preencher à mão»), e uma
   corrida sem distância nem tempo nunca se grava, nem pelo «Prosseguir» da folha das métricas.
   Na v1, como sempre. Mocks de RunRegistration.p2.v2.test.jsx. */
vi.setConfig({ testTimeout: 15000 });

vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('@formulas/runRecord.ts', () => ({ runRecordMoment: () => null }));

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), deleted: [] }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      delete: () => ({ eq: (...a1) => ({ eq: (...a2) => { mocks.deleted.push([a1, a2]); return Promise.resolve({ error: null }); } }) }),
    }),
    storage: {
      from: () => ({
        upload: (path) => Promise.resolve({ data: { path }, error: null }),
        createSignedUrl: (path) => Promise.resolve({ data: { signedUrl: `https://signed/${path}` }, error: null }),
        createSignedUrls: (paths) => Promise.resolve({ data: paths.map((p) => ({ signedUrl: `https://signed/${p}` })), error: null }),
        remove: () => Promise.resolve({ data: null, error: null }),
      }),
    },
  },
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));
vi.mock('../../lib/image', () => ({
  compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }),
}));

const PROFILE = { id: 'user-1' };
const PROVA = {
  id: 'race-1', name: 'Meia de Lisboa', date: todayISO(), location: 'Lisboa', distance_km: 21.0975,
  race_type: 'estrada', status: 'agendada', target_time: '1:52:00',
};

describe('Registar sem print · Design v2', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null });
    act(() => setDesignV2(true));
  });
  afterEach(() => act(() => setDesignV2(false)));

  it('sem imagem, o botão grava pelos campos e diz o que falta; com imagem, «Guardar corrida»', async () => {
    render(<RunRegistration onClose={vi.fn()} />);
    // 3.ª crítica: em vez de «Guardar corrida» desativado; 4.ª: sem nada escrito, diz o que falta.
    expect(screen.queryByRole('button', { name: /Analisar/ })).toBeNull();
    expect(screen.getByTestId('v2-runreg-save')).toHaveTextContent('Guardar corrida');
    // 8.ª crítica: o motivo por cima do botão, como nos outros registos.
    expect(screen.getByTestId('v2-runreg-save')).toHaveAccessibleDescription('Falta a distância e o tempo.');
    expect(screen.getByTestId('v2-runreg-save')).toBeDisabled();
    // A frase bate com o botão (3.ª crítica, revisão do 3cdf61e5).
    expect(screen.getByTestId('v2-reg-shot-hint')).toHaveTextContent('Com o print do relógio, eu leio os números. Sem print, preenche à mão e guarda.');
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['x'], 'print.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    expect(screen.queryByTestId('v2-reg-shot-hint')).toBeNull();
    expect(screen.queryByTestId('v2-runreg-save')).toBeNull();
  });

  it('na prova, «Guardar resultado» também fica desativado sem imagem', () => {
    useAppStore.setState({ raceEvents: [PROVA], runRacePrefill: { raceId: 'race-1' } });
    render(<RunRegistration onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Guardar resultado/ })).toBeDisabled();
    expect(screen.getByTestId('v2-reg-shot-hint')).toHaveTextContent('Para guardar, junta o print do relógio. Sem print, preenche à mão.');
  });

  it('à mão, sem distância nem tempo: o botão diz o que falta, desativado, e não grava', () => {
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent('Falta a distância e o tempo.');
    const b = screen.getByRole('button', { name: 'Guardar corrida' });
    expect(b).toBeDisabled();
    fireEvent.click(b);
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(screen.queryByTestId('missing-metrics-bottom-sheet')).toBeNull();
  });

  it('à mão, só com a distância: falta o tempo', async () => {
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.change(screen.getByLabelText(/Distância/), { target: { value: '8' } });
    expect(screen.getByRole('button', { name: 'Guardar corrida' })).toBeDisabled();
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent('Falta o tempo.');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

describe('Registar sem print · v1 igual', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null });
    act(() => setDesignV2(false));
  });

  it('«Guardar corrida» ativo sem imagem e sem a frase do v2', () => {
    render(<RunRegistration onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Guardar corrida/ })).toBeEnabled();
    expect(screen.queryByTestId('v2-reg-shot-hint')).toBeNull();
  });

  it('sem distância nem tempo, a v1 segue para a folha das métricas, como sempre', async () => {
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    expect(await screen.findByTestId('missing-metrics-bottom-sheet')).toBeInTheDocument();
    expect(screen.queryByText('Para guardar, faltam a distância e o tempo.')).toBeNull();
  });
});

describe('A folha «Métricas em falta»', () => {
  const props = { isOpen: true, onAddPhotos: vi.fn(), onGoManual: vi.fn(), onProceedAnyway: vi.fn(), onClose: vi.fn() };
  afterEach(() => act(() => setDesignV2(false)));

  it('v2, sem a distância e o tempo: não há «Prosseguir»; a frase do que falta', () => {
    act(() => setDesignV2(true));
    render(<MissingMetricsBottomSheet {...props} missingKeys={['distance_km', 'duration_seconds', 'cadence_spm']} />);
    expect(screen.queryByText('Prosseguir sem estas métricas')).toBeNull();
    expect(screen.getByTestId('missing-metrics-core')).toHaveTextContent('Sem a distância e o tempo a corrida não se guarda.');
  });

  it('v2, só métricas opcionais: «Prosseguir» em caixa normal, sem caixas aninhadas nem maiúsculas', () => {
    act(() => setDesignV2(true));
    render(<MissingMetricsBottomSheet {...props} missingKeys={['cadence_spm', 'splits']} />);
    const sheet = screen.getByTestId('missing-metrics-bottom-sheet');
    expect(screen.getByText('Prosseguir sem estas métricas').closest('button')).toHaveClass('v2-mm-proceed');
    expect(sheet.querySelector('.uppercase')).toBeNull();
    expect(sheet.querySelector('.v2-mm-body .rounded-2xl, .v2-mm-body .rounded-xl')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Métricas sugeridas (2)' })).toHaveClass('v2-label');
    expect(sheet.querySelectorAll('.v2-mm-row')).toHaveLength(2);
  });

  it('v1: a folha de sempre, com «Prosseguir» mesmo sem a distância', () => {
    render(<MissingMetricsBottomSheet {...props} missingKeys={['distance_km']} />);
    expect(screen.getByText('Prosseguir sem estas métricas')).toBeInTheDocument();
    expect(screen.getByText(/Métricas sugeridas \(1\):/)).toHaveClass('uppercase');
    expect(screen.queryByTestId('missing-metrics-core')).toBeNull();
  });
});

describe('Revisão da 2.ª crítica · o guard da distância e do tempo', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null });
    act(() => setDesignV2(true));
  });
  afterEach(() => act(() => setDesignV2(false)));

  it('na prova, o tempo oficial conta como tempo (sem o tempo do relógio)', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-p', name: 'Meia de Lisboa', distance_km: 21.1, duration_seconds: 6700, details: {} } }, error: null });
    useAppStore.setState({ raceEvents: [PROVA], runRacePrefill: { raceId: 'race-1' } });
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '21.1' } });
    fireEvent.change(document.getElementById('rr-tempo-oficial'), { target: { value: '1:51:40' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    // Passa o guard: segue para a gravação (ou para a folha das métricas opcionais, como sempre).
    await waitFor(() => expect(mocks.invoke.mock.calls.length > 0 || !!screen.queryByTestId('missing-metrics-bottom-sheet')).toBe(true));
    expect(screen.queryByText(/Para guardar, falta/)).toBeNull();
  });

  it('nos treinos de repetições a distância é opcional: só com o tempo, grava', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-i', name: 'Intervalos', duration_seconds: 2400, details: {} } }, error: null });
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.change(document.getElementById('rr-tipo-de-treino'), { target: { value: 'intervalos' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '40:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    // Passa o guard: segue para a gravação (ou para a folha das métricas opcionais, como sempre).
    await waitFor(() => expect(mocks.invoke.mock.calls.length > 0 || !!screen.queryByTestId('missing-metrics-bottom-sheet')).toBe(true));
    expect(screen.queryByText(/Para guardar, falta/)).toBeNull();
  });

  it('a editar uma corrida que já existe, o guard nunca trava', async () => {
    const antiga = { id: 'r-old', name: 'Corrida antiga', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: null, duration_seconds: null, details: {}, photo_paths: [] };
    useAppStore.setState({ runs: [antiga] });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-old" />);
    fireEvent.change(screen.getByLabelText(/Nome da corrida/), { target: { value: 'Corrida antiga, editada' } });
    fireEvent.click(await screen.findByRole('button', { name: /Guardar alterações/ }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Para guardar, falta/)).toBeNull();
  });
});

/* 21.ª crítica, P1: com os prints lidos, guardar sem a distância e sem o tempo trava, como à mão (guardarSemNumeros.test).
   Um print só com a FC já não cria uma corrida vazia. A folha «Métricas em falta» e a pergunta de apagar ficam para a
   corrida que volta do servidor sem eles (a leitura trouxe-os, a corrida gravada não), e para as que já estão na base. */
const LIDO = { distance_km: 10, duration_seconds: 3000, avg_heart_rate_bpm: 150 };

describe('21.ª crítica · um print só com a FC já não cria uma corrida vazia', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.invoke.mockReset();
    mocks.deleted.length = 0;
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null });
    act(() => setDesignV2(true));
  });
  afterEach(() => act(() => setDesignV2(false)));

  const lerSoFC = async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { avg_heart_rate_bpm: 150 } }, error: null });
    render(<RunRegistration onClose={vi.fn()} />);
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['x'], 'print.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await screen.findByTestId('v2-reg-confirm');
  };

  it('guardar trava: a frase, o foco na distância e nenhum pedido; nem folha nem pergunta de apagar', async () => {
    await lerSoFC();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    expect(await screen.findByText('Para guardar, faltam a distância e o tempo.')).toBeInTheDocument();
    expect(document.activeElement?.id).toBe('rr-distancia');
    expect(mocks.invoke).toHaveBeenCalledTimes(1); // só a leitura
    expect(screen.queryByTestId('missing-metrics-bottom-sheet')).toBeNull();
    expect(screen.queryByText(/A corrida ficou guardada sem distância e sem tempo/)).toBeNull();
  });

  it('tem saída: os campos ficam à vista, escrevem-se ali, e guarda com os prints', async () => {
    await lerSoFC();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await screen.findByText('Para guardar, faltam a distância e o tempo.');
    mocks.invoke.mockResolvedValueOnce({ data: { run: { id: 'r1', name: 'Corrida', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 10, duration_seconds: 3000, details: {}, photo_paths: ['user-1/a.jpg'] } }, error: null });
    expect(document.getElementById('rr-distancia')).not.toBeDisabled();
    expect(document.getElementById('rr-duracao')).not.toBeDisabled();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '50:00' } });
    expect(screen.getByAltText('Print 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const { body } = mocks.invoke.mock.calls[1][1];
    expect(body.images).toHaveLength(1);
    expect(body.typed).toMatchObject({ distance_km: 10, duration_seconds: 3000, avg_heart_rate_bpm: 150 });
  });
});

describe('Revisão da 2.ª crítica · a corrida criada vazia pelo caminho do print', () => {
  const vazia = { id: 'run-vazia', name: 'Corrida de Hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: null, duration_seconds: null, details: {}, photo_paths: ['user-1/a.jpg'] };
  beforeEach(() => {
    window.localStorage.clear();
    mocks.invoke.mockReset();
    mocks.deleted.length = 0;
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null });
    act(() => setDesignV2(true));
  });
  afterEach(() => act(() => setDesignV2(false)));

  const chegarAFolha = async (onClose) => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: LIDO }, error: null })
      .mockResolvedValueOnce({ data: { run: vazia }, error: null });
    render(<RunRegistration onClose={onClose} />);
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['x'], 'print.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await screen.findByTestId('v2-reg-confirm');
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    return screen.findByTestId('missing-metrics-bottom-sheet');
  };

  // 19.ª crítica, P2: depois de «Ler e preencher» o botão sai e o foco caía no body.
  it('depois de «Ler e preencher», o ecrã sobe ao topo e o foco vai para o título', async () => {
    const sobe = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    onTestFinished(() => sobe.mockRestore());
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { avg_heart_rate_bpm: 150 } }, error: null });
    render(<RunRegistration onClose={() => {}} />);
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['x'], 'print.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    const ler = screen.getByRole('button', { name: 'Ler e preencher' });
    ler.focus();
    fireEvent.click(ler);
    await screen.findByTestId('v2-reg-confirm');
    await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'));
    expect(sobe).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  });

  it('a folha diz, junto de «Preencher à mão», que faltam os dois; fechar a folha pergunta se apaga', async () => {
    const onClose = vi.fn();
    const folha = await chegarAFolha(onClose);
    expect(within(folha).getByTestId('missing-metrics-core-manual')).toHaveTextContent('À mão: falta a distância e o tempo.');
    expect(within(folha).getByRole('button', { name: /Preencher à mão/ })).toHaveAttribute('aria-describedby', 'missing-metrics-core-manual');
    fireEvent.click(within(folha).getByRole('button', { name: /Fechar/ }));
    expect(await screen.findByText(/A corrida ficou guardada sem distância e sem tempo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar corrida' }));
    await waitFor(() => expect(mocks.deleted).toHaveLength(1));
    expect(mocks.deleted[0][0]).toEqual(['id', 'run-vazia']);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('sem confirmar, nada se apaga', async () => {
    const onClose = vi.fn();
    const folha = await chegarAFolha(onClose);
    fireEvent.click(within(folha).getByRole('button', { name: /Fechar/ }));
    await screen.findByText(/A corrida ficou guardada sem distância e sem tempo/);
    fireEvent.click(screen.getByRole('button', { name: 'Manter' }));
    expect(mocks.deleted).toHaveLength(0);
    await waitFor(() => expect(screen.queryByText(/A corrida ficou guardada sem distância e sem tempo/)).toBeNull());
  });

  // 18.ª crítica, P2: «Sair sem guardar» abria «Eliminar a corrida?» por cima dele.
  it('sair pelo ✕ com alterações: um diálogo de cada vez, e o «Manter e sair» diz o que faz', async () => {
    const onClose = vi.fn();
    const folha = await chegarAFolha(onClose);
    fireEvent.click(within(folha).getByRole('button', { name: /Fechar/ }));
    await screen.findByText(/A corrida ficou guardada sem distância e sem tempo/);
    fireEvent.click(screen.getByRole('button', { name: 'Manter' }));
    await waitFor(() => expect(screen.queryByText(/A corrida ficou guardada sem distância e sem tempo/)).toBeNull());
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '5' } });
    fireEvent.click(screen.getAllByRole('button', { name: /Fechar|Sair/ })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Sair sem guardar' }));
    await screen.findByText(/A corrida ficou guardada sem distância e sem tempo/);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Sair sem guardar' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Manter e sair' }));
    expect(mocks.deleted).toHaveLength(0);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe('Revisão do 85ad7d3c · apagar a corrida vazia como o cartão', () => {
  const vazia = { id: 'run-vazia', name: 'Corrida de Hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: null, duration_seconds: null, details: {}, photo_paths: ['user-1/a.jpg'] };
  let reload;
  beforeEach(() => {
    window.localStorage.clear();
    mocks.invoke.mockReset();
    mocks.deleted.length = 0;
    reload = vi.fn(() => Promise.resolve());
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null, reloadAfterRunDeleted: reload });
    act(() => setDesignV2(true));
  });
  afterEach(() => act(() => setDesignV2(false)));

  const chegarAFolha = async (run, onClose) => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: LIDO }, error: null })
      .mockResolvedValueOnce({ data: { run }, error: null });
    render(<ToastProvider><RunRegistration onClose={onClose} /></ToastProvider>);
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['x'], 'print.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await screen.findByTestId('v2-reg-confirm');
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    return screen.findByTestId('missing-metrics-bottom-sheet');
  };

  it('depois de apagar: reloadAfterRunDeleted (o plano e o balanço da prova) e o aviso «Corrida eliminada»', async () => {
    const onClose = vi.fn();
    const folha = await chegarAFolha(vazia, onClose);
    fireEvent.click(within(folha).getByRole('button', { name: /Fechar/ }));
    await screen.findByText(/A corrida ficou guardada sem distância e sem tempo/);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar corrida' }));
    await waitFor(() => expect(mocks.deleted).toHaveLength(1));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Corrida eliminada')).toBeInTheDocument();
    expect(useAppStore.getState().runs.some((r) => r.id === 'run-vazia')).toBe(false);
  });

  it('uma prova só com o tempo oficial não é vazia: fechar a folha não pergunta se apaga', async () => {
    const soOficial = { ...vazia, id: 'run-oficial', details: { official_time_seconds: 2865 } };
    const folha = await chegarAFolha(soOficial, vi.fn());
    fireEvent.click(within(folha).getByRole('button', { name: /Fechar/ }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/A corrida ficou guardada sem distância e sem tempo/)).toBeNull();
    expect(mocks.deleted).toHaveLength(0);
    expect(reload).not.toHaveBeenCalled();
  });
});
