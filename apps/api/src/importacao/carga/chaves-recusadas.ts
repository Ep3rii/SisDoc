// Chaves de linhas recusadas na leitura: vieram no envio, então o modo completa não as acusa como ausentes.
import type { ChaveRecusada, PacoteInterno } from '../pacote';
import { chaveVinculo } from './apuracao-carga';

export type ChavesRecusadas = {
  pessoa: string[];
  matricula: string[];
  vinculo: string[];
  dependente: [string, number][];
  historico_funcional: number[];
  historico_financeiro: number[];
};

function guardarChaveRecusadaNaCarga(recusadas: ChavesRecusadas, r: ChaveRecusada): void {
  switch (r.tabela) {
    case 'pessoa':
      if (r.chave.cpf !== undefined) recusadas.pessoa.push(r.chave.cpf);
      break;
    case 'matricula':
      if (r.chave.matricula !== undefined) recusadas.matricula.push(r.chave.matricula);
      break;
    case 'vinculo':
      if (r.chave.matricula !== undefined && r.chave.numero_vinculo !== undefined)
        recusadas.vinculo.push(chaveVinculo(r.chave.matricula, r.chave.numero_vinculo));
      break;
    case 'dependente':
      if (r.chave.cpf_titular !== undefined && r.chave.seq !== undefined)
        recusadas.dependente.push([r.chave.cpf_titular, r.chave.seq]);
      break;
    default:
      if (r.chave.id !== undefined) recusadas[r.tabela].push(r.chave.id);
  }
}

export function chavesRecusadasDoPacote(pacote: PacoteInterno): ChavesRecusadas {
  const recusadas: ChavesRecusadas = {
    pessoa: [],
    matricula: [],
    vinculo: [],
    dependente: [],
    historico_funcional: [],
    historico_financeiro: [],
  };
  for (const r of pacote.recusadas ?? []) guardarChaveRecusadaNaCarga(recusadas, r);
  return recusadas;
}
