/* Todos os limites da avaliação da técnica (specs/avaliar-tecnica.md), num só sítio, para se
   afinarem com os vídeos do Rui. São de partida: assentam num só vídeo e num só exercício.

   Um ponto «a afinar» ou «está bem» só se diz fora da folga: `bad` e `good` são os valores a partir
   dos quais se afirma, e entre os dois não se diz nada. Nos ângulos, a folga é de 10° para cada lado
   do limite (o erro medido foi 3,5° na mediana e 12,7° em 90 % das imagens). Exceção: no que devia
   estar quieto (tronco, calcanhar) o limite são 10° e o «está bem» é até 5°, porque 10° abaixo do
   limite seria zero. */

/** O que tem de se ver, e em quantas imagens. */
export const SEEN = {
  visibility: 0.6,      // abaixo disto, a articulação não conta
  outside: 0.02,        // fora da imagem por mais do que isto (fração do lado): está cortada
  maxUnseen: 0.3,       // fração das imagens da série em que as necessárias podem faltar
  maxGapS: 0.4,         // um buraco maior do que isto não se mede por cima
  blinkS: 0.15,         // um buraco até isto é uma imagem má: o resto da curva diz o que lá estava
  nearS: 0.25,          // uma viragem a menos disto de um buraco pode ter sido lá dentro: não conta
};

export const FRAMING = {
  minTorso: 0.12,       // tronco / lado menor da imagem: abaixo, está longe demais
  maxShoulders: 0.3,    // distância entre os ombros / tronco: acima, a câmara está a mais de 20 a 25° do perfil
  /* O mesmo pelas ancas, quando o ombro de lá não se vê. São mais estreitas, e um erro de 0,1 troncos na de lá chega para
     parecer outro ângulo: acima de `maxHips` não se diz que está bem, e só acima de `farHips` se recusa. */
  maxHips: 0.155,
  farHips: 0.25,
  minPairs: 0.3,        // fração das imagens em que o par se tem de ver para dizer de que lado se filma
  maxFeetDrift: 0.3,    // os tornozelos, em troncos: acima, a câmara mexeu-se
  maxHipDrift: 0.5,     // sem tornozelos à vista (curl e press), pela anca, que mexe mais
};

export const REPS = {
  min: 2,
  hysteresis: 0.35,     // fração dessa amplitude que conta como viragem lá dentro
  alike: 0.55,          // o movimento mais pequeno da série, face ao maior: abaixo, é outra coisa
  stray: 0.25,          // uma ponta que passa das outras viragens por mais do que isto é cortada
  reached: 0.1,         // e a série começa quando se chega a isto do nível delas
  complete: 0.9,        // uma descida cortada pelo fim do vídeo só se cronometra se chegou a isto
};

/** Quando começa e acaba uma descida: a velocidade face à maior dessa descida e à amplitude. */
export const TEMPO_EDGES = { ofPeak: 0.15, ofRangePerS: 0.12, pausedLeft: 0.25, off: 0.06 };

/** Amplitude mínima do sinal que conta as repetições (graus; no press, troncos). */
export const MIN_RANGE = { curl: 40, squat: 35, hinge: 30, press: 0.3 };

/** Meio press: move-se pouco, mas com a mão sempre acima do ombro (em troncos). Sem isto não se sabe se é a série. */
export const HALF_PRESS = { minRange: 0.13, inside: (v) => v >= 0.3 };
/** O mesmo no peso morto: quem nunca abre a anca em cima move-se pouco, mas sempre dobrado (graus na anca). */
export const HALF_HINGE = { minRange: 15, inside: (v) => v <= 140 };

/* Pontos que saltam de lado por umas imagens (sides.js). `swapped`: o que custa, por imagem, dizer que os lados estão
   trocados, em troncos: abaixo disso, fica como veio. */
export const SIDES = { swapped: 0.02 };

/* Descida: limite 1,7 s, com folga de 0,3 s. Precisa de duas descidas cronometradas. As duas contas
   (reps.js) deixam de fora o princípio e o fim, lentos demais para se verem: `whole` e `crossed`
   repõem-nos, para um movimento que acelera e trava por igual. */
export const TEMPO = { bad: 1.4, good: 2.0, minCount: 2, whole: 1.1, crossed: 1.45 };

export const CURL = {
  bottom: { bad: 145, good: 165 },       // cotovelo em baixo; limite 155
  top: { bad: 75, good: 55 },            // cotovelo em cima; limite 65
  elbow: { bad: 30, good: 10, held: 20 },          // avanço do braço entre baixo e cima; limite 20
  trunk: { bad: 20, good: 5, held: 8, most: 40 }, // vaivém do tronco em cada repetição; limite 10. Ver exercises.js
};

export const SQUAT = {
  depth: { bad: 20, good: 0 },           // coxa face à horizontal, em baixo (positivo: anca acima); limite 10
  heel: { bad: 20, good: 5, held: 7 },            // quanto o pé se inclina; limite 10
  heelRise: { bad: 0.06, good: 0.04 },   // quanto o calcanhar sobe, em coxas: tem de concordar
};

export const HINGE = {
  lockout: { bad: 150, good: 170 },      // anca em cima; limite 160
  knee: { bad: 120, good: 140 },         // joelho em baixo, só no romeno; limite 130
};

export const PRESS = {
  top: { bad: 145 },                     // cotovelo em cima; limite 155. Sem «está bem»: ver exercises.js
  bottom: { bad: 0.5, good: 0.3 },       // mão acima do ombro em baixo, em troncos; limite 0,4
  // Só com a mão de cá: até onde pode estar do ombro, em larguras de ombros. `level`: até quanto as duas estão à mesma altura.
  oneHand: { reach: 1, noise: 0.05, level: 0.1 },
  trunk: { bad: 20, good: 5, held: 8 },           // quanto o tronco recua ao empurrar; limite 10
};

/** Quantos pontos se mostram, no máximo. */
export const MAX_POINTS = 4;
