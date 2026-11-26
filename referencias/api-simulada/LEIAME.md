# API externa simulada (amostras 100% fictícias)

Amostras do contrato que o SisDoc espera da API externa consultada pelo pull
(`specs/000-baseline/contracts/api-pull.md`). Nenhum dado é real: nomes e matrículas são inventados;
os CPFs são gerados com dígitos verificadores válidos a partir de índices sintéticos
(`cpfFicticioSimulado` em `tests/apoio/api-simulada.ts`).

- `pagina-exemplo.json`: uma página com `itens`, `proximo_cursor` (`null` na última página) e
  `cursor_final` (guardado como cursor do próximo pull). Cada item é o pacote de uma pessoa:
  `pessoa`, `matriculas[]` (com `vinculos[]`, e em cada vínculo `historico_funcional[]` e
  `historico_financeiro[]`), `dependentes[]` e `removido`.
  - O terceiro item é **propositalmente inválido** (CPF com dígito verificador errado e um campo
    fora do dicionário) para mostrar que ele vira ocorrência `rejeitada` sem abortar os demais.
  - O quarto item tem `removido: true`: vira ocorrência `removida` para conferência; nada é apagado.

Contrato:

- `GET <url>/v1/pessoas?alterado_desde=<cursor>&limite=1..50`, com `Authorization: Bearer <token>`.
- Sem `alterado_desde`, a busca é completa. Na paginação, repetir com `alterado_desde = proximo_cursor`
  até `proximo_cursor = null`.
- Colunas com os nomes lógicos do dicionário (`specs/000-baseline/data-model.md`); campo desconhecido
  rejeita a linha com motivo, sem tradução de nomes. Campo ausente é tratado como vazio.

O servidor simulado usado nos testes fica em `tests/apoio/api-simulada.ts` e só escuta em `127.0.0.1`.
