/* O regresso a um ecrã (19.ª crítica, A1-2, A1-3, A1-4, A2-12): ao sair de um ecrã guarda-se onde se
   estava (o scroll da janela e do <main>) e o botão que se tocou; ao voltar a ele, pelo «voltar» do
   telemóvel ou do browser, ou ao fechar o ecrã de cima pelo ✕, repõe-se o scroll e o foco vai a esse
   botão, à vista. É a pilha de appNavigationHistory que diz para onde se volta; aqui fica só o «como».
   O botão tocado é o mesmo que o useReturnFocusToOpener usa (usefulFocus.js: describeControl/findControl).

   Antes, cada ecrã tratava do seu: o Início subia ao topo com o foco no gatilho a 1037 px (A1-2), o
   foco caía no body depois de «Abrir este dia no calendário» (A1-3), e o «voltar» do chat não sabia
   que se tinha saído de O plano (A1-4) ou do hub da prova (A2-12). */
import { keepFocusInView } from './scrollToTop';
import { lastActivatedControl, describeControl, findControl, readScrollNow } from './usefulFocus';

/** O que se guarda do ecrã de onde se sai: o scroll e o botão que levou ao seguinte. */
export function snapshotForLeave() {
  if (typeof document === 'undefined') return null;
  const recente = lastActivatedControl();
  return {
    scroll: recente?.scroll || readScrollNow(),
    origin: recente?.control || describeControl(document.activeElement),
  };
}

let pedidos = 0;
let aRegressar = 0;
/** Há um regresso em curso: o Layout não leva o ecrã ao topo por cima dele. */
export const isReturning = () => aRegressar > Date.now();
/** O «voltar» já decidiu regressar, antes de o ecrã mudar. */
export const markReturning = () => { aRegressar = Date.now() + 1500; };
/** Cancela o regresso que está à procura do botão (3.ª revisão): mudar de ecrã nesse segundo deixava o
 *  ecrã novo com o scroll do antigo. */
export function cancelReturn() { pedidos += 1; aRegressar = 0; }
/* O fim de um regresso só depois dos dois frames com que o Layout leva o ecrã novo ao topo (4.ª revisão):
   com frames lentos, «já acabou» chegava antes e o ecrã subia. Sem frames (página escondida), o prazo de
   markReturning acaba por si. */
const soltarDepoisDosFrames = (pedido) => {
  const soltar = () => { if (pedido === pedidos) aRegressar = 0; };
  if (typeof requestAnimationFrame !== 'function') { soltar(); return; }
  requestAnimationFrame(() => requestAnimationFrame(soltar));
};
/* Repõe o scroll e põe o foco no botão de origem. O ecrã pode vir de um chunk que ainda carrega, e o
   Layout leva o ecrã novo ao topo durante dois frames: espera-se por isso, e tenta-se até o botão
   aparecer (no máximo ~1 s). Por temporizador, não por frames: numa página em segundo plano os frames
   param, e o regresso ficava por fazer.
   O scroll repõe-se logo depois desses dois frames, sem esperar pelo botão (revisão do bloco B, C): um
   registo aberto pelo «+» tem como origem uma linha do menu que já não existe, e o scroll só chegava ao
   fim da procura, ~1 s depois, a saltar se ele já tinha rolado. E rolar ou tocar a meio cancela o resto. */
const INTERACAO = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
export function applyReturn(ret) {
  if (!ret || typeof window === 'undefined') return;
  const pedido = ++pedidos;
  aRegressar = Date.now() + 1500;
  let vezes = 0;
  const largar = () => INTERACAO.forEach((t) => window.removeEventListener(t, ele, true));
  function ele() {
    largar();
    if (pedido === pedidos) { pedidos += 1; aRegressar = 0; }
  }
  INTERACAO.forEach((t) => window.addEventListener(t, ele, { capture: true, passive: true }));
  const porScroll = () => {
    if (!ret.scroll) return;
    try { window.scrollTo({ top: ret.scroll.win, left: 0, behavior: 'instant' }); } catch { /* jsdom */ }
    const main = document.querySelector('main');
    if (main) main.scrollTop = ret.scroll.main || 0;
  };
  const passo = () => {
    // Sem janela (um teste que acabou com o temporizador a correr), nada a fazer: parava a publicação.
    if (typeof window === 'undefined') return;
    if (pedido !== pedidos) { largar(); return; }
    vezes += 1;
    if (vezes < 3) { setTimeout(passo, 40); return; }
    const el = findControl(ret.origin);
    if (vezes === 3) porScroll();
    if (!el && vezes < 25) { setTimeout(passo, 40); return; }
    largar();
    const main = document.querySelector('main');
    // Outra vez no fim: o ecrã pode ter crescido entretanto (um chunk, os dados). Sem interação pelo meio.
    if (vezes > 3) porScroll();
    if (el && typeof el.focus === 'function') {
      el.focus({ preventScroll: true });
      keepFocusInView(main);
    }
    soltarDepoisDosFrames(pedido);
  };
  setTimeout(passo, 40);
}

/* Trocar de separador pela barra (19.ª crítica): volta-se ao sítio onde se estava nele, se for o mesmo
   dia; noutro dia, o topo (o ecrã mudou). Só o scroll: o foco fica no separador tocado. */
const lugaresPorSeparador = new Map();
const diaDeHoje = () => new Date().toDateString();
export function rememberTabPlace(tab) {
  if (!tab || typeof document === 'undefined') return;
  lugaresPorSeparador.set(tab, { scroll: readScrollNow(), dia: diaDeHoje() });
}
export function restoreTabPlace(tab) {
  // Um pedido por vez (4.ª revisão): tocar noutro separador a meio deixava-o com o scroll do anterior.
  const pedido = ++pedidos;
  aRegressar = 0;
  const lugar = lugaresPorSeparador.get(tab);
  if (!lugar || lugar.dia !== diaDeHoje() || !(lugar.scroll?.win || lugar.scroll?.main)) return false;
  markReturning();
  let vezes = 0;
  const passo = () => {
    // Sem janela (um teste que acabou com o temporizador a correr), nada a fazer: parava a publicação.
    if (typeof window === 'undefined') return;
    if (pedido !== pedidos) return;
    vezes += 1;
    try { window.scrollTo({ top: lugar.scroll.win, left: 0, behavior: 'instant' }); } catch { /* jsdom */ }
    const main = document.querySelector('main');
    if (main) main.scrollTop = lugar.scroll.main || 0;
    // O ecrã pode ainda estar a crescer (um chunk, os dados): tenta-se umas vezes.
    if (vezes < 4) setTimeout(passo, 60); else soltarDepoisDosFrames(pedido);
  };
  setTimeout(passo, 40);
  return true;
}
