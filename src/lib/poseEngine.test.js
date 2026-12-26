import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { POSE_ENGINE_FILES, POSE_MODEL_SHA256, posePackage, poseEngine, withoutMetrics } from './poseEngine';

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

  it('o pacote instalado fica sem o envio de métricas, e continua a ser JavaScript válido', async () => {
    expect(bundle()).toContain('odml.pa.googleapis.com');
    const out = withoutMetrics(bundle());
    expect(out).not.toContain('odml.pa.googleapis.com');
    expect(out).toContain('this.m={j:[],error:!0,flush(){},close(){}}');
    const mod = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(out).toString('base64')}`);
    expect(mod.PoseLandmarker.createFromOptions).toBeTypeOf('function');
  });

  it('uma versão com outro código para o build, em vez de voltar a enviar', () => {
    expect(() => withoutMetrics('export const x = 1;')).toThrow(/métricas/);
    expect(() => withoutMetrics(bundle().replace('odml.pa.googleapis.com', 'outro.googleapis.com'))).toThrow(/métricas/);
  });

  it('o build leva só as duas peças do motor e as licenças, no caminho com a versão', () => {
    const plugin = poseEngine();
    const out = [];
    plugin.generateBundle.call({ emitFile: (f) => out.push(f) });
    expect(out.map((f) => f.fileName)).toEqual([...POSE_ENGINE_FILES, 'LICENSE.txt', 'NOTICE.txt'].map((f) => `pose/${version}/${f}`));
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
