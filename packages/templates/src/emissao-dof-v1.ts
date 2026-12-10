import type { SnapshotEmissaoDof } from '@sisdoc/contratos';
import { escapar } from './html';
import { valoresVariaveisDof } from './variaveis-dof';
import { ESTILO_EMISSAO_DOF_V1 } from './dof-v1/estilo-dof-v1';
import {
  blocosDofV1,
  cabecalhoDofV1,
  dadosServidorDofV1,
  fechamentoDofV1,
  tabelaAnualDofV1,
} from './dof-v1/secoes-dof-v1';

/** Monta DOF do snapshot oficial e rejeita variáveis ausentes ou malformadas em blocos ativos. */
export function renderizarEmissaoDofV1(dados: SnapshotEmissaoDof): string {
  const variaveis = valoresVariaveisDof(dados);
  // Os blocos vêm primeiro: uma variável inválida recusa a emissão antes de montar o restante.
  const blocos = blocosDofV1(dados, variaveis);
  const cpf = variaveis.get('cpf') ?? '';
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>DOF ${escapar(dados.numeroFormatado)}</title>
<style>${ESTILO_EMISSAO_DOF_V1}</style></head><body>
${cabecalhoDofV1(dados)}
${dadosServidorDofV1(dados, cpf)}
${tabelaAnualDofV1(dados.resultado)}
<div class="pagina2">
${blocos}
${fechamentoDofV1(dados)}
</div>
</body></html>`;
}
