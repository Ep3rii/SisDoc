import { describe, it } from 'vitest';
import { registrarAmbienteFundacao } from './apoio/fundacao/ambiente';
import { caPem } from './apoio/fundacao/constantes';
import {
  impedirSobreposicaoDaInstalacao,
  preservarBancoNaoVazio,
  reconhecerCaminhosDoRepositorioEPerfil,
  recusarBancoSemEsquema,
  recusarPapelSemAcessoAoEsquema,
  rejeitarSenhasComunsEOrigemInvalida,
  reverterSemPermissoes,
} from './apoio/fundacao/instalacao/recusas-instalacao';
import { autenticarPorHttps, iniciarServicoComHealth } from './apoio/fundacao/instalacao/sessao-autenticacao';
import { executarSetupInterativo, reverterTransacaoSemCommit } from './apoio/fundacao/instalacao/setup-interativo';
import {
  conferirCriacaoEPerfisDeUsuarios,
  prepararAdministracaoDeUsuarios,
} from './apoio/fundacao/instalacao/usuarios-administracao';
import { conferirBloqueiosEUltimoAdmin } from './apoio/fundacao/instalacao/usuarios-bloqueios';
import {
  conferirHealthSemDetalhes,
  instalarBancoComUsuariosExportados,
  recusarReinstalacao,
} from './apoio/fundacao/instalacao/usuarios-exportados';
import { iniciarServico } from './apoio/fundacao/processos';

// Instalação pelo próprio npm run setup (sem instalação prévia no beforeAll), sessão e administração de
// usuários. A ordem importa: as recusas rodam antes do setup, e os testes seguintes usam a base que ele cria.
describe('fundação em recursos descartáveis', () => {
  const ambiente = registrarAmbienteFundacao({ instalado: false });

  it('rejeita senhas da lista local e origem pública não HTTPS sem criar a instalação', async () => {
    await rejeitarSenhasComunsEOrigemInvalida(ambiente);
  });

  it('impede o executor de testes de sobrepor a instalação configurada', async () => {
    await impedirSobreposicaoDaInstalacao(ambiente);
  });

  it('reconhece caminhos longos e 8.3 como o mesmo repositório e perfil', async () => {
    await reconhecerCaminhosDoRepositorioEPerfil(ambiente);
  });

  it('preserva um banco não vazio e não cria a raiz', async () => {
    await preservarBancoNaoVazio(ambiente);
  });

  it('reverte a inicialização se não conseguir aplicar as permissões', async () => {
    await reverterSemPermissoes(ambiente);
  });

  it('executa npm run setup de forma interativa, sem exibir senhas', async () => {
    await executarSetupInterativo(ambiente);
  });

  it('reverte erros e descarta a conexão quando o commit não pode ser confirmado', async () => {
    await reverterTransacaoSemCommit(ambiente);
  });

  it('recusa inicialização em banco sem o esquema do SisDoc', async () => {
    await recusarBancoSemEsquema(ambiente);
  });

  it('recusa inicialização quando o papel do aplicativo não acessa o esquema', async () => {
    await recusarPapelSemAcessoAoEsquema(ambiente);
  });

  it('inicia npm start em HTTP loopback para o proxy, com health e página inicial', async () => {
    await iniciarServicoComHealth(ambiente);
  });

  it('autentica por HTTPS, exige CSRF e revoga a sessão ao trocar a senha ou sair', async () => {
    await autenticarPorHttps(ambiente);
  });

  it('administra usuários com perfis isolados, auditoria, expiração e proteção do último admin', async () => {
    const encerrar = await iniciarServico(ambiente.portaHttps, caPem, ambiente.arquivoConfig);
    const preparo = await prepararAdministracaoDeUsuarios(ambiente);
    try {
      const criados = await conferirCriacaoEPerfisDeUsuarios(preparo);
      await conferirBloqueiosEUltimoAdmin(criados);
    } finally {
      await preparo.cliente.end();
      await encerrar();
    }
  });

  it('instala um banco novo preservando os usuários de um arquivo exportado', async () => {
    await instalarBancoComUsuariosExportados(ambiente);
  });

  it('não expõe detalhes de erro no health', async () => {
    await conferirHealthSemDetalhes();
  });

  it('não substitui a instalação ou o banco já inicializados', async () => {
    await recusarReinstalacao(ambiente);
  });
});
