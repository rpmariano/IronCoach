import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/* Guarda do build (specs/avaliar-tecnica.md): a app promete que o vídeo não sai do telemóvel, e uma
   biblioteca que passe a mandar dados para fora entra no pacote sem ninguém dar por isso, como o
   @mediapipe/tasks-vision 1.5.0 (ver poseEngine.js). No fim do build procuram-se todos os endereços do
   que vai ser publicado; um que não esteja nesta lista faz o build falhar.

   Pôr aqui um endereço novo é uma decisão: ver primeiro quem o traz e se alguma coisa lá vai. */
export const KNOWN_HOSTS = {
  // Aonde a app liga mesmo (os da CSP, em csp.js).
  'roxfzsiciizkevopgpnl.supabase.co': 'o Supabase do projeto',
  'geocoding-api.open-meteo.com': 'o sítio onde treinas',
  'api.open-meteo.com': 'a altitude do sítio',
  // Páginas que se abrem noutro separador, ou exemplos escritos num campo.
  'calendar.google.com': 'pôr uma prova no calendário',
  'www.youtube.com': 'procurar um exercício em vídeo',
  'trofeuatletismocascais.pt': 'os exemplos de endereço do troféu',
  'saosilvestrelisboa.pt': 'a prova do modo demo',
  'rpmariano.github.io': 'a própria app, nas etiquetas do index.html',
  // Nomes e referências dentro de bibliotecas: mensagens de erro, comentários, espaços de nomes.
  'www.w3.org': 'espaços de nomes de SVG',
  'react.dev': 'mensagens de erro do React',
  'github.com': 'referências em bibliotecas',
  'developer.mozilla.org': 'referências em bibliotecas',
  'www.ietf.org': 'referências em bibliotecas',
  'tools.ietf.org': 'referências em bibliotecas',
  'webkit.org': 'referências em bibliotecas',
  'bugzil.la': 'referências em bibliotecas',
  'registry.khronos.org': 'referências no motor da medição',
  'pubs.opengroup.org': 'referências no motor da medição',
  'emscripten.org': 'referências no motor da medição',
  'en.wikipedia.org': 'referências em bibliotecas',
  'www.tensorflow.org': 'mensagens de erro do motor da medição',
  'server.com': 'um exemplo num comentário do motor da medição',
  localhost: 'o valor de origem do supabase-js, que a app substitui',
};

const URLS = /\b(?:https?|wss?):\/\/([a-z0-9][a-z0-9.-]*)/gi;
const READ = /\.(?:m?js|css|html|json|svg|webmanifest|txt|wasm)$/i;

/** Os endereços externos de um texto, sem repetidos. */
export const hostsIn = (text) => [...new Set([...text.matchAll(URLS)].map((m) => m[1].toLowerCase().replace(/\.$/, '')))];

/** Os endereços desconhecidos numa pasta publicada: [{ host, file }]. As licenças não contam. */
export function unknownHosts(dir, known = KNOWN_HOSTS) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && READ.test(f.name) && !/^(?:LICENSE|NOTICE)\.txt$/.test(f.name))
    .flatMap((f) => {
      const path = join(f.parentPath, f.name);
      return hostsIn(readFileSync(path, 'latin1'))
        .filter((host) => !Object.hasOwn(known, host))
        .map((host) => ({ host, file: relative(dir, path).replaceAll('\\', '/') }));
    });
}

export function externalHosts() {
  return {
    name: 'ironcoach-external-hosts',
    apply: 'build',
    writeBundle: {
      order: 'post',
      sequential: true,
      handler({ dir }) {
        const found = unknownHosts(dir);
        if (found.length) {
          this.error(`Endereço externo novo no pacote: ${found.map((f) => `${f.host} (${f.file})`).join(', ')}. Ver src/lib/externalHosts.js.`);
        }
      },
    },
  };
}
