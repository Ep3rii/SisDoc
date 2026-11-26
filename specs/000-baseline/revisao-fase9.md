# Revisões da Fase 9 (T073 e T076)

Registro das verificações de 26/11/2026 no worktree `C:\SisDocSpec`. Feitas sobre o código, sem dados
reais e sem acesso à Produção. Os itens marcados **Decisão** dependem do responsável. Os outros são
melhorias que ainda não foram implementadas.

## T073: ocorrências de carga (princípio II)

**Confirmado.** Divergências e registros removidos na origem viram `importacao.carga_ocorrencia`
(tabela, posição, tipo, motivo), e o dado não é corrigido nem apagado.

- A tabela de ocorrências é imutável: o gatilho `carga_ocorrencia_imutavel` impede alterá-la.
- Os tipos aceitos são `rejeitada`, `divergente` e `removida`.
- A posição é a linha do arquivo (contando o cabeçalho) ou o número do item no pull.
- Um registro ausente numa carga completa vira ocorrência com posição nula, porque não existe linha de
  origem para ele.
- Passaram os testes `importacao`, `importacao-falhas`, `mapeamento-sincronizacao` e `sincronizacao`:
  35 testes.

**Ressalvas.**

1. **Decisão.** Uma carga de arquivo sem nenhuma inclusão ou alteração não é gravada. As divergências e
   as remoções que ela tiver aparecem só no relatório da validação e não chegam a `carga_ocorrencia`. No
   pull, a carga é gravada mesmo quando só tem ocorrências. Falta decidir se o arquivo deve ter o mesmo
   comportamento.
2. O contrato `contracts/layout-carga.md` pede, para divergentes, "linha + campos". Hoje a mensagem
   informa a linha, mas não diz quais campos diferem.
3. No pull completo, um item marcado como removido gera duas ocorrências para a mesma pessoa: a do item e
   a de "ausente do pacote completo". Nenhum dado se perde; o efeito é ruído na conferência.
4. Falta cobertura de teste para quatro casos:
   - a divergência gravada pelo canal arquivo;
   - o id de histórico que pertence a outro vínculo;
   - a posição nas ocorrências do pull;
   - o tipo `removida` gravado na carga completa por arquivo;
   - além disso, a rota real `GET /api/v1/admin/cargas/:id/ocorrencias` só é testada por mock.

## T076: exposição de dados pessoais (LGPD)

**Sem achado** nos seguintes pontos:

- relatórios e motivos da carga;
- logs do pull;
- erros HTTP, que não expõem detalhes do PostgreSQL;
- auditoria;
- armazenamento no navegador;
- snapshot da emissão, que é cifrado;
- digitação de senha nas CLIs;
- CTPS, habilitação, agência e conta, que são cifrados na carga e nunca são expostos.

**Achados confirmados:**

| Severidade | Achado | Onde |
| --- | --- | --- |
| Média · **Decisão** | A tela Início lista os vínculos sem exigir termo de busca, com nome e CPF completos, para os três perfis. É o comportamento da decisão de consulta anterior à spec. | `apps/api/src/servidores/servidores.ts` (listagem), `apps/web/src/cadastro/servidores.tsx` |
| Média | Quando a pessoa tem um só vínculo, a ficha já abre e carrega o "Cadastro completo" (mãe, pai, PIS, RG, título, endereço), sem o usuário pedir. | `apps/web/src/cadastro/detalhe.tsx`, `apps/web/src/cadastro/referencias.tsx` |
| Média | `GET servidores/:id/referencias` devolve todos os campos 🔒 em toda página, qualquer que seja o tipo pedido. | `apps/api/src/servidores/servidores.ts` (`referencia`) |
| Média (latente) | O painel "Ajustar nesta declaração" da DOF mostra todos os campos do cadastro, inclusive os que a DOF não imprime. | `apps/web/src/dof/use-editor-dof.ts`, `apps/web/src/compartilhado/ajustes-declaracao.tsx` |
| Baixa | A fonte da DTC traz os mesmos campos nos três tipos. Exemplos: o nome do pai vai para a IPAM e para a Comissionado, e o título e o endereço vão para a INSS, mas esses modelos não imprimem esses campos. | `apps/api/src/documentos/consulta-dtc.ts` |
| Baixa | O motivo da exclusão administrativa é texto livre gravado em claro, e é copiado para a auditoria. | `apps/api/src/documentos/admin-documentos.ts`, `documentos.exclusao_documento.motivo` |
| Baixa | A pasta da operação do `recriar-banco` guarda juntos o dump em claro, a cópia da configuração (com as chaves) e o arquivo de usuários. A cópia DPAPI é um arquivo a mais, e o dump em claro continua lá porque é usado na reversão. | `apps/api/src/setup/recriar-banco.ts` (passos 1 a 3) |

**Suspeitos (risco futuro, sem vazamento hoje):**

- Os arquivos `erro-<programa>-*.txt` e o `verificacao-postgres.log` do `recriar-banco` podem conter
  trechos de linha do banco numa falha de COPY.
- A CLI de importação imprime a mensagem de qualquer `Error` que não tenha `code`.
- O CPF vai na query string da busca. Hoje nada registra esse acesso.

**Informativo · Decisão:**

- As ocorrências `removida` citam o UUID interno da pessoa.
- A ficha mostra o CPF completo dos dependentes.

## Corrigido durante a Fase 9

- Os editores da DOF e da DTC pediam referências dos tipos antigos `eventos_funcionais` e `periodos_ipam`,
  e a API recusava com 400. Correções:
  - os editores passaram a usar `historico_funcional`;
  - a DTC usa os períodos IPAM do rascunho (R6);
  - as sugestões de bloco da DOF usam os campos do histórico novo;
  - os mocks das telas agora validam a consulta com o schema da API.
- O cartão de sincronização ficava em "Carregando situação..." para sempre quando a consulta falhava.
  Agora mostra um alerta com a opção de tentar de novo.
