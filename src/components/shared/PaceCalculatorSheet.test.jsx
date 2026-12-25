import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import PaceCalculatorSheet from './PaceCalculatorSheet';

/* O que aqui se protege é a regra dos dois campos ligados: um é escrito, o
   outro é derivado, e é o ÚLTIMO campo escrito que manda. Sem isso a
   calculadora entra em ciclo ou mostra um valor velho — e nenhuma das duas
   coisas se vê num teste de aritmética pura (esse vive em utils/paceMath).

   Os campos leem-se pela label; os dois usam a máscara do DurationInput, por
   isso escreve-se só dígitos ("530" → 5:30), como no telemóvel. */
const abrir = () => render(<PaceCalculatorSheet onClose={() => {}} />);
const ritmo = () => screen.getByLabelText('Ritmo');
const tempo = () => screen.getByLabelText('Tempo total');
const distancia = () => screen.getByLabelText('Distância em quilómetros');
const resultado = () => screen.getByTestId('pace-resultado').textContent.replace(/\s+/g, ' ').trim();

describe('PaceCalculatorSheet — escreve um, sai o outro', () => {
  it('abre com um exemplo já calculado, em vez de três campos vazios', () => {
    abrir();
    expect(distancia()).toHaveValue('10');
    expect(ritmo()).toHaveValue('5:30');
    expect(tempo()).toHaveValue('55:00');
    expect(resultado()).toBe('10 km a 5:30 /km são 55:00');
  });

  it('o ritmo escrito dá o tempo total — 5 km a 5:00 são 25:00', () => {
    abrir();
    fireEvent.change(distancia(), { target: { value: '5' } });
    fireEvent.change(ritmo(), { target: { value: '500' } });
    expect(tempo()).toHaveValue('25:00');
    expect(resultado()).toBe('5 km a 5:00 /km são 25:00');
  });

  it('o tempo escrito dá o ritmo — 10 km em 45:00 são 4:30/km', () => {
    abrir();
    fireEvent.change(tempo(), { target: { value: '4500' } });
    expect(ritmo()).toHaveValue('4:30');
    expect(resultado()).toBe('10 km a 4:30 /km são 45:00');
  });

  it('mudar a distância mantém o que foi escrito e recalcula o outro', () => {
    abrir();
    // Ritmo escrito: mudar de 10 km para a meia mantém o ritmo e cresce o tempo.
    fireEvent.click(screen.getByLabelText('Distância Meia maratona'));
    expect(ritmo()).toHaveValue('5:30');
    expect(tempo()).toHaveValue('1:56:03');

    // Tempo escrito: agora é o tempo que fica e o ritmo é que se ajusta.
    fireEvent.change(tempo(), { target: { value: '14500' } });
    // 1:45:00 = 6300 s; 6300 / 21,1 = 298,58 → 299 s = 4:59/km.
    expect(ritmo()).toHaveValue('4:59');
    fireEvent.click(screen.getByLabelText('Distância 10 km'));
    expect(tempo()).toHaveValue('1:45:00');
    expect(ritmo()).toHaveValue('10:30');
  });

  it('o campo derivado diz que é calculado, e o escrito diz que é do atleta', () => {
    abrir();
    expect(screen.getAllByText('calculado')).toHaveLength(1);
    // O ritmo de exemplo ninguém o escreveu (19.ª crítica): não diz «escrito por ti».
    expect(screen.queryAllByText('escrito por ti')).toHaveLength(0);
    // Escrever no derivado inverte os papéis, sem nunca haver dois calculados.
    fireEvent.change(tempo(), { target: { value: '4000' } });
    expect(screen.getAllByText('calculado')).toHaveLength(1);
    expect(screen.getAllByText('escrito por ti')).toHaveLength(1);
  });

  /* 14.ª crítica, P3: «-5» km e «5:99» de ritmo, cada um com a sua frase, por baixo do seu campo. */
  it('dois campos errados: uma frase em cada um, ao mesmo tempo', () => {
    abrir();
    fireEvent.change(distancia(), { target: { value: '-5' } });
    fireEvent.blur(distancia());
    fireEvent.change(ritmo(), { target: { value: '599' } });
    fireEvent.blur(ritmo());
    const frases = screen.getAllByTestId('pace-problema');
    expect(frases.map((f) => f.dataset.field)).toEqual(['distancia', 'ritmo']);
    expect(distancia()).toHaveAccessibleDescription('-5 km está fora do possível. Escreve um valor entre 0,1 e 1000 km.');
    expect(ritmo()).toHaveAccessibleDescription('5:99 não é um tempo: os minutos e os segundos vão até 59.');
    expect(screen.queryByTestId('pace-resultado-vazio')).toBeNull();
  });

  it('fora dos limites diz o que escrever, no campo, e não inventa nem corta o número', () => {
    abrir();
    fireEvent.change(distancia(), { target: { value: '99999' } });
    fireEvent.blur(distancia());
    expect(screen.getByTestId('pace-problema')).toHaveTextContent('Escreve um valor entre 0,1 e 1000 km.');
    expect(distancia()).toHaveAttribute('aria-invalid', 'true');
    expect(distancia()).toHaveAccessibleDescription(/entre 0,1 e 1000 km/);
    expect(tempo()).toHaveValue('');
    // O maior caso possível cabe inteiro: 1000 km a 30:00.
    fireEvent.change(distancia(), { target: { value: '1000' } });
    fireEvent.change(ritmo(), { target: { value: '3000' } });
    expect(tempo()).toHaveValue('500:00:00');
    fireEvent.change(ritmo(), { target: { value: '9959' } });
    fireEvent.blur(ritmo());
    expect(screen.getByTestId('pace-problema')).toHaveTextContent('Escreve um ritmo entre 1:30 e 30:00 por km.');
    fireEvent.change(distancia(), { target: { value: '10' } });
    fireEvent.change(tempo(), { target: { value: '1000' } }); // 10:00: três algarismos seriam minutos (17.ª crítica)
    fireEvent.blur(tempo());
    expect(screen.getByTestId('pace-problema')).toHaveTextContent('Para 10 km, escreve um tempo entre 15:00 e 5:00:00.');
    expect(tempo()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByTestId('pace-resultado')).toBeNull();
  });

  it('sem distância utilizável não inventa resultado nenhum', () => {
    abrir();
    fireEvent.change(distancia(), { target: { value: '' } });
    expect(screen.getByTestId('pace-resultado-vazio')).toBeInTheDocument();
    expect(screen.queryByTestId('pace-resultado')).not.toBeInTheDocument();
    // "abc" e "0" também não são distâncias.
    fireEvent.change(distancia(), { target: { value: '0' } });
    fireEvent.blur(distancia());
    expect(screen.queryByTestId('pace-resultado')).toBeNull();
    expect(screen.getByTestId('pace-problema')).toBeInTheDocument();
  });

  it('a vírgula é o separador decimal — 21,1 é a meia, não 211', () => {
    abrir();
    fireEvent.change(distancia(), { target: { value: '21,1' } });
    fireEvent.change(ritmo(), { target: { value: '500' } });
    expect(tempo()).toHaveValue('1:45:30');
    expect(resultado()).toBe('21,1 km a 5:00 /km são 1:45:30');
  });

  it('fecha por onClose — a persiana trata da saída, não se desmonta à bruta', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<PaceCalculatorSheet onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('Fechar'));
    vi.runAllTimers();
    expect(onClose).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('as distâncias rápidas (14.ª crítica, P3)', () => {
  it('a meia diz-se por extenso', () => {
    abrir();
    expect(screen.getByRole('button', { name: 'Distância Meia maratona' })).toHaveTextContent('Meia maratona');
  });
});

// 19.ª crítica: «10 km» e «5000 m» lêem-se; 21,0975 mostra «21,1 km»; o exemplo não é «escrito por ti».
describe('a calculadora, 19.ª crítica', () => {
  it('lê a unidade, arredonda a distância do resultado e só diz «escrito por ti» do que se escreveu', () => {
    abrir();
    expect(screen.queryByText('escrito por ti')).toBeNull();
    const dist = screen.getByTestId('pace-distancia');
    fireEvent.change(dist, { target: { value: '5000 m' } });
    fireEvent.blur(dist);
    expect(screen.getByTestId('pace-resultado')).toHaveTextContent('5 km a 5:30 /km são 27:30');
    fireEvent.change(dist, { target: { value: '21,0975' } });
    expect(screen.getByTestId('pace-resultado')).toHaveTextContent(/^21,1 km a/);
    fireEvent.change(screen.getByLabelText('Ritmo'), { target: { value: '500' } });
    expect(screen.getByText('escrito por ti')).toBeInTheDocument();
  });
});

/* Bloco C, formatos: o ritmo lê-se como nos outros campos de ritmo (parsePaceToSeconds). «4m15» e «4:15 /km»
   não se liam (o leitor de durações), e «415» eram 415 minutos. */
describe('PaceCalculatorSheet — o ritmo lê-se como nos outros campos', () => {
  it.each(['4m15', '4:15 /km', "4'15\""])('«%s» em 10 km são 42:30', (escrito) => {
    abrir();
    fireEvent.change(ritmo(), { target: { value: escrito } });
    fireEvent.blur(ritmo());
    expect(tempo()).toHaveValue('42:30');
    expect(screen.queryByTestId('pace-problema')).toBeNull();
  });

  it('o caminho contrário: «5:99» continua a não ser um ritmo', () => {
    abrir();
    fireEvent.change(ritmo(), { target: { value: '5:99' } });
    fireEvent.blur(ritmo());
    expect(screen.getByTestId('pace-problema')).toHaveTextContent('5:99 não é um tempo');
  });
});

/* Revisão da ligação ao plano, 4 e 5: «4.5» e «4:5» não se leem (4:05, 4:30 ou 4:50?), «4» é 4:00, e «4:15 /km»
   escrito tecla a tecla lê-se como colado (a máscara tirava o espaço e a barra e ficava «4:15km»). */
describe('PaceCalculatorSheet — o ritmo que não se sabe ler, e tecla a tecla', () => {
  const teclas = (campo, texto) => { for (const c of texto) fireEvent.change(campo, { target: { value: campo.value + c } }); };
  it('«4:15 /km» tecla a tecla em 10 km são 42:30, como colado', () => {
    abrir();
    fireEvent.change(ritmo(), { target: { value: '' } });
    teclas(ritmo(), '415 /km');
    expect(ritmo()).toHaveValue('4:15 /km');
    fireEvent.blur(ritmo());
    expect(tempo()).toHaveValue('42:30');
    expect(screen.queryByTestId('pace-problema')).toBeNull();
  });
  it.each(['4.5', '4:5'])('«%s» não se lê: diz como escrever e não faz a conta', (escrito) => {
    abrir();
    fireEvent.change(ritmo(), { target: { value: escrito } });
    expect(ritmo()).toHaveValue(escrito);
    fireEvent.blur(ritmo());
    expect(ritmo()).toHaveAccessibleDescription('Escreve o ritmo em minutos e segundos, por exemplo 4:15.');
    expect(tempo()).toHaveValue('');
  });
  it('o contrário: «4» é 4:00, e em 10 km são 40:00', () => {
    abrir();
    fireEvent.change(ritmo(), { target: { value: '4' } });
    expect(ritmo()).toHaveValue('4');
    fireEvent.blur(ritmo());
    expect(ritmo()).toHaveValue('4:00');
    expect(tempo()).toHaveValue('40:00');
  });
});
