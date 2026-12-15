import { create } from 'zustand';

/* O dia e a semana escolhidos na faixa do Início (18.ª crítica, P2): viviam num useState e perdiam-se
   ao sair («Abrir este dia no calendário» + voltar, Registar de um dia passado + ✕). Store pequeno e
   à parte, como o periodStore: cada toque na faixa não redesenha a App. Vale só no dia em que se
   escolheu; noutro dia volta a hoje. */
export const useHomeDayStore = create((set) => ({
  pick: null, // { today, offset, day }
  setPick: (today, change) => set((s) => {
    const atual = s.pick?.today === today ? s.pick : { today, offset: 0, day: today };
    return { pick: { ...atual, ...change(atual) } };
  }),
  reset: () => set({ pick: null }),
}));
