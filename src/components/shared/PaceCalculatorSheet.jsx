import React, { useState } from 'react';
import { Calculator } from 'lucide-react';
import { Sheet } from './Sheet';
import Chip from './Chip';
import DurationInput from './DurationInput';
import { parseDurationToSeconds, parsePaceToSeconds, formatDuration, formatPaceKm } from '../../utils/run';
import {
  paceFromTotal, totalFromPace, parseDistanceKm, formatDistanceKm, DISTANCIAS_RAPIDAS,
} from '../../utils/paceMath';
import { paceCalcProblems } from '../../utils/plausibleValues';
import { FieldInput } from './registration/Field';
import '../../styles/v2-folhas.css';

/* Calculadora de ritmo — o atleta põe a distância e UM dos dois valores
   (ritmo ou tempo total), e o outro sai sozinho.

   Porque é que há um `ultimo` em vez de calcular os dois sempre: com dois
   campos ligados, quem escreve tem de mandar. Sem isto, escrever "5" no
   ritmo recalculava o tempo, que recalculava o ritmo, e o campo mexia-se
   debaixo dos dedos. `ultimo` guarda qual foi o campo escrito à mão — esse
   fica intocável e o outro é derivado. Mudar a distância recalcula o
   derivado, mantendo o que foi escrito: pôr 5:00/km e depois trocar de 5 km
   para 10 km responde "50:00", que é a pergunta que se estava a fazer.

   Os dois campos usam a máscara do DurationInput (dígitos da direita para a
   esquerda, os ":" nascem sozinhos) porque o teclado numérico do telemóvel
   não tem ":" — a mesma razão pela qual os registos de corrida já a usam.

   Design v2 (lote 2, 2026-12-07): uma secção plana dentro da persiana (sem os cartões de vidro), os
   números em Barlow, o ritmo como no resto da app (formatPaceKm: "5:30 /km"). O campo calculado
   marca-se pelo fundo e pela palavra «calculado», com a tinta do tema por cima (AA nos três). */
export default function PaceCalculatorSheet({ onClose }) {
  const [distancia, setDistancia] = useState('10');
  const [ritmo, setRitmo] = useState('5:30');
  const [tempo, setTempo] = useState('');
  const [ultimo, setUltimo] = useState('ritmo');
  // O que o atleta escreveu de facto (19.ª crítica): o ritmo de exemplo não é «escrito por ti».
  const [escritos, setEscritos] = useState({});

  const km = parseDistanceKm(distancia);
  // O ritmo lê-se como nos outros campos de ritmo (bloco C, formatos): «4.15» é 4:15, não 4,15 minutos.
  const ritmoSeg = parsePaceToSeconds(ritmo);
  const tempoSeg = parseDurationToSeconds(tempo);

  // Fora dos limites não há conta: diz-se o que escrever, em vez de um número impossível ou cortado
  // (12.ª crítica, P3).
  // Um por campo, por baixo dele (14.ª crítica, P3): antes era uma frase só, a do primeiro.
  // A distância já lida (aceita «10 km» e «5000 m»); sem leitura, o texto, para a frase do erro.
  const problemas = paceCalcProblems({ distance: km != null ? String(km) : distancia, km, pace: ritmo, paceSecs: ritmoSeg, time: tempo, timeSecs: tempoSeg, typed: ultimo });
  const problema = Object.keys(problemas).length > 0;
  // A frase só aparece ao sair do campo, como nos registos: a escrever «21,1», o «2» é a meio. Mexer na
  // distância muda a conta dos outros dois, por isso cala também os deles até se sair dela.
  const [vistos, setVistos] = useState({});
  const escreve = (campo) => setVistos((v) => (campo === 'distancia' ? {} : { distancia: v.distancia }));
  const sai = (campo) => setVistos((v) => (campo === 'distancia' ? { distancia: true, ritmo: true, tempo: true } : { ...v, [campo]: true }));
  const aVista = (campo) => (vistos[campo] ? problemas[campo] || null : null);
  const algumAVista = ['distancia', 'ritmo', 'tempo'].some(aVista);
  const erroId = (campo) => `pace-calc-erro-${campo}`;
  const erro = (campo) => (aVista(campo) ? { 'aria-invalid': true, 'aria-describedby': erroId(campo) } : { 'aria-invalid': undefined });
  const frase = (campo) => aVista(campo) && (
    <p id={erroId(campo)} className="v2-fol-note" style={{ color: 'var(--danger)', margin: '4px 0 0' }} data-testid="pace-problema" data-field={campo}>{aVista(campo)}</p>
  );

  // O derivado nunca vive em estado próprio: é sempre recalculado do que foi
  // escrito. Assim não há hipótese de ficar um valor velho no ecrã.
  const ritmoDerivado = ultimo === 'tempo' && !problema ? paceFromTotal(km, tempoSeg) : null;
  const tempoDerivado = ultimo === 'ritmo' && !problema ? totalFromPace(km, ritmoSeg) : null;

  const ritmoMostrado = ultimo === 'ritmo' ? ritmo : (ritmoDerivado ? formatDuration(ritmoDerivado) : '');
  const tempoMostrado = ultimo === 'tempo' ? tempo : (tempoDerivado ? formatDuration(tempoDerivado) : '');

  const ritmoFinal = ultimo === 'ritmo' ? ritmoSeg : ritmoDerivado;
  const tempoFinal = ultimo === 'tempo' ? tempoSeg : tempoDerivado;
  const completo = !problema && km && ritmoFinal && tempoFinal;

  const escolherDistancia = (valor) => { setDistancia(String(valor).replace('.', ',')); sai('distancia'); };

  return (
    <Sheet title={<span className="v2-fol-sec-t">Calculadora de ritmo</span>} onClose={onClose} maxHeight="70dvh" testId="pace-calculator">
      <div className="v2-fol is-flush">
        <div>
          <label htmlFor="pace-calc-distancia" className="v2-fol-h" style={{ display: 'block' }}>A distância</label>
          <div className="v2-fol-field">
            <FieldInput
              id="pace-calc-distancia"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label="Distância em quilómetros"
              data-testid="pace-distancia"
              value={distancia}
              {...erro('distancia')}
              onChange={(e) => { setDistancia(e.target.value); escreve('distancia'); }}
              onBlur={() => sai('distancia')}
              placeholder="ex.: 21,1 ou 5000 m"
              className="v2-fol-input bg-transparent"
            />
            <span className="v2-fol-unit">km</span>
          </div>
          {frase('distancia')}
          <div className="v2-fol-chips">
            {DISTANCIAS_RAPIDAS.map((d) => (
              <Chip
                key={d.km}
                /* A escolhida vê-se (19.ª crítica): a tinta da corrida, como a escolha marcada nos registos. */
                variant="run"
                rounded="xl"
                active={km === d.km}
                aria-pressed={km === d.km}
                onClick={() => escolherDistancia(d.km)}
                aria-label={`Distância ${d.label}`}
              >
                {d.label}
              </Chip>
            ))}
          </div>
        </div>

        <div>
          <h3 className="v2-fol-h">Escreve um, sai o outro</h3>
          <div className="v2-fol-pair">
            <CampoTempo
              id="pace-calc-ritmo"
              rotulo="Ritmo"
              sufixo="/km"
              valor={ritmoMostrado}
              derivado={ultimo !== 'ritmo'}
              erro={erro('ritmo')}
              escrito={!!escritos.ritmo}
              onChange={(v) => { setRitmo(v); setUltimo('ritmo'); escreve('ritmo'); setEscritos((e) => ({ ...e, ritmo: true })); }}
              onBlur={() => sai('ritmo')}
              frase={frase('ritmo')}
            />
            <CampoTempo
              id="pace-calc-tempo"
              rotulo="Tempo total"
              sufixo=""
              valor={tempoMostrado}
              derivado={ultimo !== 'tempo'}
              erro={erro('tempo')}
              escrito={!!escritos.tempo}
              onChange={(v) => { setTempo(v); setUltimo('tempo'); escreve('tempo'); setEscritos((e) => ({ ...e, tempo: true })); }}
              onBlur={() => sai('tempo')}
              frase={frase('tempo')}
            />
          </div>
        </div>

        {/* O resultado por extenso, na convenção da app para o ritmo (5:20 /km).
            Não repete os campos por decoração: é a frase que se lê de uma vez,
            e é ela que confirma qual das três coisas mudou. */}
        {completo ? (
          <p className="v2-fol-result" data-testid="pace-resultado" aria-live="polite">
            {/* «21,1 km», como no resto da app (19.ª crítica): 21,0975 mostrava as quatro casas. */}
            <b>{formatDistanceKm(Math.round(km * 10) / 10)}</b> a <b>{formatPaceKm(ritmoFinal)}</b> são <b>{formatDuration(tempoFinal)}</b>
          </p>
        ) : algumAVista ? null : (
          <p className="v2-fol-result v2-fol-note" data-testid="pace-resultado-vazio">
            Põe a distância e o ritmo (ou o tempo) e eu faço a conta.
          </p>
        )}
      </div>
    </Sheet>
  );
}

/* Um campo de tempo com rótulo. `derivado` marca o que a calculadora
   preencheu: fundo da corrida e "calculado" por baixo, para o atleta nunca
   ter dúvidas sobre qual dos dois é a resposta. Continua editável — escrever
   nele passa a ser o valor escrito e inverte os papéis. */
function CampoTempo({ id, rotulo, sufixo, valor, derivado, escrito = true, erro, onChange, onBlur, frase = null }) {
  return (
    <div className="v2-fol-cell">
      <label htmlFor={id}>{rotulo}</label>
      <div className="v2-fol-wrap">
        <DurationInput
          id={id}
          clock={sufixo === '/km'}
          value={valor}
          onChange={onChange}
          onBlur={onBlur}
          placeholder="0:00"
          {...erro}
          className={`v2-fol-input bg-transparent ${derivado ? 'is-derived' : ''}`}
          style={sufixo ? { paddingRight: 40 } : undefined}
        />
        {sufixo && <span aria-hidden="true" className="v2-fol-suffix">{sufixo}</span>}
      </div>
      <span className={`v2-fol-src ${derivado ? 'is-derived' : ''}`}>
        {derivado ? 'calculado' : escrito ? 'escrito por ti' : '\u00a0'}
      </span>
      {frase}
    </div>
  );
}

export { Calculator as PaceCalculatorIcon };
