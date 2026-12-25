import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import DurationInput, { formatDurationDigits } from './DurationInput';
import { parseDurationToSeconds } from '../../utils/run';

/* O teclado numérico do telemóvel não tem ":" (relatado 2026-09-13): o tempo
   escreve-se só com dígitos e os ":" nascem sozinhos. */

describe('formatDurationDigits', () => {
  it('enche da direita para a esquerda como um cronómetro', () => {
    expect(formatDurationDigits('5')).toBe('0:05');
    expect(formatDurationDigits('51')).toBe('0:51');
    expect(formatDurationDigits('512')).toBe('5:12');
    expect(formatDurationDigits('5128')).toBe('51:28');
    expect(formatDurationDigits('15128')).toBe('1:51:28');
    expect(formatDurationDigits('114500')).toBe('11:45:00');
  });

  it('lê pelos dígitos o que vier com ":", "," ou "." — e ignora o resto', () => {
    expect(formatDurationDigits('1:45:00')).toBe('1:45:00');
    expect(formatDurationDigits('51,28')).toBe('51:28');
    expect(formatDurationDigits('51.28')).toBe('51:28');
    expect(formatDurationDigits('50:00')).toBe('50:00');
    expect(formatDurationDigits('')).toBe('');
    expect(formatDurationDigits(null)).toBe('');
  });

  it('não passa de hhh:mm:ss e não deixa zeros à esquerda a somar', () => {
    expect(formatDurationDigits('12345678')).toBe('234:56:78');
    expect(formatDurationDigits('0005128')).toBe('51:28');
  });

  it('o que sai é sempre legível pelo parser de sempre', () => {
    expect(parseDurationToSeconds(formatDurationDigits('5128'))).toBe(51 * 60 + 28);
    expect(parseDurationToSeconds(formatDurationDigits('15342'))).toBe(3600 + 53 * 60 + 42);
  });
});

function Campo() {
  const [v, setV] = useState('');
  return <DurationInput aria-label="Tempo" value={v} onChange={setV} />;
}

describe('DurationInput', () => {
  it('formata enquanto se escreve e apaga um dígito de cada vez', () => {
    render(<Campo />);
    const input = screen.getByLabelText('Tempo');
    expect(input).toHaveAttribute('inputmode', 'numeric');

    fireEvent.change(input, { target: { value: '5128' } });
    expect(input.value).toBe('51:28');

    // Backspace no fim: o browser entrega "51:2"; com três algarismos são minutos (revisão da 17.ª), «512».
    fireEvent.change(input, { target: { value: '51:2' } });
    expect(input.value).toBe('512');
  });

  it('apagar tudo com backspace deixa o campo vazio, não preso em 0:00', () => {
    render(<Campo />);
    const input = screen.getByLabelText('Tempo');
    fireEvent.change(input, { target: { value: '5128' } });
    expect(input.value).toBe('51:28');
    fireEvent.change(input, { target: { value: '0:0' } });
    expect(input.value).toBe('');
  });

  /* A regra única (17.ª crítica, P2): «90» era «0:90» aqui, 90 minutos nas parciais e 1h30 no ginásio. Até
     três algarismos são minutos, e a leitura diz-se por baixo; de quatro em diante, o cronómetro. */
  it('«90» são 90 minutos, «4500» 45:00, e a leitura vai por baixo', () => {
    render(<Campo />);
    const input = screen.getByLabelText('Tempo');
    fireEvent.change(input, { target: { value: '90' } });
    expect(input.value).toBe('90');
    expect(screen.getByTestId('duration-reading')).toHaveTextContent('1 h 30 min');
    expect(input).toHaveAccessibleDescription('1 h 30 min');
    fireEvent.change(input, { target: { value: '4500' } });
    expect(input.value).toBe('45:00');
    expect(screen.getByTestId('duration-reading')).toHaveTextContent('45 min');
    fireEvent.change(input, { target: { value: '90' } });
    fireEvent.blur(input);
    expect(input.value).toBe('1:30:00');
  });

  it('o «não percebi» conta ao guardar, mesmo com o data-problem de quem chama vazio', () => {
    function Corrida() {
      const [v, setV] = useState('');
      return <DurationInput aria-label="Duração" value={v} onChange={setV} data-problem={undefined} />;
    }
    render(<Corrida />);
    const input = screen.getByLabelText('Duração');
    fireEvent.change(input, { target: { value: 'abc' } });
    expect(input).toHaveAttribute('data-problem', 'Não percebi «abc». Escreve, por exemplo, 45:30, 1:05:10 ou 1h05.');
  });

  it('«abc» e «1:05h» dão erro no campo', () => {
    render(<Campo />);
    const input = screen.getByLabelText('Tempo');
    for (const v of ['abc', '1:05h']) {
      fireEvent.change(input, { target: { value: v } });
      fireEvent.blur(input);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByText(`Não percebi «${v}». Escreve, por exemplo, 45:30, 1:05:10 ou 1h05.`)).toBeInTheDocument();
    }
  });

  it('aceita um tempo colado com separadores', () => {
    render(<Campo />);
    const input = screen.getByLabelText('Tempo');
    fireEvent.change(input, { target: { value: '1:53:42' } });
    expect(input.value).toBe('1:53:42');
  });
});

/* 16.ª crítica, P1: «1h05» escrito tecla a tecla era 1:05 (um minuto); agora fica, e ao sair é 1:05:00. */
describe('DurationInput com letras', () => {
  it('«1h05» tecla a tecla, e ao sair o mesmo tempo em h:mm:ss', async () => {
    const { render: r, fireEvent: fe } = await import('@testing-library/react');
    const DI = (await import('./DurationInput')).default;
    function Campo() {
      const [v, setV] = React.useState('');
      return <DI aria-label="tempo" value={v} onChange={setV} />;
    }
    const { getByLabelText } = r(<Campo />);
    const el = getByLabelText('tempo');
    for (const k of ['1', 'h', '0', '5']) fe.change(el, { target: { value: el.value + k } });
    expect(el.value).toBe('1h05');
    fe.blur(el);
    expect(el.value).toBe('1:05:00');
  });
});

/* Revisão do 16.º lote, B4: «105» (1:05 na máscara) e depois «h» dava «105h», cento e cinco horas. */
describe('DurationInput: uma letra depois de um tempo já com minutos', () => {
  it('«1:05» + «h» fica «1:05h», que não se lê; nunca «105h»', async () => {
    const { render: r, fireEvent: fe } = await import('@testing-library/react');
    const DI = (await import('./DurationInput')).default;
    const { durationText } = await import('./DurationInput');
    function Campo() {
      const [v, setV] = React.useState('');
      return <DI aria-label="tempo" value={v} onChange={setV} />;
    }
    const { getByLabelText } = r(<Campo />);
    const el = getByLabelText('tempo');
    for (const k of ['1', ':', '0', '5', 'h']) fe.change(el, { target: { value: el.value + k } });
    expect(el.value).toBe('1:05h');
    fe.blur(el);
    expect(el.value).toBe('1:05h');
    // O «1» da máscara («0:01») continua a voltar ao número escrito.
    expect(durationText('0:01h')).toBe('1h');
    expect(durationText('0:12 min')).toBe('12 min');
  });
});

describe('DurationInput: apagar mantém a regra (revisão da 17.ª)', () => {
  function Caixa() {
    const [v, setV] = useState('12:34');
    return <DurationInput aria-label="Tempo" value={v} onChange={setV} />;
  }
  it('de «12:34» para três algarismos são minutos («123», 2 h 3 min), não «1:23»', () => {
    render(<Caixa />);
    const campo = screen.getByLabelText('Tempo');
    fireEvent.change(campo, { target: { value: '12:3' } });
    expect(campo).toHaveValue('123');
    expect(screen.getByTestId('duration-reading')).toHaveTextContent('2 h 3 min');
  });
});

/* Bloco C, formatos: um campo de ritmo (`clock`, a calculadora) lê-se como os outros campos de ritmo, e o exemplo
   da frase é um ritmo: o das durações («45:30, 1:05:10») passava o limite de 30:00 por km. */
describe('DurationInput — um ritmo (clock)', () => {
  function Ritmo() {
    const [v, setV] = useState('');
    return <DurationInput aria-label="Ritmo" clock value={v} onChange={setV} />;
  }
  it.each(['4m15', '4:15 /km'])('«%s» lê-se, sem erro; ao sair fica 4:15', (escrito) => {
    render(<Ritmo />);
    const input = screen.getByLabelText('Ritmo');
    fireEvent.change(input, { target: { value: escrito } });
    expect(input).not.toHaveAttribute('data-problem');
    fireEvent.blur(input);
    expect(input.value).toBe('4:15');
  });
  it('o que não se lê diz como se escreve um ritmo', () => {
    render(<Ritmo />);
    const input = screen.getByLabelText('Ritmo');
    fireEvent.change(input, { target: { value: 'rápido' } });
    expect(input).toHaveAttribute('data-problem', 'Escreve o ritmo em minutos e segundos, por exemplo 4:15.');
  });
  it('o caminho contrário: um tempo continua com o exemplo dos tempos', () => {
    render(<Campo />);
    const input = screen.getByLabelText('Tempo');
    fireEvent.change(input, { target: { value: 'rápido' } });
    expect(input.getAttribute('data-problem')).toMatch(/45:30, 1:05:10 ou 1h05/);
  });
});

/* Revisão de b183ccb5: no ritmo (`clock`), «1230» escrito tecla a tecla ficava «1:230», com erro (antes dava 12:30).
   O teclado de muitos telemóveis não tem «:». Tecla a tecla, e não colado. */
describe('DurationInput — o ritmo escrito tecla a tecla', () => {
  function Ritmo() {
    const [v, setV] = useState('');
    return <DurationInput aria-label="Ritmo" clock value={v} onChange={setV} />;
  }
  const teclar = (input, texto) => { for (const c of texto) fireEvent.change(input, { target: { value: input.value + c } }); };
  it.each([['415', '4:15'], ['1030', '10:30'], ['1230', '12:30'], ['1500', '15:00'], ['4:15 /km', '4:15 /km']])('«%s» tecla a tecla fica «%s», sem erro', (escrito, fica) => {
    render(<Ritmo />);
    const input = screen.getByLabelText('Ritmo');
    teclar(input, escrito);
    expect(input.value).toBe(fica);
    expect(input).not.toHaveAttribute('data-problem');
  });
  /* Bloco C, curtos: «4´15», «0:04:15», «00:04:15» e «4::15» também são 4:15, escritos tecla a tecla ou colados. */
  it.each(['4´15', '0:04:15', '00:04:15', '4::15'])('«%s» lê-se, tecla a tecla e colado; ao sair fica 4:15', (escrito) => {
    render(<><Ritmo /><Ritmo /></>);
    const [a, b] = screen.getAllByLabelText('Ritmo');
    teclar(a, escrito);
    fireEvent.change(b, { target: { value: escrito } });
    for (const input of [a, b]) {
      expect(input).not.toHaveAttribute('data-problem');
      fireEvent.blur(input);
      expect(input.value).toBe('4:15');
    }
  });
  /* Revisão de 25b06a64: «10-12» pode querer dizer entre 10 e 12: dá erro, escrito tecla a tecla ou colado. */
  it('«10-12» dá erro, tecla a tecla e colado; «4-15» lê-se', () => {
    render(<><Ritmo /><Ritmo /><Ritmo /></>);
    const [a, b, c] = screen.getAllByLabelText('Ritmo');
    teclar(a, '10-12');
    fireEvent.change(b, { target: { value: '10-12' } });
    fireEvent.change(c, { target: { value: '4-15' } });
    expect(a).toHaveAttribute('data-problem');
    expect(b).toHaveAttribute('data-problem');
    expect(c).not.toHaveAttribute('data-problem');
  });
  /* Revisão de 667b7ee9: «0:46:35» é um tempo, e não um ritmo (a calculadora e o ritmo máximo). */
  it.each(['0:46:35', '0:28:30'])('«%s» dá erro, tecla a tecla e colado', (escrito) => {
    render(<><Ritmo /><Ritmo /></>);
    const [a, b] = screen.getAllByLabelText('Ritmo');
    teclar(a, escrito);
    fireEvent.change(b, { target: { value: escrito } });
    expect(a).toHaveAttribute('data-problem');
    expect(b).toHaveAttribute('data-problem');
  });
  it.each(['4.5', '4:5'])('o contrário: «%s» continua a dar erro', (escrito) => {
    render(<Ritmo />);
    const input = screen.getByLabelText('Ritmo');
    fireEvent.change(input, { target: { value: escrito } });
    expect(input).toHaveAttribute('data-problem');
  });
  it('o contrário: «4:5» não vira 0:45', () => {
    render(<Ritmo />);
    const input = screen.getByLabelText('Ritmo');
    teclar(input, '4:5');
    expect(input.value).toBe('4:5');
  });
});
