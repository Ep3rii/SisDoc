import path from 'node:path';
import { raizInstalacaoPadrao } from '../configuracao';
import { EntradaInterativa } from '../entrada-interativa';
import { instalar, type OpcoesInstalacao } from './instalador';

/** Coleta configuração e segredos no terminal e exige confirmação explícita para instalar em banco/raiz novos. */
async function executar(): Promise<void> {
  const entrada = new EntradaInterativa(
    'A instalação exige um terminal interativo; senhas não são aceitas por argumentos.',
  );
  /** Encaminha configuração não secreta à entrada interativa, que é fechada no finally. */
  const perguntar = (texto: string) => entrada.perguntar(texto);
  /** Solicita segredo sem aceitar senha por argumento nem exibi-la no terminal. */
  const segredo = (texto: string) => entrada.segredo(texto);

  try {
    process.stdout.write(
      'Inicialização de uma nova instalação: use um banco PostgreSQL 16 vazio e uma raiz ainda inexistente.\n' +
        'DOF/DTC e PDFs estão implementados; a emissão exige autorização e aprovação formal por tipo da regra/template vigente.\n',
    );
    const raizPadrao = raizInstalacaoPadrao();
    const raiz = (await perguntar(`Caminho absoluto da nova raiz [${raizPadrao}]: `)).trim() || raizPadrao;
    const porta = Number(await perguntar('Porta HTTP da API em loopback (o proxy encaminha para ela): '));
    const portaBanco = Number(await perguntar('Porta PostgreSQL em loopback: '));
    const nomeBanco = await perguntar('Nome do banco vazio: ');
    const migrador = await perguntar('Papel proprietário do banco (cria o esquema): ');
    const senhaMigrador = await segredo('Senha do papel proprietário: ');
    const usuarioBanco = await perguntar('Papel sem privilégios do aplicativo: ');
    const senhaBanco = await segredo('Senha do aplicativo: ');
    const origemPublica = await perguntar('Endereço HTTPS público atendido pelo proxy (ex.: https://sisdoc.local): ');
    const contaServico = await perguntar(
      process.platform === 'win32'
        ? 'SID da conta Windows de serviço sem privilégios: '
        : 'Usuário do sistema que executará o serviço (sem privilégios): ',
    );
    const listaSenhas = await perguntar('Caminho absoluto da lista local de senhas comuns: ');
    const mascarasProcesso = await perguntar(
      'Máscaras de processo separadas por vírgula (vazio para não configurar): ',
    );
    const arquivoUsuarios = (
      await perguntar(
        'Arquivo de usuários exportado (npm run exportar-usuarios) — caminho absoluto, ou vazio para criar o administrador: ',
      )
    ).trim();
    let usuariosOuAdministrador: Pick<OpcoesInstalacao, 'administrador' | 'usuarios'>;
    if (arquivoUsuarios) {
      const sha256 = await perguntar('SHA-256 do arquivo de usuários (impresso na exportação): ');
      usuariosOuAdministrador = { usuarios: { arquivo: arquivoUsuarios, sha256 } };
    } else {
      const matricula = await perguntar('Matrícula do administrador inicial: ');
      const nome = await perguntar('Nome do administrador inicial: ');
      const senha = await segredo('Senha inicial do administrador (mínimo 10 caracteres): ');
      const confirmacaoSenha = await segredo('Confirme a senha inicial: ');
      if (senha !== confirmacaoSenha) throw new Error('As senhas informadas não coincidem.');
      usuariosOuAdministrador = { administrador: { matricula, nome, senha } };
    }
    const confirmacao = await perguntar('Digite CRIAR para confirmar a inicialização do banco vazio e da nova raiz: ');
    if (confirmacao !== 'CRIAR') throw new Error('Instalação cancelada; nenhuma alteração foi feita.');

    const opcoes: OpcoesInstalacao = {
      raiz,
      porta,
      banco: { porta: portaBanco, nome: nomeBanco, migrador, senhaMigrador, usuario: usuarioBanco, senha: senhaBanco },
      origemPublica,
      contaServico,
      listaSenhas,
      ...(mascarasProcesso.trim()
        ? { processos: { mascaras: mascarasProcesso.split(',').map((item) => item.trim()) } }
        : {}),
      ...usuariosOuAdministrador,
    };
    const arquivo = await instalar(opcoes);
    process.stdout.write(`Configuração criada em: ${arquivo}\n`);
    process.stdout.write(
      path.resolve(raiz) === path.resolve(raizPadrao)
        ? 'npm start encontrará esta configuração automaticamente.\n'
        : 'Raiz fora do padrão: defina SISDOC_CONFIG com esse caminho antes de executar npm start.\n',
    );
    process.stdout.write('Configure o proxy HTTPS (ops/Caddyfile) para encaminhar a esta porta.\n');
    process.stdout.write('A instalação ainda não está autorizada para uso operacional.\n');
  } finally {
    entrada.fechar();
  }
}

executar().catch((erro: unknown) => {
  const mensagem = erro instanceof Error && erro.name !== 'AbortError' ? erro.message : 'Instalação cancelada.';
  process.stderr.write(`${mensagem}\n`);
  process.exitCode = 1;
});
