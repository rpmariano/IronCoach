/* «Como se faz»: a explicação curta de cada exercício (specs/como-se-faz-exercicio.md).

   Só texto, sem pedidos de rede e sem IA. Os textos são nossos; a técnica de
   cada um foi confirmada na fonte que está em specs/como-se-faz-textos.md, e
   só mudam com a aprovação do Rui. Regras: 3 ou 4 passos curtos, por tu, no
   imperativo; só execução, sem cargas, promessas nem conselhos sobre dor.

   Por exercício:
   - `name`: o nome que se mostra.
   - `aliases`: os outros nomes por que é conhecido (Carol, Armário, Hevy).
   - `muscles`: as camadas de public/carol-anatomia (`anatomia_<chave>.webp`).
   - `lado`: a metade da imagem onde se vê o músculo principal: 'frente'
     (à esquerda) ou 'costas' (à direita).
   - `trabalha` (só em alguns): o que se escreve em «Trabalha» em vez dos nomes
     das camadas, quando eles enganam (o tibial acende a camada dos gémeos).
   - `steps` e `mistake`: como se faz e o erro mais comum. Num isométrico ou
     num exercício de um lado de cada vez, o último passo diz como contar.

   A procura é por igualdade (com as palavras de ligação), nunca por semelhança: antes nada do que a
   explicação de outro exercício. Um nome que serve a dois exercícios
   («Remada», «Gémeos», «Abertura com elástico») fica de fora de propósito.
   Um nome largo que mesmo assim abre uma explicação está em WIDE_NAMES. */

export const EXERCISE_GUIDE = [
  // ── Pernas e glúteos ──
  {
    id: 'agachamento',
    name: 'Agachamento',
    aliases: ['Agachamentos', 'Agachamento sem carga', 'Agachamento com halteres', 'Agachamento com peso do corpo', 'Squat', 'Bodyweight squat', 'Agachamento sem peso', 'Agachamento com peso corporal', 'Air squat', 'Dumbbell squat'],
    muscles: ['coxas', 'gluteos'],
    lado: 'frente',
    steps: [
      'Põe os pés à largura dos ombros, com as pontas um pouco para fora.',
      'Leva a anca para trás e dobra os joelhos, com o peito levantado.',
      'Desce até onde consegues manter as costas direitas e os calcanhares no chão.',
      'Empurra o chão com o pé todo e volta a subir.',
    ],
    mistake: 'Deixar os joelhos caírem para dentro ou levantar os calcanhares.',
  },
  {
    id: 'agachamento-barra',
    name: 'Agachamento com barra',
    aliases: ['Agachamento com barra atrás', 'Back squat', 'Barbell squat', 'Squat (Barbell)', 'Agachamento com barra nas costas', 'Barbell back squat'],
    muscles: ['coxas', 'gluteos', 'core'],
    lado: 'frente',
    steps: [
      'Apoia a barra na parte de cima das costas, nunca no pescoço, e agarra-a com firmeza.',
      'Dá um passo atrás, põe os pés à largura dos ombros e aperta a barriga.',
      'Leva a anca para trás e desce com as costas direitas e os joelhos na direção dos pés.',
      'Empurra o chão com o pé todo até ficares de pé.',
    ],
    mistake: 'Arredondar as costas ou inclinar demasiado o tronco para a frente.',
  },
  {
    id: 'agachamento-goblet',
    name: 'Agachamento goblet',
    aliases: ['Goblet squat', 'Goblet', 'Agachamento goblet com halter', 'Agachamento goblet com kettlebell', 'Goblet squat com halter', 'Goblet squat com kettlebell'],
    muscles: ['coxas', 'gluteos', 'core'],
    lado: 'frente',
    steps: [
      'Segura um halter ou um kettlebell junto ao peito, com as duas mãos.',
      'Põe os pés à largura dos ombros, com as pontas um pouco para fora.',
      'Desce com o peito levantado e os cotovelos virados para baixo.',
      'Empurra o chão com o pé todo e volta a subir.',
    ],
    mistake: 'Afastar o peso do peito e deixar o tronco cair para a frente.',
  },
  {
    id: 'agachamento-salto',
    name: 'Agachamento com salto',
    aliases: ['Agachamentos com salto', 'Jump squat', 'Squat jump', 'Agachamento saltado'],
    muscles: ['coxas', 'gluteos', 'gemeos'],
    lado: 'frente',
    steps: [
      'Põe os pés à largura da anca e desce como num agachamento curto.',
      'Salta para cima, a esticar as ancas, os joelhos e os tornozelos.',
      'Aterra com os dois pés ao mesmo tempo, sem barulho e com os joelhos dobrados.',
      'Equilibra-te antes do salto seguinte.',
    ],
    mistake: 'Aterrar com as pernas esticadas ou com os joelhos para dentro.',
  },
  {
    id: 'leg-press',
    name: 'Leg press',
    aliases: ['Prensa', 'Prensa de pernas', 'Prensa 45°', 'Leg press 45°', 'Leg press inclinada', 'Leg press horizontal', 'Leg Press (Machine)', 'Leg press na máquina', 'Leg press 45 graus', 'Leg press sentado', 'Prensa inclinada', 'Prensa horizontal', 'Prensa na máquina', 'Press de pernas', 'Seated leg press'],
    muscles: ['coxas', 'gluteos'],
    lado: 'frente',
    steps: [
      'Encosta bem as costas e a bacia ao banco e põe os pés na plataforma, à largura da anca.',
      'Dobra os joelhos devagar, até perto dos 90 graus.',
      'Empurra com o pé todo até quase esticares as pernas.',
      'Volta devagar, sem deixares o peso bater.',
    ],
    mistake: 'Levantar a bacia do banco no fundo ou trancar os joelhos em cima.',
  },
  {
    id: 'cadeira-extensora',
    name: 'Cadeira extensora',
    aliases: ['Extensora', 'Extensões de pernas', 'Extensão de pernas', 'Extensões de perna', 'Extensão de pernas na máquina', 'Leg extension', 'Leg extension (Machine)', 'Máquina extensora', 'Extensão de quadríceps na máquina'],
    muscles: ['coxas'],
    lado: 'frente',
    steps: [
      'Senta-te com as costas encostadas e os joelhos alinhados com o eixo da máquina.',
      'Põe o rolo mesmo acima dos pés.',
      'Estica as pernas devagar e para um instante em cima.',
      'Desce com controlo, sem deixares o peso bater.',
    ],
    mistake: 'Dar balanço para subir e deixar cair o peso na descida.',
  },
  {
    id: 'cadeira-flexora',
    name: 'Cadeira flexora',
    aliases: ['Flexora sentado', 'Flexora sentada', 'Leg curl sentado', 'Seated leg curl', 'Seated leg curl (Machine)', 'Leg curl', 'Leg curl sentado na máquina', 'Flexão de pernas sentado', 'Curl de pernas sentado', 'Curl femoral sentado', 'Seated hamstring curl'],
    muscles: ['coxas'],
    lado: 'costas',
    steps: [
      'Senta-te com as costas encostadas e os joelhos alinhados com o eixo da máquina.',
      'Põe os tornozelos em cima do rolo e ajusta o apoio às coxas.',
      'Dobra os joelhos e puxa o rolo para baixo do banco.',
      'Volta devagar até quase esticares as pernas.',
    ],
    mistake: 'Levantar a bacia do banco ou largar o peso de repente na volta.',
  },
  {
    id: 'peso-morto',
    name: 'Peso morto',
    aliases: ['Peso morto com barra', 'Peso morto convencional', 'Deadlift', 'Deadlift (Barbell)', 'Peso morto tradicional', 'Conventional deadlift', 'Barbell deadlift'],
    muscles: ['coxas', 'gluteos', 'costas', 'antebracos'],
    lado: 'costas',
    steps: [
      'Põe os pés à largura da anca, com a barra por cima do meio dos pés.',
      'Leva a anca para trás, dobra os joelhos e agarra a barra com as costas direitas.',
      'Empurra o chão e sobe a barra junto às pernas, com a anca e o peito a subir ao mesmo tempo.',
      'Desce pelo mesmo caminho, com a anca para trás.',
    ],
    mistake: 'Arredondar as costas ou deixar a barra afastar-se das pernas.',
  },
  {
    id: 'peso-morto-romeno',
    name: 'Peso morto romeno',
    aliases: ['Peso morto romeno com barra', 'Peso morto romeno com halteres', 'Romeno', 'Romanian deadlift', 'RDL', 'Romanian deadlift (Barbell)', 'Romanian deadlift (Dumbbell)', 'Barbell Romanian deadlift', 'Dumbbell Romanian deadlift'],
    muscles: ['coxas', 'gluteos', 'costas'],
    lado: 'costas',
    steps: [
      'Fica de pé com o peso à frente das coxas e os joelhos só um pouco dobrados.',
      'Leva a anca para trás e desce o peso junto às pernas, com as costas direitas.',
      'Para quando sentires a parte de trás das coxas a esticar.',
      'Leva a anca para a frente até voltares a ficar de pé.',
    ],
    mistake: 'Dobrar os joelhos como num agachamento, em vez de levar a anca para trás.',
  },
  {
    id: 'peso-morto-uma-perna',
    name: 'Peso morto a uma perna',
    aliases: ['Peso morto a uma perna sem carga', 'Peso morto a uma perna com halter', 'Peso morto a uma perna com halteres', 'Peso morto unilateral', 'Peso morto romeno a uma perna', 'Peso morto romeno unilateral', 'Single leg deadlift', 'Single leg Romanian deadlift', 'Peso morto com uma perna', 'Peso morto a uma perna com kettlebell', 'Peso morto romeno a uma perna sem carga', 'Peso morto romeno a uma perna com halter', 'Single leg RDL'],
    muscles: ['coxas', 'gluteos', 'core'],
    lado: 'costas',
    steps: [
      'Fica de pé numa perna, com o joelho um pouco dobrado.',
      'Inclina o tronco para a frente e leva a outra perna para trás, as duas partes ao mesmo tempo.',
      'Para quando o tronco e a perna estiverem quase paralelos ao chão, e volta a subir.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Rodar a anca para o lado, em vez de a manter virada para o chão.',
  },
  {
    id: 'ponte-gluteos',
    name: 'Ponte de glúteos',
    aliases: ['Ponte', 'Ponte de glúteo', 'Glute bridge', 'Elevação da anca no chão', 'Ponte de glúteos no chão', 'Ponte de glúteos sem carga'],
    muscles: ['gluteos', 'coxas', 'core'],
    lado: 'costas',
    steps: [
      'Deita-te de costas, com os joelhos dobrados e os pés no chão à largura da anca.',
      'Aperta a barriga e empurra o chão com os calcanhares.',
      'Sobe a anca até os ombros, a anca e os joelhos ficarem em linha.',
      'Aperta os glúteos um instante e desce devagar.',
    ],
    mistake: 'Subir demasiado e arquear a zona lombar.',
  },
  {
    id: 'ponte-gluteos-uma-perna',
    name: 'Ponte de glúteos a uma perna',
    aliases: ['Ponte a uma perna', 'Ponte unilateral', 'Ponte de glúteos unilateral', 'Single leg glute bridge', 'Ponte com uma perna', 'Ponte de glúteos com uma perna', 'Glute bridge a uma perna', 'Glute bridge unilateral', 'Single leg bridge'],
    muscles: ['gluteos', 'coxas', 'core'],
    lado: 'costas',
    steps: [
      'Deita-te de costas, com um pé no chão e a outra perna levantada.',
      'Empurra o chão com o calcanhar e sobe a anca até ficar em linha com o ombro e o joelho.',
      'Mantém os dois lados da anca à mesma altura e desce devagar.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Deixar cair o lado da perna que está no ar.',
  },
  {
    id: 'hip-thrust',
    name: 'Hip thrust',
    aliases: ['Hip thrust com barra', 'Hip thrust com halter', 'Hip thrust na máquina', 'Hip thrust sem carga', 'Elevação de anca no banco', 'Hip thrust (Barbell)', 'Hip thrust (Machine)', 'Hip thrust no banco', 'Barbell hip thrust'],
    muscles: ['gluteos', 'coxas'],
    lado: 'costas',
    steps: [
      'Apoia a parte de cima das costas no banco, com os pés no chão à largura da anca.',
      'Se usares peso, põe-no sobre a dobra da anca, com uma proteção.',
      'Empurra o chão com os calcanhares até o tronco ficar paralelo ao chão.',
      'Aperta os glúteos em cima e desce devagar.',
    ],
    mistake: 'Arquear a zona lombar em cima, em vez de acabar o movimento com os glúteos.',
  },
  {
    id: 'nordico-assistido',
    name: 'Nórdico assistido',
    aliases: ['Nórdico', 'Curl nórdico', 'Curl nórdico assistido', 'Nórdico com elástico', 'Nórdico assistido com elástico', 'Nordic curl', 'Nordic hamstring curl', 'Nordic curl assistido', 'Curl nórdico com elástico', 'Assisted Nordic curl', 'Nordic hamstring', 'Flexão nórdica'],
    muscles: ['coxas', 'gluteos'],
    lado: 'costas',
    steps: [
      'Ajoelha-te numa superfície macia, com os tornozelos bem presos.',
      'Desce o corpo para a frente devagar, direito dos joelhos à cabeça.',
      'Quando já não aguentares, trava com as mãos no chão; o elástico, se o usares, ajuda-te na descida.',
      'Empurra o chão com as mãos para voltares a subir.',
    ],
    mistake: 'Dobrar a anca, em vez de descer com o corpo todo em linha.',
  },
  {
    id: 'abdutora',
    name: 'Abdutora',
    aliases: ['Máquina abdutora', 'Cadeira abdutora', 'Abdutora na máquina', 'Abdução da anca na máquina', 'Abdutores na máquina', 'Hip abduction (Machine)', 'Máquina de abdutores', 'Máquina de abdução', 'Cadeira de abdutores'],
    muscles: ['gluteos'],
    lado: 'costas',
    steps: [
      'Senta-te com as costas encostadas e os apoios do lado de fora das coxas.',
      'Afasta os joelhos devagar, até onde consegues sem mexer o tronco.',
      'Para um instante e volta devagar, sem deixares o peso bater.',
    ],
    mistake: 'Dar balanço com o tronco para abrir mais.',
  },
  {
    id: 'adutora',
    name: 'Adutora',
    aliases: ['Máquina adutora', 'Cadeira adutora', 'Adutora na máquina', 'Adução da anca na máquina', 'Adutores na máquina', 'Hip adduction (Machine)', 'Máquina de adutores', 'Máquina de adução', 'Cadeira de adutores'],
    muscles: ['coxas'],
    lado: 'frente',
    steps: [
      'Senta-te com as costas encostadas e os apoios do lado de dentro das coxas.',
      'Junta os joelhos devagar e para um instante.',
      'Volta a abrir devagar, só até onde é confortável.',
    ],
    mistake: 'Deixar o peso abrir as pernas de repente na volta.',
  },
  {
    id: 'passo-lateral-elastico',
    name: 'Passo lateral com elástico',
    aliases: ['Passos laterais com elástico', 'Passo lateral com banda', 'Caminhada lateral com elástico', 'Lateral band walk', 'Caminhada lateral com banda', 'Passo lateral com mini band', 'Banded lateral walk'],
    muscles: ['gluteos', 'coxas'],
    lado: 'costas',
    steps: [
      'Põe o elástico à volta das pernas, acima dos joelhos ou nos tornozelos.',
      'Dobra um pouco os joelhos e a anca, com os pés à largura da anca.',
      'Dá um passo para o lado e segue com o outro pé, sem juntares os pés nem o elástico perder a tensão.',
      'Conta os passos para cada lado.',
    ],
    mistake: 'Balançar o tronco ou deixar os joelhos virarem para dentro.',
  },
  {
    id: 'clamshell',
    name: 'Clamshell',
    aliases: ['Clamshells', 'Concha', 'Clam', 'Clamshell com elástico', 'Clamshell sem elástico', 'Clamshell com banda', 'Concha com elástico'],
    muscles: ['gluteos'],
    lado: 'costas',
    steps: [
      'Deita-te de lado, com os joelhos dobrados e uma perna em cima da outra.',
      'Mantém os pés juntos e levanta o joelho de cima, sem rodar a anca.',
      'Para um instante e desce devagar.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Rodar a bacia para trás para conseguir abrir mais.',
  },
  {
    id: 'bulgaro',
    name: 'Búlgaro',
    aliases: ['Agachamento búlgaro', 'Búlgaro sem carga', 'Búlgaro com halteres', 'Agachamento búlgaro com halteres', 'Agachamento búlgaro sem carga', 'Bulgarian split squat', 'Split squat búlgaro', 'Afundo búlgaro', 'Lunge búlgaro', 'Bulgarian squat', 'Bulgarian split squat (Dumbbell)'],
    muscles: ['coxas', 'gluteos'],
    lado: 'frente',
    steps: [
      'Apoia o peito do pé de trás num banco e põe o outro pé bem à frente.',
      'Desce a direito até a coxa da frente ficar quase paralela ao chão.',
      'Empurra o chão com o pé da frente e volta a subir.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Pôr o pé da frente demasiado perto do banco e levantar o calcanhar.',
  },
  {
    id: 'lunges',
    name: 'Lunges',
    aliases: ['Lunge', 'Lunges à frente', 'Lunge à frente', 'Lunges para a frente', 'Lunges sem carga', 'Lunges com halteres', 'Afundos', 'Afundos com halteres', 'Forward lunge', 'Lunges sem carga nas mãos', 'Lunge frontal', 'Afundos à frente', 'Afundos sem carga', 'Avanços', 'Avanços com halteres', 'Dumbbell lunge'],
    muscles: ['coxas', 'gluteos'],
    lado: 'frente',
    steps: [
      'Fica de pé e dá um passo grande em frente.',
      'Desce a direito até a coxa da frente ficar quase paralela ao chão.',
      'Empurra o chão com o pé da frente e volta à posição inicial.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Dar um passo curto e deixar o joelho da frente cair para dentro.',
  },
  {
    id: 'lunges-atras',
    name: 'Lunges para trás',
    aliases: ['Lunge para trás', 'Lunges atrás', 'Lunge invertido', 'Lunges invertidos', 'Afundos para trás', 'Lunges para trás com halteres', 'Reverse lunge', 'Lunges para trás sem carga', 'Afundos atrás', 'Afundos invertidos', 'Avanços para trás'],
    muscles: ['coxas', 'gluteos'],
    lado: 'frente',
    steps: [
      'Fica de pé e dá um passo grande para trás, com a ponta do pé no chão.',
      'Desce a direito até o joelho de trás quase tocar no chão.',
      'Empurra o chão com o pé da frente e volta à posição inicial.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Inclinar o tronco para a frente e empurrar com a perna de trás.',
  },
  {
    id: 'step-up',
    name: 'Step-up',
    aliases: ['Step ups', 'Step-up sem carga', 'Step-up com halteres', 'Subida ao banco', 'Subidas ao banco', 'Subida à caixa', 'Subidas à caixa', 'Subidas para o banco', 'Subidas para a caixa', 'Step-up sem carga nas mãos', 'Step-up no banco', 'Step-up na caixa', 'Subidas ao step', 'Dumbbell step-up'],
    muscles: ['coxas', 'gluteos'],
    lado: 'frente',
    steps: [
      'Põe o pé todo em cima de um banco ou de uma caixa estável.',
      'Sobe com a força dessa perna, com o tronco direito.',
      'Desce devagar, com o mesmo pé ainda em cima.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Dar impulso com o pé que está no chão, em vez de subir com a perna de cima.',
  },
  {
    id: 'saltos-caixa',
    name: 'Saltos à caixa',
    aliases: ['Salto à caixa', 'Saltos à caixa baixa', 'Saltos para a caixa', 'Box jump', 'Box jumps', 'Saltos para cima da caixa'],
    muscles: ['coxas', 'gluteos', 'gemeos'],
    lado: 'frente',
    steps: [
      'Fica de frente para uma caixa estável, com os pés à largura da anca.',
      'Dobra os joelhos, leva os braços atrás e salta para cima da caixa.',
      'Aterra com os dois pés inteiros na caixa, sem barulho e com os joelhos dobrados.',
      'Endireita-te e desce um pé de cada vez.',
    ],
    mistake: 'Escolher uma caixa tão alta que obrigue a aterrar com o corpo encolhido.',
  },
  {
    id: 'skipping',
    name: 'Skipping',
    aliases: ['Skipping alto', 'Joelhos altos', 'High knees', 'Corrida com joelhos altos'],
    muscles: ['coxas', 'gemeos', 'core'],
    lado: 'frente',
    steps: [
      'Fica de pé, com o tronco direito e os braços como na corrida.',
      'Levanta um joelho até perto da altura da anca e troca depressa de perna.',
      'Apoia a parte da frente do pé debaixo do corpo, com passos leves.',
    ],
    mistake: 'Inclinar o tronco para trás para conseguir levantar mais os joelhos.',
  },
  {
    id: 'saltos-pes-juntos',
    name: 'Saltos a pés juntos',
    aliases: ['Salto a pés juntos', 'Saltos de pés juntos', 'Saltos com os pés juntos'],
    muscles: ['coxas', 'gluteos', 'gemeos'],
    lado: 'frente',
    steps: [
      'Fica de pé, com os pés juntos ou quase, e dobra um pouco os joelhos.',
      'Salta com os dois pés ao mesmo tempo, com a ajuda dos braços.',
      'Aterra com os dois pés, sem barulho e com os joelhos dobrados.',
      'Equilibra-te antes do salto seguinte.',
    ],
    mistake: 'Aterrar com as pernas esticadas ou com um pé antes do outro.',
  },
  {
    id: 'elevacao-gemeos',
    name: 'Elevação de gémeos',
    aliases: ['Elevações de gémeos', 'Elevação de gémeos em pé', 'Gémeos em pé', 'Elevação de gémeos com halteres', 'Elevação de calcanhares', 'Elevação na ponta dos pés', 'Elevação em pontas dos pés', 'Calf raise', 'Standing calf raise', 'Gémeos de pé', 'Elevação de gémeos de pé', 'Elevação de gémeos sem carga', 'Standing calf raise (Dumbbell)'],
    muscles: ['gemeos'],
    lado: 'costas',
    steps: [
      'Fica de pé, com os pés à largura da anca e uma mão apoiada na parede.',
      'Sobe os calcanhares o mais que conseguires, com os joelhos esticados.',
      'Para um instante em cima e desce devagar.',
    ],
    mistake: 'Fazer repetições curtas e rápidas, sem subir nem descer até ao fim.',
  },
  {
    id: 'gemeos-maquina',
    name: 'Gémeos na máquina',
    aliases: ['Elevação de gémeos na máquina', 'Gémeos em pé na máquina', 'Standing calf raise (Machine)', 'Gémeos de pé na máquina', 'Elevação de gémeos em pé na máquina', 'Elevação de gémeos de pé na máquina'],
    muscles: ['gemeos'],
    lado: 'costas',
    steps: [
      'Encosta os ombros aos apoios e põe só a parte da frente dos pés no degrau.',
      'Deixa os calcanhares descerem devagar abaixo do degrau.',
      'Sobe o mais que conseguires, com os joelhos esticados, e para um instante.',
    ],
    mistake: 'Dobrar os joelhos ou dar balanço para subir.',
  },
  {
    id: 'soleo-sentado',
    name: 'Sóleo sentado',
    aliases: ['Sóleo na máquina', 'Gémeos sentado', 'Gémeos sentados', 'Elevação de gémeos sentado', 'Elevação de sóleo sentado', 'Seated calf raise', 'Seated calf raise (Machine)', 'Sóleo sentado na máquina', 'Gémeos sentado na máquina', 'Elevação de gémeos sentado na máquina', 'Elevação de calcanhares sentado', 'Calf raise sentado'],
    muscles: ['gemeos'],
    lado: 'costas',
    trabalha: 'sóleo',
    steps: [
      'Senta-te com os joelhos a 90 graus e a parte da frente dos pés no apoio.',
      'Põe o peso sobre as coxas, perto dos joelhos.',
      'Desce os calcanhares devagar, sobe o mais que conseguires e para um instante.',
    ],
    mistake: 'Dar balanço no fundo, em vez de subir com controlo.',
  },
  {
    id: 'tibial-anterior',
    name: 'Tibial anterior',
    aliases: ['Tibial', 'Elevação do tibial anterior', 'Tibial anterior na parede', 'Tibialis raise', 'Elevação do tibial', 'Tibial na parede', 'Tibialis anterior raise'],
    muscles: ['gemeos'],
    lado: 'frente',
    trabalha: 'frente da perna',
    steps: [
      'Encosta as costas à parede, com os pés um pouco à frente e as pernas esticadas.',
      'Levanta as pontas dos pés em direção às canelas, com os calcanhares no chão.',
      'Para um instante e desce devagar.',
    ],
    mistake: 'Dobrar os joelhos ou deixar cair as pontas dos pés de repente.',
  },
  {
    id: 'wall-sit',
    name: 'Wall sit',
    aliases: ['Cadeirinha', 'Agachamento na parede', 'Agachamento isométrico na parede', 'Cadeira na parede', 'Cadeirinha na parede'],
    muscles: ['coxas', 'gluteos'],
    lado: 'frente',
    steps: [
      'Encosta as costas à parede e afasta os pés dela.',
      'Escorrega até as coxas ficarem paralelas ao chão e os joelhos a 90 graus.',
      'Aguenta a posição, com o pé todo no chão, e respira normalmente.',
      'Conta os segundos em que aguentas a posição.',
    ],
    mistake: 'Apoiar as mãos nas coxas para aliviar.',
  },
  {
    id: 'kettlebell-swing',
    name: 'Kettlebell swing',
    aliases: ['Kettlebell swings', 'Swing com kettlebell', 'Swing', 'Balanço com kettlebell', 'KB swing', 'Kettlebell swing a duas mãos'],
    muscles: ['gluteos', 'coxas', 'core'],
    lado: 'costas',
    steps: [
      'Afasta os pés, leva a anca para trás e agarra o kettlebell com as costas direitas.',
      'Leva-o para trás, entre as pernas, com os braços esticados.',
      'Estica a anca com força e deixa o kettlebell subir até à altura do peito.',
      'Deixa-o descer e leva outra vez a anca para trás.',
    ],
    mistake: 'Levantar o peso com os braços, em vez de o empurrar com a anca.',
  },
  // ── Core ──
  {
    id: 'copenhagen-plank',
    name: 'Copenhagen plank',
    aliases: ['Prancha copenhagen', 'Prancha Copenhaga', 'Copenhagen'],
    muscles: ['coxas', 'core'],
    lado: 'frente',
    steps: [
      'Deita-te de lado, com o antebraço no chão e a perna de cima apoiada num banco.',
      'Sobe a anca até o corpo ficar em linha e segura a perna de baixo no ar.',
      'Aguenta a posição, sem deixar cair a anca, e respira normalmente.',
      'Conta os segundos de cada lado.',
    ],
    mistake: 'Deixar cair a anca ou rodar o tronco para a frente.',
  },
  {
    id: 'dead-bug',
    name: 'Dead bug',
    aliases: ['Dead bugs', 'Deadbug', 'Inseto morto'],
    muscles: ['core'],
    lado: 'frente',
    steps: [
      'Deita-te de costas, com os braços para o teto e os joelhos dobrados por cima da anca.',
      'Aperta a barriga e mantém a zona lombar encostada ao chão.',
      'Estica devagar um braço para trás e a perna contrária para a frente.',
      'Volta ao centro, troca de lado e conta as repetições de cada lado.',
    ],
    mistake: 'Deixar a zona lombar levantar-se do chão quando a perna desce.',
  },
  {
    id: 'hollow-hold',
    name: 'Hollow hold',
    aliases: ['Hollow body hold', 'Hollow body', 'Hollow'],
    muscles: ['core'],
    lado: 'frente',
    steps: [
      'Deita-te de costas e encosta a zona lombar ao chão.',
      'Levanta um pouco os ombros e as pernas, com os braços esticados para trás.',
      'Aguenta a posição e respira; se a zona lombar se levantar, sobe mais as pernas ou dobra os joelhos.',
      'Conta os segundos em que aguentas a posição.',
    ],
    mistake: 'Descer demasiado as pernas e deixar a zona lombar arquear.',
  },
  {
    id: 'pallof-press',
    name: 'Pallof press',
    aliases: ['Press Pallof', 'Pallof', 'Pallof press com elástico', 'Pallof press na polia', 'Press Pallof com elástico', 'Press Pallof na polia', 'Pallof press com banda', 'Pallof press (Cable)', 'Pallof com elástico', 'Pallof na polia'],
    muscles: ['core'],
    lado: 'frente',
    steps: [
      'Fica de lado para a polia ou para o elástico, com as mãos juntas ao peito.',
      'Dobra um pouco os joelhos e aperta a barriga.',
      'Estica os braços em frente, sem deixar o tronco rodar, e volta ao peito devagar.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Deixar o tronco ou a anca rodar para o lado da polia.',
  },
  {
    id: 'pallof-hold',
    name: 'Pallof hold',
    aliases: ['Pallof isométrico', 'Pallof press isométrico', 'Pallof hold com elástico', 'Pallof hold na polia'],
    muscles: ['core'],
    lado: 'frente',
    steps: [
      'Fica de lado para a polia ou para o elástico, com as mãos juntas ao peito.',
      'Dobra um pouco os joelhos, aperta a barriga e estica os braços em frente.',
      'Aguenta a posição, sem deixar o tronco rodar, e respira normalmente.',
      'Conta os segundos de cada lado.',
    ],
    mistake: 'Deixar os braços fugirem para o lado da polia.',
  },
  {
    id: 'prancha',
    name: 'Prancha',
    aliases: ['Prancha frontal', 'Prancha abdominal', 'Prancha nos antebraços', 'Plank', 'Front plank', 'Prancha isométrica', 'Prancha de antebraços', 'Prancha ventral', 'Forearm plank'],
    muscles: ['core', 'ombros'],
    lado: 'frente',
    steps: [
      'Apoia os antebraços no chão, com os cotovelos debaixo dos ombros.',
      'Estica as pernas e levanta o corpo, em linha da cabeça aos calcanhares.',
      'Aperta a barriga e os glúteos e respira normalmente.',
      'Conta os segundos em que aguentas a posição.',
    ],
    mistake: 'Deixar cair a anca ou levantá-la demasiado.',
  },
  {
    id: 'prancha-joelhos',
    name: 'Prancha com joelhos apoiados',
    aliases: ['Prancha de joelhos', 'Prancha com os joelhos no chão', 'Prancha nos joelhos', 'Knee plank', 'Prancha com apoio de joelhos', 'Prancha apoiada nos joelhos'],
    muscles: ['core', 'ombros'],
    lado: 'frente',
    steps: [
      'Apoia os antebraços e os joelhos no chão, com os cotovelos debaixo dos ombros.',
      'Avança a anca até o corpo ficar em linha da cabeça aos joelhos.',
      'Aperta a barriga e os glúteos e respira normalmente.',
      'Conta os segundos em que aguentas a posição.',
    ],
    mistake: 'Ficar com a anca para trás, por cima dos joelhos.',
  },
  {
    id: 'prancha-lateral',
    name: 'Prancha lateral',
    aliases: ['Pranchas laterais', 'Side plank', 'Prancha lateral isométrica'],
    muscles: ['core', 'ombros'],
    lado: 'frente',
    steps: [
      'Deita-te de lado, com o cotovelo debaixo do ombro e as pernas esticadas.',
      'Sobe a anca até o corpo ficar em linha da cabeça aos pés.',
      'Aperta a barriga e respira normalmente.',
      'Conta os segundos de cada lado.',
    ],
    mistake: 'Deixar cair a anca ou rodar o ombro para a frente.',
  },
  {
    id: 'prancha-toque-ombros',
    name: 'Prancha com toque nos ombros',
    aliases: ['Prancha com toques nos ombros', 'Toque nos ombros em prancha', 'Shoulder taps', 'Plank shoulder taps', 'Prancha com toque de ombros', 'Prancha alta com toque nos ombros'],
    muscles: ['core', 'ombros'],
    lado: 'frente',
    steps: [
      'Põe-te em prancha com os braços esticados e afasta um pouco os pés.',
      'Levanta uma mão e toca no ombro contrário, sem mexer a anca.',
      'Volta a pôr a mão no chão e troca de braço.',
      'Conta os toques de cada lado.',
    ],
    mistake: 'Balançar a anca de um lado para o outro a cada toque.',
  },
  {
    id: 'bird-dog',
    name: 'Bird dog',
    aliases: ['Bird dogs', 'Birddog'],
    muscles: ['core', 'gluteos'],
    lado: 'costas',
    steps: [
      'Põe as mãos debaixo dos ombros e os joelhos debaixo da anca.',
      'Aperta a barriga e estica um braço em frente e a perna contrária para trás.',
      'Para um instante, com a anca virada para o chão, e volta devagar.',
      'Troca de lado e conta as repetições de cada lado.',
    ],
    mistake: 'Levantar demasiado a perna e arquear a zona lombar.',
  },
  {
    id: 'superman',
    name: 'Superman',
    aliases: ['Supermans', 'Super-homem'],
    muscles: ['costas', 'gluteos'],
    lado: 'costas',
    steps: [
      'Deita-te de barriga para baixo, com os braços esticados à frente.',
      'Levanta ao mesmo tempo os braços e as pernas, só um pouco.',
      'Para um instante, a olhar para o chão, e desce devagar.',
    ],
    mistake: 'Levantar a cabeça e subir demasiado, com um esticão.',
  },
  {
    id: 'mountain-climbers',
    name: 'Mountain climbers',
    aliases: ['Mountain climber', 'Escalador', 'Escaladores', 'Alpinista'],
    muscles: ['core', 'ombros', 'coxas'],
    lado: 'frente',
    steps: [
      'Põe-te em prancha, com os braços esticados e as mãos debaixo dos ombros.',
      'Leva um joelho em direção ao peito.',
      'Troca de perna com um movimento rápido, sem levantar a anca.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Levantar a anca ou deixar as mãos ficarem à frente dos ombros.',
  },
  {
    id: 'abdominais',
    name: 'Abdominais',
    aliases: ['Abdominal', 'Abdominais no chão', 'Crunch', 'Crunches', 'Abdominal crunch', 'Crunch abdominal'],
    muscles: ['core'],
    lado: 'frente',
    steps: [
      'Deita-te de costas, com os joelhos dobrados e os pés no chão.',
      'Põe as mãos ao lado da cabeça, com os cotovelos abertos.',
      'Aperta a barriga e enrola o tronco até os ombros saírem do chão.',
      'Desce devagar.',
    ],
    mistake: 'Puxar o pescoço com as mãos.',
  },
  {
    id: 'elevacao-pernas-suspensao',
    name: 'Elevação de pernas em suspensão',
    aliases: ['Elevação de pernas em suspensão na barra', 'Elevações de pernas em suspensão', 'Elevação de pernas na barra', 'Hanging leg raise', 'Elevação de pernas suspenso', 'Elevação de pernas pendurado', 'Elevação de pernas pendurado na barra'],
    muscles: ['core', 'antebracos'],
    lado: 'frente',
    steps: [
      'Pendura-te na barra, com os braços esticados e os ombros firmes.',
      'Aperta a barriga e sobe as pernas à frente, sem dar balanço.',
      'Sobe até onde consegues com controlo; se precisares, dobra os joelhos.',
      'Desce devagar até as pernas ficarem outra vez na vertical.',
    ],
    mistake: 'Balançar o corpo para levar as pernas para cima.',
  },
  // ── Tronco ──
  {
    id: 'supino-barra',
    name: 'Supino com barra',
    aliases: ['Supino', 'Supino reto', 'Supino reto com barra', 'Supino plano', 'Supino plano com barra', 'Supino (barra)', 'Bench press', 'Bench press (Barbell)', 'Supino horizontal', 'Supino horizontal com barra', 'Barbell bench press', 'Flat bench press', 'Flat barbell bench press'],
    muscles: ['peito', 'triceps', 'ombros'],
    lado: 'frente',
    steps: [
      'Deita-te no banco, com os pés no chão e as omoplatas juntas.',
      'Agarra a barra com as mãos um pouco mais abertas do que os ombros.',
      'Desce a barra devagar até ao meio do peito, com os antebraços na vertical.',
      'Empurra até esticares os braços.',
    ],
    mistake: 'Abrir demasiado os cotovelos ou fazer a barra ressaltar no peito.',
  },
  {
    id: 'supino-halteres',
    name: 'Supino com halteres',
    aliases: ['Supino reto com halteres', 'Supino plano com halteres', 'Supino (halteres)', 'Bench press (Dumbbell)', 'Dumbbell bench press', 'Supino horizontal com halteres', 'Flat dumbbell bench press'],
    muscles: ['peito', 'triceps', 'ombros'],
    lado: 'frente',
    steps: [
      'Deita-te no banco, com os pés no chão e os halteres por cima do peito.',
      'Junta as omoplatas e desce os halteres devagar, para os lados do peito.',
      'Empurra para cima até esticares os braços, sem os halteres baterem.',
    ],
    mistake: 'Descer um halter mais do que o outro ou perder o apoio das omoplatas.',
  },
  {
    id: 'chest-press',
    name: 'Chest press',
    aliases: ['Chest press na máquina', 'Press de peito na máquina', 'Press de peito', 'Supino na máquina', 'Chest press (Machine)', 'Chest press sentado', 'Supino sentado na máquina', 'Machine chest press', 'Seated chest press'],
    muscles: ['peito', 'triceps', 'ombros'],
    lado: 'frente',
    steps: [
      'Ajusta o banco até as pegas ficarem à altura do meio do peito.',
      'Encosta as costas e agarra as pegas com os pulsos direitos.',
      'Empurra em frente até quase esticares os braços.',
      'Volta devagar, sem deixares o peso bater.',
    ],
    mistake: 'Encolher os ombros ou descolar as costas do banco para empurrar.',
  },
  {
    id: 'flexoes',
    name: 'Flexões',
    aliases: ['Flexão', 'Flexões de braços', 'Flexão de braços', 'Push-up', 'Push-ups', 'Flexões no chão', 'Flexões de peito', 'Press-up'],
    muscles: ['peito', 'triceps', 'ombros', 'core'],
    lado: 'frente',
    steps: [
      'Põe as mãos no chão, um pouco mais abertas do que os ombros, e estica as pernas.',
      'Aperta a barriga e os glúteos, com o corpo em linha da cabeça aos pés.',
      'Desce até o peito ficar perto do chão.',
      'Empurra o chão até esticares os braços.',
    ],
    mistake: 'Deixar cair a anca ou levantá-la durante o movimento.',
  },
  {
    id: 'flexoes-joelhos',
    name: 'Flexões com joelhos apoiados',
    aliases: ['Flexões com os joelhos no chão', 'Knee push-up', 'Flexões de braços com os joelhos no chão', 'Flexões com joelhos apoiados no chão', 'Flexões apoiadas nos joelhos', 'Kneeling push-up'],
    muscles: ['peito', 'triceps', 'ombros', 'core'],
    lado: 'frente',
    steps: [
      'Apoia os joelhos no chão e põe as mãos um pouco mais abertas do que os ombros.',
      'Avança o corpo até ficar em linha da cabeça aos joelhos.',
      'Desce até o peito ficar perto do chão.',
      'Empurra o chão até esticares os braços.',
    ],
    mistake: 'Dobrar a anca e descer só com a cabeça e os ombros.',
  },
  {
    id: 'remada-sentada',
    name: 'Remada sentada',
    aliases: ['Remada baixa', 'Remada sentada na polia', 'Remada sentada na máquina', 'Remada na polia baixa', 'Seated row', 'Seated cable row', 'Remada baixa na polia', 'Remo sentado', 'Remo sentado na polia', 'Remo sentado na máquina', 'Remo baixo', 'Remo na polia baixa', 'Seated row (Machine)', 'Cable row'],
    muscles: ['costas', 'biceps'],
    lado: 'costas',
    steps: [
      'Senta-te com as costas direitas, os pés apoiados e os braços esticados.',
      'Junta as omoplatas e puxa a pega para a barriga, com os cotovelos junto ao corpo.',
      'Para um instante e volta devagar até esticares os braços.',
    ],
    mistake: 'Balançar o tronco para trás para puxar o peso.',
  },
  {
    id: 'remada-halter',
    name: 'Remada com halter',
    aliases: ['Remada com halteres', 'Remada unilateral', 'Remada unilateral com halter', 'Remada com halter a um braço', 'Remada a um braço', 'Dumbbell row', 'Single arm row', 'Remada com um braço', 'Remada serrote', 'Remo com halter', 'Remo com halteres', 'Remo com halter a um braço', 'Remo unilateral', 'Remo unilateral com halter', 'Remo a um braço', 'Remo com um braço', 'One arm row', 'One arm dumbbell row', 'Single arm dumbbell row'],
    muscles: ['costas', 'biceps'],
    lado: 'costas',
    steps: [
      'Apoia uma mão e o joelho do mesmo lado num banco, com as costas direitas.',
      'Deixa o halter pendurado, com o outro braço esticado.',
      'Puxa o cotovelo para trás, junto ao corpo, e desce devagar.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Rodar o tronco para conseguir subir o halter.',
  },
  {
    id: 'puxada-frente',
    name: 'Puxada à frente',
    aliases: ['Puxada', 'Puxada alta', 'Puxada na polia alta', 'Puxada na polia', 'Lat pulldown', 'Lat pulldown (Cable)', 'Lat pulldown (Machine)', 'Puxada frontal', 'Puxada alta à frente', 'Puxada à frente na polia', 'Puxada à frente na polia alta', 'Lat pull-down', 'Pulldown'],
    muscles: ['costas', 'biceps'],
    lado: 'costas',
    steps: [
      'Senta-te com as coxas presas debaixo do apoio e agarra a barra.',
      'Inclina o tronco só um pouco para trás e baixa os ombros.',
      'Puxa a barra para a parte de cima do peito, com os cotovelos para baixo.',
      'Volta devagar até esticares os braços.',
    ],
    mistake: 'Balançar o tronco para trás ou puxar a barra para trás do pescoço.',
  },
  {
    id: 'elevacoes-barra',
    name: 'Elevações na barra',
    aliases: ['Elevações', 'Elevações na barra fixa', 'Pull-up', 'Pull-ups'],
    muscles: ['costas', 'biceps', 'antebracos'],
    lado: 'costas',
    steps: [
      'Pendura-te na barra, com as palmas para a frente e os braços esticados.',
      'Aperta a barriga e baixa os ombros.',
      'Puxa os cotovelos para baixo até o queixo passar a barra.',
      'Desce devagar até esticares os braços.',
    ],
    mistake: 'Dar balanço com as pernas ou ficar a meio da descida.',
  },
  {
    id: 'elevacoes-assistidas',
    name: 'Elevações assistidas',
    aliases: ['Elevações assistidas na máquina', 'Elevações assistidas com elástico', 'Elevações com elástico', 'Elevações na barra assistidas', 'Assisted pull-up', 'Pull-up (Assisted)', 'Pull-up assistido', 'Band assisted pull-up'],
    muscles: ['costas', 'biceps', 'antebracos'],
    lado: 'costas',
    steps: [
      'Agarra a barra e apoia os joelhos na almofada da máquina ou no elástico.',
      'Começa com os braços esticados e baixa os ombros.',
      'Puxa os cotovelos para baixo até o queixo ficar à altura da barra.',
      'Desce devagar até esticares os braços.',
    ],
    mistake: 'Deixar a máquina ou o elástico fazer a subida toda.',
  },
  {
    id: 'pull-over',
    name: 'Pull-over',
    aliases: ['Pullover', 'Pull-over com halter', 'Pullover com halter', 'Dumbbell pullover', 'Pullover (Dumbbell)', 'Dumbbell pull-over'],
    muscles: ['costas', 'peito'],
    lado: 'costas',
    steps: [
      'Deita-te no banco e segura um halter com as duas mãos por cima do peito.',
      'Dobra um pouco os cotovelos e aperta a barriga.',
      'Leva o halter para trás da cabeça, devagar, até os braços ficarem em linha com o tronco.',
      'Volta pelo mesmo caminho.',
    ],
    mistake: 'Arquear a zona lombar quando o halter vai para trás.',
  },
  {
    id: 'press-ombros',
    name: 'Press de ombros',
    aliases: ['Press de ombro', 'Press de ombros com halteres', 'Press de ombros sentado', 'Press de ombros na máquina', 'Desenvolvimento de ombros', 'Shoulder press', 'Shoulder press (Dumbbell)', 'Shoulder press (Machine)', 'Press de ombros sentado com halteres', 'Press de ombros com halteres sentado', 'Desenvolvimento com halteres', 'Desenvolvimento de ombros com halteres', 'Shoulder press com halteres', 'Shoulder press na máquina', 'Dumbbell shoulder press', 'Machine shoulder press', 'Seated shoulder press'],
    muscles: ['ombros', 'triceps'],
    lado: 'frente',
    steps: [
      'Começa com as mãos à altura dos ombros e os pulsos direitos.',
      'Aperta a barriga e mantém as costas direitas.',
      'Empurra para cima até quase esticares os braços.',
      'Desce devagar até à altura dos ombros.',
    ],
    mistake: 'Arquear a zona lombar para empurrar o peso.',
  },
  {
    id: 'elevacoes-laterais',
    name: 'Elevações laterais',
    aliases: ['Elevação lateral', 'Elevações laterais com halteres', 'Elevação lateral com halteres', 'Lateral raise', 'Lateral raise (Dumbbell)', 'Elevações laterais de ombros', 'Dumbbell lateral raise', 'Side lateral raise'],
    muscles: ['ombros'],
    lado: 'frente',
    steps: [
      'Fica de pé, com os halteres ao lado do corpo e os cotovelos um pouco dobrados.',
      'Sobe os braços para os lados até à altura dos ombros.',
      'Para um instante e desce devagar.',
    ],
    mistake: 'Dar balanço com o tronco ou encolher os ombros para subir.',
  },
  {
    id: 'face-pull',
    name: 'Face pull',
    aliases: ['Face pulls', 'Face pull na polia', 'Face pull com elástico', 'Face pull (Cable)', 'Face pull com corda', 'Face pull na polia com corda', 'Face pull com banda'],
    muscles: ['ombros', 'costas'],
    lado: 'costas',
    steps: [
      'Põe a corda ou o elástico à altura da cara e agarra uma ponta em cada mão.',
      'Dá um passo atrás e estica os braços.',
      'Puxa para a cara, com os cotovelos para fora, e afasta as mãos.',
      'Junta as omoplatas um instante e volta devagar.',
    ],
    mistake: 'Inclinar o tronco para trás para puxar.',
  },
  {
    id: 'curl-biceps',
    name: 'Curl de bíceps',
    aliases: ['Curl de bíceps com halteres', 'Curl de bíceps com barra', 'Curl com halteres', 'Curl com barra', 'Biceps curl', 'Bicep curl', 'Bicep curl (Dumbbell)', 'Bicep curl (Barbell)', 'Curl de bíceps em pé', 'Curl de bíceps alternado', 'Dumbbell curl', 'Barbell curl', 'Dumbbell biceps curl', 'Barbell biceps curl'],
    muscles: ['biceps', 'antebracos'],
    lado: 'frente',
    steps: [
      'Fica de pé, com os braços esticados e as palmas para a frente.',
      'Dobra os cotovelos e sobe o peso até perto dos ombros.',
      'Mantém os cotovelos junto ao corpo e desce devagar.',
    ],
    mistake: 'Balançar o tronco ou levar os cotovelos para a frente.',
  },
  {
    id: 'triceps-polia',
    name: 'Tríceps na polia',
    aliases: ['Tríceps na polia alta', 'Tríceps na polia com corda', 'Tríceps com corda', 'Extensão de tríceps na polia', 'Triceps pushdown', 'Triceps pressdown', 'Triceps pushdown (Cable)', 'Tríceps na polia com barra', 'Extensão de tríceps na polia alta', 'Triceps push-down', 'Pushdown', 'Pushdown na polia', 'Triceps pushdown com corda', 'Rope pushdown', 'Cable pushdown'],
    muscles: ['triceps'],
    lado: 'costas',
    steps: [
      'Fica de frente para a polia alta e agarra a barra ou a corda.',
      'Põe os cotovelos junto ao corpo, dobrados.',
      'Empurra para baixo até esticares os braços e para um instante.',
      'Volta devagar, só com os antebraços a mexer.',
    ],
    mistake: 'Afastar os cotovelos do corpo ou empurrar com o peso do tronco.',
  },
  {
    id: 'fundos-paralelas',
    name: 'Fundos nas paralelas',
    aliases: ['Fundos', 'Fundos em paralelas', 'Dips', 'Triceps dip', 'Dips nas paralelas', 'Fundos de tríceps nas paralelas', 'Parallel bar dips'],
    muscles: ['triceps', 'peito', 'ombros'],
    lado: 'costas',
    steps: [
      'Apoia as mãos nas paralelas e segura o corpo com os braços esticados.',
      'Baixa os ombros e desce devagar, com os cotovelos a apontar para trás.',
      'Para quando a parte de cima dos braços ficar quase paralela ao chão.',
      'Empurra até esticares os braços.',
    ],
    mistake: 'Deixar os ombros subirem para as orelhas ou descer demasiado.',
  },
  {
    id: 'farmer-walk',
    name: 'Farmer walk',
    aliases: ['Farmer’s walk', 'Farmer carry', 'Farmer’s carry', 'Farmers walk', 'Farmers carry', 'Passeio do agricultor', 'Caminhada do agricultor', 'Farmer walk com halteres', 'Farmer walk com kettlebells'],
    muscles: ['antebracos', 'costas', 'core'],
    lado: 'frente',
    steps: [
      'Agarra um peso em cada mão e levanta-te com as costas direitas.',
      'Põe os ombros para trás e para baixo e aperta a barriga.',
      'Anda a direito, com passos curtos e controlados.',
      'Pousa os pesos com a anca para trás e as costas direitas.',
    ],
    mistake: 'Inclinar o tronco ou deixar os ombros caírem para a frente.',
  },
  {
    id: 'suspensao-barra',
    name: 'Suspensão na barra',
    aliases: ['Suspensão na barra fixa', 'Suspensão passiva na barra', 'Dead hang', 'Bar hang', 'Suspensão passiva', 'Dead hang na barra'],
    muscles: ['antebracos', 'costas', 'ombros'],
    lado: 'frente',
    steps: [
      'Agarra a barra com as duas mãos, à largura dos ombros, com o polegar à volta.',
      'Tira os pés do apoio devagar e fica com os braços esticados.',
      'Mantém o corpo quieto e respira normalmente.',
      'Conta os segundos em que aguentas a posição.',
    ],
    mistake: 'Saltar para a barra e ficar a balançar.',
  },
  // ── Mobilidade e prevenção ──
  {
    id: 'rotacao-externa-elastico',
    name: 'Rotação externa com elástico',
    aliases: ['Rotação externa do ombro com elástico', 'Rotação externa do ombro', 'Rotação externa de ombro com elástico', 'Rotadores do ombro', 'Rotadores do ombro com elástico', 'Rotação externa com banda', 'Rotação externa do ombro com banda'],
    muscles: ['ombros'],
    lado: 'costas',
    steps: [
      'Prende o elástico à altura do cotovelo e fica de lado para ele.',
      'Agarra-o com a mão de fora, com o cotovelo a 90 graus e encostado ao corpo.',
      'Roda o antebraço para fora, sem descolar o cotovelo, e volta devagar.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Afastar o cotovelo do corpo ou rodar o tronco.',
  },
  {
    id: 'ytw',
    name: 'Y-T-W',
    aliases: ['YTW', 'Y T W', 'Y-T-W no chão', 'Y-T-W deitado', 'YTW no chão', 'YTW deitado'],
    muscles: ['ombros', 'costas'],
    lado: 'costas',
    steps: [
      'Deita-te de barriga para baixo, a olhar para o chão.',
      'Levanta os braços em Y, depois em T e por fim em W, com os cotovelos dobrados.',
      'Em cada letra, junta as omoplatas, para um instante e desce devagar.',
      'As três letras seguidas contam uma repetição.',
    ],
    mistake: 'Encolher os ombros ou levantar o peito do chão.',
  },
  {
    id: 'mobilidade-90-90',
    name: '90/90',
    aliases: ['90/90 da anca', 'Anca 90/90', 'Mobilidade da anca 90/90', 'Rotação da anca 90/90', '90/90 hip switch', 'Mobilidade 90/90'],
    muscles: ['gluteos', 'coxas'],
    lado: 'costas',
    steps: [
      'Senta-te no chão, com uma perna dobrada à frente e a outra ao lado, as duas a 90 graus.',
      'Endireita o tronco, com as mãos no chão atrás de ti se precisares.',
      'Levanta os joelhos e roda-os devagar para o outro lado, com os calcanhares no chão.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Rodar depressa ou deixar o tronco cair para trás.',
  },
  {
    id: 'flexores-anca',
    name: 'Alongamento dos flexores da anca',
    aliases: ['Flexores da anca', 'Mobilidade dos flexores da anca', 'Alongamento de flexores da anca', 'Hip flexor stretch', 'Kneeling hip flexor stretch', 'Half kneeling hip flexor stretch'],
    muscles: ['coxas'],
    lado: 'frente',
    trabalha: 'flexores da anca',
    steps: [
      'Põe um joelho no chão e o outro pé à frente, com o joelho a 90 graus.',
      'Endireita o tronco, aperta a barriga e o glúteo da perna de trás.',
      'Avança a anca um pouco, até sentires a frente da coxa de trás a esticar.',
      'Aguenta a posição e conta os segundos de cada lado.',
    ],
    mistake: 'Arquear a zona lombar, em vez de avançar a anca.',
  },
  {
    id: 'abertura-anca-elastico',
    name: 'Abertura da anca com elástico',
    aliases: ['Abertura de anca com elástico', 'Abertura das ancas com elástico', 'Abdução da anca sentado com elástico', 'Abertura da anca com banda', 'Abdução da anca sentado com banda', 'Seated banded hip abduction'],
    muscles: ['gluteos'],
    lado: 'costas',
    steps: [
      'Senta-te num banco, com o elástico acima dos joelhos e os pés no chão.',
      'Endireita o tronco e afasta os joelhos contra o elástico.',
      'Para um instante e volta devagar, sem o elástico perder a tensão.',
    ],
    mistake: 'Deixar o elástico fechar os joelhos de repente.',
  },
  {
    id: 'mobilidade-tornozelo',
    name: 'Mobilidade do tornozelo',
    aliases: ['Mobilidade de tornozelo', 'Tornozelo', 'Mobilidade do tornozelo na parede', 'Joelho à parede', 'Mobilidade do tornozelo contra a parede', 'Knee to wall', 'Ankle mobility'],
    muscles: ['gemeos'],
    lado: 'costas',
    trabalha: 'tornozelo e gémeos',
    steps: [
      'Põe-te de frente para a parede, com um pé à frente e a poucos centímetros dela.',
      'Leva o joelho em direção à parede, na linha dos dedos do pé.',
      'Mantém o calcanhar no chão e volta devagar.',
      'Conta as repetições de cada lado.',
    ],
    mistake: 'Levantar o calcanhar para o joelho chegar à parede.',
  },
  // ── Cardio no ginásio ──
  {
    id: 'bicicleta',
    name: 'Bicicleta',
    aliases: ['Bicicleta estática', 'Bicicleta estacionária', 'Bicicleta de ginásio', 'Bicicleta fixa', 'Bicicleta indoor', 'Stationary bike', 'Exercise bike', 'Indoor bike'],
    muscles: ['cardio', 'coxas', 'gluteos', 'gemeos'],
    lado: 'frente',
    steps: [
      'Ajusta o selim: com o pedal em baixo, o joelho fica só um pouco dobrado.',
      'Apoia a parte da frente do pé no pedal.',
      'Pedala com um ritmo certo, com as costas direitas e os ombros soltos.',
    ],
    mistake: 'Pedalar com o selim baixo demais e os joelhos muito dobrados.',
  },
  {
    id: 'remo-ergometro',
    name: 'Remo',
    aliases: ['Remo ergómetro', 'Remo estático', 'Remo indoor', 'Máquina de remo', 'Rowing', 'Rowing machine', 'Remoergómetro', 'Ergómetro de remo', 'Máquina de remar', 'Rower', 'Indoor rowing'],
    muscles: ['cardio', 'coxas', 'gluteos', 'costas', 'biceps'],
    lado: 'frente',
    steps: [
      'Prende os pés, dobra os joelhos e agarra a pega com os braços esticados.',
      'Empurra primeiro com as pernas.',
      'Inclina depois o tronco um pouco para trás e puxa a pega para baixo do peito.',
      'Volta pela ordem inversa: braços, tronco e pernas.',
    ],
    mistake: 'Puxar com os braços antes de as pernas empurrarem.',
  },
  {
    id: 'passadeira',
    name: 'Passadeira',
    aliases: ['Corrida na passadeira', 'Passadeira rolante', 'Treadmill', 'Passadeira elétrica', 'Tapete rolante', 'Caminhada na passadeira', 'Treadmill running'],
    muscles: ['cardio', 'coxas', 'gluteos', 'gemeos'],
    lado: 'frente',
    steps: [
      'Prende o clipe de segurança e começa devagar.',
      'Fica a meio do tapete, a olhar em frente, com o tronco direito.',
      'Dá passos leves e deixa os braços acompanharem.',
      'Baixa a velocidade aos poucos antes de saíres.',
    ],
    mistake: 'Agarrar os apoios ou ir demasiado perto da frente.',
  },
  {
    id: 'eliptica',
    name: 'Elíptica',
    aliases: ['Crosstrainer', 'Cross trainer', 'Bicicleta elíptica', 'Máquina elíptica', 'Elliptical', 'Elliptical trainer', 'Elliptical machine'],
    muscles: ['cardio', 'coxas', 'gluteos', 'gemeos'],
    lado: 'frente',
    steps: [
      'Põe os pés inteiros nos pedais e agarra as pegas móveis.',
      'Endireita o tronco e olha em frente.',
      'Empurra e puxa as pegas ao ritmo das pernas, com um movimento contínuo.',
    ],
    mistake: 'Apoiar o peso do corpo nas pegas.',
  },
  {
    id: 'air-bike',
    name: 'Air bike',
    aliases: ['Airbike', 'Assault bike', 'Bicicleta de ar', 'Assault air bike', 'Fan bike', 'Echo bike'],
    muscles: ['cardio', 'coxas', 'gluteos', 'ombros', 'costas'],
    lado: 'frente',
    steps: [
      'Ajusta o selim: com o pedal em baixo, o joelho fica só um pouco dobrado.',
      'Senta-te com as costas direitas, os pés nos pedais e as mãos nas pegas.',
      'Pedala e, ao mesmo tempo, empurra e puxa as pegas com os braços.',
    ],
    mistake: 'Fazer tudo com as pernas e deixar os braços só acompanharem.',
  },
  {
    id: 'treno',
    name: 'Trenó',
    aliases: ['Empurrar o trenó', 'Trenó (empurrar)', 'Sled push'],
    muscles: ['coxas', 'gluteos', 'gemeos', 'core'],
    lado: 'frente',
    steps: [
      'Agarra as pegas e inclina o corpo todo para a frente, com as costas direitas.',
      'Aperta a barriga e mantém os braços firmes.',
      'Empurra o chão com a parte da frente dos pés, com passos curtos e fortes.',
    ],
    mistake: 'Levantar demasiado o tronco ou arredondar as costas.',
  },
];

/* As palavras de ligação, pelo que querem dizer: «na ponta dos pés» não é «das
   pontas dos pés», e «salto da caixa» não é «salto à caixa». */
const LINK = Object.create(null);
for (const [kind, list] of Object.entries({ de: 'de do da dos das', em: 'em no na nos nas num numa', a: 'a ao aos as', com: 'com', para: 'para' })) {
  for (const w of list.split(' ')) LINK[w] = kind;
}
const ARTICLES = new Set(['o', 'os', 'the']);
/* Antes do aparelho, a palavra de ligação não muda nada: «na», «à» ou «com a
   polia». A barra fica de fora: «elevações com barra» não são as da barra fixa. */
const EQUIPMENT = new Set(['maquina', 'polia', 'corda', 'halter', 'elastico', 'banda', 'kettlebell']);

/* «Búlgaro (cada perna)», «Prancha lateral por lado»: diz como contar. */
const COUNT_SUFFIX = / (?:cada|por) (lado|perna|braco)$/;

function singular(word) {
  if (word === 'ups') return 'up'; // step-ups, push-ups, pull-ups
  if (word.length <= 3 || word.endsWith('ss')) return word;
  if (word.endsWith('oes')) return `${word.slice(0, -3)}ao`;
  if (word.endsWith('ais')) return `${word.slice(0, -3)}al`;
  if (word.endsWith('res')) return word.slice(0, -2);
  return word.endsWith('s') ? word.slice(0, -1) : word;
}

/** O nome desmontado: as palavras (sem maiúsculas, acentos, hífenes nem
 *  parênteses), a ligação antes de cada uma e o «cada perna» do fim. */
function parse(name) {
  let text = typeof name !== 'string' ? '' : name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const each = text.match(COUNT_SUFFIX)?.[1] ?? null;
  text = text.replace(COUNT_SUFFIX, '');
  const words = [];
  const links = [];
  let link = '';
  for (const w of text.split(' ')) {
    if (!w || ARTICLES.has(w)) continue;
    if (LINK[w]) {
      link ||= LINK[w]; // «para a frente»: conta o «para»
      continue;
    }
    links.push(words.length && !EQUIPMENT.has(singular(w)) ? link : '');
    words.push(w);
    link = '';
  }
  return { text, each, words, links, key: words.map(singular).join(' ') };
}

/** As palavras do nome, no singular e sem as de ligação. Dois nomes com a mesma
 *  forma podem ser exercícios diferentes: quem decide é findExerciseGuide. */
export function normalizeExerciseName(name) {
  return parse(name).key;
}

/* Os nomes que servem a mais de uma versão do exercício: abrem a explicação de
   uma delas, e a app diz qual é (`versao`). */
const WIDE_NAMES = [
  'Supino', 'Supino reto', 'Supino plano', 'Supino horizontal', 'Bench press', 'Flat bench press', 'Press de peito',
  'Leg curl',
  'Fundos', 'Dips', 'Triceps dip',
  'Remada com halteres', 'Remada unilateral', 'Remada a um braço', 'Remada com um braço', 'Dumbbell row', 'Single arm row', 'One arm row',
  'Remo unilateral', 'Remo a um braço', 'Remo com um braço',
  'Puxada', 'Puxada alta', 'Puxada na polia', 'Puxada na polia alta', 'Pulldown',
  'Elevações', 'Rotação externa do ombro', 'Rotadores do ombro',
  'Agachamento com halteres', 'Dumbbell squat', 'Ponte', 'Hip thrust na máquina', 'Hip thrust (Machine)',
  'Nórdico', 'Curl nórdico', 'Nordic curl', 'Nordic hamstring curl', 'Nordic hamstring', 'Flexão nórdica',
  'Swing', 'Pallof', 'Pallof com elástico', 'Pallof na polia', 'Flexores da anca', 'Tornozelo',
];
const WIDE_KEYS = new Set(WIDE_NAMES.map(normalizeExerciseName));
/* «Remada com halteres» só difere de «Remada com halter» no plural; o mesmo com «Remo». */
const WIDE_WORDS = new Set([...WIDE_NAMES, 'Remo com halteres'].map((n) => parse(n).words.join(' ')));

/* Sem a palavra de ligação, este nome tanto é de gémeos como do tibial. */
const NEEDS_LINKS = new Set(['elevacao ponta pes']);
/* «Elevações» são as da barra; «Elevação», sozinha ou com elástico, pode ser qualquer uma. */
const TOO_VAGUE = new Set(['elevacao', 'elevacao elastico']);

/* «Rotação externa (cada perna)» não é a do ombro. O core serve aos dois. */
const LEG = new Set(['coxas', 'gluteos', 'gemeos', 'core']);
const ARM = new Set(['peito', 'costas', 'ombros', 'biceps', 'triceps', 'antebracos', 'core']);

const BY_KEY = new Map();
for (const g of EXERCISE_GUIDE) {
  const base = { ...g, trabalha: g.trabalha ?? null };
  // Dois objetos fixos por exercício: o mesmo nome devolve sempre o mesmo objeto.
  const guide = {
    key: normalizeExerciseName(g.name),
    // Faz-se de um lado de cada vez: o último passo manda contar cada lado.
    oneSided: /cada lado\.$/.test(g.steps.at(-1)),
    limbs: { perna: g.muscles.some((m) => LEG.has(m)), braco: g.muscles.some((m) => ARM.has(m)), lado: true },
    exact: { ...base, versao: null },
    wide: { ...base, versao: g.name },
  };
  for (const name of [g.name, ...g.aliases]) {
    const { key, links } = parse(name);
    if (!BY_KEY.has(key)) BY_KEY.set(key, []);
    BY_KEY.get(key).push({ links, guide });
  }
}

/* As mesmas palavras, com as mesmas ligações. Quem escreve sem elas («Tríceps
   polia», «Press ombros») também encontra; trocadas por outras, não. */
function lookup({ key, words, links }) {
  if (TOO_VAGUE.has(words.join(' '))) return null;
  const strict = NEEDS_LINKS.has(key);
  const sameLink = (asked, own, word) => asked === own
    || (asked === '' && !strict)
    || (asked === 'de' && own === '')
    || (word === 'barra' && own === 'com'); // «supino na barra» é com barra
  const found = (BY_KEY.get(key) ?? [])
    .filter((e) => links.every((l, i) => sameLink(l, e.links[i], words[i])))
    .map((e) => e.guide);
  return new Set(found).size === 1 ? found[0] : null;
}

/* «Peso morto (cada perna)»: só serve uma explicação que seja de um lado de cada
   vez. Se a deste nome não é, procura-se a versão a uma perna (ou a um braço). */
function lookupEach(asked) {
  const fits = (guide) => !!guide?.oneSided && guide.limbs[asked.each];
  const same = lookup(asked);
  if (fits(same)) return { guide: same, asked };
  const one = parse(`${asked.text} a ${asked.each === 'braco' ? 'um braco' : 'uma perna'}`);
  const guide = lookup(one);
  return { guide: fits(guide) ? guide : null, asked: one };
}

/** A explicação do exercício com este nome, ou null: o exercício do catálogo,
 *  com `trabalha` (texto ou null) e `versao`. `versao` é o nome do exercício
 *  explicado quando o nome pedido serve a mais de uma versão («Supino» →
 *  «Supino com barra»); nos outros é null. */
export function findExerciseGuide(name) {
  const parsed = parse(name);
  const { guide, asked } = parsed.each ? lookupEach(parsed) : { guide: lookup(parsed), asked: parsed };
  if (!guide) return null;
  const wide = WIDE_WORDS.has(asked.words.join(' ')) || (asked.key !== guide.key && WIDE_KEYS.has(asked.key));
  return wide ? guide.wide : guide.exact;
}
