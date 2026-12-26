import React from 'react';
import { render, screen, fireEvent, waitFor, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useAppStore } from '../../store';
import RunRegistration from './RunRegistration';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO } from '../../lib/utils';

/* 3.ª crítica do Design v2 (2026-11-30), P1: o registo de corrida à mão. O passo 5 fechado, o
   esforço em duas linhas de 5 com 44 px, o cabeçalho fixo, «Guardar corrida» sem imagem e o aviso
   de saída sem «Gravar e sair» quando falta o essencial. A v1 não muda. Mocks do critica2. */
vi.setConfig({ testTimeout: 15000 });

/* Acertos do «Guardar e sair», 1: `primeiro.falha` faz o fecho rebentar depois de gravado, uma vez por unidade. */
const primeiro = vi.hoisted(() => ({ falha: 0 }));
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => { if (primeiro.falha > 0) { primeiro.falha -= 1; throw new Error('rebentou depois de gravar'); } return null; } }));
vi.mock('@formulas/runRecord.ts', () => ({ runRecordMoment: () => null }));

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), signedFail: 0, signedHold: null }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ error: null }) }) }),
    }),
    storage: {
      from: () => ({
        upload: (path) => Promise.resolve({ data: { path }, error: null }),
        createSignedUrl: (path) => Promise.resolve({ data: { signedUrl: `https://signed/${path}` }, error: null }),
        createSignedUrls: (paths) => (mocks.signedHold ? new Promise((r) => { mocks.signedHold = () => r({ data: paths.map((p) => ({ signedUrl: `https://signed/${p}` })), error: null }); }) : mocks.signedFail > 0 && mocks.signedFail--
          ? Promise.resolve({ data: null, error: { message: 'sem rede' } })
          : Promise.resolve({ data: paths.map((p) => ({ signedUrl: `https://signed/${p}` })), error: null })),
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
const CSS = readFileSync(resolve(__dirname, '../../styles/v2-runreg.css'), 'utf8');
// O cabeçalho fixo passou para as peças partilhadas dos registos (14.ª crítica, P2).
const SHARED_CSS = readFileSync(resolve(__dirname, '../../styles/v2-registo-partilhado.css'), 'utf8');
const rule = (sel, css = CSS) => {
  const i = css.indexOf(`${sel} {`);
  return i < 0 ? '' : css.slice(i, css.indexOf('}', i));
};
const aMao = () => {
  render(<RunRegistration onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('v2-reg-manual'));
};

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset();
  useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null });
});
afterEach(() => act(() => setDesignV2(false)));

describe('O registo à mão · Design v2', () => {
  beforeEach(() => act(() => setDesignV2(true)));

  it('o passo 5 começa fechado: «Mais dados», sem contagem; abre ao tocar', () => {
    aMao();
    const passo5 = screen.getByTestId('v2-reg-step5');
    expect(passo5.tagName).toBe('DETAILS');
    expect(passo5).not.toHaveAttribute('open');
    const resumo = passo5.querySelector('summary');
    expect(resumo).toHaveTextContent('Mais dados (frequência cardíaca, cadência, desnível…)');
    expect(resumo).not.toHaveTextContent('preenchido');
    // Os campos continuam lá (os mesmos ids), só fechados.
    expect(within(passo5).getByLabelText('Frequência cardíaca média (batimentos por minuto)')).toBeInTheDocument();
    fireEvent.click(resumo);
    expect(passo5).toHaveAttribute('open');
  });

  it('a editar uma corrida com dados guardados: o passo 5 abre sozinho, com a contagem', async () => {
    const antiga = {
      id: 'r-old', name: 'Corrida antiga', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 8, duration_seconds: 2700,
      details: { avg_heart_rate_bpm: 152, cadence_spm: 170 }, photo_paths: [],
    };
    useAppStore.setState({ runs: [antiga] });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-old" />);
    const passo5 = await screen.findByTestId('v2-reg-step5');
    await waitFor(() => expect(passo5).toHaveAttribute('open'));
    expect(passo5.querySelector('summary')).toHaveTextContent('· 2 preenchidos');
  });

  // 16.ª crítica, P3: numa edição sem mudanças, «Guardar alterações» desativado, como no Perfil.
  it('a editar sem mudanças, «Guardar alterações» desativado; mudado um campo, ativa', async () => {
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-old" />);
    await screen.findByTestId('v2-reg-step5');
    expect(screen.getByRole('button', { name: 'Guardar alterações' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '9' } });
    expect(screen.getByRole('button', { name: 'Guardar alterações' })).toBeEnabled();
  });

  /* 21.ª crítica, n.º 4: guardar a edição escrevia a lista do desenho, e uma corrida gravada entretanto desaparecia. */
  it('a editar, a resposta não repõe a lista antiga: a corrida gravada entretanto fica', async () => {
    const antiga = { id: 'r-old', name: 'Corrida antiga', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 8, duration_seconds: 2700, details: {}, photo_paths: [] };
    useAppStore.setState({ runs: [antiga] });
    let chega;
    mocks.invoke.mockReturnValue(new Promise((r) => { chega = r; }));
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-old" />);
    await screen.findByTestId('v2-reg-step5');
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar alterações' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    const nova = { ...antiga, id: 'r-nova', name: 'Rodagem' };
    act(() => { useAppStore.setState({ runs: [...useAppStore.getState().runs, nova] }); });
    await act(async () => { chega({ data: { run: { ...antiga, distance_km: 9 } }, error: null }); });
    await waitFor(() => expect(useAppStore.getState().runs.find((r) => r.id === 'r-old').distance_km).toBe(9));
    expect(useAppStore.getState().runs.map((r) => r.id)).toEqual(['r-old', 'r-nova']);
  });

  // 19.ª crítica, P2: apagar a distância e o tempo de uma corrida gravada e guardar levava null aos dois.
  it('a editar, apagar a distância e o tempo que a corrida tinha não deixa guardar e diz o que falta', async () => {
    const antiga = { id: 'r-old', name: 'Corrida antiga', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 8, duration_seconds: 2700, details: {}, photo_paths: [] };
    useAppStore.setState({ runs: [antiga] });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-old" />);
    await screen.findByTestId('v2-reg-step5');
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar alterações' }));
    expect(await screen.findByText('Para guardar, faltam a distância e o tempo.')).toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('escrever um dado no passo 5 conta-o no resumo', () => {
    aMao();
    const passo5 = screen.getByTestId('v2-reg-step5');
    fireEvent.change(within(passo5).getByLabelText('Calorias (quilocalorias)'), { target: { value: '450' } });
    expect(passo5.querySelector('summary')).toHaveTextContent('· 1 preenchido');
  });

  it('o esforço: duas linhas de 5, cada botão com 44×44 px; o grupo tem nome e cada botão diz se está escolhido', () => {
    aMao();
    const grupo = screen.getByRole('group', { name: 'Esforço (1 a 10)' });
    const botoes = within(grupo).getAllByRole('button');
    expect(botoes).toHaveLength(10);
    expect(grupo).toHaveClass('v2-runreg-effort');
    expect(rule('.v2-runreg-effort')).toMatch(/grid-template-columns: repeat\(5, minmax\(44px, 1fr\)\)/);
    expect(rule('.v2-runreg-effort > button')).toMatch(/min-width: 44px/);
    expect(rule('.v2-runreg-effort > button')).toMatch(/min-height: 44px/);
    expect(botoes[6]).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(botoes[6]);
    expect(botoes[6]).toHaveAttribute('aria-pressed', 'true');
    expect(botoes[0]).toHaveAttribute('aria-pressed', 'false');
  });

  it('o cabeçalho (o título e o X) fica fixo com o scroll, por baixo do cabeçalho da app', () => {
    aMao();
    const cab = screen.getByTestId('reg-head-sticky');
    expect(cab).toHaveClass('reg-head-sticky');
    expect(within(cab).getByRole('button', { name: 'Fechar' })).toBeInTheDocument();
    expect(within(cab).getByRole('heading', { name: 'Nova corrida' })).toBeInTheDocument();
    // Por baixo do cabeçalho da app e, com a conta a apagar, também do aviso (--deletion-banner-h).
    expect(rule('.reg-head-sticky', SHARED_CSS)).toMatch(/position: sticky; top: calc\(var\(--header-h, 0px\) \+ var\(--deletion-banner-h, 0px\)\)/);
    // O <main> e o <body> (overflow-y: auto, mas quem rola é a raiz) deixam o overflow enquanto ele está no ecrã.
    expect(SHARED_CSS).toMatch(/html\.design-v2 body:has\(\.reg-head-sticky\),\s*html\.design-v2 main:has\(\.reg-head-sticky\) \{ overflow: visible; \}/);
  });

  it('«Preencher à mão» da folha das métricas em falta, com o que falta no passo 5: abre-o e leva o foco ao campo', async () => {
    // Por print, a folha já não aparece ao guardar (21.ª crítica, n.º 5): chega-se a ela pelo «Juntar mais dados» da análise.
    const run = { id: 'run-p', name: 'Corrida de Hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 10, duration_seconds: 3000, details: {}, photo_paths: ['user-1/a.jpg'] };
    useAppStore.setState({ runs: [run], runMoreData: { runId: 'run-p', missing: ['avg_heart_rate_bpm', 'cadence_spm'] } });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="run-p" />);
    const folha = await screen.findByTestId('missing-metrics-bottom-sheet');
    fireEvent.click(within(folha).getByRole('button', { name: /Preencher à mão/ }));
    const passo5 = await screen.findByTestId('v2-reg-step5');
    await waitFor(() => expect(passo5).toHaveAttribute('open'));
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('rr-fc-media-bpm')));
  });

  it('«Preencher à mão» com só as zonas de frequência cardíaca em falta: abre o passo 5 e o foco vai para o grupo das zonas', async () => {
    const tudo = { avg_heart_rate_bpm: 150, cadence_spm: 170, elevation_gain_m: 50, sweat_loss_ml: 500, ground_contact_time_ms: 240, aerobic_threshold_bpm: 150, splits: [{ distance_km: 1, time_seconds: 300 }] };
    const run = { id: 'run-z', name: 'Corrida de Hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 10, duration_seconds: 3000, details: tudo, photo_paths: ['user-1/a.jpg'] };
    useAppStore.setState({ runs: [run], runMoreData: { runId: 'run-z', missing: ['hr_zones'] } });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="run-z" />);
    const folha = await screen.findByTestId('missing-metrics-bottom-sheet');
    fireEvent.click(within(folha).getByRole('button', { name: /Preencher à mão/ }));
    const passo5 = await screen.findByTestId('v2-reg-step5');
    await waitFor(() => expect(passo5).toHaveAttribute('open'));
    const zonas = screen.getByRole('group', { name: /Zonas de frequência cardíaca/ });
    await waitFor(() => expect(zonas.contains(document.activeElement)).toBe(true));
  });

  it('sem imagem, «Guardar corrida» grava pelos campos (o caminho manual)', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-m', name: 'Corrida de Hoje', distance_km: 8, duration_seconds: 2700, details: {} } }, error: null });
    aMao();
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    const guardar = screen.getByRole('button', { name: /Guardar corrida/ });
    // Gravar pelos campos não é a Carol: o botão primário neutro do v2 (4.ª crítica, P1).
    expect(guardar).toHaveClass('v2-btn');
    expect(screen.queryByRole('button', { name: /Analisar/ })).toBeNull();
    fireEvent.click(guardar);
    // Passa o guard: segue para a gravação pelos campos (ou para a folha das métricas opcionais).
    await waitFor(() => expect(mocks.invoke.mock.calls.length > 0 || !!screen.queryByTestId('missing-metrics-bottom-sheet')).toBe(true));
    if (mocks.invoke.mock.calls.length) {
      const [fn, opts] = mocks.invoke.mock.calls[0];
      expect(fn).toBe('analyze-run');
      expect(opts.body.mode).toBe('manual');
    }
    expect(screen.queryByText(/Para guardar, falta/)).toBeNull();
  });

  it('o aviso de saída com campos em falta: diz o que falta, sem «Gravar e sair»; «Sair sem gravar» e «Continuar»', async () => {
    aMao();
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    const aviso = await screen.findByTestId('unsaved-missing');
    expect(aviso).toHaveTextContent('Para guardar, falta o tempo.');
    expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sair sem guardar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeInTheDocument();
  });

  /* 16.ª crítica, P2: com um campo por corrigir, «Guardar e sair» não ia dar. */
  it('o aviso de saída com um campo por corrigir: diz o que corrigir, sem «Guardar e sair»', async () => {
    aMao();
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '5:99' } }); // três algarismos são minutos (17.ª crítica)
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(await screen.findByTestId('unsaved-missing')).toHaveTextContent(/^Por corrigir: /);
    expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull();
  });

  /* Revisão do 16.º lote, B1: «800m» na distância dava 800 km, e «12 kg» lia-se 12 km. */
  it('a distância com outra unidade não se lê: diz a conta, ou que o campo é em km', () => {
    aMao();
    const km = screen.getByLabelText('Distância (km)');
    fireEvent.change(km, { target: { value: '800m' } });
    fireEvent.blur(km);
    expect(km).toHaveAccessibleDescription('800 m são 0,8 km: escreve 0,8.');
    fireEvent.input(km);
    fireEvent.change(km, { target: { value: '12 kg' } });
    fireEvent.blur(km);
    expect(km).toHaveAccessibleDescription('Este campo é em km: escreve só o número, sem «kg».');
    fireEvent.input(km);
    fireEvent.change(km, { target: { value: '12km' } });
    fireEvent.blur(km);
    expect(km).not.toHaveAttribute('aria-invalid');
  });

  it('o aviso de saída com tudo o que é preciso: «Gravar e sair» como antes', async () => {
    aMao();
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(await screen.findByRole('button', { name: 'Guardar e sair' })).toBeInTheDocument();
    expect(screen.queryByTestId('unsaved-missing')).toBeNull();
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeInTheDocument();
  });
});

describe('O registo à mão · valores impossíveis (8.ª crítica)', () => {
  beforeEach(() => act(() => setDesignV2(true)));

  // 15.ª crítica, P3: «-3» dizia «Falta a distância.», com o botão desativado.
  it('«-3» km não falta: o botão fica ativo e o campo diz o erro de valor', async () => {
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '-3' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '30:00' } });
    expect(screen.queryByText('Falta a distância.')).toBeNull();
    const guardar = screen.getByTestId('v2-runreg-save');
    expect(guardar).not.toBeDisabled();
    fireEvent.click(guardar);
    await waitFor(() => expect(document.getElementById('rr-distancia')).toHaveAttribute('aria-invalid', 'true'));
    expect(document.body.textContent).toMatch(/Escreve um valor entre/);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('10 km em 12:00 não se grava: diz porquê, e «Usar 1:12:00» corrige', async () => {
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    const tempo = document.getElementById('rr-duracao');
    fireEvent.change(tempo, { target: { value: '12:00' } });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    expect(await screen.findByTestId('rr-duracao-erro')).toHaveTextContent('12:00 em 10 km dá 1:12 /km. Querias dizer 1:12:00?');
    await waitFor(() => expect(tempo).toHaveFocus());
    expect(mocks.invoke).not.toHaveBeenCalled();
    // Num treino, sem o âmbar da prova (16.ª crítica, P3).
    expect(screen.getByRole('button', { name: 'Usar 1:12:00' })).not.toHaveClass('is-race');
    screen.getByRole('button', { name: 'Usar 1:12:00' }).focus();
    fireEvent.click(screen.getByRole('button', { name: 'Usar 1:12:00' }));
    expect(tempo).toHaveValue('1:12:00');
    // O foco volta ao campo, não ao título (18.ª crítica, P2).
    await waitFor(() => expect(tempo).toHaveFocus());
    expect(screen.queryByTestId('rr-duracao-erro')).not.toBeInTheDocument();
    expect(screen.getByTestId('v2-reg-pace')).toHaveTextContent('7:12 /km');
  });

  it('«25:99» não é um tempo: diz-se no campo e não se grava (10.ª crítica)', async () => {
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '5' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '25:99' } });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    expect(await screen.findByTestId('rr-duracao-erro')).toHaveTextContent('25:99 não é um tempo: os minutos e os segundos vão até 59.');
    expect(screen.queryByRole('button', { name: /^Usar/ })).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('o ritmo aparece assim que há distância e tempo', () => {
    aMao();
    expect(screen.queryByTestId('v2-reg-pace')).not.toBeInTheDocument();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '50:00' } });
    expect(screen.getByTestId('v2-reg-pace')).toHaveTextContent('5:00 /km');
  });
});

describe('O registo à mão · Guardar grava logo (8.ª crítica)', () => {
  beforeEach(() => act(() => setDesignV2(true)));
  const gravada = {
    id: 'run-m', name: 'Corrida de hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', effort_rpe: null, notes: null, shoe_id: null,
    distance_km: 8, duration_seconds: 2700, details: {}, photo_paths: [],
  };
  const guardar = async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { run: gravada }, error: null });
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    return screen.findByTestId('record-confirmation');
  };

  it('não pergunta pelas métricas: grava, e a confirmação oferece «Juntar mais dados»', async () => {
    const confirmacao = await guardar();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('missing-metrics-bottom-sheet')).toBeNull();
    expect(within(confirmacao).getByRole('button', { name: 'Continuar' })).toBeInTheDocument();
    expect(within(confirmacao).getByRole('button', { name: 'Juntar mais dados' })).toBeInTheDocument();
  });

  it('o que se junta depois atualiza essa corrida (run_id), nunca cria outra', async () => {
    const confirmacao = await guardar();
    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Juntar mais dados' }));
    fireEvent.click(within(await screen.findByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Preencher à mão/ }));
    expect(await screen.findByTestId('run-already-saved')).toBeInTheDocument();
    fireEvent.change(document.getElementById('rr-fc-media-bpm'), { target: { value: '151' } });
    mocks.invoke.mockResolvedValueOnce({ data: { run: { ...gravada, details: { avg_heart_rate_bpm: 151 } } }, error: null });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    const outra = await screen.findByTestId('record-confirmation');
    const { body } = mocks.invoke.mock.calls[1][1];
    expect(body.run_id).toBe('run-m');
    expect(body.client_request_id).toBeUndefined();
    expect(body.avg_heart_rate_bpm).toBe(151);
    expect(useAppStore.getState().runs.map((r) => r.id)).toEqual(['run-m']);
    // Não se insiste: a segunda confirmação já não oferece.
    expect(within(outra).queryByRole('button', { name: 'Juntar mais dados' })).toBeNull();
  });

  // 19.ª crítica, P2: o aviso dizia que as alterações se perdiam, com a corrida já guardada.
  it('«Juntar mais dados» e sair sem mexer: fecha sem «Tens alterações por guardar»', async () => {
    const onClose = vi.fn();
    mocks.invoke.mockResolvedValueOnce({ data: { run: gravada }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    const confirmacao = await screen.findByTestId('record-confirmation');
    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Juntar mais dados' }));
    fireEvent.click(within(await screen.findByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Preencher à mão/ }));
    await screen.findByTestId('run-already-saved');
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    expect(screen.queryByText(/alterações por guardar/)).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });

  it('um print junto depois: reanalisa essa corrida, e o que ele escreveu à mão ganha', async () => {
    const confirmacao = await guardar();
    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Juntar mais dados' }));
    fireEvent.click(within(await screen.findByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Mais prints/ }));
    await fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'print.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    mocks.invoke.mockResolvedValueOnce({ data: { run: { ...gravada, photo_paths: ['user-1/a.jpg'] } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const { body } = mocks.invoke.mock.calls[1][1];
    expect(body.run_id).toBe('run-m');
    expect(body.images).toEqual(['AAA']);
    expect(body.typed).toMatchObject({ distance_km: 8, duration_seconds: 2700 });
  });

  it('guardar outra vez sem mudar nada fecha, sem a voltar a analisar', async () => {
    const confirmacao = await guardar();
    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Juntar mais dados' }));
    fireEvent.click(within(await screen.findByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Preencher à mão/ }));
    fireEvent.click(await screen.findByTestId('v2-runreg-save'));
    await screen.findByTestId('record-confirmation');
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
});

describe('O registo à mão · uma corrida do plano já gravada (revisão de 2026-12-13)', () => {
  const ITEM = { id: 'i1', plan_id: 'p1', kind: 'corrida', training_type: 'continuo', planned_date: todayISO(), status: 'pendente', target_distance_km: 10, target_duration: 3000 };
  const gravada = {
    id: 'run-m', name: 'Corrida contínua · 10 km', date: todayISO(), kind: 'treino', training_type: 'continuo', effort_rpe: null, notes: null, shoe_id: null,
    distance_km: 10, duration_seconds: 3000, details: {}, photo_paths: [],
  };
  const original = useAppStore.getState().completePlanItem;
  let completar;
  beforeEach(() => {
    act(() => setDesignV2(true));
    completar = vi.fn(async () => true);
    useAppStore.setState({ coachPlans: [{ id: 'p1', status: 'aceite' }], coachPlanItems: [ITEM], planItemPrefill: ITEM, completePlanItem: completar });
  });
  afterEach(() => useAppStore.setState({ coachPlans: [], coachPlanItems: [], planItemPrefill: null, completePlanItem: original }));

  // Grava com os alvos do plano por mexer, e abre a folha do «Juntar mais dados».
  const gravarEJuntar = async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { run: gravada }, error: null });
    render(<RunRegistration onClose={vi.fn()} />);
    const manual = screen.queryByTestId('v2-reg-manual');
    if (manual) fireEvent.click(manual);
    expect(document.getElementById('rr-distancia')).toHaveValue('10');
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    fireEvent.click(within(await screen.findByTestId('record-confirmation')).getByRole('button', { name: 'Juntar mais dados' }));
    return screen.findByTestId('missing-metrics-bottom-sheet');
  };
  const redePendurada = () => {
    let soltar;
    completar.mockImplementation(() => new Promise((r) => { soltar = () => r(true); }));
    mocks.invoke.mockResolvedValue({ data: { run: { ...gravada, id: 'run-2' } }, error: null });
    return () => act(async () => { soltar(); });
  };

  it('dois toques em «Guardar corrida» com a rede pendurada: uma só corrida', async () => {
    const folha = await gravarEJuntar();
    fireEvent.click(within(folha).getByRole('button', { name: /Preencher à mão/ }));
    const soltar = redePendurada();
    const botao = await screen.findByTestId('v2-runreg-save');
    // No mesmo gesto, antes de o ecrã redesenhar: a guarda é síncrona.
    act(() => { botao.click(); botao.click(); });
    expect(screen.getByTestId('v2-runreg-save')).toBeDisabled();
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    await soltar();
    expect(await screen.findByTestId('record-confirmation')).toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(completar).toHaveBeenCalledTimes(2); // ao gravar e ao fechar
    expect(useAppStore.getState().runs.map((r) => r.id)).toEqual(['run-m']);
  });

  it('«Prosseguir» e logo «Guardar corrida» com a rede pendurada: uma só corrida', async () => {
    const folha = await gravarEJuntar();
    const soltar = redePendurada();
    fireEvent.click(within(folha).getByRole('button', { name: /Prosseguir/ }));
    fireEvent.click(await screen.findByTestId('v2-runreg-save'));
    await soltar();
    expect(await screen.findByTestId('record-confirmation')).toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().runs.map((r) => r.id)).toEqual(['run-m']);
  });

  it('se o item do plano falhar, a corrida fecha na mesma', async () => {
    const folha = await gravarEJuntar();
    completar.mockRejectedValue(new Error('rede'));
    fireEvent.click(within(folha).getByRole('button', { name: /Prosseguir/ }));
    expect(await screen.findByTestId('record-confirmation')).toBeInTheDocument();
  });

  it('primeira gravação, e a app fecha antes de o item do plano responder: reabrir retoma a mesma corrida', async () => {
    completar.mockImplementation(() => new Promise(() => {}));
    mocks.invoke.mockResolvedValue({ data: { run: { ...gravada, distance_km: 10.5 } }, error: null });
    const { unmount } = render(<RunRegistration onClose={vi.fn()} />);
    const manual = screen.queryByTestId('v2-reg-manual');
    if (manual) fireEvent.click(manual);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10.5' } });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    // Logo que o servidor responde, sem esperar pelo debounce do rascunho.
    await waitFor(() => expect(completar).toHaveBeenCalled());
    expect(JSON.parse(localStorage.getItem('ironcoach:corrida-rascunho:nova:i1'))).toMatchObject({ createdRun: { id: 'run-m' }, createdManual: true, origens: {}, runDistance: '10.5' });
    unmount();
    completar.mockImplementation(async () => true);
    render(<RunRegistration onClose={vi.fn()} />);
    expect(await screen.findByTestId('run-already-saved')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    expect(await screen.findByTestId('record-confirmation')).toBeInTheDocument();
    expect(mocks.invoke.mock.calls.slice(1).every(([, o]) => o.body.run_id === 'run-m')).toBe(true);
    expect(useAppStore.getState().runs.map((r) => r.id)).toEqual(['run-m']);
    expect(JSON.parse(localStorage.getItem('ironcoach:corrida-rascunho:nova:i1'))?.createdRun).toBeUndefined();
  });

  it('gravada e por fechar, o «+» sem o treino do plano também a retoma, sem uma segunda corrida', async () => {
    localStorage.setItem('ironcoach:corrida-rascunho:nova:i1', JSON.stringify({ runDate: todayISO(), runDistance: '10', createdRun: gravada, createdManual: true }));
    useAppStore.setState({ planItemPrefill: null });
    render(<RunRegistration onClose={vi.fn()} />);
    expect(await screen.findByTestId('run-already-saved')).toBeInTheDocument();
  });

  it('primeira gravação com o item do plano a falhar: a corrida fecha na mesma', async () => {
    completar.mockRejectedValue(new Error('rede'));
    await gravarEJuntar();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it('juntar um print depois: a distância e o tempo gravados com os alvos do plano vão como escritos', async () => {
    const folha = await gravarEJuntar();
    fireEvent.click(within(folha).getByRole('button', { name: /Mais prints/ }));
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    mocks.invoke.mockResolvedValueOnce({ data: { run: gravada }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body.typed).toMatchObject({ distance_km: 10, duration_seconds: 3000 });
  });
});

describe('O registo à mão · v1 igual', () => {
  beforeEach(() => act(() => setDesignV2(false)));

  it('sem «Mais dados», sem o grupo do esforço novo, sem cabeçalho fixo; «Guardar corrida»; o aviso de sempre', async () => {
    render(<RunRegistration onClose={vi.fn()} />);
    expect(screen.queryByTestId('v2-reg-step5')).toBeNull();
    expect(screen.queryByTestId('v2-runreg-effort')).toBeNull();
    expect(screen.queryByRole('group', { name: /Esforço/ })).toBeNull();
    // Lote 7: os botões do esforço da v1 também dizem se estão escolhidos (o conjunto fechado); nenhum de início.
    // Só o tipo de registo começa escolhido, e diz-se (8.ª crítica).
    expect([...document.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent)).toEqual(['Treino']);
    expect(screen.queryByTestId('reg-head-sticky')).toBeNull();
    expect(screen.getByRole('button', { name: /Guardar corrida/ })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Analisar/ })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(await screen.findByRole('button', { name: 'Guardar e sair' })).toBeInTheDocument();
    expect(screen.queryByTestId('unsaved-missing')).toBeNull();
  });
});

/* 4.ª crítica do Design v2 (P2): a validação junto aos campos, sem o modal «Dados Incompletos»; o
   botão diz o que falta; o ✓ do passo só depois de uma ação do atleta. */
describe('O registo à mão · a validação no sítio', () => {
  beforeEach(() => act(() => setDesignV2(true)));

  it('sem o nome: a mensagem junto ao campo do nome, o foco nele, e nada de «Dados Incompletos»', async () => {
    aMao();
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    fireEvent.change(screen.getByLabelText(/Nome da corrida/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    const erro = await screen.findByTestId('rr-v2-field-error');
    expect(erro).toHaveTextContent('Preenche o nome da corrida.');
    // O foco vai para o campo, que a lê: sem role=alert, para não se ouvir duas vezes (13.ª crítica).
    expect(erro).not.toHaveAttribute('role');
    // Junto ao campo: no mesmo bloco do nome.
    expect(document.getElementById('rr-nome-da-corrida').parentElement.contains(erro)).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('rr-nome-da-corrida')));
    expect(screen.queryByText('Dados Incompletos')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Percebi' })).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
    // A corrigir, a mensagem sai.
    fireEvent.change(screen.getByLabelText(/Nome da corrida/), { target: { value: 'Rodagem' } });
    expect(screen.queryByTestId('rr-v2-field-error')).toBeNull();
  });

  it('os prints são o passo 1; o ✓ do passo 2 só aparece depois de uma ação do atleta (a data de hoje já vem preenchida)', () => {
    aMao();
    expect(screen.getByRole('heading', { name: 'Prints da corrida' }).previousSibling).toHaveTextContent('1');
    expect(screen.queryByRole('img', { name: 'Passo 2, preenchido' })).toBeNull();
    fireEvent.change(document.getElementById('rr-tipo-de-treino'), { target: { value: 'longo' } });
    expect(screen.getByRole('img', { name: 'Passo 2, preenchido' })).toBeInTheDocument();
  });
});

describe('O registo à mão · os menores da 4.ª crítica', () => {
  it('v2: «Corrida de hoje» e as aspas «»; v1: «Corrida de Hoje»', () => {
    act(() => setDesignV2(true));
    aMao();
    expect(screen.getByLabelText(/Nome da corrida/)).toHaveValue('Corrida de hoje');
    expect(screen.getByText(/Sem parciais ainda: usa «Adicionar parcial»/)).toBeInTheDocument();
    cleanup();
    act(() => setDesignV2(false));
    render(<RunRegistration onClose={vi.fn()} />);
    expect(screen.getByLabelText(/Nome da corrida/)).toHaveValue('Corrida de Hoje');
  });
});

/* 10.ª crítica, P2: um treino de outro dia chamava-se «Corrida de hoje». */
describe('O registo à mão · o nome de um treino de outro dia', () => {
  beforeEach(() => act(() => setDesignV2(true)));
  afterEach(() => useAppStore.setState({ planItemPrefill: null }));
  const nome = () => screen.getByLabelText(/Nome da corrida/);

  it('de outro dia leva a data, e acompanha-a; um nome escrito não muda', () => {
    aMao();
    const data = document.querySelector('input[type="date"]');
    fireEvent.change(data, { target: { value: '2026-03-03' } });
    expect(nome()).toHaveValue('Corrida de 3 de março');
    fireEvent.change(data, { target: { value: todayISO() } });
    expect(nome()).toHaveValue('Corrida de hoje');
    fireEvent.change(nome(), { target: { value: 'Voltinha do bairro' } });
    fireEvent.change(data, { target: { value: '2026-03-03' } });
    expect(nome()).toHaveValue('Voltinha do bairro');
  });

  it('vindo do plano, o título do plano', () => {
    useAppStore.setState({ planItemPrefill: { id: 'i9', plan_id: 'p1', planned_date: '2026-03-03', kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' } });
    render(<RunRegistration onClose={vi.fn()} />);
    const mao = screen.queryByRole('button', { name: /Preencher à mão/ });
    if (mao) fireEvent.click(mao);
    expect(nome()).toHaveValue('Corrida contínua · 8 km');
  });
});

describe('O registo à mão · a validação no sítio (revisão)', () => {
  beforeEach(() => act(() => setDesignV2(true)));

  it('«Escolhe o tipo de treino.»: a mensagem junto ao campo do tipo, com o foco nele', async () => {
    aMao();
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    const tipo = document.getElementById('rr-tipo-de-treino');
    fireEvent.change(tipo, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    const erro = await screen.findByTestId('rr-v2-field-error');
    expect(erro).toHaveTextContent('Escolhe o tipo de treino.');
    expect(tipo.closest('div').parentElement.contains(erro)).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(tipo));
  });

  it('o mesmo erro duas vezes seguidas volta a ser anunciado (o alerta remonta)', async () => {
    aMao();
    fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    fireEvent.change(screen.getByLabelText(/Nome da corrida/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    const primeiro = await screen.findByTestId('rr-v2-field-error');
    const n1 = primeiro.getAttribute('data-n');
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(screen.getByTestId('rr-v2-field-error').getAttribute('data-n')).not.toBe(n1));
    // Um elemento novo (o leitor de ecrã volta a anunciá-lo), com a mesma frase.
    expect(screen.getByTestId('rr-v2-field-error')).not.toBe(primeiro);
    expect(screen.getByTestId('rr-v2-field-error')).toHaveTextContent('Preenche o nome da corrida.');
  });
});


describe('18.ª crítica (P2): a prova escolhida no «Qual prova?» troca-se sem perder o escrito', () => {
  beforeEach(() => act(() => setDesignV2(true)));
  it('«Trocar de prova» volta ao seletor, com o foco nele, e o que se escreveu fica', async () => {
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    useAppStore.setState({ raceEvents: [{ id: 'race-1', name: 'Meia de Lisboa', date: hoje, distance_km: 21.1, race_type: 'estrada', status: 'agendada' }] });
    aMao();
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-1' } });
    expect(screen.getByTestId('race-mode-header')).toHaveTextContent('Meia de Lisboa');
    const notas = screen.getByLabelText(/Notas da prova/);
    fireEvent.change(notas, { target: { value: 'Calor ao km 15' } });
    fireEvent.click(screen.getByTestId('rr-trocar-prova'));
    expect(screen.queryByTestId('race-mode-header')).toBeNull();
    const seletor = screen.getByLabelText('Qual prova?');
    await waitFor(() => expect(seletor).toHaveFocus());
    expect(seletor.value).toBe('');
    fireEvent.change(seletor, { target: { value: 'race-1' } });
    expect(screen.getByLabelText(/Notas da prova/)).toHaveValue('Calor ao km 15');
  });

  // 19.ª crítica: a hora que a prova trouxe sai com ela; a escrita pelo atleta fica.
  it('trocar de prova leva a hora que a anterior trouxe; a nova traz a dela', async () => {
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    useAppStore.setState({ raceEvents: [
      { id: 'race-1', name: 'Meia de Lisboa', date: hoje, start_time: '09:30:00', distance_km: 21.1, race_type: 'estrada', status: 'agendada' },
      { id: 'race-2', name: 'Milha da Baixa', date: hoje, distance_km: 1.6, race_type: 'estrada', status: 'agendada' },
    ] });
    aMao();
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-1' } });
    expect(screen.getByLabelText('Hora de partida')).toHaveValue('09:30');
    fireEvent.click(screen.getByTestId('rr-trocar-prova'));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-2' } });
    expect(screen.getByTestId('race-mode-header')).toHaveTextContent('Milha da Baixa');
    expect(screen.getByLabelText('Hora de partida')).toHaveValue('');
  });

  // 4.ª revisão: a distância e a subida que a anterior trouxe também saem; as escritas pelo atleta ficam.
  it('trocar de prova leva a distância e a subida que a anterior trouxe', async () => {
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    useAppStore.setState({ raceEvents: [
      { id: 'race-1', name: 'Meia de Lisboa', date: hoje, distance_km: 21.1, elevation_gain_m: 300, race_type: 'estrada', status: 'agendada' },
      { id: 'race-2', name: 'Milha da Baixa', date: hoje, distance_km: 1.6, race_type: 'estrada', status: 'agendada' },
    ] });
    aMao();
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-1' } });
    expect(document.getElementById('rr-distancia').value).toMatch(/^21[.,]1$/);
    fireEvent.click(screen.getByTestId('rr-trocar-prova'));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-2' } });
    expect(document.getElementById('rr-distancia').value).toMatch(/^1[.,]6$/);
    const subida = document.getElementById('rr-desnivel-subida-m');
    if (subida) expect(subida).toHaveValue('');
    // Escrita pelo atleta, fica.
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '1.7' } });
    fireEvent.click(screen.getByTestId('rr-trocar-prova'));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-1' } });
    expect(document.getElementById('rr-distancia').value).toMatch(/^1[.,]7$/);
  });
});

describe('18.ª crítica (P2): a caminhada fala de caminhada', () => {
  beforeEach(() => act(() => setDesignV2(true)));
  it('o botão, a data, o nome e o título dizem «caminhada»; e 3:00 /km não passa', async () => {
    aMao();
    fireEvent.click(screen.getByRole('button', { name: 'Caminhada' }));
    expect(screen.getByLabelText('Data da caminhada')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome da caminhada')).toBeInTheDocument();
    expect(screen.getByTestId('v2-runreg-save')).toHaveTextContent('Guardar caminhada');
    expect(screen.queryByLabelText('Nome da corrida')).toBeNull();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '5' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '15:00' } });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    expect(await screen.findByTestId('rr-duracao-erro')).toHaveTextContent('a andar, não se vai tão depressa');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

describe('18.ª crítica (P2): um tempo escrito e ilegível não «falta»', () => {
  beforeEach(() => act(() => setDesignV2(true)));
  it('«99:99» não diz «Falta o tempo.»; ao guardar, o campo diz o erro de formato', async () => {
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '99:99' } });
    expect(screen.queryByTestId('reg-blocked-reason')?.textContent || '').not.toMatch(/Falta o tempo/);
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    expect(await screen.findByTestId('rr-duracao-erro')).toBeInTheDocument();
    expect(screen.getByTestId('rr-duracao-erro').textContent).not.toMatch(/Falta/);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

/* 21.ª crítica, n.º 25: a editar, prints que não carregavam deixavam «A carregar os prints…» para sempre. */
describe('21.ª crítica, n.º 25: os prints que não carregam a editar', () => {
  beforeEach(() => act(() => setDesignV2(true)));
  const comPrint = { id: 'r-print', name: 'Corrida', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 8, duration_seconds: 2700, details: {}, photo_paths: ['user-1/a.jpg'] };
  it('falhou: o indicador para, «Não consegui carregar os prints.», e «Tentar de novo» carrega-os', async () => {
    mocks.signedFail = 1;
    useAppStore.setState({ runs: [comPrint] });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-print" />);
    const aviso = await screen.findByTestId('run-edit-prints-failed');
    expect(aviso).toHaveTextContent('Não consegui carregar os prints.');
    expect(screen.queryByText('A carregar os prints…')).toBeNull();
    fireEvent.click(within(aviso).getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(screen.queryByTestId('run-edit-prints-failed')).toBeNull());
    expect(await screen.findByTestId('run-edit-add-prints')).toBeInTheDocument();
  });
  // Revisão de a06a3804: com os prints falhados, «Mais prints» dizia «Os prints ainda estão a carregar.».
  it('falhados: «Mais prints» diz «Não consegui carregar os prints.», não que estão a carregar', async () => {
    mocks.signedFail = 1;
    useAppStore.setState({ runs: [comPrint], runMoreData: { runId: 'r-print', missing: ['avg_heart_rate_bpm'] } });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-print" />);
    await screen.findByTestId('run-edit-prints-failed');
    const folha = await screen.findByTestId('missing-metrics-bottom-sheet');
    fireEvent.click(within(folha).getByRole('button', { name: /Mais prints/ }));
    await waitFor(() => expect(screen.getAllByText('Não consegui carregar os prints.').length).toBe(2));
    expect(screen.queryByText('Os prints ainda estão a carregar.')).toBeNull();
  });
  // Revisão de f2d2c0f5: a frase da barra ficava depois de deixar de ser verdade.
  it('«Não consegui carregar os prints.» na barra sai quando o «Tentar de novo» os carrega', async () => {
    mocks.signedFail = 1;
    useAppStore.setState({ runs: [comPrint], runMoreData: { runId: 'r-print', missing: ['avg_heart_rate_bpm'] } });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-print" />);
    const aviso = await screen.findByTestId('run-edit-prints-failed');
    const folha = await screen.findByTestId('missing-metrics-bottom-sheet');
    fireEvent.click(within(folha).getByRole('button', { name: /Mais prints/ }));
    await waitFor(() => expect(screen.getAllByText('Não consegui carregar os prints.').length).toBe(2));
    fireEvent.click(within(aviso).getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(screen.queryByText('Não consegui carregar os prints.')).toBeNull());
  });
  it('«Os prints ainda estão a carregar.» sai quando chegam', async () => {
    mocks.signedHold = true;
    useAppStore.setState({ runs: [comPrint], runMoreData: { runId: 'r-print', missing: ['avg_heart_rate_bpm'] } });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-print" />);
    const folha = await screen.findByTestId('missing-metrics-bottom-sheet');
    fireEvent.click(within(folha).getByRole('button', { name: /Mais prints/ }));
    expect(await screen.findByText('Os prints ainda estão a carregar.')).toBeInTheDocument();
    await waitFor(() => expect(typeof mocks.signedHold).toBe('function'));
    act(() => { mocks.signedHold(); });
    mocks.signedHold = null;
    await waitFor(() => expect(screen.queryByText('Os prints ainda estão a carregar.')).toBeNull());
  });

  it('o contrário: carregados à primeira, sem aviso', async () => {
    mocks.signedFail = 0;
    useAppStore.setState({ runs: [comPrint] });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-print" />);
    expect(await screen.findByTestId('run-edit-add-prints')).toBeInTheDocument();
    expect(screen.queryByTestId('run-edit-prints-failed')).toBeNull();
  });
});

/* 21.ª crítica, n.º 8: «0:00» guardava a corrida sem tempo e, a editar, apagava o que havia (o tempo oficial que não
   havia, null, batia com o 0 e passava). Agora é um erro no campo, também no tempo oficial. */
describe('21.ª crítica, n.º 8: o tempo zero é um erro no campo', () => {
  beforeEach(() => act(() => setDesignV2(true)));
  // No v2 o campo do tempo apaga «0:00» sozinho (a máscara do cronómetro); «0» fica, lido como 0 minutos.
  it('a criar, «0»: o campo diz «O tempo tem de ser mais de zero.» e não grava', async () => {
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '0' } });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    expect(await screen.findByTestId('rr-duracao-erro')).toHaveTextContent('O tempo tem de ser mais de zero.');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('a editar, «0» por cima do tempo gravado: o mesmo erro, e não grava', async () => {
    const antiga = { id: 'r-zero', name: 'Corrida', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 8, duration_seconds: 2700, details: {}, photo_paths: [] };
    useAppStore.setState({ runs: [antiga] });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="r-zero" />);
    await screen.findByTestId('v2-reg-step5');
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar alterações' }));
    expect(await screen.findByTestId('rr-duracao-erro')).toHaveTextContent('O tempo tem de ser mais de zero.');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('o contrário: um tempo a sério passa, e o zero só é zero', async () => {
    const { zeroTimeProblem } = await import('../../utils/plausibleValues');
    expect(zeroTimeProblem('0:00')?.message).toBe('O tempo tem de ser mais de zero.');
    expect(zeroTimeProblem('0')?.message).toBe('O tempo tem de ser mais de zero.');
    expect(zeroTimeProblem('0:00:00')?.message).toBe('O tempo tem de ser mais de zero.');
    expect(zeroTimeProblem('0:01')).toBeNull();
    expect(zeroTimeProblem('45:00')).toBeNull();
    expect(zeroTimeProblem('')).toBeNull();
  });
});

describe('18.ª crítica (P2): as parciais verificam-se', () => {
  beforeEach(() => act(() => setDesignV2(true)));
  it('2×6 km numa corrida de 10 km, uma em 0:10: o campo diz e não grava', async () => {
    const { splitPaceProblem, splitsSumProblem } = await import('../../utils/plausibleValues');
    expect(splitsSumProblem({ splits: [{ distance_km: '6' }, { distance_km: '6' }], runKm: '10' })).toBe('As parciais somam 12 km, mais do que a corrida (10 km). Confirma as distâncias.');
    expect(splitsSumProblem({ splits: [{ distance_km: '5' }, { distance_km: '5' }], runKm: '10' })).toBeNull();
    expect(splitPaceProblem({ splitText: '0:10', splitKm: '6' })).toMatch(/^Esta parcial: /);
    expect(splitPaceProblem({ splitText: '30:00', splitKm: '6' })).toBeNull();
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '50:00' } });
    const juntar = screen.getByRole('button', { name: /Adicionar parcial/ });
    fireEvent.click(juntar);
    await waitFor(() => expect(document.getElementById('rr-parcial-km-0')).toHaveFocus());
    fireEvent.click(juntar);
    for (const [i, km, t] of [[0, '6', '0:10'], [1, '6', '30:00']]) {
      fireEvent.change(document.getElementById(`rr-parcial-km-${i}`), { target: { value: km } });
      fireEvent.change(document.getElementById(`rr-parcial-tempo-${i}`), { target: { value: t } });
    }
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    await waitFor(() => expect(document.getElementById('rr-parcial-km-1')).toHaveAccessibleDescription(/As parciais somam 12 km/));
    expect(document.getElementById('rr-parcial-tempo-0')).toHaveAccessibleDescription(/Esta parcial:/);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  // 19.ª crítica: a soma dos tempos acima da duração avisa, como a das distâncias.
  it('2×30:00 numa corrida de 50:00: a última parcial com tempo diz a soma, e não grava', async () => {
    const { splitsTimeSumProblem } = await import('../../utils/plausibleValues');
    expect(splitsTimeSumProblem({ splits: [{ minutes: '25:00' }, { minutes: '25:00' }], runSeconds: 3000 })).toBeNull();
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '50:00' } });
    const juntar = screen.getByRole('button', { name: /Adicionar parcial/ });
    fireEvent.click(juntar);
    fireEvent.click(juntar);
    for (const i of [0, 1]) {
      fireEvent.change(document.getElementById(`rr-parcial-km-${i}`), { target: { value: '5' } });
      fireEvent.change(document.getElementById(`rr-parcial-tempo-${i}`), { target: { value: '30:00' } });
    }
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    await waitFor(() => expect(document.getElementById('rr-parcial-tempo-1')).toHaveAccessibleDescription('As parciais somam 1:00:00, mais do que a corrida (50:00). Confirma os tempos.'));
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

/* Revisão do bloco A: «Guardar e sair» gravava a dobrar (o aviso ficava por cima da confirmação, com os botões
   ativos, e outro toque criava uma segunda corrida). */
describe('O registo à mão · «Guardar e sair» grava uma vez só', () => {
  beforeEach(() => {
    act(() => setDesignV2(true));
    useAppStore.setState({ activeTab: 'corrida', navGuard: null });
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-m', name: 'Corrida de hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 8, duration_seconds: 2700, details: {}, photo_paths: [] } }, error: null });
  });
  const preencher = () => {
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
  };
  const gravacoes = () => mocks.invoke.mock.calls.filter((c) => c[1]?.body?.mode !== 'preview').length;

  it('dois toques seguidos em «Guardar e sair»: um só pedido', async () => {
    preencher();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    const b = await screen.findByRole('button', { name: 'Guardar e sair' });
    fireEvent.click(b);
    fireEvent.click(b);
    await screen.findByTestId('record-confirmation', {}, { timeout: 3000 });
    expect(gravacoes()).toBe(1);
  });

  it('gravado, o aviso sai; com a confirmação à vista, nenhum guardar volta a enviar', async () => {
    preencher();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await screen.findByTestId('record-confirmation', {}, { timeout: 3000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    const deNovo = screen.queryByRole('button', { name: 'Guardar e sair' });
    if (deNovo) fireEvent.click(deNovo);
    const barra = screen.queryByTestId('v2-runreg-save');
    if (barra) fireEvent.click(barra);
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(deNovo).toBeNull();
    expect(gravacoes()).toBe(1);
  });

  /* Acertos do «Guardar e sair», 1: uma exceção depois de a trava fechar prendia-o; a nova tentativa atualiza a
     corrida gravada, nunca cria outra. */
  const envios = () => mocks.invoke.mock.calls.filter((c) => c[1]?.body?.mode !== 'preview').map((c) => c[1].body);
  it('rebentou depois de gravada: «Tentar de novo» atualiza a mesma corrida', async () => {
    primeiro.falha = 1;
    preencher();
    fireEvent.click(screen.getAllByRole('button', { name: /Guardar corrida/ }).at(-1));
    fireEvent.click(await screen.findByRole('button', { name: /Tentar (de novo|outra vez)/ }, { timeout: 3000 }));
    await screen.findByTestId('record-confirmation', {}, { timeout: 3000 });
    const [a, b] = envios();
    expect(envios()).toHaveLength(2);
    expect(a.run_id ?? null).toBeNull();
    expect(b.run_id).toBe('run-m');
  });
  it('rebentou depois de gravada: o ✕ volta a perguntar, e «Guardar e sair» atualiza a mesma corrida', async () => {
    primeiro.falha = 1;
    preencher();
    fireEvent.click(screen.getAllByRole('button', { name: /Guardar corrida/ }).at(-1));
    await screen.findByRole('button', { name: /Tentar (de novo|outra vez)/ }, { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await screen.findByTestId('record-confirmation', {}, { timeout: 3000 });
    expect(envios()).toHaveLength(2);
    expect(envios()[1].run_id).toBe('run-m');
  });

  it('a saída para outro separador chega ao destino depois de gravar', async () => {
    preencher();
    act(() => { useAppStore.getState().setActiveTab('perfil'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    const fechar = await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    fireEvent.click(fechar);
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('perfil'));
    expect(gravacoes()).toBe(1);
  });
});

/* A análise ao guardar (pedido do Rui, 2026-12-24), na corrida: a folha leva a análise ao Calendário. Com «Juntar
   mais dados» a confirmação ainda vem primeiro, com «Continuar»; a folha a seguir. */
describe('O registo à mão · a análise ao guardar', () => {
  beforeEach(() => { act(() => setDesignV2(true)); useAppStore.setState({ newlyCreatedRecord: null, activeTab: 'corrida', navGuard: null, openCreationMode: 'run' }); });
  afterEach(() => useAppStore.setState({ newlyCreatedRecord: null, openCreationMode: null }));
  const gravada = (extra) => ({
    id: 'run-a', name: 'Corrida de hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', effort_rpe: null, notes: null, shoe_id: null,
    distance_km: 8, duration_seconds: 2700, details: {}, photo_paths: [], ...extra,
  });
  const guardar = (run) => {
    mocks.invoke.mockResolvedValueOnce({ data: { run }, error: null });
    aMao();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
  };

  /* Revisão do 52a8f006, 4: a corrida à mão passava sempre pelo visto com «Continuar · Juntar mais dados» antes da
     folha. Com a análise, a folha abre logo, com «Juntar mais dados» lá dentro. */
  it('com análise: sem o visto, a folha leva a análise, «Corrida registada» e «Juntar mais dados», ao Calendário', async () => {
    guardar(gravada({ coach_notes: 'No ritmo certo.' }));
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    expect(screen.queryByTestId('record-confirmation')).toBeNull();
    expect(useAppStore.getState().newlyCreatedRecord).toMatchObject({ type: 'run', analysis: true, label: 'Corrida registada', record: { coach_notes: 'No ritmo certo.' }, more: { missing: expect.any(Array) } });
  });

  /* 21.ª crítica, n.º 5 (decisão do Rui): por print, «Métricas em falta» travava cada corrida antes da análise. Agora
     é como à mão: a análise abre logo a seguir a guardar, com «Juntar mais dados» na folha dela. */
  const porPrint = async (run) => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: { distance_km: 8, duration_seconds: 2700 } }, error: null })
      .mockResolvedValueOnce({ data: { run }, error: null });
    render(<RunRegistration onClose={vi.fn()} />);
    await fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'print.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await screen.findByTestId('v2-reg-confirm');
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
  };
  it('por print, com métricas em falta: sem a folha «Métricas em falta», a análise abre logo, com «Juntar mais dados»', async () => {
    await porPrint(gravada({ id: 'run-print', photo_paths: ['user-1/a.jpg'], coach_notes: 'Bom treino.', details: { elevation_gain_m: 0 } }));
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    expect(screen.queryByTestId('missing-metrics-bottom-sheet')).toBeNull();
    const novo = useAppStore.getState().newlyCreatedRecord;
    expect(novo).toMatchObject({ type: 'run', analysis: true, record: { id: 'run-print' }, more: { missing: expect.any(Array) } });
    // 0 m de subida é um valor (uma corrida plana), não uma falta.
    expect(novo.more.missing).not.toContain('elevation_gain_m');
    expect(novo.more.missing).toContain('avg_heart_rate_bpm');
  });
  it('o contrário: por print, o servidor devolve a corrida sem a distância, e a folha continua a aparecer', async () => {
    await porPrint(gravada({ id: 'run-print', photo_paths: ['user-1/a.jpg'], coach_notes: 'Bom treino.', distance_km: null }));
    expect(await screen.findByTestId('missing-metrics-bottom-sheet')).toBeInTheDocument();
    expect(useAppStore.getState().activeTab).not.toBe('calendario');
  });

  it('sem análise: a folha não leva análise', async () => {
    guardar(gravada({ coach_notes: null }));
    fireEvent.click(within(await screen.findByTestId('record-confirmation')).getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    expect(useAppStore.getState().newlyCreatedRecord?.analysis).toBeUndefined();
  });

  it('«Juntar mais dados» da folha: a corrida abre em edição com a folha das métricas em falta; «Prosseguir» fecha sem gravar', async () => {
    const run = gravada({ id: 'run-mais' });
    const onClose = vi.fn();
    useAppStore.setState({ runs: [run], runMoreData: { runId: 'run-mais', missing: ['avg_heart_rate_bpm'] } });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-mais" />);
    const prosseguir = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/ });
    expect(useAppStore.getState().runMoreData).toBeNull();
    mocks.invoke.mockClear();
    fireEvent.click(prosseguir);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('o caminho contrário: uma edição sem o pedido abre sem a folha das métricas em falta', async () => {
    useAppStore.setState({ runs: [gravada({ id: 'run-mais' })], runMoreData: { runId: 'outra', missing: ['avg_heart_rate_bpm'] } });
    render(<RunRegistration onClose={vi.fn()} runIdToEdit="run-mais" />);
    await screen.findByTestId('v2-reg-step5');
    expect(screen.queryByRole('button', { name: /Prosseguir sem estas métricas/ })).toBeNull();
    useAppStore.setState({ runMoreData: null });
  });

  it('o caminho contrário: sem análise, o visto continua com «Juntar mais dados»', async () => {
    guardar(gravada({ coach_notes: null }));
    const visto = await screen.findByTestId('record-confirmation');
    expect(within(visto).getByRole('button', { name: 'Juntar mais dados' })).toBeInTheDocument();
  });
});
