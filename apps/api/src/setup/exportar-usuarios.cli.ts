// npm run exportar-usuarios — grava os usuários da instalação atual num arquivo para o
// instalador preservá-los (spec 000-baseline, contracts/usuarios-e-instalacao.md).
// Somente leitura no banco; o arquivo vai para a pasta backup da instalação.
import path from 'node:path';
import { Client } from 'pg';
import { arquivoConfiguracao, carregarConfiguracao } from '../configuracao';
import { lerUsuariosDoBanco, sha256 } from './arquivo-usuarios';
import { carimbo } from './carimbo';
import { gravarExclusivo } from './gravacao-exclusiva';

async function executar(): Promise<void> {
  const caminhoConfiguracao = arquivoConfiguracao();
  const configuracao = await carregarConfiguracao(caminhoConfiguracao);
  const cliente = new Client({
    host: configuracao.banco.host,
    port: configuracao.banco.porta,
    database: configuracao.banco.nome,
    user: configuracao.banco.usuario,
    password: configuracao.banco.senha,
    connectionTimeoutMillis: 5000,
  });
  await cliente.connect();
  let conteudo: string;
  let total: number;
  try {
    await cliente.query('BEGIN READ ONLY');
    const arquivo = await lerUsuariosDoBanco(cliente);
    await cliente.query('COMMIT');
    conteudo = `${JSON.stringify(arquivo, null, 2)}\n`;
    total = arquivo.usuarios.length;
  } finally {
    await cliente.end();
  }
  // <raiz>/config/aplicacao.json -> <raiz>/backup (pasta com permissão só do administrador).
  const destino = path.join(
    path.dirname(path.dirname(caminhoConfiguracao)),
    'backup',
    `usuarios-${carimbo(new Date())}.json`,
  );
  await gravarExclusivo(destino, conteudo);
  process.stdout.write(`${total} usuário(s) exportado(s) para: ${destino}\nSHA-256: ${sha256(conteudo)}\n`);
  process.stdout.write('Guarde o SHA-256: o instalador pede esse valor ao importar o arquivo.\n');
}

executar().catch((erro: unknown) => {
  process.stderr.write(`${erro instanceof Error ? erro.message : 'Falha ao exportar usuários.'}\n`);
  process.exitCode = 1;
});
