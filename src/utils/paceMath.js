/* A conta da calculadora de ritmo: distância, ritmo e tempo total são três
   valores com dois graus de liberdade — dados dois, o terceiro sai.

   Fica aqui e não dentro do componente por causa da regra de
   specs/formulas-centralizacao.md ("uma métrica, uma implementação"): é
   pouca conta, mas é a mesma que o plano de prova e os dashboards fazem, e
   uma segunda cópia dentro de um ecrã é como as divergências começam. A
   formatação e a leitura continuam em utils/run.js e em
   _shared/formulas/paceFormat.ts — aqui é só a aritmética. */

/** Segundos por km a partir da distância e do tempo total. null se não der. */
export function paceFromTotal(distanceKm, totalSeconds) {
  const d = Number(distanceKm);
  const t = Number(totalSeconds);
  if (!(d > 0) || !(t > 0)) return null;
  return Math.round(t / d);
}

/** Tempo total a partir da distância e do ritmo. null se não der. */
export function totalFromPace(distanceKm, paceSecondsPerKm) {
  const d = Number(distanceKm);
  const p = Number(paceSecondsPerKm);
  if (!(d > 0) || !(p > 0)) return null;
  return Math.round(d * p);
}

/* Lê a distância como o atleta a escreve. A vírgula é o separador decimal em
   português e é o que o teclado do telemóvel oferece — "21,1" tem de valer o
   mesmo que "21.1", senão a meia maratona não se consegue escrever. */
export function parseDistanceKm(raw) {
  if (raw === null || raw === undefined) return null;
  /* Aceita a unidade (19.ª crítica): «10 km» e «5000 m» (ou «5 000 m») davam erro. Sem unidade, km. */
  let s = String(raw).trim().toLowerCase().replace(/\s+(?=\d{3}\b)/g, '').replace(',', '.');
  let fator = 1;
  const unidade = s.match(/\s*(km|m)$/);
  if (unidade) {
    fator = unidade[1] === 'm' ? 0.001 : 1;
    s = s.slice(0, unidade.index).trim();
    /* Em metros, o ponto antes de três algarismos é de milhar (20.ª crítica, bloco C): «1.500 m» dava
       0,0015 km. A vírgula já passou a ponto em cima: «1,5 m» continua a ser 1,5 m. */
    if (fator === 0.001 && /^\d{1,3}(\.\d{3})+$/.test(s) && !String(raw).includes(',')) s = s.replace(/\./g, '');
  }
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * fator * 10000) / 10000;
}

/** "21.1" → "21,1 km"; corta o ".0" que só faz ruído ("5.0 km" → "5 km"). */
export function formatDistanceKm(distanceKm) {
  const d = Number(distanceKm);
  if (!(d > 0)) return '';
  const txt = Number.isInteger(d) ? String(d) : String(Number(d.toFixed(3)));
  return `${txt.replace('.', ',')} km`;
}

/** As distâncias que o atleta escolhe sem escrever nada. */
export const DISTANCIAS_RAPIDAS = [
  { km: 5, label: '5 km' },
  { km: 10, label: '10 km' },
  // Por extenso (14.ª crítica, P3): «Meia» sozinha não dizia de quê.
  { km: 21.1, label: 'Meia maratona' },
  { km: 42.2, label: 'Maratona' },
];
