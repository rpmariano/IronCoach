import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAppNavigationHistory } from './appNavigationHistory';
import { useAppStore } from '../store';
import { useEscapeClose } from '../components/shared/Sheet';

// Bug relatado 2026-08-30: o botão/gesto de "voltar" do telemóvel fechava
// a app inteira em vez de voltar ao ecrã anterior — quer a navegar entre
// separadores (Início, Coach, Dashboard...), quer a sair de um ecrã de
// registo/edição. Uma primeira correção só cobria o segundo caso.
function firePopState() {
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function setup(initialProps) {
  const setActiveTab = vi.fn();
  const closeTopScreen = vi.fn();
  const utils = renderHook(
    (props) => useAppNavigationHistory({ setActiveTab, closeTopScreen, ...props }),
    { initialProps: { activeTab: 'home', isCreatingOrEditing: false, ready: true, ...initialProps } },
  );
  return { ...utils, setActiveTab, closeTopScreen };
}

describe('useAppNavigationHistory', () => {
  beforeEach(() => {
    useAppStore.setState({ navGuard: null });
    vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    vi.spyOn(window.history, 'back').mockImplementation(() => {});
  });

  /* 14.ª crítica, P3: no primeiro ecrã, o «voltar» com o menu + aberto saía da app. */
  it('no primeiro ecrã, abrir uma folha empilha uma entrada só para ela; o «voltar» fecha-a e não sai', () => {
    const { setActiveTab } = setup();
    const onClose = vi.fn();
    const folha = renderHook(() => useEscapeClose(onClose));
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    window.history.pushState.mockClear();
    act(() => { firePopState(); });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(setActiveTab).not.toHaveBeenCalled();
    // A entrada era da folha: não se repõe.
    expect(window.history.pushState).not.toHaveBeenCalled();
    folha.unmount();
    expect(window.history.back).not.toHaveBeenCalled();
  });

  /* 15.ª crítica, P1: o «+» numa sessão nova saía da app. A folha fechava, o history.back() da entrada
     dela cruzava com o pushState do registo que a escolha abria, e o «back» tirava a do registo. Uma
     escolha que abre um ecrã nunca recua o histórico: a entrada da folha passa a ser a do ecrã. */
  it('fechada por outro caminho (o ✕ ou uma escolha), não recua o histórico; a entrada fica de sobra', () => {
    const { setActiveTab } = setup();
    const onClose = vi.fn();
    const folha = renderHook(() => useEscapeClose(onClose));
    folha.unmount();
    expect(window.history.back).not.toHaveBeenCalled();
    // 18.ª crítica, P2: um «voltar» no primeiro ecrã gasta-a e segue (era uma entrada morta).
    act(() => { firePopState(); });
    expect(onClose).not.toHaveBeenCalled();
    expect(setActiveTab).not.toHaveBeenCalled();
    expect(window.history.back).toHaveBeenCalledTimes(1);
  });

  it('o «+» abre um registo: a entrada da folha passa a ser a do registo, sem back nem entrada a mais', () => {
    const { rerender, closeTopScreen } = setup();
    const folha = renderHook(() => useEscapeClose(vi.fn()));
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    folha.unmount();
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true });
    expect(window.history.back).not.toHaveBeenCalled();
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    // O «voltar» fecha o registo.
    act(() => { firePopState(); });
    expect(closeTopScreen).toHaveBeenCalledTimes(1);
  });

  /* Revisão da 15.ª crítica: fechar um registo pelo ✕ ou pelo «descartar» empilhava outra entrada. */
  it('o registo fechado por dentro desempilha: nenhuma entrada a mais, e a seguinte navegação reusa a dele', () => {
    const { rerender, setActiveTab, closeTopScreen } = setup();
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true });
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    rerender({ activeTab: 'home', isCreatingOrEditing: false, ready: true }); // o ✕
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    expect(window.history.back).not.toHaveBeenCalled();
    // Abrir outro registo usa a entrada que sobrou.
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true });
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    act(() => { firePopState(); });
    expect(closeTopScreen).toHaveBeenCalledTimes(1);
    expect(setActiveTab).not.toHaveBeenCalled();
  });

  /* 16.ª crítica, P3: depois do ✕, o «voltar» gastava a entrada de sobra e ficava onde estava. */
  it('depois do ✕ de um registo, o «voltar» recua logo para o separador anterior', () => {
    const { rerender, setActiveTab } = setup();
    rerender({ activeTab: 'calendario', isCreatingOrEditing: false, ready: true });
    rerender({ activeTab: 'calendario', isCreatingOrEditing: true, ready: true });
    rerender({ activeTab: 'calendario', isCreatingOrEditing: false, ready: true }); // o ✕
    window.history.pushState.mockClear();
    act(() => { firePopState(); });
    expect(setActiveTab).toHaveBeenCalledWith('home');
    expect(window.history.pushState).not.toHaveBeenCalled();
    // No Início, a entrada do Calendário ficou de sobra: a navegação seguinte reusa-a, sem empilhar outra.
    rerender({ activeTab: 'home', isCreatingOrEditing: false, ready: true });
    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true });
    expect(window.history.pushState).not.toHaveBeenCalled();
    // E o «voltar» seguinte volta ao Início.
    setActiveTab.mockClear();
    act(() => { firePopState(); });
    expect(setActiveTab).toHaveBeenCalledWith('home');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a app que arranca já dentro de um registo (reposto) — o "voltar" fecha-o, não sai da app', () => {
    const { closeTopScreen } = setup({ activeTab: 'corrida', isCreatingOrEditing: true });
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    act(() => { firePopState(); });
    expect(closeTopScreen).toHaveBeenCalledTimes(1);
  });

  it('BUG CORRIGIDO — mudar de separador empilha uma entrada de histórico', () => {
    const { rerender } = setup();
    expect(window.history.pushState).not.toHaveBeenCalled();

    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true });

    expect(window.history.pushState).toHaveBeenCalledTimes(1);
  });

  it('BUG CORRIGIDO — gesto de voltar depois de mudar de separador restaura o separador anterior, não sai da app', () => {
    const { rerender, setActiveTab } = setup();
    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true });
    rerender({ activeTab: 'perfil', isCreatingOrEditing: false, ready: true });

    act(() => { firePopState(); });

    expect(setActiveTab).toHaveBeenCalledWith('coach');
  });

  it('vários "voltar" seguidos percorrem a pilha em ordem até ao separador inicial', () => {
    const { rerender, setActiveTab } = setup();
    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true });
    rerender({ activeTab: 'perfil', isCreatingOrEditing: false, ready: true });

    act(() => { firePopState(); }); // → coach
    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true }); // reflete o setActiveTab do teste
    act(() => { firePopState(); }); // → home

    expect(setActiveTab).toHaveBeenNthCalledWith(1, 'coach');
    expect(setActiveTab).toHaveBeenNthCalledWith(2, 'home');
  });

  it('sem nada empilhado (app acabada de abrir), "voltar" não faz nada — deixa sair', () => {
    const { setActiveTab, closeTopScreen } = setup();
    act(() => { firePopState(); });

    expect(setActiveTab).not.toHaveBeenCalled();
    expect(closeTopScreen).not.toHaveBeenCalled();
  });

  it('abrir um ecrã de registo/edição empilha uma entrada; "voltar" fecha-o em vez de sair', () => {
    const { rerender, closeTopScreen } = setup();
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true });

    act(() => { firePopState(); });

    expect(closeTopScreen).toHaveBeenCalledTimes(1);
  });

  it('BUG CORRIGIDO — alterações por gravar (navGuard ativo) travam o "voltar" sobre um ecrã de registo, tal como o X/Cancelar', () => {
    const guard = vi.fn().mockReturnValue(false);
    useAppStore.setState({ navGuard: guard });

    const { rerender, closeTopScreen } = setup();
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true });
    window.history.pushState.mockClear();

    act(() => { firePopState(); });

    expect(guard).toHaveBeenCalledWith(null);
    expect(closeTopScreen).not.toHaveBeenCalled();
    // Repõe a entrada que o "voltar" consumiu — o ecrã continua aberto.
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
  });

  it('só começa a empilhar depois de `ready` — não conta a mudança de separador vinda da inicialização (?tab= da URL)', () => {
    const { rerender } = setup({ activeTab: 'home', isCreatingOrEditing: false, ready: false });
    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: false }); // ?tab=coach, ainda a inicializar
    expect(window.history.pushState).not.toHaveBeenCalled();

    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true }); // inicialização terminou
    expect(window.history.pushState).not.toHaveBeenCalled(); // reancora, não empilha

    rerender({ activeTab: 'perfil', isCreatingOrEditing: false, ready: true }); // navegação real, agora sim
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
  });

  /* As boas-vindas da Carol (revisão pré-master de 2026-09-19): não são um
     ecrã, mas o "voltar" do telemóvel tem de as fechar primeiro. */
  it('com as boas-vindas abertas, o "voltar" fecha-as e deixa o ecrã onde estava', () => {
    const closeOverlay = vi.fn();
    const { setActiveTab, closeTopScreen } = setup({ activeTab: 'home', isCreatingOrEditing: false, overlayOpen: true, closeOverlay });

    act(() => { firePopState(); });

    expect(closeOverlay).toHaveBeenCalledTimes(1);
    expect(setActiveTab).not.toHaveBeenCalled();
    expect(closeTopScreen).not.toHaveBeenCalled();
    // Repõe a entrada consumida: o ecrã por baixo não se mexe.
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
  });

  /* Revisão do 16.º lote: numa sessão nova, as boas-vindas abrem no primeiro ecrã, sem entrada nossa no
     histórico, e o «voltar» saía da app. Ao abrirem aí, empilha-se uma entrada só para elas. */
  it('no primeiro ecrã, as boas-vindas empilham uma entrada; o «voltar» gasta-a a fechá-las', () => {
    const closeOverlay = vi.fn();
    const { rerender } = setup({ activeTab: 'home', isCreatingOrEditing: false, overlayOpen: false, closeOverlay });
    expect(window.history.pushState).not.toHaveBeenCalled();
    rerender({ activeTab: 'home', isCreatingOrEditing: false, ready: true, overlayOpen: true, closeOverlay });
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    window.history.pushState.mockClear();
    act(() => { firePopState(); });
    expect(closeOverlay).toHaveBeenCalledTimes(1);
    // A entrada era só delas: não se repõe, e o próximo «voltar» sai.
    expect(window.history.pushState).not.toHaveBeenCalled();
  });

  it('fechadas pelo botão, a entrada delas fica de sobra: a navegação seguinte usa-a', () => {
    const closeOverlay = vi.fn();
    const { rerender } = setup({ activeTab: 'home', isCreatingOrEditing: false, overlayOpen: true, closeOverlay });
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
    rerender({ activeTab: 'home', isCreatingOrEditing: false, ready: true, overlayOpen: false, closeOverlay });
    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true, overlayOpen: false, closeOverlay });
    expect(window.history.pushState).toHaveBeenCalledTimes(1);
  });

  it('sem elas abertas, o "voltar" é o de sempre', () => {
    const closeOverlay = vi.fn();
    const { rerender, setActiveTab } = setup({ activeTab: 'home', isCreatingOrEditing: false, overlayOpen: false, closeOverlay });
    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true, overlayOpen: false, closeOverlay });

    act(() => { firePopState(); });

    expect(closeOverlay).not.toHaveBeenCalled();
    expect(setActiveTab).toHaveBeenCalledWith('home');
  });

  /* Bug #43 (2026-09-22): em "Entrar nas tabelas" (ecrã inteiro por cima do
     Perfil), o "voltar" mudava de separador — o Perfil desmontava-se com o
     ecrã e o atleta aterrava no Início. Agora fecha o que está por cima e
     fica onde estava. */
  it('com um ecrã/persiana aberto por cima, o "voltar" fecha-o e não muda de separador', () => {
    const { rerender, setActiveTab } = setup();
    rerender({ activeTab: 'perfil', isCreatingOrEditing: false, ready: true });
    const onClose = vi.fn();
    const overlay = renderHook(() => useEscapeClose(onClose));
    window.history.pushState.mockClear();

    act(() => { firePopState(); });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(setActiveTab).not.toHaveBeenCalled();
    // Repõe a entrada que o "voltar" consumiu: o próximo volta ao separador.
    expect(window.history.pushState).toHaveBeenCalledTimes(1);

    overlay.unmount();
    act(() => { firePopState(); });
    expect(setActiveTab).toHaveBeenCalledWith('home');
  });
});

/* Revisão da 4.ª crítica: num registo aberto a partir do hub (v2), o voltar do telemóvel volta ao hub,
   como o X. O App devolve 'stay' (o ecrã de topo continua, agora o hub) e a entrada fica: o voltar
   seguinte fecha o hub. */
describe('useAppNavigationHistory · o voltar a partir de um registo aberto no hub', () => {
  beforeEach(() => {
    useAppStore.setState({ navGuard: null });
    vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('«stay»: o ecrã volta ao hub, a entrada repõe-se, e o voltar seguinte fecha-o', () => {
    const setActiveTab = vi.fn();
    const closeTopScreen = vi.fn().mockReturnValueOnce('stay').mockReturnValueOnce(undefined);
    renderHook((props) => useAppNavigationHistory({ setActiveTab, closeTopScreen, ...props }), {
      initialProps: { activeTab: 'provas', isCreatingOrEditing: true, ready: true },
    });
    const antes = window.history.pushState.mock.calls.length;
    act(() => { firePopState(); });
    expect(closeTopScreen).toHaveBeenCalledTimes(1);
    // A entrada do ecrã de topo repõe-se (o hub continua aberto).
    expect(window.history.pushState.mock.calls.length).toBe(antes + 1);
    act(() => { firePopState(); });
    expect(closeTopScreen).toHaveBeenCalledTimes(2);
    expect(setActiveTab).not.toHaveBeenCalled();
  });
});

