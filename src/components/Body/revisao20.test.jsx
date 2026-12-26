import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi, onTestFinished } from 'vitest';
import { useAppStore } from '../../store';
import BodyRegistration from './BodyRegistration';
import { dispensarConfirmacao } from '../../test/recordConfirmation';
import { relogioAoMeioDia } from '../../test/relogioMeioDia';

// Os registos escrevem horas de hoje («07:15»): de madrugada seriam horas futuras (testes da madrugada).
relogioAoMeioDia();

// O momento do primeiro registo (3 s de leitura) testa-se em utils/firstRecord
// e em RecordConfirmation; aqui o registo de todos os dias sai como sempre.
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('../../utils/bodyGoal', () => ({ bodyGoalMoment: () => null }));

// analyze-body é a única coisa que estes testes exercitam de facto — tanto
// a foto como o manual gravam a avaliação e geram o comentário do Coach
// numa só chamada à Edge Function. Editar passa pelo Gemini quando as
// métricas, as observações ou a data mudam (a data desde 2026-09-28).
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), updateAssessment: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'body_assessments') {
        return { update: (payload) => ({ eq: (col, val) => mocks.updateAssessment(payload, val) }) };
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

// A hora da avaliação é obrigatória desde 2026-10-01.
const setHora = (value = '07:15') =>
  fireEvent.change(screen.getByLabelText('Hora da avaliação'), { target: { value } });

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
// O registo novo começa pelo print (v2): «Preencher à mão» abre o formulário sem prints.
const abrirFormulario = () => fireEvent.click(screen.getByTestId('body-reg-manual'));

const selectPhoto = async ({ ler = true } = {}) => {
  const input = document.querySelector('input[type="file"]');
  const file = new File(['conteudo'], 'pesagem.jpg', { type: 'image/jpeg' });
  await fireEvent.change(input, { target: { files: [file] } });
  await screen.findByAltText('Print 1');
  if (ler) await passarLeitura();
};

/* 20.ª crítica, P1 7: cada campo sabe se foi lido ou escrito. Li um print errado (80,1), tirei-o e li o
   certo (70,4): ficavam os 80,1 com «Ficaram os teus». */
const lido = (kg) => ({ data: { preview: { metrics: { weight_kg: kg }, classifications: null } }, error: null });
const juntarPrint = async (n) => {
  const input = document.querySelector('input[type="file"]');
  await fireEvent.change(input, { target: { files: [new File([`p${n}`], `p${n}.jpg`, { type: 'image/jpeg' })] } });
  await screen.findByAltText(`Print ${n}`);
};
const ler = async (vezes) => {
  fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(vezes));
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
};
const guardar = () => screen.getAllByRole('button', { name: /Guardar avaliação/ }).at(-1);
const peso = () => document.getElementById('br-weight_kg')?.value ?? null;

describe('revisão da 20.ª: lido ou escrito, na avaliação', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, bodyAssessments: [] }); });

  it('tirar o print errado larga o valor dele, e o certo entra sem «Ficaram os teus»', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1)).mockResolvedValueOnce(lido(70.4));
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
    await selectPhoto({ ler: false });
    await ler(1);
    expect(peso()).toBe('80,1');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(peso()).toBe(''));
    await juntarPrint(1);
    await ler(2);
    expect(peso()).toBe('70,4');
    expect(screen.queryByText(/Ficaram os teus|já tinhas escrito/)).toBeNull();
  });

  it('reler substitui o lido; o escrito fica, e só esse é «dos teus»', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1)).mockResolvedValueOnce(lido(70.4)).mockResolvedValueOnce(lido(71));
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    await ler(1);
    await juntarPrint(2);
    await ler(2);
    expect(peso()).toBe('70,4');
    expect(screen.queryByText(/Ficaram os teus/)).toBeNull();
    // O caminho contrário: escrito por ele, a leitura não lhe mexe.
    fireEvent.change(document.getElementById('br-weight_kg'), { target: { value: '75' } });
    await juntarPrint(3);
    await ler(3);
    expect(peso()).toBe('75');
    expect(await screen.findByText(/Ficaram os teus/)).toBeInTheDocument();
  });

  /* Revisão do bloco A, 7: dois prints lidos, um tirado: a nota dizia «carrega em «Guardar avaliação»» com o
     botão à espera da nova leitura. */
  it('dois prints lidos e um tirado: a nota da leitura sai; o «Anular» devolve-a', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1));
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
    await selectPhoto({ ler: false });
    await juntarPrint(2);
    await ler(1);
    expect(screen.getByText(/carrega em «Guardar avaliação»/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    await waitFor(() => expect(screen.queryByText(/carrega em «Guardar avaliação»/)).toBeNull());
    expect(peso()).toBe('80,1');
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    expect(await screen.findByText(/carrega em «Guardar avaliação»/)).toBeInTheDocument();
  });
  /* 21.ª crítica, n.º 22: juntar um print deixava a nota da leitura antiga («carrega em «Guardar avaliação»», com o
     botão à espera de uma leitura nova) e perdia as respostas. A nota sai, e «Anular» repõe o que havia. */
  it('juntar um print depois de ler: a nota sai, «Print juntado.», e o «Anular» tira o print e devolve a nota', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1));
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
    await selectPhoto({ ler: false });
    await ler(1);
    expect(screen.getByText(/carrega em «Guardar avaliação»/)).toBeInTheDocument();
    await juntarPrint(2);
    await waitFor(() => expect(screen.queryByText(/carrega em «Guardar avaliação»/)).toBeNull());
    expect(await screen.findByText('Print juntado.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(await screen.findByText(/carrega em «Guardar avaliação»/)).toBeInTheDocument();
    expect(document.querySelectorAll('img[alt^="Print"]')).toHaveLength(1);
  });
  it('o contrário: juntar um print sem leitura nenhuma não diz «Print juntado.»', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
    await selectPhoto({ ler: false });
    await juntarPrint(2);
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.queryByText('Print juntado.')).toBeNull();
  });

  it('tirar o print a meio da leitura: a leitura ultrapassada é ignorada', async () => {
    let fim;
    mocks.invoke.mockImplementationOnce(() => new Promise((r) => { fim = r; }));
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await act(async () => { fim(lido(80.1)); await new Promise((r) => setTimeout(r, 50)); });
    expect(peso() ?? '').toBe('');
  });

  /* Revisão de 7674f3f8 (bloqueava): com leitura nova, o «Anular» já não está; fica a leitura nova. */
  it('«Anular» sem leitura nova repõe o valor; com leitura nova, o «Anular» já não está', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1)).mockResolvedValueOnce(lido(70.4));
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
    await selectPhoto({ ler: false });
    await ler(1);
    expect(peso()).toBe('80,1');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(peso()).toBe(''));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(peso()).toBe('80,1'));
    setHora();
    expect(guardar()).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(peso()).toBe(''));
    await juntarPrint(1);
    await ler(2);
    expect(peso()).toBe('70,4');
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
    expect(screen.queryByAltText('Print 2')).toBeNull();
  });

  /* Revisão da 20.ª, ponto 6 (muda a decisão da 19.ª): com outro print lido que fica, o valor fica à vista
     mas os prints pedem nova leitura; nela, o lido que ela não trouxer sai (podia ser do print tirado). */
  it('com outro print lido que fica: o valor fica, por reler; relido sem ele, sai', async () => {
    mocks.invoke.mockResolvedValueOnce(lidos({ weight_kg: 80.1, body_fat_pct: 15 })).mockResolvedValueOnce(lidos({ body_fat_pct: 16 }));
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    await juntarPrint(2);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    expect(peso()).toBe('80,1');
    setHora();
    expect(guardar()).toBeDisabled();
    expect(screen.getByRole('button', { name: /Ler e preencher/ })).toBeInTheDocument();
    await ler(2);
    expect(peso()).toBe('');
    expect(campo('body_fat_pct')).toBe('16');
    expect(guardar()).toBeEnabled();
  });
});

const campo = (k) => document.getElementById(`br-${k}`)?.value ?? null;
const lidos = (m) => ({ data: { preview: { metrics: m, classifications: null } }, error: null });

/* Revisão da 20.ª, ponto 2: reler com uma resposta vazia, ou sem um campo, apagava valores bons, sem
   «Anular». */
describe('revisão da 20.ª: reler não apaga o que a leitura não trouxe', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, bodyAssessments: [] }); });

  it('uma leitura sem nenhum valor não mexe em nada', async () => {
    mocks.invoke.mockResolvedValueOnce(lidos({ weight_kg: 70.4, body_fat_pct: 15 })).mockResolvedValueOnce(lidos({}));
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    await ler(1);
    await juntarPrint(2);
    await ler(2);
    expect(peso()).toBe('70,4');
    expect(campo('body_fat_pct')).toBe('15');
    expect(screen.getByText(/Não consegui ler valores nestes prints/)).toBeInTheDocument();
  });

  it('uma leitura sem um campo deixa o lido dele; o que ela traz substitui', async () => {
    mocks.invoke.mockResolvedValueOnce(lidos({ weight_kg: 70.4, body_fat_pct: 15 })).mockResolvedValueOnce(lidos({ body_fat_pct: 14 }));
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    await ler(1);
    await juntarPrint(2);
    await ler(2);
    expect(peso()).toBe('70,4');
    expect(campo('body_fat_pct')).toBe('14');
  });

  it('reaberto do rascunho: juntar B e tirar A larga os valores de A', async () => {
    const { draftMediaStore } = await import('../../utils/draftMediaPersistence');
    const mem = new Map();
    const spies = [
      vi.spyOn(draftMediaStore, 'load').mockImplementation(async (k) => mem.get(k)),
      vi.spyOn(draftMediaStore, 'save').mockImplementation(async (k, v) => { mem.set(k, v); }),
      vi.spyOn(draftMediaStore, 'remove').mockImplementation(async (k) => { mem.delete(k); }),
    ];
    onTestFinished(() => spies.forEach((s) => s.mockRestore()));
    mocks.invoke.mockResolvedValueOnce(lidos({ weight_kg: 80.1 }));
    const r = render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    await ler(1);
    await act(async () => { await new Promise((x) => setTimeout(x, 900)); });
    r.unmount();
    render(<BodyRegistration onClose={vi.fn()} />);
    await screen.findByAltText('Print 1');
    await waitFor(() => expect(peso()).toBe('80,1'));
    await juntarPrint(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(peso()).toBe(''));
  });
});

/* Revisão da 20.ª, ponto 3: depois de um reenvio falhado, recarregar e guardar criava um segundo
   registo (o id vivia só em memória). Agora vem do rascunho, e os resumos com ele. */
describe('revisão da 20.ª: o pedido sobrevive a recarregar', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, bodyAssessments: [] }); });
  const memoriaDasFotos = async () => {
    const { draftMediaStore } = await import('../../utils/draftMediaPersistence');
    const mem = new Map();
    const spies = [
      vi.spyOn(draftMediaStore, 'load').mockImplementation(async (k) => mem.get(k)),
      vi.spyOn(draftMediaStore, 'save').mockImplementation(async (k, v) => { mem.set(k, v); }),
      vi.spyOn(draftMediaStore, 'remove').mockImplementation(async (k) => { mem.delete(k); }),
    ];
    onTestFinished(() => spies.forEach((s) => s.mockRestore()));
  };

  it('reenvio falhado, recarregar e guardar: o mesmo id, e reenvia em vez de criar outro', async () => {
    const pedidos = [];
    mocks.invoke.mockImplementation((fn, o) => {
      pedidos.push(o.body);
      if (pedidos.length === 1) return Promise.resolve({ data: null, error: 'x', isNetwork: true, status: null });
      if (pedidos.length === 2) return Promise.resolve({ data: { assessment: { id: 'a1', date: '2026-12-23', weight_kg: 70 }, replayed: true }, error: null });
      if (pedidos.length === 3) return Promise.resolve({ data: null, error: 'x', isNetwork: true, status: null });
      return new Promise(() => {});
    });
    const r = render(<BodyRegistration onClose={vi.fn()} />);
    abrirFormulario(); setHora();
    fireEvent.change(document.getElementById('br-weight_kg'), { target: { value: '70' } });
    await act(async () => { fireEvent.click(guardar()); await new Promise((x) => setTimeout(x, 50)); });
    fireEvent.change(document.getElementById('br-weight_kg'), { target: { value: '71' } });
    await act(async () => { fireEvent.click(guardar()); await new Promise((x) => setTimeout(x, 50)); });
    expect(pedidos[2]).toMatchObject({ resend: true, assessment_id: 'a1' });
    expect(await screen.findByText('Não sei se os valores de agora ficaram guardados. Tenta de novo: não ficas com o registo a dobrar.')).toBeInTheDocument();
    await act(async () => { await new Promise((x) => setTimeout(x, 900)); });
    r.unmount();

    render(<BodyRegistration onClose={vi.fn()} />);
    await waitFor(() => expect(peso()).toBe('71'));
    await act(async () => { fireEvent.click(guardar()); await new Promise((x) => setTimeout(x, 50)); });
    expect(pedidos).toHaveLength(4);
    expect(pedidos[3].client_request_id).toBe(pedidos[0].client_request_id);
  });

  it('com prints: as fotos voltam do IndexedDB e o resumo é o mesmo (sem reenvio)', async () => {
    await memoriaDasFotos();
    const pedidos = [];
    mocks.invoke.mockImplementation((fn, o) => {
      if (o.body.mode === 'preview') return Promise.resolve(lido(70));
      pedidos.push(o.body);
      if (pedidos.length === 1) return Promise.resolve({ data: null, error: 'x', isNetwork: true, status: null });
      return Promise.resolve({ data: { assessment: { id: 'a1', date: '2026-12-23', weight_kg: 70 }, replayed: true }, error: null });
    });
    const r = render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await waitFor(() => expect(peso()).toBe('70'));
    setHora();
    await act(async () => { fireEvent.click(guardar()); await new Promise((x) => setTimeout(x, 50)); });
    expect(pedidos).toHaveLength(1);
    await act(async () => { await new Promise((x) => setTimeout(x, 900)); });
    r.unmount();

    render(<BodyRegistration onClose={vi.fn()} />);
    await screen.findByAltText('Print 1');
    await waitFor(() => expect(peso()).toBe('70'));
    await act(async () => { fireEvent.click(guardar()); await new Promise((x) => setTimeout(x, 100)); });
    expect(pedidos).toHaveLength(2);
    expect(pedidos[1].client_request_id).toBe(pedidos[0].client_request_id);
    expect(pedidos.some((b) => b.resend)).toBe(false);
  });
});

/* Bloco C, revisão, 1 a 3: o «Anular» de um print tirado, na avaliação. */
describe('avaliação: o «Anular» dos prints tirados', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, bodyAssessments: [] }); });
  const T = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const LIMITE = 'Já tens 6 prints, o máximo. Tira um para juntar outro.';
  const nPrints = () => document.querySelectorAll('img[alt^="Print"]').length;
  const juntaN = async (n, de) => {
    const antes = nPrints();
    const files = Array.from({ length: n }, (_, i) => new File([`q${de + i}`], `q${de + i}.jpg`, { type: 'image/jpeg' }));
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files } });
    await waitFor(() => expect(nPrints()).toBe(antes + n));
  };
  const anular = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Anular' })); await T(40); };
  const montar = async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    return render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
  };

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
    else fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler os prints|Ler outra vez/ }));
    await T(30);
    expect(screen.queryByText('Print removido.')).toBeNull();
  });
  it('1) o contrário: sem mexer nos prints, o aviso fica e o «Anular» repõe o print', async () => {
    await montar();
    await juntaN(2, 0);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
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

  it('2) dois prints tirados seguidos: um só aviso, e o «Anular» dele repõe os dois e o peso lido', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1));
    await montar();
    await juntaN(2, 0);
    await ler(1);
    expect(peso()).toBe('80,1');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    expect(nPrints()).toBe(0);
    expect(screen.getAllByText('Print removido.')).toHaveLength(1);
    await anular();
    expect(nPrints()).toBe(2);
    expect(peso()).toBe('80,1');
  });

  it('3) o aviso «Print removido.» sai quando o formulário fecha; o contrário: com ele aberto, fica', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    const { rerender } = render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntaN(1, 0);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    expect(screen.getByText('Print removido.')).toBeInTheDocument();
    rerender(<ToastProvider><div /></ToastProvider>);
    await T(20);
    expect(screen.queryByText('Print removido.')).toBeNull();
  });
});
