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
};

export const FRAMING = {
  minTorso: 0.12,       // tronco / lado menor da imagem: abaixo, está longe demais
  maxShoulders: 0.55,   // largura dos ombros / tronco: acima, está virado para a câmara
  maxFeetDrift: 0.3,    // os tornozelos, em troncos: acima, a câmara mexeu-se
  maxHipDrift: 0.5,     // sem tornozelos à vista (curl e press), pela anca, que mexe mais
};

export const REPS = {
  min: 2,
  hysteresis: 0.5,      // fração da amplitude da série que um movimento tem de fazer para contar
  complete: 0.9,        // uma descida cortada pelo fim do vídeo só se cronometra se chegou a isto
};

/** Quando começa e acaba uma descida: a velocidade face à maior dessa descida e à amplitude. */
export const TEMPO_EDGES = { ofPeak: 0.15, ofRangePerS: 0.12, pausedLeft: 0.25 };

/** Amplitude mínima do sinal que conta as repetições (graus; no press, troncos). */
export const MIN_RANGE = { curl: 40, squat: 35, hinge: 30, press: 0.3 };

/** Descida: limite 1,7 s, com folga de 0,3 s. Precisa de duas descidas cronometradas. */
export const TEMPO = { bad: 1.4, good: 2.0, minCount: 2 };

export const CURL = {
  bottom: { bad: 145, good: 165 },       // cotovelo em baixo; limite 155
  top: { bad: 75, good: 55 },            // cotovelo em cima; limite 65
  elbow: { bad: 30, good: 10 },          // avanço do braço entre baixo e cima; limite 20
  trunk: { bad: 20, good: 5 },           // vaivém do tronco em cada repetição; limite 10
};

export const SQUAT = {
  depth: { bad: 20, good: 0 },           // coxa face à horizontal, em baixo (positivo: anca acima); limite 10
  heel: { bad: 20, good: 5 },            // quanto o pé se inclina; limite 10
  heelRise: { bad: 0.06, good: 0.04 },   // quanto o calcanhar sobe, em coxas: tem de concordar
};

export const HINGE = {
  lockout: { bad: 150, good: 170 },      // anca em cima; limite 160
  knee: { bad: 120, good: 140 },         // joelho em baixo, só no romeno; limite 130
};

export const PRESS = {
  top: { bad: 145 },                     // cotovelo em cima; limite 155. Sem «está bem»: ver exercises.js
  bottom: { bad: 0.5, good: 0.3 },       // mão acima do ombro em baixo, em troncos; limite 0,4
  trunk: { bad: 20, good: 5 },           // quanto o tronco recua ao empurrar; limite 10
};

/** Quantos pontos se mostram, no máximo. */
export const MAX_POINTS = 4;
