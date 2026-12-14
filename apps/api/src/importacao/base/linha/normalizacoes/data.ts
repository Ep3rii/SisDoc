// G6 e G7: datas (spec 003, FR-024, FR-025). `aaaa-mm-dd` válida passa; `dd/mm/aaaa` válida é normalizada (G6);
// qualquer outro formato, ou data impossível (30/02, mês 13, dia 00), rejeita a linha (G7).
import { normalizacao, rejeicao, semMudanca, type PassoCampo } from '../ocorrencia-linha';

const ISO = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const BRASILEIRA = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/;

function bissexto(ano: number): boolean {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

export function diasDoMes(ano: number, mes: number): number {
  if (mes === 2) return bissexto(ano) ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
}

function dataExiste(ano: number, mes: number, dia: number): boolean {
  return ano >= 1 && mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasDoMes(ano, mes);
}

export function lerData(campo: string, texto: string): PassoCampo {
  const iso = ISO.exec(texto);
  if (iso && dataExiste(Number(iso[1]), Number(iso[2]), Number(iso[3]))) return semMudanca(texto);
  const brasileira = BRASILEIRA.exec(texto);
  if (brasileira && dataExiste(Number(brasileira[3]), Number(brasileira[2]), Number(brasileira[1]))) {
    const normalizada = `${brasileira[3]}-${brasileira[2]}-${brasileira[1]}`;
    return { texto: normalizada, ocorrencia: normalizacao('G6', campo, texto, normalizada) };
  }
  return { recusa: rejeicao('G7', campo, texto) };
}
