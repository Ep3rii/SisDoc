# Contrato: CLI `npm run importacao-base` (aceite, medição e operação)

Mesma entrada do processo filho ([research.md](../research.md) R1), para rodar a conferência, a
gravação e o desfazer pelo terminal, com a configuração da instalação (`SISDOC_CONFIG` ou o
caminho padrão) e o código compilado. Substitui `npm run importacao` na fatia 9.

## 1. Comandos

```sh
npm run importacao-base -- --conferir --pacote <zip fora do repositório> --usuario <matrícula admin> [--data-corte AAAA-MM-DD] [--metricas <json>]
npm run importacao-base -- --gravar <id da carga> --usuario <matrícula admin> --confirmar <SHA-256 do pacote> [--metricas <json>]
npm run importacao-base -- --desfazer <id da carga> --usuario <matrícula admin> --motivo "<texto>" [--metricas <json>]
npm run importacao-base -- --situacao <id da carga>
npm run importacao-base -- --cancelar <id da carga> --usuario <matrícula admin>
npm run importacao-base -- --ajuda
```

- `--usuario`: matrícula de administrador ativo, registrada na carga.
- `--pacote`: recusado se estiver dentro do repositório.
- `--gravar` exige `--confirmar` com o resumo do pacote mostrado pela conferência (mesma regra
  do diálogo da tela; FR-041).
- Respeita a exclusividade (R14) e a liberação (R22): sem `importacao.base18Liberada`, só roda
  contra banco que não seja o da instalação configurada como Produção
  (`importacao.ambiente = "teste"`).
- O terminal mostra fase, progresso por planilha, contagens e as 20 maiores causas raiz, sem
  valores de campo.

## 2. Métricas (`--metricas`)

JSON sem dados pessoais, para o relatório de aceite (SC-004, SC-006, SC-007, SC-009):

```text
{ carga, tarefa, inicio, fim, duracaoSegundos,
  fases: [{ fase, inicio, fim }],
  memoria: { picoRssMb, picoHeapMb, amostras },
  progresso: { intervaloMaximoSegundos },
  lotes: { total, duracaoMaximaSegundos },
  contagens: { porPlanilha, porRegra } }
```

Gravar o arquivo fora do repositório. O relatório de aceite cita só os números.

## 3. Códigos de saída

`0` concluída; `2` pacote recusado; `3` conflito (outra carga ativa, desfazer recusado);
`4` interrompida; `1` erro inesperado.
