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

  /* Revisão da navegação, F: o «voltar» que fecha o menu «+» (ou a folha da água) com o Início a meio levava o
     ecrã ao topo; o ✕ não. O scroll de quando a camada abriu repõe-se; para se ele tocar ou rolar. */
  describe('o scroll ao fechar a camada pelo «voltar»', () => {
    let y; let raf;
    beforeEach(() => {
      y = 500; raf = [];
      vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
      vi.spyOn(window, 'scrollTo').mockImplementation((_x, ny) => { y = ny; });
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => { raf.push(fn); return raf.length; });
    });
    afterEach(() => { vi.restoreAllMocks(); });
    const frames = (n) => { for (let i = 0; i < n && raf.length; i += 1) raf.shift()(); };

    const marcada = () => useEscapeClose(() => {}, true, { keepScroll: true }); // o menu do «+» e a folha da água
    it('a última camada fechada pelo «voltar»: o ecrã volta aos 500 px', () => {
      setup();
      const folha = renderHook(marcada);
      act(() => { firePopState(); });
      y = 0; // o browser repôs o scroll da entrada
      frames(3);
      expect(y).toBe(500);
      folha.unmount();
    });

    it('o caminho contrário: se ele tocar no ecrã, o scroll fica onde ele o pôs', () => {
      setup();
      const folha = renderHook(marcada);
      act(() => { firePopState(); });
      window.dispatchEvent(new Event('touchstart'));
      y = 120;
      frames(3);
      expect(y).toBe(120);
      folha.unmount();
    });

    it('com duas camadas, fechar a de cima não mexe no scroll', () => {
      setup();
      const a = renderHook(marcada);
      const b = renderHook(marcada);
      act(() => { firePopState(); });
      y = 0;
      frames(3);
      expect(y).toBe(0);
      b.unmount(); a.unmount();
    });

    /* Revisão de af2294dc: o reporScroll corria em qualquer camada; com a confirmação de guardado, o Calendário
       centrava o cartão e saltava, e o hub da prova abria a meio. */
    it('uma camada sem a marca (a confirmação de guardado) não repõe o scroll', () => {
      setup();
      const folha = renderHook(() => useEscapeClose(() => {}));
      act(() => { firePopState(); });
      y = 0;
      frames(3);
      expect(y).toBe(0);
      folha.unmount();
    });
    it('o separador mudou entretanto: o scroll de antes já não se repõe', () => {
      const { rerender } = setup();
      const folha = renderHook(marcada);
      act(() => { firePopState(); });
      rerender({ activeTab: 'calendario', isCreatingOrEditing: false, ready: true });
      y = 0;
      frames(3);
      expect(y).toBe(0);
      folha.unmount();
    });
    /* Revisão do reporScroll: abrir um registo também para a reposição. */
    it('abriu-se um registo entretanto: o scroll de antes já não se repõe', () => {
      const { rerender } = setup();
      const folha = renderHook(marcada);
      act(() => { firePopState(); });
      rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true });
      y = 0;
      frames(3);
      expect(y).toBe(0);
      folha.unmount();
    });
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


/* 19.ª crítica (A1-2, A1-3, A1-4, A2-12): o «voltar» regressa ao ecrã de onde se saiu (O plano, o hub
   da prova), com o scroll e o foco no botão que se tocou. */
describe('useAppNavigationHistory · o regresso ao ecrã de onde se saiu', () => {
  const raf = (n = 70) => { for (let i = 0; i < n; i++) vi.advanceTimersByTime(16); };
  let botao;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 16));
    useAppStore.setState({ navGuard: null });
    vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    vi.spyOn(window.history, 'back').mockImplementation(() => {});
    botao = document.createElement('button');
    botao.textContent = 'Falar com a Carol';
    botao.setAttribute('data-testid', 'plano-falar');
    document.body.appendChild(botao);
  });
  afterEach(() => {
    botao.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const montar = (props = {}) => {
    const setActiveTab = vi.fn();
    const closeTopScreen = vi.fn();
    const restoreScreen = vi.fn(() => true);
    const utils = renderHook(
      (p) => useAppNavigationHistory({ setActiveTab, closeTopScreen, restoreScreen, ...p }),
      { initialProps: { activeTab: 'home', isCreatingOrEditing: false, ready: true, screen: null, ...props } },
    );
    return { ...utils, setActiveTab, closeTopScreen, restoreScreen };
  };

  it('A1-4: de O plano para o chat, o «voltar» reabre O plano e o foco vai ao botão tocado', () => {
    const { rerender, setActiveTab, restoreScreen } = montar();
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true, screen: { mode: 'plano' } });
    // «Falar com a Carol» dentro de O plano: fecha-o e vai ao chat no mesmo toque.
    act(() => { botao.click(); });
    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true, screen: null });
    act(() => { firePopState(); });
    expect(setActiveTab).toHaveBeenLastCalledWith('home');
    expect(restoreScreen).toHaveBeenCalledWith({ mode: 'plano' });
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true, screen: { mode: 'plano' } });
    act(() => { raf(); });
    expect(document.activeElement).toBe(botao);
  });

  it('A2-12: do hub da prova para o chat, o «voltar» reabre o hub dessa prova', () => {
    const { rerender, setActiveTab, restoreScreen } = montar({ activeTab: 'calendario' });
    rerender({ activeTab: 'calendario', isCreatingOrEditing: true, ready: true, screen: { mode: 'race', raceId: 'r1' } });
    rerender({ activeTab: 'coach', isCreatingOrEditing: false, ready: true, screen: null });
    act(() => { firePopState(); });
    expect(setActiveTab).toHaveBeenLastCalledWith('calendario');
    expect(restoreScreen).toHaveBeenCalledWith({ mode: 'race', raceId: 'r1' });
  });

  it('A1-3: entre separadores, o «voltar» põe o foco no botão que levou ao outro', () => {
    const { rerender } = montar();
    act(() => { botao.focus(); botao.click(); });
    rerender({ activeTab: 'calendario', isCreatingOrEditing: false, ready: true, screen: null });
    botao.blur();
    act(() => { firePopState(); });
    rerender({ activeTab: 'home', isCreatingOrEditing: false, ready: true, screen: null });
    act(() => { raf(); });
    expect(document.activeElement).toBe(botao);
  });

  it('A1-2: fechar pelo ✕ o ecrã de cima repõe o scroll do de baixo e o foco no botão que o abriu', () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    window.scrollY = 645;
    const { rerender } = montar();
    act(() => { botao.click(); });
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true, screen: { mode: 'plano' } });
    window.scrollY = 0;
    botao.blur();
    rerender({ activeTab: 'home', isCreatingOrEditing: false, ready: true, screen: null });
    act(() => { raf(); });
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 645 }));
    expect(document.activeElement).toBe(botao);
    window.scrollY = 0;
  });

  // 20.ª crítica, P2: pelo «voltar» do browser, o Início ficava no topo; pelo ✕ repunha o lugar.
  it('fechar pelo «voltar» um registo aberto pelo «+» repõe o scroll e o foco, como o ✕', () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    window.scrollY = 500;
    const { rerender, closeTopScreen } = montar();
    act(() => { botao.click(); });
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true, screen: { mode: 'meal' } });
    window.scrollY = 0;
    botao.blur();
    act(() => { firePopState(); });
    expect(closeTopScreen).toHaveBeenCalled();
    rerender({ activeTab: 'home', isCreatingOrEditing: false, ready: true, screen: null });
    act(() => { raf(); });
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 500 }));
    expect(document.activeElement).toBe(botao);
    window.scrollY = 0;
  });

  it('um registo não se reabre: o «voltar» desempilha-o (e com alterações por guardar, o aviso trava-o)', () => {
    const { rerender, setActiveTab, restoreScreen, closeTopScreen } = montar();
    rerender({ activeTab: 'home', isCreatingOrEditing: true, ready: true, screen: null });
    const guard = vi.fn(() => false);
    useAppStore.setState({ navGuard: guard });
    act(() => { firePopState(); });
    expect(guard).toHaveBeenCalled();
    expect(closeTopScreen).not.toHaveBeenCalled();
    expect(restoreScreen).not.toHaveBeenCalled();
    expect(setActiveTab).not.toHaveBeenCalled();
  });

  /* 3.ª revisão, grave 1: O plano → Perfil com alterações → «voltar». O separador recusa (o aviso está à
     vista) e nada se reabre por cima; o mesmo a partir do hub e do Calendário com um registo em edição. */
  for (const [nome, ecra, tab] of [['O plano', { mode: 'plano' }, 'home'], ['o hub da prova', { mode: 'race', raceId: 'r1' }, 'calendario'], ['um registo no Calendário', { mode: 'run', recordId: 'x' }, 'calendario']]) {
    it(`de ${nome} para o Perfil com alterações: o «voltar» não reabre nada e o Perfil fica`, () => {
      const { rerender, setActiveTab, restoreScreen } = montar({ activeTab: tab });
      rerender({ activeTab: tab, isCreatingOrEditing: true, ready: true, screen: ecra });
      rerender({ activeTab: 'perfil', isCreatingOrEditing: false, ready: true, screen: null });
      setActiveTab.mockReturnValue(false);
      const push = vi.spyOn(window.history, 'pushState');
      act(() => { firePopState(); });
      expect(setActiveTab).toHaveBeenLastCalledWith(tab);
      expect(restoreScreen).not.toHaveBeenCalled();
      expect(push).toHaveBeenCalled();
      // Depois de decidir no aviso e ficar, um segundo «voltar» volta a tentar o mesmo ecrã de baixo.
      act(() => { firePopState(); });
      expect(setActiveTab).toHaveBeenLastCalledWith(tab);
      push.mockRestore();
    });
  }
});

// 19.ª crítica: histórico a mais. As entradas de outra carga (recarregar com um registo aberto) e as do
// arranque abandonado saltam-se: o «voltar» segue até uma entrada viva, sem «voltar» sem efeito.
describe('entradas mortas', () => {
  let estado;
  beforeEach(() => {
    useAppStore.setState({ navGuard: null });
    vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    vi.spyOn(window.history, 'back').mockImplementation(() => {});
    estado = vi.spyOn(window.history, 'state', 'get');
  });
  afterEach(() => vi.restoreAllMocks());

  it('uma entrada de outra carga salta-se; uma desta carga não', async () => {
    const { navState, isDeadEntry, markEntriesDead } = await import('./appNavigationHistory');
    const { setActiveTab } = setup();
    act(() => {}); // pronta
    estado.mockReturnValue({ ironcoachNav: true, carga: 'outra' });
    act(() => { firePopState(); });
    expect(window.history.back).toHaveBeenCalledTimes(1);
    expect(setActiveTab).not.toHaveBeenCalled();
    expect(isDeadEntry(navState())).toBe(false);
    expect(isDeadEntry({ ironcoachNav: true })).toBe(true);
    const arranque = navState({ ironcoachNav: false, ironcoachArranque: 1, sessao: 's1' });
    expect(isDeadEntry(arranque)).toBe(false);
    markEntriesDead('s1');
    expect(isDeadEntry(arranque)).toBe(true);
    expect(isDeadEntry(null)).toBe(false);
  });

  /* Recarregada a meio do arranque: as entradas dele são de outra carga e saltam-se. Depois, Perfil →
     «voltar» dá o Início, sem sair da app (6.ª revisão: saía cedo de mais, sem o aviso das alterações). */
  it('recarregada a meio do arranque, Perfil → «voltar» → Início', () => {
    estado.mockReturnValue(null); // a página recarregada abre na primeira entrada
    const { setActiveTab, rerender } = setup();
    act(() => {}); // pronta
    rerender({ activeTab: 'perfil', isCreatingOrEditing: false, ready: true });
    // O «voltar» no Perfil cai nas entradas do arranque da carga anterior: saltam-se.
    estado.mockReturnValue({ ironcoachNav: false, ironcoachArranque: 2, carga: 'outra', sessao: 's-antiga' });
    act(() => { firePopState(); });
    estado.mockReturnValue({ ironcoachNav: false, ironcoachArranque: 1, carga: 'outra', sessao: 's-antiga' });
    act(() => { firePopState(); });
    expect(window.history.back).toHaveBeenCalledTimes(2);
    expect(setActiveTab).not.toHaveBeenCalled();
    // A primeira entrada, a do Início: para aí, sem sair da app.
    estado.mockReturnValue(null);
    act(() => { firePopState(); });
    expect(setActiveTab).toHaveBeenCalledWith('home');
    expect(window.history.back).toHaveBeenCalledTimes(2);
  });

  // 4.ª revisão (menor): recarregar no primeiro ecrã deixava um «voltar» sem efeito.
  it('recarregada no primeiro ecrã numa entrada da carga anterior, recua já até à primeira viva', () => {
    estado.mockReturnValue({ ironcoachNav: true, carga: 'outra' });
    const { setActiveTab } = setup();
    act(() => {}); // pronta
    expect(window.history.back).toHaveBeenCalledTimes(1);
    // Ainda uma morta: segue.
    act(() => { firePopState(); });
    expect(window.history.back).toHaveBeenCalledTimes(2);
    // A primeira viva (de antes da app): para, sem mexer em nada.
    estado.mockReturnValue(null);
    act(() => { firePopState(); });
    expect(window.history.back).toHaveBeenCalledTimes(2);
    expect(setActiveTab).not.toHaveBeenCalled();
  });
});
