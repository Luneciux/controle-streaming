/** Põe no sw.js a versão da página hospedada: um resumo dos arquivos que ele guarda. */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const SW = new URL('./sw.js', import.meta.url);

export async function conferirVersao() {
  const texto = await readFile(SW, 'utf8');
  const arquivos = [.../ARQUIVOS = \[([^\]]+)\]/.exec(texto)[1].matchAll(/'([^']+)'/g)].map((a) => a[1]);
  const resumo = createHash('sha256');
  for (const arquivo of arquivos) {
    const bytes = await readFile(new URL(arquivo, SW), 'latin1');
    resumo.update(arquivo).update(bytes.replaceAll('\r\n', '\n'), 'latin1'); // o Git do Windows troca as quebras
  }
  return { texto, arquivos, atual: /VERSAO = '(\w*)'/.exec(texto)[1], certa: resumo.digest('hex').slice(0, 12) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { texto, atual, certa } = await conferirVersao();
  await writeFile(SW, texto.replace(`VERSAO = '${atual}'`, `VERSAO = '${certa}'`));
  console.log(`Versão da página: ${certa}`);
}
