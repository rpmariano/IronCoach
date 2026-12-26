/* Os textos da avaliação da técnica. POR APROVAR pelo Rui (specs/avaliar-tecnica.md): nenhum vai
   para `dev` antes. Estão à letra da spec; o que ela não previa está em PROPOSED, à parte. */

export const POINT_TEXTS = {
  tempo: {
    afinar: ['Desce mais devagar', 'Desceste em {s} s. Conta até 2 na descida.'],
    bem: ['Descida controlada', 'Desceste em {s} s.'],
  },
  curl_baixo: {
    afinar: ['Estica mais o braço em baixo', 'Voltas a subir com o cotovelo ainda dobrado.'],
    bem: ['Esticas bem o braço em baixo'],
  },
  curl_cima: {
    afinar: ['Sobe mais o peso', 'Leva a mão até perto do ombro.'],
    bem: ['Sobes até ao fim'],
  },
  curl_cotovelo: {
    afinar: ['Deixa o cotovelo quieto', 'Ele avança quando sobes o peso.'],
    bem: ['Cotovelo junto ao corpo'],
  },
  curl_tronco: {
    afinar: ['Não balances o tronco', 'Se precisas de balanço, baixa o peso.'],
    bem: ['Tronco quieto'],
  },
  agachamento_fundo: {
    afinar: ['Desce um pouco mais', 'A anca ainda fica acima do joelho.'],
    bem: ['Boa profundidade'],
  },
  agachamento_calcanhar: {
    afinar: ['Mantém os calcanhares no chão', 'Eles levantam quando desces.'],
    bem: ['Calcanhares no chão'],
  },
  morto_cima: {
    afinar: ['Acaba com a anca toda aberta', 'Em cima, ainda ficas dobrado.'],
    bem: ['Acabas direito em cima'],
  },
  morto_joelho: {
    afinar: ['Dobra menos os joelhos', 'Leva antes a anca para trás.'],
    bem: ['Dobras pela anca'],
  },
  press_cima: {
    afinar: ['Estica os braços em cima', 'Paras antes do fim.'],
    // «Esticas os braços em cima» fica de fora: de lado não se prova (ver exercises.js).
  },
  press_baixo: {
    afinar: ['Desce até aos ombros', 'Voltas a subir cedo demais.'],
    bem: ['Desces até aos ombros'],
  },
  press_tronco: {
    afinar: ['Não te inclines para trás', 'O tronco recua quando empurras.'],
    bem: ['Tronco direito'],
  },
};

/** Porque não se avaliou. A chave é o `reason` de analyzeTechnique ou o `code` de poseVideo. */
export const REASON_TEXTS = {
  corpo: 'Só te vejo parte do corpo. Afasta o telemóvel dois passos.',
  camara: 'O telemóvel mexeu-se durante a série. Pousa-o e filma outra vez.',
  uma_repeticao: 'Só contei uma repetição. Faz 3 a 5.',
  video: 'Não consegui abrir este vídeo. Tenta outro.',
  longo: 'O vídeo tem mais de 15 segundos. Escolhe um mais curto.',
  motor: 'Não consegui arrancar a medição neste telemóvel.',
  // A regra de filmar, tal como está na spec: não há lá uma frase própria para este caso.
  de_lado: 'Filma de lado, com o corpo inteiro.',
};

/** Situações que a spec não previa e que precisam de frase. Propostas, também por aprovar. */
export const PROPOSED = {
  reasons: {
    longe: 'Estás longe demais. Aproxima o telemóvel.',
    sem_repeticoes: 'Não contei nenhuma repetição. Faz 3 a 5.',
  },
  // O nome do que não se viu, para a lista «Não deu para ver».
  unseen: {
    agachamento_calcanhar: 'Calcanhares',
    morto_joelho: 'Joelhos',
    press_tronco: 'Tronco',
  },
  // Mediu-se tudo e ficou tudo dentro da folga: não há nenhum ponto a mostrar.
  nothing: 'Medi o movimento, mas nada ficou claro o suficiente para te dizer.',
};

const seconds = (s) => (Math.round(s * 10) / 10).toFixed(1).replace('.', ',');

/** { title, detail } de um ponto; detail pode faltar. */
export function pointText(id, status, value) {
  if (status === 'nao_vi') return { title: PROPOSED.unseen[id], detail: null };
  const [title, detail = null] = POINT_TEXTS[id][status];
  return { title, detail: detail && detail.replace('{s}', seconds(value)) };
}

export const reasonText = (reason) => REASON_TEXTS[reason] || PROPOSED.reasons[reason] || null;
