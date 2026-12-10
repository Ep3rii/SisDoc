// Chaves de um item que teve linha recusada: no modo completa, o que veio no envio não é acusado como
// ausente, mesmo quando a linha (ou a pessoa do item) não pôde ser lida.
import { guardarChaveRecusada, type PacoteInterno } from '../importacao/pacote';
import { ehObjeto, objetos, type Objeto } from './item-pull';

const TABELAS_HISTORICO = ['historico_funcional', 'historico_financeiro'] as const;

function guardarChavesDoVinculo(vinculo: Objeto, matricula: unknown, pacote: PacoteInterno): void {
  guardarChaveRecusada('vinculo', { ...vinculo, matricula }, pacote);
  for (const tabela of TABELAS_HISTORICO) {
    for (const linha of objetos(vinculo[tabela])) {
      guardarChaveRecusada(tabela, { ...linha, matricula, numero_vinculo: vinculo.numero_vinculo }, pacote);
    }
  }
}

function guardarChavesDaMatricula(matricula: Objeto, pacote: PacoteInterno): void {
  guardarChaveRecusada('matricula', matricula, pacote);
  for (const vinculo of objetos(matricula.vinculos)) guardarChavesDoVinculo(vinculo, matricula.matricula, pacote);
}

/** Guarda as chaves de todas as linhas do item, na ordem pessoa, matrículas (com vínculos) e dependentes. */
export function guardarChavesDoItem(item: Objeto, pacote: PacoteInterno): void {
  const pessoa = ehObjeto(item.pessoa) ? item.pessoa : {};
  guardarChaveRecusada('pessoa', pessoa, pacote);
  for (const matricula of objetos(item.matriculas)) guardarChavesDaMatricula(matricula, pacote);
  for (const dependente of objetos(item.dependentes))
    guardarChaveRecusada('dependente', { ...dependente, cpf_titular: pessoa.cpf }, pacote);
}
