# Avaliar a técnica por vídeo — primeira versão

Pedido do Rui (2026-12-24). Resultado A do protótipo (`specs/mockups/avaliar-tecnica-2026-12/`, fora do git: imagem com as linhas presa em cima, pontos a passar por baixo). A 2026-12-25: «instala o que tiveres de instalar. os testes serão feitos por mim no main».

## O que faz
Na persiana do exercício, «Avaliar a minha técnica» abre uma folha: três regras para filmar, escolher ou filmar um vídeo até 15 s, medir, e o resultado com até quatro pontos, cada um no seu momento da imagem.

- **Tudo no telemóvel.** O vídeo e as imagens nunca saem dele nem se guardam. Sem Gemini, sem servidor e sem tabela nova nesta versão. O conselho para a próxima vez fica neste dispositivo, por conta e por exercício.
- **Só para os testers**, pela mesma verificação da bolinha dos erros. Os outros utilizadores não veem nada nem descarregam nada.
- **Quatro exercícios:** `curl-biceps`, `agachamento` (e `agachamento-barra`, `agachamento-goblet`), `peso-morto-romeno` (e `peso-morto`), `press-ombros`. Nos outros, o botão não aparece.

## A medição
`@mediapipe/tasks-vision` 1.5.0 (Google, Apache-2.0) com `pose_landmarker_full` (float16, 9,4 MB, sha256 4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad), servidos pela própria app e só descarregados à primeira utilização (cerca de 24 MB com o motor). A CSP ganha `'wasm-unsafe-eval'` em script-src, sem o qual o motor não arranca; não permite `eval` de JavaScript.

Prova de 2026-12-25, no vídeo do Rui (curl, 99 imagens, computador): corpo detetado em todas; ângulo do cotovelo a 3,5° dos pontos marcados à mão na mediana e a 12,7° em 90 % das imagens (com o modelo lite, 5,6°). Um só vídeo e um só exercício: os limites abaixo são de partida e afinam-se com os vídeos dele.

- Usa o lado do corpo com melhor visibilidade (≥ 0,6). Coordenadas em píxeis reais da imagem, nunca nas normalizadas (o vídeo não é quadrado).
- A série é a oscilação que se repete: o que se passa antes e depois (apanhar e pousar os pesos, andar até ao sítio) fica de fora de todas as medidas. Começa no início do primeiro movimento e acaba no fim do último.
- «A afinar» precisa de mais de metade das repetições. «Está bem» também, e ainda da posição em si dentro do limite: uma posição sempre errada (tronco inclinado, calcanhar levantado) não se move, mas não está bem.
- Um ponto só se afirma com folga sobre o limite. No meio, não se diz nada. Os números mostram-se arredondados a 5°.
- **O lado de lá**, que de perfil se vê mal: a altura da mão no press é a média das duas, só onde as duas se viram e estão à mesma altura. Sem a de lá, ou com um braço de cada vez, usa-se a de cá com a margem do erro da perspetiva, medida pelos dois ombros. Sem ombro nem mão de lá, diz-se que não se viu.
- **De que lado se filma** vê-se pela distância entre os ombros; sem o de lá, entre as ancas, que são estreitas: acima de 0,155 troncos cala-se o «está bem», e só acima de 0,25 se recusa. Sem nenhum dos dois pares, nunca se diz «está bem».
- **Lados trocados** pelo motor durante umas imagens (`sides.js`): escolhe-se, para o vídeo todo, a ordem em que o corpo se move menos.
- **Meio movimento:** no press com a mão sempre acima dos ombros, contam as repetições a partir de um percurso de 0,13 troncos; no peso morto com a anca sempre abaixo de 140°, a partir de 15°. Nesses casos não se mede o tempo da descida. Só se procura quando não há nenhuma repetição inteira: à volta de uma, os vaivéns pequenos são de quem ajusta a pega.
- Com uma articulação por ver a menos de 0,25 s de uma viragem, essa viragem não conta.
- Nunca se afirma o que não se mede: costas direitas, joelhos para dentro (de lado), dor, risco ou lesão. Sem nota de 0 a 100.

| Exercício | O que se mede |
|---|---|
| Curl | tempo da descida; braço esticado em baixo; subida até ao fim; cotovelo quieto; balanço do tronco |
| Agachamento | tempo da descida; profundidade (anca face ao joelho); calcanhar no chão |
| Peso morto | tempo da descida; anca toda aberta em cima; joelho que não dobra demais (só no romeno) |
| Press de ombros | braço esticado em cima; descida até ao ombro; tronco que não se inclina para trás |

## Onde está e o que se descobriu (2026-12-26)
- `src/lib/techniqueVideo.js` (`evaluateTechnique`) é a porta de entrada do ecrã; `src/lib/poseVideo.js` lê o vídeo, `src/utils/technique/` faz as contas. Os limites estão todos em `limits.js` e os textos em `texts.js`.
- **Métricas da Google.** O pacote 1.5.0 envia tempos e contagens (nunca imagens) para `odml.pa.googleapis.com`, sem opção para desligar. `src/lib/poseEngine.js` tira esse envio no build e em desenvolvimento, e o build falha se uma versão nova mudar esse código.
- **WebGL.** Sem WebGL o motor não arranca, nem em CPU: o ecrã recebe «Não consegui arrancar a medição neste telemóvel.»
- **Tempo da descida:** «a afinar» até 1,4 s, «está bem» a partir de 2,0 s, e só com duas descidas inteiras.
- **Percurso do vídeo.** `evaluateTechnique` só rejeita ao cancelar (`code: 'cancelado'`), e conta como cancelar a app ir para segundo plano ou o ecrã apagar-se. O resto volta sempre com motivo e texto. Prazos: 2 min a descarregar, 60 s para o motor arrancar, 2 min e meio para tudo o que vem depois de descarregar. Se as imagens falharem com as medidas feitas, os pontos vêm com `image: null`.
- **Sem ligação** (`reason: 'rede'`): a frase que o login já usa, «Sem ligação à internet. Verifica a rede e tenta de novo.»
- **Endereços externos.** O build falha se aparecer no pacote um que não esteja em `src/lib/externalHosts.js`. O aviso de ficheiro modificado que a licença Apache pede (4b) vai no próprio ficheiro e no `NOTICE.txt`.
- **Fora, por não se medir de lado:** «Esticas os braços em cima» (press). Com os cotovelos abertos, um braço dobrado vê-se direito. «Estica os braços em cima» fica: um braço direito nunca se vê dobrado.
- **Vídeo do protótipo:** é recusado por a câmara andar à volta dele, e bem. Sem essa verificação, as medidas batem com as marcas à mão.
- **«Não deu para ver»** só pode calhar aos calcanhares (agachamento), aos joelhos (romeno), ao tronco e a até onde desce a mão (press): os outros pontos usam articulações sem as quais não há avaliação. Virado para a câmara usa a regra «Filma de lado, com o corpo inteiro.»

## O ecrã (2026-12-26)
- **Entrada:** `src/components/shared/howto/TechniqueEntry.jsx`, dentro da persiana «Como se faz», só com `hasTechnique` (a lista leve de `technique/ids.js`) e só para testers. Tester é `isTester` (`src/utils/isTester.js`): admin ou `bug_reviewer`, o mesmo da bolinha 🐞.
- **A folha:** `TechniqueSheet.jsx`, com as regras, a medir, o resultado e a falha. Vem à parte (13 kB) só quando alguém entra; o motor, só quando mede.
- **«Voltar»** recua um passo: resultado ou falha → regras → persiana → exercício. A medir, cancela. Fechar no ✕ volta à persiana.
- **Antes da câmara ou da galeria** grava-se o rascunho que estiver à espera (`flushAllPendingFormDrafts`).
- **Resultado:** só os pontos com nome. A imagem recorta-se à volta das linhas (`cropAround`).
- **O que se guarda:** o primeiro ponto «A afinar» e o dia, em `ironcoach:tecnica:<conta>` (`src/utils/techniqueAdvice.js`). Sai ao terminar a sessão, na troca de conta, e quando uma avaliação nova diz que esse ponto está bem. Na persiana, a frase vai sem o número daquele dia: «Desce mais devagar», «Conta até 2 na descida.».
- **«Não deu para ver»** é uma lista de nomes, sem imagem e sem toque. Se não houver mais nada a dizer, é uma falha: «Medi o movimento, mas nada ficou claro. Filma outra vez, de lado.»

## Quanto acerta (2026-12-26)
Corpo em 3D filmado em perspetiva (`src/utils/technique/simkit.js`), 1500 casos ao acaso por movimento: apanhar e pousar pesos, andar antes e depois, câmara no chão, articulações tapadas, posições sempre erradas. Percentagem de filmagens com pelo menos um ponto falso; entre parênteses, só as diferenças que contam (mais de 2°, 0,05 troncos ou 0,1 s).

| | «Está bem» falso, antes | agora | «A afinar» falso, antes | agora | Aceites, antes | agora |
|---|---|---|---|---|---|---|
| Curl | 9,7 (8,9) | 0,07 (0) | 31,5 (30,6) | 0 | 76 | 90 |
| Agachamento | 6,6 (5,6) | 0 | 2,6 (2,3) | 0,07 (0) | 73 | 91 |
| Romeno | 1,9 (1,7) | 0,07 (0) | 4,7 (4,3) | 0 | 78 | 90 |
| Press | 4,0 (3,5) | 0,07 (0) | 3,1 (2,6) | 0 | 38 | 89 |

Segunda revisão (2026-12-26), com o mesmo gerador a tapar também só o lado de lá e a trocar os lados: «a afinar» falso no press, 7,0 antes e 0 agora; nos outros, 0 a 0,1. Com o gerador do revisor (câmara até 20°, 1500 casos por movimento, só as diferenças que contam): «está bem» falso até 0,6, «a afinar» falso até 0,2, e aceites 94 a 97 (o press estava em 78).

Terceira revisão (2026-12-26): press certo com um braço de cada vez, «Desce até aos ombros» falso de 45 % para 0; desfasados 0,3 a 0,8 s, de 2,2 % para 0. Sem o ombro de lá e com um erro de 0,1 troncos na anca, recusas até 15° de 22–29 % para 5–8 %. Peso morto a 118–132° em cima, recusas de 28 % para 17 %. Uma só repetição certa com ajustes da pega: nenhum erro inventado com ajustes de 10 a 15° no peso morto (eram 108 em 260), e 4 em 260 no press com vaivéns até 0,12 troncos (eram 92). Com um braço de cada vez, só se julga o de cá.

**Limite conhecido:** no press, quem faz uma só repetição certa e balança muito os pesos em cima, antes ou depois (0,13 a 0,25 troncos), ainda ouve um erro que não fez em cerca de 13 % das filmagens (33 a 38 em 260). Com duas repetições certas, em 4 %. Os balanços passam por repetições. As regras pedem 3 a 5.

- É uma simulação, não são vídeos: diz que as contas estão certas, não que o motor vê bem. Os limites afinam-se com os vídeos do Rui.
- **O preço é calar mais.** Os erros ligeiros calam-se em metade dos casos ou mais. Os claros dizem-se quase sempre (94 % ou mais), menos três: braços que não esticam no press (65 %), meio press (cerca de 60 %) e anca muito por abrir no peso morto (cerca de 85 %). Os que se perdem ouvem, quase todos, «Só contei uma repetição».
- Câmara a mais de cerca de 22° do perfil: recusa.
- No romeno e no agachamento, apanhar o peso do chão pode contar como mais uma repetição no número (`reps`), sem mexer nos pontos.
- Antes de mexer em `limits.js` ou nas contas: `TECNICA_CASOS=1500 npx vitest run src/utils/technique/simkit.test.js`.

## Não se avalia quando
Menos de 2 repetições; articulações necessárias pouco visíveis em mais de 30 % das imagens; pessoa pequena demais ou cortada; câmara a mexer; vídeo que não abre; motor que não arranca ou demora demais; sem ligação na primeira vez. Cada caso diz porquê e o que fazer.

## Frases (aprovadas pelo Rui a 2026-12-25: «Aprovo as frases», e as que faltavam a 2026-12-26: «Aprovo os textos»; só mudam com nova aprovação)
**Antes:** «Avaliar a minha técnica» · «Filma de lado, com o corpo inteiro.» · «Pousa o telemóvel, para não mexer.» · «Faz 3 a 5 repetições, até 15 segundos.» · «O vídeo não sai do teu telemóvel nem fica guardado.» · «Da primeira vez, descarrega cerca de 24 MB.» · «Filmar» · «Escolher um vídeo»
**A medir:** «A medir o movimento…» · «Cancelar»
**Resultado:** «A tua técnica» · «A afinar» · «Está bem» · «Não deu para ver» · «São medidas aproximadas, tiradas do vídeo.» · «Filmar outra vez» · «Guardar para a próxima vez» · «Da última avaliação»
**Não deu para ver:** «Calcanhares» · «Joelhos» · «Tronco» · «Até onde desces a mão»

| Exercício | A afinar | Está bem |
|---|---|---|
| Todos | «Desce mais devagar» / «Desceste em 0,9 s. Conta até 2 na descida.» | «Descida controlada» / «Desceste em 2,1 s.» |
| Curl | «Estica mais o braço em baixo» / «Voltas a subir com o cotovelo ainda dobrado.» | «Esticas bem o braço em baixo» |
| Curl | «Sobe mais o peso» / «Leva a mão até perto do ombro.» | «Sobes até ao fim» |
| Curl | «Deixa o cotovelo quieto» / «Ele avança quando sobes o peso.» | «Cotovelo junto ao corpo» |
| Curl | «Não balances o tronco» / «Se precisas de balanço, baixa o peso.» | «Tronco quieto» |
| Agachamento | «Desce um pouco mais» / «A anca ainda fica acima do joelho.» | «Boa profundidade» |
| Agachamento | «Mantém os calcanhares no chão» / «Eles levantam quando desces.» | «Calcanhares no chão» |
| Peso morto | «Acaba com a anca toda aberta» / «Em cima, ainda ficas dobrado.» | «Acabas direito em cima» |
| Romeno | «Dobra menos os joelhos» / «Leva antes a anca para trás.» | «Dobras pela anca» |
| Press | «Estica os braços em cima» / «Paras antes do fim.» | «Esticas os braços em cima» |
| Press | «Desce até aos ombros» / «Voltas a subir cedo demais.» | «Desces até aos ombros» |
| Press | «Não te inclines para trás» / «O tronco recua quando empurras.» | «Tronco direito» |

**Quando não dá:** «Não consegui avaliar» · «Só te vejo parte do corpo. Afasta o telemóvel dois passos.» · «O telemóvel mexeu-se durante a série. Pousa-o e filma outra vez.» · «Só contei uma repetição. Faz 3 a 5.» · «Não consegui abrir este vídeo. Tenta outro.» · «O vídeo tem mais de 15 segundos. Escolhe um mais curto.» · «Não consegui arrancar a medição neste telemóvel.» · «Estás longe demais. Aproxima o telemóvel.» · «Não contei nenhuma repetição. Faz 3 a 5.» · «Medi o movimento, mas nada ficou claro. Filma outra vez, de lado.»
