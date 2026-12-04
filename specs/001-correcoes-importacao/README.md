# 001: correções da importação, das mensagens e da busca

Correções de defeitos confirmados no código durante o levantamento da importação unificada
(27/11/2026). O banco não muda e o layout aceito continua o mesmo. A importação pelas 3 planilhas
(Dados Funcionais, Histórico Funcional, Histórico Financeiro) será a spec seguinte. *(Nota de 04/12/2026: a spec seguinte passou a ser a da importação única da base de 18 tabelas em CSV, decidida pelo responsável nessa data; ver [docs/DADOS_E_IMPORTACAO.md](../../docs/DADOS_E_IMPORTACAO.md#importação-única-da-base-de-18-tabelas).)*

## Corrigido

| Defeito | Antes | Agora |
| --- | --- | --- |
| Matrícula 2 repetida (no envio ou já usada por outra matrícula) | A carga inteira, ou o pull, caía com erro 500 por violar o UNIQUE de `matricula_2`. | Vira ocorrência "divergente", com a posição. A matrícula e os vínculos e históricos dela não são gravados, e o restante da carga segue. Vale para arquivo e pull. |
| Desfazer uma carga cujo valor único (por exemplo, a matrícula 2) foi reutilizado | Erro 500. | Erro 409 com orientação. |
| Linha informada na ocorrência | Saía errada quando a planilha tinha linhas em branco. | É a linha real da planilha, em CSV e XLSX. |
| Motivo de recusa | Saía em inglês, com o nome técnico da coluna ("data_admissao: Invalid input…"). | Sai em português, com o rótulo legível ("Data de admissão: campo obrigatório não preenchido."), lista todos os problemas da linha, nunca mostra o valor recebido e cabe no limite também no pull. |
| Modo completa | Um registro que veio numa linha recusada também aparecia como "ausente". | Uma chave presente no envio não conta como ausente. |
| Contagens do relatório | Não incluíam as divergências da leitura. | Incluem. |
| Busca por CPF pela tela | Não funcionava; o CPF era buscado como matrícula. | CPF pontuado busca por CPF. 11 dígitos sem pontuação buscam por CPF e matrícula 2 ao mesmo tempo. Vale para o Início, o topo e a seleção da DTC. |
| Importação › Cargas com falha | O botão "Atualizar" sumia, e o alerta global continuava na tela depois de uma nova tentativa bem-sucedida. | Um único alerta no painel, junto do botão "Atualizar". |

Mudança de comportamento: no CSV, uma linha só com separadores (`;;;`) passa a ser tratada
como linha em branco, igual ao XLSX. Antes ela era recusada por campo obrigatório.

## Pendências registradas (não corrigidas aqui)

- Mesma classe de falha em outra tabela: o UNIQUE `dependente (pessoa_id, cpf_dependente_hash)`
  ainda pode derrubar a carga quando, no mesmo envio, um dependente troca de CPF e outro recebe
  o CPF antigo.
- A divergência "matrícula de outra pessoa" ainda grava os vínculos na pessoa já cadastrada,
  enquanto a da matrícula 2 retém tudo. A regra será unificada na spec da importação única da base de 18 tabelas (antes prevista como spec das 3 planilhas).
- O motivo mostra só o primeiro problema de cada coluna. Uma segunda regra violada na mesma
  coluna, como FERIAS e EVENTO no tipo, só aparece depois de corrigir a primeira.
- No pull completo, um item `removido` gera duas ocorrências para a mesma pessoa.
- Uma linha recusada cuja própria chave é inválida, como um CPF com dígito errado, não protege
  o registro existente de aparecer como ausente.
