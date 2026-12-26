import React from 'react';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import Perfil from './Perfil';
import { CUP_EMPTY } from '../../store/cupSlice';

// A Vitrina (separador novo — ver TABS em Perfil.jsx) monta a BadgesCard em
// todos os testes deste ficheiro, porque os separadores do Perfil ficam
// todos montados ao mesmo tempo (carrossel de swipe). As regras dos badges
// têm os testes delas em utils/badges.test.js; aqui só interessa a UI.

// Captura o payload de cada UPDATE para se poder afirmar o que é enviado.
// `from` guarda as tabelas lidas (os avisos do Troféu não podem ler nada a
// quem não está inscrito).
const mocks = vi.hoisted(() => ({ updates: [], from: [], order: [] }));
// Os 3 separadores ficam sempre montados (carrossel de swipe — ver
// Perfil.jsx), por isso o efeito da Memória do Coach dispara em todos os
// testes, não só nos que abrem a aba Coach. select() tem de responder algo,
// senão fica uma rejeição por apanhar.
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      mocks.from.push(table);
      return {
        update: (payload) => {
          mocks.updates.push(payload);
          return { eq: () => Promise.resolve({ error: null }) };
        },
        select: () => ({
          eq: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      };
    },
    auth: { signOut: () => { mocks.order.push('signOut'); return Promise.resolve({ error: null }); } },
  },
}));

// As notificações pedem a permissão ao browser: aqui responde-se pelo teste.
const push = vi.hoisted(() => ({ result: { ok: true, error: null } }));
vi.mock('../../lib/push', () => ({
  ensurePushSubscription: () => Promise.resolve(push.result),
  forgetPushSubscriptionOnThisDevice: () => { mocks.order.push('forget'); return Promise.resolve(); },
}));

// A procura da cidade de treino (ação 5.6) vai à Open-Meteo: aqui responde o teste.
const lugar = vi.hoisted(() => ({ search: () => Promise.resolve([]) }));
vi.mock('../../utils/trainingPlace', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, searchTrainingPlaces: (...args) => lugar.search(...args) };
});

// Valores distintos entre si para as consultas por valor não serem ambíguas.
const PROFILE = {
  id: 'user-1',
  display_name: 'Atleta',
  gender: 'M',
  height_cm: 180,
  weight_kg: 81,
  calorie_goal: 2100,
  protein_goal: 155,
  carbs_goal: 205,
  fat_goal: 71,
  water_goal_ml: 2500,
};

const abrirMetas = () => fireEvent.click(screen.getByRole('tab', { name: /Metas/ }));

const sujarCalorias = (valor) => {
  fireEvent.change(screen.getByDisplayValue('2100'), { target: { value: valor } });
};

describe('Perfil — rascunho vs recarregamento do perfil', () => {
  beforeEach(() => {
    mocks.updates.length = 0;
    useAppStore.setState({
      profile: PROFILE,
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
    });
  });

  /* Quem sai deixa de receber as notificações neste telemóvel: a linha do
     servidor apaga-se antes do signOut, enquanto o JWT ainda vale (revisão
     adversarial de 2026-09-28, lib/push.js). */
  it('terminar sessão esquece primeiro a subscrição deste dispositivo', async () => {
    mocks.order.length = 0;
    render(<Perfil />);
    fireEvent.click(screen.getByRole('button', { name: /Terminar sessão/ }));
    await waitFor(() => expect(mocks.order).toEqual(['forget', 'signOut']));
  });

  it('dois toques seguidos em terminar sessão saem uma vez só', async () => {
    mocks.order.length = 0;
    render(<Perfil />);
    const botao = screen.getByRole('button', { name: /Terminar sessão/ });
    fireEvent.click(botao);
    fireEvent.click(botao);
    await waitFor(() => expect(mocks.order).toEqual(['forget', 'signOut']));
  });

  /* O modo demo (2026-12-08): não há sessão para terminar; «Sair da demo» vai para o caminho sem
     query (volta ao login, nada passa para a sessão real), sem chamar o signOut. */
  it('na demo: «Sair da demo», sem o email, e sai para o caminho sem query', async () => {
    mocks.order.length = 0;
    const assign = vi.fn();
    const antes = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...antes, pathname: '/', search: '?demo=true&tutorial=1&tab=perfil', assign } });
    try {
      useAppStore.setState({ session: { user: { id: 'demo-user', email: 'atleta@ironcoach.app' } } });
      render(<Perfil />);
      expect(screen.getByTestId('perfil-demo-note')).toHaveTextContent('Modo demo, com dados fictícios.');
      expect(screen.queryByText('atleta@ironcoach.app')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /Sair da demo/ }));
      expect(assign).toHaveBeenCalledWith('/');
      expect(mocks.order).toEqual([]);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: antes });
    }
  });

  it('mantém as alterações por gravar quando o perfil é recarregado do servidor', () => {
    render(<Perfil />);
    abrirMetas();
    sujarCalorias('2222');
    expect(screen.getByDisplayValue('2222')).toBeInTheDocument();

    /* loadInitialData corre a cada onAuthStateChange, incluindo TOKEN_REFRESHED
       (de hora a hora), e passa sempre um objeto novo. Depender da identidade
       do objeto apagava o rascunho sem aviso. */
    act(() => {
      useAppStore.getState().setProfile({ ...PROFILE });
    });

    expect(screen.getByDisplayValue('2222')).toBeInTheDocument();
  });

  it('mantém a guarda de saída registada depois desse recarregamento', () => {
    render(<Perfil />);
    abrirMetas();
    sujarCalorias('2222');
    expect(typeof useAppStore.getState().navGuard).toBe('function');

    act(() => {
      useAppStore.getState().setProfile({ ...PROFILE });
    });

    expect(typeof useAppStore.getState().navGuard).toBe('function');
  });

  it('recarrega o rascunho quando é outro perfil', () => {
    render(<Perfil />);
    abrirMetas();
    sujarCalorias('2222');

    act(() => {
      useAppStore.getState().setProfile({ ...PROFILE, id: 'user-2', calorie_goal: 1800 });
    });

    expect(screen.queryByDisplayValue('2222')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('1800')).toBeInTheDocument();
  });

  it('trava a navegação para fora do Perfil com alterações pendentes', () => {
    render(<Perfil />);
    abrirMetas();
    sujarCalorias('2222');

    // O guard abre o aviso via setState do React — precisa de act para ser
    // processado antes de o consultarmos.
    let permitido;
    act(() => { permitido = useAppStore.getState().setActiveTab('ginasio'); });

    expect(permitido).toBe(false);
    expect(useAppStore.getState().activeTab).toBe('perfil');
    expect(screen.getByRole('dialog')).toHaveTextContent('Tens alterações por guardar');
  });

  // 20.ª crítica, P2: «2 400» dava «2 00»: a tecla que passa o texto de legível a ilegível perdia-se.
  /* No browser, entre o ouvinte de captura e o de bolha do React, correm os microtasks, e o React desenha
     o que ficou por desenhar. O jsdom não o faz (o dispatchEvent vem do próprio JS): aqui, um ouvinte no
     campo, entre os dois, faz esse desenho com flushSync. */
  it('escrever «2 400» tecla a tecla nas calorias não perde teclas', async () => {
    const { flushSync } = await import('react-dom');
    const { default: userEvent } = await import('@testing-library/user-event');
    const user = userEvent.setup();
    render(<Perfil />);
    abrirMetas();
    const campo = document.getElementById('perfil-calorias');
    campo.addEventListener('input', () => flushSync(() => {}));
    await user.clear(campo);
    await user.type(campo, '2 400');
    expect(campo).toHaveValue('2 400');
    // E ao apagar: «2 4» é ilegível, «2 » volta a ler-se.
    await user.type(campo, '{Backspace}{Backspace}{Backspace}1');
    expect(campo).toHaveValue('2 1');
  });

  it('deixa navegar sem alterações pendentes', () => {
    render(<Perfil />);
    abrirMetas();

    const permitido = useAppStore.getState().setActiveTab('ginasio');

    expect(permitido).toBe(true);
    expect(useAppStore.getState().activeTab).toBe('ginasio');
  });

  // 20.ª crítica, P2: uma nota da Memória escrita e por guardar perdia-se ao ir para o Início.
  it('uma nota da Memória por guardar trava a saída; «Guardar e sair» guarda-a e sai', async () => {
    const addCoachNote = vi.fn().mockResolvedValue(true);
    useAppStore.setState({ coachNotes: [], reloadCoachNotes: vi.fn(), addCoachNote });
    render(<Perfil />);
    fireEvent.click(screen.getByTestId('cm-add'));
    fireEvent.change(screen.getAllByRole('textbox', { name: 'Nota da memória' })[0], { target: { value: 'Corro sempre de manhã' } });
    let permitido;
    act(() => { permitido = useAppStore.getState().setActiveTab('hub'); });
    expect(permitido).toBe(false);
    expect(screen.getByRole('dialog')).toHaveTextContent('Tens alterações por guardar');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar e sair' }));
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('hub'));
    expect(addCoachNote).toHaveBeenCalledWith(expect.objectContaining({ note: 'Corro sempre de manhã' }));
    expect(mocks.updates).toHaveLength(0);
  });

  // 21.ª crítica, n.º 69: uma nota da Memória já está guardada: «Eliminar», não «Remover».
  it('a nota guardada da Memória tem «Eliminar memória»', () => {
    useAppStore.setState({ coachNotes: [{ id: 'n1', category: 'preferencia_alimentar', note: 'Corro sempre de manhã' }], reloadCoachNotes: vi.fn() });
    render(<Perfil />);
    expect(screen.getByRole('button', { name: 'Eliminar memória' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remover memória' })).toBeNull();
  });

  // 21.ª crítica, n.º 31: guardada a nota, o campo e o botão saíam e o foco caía no início da página.
  it('guardada uma nota da Memória, o foco volta a «Acrescentar um facto»', async () => {
    const addCoachNote = vi.fn().mockResolvedValue(true);
    useAppStore.setState({ coachNotes: [], reloadCoachNotes: vi.fn(), addCoachNote });
    render(<Perfil />);
    fireEvent.click(screen.getByTestId('cm-add'));
    fireEvent.change(screen.getAllByRole('textbox', { name: 'Nota da memória' })[0], { target: { value: 'Corro sempre de manhã' } });
    const guardarNota = screen.getByTestId('cm-add-save');
    guardarNota.focus();
    fireEvent.click(guardarNota);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('cm-add')));
  });

  it('a nota da Memória: «Sair sem guardar» sai sem a guardar; sem nada escrito, sai sem perguntar', () => {
    const addCoachNote = vi.fn().mockResolvedValue(true);
    useAppStore.setState({ coachNotes: [], reloadCoachNotes: vi.fn(), addCoachNote });
    render(<Perfil />);
    fireEvent.click(screen.getByTestId('cm-add'));
    fireEvent.change(screen.getAllByRole('textbox', { name: 'Nota da memória' })[0], { target: { value: 'Corro sempre de manhã' } });
    act(() => { useAppStore.getState().setActiveTab('hub'); });
    fireEvent.click(screen.getByRole('button', { name: 'Sair sem guardar' }));
    expect(useAppStore.getState().activeTab).toBe('hub');
    expect(addCoachNote).not.toHaveBeenCalled();
    act(() => { useAppStore.getState().setActiveTab('perfil'); });
    // Aberto mas vazio: não há nada a perder.
    fireEvent.click(screen.getByTestId('cm-add'));
    let permitido;
    act(() => { permitido = useAppStore.getState().setActiveTab('hub'); });
    expect(permitido).toBe(true);
  });

  it('sair sem gravar reverte os campos para os valores do perfil', () => {
    render(<Perfil />);
    abrirMetas();
    sujarCalorias('2222');
    act(() => { useAppStore.getState().setActiveTab('ginasio'); });

    fireEvent.click(screen.getByRole('button', { name: 'Sair sem guardar' }));

    expect(useAppStore.getState().activeTab).toBe('ginasio');
    // Afirmar sobre o que está no ecrã, não sobre o store: o descartar nunca
    // escreve no store, por isso essa asserção passaria mesmo sem reverter.
    expect(screen.getByDisplayValue('2100')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('2222')).not.toBeInTheDocument();
  });

  it('grava só os campos alterados, sem tocar nos que o servidor também escreve', async () => {
    useAppStore.setState({
      profile: { ...PROFILE, water_last_activity_at: '2026-08-03T09:00:00Z', water_reminder_muted_date: null },
    });
    render(<Perfil />);
    abrirMetas();
    sujarCalorias('2222');

    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));

    await waitFor(() => expect(mocks.updates.length).toBe(1));
    const payload = mocks.updates[0];
    expect(payload).toEqual({ calorie_goal: 2222 });
    /* Enviar a linha inteira escrevia por cima destes dois, que o cron dos
       lembretes e o registo de água alteram do lado do servidor. */
    expect(payload).not.toHaveProperty('water_last_activity_at');
    expect(payload).not.toHaveProperty('water_reminder_muted_date');
    expect(payload).not.toHaveProperty('id');
  });

  it('terminar sessão com alterações pendentes passa pelo aviso', () => {
    render(<Perfil />);
    abrirMetas();
    sujarCalorias('2222');

    // O botão de terminar sessão vive no separador Pessoal — chegar lá com o
    // rascunho sujo já dispara o aviso, que é o comportamento a garantir.
    fireEvent.click(screen.getByRole('tab', { name: /Pessoal/ }));

    expect(screen.getByRole('dialog')).toHaveTextContent('Tens alterações por guardar');
  });

  // Regressão do bug-005: "Gravar e sair" ao trocar de separador deixava o
  // aviso preso reaberto e o realce do menu preso no separador anterior,
  // mesmo com o carrossel já a mostrar o separador de destino. Causa: o
  // guard de isDirty era lido do closure do useCallback, ainda desatualizado
  // no instante síncrono em que goToPendingTarget dispara o scrollTo — ver
  // isDirtyRef em Perfil.jsx.
  it('gravar e sair ao trocar de separador fecha o aviso e sincroniza o separador ativo', async () => {
    render(<Perfil />);
    abrirMetas();
    sujarCalorias('2222');

    fireEvent.click(screen.getByRole('tab', { name: /Pessoal/ }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Tens alterações por guardar');

    fireEvent.click(screen.getByRole('button', { name: 'Guardar e sair' }));

    // Com a suite toda a correr, gravar passava o 1 s por omissão do waitFor
    // (timeout aleatório, 2026-10-17); sozinho passava sempre.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 5000 });
    await waitFor(() => expect(mocks.updates.length).toBe(1), { timeout: 5000 });

    // O separador ativo pinta-se no tom do seu assunto (ponto 4 do handoff, e
    // o mock "Perfil"): Pessoal em --gym, Metas em --race. Antes eram os
    // quatro em --mod-prova. O que importa aqui continua a ser o mesmo — só
    // um separador fica aceso, e é o que o aviso mandou abrir.
    expect(screen.getByRole('tab', { name: /Pessoal/ })).toHaveStyle({ color: 'var(--gym)' });
    expect(screen.getByRole('tab', { name: /Metas/ })).toHaveStyle({ color: 'var(--text-muted)' });
  }, 15000);
});

// ─── Autorização do Coach para escrever metas — DECISÃO N1, camada 1 ───────
// Ver specs/coach-investigacao.md. Só proteína e gordura; calorias e
// hidratos são metas variáveis e não têm este mecanismo.
describe('Perfil — metas escritas pelo Coach', () => {
  beforeEach(() => {
    mocks.updates.length = 0;
    useAppStore.setState({
      profile: PROFILE,
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
    });
  });

  // O interruptor "O Coach pode ajustar as metas" saiu (bug #41): a Carol
  // propõe sempre, e é o atleta que aceita ou recusa. Fica a nota da regra.
  it('já não há interruptor de autorização; fica a nota do selo "Coach"', () => {
    render(<Perfil />);
    abrirMetas();
    expect(screen.queryByLabelText('Ativar autorização do Coach')).not.toBeInTheDocument();
    expect(screen.queryByText('O Coach pode ajustar as metas')).not.toBeInTheDocument();
    expect(screen.getByTestId('perfil-metas-coach-nota')).toHaveTextContent('só mudam aqui se aceitares');
  });

  it('mostra o selo "Coach" quando a proteína foi definida pelo Coach', () => {
    useAppStore.setState({ profile: { ...PROFILE, protein_goal_set_by_coach: true } });
    render(<Perfil />);
    abrirMetas();
    expect(screen.getByTitle('Meta definida pela Carol')).toBeInTheDocument();
  });

  it('não mostra selo nenhum quando nada foi definido pelo Coach', () => {
    render(<Perfil />);
    abrirMetas();
    expect(screen.queryByTitle('Meta definida pela Carol')).not.toBeInTheDocument();
  });

  it('editar à mão a proteína marcada pelo Coach desliga a origem e grava as duas mudanças', async () => {
    useAppStore.setState({ profile: { ...PROFILE, protein_goal_set_by_coach: true } });
    render(<Perfil />);
    abrirMetas();
    expect(screen.getByTitle('Meta definida pela Carol')).toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue('155'), { target: { value: '160' } });
    // O selo desaparece assim que o atleta edita — o valor já não é "do coach".
    expect(screen.queryByTitle('Meta definida pela Carol')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));
    await waitFor(() => expect(mocks.updates.length).toBe(1));
    expect(mocks.updates[0]).toEqual({ protein_goal: 160, protein_goal_set_by_coach: false });
  });

  it('editar a gordura definida pelo coach também desliga só a sua própria flag', async () => {
    useAppStore.setState({ profile: { ...PROFILE, protein_goal_set_by_coach: true, fat_goal_set_by_coach: true } });
    render(<Perfil />);
    abrirMetas();

    fireEvent.change(screen.getByDisplayValue('71'), { target: { value: '75' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));
    await waitFor(() => expect(mocks.updates.length).toBe(1));

    expect(mocks.updates[0]).toEqual({ fat_goal: 75, fat_goal_set_by_coach: false });
    // A proteína não foi tocada — a sua flag não deve ir no payload.
    expect(mocks.updates[0]).not.toHaveProperty('protein_goal_set_by_coach');
  });
});

// ─── FC em repouso — validação pré-save ──────────────────────────────────────
// Bug corrigido: parseInt durante a digitação produzia valores intermédios
// (ex: "5" ao escrever "52") que violavam o CHECK constraint do Postgres
// (25-120 bpm) e devolviam erro 400. Correção: descartar silenciosamente no
// handleSave sem bloquear outros campos.
//
// Nota: quando o único campo sujo é descartado, o handleSave retorna cedo
// (updates vazio, isDirty → false) sem chamar o Supabase. O teste verifica
// que o botão "Guardar" desaparece (isDirty=false) sem erro, confirmando que
// o discard foi silencioso e não ficou em loop nem lançou alerta.
describe('Perfil — FC em repouso (resting_hr_bpm)', () => {
  beforeEach(() => {
    mocks.updates.length = 0;
    useAppStore.setState({
      profile: { ...PROFILE, resting_hr_bpm: 52 },
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
    });
  });

  // 11.ª crítica: saía do pedido em silêncio e dizia «Guardado». Agora diz-se no campo e na barra.
  it.each(['5', '200'])('um valor fora do intervalo (%s) não se grava, e diz-se no campo e na barra', async (value) => {
    render(<Perfil />);
    const campo = screen.getByDisplayValue('52');
    fireEvent.change(campo, { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));
    expect(await screen.findByTestId('save-error-line')).toHaveTextContent(/: -?\d+ bpm está fora do possível\. Escreve um valor inteiro entre 25 e 120 bpm\.$/);
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveAccessibleDescription(`${value} bpm está fora do possível. Escreve um valor inteiro entre 25 e 120 bpm.`);
    await waitFor(() => expect(campo).toHaveFocus());
    expect(mocks.updates.length).toBe(0);
    fireEvent.change(campo, { target: { value: '58' } });
    expect(screen.queryByTestId('save-error-line')).toBeNull();
  });

  it('um valor dentro do intervalo (58) é gravado normalmente', async () => {
    render(<Perfil />);
    fireEvent.change(screen.getByDisplayValue('52'), { target: { value: '58' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));

    await waitFor(() => expect(mocks.updates.length).toBe(1));
    expect(mocks.updates[0]).toEqual({ resting_hr_bpm: 58 });
  });
});

/* Revisor p22: FC de repouso vazia, «60,,», «Metas», «Sair sem guardar»: o texto ficava no campo e as Metas já não
   se guardavam (o travão via um número ilegível). «Sair sem guardar» limpa também os textos dos campos. */
describe('Perfil — «Sair sem guardar» limpa o texto dos campos de número', () => {
  beforeEach(() => {
    mocks.updates.length = 0;
    useAppStore.setState({
      profile: { ...PROFILE, resting_hr_bpm: null },
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
    });
  });

  it('«60,,» na FC de repouso, «Sair sem guardar»: o campo fica vazio e as Metas guardam-se', async () => {
    render(<Perfil />);
    const campo = screen.getByLabelText(/FC (em|de) repouso/i);
    fireEvent.input(campo, { target: { value: '60,,' } });
    fireEvent.change(campo, { target: { value: '60,,' } });
    fireEvent.blur(campo);
    expect(document.getElementById(`${campo.id}-erro`)).not.toBeNull();
    abrirMetas();
    fireEvent.click(await screen.findByRole('button', { name: 'Sair sem guardar' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: /Metas/ })).toHaveAttribute('aria-selected', 'true'));
    expect(campo).toHaveValue('');
    expect(document.getElementById(`${campo.id}-erro`)).toBeNull();
    expect(campo).not.toHaveAttribute('aria-invalid');
    sujarCalorias('2222');
    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));
    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0]).toEqual({ calorie_goal: 2222 });
  });

  it('o contrário: sem descartar, o texto escrito fica no campo', () => {
    render(<Perfil />);
    const campo = screen.getByLabelText(/FC (em|de) repouso/i);
    fireEvent.change(campo, { target: { value: '60,,' } });
    expect(campo).toHaveValue('60,,');
  });
});

describe('Perfil — Altura (height_cm) sem pontuação', () => {
  beforeEach(() => {
    mocks.updates.length = 0;
    useAppStore.setState({
      profile: { ...PROFILE, height_cm: 180 },
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
    });
  });

  it('um valor com casa decimal (1.75) falha a validação e impede gravação', async () => {
    render(<Perfil />);
    abrirMetas();
    fireEvent.change(screen.getByDisplayValue('180'), { target: { value: '1.75' } });
    const saveBtn = screen.getByRole('button', { name: /Guardar altera/ });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    // Como falha, o botão continua ativo (isDirty=true) e não há chamadas ao Supabase
    await waitFor(() => expect(saveBtn).not.toBeDisabled());
    expect(mocks.updates.length).toBe(0);
  });

  it('uma altura impossível fica com o erro no campo; um valor antigo em que ninguém mexeu não trava', async () => {
    useAppStore.setState({ profile: { ...PROFILE, height_cm: 1800 } });
    render(<Perfil />);
    const altura = document.getElementById('perfil-altura');
    fireEvent.change(altura, { target: { value: '1750' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));
    await waitFor(() => expect(altura).toHaveFocus());
    expect(altura).toHaveAccessibleDescription('1750 cm está fora do possível. Escreve um valor entre 90 e 250 cm.');
    expect(altura).toHaveAttribute('aria-invalid', 'true');
    expect(mocks.updates.length).toBe(0);
    fireEvent.change(altura, { target: { value: '1800' } });
    expect(altura).not.toHaveAttribute('aria-invalid');
    fireEvent.change(document.getElementById('perfil-nome'), { target: { value: 'Rui' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));
    await waitFor(() => expect(mocks.updates.length).toBe(1));
  });

  it('um valor inteiro (175) passa na validação e é gravado', async () => {
    render(<Perfil />);
    abrirMetas();
    fireEvent.change(screen.getByDisplayValue('180'), { target: { value: '175' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));

    await waitFor(() => expect(mocks.updates.length).toBe(1));
    expect(mocks.updates[0]).toEqual({ height_cm: 175 });
  });
});


// Ponto 2 do handoff: a ação de cada separador do Perfil vive na barra de
// ação fixa (ActionBar), não no fim do carrossel — antes ficava abaixo da
// dobra, à altura do separador mais alto dos quatro.
describe('Perfil — ação na ActionBar', () => {
  beforeEach(() => {
    mocks.updates.length = 0;
    useAppStore.setState({
      profile: PROFILE,
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
      shoes: [],
      runs: [],
    });
  });

  it('mostra "Guardar alterações" dentro da barra', () => {
    render(<Perfil />);
    const bar = screen.getByTestId('action-bar');
    expect(bar).toContainElement(screen.getByRole('button', { name: /Guardar altera/ }));
  });

  it('no separador Armário não há barra: o "+" de sapatilhas vive no cartão (bug #62)', async () => {
    render(<Perfil />);
    // Era "Equipa." (com srLabel "Equipamento"); desde a fase C dos bugs
    // #48/#52 é "Armário" — sapatilhas e despensa — e cabe sem abreviar.
    fireEvent.click(screen.getByRole('tab', { name: /Armário/ }));
    // O Armário tem submenus (Treino, Alimentação, Equipamento): as sapatilhas
    // estão em Equipamento.
    fireEvent.click(await screen.findByRole('tab', { name: 'Equipamento' }));
    const botao = await screen.findByRole('button', { name: 'Adicionar sapatilhas' });
    expect(screen.queryByTestId('action-bar')).not.toBeInTheDocument();
    expect(botao).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Guardar altera/ })).not.toBeInTheDocument();
  });
});

/* Auditoria a11y (passagem "harden"): as etiquetas do Perfil eram só
   visuais — 17 campos chegavam ao leitor de ecrã sem nome. Cada uma passou
   a ter htmlFor com o id do campo. getByLabelText falha se a ligação se
   perder num refactor futuro. */
describe('Perfil — etiquetas programáticas', () => {
  beforeEach(() => {
    mocks.updates.length = 0;
    useAppStore.setState({
      profile: PROFILE,
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
      shoes: [],
      runs: [],
    });
  });

  it('encontra os campos pelo nome da etiqueta', () => {
    render(<Perfil />);
    expect(screen.getByLabelText('Nome')).toHaveValue('Atleta');
    expect(screen.getByLabelText('Género')).toHaveValue('M');
    expect(screen.getByLabelText('Altura (cm)')).toHaveValue('180');
    expect(screen.getByLabelText(/Calorias \(kcal\/dia\)/)).toHaveValue('2100');
  });

  it('nenhum input/select do Perfil fica sem nome acessível', () => {
    const { container } = render(<Perfil />);
    const semNome = [...container.querySelectorAll('input, select, textarea')].filter((el) => {
      if (el.getAttribute('aria-label')) return false;
      if (el.id && container.querySelector(`label[for="${el.id}"]`)) return false;
      if (el.closest('label')) return false;
      return true;
    });
    expect(semNome.map((el) => el.outerHTML.slice(0, 80))).toEqual([]);
  });
});

/* A Vitrina (2026-09-22): o separador onde vive a BadgesCard. Nasceu com
   dois cartões (badges + Palmarés) e na fase C ficou só com um — os testes
   dos medalhões foram-se com eles. O que interessa aqui continua a ser o
   separador, não o cartão: que ele monta o que tem de montar, que não suja o
   rascunho do Perfil e que não pede para guardar nada. O conteúdo da Vitrina
   em isolamento é de BadgesCard.test.jsx. */
describe('Perfil — Vitrina', () => {
  const abrirVitrina = () => fireEvent.click(screen.getByRole('tab', { name: 'Vitrina' }));

  beforeEach(() => {
    mocks.updates.length = 0;
    useAppStore.setState({
      profile: PROFILE,
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
      shoes: [],
      raceEvents: [],
      runs: [],
      coachPlans: [],
      coachPlanItems: [],
      editingRaceId: null,
      openCreationMode: null,
    });
  });

  it('monta a Vitrina dos badges; o "Onde estás" só aparece quando há números para ele (BadgesCard.test.jsx)', () => {
    render(<Perfil />);
    abrirVitrina();
    expect(screen.getByTestId('badges-card')).toBeInTheDocument();
    expect(screen.queryByTestId('badges-onde-estas')).not.toBeInTheDocument();
  });

  it('a Vitrina não suja o rascunho: sair para outro separador não pede confirmação', () => {
    render(<Perfil />);
    abrirVitrina();
    expect(screen.getByTestId('badges-card')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Pessoal' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('não mostra "Guardar alterações" nem nenhum outro botão de ação na barra', () => {
    render(<Perfil />);
    abrirVitrina();
    const bar = screen.queryByTestId('action-bar');
    expect(bar).not.toBeInTheDocument();
  });
});

describe('Perfil — notificações da Carol (P.6)', () => {
  beforeEach(() => {
    mocks.updates.length = 0;
    push.result = { ok: true, error: null };
    useAppStore.setState({
      profile: PROFILE,
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
    });
  });

  it('começa desligado; ligar mostra as preferências e grava só o que mudou', async () => {
    render(<Perfil />);
    abrirMetas();
    expect(screen.queryByTestId('perfil-carol-push-prefs')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Ativar notificações da Carol'));
    await waitFor(() => expect(screen.getByTestId('perfil-carol-push-prefs')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('No máximo, por dia'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('A partir das'), { target: { value: '8' } });
    const silencio = screen.getByRole('button', { name: 'Dias sem registos' });
    expect(silencio).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(silencio);
    expect(silencio).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));
    await waitFor(() => expect(mocks.updates.length).toBe(1));
    expect(mocks.updates[0]).toEqual({
      carol_push_enabled: true,
      carol_push_max_per_day: 2,
      carol_push_start_hour: 8,
      carol_push_types: ['intervention', 'race_morning', 'race_eve', 'race_conflict', 'race_after', 'block_end', 'missed_workout', 'week_review', 'leaderboard', 'percentile_ready'],
    });
  });

  it('se o browser recusar a permissão, o interruptor fica desligado', async () => {
    push.result = { ok: false, error: 'Notificações bloqueadas.' };
    render(<Perfil />);
    abrirMetas();
    fireEvent.click(screen.getByLabelText('Ativar notificações da Carol'));
    // O pedido de permissão resolve-se; o interruptor não chega a ligar.
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByLabelText('Ativar notificações da Carol')).toBeInTheDocument();
    expect(screen.queryByTestId('perfil-carol-push-prefs')).not.toBeInTheDocument();
  });

  it('sem nenhum momento: "não te chama", salvo os avisos do Troféu ligados (esses não passam pelos momentos)', () => {
    useAppStore.setState({ profile: { ...PROFILE, carol_push_enabled: true, carol_push_types: [] } });
    const { unmount } = render(<Perfil />);
    abrirMetas();
    expect(screen.getByText('Sem nenhum momento escolhido, a Carol não te chama.')).toBeInTheDocument();
    unmount();
    useAppStore.setState({
      cup: {
        ...CUP_EMPTY, status: 'ready', userId: 'user-1',
        editions: [{ id: 'ed-1', status: 'aberta', entry_mode: 'por_jornada', results_source: 'adaptador', notifications_enabled: true, competition: { short_name: 'Troféu de Cascais', round_label: 'Jornada' } }],
        enrollments: [{ id: 'enr-1', edition_id: 'ed-1', status: 'ativa', entry_by: 'atleta', notify_results: true }],
        catalog: { 'ed-1': { status: 'ready', rounds: [], courses: [], overrides: [], categories: [], teams: [] } },
      },
    });
    try {
      render(<Perfil />);
      abrirMetas();
      expect(screen.getByText('Sem nenhum momento escolhido, a Carol não te chama. Ficam só os avisos do Troféu que ligaste abaixo.')).toBeInTheDocument();
    } finally {
      useAppStore.setState({ cup: CUP_EMPTY });
    }
  });

  it('é independente da água: ligar a Carol não mexe nos lembretes de água', async () => {
    render(<Perfil />);
    abrirMetas();
    fireEvent.click(screen.getByLabelText('Ativar notificações da Carol'));
    await waitFor(() => expect(screen.getByTestId('perfil-carol-push-prefs')).toBeInTheDocument());
    expect(screen.getByLabelText('Ativar lembretes de água')).toBeInTheDocument();
  });

  it('as boas-vindas (ação P.11): sempre visíveis, ligadas sem a coluna, e desligar grava só isso', async () => {
    render(<Perfil />);
    abrirMetas();
    // Com as notificações da Carol desligadas, o interruptor continua lá.
    expect(screen.queryByTestId('perfil-carol-push-prefs')).not.toBeInTheDocument();
    const interruptor = screen.getByLabelText('Desativar boas-vindas ao abrir a app');
    expect(interruptor).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(interruptor);
    expect(screen.getByLabelText('Ativar boas-vindas ao abrir a app')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: /Guardar altera/ }));
    await waitFor(() => expect(mocks.updates.length).toBe(1));
    expect(mocks.updates[0]).toEqual({ carol_welcome_enabled: false });
  });

  it('as boas-vindas desligadas no perfil aparecem desligadas', () => {
    useAppStore.setState({ profile: { ...PROFILE, carol_welcome_enabled: false } });
    render(<Perfil />);
    abrirMetas();
    expect(screen.getByLabelText('Ativar boas-vindas ao abrir a app')).toHaveAttribute('aria-pressed', 'false');
  });

  /* Os avisos do Troféu (specs/trofeu.md §8, Fase 5): só a inscritos. Sem
     inscrição o separador fica como era — nem o bloco nem nenhuma leitura de
     tabelas da competição (CupNoticePrefs.test.jsx cobre o bloco). */
  it('avisos do Troféu: sem inscrição, nada — nem bloco nem leituras cup_*', () => {
    mocks.from.length = 0;
    render(<Perfil />);
    expect(screen.queryByTestId('perfil-cup-avisos')).not.toBeInTheDocument();
    expect(mocks.from.filter((t) => String(t).startsWith('cup_'))).toEqual([]);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('avisos do Troféu: inscrito, o bloco entre as Notificações da Carol e as boas-vindas, fora do rascunho', async () => {
    const realUpdate = useAppStore.getState().updateEnrollment;
    const updateEnrollment = vi.fn().mockResolvedValue({ ok: true, data: {} });
    useAppStore.setState({
      updateEnrollment,
      session: { user: { id: 'user-1', email: 'atleta@ironhealth.app' } },
      cup: {
        ...CUP_EMPTY, status: 'ready', userId: 'user-1',
        editions: [{ id: 'ed-1', status: 'aberta', entry_mode: 'por_jornada', results_source: 'adaptador', notifications_enabled: false, competition: { short_name: 'Troféu de Cascais', round_label: 'Jornada' } }],
        enrollments: [{ id: 'enr-1', edition_id: 'ed-1', status: 'ativa', entry_by: 'atleta', notify_results: true }],
        catalog: { 'ed-1': { status: 'ready', rounds: [], courses: [], overrides: [], categories: [], teams: [] } },
      },
    });
    try {
      render(<Perfil />);
      const bloco = screen.getByTestId('perfil-cup-avisos');
      expect(bloco).toHaveAccessibleName('Avisos · Troféu de Cascais');
      const push = screen.getByTestId('perfil-carol-push');
      const welcome = screen.getByTestId('perfil-carol-welcome');
      expect(push.compareDocumentPosition(bloco) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(bloco.compareDocumentPosition(welcome) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // As Notificações da Carol estão desligadas (rascunho): a nota di-lo.
      expect(within(bloco).getByTestId('perfil-cup-avisos-sem-push')).toBeInTheDocument();
      const classificacao = within(bloco).getByRole('switch', { name: 'Classificação' });
      expect(classificacao).toBeChecked();
      // Fora do rascunho: grava logo pela inscrição, e o Perfil não fica com nada por gravar.
      fireEvent.click(classificacao);
      await waitFor(() => expect(updateEnrollment).toHaveBeenCalledWith('enr-1', { notify_results: false }));
      expect(mocks.updates).toEqual([]);
      let permitido;
      act(() => { permitido = useAppStore.getState().setActiveTab('ginasio'); });
      expect(permitido).toBe(true);
    } finally {
      useAppStore.setState({ cup: CUP_EMPTY, updateEnrollment: realUpdate });
    }
  });
});


/* Bug #41 (2026-09-22): Metas só com objetivos. Altura e peso atual são
   medições (Pessoal); os pedidos de notificações vivem no separador Coach;
   Metas diz o que é e leva à Carol para os afinar. Os separadores estão
   todos montados — o separador de um campo é a .tab-swipe-page onde vive. */
describe('Perfil — reorganização das Metas (#41)', () => {
  const separadorDe = (el) => el.closest('.tab-swipe-page')?.querySelector('h2.sr-only')?.textContent;

  beforeEach(() => {
    mocks.updates.length = 0;
    useAppStore.setState({
      profile: PROFILE,
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
      coachIntent: null,
    });
  });

  it('altura e peso atual estão no Pessoal, não em Metas', () => {
    render(<Perfil />);
    expect(separadorDe(screen.getByLabelText('Altura (cm)'))).toBe('Pessoal');
    expect(separadorDe(screen.getByLabelText('Peso atual (kg)'))).toBe('Pessoal');
  });

  it('os objetivos continuam em Metas', () => {
    render(<Perfil />);
    expect(separadorDe(screen.getByLabelText(/Calorias/))).toBe('Metas');
    expect(separadorDe(screen.getByText('Objetivos corporais'))).toBe('Metas');
    expect(separadorDe(screen.getByTestId('perfil-metas-coach-nota'))).toBe('Metas');
  });

  it('as notificações (água e Carol) passaram para o separador Carol', () => {
    render(<Perfil />);
    expect(separadorDe(screen.getByText('Lembretes de água'))).toBe('Carol');
    expect(separadorDe(screen.getByTestId('perfil-carol-push'))).toBe('Carol');
    expect(separadorDe(screen.getByTestId('perfil-notificacoes'))).toBe('Carol');
  });

  // Bug #42 (2026-09-22): "Comparar-me com o meu escalão" vive na Vitrina.
  it('a comparação com o escalão está na Vitrina, não no Pessoal', () => {
    render(<Perfil />);
    expect(separadorDe(screen.getByTestId('perfil-privacidade-tabelas'))).toBe('Vitrina');
  });

  it('Metas explica que são objetivos a afinar com a Carol e leva ao chat com a pergunta', () => {
    render(<Perfil />);
    const intro = screen.getByTestId('perfil-metas-intro');
    expect(separadorDe(intro)).toBe('Metas');
    expect(intro.textContent).toMatch(/objetivos teus/);
    fireEvent.click(screen.getByTestId('perfil-metas-carol'));
    const { coachIntent, activeTab } = useAppStore.getState();
    expect(coachIntent).toMatchObject({ kind: 'say' });
    expect(coachIntent.text).toMatch(/definir os meus objetivos/);
    expect(activeTab).toBe('coach');
  });

  // Revisão pré-deploy da Vaga 1: com alterações por gravar, o pedido à
  // Carol ficava pendurado se o atleta cancelasse a saída — e era enviado
  // sozinho, em nome dele, da próxima vez que abrisse o chat.
  it('cancelar a saída para o Coach não deixa o pedido à Carol pendurado', () => {
    render(<Perfil />);
    abrirMetas();
    sujarCalorias('2222');
    fireEvent.click(screen.getByTestId('perfil-metas-carol'));
    expect(useAppStore.getState().activeTab).toBe('perfil');
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(useAppStore.getState().coachIntent).toBeNull();
  });
});

/* Onde treinas (ação 5.6, push B): a cidade de treino, para a Carol ver a
   previsão dos treinos. Procura-se, escolhe-se da lista, e as quatro colunas
   gravam-se juntas com o Guardar — procurar, só por si, não suja nada. */
describe('Perfil — onde treinas (ação 5.6)', () => {
  const LISBOA = { id: '2267057', label: 'Lisboa, Portugal', lat: 38.72509, lon: -9.1498, altitudeM: 54 };
  const MADRID = { id: '3117735', label: 'Madrid, Espanha', lat: 40.4165, lon: -3.70256, altitudeM: 657 };
  const COM_CIDADE = { ...PROFILE, training_city: 'Covilhã, Portugal', training_lat: 40.28106, training_lon: -7.50504, training_altitude_m: 703 };
  const campo = () => within(screen.getByTestId('perfil-onde-treinas'));
  const procurar = (texto) => {
    fireEvent.change(screen.getByLabelText('Onde treinas'), { target: { value: texto } });
    fireEvent.click(campo().getByRole('button', { name: 'Procurar' }));
  };
  const guardar = () => screen.getByRole('button', { name: /Guardar altera/ });

  beforeEach(() => {
    mocks.updates.length = 0;
    lugar.search = vi.fn(() => Promise.resolve([LISBOA]));
    useAppStore.setState({
      profile: PROFILE,
      session: { user: { email: 'atleta@ironhealth.app' } },
      navGuard: null,
      activeTab: 'perfil',
    });
  });

  // 7.ª crítica: o «Procurar» desativado diz porquê, à vista e na descrição acessível.
  it('com menos de 2 letras, o «Procurar» está desativado e diz porquê', () => {
    render(<Perfil />);
    const botao = campo().getByRole('button', { name: 'Procurar' });
    expect(botao).toBeDisabled();
    expect(botao).toHaveAccessibleDescription('Escreve pelo menos 2 letras para procurar.');
    fireEvent.change(screen.getByLabelText('Onde treinas'), { target: { value: 'Li' } });
    expect(botao).toBeEnabled();
    expect(botao).not.toHaveAccessibleDescription();
    expect(screen.queryByTestId('perfil-onde-treinas-dica')).toBeNull();
  });

  it('procura, confirma o sítio e grava as quatro colunas juntas', async () => {
    render(<Perfil />);
    procurar('lisboa');
    expect(lugar.search).toHaveBeenCalledWith('lisboa');
    const escolha = await campo().findByRole('button', { name: 'Lisboa, Portugal' });
    expect(campo().getByText('Encontrei. É aqui?')).toBeInTheDocument();
    fireEvent.click(escolha);
    expect(screen.getByTestId('perfil-onde-treinas-cidade')).toHaveTextContent('Lisboa, Portugal');
    // O foco não se perde: fica no "Mudar", que diz a cidade escolhida.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Mudar onde treinas (Lisboa, Portugal)' }));

    fireEvent.click(guardar());
    await waitFor(() => expect(mocks.updates.length).toBe(1));
    expect(mocks.updates[0]).toEqual({
      training_city: 'Lisboa, Portugal', training_lat: 38.72509, training_lon: -9.1498, training_altitude_m: 54,
    });
  });

  // 21.ª crítica, n.º 13: a cidade escrita e não escolhida perdia-se, com «Guardado com sucesso».
  it('escrita e não escolhida: guardar não grava nem diz «Guardado», e o campo diz para escolher', async () => {
    render(<Perfil />);
    fireEvent.change(screen.getByLabelText('Onde treinas'), { target: { value: 'Lisboa' } });
    fireEvent.click(guardar());
    await waitFor(() => expect(screen.getByLabelText('Onde treinas')).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getAllByText('Toca em «Procurar» e escolhe a cidade.').length).toBeGreaterThan(0);
    expect(mocks.updates).toHaveLength(0);
    expect(screen.queryByText('Guardado com sucesso')).toBeNull();
    // E sair pergunta.
    expect(useAppStore.getState().navGuard).toBeTruthy();
  });

  /* Revisão de 9959ce60 (bloqueador): «Braga» escrita e não procurada, «Metas» sem perguntar, o guardar travava no
     campo escondido e o aviso voltava sem saída; só «Sair sem guardar» saía, e perdia a meta. Agora sair do
     separador pergunta, e «Guardar e sair» fica no campo à vista. */
  it('cidade por escolher: sair de «Pessoal» pergunta, e «Guardar e sair» fica no campo à vista', async () => {
    render(<Perfil />);
    fireEvent.change(screen.getByLabelText('Onde treinas'), { target: { value: 'Braga' } });
    abrirMetas();
    expect(screen.getByText('Tens alterações por guardar')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Metas/ })).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar e sair' }));
    await waitFor(() => expect(screen.queryByText('Tens alterações por guardar')).toBeNull());
    expect(screen.getByLabelText('Onde treinas')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Onde treinas')).toBeVisible();
    expect(mocks.updates).toHaveLength(0);
    // «Sair sem guardar» larga a cidade e abre «Metas»; a meta guarda-se.
    abrirMetas();
    fireEvent.click(screen.getByRole('button', { name: 'Sair sem guardar' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: /Metas/ })).toHaveAttribute('aria-selected', 'true'));
    sujarCalorias('2222');
    fireEvent.click(guardar());
    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0]).toEqual({ calorie_goal: 2222 });
    await waitFor(() => expect(screen.queryByText('Tens alterações por guardar')).toBeNull());
  });

  it('o contrário: sem nada escrito na procura, guardar segue como sempre e sair não pergunta', () => {
    render(<Perfil />);
    expect(screen.getByLabelText('Onde treinas')).not.toHaveAttribute('aria-invalid');
    expect(useAppStore.getState().navGuard).toBeFalsy();
  });

  // 21.ª crítica, n.º 31: a procurar, o «Procurar» desativava-se e o foco caía no início da página.
  it('a procurar, o «Procurar» continua focável e não procura duas vezes', async () => {
    let fim;
    lugar.search = vi.fn(() => new Promise((r) => { fim = r; }));
    render(<Perfil />);
    fireEvent.change(screen.getByLabelText('Onde treinas'), { target: { value: 'lisboa' } });
    const botao = campo().getByRole('button', { name: /Procurar|A procurar/ });
    fireEvent.click(botao);
    expect(botao).not.toBeDisabled();
    expect(botao).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(botao);
    expect(lugar.search).toHaveBeenCalledTimes(1);
    await act(async () => { fim([LISBOA]); });
  });

  it('com vários, escolhe-se o certo', async () => {
    lugar.search = vi.fn(() => Promise.resolve([{ ...MADRID, id: 'co', label: 'Madrid, Colômbia' }, MADRID]));
    render(<Perfil />);
    procurar('madrid');
    fireEvent.click(await campo().findByRole('button', { name: 'Madrid, Espanha' }));
    expect(screen.getByTestId('perfil-onde-treinas-cidade')).toHaveTextContent('Madrid, Espanha');
    fireEvent.click(guardar());
    await waitFor(() => expect(mocks.updates.length).toBe(1));
    expect(mocks.updates[0].training_city).toBe('Madrid, Espanha');
  });

  it('procurar não suja o rascunho; sem resultados ou com erro, diz-o', async () => {
    const calado = vi.spyOn(console, 'error').mockImplementation(() => {});
    lugar.search = vi.fn()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('open-meteo 503'));
    render(<Perfil />);
    procurar('xqzwv');
    expect(await campo().findByText(/Não encontrei esse sítio/)).toBeInTheDocument();
    // Desde a 21.ª crítica (n.º 13), o texto escrito e não escolhido conta como pendente: «Guardar» fica ativo para
    // dizer «Toca em «Procurar» e escolhe a cidade.», mas não grava nada.
    fireEvent.click(guardar());
    procurar('lisboa');
    expect(await campo().findByText('Não consegui procurar agora. Tenta daqui a pouco.')).toBeInTheDocument();
    fireEvent.click(guardar());
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(mocks.updates).toHaveLength(0);
    calado.mockRestore();
  });

  it('com cidade no perfil mostra-a; Tirar limpa as quatro colunas', async () => {
    useAppStore.setState({ profile: COM_CIDADE });
    render(<Perfil />);
    expect(screen.getByTestId('perfil-onde-treinas-cidade')).toHaveTextContent('Covilhã, Portugal');
    expect(screen.queryByLabelText('Onde treinas')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tirar onde treinas' }));
    expect(screen.getByLabelText('Onde treinas')).toHaveValue('');
    expect(document.activeElement).toBe(screen.getByLabelText('Onde treinas'));
    fireEvent.click(guardar());
    await waitFor(() => expect(mocks.updates.length).toBe(1));
    expect(mocks.updates[0]).toEqual({
      training_city: null, training_lat: null, training_lon: null, training_altitude_m: null,
    });
  });

  it('Mudar abre a procura com o nome; Cancelar volta à cidade sem sujar nada', () => {
    useAppStore.setState({ profile: COM_CIDADE });
    render(<Perfil />);
    fireEvent.click(screen.getByRole('button', { name: 'Mudar onde treinas (Covilhã, Portugal)' }));
    expect(screen.getByLabelText('Onde treinas')).toHaveValue('Covilhã');
    expect(document.activeElement).toBe(screen.getByLabelText('Onde treinas'));
    fireEvent.click(campo().getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByTestId('perfil-onde-treinas-cidade')).toHaveTextContent('Covilhã, Portugal');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Mudar onde treinas/ }));
    expect(guardar()).toBeDisabled();
  });
});

describe('Perfil — Tutorial da App', () => {
  it('clicar em "Ver tutorial da app" ativa tutorialOpen no store', () => {
    useAppStore.setState({
      profile: PROFILE,
      session: { user: { email: 'atleta@ironhealth.app' } },
      tutorialOpen: false,
    });
    render(<Perfil />);
    fireEvent.click(screen.getByRole('tab', { name: /^Carol/ }));
    const tutorialBtn = screen.getByRole('button', { name: /Ver tutorial da app/i });
    expect(tutorialBtn).toBeInTheDocument();
    fireEvent.click(tutorialBtn);
    expect(useAppStore.getState().tutorialOpen).toBe(true);
  });
});


/* Os interruptores («v1 lite», 2026-11-22): com as conquistas desligadas, a Vitrina sai do
   carrossel; com o tutorial desligado, o «Ver tutorial da app» sai; com a água desligada, a meta e
   os lembretes de água saem. Ligados, ficam (o resto deste ficheiro já os usa). */
describe('Perfil — interruptores da v1 lite', () => {
  let base;
  beforeEach(async () => {
    ({ FEATURE_BASE: base } = await import('../../store/featureFlagsSlice'));
    useAppStore.setState({
      profile: PROFILE, session: { user: { email: 'atleta@ironhealth.app' } }, navGuard: null, activeTab: 'perfil',
      featureFlags: { ...base, badges: false, tutorial: false, water: false },
    });
  });
  afterEach(() => useAppStore.setState({ featureFlags: { ...base } }));

  it('sem conquistas, tutorial nem água: a Vitrina, o tutorial, a meta e os lembretes de água saem', () => {
    render(<Perfil />);
    expect(screen.queryByRole('tab', { name: /Vitrina/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /Armário/ })).toBeInTheDocument();
    expect(screen.queryByText(/Ver tutorial da app/)).toBeNull();
    expect(screen.queryByLabelText(/Meta água/)).toBeNull();
    expect(screen.queryByText(/Lembretes de água/)).toBeNull();
  });

  it('ligados, voltam', () => {
    useAppStore.setState({ featureFlags: { ...base } });
    render(<Perfil />);
    expect(screen.getByRole('tab', { name: /Vitrina/ })).toBeInTheDocument();
    expect(screen.getByText(/Ver tutorial da app/)).toBeInTheDocument();
    expect(screen.getByText(/Lembretes de água/)).toBeInTheDocument();
  });
});

// 20.ª crítica, P1 2: um desenho novo (escrever num campo) subia a página ao topo; só a troca de separador sobe.
describe('Perfil — o scroll fica onde está', () => {
  beforeEach(() => {
    useAppStore.setState({ profile: PROFILE, session: { user: { email: 'atleta@ironhealth.app' } }, navGuard: null, activeTab: 'perfil' });
  });
  afterEach(() => vi.restoreAllMocks());

  it('escrever num campo não sobe ao topo; trocar de separador sobe (conquistas desligadas, o caso normal)', () => {
    useAppStore.setState({ featureFlags: { ...(useAppStore.getState().featureFlags || {}), badges: false } });
    render(<Perfil />);
    const sobe = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    abrirMetas();
    expect(sobe).toHaveBeenCalledTimes(1);
    sobe.mockClear();
    const calorias = screen.getByDisplayValue('2100');
    fireEvent.change(calorias, { target: { value: '2200' } });
    fireEvent.change(calorias, { target: { value: '2300' } });
    expect(sobe).not.toHaveBeenCalled();
  });
});
