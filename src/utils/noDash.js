/* Sem travessões no texto (direção C): « — » passa a «: ». Numa frase que já tem dois pontos, ou a
   partir do segundo travessão, passa a «; »: lia-se «Não conheço o percurso: os ritmos são para
   terreno plano: nas subidas…» no hub da prova (10.ª crítica). */
export function semTravessao(text) {
  if (typeof text !== 'string' || !text.includes('—')) return text;
  return text.split(/(?<=[.!?]\s|\n)/).map((frase) => {
    let usados = /:\s/.test(frase);
    return frase.replace(/\s+—\s+/g, () => {
      if (usados) return '; ';
      usados = true;
      return ': ';
    });
  }).join('');
}
