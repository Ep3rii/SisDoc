import path from 'node:path';
import { raizInstalacaoPadrao } from '../configuracao';
import { EntradaInterativa } from '../entrada-interativa';
import { instalar, type OpcoesInstalacao } from './instalador';

type UsuariosOuAdministrador = Pick<OpcoesInstalacao, 'administrador' | 'usuarios'>;

/** Configuração e segredos da instalação, na ordem dos prompts; os usuários vêm depois. */
async function perguntarConfiguracao(
  entrada: EntradaInterativa,
  raizPadrao: string,
): Promise<Omit<OpcoesInstalacao, 'administrador' | 'usuarios'>> {
  const raiz = (await entrada.perguntar(`Caminho absoluto da nova raiz [${raizPadrao}]: `)).trim() || raizPadrao;
  const porta = Number(await entrada.perguntar('Porta HTTP da API em loopback (o proxy encaminha para ela): '));
  const portaBanco = Number(await entrada.perguntar('Porta PostgreSQL em loopback: '));
  const nomeBanco = await entrada.perguntar('Nome do banco vazio: ');
  const migrador = await entrada.perguntar('Papel proprietário do banco (cria o esquema): ');
  // Segredos nunca vêm por argumento nem aparecem no terminal.
  const senhaMigrador = await entrada.segredo('Senha do papel proprietário: ');
  const usuarioBanco = await entrada.perguntar('Papel sem privilégios do aplicativo: ');
  const senhaBanco = await entrada.segredo('Senha do aplicativo: ');
  const origemPublica = await entrada.perguntar(
    'Endereço HTTPS público atendido pelo proxy (ex.: https://sisdoc.local): ',
  );
  const contaServico = await entrada.perguntar(
    process.platform === 'win32'
      ? 'SID da conta Windows de serviço sem privilégios: '
      : 'Usuário do sistema que executará o serviço (sem privilégios): ',
  );
  const listaSenhas = await entrada.perguntar('Caminho absoluto da lista local de senhas comuns: ');
  const mascarasProcesso = await entrada.perguntar(
    'Máscaras de processo separadas por vírgula (vazio para não configurar): ',
  );
  return {
    raiz,
    porta,
    banco: { porta: portaBanco, nome: nomeBanco, migrador, senhaMigrador, usuario: usuarioBanco, senha: senhaBanco },
    origemPublica,
    contaServico,
    listaSenhas,
    ...(mascarasProcesso.trim()
      ? { processos: { mascaras: mascarasProcesso.split(',').map((item) => item.trim()) } }
      : {}),
  };
}

/** Arquivo exportado de outra instalação ou, quando vazio, o primeiro administrador. */
async function perguntarUsuariosOuAdministrador(entrada: EntradaInterativa): Promise<UsuariosOuAdministrador> {
  const arquivoUsuarios = (
    await entrada.perguntar(
      'Arquivo de usuários exportado (npm run exportar-usuarios) — caminho absoluto, ou vazio para criar o administrador: ',
    )
  ).trim();
  if (arquivoUsuarios) {
    const sha256 = await entrada.perguntar('SHA-256 do arquivo de usuários (impresso na exportação): ');
    return { usuarios: { arquivo: arquivoUsuarios, sha256 } };
  }
  const matricula = await entrada.perguntar('Matrícula do administrador inicial: ');
  const nome = await entrada.perguntar('Nome do administrador inicial: ');
  const senha = await entrada.segredo('Senha inicial do administrador (mínimo 10 caracteres): ');
  const confirmacaoSenha = await entrada.segredo('Confirme a senha inicial: ');
  if (senha !== confirmacaoSenha) throw new Error('As senhas informadas não coincidem.');
  return { administrador: { matricula, nome, senha } };
}

function imprimirConclusao(arquivo: string, raiz: string, raizPadrao: string): void {
  process.stdout.write(`Configuração criada em: ${arquivo}\n`);
  process.stdout.write(
    path.resolve(raiz) === path.resolve(raizPadrao)
      ? 'npm start encontrará esta configuração automaticamente.\n'
      : 'Raiz fora do padrão: defina SISDOC_CONFIG com esse caminho antes de executar npm start.\n',
  );
  process.stdout.write('Configure o proxy HTTPS (ops/Caddyfile) para encaminhar a esta porta.\n');
  process.stdout.write('A instalação ainda não está autorizada para uso operacional.\n');
}

/** Coleta configuração e segredos no terminal e exige confirmação explícita para instalar em banco/raiz novos. */
async function executar(): Promise<void> {
  const entrada = new EntradaInterativa(
    'A instalação exige um terminal interativo; senhas não são aceitas por argumentos.',
  );
  try {
    process.stdout.write(
      'Inicialização de uma nova instalação: use um banco PostgreSQL 16 vazio e uma raiz ainda inexistente.\n' +
        'DOF/DTC e PDFs estão implementados; a emissão exige autorização e aprovação formal por tipo da regra/template vigente.\n',
    );
    const raizPadrao = raizInstalacaoPadrao();
    const configuracao = await perguntarConfiguracao(entrada, raizPadrao);
    const usuariosOuAdministrador = await perguntarUsuariosOuAdministrador(entrada);
    const confirmacao = await entrada.perguntar(
      'Digite CRIAR para confirmar a inicialização do banco vazio e da nova raiz: ',
    );
    if (confirmacao !== 'CRIAR') throw new Error('Instalação cancelada; nenhuma alteração foi feita.');
    const arquivo = await instalar({ ...configuracao, ...usuariosOuAdministrador });
    imprimirConclusao(arquivo, configuracao.raiz, raizPadrao);
  } finally {
    entrada.fechar();
  }
}

executar().catch((erro: unknown) => {
  const mensagem = erro instanceof Error && erro.name !== 'AbortError' ? erro.message : 'Instalação cancelada.';
  process.stderr.write(`${mensagem}\n`);
  process.exitCode = 1;
});
