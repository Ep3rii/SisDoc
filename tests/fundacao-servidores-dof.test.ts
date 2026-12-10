import { describe, it } from 'vitest';
import { registrarAmbienteFundacao } from './apoio/fundacao/ambiente';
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
import { conferirFonteAlterada } from './apoio/fundacao/preconferencia-dof/fonte-alterada';
import {
  conferirProvaDaFonte,
  inserirFonteDaPreconferencia,
  prepararPreconferenciaDof,
} from './apoio/fundacao/preconferencia-dof/prova-fonte';
import { conferirFichaEReferencias } from './apoio/fundacao/servidores/busca-ficha-referencias';
import {
  carregarVolumeDeBusca,
  conferirBuscaPorTermos,
  prepararBusca,
} from './apoio/fundacao/servidores/busca-preparacao';
import { caPem } from './apoio/fundacao/constantes';
import { iniciarServico } from './apoio/fundacao/processos';

// Busca de servidores e fluxos HTTP da DOF sobre a base recém-instalada. A busca carrega ~35 mil pessoas
// primeiro, e os fluxos da DOF rodam depois, sobre o mesmo volume. Cada it é uma sequência de fases que
// dependem do estado deixado pelas anteriores; serviço e cliente fecham nos mesmos finally do original.
describe('fundação em recursos descartáveis', () => {
  const ambiente = registrarAmbienteFundacao({ instalado: true });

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
});
