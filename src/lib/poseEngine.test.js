import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changeNotice, POSE_ENGINE_FILES, POSE_MODEL_SHA256, posePackage, poseEngine, withoutGoogle } from './poseEngine';
import { hostsIn } from './externalHosts';

const root = process.cwd();
const { dir, version } = posePackage(root);
const bundle = () => readFileSync(join(dir, 'vision_bundle.mjs'), 'utf8');

describe('o motor da medição da técnica', () => {
  it('a versão é fixa no package.json, e é a que está instalada', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg.dependencies['@mediapipe/tasks-vision']).toBe(version);
  });

  it('o modelo em public/ é o da spec', () => {
    const modelo = readFileSync(join(root, 'public/pose/pose_landmarker_full.task'));
    expect(createHash('sha256').update(modelo).digest('hex')).toBe(POSE_MODEL_SHA256);
  });

  it('o pacote instalado fica sem o envio de métricas nem endereços externos, e continua a ser JavaScript válido', async () => {
    expect(bundle()).toContain('odml.pa.googleapis.com');
    const out = withoutGoogle(bundle());
    expect(hostsIn(out)).toEqual([]);
    expect(out).toContain('this.m={j:[],error:!0,flush(){},close(){}}');
    const mod = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(out).toString('base64')}`);
    expect(mod.PoseLandmarker.createFromOptions).toBeTypeOf('function');
  });

  it('uma versão com outro código para o build, em vez de voltar a enviar', () => {
    expect(() => withoutGoogle('export const x = 1;')).toThrow(/métricas/);
    expect(() => withoutGoogle(bundle().replace('odml.pa.googleapis.com', 'outro.googleapis.com'))).toThrow(/métricas/);
  });

  it('o build leva só as duas peças do motor e as licenças, no caminho com a versão', () => {
    const plugin = poseEngine();
    const out = [];
    const nosso = { type: 'chunk', code: 'x', moduleIds: [join(dir, 'vision_bundle.mjs')] };
    const outro = { type: 'chunk', code: 'y', moduleIds: ['src/App.jsx'] };
    plugin.generateBundle.call({ emitFile: (f) => out.push(f) }, {}, { nosso, outro, css: { type: 'asset' } });
    expect(out.map((f) => f.fileName)).toEqual([...POSE_ENGINE_FILES, 'LICENSE.txt', 'NOTICE.txt'].map((f) => `pose/${version}/${f}`));
    // A licença Apache (4b): o que se mudou diz-se, no NOTICE e no próprio ficheiro.
    const notice = out.at(-1).source;
    expect(notice.startsWith(changeNotice(version))).toBe(true);
    expect(notice).toContain(readFileSync(join(dir, 'NOTICE'), 'utf8'));
    expect([nosso.code, outro.code]).toEqual([`/*! ${changeNotice(version)} */\nx`, 'y']);
    expect(plugin.config().define.__POSE_ENGINE_PATH__).toBe(JSON.stringify(`pose/${version}`));
    POSE_ENGINE_FILES.forEach((f) => expect(existsSync(join(dir, 'wasm', f))).toBe(true));
  });

  it('em desenvolvimento serve o motor debaixo do base path, e mais nada', () => {
    const plugin = poseEngine();
    plugin.configResolved({ base: '/IronCoach/' });
    let handler;
    plugin.configureServer({ middlewares: { use: (h) => { handler = h; } } });
    const passou = (url) => { let n = false; handler({ url }, {}, () => { n = true; }); return n; };
    expect(passou(`/pose/${version}/vision_wasm_internal.js`)).toBe(true);
    expect(passou(`/IronCoach/pose/${version}/mask_tracker_wasm_internal.wasm`)).toBe(true);
    expect(passou(`/IronCoach/pose/${version}/../package.json`)).toBe(true);
  });
});
