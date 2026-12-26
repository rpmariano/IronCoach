import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/* O motor da medição da técnica (specs/avaliar-tecnica.md), só para o vite.config.mjs. Faz duas coisas:

   1. Serve o motor a partir do node_modules, sem o meter no git (14 MB): no build sai para
      dist/pose/<versão>/, em desenvolvimento entrega-o um middleware no mesmo caminho. Só as duas
      peças que a app usa; o pacote traz mais 50 MB que não servem para nada aqui. A versão vai no
      caminho para um motor novo nunca se misturar com um antigo guardado no telemóvel.
      A licença (Apache-2.0) pede que o LICENSE e o NOTICE acompanhem a cópia: vão ao lado, e a app
      nunca os descarrega. Pede também que um ficheiro mudado o diga (4b): o aviso vai no próprio
      ficheiro e no NOTICE.

   2. Tira ao pacote o envio de métricas para a Google. Desde a 1.x, cada tarefa manda para
      odml.pa.googleapis.com os tempos e o número de imagens (nunca a imagem), a cada minuto e ao
      fechar, e não há opção para o desligar. A app promete que nada sai do telemóvel. A CSP já o
      travava no build, mas não em desenvolvimento, e a cada fecho havia um pedido recusado.
      Sai também o endereço de onde o pacote ia buscar o motor à Google quando ninguém lhe diz outro:
      a app diz-lho sempre. Se uma versão nova mudar esse código, o build falha aqui. */

const PACKAGE = '@mediapipe/tasks-vision';
export const POSE_ENGINE_FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];
const BUNDLE = /[\\/]tasks-vision[\\/]vision_bundle\.mjs/;
const LICENSE_FILES = ['LICENSE', 'NOTICE'];
export const POSE_MODEL_SHA256 = '4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad';
const TYPES = { js: 'text/javascript', wasm: 'application/wasm' };

const SENDER = /this\.m=new \w+\(r\),this\.D=function/g;
const SILENT = 'this.m={j:[],error:!0,flush(){},close(){}},this.D=function';
const METRICS_URL = 'https://odml.pa.googleapis.com/v1/log';
const CDN_URL = 'https://www.gstatic.com/mediapipe/';

/** O aviso da licença, em inglês como ela. */
export const changeNotice = (version) => `This application includes a modified copy of vision_bundle.mjs from ${PACKAGE} ${version} (Apache-2.0). Changed by IronCoach: the sending of usage metrics to Google and the default download address were removed. The other files are unmodified.`;

/** O bundle do pacote sem o envio de métricas nem endereços da Google. Lança se não reconhecer o código. */
export function withoutGoogle(code) {
  if ((code.match(SENDER) || []).length !== 1 || code.split(METRICS_URL).length !== 2 || code.split(CDN_URL).length !== 2) {
    throw new Error(`${PACKAGE}: não reconheço o envio de métricas ou os endereços desta versão. Ver src/lib/poseEngine.js antes de a usar.`);
  }
  return code.replace(SENDER, SILENT).replace(METRICS_URL, 'about:blank').replace(CDN_URL, 'about:blank/');
}

/** A pasta e a versão do pacote instalado. */
export function posePackage(root = process.cwd()) {
  const dir = dirname(createRequire(join(root, 'package.json')).resolve(PACKAGE));
  return { dir, version: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version };
}

export function poseEngine() {
  const { dir, version } = posePackage();
  const path = `pose/${version}`;
  let base = '/';
  return {
    name: 'ironcoach-pose-engine',
    enforce: 'pre',
    config: () => ({
      define: { __POSE_ENGINE_PATH__: JSON.stringify(path) },
      // Pré-empacotado, o pacote não passava pelo transform em desenvolvimento.
      optimizeDeps: { exclude: [PACKAGE] },
    }),
    configResolved(config) { base = config.base; },
    transform(code, id) {
      return BUNDLE.test(id) ? { code: withoutGoogle(code), map: null } : null;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = POSE_ENGINE_FILES.find((f) => (req.url || '').split('?')[0] === `${base}${path}/${f}`);
        if (!name) { next(); return; }
        const file = join(dir, 'wasm', name);
        res.setHeader('content-type', TYPES[name.split('.').pop()]);
        res.setHeader('content-length', statSync(file).size);
        createReadStream(file).pipe(res);
      });
    },
    generateBundle(_, bundle) {
      // Só aqui: um comentário posto no transform perdia-se ao comprimir.
      Object.values(bundle).forEach((c) => {
        if (c.type === 'chunk' && c.moduleIds.some((id) => BUNDLE.test(id))) c.code = `/*! ${changeNotice(version)} */\n${c.code}`;
      });
      POSE_ENGINE_FILES.forEach((f) => this.emitFile({ type: 'asset', fileName: `${path}/${f}`, source: readFileSync(join(dir, 'wasm', f)) }));
      LICENSE_FILES.forEach((f) => {
        const text = readFileSync(join(dir, f), 'utf8');
        this.emitFile({ type: 'asset', fileName: `${path}/${f}.txt`, source: f === 'NOTICE' ? `${changeNotice(version)}\n\n${text}` : text });
      });
    },
  };
}
