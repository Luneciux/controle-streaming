import { readFile } from 'node:fs/promises';

const ARQUIVO_ENV = new URL('./.env', import.meta.url);

/** Lê o .env a cada uso, para valer sem reiniciar o programa. */
export async function lerChaves(arquivo = ARQUIVO_ENV) {
  let texto = '';
  try {
    texto = await readFile(arquivo, 'utf8');
  } catch (erro) {
    if (erro.code !== 'ENOENT') throw erro;
  }
  const chaves = { TMDB_TOKEN: '', MOTN_KEY: '' };
  for (const linha of texto.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const partes = /^\s*(TMDB_TOKEN|MOTN_KEY)\s*=(.*)$/.exec(linha);
    if (partes) chaves[partes[1]] = partes[2].trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  }
  return chaves;
}
