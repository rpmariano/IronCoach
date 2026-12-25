import React from 'react';
import { render as rtlRender, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi, onTestFinished } from 'vitest';
import { useAppStore } from '../../store';
import GymRegistration from './GymRegistration';
import { todayISO } from '../../lib/utils';
import { dispensarConfirmacao } from '../../test/recordConfirmation';
import { setDesignV2 } from '../../utils/designV2';

// O momento do primeiro registo (3 s de leitura) testa-se em utils/firstRecord
// e em RecordConfirmation; aqui o registo de todos os dias sai como sempre.
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));

// analyze-gym é a única coisa que estes testes exercitam de facto — tanto
// a foto como o manual gravam a sessão e geram o comentário do Coach numa só
// chamada à Edge Function. Editar passa pelo Gemini quando os dados
// analíticos mudam (séries, métricas, categorias, tipo ou observações);
// mudar só a data/nome é update direto de workout_sessions.
// `updates`/`updatePlanItem`: o store's completePlanItem escreve em
// coach_plan_items (Regista sem vir do botão "Registar sessão" — pedido
// 2026-09-14) — mesmo padrão de rastreio do RunRegistration.test.jsx.
const mocks = vi.hoisted(() => ({ locker: [], invoke: vi.fn(), updateSession: vi.fn(), deleteSets: vi.fn(), insertSets: vi.fn(), updates: [], updatePlanItem: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'workout_sessions') {
        return { update: (payload) => ({ eq: (col, val) => mocks.updateSession(payload, val) }) };
      }
      if (table === 'workout_session_sets') {
        return {
          delete: () => ({ eq: (col, val) => mocks.deleteSets(val) }),
          insert: (rows) => mocks.insertSets(rows),
        };
      }
      if (table === 'athlete_exercises') {
        const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => Promise.resolve({ data: mocks.locker || [], error: null }) };
        return chain;
      }
      if (table === 'coach_plan_items') {
        return { update: (payload) => ({ eq: (col, val) => { mocks.updates.push({ table, payload, id: val }); return mocks.updatePlanItem(payload, val); } }) };
      }
      return {};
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
  compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }),
}));

const PROFILE = { id: 'user-1' };

/* #120: um treino novo começa só pelos prints (o passo do print). Estes testes são do formulário
   inteiro: abrem-no logo com «Preencher à mão» (quando o botão está lá; com um rascunho, a editar
   ou com o plano, o formulário já vem aberto). Os testes do passo do print estão em
   GymRegistration.v2.test.jsx. */
const render = (...args) => {
  const r = rtlRender(...args);
  const manual = screen.queryByRole('button', { name: 'Preencher à mão' });
  if (manual) fireEvent.click(manual);
  return r;
};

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
  const file = new File(['conteudo'], 'treino.jpg', { type: 'image/jpeg' });
  await fireEvent.change(input, { target: { files: [file] } });
  await screen.findByAltText('Print 1');
  if (ler) await passarLeitura();
};

// Ao gravar com séries do plano por confirmar aparece um aviso (revisão
// pré-deploy, N2): nos testes que não são sobre ele, grava-se só o confirmado.
// Um treino sem nada dentro já não segue para o servidor (8.ª crítica): o mínimo é uma métrica.
const escreverDuracao = (value = '45') =>
  fireEvent.change(document.getElementById('gr-duracao-ex-43m'), { target: { value } });
const gravarSoConfirmadasSeHouver = () => {
  const b = screen.queryByRole('button', { name: 'Guardar só as confirmadas' });
  if (b) fireEvent.click(b);
  gravarAssimSeHouver();
};
// #105: com exercícios por terminar, gravar pergunta primeiro.
const gravarAssimSeHouver = () => {
  const b = screen.queryByRole('button', { name: 'Guardar assim' });
  if (b) fireEvent.click(b);
};

describe('GymRegistration — formulário único (registo unificado, F1)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, gymSessions: [] });
  });

  it('prints opcionais, exercícios e métricas à vista ao mesmo tempo — sem "Foto | Manual"', () => {
    render(<GymRegistration onClose={onClose} />);
    expect(screen.getByText('Prints da app de treino')).toBeInTheDocument();
    // Um só «opcional» (14.ª crítica, P3): o da secção.
    expect(screen.getAllByText(/opcional/).filter((e) => e.closest('section')?.textContent.includes('Prints da sessão'))).toHaveLength(1);
    expect(screen.getByLabelText('Duração')).toBeInTheDocument();
    expect(screen.getByText('Exercícios e séries')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Manual$/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Como queres registar?')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Guardar treino/i })).toBeInTheDocument();
  });

  /* O caso do backlog (specs/carol-frases-contexto.md): fala só ela, na
     primeira pessoa — nunca «a IA». */
  it('a dica dos prints fala na voz da Carol, sem nomear a IA', () => {
    render(<GymRegistration onClose={onClose} />);
    expect(screen.getByText(/eu leio o que não escreveres abaixo/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\bIA\b/);
  });

  it('na criação, as séries e o objetivo vão no pedido manual', async () => {
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-9' }, sets: [] }, error: null });
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Extensões de pernas' } });
    // O objetivo vive na persiana «Como se faz» (2026-12-23); fechá-la não perde nada.
    fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Extensões de pernas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Escrever' }));
    fireEvent.change(screen.getByLabelText('Objetivo, Extensões de pernas'), { target: { value: 'chegar às 12' } });
    fireEvent.click(within(screen.getByTestId('howto-sheet')).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByTestId('howto-sheet')).toBeNull());
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText(/^Peso da série 1 \(kg\),/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const { body } = mocks.invoke.mock.calls[0][1];
    expect(body.mode).toBe('manual');
    expect(body.sets).toEqual([{ exercise_name: 'Extensões de pernas', set_index: 0, reps: 12, weight: 40 }]);
    expect(body.exercises_meta).toEqual([{ name: 'Extensões de pernas', goal: 'chegar às 12', block_type: 'forca', rep_unit: 'reps', plan_block_index: null, goal_met: null }]);
  });

  // 15.ª crítica, P2: as séries de um exercício sem nome perdiam-se ao guardar, em silêncio.
  it('séries sem nome de exercício: não grava, diz porquê e leva o foco ao nome', async () => {
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-9' }, sets: [] }, error: null });
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText(/^Peso da série 1 \(kg\),/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    expect((await screen.findAllByText('Falta o nome do exercício: sem ele, as séries não se guardam.')).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByPlaceholderText('Nome do exercício')).toHaveFocus());
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  // 16.ª crítica, P2: com o nome em falta e outro valor impossível, o resumo dos registos.
  it('nome do exercício em falta e FC média impossível: «Por corrigir: nome do exercício e FC média.»', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText(/^FC média/), { target: { value: '400' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    expect(await screen.findByTestId('save-error-text')).toHaveTextContent('Por corrigir: nome do exercício e FC média.');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  // 16.ª crítica, P3: sem nome, a frase da série não diz «exercício, série 1».
  it('série de um exercício sem nome: «Série 1: …», sem «exercício,»', () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    const reps = screen.getByLabelText(/^Repetições da série 1,/);
    fireEvent.change(reps, { target: { value: '12,5' } });
    expect(reps.dataset.problem).toMatch(/^Série 1: 12,5 repetições não existe/);
  });

  it('modo Live: o ✓ de uma série vazia confirma a sugestão da série anterior', () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(/^Peso da série 1 \(kg\),/), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: /^\+\s*Série$/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Série 2 de .* feita$/ }));
    // A série feita fecha-se numa linha verde com os valores confirmados (#95).
    const feitas = screen.getAllByTestId('serie-feita');
    expect(feitas).toHaveLength(1);
    expect(feitas[0]).toHaveTextContent('Série 2 · 10 reps × 80 kg');
    // Desmarcar reabre-a com os valores.
    fireEvent.click(screen.getByRole('button', { name: /^Série 2 de .* feita$/ }));
    expect(screen.getByLabelText(/^Repetições da série 2,/)).toHaveValue('10');
    expect(screen.getByLabelText(/^Peso da série 2 \(kg\),/)).toHaveValue('80');
  });

  it('cardio: "Bicicleta" muda sozinha para cardio e manda tempo e km', async () => {
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-9' }, sets: [] }, error: null });
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Bicicleta' } });
    fireEvent.change(screen.getByLabelText('Tempo (min), Bicicleta'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Distância (km), Bicicleta'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const { body } = mocks.invoke.mock.calls[0][1];
    expect(body.sets).toEqual([{ exercise_name: 'Bicicleta', set_index: 0, reps: null, weight: null, duration_seconds: 1200, distance_km: 8, laps: null }]);
    expect(body.exercises_meta[0].block_type).toBe('cardio');
  });

  it('"Da biblioteca" junta um exercício conhecido, com a última vez como referência', async () => {
    mocks.locker = [{ id: 'x1', name: 'Leg Press', name_key: 'leg press', category: 'Pernas Inferiores', block_type: 'forca', last_weight: 100, last_reps: 10 }];
    useAppStore.setState({ exerciseLocker: [], exerciseLockerUserId: null, session: { user: { id: 'user-1' } } });
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Da biblioteca/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Leg Press/ }));
    expect(screen.getByDisplayValue('Leg Press')).toBeInTheDocument();
    expect(screen.getAllByLabelText(/Repetições da série/)).toHaveLength(3);
    expect(screen.getByText(/da última vez: 100 kg × 10/)).toBeInTheDocument();
    mocks.locker = [];
  });

  it('com prints, o pedido leva também as séries escritas e as métricas', async () => {
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-9' }, sets: [] }, error: null });
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Supino' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Duração'), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const { body } = mocks.invoke.mock.calls[0][1];
    expect(body.images).toEqual(['AAA']);
    expect(body.mode).toBeUndefined();
    expect(body.sets).toEqual([{ exercise_name: 'Supino', set_index: 0, reps: 8, weight: null }]);
    expect(body.duration_seconds).toBe(2400);
  });
});

describe('GymRegistration — Guardar treino por foto (analyze-gym)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, gymSessions: [] });
  });

  it('envia o payload correto (imagens, data, tipo, categorias, observações)', async () => {
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-1' } }, error: null });
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Peito/i }));
    fireEvent.change(screen.getByPlaceholderText('Contexto do treino...'), { target: { value: 'treino pesado' } });
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-gym');
    expect(body.images).toEqual(['AAA']);
    expect(body.mime_type).toBe('image/jpeg');
    expect(body.kind).toBe('forca');
    expect(body.categories).toEqual(['Peito']);
    expect(body.notes).toBe('treino pesado');
  });

  it('acrescenta a sessão devolvida (já com coach_notes e séries combinadas) ao store e fecha o formulário', async () => {
    const newSession = { id: 'sess-1', coach_notes: 'Volume consistente com o habitual.' };
    const sets = [{ id: 'set-1', exercise_name: 'Supino' }];
    mocks.invoke.mockResolvedValue({ data: { session: newSession, sets }, error: null });
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useAppStore.getState().gymSessions).toEqual([{ ...newSession, workout_session_sets: sets }]);
  });

  it('mostra o erro da Edge Function e não fecha o formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na análise.' });
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto();

    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));

    await screen.findByText('Falha na análise.');
    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().gymSessions).toEqual([]);
  });
});

describe('GymRegistration — registo manual também passa pelo Coach (analyze-gym, modo manual)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, gymSessions: [] });
  });

  // Já não há "Foto | Manual" (registo unificado, F1): sem prints, grava o que está escrito.
  const goManual = () => {};

  it('envia o registo manual para analyze-gym em modo manual, sem imagens', async () => {
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-2' } }, error: null });
    render(<GymRegistration onClose={onClose} />);
    goManual();
    fireEvent.change(screen.getByLabelText('Duração'), { target: { value: '50:00' } });
    fireEvent.click(screen.getByRole('button', { name: '7' }));

    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-gym');
    expect(body.mode).toBe('manual');
    expect(body.images).toBeUndefined();
    expect(body.duration_seconds).toBe(3000);
    expect(body.exertion).toBe(7);
    expect(body.kind).toBe('forca');
  });

  it('acrescenta a sessão devolvida (já com coach_notes e séries combinadas) ao store e fecha o formulário', async () => {
    const newSession = { id: 'sess-2', coach_notes: 'Boa consistência de esforço.' };
    const sets = [{ id: 'set-2', exercise_name: 'Agachamento' }];
    mocks.invoke.mockResolvedValue({ data: { session: newSession, sets }, error: null });
    render(<GymRegistration onClose={onClose} />);
    goManual();

    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useAppStore.getState().gymSessions).toEqual([{ ...newSession, workout_session_sets: sets }]);
  });

  /* #121 (2026-11-10, o Rui: «Primeiro treino?»): a app acabada de abrir, o registo aberto antes de
     as sessões chegarem. Chegaram durante a análise — e a gravação punha [esta] por cima delas. */
  it('#121: as sessões que chegam durante a gravação ficam — a nova junta-se a elas', async () => {
    let resolve;
    mocks.invoke.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<GymRegistration onClose={onClose} />);
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const antigas = Array.from({ length: 16 }, (_, i) => ({ id: `antiga-${i}`, date: '2026-10-06' }));
    act(() => { useAppStore.setState({ gymSessions: antigas }); });
    await act(async () => { resolve({ data: { session: { id: 'passadeira', name: 'Passadeira' }, sets: [] }, error: null }); });
    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const ids = useAppStore.getState().gymSessions.map((x) => x.id);
    expect(ids).toHaveLength(17);
    expect(ids[0]).toBe('passadeira');
  });

  it('mostra o erro da Edge Function e não fecha o formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha a guardar treino.' });
    render(<GymRegistration onClose={onClose} />);
    goManual();

    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await screen.findByText('Falha a guardar treino.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('na quota do dia, gravar com fotografias não oferece «Tentar de novo»', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto();
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));
    gravarAssimSeHouver();

    expect(await screen.findByTestId('analysis-failure')).toHaveAttribute('data-cause', 'quota');
    expect(screen.queryByRole('button', { name: /Tentar de novo/ })).toBeNull();
  });

  // 19.ª crítica, A3-6: «Seguir sem os prints» (era «Escrever») tira-os com «Anular».
  it('«Seguir sem os prints» depois de uma falha tira-os com «Anular», que os repõe', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke.mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<ToastProvider><GymRegistration onClose={onClose} /></ToastProvider>);
    await selectPhoto();
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));
    gravarAssimSeHouver();
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir sem os prints' }));
    expect(document.querySelectorAll('img[alt^="Print"]').length).toBe(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(document.querySelectorAll('img[alt^="Print"]').length).toBe(1));
  });

  /* Revisão de 7674f3f8 (bloqueava), 3: o «Anular» do «Seguir sem os prints» vale só enquanto nada mudou nos prints:
     sai ao juntar um print ou ao começar uma leitura. */
  it.each(['juntar um print', 'começar uma leitura'])('o aviso do «Seguir sem os prints» sai ao %s', async (como) => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke.mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<ToastProvider><GymRegistration onClose={onClose} /></ToastProvider>);
    const juntaN = async (n, de) => {
      const antes = document.querySelectorAll('img[alt^="Print"]').length;
      const files = Array.from({ length: n }, (_, i) => new File([`p${de + i}`], `p${de + i}.jpg`, { type: 'image/jpeg' }));
      fireEvent.change(document.querySelector('input[type="file"]'), { target: { files } });
      await waitFor(() => expect(document.querySelectorAll('img[alt^="Print"]').length).toBe(antes + n));
    };
    await juntaN(2, 0);
    await passarLeitura();
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));
    gravarAssimSeHouver();
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir sem os prints' }));
    expect(await screen.findByText('Prints retirados.')).toBeInTheDocument();
    await juntaN(1, 10);
    if (como === 'começar uma leitura') fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ }));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByText('Prints retirados.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
  });
  it('o aviso «Print removido.» sai ao carregar em «Seguir sem os prints»', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke.mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<ToastProvider><GymRegistration onClose={onClose} /></ToastProvider>);
    const files = [0, 1, 2].map((i) => new File([`p${i}`], `p${i}.jpg`, { type: 'image/jpeg' }));
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files } });
    await waitFor(() => expect(document.querySelectorAll('img[alt^="Print"]').length).toBe(3));
    await passarLeitura();
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));
    gravarAssimSeHouver();
    const seguir = await screen.findByRole('button', { name: 'Seguir sem os prints' });
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    expect(await screen.findByText('Print removido.')).toBeInTheDocument();
    fireEvent.click(seguir);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByText('Print removido.')).toBeNull();
  });

  /* #116 (2026-11-07): a falha de rede diz-se numa frase clara, nunca «Edge Function», e o «Tentar
     de novo» repete a gravação com o MESMO client_request_id (a idempotência não a duplica). */
  it('#116: falha de rede — frase clara e «Tentar de novo» com o mesmo client_request_id', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, isTimeout: false, status: null });
    render(<GymRegistration onClose={onClose} />);
    goManual();

    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await screen.findByText(/^A ligação falhou\./);
    expect(screen.queryByText(/Edge Function/)).toBeNull();
    const firstId = mocks.invoke.mock.calls.at(-1)[1].body.client_request_id;
    expect(firstId).toBeTruthy();

    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true });
    fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }));
    await waitFor(() => expect(mocks.invoke.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(mocks.invoke.mock.calls.at(-1)[1].body.client_request_id).toBe(firstId);
    expect(onClose).not.toHaveBeenCalled();
  });
});

/* Pedido 2026-09-14: registar um treino de ginásio SEM vir do botão
   "Registar sessão" de um item específico — o caminho por omissão, já que
   sem esse botão o cartão abre em foto — também tem de fazer desaparecer o
   botão no Início quando bate com um treino de GINÁSIO pendente nesse dia;
   uma corrida planeada no mesmo dia continua pendente — tem de bater o
   TIPO, não só o dia. */
describe('GymRegistration — regista sem vir do botão "Registar sessão" (bate por dia+tipo)', () => {
  const onClose = vi.fn();
  /* `todayISO()` (hora LOCAL), não `new Date().toISOString()` (UTC). A app
     decide o dia com todayISO; um teste que calcule "hoje" em UTC discorda
     dela durante a hora a seguir à meia-noite local (apanhado 2026-09-18
     às 00:49, com o teste a dizer 09-17 e o formulário 09-18), e o item do
     plano deixava de bater com a data do registo. */
  const hojeISO = todayISO();
  // Já não há "Foto | Manual" (registo unificado, F1): sem prints, grava o que está escrito.
  const goManual = () => {};

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { id: 'sess-frio' } }, error: null });
    mocks.updatePlanItem.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    onClose.mockClear();
    useAppStore.setState({
      profile: PROFILE, gymSessions: [], planItemPrefill: null,
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: hojeISO, period_end: hojeISO }],
      coachPlanItems: [],
    });
  });

  it('um treino de ginásio pendente nesse dia risca-se sozinho, sem vir do botão', async () => {
    useAppStore.setState({
      coachPlanItems: [{ id: 'item-ginasio', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente' }],
    });
    render(<GymRegistration onClose={onClose} />);
    goManual();
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(true));
    const itens = mocks.updates.filter(u => u.table === 'coach_plan_items');
    expect(itens).toHaveLength(1);
    expect(itens[0].id).toBe('item-ginasio');
    expect(itens[0].payload).toMatchObject({ status: 'concluido', actual_date: hojeISO, completed_session_id: 'sess-frio' });
  });

  it('não risca uma corrida planeada nesse dia — o tipo tem de bater, não só o dia', async () => {
    useAppStore.setState({
      coachPlanItems: [{ id: 'item-corrida', plan_id: 'p1', planned_date: hojeISO, kind: 'corrida', training_type: 'longo', status: 'pendente' }],
    });
    render(<GymRegistration onClose={onClose} />);
    goManual();
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(useAppStore.getState().gymSessions).toHaveLength(1));
    expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(false);
  });

  it('mesma regra pelo caminho de fotos, que é o método por omissão sem vir do plano', async () => {
    useAppStore.setState({
      coachPlanItems: [{ id: 'item-ginasio', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente' }],
    });
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(true));
    expect(mocks.updates.find(u => u.table === 'coach_plan_items').id).toBe('item-ginasio');
  });

  it('vindo do botão "Registar sessão" (planItemPrefill), continua a completar exatamente esse item — não outro treino de ginásio do mesmo dia', async () => {
    useAppStore.setState({
      planItemPrefill: { id: 'item-especifico', kind: 'ginasio', planned_date: hojeISO, categories: ['Peito'] },
      coachPlanItems: [
        { id: 'item-especifico', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente' },
        { id: 'item-outro', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente' },
      ],
    });
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(mocks.updates.some(u => u.table === 'coach_plan_items')).toBe(true));
    const itens = mocks.updates.filter(u => u.table === 'coach_plan_items');
    expect(itens).toHaveLength(1);
    expect(itens[0].id).toBe('item-especifico');
  });
});

describe('GymRegistration — editar sessão existente', () => {
  const onClose = vi.fn();
  const loadInitialData = vi.fn().mockResolvedValue();
  const EXISTING_SESSION = {
    id: 'sess-3',
    date: '2026-01-05',
    kind: 'forca',
    name: 'Peito e Tríceps',
    categories: ['Peito'],
    notes: 'nota antiga',
    duration_seconds: 3000,
    calories_kcal: 400,
    avg_hr: 120,
    max_hr: 150,
    exertion: 7,
    workout_session_sets: [
      { id: 'set-1', exercise_name: 'Supino', set_index: 0, reps: 10, weight: 60 },
      { id: 'set-2', exercise_name: 'Supino', set_index: 1, reps: 8, weight: 65 },
    ],
  };

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: EXISTING_SESSION, sets: [] }, error: null });
    mocks.updateSession.mockReset().mockResolvedValue({ error: null });
    mocks.deleteSets.mockReset().mockResolvedValue({ error: null });
    mocks.insertSets.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    loadInitialData.mockClear();
    useAppStore.setState({ profile: PROFILE, gymSessions: [EXISTING_SESSION], loadInitialData });
  });

  it('pré-preenche os campos, sem seletor Foto/Manual, e mostra os exercícios agrupados', () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);

    expect(screen.getByText('Editar treino')).toBeInTheDocument();
    expect(screen.queryByText('Como queres registar?')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Peito e Tríceps')).toBeInTheDocument();
    expect(screen.getByDisplayValue('50:00')).toBeInTheDocument();
    expect(screen.getByDisplayValue('400')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Supino')).toBeInTheDocument();
    const reps = screen.getAllByLabelText(/Repetições da série/);
    expect(reps).toHaveLength(2);
    expect(reps[0]).toHaveValue('10');
    expect(reps[1]).toHaveValue('8');
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
  });

  // 16.ª crítica, P3: numa edição sem mudanças, «Guardar alterações» estava ativo (no Perfil, desativado).
  it('sem mudanças, «Guardar alterações» fica desativado; mudado um campo, ativa', () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeDisabled();
    fireEvent.change(screen.getByDisplayValue('Peito e Tríceps'), { target: { value: 'Push A' } });
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeEnabled();
  });

  it('mudar só o nome faz update direto, sem chamar o Gemini', async () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);

    fireEvent.change(screen.getByDisplayValue('Peito e Tríceps'), { target: { value: 'Push A' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));

    await waitFor(() => expect(mocks.updateSession).toHaveBeenCalledTimes(1));
    const [payload, sessionId] = mocks.updateSession.mock.calls[0];
    expect(sessionId).toBe('sess-3');
    expect(payload).toEqual({ date: '2026-01-05', name: 'Push A' });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.deleteSets).not.toHaveBeenCalled();
    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('editar uma série e adicionar um exercício novo passa pelo Coach', async () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);

    // O exercício novo entra no TOPO (bug #69, 2026-10-19): fica antes do Supino.
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    const nameInputs = screen.getAllByPlaceholderText('Nome do exercício');
    fireEvent.change(nameInputs[0], { target: { value: 'Fondos' } });
    const reps = screen.getAllByLabelText(/Repetições da série/);
    fireEvent.change(reps[0], { target: { value: '15' } });
    fireEvent.change(reps[1], { target: { value: '12' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-gym');
    expect(body.mode).toBe('manual');
    expect(body.session_id).toBe('sess-3');
    expect(body.sets).toContainEqual({ exercise_name: 'Supino', set_index: 0, reps: 12, weight: 60 });
    expect(body.sets).toContainEqual({ exercise_name: 'Fondos', set_index: 0, reps: 15, weight: null });
    // Quem grava é a Edge Function — o cliente já não mexe nas séries.
    expect(mocks.updateSession).not.toHaveBeenCalled();
    expect(mocks.deleteSets).not.toHaveBeenCalled();
    await waitFor(() => expect(loadInitialData).toHaveBeenCalledWith('user-1'));
  });

  it('mudar o esforço passa pelo Coach — é métrica analítica', async () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);

    fireEvent.click(screen.getByRole('button', { name: '9' }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.exertion).toBe(9);
    expect(body.session_id).toBe('sess-3');
  });

  it('mudar só as observações também passa pelo Coach', async () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);

    fireEvent.change(screen.getByDisplayValue('nota antiga'), { target: { value: 'dor no ombro a meio' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.notes).toBe('dor no ombro a meio');
  });

  it('um erro do Coach não fecha o formulário nem perde as alterações', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na análise.' });
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);

    fireEvent.change(screen.getAllByLabelText(/Repetições da série/)[0], { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await screen.findByText('Falha na análise.');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getAllByLabelText(/Repetições da série/)[0]).toHaveValue('12');
  });
});

// Regressão: trocar de separador pela barra de navegação (Início, Calendário,
// Dashboard, Coach) com o formulário sujo desmontava-o sem aviso nenhum — só
// o botão X do próprio ecrã estava protegido. E na primeira correção, o
// próprio navGuard ainda ativo bloqueava-se a si mesmo quando handleClose()
// tentava completar a navegação pendente (mesma armadilha documentada em
// Perfil.jsx/RunAgenda.jsx: o guard só é limpo no cleanup do useEffect,
// que corre num render seguinte, não já a seguir a onClose()).
describe('GymRegistration — guarda de navegação com formulário sujo', () => {
  const onClose = vi.fn();
  const loadInitialData = vi.fn().mockResolvedValue();
  const EXISTING_SESSION = {
    id: 'sess-3',
    date: '2026-01-05',
    kind: 'forca',
    name: 'Peito e Tríceps',
    categories: ['Peito'],
    notes: 'nota antiga',
    duration_seconds: 3000,
    calories_kcal: 400,
    avg_hr: 120,
    max_hr: 150,
    exertion: 7,
    workout_session_sets: [
      { id: 'set-1', exercise_name: 'Supino', set_index: 0, reps: 10, weight: 60 },
    ],
  };

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: EXISTING_SESSION, sets: [] }, error: null });
    mocks.updateSession.mockReset().mockResolvedValue({ error: null });
    mocks.deleteSets.mockReset().mockResolvedValue({ error: null });
    mocks.insertSets.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    loadInitialData.mockClear();
    // navGuard/activeTab são estado real da store (não mockado) — o teste
    // exercita exatamente o que Layout.jsx chama ao tocar num separador.
    useAppStore.setState({
      profile: PROFILE,
      gymSessions: [EXISTING_SESSION],
      loadInitialData,
      activeTab: 'ginasio',
      navGuard: null,
    });
  });

  // O campo de nome NÃO marca o formulário como sujo (só duração, calorias,
  // FC média/máx. e esforço o fazem — ver setIsFormDirty(true) no ficheiro
  // fonte); usar o esforço é o caminho real que a UI oferece.
  const dirtyTheForm = () => {
    fireEvent.click(screen.getByRole('button', { name: '9' }));
  };

  // O navGuard corre fora de qualquer evento React (é chamado diretamente
  // na store, tal como Layout.jsx faria ao tocar num separador) — sem act(),
  // o setShowUnsavedModal(true) lá dentro não fica refletido no DOM a tempo
  // da asserção seguinte.
  const attemptLeave = (target) => {
    let navigated;
    act(() => { navigated = useAppStore.getState().setActiveTab(target); });
    return navigated;
  };

  it('regista um navGuard assim que o formulário fica sujo, e limpa-o quando limpo', () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);
    expect(useAppStore.getState().navGuard).toBeNull();

    dirtyTheForm();
    expect(useAppStore.getState().navGuard).toBeInstanceOf(Function);
  });

  it('trocar de separador com o formulário sujo mostra o aviso em vez de navegar logo', () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);
    dirtyTheForm();

    const navigated = attemptLeave('home');

    expect(navigated).toBe(false);
    expect(useAppStore.getState().activeTab).toBe('ginasio');
    expect(screen.getByText('Tens alterações por guardar')).toBeInTheDocument();
  });

  it('"Sair sem gravar" descarta o formulário E completa a navegação pendente', () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);
    dirtyTheForm();
    attemptLeave('home');

    fireEvent.click(screen.getByRole('button', { name: 'Sair sem guardar' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    // A parte que a correção original esquecia: sem limpar o navGuard antes
    // de navegar, este setActiveTab ficava preso a bloquear-se a ele mesmo.
    expect(useAppStore.getState().activeTab).toBe('home');
    expect(useAppStore.getState().navGuard).toBeNull();
  });

  it('"Cancelar" fecha o aviso e mantém o formulário aberto, sem navegar', async () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);
    dirtyTheForm();
    attemptLeave('home');

    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().activeTab).toBe('ginasio');
    // PremiumModal anima a saída (~400ms) antes de desmontar — o título ainda
    // está no DOM logo a seguir ao clique, só desaparece passado esse tempo.
    await waitFor(() => {
      expect(screen.queryByText('Tens alterações por guardar')).not.toBeInTheDocument();
    });
    // O formulário continua sujo — uma segunda tentativa de sair tem de voltar a avisar.
    expect(attemptLeave('coach')).toBe(false);
  });

  it('fechar pelo botão X sem alterações não deixa navGuard nenhum registado', () => {
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-3" />);

    fireEvent.click(screen.getByLabelText('Fechar'));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().navGuard).toBeNull();
  });
});

// Bug relatado 2026-08-30: formulários perdiam todo o texto ao trocar de app
// e voltar — o Android descarta a página em segundo plano e recarrega do
// zero, apagando o estado em memória. Ver src/utils/formDraftPersistence.js
// e a mesma correção em RunAgenda.jsx (RunAgenda.test.jsx tem o padrão).
describe('GymRegistration — BUG CORRIGIDO (2026-08-30) — rascunho sobrevive a voltar de outra app', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, gymSessions: [] });
  });

  it('treino NOVO: nome escrito sobrevive a um "recarregamento" (remount) da app', () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<GymRegistration onClose={onClose} />);
      fireEvent.change(screen.getByPlaceholderText('Nome do treino'), { target: { value: 'Treino a meio de preencher' } });

      // Debounce da persistência (formDraftPersistence.js).
      vi.advanceTimersByTime(700);

      unmount();

      // "Reabrir a app" — nova instância do componente, tal como acontece
      // quando o Android recarrega a página ao voltar de outra app e apaga
      // todo o estado em memória.
      render(<GymRegistration onClose={onClose} />);

      expect(screen.getByPlaceholderText('Nome do treino').value).toBe('Treino a meio de preencher');
    } finally {
      vi.useRealTimers();
    }
  });

  it('gravar com sucesso limpa o rascunho — o próximo treino novo não vem com nome antigo', async () => {
    // Simula um rascunho já persistido de uma sessão anterior (poupa esperar
    // pelo debounce real de formDraftPersistence.js).
    // A chave do rascunho leva a conta (auditoria B2).
    useAppStore.setState({ session: { user: { id: 'user-1' } } });
    localStorage.setItem('ironcoach:u:user-1:treino-rascunho:nova', JSON.stringify({ name: 'Rascunho Antigo' }));
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-9' }, sets: [] }, error: null });

    const { unmount } = render(<GymRegistration onClose={onClose} />);
    expect(screen.getByPlaceholderText('Nome do treino').value).toBe('Rascunho Antigo');

    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    unmount();

    expect(localStorage.getItem('ironcoach:u:user-1:treino-rascunho:nova')).toBeNull();

    // Próximo treino novo: sem vestígios do rascunho gravado.
    render(<GymRegistration onClose={onClose} />);
    expect(screen.getByPlaceholderText('Nome do treino').value).toBe('');
  });
});


// Ponto 2 do handoff: a ação primária de cada ecrã de registo vive na barra
// de ação fixa (ActionBar), não no fim do formulário — antes ficava sempre
// abaixo da dobra.
describe('GymRegistration — ação primária na ActionBar', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, workoutSessions: [] });
  });

  it('renderiza o botão primário dentro da barra de ação fixa', () => {
    render(<GymRegistration onClose={() => {}} />);
    const bar = screen.getByTestId('action-bar');
    expect(bar).toContainElement(screen.getByRole('button', { name: /Guardar treino/i }));
  });
});


/* Hora de início do treino (specs/plano-de-prova.md, "A véspera e a hora").
   Opcional, ao lado da data, e sem valor por omissão. Quem insere a linha em
   `workout_sessions` é a analyze-gym, que não a conhece — a hora é um update
   de uma coluna logo a seguir. */
describe('GymRegistration — hora de início', () => {
  const onClose = vi.fn();
  const loadInitialData = vi.fn().mockResolvedValue();

  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.updateSession.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    loadInitialData.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, gymSessions: [], loadInitialData });
  });

  it('treino novo: a hora escrita grava-se em workout_sessions.start_time a seguir à análise', async () => {
    // Às 21:00: as 19:00 de hoje já passaram (uma hora que ainda não chegou trava, 19.ª crítica).
    vi.useFakeTimers({ toFake: ['Date'] });
    const agora = new Date(); agora.setHours(21, 0, 0, 0); vi.setSystemTime(agora);
    onTestFinished(() => vi.useRealTimers());
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-9' }, sets: [] }, error: null });
    render(<GymRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Hora do treino'), { target: { value: '19:00' } });

    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(mocks.updateSession).toHaveBeenCalledTimes(1));
    expect(mocks.updateSession.mock.calls[0]).toEqual([{ start_time: '19:00' }, 'sess-9']);
    // A análise não leva a hora: a Edge Function não a conhece.
    expect(mocks.invoke.mock.calls[0][1].body.start_time).toBeUndefined();
    expect(useAppStore.getState().gymSessions[0].start_time).toBe('19:00');
  });

  it('sem hora escrita não há update nenhum — o campo é mesmo opcional', async () => {
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-9' }, sets: [] }, error: null });
    render(<GymRegistration onClose={onClose} />);

    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.updateSession).not.toHaveBeenCalled();
  });

  it("a editar: a hora da BD ('19:00:00') abre como 19:00 e mudá-la não custa uma reanálise", async () => {
    const SESSION = {
      id: 'sess-10', date: '2026-01-05', kind: 'forca', name: 'Peito e Tríceps',
      categories: ['Peito'], notes: null, duration_seconds: 3000, start_time: '19:00:00',
      workout_session_sets: [],
    };
    useAppStore.setState({ profile: PROFILE, gymSessions: [SESSION], loadInitialData });
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-10" />);

    const campo = screen.getByLabelText('Hora do treino');
    expect(campo.value).toBe('19:00');

    fireEvent.change(campo, { target: { value: '20:30' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));

    await waitFor(() => expect(
      mocks.updateSession.mock.calls.some(([payload]) => payload.start_time === '20:30'),
    ).toBe(true));
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

// Desde 2026-09-25 (migration 20260925162654) `categories` são sempre grupos
// musculares; a modalidade de uma aula vai em `class_types`.
describe('GymRegistration — aula: modalidade e grupos musculares à parte', () => {
  const onClose = vi.fn();
  const loadInitialData = vi.fn().mockResolvedValue();

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { id: 'sess-9' }, sets: [] }, error: null });
    mocks.updateSession.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, gymSessions: [], loadInitialData });
  });

  // Já não há "Foto | Manual" (registo unificado, F1): sem prints, grava o que está escrito.
  const goManual = () => {};

  it('numa aula há dois seletores, e a modalidade vai em class_types, os grupos em categories', async () => {
    render(<GymRegistration onClose={onClose} />);
    goManual();
    fireEvent.click(screen.getByRole('button', { name: /Aula/ }));

    expect(screen.getByText(/Tipo de aula/)).toBeInTheDocument();
    expect(screen.getByText(/Grupos musculares \(opcional\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'HIIT' }));
    fireEvent.click(screen.getByRole('button', { name: 'Peito' }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.kind).toBe('aula');
    expect(body.class_types).toEqual(['HIIT']);
    expect(body.categories).toEqual(['Peito']);
  });

  it('num treino de força não há modalidade, e mudar o tipo não apaga os grupos musculares', async () => {
    render(<GymRegistration onClose={onClose} />);
    goManual();
    fireEvent.click(screen.getByRole('button', { name: /Aula/ }));
    fireEvent.click(screen.getByRole('button', { name: 'HIIT' }));
    fireEvent.click(screen.getByRole('button', { name: 'Costas' }));
    fireEvent.click(screen.getByRole('button', { name: /Força/ }));

    expect(screen.queryByText(/Tipo de aula/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.kind).toBe('forca');
    expect(body.class_types).toEqual([]);
    expect(body.categories).toEqual(['Costas']);
  });

  it('sem grupos musculares escolhidos, avisa que a Carol os tira das observações', () => {
    render(<GymRegistration onClose={onClose} />);
    expect(screen.getByText('Se não escolheres, tiro-os das observações.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Peito' }));
    expect(screen.getByRole('button', { name: 'Peito' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Se não escolheres, tiro-os das observações.')).not.toBeInTheDocument();
  });

  it('editar uma aula antiga (modalidade já em class_types) mantém-na e manda os grupos vazios para a Carol os inferir', async () => {
    const AULA = {
      id: 'sess-aula', date: '2026-09-25', kind: 'aula', name: 'Aula funcional',
      class_types: ['Treino Funcional', 'CrossFit'], categories: [],
      notes: 'Wall ball, peso morto com 20kg, remo na máquina', workout_session_sets: [],
    };
    useAppStore.setState({ profile: PROFILE, gymSessions: [AULA], loadInitialData });
    render(<GymRegistration onClose={onClose} sessionIdToEdit="sess-aula" />);

    // Mudar só o nome não passa pela Carol — nem com os grupos vazios.
    fireEvent.change(screen.getByDisplayValue('Aula funcional'), { target: { value: 'Funcional de sexta' } });
    expect(screen.getByRole('button', { name: /Guardar alterações/ })).toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue(/Wall ball/), { target: { value: 'Wall ball, peso morto com 20kg, remo na máquina, flexões' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.mode).toBe('manual');
    expect(body.session_id).toBe('sess-aula');
    expect(body.class_types).toEqual(['Treino Funcional', 'CrossFit']);
    expect(body.categories).toEqual([]);
  });
});

describe('GymRegistration — ler os prints e as notas para o formulário (F2, Opção A)', () => {
  const onClose = vi.fn();
  const PREVIEW = {
    session_name: 'Pernas', categories: ['Pernas Inferiores'], class_types: [],
    metrics: { duration_seconds: 3000, calories_kcal: null, avg_hr: null, max_hr: null, exertion: null },
    exercises: [{ name: 'Extensões de pernas', type: 'forca', plan_block_index: null, sets: [{ reps: 12, weight: 40, duration_seconds: null, distance_km: null, laps: null }] }],
  };

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, gymSessions: [] });
  });

  // #106 (2026-10-31, desfaz o bug #72): com prints, o primeiro passo é «Ler os prints e
  // preencher»; o «Guardar treino» só aparece depois da leitura, e gravar já não volta a ler.
  it('#106: com prints, primeiro lê e preenche; só depois analisa, com os prints já revistos (reviewed: true)', async () => {
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto({ ler: false });
    // #110: a leitura está junto das fotos desde o início; o «Guardar treino» fica desativado até lá.
    expect(screen.getAllByRole('button', { name: 'Ler e preencher' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Guardar treino/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Guardar treino/ })).toHaveAccessibleDescription(/Primeiro lê os prints/);
    mocks.invoke.mockResolvedValueOnce({ data: { preview: PREVIEW, readable: true }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await waitFor(() => expect(screen.getByDisplayValue('Extensões de pernas')).toBeInTheDocument());
    expect(mocks.invoke.mock.calls[0][1].body).toMatchObject({ mode: 'preview', images: ['AAA'] });
    // Lidos: o botão principal passa a «Guardar treino».
    mocks.invoke.mockResolvedValueOnce({ data: { session: { id: 'sess-1' }, sets: [] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body).toMatchObject({ reviewed: true, images: ['AAA'] });
  });

  it('#106: uma leitura que falha não prende — o «Analisar» abre-se e a Carol lê ao gravar', async () => {
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'O Coach está ocupado.' });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    expect(await screen.findByText('O Coach está ocupado.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Guardar treino/i })).toBeEnabled();
  });


  it('#99: sem o botão «Preencher o formulário com isto», mesmo só com observações', () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText('Contexto do treino...'), { target: { value: '3x12 extensões 40kg' } });
    expect(screen.queryByRole('button', { name: /Preencher o formulário com isto/ })).not.toBeInTheDocument();
  });
});

describe('GymRegistration — plano só com texto (bug #70)', () => {
  const onClose = vi.fn();
  const hojeISO = todayISO();
  const NOTAS = 'Sessão de máquinas guiadas de pernas: cadeira extensora, cadeira flexora e gémeos (3-4 séries de 10-12 reps).';
  const PREVIEW_PLANO = {
    session_name: 'Pernas', categories: ['Pernas Inferiores'], class_types: [],
    metrics: { duration_seconds: null, calories_kcal: null, avg_hr: null, max_hr: null, exertion: null },
    exercises: [
      { name: 'Cadeira extensora', type: 'forca', plan_block_index: null, sets: [12, 12, 12].map(reps => ({ reps, weight: null, duration_seconds: null, distance_km: null, laps: null })) },
      { name: 'Gémeos', type: 'forca', plan_block_index: null, sets: [] },
    ],
  };

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
  });

  it('vindo do Início com um treino do plano sem prescrição, o texto vem para as notas e não é lido sozinho', async () => {
    useAppStore.setState({
      profile: PROFILE, gymSessions: [], exerciseLocker: [],
      planItemPrefill: { id: 'item-txt', kind: 'ginasio', planned_date: hojeISO, notes: NOTAS, prescription: null },
    });
    render(<GymRegistration onClose={onClose} />);
    expect(await screen.findByDisplayValue(NOTAS)).toBeInTheDocument();
    // Cada leitura é uma chamada ao Gemini: abrir o ecrã não chama nada (e o botão de ler saiu, #99).
    await new Promise(r => setTimeout(r, 20));
    expect(mocks.invoke).not.toHaveBeenCalled();
  });


  it('com prescrição não lê o texto (já vem preenchido pelos blocos)', async () => {
    useAppStore.setState({
      profile: PROFILE, gymSessions: [], exerciseLocker: [],
      planItemPrefill: { id: 'item-blk', kind: 'ginasio', planned_date: hojeISO, notes: NOTAS, prescription: { blocks: [{ type: 'forca', name: 'Extensões', sets: 3, reps: 12 }] } },
    });
    render(<GymRegistration onClose={onClose} />);
    expect(await screen.findByDisplayValue('Extensões')).toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

describe('GymRegistration — pré-preenchimento pelo plano (F3)', () => {
  const onClose = vi.fn();
  const hojeISO = todayISO();
  const PRESCRIPTION = { blocks: [
    { type: 'forca', name: 'Extensões de pernas', sets: 3, reps: 12, goal: 'chegar às 12 sem falhar' },
    { type: 'cardio', name: 'Bicicleta', duration_min: 20, goal: 'Z2' },
  ] };
  const ITEM = { id: 'item-1', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente', categories: ['Pernas Inferiores'], target_duration_min: 45, prescription: PRESCRIPTION };
  const LOCKER = [{ id: 'l1', name: 'Extensões de pernas', name_key: 'extensoes de pernas', category: 'Pernas Inferiores', block_type: 'forca', last_weight: 40, last_reps: 10 }];

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { id: 'sess-plano' }, sets: [] }, error: null });
    mocks.updatePlanItem.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    mocks.locker = LOCKER;
    onClose.mockClear();
    useAppStore.setState({
      profile: PROFILE, gymSessions: [], planItemPrefill: null, exerciseLocker: [], exerciseLockerUserId: null,
      session: { user: { id: 'user-1' } },
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: hojeISO, period_end: hojeISO }],
      coachPlanItems: [ITEM],
    });
  });
  afterEach(() => { mocks.locker = []; });

  it('sem treino do plano nesse dia, não há banner', () => {
    useAppStore.setState({ coachPlanItems: [] });
    render(<GymRegistration onClose={onClose} />);
    expect(screen.queryByRole('region', { name: 'Treino do plano' })).not.toBeInTheDocument();
  });

  it('um treino pendente: banner com o treino; "Usar o plano" preenche exercícios, objetivo e os kg da última vez', async () => {
    render(<GymRegistration onClose={onClose} />);
    expect(screen.getByRole('region', { name: 'Treino do plano' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));

    expect(screen.getByText(/A usar o plano/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Extensões de pernas')).toBeInTheDocument();
    // Os alvos são SUGESTÃO: vazios, com o alvo e o kg da última vez à vista.
    const reps = screen.getAllByLabelText(/Repetições da série/);
    expect(reps).toHaveLength(3);
    reps.forEach(r => { expect(r).toHaveValue(''); expect(r).toHaveAttribute('placeholder', '12'); });
    // O kg vem da última execução (Armário), que chega depois.
    await waitFor(() => screen.getAllByLabelText(/Peso da série/).forEach(w => expect(w).toHaveAttribute('placeholder', '40')));
    expect(screen.getByLabelText('Tempo (min), Bicicleta')).toHaveAttribute('placeholder', '20');
    expect(screen.getByText(/Os números do plano são sugestão/)).toBeInTheDocument();
    // Os exercícios vêm colapsados (#91): abre-se o da Extensões de pernas.
    fireEvent.click(screen.getByRole('button', { name: /^Extensões de pernas/, expanded: false }));
    // O objetivo do plano está na persiana «Como se faz» do exercício aberto.
    fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Extensões de pernas' }));
    expect(screen.getByTestId('howto-sheet')).toHaveTextContent('chegar às 12 sem falhar');
    fireEvent.click(within(screen.getByTestId('howto-sheet')).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByTestId('howto-sheet')).toBeNull());
    // "Marcar todas" confirma o exercício inteiro tal e qual.
    // No v2 está no ⋯ do exercício aberto.
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções, Extensões de pernas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todas as séries como feitas' }));
    // As três séries ficam feitas (linhas verdes) com o alvo e o kg da última vez.
    const feitas = screen.getAllByTestId('serie-feita');
    expect(feitas).toHaveLength(3);
    feitas.forEach(r => expect(r).toHaveTextContent('12 reps × 40 kg'));
    expect(screen.getByLabelText('Duração')).toHaveValue('45');
  });

  it('séries do plano por confirmar não se gravam como feitas; só as confirmadas contam', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    await waitFor(() => expect(screen.getAllByLabelText(/Peso da série/)[0]).toHaveAttribute('placeholder', '40'));
    // Fez 2 das 3 séries (o exercício vem colapsado: abre-se).
    fireEvent.click(screen.getByRole('button', { name: /^Extensões de pernas/, expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: /^Série 1 de Extensões de pernas feita$/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Série 2 de Extensões de pernas feita$/ }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body.sets).toEqual([
      { exercise_name: 'Extensões de pernas', set_index: 0, reps: 12, weight: 40 },
      { exercise_name: 'Extensões de pernas', set_index: 1, reps: 12, weight: 40 },
    ]);
  });

  it('gravar depois de "Usar o plano": liga o item com completion_source plano e manda o plan_block_index', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();

    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0]).toMatchObject({ id: 'item-1', payload: { status: 'concluido', completion_source: 'plano' } });
    const { body } = mocks.invoke.mock.calls[0][1];
    // A análise recebe o treino do plano e a origem, para comparar o planeado com o feito.
    expect(body).toMatchObject({ plan_item_id: 'item-1', completion_source: 'plano' });
    expect(body.exercises_meta).toEqual([
      { name: 'Extensões de pernas', goal: 'chegar às 12 sem falhar', block_type: 'forca', rep_unit: 'reps', plan_block_index: 0, goal_met: null },
      { name: 'Bicicleta', goal: 'Z2', block_type: 'cardio', plan_block_index: 1, goal_met: null },
    ]);
  });

  it('à mão e vazio, «Guardar treino» está inativo e diz porquê; com a duração, abre (8.ª crítica, P2)', () => {
    useAppStore.setState({ coachPlans: [], coachPlanItems: [] });
    render(<GymRegistration onClose={onClose} />);
    expect(screen.getByRole('button', { name: /Guardar treino/ })).toBeDisabled();
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent('Escreve um exercício, a duração ou uma nota.');
    escreverDuracao();
    expect(screen.getByRole('button', { name: /Guardar treino/ })).toBeEnabled();
  });

  it('"Treino livre": campos vazios, e gravar risca o item do dia como automático', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Treino livre' }));
    expect(screen.getByText(/Treino livre: conto-o como o treino do plano de hoje/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Nome do exercício')).not.toBeInTheDocument();
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();

    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0]).toMatchObject({ id: 'item-1', payload: { completion_source: 'auto' } });
  });

  it('sem escolher nada no banner, gravar também conta como automático', async () => {
    render(<GymRegistration onClose={onClose} />);
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0].payload.completion_source).toBe('auto');
    // O pedido à análise leva o mesmo item e a origem 'auto' — o treino livre reconhece-se lá.
    expect(mocks.invoke.mock.calls[0][1].body).toMatchObject({ plan_item_id: 'item-1', completion_source: 'auto' });
  });

  it('dois treinos no dia: escolhe-se qual, e é esse que se liga', async () => {
    const SEGUNDO = { ...ITEM, id: 'item-2', categories: ['Peito'], target_duration_min: 30, prescription: { blocks: [{ type: 'forca', name: 'Supino', sets: 4, reps: 8 }] } };
    useAppStore.setState({ coachPlanItems: [ITEM, SEGUNDO] });
    render(<GymRegistration onClose={onClose} />);
    const usar = screen.getAllByRole('button', { name: /^Usar o plano/ });
    expect(usar).toHaveLength(2);
    fireEvent.click(usar[1]);
    expect(screen.getByDisplayValue('Supino')).toBeInTheDocument();
    expect(screen.getAllByLabelText(/Repetições da série/)).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0]).toMatchObject({ id: 'item-2', payload: { completion_source: 'plano' } });
  });

  // #127: o plano dizia 50 min, o print 43 — gravaram-se os 50.
  const leitura = (duration_seconds) => ({ data: { preview: { exercises: [], metrics: { duration_seconds }, categories: [], class_types: [], session_name: '' }, readable: true }, error: null });
  const lerPrint = async (segundos = 2580) => {
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce(leitura(segundos));
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ler e preencher' })).not.toBeInTheDocument());
  };
  const duracaoGravada = async (chamadas = 2) => {
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(chamadas));
    return mocks.invoke.mock.calls[chamadas - 1][1].body.duration_seconds;
  };

  it.each([
    ['vindo de «Registar sessão»', () => useAppStore.setState({ planItemPrefill: ITEM }), () => {}],
    ['com «Usar o plano»', () => {}, () => fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }))],
  ])('#127: a duração do print substitui a do plano (%s)', async (_, antes, depois) => {
    antes();
    render(<GymRegistration onClose={onClose} />);
    depois();
    expect(document.getElementById('gr-duracao-ex-43m')).toHaveValue('45');
    await lerPrint();
    expect(await duracaoGravada()).toBe(2580);
  });

  it('#127: juntar outro print e voltar a ler atualiza a duração (a soma dos dois)', async () => {
    useAppStore.setState({ planItemPrefill: ITEM });
    render(<GymRegistration onClose={onClose} />);
    await lerPrint(948);
    await lerPrint(3257);
    expect(await duracaoGravada(3)).toBe(3257);
  });

  it('#127: um rascunho retomado continua a deixar o print substituir a duração do plano', async () => {
    useAppStore.setState({ planItemPrefill: ITEM });
    const { unmount } = render(<GymRegistration onClose={onClose} />);
    fireEvent.change(document.getElementById('gr-calorias-kcal'), { target: { value: '250' } });
    await act(async () => { await new Promise((r) => setTimeout(r, 900)); });
    unmount();
    useAppStore.setState({ planItemPrefill: ITEM });
    render(<GymRegistration onClose={onClose} />);
    expect(document.getElementById('gr-calorias-kcal')).toHaveValue('250');
    await lerPrint();
    expect(await duracaoGravada()).toBe(2580);
  });

  it('#127: a duração escrita à mão ganha à do print, mesmo igual à do plano', async () => {
    useAppStore.setState({ planItemPrefill: ITEM });
    render(<GymRegistration onClose={onClose} />);
    escreverDuracao('40');
    escreverDuracao('45');
    await lerPrint();
    expect(await duracaoGravada()).toBe(2700);
  });

  it('"Mudar" volta a mostrar a escolha', () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Treino livre' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mudar' }));
    expect(screen.getByRole('button', { name: /^Usar o plano/ })).toBeInTheDocument();
  });

  it('vindo de "Registar sessão": ligado, sem banner, com os exercícios do plano e source plano', async () => {
    useAppStore.setState({ planItemPrefill: ITEM });
    render(<GymRegistration onClose={onClose} />);
    expect(screen.queryByRole('region', { name: 'Treino do plano' })).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Extensões de pernas')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0]).toMatchObject({ id: 'item-1', payload: { completion_source: 'plano' } });
  });

  it('um item de um plano antigo (sem prescrição) segue como antes: grupos e duração, sem exercícios', () => {
    useAppStore.setState({ coachPlanItems: [{ ...ITEM, prescription: null }] });
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    expect(screen.getByLabelText('Duração')).toHaveValue('45');
    expect(screen.queryByLabelText('Nome do exercício')).not.toBeInTheDocument();
  });
});

/* 20.ª crítica, P2: o peso «6o» dava '' e voltava vazio depois de recarregar. */
describe('GymRegistration — o rascunho guarda os números que não se leem', () => {
  const KEY = 'ironcoach:u:user-1:treino-rascunho:nova';
  const onClose = vi.fn();
  beforeEach(() => { localStorage.removeItem(KEY); useAppStore.setState({ session: { user: { id: 'user-1' } }, profile: PROFILE, gymSessions: [], exerciseLocker: [] }); });
  afterEach(() => { localStorage.removeItem(KEY); useAppStore.setState({ session: null }); });

  it('o peso «6o» volta como estava escrito depois de recarregar; o que se lê, como sempre', async () => {
    const { unmount } = render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Supino' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText(/^Peso da série 1 \(kg\),/), { target: { value: '6o' } });
    await waitFor(() => expect(Object.values(JSON.parse(localStorage.getItem(KEY) || '{}').numberTexts || {})).toEqual(['6o']), { timeout: 2000 });
    unmount();
    render(<GymRegistration onClose={onClose} />);
    await waitFor(() => expect(screen.getByLabelText(/^Peso da série 1 \(kg\),/)).toHaveValue('6o'));
    expect(screen.getByLabelText(/^Repetições da série 1,/)).toHaveValue('12');
  });

  // 20.ª crítica, P2: a pergunta e a resposta à Carol desapareciam ao recarregar.
  it('as perguntas da Carol, as respostas e a nota da leitura voltam com o rascunho', async () => {
    // Os prints voltam do IndexedDB (a nota só se mostra com eles).
    const { draftMediaStore } = await import('../../utils/draftMediaPersistence');
    const foto = { dataUrl: 'data:image/jpeg;base64,AAAA', url: 'data:image/jpeg;base64,AAAA', name: 'a.jpg', mime: 'image/jpeg' };
    const spy = vi.spyOn(draftMediaStore, 'load').mockImplementation(async (k) => (String(k).endsWith('::photos') ? [foto] : undefined));
    onTestFinished(() => spy.mockRestore());
    localStorage.setItem(KEY, JSON.stringify({ name: 'Peito', ...{ printQuestions: [{ id: 'q1', question: 'Foi em passadeira?', options: ['Sim', 'Não'], assumed: 'Não' }], printAnswers: { q1: { picked: 'Sim' } }, readNote: { text: 'Li 3 valores. Revê-os.', tone: 'ok' } } }));
    render(<GymRegistration onClose={onClose} />);
    await waitFor(() => expect(screen.getByTestId('carol-question-q1')).toHaveTextContent('Foi em passadeira?'));
    expect(within(screen.getByTestId('carol-question-q1')).getByRole('button', { name: 'Sim' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(screen.getByText('Li 3 valores. Revê-os.')).toBeInTheDocument());
  });
});

/* Revisão da 9.ª crítica: «Registar» num treino do plano abre ESSE treino, e guardar leva ao Calendário. */
describe('GymRegistration — «Registar» a partir do plano', () => {
  const hojeISO = todayISO();
  const ITEM = { id: 'item-hoje', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente', categories: ['Peito'] };
  const LIVRE = 'ironcoach:u:user-1:treino-rascunho:nova';
  beforeEach(() => {
    localStorage.clear();
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { id: 's-nova' }, sets: [] }, error: null });
    mocks.updatePlanItem.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    useAppStore.setState({
      session: { user: { id: 'user-1' } }, profile: PROFILE, gymSessions: [], exerciseLocker: [],
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-01-01', period_end: hojeISO }],
      coachPlanItems: [ITEM], planItemPrefill: ITEM, openCreationMode: 'workout', editingRaceId: null, navGuard: null,
      activeTab: 'dashboard', runRegistrationReturn: { openCreationMode: 'plano', editingRaceId: null },
    });
  });
  afterEach(() => { localStorage.clear(); useAppStore.setState({ session: null, openCreationMode: null, runRegistrationReturn: null, planItemPrefill: null, coachPlanItems: [], coachPlans: [], activeTab: 'dashboard', newlyCreatedRecord: null, pendingCalendarDate: null }); });

  it('com um rascunho livre de outro dia: grava a data e o item tocado, e o rascunho fica guardado', async () => {
    const antigo = JSON.stringify({ name: 'Antigo', date: '2026-01-05', durationStr: '30', planChoice: null });
    localStorage.setItem(LIVRE, antigo);
    render(<GymRegistration onClose={(o) => useAppStore.getState().closeCreationV2(o)} />);
    expect(screen.queryByDisplayValue('Antigo')).toBeNull();
    escreverDuracao('45');
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.invoke.mock.calls[0][1].body.date).toBe(hojeISO);
    expect(mocks.updates[0]).toMatchObject({ id: 'item-hoje', payload: { completion_source: 'plano' } });
    await dispensarConfirmacao();
    // Guardar leva ao Calendário, com a confirmação; O plano não volta por cima.
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    expect(useAppStore.getState()).toMatchObject({ openCreationMode: null, pendingCalendarDate: hojeISO, newlyCreatedRecord: { type: 'gym' } });
    expect(localStorage.getItem(LIVRE)).toBe(antigo);
    expect(localStorage.getItem(`${LIVRE}:item-hoje`)).toBeNull();
  });

  it('o rascunho do mesmo treino retoma-se, na chave dele ou na livre', () => {
    localStorage.setItem(`${LIVRE}:item-hoje`, JSON.stringify({ name: 'Meio feito', date: hojeISO, planChoice: { id: 'item-hoje', mode: 'plano' } }));
    const { unmount } = render(<GymRegistration onClose={() => {}} />);
    expect(screen.getByDisplayValue('Meio feito')).toBeInTheDocument();
    unmount();
    localStorage.clear();
    localStorage.setItem(LIVRE, JSON.stringify({ name: 'Escolhido', date: hojeISO, planChoice: { id: 'item-hoje', mode: 'plano' } }));
    useAppStore.setState({ planItemPrefill: ITEM });
    render(<GymRegistration onClose={() => {}} />);
    expect(screen.getByDisplayValue('Escolhido')).toBeInTheDocument();
  });

  it('fechar sem guardar volta a O plano', () => {
    render(<GymRegistration onClose={(o) => useAppStore.getState().closeCreationV2(o)} />);
    fireEvent.click(screen.getByRole('button', { name: /^(Fechar|Voltar)/ }));
    expect(useAppStore.getState()).toMatchObject({ openCreationMode: 'plano', activeTab: 'dashboard' });
  });
});

describe('GymRegistration — a escolha do plano e a data (revisão pré-deploy)', () => {
  const onClose = vi.fn();
  const hojeISO = todayISO();
  const ITEM = { id: 'item-1', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente', categories: ['Peito'], prescription: { blocks: [{ type: 'forca', name: 'Supino', sets: 3, reps: 8 }] } };

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { id: 's' }, sets: [] }, error: null });
    mocks.updatePlanItem.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({
      profile: PROFILE, gymSessions: [], planItemPrefill: null, session: { user: { id: 'user-1' } },
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: hojeISO, period_end: hojeISO }],
      coachPlanItems: [ITEM],
    });
  });

  it('mudar a data depois de "Usar o plano" desfaz a escolha — o item de hoje não fica ligado a outro dia', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    const ontem = new Date(Date.parse(hojeISO + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
    fireEvent.change(screen.getByLabelText('Data do treino'), { target: { value: ontem } });
    expect(screen.queryByRole('region', { name: 'Treino do plano' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body.plan_item_id).toBeUndefined();
    expect(mocks.updates).toHaveLength(0);
  });

  it('a escolha do plano sobrevive a recarregar a app (rascunho)', async () => {
    const { unmount } = render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    await new Promise(r => setTimeout(r, 700));
    unmount();
    render(<GymRegistration onClose={onClose} />);
    expect(screen.getByText(/A usar o plano/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0].payload.completion_source).toBe('plano');
  });
});

describe('GymRegistration — ronda 3 da revisão pré-deploy (N1–N4, N2, N10)', () => {
  const onClose = vi.fn();
  const hojeISO = todayISO();
  const ontemISO = new Date(Date.parse(hojeISO + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  const RX = { blocks: [{ type: 'forca', name: 'Prensa', sets: 3, reps: 12 }] };
  const item = (over = {}) => ({ id: 'item-1', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente', categories: ['Pernas'], prescription: RX, ...over });

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { id: 's' }, sets: [] }, error: null });
    mocks.updatePlanItem.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    mocks.locker = [{ id: 'l', name: 'Prensa', name_key: 'prensa', category: 'Pernas', block_type: 'forca', last_weight: 100, last_reps: 10 }];
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({
      profile: PROFILE, gymSessions: [], planItemPrefill: null, exerciseLocker: [], exerciseLockerUserId: null,
      session: { user: { id: 'user-1' } },
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: ontemISO, period_end: hojeISO }],
      coachPlanItems: [item()],
    });
  });
  afterEach(() => { mocks.locker = []; });

  it('N2: gravar com séries do plano por confirmar pergunta; "Marcar todas" grava o plano com o kg da última vez', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    await waitFor(() => expect(screen.getAllByLabelText(/Peso da série/)[0]).toHaveAttribute('placeholder', '100'));
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    expect(screen.getByRole('alertdialog', { name: 'Há séries do plano por confirmar' })).toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todas como feitas e guardar' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body.sets.map(r => [r.reps, r.weight])).toEqual([[12, 100], [12, 100], [12, 100]]);
  });

  it('N2: "Voltar" fecha o aviso sem gravar', () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('N10: numa série do plano com as reps escritas e o kg em branco, grava-se o kg que estava à vista', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    await waitFor(() => expect(screen.getAllByLabelText(/Peso da série/)[0]).toHaveAttribute('placeholder', '100'));
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body.sets).toEqual([{ exercise_name: 'Prensa', set_index: 0, reps: 10, weight: 100 }]);
  });

  it('N1: vindo de "Registar sessão", mudar a data mantém a ligação ao item (o treino passou para outro dia)', async () => {
    useAppStore.setState({ planItemPrefill: item({ planned_date: ontemISO }), coachPlanItems: [item({ planned_date: ontemISO })] });
    render(<GymRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Data do treino'), { target: { value: hojeISO } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0]).toMatchObject({ id: 'item-1', payload: { completion_source: 'plano', actual_date: hojeISO } });
    expect(mocks.invoke.mock.calls[0][1].body).toMatchObject({ plan_item_id: 'item-1', completion_source: 'plano' });
  });

  it('N3: um rascunho que aponta para um item entretanto cancelado não o reabre nem o conclui', async () => {
    const { unmount } = render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    await new Promise(r => setTimeout(r, 700));
    unmount();
    useAppStore.setState({ coachPlanItems: [item({ status: 'cancelado' })] });
    render(<GymRegistration onClose={onClose} />);
    expect(screen.queryByText(/A usar o plano/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    gravarSoConfirmadasSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body.plan_item_id).toBeUndefined();
    expect(mocks.updates).toHaveLength(0);
  });

  it('N4: um rascunho de ontem guarda a escolha do plano de ontem ao reabrir', async () => {
    useAppStore.setState({ coachPlanItems: [item({ planned_date: ontemISO })] });
    const { unmount } = render(<GymRegistration onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Data do treino'), { target: { value: ontemISO } });
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    await new Promise(r => setTimeout(r, 700));
    unmount();
    render(<GymRegistration onClose={onClose} />);
    expect(screen.getByLabelText('Data do treino')).toHaveValue(ontemISO);
    expect(screen.getByText(/A usar o plano/)).toBeInTheDocument();
  });
});

describe('GymRegistration — revisão final (B1, M1)', () => {
  const onClose = vi.fn();
  const hojeISO = todayISO();
  const ITEM = { id: 'item-1', plan_id: 'p1', planned_date: hojeISO, kind: 'ginasio', status: 'pendente', categories: ['Pernas'], prescription: { blocks: [{ type: 'forca', name: 'Prensa', sets: 3, reps: 12 }] } };

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { id: 's' }, sets: [] }, error: null });
    mocks.updatePlanItem.mockReset().mockResolvedValue({ error: null });
    mocks.updates.length = 0;
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({
      profile: PROFILE, gymSessions: [], planItemPrefill: null, session: { user: { id: 'user-1' } },
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: hojeISO, period_end: hojeISO }],
      coachPlanItems: [ITEM],
    });
  });

  it('B1: com prints não há aviso — as séries por confirmar não vão no pedido e a leitura dos prints conta', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const { body } = mocks.invoke.mock.calls[0][1];
    expect(body.images).toEqual(['AAA']);
    expect(body.sets).toEqual([]);
    expect(body.plan_blocks).toEqual([{ name: 'Prensa', type: 'forca' }]);
  });

  it('M1: Escape fecha o aviso sem gravar', () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Usar o plano/ }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

describe('GymRegistration — bugs de 2026-10-29/31', () => {
  const onClose = vi.fn();
  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { id: 'sess-1' }, sets: [] }, error: null });
    useAppStore.setState({ profile: PROFILE, gymSessions: [], exerciseLocker: [], planItemPrefill: null });
  });

  it('#105: com exercícios por terminar, gravar pergunta; «Cancelar» não grava, «Gravar assim» grava', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '10' } });
    // Por terminar é uma série vazia (20.ª crítica, P2): a segunda fica por preencher.
    fireEvent.click(screen.getByTestId('exed-add-set'));
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    expect(screen.getByTestId('gr-unfinished-dialog')).toHaveTextContent('Prensa');
    fireEvent.click(screen.getByRole('button', { name: /Cancelar e continuar/ }));
    expect(screen.queryByTestId('gr-unfinished-dialog')).not.toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar assim' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
  });

  // 20.ª crítica, P2: quem regista depois do treino escreve os valores sem tocar no ✓ e via sempre o aviso.
  it('#105: séries com valores, sem ✓, gravam sem perguntar', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    expect(screen.queryByTestId('gr-unfinished-dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
  });

  it('#105: com todas as séries feitas, grava sem perguntar', async () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /^Série 1 de Prensa feita$/ }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    expect(screen.queryByTestId('gr-unfinished-dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
  });

  it('#107: o RPE escolhido fica marcado (aria-pressed) e dito por extenso', () => {
    render(<GymRegistration onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '7' }));
    expect(screen.getByRole('button', { name: '7' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Escolheste 7/)).toBeInTheDocument();
  });

  /* #120: a criar, os prints são o passo 1 (à cabeça, como na Nova corrida); depois «Que treino
     foi», os exercícios e «Como correu» (passo 4). */
  it('#120: os prints são o passo 1, antes de «Que treino foi»', () => {
    render(<GymRegistration onClose={onClose} />);
    const titulos = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent);
    expect(titulos).toEqual(['Prints da sessão', 'Que treino foi', 'Exercícios', 'Como correu']);
    const passo = (titulo) => screen.getByRole('heading', { level: 2, name: titulo }).parentElement.textContent;
    expect(passo('Prints da sessão')).toMatch(/^1/);
    expect(passo('Como correu')).toMatch(/^4/);
  });
});

describe('GymRegistration — #106: as perguntas da leitura seguem com o registo', () => {
  const onClose = vi.fn();
  const Q = { id: 'q1', kind: 'contexto', topic: 'máquina', item_name: 'Leg press', question: 'A leg press era a 45°?', options: ['Sim', 'Não'], assumed: 'Sim', impact_kcal: 0, impact_protein_g: 0, answer: null, answered_at: null };
  const Q2 = { ...Q, id: 'q2', question: 'Foi até à falha?', assumed: 'Não' };
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, gymSessions: [], exerciseLocker: [], planItemPrefill: null });
  });

  it('a leitura mostra as perguntas; gravar manda carol_questions com a resposta (ou null)', async () => {
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { exercises: [], metrics: {}, categories: [], class_types: [], session_name: '' }, readable: true, questions: [Q, Q2] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    expect(await screen.findByTestId('carol-question-q1')).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('carol-question-q1')).getByRole('button', { name: 'Não' }));
    mocks.invoke.mockResolvedValueOnce({ data: { session: { id: 'sess-1' }, sets: [] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const sent = mocks.invoke.mock.calls[1][1].body.carol_questions;
    expect(sent.map(q => [q.id, q.answer])).toEqual([['q1', 'Não'], ['q2', null]]);
    expect(sent[0].answered_at).toBeTruthy();
    expect(sent[1].answered_at).toBeNull();
  });

  /* Revisão da ligação ao plano, 3: «Ler outra vez» que falha (429, rede) mantém a pergunta e a resposta, como nas
     refeições; gravar manda a resposta. */
  it.each([
    ['rede', { data: null, error: 'x', status: 500 }],
    ['429', { data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 }],
  ])('reler que falha (%s): a pergunta e a resposta ficam e seguem ao gravar', async (_n, falha) => {
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { exercises: [], metrics: {}, categories: [], class_types: [], session_name: '' }, readable: true, questions: [Q] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    fireEvent.click(within(await screen.findByTestId('carol-question-q1')).getByRole('button', { name: 'Não' }));
    mocks.invoke.mockResolvedValueOnce(falha);
    fireEvent.click(screen.getByRole('button', { name: 'Ler outra vez' }));
    await waitFor(() => expect(screen.getByText(/Fica a leitura de antes\./)).toBeInTheDocument());
    expect(within(screen.getByTestId('carol-question-q1')).getByRole('button', { name: 'Não' })).toHaveAttribute('aria-pressed', 'true');
    mocks.invoke.mockResolvedValueOnce({ data: { session: { id: 'sess-1' }, sets: [] }, error: null });
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3));
    expect(mocks.invoke.mock.calls[2][1].body.carol_questions.map(q => [q.id, q.answer])).toEqual([['q1', 'Não']]);
  });
  it('reler que corre bem e traz a mesma pergunta: a resposta fica; uma pergunta nova vem sem resposta', async () => {
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto({ ler: false });
    const vazio = { exercises: [], metrics: {}, categories: [], class_types: [], session_name: '' };
    mocks.invoke.mockResolvedValueOnce({ data: { preview: vazio, readable: true, questions: [Q] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    fireEvent.click(within(await screen.findByTestId('carol-question-q1')).getByRole('button', { name: 'Não' }));
    mocks.invoke.mockResolvedValueOnce({ data: { preview: vazio, readable: true, questions: [Q, Q2] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler outra vez' }));
    expect(await screen.findByTestId('carol-question-q2')).toBeInTheDocument();
    expect(within(screen.getByTestId('carol-question-q1')).getByRole('button', { name: 'Não' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByTestId('carol-question-q2')).getByRole('button', { name: 'Não' })).not.toHaveAttribute('aria-pressed', 'true');
  });

  // 20.ª crítica, P2: uma leitura que não preenche nada não marcava o formulário, e responder também
  // não: o rascunho não se gravava e a resposta perdia-se ao recarregar.
  it('responder à Carol grava o rascunho com a pergunta e a resposta', async () => {
    const KEY = 'ironcoach:u:user-1:treino-rascunho:nova';
    localStorage.removeItem(KEY);
    onTestFinished(() => localStorage.removeItem(KEY));
    useAppStore.setState({ session: { user: { id: 'user-1' } } });
    onTestFinished(() => useAppStore.setState({ session: null }));
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { exercises: [], metrics: {}, categories: [], class_types: [], session_name: '' }, readable: true, questions: [Q] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    expect(await screen.findByTestId('carol-question-q1')).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('carol-question-q1')).getByRole('button', { name: 'Não' }));
    await waitFor(() => {
      const d = JSON.parse(localStorage.getItem(KEY) || '{}');
      expect(d.printQuestions?.map((q) => q.id)).toEqual(['q1']);
      expect(d.printAnswers).toEqual({ q1: { picked: 'Não' } });
    }, { timeout: 2000 });
  });

  it('sem perguntas na leitura, o pedido não leva carol_questions (como antes)', async () => {
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { exercises: [], metrics: {}, categories: [], class_types: [], session_name: '' }, readable: true }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Guardar treino/i })).toBeInTheDocument());
    mocks.invoke.mockResolvedValueOnce({ data: { session: { id: 'sess-1' }, sets: [] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body).not.toHaveProperty('carol_questions');
  });
});

describe('GymRegistration — #106: trocar um print volta a pedir a leitura', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, gymSessions: [], exerciseLocker: [], planItemPrefill: null });
  });

  it('tirar o print lido e juntar outro (mesma contagem) volta a pedir «Ler e preencher»', async () => {
    render(<GymRegistration onClose={vi.fn()} />);
    await selectPhoto(); // lido (leitura falhada simulada): o Analisar abre-se
    expect(screen.getByRole('button', { name: /Guardar treino/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await selectPhoto({ ler: false });
    expect(screen.getByRole('button', { name: 'Ler e preencher' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Guardar treino/i })).toBeDisabled();
  });
  /* Bloco C, o bloco dos prints igual nos registos: lidos, o botão diz «Ler outra vez», como nas refeições. */
  it('lidos os prints, o botão diz «Ler outra vez»; uma leitura falhada continua «Ler e preencher»', async () => {
    render(<GymRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { exercises: [], metrics: {}, categories: [], class_types: [], session_name: '' }, readable: true, questions: [] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    expect(await screen.findByRole('button', { name: 'Ler outra vez' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await selectPhoto();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ler e preencher' })).toBeInTheDocument());
  });
});

describe('GymRegistration — #106: as perguntas são dos prints que estão lá', () => {
  const Q = { id: 'q1', kind: 'contexto', topic: 'máquina', item_name: null, question: 'Era a prensa a 45°?', options: ['Sim', 'Não'], assumed: 'Sim', impact_kcal: 0, impact_protein_g: 0, answer: null, answered_at: null };
  const lerComPergunta = async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { exercises: [], metrics: {}, categories: [], class_types: [], session_name: '' }, readable: true, questions: [Q] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    fireEvent.click(within(await screen.findByTestId('carol-question-q1')).getByRole('button', { name: 'Não' }));
  };
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, gymSessions: [], exerciseLocker: [], planItemPrefill: null });
  });

  it('trocar de print e a releitura falhar: as perguntas antigas saem e não vão no pedido', async () => {
    render(<GymRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    await lerComPergunta();
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    expect(screen.queryByTestId('carol-question-q1')).not.toBeInTheDocument();
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'O Coach está ocupado.' });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await screen.findByText('O Coach está ocupado.');
    mocks.invoke.mockResolvedValueOnce({ data: { session: { id: 'sess-1' }, sets: [] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3));
    expect(mocks.invoke.mock.calls[2][1].body).not.toHaveProperty('carol_questions');
  });

  it('ler e depois tirar todos os prints: gravar não manda carol_questions', async () => {
    render(<GymRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    await lerComPergunta();
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
    mocks.invoke.mockResolvedValueOnce({ data: { session: { id: 'sess-1' }, sets: [] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body).not.toHaveProperty('carol_questions');
  });
});

/* Idempotência (2026-11-01): a 31-10 o mesmo treino ficou gravado 4 vezes — a resposta não chegou e
   cada tentativa era um pedido novo. Um client_request_id por formulário novo, igual em todas as
   tentativas; o servidor devolve o que já tinha gravado (replayed). */
describe('GymRegistration — client_request_id (idempotência)', () => {
  const onClose = vi.fn();
  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, gymSessions: [] });
  });
  const preencherEGravar = () => {
    fireEvent.change(screen.getByLabelText('Duração'), { target: { value: '50:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/i }));
    gravarAssimSeHouver();
  };

  it('um timeout diz que tentar outra vez não duplica, e a 2.ª tentativa leva o mesmo id', async () => {
    mocks.invoke
      .mockResolvedValueOnce({ data: null, error: 'A operação demorou demasiado tempo a responder (timeout).', isTimeout: true })
      .mockResolvedValueOnce({ data: { session: { id: 'sess-x' }, sets: [] }, error: null });
    render(<GymRegistration onClose={onClose} />);
    preencherEGravar();
    expect(await screen.findByText(/tentar outra vez não o repete/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }));
    gravarAssimSeHouver();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const [a, b] = mocks.invoke.mock.calls.map((c) => c[1].body.client_request_id);
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(b).toBe(a);
  });

  // 20.ª crítica, P1 5a: «Tentar de novo» ficava preso ao formulário da falha; uma escolha por botão depois dela perdia-se.
  it('«Tentar de novo» envia o formulário de agora: o esforço escolhido depois da falha vai', async () => {
    mocks.invoke
      .mockResolvedValueOnce({ data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, status: null })
      .mockResolvedValueOnce({ data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, status: null });
    render(<GymRegistration onClose={onClose} />);
    preencherEGravar();
    await screen.findByText(/^A ligação falhou\./);
    expect(mocks.invoke.mock.calls[0][1].body.exertion).toBeNull();
    fireEvent.click(within(screen.getByTestId('gr-effort')).getByRole('button', { name: '7' }));
    fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body.exertion).toBe(7);
    expect(mocks.invoke.mock.calls[1][1].body.client_request_id).toBe(mocks.invoke.mock.calls[0][1].body.client_request_id);
  });

  // 20.ª crítica, P1 5b: a 1.ª tentativa gravou e a resposta perdeu-se; a 2.ª, com o esforço mudado, vinha
  // «replayed» e o esforço novo perdia-se. Agora reenvia-se o corpo de agora, com o id e resend.
  it('«Tentar de novo» com o esforço mudado e a resposta repetida: reenvia com session_id e resend', async () => {
    mocks.invoke
      .mockResolvedValueOnce({ data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, status: null })
      .mockResolvedValueOnce({ data: { session: { id: 'sess-r', date: '2026-10-31' }, sets: [], replayed: true }, error: null })
      .mockResolvedValueOnce({ data: { session: { id: 'sess-r', date: '2026-10-31', exertion: 7 }, sets: [] }, error: null });
    render(<GymRegistration onClose={onClose} />);
    preencherEGravar();
    await screen.findByText(/^A ligação falhou\./);
    fireEvent.click(within(screen.getByTestId('gr-effort')).getByRole('button', { name: '7' }));
    fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3));
    const reenvio = mocks.invoke.mock.calls[2][1].body;
    expect(reenvio).toMatchObject({ resend: true, session_id: 'sess-r', exertion: 7, mode: 'manual' });
    await waitFor(() => expect(useAppStore.getState().gymSessions.find((s) => s.id === 'sess-r')?.exertion).toBe(7));
  });

  it('replayed: true conta como sucesso e não aparece duas vezes no store', async () => {
    useAppStore.setState({ gymSessions: [{ id: 'sess-x', date: '2026-10-31' }] });
    mocks.invoke.mockResolvedValue({ data: { session: { id: 'sess-x', date: '2026-10-31' }, sets: [], replayed: true }, error: null });
    render(<GymRegistration onClose={onClose} />);
    preencherEGravar();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(useAppStore.getState().gymSessions.filter((s) => s.id === 'sess-x')).toHaveLength(1));
  });

  it('a leitura dos prints (preview) não leva o id', async () => {
    mocks.invoke.mockResolvedValue({ data: { preview: { exercises: [], metrics: {}, categories: [], class_types: [], session_name: '' }, readable: true }, error: null });
    render(<GymRegistration onClose={onClose} />);
    await selectPhoto({ ler: false });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    expect(mocks.invoke.mock.calls[0][1].body.mode).toBe('preview');
    expect(mocks.invoke.mock.calls[0][1].body).not.toHaveProperty('client_request_id');
  });
});

/* Revisão do bloco A, 2 (já existia em master): lia um print errado, tirava-o, lia o certo e ficavam os
   exercícios e os valores dos dois. */
describe('GymRegistration — o print trocado', () => {
  const pv = (exercises, metrics = {}) => ({ data: { preview: { session_name: null, categories: [], class_types: [], metrics, exercises }, readable: true }, error: null });
  const ex = (name, reps) => ({ name, type: 'forca', plan_block_index: null, sets: [{ reps, weight: 40, duration_seconds: null, distance_km: null, laps: null }] });
  const juntar = async (n) => {
    await fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File([`p${n}`], `p${n}.jpg`, { type: 'image/jpeg' })] } });
    await screen.findByAltText(`Print ${n}`);
  };
  const ler = async (vezes) => {
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(vezes));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  };
  const nomes = () => [...document.querySelectorAll('input[id^="gs-name-"]')].map((i) => i.value);
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, gymSessions: [] }); });

  it('tirar o print errado larga os exercícios dele; o certo entra sozinho', async () => {
    mocks.invoke.mockResolvedValueOnce(pv([ex('Remada', 8)], { avg_hr: 160 })).mockResolvedValueOnce(pv([ex('Prensa', 10)]));
    render(<GymRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    expect(nomes()).toEqual(['Remada']);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(nomes()).toEqual([]));
    await juntar(1);
    await ler(2);
    expect(nomes()).toEqual(['Prensa']);
    expect(screen.queryByText(/já tens esses exercícios/)).toBeNull();
  });

  /* Revisão do bloco A, print trocado, extra: tirar o print errado que tinha substituído a duração do plano
     deixava-a vazia; volta ao alvo. */
  it('tirar o print que substituiu a duração do plano: a duração volta ao alvo', async () => {
    const hojeISO = new Date().toISOString().slice(0, 10);
    useAppStore.setState({ planItemPrefill: { id: 'it-dur', kind: 'ginasio', planned_date: hojeISO, target_duration_min: 50, prescription: null } });
    mocks.invoke.mockResolvedValueOnce(pv([ex('Remada', 8)], { duration_seconds: 3600 }));
    render(<GymRegistration onClose={vi.fn()} />);
    const dur = () => document.querySelector('input[id^="gr-duracao"]')?.value;
    await juntar(1);
    await ler(1);
    expect(dur()).not.toBe('50');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(dur()).toBe('50'));
    useAppStore.setState({ planItemPrefill: null });
  });

  /* Bloco C da 20.ª: «Anular» também ao tirar um print, como na avaliação. */
  it('tirar o print lido e «Anular»: o print volta, com o exercício e a FC que vieram dele', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke.mockResolvedValueOnce(pv([ex('Remada', 8)], { avg_hr: 160 }));
    render(<ToastProvider><GymRegistration onClose={vi.fn()} /></ToastProvider>);
    const fc = () => document.getElementById('gr-fc-media-bpm')?.value ?? '';
    await juntar(1);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(nomes()).toEqual([]));
    expect(await screen.findByText('Print removido.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    await screen.findByAltText('Print 1');
    await waitFor(() => expect(nomes()).toEqual(['Remada']));
    expect(fc()).toBe('160');
    expect(screen.getByRole('button', { name: 'Ler outra vez' })).toBeInTheDocument();
  });

  /* Revisão de 7674f3f8 (bloqueava): começar outra leitura tira o «Anular»; a leitura nova fica. */
  it('o caminho contrário: com outra leitura entretanto, o «Anular» já não está e ficam os exercícios da nova', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke.mockResolvedValueOnce(pv([ex('Remada', 8)])).mockResolvedValueOnce(pv([ex('Prensa', 10)]));
    render(<ToastProvider><GymRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await juntar(2);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await ler(2);
    expect(nomes()).toEqual(['Prensa']);
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Remover print \d$/ })).toHaveLength(1);
  });

  /* Revisão do bloco A, print trocado, extra: «Seguir sem os prints» tirava os prints e deixava o exercício e a
     FC que só tinham vindo deles. O «Anular» devolve tudo. */
  it('«Seguir sem os prints» tira também o exercício e a FC lidos; o «Anular» devolve-os', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke.mockResolvedValueOnce(pv([ex('Remada', 8)], { avg_hr: 160 }))
      .mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<ToastProvider><GymRegistration onClose={vi.fn()} /></ToastProvider>);
    const fc = () => document.getElementById('gr-fc-media-bpm')?.value ?? '';
    await juntar(1);
    await ler(1);
    escreverDuracao();
    expect(nomes()).toEqual(['Remada']);
    expect(fc()).toBe('160');
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));
    gravarAssimSeHouver();
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir sem os prints' }));
    await waitFor(() => expect(nomes()).toEqual([]));
    expect(fc()).toBe('');
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(nomes()).toEqual(['Remada']));
    expect(fc()).toBe('160');
  });

  /* Revisão do bloco A, print trocado, 2.ª ronda: o «Anular» repunha o formulário inteiro de antes e apagava o que
     ele escreveu entretanto. Devolve só o que saiu e continua como ficou. */
  it('o «Anular» do «Seguir sem os prints» não apaga o que ele escreveu entretanto', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke.mockResolvedValueOnce(pv([ex('Remada', 8)], { avg_hr: 160 }))
      .mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<ToastProvider><GymRegistration onClose={vi.fn()} /></ToastProvider>);
    const fc = () => document.getElementById('gr-fc-media-bpm')?.value ?? '';
    await juntar(1);
    await ler(1);
    escreverDuracao();
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));
    gravarAssimSeHouver();
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir sem os prints' }));
    await waitFor(() => expect(nomes()).toEqual([]));
    // Entretanto escreve a FC máxima e a média à mão.
    fireEvent.change(document.getElementById('gr-fc-maxima-bpm') || document.getElementById('gr-fc-max-bpm'), { target: { value: '181' } });
    fireEvent.change(document.getElementById('gr-fc-media-bpm'), { target: { value: '155' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(nomes()).toEqual(['Remada']));
    expect(fc()).toBe('155');
    expect((document.getElementById('gr-fc-maxima-bpm') || document.getElementById('gr-fc-max-bpm')).value).toBe('181');
  });

  /* 2.ª ronda: trocar de treino do plano passa a duração que estava no alvo para o alvo novo; a escrita fica. */
  it('trocar de treino do plano: a duração no alvo passa para o novo; «Mudar» tira-a', () => {
    const hojeISO = new Date().toISOString().slice(0, 10);
    const it1 = { id: 'g1', plan_id: 'pg', kind: 'ginasio', planned_date: hojeISO, status: 'pendente', title: 'Força A', target_duration_min: 50, prescription: null };
    const it2 = { ...it1, id: 'g2', title: 'Força B', target_duration_min: 35 };
    useAppStore.setState({ coachPlans: [{ id: 'pg', status: 'aceite' }], coachPlanItems: [it1, it2] });
    render(<GymRegistration onClose={vi.fn()} />);
    const dur = () => document.querySelector('input[id^="gr-duracao"]')?.value;
    const region = () => screen.getByRole('region', { name: /Treino do plano/ });
    fireEvent.click(within(region()).getAllByRole('button', { name: /^Usar o plano/ })[0]);
    if (!dur()) fireEvent.click(screen.getByRole('button', { name: /Preencher à mão|Escrever à mão/ }));
    expect(dur()).toBe('50');
    fireEvent.click(within(region()).getByRole('button', { name: 'Mudar' }));
    expect(dur()).toBe('');
    fireEvent.click(within(region()).getAllByRole('button', { name: /^Usar o plano/ })[1]);
    expect(dur()).toBe('35');
    useAppStore.setState({ coachPlans: [], coachPlanItems: [] });
  });

  it('o caminho contrário: «Seguir sem os prints» deixa o que ele escreveu', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke.mockResolvedValueOnce(pv([ex('Remada', 8)], { avg_hr: 160 }))
      .mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<ToastProvider><GymRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    escreverDuracao();
    fireEvent.change(document.getElementById('gr-fc-media-bpm'), { target: { value: '158' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar treino/ }));
    gravarAssimSeHouver();
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir sem os prints' }));
    await waitFor(() => expect(nomes()).toEqual([]));
    expect(document.getElementById('gr-fc-media-bpm').value).toBe('158');
  });

  it('o caminho contrário: o exercício que ele mexeu fica ao tirar o print', async () => {
    mocks.invoke.mockResolvedValueOnce(pv([ex('Remada', 8)]));
    render(<GymRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(nomes()).toEqual(['Remada']);
    expect(screen.getByLabelText(/^Repetições da série 1,/)).toHaveValue('9');
  });
});

/* A análise ao guardar, numa edição (regra 3): com nova análise da Carol, a folha mostra-a; uma edição que não
   passa pela Carol fica com a confirmação de hoje. */
describe('GymRegistration — a análise ao guardar, a editar', () => {
  const SESS = { id: 'sess-a', date: '2026-01-05', kind: 'forca', name: 'Pernas', categories: ['Pernas'], notes: 'nota', duration_seconds: 3000, coach_notes: 'A análise antiga.', workout_session_sets: [] };
  beforeEach(() => {
    localStorage.clear();
    act(() => setDesignV2(true));
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { ...SESS, notes: 'nota nova', coach_notes: 'A análise nova.' }, sets: [] }, error: null });
    mocks.updateSession.mockReset().mockResolvedValue({ error: null });
    useAppStore.setState({ profile: PROFILE, gymSessions: [SESS], loadInitialData: vi.fn().mockResolvedValue(), newlyCreatedRecord: null, activeTab: 'ginasio', navGuard: null });
  });
  afterEach(() => { act(() => setDesignV2(false)); useAppStore.setState({ newlyCreatedRecord: null }); });

  it('com nova análise (mudaram as observações): sem o visto, a folha leva a análise nova e «Treino reanalisado pela Carol»', async () => {
    render(<GymRegistration onClose={vi.fn()} sessionIdToEdit="sess-a" />);
    fireEvent.change(screen.getByDisplayValue('nota'), { target: { value: 'nota nova' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord).toMatchObject({ analysis: true, label: 'Treino reanalisado pela Carol', record: { coach_notes: 'A análise nova.' } }));
    expect(screen.queryByTestId('record-confirmation-close')).toBeNull();
  });

  /* Revisão da análise ao guardar, 5: a Carol falhou e o servidor devolve a análise antiga. Não houve reanálise. */
  it('com a Carol a falhar (veio a análise de antes): «Treino atualizado», a confirmação de hoje, sem folha', async () => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { session: { ...SESS, notes: 'nota nova' }, sets: [] }, error: null });
    render(<GymRegistration onClose={vi.fn()} sessionIdToEdit="sess-a" />);
    fireEvent.change(screen.getByDisplayValue('nota'), { target: { value: 'nota nova' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    expect(document.body.textContent).toContain('Treino atualizado');
    expect(document.body.textContent).not.toContain('reanalisado');
    await dispensarConfirmacao();
    expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
  });

  it('sem passar pela Carol (só o nome): a confirmação de hoje, sem folha', async () => {
    render(<GymRegistration onClose={vi.fn()} sessionIdToEdit="sess-a" />);
    fireEvent.change(screen.getByDisplayValue('Pernas'), { target: { value: 'Pernas A' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    await dispensarConfirmacao();
    expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
  });
});

/* Bloco C, revisão, 1 a 4: o «Anular» de um print tirado, no ginásio. */
describe('GymRegistration — o «Anular» dos prints tirados', () => {
  const T = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const LIMITE = 'Já tens 6 prints, o máximo. Tira um para juntar outro.';
  const nPrints = () => document.querySelectorAll('img[alt^="Print"]').length;
  const duracao = () => document.getElementById('gr-duracao-ex-43m')?.value ?? null;
  const leitura = (duration_seconds) => ({ data: { preview: { exercises: [], metrics: { duration_seconds }, categories: [], class_types: [], session_name: '' }, readable: true }, error: null });
  const juntaN = async (n, de) => {
    const antes = nPrints();
    const files = Array.from({ length: n }, (_, i) => new File([`q${de + i}`], `q${de + i}.jpg`, { type: 'image/jpeg' }));
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files } });
    await waitFor(() => expect(nPrints()).toBe(antes + n));
  };
  const ler = async (vezes) => {
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(vezes));
    await T(60);
  };
  const anular = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Anular' })); await T(40); };
  const montar = async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    return render(<ToastProvider><GymRegistration onClose={vi.fn()} /></ToastProvider>);
  };
  beforeEach(() => { mocks.invoke.mockReset(); localStorage.clear(); useAppStore.setState({ profile: PROFILE, gymSessions: [] }); });

  /* Revisão de 7674f3f8 (bloqueava): o aviso «Print removido.» vale só enquanto nada mudou nos prints. Sai logo que
     comece uma leitura, se junte um print ou se feche o formulário. */
  it.each(['juntar um print', 'começar uma leitura'])('1) o aviso «Print removido.» sai ao %s', async (como) => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'x', status: 500 });
    await montar();
    await juntaN(2, 0);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    expect(screen.getByText('Print removido.')).toBeInTheDocument();
    if (como === 'juntar um print') await juntaN(1, 10);
    else fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ }));
    await T(30);
    expect(screen.queryByText('Print removido.')).toBeNull();
  });
  it('1) o contrário: sem mexer nos prints, o aviso fica e o «Anular» repõe o print', async () => {
    await montar();
    await juntaN(2, 0);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    expect(screen.getByText('Print removido.')).toBeInTheDocument();
    await anular();
    expect(nPrints()).toBe(2);
  });
  /* Revisão de 7674f3f8, 4: o limite de 6 conta quando a imagem entra, depois de comprimir. */
  it('1) dois prints escolhidos ao mesmo tempo com 5 à vista: entra um, e diz o limite', async () => {
    await montar();
    await juntaN(5, 0);
    const input = document.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [new File(['x1'], 'x1.jpg', { type: 'image/jpeg' })] } });
    fireEvent.change(input, { target: { files: [new File(['x2'], 'x2.jpg', { type: 'image/jpeg' })] } });
    await T(60);
    expect(nPrints()).toBe(6);
    expect(screen.getByText(LIMITE)).toBeInTheDocument();
  });

  it('2) dois prints tirados seguidos: um só aviso, e o «Anular» dele repõe os dois e a duração lida', async () => {
    mocks.invoke.mockResolvedValueOnce(leitura(2580));
    await montar();
    await juntaN(2, 0);
    await ler(1);
    expect(duracao()).toBe('43:00');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    expect(nPrints()).toBe(0);
    expect(screen.getAllByText('Print removido.')).toHaveLength(1);
    await anular();
    expect(nPrints()).toBe(2);
    expect(duracao()).toBe('43:00');
  });

  it('3) o aviso «Print removido.» sai quando o formulário fecha; o contrário: com ele aberto, fica', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    const { rerender } = render(<ToastProvider><GymRegistration onClose={vi.fn()} /></ToastProvider>);
    await selectPhoto({ ler: false });
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    expect(screen.getByText('Print removido.')).toBeInTheDocument();
    rerender(<ToastProvider><div /></ToastProvider>);
    await T(20);
    expect(screen.queryByText('Print removido.')).toBeNull();
  });

});
