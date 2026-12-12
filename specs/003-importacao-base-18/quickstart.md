# Quickstart: validar a 003-importacao-base-18

Roteiros que provam a feature de ponta a ponta. Há três ambientes, e nenhum deles usa o banco, a
configuração ou os serviços da Produção:

| Ambiente                       | Dados                                                                          | Onde roda                                                   |
| ------------------------------ | ------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| **CI** (seções 1 a 8)          | Sintéticos, pequenos, gerados pelos testes (`tests/apoio/base18-sintetica.ts`) | Linux e Windows, PostgreSQL descartável (embedded-postgres) |
| **Volume sintético** (seção 8) | 1 milhão de lançamentos gerados em fluxo                                       | Fluxo agendado, com `SISDOC_TESTE_VOLUME=1`                 |
| **Aceite** (seções 9 e 10)     | Base fictícia limpa e suja, **fora do repositório**                            | Servidor de teste com a mesma configuração da Produção      |

Os arquivos marcados _(novo)_ são criados na fatia indicada; até lá, o roteiro não se aplica.
Contratos em [contracts/](contracts/), entidades em [data-model.md](data-model.md).

## Pré-requisitos

- Node conforme `.nvmrc`; `npm ci`; `npm run build`.
- Forma geral:

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" <arquivos>
```

- `npm run lint` e `npm run formatar:conferir` passam antes de cada commit (Q12).

## 1. Esquema e de-para (fatia 1)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/esquema-baseline.test.ts tests/esquema-nucleo-ampliado.test.ts \
  tests/importacao-base-depara.test.ts tests/importacao-base-versoes.test.ts \
  tests/modelos-oficiais.test.ts tests/preconferencia-dof.test.ts
```

Esperado:

- o banco descartável nasce do `esquema.sql` com as tabelas e colunas de
  [data-model.md](data-model.md), e o dicionário `specs/000-baseline/data-model.md` bate com o
  esquema;
- cada um dos 214 campos tem exatamente um destino ou "só cruzamento"; cada destino existe;
- o SHA-256 do de-para e do catálogo bate com a versão;
- os PDFs oficiais saem idênticos e a pré-conferência da DOF não muda (compatibilidade, seção 6 do
  data-model);
- a importação de 6 tabelas e o pull atuais continuam passando nos testes deles.

## 2. Leitor em fluxo e regras do pacote (fatia 2)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/importacao-base-zip-fluxo.test.ts tests/importacao-base-csv-fluxo.test.ts \
  tests/importacao-base-pacote.test.ts tests/importacao-base-recebimento.test.ts
```

Esperado:

- ZIP com nome fora da lista, planilha faltando, planilha repetida em outra pasta, arquivo vazio,
  fora de UTF-8, manifesto divergente, coluna obrigatória ausente, senha, CRC errado, taxa de
  100:1, ZIP64 e bomba de compressão: recusa com a regra e o arquivo, e o preparo continua vazio;
- caractere UTF-8 partido entre dois pedaços, BOM, CRLF, aspas e cabeçalho em outra ordem são
  lidos certo; o analisador incremental dá o mesmo resultado do atual em propriedades geradas
  (fast-check);
- o envio sem data de corte (sem manifesto) ou com data futura é recusado antes da leitura;
- o pacote some do diretório de pacotes ao fim da leitura, também em recusa e cancelamento;
- outra conferência ativa: 409 com a situação dela.

## 3. Regras de linha, chaves, integridade e cascata (fatia 3)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/importacao-base-regras-linha.test.ts tests/importacao-base-regras-chaves.test.ts \
  tests/importacao-base-integridade.test.ts tests/importacao-base-cascata.test.ts \
  tests/importacao-base-catalogo.test.ts
```

Esperado:

- para cada regra ativa do catálogo (G, N, K, X3 a X6), um caso que a dispara e um que não;
- cada normalização (G6, G8, G10, G11a, K1, K2, K8a) gera `normalizada` com o original e o
  normalizado, e "valor omitido" em campo sensível;
- vínculo com matrícula do SIARH repetida: os dois rejeitados (K6), e cada linha filha aponta o
  vínculo como causa raiz, com a contagem por planilha (US2 cena 1);
- a cascata de pessoa → vínculo → avaliação → fator aponta a pessoa, não a intermediária;
- `tipo_afastamento` sem correspondência: linha rejeitada e pendência com o código e a contagem
  (US7 cena 3).

## 4. Coerência e recálculo (fatia 4)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/importacao-base-coerencia.test.ts tests/importacao-base-recalculo.test.ts
```

Esperado:

- C1 a C18 geram aviso, com as leituras de [medicao-regras-cr.md](medicao-regras-cr.md) (C3
  lacuna, C10 interstício, C11 pelo fim do gozo, C15 conjuntos de fatores, C17 lista de campos);
- falta de linha rejeitada no mesmo pacote aponta a causa raiz em vez de marcar a falta;
- R1 a R7 gravam o recebido e avisam com esperado e recebido; com linha de entrada rejeitada,
  "não recalculado" com a causa raiz (US2 cena 5);
- N20 e N23 rodam também em linhas rejeitadas em cascata;
- R5 e N30 com início em 29/02 dão 28/02 em ano não bissexto;
- X1 na primeira carga (evento sem marcação) e X2 (marcação diferente) como aviso; N37 não roda sem
  `base_ipam` aprovada.

## 5. Comparação, gravação, cancelamento e retomada (fatia 5)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/importacao-base-comparacao.test.ts tests/importacao-base-gravacao.test.ts \
  tests/importacao-base-cancelamento.test.ts tests/importacao-base-retomada.test.ts \
  tests/importacao-base-concorrencia.test.ts
```

Esperado:

- conferir não muda o núcleo (contagem e resumo de conteúdo iguais antes e depois; US1 cena 3);
- gravar só com conferência do mesmo pacote e sem carga posterior; senão, 409 "Confira o pacote
  de novo" (US3 cena 4);
- reenvio do pacote gravado: 100% `inalterada`, inclusive normalizadas, e nenhuma carga gravada
  (US4 cena 1);
- afastamento com número do ato antes vazio e agora preenchido: `alterar` com aviso, não inclusão
  (US4 cena 4); com dois candidatos, `divergente`;
- registro do banco ausente do pacote: `removida`, nada apagado; ausente porque a linha foi
  rejeitada: sem `removida`;
- cancelar no financeiro: a carga para ao fim do lote em curso, fica `interrompida` com quem e
  quando, e cada lote está inteiro ou ausente (US3 cena 3); queda simulada do processo filho e
  falta de espaço simulada dão o mesmo resultado;
- reenviar o pacote da interrompida: carga nova com `retoma_carga_id`, que grava só o que faltou;
  as contagens finais batem com as de uma gravação sem interrupção (US4 cena 2; SC-006);
- durante a gravação, busca e ficha respondem, e a pré-conferência da DOF mostra o aviso sem
  bloquear; DOF emitida antes da carga continua igual (US3 cenas 2, 5 e 6).

## 6. Desfazer (fatia 6)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/importacao-base-desfazer.test.ts tests/importacao-base-desfazer-conflitos.test.ts
```

Esperado:

- desfazer a carga inicial devolve o núcleo ao estado anterior: mesmas contagens e mesmo resumo de
  conteúdo por tabela (US5 cena 1);
- DOF emitida ou em rascunho com vínculo incluído pela carga: recusa com o documento (US5 cena 2);
- duas cargas no mesmo vínculo: desfazer a mais antiga é recusado e indica a mais nova (US5 cena 3);
- interrompida com retomada viva: recusa e indica a retomada (US4 cena 3);
- desfazer parado no meio pode ser pedido de novo e termina igual.

## 7. Relatório e privacidade (fatia 7)

```bash
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/importacao-base-relatorio.test.ts tests/importacao-base-privacidade.test.ts \
  tests/permissoes.test.ts
```

Esperado:

- contagens por planilha e por regra, cada causa raiz uma vez, filtros por planilha, regra e
  efeito, paginação por cursor;
- o CSV tem uma linha por ocorrência e uma por linha de cascata, com a causa raiz;
- nenhum CPF, nome, endereço, data de nascimento ou valor financeiro da massa sintética aparece na
  API, no CSV, nos logs ou na auditoria (SC-011, versão sintética);
- analista e coordenador recebem 403 em todas as rotas da importação (US7 cena 6).

## 8. Web, canal API e volume (fatias 8 e 9)

```bash
npm run test:visual
node scripts/executar-testes.cjs --exclude "tests/visual/**" \
  tests/interface-dados-importar.test.ts tests/interface-dados-importacoes.test.ts \
  tests/interface-dados-atualizacao.test.ts tests/lgpd-navegador.test.ts \
  tests/importacao-base-correspondencias.test.ts tests/importacao-base-api.test.ts
```

Esperado:

- importar em até 5 cliques e chegar à linha de um problema em até 2 (SC-008);
- fechar a tela durante a conferência e voltar pela rota reabre o passo com o progresso
  (US1 cena 4);
- registrar uma correspondência nova e reenviar: as linhas antes rejeitadas entram (Independent
  Test da US7);
- a mesma massa servida pela API simulada e enviada por ZIP gera o mesmo relatório e as mesmas
  contagens, e a carga é `api` (SC-010); a execução com outra carga ativa não começa e registra o
  motivo (US8 cena 3);
- a auditoria visual passa: telas existentes iguais à linha de base, telas novas acrescentadas.

Volume sintético (fluxo agendado):

```bash
SISDOC_TESTE_VOLUME=1 node scripts/executar-testes.cjs tests/importacao-base-volume.test.ts
```

Esperado: conferência e gravação de 1 milhão de lançamentos com o processo filho abaixo de 768 MB
de memória residente, progresso atualizado a cada 30 s ou menos.

## 9. Aceite com a base fictícia (fatia 10; servidor de teste)

A base fica fora do repositório (`docs/BASE_FICTICIA.md`, seção 2). Nada dela, nem relatório com
linhas, entra no repositório, em issue ou em mensagem.

1. Montar os pacotes únicos, fora do repositório (o script recusa destino dentro do checkout):

```bash
node scripts/montar-pacote-base-ficticia.cjs <pasta com os 7 ZIPs> <pasta de trabalho fora do repositório>
```

2. Rodar o aceite automatizado, que sobe um banco descartável, registra as correspondências de teste
   (X3 a X6) e imprime só contagens:

```bash
SISDOC_BASE_FICTICIA_LIMPA=<.../base-limpa.zip> \
SISDOC_BASE_FICTICIA_SUJA=<.../base-suja.zip> \
SISDOC_BASE_FICTICIA_GABARITO=<.../erros_injetados.csv> \
node scripts/executar-testes.cjs tests/aceite-base-ficticia.test.ts
```

Esperado:

- **SC-001**, base limpa num banco vazio: zero rejeições, normalizações e divergentes; avisos só X1
  (28 eventos) e os DIV conhecidos, cada um pela regra indicada em `docs/BASE_FICTICIA.md`, seção 5;
- **SC-002**, base suja num banco vazio: 100% dos 47.335 erros injetados detectados pela regra do
  tipo e no campo certo; toda outra marcação é cascata atribuída à causa raiz (inclusive as vítimas
  de chave alterada, atribuídas pelo `valor_original` do gabarito) ou aviso DIV conhecido; nenhuma
  sem causa;
- **SC-003**, reenvio da limpa: 100% `inalterada` e nenhuma carga gravada;
- **SC-011**: nenhum valor sensível das duas bases no relatório, no CSV, nos logs e na auditoria.

O resultado vai para o relatório de aceite da fatia 10 só com números.

## 10. Metas no servidor de teste (fatia 10)

Servidor com a mesma configuração da Produção, **não** o da Produção (decisão aberta D2), com
`importacao.ambiente = "teste"`:

```bash
npm run importacao-base -- --conferir --pacote <base-limpa.zip> --usuario <admin de teste> --metricas <fora do repositório>/conferir.json
node scripts/medir-disponibilidade.cjs --duracao <igual à da tarefa> --saida <fora do repositório>/disp-conferir.json
npm run importacao-base -- --gravar <carga> --usuario <admin de teste> --confirmar <sha256> --metricas <...>/gravar.json
npm run importacao-base -- --desfazer <carga> --usuario <admin de teste> --motivo "Aceite SC-007" --metricas <...>/desfazer.json
```

| Meta   | Limite                                                                            |
| ------ | --------------------------------------------------------------------------------- |
| SC-004 | conferir ≤ 2 h; gravar ≤ 4 h; pico do processo filho ≤ 768 MB                     |
| SC-005 | 95% das buscas e fichas ≤ 3 s, sem erro, durante as três tarefas                  |
| SC-006 | cancelar no financeiro para em ≤ 1 min; retomada igual à gravação sem interrupção |
| SC-007 | desfazer ≤ 4 h; contagens e resumo de conteúdo iguais aos de antes da carga       |
| SC-009 | progresso atualizado a cada ≤ 30 s                                                |

## 11. Antes da Produção

- **SC-012**: cada regra do catálogo testada contra a amostra real da área, com o resultado em
  `specs/003-importacao-base-18/ativacao-regras.md` (só números e conclusões).
- A troca do esquema na Produção é pelo `npm run recriar-banco`, com confirmação explícita do
  responsável na hora (decisão aberta D1). Ligar `importacao.base18Liberada` e gravar a base na
  Produção também exigem a confirmação dele.
