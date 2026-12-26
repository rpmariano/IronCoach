import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { externalHosts, hostsIn, KNOWN_HOSTS, unknownHosts } from './externalHosts';
import { cspFor } from './csp';

let dir;
const pacote = (files) => {
  dir = mkdtempSync(join(tmpdir(), 'pacote-'));
  mkdirSync(join(dir, 'assets'));
  Object.entries(files).forEach(([name, text]) => writeFileSync(join(dir, name), text));
  return dir;
};
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = null; });

describe('endereços externos no pacote', () => {
  it('encontra-os em qualquer ficheiro de texto, também em wss e em maiúsculas', () => {
    expect(hostsIn('a("HTTPS://Exemplo.com/x");b(`wss://ws.exemplo.com`);c="https://exemplo.com"')).toEqual(['exemplo.com', 'ws.exemplo.com']);
    expect(hostsIn('`https://...` "https://${host}/x"')).toEqual([]);
  });

  it('um endereço novo faz o build falhar, e diz qual e onde', () => {
    pacote({ 'assets/a.js': 'fetch("https://odml.pa.googleapis.com/v1/log")', 'index.html': '<a href="https://github.com/x">' });
    expect(unknownHosts(dir)).toEqual([{ host: 'odml.pa.googleapis.com', file: 'assets/a.js' }]);
    const error = vi.fn();
    externalHosts().writeBundle.handler.call({ error }, { dir });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('odml.pa.googleapis.com (assets/a.js)'));
  });

  it('com os conhecidos e as licenças, o build passa', () => {
    pacote({ 'assets/a.js': '"https://api.open-meteo.com/v1"', 'NOTICE.txt': 'http://www.apache.org/licenses/' });
    const error = vi.fn();
    externalHosts().writeBundle.handler.call({ error }, { dir });
    expect(error).not.toHaveBeenCalled();
  });

  it('todos os sítios a que a CSP deixa ligar estão na lista', () => {
    hostsIn(cspFor('<html></html>')).forEach((h) => expect(KNOWN_HOSTS).toHaveProperty([h]));
  });
});
