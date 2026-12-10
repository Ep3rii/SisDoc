import { DatabaseError, Pool } from 'pg';
import { criarAplicacao } from './aplicacao';
import { carregarConfiguracao } from './configuracao';
import { RegistroEventos } from './infraestrutura/registro-eventos';

/** Valida a configuração, confirma o acesso ao banco, cria o pool único e atende o proxy em loopback. */
async function iniciar(): Promise<void> {
  const configuracao = await carregarConfiguracao();
  const banco = new Pool({
    host: configuracao.banco.host,
    port: configuracao.banco.porta,
    database: configuracao.banco.nome,
    user: configuracao.banco.usuario,
    password: configuracao.banco.senha,
    connectionTimeoutMillis: 5000,
  });
  // O pool existe antes do container do Nest, então o registro é criado aqui; ele não tem estado,
  // e a instância do container escreve no mesmo formato e nos mesmos destinos.
  const registroBanco = new RegistroEventos().paraContexto('Banco');
  banco.on('error', () => registroBanco.erro('conexao_banco_indisponivel'));
  try {
    await banco.query('SELECT 1 FROM seguranca.usuario LIMIT 1');
  } catch (erro) {
    await banco.end();
    if (erro instanceof DatabaseError && (erro.code === '3F000' || erro.code === '42P01')) {
      throw new Error('O banco configurado não contém o esquema do SisDoc; crie-o com npm run setup.', {
        cause: erro,
      });
    }
    if (erro instanceof DatabaseError && erro.code === '42501') {
      throw new Error('O papel do aplicativo não tem acesso ao esquema do SisDoc; confira os privilégios.', {
        cause: erro,
      });
    }
    throw new Error('Não foi possível acessar o banco; confira a conexão e o banco configurado.', { cause: erro });
  }
  let app;
  try {
    app = await criarAplicacao(configuracao, banco);
  } catch {
    await banco.end();
    throw new Error('Não foi possível preparar o serviço; confira a configuração.');
  }
  try {
    await app.listen(configuracao.porta, '127.0.0.1');
  } catch {
    await app.close();
    throw new Error(`Não foi possível escutar em 127.0.0.1:${configuracao.porta}; confira se a porta está livre.`);
  }
  process.stdout.write(
    `SisDoc atendendo o proxy em 127.0.0.1:${configuracao.porta}; acesso pelos usuários em ${configuracao.proxy.origemPublica}.\n`,
  );
}

iniciar().catch((erro: unknown) => {
  const mensagem = erro instanceof Error ? erro.message : 'Erro inesperado ao iniciar.';
  process.stderr.write(`${mensagem}\n`);
  process.exitCode = 1;
});
