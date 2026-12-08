/* O modo demo (?demo=true, App.jsx): a app com dados fictícios, sem credenciais. Daqui saem os
   endereços para entrar nele a partir do ecrã de entrada (só em dev, Auth.jsx) e para sair dele
   (o Perfil). Entrar: o caminho e os parâmetros da demo, nada do que lá estava. Sair: só o
   caminho, sem query nenhuma. */

export const DEMO_USER_ID = 'demo-user';

/* As três variantes que o arranque da demo conhece (App.jsx), além da demo de sempre (demoHref()). */
export const DEMO_VARIANTS = [
  { key: 'provas', label: 'Com provas corridas' },
  { key: 'carga', label: 'Carga a pedir cautela' },
  { key: 'onboarding', label: 'Primeiro acesso' },
];

const pathOf = (loc) => (loc && loc.pathname) || '/';

/** O endereço da demo: `?demo=true`, e `&<variante>=1` quando há variante. */
export function demoHref(variant = null, loc = typeof window !== 'undefined' ? window.location : null) {
  const known = DEMO_VARIANTS.some((v) => v.key === variant);
  return `${pathOf(loc)}?demo=true${known ? `&${variant}=1` : ''}`;
}

/** O endereço para sair da demo: só o caminho. Nada da query passa para a sessão real (nem o
    ?demo e as variantes, nem o ?tutorial=1, o ?tab= ou outro qualquer): o arranque volta ao login. */
export function exitDemoHref(loc = typeof window !== 'undefined' ? window.location : null) {
  return pathOf(loc);
}

export const isDemoSession = (session) => session?.user?.id === DEMO_USER_ID;
