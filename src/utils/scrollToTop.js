/* Apresenta o ecrã seguinte com scroll up. O scroll pode viver na janela
   (documentElement/body, conforme o browser) ou no <main> do Layout — repõe
   os três, sem animação, para o ecrã novo não aparecer a meio. */
export function scrollToTop(main = typeof document !== 'undefined' ? document.querySelector('main') : null) {
  if (typeof window === 'undefined') return;
  if (typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }
  if (document.documentElement) document.documentElement.scrollTop = 0;
  if (document.body) document.body.scrollTop = 0;
  if (main) {
    if (typeof main.scrollTo === 'function') {
      main.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    main.scrollTop = 0;
  }
}

/* Subir ao topo depois de repor o foco deixava-o fora do ecrã (18.ª crítica, P2: voltar ao
   Início com o foco no gatilho a 1021 px num ecrã de 844). Com o foco num elemento do ecrã
   fora da vista, é ele que se mostra. */
export function keepFocusInView(main = typeof document !== 'undefined' ? document.querySelector('main') : null) {
  if (typeof document === 'undefined' || !main) return false;
  const el = document.activeElement;
  if (!el || el === document.body || !main.contains(el)) return false;
  const r = el.getBoundingClientRect();
  const alto = window.innerHeight || document.documentElement.clientHeight;
  /* A barra de baixo tapa o fundo do ecrã (revisão da navegação, 3): a 320x844, o «Registar» focado ao voltar
     de O plano ficava por baixo dela. Conta como fora de vista o que fica atrás da barra. */
  const barra = document.querySelector('[data-testid="bottom-nav"]')?.getBoundingClientRect?.();
  const fundo = barra && barra.height > 0 && barra.top > 0 && barra.top < alto ? barra.top : alto;
  if (r.top >= 0 && r.bottom <= fundo) return false;
  el.scrollIntoView?.({ block: 'center', behavior: 'instant' });
  return true;
}

// Os separadores do carrossel da Evolução (Dashboard.jsx). Passar de um para
// outro é um deslize horizontal — levar a página ao topo a meio do gesto
// dava um salto vertical.
export const DASHBOARD_TABS = ['hub', 'corrida', 'ginasio', 'nutricao', 'corpo', 'holistica'];

export function isDashboardSwipe(prevTab, nextTab) {
  return DASHBOARD_TABS.includes(prevTab) && DASHBOARD_TABS.includes(nextTab);
}
