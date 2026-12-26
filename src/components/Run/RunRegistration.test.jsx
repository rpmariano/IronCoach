import React from 'react';
import { render, screen, fireEvent, waitFor, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi, onTestFinished } from 'vitest';

/* O registo de corrida é o maior ecrã da app (formulário único, modo prova,
   aviso das métricas em falta): sob carga — o pre-push corre a suite toda —
   alguns testes passavam os 5 s por omissão e travavam o push sem falha
   nenhuma (2026-10-19). 15 s aqui, só neste ficheiro. */
vi.setConfig({ testTimeout: 15000 });
import { useAppStore } from '../../store';
import RunRegistration from './RunRegistration';
import { draftMediaStore } from '../../utils/draftMediaPersistence';
import { fmtDayShort } from '../../utils/body';
import { todayISO, addDaysISO } from '../../lib/utils';
import { dispensarConfirmacao } from '../../test/recordConfirmation';
import { setDesignV2 } from '../../utils/designV2';
import { relogioAoMeioDia } from '../../test/relogioMeioDia';

// Os registos escrevem horas de hoje («07:15»): de madrugada seriam horas futuras (testes da madrugada).
relogioAoMeioDia();

/* O aviso das métricas em falta, e a confirmação a seguir a ele. Com a máquina carregada (a suite
   completa) demoram mais de 1 s: a espera curta dava-os por ausentes, o teste seguia sem os fechar e
   falhava mais à frente. Aqui espera-se por eles a sério, e a falta deles é a falha
   (o tempo das outras esperas está em src/setupTests.js). */
const ESPERA = { timeout: 10000 };
async function prosseguirSemMetricas() {
  fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }, ESPERA));
}

// O momento do primeiro registo (3 s de leitura) testa-se em utils/firstRecord
// e em RecordConfirmation; aqui o registo de todos os dias sai como sempre.
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('@formulas/runRecord.ts', () => ({ runRecordMoment: () => null }));

// analyze-run é a única coisa que estes testes exercitam de facto — supabase
// (usado só pelo registo manual/Provas, não pelo caminho de IA) fica com um
// stub inerte.
const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  updateRun: vi.fn(),
  // O modo prova escreve em duas tabelas (runs.race_id e race_events) e num
  // bucket — estes registos deixam ver o QUE foi gravado e ONDE.
  updates: [],
  uploads: [],
  uploadError: null,
  // Uma promessa: o upload espera por ela (acertos do «Guardar e sair», 2: as memórias a subir).
  uploadGate: null,
  // Prints a editar: as signed URLs podem falhar; o que sai do bucket regista-se.
  signError: null,
  removed: [],
  // A prova automática (autoCreateRaceForCompetition) insere em race_events
  // — por omissão devolve null/null (o comportamento inerte de sempre); os
  // testes que a exercitam de facto definem insertResult antes de gravar.
  inserts: [],
  insertResult: null,
}));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => ({
      insert: (payload) => {
        mocks.inserts.push({ table, payload });
        return { select: () => ({ single: () => Promise.resolve(mocks.insertResult || { data: null, error: null }) }) };
      },
      update: (payload) => ({
        eq: (col, val) => {
          mocks.updates.push({ table, payload, id: val });
          return mocks.updateRun(payload, val);
        },
      }),
    }),
    storage: {
      from: (bucket) => ({
        upload: (path, _blob, options) => {
          mocks.uploads.push({ bucket, path, contentType: options?.contentType });
          const error = mocks.uploadError;
          return (mocks.uploadGate || Promise.resolve()).then(() => ({ data: { path }, error }));
        },
        createSignedUrl: (path) => Promise.resolve({ data: { signedUrl: `https://signed/${path}` }, error: null }),
        createSignedUrls: (paths) => (mocks.signError
          ? Promise.resolve({ data: null, error: mocks.signError })
          : Promise.resolve({ data: paths.map(p => ({ signedUrl: `https://signed/${p}` })), error: null })),
        remove: (paths) => { mocks.removed.push(...paths); return Promise.resolve({ data: null, error: null }); },
      }),
    },
  },
  // #106: nos testes que não são sobre a leitura, selectPhoto passa o passo «Ler os prints»
  // com uma leitura falhada (mocks.skipRead) — fora de mocks.invoke, para não mexer nas contagens.
  invokeEdgeFunctionWithTimeout: (...args) => (mocks.skipRead && args[1]?.body?.mode === 'preview'
    ? Promise.resolve({ data: null, error: 'leitura saltada no teste' })
    : mocks.invoke(...args)),
}));

// Evita FileReader/Image/canvas do jsdom — a compressão em si já está fora
// deste ficheiro, em src/lib/image.js.
vi.mock('../../lib/image', () => ({
  // `mocks.compressWait`: uma compressão que demora (revisão do bloco A, 3).
  compressImage: () => Promise.resolve(mocks.compressWait).then(() => ({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' })),
}));

const PROFILE = { id: 'user-1' };

/* A data lida diferente da do registo (2026-11-30, v1 e v2): pergunta, não troca sozinha. */
const isoDiasAtras = (n) => {
  const d = new Date(); d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const diaCurto = (iso) => fmtDayShort(iso, isoDiasAtras(0));

/* #106: com prints, o primeiro passo é «Ler e preencher». selectPhoto() passa-o (uma
   leitura falhada abre o «Analisar» sem mudar o pedido); selectPhoto({ ler: false }) deixa-o por fazer,
   para os testes da leitura. */
const passarLeitura = async () => {
  mocks.skipRead = true;
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ler e preencher' })).not.toBeInTheDocument());
  } finally {
    mocks.skipRead = false;
  }
};
const selectPhoto = async ({ ler = true } = {}) => {
  const input = document.querySelector('input[type="file"]');
  const file = new File(['conteudo'], 'print.jpg', { type: 'image/jpeg' });
  await fireEvent.change(input, { target: { files: [file] } });
  // handlePhotoSelected é assíncrono (compressImage) — espera o print aparecer.
  await screen.findByAltText('Print 1');
  if (ler) await passarLeitura();
};

describe('RunRegistration — Guardar corrida (analyze-run)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [] });
  });

  it('na quota do dia, gravar com fotografias não oferece «Tentar de novo»', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

    expect(await screen.findByTestId('analysis-failure')).toHaveAttribute('data-cause', 'quota');
    expect(screen.queryByRole('button', { name: /Tentar de novo/ })).toBeNull();
  });

  it('envia o payload correto para um treino, com a chave nova de training_type', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-1', name: 'Corrida de Hoje' } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-run');
    expect(body.images).toEqual(['AAA']);
    expect(body.mime_type).toBe('image/jpeg');
    expect(body.kind).toBe('treino');
    // 'continuo' é o valor por omissão do select — tem de ser uma das chaves
    // que a Edge Function reconhece (TRAINING_TYPE_KEYS), não o enum antigo
    // (intervalado/progressivo/series) que ela descartava em silêncio.
    expect(body.training_type).toBe('continuo');
    expect(body.race_type).toBeNull();
  });

  it('envia race_type (não training_type) para uma competição', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-1' } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.kind).toBe('competicao');
    expect(body.training_type).toBeNull();
    // '10k' é o valor por omissão de completedRaceType — tem de ser uma
    // chave de RACE_TYPE_KEYS da Edge Function (não do RACE_TYPES da Agenda
    // de Provas, que é uma tabela e um enum diferentes).
    expect(body.race_type).toBe('10k');
  });

  it('não invoca a análise sem nome de corrida preenchido', async () => {
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByDisplayValue('Corrida de Hoje'), { target: { value: '' } });
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

    expect(mocks.invoke).not.toHaveBeenCalled();
    // O aviso pára o ecrã no diálogo "Dados Incompletos" (e continua inline).
    expect(screen.getByText('Dados Incompletos')).toBeInTheDocument();
    expect(screen.getByTestId('run-validation-error')).toHaveTextContent('Preenche o nome da corrida.');
  });

  it('acrescenta a corrida devolvida ao store e fecha o formulário', async () => {
    const newRun = {
      id: 'run-1',
      name: 'Corrida de Hoje',
      distance_km: 10,
      duration_seconds: 3600,
      coach_notes: 'Bom ritmo, mantém a recuperação.',
      details: {
        avg_heart_rate_bpm: 145,
        cadence_spm: 160,
        elevation_gain_m: 40,
        sweat_loss_ml: 450,
        ground_contact_time_ms: 220,
        aerobic_threshold_bpm: 135,
        splits: [{ distance_km: 1, time_seconds: 300 }],
        hr_zones: [{ zone: 1, minutes: 10 }],
      },
    };
    mocks.invoke.mockResolvedValue({ data: { run: newRun }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useAppStore.getState().runs).toEqual([newRun]);
  });

  it('mostra o erro da Edge Function e não fecha o formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na análise.' });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

    await screen.findByText('Falha na análise.');
    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().runs).toEqual([]);
  });

  it('abre o Bottom Sheet de métricas em falta se a extração por foto não trouxer métricas essenciais', async () => {
    const incompleteRun = { id: 'run-incomplete', name: 'Corrida Incompleta', details: {} };
    mocks.invoke.mockResolvedValue({ data: { run: incompleteRun }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

    await screen.findByTestId('missing-metrics-bottom-sheet');
    expect(screen.getByText('Métricas em falta')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  /* 20.ª crítica, P2: «10,5,» ou «4l0» davam '' e voltavam vazios depois de recarregar. */
  describe('o rascunho guarda os números que não se leem', () => {
    const KEY = 'ironcoach:corrida-rascunho:nova';
    beforeEach(() => { localStorage.removeItem(KEY); });

    it('escritos, vão para o rascunho como texto; corrigidos, saem', async () => {
      render(<RunRegistration onClose={onClose} />);
      const dist = document.getElementById('rr-distancia');
      fireEvent.change(dist, { target: { value: '10,5,' } });
      fireEvent.change(document.getElementById('rr-calorias-kcal'), { target: { value: '450' } });
      await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY) || '{}').numberTexts).toEqual({ 'rr-distancia': '10,5,' }), { timeout: 2000 });
      // O caminho contrário: corrigido, o texto sai do rascunho.
      fireEvent.change(dist, { target: { value: '10,5' } });
      await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY) || '{}').numberTexts).toEqual({}), { timeout: 2000 });
      expect(JSON.parse(localStorage.getItem(KEY)).runDistance).toBe('10.5');
    });

    it('recarregado, voltam como estavam escritos; os que se leem, como sempre', async () => {
      localStorage.setItem(KEY, JSON.stringify({ runDistance: '', calories: '', avgHeartRate: '150', numberTexts: { 'rr-distancia': '10,5,', 'rr-calorias-kcal': '4l0' } }));
      render(<RunRegistration onClose={onClose} />);
      await waitFor(() => expect(document.getElementById('rr-distancia')).toHaveValue('10,5,'));
      expect(document.getElementById('rr-calorias-kcal')).toHaveValue('4l0');
      expect(document.getElementById('rr-fc-media-bpm')).toHaveValue('150');
    });

    // 20.ª crítica, P2: a pergunta e a resposta à Carol desapareciam ao recarregar.
    it('as perguntas da Carol, as respostas e a nota da leitura voltam com o rascunho', async () => {
      // Os prints voltam do IndexedDB (a nota só se mostra com eles).
      const { draftMediaStore } = await import('../../utils/draftMediaPersistence');
      const foto = { dataUrl: 'data:image/jpeg;base64,AAAA', url: 'data:image/jpeg;base64,AAAA', name: 'a.jpg', mime: 'image/jpeg' };
      const spy = vi.spyOn(draftMediaStore, 'load').mockImplementation(async (k) => (String(k).endsWith('::runPhotos') ? [foto] : undefined));
      onTestFinished(() => spy.mockRestore());
      localStorage.setItem(KEY, JSON.stringify({ runDistance: '10', ...{ printQuestions: [{ id: 'q1', question: 'Foi em passadeira?', options: ['Sim', 'Não'], assumed: 'Não' }], printAnswers: { q1: { picked: 'Sim' } }, readNote: { text: 'Li 3 valores. Revê-os.', tone: 'ok' } } }));
      render(<RunRegistration onClose={onClose} />);
      await waitFor(() => expect(screen.getByTestId('carol-question-q1')).toHaveTextContent('Foi em passadeira?'));
      expect(within(screen.getByTestId('carol-question-q1')).getByRole('button', { name: 'Sim' })).toHaveAttribute('aria-pressed', 'true');
      await waitFor(() => expect(screen.getByText('Li 3 valores. Revê-os.')).toBeInTheDocument());
    });
  });

  /* Relatado 2026-09-24: a primeira análise GRAVA a corrida antes de o aviso
     das métricas em falta aparecer. "Mais prints" só fechava o aviso, e a
     análise seguinte criava uma segunda corrida igual. */
  describe('"Mais prints" depois de a corrida estar gravada', () => {
    // O rascunho vive em localStorage: cada teste começa sem ele.
    beforeEach(() => { localStorage.removeItem('ironcoach:corrida-rascunho:nova'); });
    const gravada = {
      id: 'run-1', name: 'Corrida de Hoje', date: todayISO(), kind: 'treino', training_type: 'continuo',
      effort_rpe: null, notes: null, shoe_id: null,
      distance_km: 5, duration_seconds: 1800, photo_paths: ['user-1/a.jpg'], details: {},
    };

    const chegarAoAviso = async () => {
      mocks.invoke.mockResolvedValueOnce({ data: { run: gravada }, error: null });
      render(<RunRegistration onClose={onClose} />);
      await selectPhoto();
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
      await screen.findByTestId('missing-metrics-bottom-sheet');
    };

    it('a corrida gravada entra logo no store, uma vez só', async () => {
      await chegarAoAviso();
      expect(useAppStore.getState().runs.map((r) => r.id)).toEqual(['run-1']);
    });

    it('abre o seletor de prints, e a análise seguinte reanalisa ESSA corrida com os prints novos', async () => {
      const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
      await chegarAoAviso();
      fireEvent.click(screen.getByRole('button', { name: /Mais prints/ }));
      expect(click).toHaveBeenCalled();
      click.mockRestore();

      // O print novo (o seletor está no bloco dos prints).
      const input = document.querySelector('input[type="file"]');
      await fireEvent.change(input, { target: { files: [new File(['fc'], 'fc.jpg', { type: 'image/jpeg' })] } });
      await screen.findByAltText('Print 2');

      const reanalisada = { ...gravada, photo_paths: ['user-1/a.jpg', 'user-1/b.jpg'], details: { avg_heart_rate_bpm: 150 } };
      mocks.invoke.mockResolvedValueOnce({ data: { run: reanalisada }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
      const [fnName, { body }, timeout] = mocks.invoke.mock.calls[1];
      expect(fnName).toBe('analyze-run');
      expect(body.run_id).toBe('run-1');
      expect(body.keep_paths).toEqual(['user-1/a.jpg']);
      expect(body.images).toEqual(['AAA']);
      expect(timeout).toBeGreaterThanOrEqual(120000);

      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(useAppStore.getState().runs).toEqual([reanalisada]);
    });

    it('"Prosseguir sem estas métricas" fecha com a corrida gravada, sem a duplicar', async () => {
      await chegarAoAviso();
      fireEvent.click(screen.getByRole('button', { name: /Prosseguir sem estas métricas/i }));
      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(mocks.invoke).toHaveBeenCalledTimes(1);
      expect(useAppStore.getState().runs.map((r) => r.id)).toEqual(['run-1']);
    });

    /* Revisão do print trocado, 3: se o fecho rebentar, a folha fechava e nada se dizia. Diz-se o erro de sempre,
       com «Tentar de novo», que fecha com a mesma corrida. */
    it('"Prosseguir sem estas métricas" com o fecho a rebentar: diz o erro, e «Tentar de novo» fecha sem duplicar', async () => {
      await chegarAoAviso();
      const setRuns = useAppStore.getState().setRuns;
      let vezes = 0;
      useAppStore.setState({ setRuns: (...a) => { vezes += 1; if (vezes === 1) throw new TypeError('rebentou'); return setRuns(...a); } });
      const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        fireEvent.click(screen.getByRole('button', { name: /Prosseguir sem estas métricas/i }));
        expect(await screen.findByText(/Não consegui guardar a corrida agora/)).toBeInTheDocument();
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }));
        await dispensarConfirmacao();
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(mocks.invoke).toHaveBeenCalledTimes(1);
      } finally {
        erro.mockRestore();
        useAppStore.setState({ setRuns });
      }
    });

    it('sem prints novos, "Analisar" fecha com a corrida como está (não a reanalisa)', async () => {
      await chegarAoAviso();
      fireEvent.click(screen.getByRole('button', { name: /Mais prints/ }));
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(mocks.invoke).toHaveBeenCalledTimes(1);
      expect(useAppStore.getState().runs.map((r) => r.id)).toEqual(['run-1']);
    });

    it('sem prints novos e só com o nome mudado, grava-o direto — sem voltar a ler os prints', async () => {
      mocks.updateRun.mockResolvedValueOnce({ error: null });
      await chegarAoAviso();
      fireEvent.click(screen.getByRole('button', { name: /Mais prints/ }));
      fireEvent.change(screen.getByDisplayValue('Corrida de Hoje'), { target: { value: 'Rodagem do Tejo' } });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(mocks.invoke).toHaveBeenCalledTimes(1);
      expect(mocks.updates.some((u) => u.table === 'runs' && u.id === 'run-1' && u.payload.name === 'Rodagem do Tejo')).toBe(true);
      expect(useAppStore.getState().runs.map((r) => [r.id, r.name])).toEqual([['run-1', 'Rodagem do Tejo']]);
    });

    // 2026-09-28: reanalisa tudo o que a Carol lê — a data incluída (compara
    // com o plano e com as outras atividades DESSE dia).
    it('sem prints novos mas com a data mudada, reanalisa com a data nova', async () => {
      await chegarAoAviso();
      fireEvent.click(screen.getByRole('button', { name: /Mais prints/ }));
      fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-01-05' } });
      mocks.invoke.mockResolvedValueOnce({ data: { run: { ...gravada, date: '2026-01-05' } }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
      const [, { body }] = mocks.invoke.mock.calls[1];
      expect(body.run_id).toBe('run-1');
      expect(body.date).toBe('2026-01-05');
      expect(mocks.updates.some((u) => u.table === 'runs' && u.payload.date === '2026-01-05')).toBe(false);
    });

    it('sem prints novos mas com as notas mudadas, reanalisa — a mudança chega à Carol', async () => {
      await chegarAoAviso();
      fireEvent.click(screen.getByRole('button', { name: /Mais prints/ }));
      fireEvent.change(screen.getByPlaceholderText('Como te sentiste, dores, condições atmosféricas...'), { target: { value: 'Dor no joelho ao km 4' } });
      mocks.invoke.mockResolvedValueOnce({ data: { run: { ...gravada, notes: 'Dor no joelho ao km 4' } }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
      const [, { body }] = mocks.invoke.mock.calls[1];
      expect(body.run_id).toBe('run-1');
      expect(body.notes).toBe('Dor no joelho ao km 4');
      expect(body.keep_paths).toEqual(['user-1/a.jpg']);
      expect(body.images).toEqual([]);
    });

    it('fechar o aviso diz que a corrida já está gravada; mudar o nome e analisar grava-o', async () => {
      mocks.updateRun.mockResolvedValueOnce({ error: null });
      await chegarAoAviso();
      // 8.ª crítica: sem botão flutuante; a linha por cima do botão diz onde se está.
      fireEvent.click(within(screen.getByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: 'Fechar' }));
      fireEvent.change(screen.getByDisplayValue('Corrida de Hoje'), { target: { value: 'Rodagem do Tejo' } });
      expect(screen.queryByRole('button', { name: /Métricas em falta/ })).toBeNull();
      expect(await screen.findByTestId('run-already-saved')).toHaveTextContent('A corrida já está guardada.');
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(useAppStore.getState().runs.map((r) => [r.id, r.name])).toEqual([['run-1', 'Rodagem do Tejo']]);
    });

    it('o rascunho reaberto com a corrida já gravada junta-lhe os prints, sem a recriar', async () => {
      // O Android matou a app com o seletor de prints aberto: o rascunho
      // volta com a corrida que a primeira análise gravou.
      localStorage.setItem('ironcoach:corrida-rascunho:nova', JSON.stringify({ createdRun: gravada }));
      render(<RunRegistration onClose={onClose} />);
      // O print dela volta do servidor.
      await screen.findByAltText('Print 1');
      const input = document.querySelector('input[type="file"]');
      await fireEvent.change(input, { target: { files: [new File(['fc'], 'fc.jpg', { type: 'image/jpeg' })] } });
      await screen.findByAltText('Print 2');

      mocks.invoke.mockResolvedValueOnce({ data: { run: { ...gravada, details: { avg_heart_rate_bpm: 150 } } }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
      const [, { body }] = mocks.invoke.mock.calls[0];
      expect(body.run_id).toBe('run-1');
      expect(body.keep_paths).toEqual(['user-1/a.jpg']);
      expect(body.images).toEqual(['AAA']);
    });

    it('fechada a corrida, o rascunho deixa de a guardar — o próximo registo não reabre sobre ela', async () => {
      await chegarAoAviso();
      // O rascunho grava com espera: aqui simula-se que já a tinha guardado.
      localStorage.setItem('ironcoach:corrida-rascunho:nova', JSON.stringify({ createdRun: gravada, runName: 'Corrida de Hoje' }));
      const escritas = vi.spyOn(Storage.prototype, 'setItem');
      fireEvent.click(screen.getByRole('button', { name: /Prosseguir sem estas métricas/i }));
      // Ao fechar a corrida, antes de o ecrã fechar. Enquanto a rede não responde ela fica no
      // rascunho: esquecê-la aí deixava um segundo toque gravar outra (revisão de 2026-12-13).
      await waitFor(() => {
        const draft = JSON.parse(localStorage.getItem('ironcoach:corrida-rascunho:nova'));
        expect(draft?.createdRun).toBeUndefined();
      });
      // Só a corrida saiu: o resto do rascunho sobreviveu. Vê-se nas escritas, porque com a confirmação
      // à vista o rascunho inteiro apaga-se logo a seguir.
      const semCorrida = escritas.mock.calls.filter(([k]) => k === 'ironcoach:corrida-rascunho:nova').map(([, v]) => JSON.parse(v)).filter((d) => !('createdRun' in d));
      escritas.mockRestore();
      expect(semCorrida.at(-1)?.runName).toBe('Corrida de Hoje');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('o "Manual" também tira a corrida do rascunho ao gravar', async () => {
      await chegarAoAviso();
      localStorage.setItem('ironcoach:corrida-rascunho:nova', JSON.stringify({ createdRun: gravada, runName: 'Corrida de Hoje' }));
      fireEvent.click(within(screen.getByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Preencher à mão/ }));
      // Formulário único: os campos já estão à vista — escreve-se o que faltava.
      fireEvent.change(screen.getByLabelText('FC média (bpm)'), { target: { value: '150' } });
      mocks.invoke.mockResolvedValueOnce({ data: { run: gravada }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
      fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));
      await waitFor(() => {
        const draft = JSON.parse(localStorage.getItem('ironcoach:corrida-rascunho:nova'));
        expect(draft?.createdRun).toBeUndefined();
      });
    });

    it('rascunho reaberto com uma métrica escrita depois do aviso: "Analisar" grava-a (não fecha a perdê-la)', async () => {
      localStorage.setItem('ironcoach:corrida-rascunho:nova', JSON.stringify({ createdRun: gravada, avgHeartRate: '150' }));
      render(<RunRegistration onClose={onClose} />);
      await screen.findByAltText('Print 1');
      expect(screen.getByLabelText('FC média (bpm)')).toHaveValue('150');
      mocks.invoke.mockResolvedValueOnce({ data: { run: { ...gravada, details: { avg_heart_rate_bpm: 150 } } }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
      const prosseguir = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i });
      fireEvent.click(prosseguir);
      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
      const { body } = mocks.invoke.mock.calls[0][1];
      expect(body.mode).toBe('manual');
      expect(body.run_id).toBe('run-1');
      expect(body.avg_heart_rate_bpm).toBe(150);
    });

    it('depois do aviso, uma métrica escrita + um print novo: a reanálise leva SÓ o que ele mudou (typed)', async () => {
      await chegarAoAviso();
      fireEvent.click(within(screen.getByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Preencher à mão/ }));
      fireEvent.change(screen.getByLabelText('FC média (bpm)'), { target: { value: '151' } });
      const input = document.querySelector('input[type="file"]');
      await fireEvent.change(input, { target: { files: [new File(['fc'], 'fc.jpg', { type: 'image/jpeg' })] } });
      await screen.findByAltText('Print 2');
      mocks.invoke.mockResolvedValueOnce({ data: { run: { ...gravada, details: { avg_heart_rate_bpm: 151 } } }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
      const { body } = mocks.invoke.mock.calls[1][1];
      expect(body.run_id).toBe('run-1');
      expect(body.typed).toEqual({ avg_heart_rate_bpm: 151 });
    });

    it('rascunho com a fotografia, reaberto sem mudanças: "Analisar" fecha sem voltar a gravar', async () => {
      const { unmount } = await (async () => { await chegarAoAviso(); return { unmount: () => cleanup() }; })();
      // O rascunho grava com espera (600 ms).
      await new Promise((r) => setTimeout(r, 750));
      const draft = JSON.parse(localStorage.getItem('ironcoach:corrida-rascunho:nova'));
      expect(typeof draft.createdFormSig).toBe('string');
      unmount();
      render(<RunRegistration onClose={onClose} />);
      await screen.findByAltText('Print 1');
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(mocks.invoke).toHaveBeenCalledTimes(1);
    });

    it('rascunho com a fotografia, reaberto com uma métrica mudada: grava pelos campos (manual, run_id)', async () => {
      await chegarAoAviso();
      await new Promise((r) => setTimeout(r, 750));
      cleanup();
      const draft = JSON.parse(localStorage.getItem('ironcoach:corrida-rascunho:nova'));
      localStorage.setItem('ironcoach:corrida-rascunho:nova', JSON.stringify({ ...draft, avgHeartRate: '149' }));
      render(<RunRegistration onClose={onClose} />);
      await screen.findByAltText('Print 1');
      mocks.invoke.mockResolvedValueOnce({ data: { run: { ...gravada, details: { avg_heart_rate_bpm: 149 } } }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
      const { body } = mocks.invoke.mock.calls[1][1];
      expect(body.mode).toBe('manual');
      expect(body.avg_heart_rate_bpm).toBe(149);
    });

    it('rascunho reaberto: se os prints da corrida não carregam, diz-o, e contam para o limite de 6', async () => {
      mocks.signError = { message: 'sem rede' };
      try {
        localStorage.setItem('ironcoach:corrida-rascunho:nova', JSON.stringify({ createdRun: gravada }));
        render(<RunRegistration onClose={onClose} />);
        expect(await screen.findByText(/Os prints desta corrida não carregaram/)).toBeInTheDocument();
        // A corrida já tem 1 print (escondido): só cabem mais 5.
        const input = document.querySelector('input[type="file"]');
        const files = Array.from({ length: 6 }, (_, i) => new File(['x'], `p${i}.jpg`, { type: 'image/jpeg' }));
        await fireEvent.change(input, { target: { files } });
        await screen.findByAltText('Print 5');
        expect(screen.queryByAltText('Print 6')).toBeNull();
      } finally {
        mocks.signError = null;
      }
    });

    it('"Manual" depois do aviso grava por cima da corrida (run_id), sem a duplicar', async () => {
      await chegarAoAviso();
      fireEvent.click(within(screen.getByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Preencher à mão/ }));
      // Formulário único: os campos já estão à vista — escreve-se o que faltava.
      fireEvent.change(screen.getByLabelText('FC média (bpm)'), { target: { value: '150' } });
      const atualizada = { ...gravada, details: { avg_heart_rate_bpm: 150 } };
      mocks.invoke.mockResolvedValueOnce({ data: { run: atualizada }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));

      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
      const [, { body }] = mocks.invoke.mock.calls[1];
      expect(body.mode).toBe('manual');
      expect(body.run_id).toBe('run-1');
      expect(body.avg_heart_rate_bpm).toBe(150);
      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(useAppStore.getState().runs).toEqual([atualizada]);
    });
  });
});

describe('RunRegistration — formulário único (registo unificado)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    localStorage.removeItem('ironcoach:corrida-rascunho:nova');
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], coachPlans: [], coachPlanItems: [] });
  });

  it('os prints (opcionais) e os campos estão juntos — já não há Foto | Manual', () => {
    render(<RunRegistration onClose={onClose} />);
    expect(screen.getByText('Prints da app de corrida (opcional)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('0.00')).toBeInTheDocument(); // Distância
    expect(screen.getByPlaceholderText('00:00')).toBeInTheDocument(); // Duração
    expect(screen.getByPlaceholderText('ex.: 48.5')).toBeInTheDocument(); // VO2 máx
    expect(screen.queryByText('Como queres registar?')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Foto$/ })).not.toBeInTheDocument();
  });

  /* O caso do backlog (specs/carol-frases-contexto.md): o registo por foto
     nomeava «a IA» ao lado da Carol. Aqui fala só ela, na primeira pessoa. */
  it('os prints falam na voz da Carol, sem nomear a IA', () => {
    render(<RunRegistration onClose={onClose} />);
    expect(screen.getByText('Strava, Garmin… Eu leio a distância, a duração e os splits e preencho os campos abaixo para reveres.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\bIA\b/);
  });

  const lerV1 = async (date) => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { distance_km: 8.31, duration_seconds: 2712, date } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto({ ler: false });
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText(/Li 2 valores\./);
  };

  /* Bloco C, o bloco dos prints igual nos registos: lidos, o botão diz «Ler outra vez», como nas refeições. */
  it('lidos os prints, o botão diz «Ler outra vez»', async () => {
    await lerV1(isoDiasAtras(0));
    expect(screen.getByTestId('read-prints-button')).toHaveTextContent('Ler outra vez');
  });

  it('a data lida igual à do registo: sem pergunta', async () => {
    await lerV1(isoDiasAtras(0));
    expect(screen.queryByTestId('read-date-question')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Data da corrida')).toHaveValue(isoDiasAtras(0));
  });

  it('a data lida diferente: pergunta «Foi a DD mmm?» e o «Sim» troca a data', async () => {
    const lida = isoDiasAtras(3);
    await lerV1(lida);
    const q = screen.getByTestId('read-date-question');
    expect(q).toHaveTextContent(`Foi a ${diaCurto(lida)}?`);
    expect(screen.getByLabelText('Data da corrida')).toHaveValue(isoDiasAtras(0));
    fireEvent.click(within(q).getByRole('button', { name: `Sim, ${diaCurto(lida)}` }));
    expect(screen.getByLabelText('Data da corrida')).toHaveValue(lida);
    expect(screen.queryByTestId('read-date-question')).not.toBeInTheDocument();
  });

  it('a data lida diferente: o «Não» mantém a data do registo', async () => {
    const lida = isoDiasAtras(3);
    await lerV1(lida);
    const q = screen.getByTestId('read-date-question');
    fireEvent.click(within(q).getByRole('button', { name: `Não, mantém ${diaCurto(isoDiasAtras(0))}` }));
    expect(screen.getByLabelText('Data da corrida')).toHaveValue(isoDiasAtras(0));
    expect(screen.queryByTestId('read-date-question')).not.toBeInTheDocument();
  });

  it('sem data lida (null): sem pergunta e a data fica', async () => {
    await lerV1(null);
    expect(screen.queryByTestId('read-date-question')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Data da corrida')).toHaveValue(isoDiasAtras(0));
  });

  it('uma leitura com décimos enche os tempos ao segundo (revisão da 12.ª crítica)', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { distance_km: 2, duration_seconds: 599.6, splits: [{ distance_km: 1, time_seconds: 298.3 }] } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    expect(await screen.findByLabelText('Tempo da parcial 1')).toHaveValue('4:58');
    expect(screen.getByPlaceholderText('00:00')).toHaveValue('10:00');
  });

  it('"Ler e preencher" enche só os campos vazios, sem gravar', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { distance_km: 8.31, duration_seconds: 2712, avg_heart_rate_bpm: 150, source_app: 'garmin', regularity_score: 80 } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '8' } });
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText(/Li 2 valores\./);
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.mode).toBe('preview');
    expect(body.images).toEqual(['AAA']);
    expect(screen.getByPlaceholderText('0.00')).toHaveValue('8'); // o escrito ganhou
    expect(screen.getByPlaceholderText('00:00')).toHaveValue('45:12');
    expect(screen.getByLabelText('FC média (bpm)')).toHaveValue('150');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('depois de ler, "Analisar" não volta a ler: vai o formulário revisto e o que só os prints sabem', async () => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: { distance_km: 8.31, duration_seconds: 2712, avg_heart_rate_bpm: 150, source_app: 'garmin', regularity_score: 80 } }, error: null })
      .mockResolvedValueOnce({ data: { run: { id: 'run-9', distance_km: 8.31, duration_seconds: 2712, details: {} } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText(/Li 3 valores\./);
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const [, { body }] = mocks.invoke.mock.calls[1];
    expect(body.mode).toBeUndefined();
    expect(body.reviewed).toBe(true);
    expect(body.images).toEqual(['AAA']);
    expect(body.typed).toMatchObject({ distance_km: 8.31, duration_seconds: 2712, avg_heart_rate_bpm: 150 });
    expect(body.read_details).toEqual({ source_app: 'garmin', regularity_score: 80 });
  });

  it('prints por ler: a Carol lê-os ao gravar e o que ele escreveu vai junto (ganha)', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-1', details: {} } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.change(screen.getByLabelText('FC média (bpm)'), { target: { value: '148' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.reviewed).toBeUndefined();
    expect(body.typed).toMatchObject({ avg_heart_rate_bpm: 148 });
  });

  it('sem prints, "Guardar corrida" grava pelos campos (modo manual)', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-2', distance_km: 5, duration_seconds: 1500, details: { avg_heart_rate_bpm: 140 } } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    // Faltam métricas: o aviso aparece e prossegue-se.
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body.mode).toBe('manual');
  });

  it('a editar, não há bloco de prints novos em cima — os campos e "Guardar alterações"', () => {
    useAppStore.setState({
      profile: PROFILE,
      runs: [{ id: 'run-1', kind: 'treino', training_type: 'continuo', date: '2026-08-01', name: 'Corrida', distance_km: 10, duration_seconds: 3000, effort_rpe: 5, details: null }],
      raceEvents: [],
    });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-1" />);
    expect(screen.queryByText('Prints da app de corrida (opcional)')).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('0.00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
  });
});

describe('RunRegistration — formulário único com details reais (revisão pré-deploy)', () => {
  const onClose = vi.fn();
  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    localStorage.removeItem('ironcoach:corrida-rascunho:nova');
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], coachPlans: [], coachPlanItems: [] });
  });

  it('com zonas de FC decimais e aquecimento/recuperação lidos, "Prosseguir" fecha com a corrida como está (sem a regravar)', async () => {
    const lida = {
      id: 'run-z', name: 'Corrida de Hoje', date: todayISO(), kind: 'treino', training_type: 'intervalos', effort_rpe: null, notes: null, shoe_id: null,
      distance_km: 8, duration_seconds: 2700, photo_paths: ['user-1/z.jpg'],
      details: { hr_zones: [{ zone: 1, minutes: 0.5 }, { zone: 2, minutes: 12.5 }], warmup_minutes: 15, recovery_seconds: 90, avg_heart_rate_bpm: 150 },
    };
    mocks.invoke.mockResolvedValueOnce({ data: { run: lida }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tipo de treino/), { target: { value: 'intervalos' } });
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));
    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    // O formulário ficou com o aquecimento e a recuperação lidos.
    expect(useAppStore.getState().runs.map((r) => r.id)).toEqual(['run-z']);
  });

  it('depois do aviso, uma métrica escrita no formulário grava-se por ele (manual com run_id), com as zonas decimais', async () => {
    const lida = {
      id: 'run-z2', name: 'Corrida de Hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', effort_rpe: null, notes: null, shoe_id: null,
      distance_km: 8, duration_seconds: 2700, photo_paths: ['user-1/z.jpg'],
      details: { hr_zones: [{ zone: 1, minutes: 0.5 }, { zone: 2, minutes: 12.5 }] },
    };
    mocks.invoke.mockResolvedValueOnce({ data: { run: lida }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    fireEvent.click(within(await screen.findByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Preencher à mão/ }));
    fireEvent.change(screen.getByLabelText('FC média (bpm)'), { target: { value: '151' } });
    mocks.invoke.mockResolvedValueOnce({ data: { run: { ...lida, details: { ...lida.details, avg_heart_rate_bpm: 151 } } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const { body } = mocks.invoke.mock.calls[1][1];
    expect(body.mode).toBe('manual');
    expect(body.run_id).toBe('run-z2');
    expect(body.avg_heart_rate_bpm).toBe(151);
    expect(body.hr_zones).toEqual([{ zone: 1, minutes: 0.5 }, { zone: 2, minutes: 12.5 }]);
  });

  // Revisão da 19.ª, médio 19: zonas lidas em tempo total, com a duração em movimento, só avisam.
  it('zonas lidas que somam mais do que a duração avisam, mas não travam o guardar', async () => {
    const lida = {
      id: 'run-z3', name: 'Corrida de Hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', effort_rpe: null, notes: null, shoe_id: null,
      distance_km: 8, duration_seconds: 2700, photo_paths: ['user-1/z.jpg'],
      details: { hr_zones: [{ zone: 1, minutes: 20 }, { zone: 2, minutes: 40 }] },
    };
    mocks.invoke.mockResolvedValueOnce({ data: { run: lida }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    fireEvent.click(within(await screen.findByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Preencher à mão/ }));
    expect(await screen.findByTestId('rr-zonas-aviso')).toHaveTextContent('As zonas somam 60 min');
    fireEvent.change(screen.getByLabelText('FC média (bpm)'), { target: { value: '151' } });
    mocks.invoke.mockResolvedValueOnce({ data: { run: { ...lida, details: { ...lida.details, avg_heart_rate_bpm: 151 } } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body.hr_zones).toEqual([{ zone: 1, minutes: 20 }, { zone: 2, minutes: 40 }]);
  });

  // Revisão 2 da 19.ª, médio 9: a assinatura das zonas lidas vai no rascunho; recarregado, só avisa.
  it('zonas lidas e a app recarregada: continuam a só avisar', async () => {
    const lida = {
      id: 'run-z4', name: 'Corrida de Hoje', date: todayISO(), kind: 'treino', training_type: 'continuo', effort_rpe: null, notes: null, shoe_id: null,
      distance_km: 8, duration_seconds: 2700, photo_paths: ['user-1/z.jpg'],
      details: { hr_zones: [{ zone: 1, minutes: 20 }, { zone: 2, minutes: 40 }] },
    };
    mocks.invoke.mockResolvedValueOnce({ data: { run: lida }, error: null });
    const r = render(<RunRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    fireEvent.click(within(await screen.findByTestId('missing-metrics-bottom-sheet')).getByRole('button', { name: /Preencher à mão/ }));
    expect(await screen.findByTestId('rr-zonas-aviso')).toHaveTextContent('As zonas somam 60 min');
    fireEvent.change(screen.getByLabelText('FC média (bpm)'), { target: { value: '151' } });
    const chave = () => Object.keys(localStorage).find((k) => k.includes('corrida-rascunho'));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(chave()) || '{}').hrZonesRead).toBeTruthy(), { timeout: 3000 });
    r.unmount();
    render(<RunRegistration onClose={onClose} />);
    expect(await screen.findByTestId('rr-zonas-aviso')).toHaveTextContent('As zonas somam 60 min');
  });
});

describe('RunRegistration — "Do plano" (o treino de corrida do dia)', () => {
  const onClose = vi.fn();
  const PLANS = [{ id: 'p1', status: 'aceite' }];
  const item = { id: 'ci1', plan_id: 'p1', planned_date: todayISO(), kind: 'corrida', training_type: 'intervalos', target_distance_km: 8, status: 'pendente', notes: '6×800 m a 4:10/km' };

  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.updatePlanItem?.mockReset?.();
    onClose.mockClear();
    localStorage.removeItem('ironcoach:corrida-rascunho:nova');
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], coachPlans: PLANS, coachPlanItems: [item] });
  });

  it('"Usar o plano" põe o tipo e a distância alvo; a leitura dos prints escreve por cima do alvo', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { distance_km: 8.4 } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    const region = screen.getByRole('region', { name: 'Treino do plano' });
    fireEvent.click(within(region).getByRole('button', { name: /^Usar o plano/ }));
    expect(screen.getByLabelText(/Tipo de treino/)).toHaveValue('intervalos');
    expect(screen.getByPlaceholderText('0.00')).toHaveValue('8');
    // O banner fica, com a escolha e o "Mudar".
    expect(within(region).getByText(/A usar o plano/)).toBeInTheDocument();
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText(/Li 1 valor\./);
    expect(screen.getByPlaceholderText('0.00')).toHaveValue('8,4');
  });

  it('um alvo do plano que a leitura confirma (ou que os prints não trazem) vai no registo revisto', async () => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: { duration_seconds: 2400 } }, error: null })
      .mockResolvedValueOnce({ data: { run: { id: 'run-p', distance_km: 8, duration_seconds: 2400, details: {} } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(within(screen.getByRole('region', { name: 'Treino do plano' })).getByRole('button', { name: /^Usar o plano/ }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText(/Li 1 valor\./);
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const { body } = mocks.invoke.mock.calls[1][1];
    expect(body.reviewed).toBe(true);
    expect(body.typed).toMatchObject({ distance_km: 8, duration_seconds: 2400 });
  });

  it('"Mudar" tira os alvos que o plano pôs e ninguém mexeu', () => {
    render(<RunRegistration onClose={onClose} />);
    const region = screen.getByRole('region', { name: 'Treino do plano' });
    fireEvent.click(within(region).getByRole('button', { name: /^Usar o plano/ }));
    expect(screen.getByPlaceholderText('0.00')).toHaveValue('8');
    fireEvent.click(within(region).getByRole('button', { name: 'Mudar' }));
    expect(screen.getByPlaceholderText('0.00')).toHaveValue('');
  });

  it('"Treino livre" não pré-preenche nada', () => {
    render(<RunRegistration onClose={onClose} />);
    const region = screen.getByRole('region', { name: 'Treino do plano' });
    fireEvent.click(within(region).getByRole('button', { name: 'Treino livre' }));
    expect(screen.getByPlaceholderText('0.00')).toHaveValue('');
    expect(within(region).getByText(/Treino livre/)).toBeInTheDocument();
  });
});

describe('RunRegistration — registo manual também passa pelo Coach (analyze-run, modo manual)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [] });
  });

  // Já não há "Manual": os campos estão sempre à vista (formulário único).
  const goManual = () => {};

  it('envia o registo manual para analyze-run em modo manual, sem imagens', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-2', coach_notes: 'Boa consistência de pace.' } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    goManual();
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '10' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '50:00' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-run');
    expect(body.mode).toBe('manual');
    expect(body.images).toBeUndefined();
    expect(body.distance_km).toBe(10);
    expect(body.duration_seconds).toBe(3000);
    // 'continuo' é o valor por omissão do select de Tipo de treino — o
    // mesmo enum que o caminho de fotos usa, validado do mesmo modo.
    expect(body.training_type).toBe('continuo');
  });

  it('envia cadência média e máxima, zonas de FC e splits nas métricas do relógio', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-2' } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    goManual();
    fireEvent.change(screen.getByPlaceholderText('ex.: 158'), { target: { value: '165' } });
    fireEvent.change(screen.getByPlaceholderText('ex.: 175'), { target: { value: '182' } });
    fireEvent.click(screen.getByRole('button', { name: /Adicionar Zona/i }));
    const zoneSelects = screen.getAllByDisplayValue('Zona');
    fireEvent.change(zoneSelects[zoneSelects.length - 1], { target: { value: '2' } });
    fireEvent.change(screen.getByPlaceholderText('Minutos'), { target: { value: '20' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.cadence_spm).toBe(165);
    expect(body.max_cadence_spm).toBe(182);
    expect(body.hr_zones).toEqual([{ zone: 2, minutes: 20 }]);
  });

  it('acrescenta a corrida devolvida (já com coach_notes) ao store e fecha o formulário', async () => {
    const newRun = { id: 'run-2', coach_notes: 'Boa consistência de pace.' };
    mocks.invoke.mockResolvedValue({ data: { run: newRun }, error: null });
    render(<RunRegistration onClose={onClose} />);
    goManual();

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useAppStore.getState().runs).toEqual([newRun]);
  });

  it('não invoca a análise sem nome de corrida preenchido', () => {
    render(<RunRegistration onClose={onClose} />);
    goManual();
    fireEvent.change(screen.getByDisplayValue('Corrida de Hoje'), { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));

    expect(mocks.invoke).not.toHaveBeenCalled();
    // O aviso pára o ecrã no diálogo "Dados Incompletos" (e continua inline).
    expect(screen.getByText('Dados Incompletos')).toBeInTheDocument();
    expect(screen.getByTestId('run-validation-error')).toHaveTextContent('Preenche o nome da corrida.');
  });

  it('mostra o erro da Edge Function e não fecha o formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha a guardar corrida.' });
    render(<RunRegistration onClose={onClose} />);
    goManual();

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await screen.findByText('Falha a guardar corrida.');
    expect(onClose).not.toHaveBeenCalled();
  });
});

/* Pedido 2026-09-14: registar uma corrida SEM vir do botão "Registar
   sessão" de um item específico — o caminho por omissão, já que o FAB abre
   em foto — também tem de fazer desaparecer o botão no Início quando bate
   com um treino de CORRIDA pendente nesse dia; um treino de GINÁSIO no
   mesmo dia continua pendente, porque o que regista tem de bater o TIPO,
   não só o dia. */
describe('RunRegistration — regista sem vir do botão "Registar sessão" (bate por dia+tipo)', () => {
  const onClose = vi.fn();
  /* `todayISO()` (hora LOCAL), não `new Date().toISOString()` (UTC). A app
     decide o dia com todayISO; um teste que calcule "hoje" em UTC discorda
     dela durante a hora a seguir à meia-noite local (apanhado 2026-09-18
     às 00:49, com o teste a dizer 09-17 e o formulário 09-18), e o item do
     plano deixava de bater com a data do registo. */
  const hojeISO = todayISO();
  // Já não há "Manual": os campos estão sempre à vista (formulário único).
  const goManual = () => {};

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { run: { id: 'run-frio' } }, error: null });
    mocks.updateRun.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    mocks.inserts.length = 0;
    mocks.insertResult = null;
    onClose.mockClear();
    useAppStore.setState({
      profile: PROFILE, runs: [], raceEvents: [], runRacePrefill: null, planItemPrefill: null,
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: hojeISO, period_end: hojeISO }],
      coachPlanItems: [],
    });
  });

  it('um treino de corrida pendente nesse dia risca-se sozinho, sem vir do botão', async () => {
    useAppStore.setState({
      coachPlanItems: [{ id: 'item-corrida', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'longo', status: 'pendente' }],
    });
    render(<RunRegistration onClose={onClose} />);
    goManual();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(true));
    const itens = mocks.updates.filter(u => u.table === 'coach_plan_items');
    expect(itens).toHaveLength(1);
    expect(itens[0].id).toBe('item-corrida');
    expect(itens[0].payload).toMatchObject({ status: 'concluido', actual_date: hojeISO, completed_run_id: 'run-frio' });
  });

  it('não risca um treino de ginásio nesse dia — o tipo tem de bater, não só o dia', async () => {
    useAppStore.setState({
      coachPlanItems: [{ id: 'item-ginasio', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente' }],
    });
    render(<RunRegistration onClose={onClose} />);
    goManual();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await waitFor(() => expect(useAppStore.getState().runs).toHaveLength(1));
    expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(false);
  });

  it('mesma regra pelo caminho de fotos, que é o método por omissão sem vir do plano', async () => {
    useAppStore.setState({
      coachPlanItems: [{ id: 'item-corrida', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'longo', status: 'pendente' }],
    });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }, { timeout: 4000 }));

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(true));
    expect(mocks.updates.find(u => u.table === 'coach_plan_items').id).toBe('item-corrida');
  });

  /* Balanço da semana de 2026-09-28: a corrida de 24/09 foi gravada pela
     análise por foto, parou no aviso das métricas em falta, e o treino do
     plano desse dia ficou "pendente" — só se riscava no fecho. */
  describe('por foto, com o aviso das métricas em falta', () => {
    const ontemISO = (() => {
      const d = new Date(`${hojeISO}T12:00:00`);
      d.setDate(d.getDate() - 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();
    const gravada = {
      id: 'run-foto', name: 'Corrida de Hoje', date: hojeISO, kind: 'treino', training_type: 'continuo',
      effort_rpe: null, notes: null, shoe_id: null,
      distance_km: 5, duration_seconds: 1800, photo_paths: ['user-1/a.jpg'], details: {},
    };
    const updatesDoPlano = () => mocks.updates.filter(u => u.table === 'coach_plan_items');
    const chegarAoAviso = async () => {
      localStorage.removeItem('ironcoach:corrida-rascunho:nova');
      mocks.invoke.mockReset().mockResolvedValue({ data: { run: gravada }, error: null });
      // Vindo do plano, o registo abre em Manual (e o prefill limpa-se ao abrir).
      const doPlano = !!useAppStore.getState().planItemPrefill;
      render(<RunRegistration onClose={onClose} />);
      await selectPhoto();
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
      // Com a máquina ocupada, o segundo por omissão não chegava.
      await screen.findByTestId('missing-metrics-bottom-sheet', {}, { timeout: 10000 });
    };

    it('o treino risca-se logo que a corrida fica gravada, sem esperar pelo fecho', async () => {
      useAppStore.setState({
        coachPlanItems: [{ id: 'item-corrida', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', status: 'pendente' }],
      });
      await chegarAoAviso();
      await waitFor(() => expect(updatesDoPlano()).toHaveLength(1));
      expect(updatesDoPlano()[0]).toMatchObject({
        id: 'item-corrida',
        payload: { status: 'concluido', actual_date: hojeISO, completed_run_id: 'run-foto' },
      });
      expect(onClose).not.toHaveBeenCalled();
    });

    it('"Prosseguir" depois disso não volta a mexer no plano', async () => {
      useAppStore.setState({
        coachPlanItems: [{ id: 'item-corrida', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', status: 'pendente' }],
      });
      await chegarAoAviso();
      fireEvent.click(screen.getByRole('button', { name: /Prosseguir sem estas métricas/i }));
      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(updatesDoPlano().map(u => u.id)).toEqual(['item-corrida']);
    });

    const itemDe = (id) => useAppStore.getState().coachPlanItems.find(i => i.id === id);

    it('com a data corrigida no aviso (os prints eram de ontem), passa para o treino de ontem — o de hoje volta a pendente', async () => {
      useAppStore.setState({
        coachPlanItems: [
          { id: 'item-hoje', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', status: 'pendente' },
          { id: 'item-ontem', plan_id: 'p1', planned_date: ontemISO, kind: 'corrida', status: 'pendente' },
        ],
      });
      await chegarAoAviso();
      await waitFor(() => expect(updatesDoPlano()).toHaveLength(1));
      fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: ontemISO } });
      fireEvent.click(screen.getByRole('button', { name: /Prosseguir sem estas métricas/i }));
      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(updatesDoPlano().map(u => [u.id, u.payload.status])).toEqual([
        ['item-hoje', 'concluido'], ['item-hoje', 'pendente'], ['item-ontem', 'concluido'],
      ]);
      expect(itemDe('item-hoje')).toMatchObject({ status: 'pendente', actual_date: null, completed_run_id: null });
      expect(itemDe('item-ontem')).toMatchObject({ status: 'concluido', actual_date: ontemISO, completed_run_id: 'run-foto' });
    });

    it('com a data corrigida para um dia sem treino, o de hoje volta a pendente e não se liga nada', async () => {
      useAppStore.setState({
        coachPlanItems: [{ id: 'item-hoje', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', status: 'pendente' }],
      });
      await chegarAoAviso();
      await waitFor(() => expect(updatesDoPlano()).toHaveLength(1));
      fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: ontemISO } });
      fireEvent.click(screen.getByRole('button', { name: /Prosseguir sem estas métricas/i }));
      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(itemDe('item-hoje')).toMatchObject({ status: 'pendente', completed_run_id: null });
    });

    it('vindo do botão "Registar sessão", liga ESSE treino logo, e o fecho não liga outro', async () => {
      useAppStore.setState({
        planItemPrefill: { id: 'item-especifico', kind: 'corrida', planned_date: hojeISO, training_type: 'continuo' },
        coachPlanItems: [
          { id: 'item-especifico', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'continuo', status: 'pendente' },
          { id: 'item-outro', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'intervalos', status: 'pendente' },
        ],
      });
      await chegarAoAviso();
      await waitFor(() => expect(updatesDoPlano()).toHaveLength(1));
      expect(updatesDoPlano()[0].id).toBe('item-especifico');
      fireEvent.click(screen.getByRole('button', { name: /Prosseguir sem estas métricas/i }));
      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(new Set(updatesDoPlano().map(u => u.id))).toEqual(new Set(['item-especifico']));
      expect(itemDe('item-outro').status).toBe('pendente');
    });

    /* O rascunho reaberto depois de o Android matar a app: o prefill não
       sobrevive, mas a ligação feita por ele, sim (aqui, já no store). */
    it('um treino ligado de propósito a outro dia, com essa mesma data no formulário, fica como está', async () => {
      useAppStore.setState({
        coachPlanItems: [
          { id: 'item-ontem', plan_id: 'p1', planned_date: ontemISO, kind: 'corrida', status: 'concluido', actual_date: hojeISO, completed_run_id: 'run-foto' },
          { id: 'item-hoje', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', status: 'pendente' },
        ],
      });
      await chegarAoAviso();
      fireEvent.click(screen.getByRole('button', { name: /Prosseguir sem estas métricas/i }));
      await dispensarConfirmacao();
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(updatesDoPlano()).toEqual([]);
      expect(itemDe('item-hoje').status).toBe('pendente');
    });

    it('com a data de volta ao dia planeado do treino ligado, fica ligado, com a data nova', async () => {
      useAppStore.setState({
        coachPlanItems: [
          { id: 'item-hoje', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', status: 'concluido', actual_date: ontemISO, completed_run_id: 'run-foto' },
        ],
      });
      await chegarAoAviso();
      await waitFor(() => expect(updatesDoPlano()).toHaveLength(1));
      expect(updatesDoPlano()[0]).toMatchObject({
        id: 'item-hoje',
        payload: { status: 'concluido', actual_date: hojeISO, completed_run_id: 'run-foto' },
      });
    });

    it('passando a prova no aviso, o treino de corrida do dia volta a pendente', async () => {
      const prova = { id: 'race-hoje', name: 'Meia de Lisboa', date: hojeISO, race_type: 'estrada', distance_km: 21.0975, status: 'agendada' };
      useAppStore.setState({
        raceEvents: [prova], shoes: [],
        coachPlanItems: [{ id: 'item-hoje', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', status: 'pendente' }],
      });
      await chegarAoAviso();
      await waitFor(() => expect(updatesDoPlano()).toHaveLength(1));
      fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
      fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-hoje' } });
      mocks.invoke.mockResolvedValue({ data: { run: { ...gravada, kind: 'competicao', name: 'Meia de Lisboa' } }, error: null });
      fireEvent.click(screen.getByRole('button', { name: /Prosseguir sem estas métricas/i }));
      await waitFor(() => expect(itemDe('item-hoje').status).toBe('pendente'));
      expect(itemDe('item-hoje').completed_run_id).toBeNull();
    });
  });

  it('vindo do botão "Registar sessão" (planItemPrefill), continua a completar exatamente esse item — não outro treino de corrida do mesmo dia', async () => {
    useAppStore.setState({
      planItemPrefill: { id: 'item-especifico', kind: 'corrida', planned_date: hojeISO, training_type: 'longo' },
      coachPlanItems: [
        { id: 'item-especifico', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'longo', status: 'pendente' },
        { id: 'item-outro', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'intervalos', status: 'pendente' },
      ],
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(true));
    const itens = mocks.updates.filter(u => u.table === 'coach_plan_items');
    expect(itens).toHaveLength(1);
    expect(itens[0].id).toBe('item-especifico');
    // Escolhido no Início: fica marcado como feito pelo plano (F3).
    expect(itens[0].payload.completion_source).toBe('plano');
  });
});

/* Revisão da 9.ª crítica: «Registar» num treino do plano abre ESSE treino, e guardar leva ao Calendário. */
describe('RunRegistration — «Registar» a partir do plano', () => {
  const hojeISO = todayISO();
  const ontemISO = addDaysISO(hojeISO, -1);
  const item = (id, date) => ({ id, plan_id: 'p1', planned_date: date, kind: 'corrida', training_type: 'longo', status: 'pendente' });
  const LIVRE = 'ironcoach:corrida-rascunho:nova';
  const data = () => document.querySelector('input[type="date"]').value;
  beforeEach(() => {
    localStorage.clear();
    mocks.invoke.mockReset().mockResolvedValue({ data: { run: { id: 'run-nova' } }, error: null });
    mocks.updates.length = 0; mocks.inserts.length = 0; mocks.insertResult = null;
    useAppStore.setState({
      session: null, profile: PROFILE, runs: [], raceEvents: [], runRacePrefill: null,
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: ontemISO, period_end: hojeISO }],
      coachPlanItems: [item('i-hoje', hojeISO), item('i-ontem', ontemISO)], planItemPrefill: item('i-hoje', hojeISO),
      openCreationMode: 'run', editingRaceId: null, navGuard: null, activeTab: 'dashboard',
      runRegistrationReturn: { openCreationMode: 'plano', editingRaceId: null },
    });
  });
  afterEach(() => { localStorage.clear(); useAppStore.setState({ openCreationMode: null, runRegistrationReturn: null, planItemPrefill: null, coachPlanItems: [], activeTab: 'dashboard', newlyCreatedRecord: null, pendingCalendarDate: null }); });

  it('o rascunho livre de outro dia não se aplica nem se apaga', async () => {
    const antigo = JSON.stringify({ runName: 'Antiga', runDate: '2026-01-05', runDistance: '7' });
    localStorage.setItem(LIVRE, antigo);
    render(<RunRegistration onClose={() => {}} />);
    expect(data()).toBe(hojeISO);
    expect(screen.queryByDisplayValue('Antiga')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));
    await waitFor(() => expect(mocks.updates.filter((u) => u.table === 'coach_plan_items')).toHaveLength(1));
    expect(mocks.updates.find((u) => u.table === 'coach_plan_items').id).toBe('i-hoje');
    await dispensarConfirmacao();
    expect(localStorage.getItem(LIVRE)).toBe(antigo);
  });

  it('o rascunho do mesmo treino retoma-se; o de outro não', () => {
    localStorage.setItem(`${LIVRE}:i-hoje`, JSON.stringify({ runName: 'Meio feita', runDate: hojeISO }));
    const { unmount } = render(<RunRegistration onClose={() => {}} />);
    expect(screen.getByDisplayValue('Meio feita')).toBeInTheDocument();
    unmount();
    useAppStore.setState({ planItemPrefill: item('i-ontem', ontemISO) });
    render(<RunRegistration onClose={() => {}} />);
    expect(screen.queryByDisplayValue('Meio feita')).toBeNull();
    expect(data()).toBe(ontemISO);
  });

  it('o rascunho livre que já tinha escolhido este treino em «Do plano» retoma-se', () => {
    localStorage.setItem(LIVRE, JSON.stringify({ runName: 'Escolhida', runDate: hojeISO, planChoice: { id: 'i-hoje', mode: 'plano' } }));
    render(<RunRegistration onClose={() => {}} />);
    expect(screen.getByDisplayValue('Escolhida')).toBeInTheDocument();
  });

  it('guardar leva ao Calendário, com a confirmação; O plano não volta por cima', async () => {
    render(<RunRegistration onClose={(o) => useAppStore.getState().closeRunRegistration(o)} />);
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));
    await dispensarConfirmacao();
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    expect(useAppStore.getState()).toMatchObject({ openCreationMode: null, pendingCalendarDate: hojeISO, newlyCreatedRecord: { type: 'run' } });
  });
});

/* Editar: distância, duração, RPE, tipo e métricas são dados ANALÍTICOS —
   mudá-los regenera a análise do Coach. Mudar só a data ou o nome é um
   update direto, sem custo de API. Antes desta iteração editar nunca passava
   pelo Coach, o que deixava a "Análise do Coach" a descrever uma corrida que
   já não existia. */
describe('RunRegistration — editar corrida existente', () => {
  const onClose = vi.fn();
  const SHOE_UUID = '11111111-2222-4333-8444-555555555555';
  const EXISTING_RUN = {
    id: 'run-9',
    kind: 'treino',
    training_type: 'continuo',
    date: '2026-08-01',
    name: 'Rodagem',
    distance_km: 10,
    duration_seconds: 3000,
    effort_rpe: 5,
    details: { cadence_spm: 165 },
  };

  /* Prints a editar (relatado 2026-09-13): removem-se e juntam-se, e guardar
     reanalisa a corrida pelas imagens — sem `mode`, com keep_paths e images. */
  describe('prints do relógio', () => {
    const COM_PRINTS = { ...EXISTING_RUN, photo_paths: ['user-1/a.jpg', 'user-1/b.jpg'] };

    it('remover um print já guardado passa a "Guardar alterações" e manda só o que ficou', async () => {
      useAppStore.setState({ profile: PROFILE, runs: [COM_PRINTS], raceEvents: [] });
      render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
      await screen.findByAltText('Print 2');
      expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
      fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
      const [fnName, { body }] = mocks.invoke.mock.calls[0];
      expect(fnName).toBe('analyze-run');
      expect(body.mode).toBeUndefined();
      expect(body).toMatchObject({ run_id: 'run-9', keep_paths: ['user-1/b.jpg'], images: [], name: 'Rodagem', date: '2026-08-01' });
    });

    it('juntar um print novo manda-o em images, com os guardados em keep_paths', async () => {
      useAppStore.setState({ profile: PROFILE, runs: [COM_PRINTS], raceEvents: [] });
      render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
      await screen.findByAltText('Print 2');

      const input = screen.getByText('Juntar outro print').closest('label').querySelector('input[type="file"]');
      await act(async () => {
        fireEvent.change(input, { target: { files: [new File(['x'], 'km.jpg', { type: 'image/jpeg' })] } });
      });
      await screen.findByAltText('Print 3');
      fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
      const [, { body }] = mocks.invoke.mock.calls[0];
      expect(body.mode).toBeUndefined();
      expect(body.keep_paths).toEqual(['user-1/a.jpg', 'user-1/b.jpg']);
      expect(body.images).toEqual(['AAA']);
    });

    /* O servidor deixa ganhar o que vai em `typed`: sem ele, mudar 10 para 12 km e juntar um print só de FC
       perdia os 12 (2026-12-13). */
    describe('o que o atleta mudou segue em typed', () => {
      const COMPLETA = {
        ...COM_PRINTS,
        details: {
          cadence_spm: 165, avg_heart_rate_bpm: 150, max_pace_seconds_per_km: 245.6, vo2_max: 48.5,
          splits: [{ distance_km: 1, time_seconds: 300, elevation_gain_m: 4 }], hr_zones: [{ zone: 2, minutes: 20.5 }],
        },
      };
      const juntarEGuardar = async (mudar) => {
        useAppStore.setState({ profile: PROFILE, runs: [COMPLETA], raceEvents: [] });
        render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
        await screen.findByAltText('Print 2');
        mudar?.();
        const input = screen.getByText('Juntar outro print').closest('label').querySelector('input[type="file"]');
        await act(async () => {
          fireEvent.change(input, { target: { files: [new File(['x'], 'fc.jpg', { type: 'image/jpeg' })] } });
        });
        await screen.findByAltText('Print 3');
        fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
        await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
        return mocks.invoke.mock.calls[0][1].body;
      };
      const escrever = (id, value) => fireEvent.change(document.getElementById(id), { target: { value } });

      it('só os campos mudados vão, e não só a distância', async () => {
        const body = await juntarEGuardar(() => { escrever('rr-distancia', '12'); escrever('rr-fc-media-bpm', '155'); });
        expect(body.images).toEqual(['AAA']);
        expect(body.typed).toEqual({ distance_km: 12, avg_heart_rate_bpm: 155 });
      });

      it('sem mudar nada, não há typed: nem o ritmo arredondado nem os parciais contam como mudança', async () => {
        expect(await juntarEGuardar()).not.toHaveProperty('typed');
      });

      it('escrever e voltar ao valor gravado não conta como mudança', async () => {
        const body = await juntarEGuardar(() => { escrever('rr-distancia', '12'); escrever('rr-distancia', '10'); });
        expect(body).not.toHaveProperty('typed');
      });

      it('um campo apagado vai a null, ao lado do que mudou', async () => {
        const body = await juntarEGuardar(() => { escrever('rr-distancia', '12'); escrever('rr-fc-media-bpm', ''); });
        expect(body.typed).toEqual({ distance_km: 12, avg_heart_rate_bpm: null });
      });

      it('sem prints novos, a edição continua a ir pelos campos (manual), sem typed', async () => {
        useAppStore.setState({ profile: PROFILE, runs: [COMPLETA], raceEvents: [] });
        render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
        await screen.findByAltText('Print 2');
        escrever('rr-distancia', '12');
        fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
        await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
        const { body } = mocks.invoke.mock.calls[0][1];
        expect(body).toMatchObject({ mode: 'manual', run_id: 'run-9', distance_km: 12, duration_seconds: 3000, cadence_spm: 165 });
        expect(body).not.toHaveProperty('typed');
        expect(body).not.toHaveProperty('keep_paths');
      });

      it('uma edição não abre a folha «Registo guardado» por cima da confirmação (17.ª crítica, P2)', async () => {
        useAppStore.setState({ profile: PROFILE, runs: [COMPLETA], raceEvents: [], newlyCreatedRecord: null });
        render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
        await screen.findByAltText('Print 2');
        escrever('rr-distancia', '12');
        fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
        await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
        await dispensarConfirmacao();
        await waitFor(() => expect(onClose).toHaveBeenCalled());
        expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
      });
    });

    it('com as signed URLs a falhar, nada se remove: guardar continua pelos campos e não toca nos prints', async () => {
      mocks.signError = { message: 'token expirado' };
      mocks.updates.length = 0;
      mocks.inserts.length = 0;
      mocks.insertResult = null;
      mocks.removed.length = 0;
      try {
        useAppStore.setState({ profile: PROFILE, runs: [COM_PRINTS], raceEvents: [] });
        render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
        expect(await screen.findByText(/Não consegui carregar os prints/)).toBeInTheDocument();
        // Sem prints à vista não há "removidos": o botão não muda nem se pode juntar.
        expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
        expect(screen.queryByText('Juntar outro print')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Remover print/ })).not.toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/Nome da corrida/i), { target: { value: 'Rodagem leve' } });
        fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));
        await dispensarConfirmacao();
        await waitFor(() => expect(onClose).toHaveBeenCalled());
        expect(mocks.invoke).not.toHaveBeenCalled();
        expect(mocks.updates.some(u => u.table === 'runs' && Array.isArray(u.payload.photo_paths))).toBe(false);
        expect(mocks.removed).toEqual([]);
      } finally {
        mocks.signError = null;
      }
    });

    it('com todos os prints removidos, guarda pelos campos e a corrida fica sem imagens', async () => {
      mocks.updates.length = 0;
      mocks.inserts.length = 0;
      mocks.insertResult = null;
      mocks.removed.length = 0;
      useAppStore.setState({ profile: PROFILE, runs: [COM_PRINTS], raceEvents: [] });
      render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
      await screen.findByAltText('Print 2');
      fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
      fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
      expect(screen.getByText('Juntar prints')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
      expect(mocks.invoke.mock.calls[0][1].body.mode).toBe('manual');
      expect(mocks.invoke.mock.calls[0][1].body.keep_paths).toEqual([]);
      await waitFor(() => expect(mocks.updates.some(u => u.table === 'runs' && Array.isArray(u.payload.photo_paths) && u.payload.photo_paths.length === 0)).toBe(true));
      expect(mocks.removed).toEqual(['user-1/a.jpg', 'user-1/b.jpg']);
    });

    /* 14.ª crítica, P3: o foco caía no topo da página depois de «Remover print». */
    it('depois de «Remover print», o foco vai para o print que fica, e sem prints para «Adicionar»', async () => {
      useAppStore.setState({ profile: PROFILE, runs: [COM_PRINTS], raceEvents: [] });
      render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
      await screen.findByAltText('Print 2');
      fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Remover print 1' })).toHaveFocus());
      fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
      await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-testid="edit-run-photos"] input[type="file"]')));
    });

    it('sem prints, a edição continua a oferecer "Juntar prints"', () => {
      useAppStore.setState({ profile: PROFILE, runs: [EXISTING_RUN], raceEvents: [] });
      render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
      expect(screen.getByText('Juntar prints')).toBeInTheDocument();
    });
  });

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { run: EXISTING_RUN }, error: null });
    mocks.updateRun.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, runs: [EXISTING_RUN], raceEvents: [] });
  });

  it('mudar só o nome faz update direto, sem chamar o Gemini', async () => {
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);

    fireEvent.change(screen.getByDisplayValue('Rodagem'), { target: { value: 'Rodagem longa' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));

    await waitFor(() => expect(mocks.updateRun).toHaveBeenCalledTimes(1));
    const [payload, id] = mocks.updateRun.mock.calls[0];
    expect(id).toBe('run-9');
    expect(payload).toEqual({ date: '2026-08-01', name: 'Rodagem longa', shoe_id: null });
    expect(mocks.invoke).not.toHaveBeenCalled();
    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  /* 2026-09-28: a análise não lê o tempo oficial nem a posição — mudar o
     valor não custa Gemini; apagá-lo continua a reanalisar (o manual é o único
     caminho que grava o null). */
  it('uma prova com parciais dos prints abre sem pedir reanálise e mostra-os para editar', () => {
    const PROVA = { ...EXISTING_RUN, kind: 'competicao', training_type: null, race_id: 'race-9', details: { cadence_spm: 165, race_type: '10k', splits: [{ distance_km: 1, time_seconds: 300 }, { distance_km: 1, time_seconds: 305 }] } };
    useAppStore.setState({ profile: PROFILE, runs: [PROVA], raceEvents: [{ id: 'race-9', name: '10K de Lisboa', date: '2026-08-01', race_type: '10k', status: 'concluida' }] });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
    // 2026-09-29: o editor de parciais aparece em qualquer corrida, não só
    // nos treinos de repetições.
    expect(screen.getByLabelText('Distância da parcial 2 (km)')).toHaveValue('1');
    expect(screen.getByLabelText('Tempo da parcial 2')).toBeInTheDocument();
    // O grupo tem nome para leitores de ecrã, como as Zonas de FC.
    expect(screen.getByRole('group', { name: 'Parciais (voltas)' })).toBeInTheDocument();
  });

  it('sem parciais, o bloco diz como os acrescentar', () => {
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
    expect(screen.getByText(/Sem parciais ainda/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar parcial/ }));
    expect(screen.getByLabelText('Distância da parcial 1 (km)')).toBeInTheDocument();
    expect(screen.queryByText(/Sem parciais ainda/)).not.toBeInTheDocument();
  });

  it('um treino com temperatura dos prints abre sem pedir reanálise', () => {
    useAppStore.setState({ profile: PROFILE, runs: [{ ...EXISTING_RUN, details: { cadence_spm: 165, temperature_c: 24.5, regularity_score: 80 } }], raceEvents: [] });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
  });

  it('numa prova, abrir não pede reanálise; mudar só a posição é update direto; apagá-la reanalisa', async () => {
    const PROVA = { ...EXISTING_RUN, kind: 'competicao', training_type: null, race_id: 'race-9', details: { cadence_spm: 165, race_type: '10k', official_time_seconds: 3000, position: 120, bib_number: '1234', participants: 1850 } };
    useAppStore.setState({ profile: PROFILE, runs: [PROVA], raceEvents: [{ id: 'race-9', name: '10K de Lisboa', date: '2026-08-01', race_type: '10k', status: 'concluida' }] });
    const { unmount } = render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
    const posicao = screen.getByLabelText('Posição geral (opcional)');
    // Aberta sem mudar nada (prova, com dorsal): nada a reanalisar.
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
    fireEvent.change(posicao, { target: { value: '118' } });
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
    fireEvent.change(posicao, { target: { value: '' } });
    expect(screen.getByRole('button', { name: /Guardar alterações/ })).toBeInTheDocument();
    unmount();
  });

  it.each([
    ['ligada a uma meia da agenda', 'race-9', 18],
    ['sem prova ligada, pela distância', null, 21.1],
  ])('uma prova gravada sem disciplina, %s, não abre como 10 km nem pede reanálise (17.ª crítica, P1)', (_, raceId, km) => {
    const MEIA = { ...EXISTING_RUN, kind: 'competicao', training_type: null, race_id: raceId, distance_km: km, duration_seconds: 6300, details: { cadence_spm: 165, official_time_seconds: 6300 } };
    useAppStore.setState({ profile: PROFILE, runs: [MEIA], raceEvents: [{ id: 'race-9', name: 'Meia de Lisboa', date: '2026-08-01', race_type: 'estrada', distance_km: 21.0975, status: 'concluida' }] });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
    // Sem mudanças, nada a gravar: o botão fica desativado (com a reanálise ficava ativo).
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeDisabled();
  });

  /* As sapatilhas seguem pelo caminho leve de propósito: trocar o par muda
     o acumulado de km do armário, não a análise da corrida — não faz sentido
     custar uma chamada ao Gemini. */
  it('trocar de sapatilhas é update direto, sem reanálise', async () => {
    useAppStore.setState({
      profile: PROFILE,
      runs: [EXISTING_RUN],
      raceEvents: [],
      shoes: [{ id: SHOE_UUID, brand: 'Nike', model: 'Pegasus 40', status: 'ativa', initial_km: 0, lifespan_km: 700 }],
    });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);

    fireEvent.change(screen.getByDisplayValue('Não indicar'), { target: { value: SHOE_UUID } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));

    await waitFor(() => expect(mocks.updateRun).toHaveBeenCalledTimes(1));
    const [payload] = mocks.updateRun.mock.calls[0];
    expect(payload.shoe_id).toBe(SHOE_UUID);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('mudar a distância passa pelo Coach e reanalisa', async () => {
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);

    fireEvent.change(screen.getByDisplayValue('10'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-run');
    expect(body.mode).toBe('manual');
    expect(body.run_id).toBe('run-9');
    expect(body.distance_km).toBe(12);
    expect(mocks.updateRun).not.toHaveBeenCalled();
    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('mudar uma métrica do relógio também passa pelo Coach', async () => {
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);

    fireEvent.change(screen.getByDisplayValue('165'), { target: { value: '178' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.cadence_spm).toBe(178);
    expect(body.run_id).toBe('run-9');
  });

  it('um erro do Coach não fecha o formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na análise.' });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);

    fireEvent.change(screen.getByDisplayValue('10'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await screen.findByText('Falha na análise.');
    expect(onClose).not.toHaveBeenCalled();
  });
});

// Regressão: trocar de separador pela barra de navegação (Início, Calendário,
// Dashboard, Coach) com o formulário sujo desmontava-o sem aviso nenhum — só
// o botão X do próprio ecrã estava protegido. E a primeira versão da
// correção tinha uma segunda armadilha: o próprio navGuard, ainda ativo,
// bloqueava-se a si mesmo quando handleClose() tentava completar a
// navegação pendente (o guard só é limpo no cleanup do useEffect, que só
// corre num render seguinte a onClose(), não já a seguir).
describe('RunRegistration — guarda de navegação com formulário sujo', () => {
  const onClose = vi.fn();
  const EXISTING_RUN = {
    id: 'run-9',
    kind: 'treino',
    training_type: 'continuo',
    date: '2026-08-01',
    name: 'Rodagem',
    distance_km: 10,
    duration_seconds: 3000,
    effort_rpe: 5,
    details: { cadence_spm: 165 },
  };

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { run: EXISTING_RUN }, error: null });
    mocks.updateRun.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    useAppStore.setState({
      profile: PROFILE,
      runs: [EXISTING_RUN],
      raceEvents: [],
      activeTab: 'corrida',
      navGuard: null,
    });
  });

  // O nome NÃO marca o formulário como sujo (só distância, duração e as
  // métricas do relógio o fazem — ver setIsFormDirty(true) no ficheiro fonte).
  const dirtyTheForm = () => {
    fireEvent.change(screen.getByDisplayValue('10'), { target: { value: '12' } });
  };

  // navGuard corre fora de qualquer evento React (é chamado diretamente na
  // store, tal como Layout.jsx faria ao tocar num separador) — sem act(),
  // o setShowUnsavedModal(true) lá dentro não fica refletido no DOM a tempo.
  const attemptLeave = (target) => {
    let navigated;
    act(() => { navigated = useAppStore.getState().setActiveTab(target); });
    return navigated;
  };

  it('regista um navGuard assim que o formulário fica sujo, e nenhum antes disso', () => {
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
    expect(useAppStore.getState().navGuard).toBeNull();

    dirtyTheForm();
    expect(useAppStore.getState().navGuard).toBeInstanceOf(Function);
  });

  it('trocar de separador com o formulário sujo mostra o aviso em vez de navegar logo', () => {
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
    dirtyTheForm();

    const navigated = attemptLeave('home');

    expect(navigated).toBe(false);
    expect(useAppStore.getState().activeTab).toBe('corrida');
    expect(screen.getByText('Tens alterações por guardar')).toBeInTheDocument();
  });

  it('"Sair sem gravar" descarta o formulário E completa a navegação pendente', () => {
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
    dirtyTheForm();
    attemptLeave('home');

    fireEvent.click(screen.getByRole('button', { name: 'Sair sem guardar' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().activeTab).toBe('home');
    expect(useAppStore.getState().navGuard).toBeNull();
  });

  it('"Cancelar" fecha o aviso e mantém o formulário aberto, sem navegar', async () => {
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);
    dirtyTheForm();
    attemptLeave('home');

    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().activeTab).toBe('corrida');
    await waitFor(() => {
      expect(screen.queryByText('Tens alterações por guardar')).not.toBeInTheDocument();
    });
    expect(attemptLeave('coach')).toBe(false);
  });

  it('fechar pelo botão X sem alterações não deixa navGuard nenhum registado', () => {
    render(<RunRegistration onClose={onClose} runIdToEdit="run-9" />);

    fireEvent.click(screen.getByLabelText('Fechar'));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().navGuard).toBeNull();
  });
});

// Bug relatado 2026-08-30: formulários perdiam todo o texto ao trocar de app
// e voltar — o Android descarta a página em segundo plano e recarrega do
// zero, apagando o estado em memória. Ver src/utils/formDraftPersistence.js
// e a mesma correção em RunAgenda.jsx (RunAgenda.test.jsx tem o padrão).
describe('RunRegistration — BUG CORRIGIDO (2026-08-30) — rascunho sobrevive a voltar de outra app', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [] });
  });

  // Já não há "Manual": os campos estão sempre à vista (formulário único).
  const goManual = () => {};

  it('corrida NOVA: texto escrito sobrevive a um "recarregamento" (remount) da app', () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<RunRegistration onClose={onClose} />);
      fireEvent.change(screen.getByPlaceholderText('Como te sentiste, dores, condições atmosféricas...'), {
        target: { value: 'Corrida a meio de preencher' },
      });

      // Debounce da persistência (formDraftPersistence.js).
      vi.advanceTimersByTime(700);

      unmount();

      // "Reabrir a app" — nova instância do componente, tal como acontece
      // quando o Android recarrega a página ao voltar de outra app e apaga
      // todo o estado em memória.
      render(<RunRegistration onClose={onClose} />);

      expect(screen.getByPlaceholderText('Como te sentiste, dores, condições atmosféricas...').value).toBe('Corrida a meio de preencher');
    } finally {
      vi.useRealTimers();
    }
  });

  it('gravar com sucesso limpa o rascunho — a próxima corrida nova não vem com texto antigo', async () => {
    // Simula um rascunho já persistido de uma sessão anterior (poupa esperar
    // pelo debounce real de formDraftPersistence.js).
    localStorage.setItem('ironcoach:corrida-rascunho:nova', JSON.stringify({ runNotes: 'Rascunho Antigo' }));
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-9' } }, error: null });

    const { unmount } = render(<RunRegistration onClose={onClose} />);
    expect(screen.getByPlaceholderText('Como te sentiste, dores, condições atmosféricas...').value).toBe('Rascunho Antigo');

    goManual();
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '10' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '50:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    unmount();

    expect(localStorage.getItem('ironcoach:corrida-rascunho:nova')).toBeNull();

    // Próxima corrida nova: sem vestígios do rascunho gravado.
    render(<RunRegistration onClose={onClose} />);
    expect(screen.getByPlaceholderText('Como te sentiste, dores, condições atmosféricas...').value).toBe('');
  });
});


// Ponto 2 do handoff: a ação primária de cada ecrã de registo vive na barra
// de ação fixa (ActionBar), não no fim do formulário — antes ficava sempre
// abaixo da dobra.
describe('RunRegistration — ação primária na ActionBar', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [] });
  });

  it('renderiza o botão primário dentro da barra de ação fixa', () => {
    render(<RunRegistration onClose={() => {}} />);
    const bar = screen.getByTestId('action-bar');
    expect(bar).toContainElement(screen.getByRole('button', { name: /Guardar corrida/i }));
  });
});

/* ── Modo prova (specs/prova-concluida.md §3) ─────────────────────────────
   Registar a prova é registar uma corrida de competição LIGADA à prova da
   agenda. O ecrã reorganiza-se em quatro blocos, o tempo oficial passa a
   obrigatório, e ao gravar acontecem três coisas que antes não aconteciam:
   runs.race_id fica preenchido, a prova passa a "concluida" e as memórias
   sobem para o bucket race-memories. */
describe('RunRegistration — modo prova', () => {
  const onClose = vi.fn();
  /* `todayISO()` (hora LOCAL), não `new Date().toISOString()` (UTC). A app
     decide o dia com todayISO; um teste que calcule "hoje" em UTC discorda
     dela durante a hora a seguir à meia-noite local (apanhado 2026-09-18
     às 00:49, com o teste a dizer 09-17 e o formulário 09-18), e o item do
     plano deixava de bater com a data do registo. */
  const hojeISO = todayISO();
  const PROVA = {
    id: 'race-1',
    name: 'Meia de Lisboa',
    date: hojeISO,
    location: 'Lisboa',
    distance_km: 21.0975,
    race_type: 'estrada',
    status: 'agendada',
    target_time: '1:52:00',
    target_pace_seconds_per_km: 318,
  };

  const entrarPeloPrefill = (extra = {}) => {
    useAppStore.setState({
      profile: PROFILE, runs: [], raceEvents: [{ ...PROVA, ...extra }], shoes: [],
      runRacePrefill: { raceId: 'race-1' },
    });
  };

  const ficheiroImagem = (nome = 'foto.jpg') => new File(['x'], nome, { type: 'image/jpeg' });
  const inputDaEtiqueta = (texto) => screen.getByText(texto).closest('label').querySelector('input[type="file"]');

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { run: { id: 'run-race-1' } }, error: null });
    mocks.updateRun.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    mocks.inserts.length = 0;
    mocks.insertResult = null;
    mocks.uploads.length = 0;
    mocks.uploadError = null;
    mocks.uploadGate = null;
    mocks.compressWait = null;
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], runRacePrefill: null, shoes: [], coachPlans: [], coachPlanItems: [] });
  });

  it('abre com a prova pré-preenchida e não deixa editá-la aqui', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={onClose} />);

    const cabecalho = screen.getByTestId('race-mode-header');
    expect(cabecalho).toHaveTextContent('Meia de Lisboa');
    expect(cabecalho).toHaveTextContent('Meia maratona');
    expect(cabecalho).toHaveTextContent('Lisboa');
    expect(cabecalho).toHaveTextContent('1:52:00');

    // Os quatro blocos, por esta ordem.
    const blocos = screen.getAllByText(/^(A prova|O resultado|Como correu|Memórias)$/).map(n => n.textContent);
    expect(blocos).toEqual(['A prova', 'O resultado', 'Como correu', 'Memórias']);

    // O que se edita na agenda não se edita aqui.
    expect(screen.queryByLabelText(/Nome da corrida/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Data da corrida/)).not.toBeInTheDocument();
    // O prefill é consumido uma vez — não reaparece na próxima corrida nova.
    expect(useAppStore.getState().runRacePrefill).toBeNull();
  });

  it('com prints, a distância da agenda não vai como "escrita": a leitura do relógio ganha', async () => {
    entrarPeloPrefill();
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-race-1', distance_km: 21.3, duration_seconds: 6700, details: {} } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.change(screen.getByLabelText(/Tempo oficial/i), { target: { value: '1:51:40' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    await waitFor(() => expect(mocks.invoke.mock.calls.some(([fn]) => fn === 'analyze-run')).toBe(true));
    const { body } = mocks.invoke.mock.calls.find(([fn]) => fn === 'analyze-run')[1];
    expect(body.typed?.distance_km ?? null).toBeNull();
  });

  // 20.ª crítica, P2: o tempo oficial em falta só se dizia ao guardar.
  it('com o tempo pessoal e sem o oficial, a barra diz logo que falta e oferece «Usar» o pessoal', async () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={onClose} />);
    expect(screen.queryByTestId('rr-official-missing')).toBeNull();
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '50:12' } });
    expect(await screen.findByTestId('rr-official-missing')).toHaveTextContent('Falta o tempo oficial.');
    expect(screen.queryByTestId('reg-analysis-note')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Usar 50:12' }));
    expect(screen.getByLabelText(/Tempo oficial/i)).toHaveValue('50:12');
    expect(screen.queryByTestId('rr-official-missing')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/Tempo oficial/i)));
  });

  /* Revisão do bloco B, pequenos: com um tempo oficial que não se lê, «Usar 50:12» escrevia por cima dele. */
  it('com um tempo oficial que não se lê, não oferece «Usar» o pessoal por cima dele', async () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '50:12' } });
    fireEvent.change(screen.getByLabelText(/Tempo oficial/i), { target: { value: '50:1x' } });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByRole('button', { name: 'Usar 50:12' })).toBeNull();
    expect(screen.queryByTestId('rr-official-missing')).toBeNull();
    expect(screen.getByLabelText(/Tempo oficial/i)).toHaveValue('50:1x');
  });

  it('não grava sem tempo oficial', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));

    expect(mocks.invoke).not.toHaveBeenCalled();
    /* Relatado pelo utilizador: o aviso de que o tempo oficial é obrigatório
       era uma linha no fundo da página, muitas vezes fora do ecrã. Agora
       pára o ecrã com o mesmo diálogo do formulário da prova. */
    expect(screen.getByText('Dados Incompletos')).toBeInTheDocument();
    expect(screen.getByTestId('run-validation-error')).toHaveTextContent('Indica o tempo oficial da prova.');
    // E fecha-se com "Percebi" (era "Entendido"), devolvendo o atleta ao campo em falta.
    fireEvent.click(screen.getByRole('button', { name: 'Percebi' }));
    expect(screen.queryByText('Dados Incompletos')).not.toBeInTheDocument();
  });

  it('pelo FAB, o chip Competição oferece o seletor "Qual prova?" e entrar nele abre o modo prova', () => {
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [PROVA], runRacePrefill: null, shoes: [] });
    render(<RunRegistration onClose={onClose} />);

    expect(screen.queryByLabelText('Qual prova?')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));

    const seletor = screen.getByLabelText('Qual prova?');
    // Por omissão, o comportamento de hoje: competição sem prova da agenda.
    expect(seletor.value).toBe('');
    expect(screen.getByRole('option', { name: /Prova fora da agenda/ })).toBeInTheDocument();

    fireEvent.change(seletor, { target: { value: 'race-1' } });
    expect(screen.getByTestId('race-mode-header')).toHaveTextContent('Meia de Lisboa');
  });

  it('uma prova a mais de 7 dias não entra no seletor', () => {
    const longe = new Date();
    longe.setDate(longe.getDate() + 30);
    useAppStore.setState({
      profile: PROFILE, runs: [], shoes: [], runRacePrefill: null,
      raceEvents: [{ ...PROVA, date: longe.toISOString().slice(0, 10) }],
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));

    expect(screen.queryByLabelText('Qual prova?')).not.toBeInTheDocument();
  });

  it('a prova de amanhã não entra no seletor: o resultado é de uma prova por correr (17.ª crítica, P1)', () => {
    const amanha = new Date();
    amanha.setDate(amanha.getDate() + 1);
    const ontem = new Date();
    ontem.setDate(ontem.getDate() - 1);
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    useAppStore.setState({
      profile: PROFILE, runs: [], shoes: [], runRacePrefill: null,
      raceEvents: [{ ...PROVA, date: iso(amanha) }, { ...PROVA, id: 'race-2', name: 'Corrida de ontem', date: iso(ontem) }],
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    expect(screen.queryByRole('option', { name: /Meia de Lisboa/ })).toBeNull();
    expect(screen.getByRole('option', { name: /Corrida de ontem/ })).toBeInTheDocument();
  });

  it('o resultado de uma prova de amanhã não se envia, mesmo vindo da prova (17.ª crítica, P1)', async () => {
    const amanha = new Date();
    amanha.setDate(amanha.getDate() + 1);
    entrarPeloPrefill({ date: `${amanha.getFullYear()}-${String(amanha.getMonth() + 1).padStart(2, '0')}-${String(amanha.getDate()).padStart(2, '0')}` });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/i), { target: { value: '1:45:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/i }));
    expect(await screen.findAllByText('Esta prova ainda não chegou: o resultado regista-se no dia dela ou depois.')).not.toHaveLength(0);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('guarda no máximo 6 fotografias e diz porquê', async () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={onClose} />);

    const input = inputDaEtiqueta('Adicionar fotografias');
    await act(async () => {
      fireEvent.change(input, { target: { files: Array.from({ length: 8 }, (_, i) => ficheiroImagem(`f${i}.jpg`)) } });
    });

    await waitFor(() => expect(screen.getByTestId('race-photos-counter')).toHaveTextContent('6 de 6'));
    expect(screen.getByText(/o limite é de 6 fotografias/i)).toBeInTheDocument();
  });

  it('recusa um diploma em PDF acima de 2 MB, com o aviso da app', async () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={onClose} />);

    const pdf = new File(['x'], 'diploma.pdf', { type: 'application/pdf' });
    Object.defineProperty(pdf, 'size', { value: 3 * 1024 * 1024 });
    await act(async () => {
      fireEvent.change(inputDaEtiqueta('Adicionar o diploma'), { target: { files: [pdf] } });
    });

    expect(await screen.findByText(/mais de 2 MB/)).toBeInTheDocument();
    // Nada foi aceite: o espaço do diploma continua vazio.
    expect(screen.getByText('Adicionar o diploma')).toBeInTheDocument();
  });

  /* Os campos do diploma (pedido 2026-09-13): dorsal, escalão, posições e
     participantes vão para runs.details por update à parte — a analyze-run
     não os conhece, como acontece com a hora. */
  it('os campos do diploma gravam-se em runs.details, só os preenchidos', async () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
    fireEvent.change(screen.getByLabelText('Dorsal'), { target: { value: '1234' } });
    fireEvent.change(screen.getByLabelText('Escalão'), { target: { value: 'M40' } });
    fireEvent.change(screen.getByLabelText('Pos. escalão'), { target: { value: '41' } });
    fireEvent.change(screen.getByLabelText('Participantes'), { target: { value: '1850' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'runs' && u.payload.details)).toBe(true));
    const detalhes = mocks.updates.find(u => u.table === 'runs' && u.payload.details).payload.details;
    // O tempo oficial vai aqui também — o caminho por fotos não o mandava
    // à analyze-run e perdia-se (relatado 2026-09-13).
    expect(detalhes).toEqual({ official_time_seconds: 6822, bib_number: '1234', age_group: 'M40', age_group_position: 41, participants: 1850 });
    expect(detalhes).not.toHaveProperty('gender_position');
  });

  it('pelos prints do relógio, o tempo oficial e a posição escritos gravam-se na corrida na mesma', async () => {
    // 51:27 numa meia seria um ritmo de elite mundial (raceTimeSanity): é um 10 km.
    entrarPeloPrefill({ distance_km: 10, target_time: '52:00', target_pace_seconds_per_km: 312 });
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-race-1', distance_km: 10, duration_seconds: 3088, details: { avg_heart_rate_bpm: 160, cadence_spm: 170, elevation_gain_m: 40, avg_pace_seconds_per_km: 309 } } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '51:27' } });
    fireEvent.change(screen.getByLabelText('Posição geral (opcional)'), { target: { value: '1668' } });
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    await prosseguirSemMetricas();

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'runs' && u.payload.details)).toBe(true));
    const detalhes = mocks.updates.find(u => u.table === 'runs' && u.payload.details).payload.details;
    expect(detalhes).toMatchObject({ avg_heart_rate_bpm: 160, official_time_seconds: 3087, position: 1668 });
    // O pedido à analyze-run continua sem eles — é o update à parte que os garante.
    expect(mocks.invoke.mock.calls[0][1].body.images).toEqual(['AAA']);
  });

  it('numa competição fora da agenda, o tempo oficial que a analyze-run leu dos prints não se apaga com o campo vazio', async () => {
    // Em modo prova o tempo oficial é obrigatório; fora da agenda é opcional
    // e é a analyze-run que o lê dos prints (competição) — um null no update
    // à parte apagava-o (revisão pré-deploy 2026-09-13).
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [] });
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-9', kind: 'competicao', distance_km: 10, duration_seconds: 3088, details: { official_time_seconds: 3087, position: 1668, avg_heart_rate_bpm: 160, cadence_spm: 170, elevation_gain_m: 40, avg_pace_seconds_per_km: 309 } } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    await prosseguirSemMetricas();

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(useAppStore.getState().runs.some(r => r.id === 'run-9')).toBe(true));
    // Nenhum update a runs.details apagou o que a IA leu.
    const detalhes = mocks.updates.filter(u => u.table === 'runs' && u.payload.details);
    expect(detalhes.every(u => u.payload.details.official_time_seconds === 3087 && u.payload.details.position === 1668)).toBe(true);
  });

  /* A Carol lê o diploma (pedido 2026-09-13): ao juntar a imagem, a
     analyze-diploma devolve a leitura e o atleta aplica-a ao registo. */
  /* O diploma é o documento oficial da prova: entra sozinho nos campos do
     resultado, por cima do que lá estiver. Era preciso tocar em "Aplicar"
     (pedido do utilizador para o tirar do caminho). */
  /* Revisão pré-deploy da v1 lite (bloqueador): com as memórias desligadas, o diploma continua a
     carregar-se e a ler-se no registo da prova — é resultado. Saem só a medalha e as fotos. */
  it('memórias desligadas (v1 lite): o diploma carrega-se e lê-se na secção «Diploma»; a medalha e as fotos saem', async () => {
    const { FEATURE_BASE } = await import('../../store/featureFlagsSlice');
    useAppStore.setState({ featureFlags: { ...FEATURE_BASE, race_memories: false } });
    try {
      entrarPeloPrefill({ distance_km: 10, target_time: '52:00', target_pace_seconds_per_km: 312 });
      mocks.invoke.mockImplementation((fn) => fn === 'analyze-diploma'
        ? Promise.resolve({ data: { reading: { athlete_name: 'RUI MARIANO', chip_time_seconds: 3087, gun_time_seconds: 3111, position: 1668, age_group: null, age_group_position: 226, gender_position: null, participants: null, bib_number: null, splits: [] } }, error: null })
        : Promise.resolve({ data: { run: { id: 'run-race-1' } }, error: null }));
      render(<RunRegistration onClose={onClose} />);
      expect(screen.queryByTestId('race-memories')).toBeNull();
      const seccao = screen.getByTestId('race-diploma');
      expect(screen.queryByText('Adicionar a medalha')).toBeNull();
      expect(screen.queryByText('Adicionar fotografias')).toBeNull();
      await act(async () => {
        fireEvent.change(inputDaEtiqueta('Adicionar o diploma'), { target: { files: [ficheiroImagem('diploma.jpg')] } });
      });
      const leitura = await screen.findByTestId('diploma-reading');
      await waitFor(() => expect(leitura).toHaveAttribute('data-status', 'applied'));
      expect(seccao).toContainElement(leitura);
      expect(screen.getByLabelText(/Tempo oficial/).value).toBe('51:27');
      expect(screen.getByLabelText('Posição geral (opcional)').value).toBe('1668');
    } finally {
      const { FEATURE_BASE } = await import('../../store/featureFlagsSlice');
      useAppStore.setState({ featureFlags: { ...FEATURE_BASE } });
    }
  });

  it('ao juntar o diploma, a Carol lê-o e preenche sozinha o registo com o tempo de chip', async () => {
    // 51:27 numa meia seria um ritmo de elite mundial (raceTimeSanity): é um 10 km.
    entrarPeloPrefill({ distance_km: 10, target_time: '52:00', target_pace_seconds_per_km: 312 });
    mocks.invoke.mockImplementation((fn) => fn === 'analyze-diploma'
      ? Promise.resolve({ data: { reading: { athlete_name: 'RUI MARIANO', chip_time_seconds: 3087, gun_time_seconds: 3111, position: 1668, age_group: null, age_group_position: 226, gender_position: null, participants: null, bib_number: null, splits: [{ km: 5, seconds: 1515 }] } }, error: null })
      : Promise.resolve({ data: { run: { id: 'run-race-1' } }, error: null }));
    render(<RunRegistration onClose={onClose} />);

    await act(async () => {
      fireEvent.change(inputDaEtiqueta('Adicionar o diploma'), { target: { files: [ficheiroImagem('diploma.jpg')] } });
    });
    const leitura = await screen.findByTestId('diploma-reading');
    await waitFor(() => expect(leitura).toHaveAttribute('data-status', 'applied'));
    // O cartão vive nas Memórias, por baixo do diploma — não em "O resultado".
    expect(screen.getByTestId('race-memories')).toContainElement(leitura);
    expect(leitura).toHaveTextContent('tempo de chip 51:27 (bruto 51:51) · 1668.º geral · 226.º no escalão · passagem aos 5 km 25:15');
    expect(leitura).toHaveTextContent('Em nome de RUI MARIANO');
    expect(JSON.parse(mocks.invoke.mock.calls[0][1].body).image).toBe('AAA');

    // Sem passar por botão nenhum: os campos já lá estão.
    expect(screen.queryByTestId('diploma-reading-apply')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Tempo oficial/).value).toBe('51:27');
    expect(screen.getByLabelText('Posição geral (opcional)').value).toBe('1668');
    expect(screen.getByLabelText('Pos. escalão').value).toBe('226');
    // Fica a confirmar o que entrou, ao lado do diploma — os campos estão lá em cima.
    expect(screen.getByTestId('diploma-reading')).toHaveAttribute('data-status', 'applied');
    expect(screen.getByTestId('diploma-reading')).toHaveTextContent('Aplicado ao registo');

    // Ao gravar, o bruto e o parcial vão para runs.details com o resto.
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));
    await waitFor(() => expect(mocks.updates.some(u => u.table === 'runs' && u.payload.details)).toBe(true));
    const detalhes = mocks.updates.find(u => u.table === 'runs' && u.payload.details).payload.details;
    expect(detalhes).toMatchObject({ age_group_position: 226, gun_time_seconds: 3111, official_splits: [{ km: 5, seconds: 1515 }] });
  });

  /* Revisão da 20.ª, ponto 1: guardar a meio da leitura do diploma gravava sem ela (sem o tempo oficial). */
  it('guardar a meio da leitura do diploma: espera por ela e grava o tempo oficial', async () => {
    entrarPeloPrefill({ distance_km: 10, target_time: '52:00', target_pace_seconds_per_km: 312 });
    let fim; const espera = new Promise((r) => { fim = r; });
    mocks.invoke.mockImplementation((fn) => fn === 'analyze-diploma'
      ? espera.then(() => ({ data: { reading: { athlete_name: 'RUI MARIANO', chip_time_seconds: 3087, gun_time_seconds: 3111, position: 1668, age_group: null, age_group_position: 226, gender_position: null, participants: null, bib_number: null, splits: [] } }, error: null }))
      : Promise.resolve({ data: { run: { id: 'run-race-1' } }, error: null }));
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '52:10' } });
    await act(async () => {
      fireEvent.change(inputDaEtiqueta('Adicionar o diploma'), { target: { files: [ficheiroImagem('diploma.jpg')] } });
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ })); });
    expect(mocks.invoke.mock.calls.filter(([fn]) => fn !== 'analyze-diploma')).toHaveLength(0);
    await act(async () => { fim(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    const prosseguir = screen.queryByRole('button', { name: /Prosseguir sem estas métricas/i });
    if (prosseguir) fireEvent.click(prosseguir);
    await waitFor(() => expect(mocks.invoke.mock.calls.filter(([fn]) => fn !== 'analyze-diploma')).toHaveLength(1));
    const { body } = mocks.invoke.mock.calls.find(([fn]) => fn !== 'analyze-diploma')[1];
    expect(body.official_time_seconds).toBe(3087);
  });

  /* Revisão do bloco A, 3: a promessa do diploma só nascia depois de comprimir; guardar antes disso gravava
     sem o diploma (e sem a leitura). */
  it('guardar a meio da compressão do diploma: espera por ela e grava o diploma', async () => {
    entrarPeloPrefill({ distance_km: 10, target_time: '52:00', target_pace_seconds_per_km: 312 });
    mocks.invoke.mockImplementation((fn) => fn === 'analyze-diploma'
      ? Promise.resolve({ data: null, error: 'Não consegui ler nada neste diploma.' })
      : Promise.resolve({ data: { run: { id: 'run-race-1' } }, error: null }));
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '52:00' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '52:10' } });
    let soltar;
    mocks.compressWait = new Promise((r) => { soltar = r; });
    await act(async () => { fireEvent.change(inputDaEtiqueta('Adicionar o diploma'), { target: { files: [ficheiroImagem('diploma.jpg')] } }); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ })); });
    expect(mocks.invoke.mock.calls.filter(([fn]) => fn === 'analyze-run')).toHaveLength(0);
    await act(async () => { soltar(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    const prosseguir = screen.queryByRole('button', { name: /Prosseguir sem estas métricas/i });
    if (prosseguir) fireEvent.click(prosseguir);
    await waitFor(() => expect(mocks.updates.some((u) => u.table === 'race_events')).toBe(true));
    expect(mocks.uploads.map((u) => u.path)).toContain('user-1/race-1/diploma.jpg');
    expect(mocks.updates.find((u) => u.table === 'race_events').payload.diploma_path).toBe('user-1/race-1/diploma.jpg');
  });

  /* Contrato do reenvio (Backend): `runs.details` é substituído por inteiro. O que a app grava nele depois
     do registo (o resultado da prova) tem de voltar a gravar-se a seguir à resposta do reenvio. */
  it('reenvio: o resultado da prova volta a runs.details a seguir à resposta', async () => {
    entrarPeloPrefill({ distance_km: 10, target_time: '52:00', target_pace_seconds_per_km: 312 });
    const corridas = [];
    mocks.invoke.mockImplementation((fn, o) => {
      if (fn !== 'analyze-run') return Promise.resolve({ data: null, error: null });
      corridas.push(o.body);
      if (corridas.length === 1) return Promise.resolve({ data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, status: null });
      if (corridas.length === 2) return Promise.resolve({ data: { run: { id: 'run-race-1', details: { position: 900 } }, replayed: true }, error: null });
      return Promise.resolve({ data: { run: { id: 'run-race-1', details: { source_app: null } } }, error: null });
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '51:27' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '51:40' } });
    fireEvent.change(screen.getByLabelText('Posição geral (opcional)'), { target: { value: '900' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    const prosseguir = screen.queryByRole('button', { name: /Prosseguir sem estas métricas/i });
    if (prosseguir) await act(async () => { fireEvent.click(prosseguir); });
    await waitFor(() => expect(corridas).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('Posição geral (opcional)'), { target: { value: '850' } });
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /Guardar resultado|Tentar de novo/ }).at(-1)); });
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    const p2 = screen.queryByRole('button', { name: /Prosseguir sem estas métricas/i });
    if (p2) await act(async () => { fireEvent.click(p2); });
    await waitFor(() => expect(corridas).toHaveLength(3));
    expect(corridas[2]).toMatchObject({ resend: true, run_id: 'run-race-1' });
    await waitFor(() => expect(mocks.updates.some((u) => u.table === 'runs' && u.payload.details)).toBe(true));
    const det = mocks.updates.filter((u) => u.table === 'runs' && u.payload.details).at(-1).payload.details;
    expect(det).toMatchObject({ official_time_seconds: 3087, position: 850 });
  });

  it('ao gravar, liga a corrida à prova, conclui a prova e sobe as memórias', async () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '1:53:50' } });
    await act(async () => {
      fireEvent.change(inputDaEtiqueta('Adicionar a medalha'), { target: { files: [ficheiroImagem('medalha.jpg')] } });
    });

    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.kind).toBe('competicao');
    expect(body.official_time_seconds).toBe(6822);
    // A Edge Function não conhece provas — a ligação é um update a seguir,
    // com o id que ela devolveu.
    await waitFor(() => expect(mocks.updates.some(u => u.table === 'runs' && u.payload.race_id === 'race-1')).toBe(true));
    expect(mocks.updates.find(u => u.table === 'runs').id).toBe('run-race-1');

    // A medalha sobe para a pasta do utilizador dentro da prova...
    expect(mocks.uploads).toEqual([
      { bucket: 'race-memories', path: 'user-1/race-1/medal.jpg', contentType: 'image/jpeg' },
    ]);
    // ...e a prova fica concluída, com os caminhos guardados.
    const prova = mocks.updates.find(u => u.table === 'race_events');
    expect(prova.id).toBe('race-1');
    expect(prova.payload).toEqual({
      status: 'concluida',
      diploma_path: null,
      medal_path: 'user-1/race-1/medal.jpg',
      photo_paths: [],
    });

    // A confirmação é a da prova: âmbar e com o nome dela.
    const confirmacao = await screen.findByTestId('record-confirmation');
    expect(confirmacao).toHaveAttribute('data-tone', 'race');
    // ...e, agora que o tempo oficial fica mesmo na corrida, com o tempo.
    expect(screen.getByText('Meia de Lisboa concluída · 1:53:42')).toBeInTheDocument();
  });

  /* A análise ao guardar (regras 2 e 4): na prova, os parabéns primeiro, com «Continuar»; a seguir, a folha da
     análise abre no hub da prova (editingRaceId), com o título do registo. Sem análise, só os parabéns. */
  it('v2, com análise: os parabéns primeiro; «Continuar» leva ao hub com a folha da análise', async () => {
    act(() => setDesignV2(true));
    onTestFinished(() => { act(() => setDesignV2(false)); useAppStore.setState({ newlyCreatedRecord: null, editingRaceId: null }); });
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-race-1', coach_notes: 'Uma prova bem gerida.' } }, error: null });
    entrarPeloPrefill();
    useAppStore.setState({ newlyCreatedRecord: null, navGuard: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual')); // no v2, o manual abre por «Preencher à mão»
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '1:53:50' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    const confirmacao = await screen.findByTestId('record-confirmation', {}, { timeout: 4000 });
    expect(confirmacao).toHaveAttribute('data-tone', 'race');
    expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(useAppStore.getState().editingRaceId).toBe('race-1'));
    expect(useAppStore.getState().newlyCreatedRecord).toMatchObject({ type: 'run', analysis: true, label: 'Corrida registada', record: { coach_notes: 'Uma prova bem gerida.' } });
  });

  it('v2, sem análise: só os parabéns, e o hub sem folha', async () => {
    act(() => setDesignV2(true));
    onTestFinished(() => { act(() => setDesignV2(false)); useAppStore.setState({ newlyCreatedRecord: null, editingRaceId: null }); });
    entrarPeloPrefill();
    useAppStore.setState({ newlyCreatedRecord: null, navGuard: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual')); // no v2, o manual abre por «Preencher à mão»
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '1:53:50' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    fireEvent.click(within(await screen.findByTestId('record-confirmation', {}, { timeout: 4000 })).getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(useAppStore.getState().editingRaceId).toBe('race-1'));
    expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
  });

  /* specs/plano-de-prova.md, "O plano tem de saber da prova": o dia da prova
     é um item `corrida` com `training_type = 'prova'` no plano aceite, e é
     registar a prova que o conclui — no Início esse dia nem oferece
     "Registar sessão". */
  it('registar a prova conclui o item de prova do plano, na data da prova', async () => {
    entrarPeloPrefill();
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: hojeISO, period_end: hojeISO }],
      coachPlanItems: [
        { id: 'item-prova', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'prova', status: 'pendente' },
        // Um treino no mesmo dia não é o item da prova — fica como está.
        { id: 'item-treino', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente' },
      ],
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(true));
    const itens = mocks.updates.filter(u => u.table === 'coach_plan_items');
    expect(itens).toHaveLength(1);
    expect(itens[0].id).toBe('item-prova');
    expect(itens[0].payload).toEqual({
      status: 'concluido',
      actual_date: hojeISO,
      completed_run_id: 'run-race-1',
      completed_session_id: null,
    });
  });

  it('sem item de prova no plano, o registo da prova segue na mesma', async () => {
    entrarPeloPrefill();
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: hojeISO, period_end: hojeISO }],
      coachPlanItems: [{ id: 'item-longo', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'longo', status: 'pendente' }],
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'race_events')).toBe(true));
    expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(false);
  });

  /* specs/gamificacao-provas.md §1: com a prova concluída e a corrida
     ligada, o palmarés ganha "Prova concluída" — e a confirmação mostra-a
     300 ms depois do troféu, antes de levar o atleta ao hub. */
  it('a conquista que a prova acabou de dar entra na confirmação', async () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    const cartao = await screen.findByTestId('record-confirmation-achievement');
    expect(cartao).toHaveTextContent('Nova conquista');
    expect(cartao).toHaveTextContent('Prova concluída');
    expect(cartao).toHaveTextContent('A tua 1.ª prova');
  });

  /* Revisão da navegação, 4 (f71e54ba): aberta a partir d'O plano, a prova gravada deixava O plano por cima do hub. */
  it("prova aberta a partir d'O plano: guardar leva ao hub dela, e O plano não volta por cima", async () => {
    entrarPeloPrefill();
    useAppStore.setState({ openCreationMode: 'run', runRegistrationReturn: { openCreationMode: 'plano', editingRaceId: null } });
    try {
      render(<RunRegistration onClose={(o) => useAppStore.getState().closeCreationV2(o)} />);
      fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
      fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '1:53:50' } });
      fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
      const prosseguir = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }).catch(() => null);
      if (prosseguir) fireEvent.click(prosseguir);
      await dispensarConfirmacao();
      await waitFor(() => expect(useAppStore.getState().editingRaceId).toBe('race-1'));
      expect(useAppStore.getState().openCreationMode).not.toBe('plano');
    } finally { useAppStore.setState({ openCreationMode: null, runRegistrationReturn: null, editingRaceId: null }); }
  });

  it('se o upload falhar, a corrida fica gravada e a memória oferece "Tentar de novo"', async () => {
    entrarPeloPrefill();
    mocks.uploadError = { message: 'rede' };
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
    await act(async () => {
      fireEvent.change(inputDaEtiqueta('Adicionar a medalha'), { target: { files: [ficheiroImagem('medalha.jpg')] } });
    });

    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    expect(await screen.findByText(/A corrida ficou guardada/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    // O ecrã não fecha nem leva ninguém a lado nenhum enquanto isto não resolver.
    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().runs).toHaveLength(1);

    // Com a rede de volta, a segunda tentativa não regrava a corrida.
    mocks.uploadError = null;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(screen.getByTestId('record-confirmation')).toBeInTheDocument());
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    // E com a confirmação à vista o rascunho não volta a guardar-se: se o
    // Android matasse a app agora, o próximo registo abria cheio e gravar
    // outra vez duplicava a corrida (revisão pré-deploy de 6e92d67).
    await act(async () => { await new Promise((r) => setTimeout(r, 900)); });
    expect(localStorage.getItem('ironcoach:corrida-rascunho:nova')).toBeNull();
  });

  /* Acertos do «Guardar e sair», 2: com as memórias a subir pelo «Tentar de novo», «Guardar resultado» ao mesmo
     tempo subia o diploma, a medalha e as fotos outra vez. */
  it('com as memórias a subir pelo «Tentar de novo», «Guardar resultado» não as sobe outra vez', async () => {
    entrarPeloPrefill();
    mocks.uploadError = { message: 'rede' };
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
    await act(async () => {
      fireEvent.change(inputDaEtiqueta('Adicionar a medalha'), { target: { files: [ficheiroImagem('medalha.jpg')] } });
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));
    await screen.findByRole('button', { name: 'Tentar de novo' });
    mocks.uploadError = null;
    let solta;
    mocks.uploadGate = new Promise((r) => { solta = r; });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    const subidas = mocks.uploads.length;
    fireEvent.click(screen.getAllByRole('button', { name: /Guardar resultado/ }).at(-1));
    const prosseguir = screen.queryByRole('button', { name: /Prosseguir sem estas métricas/i });
    if (prosseguir) fireEvent.click(prosseguir);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(mocks.uploads.length).toBe(subidas);
    await act(async () => { solta(); await new Promise((r) => setTimeout(r, 10)); });
    await screen.findByTestId('record-confirmation');
    expect(mocks.uploads.length).toBe(subidas);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  /* Acertos do «Guardar e sair», 3: por «Guardar e sair», com as memórias a falhar, o aviso de saída ficava por
     cima de «Memórias por guardar». */
  it('por «Guardar e sair» para outro separador, com as memórias a falhar: vê-se «Memórias por guardar», e o «Tentar de novo» leva ao destino', async () => {
    entrarPeloPrefill();
    useAppStore.setState({ activeTab: 'corrida', navGuard: null });
    mocks.uploadError = { message: 'rede' };
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
    await act(async () => {
      fireEvent.change(inputDaEtiqueta('Adicionar a medalha'), { target: { files: [ficheiroImagem('medalha.jpg')] } });
    });
    act(() => { useAppStore.getState().setActiveTab('perfil'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    const prosseguir = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }).catch(() => null);
    if (prosseguir) fireEvent.click(prosseguir);
    await screen.findByText(/A corrida ficou guardada/);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull());
    expect(screen.getByText('Memórias por guardar')).toBeInTheDocument();
    mocks.uploadError = null;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await dispensarConfirmacao();
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('perfil'));
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it('o bucket a recusar a imagem (tamanho/tipo): a frase, sem "Tentar de novo"', async () => {
    entrarPeloPrefill();
    mocks.uploadError = { statusCode: '413', message: 'The object exceeded the maximum allowed size' };
    try {
      render(<RunRegistration onClose={onClose} />);
      fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
      await act(async () => {
        fireEvent.change(inputDaEtiqueta('Adicionar a medalha'), { target: { files: [ficheiroImagem('medalha.jpg')] } });
      });
      fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
      fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));
      expect(await screen.findByText(/A corrida ficou guardada\. A imagem é demasiado grande para guardar\. Troca a imagem/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      mocks.uploadError = null;
    }
  });

  /* Revisão pré-deploy 2026-09-13: o rascunho guardava as memórias já no
     bucket, com uma chave sem a prova — iam parar ao registo de outra. */
  it('as memórias que já estão no bucket não se guardam no rascunho; as novas guardam-se com o id da prova', async () => {
    const original = { ...draftMediaStore };
    draftMediaStore.load = vi.fn(async () => undefined);
    draftMediaStore.save = vi.fn(async () => {});
    draftMediaStore.remove = vi.fn(async () => {});
    try {
      useAppStore.setState({
        profile: PROFILE, runs: [], shoes: [], coachPlans: [], coachPlanItems: [],
        raceEvents: [{ ...PROVA, diploma_path: 'user-1/race-1/diploma.jpg' }],
        runRacePrefill: { raceId: 'race-1' },
      });
      render(<RunRegistration onClose={onClose} />);
      await screen.findByAltText('Diploma da prova');
      await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
      expect(draftMediaStore.save).not.toHaveBeenCalled();

      await act(async () => {
        fireEvent.change(inputDaEtiqueta('Adicionar a medalha'), { target: { files: [ficheiroImagem('medalha.jpg')] } });
      });
      await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
      expect(draftMediaStore.save).toHaveBeenCalledWith(
        'ironcoach:corrida-rascunho:nova:prova-race-1::medal:race-1',
        expect.objectContaining({ mime: 'image/jpeg' }),
      );
      expect(draftMediaStore.save.mock.calls.every(([, value]) => !JSON.stringify(value ?? null).includes('diploma.jpg'))).toBe(true);
    } finally {
      Object.assign(draftMediaStore, original);
    }
  });

  it('as fotos restauradas do rascunho juntam-se às que já estão na prova, sem as descartar', async () => {
    const original = { ...draftMediaStore };
    const nova = { dataUrl: 'data:image/jpeg;base64,AAA', blob: new Blob(['x'], { type: 'image/jpeg' }), mime: 'image/jpeg' };
    draftMediaStore.load = vi.fn(async (key) => (key.endsWith('::racePhotos:race-1') ? [nova] : undefined));
    draftMediaStore.save = vi.fn(async () => {});
    draftMediaStore.remove = vi.fn(async () => {});
    try {
      useAppStore.setState({
        profile: PROFILE, runs: [], shoes: [], coachPlans: [], coachPlanItems: [],
        raceEvents: [{ ...PROVA, photo_paths: ['user-1/race-1/photo-1.jpg', 'user-1/race-1/photo-2.jpg'] }],
        runRacePrefill: { raceId: 'race-1' },
      });
      render(<RunRegistration onClose={onClose} />);
      // Duas do servidor e a nova do rascunho, venha primeiro quem vier.
      await waitFor(() => expect(screen.getByTestId('race-photos-counter')).toHaveTextContent('3 de 6'));
    } finally {
      Object.assign(draftMediaStore, original);
    }
  });

  it('editar uma corrida já ligada a uma prova reabre em modo prova', () => {
    useAppStore.setState({
      profile: PROFILE, shoes: [], runRacePrefill: null,
      raceEvents: [{ ...PROVA, status: 'concluida' }],
      runs: [{
        id: 'run-race-1', kind: 'competicao', race_id: 'race-1', date: hojeISO,
        name: 'Meia de Lisboa', distance_km: 21.0975, duration_seconds: 6830,
        details: { official_time_seconds: 6822, race_type: '21k' },
      }],
    });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-race-1" />);

    expect(screen.getByTestId('race-mode-header')).toHaveTextContent('Meia de Lisboa');
    expect(screen.getByLabelText(/Tempo oficial/).value).toBe('1:53:42');
    expect(screen.getByTestId('race-memories')).toBeInTheDocument();
  });

  /* A hora do modo prova não se escreve aqui (o bloco "A prova" é só de
     leitura): herda-se da partida marcada na agenda — specs/plano-de-prova.md,
     "A véspera e a hora". */
  /* "Editar o registo" do hub numa corrida ligada só pela data (sem race_id):
     tem de abrir em modo prova na mesma (revisão pré-deploy 2026-09-13). */
  it('a editar pelo hub, uma corrida ligada só pela data abre em modo prova', () => {
    useAppStore.setState({
      profile: PROFILE, shoes: [], raceEvents: [{ ...PROVA, status: 'concluida' }],
      runs: [{ id: 'run-d', kind: 'competicao', date: PROVA.date, name: 'Meia de Lisboa', distance_km: 21.1, duration_seconds: 6822, details: { official_time_seconds: 6800 } }],
      runRacePrefill: { raceId: 'race-1' },
    });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-d" />);
    expect(screen.getByText('Editar o registo da prova')).toBeInTheDocument();
    expect(screen.getByLabelText(/Tempo oficial/)).toHaveValue('1:53:20');
    // O prefill foi consumido: o "Nova corrida" seguinte não herda a prova.
    expect(useAppStore.getState().runRacePrefill).toBeNull();
  });

  it('a corrida herda a hora de partida da prova, num campo à vista que se pode corrigir', async () => {
    useAppStore.setState({
      profile: PROFILE, runs: [], shoes: [],
      raceEvents: [{ ...PROVA, start_time: '09:00:00' }],
      runRacePrefill: { raceId: 'race-1' },
    });
    render(<RunRegistration onClose={onClose} />);
    // O campo existe em modo prova (relatado 2026-09-13: a herança era invisível).
    expect(screen.getByLabelText('Hora de partida')).toHaveValue('09:00');
    fireEvent.change(screen.getByLabelText('Hora de partida'), { target: { value: '09:12' } });
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '1:53:50' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));

    await waitFor(() => expect(
      mocks.updates.some(u => u.table === 'runs' && u.payload.start_time === '09:12'),
    ).toBe(true));
  });
});

/* "Todas as competições passam a ser provas" (pedido 2026-09-21): "Prova
   fora da agenda" deixa de deixar a competição por ligar — a prova
   cria-se sozinha, com o que o próprio registo já sabe. */
describe('RunRegistration — a prova cria-se sozinha quando é "fora da agenda"', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.updateRun.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    mocks.inserts.length = 0;
    mocks.insertResult = null;
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], runRacePrefill: null, shoes: [], coachPlans: [], coachPlanItems: [] });
  });

  it('grava a prova em race_events e liga a corrida a ela', async () => {
    const novaProva = { id: 'race-auto-1', name: 'Corrida da Ponte', date: '2026-09-20', race_type: 'estrada', distance_km: 10, status: 'concluida' };
    mocks.insertResult = { data: novaProva, error: null };
    mocks.invoke.mockResolvedValue({
      data: { run: { id: 'run-auto-1', kind: 'competicao', name: 'Corrida da Ponte', date: '2026-09-20', distance_km: 10, duration_seconds: 3000 } },
      error: null,
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    await prosseguirSemMetricas();
    await dispensarConfirmacao(ESPERA);

    // A prova gravou-se com o que a corrida já sabia — objetivo é o próprio
    // resultado, porque a coluna não admite "sem meta" (NOT NULL, > 0).
    await waitFor(() => expect(mocks.inserts.some(i => i.table === 'race_events')).toBe(true));
    const provaGravada = mocks.inserts.find(i => i.table === 'race_events').payload;
    expect(provaGravada).toMatchObject({
      name: 'Corrida da Ponte', date: '2026-09-20', distance_km: 10, status: 'concluida', race_type: 'estrada',
      target_time_seconds: 3000, target_pace_seconds_per_km: 300,
      // 2026-09-26 (Fase 0 do Troféu): explícito 'b' (secundária) — sem
      // isto ficava 'a' (principal) por omissão do schema, "roubando" o
      // taper e a Reta Final a uma prova principal de verdade.
      race_priority: 'b',
    });

    // E a corrida ficou ligada à prova que acabou de nascer.
    await waitFor(() => expect(
      mocks.updates.some(u => u.table === 'runs' && u.payload.race_id === 'race-auto-1'),
    ).toBe(true));
  });

  /* O race_id que ficou no servidor passa à corrida do ecrã: sem ele, editar a corrida pelo Calendário criava outra
     prova concluída no mesmo dia e passava a corrida para ela (a original ficava «sem registo», com as memórias). */
  const provasCriadas = () => mocks.inserts.filter((i) => i.table === 'race_events').length;
  // A análise devolve a linha como o servidor a tem: com o race_id da última ligação gravada.
  const servidorDevolve = (base) => mocks.invoke.mockImplementation(() => {
    const ligacao = [...mocks.updates].reverse().find((u) => u.table === 'runs' && u.id === base.id && 'race_id' in u.payload);
    return Promise.resolve({ data: { run: { ...base, avg_heart_rate_bpm: 158, race_id: ligacao ? ligacao.payload.race_id : (base.race_id ?? null) } }, error: null });
  });
  const editarFc = async (id, fc) => {
    onClose.mockClear();
    const r = render(<RunRegistration onClose={onClose} runIdToEdit={id} />);
    await waitFor(() => expect(document.getElementById('rr-fc-media-bpm')).not.toBeNull());
    fireEvent.change(document.getElementById('rr-fc-media-bpm'), { target: { value: String(fc) } });
    const oficial = document.getElementById('rr-tempo-oficial');
    if (oficial && !oficial.value) fireEvent.change(oficial, { target: { value: '50:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));
    const continuar = await screen.findByRole('button', { name: /^Continuar$/ }, { timeout: 2500 }).catch(() => null);
    if (continuar) fireEvent.click(continuar);
    await dispensarConfirmacao(ESPERA);
    await waitFor(() => expect(onClose).toHaveBeenCalled(), ESPERA);
    r.unmount();
  };

  it('registo novo por foto: a corrida do ecrã fica com o race_id, e mudar a FC pelo Calendário não cria outra prova', async () => {
    mocks.insertResult = { data: { id: 'race-auto-1', name: 'Corrida da Ponte', date: '2026-09-20', race_type: 'estrada', distance_km: 10, status: 'concluida' }, error: null };
    const base = { id: 'run-auto-1', kind: 'competicao', name: 'Corrida da Ponte', date: '2026-09-20', distance_km: 10, duration_seconds: 3000 };
    servidorDevolve(base);
    const { unmount } = render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    await prosseguirSemMetricas();
    await dispensarConfirmacao(ESPERA);
    await waitFor(() => expect(useAppStore.getState().runs.find((r) => r.id === 'run-auto-1')?.race_id).toBe('race-auto-1'));
    unmount();
    await editarFc('run-auto-1', 158);
    expect(provasCriadas()).toBe(1);
    // A corrida continua na prova de sempre: nenhuma ligação a outra.
    expect(new Set(mocks.updates.filter((u) => u.table === 'runs' && u.payload.race_id).map((u) => u.payload.race_id))).toEqual(new Set(['race-auto-1']));
  });

  /* Decisão de 2026-12-26: uma edição não liga nem cria provas sozinha. Uma competição que já o era ao abrir fica como
     está (liga-se pelas Provas, em registar o resultado); só a edição que a passa de treino a competição liga ou cria. */
  it('uma competição por ligar, editada duas vezes: nenhuma prova', async () => {
    mocks.insertResult = { data: { id: 'race-auto-e', name: 'Corrida', date: '2026-09-20', race_type: 'estrada', distance_km: 10, status: 'concluida' }, error: null };
    const base = { id: 'run-e', user_id: 'user-1', kind: 'competicao', name: 'Corrida', date: '2026-09-20', distance_km: 10, duration_seconds: 3000, race_id: null };
    useAppStore.setState({ runs: [base] });
    servidorDevolve(base);
    await editarFc('run-e', 158);
    await editarFc('run-e', 159);
    expect(provasCriadas()).toBe(0);
    expect(mocks.updates.some((u) => u.table === 'runs' && u.payload.race_id)).toBe(false);
  });

  it('uma edição que passa o treino a competição cria a prova; e duas provas a sério no mesmo dia continuam duas', async () => {
    const a = { id: 'race-a', name: 'Corrida A', date: '2026-09-20', race_type: 'estrada', distance_km: 10, status: 'concluida' };
    mocks.insertResult = { data: { id: 'race-b', name: 'Corrida B', date: '2026-09-20', race_type: 'estrada', distance_km: 5, status: 'concluida' }, error: null };
    const outra = { id: 'run-b', user_id: 'user-1', kind: 'treino', training_type: 'continuo', name: 'Corrida B', date: '2026-09-20', distance_km: 5, duration_seconds: 1500, race_id: null };
    useAppStore.setState({ raceEvents: [a], runs: [{ id: 'run-a', kind: 'competicao', date: '2026-09-20', distance_km: 10, duration_seconds: 3000, race_id: 'race-a' }, outra] });
    servidorDevolve({ ...outra, kind: 'competicao', training_type: null });
    onClose.mockClear();
    const r = render(<RunRegistration onClose={onClose} runIdToEdit="run-b" />);
    fireEvent.click(await screen.findByRole('button', { name: /^Prova$/i }));
    const oficial = await waitFor(() => { const el = document.getElementById('rr-tempo-oficial'); expect(el).not.toBeNull(); return el; });
    fireEvent.change(oficial, { target: { value: '25:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));
    const continuar = await screen.findByRole('button', { name: /^Continuar$/ }, { timeout: 2500 }).catch(() => null);
    if (continuar) fireEvent.click(continuar);
    await dispensarConfirmacao(ESPERA);
    await waitFor(() => expect(onClose).toHaveBeenCalled(), ESPERA);
    r.unmount();
    expect(provasCriadas()).toBe(1);
    expect(useAppStore.getState().runs.find((r2) => r2.id === 'run-b').race_id).toBe('race-b');
  });

  it('sem distância ou duração, não tenta criar prova nenhuma', async () => {
    mocks.invoke.mockResolvedValue({
      data: { run: { id: 'run-auto-2', kind: 'competicao', name: 'Corrida sem dados', date: '2026-09-20', distance_km: null, duration_seconds: null } },
      error: null,
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    await prosseguirSemMetricas();
    await dispensarConfirmacao(ESPERA);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.inserts.some(i => i.table === 'race_events')).toBe(false);
  });

  it('se a criação da prova falhar, a corrida grava-se na mesma — só fica por ligar', async () => {
    mocks.insertResult = { data: null, error: { message: 'falha de rede' } };
    mocks.invoke.mockResolvedValue({
      data: { run: { id: 'run-auto-3', kind: 'competicao', name: 'Corrida qualquer', date: '2026-09-20', distance_km: 10, duration_seconds: 3000 } },
      error: null,
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    await prosseguirSemMetricas();
    await dispensarConfirmacao(ESPERA);

    // Tentou — e a corrida fechou-se na mesma, sem ficar presa no ecrã.
    await waitFor(() => expect(mocks.inserts.some(i => i.table === 'race_events')).toBe(true));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.updates.some(u => u.table === 'runs' && u.payload.race_id)).toBe(false);
  });

  // Fase 0 do Troféu (2026-09-26): sem escolher nada em "Qual prova?", mas
  // já havendo a prova AGENDADA desse dia, com a mesma distância — ligar em
  // vez de duplicar. Revisão da Fase 0: só com correspondência forte
  // (agendada, distância a bater, uma só candidata), e primeiro a ligação,
  // depois o status.
  async function registarCompeticao(run) {
    mocks.invoke.mockResolvedValue({ data: { run }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    await prosseguirSemMetricas();
    await dispensarConfirmacao(ESPERA);
  }

  it('a prova agendada do mesmo dia e da mesma distância (GPS a 10,3 km num 10 km): liga-se a ela e conclui-a, em vez de duplicar', async () => {
    const jaAgendada = { id: 'race-mesmo-dia', name: 'Corrida da Ponte', date: '2026-09-20', race_type: 'estrada', distance_km: 10, status: 'agendada' };
    const planItem = { id: 'item-prova', plan_id: 'plano-1', status: 'pendente', planned_date: '2026-09-20', kind: 'corrida', training_type: 'prova' };
    const completePlanItem = vi.fn().mockResolvedValue(undefined);
    const originalComplete = useAppStore.getState().completePlanItem;
    onTestFinished(() => useAppStore.setState({ completePlanItem: originalComplete }));
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [jaAgendada], runRacePrefill: null, shoes: [], coachPlans: [{ id: 'plano-1', status: 'aceite' }], coachPlanItems: [planItem], completePlanItem });
    await registarCompeticao({ id: 'run-auto-5', kind: 'competicao', name: 'Corrida da Ponte', date: '2026-09-20', distance_km: 10.3, duration_seconds: 3000 });

    await waitFor(() => expect(
      mocks.updates.some(u => u.table === 'race_events' && u.id === 'race-mesmo-dia' && u.payload.status === 'concluida'),
    ).toBe(true));
    // Nenhuma prova nova — ligou-se à que já existia no mesmo dia.
    expect(mocks.inserts.some(i => i.table === 'race_events')).toBe(false);
    // Primeiro a ligação da corrida, depois o status da prova.
    const linkAt = mocks.updates.findIndex(u => u.table === 'runs' && u.payload.race_id === 'race-mesmo-dia');
    const statusAt = mocks.updates.findIndex(u => u.table === 'race_events' && u.payload.status === 'concluida');
    expect(linkAt).toBeGreaterThanOrEqual(0);
    expect(linkAt).toBeLessThan(statusAt);
    expect(useAppStore.getState().raceEvents.find(e => e.id === 'race-mesmo-dia').status).toBe('concluida');
    // O item de prova do plano nesse dia conclui-se, como no modo prova.
    await waitFor(() => expect(completePlanItem).toHaveBeenCalledWith('item-prova', expect.objectContaining({ runId: 'run-auto-5' })));
  });

  /* Achado pela prova ao acaso (semente 5197): uma prova fora da agenda não risca o treino do dia; um treino, sim
     ('auto', decisão 3). */
  it.each([['competicao', false], ['treino', true]])('uma corrida %s sem plano escolhido, no dia de um treino do plano: risca-o? %s', async (kind, risca) => {
    const dia = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    const treinoDia = { id: 'item-longo-dia', plan_id: 'plano-1', status: 'pendente', planned_date: dia, kind: 'corrida', training_type: 'longo' };
    const completePlanItem = vi.fn().mockResolvedValue(undefined);
    const originalComplete = useAppStore.getState().completePlanItem;
    onTestFinished(() => useAppStore.setState({ completePlanItem: originalComplete }));
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], runRacePrefill: null, shoes: [], coachPlans: [{ id: 'plano-1', status: 'aceite' }], coachPlanItems: [treinoDia], completePlanItem });
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-dia', kind, training_type: kind === 'treino' ? 'longo' : null, name: 'Corrida', date: dia, distance_km: 12, duration_seconds: 4000 } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    if (kind === 'competicao') fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    await prosseguirSemMetricas();
    await dispensarConfirmacao(ESPERA);
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    if (risca) expect(completePlanItem).toHaveBeenCalledWith('item-longo-dia', expect.objectContaining({ source: 'auto' }));
    else expect(completePlanItem).not.toHaveBeenCalledWith('item-longo-dia', expect.anything());
  });

  /* Revisão do print trocado, 3.ª ronda, 5: um treino do plano escolhido e depois uma prova. Os alvos da prova
     substituem todos os do treino (a duração fica vazia), e o treino só se conclui com a prova se for o item dela
     (specs/plano-de-treino.md §5.4: um treino nunca passa para a corrida de uma prova). */
  async function treinoDepoisProva(planItems, run, { usarPlano = true } = {}) {
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    const prova = { id: 'race-hoje', name: 'Dez de Belém', date: hoje, race_type: 'estrada', distance_km: 10, status: 'agendada' };
    const completePlanItem = vi.fn().mockResolvedValue(undefined);
    const originalComplete = useAppStore.getState().completePlanItem;
    onTestFinished(() => useAppStore.setState({ completePlanItem: originalComplete }));
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [prova], runRacePrefill: null, shoes: [], coachPlans: [{ id: 'plano-1', status: 'aceite' }], coachPlanItems: planItems(hoje), completePlanItem });
    mocks.invoke.mockResolvedValue({ data: { run: { ...run, date: hoje } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    if (usarPlano) {
      fireEvent.click(within(screen.getByRole('region', { name: 'Treino do plano' })).getByRole('button', { name: /^Usar o plano/ }));
      expect(document.getElementById('rr-duracao').value).not.toBe('');
    }
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-hoje' } });
    const duracao = document.getElementById('rr-duracao').value;
    fireEvent.change(document.getElementById('rr-tempo-oficial'), { target: { value: '45:00' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    fireEvent.click(screen.getByRole('button', { name: /^Guardar (resultado|corrida)$/i }));
    const prosseguir = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }, { timeout: 1500 }).catch(() => null);
    if (prosseguir) fireEvent.click(prosseguir);
    await waitFor(() => expect(completePlanItem).toHaveBeenCalled(), ESPERA);
    return { completePlanItem, duracao };
  }
  const treino = (d) => ({ id: 'item-longo', plan_id: 'plano-1', status: 'pendente', planned_date: d, kind: 'corrida', training_type: 'longo', title: 'Longo', target_distance_km: 15, target_duration: 5400 });

  it('treino do plano e depois uma prova: a duração do treino sai, e o treino não se conclui com a prova', async () => {
    const { completePlanItem, duracao } = await treinoDepoisProva((d) => [treino(d), { id: 'item-prova', plan_id: 'plano-1', status: 'pendente', planned_date: d, kind: 'corrida', training_type: 'prova' }], { id: 'run-p5', kind: 'competicao', name: 'Dez de Belém', distance_km: 10, duration_seconds: 2700 });
    expect(duracao).toBe('');
    await waitFor(() => expect(completePlanItem).toHaveBeenCalledWith('item-prova', expect.anything()));
    expect(completePlanItem).not.toHaveBeenCalledWith('item-longo', expect.anything());
  });

  it('o caminho contrário: a prova sem treino escolhido antes conclui o item da prova, e só esse', async () => {
    const { completePlanItem } = await treinoDepoisProva((d) => [treino(d), { id: 'item-prova', plan_id: 'plano-1', status: 'pendente', planned_date: d, kind: 'corrida', training_type: 'prova' }], { id: 'run-p5b', kind: 'competicao', name: 'Dez de Belém', distance_km: 10, duration_seconds: 2700 }, { usarPlano: false });
    await waitFor(() => expect(completePlanItem).toHaveBeenCalledTimes(1));
    expect(completePlanItem.mock.calls[0][0]).toBe('item-prova');
  });

  /* Revisão do print trocado, bloqueia: «Registar» num treino do plano, «Prova», escolher a prova e recarregar.
     A ligação nascia outra vez do planItemPrefill e o treino ficava concluído com a corrida da prova. A ligação
     vai no rascunho como ficou, e a reposição respeita-a. */
  async function treinoProvaRecarregar({ escolherProva = true } = {}) {
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    const prova = { id: 'race-hoje', name: 'Dez de Belém', date: hoje, race_type: 'estrada', distance_km: 10, status: 'agendada' };
    const items = [treino(hoje), { id: 'item-prova', plan_id: 'plano-1', status: 'pendente', planned_date: hoje, kind: 'corrida', training_type: 'prova' }];
    const completePlanItem = vi.fn().mockResolvedValue(undefined);
    const originalComplete = useAppStore.getState().completePlanItem;
    onTestFinished(() => useAppStore.setState({ completePlanItem: originalComplete, planItemPrefill: null }));
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [prova], runRacePrefill: null, shoes: [], coachPlans: [{ id: 'plano-1', status: 'aceite' }], coachPlanItems: items, completePlanItem, planItemPrefill: items[0] });
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-lig', kind: escolherProva ? 'competicao' : 'treino', name: 'Dez de Belém', distance_km: 10, duration_seconds: 2700, date: hoje } }, error: null });
    const primeiro = render(<RunRegistration onClose={onClose} />);
    if (escolherProva) {
      fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
      fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-hoje' } });
    }
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    primeiro.unmount();
    // Recarregar: o pedido do Início continua no store.
    useAppStore.setState({ planItemPrefill: items[0] });
    render(<RunRegistration onClose={onClose} />);
    if (escolherProva) {
      const oficial = document.getElementById('rr-tempo-oficial');
      if (oficial && !oficial.value) fireEvent.change(oficial, { target: { value: '45:00' } });
    }
    fireEvent.click(screen.getByRole('button', { name: /^Guardar (resultado|corrida|treino)$/i }));
    const prosseguir = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }, { timeout: 1500 }).catch(() => null);
    if (prosseguir) fireEvent.click(prosseguir);
    await waitFor(() => expect(completePlanItem).toHaveBeenCalled(), ESPERA);
    return completePlanItem;
  }

  it('treino do plano, «Prova», escolher a prova e recarregar: conclui-se o item da prova, nunca o treino', async () => {
    const completePlanItem = await treinoProvaRecarregar();
    await waitFor(() => expect(completePlanItem).toHaveBeenCalledWith('item-prova', expect.anything()));
    expect(completePlanItem).not.toHaveBeenCalledWith('item-longo', expect.anything());
  });

  it('o caminho contrário: o treino do plano sem prova, recarregado, continua ligado ao treino', async () => {
    const completePlanItem = await treinoProvaRecarregar({ escolherProva: false });
    expect(completePlanItem).toHaveBeenCalledWith('item-longo', expect.anything());
  });

  /* Revisão da ligação ao plano (coordenador): 1) reaberto antes de o plano carregar, a ligação perdia-se; 2) um rascunho
     antigo sem o campo, já com prova, voltava a ligar o treino; a) treino ligado e depois «Prova» sem a escolher concluía
     o treino. Regra fechada: uma corrida registada como prova só conclui um dia de prova, nunca um treino. */
  describe('a ligação ao plano', () => {
    const hojeL = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    const itens = (d) => [treino(d), { id: 'item-prova', plan_id: 'plano-1', status: 'pendente', planned_date: d, kind: 'corrida', training_type: 'prova' }];
    const preparar = (items, extra = {}) => {
      const completePlanItem = vi.fn().mockResolvedValue(undefined);
      const originalComplete = useAppStore.getState().completePlanItem;
      onTestFinished(() => useAppStore.setState({ completePlanItem: originalComplete, planItemPrefill: null }));
      useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], runRacePrefill: null, shoes: [], coachPlans: [{ id: 'plano-1', status: 'aceite' }], coachPlanItems: items, completePlanItem, ...extra });
      return completePlanItem;
    };
    const guardar = async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Guardar (resultado|corrida|treino)$/i }));
      const prosseguir = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }, { timeout: 1500 }).catch(() => null);
      if (prosseguir) fireEvent.click(prosseguir);
      await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    };
    const rascunhoDoTreino = async (items, { usarPlano = false } = {}) => {
      const primeiro = render(<RunRegistration onClose={onClose} />);
      if (usarPlano) fireEvent.click(within(screen.getByRole('region', { name: 'Treino do plano' })).getByRole('button', { name: /^Usar o plano/ }));
      // Uma duração diferente da do plano: o formulário fica com alterações e o rascunho guarda-se.
      fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '1:31:00' } });
      await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
      primeiro.unmount();
      return items;
    };

    /* Revisão de 8fd41e9c, 1: tocar em «Prova» por engano e voltar a «Treino» concluía o treino errado; o botão apagava a
       ligação. Só se desfaz ao gravar como prova. */
    const recuperacao = (d) => ({ id: 'item-rec', plan_id: 'plano-1', status: 'pendente', planned_date: d, kind: 'corrida', training_type: 'recuperacao', title: 'Recuperação', target_distance_km: 8 });
    const provaETreino = () => {
      fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
      fireEvent.click(screen.getByRole('button', { name: /^Treino$/i }));
    };
    it('«Prova» por engano e de volta a «Treino», com dois treinos hoje e «Usar o plano» no segundo: conclui o segundo', async () => {
      const d = hojeL(); const items = [treino(d), recuperacao(d)];
      const completePlanItem = preparar(items);
      mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-pt', kind: 'treino', training_type: 'recuperacao', name: 'Recuperação', distance_km: 8, duration_seconds: 2880, date: d } }, error: null });
      render(<RunRegistration onClose={onClose} />);
      fireEvent.click(screen.getAllByRole('button', { name: /^Usar o plano/ })[1]);
      provaETreino();
      expect(screen.getByText(/A usar o plano/)).toHaveTextContent('Recuperação');
      fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '48:00' } });
      await guardar();
      await waitFor(() => expect(completePlanItem).toHaveBeenCalledWith('item-rec', expect.objectContaining({ source: 'plano' })), ESPERA);
      expect(completePlanItem).not.toHaveBeenCalledWith('item-longo', expect.anything());
    });
    it('«Prova» por engano e de volta a «Treino», vindo do Início com o treino de ontem: conclui o de ontem', async () => {
      const d = hojeL();
      const ontem = new Date(Date.parse(`${d}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
      const deOntem = { ...recuperacao(ontem), id: 'item-ontem' };
      const items = [deOntem, treino(d)];
      const completePlanItem = preparar(items, { planItemPrefill: deOntem });
      mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-po', kind: 'treino', training_type: 'recuperacao', name: 'Recuperação', distance_km: 8, duration_seconds: 2880, date: ontem } }, error: null });
      render(<RunRegistration onClose={onClose} />);
      provaETreino();
      fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '48:00' } });
      await guardar();
      await waitFor(() => expect(completePlanItem).toHaveBeenCalledWith('item-ontem', expect.objectContaining({ source: 'plano' })), ESPERA);
      expect(completePlanItem).not.toHaveBeenCalledWith('item-longo', expect.anything());
    });

    it('1: reaberto antes de o plano carregar, a ligação espera por ele e o treino conclui-se ao gravar', async () => {
      const d = hojeL(); const items = itens(d);
      const completePlanItem = preparar(items);
      mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-l1', kind: 'treino', training_type: 'longo', name: 'Longo', distance_km: 15, duration_seconds: 5400, date: d } }, error: null });
      // Ligado por «Usar o plano»; recarregar com o plano ainda por carregar.
      await rascunhoDoTreino(items, { usarPlano: true });
      useAppStore.setState({ coachPlanItems: [] });
      render(<RunRegistration onClose={onClose} />);
      await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
      useAppStore.setState({ coachPlanItems: items });
      await guardar();
      await waitFor(() => expect(completePlanItem).toHaveBeenCalledWith('item-longo', expect.objectContaining({ source: 'plano' })), ESPERA);
    });

    it('1, o contrário: sem ligação no rascunho, o treino do dia risca-se como treino livre (auto), não como do plano', async () => {
      const d = hojeL(); const items = itens(d);
      const completePlanItem = preparar(items);
      mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-l1b', kind: 'treino', training_type: 'longo', name: 'Longo', distance_km: 15, duration_seconds: 5400, date: d } }, error: null });
      await rascunhoDoTreino(items);
      useAppStore.setState({ coachPlanItems: [] });
      render(<RunRegistration onClose={onClose} />);
      await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
      useAppStore.setState({ coachPlanItems: items });
      await guardar();
      expect(completePlanItem).not.toHaveBeenCalledWith('item-longo', expect.objectContaining({ source: 'plano' }));
    });

    it('2: um rascunho antigo sem o campo, já com prova escolhida: o pedido do Início não volta a ligar o treino', async () => {
      const d = hojeL(); const items = itens(d);
      const prova = { id: 'race-hoje', name: 'Dez de Belém', date: d, race_type: 'estrada', distance_km: 10, status: 'agendada' };
      const completePlanItem = preparar(items, { raceEvents: [prova], planItemPrefill: items[0] });
      mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-l2', kind: 'competicao', name: 'Dez de Belém', distance_km: 10, duration_seconds: 2700, date: d } }, error: null });
      const primeiro = render(<RunRegistration onClose={onClose} />);
      fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
      fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-hoje' } });
      fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
      await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
      primeiro.unmount();
      // O rascunho antigo não tinha o campo planLinkId.
      const chave = Object.keys(localStorage).find((k) => /corrida/.test(k) && /rascunho/.test(k) && !/:(scroll|pedido)$/.test(k));
      const r = JSON.parse(localStorage.getItem(chave)); delete r.planLinkId; localStorage.setItem(chave, JSON.stringify(r));
      useAppStore.setState({ planItemPrefill: items[0] });
      render(<RunRegistration onClose={onClose} />);
      const oficial = document.getElementById('rr-tempo-oficial');
      if (oficial && !oficial.value) fireEvent.change(oficial, { target: { value: '45:00' } });
      await guardar();
      expect(completePlanItem).not.toHaveBeenCalledWith('item-longo', expect.anything());
    });

    it.each([['do Início', true], ['com «Usar o plano»', false]])('a: treino ligado %s e depois «Prova» sem a escolher: o treino não se conclui', async (_n, doInicio) => {
      const d = hojeL(); const items = itens(d);
      const completePlanItem = preparar(items, { planItemPrefill: doInicio ? items[0] : null });
      mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-la', kind: 'competicao', name: 'Corrida', distance_km: 10, duration_seconds: 2700, date: d } }, error: null });
      render(<RunRegistration onClose={onClose} />);
      if (!doInicio) fireEvent.click(within(screen.getByRole('region', { name: 'Treino do plano' })).getByRole('button', { name: /^Usar o plano/ }));
      fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
      fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
      const oficial = document.getElementById('rr-tempo-oficial');
      if (oficial) fireEvent.change(oficial, { target: { value: '45:00' } });
      const dist = document.getElementById('rr-distancia'); if (dist && !dist.value) fireEvent.change(dist, { target: { value: '10' } });
      await guardar();
      expect(completePlanItem).not.toHaveBeenCalledWith('item-longo', expect.anything());
    });

    /* b: a corrida já gravada (o treino do dia riscado com ela), o aviso das métricas em falta, «Preencher à mão»,
       «Prova» sem a escolher e «Prosseguir»: o treino ficava concluído (completeMatchingPlanItem saía antes da regra). */
    it('b: gravada como treino, depois «Prova» sem a escolher e «Prosseguir»: o treino do dia volta a pendente', async () => {
      const d = hojeL();
      const treinoDia = { id: 'item-longo-dia', plan_id: 'plano-1', status: 'pendente', planned_date: d, kind: 'corrida', training_type: 'longo' };
      const completePlanItem = vi.fn(async (id, { runId, actualDate }) => {
        useAppStore.setState((st) => ({ coachPlanItems: st.coachPlanItems.map((i) => (i.id === id ? { ...i, status: 'concluido', completed_run_id: runId, actual_date: actualDate } : i)) }));
      });
      const reopenPlanItem = vi.fn(async (id) => {
        useAppStore.setState((st) => ({ coachPlanItems: st.coachPlanItems.map((i) => (i.id === id ? { ...i, status: 'pendente', completed_run_id: null, actual_date: null } : i)) }));
        return true;
      });
      const orig = { completePlanItem: useAppStore.getState().completePlanItem, reopenPlanItem: useAppStore.getState().reopenPlanItem };
      onTestFinished(() => useAppStore.setState(orig));
      useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], runRacePrefill: null, shoes: [], coachPlans: [{ id: 'plano-1', status: 'aceite' }], coachPlanItems: [treinoDia], completePlanItem, reopenPlanItem });
      mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-b', kind: 'treino', training_type: 'longo', name: 'Corrida', date: d, distance_km: 12, duration_seconds: 4000 } }, error: null });
      render(<RunRegistration onClose={onClose} />);
      await selectPhoto();
      fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
      fireEvent.click(await screen.findByRole('button', { name: /Preencher à mão/i }, ESPERA));
      await waitFor(() => expect(completePlanItem).toHaveBeenCalledWith('item-longo-dia', expect.anything()));
      fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
      const oficial = document.getElementById('rr-tempo-oficial');
      if (oficial && !oficial.value) fireEvent.change(oficial, { target: { value: '1:06:40' } });
      fireEvent.click(screen.getByRole('button', { name: /^Guardar (resultado|corrida|alterações)$/i }));
      const prosseguir = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }, { timeout: 3000 }).catch(() => null);
      if (prosseguir) fireEvent.click(prosseguir);
      await waitFor(() => expect(reopenPlanItem).toHaveBeenCalledWith('item-longo-dia'), ESPERA);
    });

    it('a, o contrário: treino ligado do Início e gravado como treino conclui o treino', async () => {
      const d = hojeL(); const items = itens(d);
      const completePlanItem = preparar(items, { planItemPrefill: items[0] });
      mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-la2', kind: 'treino', training_type: 'longo', name: 'Longo', distance_km: 15, duration_seconds: 5400, date: d } }, error: null });
      render(<RunRegistration onClose={onClose} />);
      const dist = document.getElementById('rr-distancia'); if (dist && !dist.value) fireEvent.change(dist, { target: { value: '15' } });
      fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '1:30:00' } });
      await guardar();
      await waitFor(() => expect(completePlanItem).toHaveBeenCalledWith('item-longo', expect.objectContaining({ source: 'plano' })), ESPERA);
    });
  });

  it('um parkrun de 5 km no dia de uma meia agendada NÃO fecha a meia: cria a sua própria prova', async () => {
    const meia = { id: 'race-meia', name: 'Meia de Lisboa', date: '2026-09-20', race_type: 'estrada', distance_km: 21.0975, status: 'agendada', race_priority: 'a' };
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [meia], runRacePrefill: null, shoes: [], coachPlans: [], coachPlanItems: [] });
    mocks.insertResult = { data: { id: 'race-parkrun', name: 'parkrun', date: '2026-09-20', distance_km: 5, status: 'concluida' }, error: null };
    await registarCompeticao({ id: 'run-parkrun', kind: 'competicao', name: 'parkrun', date: '2026-09-20', distance_km: 5.1, duration_seconds: 1500 });

    await waitFor(() => expect(mocks.inserts.some(i => i.table === 'race_events')).toBe(true));
    expect(mocks.updates.some(u => u.table === 'race_events' && u.id === 'race-meia')).toBe(false);
    expect(mocks.updates.some(u => u.table === 'runs' && u.payload.race_id === 'race-meia')).toBe(false);
    await waitFor(() => expect(mocks.updates.some(u => u.table === 'runs' && u.payload.race_id === 'race-parkrun')).toBe(true));
  });

  it('com duas provas agendadas possíveis no mesmo dia não adivinha: cria a sua própria prova', async () => {
    const a = { id: 'race-a', name: 'Corrida A', date: '2026-09-20', race_type: 'estrada', distance_km: 10, status: 'agendada' };
    const b = { id: 'race-b', name: 'Corrida B', date: '2026-09-20', race_type: 'estrada', distance_km: 10, status: 'agendada' };
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [a, b], runRacePrefill: null, shoes: [], coachPlans: [], coachPlanItems: [] });
    mocks.insertResult = { data: { id: 'race-nova', name: 'Corrida', date: '2026-09-20', distance_km: 10, status: 'concluida' }, error: null };
    await registarCompeticao({ id: 'run-dupla', kind: 'competicao', name: 'Corrida', date: '2026-09-20', distance_km: 10.1, duration_seconds: 3000 });

    await waitFor(() => expect(mocks.inserts.some(i => i.table === 'race_events')).toBe(true));
    expect(mocks.updates.some(u => u.table === 'race_events')).toBe(false);
  });

  it('se concluir a prova falhar, a ligação da corrida desfaz-se — nunca fica ligada a uma prova ainda agendada', async () => {
    const jaAgendada = { id: 'race-mesmo-dia', name: 'Corrida da Ponte', date: '2026-09-20', race_type: 'estrada', distance_km: 10, status: 'agendada' };
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [jaAgendada], runRacePrefill: null, shoes: [], coachPlans: [], coachPlanItems: [] });
    mocks.updateRun.mockImplementation((payload) => Promise.resolve({ error: payload?.status === 'concluida' ? { message: 'falhou' } : null }));
    await registarCompeticao({ id: 'run-auto-6', kind: 'competicao', name: 'Corrida da Ponte', date: '2026-09-20', distance_km: 10, duration_seconds: 3000 });

    await waitFor(() => expect(
      mocks.updates.some(u => u.table === 'runs' && u.id === 'run-auto-6' && u.payload.race_id === null),
    ).toBe(true));
    expect(useAppStore.getState().raceEvents.find(e => e.id === 'race-mesmo-dia').status).toBe('agendada');
  });

  it('escolher uma prova já agendada continua a ligar-se a ela — não cria uma segunda', async () => {
    const jaAgendada = { id: 'race-jaagendada', name: 'Meia de Lisboa', date: todayISO(), race_type: 'estrada', distance_km: 21.0975, status: 'agendada', target_time: '1:52:00' };
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [jaAgendada], runRacePrefill: null, shoes: [] });
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-auto-4' } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));

    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-jaagendada' } });
    fireEvent.change(screen.getByPlaceholderText('ex.: 1:45:00'), { target: { value: '1:50:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    await prosseguirSemMetricas();

    await waitFor(() => expect(
      mocks.updates.some(u => u.table === 'runs' && u.payload.race_id === 'race-jaagendada'),
    ).toBe(true));
    // Nenhuma prova nova — ligou-se à que já existia na agenda.
    expect(mocks.inserts.some(i => i.table === 'race_events')).toBe(false);
  });
});

/* Troféu, Fase 3 (specs/trofeu.md §4.5, 2026-09-27): a confirmação de que a
   ligação da Fase 0 já serve as jornadas — a prova de uma jornada é uma
   race_events 'b' com cup_round_id, e "Prova fora da agenda" nesse dia, com
   a distância certa, liga-se a ELA (runs.race_id) em vez de criar outra; e
   "Registar" (openRaceRun) numa jornada abre o registo em modo prova. Só
   teste: nenhum código de RunRegistration mudou. */
describe('RunRegistration — a prova de uma jornada do Troféu (§4.5)', () => {
  const onClose = vi.fn();
  const JORNADA = { id: 'race-j3', name: 'Corrida CCD Cascais', date: '2026-09-20', race_type: 'estrada', distance_km: 7.4, status: 'agendada', race_priority: 'b', cup_round_id: 'r-c3', location: 'Cascais' };

  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.updateRun.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    mocks.inserts.length = 0;
    mocks.insertResult = null;
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], runRacePrefill: null, shoes: [], coachPlans: [], coachPlanItems: [] });
  });

  it('"Prova fora da agenda" no dia de uma jornada b com a distância certa: liga-se à prova da jornada e não cria outra', async () => {
    useAppStore.setState({ raceEvents: [JORNADA] });
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-j3', kind: 'competicao', name: 'Corrida CCD', date: '2026-09-20', distance_km: 7.5, duration_seconds: 1950 } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    await prosseguirSemMetricas();
    await dispensarConfirmacao(ESPERA);

    await waitFor(() => expect(
      mocks.updates.some(u => u.table === 'runs' && u.id === 'run-j3' && u.payload.race_id === 'race-j3'),
    ).toBe(true));
    // Nenhuma prova nova (nem uma 'a' duplicada da jornada).
    expect(mocks.inserts.some(i => i.table === 'race_events')).toBe(false);
    // Da prova da jornada só muda o estado — a data, a distância e o local são
    // da competição (o trigger guard_cup_race_columns recusaria).
    await waitFor(() => expect(mocks.updates.some(u => u.table === 'race_events' && u.id === 'race-j3')).toBe(true));
    for (const u of mocks.updates.filter(x => x.table === 'race_events')) expect(u.payload).toEqual({ status: 'concluida' });
  });

  it('"Registar" numa jornada (openRaceRun) abre o registo em modo prova, nessa prova', () => {
    useAppStore.setState({ raceEvents: [{ ...JORNADA, date: todayISO() }] });
    expect(useAppStore.getState().openRaceRun('race-j3')).toBe(true);
    render(<RunRegistration onClose={onClose} />);
    const cabecalho = screen.getByTestId('race-mode-header');
    expect(cabecalho).toHaveTextContent('Corrida CCD Cascais');
    expect(screen.queryByLabelText(/Nome da corrida/)).not.toBeInTheDocument();
  });
});

/* Hora de início da corrida (specs/plano-de-prova.md, "A véspera e a hora").
   Opcional, ao lado da data, e sem valor por omissão. Quem insere a linha em
   `runs` é a Edge Function analyze-run, que não a conhece — a hora é um
   update de uma coluna logo a seguir, como já era a ligação à prova. */
describe('RunRegistration — hora de início', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.updateRun.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    mocks.inserts.length = 0;
    mocks.insertResult = null;
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [] });
  });

  it('corrida nova: a hora escrita grava-se em runs.start_time a seguir à análise', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-7' } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '07:30' } });
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '10' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '50:00' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));

    await waitFor(() => expect(mocks.updates.length).toBeGreaterThan(0));
    expect(mocks.updates[0]).toEqual({ table: 'runs', payload: { start_time: '07:30' }, id: 'run-7' });
    // A análise não leva a hora: a Edge Function não a conhece.
    expect(mocks.invoke.mock.calls[0][1].body.start_time).toBeUndefined();
    expect(useAppStore.getState().runs.find(r => r.id === 'run-7').start_time).toBe('07:30');
  });

  it('sem hora escrita não há update nenhum — o campo é mesmo opcional', async () => {
    mocks.invoke.mockResolvedValue({ data: { run: { id: 'run-7' } }, error: null });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '10' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '50:00' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.updates).toEqual([]);
  });

  it("a editar: a hora da BD ('18:45:00') abre como 18:45 e mudá-la não custa uma reanálise", async () => {
    const RUN = {
      id: 'run-8', kind: 'treino', training_type: 'continuo', date: '2026-08-01',
      name: 'Rodagem', distance_km: 10, duration_seconds: 3000, effort_rpe: 5,
      start_time: '18:45:00', details: { cadence_spm: 165 },
    };
    useAppStore.setState({ profile: PROFILE, runs: [RUN], raceEvents: [], shoes: [] });
    render(<RunRegistration onClose={onClose} runIdToEdit="run-8" />);

    const campo = screen.getByLabelText('Hora');
    expect(campo.value).toBe('18:45');

    fireEvent.change(campo, { target: { value: '19:15' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));

    await waitFor(() => expect(
      mocks.updates.some(u => u.table === 'runs' && u.payload.start_time === '19:15'),
    ).toBe(true));
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(useAppStore.getState().runs.find(r => r.id === 'run-8').start_time).toBe('19:15');
  });
});

/* Caminhada (2026-10-05, feature aprovada pelo dono do produto): escolhe-se
   pelo chip "Caminhada" ao lado de Treino/Prova e grava-se como um treino com
   training_type 'caminhada' (runKinds.ts). Só cumpre uma caminhada do plano —
   e uma corrida não cumpre a caminhada. */
describe('RunRegistration — Caminhada', () => {
  const onClose = vi.fn();
  const hojeISO = todayISO();
  // Já não há "Manual": os campos estão sempre à vista (formulário único).
  const goManual = () => {};
  const itensDoPlano = () => mocks.updates.filter(u => u.table === 'coach_plan_items');

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { run: { id: 'run-caminhada' } }, error: null });
    mocks.updateRun.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    mocks.inserts.length = 0;
    mocks.insertResult = null;
    onClose.mockClear();
    localStorage.removeItem('ironcoach:corrida-rascunho:nova');
    useAppStore.setState({
      profile: PROFILE, runs: [], raceEvents: [], runRacePrefill: null, planItemPrefill: null,
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: hojeISO, period_end: hojeISO }],
      coachPlanItems: [],
    });
  });

  it('escolher "Caminhada" grava training_type caminhada, kind treino e o nome de caminhada', async () => {
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Caminhada' }));
    expect(screen.getByTestId('nota-caminhada')).toBeTruthy();
    // O select dos tipos de corrida sai: a caminhada não tem subtipos.
    expect(document.getElementById('rr-tipo-de-treino')).toBeNull();
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar caminhada/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.kind).toBe('treino');
    expect(body.training_type).toBe('caminhada');
    expect(body.name).toBe('Caminhada de Hoje');
  });

  it('Caminhada, Prova e Treino: fica em Treino, e a Prova não leva o nome da caminhada (9.ª crítica)', async () => {
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Caminhada' }));
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/ }));
    expect(screen.queryByDisplayValue('Caminhada de Hoje')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Treino$/ }));
    expect(screen.getByRole('button', { name: /^Treino$/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Caminhada' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByDisplayValue('Corrida de Hoje')).toBeInTheDocument();
  });

  it('voltar a "Treino" repõe um tipo de corrida (contínuo) e o nome por omissão', async () => {
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Caminhada' }));
    fireEvent.click(screen.getByRole('button', { name: /^Treino$/ }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.training_type).toBe('continuo');
    expect(body.name).toBe('Corrida de Hoje');
  });

  it('uma caminhada risca a caminhada do plano desse dia, não a corrida', async () => {
    useAppStore.setState({
      coachPlanItems: [
        { id: 'item-corrida', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'continuo', status: 'pendente' },
        { id: 'item-caminhada', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'caminhada', categories: ['leve'], status: 'pendente' },
      ],
    });
    render(<RunRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Caminhada' }));
    goManual();
    fireEvent.click(screen.getByRole('button', { name: /Guardar caminhada/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await waitFor(() => expect(itensDoPlano()).toHaveLength(1));
    expect(itensDoPlano()[0]).toMatchObject({ id: 'item-caminhada', payload: { status: 'concluido', completed_run_id: 'run-caminhada' } });
  });

  it('uma corrida não risca a caminhada do plano', async () => {
    useAppStore.setState({
      coachPlanItems: [
        { id: 'item-caminhada', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'caminhada', status: 'pendente' },
      ],
    });
    render(<RunRegistration onClose={onClose} />);
    goManual();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }));

    await waitFor(() => expect(useAppStore.getState().runs).toHaveLength(1));
    expect(itensDoPlano()).toHaveLength(0);
  });

  it('vindo de uma caminhada do plano ("Registar sessão"), abre já em Caminhada', async () => {
    useAppStore.setState({
      planItemPrefill: { id: 'item-caminhada', kind: 'corrida', planned_date: hojeISO, training_type: 'caminhada' },
      coachPlanItems: [{ id: 'item-caminhada', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'caminhada', status: 'pendente' }],
    });
    render(<RunRegistration onClose={onClose} />);
    expect(screen.getByTestId('nota-caminhada')).toBeTruthy();
    expect(screen.getByDisplayValue('Caminhada de Hoje')).toBeTruthy();
  });
});

describe('RunRegistration — #106: com prints, primeiro ler e preencher', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [] });
  });

  it('#110: «Ler e preencher» junto das fotos; o «Guardar corrida» só se ativa depois da leitura', async () => {
    render(<RunRegistration onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Guardar corrida/ })).toBeInTheDocument();
    await selectPhoto({ ler: false });
    // #110: a leitura está junto das fotos desde o início; o «Guardar corrida» fica desativado até lá.
    expect(screen.getAllByRole('button', { name: 'Ler e preencher' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Guardar corrida/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Guardar corrida/ })).toHaveAccessibleDescription(/Primeiro lê os prints/);
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { distance_km: 8.2 } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Guardar corrida/ })).toBeEnabled());
    expect(mocks.invoke.mock.calls[0][1].body.mode).toBe('preview');
  });
});

describe('RunRegistration — #106: as perguntas da leitura seguem com a corrida', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [] });
  });

  it('a pergunta respondida vai em carol_questions no pedido de analisar', async () => {
    const Q = { id: 'r1', kind: 'contexto', topic: 'local', item_name: null, question: 'Foi em passadeira?', options: ['Sim', 'Não'], assumed: 'Não', impact_kcal: 0, impact_protein_g: 0, answer: null, answered_at: null };
    render(<RunRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: { preview: {}, questions: [Q] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    const card = await screen.findByTestId('carol-question-r1');
    fireEvent.click(within(card).getByRole('button', { name: 'Sim' }));
    mocks.invoke.mockResolvedValueOnce({ data: { run: { id: 'run-1', name: 'Corrida de Hoje' } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body.carol_questions).toEqual([expect.objectContaining({ id: 'r1', answer: 'Sim' })]);
  });
});
