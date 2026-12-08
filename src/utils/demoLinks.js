/* O modo demo (?demo=true, App.jsx): a app com dados fictícios, sem credenciais. Daqui saem os
   endereços para entrar nele a partir do ecrã de entrada (só em dev, Auth.jsx) e para sair dele
   (o Perfil). O endereço fica limpo: só o caminho e os parâmetros da demo, nada do que lá estava. */

export const DEMO_USER_ID = 'demo-user';

/* As variantes que o arranque da demo conhece (App.jsx): a de sempre e três outras. */
export const DEMO_VARIANTS = [
  { key: 'provas', label: 'Com provas corridas' },
  { key: 'carga', label: 'Carga a pedir cautela' },
  { key: 'onboarding', label: 'Primeiro acesso' },
];

const DEMO_PARAMS = ['demo', 'provas', 'carga', 'onboarding'];

const pathOf = (loc) => (loc && loc.pathname) || '/';

/** O endereço da demo: `?demo=true`, e `&<variante>=1` quando há variante. */
export function demoHref(variant = null, loc = typeof window !== 'undefined' ? window.location : null) {
  const known = DEMO_VARIANTS.some((v) => v.key === variant);
  return `${pathOf(loc)}?demo=true${known ? `&${variant}=1` : ''}`;
}

/** O endereço para sair da demo: sem os parâmetros dela (o resto fica), e o arranque volta ao login. */
export function exitDemoHref(loc = typeof window !== 'undefined' ? window.location : null) {
  const params = new URLSearchParams((loc && loc.search) || '');
  DEMO_PARAMS.forEach((k) => params.delete(k));
  const q = params.toString();
  return `${pathOf(loc)}${q ? `?${q}` : ''}`;
}

export const isDemoSession = (session) => session?.user?.id === DEMO_USER_ID;
