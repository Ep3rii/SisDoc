# Dados e importação

Contrato de dados entre o SisDoc e suas fontes: planilhas DOF/DTC, base
legada em PostgreSQL e API externa (sincronização). Desenho: decisões [024](decisoes/dados-importacao-e-sincronizacao.md#importacao)
(importação), 025 (sincronização), 027 e 028 (Legado).

> Arquivos reais ficam **somente** em `dados-reais/` (ignorada pelo Git);
> nunca os anexe a issues, commits ou mensagens. Os modelos em
> [`referencias/modelos-importacao/`](../referencias/modelos-importacao/) têm
> só dados sintéticos (regenere com `npm run build` e
> `node scripts/gerar-modelos-importacao.cjs`).

## Tipos de importação

| Tipo (`--tipo`) | Chave de identificação | Destino |
| --- | --- | --- |
| `dados_funcionais` (**primeiro**) | pessoa por CPF; vínculo por (origem, matrícula) | `nucleo.pessoa`, `nucleo.vinculo` |
| `eventos_funcionais` | matrícula + tipo + data + ato | `nucleo.evento_funcional` |
| `afastamentos` | matrícula + ano + tipo (ou intervalo) | `nucleo.afastamento` |
| `incorporacoes` | matrícula + tipo + início | `nucleo.incorporacao` |
| `periodos_ipam` | CPF + mês inicial | `nucleo.periodo_ipam` |

- Tipos com matrícula exigem o vínculo já importado na mesma origem; senão a
  linha é rejeitada ("Matrícula não encontrada; importe antes os dados
  funcionais.").
- **Origem** (`--origem`): até 63 caracteres em minúsculas, números, `.`,
  `-` e `_` (ex.: `planilha-dof`, `legado`). Vínculo é único por (origem,
  matrícula); pessoa é única por CPF, em qualquer origem.

## Formatos

- **CSV UTF-8** (com ou sem BOM), separador `;` ou `,` detectado pelo
  cabeçalho, aspas RFC 4180.
- **XLSX**: primeira aba na CLI; na tela, escolha a aba antes de validar (aba
  inexistente é erro, nunca leitura de outra). Datas seriais são convertidas.
- **XML SisDoc v1** (ver abaixo); não é importador universal de XML.
- Até **64 MB** por arquivo. Cabeçalho é a primeira linha não vazia; nomes
  comparados sem acento, espaço, sublinhado ou caixa. Coluna desconhecida
  gera aviso; repetida é erro (exceto `ADMISSAO`).
- **Datas**: `AAAA-MM-DD`, `DD/MM/AAAA` ou serial do Excel; inválida em campo
  opcional vira anomalia e fica vazia. **Meses**: `MM/AAAA`, `AAAA-MM` ou data.
- Textos: espaços repetidos reduzidos e bordas removidas; acentos e caixa
  preservados.

### `dados_funcionais`

Aba `DadosFuncionais` (12 colunas no DOF, 18 nos DTCs). Obrigatórias:
`MATRICULA`, `NOME`, `CPF`.

| Coluna | Regras | Proteção |
| --- | --- | --- |
| `MATRICULA` | até 40 caracteres; `matricula_norm` gerada | — |
| `NOME` | até 200 caracteres | — |
| `CPF` | 11 dígitos com DV; ausente/inválido = **quarentena** | cifrado + HMAC |
| `NASCIMENTO`, `ADMISSAO`, `DESLIGAMENTO`, `EXPEDICAO` | data | — |
| `MAE`, `PISPASEP`, `NUMRG`, `NUMTITEL`, `ENDERECO` | texto | cifrado |
| `REGIMEJUR` | `ESTATUTARIO` ou `SERVICO PRESTADO` (outro = anomalia) | — |
| `REFERENCIA` | sem hífen = anomalia | — |
| `CARGO`, `SETOR`, `ORGAO`, `ORGAORG` | texto | — |

Sinônimos: `MATR`; `NOMEMAE`/`NOME DA MAE`; `DATA NASCIMENTO`/`DT_NASCIMENTO`;
`DATA ADMISSAO`/`DT_ADMISSAO`; `REGIME`/`REGIME JURIDICO`;
`DATA DESLIGAMENTO`; `PIS`/`PASEP`; `RG`; `TITULO`/`TITULO ELEITOR`;
`ORGAO EXPEDIDOR`; `DATA EXPEDICAO`.

- **`ADMISSAO` duplicada:** nas planilhas DTC, sem `EXPEDICAO` no cabeçalho, a
  segunda `ADMISSAO` é tratada como `EXPEDICAO`, com aviso.
- **Consolidação por CPF:** as planilhas DOF, DTC IPAM e Comissionado/INSS
  formam uma pessoa por CPF. Com dados diferentes, prevalece a primeira linha,
  vazios são completados pelas seguintes e a divergência é reportada
  (colunas, nunca valores).

### Demais tipos

- **`afastamentos`** — anual: `MATRICULA, ANO, FALTAS, TS, PF, IP, OUTROS`
  (0 a 366 dias; vazios ignorados); ou intervalo:
  `MATRICULA, TIPO, DT_INICIO, DT_FIM`, `TIPO` em `FALTA`, `TS`, `PF`, `IP`,
  `OUTRO` (aceita `LICENCA TS` etc.), fim ≥ início.
- **`incorporacoes`** — `MATRICULA, TIPO, DT_INICIO, DT_FIM`, `TIPO` em `PB`,
  `PV`, `LIC_PREMIO`, fim ≥ início.
- **`periodos_ipam`** — `CPF, MES_INICIO, MES_FIM`; CPF inválido vai para
  quarentena; mesmo CPF e mês inicial repetidos são rejeitados.
- **`eventos_funcionais`** — `MATRICULA, TIPO, DATA, ATO_NUMERO,
  DATA_PUBLICACAO, DESCRICAO` (obrigatórios `MATRICULA` e `TIPO`). Tipos
  `contratacao`, `nomeacao`, `transposicao`, `enquadramento`,
  `reenquadramento`, `progressao`, `designacao`, `exoneracao`,
  `mudanca_matricula`, `outro` (desconhecido vira `outro` com anomalia).
  `ATO_NUMERO` até 100 caracteres; `DESCRICAO` até 2.000.

### XML SisDoc v1

Raiz `<sisdoc xmlns="urn:sisdoc:importacao:1" versao="1">` (namespace
opcional) com elementos `<registro>` contendo campos simples e únicos com os
nomes das colunas (ex.: `<MATRICULA>`, `<NOME>`); ausentes ficam vazios.
Entidades padrão e CDATA viram texto. DTD, entidades externas, instruções de
processamento, atributos e aninhamento são recusados; o parser não acessa
rede nem arquivos. Limites: 64 MB, 100 mil registros, 256 campos,
profundidade 3, 8.000 caracteres por campo. XML de fornecedor precisa ser
convertido para este perfil ou ter adaptador versionado aprovado.

## Ocorrências

| Tipo | Efeito | Exemplos |
| --- | --- | --- |
| `quarentena` | não gravada | CPF ausente ou com DV inválido |
| `rejeitada` | não gravada | matrícula/nome ausente, tipo inválido, intervalo invertido, matrícula inexistente |
| `duplicada` | repetição não gravada | mesma matrícula ou registro repetido no arquivo |
| `divergencia` | gravada com a primeira versão | mesmo CPF com dados diferentes |
| `anomalia` | gravada e sinalizada | referência sem hífen, desligamento antes da admissão, regime desconhecido, nascimento improvável, mãe/endereço ausentes, data opcional inválida |

Na tela, o relatório mostra referências completas para conferência
autenticada; a CLI mascara. Nenhum dado pessoal vai para logs.

## Importação pela tela

**Administração → Importação e exportação** (abas **Importar**,
**Disponibilizar Legado**, **Exportar**, **Histórico**). Trocar de aba não
grava nada; alterar o arquivo invalida a validação.

- **Destino Núcleo:** formatos acima; os servidores entram na busca e nos
  documentos. Mudanças cadastrais **não substituem valores preenchidos**:
  completam vazios e reportam divergências.
- **Destino Legado:** cópia fiel cifrada em `legado.planilha_lote` /
  `planilha_linha`, sem normalização (cabeçalhos vazios ou repetidos e
  valores sem cabeçalho são erros). Limites: 64 MB, 100 mil linhas, 256
  colunas.
- **Validar arquivo** simula e desfaz; **Gravar importação** só depois de
  validar o mesmo arquivo, com confirmação.

**Disponibilizar Legado para DOF e DTC** (decisão [028](decisoes/dados-importacao-e-sincronizacao.md#conversao-do-legado)): selecione lote e
tipo, confira a prévia (até 20 linhas completas) e o mapeamento sugerido (18
colunas cadastrais; extras ficam no Legado), **Validar conversão** (até mil
ocorrências na tela; o XLSX de ocorrências traz todas) e **Aplicar no
Núcleo**. A aplicação exige a assinatura da validação, ligada à sessão, lote,
mapeamento e estado das fontes; qualquer mudança exige nova validação.
Valores existentes e edições manuais são preservados, vazios podem ser
completados, divergências exigem revisão no cadastro com motivo. Repetir não
duplica; quarentenas e rejeições não são aplicadas. As colunas cadastrais
não trazem frequência nem períodos contributivos.

## Importação pela linha de comando

```sh
npm run importacao -- --tipo <tipo> --arquivo dados-reais/dof.xlsx --origem planilha-dof --usuario <matrícula admin>   # valida
npm run importacao -- ... --commit [--relatorio dados-reais/relatorio.json]                                            # grava
npm run importacao -- --legado <mapeamento.json> --usuario <matrícula admin> [--commit]                               # base legada
npm run importacao:conferir [-- --tipo <tipo> --arquivo <arquivo> --origem <origem> --amostra 20]
npm run importacao -- --rollback <id do lote>
```

- `--usuario`: matrícula de administrador ativo, registrado no lote e na
  auditoria.
- A CLI lê a configuração da aplicação (caminho padrão ou `SISDOC_CONFIG`) e
  usa o login do aplicativo; `--rollback` usa o papel proprietário do
  provisionamento (o aplicativo não tem `DELETE` em dados pessoais).
- Diferente da tela, a CLI atualiza campos alterados; não a use para
  contornar a revisão operacional.
- `importacao:conferir` sem arquivo mostra contagens por origem; com arquivo
  compara origem × banco, lista amostra mascarada (0 a 500) e termina com
  código 2 se houver ausentes ou divergentes.

## Garantias

- **Idempotência:** o lote guarda o SHA-256 do arquivo; com aba XLSX
  escolhida, o SHA-256 de `sisdoc/aba/v1:` + nome da aba (JSON) + NUL +
  arquivo. Repetir arquivo, tipo e origem não grava nada. Arquivos diferentes
  comparam um `hash_conteudo` (HMAC) por registro.
- **Transação por lote:** falha antes do commit reverte tudo e registra o
  lote como `falhou`. Falha durante o `COMMIT` deixa o resultado incerto:
  **confira o lote antes de repetir** a importação ou o rollback.
- **Exclusão mútua:** bloqueio consultivo impede importações e rollbacks
  simultâneos.
- **Rastreabilidade:** `nucleo.importacao_lote` e `nucleo.importacao_registro`
  (estado anterior, legível só pelo papel proprietário); auditoria
  `importacao_concluida`.
- **Não destrutivo:** ausentes do arquivo não são apagados; documentos
  emitidos mantêm seu snapshot.
- **Rollback (LIFO):** só o lote concluído mais recente. Recusado se houver
  lote posterior, se algum servidor do lote tiver documento emitido ou se
  auditorias/documentos já referenciarem os dados (ex.: consulta auditada).
  Depois disso, corrija por nova importação.

## Base legada em PostgreSQL

O esquema real ainda não foi recebido; o mapeamento é um JSON fora do
repositório, e coluna ausente gera erro com tabela e coluna:

```json
{ "origem": "legado",
  "conexao": { "host": "127.0.0.1", "porta": 5432, "banco": "folha",
               "usuario": "leitura_sisdoc", "senhaVariavel": "SISDOC_LEGADO_SENHA" },
  "consultas": { "dados_funcionais": { "tabela": "rh.servidor",
    "colunas": { "MATRICULA": "matricula", "NOME": "nome", "CPF": "cpf", "ADMISSAO": "dt_admissao" } } } }
```

Chaves de `colunas` são campos canônicos; só os obrigatórios precisam ser
mapeados. Senha por `senhaVariavel` ou `senhaArquivo` (caminho absoluto fora
do repositório), nunca no JSON; use usuário somente leitura. A leitura é
`REPEATABLE READ READ ONLY`, na ordem dados funcionais → eventos →
afastamentos → incorporações → períodos IPAM, um lote por tipo.

## Histórico funcional e financeiro do vínculo

Todos os perfis consultam; só o administrador cria, corrige (com motivo),
importa e exporta. Conteúdo cifrado, alterações append-only. Não há cálculo de
folha, saldos ou direitos, nem entrada automática no cálculo DOF/DTC.

- **Funcional:** `ferias`, `licenca`, `abono_pecuniario`,
  `abono_permanencia`, `outro`; situação `informado`, `concedido`, `gozado`,
  `cancelado`. Férias exigem início/fim e período aquisitivo; licença exige
  espécie e intervalo. Sobreposição gera aviso.
- **Financeiro:** tipo `lancamento`; situação `previsto`, `informado`,
  `pago`, `estornado`; competência `AAAA-MM`, rubrica, natureza
  `provento|desconto`, folha `normal|complementar|retroativa`, valor com ponto
  e duas casas (`1234.56`; sem vírgula, flutuante ou negativo). `pago` exige
  data de pagamento; retroativo, competência de origem; estorno, pagamento
  correspondente de mesmo valor e natureza.
- **Importação:** por vínculo e por um único grupo (o outro é rejeitado);
  cabeçalhos desconhecidos ou duplicados são erro; datas `AAAA-MM-DD`;
  `idOrigem` obrigatório; origem da linha igual à do upload. Novos são
  candidatos, idênticos ficam inalterados, divergentes são preservados para
  correção manual; gravação atômica após confirmação, até 100 mil registros.
  Modelos provisórios (exemplo:
  `GRUPO;TIPO;SITUACAO;DESCRICAO;COMPETENCIA;RUBRICA;NATUREZA;VALOR;FOLHA;IDORIGEM`).
- **Filtros** no servidor sobre todo o vínculo; totais (registros,
  proventos/descontos pagos e estornados) independem da página.
- **Exportação XLSX:** até 10 mil registros, não cifrada, com metadados (não
  é modelo de reimportação).

## Exportação do Núcleo

Aba **Exportar**: tipo, origem, CSV UTF-8 ou XLSX e, para afastamentos,
`anual` ou `intervalo` (exporte as duas quando existirem). Cabeçalhos iguais
aos da importação; só registros ativos da origem. CSV com conteúdo
interpretável como fórmula é recusado; XLSX grava texto. Incorporações anuais
ou de convenção exclusiva não viram intervalo: a exportação é recusada.
Limites: 100 mil linhas e 64 MB, sem truncamento. Auditoria sem valores
pessoais. O arquivo **não é cifrado** e não substitui o backup do banco.

## Sincronização com API externa

Copia servidores e vínculos de uma API externa para o modelo canônico. É
opcional e nunca é dependência de busca, cálculo, prévia ou emissão. Contrato
e exemplo fictício: `referencias/api-simulada/`.

Bloco `sincronizacao` em `aplicacao.json` (URL e token fora do Git;
alterações exigem reiniciar a API):

| Campo | Padrão | Descrição |
| --- | --- | --- |
| `origem` | obrigatório | identificador (`^[a-z0-9][a-z0-9_.-]{0,62}$`) |
| `url` | obrigatório | `http`/`https`, sem usuário, senha ou fragmento |
| `credencialArquivo` | — | caminho absoluto, fora do repositório, do token Bearer (8–4096 ASCII visíveis) |
| `avisoHoras` | 24 | horas sem sincronização até o aviso |
| `timeoutMs` | 10000 | por requisição (100–60000) |
| `limitePagina` | 50 | 1–50 |
| `intervaloMinutos` | — | incremental periódica (5–1440); sem ele, só manual |
| `pausaDisjuntorMinutos` | 15 | pausa após abrir o disjuntor |
| `esperaRepeticaoMs` | 1000 | espera inicial entre repetições (dobra) |
| `mapeamento` | — | campo canônico → nome na API; parcial é aceito |

`SISDOC_SINCRONIZACAO_AGENDADA=desligado` desativa a execução periódica.

- **Completa:** lê todas as páginas e só então reconcilia, marcando
  `removido_na_fonte_em` (nada é apagado). Não marca remoção se houver itens
  sem identificador, nenhum servidor, ou mais de 10 ausências **e** mais de
  20% dos ativos. **Incremental:** envia `alterado_desde`, não remove e exige
  uma completa anterior.
- Itens ficam cifrados em `nucleo.staging_api`; inválidos viram erros com
  posição e hash, sem CPF ou nome. A fonte prevalece; conteúdo igual não
  grava. Lote com falha é retomado pela próxima execução do mesmo tipo em até
  24 h; staging de lotes concluídos é expurgado após 30 dias.
- **Repetições:** até 3 para rede, tempo limite, 5xx e 429 (respeita
  `Retry-After` até 60 s); 401/403 e JSON fora do contrato não se repetem.
- **Disjuntor:** 5 execuções seguidas com falha o abrem; novas execuções
  recebem 409 com o horário de liberação; após a pausa, uma tentativa é
  liberada (falha reabre, sucesso zera).
- Após `avisoHoras` ou com disjuntor aberto, DOF/DTC exibem aviso de dados
  possivelmente desatualizados, sem bloquear.
- Não sincroniza afastamentos, incorporações, eventos nem períodos IPAM, nem
  um servidor isolado. Mudança de matrícula ou de CPF já associado vira erro
  do item.

## O que as fontes precisam fornecer

- **Obrigatório:** nome e CPF válido; por vínculo, matrícula estável,
  admissão, regime, cargo, referência, órgão/setor, desligamento e indicação
  de matrículas reaproveitadas.
- **Para declarações completas:** eventos estruturados, faltas e licenças
  por tipo, incorporações com início e fim, períodos IPAM e, na API, data de
  alteração, paginação estável e exclusões/retificações.
- Corte de 2019, matrículas reaproveitadas e totais anuais em períodos
  parciais dependem de decisão da área responsável.
