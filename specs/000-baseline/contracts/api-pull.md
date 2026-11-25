# Contrato: API externa consultada pelo pull (canal `api`)

Contrato que o SisDoc **espera** da API externa (FR-031). Enquanto a API real não existir,
ele é atendido pela API simulada dos testes (`tests/apoio/api-simulada.ts`). A API é só
leitura: o SisDoc nunca escreve nela.

## Acesso

- HTTPS; credencial (token *Bearer*) lida de arquivo fora do repositório
  (`sincronizacao.credencialArquivo`, como hoje).
- Timeout, repetição de falhas temporárias e respeito a `429` + `Retry-After`: como hoje.

## Endpoint

```http
GET {url}/v1/pessoas?alterado_desde={cursor}&limite={n}
Authorization: Bearer {token}
```

- `alterado_desde` ausente = busca completa. `limite` de 1 a 50 (configurável).
- Resposta `200`:

```json
{
  "itens": [ { "pessoa": { }, "matriculas": [ ], "dependentes": [ ], "removido": false } ],
  "proximo_cursor": "texto opaco ou null",
  "cursor_final": "texto opaco"
}
```

- Paginação: repetir com `alterado_desde = proximo_cursor` até `proximo_cursor = null`;
  então guardar `cursor_final` como cursor do próximo pull.

## Item (pacote de uma pessoa)

- `pessoa`: objeto com as colunas lógicas de `pessoa` do [dicionário](../data-model.md).
- `matriculas[]`: `{ matricula, matricula_2, vinculos: [ { colunas de vinculo,
  historico_funcional: [ ], historico_financeiro: [ ] } ] }`.
- `dependentes[]`: colunas de `dependente` sem `cpf_titular` (é o da pessoa).
- `removido: true`: a pessoa deixou de existir na origem → ocorrência `removida` para
  conferência; nada é apagado.
- Datas `AAAA-MM-DD`, horas `HH:MM`, valores monetários como texto `"1234.50"`.
- Campos desconhecidos no item: o item é rejeitado com motivo (sem mapeamento silencioso).

## Comportamento do SisDoc

| Situação | Comportamento |
| --- | --- |
| Intervalo completo (padrão 720 min) ou horário fixo atingido | Pull incremental |
| Administrador pede | Pull incremental ou completo imediato |
| Pull sem mudanças e sem ocorrências | Nenhuma carga gravada; atualiza só o estado do pull |
| Pull com mudanças ou ocorrências (rejeição, divergência, `removido`) | Uma carga `canal=api`, com relatório e desfazer |
| Primeiro pull (sem cursor guardado) | Executado como completo |
| 5 falhas seguidas | Suspende por `pausaDisjuntorMinutos` e avisa |
| Último sucesso > 2× intervalo | Aviso de atraso na tela de importação |
| Outra carga em andamento | Pull aguarda; nunca grava em paralelo |
| Serviço parado na hora prevista | Um pull de recuperação ao subir |

## Configuração (bloco `sincronizacao` da configuração externa)

| Chave | Padrão | Faixa | Observação |
| --- | --- | --- | --- |
| url | — | https | Obrigatória para ativar o pull |
| credencialArquivo | — | caminho absoluto | Fora do repositório |
| intervaloMinutos | 720 | 5 a 10080 | Ignorado se `horarios` for informado |
| horarios | — | lista `HH:MM` | Ex.: `["06:00","18:00"]` |
| limitePagina | 50 | 1 a 50 | |
| timeoutMs | 10000 | 100 a 60000 | |
| pausaDisjuntorMinutos | 15 | 1 a 1440 | |

Sem o bloco `sincronizacao`, o pull fica desativado e a importação funciona só por arquivo.

Estado do pull em `importacao.pull_estado` (cursor, último sucesso, última tentativa, último resultado,
última carga, próximo previsto, falhas seguidas e suspensão). Endpoints do SisDoc: `GET /api/v1/sincronizacao/situacao`
(todos os perfis) e `POST /api/v1/admin/sincronizacoes` com `{ "tipo": "incremental" | "completa" }` (administrador).
