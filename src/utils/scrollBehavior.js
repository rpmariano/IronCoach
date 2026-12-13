import { prefersReducedMotion } from './coachBubbles';

/** O `behavior` de um scrollIntoView: suave, ou direto com movimento reduzido (8.ª crítica; o
 *  `scroll-behavior` do CSS não manda num scroll pedido em JS com `smooth`). */
export const scrollBehavior = () => (prefersReducedMotion() ? 'auto' : 'smooth');
