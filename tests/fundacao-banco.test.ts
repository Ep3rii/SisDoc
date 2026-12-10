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

// Restrições do próprio banco sobre a base recém-instalada; só o último teste grava dados (COMMIT).
describe('fundação em recursos descartáveis', () => {
  const ambiente = registrarAmbienteFundacao({ instalado: true });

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
});
