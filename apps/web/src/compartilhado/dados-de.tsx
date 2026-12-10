import type { JSX } from 'react';

/**
 * "Dados de dd/mm hh:mm" (spec 002 FR-030; auditoria, Cabeçalho): quando a tela leu do cadastro os dados que
 * mostra, no fuso de São Paulo. Sem mudança na API nesta fatia, é o momento da leitura; a data da última
 * importação para todos os perfis exige um campo novo na resposta de situação (auditoria, "inferido").
 */
export function DadosDe({ momento }: { momento: Date }): JSX.Element {
  const texto = momento
    .toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    .replace(/,\s*/, ' ');
  return <p className="dados-de">Dados de {texto}</p>;
}
