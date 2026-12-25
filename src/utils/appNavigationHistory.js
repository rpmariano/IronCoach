import { useEffect, useRef } from 'react';
import { useAppStore } from '../store';
import { closeTopOverlay, onCloseStackChange, topOverlayKeepsScroll } from '../components/shared/Sheet';
import { snapshotForLeave, applyReturn, markReturning, cancelReturn } from './navReturn';

/* As entradas nossas no histórico levam a marca desta carga da página (19.ª crítica: histórico a mais).
   Depois de recarregar com um registo aberto, as entradas da carga anterior ficavam por baixo e cada
   «voltar» nelas não fazia nada; e as do arranque, se se saía da reentrada a meio (pela barra), também.
   Uma entrada morta salta-se: o «voltar» segue até uma viva. */
const CARGA = Math.random().toString(36).slice(2);
const sessoesMortas = new Set();
/** Repõe o scroll `y` durante uns frames (o browser repõe o da entrada depois do popstate); para se ele tocar,
 *  rolar ou carregar numa tecla. */
export function reporScroll(y) {
  if (!(y > 0) || typeof window === 'undefined') return () => {};
  let parado = false;
  const parar = () => { parado = true; };
  const eventos = ['touchstart', 'wheel', 'keydown', 'pointerdown'];
  eventos.forEach((e) => window.addEventListener(e, parar, { passive: true, capture: true }));
  const fim = Date.now() + 400;
  const passo = () => {
    if (parado || Date.now() > fim) { eventos.forEach((e) => window.removeEventListener(e, parar, { capture: true })); return; }
    if (Math.abs((window.scrollY || 0) - y) > 1) window.scrollTo(0, y);
    window.requestAnimationFrame(passo);
  };
  passo();
  return parar; // quem chama para-o (o separador ou o ecrã mudou)
}

export const navState = (extra = {}) => ({ ironcoachNav: true, carga: CARGA, ...extra });
/** As entradas do arranque desta sessão ficaram órfãs (saiu-se sem as desfazer): saltam-se. */
export const markEntriesDead = (sessao) => { if (sessao) sessoesMortas.add(sessao); };
export function isDeadEntry(state) {
  if (!state || typeof state !== 'object') return false;
  if (!state.ironcoachNav && !state.ironcoachArranque) return false;
  return state.carga !== CARGA || (!!state.sessao && sessoesMortas.has(state.sessao));
}

/* Quem trata o «voltar» antes da pilha da app (4.ª revisão, grave): o arranque, com as entradas dos seus
   passos. Era um segundo ouvinte de popstate com stopImmediatePropagation, mas no Chromium o da App, registado
   primeiro, corria antes dele: ao recarregar a meio do arranque, o recuo do fecho caía numa entrada da carga
   anterior e a app desfazia o destino. Um só ouvinte, que pergunta primeiro: devolve true se o «voltar» era
   dele. Só um de cada vez; `clearPopInterceptor(fn)` só limpa se ainda for esse. */
let interceptor = null;
export const setPopInterceptor = (fn) => { interceptor = fn; };
export const clearPopInterceptor = (fn) => { if (interceptor === fn) interceptor = null; };
// Há uma pilha da app a ouvir (e a perguntar ao intercetor)? Sem ela, quem regista o intercetor ouve sozinho.
let ouvintesDaApp = 0;
export const appListensToPop = () => ouvintesDaApp > 0;

function sameScreen(a, b) {
  return a.tab === b.tab && a.editing === b.editing;
}

// Botão/gesto de "voltar" do telemóvel (Android, sobretudo) — sem isto
// fecha a app inteira em vez de voltar ao ecrã/separador anterior, porque
// nunca empilhávamos entrada nenhuma no histórico do browser: o gesto não
// tinha nada nosso para desfazer primeiro (bug relatado 2026-08-30 —
// primeira correção só cobria os ecrãs de registo/edição de topo,
// insuficiente: o mesmo acontecia a navegar entre separadores).
//
// Mantém uma pilha própria dos ecrãs visitados nesta sessão — cada um é
// `{ tab, editing }` (separador ativo + se há um ecrã de registo/edição
// por cima dele). Mudar de separador OU abrir um ecrã de registo/edição
// empilha uma entrada no histórico do browser; "voltar" desempilha a
// última e restaura o ecrã que ficou a seguir. Reutiliza o mesmo
// `navGuard` que o próprio X/Cancelar do formulário já usa (RunAgenda,
// Perfil) — alterações por gravar mostram o mesmo aviso de confirmação em
// vez de se perderem por trás de um "voltar" sem aviso.
//
// `activeTab`/`setActiveTab`: separador ativo — `setActiveTab` já trava
// sozinho por navGuard ao mudar de separador (ver store/index.js), por
// isso só o gesto de voltar SOBRE UM ECRÃ DE REGISTO precisa da
// verificação explícita aqui em baixo.
// `isCreatingOrEditing`/`closeTopScreen`: idem para o ecrã de topo
// (registo/edição de Prova, refeição, avaliação, corrida, treino).
// `ready`: só começa a empilhar depois da app terminar a inicialização
// (sessão, `?tab=` da URL) — sem isto, o separador inicial vindo da URL
// contava como uma "navegação" e empilhava uma entrada logo ao arrancar.
/* O regresso (19.ª crítica, A1-2, A1-3, A1-4, A2-12): cada entrada guarda também
   - `screen`: o ecrã de topo que estava aberto (O plano, o hub de uma prova), para o «voltar» o reabrir.
     Saía-se d'O plano ou do hub para o chat, e o «voltar» caía no Início ou na lista. `screen` é o que
     App dá (`screen`, com `restoreScreen` para o reabrir); um registo não se reabre (perdia o que tinha);
   - `ret`: onde se estava ao sair (o scroll e o botão tocado, utils/navReturn.js). Voltar a uma
     entrada, pelo «voltar» ou pelo ✕ do ecrã de cima, repõe o scroll e põe o foco nesse botão. */
export function useAppNavigationHistory({ activeTab, setActiveTab, isCreatingOrEditing, closeTopScreen, ready = true, overlayOpen = false, closeOverlay = null, screen = null, restoreScreen = null }) {
  const stackRef = useRef([{ tab: activeTab, editing: isCreatingOrEditing, screen }]);
  const restoreRef = useRef(restoreScreen);
  restoreRef.current = restoreScreen;
  // O regresso a aplicar quando o ecrã de destino estiver montado (no efeito, depois do Layout).
  const pendingRef = useRef(null);
  /* A entrada de um «voltar» que o separador recusou (alterações por guardar; 5.ª revisão): confirmado
     depois («Sair sem guardar»), é um recuo, e não uma entrada nova por cima (ficava uma a mais). */
  const recusadoRef = useRef(null);
  const screenKey = screen ? `${screen.mode || ''}|${screen.raceId || ''}` : '';
  const wasReadyRef = useRef(false);
  /* A camada que vive por cima de tudo sem ser um ecrã (as boas-vindas da
     Carol): o "voltar" fecha-a primeiro, e repõe a entrada que consumiu para
     o ecrã por baixo ficar onde estava. */
  /* No primeiro ecrã não há entrada nossa no histórico: com o menu + (ou outra folha) aberto, o
     «voltar» saía da app em vez de o fechar (14.ª crítica, P3). Ao abrir-se a primeira folha aí,
     empilha-se uma entrada só para ela (guardRef).
     Se a folha fechar por outro caminho, essa entrada NÃO se desfaz com history.back() (15.ª crítica,
     P1: o «+» que abre um registo fechava a folha e recuava o histórico, que cruzava com o pushState
     do registo e saía da app). Fica de sobra (spareRef), no topo do histórico: a próxima navegação
     usa-a em vez de empilhar outra, e um «voltar» no primeiro ecrã só a gasta. Custa, no máximo, um
     «voltar» a mais para sair.
     O mesmo ao fechar um ecrã de registo pelo ✕ ou pelo «descartar» (revisão da 15.ª crítica): voltava-se
     ao ecrã de baixo empilhando outra entrada; agora desempilha-se, e a entrada dele fica de sobra.
     `spareRef` conta as entradas de sobra no topo do histórico. */
  const guardRef = useRef(false);
  const spareRef = useRef(0);
  // O recuo silencioso depois de recarregar no primeiro ecrã: salta as entradas mortas e para na primeira viva.
  const aRecuarSemVerRef = useRef(false);
  const pushEntry = () => {
    if (spareRef.current > 0) { spareRef.current -= 1; return; }
    window.history.pushState(navState(), '');
  };
  /* O scroll de quando a primeira camada abriu (revisão da navegação, F): o «voltar» que a fecha levava o
     ecrã ao topo (o browser repõe o scroll da entrada), e o ✕ não. `abertasRef`: quantas estão abertas. */
  const abertasRef = useRef(0);
  const scrollAntesRef = useRef(0);
  const pararReporRef = useRef(null);
  useEffect(() => onCloseStackChange((abertas) => {
    if (abertas > 0 && abertasRef.current === 0) scrollAntesRef.current = window.scrollY || 0;
    abertasRef.current = abertas;
    if (abertas > 0 && !guardRef.current && wasReadyRef.current && stackRef.current.length <= 1) {
      guardRef.current = true;
      pushEntry();
    } else if (abertas === 0 && guardRef.current) {
      guardRef.current = false;
      if (stackRef.current.length <= 1) spareRef.current += 1;
    }
  }), []);
  const overlayRef = useRef({ open: false, close: null });
  overlayRef.current = { open: overlayOpen, close: closeOverlay };
  /* As boas-vindas da Carol numa sessão nova abrem no primeiro ecrã, sem entrada nossa no histórico: o
     «voltar» saía da app (revisão do 16.º lote). Como as folhas (guardRef): ao abrirem aí, empilha-se uma
     entrada só para elas; fechadas por outro caminho, fica de sobra. */
  const overlayGuardRef = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (overlayOpen && !overlayGuardRef.current && stackRef.current.length <= 1) {
      overlayGuardRef.current = true;
      pushEntry();
    } else if (!overlayOpen && overlayGuardRef.current) {
      overlayGuardRef.current = false;
      if (stackRef.current.length <= 1) spareRef.current += 1;
    }
  }, [overlayOpen, ready]);

  useEffect(() => {
    if (!ready) return;
    const current = { tab: activeTab, editing: isCreatingOrEditing, screen };
    // Só o do «voltar» que acabou de acontecer: um que não mudou de ecrã não fica para o seguinte.
    const pendente = pendingRef.current && Date.now() - pendingRef.current.at < 1500 ? pendingRef.current.ret : null;
    pendingRef.current = null;

    if (!wasReadyRef.current) {
      // Primeira vez "pronta" — reancora a pilha no ecrã atual em vez de
      // arrastar mudanças de estado que aconteceram antes disto ser
      // relevante (ex.: ?tab= da URL a mudar o separador por omissão).
      wasReadyRef.current = true;
      stackRef.current = [current];
      if (pendente) applyReturn(pendente);
      /* Recarregou-se no primeiro ecrã numa entrada da carga anterior (4.ª revisão, menor): o primeiro
         «voltar» só saltava as entradas mortas e não fazia nada à vista. Recua-se já, em silêncio, até à
         primeira entrada viva: o «voltar» seguinte sai, como numa carga nova. Não com o arranque aberto
         (tem as suas entradas) nem com um ecrã de topo. */
      const st = window.history.state;
      if (!current.editing && !interceptor && st?.ironcoachNav && !st.ironcoachArranque && st.carga !== CARGA) {
        aRecuarSemVerRef.current = true;
        window.history.back();
      }
      // A app arrancou já dentro de um ecrã de topo (reposto depois de o
      // Android a matar, utils/navigationRestore.js): o "voltar" fecha-o, em
      // vez de sair da app — por baixo fica o separador.
      if (current.editing) {
        stackRef.current = [{ tab: activeTab, editing: false }, current];
        window.history.pushState(navState(), '');
      }
      return;
    }

    const stack = stackRef.current;
    const top = stack[stack.length - 1];
    // Já bate certo com o topo da pilha — ou é navegação normal já
    // sincronizada, ou é o resultado de um "voltar" que a própria pilha
    // já refletia (ver handlePopState, que desempilha de imediato,
    // síncrono, antes de o estado do React sequer se propagar).
    if (sameScreen(top, current)) {
      // O mesmo ecrã, com outro ecrã de topo (o hub → o registo dele → o hub): fica o de agora.
      if (top.editing) top.screen = screen;
      if (pendente) applyReturn(pendente);
      return;
    }
    // O ecrã de registo fechou-se por dentro (✕, descartar, guardar) e ficou o de baixo: desempilha.
    const below = stack[stack.length - 2];
    // O «voltar» recusado que depois se confirmou («Sair sem guardar»): é um recuo, não uma entrada nova.
    const recusado = recusadoRef.current;
    recusadoRef.current = null;
    if (recusado && recusado === top && below && sameScreen(below, current)) {
      stack.pop();
      spareRef.current += 1;
      applyReturn(below.ret);
      return;
    }
    if (top.editing && !current.editing && below && sameScreen(below, current)) {
      stack.pop();
      spareRef.current += 1;
      // De volta ao ecrã de baixo: o scroll e o botão que abriu o de cima (A1-2).
      applyReturn(pendente || below.ret);
      return;
    }

    // Sai-se deste ecrã para outro: guarda-se onde se estava, e um regresso ainda à procura do botão para.
    cancelReturn();
    top.ret = snapshotForLeave();
    stack.push(current);
    pushEntry();
  }, [activeTab, isCreatingOrEditing, ready, screenKey]);
  // O separador ou o ecrã mudou, ou abriu-se um registo: o scroll de antes já não é deste ecrã (revisão de af2294dc).
  useEffect(() => { pararReporRef.current?.(); pararReporRef.current = null; }, [activeTab, screenKey, isCreatingOrEditing]);

  useEffect(() => {
    const handlePopState = () => {
      if (interceptor?.()) return; // o arranque tratou-o (um passo atrás, ou o recuo do fecho)
      if (aRecuarSemVerRef.current) {
        if (isDeadEntry(window.history.state)) { window.history.back(); return; }
        aRecuarSemVerRef.current = false;
        return;
      }
      // Uma entrada morta (de outra carga, ou do arranque abandonado): salta-se, sem mexer em nada.
      if (isDeadEntry(window.history.state)) { window.history.back(); return; }
      // Uma persiana, diálogo ou ecrã inteiro aberto (a pilha do Escape,
      // shared/Sheet.jsx) fecha-se primeiro, e o ecrã por baixo fica onde
      // estava — o mesmo que as boas-vindas logo abaixo.
      // O «voltar» gastou a entrada de sobra: era a do topo.
      const eraSobra = spareRef.current > 0;
      if (eraSobra) spareRef.current -= 1;
      // Era a única camada aberta (sai da pilha só depois da animação): o ecrã fica onde estava (um frame no topo aceita-se).
      /* Só o menu do «+» e a folha da água, pela marca delas (revisão de af2294dc): com a confirmação de guardado
         o Calendário centrava o cartão e saltava, e o hub da prova abria a meio. */
      const repoe = abertasRef.current === 1 && topOverlayKeepsScroll();
      if (closeTopOverlay()) {
        if (repoe) pararReporRef.current = reporScroll(scrollAntesRef.current);
        // A entrada era só da folha (guardRef): consumida, fica como estava antes de ela abrir.
        if (guardRef.current) { guardRef.current = false; return; }
        window.history.pushState(navState(), '');
        if (eraSobra) spareRef.current += 1;
        return;
      }
      const overlay = overlayRef.current;
      if (overlay.open && overlay.close) {
        // A entrada era só das boas-vindas: consumida, fica como estava antes de abrirem.
        if (overlayGuardRef.current) { overlayGuardRef.current = false; overlay.close(); return; }
        overlay.close();
        window.history.pushState(navState(), '');
        if (eraSobra) spareRef.current += 1;
        return;
      }
      const stack = stackRef.current;
      /* No primeiro ecrã, a entrada de sobra era morta: o «voltar» não fazia nada (18.ª crítica, P2, depois
         de fechar uma folha pelo ✕ ou a arrastar). Gasta-se e o «voltar» segue: um back a seguir, aqui
         dentro do popstate, sem pushState nenhum à espera com que cruzar. */
      if (eraSobra && (!wasReadyRef.current || stack.length <= 1)) { window.history.back(); return; }
      if (!wasReadyRef.current || stack.length <= 1) return; // nada nosso para desfazer — deixa sair
      /* Depois do ✕ de um registo (16.ª crítica, P3), o «voltar» gastava a entrada de sobra e não fazia
         nada. Agora faz o recuo normal, e a entrada do ecrã que sai fica de sobra no lugar daquela: o
         histórico não recua (o history.back que cruzava com o «+»), e o custo passa a ser só no primeiro
         ecrã, onde já estava. */
      const sobra = () => { if (eraSobra) spareRef.current += 1; };
      // O «voltar» que não sai do ecrã repõe a entrada que gastou; se a gasta era de sobra, a do ecrã está lá.
      const repor = () => { if (!eraSobra) window.history.pushState(navState(), ''); };

      const leaving = stack[stack.length - 1];
      if (leaving.editing) {
        const guard = useAppStore.getState().navGuard;
        if (guard && !guard(null)) {
          // O guard já mostrou o aviso de alterações por gravar (mesmo
          // comportamento do X/Cancelar quando o formulário está sujo) —
          // repõe a entrada que o "voltar" acabou de consumir, para o
          // ecrã continuar aberto até o atleta decidir no próprio aviso.
          repor();
          return;
        }
        stack.pop();
        // 'stay': o ecrã de topo voltou ao anterior (o hub, no v2) e continua aberto: a entrada fica.
        if (closeTopScreen() === 'stay') {
          stack.push(leaving);
          repor();
        } else {
          sobra();
          /* O lugar de baixo, como pelo ✕ (20.ª crítica, P2): o «voltar» que fechava um registo aberto pelo «+»
             deixava o Início no topo; o ✕ repunha o scroll e o foco. */
          const baixo = stack[stack.length - 1];
          pendingRef.current = baixo?.ret ? { ret: baixo.ret, at: Date.now() } : null;
        }
        return;
      }

      stack.pop();
      const target = stack[stack.length - 1];
      /* O separador recusou (3.ª revisão, grave): há alterações por guardar e o aviso já está à vista. O
         ecrã fica onde está, sem reabrir nada por cima: a pilha e a entrada voltam ao que eram. */
      if (setActiveTab(target.tab) === false) { stack.push(leaving); recusadoRef.current = leaving; repor(); return; }
      // O ecrã de topo de onde se saiu (O plano, o hub da prova) abre-se outra vez, e o foco volta ao
      // botão que se tocou nele. Um registo não se reabre: o efeito desempilha-o, e o foco vai ao botão
      // que o abriu (o `ret` da entrada de baixo).
      const reaberto = target.editing && !!target.screen && !!restoreRef.current?.(target.screen);
      pendingRef.current = (!target.editing || reaberto) && target.ret ? { ret: target.ret, at: Date.now() } : null;
      if (pendingRef.current) markReturning();
      sobra();
    };
    window.addEventListener('popstate', handlePopState);
    ouvintesDaApp += 1;
    return () => { window.removeEventListener('popstate', handlePopState); ouvintesDaApp -= 1; };
  }, [setActiveTab, closeTopScreen]);
}
