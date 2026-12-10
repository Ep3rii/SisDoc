// Exportação da auditoria em CSV (fatia 9; contracts/auditoria.md §2).
import { BadRequestException } from '@nestjs/common';
import type { ItemAuditoria } from '@sisdoc/contratos';

export const LIMITE_EXPORTACAO = 10000;

/** Data e hora em São Paulo, "dd/mm/aaaa hh:mm:ss". */
export function dataHoraSaoPaulo(valor: Date): string {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(valor)
      .map((parte) => [parte.type, parte.value]),
  );
  return `${partes.day}/${partes.month}/${partes.year} ${partes.hour}:${partes.minute}:${partes.second}`;
}

/** Nome do arquivo da exportação, "auditoria-AAAAMMDD-HHMMSS.csv", no horário de São Paulo. */
export function nomeArquivoExportacao(agora: Date): string {
  const [data, hora] = dataHoraSaoPaulo(agora).split(' ');
  const [dia, mes, ano] = data.split('/');
  return `auditoria-${ano}${mes}${dia}-${hora.replaceAll(':', '')}.csv`;
}

/** Célula que começa como fórmula de planilha (=, +, -, @) é prefixada com "'" (injeção de CSV). */
export function celulaSegura(valor: string): string {
  return /^[=+\-@]/.test(valor) ? `'${valor}` : valor;
}

/** Linhas do CSV: Data, Usuário, Matrícula do usuário, Ação, Alvo. Acima de 10.000 linhas, 400. */
export function linhasCsv(itens: readonly ItemAuditoria[]): string[][] {
  if (itens.length > LIMITE_EXPORTACAO) throw new BadRequestException('Reduza o período: o limite é 10.000 linhas.');
  return [
    ['Data', 'Usuário', 'Matrícula do usuário', 'Ação', 'Alvo'],
    ...itens.map((item) =>
      [
        dataHoraSaoPaulo(new Date(item.em)),
        item.usuarioNome ?? 'Não identificado',
        item.usuarioMatricula ?? '',
        item.frase,
        item.alvo?.rotulo ?? '',
      ].map(celulaSegura),
    ),
  ];
}
