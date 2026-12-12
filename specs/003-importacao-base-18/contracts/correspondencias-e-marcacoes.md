# Contrato: tabelas de correspondência, marcações de evento e pendências da área (US7, FR-014, FR-019, FR-058, FR-059)

Base: `/api/v1`, ação `administrar_importacao` (só admin). Quem aprova é a área; o admin registra
o que ela aprovou, com a referência da aprovação (Clarifications de 11/12/2026). Decisão em
[research.md](../research.md) R16.

## 1. Tipos de correspondência

| Tipo            | Código da origem                       | Valor no núcleo                                                     | Regra |
| --------------- | -------------------------------------- | ------------------------------------------------------------------- | ----- |
| `afastamento`   | `afastamento_licenca.tipo_afastamento` | `historico_funcional.tipo` (um dos tipos atuais)                    | X3    |
| `ferias_status` | `ferias.status`                        | `historico_funcional.situacao` (`GOZADAS`, `PARCIAL`, `PROGRAMADA`) | X4    |
| `cod_vinculo`   | `vinculo.cod_vinculo`                  | `regime_juridico` e `tipo_vinculo`                                  | X5    |
| `tipo_mudanca`  | `historico_vinculo.tipo_mudanca`       | `historico_funcional.tipo`                                          | X6    |

Valor fora da lista atual é recusado no registro (400): tipo novo só por revisão da spec
(FR-015). Todos os tipos dependem da P5; sem versão registrada, toda linha do tipo é rejeitada.

## 2. `GET /admin/correspondencias?tipo={tipo}`

- **Resposta 200**: versão vigente (a mais recente) e as anteriores, sem itens:

```text
{ vigente: { id, versao, referenciaAprovacao, registradaPor, registradaEm,
             itens: [{ codigoOrigem, valor }] } | null,
  anteriores: [{ id, versao, referenciaAprovacao, registradaPor, registradaEm, totalItens }] }
```

- Sem auditoria (catálogo sem dado pessoal).

## 3. `POST /admin/correspondencias`

- **Corpo**:

```text
{ tipo, referenciaAprovacao: string (3 a 200),
  itens: [{ codigoOrigem: string (1 a 60), valor }] (1 a 200, sem código repetido) }
```

- Grava uma **versão nova** completa (não edita a anterior; as versões são imutáveis).
- **Resposta 201**: `{ id, versao }`. A próxima conferência usa essa versão e a grava na carga
  (FR-059).
- **Auditoria**: `correspondencia_registrada` (tipo, versão, referência, total de itens).

## 4. Marcações de evento

### `GET /admin/eventos?semMarcacao=true|false`

- **Resposta 200**:

```text
{ itens: [{ codEvento, nomeEvento, tipoEvento,
            marcacao: { baseIpam, baseInss, usarEmDof, usarEmDtc, referenciaAprovacao,
                        registradoPor, registradoEm } | null,
            linhasAfetadas: number }] }
```

- `linhasAfetadas` = lançamentos da última conferência com esse evento.

### `PUT /admin/eventos/{codEvento}/marcacao`

- **Corpo**: `{ baseIpam, baseInss, usarEmDof, usarEmDtc: boolean, referenciaAprovacao }`, com a
  referência de 3 a 200 caracteres.
- Encerra a marcação vigente (`substituida_em`) e grava a nova, com quem e quando (FR-019).
- 404 para evento que nenhuma carga gravou.
- **Auditoria**: `evento_marcado` (código do evento, referência).

## 5. `GET /admin/importacoes/pendencias-area`

- Pendências para a área a partir da última conferência concluída (FR-058; US7 cenas 2 e 3):

```text
{ cargaId, codigosSemCorrespondencia: [{ tipo, codigoOrigem, linhasAfetadas }],
  eventosSemMarcacao: [{ codEvento, nomeEvento, linhasAfetadas }],
  marcacoesDivergentes: [{ codEvento, campo, noPacote, noSisDoc }] }
```

- Sem auditoria (códigos e contagens).

## 6. Testes

- O registro pela tela (US7 cenas 2 e 4) e o reenvio com a correspondência nova (Independent Test
  da US7).
- Nos testes de US1 a US3, as tabelas de teste (X3 a X6) e as marcações são pré-registradas
  direto no banco descartável (Assumptions da spec).
