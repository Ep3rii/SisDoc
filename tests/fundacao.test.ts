import { describe, it } from 'vitest';
import { registrarAmbienteFundacao } from './apoio/fundacao/ambiente';
import { conferirRegistrosImutaveis } from './apoio/fundacao/banco/estados-documento-imutaveis';
import { abrirTransacaoDosEstados, conferirEstadosIniciaisDoDocumento } from './apoio/fundacao/banco/estados-documento';
import {
  conferirGatilhoDeConferenciaEDevolucao,
  conferirGatilhoDeEmissao,
  conferirGatilhoDeEncaminhamento,
} from './apoio/fundacao/banco/gatilhos-fatia3';
import { persistirCpfCifrado, validarModeloNovo } from './apoio/fundacao/banco/modelo-novo';
import { conferirSchemasPrivados, impedirPeriodosSobrepostos } from './apoio/fundacao/banco/privilegios-e-concorrencia';
import {
  conferirPermissoesDoCalculo,
  inserirFonteDoCalculo,
  prepararCalculoDof,
} from './apoio/fundacao/calculo-dof/calculo-permissoes';
import { criarRascunhoEConferirFonteOcupada } from './apoio/fundacao/calculo-dof/rascunho-criacao-e-fonte-ocupada';
import { conferirEdicaoDoRascunho } from './apoio/fundacao/calculo-dof/rascunho-edicao';
import { conferirReducaoERegraDoRascunho } from './apoio/fundacao/calculo-dof/rascunho-reducao-e-regra';
import { conferirBlocosDoRascunho } from './apoio/fundacao/calculo-dof/rascunho-blocos';
import { conferirPreviaDoRascunho } from './apoio/fundacao/calculo-dof/rascunho-previa';
import { conferirProcessoDoRascunho } from './apoio/fundacao/calculo-dof/rascunho-processo';
import { conferirConferenciaConcorrente } from './apoio/fundacao/conferencia-dof/conferencia-concorrente';
import {
  conferirBloqueiosDaConferencia,
  inserirFonteDaConferencia,
  prepararConferenciaDof,
} from './apoio/fundacao/conferencia-dof/preparacao-e-bloqueios';
import { conferirPreviaConferidaEDevolucao } from './apoio/fundacao/conferencia-dof/previa-conferida-e-devolucao';
import { caPem } from './apoio/fundacao/constantes';
import { conferirConfirmacaoDeInicio } from './apoio/fundacao/encaminhamento-dof/confirmacao-inicio';
import { devolverEConferirMotivo } from './apoio/fundacao/encaminhamento-dof/devolucao';
import { encaminharEConferirRecebidos } from './apoio/fundacao/encaminhamento-dof/encaminhar-e-receber';
import { conferirFonteDivergenteEProtegida } from './apoio/fundacao/encaminhamento-dof/fonte-divergente-e-protegida';
import { conferirPendenciasDaPreconferencia } from './apoio/fundacao/encaminhamento-dof/pendencias-preconferencia';
import {
  conferirRascunhoEAdminDoEncaminhamento,
  inserirFonteDoEncaminhamento,
  prepararEncaminhamentoDof,
} from './apoio/fundacao/encaminhamento-dof/preparacao-e-admin';
import { recolherEConferirConcorrencia } from './apoio/fundacao/encaminhamento-dof/recolher-e-concorrencia';
import { conferirReencaminhamentoEEventos } from './apoio/fundacao/encaminhamento-dof/reencaminhamento-e-eventos';
import { conferirRegraELeituraConcorrente } from './apoio/fundacao/encaminhamento-dof/regra-e-leitura-concorrente';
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
import { conferirFonteAlterada } from './apoio/fundacao/preconferencia-dof/fonte-alterada';
import {
  conferirProvaDaFonte,
  inserirFonteDaPreconferencia,
  prepararPreconferenciaDof,
} from './apoio/fundacao/preconferencia-dof/prova-fonte';
import { iniciarServico } from './apoio/fundacao/processos';
import { conferirFichaEReferencias } from './apoio/fundacao/servidores/busca-ficha-referencias';
import {
  carregarVolumeDeBusca,
  conferirBuscaPorTermos,
  prepararBusca,
} from './apoio/fundacao/servidores/busca-preparacao';

// Um só arquivo e um só banco, de propósito: cada teste usa o estado deixado pelos anteriores. A base vem do
// próprio npm run setup; a senha do admin muda na sessão; e a exportação de usuários no fim só prova que não
// copia servidores porque roda depois da busca (~35 mil pessoas gravadas) e dos fluxos da DOF, com os usuários
// de todos os papéis criados até ali. Os corpos dos testes ficam em tests/apoio/fundacao, um módulo por assunto.
describe('fundação em recursos descartáveis', () => {
  const ambiente = registrarAmbienteFundacao();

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

  it('mantém schemas privados e restringe escritas da conta do aplicativo', async () => {
    await conferirSchemasPrivados(ambiente);
  });

  it('valida pessoa, matrícula, vínculo, dependente e históricos do modelo novo', async () => {
    await validarModeloNovo(ambiente);
  });

  it('persiste CPF cifrado e usa HMAC normalizado para a unicidade', async () => {
    await persistirCpfCifrado(ambiente);
  });

  it('protege os estados do documento, períodos e registros imutáveis', async () => {
    const preparo = await abrirTransacaoDosEstados(ambiente);
    try {
      const estados = await conferirEstadosIniciaisDoDocumento(preparo);
      await conferirRegistrosImutaveis(estados);
    } finally {
      await preparo.cliente.query('ROLLBACK');
      await preparo.cliente.end();
    }
  });

  // Fatia 3 da 002 (contracts/bloqueio-banco.md; research R3, R4, R14): gatilhos da emissão pelo analista autor,
  // do encaminhamento da DTC, dos cargos protegidos e da devolução por qualquer coordenador, sem o admin (D1).
  // Os gatilhos não dependem do papel do banco; o caminho pelo papel do aplicativo é coberto pelos testes de API.
  describe('gatilhos da fatia 3 (analista emite; DTC encaminhada)', () => {
    it('emissão: o banco aceita o analista autor e recusa o analista não autor e o admin (23514)', async () => {
      await conferirGatilhoDeEmissao(ambiente);
    });

    it('encaminhamento: o banco aceita a DTC, recusa documento sem tipo e o admin, e protege os cargos', async () => {
      await conferirGatilhoDeEncaminhamento(ambiente);
    });

    it('conferência e devolução: qualquer coordenador devolve a DOF conferida e o admin é recusado', async () => {
      await conferirGatilhoDeConferenciaEDevolucao(ambiente);
    });
  });

  it('impede períodos sobrepostos em transações concorrentes', async () => {
    await impedirPeriodosSobrepostos(ambiente);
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

  it('busca por CPF, matrícula e nome, lista matrículas e vínculos e consulta históricos em menos de um segundo', async () => {
    const preparo = await prepararBusca(ambiente);
    try {
      const fonte = await carregarVolumeDeBusca(preparo);
      const encerrar = await iniciarServico(ambiente.portaHttps, caPem, ambiente.arquivoConfig);
      try {
        const buscados = await conferirBuscaPorTermos(fonte);
        await conferirFichaEReferencias(buscados);
      } finally {
        await encerrar();
      }
    } finally {
      await preparo.cliente.end();
    }
  }, 600_000);

  it('calcula DOF autorizada com mais de 41 anos sem alterar a fonte ou criar emissão', async () => {
    const preparo = await prepararCalculoDof(ambiente);
    try {
      const fonte = await inserirFonteDoCalculo(preparo);
      const encerrar = await iniciarServico(ambiente.portaHttps, caPem, ambiente.arquivoConfig);
      try {
        const calculado = await conferirPermissoesDoCalculo(fonte);
        const criado = await criarRascunhoEConferirFonteOcupada(calculado);
        const editado = await conferirEdicaoDoRascunho(criado);
        const reduzido = await conferirReducaoERegraDoRascunho(editado);
        const comBlocos = await conferirBlocosDoRascunho(reduzido);
        const comPrevia = await conferirPreviaDoRascunho(comBlocos);
        await conferirProcessoDoRascunho(comPrevia);
      } finally {
        await encerrar();
      }
    } finally {
      await preparo.cliente.end();
    }
  });

  it('encaminha, recolhe ou devolve DOF com acesso e concorrência controlados', async () => {
    const preparo = await prepararEncaminhamentoDof(ambiente);
    try {
      const fonte = await inserirFonteDoEncaminhamento(preparo);
      const encerrar = await iniciarServico(ambiente.portaHttps, caPem, ambiente.arquivoConfig);
      try {
        const rascunhado = await conferirRascunhoEAdminDoEncaminhamento(fonte);
        const preconferido = await conferirPendenciasDaPreconferencia(rascunhado);
        const inicioConfirmado = await conferirConfirmacaoDeInicio(preconferido);
        const fonteConferida = await conferirFonteDivergenteEProtegida(inicioConfirmado);
        const leituraConferida = await conferirRegraELeituraConcorrente(fonteConferida);
        const encaminhado = await encaminharEConferirRecebidos(leituraConferida);
        const recolhido = await recolherEConferirConcorrencia(encaminhado);
        const devolvido = await devolverEConferirMotivo(recolhido);
        await conferirReencaminhamentoEEventos(devolvido);
      } finally {
        await encerrar();
      }
    } finally {
      await preparo.cliente.end();
    }
  });

  it('vincula a pré-conferência à revisão da fonte mostrada na prévia', async () => {
    const preparo = await prepararPreconferenciaDof(ambiente);
    try {
      const fonte = await inserirFonteDaPreconferencia(preparo);
      const encerrar = await iniciarServico(ambiente.portaHttps, caPem, ambiente.arquivoConfig);
      try {
        const provaConferida = await conferirProvaDaFonte(fonte);
        await conferirFonteAlterada(provaConferida);
      } finally {
        await encerrar();
      }
    } finally {
      await preparo.cliente.end();
    }
  });

  it('confere e devolve DOF com fonte e relatório revalidados atomicamente', async () => {
    const preparo = await prepararConferenciaDof(ambiente);
    try {
      const fonte = await inserirFonteDaConferencia(preparo);
      const encerrar = await iniciarServico(ambiente.portaHttps, caPem, ambiente.arquivoConfig);
      try {
        const bloqueiosConferidos = await conferirBloqueiosDaConferencia(fonte);
        const conferido = await conferirConferenciaConcorrente(bloqueiosConferidos);
        await conferirPreviaConferidaEDevolucao(conferido);
      } finally {
        await encerrar();
      }
    } finally {
      await preparo.cliente.end();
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
