# Atualização mínima do banco para B1 e B2 (decidida em 27/11/2026)

**Situação**: **decidida**. Em 27/11/2026 o responsável escolheu aplicar esta mudança
recriando o banco da Produção (`npm run recriar-banco`), que ainda não tem servidores nem
documentos. Entram os três itens e também os dois opcionais. Não haverá script de atualização.
Depois da troca, o registro das aprovações de modelo é refeito (`npm run aprovar-modelo`).
Este documento descreve a menor mudança que destrava a emissão pelo analista (B1) e o
encaminhamento da DTC (B2). Detalhes em
[research.md](../research.md) R3 e R4.

## O que muda

Só corpos de função e uma trigger. Nenhuma tabela, coluna, índice, dado ou entrada do
dicionário (`specs/000-baseline/data-model.md`) muda.

| # | Objeto | Hoje | Proposto |
| --- | --- | --- | --- |
| 1 | `documentos.validar_emissao_aprovacao()` (`esquema.sql:741-766`) | emitente com papel `coordenador` ou `admin` (`:758`) | o `SELECT ... INTO dados` passa a trazer `d.criado_por AS autor`, e a condição vira `u.ativo AND (u.papel = 'coordenador' OR (u.papel = 'analista' AND u.id = dados.autor))` (ver [research.md](../research.md) R3) |
| 2 | `documentos.validar_encaminhamento_dof()` (`esquema.sql:771-818`) | `tipo_documento IS DISTINCT FROM 'DOF'` recusa (`:778`); admin pode encaminhar e encerrar (`:782-786`, `:794-804`) | `tipo_documento IS NULL` recusa; sem o admin |
| 3 | trigger nova `cargo_encaminhado` em `documentos.documento_cargo_comissionado` | não existe (só bloco `:2469` e período `:2770`) | `BEFORE INSERT OR UPDATE OR DELETE ... EXECUTE FUNCTION documentos.proteger_filho_encaminhado()` |

Opcional no mesmo pacote, com efeito funcional: aceitar qualquer coordenador ativo em
`validar_devolucao_conferido_dof` (`esquema.sql:613-620`), como já acontece na DTC (`:648`), para
que as DOFs já conferidas pelo próprio autor analista sem encaminhamento possam ser devolvidas
([research.md](../research.md) R14).

Opcional no mesmo pacote (endurecimento da D1, sem efeito funcional porque a API já barra):
tirar o admin de `validar_conferencia_dof` (`:548`), `validar_conferencia_dtc` (`:588`),
`validar_devolucao_conferido_dof` (`:615`) e `validar_devolucao_conferido_dtc` (`:648`).

## Como seria aplicada

1. `esquema.sql` recebe os corpos novos: toda instalação nova já nasce com eles.
2. A Produção recebe um script de atualização próprio (por exemplo,
   `apps/api/src/setup/atualizar-funcoes-002.sql` com um comando `npm run atualizar-banco-002`),
   fora do procedimento normal de atualização:
   - backup verificado antes, como em `specs/000-baseline/contracts/troca-producao.md`;
   - uma transação com os `CREATE OR REPLACE FUNCTION` e o `CREATE TRIGGER IF NOT EXISTS`
     equivalente (`DROP TRIGGER IF EXISTS` + `CREATE TRIGGER`);
   - idempotente (rodar duas vezes não muda nada) e com reversão para os corpos anteriores;
   - sem indisponibilidade além do reinício do serviço.
3. Testes: `tests/fundacao.test.ts` ("protege os estados do documento", `:847-1016`) ganha
   analista autor emitindo (aceito), analista não autor (`23514`), encaminhamento de DTC
   aceito e alteração de cargo com encaminhamento aberto recusada; `tests/esquema-baseline.test.ts`
   continua verde; um teste novo aplica o script num banco criado pelo `esquema.sql` anterior
   e compara o catálogo de funções com o de uma instalação nova.

## Por que não há saída sem banco

- B1: o emitente gravado tem de ser quem emitiu (princípio VII). Gravar um coordenador no
  lugar do analista falsifica o registro, e omitir `emissao_aprovacao` desliga a emissão da
  aprovação formal do modelo (princípio V, FR-018).
- B2: não existe outra estrutura para guardar destinatário e data de um envio. Usar a
  auditoria como fila transformaria um registro imutável em estado.

## Impacto se não for autorizada

- O analista não emite. "Emitir agora" não aparece para ele (a tela segue a matriz), e a
  fila de emissão é só do coordenador. US3 cena 6 e parte de FR-015a ficam fora.
- A DTC segue o paliativo: o autor confere e qualquer coordenador emite ou devolve. Não há
  destinatário, nem "Retirar encaminhamento", nem "Aguardando minha conferência" para DTC.
  US4 cena 3 e parte de FR-013 ficam atendidas só em parte.
- Todas as outras fatias seguem sem mudança no banco.
