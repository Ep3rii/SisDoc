# Research: 002-telas-operador — telas do SisDoc para a eficiência do operador

Decisões técnicas que resolvem as incógnitas do plano. Cada uma registra a decisão, o
motivo e as alternativas descartadas. Os itens marcados **(bloqueio de banco)** não cabem
na restrição da spec ("sem mudança no banco", SC-010) e dependem de decisão do responsável
antes da fatia que os usa. Os itens marcados **(confirmar com o responsável)** são decisões
provisórias: valem para o plano, mas precisam de confirmação antes da fatia indicada.

Levantamento feito em 27/11/2026 sobre o código do worktree `C:\SisDocSpec` (branch
`002-telas-operador`, a partir de `main` 8bbcd7fe), só leitura, sem dados pessoais. As
referências `arquivo:linha` valem para esse commit.

## R1. Matriz de permissões depois das Clarifications (D1, D3)

**Decisão**: manter as mesmas chaves de ação em `apps/api/src/seguranca/permissoes.ts` e
mudar só os papéis, em duas etapas:

| Ação | Hoje (`permissoes.ts:6-28`) | Fatia 2 (sem banco) | Fatia 3 (depende de B1/B2) |
| --- | --- | --- | --- |
| `editar_rascunho` | analista, coordenador, admin | analista, coordenador | igual |
| `receber_encaminhamento` | coordenador, admin | coordenador | igual |
| `conferir` | analista, coordenador, admin | analista (só o próprio documento, DOF e DTC), coordenador | igual |
| `emitir` | coordenador, admin | coordenador | analista (só o próprio), coordenador |
| `cancelar_rascunho` | analista, coordenador, admin | analista, coordenador | igual |
| demais | — | sem mudança | sem mudança |

Ficam iguais: `consultar_*` (todos), `calcular` (todos), `criar_rascunho` (analista,
coordenador), `cancelar_emitido`, `administrar_documentos`, `gerenciar_*`,
`consultar_auditoria`, `administrar_importacao`, `administrar_sincronizacao` (admin),
`historico_terceiros` e `pesquisa_avancada` (coordenador, admin).

A matriz sai da API e vai para `packages/contratos/src/permissoes.ts`; a API reexporta, e a
web e as fixtures visuais passam a consumir a mesma fonte (R12).

A regra de **escopo** fica no serviço, não só na matriz:

- o analista confere e emite só documento com `criado_por` = sessão, DOF e DTC (decisão do
  responsável de 27/11/2026; documento de outro autor → 404, como hoje no banco, que só
  aceita o analista autor como conferente, `esquema.sql:548-556` e `:588`);
- o coordenador confere, devolve e emite o próprio documento, o encaminhado a ele e os
  conferidos visíveis a ele (R14);
- o admin não tem acesso de escrita em nível de linha. O método `linha()` de
  `consulta-dof.ts:155-210` e de `consulta-dtc.ts:129-163` serve hoje à leitura e à escrita,
  e o bypass do admin vale para as duas (`consulta-dof.ts:177-178` e `200-207`;
  `consulta-dtc.ts:140-141`). A leitura do admin continua; a escrita deixa de aceitar o
  admin. Saem também os bypasses `papel === 'admin'` de `rascunhos.ts:136, 179, 761, 790,
  812-813, 912`, de `lista-documentos.ts:65, 80` (o admin vê as abas só para leitura) e de
  `interacoes.ts:37, 55` (contadores). Os de cópia (`emissao-dof.ts:245`, `dtcs.ts:641`,
  `emissoes.ts:221`) já são inalcançáveis para o admin, porque a rota exige `criar_rascunho`;
  saem por clareza, sem efeito funcional.

**Motivo**: segue D1 (admin só consulta), D3 (analista emite; coordenador confere, devolve
e emite) e FR-015a. Manter as chaves reduz o impacto em `@ExigirAcao` e nos testes. O
analista continua com `conferir` no próprio documento, DOF e DTC, por decisão do responsável
de 27/11/2026: conferir é o ato de revisar e marcar o documento como conferido, e a emissão
mostra "Conferida pelo autor". Na DTC, é também o paliativo de R4 até a fatia 3. A emissão
direta (R2) grava, dentro da mesma transação, uma conferência do próprio emitente; pela
regra de R2, a leitura a mostra como "Emitida sem conferência".

**Alternativas**:

- `conferir` = [coordenador], como sugeria a pesquisa. Sem `conferir`, o analista perde a
  pré-conferência, a prévia conferida e a lista de conferidas (`rascunhos.controller.ts:65,
  92, 102, 122`). Isso obrigaria a remapear essas rotas e quebraria o fluxo atual da DTC
  (o autor confere e o coordenador emite) antes de B2. Descartada.
- Ações novas (`emitir_proprio`, `conferir_terceiros`): mais detalhe, mais mudança em
  rotas e testes, sem ganho de regra. Descartada.
- Mudar só a matriz: deixaria abertos os caminhos de escrita do admin pelos bypasses
  listados acima. Descartada.

## R2. Emissão sem conferência e o registro literal da conferência

**Decisão**: a "emissão direta" ("Emitir agora") é uma única transação feita pelo emitente:

1. trava o documento e confere a revisão;
2. grava a conferência do próprio emitente (`conferencia_dof` ou `conferencia_dtc`, com
   `conferido_por` = emitente) e passa o documento de `rascunho` para `conferido`
   (`revisao + 1`), com as mesmas validações do "Conferir" atual (`rascunhos.ts:366-410`;
   `dtcs.ts:363-404`, inclusive `registrarAjustes` da prova da fonte da DTC);
3. grava a emissão e a aprovação (`emissao`, `emissao_aprovacao`) e passa a `emitido`.

A lógica de conferir é extraída para um passo interno que recebe o cliente da transação.
`POST /documentos/:id/emitir` e `POST /dtc/:id/emitir` aceitam documento em `rascunho`
quando o corpo traz a prova da pré-conferência e a confirmação "Revisei a prévia"
([contrato](contracts/permissoes-e-emissao.md)).

**Registro**, sem coluna nova:

- quem e quando emitiu: `emissao.emitido_por` e `emitido_em` (como hoje);
- a conferência que liberou a emissão: `conferencia_dof/dtc` da revisão emitida e
  `documento.conferido_por/conferido_em`;
- **regra** (conferência literal, decisão do responsável de 27/11/2026): a leitura mostra
  quem conferiu e quando, sem julgar se "houve" conferência:

  | Situação gravada | Indicação (`conferencia`) | Texto na tela |
  | --- | --- | --- |
  | `conferido_por` ≠ `criado_por` | `coordenador` | "Conferida por {nome} em dd/mm/aaaa" |
  | `conferido_por` = `criado_por`, conferência em ato anterior à emissão | `autor` | "Conferida pelo autor em dd/mm/aaaa" |
  | `conferido_por` = `criado_por` = `emitido_por`, conferência no mesmo ato da emissão (emissão direta) | `sem_conferencia` | "Emitida sem conferência" |

  **"Mesmo ato"** = mesma transação: `documento.conferido_em >= emissao.emitido_em`. O
  `conferido_em` vem de `conferencia_dof/dtc.conferido_em`, com padrão `clock_timestamp()`
  (`esquema.sql:1007`, `:1027`; copiado para `documento.conferido_em` em
  `rascunhos.ts:410-415`), e o `emitido_em` tem padrão `now()`, o início da transação
  (`esquema.sql:1190`). Uma conferência gravada antes, em outra transação, tem sempre
  `conferido_em` menor que o `now()` da transação da emissão; a gravada dentro da emissão
  direta tem `conferido_em` maior ou igual. Nenhum dos dois inserts informa esses campos
  (`emissao-dof.ts:196-199`, `dtcs.ts:592-595`, `rascunhos.ts:402-405`); um teste da fatia 2
  fixa os dois casos e quebra se isso mudar. A auditoria da emissão direta
  (`detalhes.direta = true`) fica como rastro, não como fonte da indicação.
  **Premissa**: o relógio do servidor PostgreSQL não volta atrás entre a transação da
  conferência e a da emissão. Um ajuste de NTP para trás nesse intervalo faria uma conferência
  anterior do autor aparecer como "Emitida sem conferência"; nada seria gravado de errado, só a
  apresentação derivada. Se a fatia 3 mexer no esquema, avaliar reconhecer o mesmo ato pela
  identidade da transação (por exemplo, o `xmin` da linha de `conferencia_dof/dtc` comparado ao da
  `emissao`, ou uma referência explícita) em vez de comparar horários (revisão da fatia 2, 28/11/2026).
  É um valor **derivado na leitura**, nunca gravado (princípio III);
- **o snapshot cifrado da emissão não muda**. Ele já registra, de forma imutável,
  `assinaturas.autor`, `assinaturas.conferente` e `assinaturas.emitente` (id e nome;
  `packages/contratos/src/emissao.ts:71-75`, `packages/contratos/src/dtc.ts:337-341`,
  gravados em `emissao-dof.ts:189-193` e `dtcs.ts:585-588`). Na emissão direta, o
  `conferente` gravado é o próprio emitente. O "quando" da conferência fica em
  `documento.conferido_em` e em `conferencia_dof/dtc.conferido_em`, que o banco já protege:
  `validar_documento` recusa alterar `conferido_por/conferido_em` depois de conferido ou
  emitido (`esquema.sql:698-700`), e as tabelas de conferência são imutáveis
  (`conferencia_*_sem_mutacao`, `esquema.sql:2525` e `:2553`). O PDF não muda: os templates
  só desenham as linhas de assinatura, sem nomes (`emissao-dof-v1.ts:85-88`,
  `emissao-dtc-v1.ts:207-214`);
- a auditoria da emissão direta grava `detalhes.direta = true`. O tipo TS de
  `auditarConsultaFuncional` (`auditoria-funcional.ts:12`, hoje `{ destinatarioId }`) é
  ampliado; a coluna `seguranca.auditoria.detalhes` já é `jsonb` (`esquema.sql:1636-1646`);
- a leitura aparece em `situacaoEmissaoSchema` e na busca de emitidos: `autorNome`,
  `conferencia` (`autor`, `coordenador` ou `sem_conferencia`), `conferidoPorNome` e
  `conferidoEm` (nulos em `sem_conferencia`), calculados de
  `documento.criado_por/conferido_por/conferido_em` e `emissao.emitido_por/emitido_em`.

**Motivo**: atende FR-015b sem tocar no esquema. As regras do banco continuam satisfeitas:
`validar_emissao` só aceita documento `conferido` (`esquema.sql:722-736`),
`documento_check3` exige `conferido_por` em `emitido` (`esquema.sql:1108`),
`validar_documento` não admite `rascunho → emitido` (`esquema.sql:680-683`) e
`exigir_evento_conferencia_*` exige o evento a cada mudança de status (`esquema.sql:184-248`).
As triggers de conferência já aceitam o autor como conferente (`esquema.sql:548-556` e
`:588`). Hoje o coordenador já faz isso em dois passos (confere o próprio e emite).

**Consequências registradas**:

- documento conferido pelo autor e emitido depois, por ele (a partir da fatia 3) ou por
  outra pessoa, aparece como "Conferida pelo autor em dd/mm/aaaa"; quem emitiu aparece na
  linha da emissão. Isso absorve a P9 (antes: "Conferida pelo autor; emitida por Y");
- o coordenador que emite direto uma DOF encaminhada a ele fica registrado como conferente
  (ele revisou na tela de revisão e marcou "Revisei"), e a leitura mostra "Conferida por
  {coordenador}", porque `conferido_por` ≠ `criado_por` **(P5, recomendação adotada)**;
- documento com encaminhamento aberto: a emissão direta pelo autor é recusada com
  "Retire o encaminhamento antes de emitir". O `UPDATE` de `encaminhamento_dof` só é
  aceito em rascunho (`esquema.sql:778`), e recolher exige motivo (`esquema.sql:1225`).
  Recolher automaticamente esconderia um ato com motivo obrigatório
  **(confirmar com o responsável, P6)**;
- a revisão sobe dentro da transação. O cliente manda a revisão do rascunho; a resposta e o
  snapshot levam `revisao + 1`. A idempotência (`Idempotency-Key`) devolve a mesma emissão
  ao repetir a chave, nos dois estados.

**Alternativas**:

- Regra "houve conferência ⇔ `conferido_por` ≠ `criado_por`" (versão anterior deste
  plano): rotulava como "sem conferência" a conferência feita pelo próprio autor, que passou
  a ser um ato válido. Substituída pela conferência literal (decisão do responsável de
  27/11/2026).
- Inferir "houve conferência" só pela ordem temporal de `conferido_em` e `emitido_em`, sem
  olhar quem conferiu: frágil e não diz quem conferiu. A regra adotada usa o tempo apenas
  para reconhecer o mesmo ato (mesma transação), com o comportamento das funções de tempo
  fixado por teste.
- Guardar só na auditoria: fica fora do registro do documento e depende de interpretação.
  Descartada.
- Campo novo opcional `conferencia` (`{ houve, conferidoPor, conferidoEm }`) no snapshot:
  redundante com `assinaturas`, gravaria um valor derivado (`houve`) e mudaria dois
  `strictObject` de contrato sem ganho. Descartada na revisão do plano.
- Coluna nova (`emissao.sem_conferencia` ou `emissao.conferencia_id`): mais explícita, mas
  é mudança no esquema. Descartada.

## R3. Emissão pelo analista — **(mudança de banco B1, decidida)**

**Achado**: a trigger `documentos.validar_emissao_aprovacao` (`esquema.sql:741-766`, em
especial `:756-758`) exige que `emissao.emitido_por` seja usuário ativo com papel
`coordenador` ou `admin`, e toda emissão oficial grava `emissao_aprovacao`
(`emissao-dof.ts:203-205`; `dtcs.ts:595-600`). O analista não consegue emitir: o `INSERT`
falha com `23514`. Não há contorno honesto: gravar outro usuário como emitente falsearia o
registro de quem emitiu (princípio VII).

**Menor mudança possível**: `CREATE OR REPLACE FUNCTION documentos.validar_emissao_aprovacao()`
acrescentando `d.criado_por AS autor` ao `SELECT ... INTO dados` e trocando a condição do
emitente (`esquema.sql:757-758`) por

```sql
SELECT 1 FROM seguranca.usuario u
WHERE u.id = dados.emitido_por AND u.ativo
  AND (u.papel = 'coordenador' OR (u.papel = 'analista' AND u.id = dados.autor))
```

(o `admin` sai, pela D1; emissões antigas feitas por admin não são afetadas, porque a trigger
só roda no `INSERT`). Sem tabela, coluna ou dado novo.

**Impacto**: ainda é mudança no banco. O projeto não tem migrações: `esquema.sql` só é
aplicado em banco vazio (`apps/api/src/esquema/esquema.ts:10-16`). A instalação nova recebe
a função pelo `esquema.sql`; a Produção precisaria de um script de atualização próprio
(idempotente, com backup verificado antes e reversão para o corpo anterior), fora do
procedimento normal de atualização. Contraria SC-010 e a frase "sem mudança no banco" da
spec. `tests/esquema-baseline.test.ts` compara colunas e dicionário e não deve quebrar com
mudança só de corpo de função, mas precisa ser verificado.

**Decisão do responsável (27/11/2026)**: aplicar na fatia 3, pelo `esquema.sql` e pelo `recriar-banco` (texto original abaixo). Até a fatia 3, o analista
não emite: a etapa Concluir mostra "Conferir" (o próprio documento, DOF e DTC) e, na DOF,
"Enviar para conferência"; na DTC, o encaminhamento só chega com B2 (fatia 3), e até lá a
conferência do próprio autor é o paliativo de R4. A tela segue a matriz (FR-035). Quando a matriz da fatia 3
entrar, "Emitir agora" aparece sem outra mudança de tela.

**Alternativas**:

- Adiar o "analista emite" (D3 parcial): a spec fica incompleta em US3 cena 6 e FR-015a.
- Emitir "em nome" de um coordenador: falsifica o registro. Proibida.
- Não gravar `emissao_aprovacao` na emissão do analista (o banco não a exige para passar a
  `emitido`): a emissão perderia o vínculo com a aprovação formal do modelo, que hoje é
  obrigatório (FR-018, princípio V). Proibida.

## R4. Encaminhamento da DTC ao coordenador — **(mudança de banco B2, decidida)**

**Achado**: a tabela `documentos.encaminhamento_dof` (`esquema.sql:1215-1226`) não tem
coluna nem CHECK de tipo, e a FK é para `documentos.documento`. Mas a trigger
`validar_encaminhamento_dof` (`esquema.sql:771-818`, linha `:778`) recusa `INSERT` e
`UPDATE` de documento que não seja DOF ("Encaminhamento requer rascunho DOF."). As proteções
de conteúdo já são genéricas por `documento_id` (`proteger_conteudo_encaminhado`,
`esquema.sql:368-385`; `proteger_filho_encaminhado` em bloco e período, `:2469` e `:2770`),
mas `documentos.documento_cargo_comissionado` não tem a proteção.

**Menor mudança possível**:

1. `CREATE OR REPLACE FUNCTION documentos.validar_encaminhamento_dof()` trocando
   `tipo_documento IS DISTINCT FROM 'DOF'` por `tipo_documento IS NULL` (e, pela D1, tirar
   o admin das linhas `:782-786` e `:794-804`);
2. `CREATE TRIGGER cargo_encaminhado BEFORE INSERT OR UPDATE OR DELETE ON
   documentos.documento_cargo_comissionado ... EXECUTE FUNCTION
   documentos.proteger_filho_encaminhado()`.

A tabela continua `encaminhamento_dof` (nome impreciso, sem migração de dados).

**Impacto**: igual ao de R3. Mesmo pacote de atualização, mesmo plano próprio.

**Decisão do responsável (27/11/2026)**: aplicar na fatia 3, junto com B1 (texto original abaixo). Os endpoints de DTC
(`POST /dtc/:id/encaminhar`, `/recolher`, `/devolver-encaminhamento`) ficam desenhados
([contrato](contracts/dtc-encaminhamento-e-devolucao.md)), mas só entram com B2 resolvido.

**Paliativo sem banco** (vale até a decisão, e é o comportamento de hoje): o
"Enviar para conferência" da DTC é a conferência do próprio autor (status `conferido`),
visível a todos os coordenadores em Conferidas, que emitem ou devolvem
(`devolucao_conferido_dtc`, `esquema.sql:648`). Perdas: não há destinatário gravado, o autor
não consegue retirar o envio (a devolução exige coordenador) e a conferência do coordenador
não é registrada como conferência, porque ele emite direto. Atende só em parte US3 cena 2,
US4 cena 3 e "Aguardando minha conferência" para DTC.

**Alternativas**: tabela nova `encaminhamento_dtc` (mais mudança de banco); usar a auditoria
como fila de "para quem foi enviado" (a auditoria é registro, não estado). Descartadas.

## R5. Motivo dispensado no primeiro salvamento (D4)

**Decisão**: o primeiro salvamento do rascunho é o `POST` de criação. Na DOF,
`criarRascunhoDofSchema` (`packages/contratos/src/rascunho-dof.ts:110-114`) passa a ter
`motivo` opcional e aceita `blocos` e `processo` opcionais, para que o assistente grave tudo
de uma vez. Sem motivo, o serviço grava o texto fixo cifrado "Criação do rascunho de DOF." em
`ajuste_campo`; se o operador informar um motivo, ele é gravado (nada digitado é descartado).
A auditoria é `rascunho_criado`, como a DTC já faz
com "Criação do rascunho de DTC." (`dtcs.ts:253-256`). `atualizarRascunhoDofSchema`, que hoje
herda o campo por `.extend` (`rascunho-dof.ts:115-119`), passa a declarar `motivo`
obrigatório explicitamente. Toda alteração seguinte (atualizar, blocos, processo, gravação
única) continua exigindo motivo.

**Motivo**: o banco só exige `ajuste_campo.motivo_cifrado` não vazio (`esquema.sql:926, 929`),
e o texto fixo atende. O registro de quem e quando fica em `ajuste_campo.usuario_id/em` e na
auditoria. A decisão de "primeiro salvamento" é do servidor (é a criação), nunca de uma marca
enviada pelo cliente.

**Conflito registrado**: a auditoria recomenda motivo sempre nos ajustes ao cadastro
("Ajustar nesta declaração", `auditoria-visual-2026-11-27.md:239` e `:666`). A D4 dispensa o
motivo no primeiro salvamento, e a criação da DTC já grava `ajustesCadastro` com o texto fixo
(`dtcs.ts:184`). O plano segue a D4 **(confirmar com o responsável, P3)**.

**Alternativas**: detectar o primeiro salvamento num `PATCH` por `revisao = 1` e
`criado_por` = sessão (necessário só se a tela criasse o rascunho antes de salvar; ela não
cria, R13); exigir motivo na criação só quando houver `ajustesCadastro` (depende de P3).

## R6. Motivo da última devolução da DTC e o "só participantes"

**Decisão**: novo `GET /dtc/:id/ultima-devolucao`, no padrão de `rascunhos.ts:214-271`
(`ultimaDevolucao` da DOF): a última linha de `devolucao_conferido_dtc` (e, com B2, dos
encaminhamentos recolhidos pelo destinatário), decifração com captura de dado corrompido
(conflito auditado `devolucao_motivo_invalido`) e auditoria `devolucao_dtc_consultada`. O
AAD do motivo já é ligado a tabela, registro e campo (`dtcs.ts:92-97`, `:433-438`).

**Só participantes**: a leitura do motivo exige que a sessão seja autor, quem devolveu, quem
conferiu ou, havendo encaminhamento, quem encaminhou ou o destinatário. A mesma regra passa a
valer para `GET /documentos/:id/ultima-devolucao` da DOF, que hoje entrega o motivo a
qualquer operador ativo porque usa o compartilhamento de rascunho
(`rascunhos.ts:217` com `consulta-dof.ts:192-198`). O admin não é participante
**(confirmar com o responsável, P4)**.

**Lista Devolvidas**: mostra quem devolveu e quando, que não são cifrados. O motivo vem ao
abrir a linha ou o documento, para não gerar uma decifração auditada por linha.

**Motivo**: atende FR-021, US4 cenas 1 e 4 e SC-008 sem mudar o banco.

**Alternativas**: generalizar o endpoint da DOF para os dois tipos (`ConsultasDof.linha` só
aceita DOF); decifrar o motivo de cada linha da lista (N leituras auditadas por página).

## R7. Busca de documentos emitidos

**Decisão**: novo `GET /api/v1/emissoes` com filtros e cursor
([contrato](contracts/emitidos-busca.md)). `GET /historico` continua como está até a web
migrar, porque `historicoEmissoesSchema` tem `.max(50)` e testes fixam os tetos de 5 e 50
(`tests/emissao.test.ts:609-630`; `tests/dtc.test.ts:711-714, 1039`).

- **Número**: o formato real é `N° {numero}{sufixo}/{ano}`, com sufixo `P` na DOF
  (`emissao-dof.ts:147, 160`) e vazio na DTC (`dtcs.ts:545, 557`). A numeração é por tipo,
  então "N° 12/2026" pode casar com até três DTCs. O filtro aceita `[N°] n[P][/aaaa]` e usa
  o índice único `emissao_tipo_ano_numero_key`. A spec e a auditoria escrevem "DOF/AAAA/n",
  formato que não existe **(alinhar os textos, P2)**.
- **Nome**: `nucleo.pessoa.nome_busca` pelo índice trigram `pessoa_nome_busca_trgm`. É o nome
  **atual** do cadastro, não o do snapshot.
- **CPF**: `pessoa.cpf_hash` (HMAC, `ProtetorDados.hashCpf`), como em `servidores.ts`.
- **Matrícula**: pela pessoa (`d.pessoa_id IN (vínculos e matrícula 2 com a matrícula)` e
  `v.matricula = $m`), porque não há índice em `documento(vinculo_id)`.
- **Período**: limites calculados em `America/Sao_Paulo`
  (`e.emitido_em >= ($de::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`), nunca
  `(emitido_em AT TIME ZONE ...)::date`, que não usa o índice `emissao_tipo_data`.
- **Cursor**: UUID da emissão, com comparação por linha
  `(e.emitido_em, e.id) < (SELECT r.emitido_em, r.id FROM documentos.emissao r WHERE r.id = $cursor)`,
  padrão de `emissoes.ts:166` e `servidores.ts:77`. Serializar `emitido_em` no JS perderia os
  microssegundos. Se a emissão do cursor for excluída, a resposta é 409 "A lista mudou;
  recomece a busca".
- **Escopo**: analista vê as próprias (`criado_por` ou `emitido_por`); `escopo=todos` exige
  `historico_terceiros` ou `cancelar_emitido` **e** ao menos um filtro (número, termo ou
  período), seguindo a R7 da auditoria.
- **Auditoria**: `historico_consultado` / `historico_geral_consultado`, com os **nomes** dos
  filtros usados, nunca os valores.

**Motivo**: SC-004 e FR-025 sem índice novo. O volume é de milhares de emissões por ano.

**Alternativas**: estender `/historico` (quebra o contrato estrito e os testes de teto);
`OFFSET` (instável com emissões novas); índice em `documento(vinculo_id)` ou em
`numero_formatado` (mudança de esquema desnecessária).

## R8. Contadores do Início ("Minhas pendências")

**Decisão**: novo `GET /api/v1/pendencias`, sem parâmetros
([contrato](contracts/pendencias.md)), com uma consulta única `count(*) FILTER (...)` sobre os
documentos ativos (`status IN ('rascunho','conferido')`). A classificação é extraída do CTE
`classificados` de `lista-documentos.ts` para um fragmento compartilhado, para que a lista e
os cartões nunca divirjam. Devolve só números, um `unicoDocumentoId` quando o total do cartão
é 1, e `modeloAprovado` por tipo (mesmo JOIN da emissão: `emissao-dof.ts:127-135`,
`dtcs.ts:532`). Para o admin, as filas vêm `null`; o painel do admin usa as respostas que já
existem (cargas, situação da atualização automática, usuários, exclusões).

**Sem polling auditado**: os contadores atualizam ao entrar, ao focar a janela e no evento
`sisdoc:alteracao`, que já existe. A consulta não grava auditoria, porque não devolve dado
pessoal **(confirmar com o responsável, P7)**. `seguranca.auditoria` é imutável, sem índice
em `em` ou `acao`, e a lista já grava uma linha a cada 30 s por tela aberta
(`lista-documentos.tsx:92`).

**Motivo**: as contagens das abas de `/documentos/lista` são de **visibilidade** (para
coordenador e admin, a aba Rascunhos conta os rascunhos de todos), então reaproveitá-las,
como sugere a auditoria (linha 189), daria números errados em "Meus rascunhos".
`GET /notificacoes/declaracoes` (`interacoes.ts:23-43`) não é usado pela web e conta tudo para
o admin, o que contraria D1; fica mantido por compatibilidade (`tests/dtc.test.ts:1009`) e
marcado como substituído.

**Alternativas**: reaproveitar `/documentos/lista` (duas chamadas, itens desnecessários,
contagem errada); estender `/notificacoes/declaracoes`; contar no navegador (baixa listas
inteiras).

## R9. Auditoria filtrada no servidor

**Decisão**: estender `GET /api/v1/admin/auditoria` de forma compatível, com filtros opcionais
de período, usuário (matrícula do operador), ação, documento (UUID ou número) e matrícula do
servidor; acrescentar nome e matrícula do usuário, a frase da ação e um alvo legível; criar
`GET /api/v1/admin/auditoria/exportacao` em CSV ([contrato](contracts/auditoria.md)).

- **Índices**: usuário → `auditoria_usuario_data`; matrícula do servidor → pessoa →
  `auditoria_pessoa_data`; documento → `(pessoa_id, documento_id, emissao_id)` e
  `pessoa_id = $p AND entidade_id = ANY($ids)` pelo índice de pessoa. Os eventos gravados
  sem `pessoa_id` (`*_nao_encontrada`, `emissao_*_repetida`, `emissao_*_chave_reutilizada`)
  ficam fora do filtro por documento, o que a tela informa.
- **Só período ou só ação**: não há índice em `em` nem em `acao`. O serviço acha os limites
  de `id` do período por busca binária na PK (cerca de 40 consultas baratas, com folga de
  1 dia para transações longas), filtra `id BETWEEN` e `em` exato, exige período quando não
  há usuário, matrícula ou documento, limita a janela a 92 dias e usa
  `SET LOCAL statement_timeout` na transação.
- **Frase**: mapa código → frase em `packages/contratos` (cerca de 110 códigos), com reserva
  "Ação registrada (código)" para códigos novos. O mesmo mapa serve a tela e o CSV.
- **Sem vazamento**: não devolve `detalhes` nem `ip` (o evento de exclusão física guarda o
  motivo em claro, `esquema.sql:309-312`). A máscara atual de `entidade_id` continua; o alvo
  vem como rótulo ("DOF N° 12P/2026", "matrícula 15-1").

**Motivo**: FR-029 e US8 cena 2 sem índice novo.

**Alternativas**: índices em `auditoria(em)`, `(acao, em)` ou `(entidade_id)` (mudança de
esquema, evitada); endpoint novo `/admin/auditoria/busca` (desnecessário, a extensão é
compatível com `tests/fundacao.test.ts:1298-1310`).

## R10. Início sem lista de pessoas e resultados com CPF mascarado

**Decisão**: `q` passa a ser obrigatório em `buscarServidoresQuerySchema`
(`packages/contratos/src/servidores.ts:10-29`), com a mensagem "Informe o termo de busca.";
saem o parâmetro `$6` e o ramo `$6::boolean OR` que lista todos os vínculos
(`apps/api/src/servidores/servidores.ts:79-80`). O Início não chama `/servidores` sem termo
(`apps/web/src/cadastro/servidores.tsx:28-48`) e mostra o estado "Busque por nome, CPF ou
matrícula". Pela D8, os resultados passam a trazer `cpfMascarado` (`***.000.001-**`) em vez
do CPF completo; o CPF completo, com máscara, fica só na ficha
([contrato](contracts/servidores-busca.md)).

**Motivo**: FR-005, SC-005 e US1 cena 2 ("nem na resposta do sistema"). Hoje a resposta sem
termo traz 50 nomes com CPF decifrado por página. Mascarar no servidor evita mandar ao
navegador um CPF que a tela não mostra (princípio VII).

**Efeitos**: quebram `tests/fundacao.test.ts:1557-1566`, `tests/referencias-transferencia.test.ts:299-333`,
`tests/interface-ajustes-visuais.test.ts:74-75`, `tests/interface-rascunhos.test.ts:691` e os
cenários visuais `tests/visual/cenarios.ts:14-18, 33` com os mocks de
`tests/visual/fixtures.ts:85-117`. API e web vão juntas na mesma fatia.

**Alternativas**: manter `q` opcional e esconder só na tela (não atende "nem na resposta");
exigir `q` só para alguns perfis (sem base na spec).

## R11. Rotas da web: o hash como fonte da verdade

**Decisão**: trocar "estado React com hash espelho" por "hash como fonte da verdade"
([contrato](contracts/rotas-web.md)). Um tipo `Rota` discriminado, com `lerRota` e `hashRota`
inversas e testadas por ida e volta; `useRota()` escuta `hashchange`, e as telas recebem só
identificadores e carregam os próprios dados.

- Compatibilidade: os aliases de `rotas.ts:6-10` e `DTC_*` continuam; `#/historico` vira
  alias de `#/emitidos`; `#/administracao/{x}` vira alias de `#/dados/*` e `#/admin/*`; os
  redirecionamentos da API (`apps/api/src/aplicacao.ts:37-40`) continuam.
- Em `#/dofs/X` e `#/dtcs/X`, a ordem de teste é: UUID → documento; `lote` → fila;
  `nova` → criação; senão, aba do enum. Minúsculas só no caminho, nunca nos parâmetros.
- Troca de sub-rota da mesma entidade (aba da ficha, `?vinculo=`, `?etapa=`) usa
  `replaceState`, não remonta a tela e não pede confirmação de saída. Troca de entidade ou de
  tela usa `pushState` e `confirmarSaida`. A chave da tela passa a ser tela + id, sem o
  `chaveTela` incremental (`app.tsx:164, 245`).
- "Nova DOF" e "Nova DTC" abrem `#/dofs/nova?vinculo={id}` e
  `#/dtcs/nova?vinculo={id}&tipo={TIPO}`; no primeiro salvamento, `replaceState` para
  `#/dofs/{id}?etapa=...`. A API só cria rascunho com cálculo, então não há id antes.
- O `replaceState(hashRota(rota))` de `app.tsx:182`, que apaga todo parâmetro que
  `hashRota` não conhece, sai.
- `document.title` por tela, sem nome nem CPF ("DOF em rascunho · SisDoc").
- Depois do login, o operador volta ao hash em que estava (`app.tsx:146` deixa de forçar
  `#/inicio`).
- Rota restrita ao perfil mostra "Sem acesso" com o caminho de volta, em vez de cair na busca
  (`app.tsx:110-111, 178-181`).

**Termo de busca**: fica em memória da SPA (estado do App ou módulo), com a pilha de cursores
e a posição de rolagem. Sobrevive a Voltar e Avançar, não ao F5; depois do F5, `#/servidores`
mostra "Faça a busca de novo". FR-002 dizia "apenas na sessão do navegador" e a auditoria (R8)
sugere `sessionStorage`, mas o SC-005 proíbe CPF ou nome em armazenamento do navegador, e o
termo pode ser CPF ou nome. **Decidido pelo responsável em 27/11/2026 (P1 aceita)**: o termo
fica só na memória da aba, nunca em armazenamento do navegador, URL ou título, e o F5 nos
resultados pede "Faça a busca de novo" (FR-001, exceção; FR-002). Os cursores são
identificadores (`vinculo_id`, ids numéricos) e podem ir para `history.state`.

**"Continuar de onde parei"**: `localStorage`, chave por usuário
(`sisdoc:recentes:{usuarioId}`), no máximo 5 itens `{ t: 'servidor'|'dof'|'dtc', id, v?, em }`,
com leitura e escrita em `try/catch` e validação Zod na leitura. Os rótulos vêm da API
(`GET /recentes`, [contrato](contracts/pendencias.md)); item que devolve 403 ou 404 some da
lista sem erro.

**Alternativas**: `react-router` (dependência nova, mais mudança); espelhar mais campos no
hash mantendo o estado (continua frágil no F5); `sessionStorage` para o termo (viola SC-005);
guardar recentes no servidor (tabela nova, mudança de banco).

## R12. Componentes compartilhados e matriz real nas fixtures

**Decisão**: novos componentes em `apps/web/src/compartilhado/`:

- `<EstadoConteudo>`: carregando, vazio e erro com "Tentar de novo" e a próxima ação, no
  lugar do conteúdo, com `role="status"` e `role="alert"` (os testes visuais esperam esses
  papéis, `tests/visual/cenarios.ts:7-11`). Substitui cerca de 15 implementações locais.
- `<DialogoConfirmacao>` com provedor e `confirmar({ titulo, resumo, rotuloAcao, perigo, motivo? }) => Promise`,
  sobre `<dialog>`/`showModal`, no padrão de `administracao/usuarios.tsx:51-65, 233-238`.
  Substitui primeiro as 7 confirmações de ação irreversível (`emissao-em-lote.tsx:91`,
  `historico.tsx:69`, `dtc/documento.tsx:106`, `dtc/editor.tsx:69`, `importacao.tsx:116, 205`,
  `sincronizacao.tsx:81`). A confirmação de saída (`app.tsx:57-58`) continua nativa e síncrona
  nesta etapa, porque o `beforeunload` só aceita o nativo e o `hashchange` exige resposta
  síncrona.
- `usePaginacaoCursor()` com pilha `[undefined, c1, c2, …]` e um `<Paginacao>` único
  ("‹ Anterior · 51–100 [de N] · Próxima ›"; o total só onde a API devolve).
- `Abas` com rota opcional e marcador de pendência; `PreviaDocumento` recolhível, sem o
  `querySelector('.barra-totais')` global (`previa-documento.tsx:13, 27`).
- CSS: regra `:disabled` para `button.secundario`, `button.perigo` e o seletor composto de
  `estilos.css:155`, depois de `estilos.css:165`, com as cores de `estilos.css:16`.

**Fixtures**: `tests/visual/fixtures.ts:167-169` inventa permissões (dá "Cancelar" ao
coordenador, contra `permissoes.ts:17`). Na fatia 1, passam a usar `perfilPermiteAcao` de
`apps/api/dist/seguranca/permissoes.js`, como já faz `tests/permissoes.test.ts:2`. Na fatia 2,
a matriz vai para `packages/contratos`, e web, API e fixtures usam a mesma fonte. As regras de
contexto (autor, destinatário, situação) continuam vindo da API como flags por item
(padrão de `emissoes.ts:220-225`), e as fixtures as montam com a mesma regra.

**Motivo**: FR-030, FR-031, FR-032, FR-035 e SC-007, sem biblioteca externa.

**Alternativas**: biblioteca de UI (destoa da stack e do CSS próprio); `acoes: Acao[]` em
`respostaSessaoSchema` (`/auth/me`, também sem banco, mas o schema é `strictObject` e não
resolve as regras de contexto); converter `confirmarSaida` em `Promise` já agora (mexe em
dezenas de assinaturas e em `tests/interface-rascunhos.test.ts:674-676`; fica para depois).

## R13. Gravação única no assistente da DOF

**Achado**: hoje não existe gravação de cálculo, blocos e processo numa chamada. São rotas
distintas (`rascunhos.controller.ts:149-181`), cada uma numa transação que exige a revisão
atual e faz `revisao + 1` (`rascunhos.ts:542-545, 590, 684, 730`), recusa "nenhuma alteração"
(`:579, 640, 724`) e grava `ajuste_campo` com o próprio motivo (`escrita-dof.ts:19-41`).
Encadear no cliente gera N revisões, pode deixar o rascunho salvo pela metade, e `atualizar()`
zera a confirmação do início (`rascunhos.ts:589`).

**Decisão**: novo `PATCH /api/v1/documentos/:id/completo` com
`salvarRascunhoDofSchema = { revisao, motivo, calculo?, admissaoEsperada?, anosRemovidosConfirmados?, blocos?, processo?, confirmarRemocaoProcesso? }`,
numa única transação ([contrato](contracts/rascunho-dof-gravacao.md)). `atualizar`,
`atualizarBlocos` e `atualizarProcesso` (`rascunhos.ts:534-740`) viram passos internos que
recebem o cliente; seções sem alteração são puladas; há um único `revisao + 1` e um
`registrarAjustes` por campo com o mesmo motivo; a confirmação do início só é zerada se o
cálculo mudar. O `POST /documentos` (criação) aceita `blocos` e `processo` opcionais e
dispensa o motivo (R5). "Salvar e encaminhar" e "Emitir agora" são uma gravação seguida do
encaminhamento ou da emissão, com a revisão devolvida: duas chamadas num gesto do operador,
como a auditoria admite (R4). As rotas atuais continuam por compatibilidade.

A DTC já tem gravação única (`PATCH /dtc/:id`, `packages/contratos/src/dtc.ts:162-165`).

**Motivo**: FR-010, FR-011 e SC-001 (uma gravação, um motivo) sem mudar o banco, mantendo o
registro por campo.

**Alternativas**: encadear no cliente os endpoints atuais (sem mudança na API, mas N
revisões, falha parcial e motivo exigido nos blocos de um rascunho recém-criado); criar
rascunho vazio ao clicar "Nova DOF" (mudaria a regra de cálculo obrigatório e criaria
rascunhos abandonados, sem D10).

## R14. DOF conferida pelo próprio autor analista sem encaminhamento

**Achado**: se o analista confere o próprio rascunho de DOF sem encaminhar, nenhum
coordenador vê o documento em Conferidas (`rascunhos.ts:171-177` exige encaminhamento
aberto), e hoje só o admin consegue emiti-lo. Além disso, o banco só aceita devolver uma DOF
conferida pelo admin, pelo coordenador autor ou pelo coordenador destinatário de
encaminhamento aberto (`validar_devolucao_conferido_dof`, `esquema.sql:613-620`). Com D1,
um documento nessa situação não poderia ser devolvido por ninguém, e, se os dados mudassem
depois da conferência, ficaria preso.

**Decisão do responsável (27/11/2026)**: o analista **também confere a própria DOF**, como já
confere a própria DTC. A proposta anterior deste plano (recusar com 409 "Encaminhe a DOF a um
coordenador para conferência.") sai. Consequências:

1. `POST /documentos/:id/conferir` pelo analista autor continua aceito (200), como hoje; a
   emissão mostra "Conferida pelo autor em dd/mm/aaaa" (R2). Pelo analista que não é o autor
   (inclusive em rascunho que ele só pode ler) → 404 "Rascunho não encontrado para
   conferência.", como hoje; o banco também só aceita o analista autor
   (`esquema.sql:548-556`);
2. a DOF conferida pelo autor sem encaminhamento aparece em Conferidas para os
   coordenadores, que podem emiti-la (o banco aceita: `validar_emissao_aprovacao` só olha o
   papel), e, a partir da fatia 3, também para o próprio autor ("Prontas para emitir");
3. devolvê-la: a partir da fatia 3, qualquer coordenador ativo (item opcional do pacote
   B1/B2, decidido, em `validar_devolucao_conferido_dof`, como já acontece na DTC,
   `esquema.sql:648`; [bloqueio-banco.md](contracts/bloqueio-banco.md)). Entre as fatias 2 e
   3, o banco só aceita o coordenador autor ou destinatário, então essa DOF não pode ser
   devolvida; não há efeito prático, porque a Produção não tem documentos até a fatia 3, que
   precede a primeira carga real.

**Alternativas**: recusar a conferência da própria DOF pelo analista com 409 (proposta
anterior do plano; descartada pela decisão de 27/11/2026); deixar o admin devolver **só**
essas DOFs (o banco já aceita o admin em `validar_devolucao_conferido_dof`,
`esquema.sql:615`), uma exceção à D1; descartada, porque a fatia 3 resolve pela devolução por
qualquer coordenador.

## Decisões que dependem do responsável

| Código | Decisão | Recomendação do plano | Antes da fatia |
| --- | --- | --- | --- |
| **B1** | Troca do corpo de `validar_emissao_aprovacao` (analista emite o próprio documento) — exceção ao SC-010 | **Decidido em 27/11/2026:** entra no `esquema.sql`; a Produção recebe pelo `recriar-banco` | 3 |
| **B2** | Troca de `validar_encaminhamento_dof` e trigger `cargo_encaminhado` (DTC com encaminhamento), com os itens opcionais | **Decidido em 27/11/2026:** junto com B1 | 3 |
| P1 | Termo de busca em memória (perde no F5) ou em `sessionStorage` (viola SC-005) | **Aceita em 27/11/2026:** só na memória da aba, nunca em armazenamento do navegador, URL ou título; o F5 nos resultados pede "Faça a busca de novo" (FR-001, FR-002 reescritos) | 6 |
| P2 | Número do documento: "DOF/AAAA/n" (spec) ou o formato real `N° nP/aaaa` | Formato real; corrigir os textos da spec | 9 |
| P3 | Ajustes ao cadastro no primeiro salvamento sem motivo (D4) ou com motivo (auditoria) | Seguir D4 | 2 |
| P4 | O admin lê o motivo da devolução? A regra "só participantes" vale também para a DOF? | Admin não lê; vale para os dois | 5 |
| P5 | Coordenador que emite direto uma DOF encaminhada a ele conta como conferente | Sim: a leitura mostra "Conferida por {coordenador}" (R2) | 2 |
| P6 | Emissão direta com encaminhamento aberto: recusar ou recolher sozinho | Recusar com "Retire o encaminhamento antes de emitir" | 2 |
| P7 | Consulta dos contadores sem auditoria (só números e identificadores) | Sem auditoria e sem polling | 8 |
| P8 | DOFs conferidas pelo autor analista sem encaminhamento: visíveis a todos os coordenadores para emitir. Para devolvê-las: pacote B1/B2 (opcional) ou exceção estreita do admin (sem banco, contra a letra da D1) | Sem objeto: o analista confere a própria DOF por decisão de 27/11/2026 (R14); a devolução por qualquer coordenador entra na fatia 3, e a Produção não tem documentos | 2 |
| P9 | Emissões em que o autor conferiu e outra pessoa emitiu: mostrar o fato literal | **Absorvida em 27/11/2026** pela conferência literal (R2): "Conferida pelo autor em dd/mm/aaaa", com quem emitiu na linha da emissão | 2 |

P1 foi aceita e P9 absorvida pela decisão de 27/11/2026; P8 ficou sem objeto. Até decisão contrária do responsável, o plano adota as recomendações de P2 a P7.
