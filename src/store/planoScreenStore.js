import { create } from 'zustand';

/* As semanas abertas n'O plano e o «Registar» de onde se saiu (20.ª crítica, P2): viviam no ecrã, e
   registar um dia e voltar fechava a semana, rolava para hoje e punha o foco no título. Store à parte,
   como o homeDayStore. Vale só no dia em que se guardou. `back`: o data-testid do botão a que o foco volta. */
export const usePlanoScreenStore = create((set) => ({
  saved: null, // { today, openWeeks: string[], back: string | null }
  save: (saved) => set({ saved }),
  reset: () => set({ saved: null }),
}));
