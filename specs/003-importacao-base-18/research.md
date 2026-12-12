# Research: 003-importacao-base-18 — importação única da base de 18 tabelas do SIARH

Decisões técnicas que resolvem as incógnitas do plano. Cada uma registra a decisão, o motivo e
as alternativas descartadas. Itens que dependem de pendência externa (P1 a P16 de
`docs/DADOS_SISDOC.md`, seção 6) ficam como **dependência**, não como decisão. Itens que só o
responsável pode decidir estão em [plan.md](plan.md), "Decisões abertas para o responsável",
com a recomendação; aqui aparecem marcados **(decisão aberta Dn)**.

Levantamento feito em 11/12/2026 sobre o código do worktree da spec (branch
`003-importacao-base-18`, a partir da `main` v0.14.11), só leitura, sem dados pessoais e sem
abrir a base fictícia. As referências a arquivos valem para esse commit.

**O que existe hoje e não comporta a base** (ponto de partida de todas as decisões):

- `apps/api/src/importacao/corpo-arquivo.ts` lê o corpo inteiro na memória, com limite de 64 MB;
- `apps/api/src/arquivos/zip-leitura.ts` recebe o ZIP como `Buffer`, descompacta cada entrada com
  `inflateRawSync` e soma até 256 MB; não trata ZIP64, senha nem taxa de compressão;
- `apps/api/src/arquivos/csv.ts` decodifica o arquivo inteiro e monta todas as linhas na memória;
- `apps/api/src/importacao/carga/gravacao-carga.ts` grava tudo numa transação (tudo ou nada), com
  lotes de 500 linhas por `json_populate_recordset`, e registra uma linha de
  `importacao.carga_alteracao` por registro incluído ou alterado;
- `apps/api/src/importacao/rollback-importacao.ts` desfaz linha a linha, numa transação;
- `nucleo.historico_funcional` e `nucleo.historico_financeiro` têm `id` vindo da origem como
  chave primária, e o gatilho `revisar_vinculo_do_historico` atualiza o vínculo **por linha**;
- toda escrita em `pessoa`, `matricula`, `vinculo`, `dependente` e nos históricos toma, por
  comando, o bloqueio consultivo exclusivo da conferência da DOF
  (`nucleo.bloquear_escrita_na_conferencia`);
- não há migrações: o banco nasce de `apps/api/src/esquema/esquema.sql`, e a API, ao subir, só
  confere que o esquema existe (`apps/api/src/main.ts`).

## R1. Execução em segundo plano: processo filho dedicado

**Decisão**: a conferência, a gravação e o desfazer rodam num **processo Node filho**, criado
pela API com `child_process.fork` a partir de um ponto de entrada próprio
(`apps/api/dist/importacao/base/execucao/processo-importacao.js`), um por vez:

- o filho abre o próprio pool (2 conexões) com a configuração da instalação, recebe só o id da
  carga e o tipo de tarefa, e conversa com a API **pelo banco**: situação, fase, progresso, pulso
  (`pulso_em`) e pedido de cancelamento ficam em `importacao.carga` e `importacao.carga_progresso`;
- sobe com `--max-old-space-size=512` e prioridade de CPU abaixo do normal
  (`os.setPriority`), para não disputar com a API que atende os operadores;
- a mesma entrada atende a CLI (`npm run importacao-base`), usada no aceite e nas medições;
- ao subir, a API marca como `interrompida` toda carga `gravando` ou `desfazendo` sem pulso há
  mais de 2 minutos, e como `descartada` toda conferência `conferindo` sem pulso (FR-044: a
  parada do serviço tem o mesmo efeito do cancelamento).

**Motivo**: a leitura e a etapa (a) gastam CPU por horas no total. No mesmo laço de eventos da
API, a busca e a ficha deixariam de responder em 3 s (SC-005). Um processo separado isola
memória, CPU e falhas: se ele cair, a API continua de pé e a carga fica `interrompida`. O banco
como canal dispensa fila externa (a arquitetura não tem nenhuma) e sobrevive ao reinício.

**Alternativas**:

- `worker_threads` na própria API: divide o limite de memória do processo e uma falha nativa
  derruba a API;
- fila externa (Redis, RabbitMQ): componente novo na instalação, contra a arquitetura de
  monólito sem filas (`docs/ARQUITETURA.md`);
- serviço separado do sistema operacional (WinSW/systemd): mais um serviço para instalar e
  atualizar; o filho tem o mesmo efeito sem mexer na instalação.

## R2. Recebimento do pacote: em fluxo para o disco, fora do repositório

**Decisão**:

- `POST /api/v1/admin/importacoes` lê o corpo `application/octet-stream` **em fluxo** e grava num
  arquivo do diretório `importacao.diretorioPacotes` de `aplicacao.json` (caminho absoluto, fora
  do repositório, conferido na validação da configuração como já se faz com `pdf.diretorio`);
- o SHA-256 do pacote é calculado durante a gravação; o limite do arquivo recebido é de 3 GB
  (padrão, a confirmar; FR-007, P11) e o envio é cortado no primeiro byte acima dele;
- o arquivo é criado com permissão só do usuário do serviço e nome aleatório (UUID); o nome
  original não é guardado;
- o pacote é **apagado** assim que a leitura termina (com sucesso, recusa, cancelamento ou
  falha). O preparo (R5) é esvaziado ao fim da gravação, no descarte da conferência e na
  interrupção. Assim, nada do pacote fica no servidor depois do que FR-067 permite. Retomar
  exige enviar o pacote de novo (Clarifications de 11/12/2026);
- ao subir, a API apaga do diretório todo arquivo que não pertença a uma conferência em
  andamento.

**Motivo**: o pacote da base limpa tem cerca de 1,5 GB descompactado; não cabe na memória da API
nem no limite atual de 64 MB. Gravar em disco com o resumo calculado no caminho dá a identidade
do pacote (FR-064) sem segunda leitura.

**Alternativas**: manter o corpo na memória (inviável); receber em partes (multipart ou envio
fatiado com retomada): mais complexo, e o envio pela rede interna do ZIP compactado leva
minutos, não horas.

**Dependência**: o limite definitivo depende da P11. O tempo máximo de requisição do Node
(`requestTimeout`, 300 s por padrão) é ampliado só para esta rota.

## R3. Leitura do ZIP em fluxo, sem dependência nova

**Decisão**: novo leitor `apps/api/src/importacao/base/leitura/zip-fluxo.ts`, só com `node:fs`
e `node:zlib`:

1. lê o fim do arquivo e o diretório central por **leitura posicional** (`fs.read` com
   deslocamento), sem carregar o ZIP;
2. aceita ZIP64 (campo extra 0x0001) para tamanhos e deslocamentos; recusa disco múltiplo;
3. recusa entrada com o bit de criptografia ligado ("protegido por senha"), método diferente de
   0 (armazenado) e 8 (deflate), e entrada cuja taxa declarada passe de 100:1 (padrão, a
   confirmar; "taxa de compressão anômala");
4. confere a soma dos tamanhos descompactados **declarados** contra o limite de 3 GB antes de
   ler qualquer linha (FR-007);
5. lê cada entrada com `fs.createReadStream({ start, end })` encadeado em
   `zlib.createInflateRaw()`, contando os bytes reais: se passar do declarado, a leitura é
   interrompida e o pacote recusado (bomba de compressão);
6. confere o CRC-32 de cada entrada com `zlib.crc32` (Node 24) no fim do fluxo.

As regras de nome (P1 a P3) e o manifesto (P5) são avaliados sobre o diretório central, antes de
ler as linhas. Os arquivos que começam com ponto e a pasta `__MACOSX/` são ignorados (FR-002).

**Motivo**: o leitor atual já é próprio (sem `yauzl`/`unzipper`) e tem as regras de nome que a
spec repete; o que falta é trocar `Buffer` por leitura posicional e fluxo. `node:zlib` cobre
inflate e CRC-32; não há o que justificar uma dependência.

**Alternativas**: `yauzl` (bom leitor em fluxo, mas dependência nova para algo que o código já
faz pela metade); descompactar o ZIP inteiro numa pasta temporária (dobra o disco usado e deixa
mais uma cópia dos dados pessoais).

## R4. CSV em fluxo

**Decisão**: novo analisador incremental `leitura/csv-fluxo.ts`, derivado de
`apps/api/src/arquivos/csv.ts`, que recebe pedaços de texto e emite registros:

- decodificação com `TextDecoder('utf-8', { fatal: true, stream: true })`, que trata caracteres
  partidos entre pedaços e recusa o arquivo fora de UTF-8 (P4);
- BOM removido só no início; separador fixo `;`; fim de linha LF ou CRLF; aspas RFC 4180;
- cada registro leva o número da linha física em que começa (cabeçalho = linha 1; FR-038). A
  base não tem quebra de linha dentro de campo (`docs/BASE_FICTICIA.md`, seção 3); se houver, o
  registro conta pela linha em que começa;
- o leitor respeita a contrapressão: só pede mais dados quando o lote anterior foi gravado no
  preparo (R6), o que limita a memória a um lote por vez;
- campos lidos **pelo nome** do cabeçalho (FR-003): coluna do dicionário ausente recusa o pacote
  (G1); coluna a mais gera aviso e é ignorada (G2); linha com número de campos diferente do
  cabeçalho é rejeitada (G3);
- o limite de 10 milhões de linhas por arquivo (padrão, a confirmar) recusa o pacote assim que é
  excedido (FR-007);
- o SHA-256 e a contagem de linhas de cada arquivo são calculados no fluxo e conferidos com o
  manifesto, quando houver (P5).

**Motivo**: o analisador atual já é uma máquina de estados por caractere; torná-lo incremental é
uma mudança local. A contrapressão garante o requisito do SC-004 ("sem carregar um ano inteiro
do financeiro na memória").

**Alternativas**: `csv-parse` (dependência nova sem ganho: o formato é fixo e simples);
`readline` (não trata aspas nem CRLF dentro de campo).

## R5. Onde ficam os dados intermediários: esquema `preparo` no PostgreSQL

**Decisão**: o cruzamento entre tabelas (etapas b a f) roda **em SQL**, sobre tabelas de preparo
`UNLOGGED` num esquema próprio, `preparo`, criadas pelo `esquema.sql` (uma por planilha; o
financeiro numa só tabela, com o ano do arquivo):

- a etapa (a) roda em TypeScript, no fluxo, linha a linha (R7), e grava no preparo a linha já
  normalizada e tipada, com o estado da linha, a posição no arquivo e o resumo da linha bruta
  (para a G4);
- as etapas (b) a (f), a cascata, a comparação com o banco e o cálculo das contagens são
  comandos SQL sobre o preparo, um por regra ou grupo de regras, com índices criados depois da
  carga de cada tabela;
- só uma importação roda por vez (FR-046; R14), então o preparo é único: é esvaziado
  (`TRUNCATE`) no início de cada conferência, ao fim da gravação, no descarte e na interrupção;
- o papel do aplicativo recebe `SELECT, INSERT, UPDATE, DELETE, TRUNCATE` no `preparo`; o
  `ANALYZE` depois de cada carga usa uma função `SECURITY DEFINER`, como
  `nucleo.atualizar_estatisticas()`;
- `UNLOGGED` porque o preparo é descartável: se o PostgreSQL cair, ele volta vazio e a
  conferência é refeita com o pacote reenviado.

**Motivo**:

- as regras K, C e R cruzam milhões de linhas: 4,7 milhões de notas de fator com 944 mil
  avaliações (R1, C15), 1,1 milhão de férias com 108 mil vínculos (C11), 19,8 milhões de
  lançamentos com vínculos e eventos (K15, C16). Em SQL, cada regra é uma junção com índice; em
  memória, seriam estruturas de vários GB (a medição de 11/12/2026, só na base suja de 10 mil
  servidores, teve pico de 1.050 MB);
- o PostgreSQL já está na instalação e já sabe ordenar e juntar em disco quando não cabe na
  memória (`work_mem`);
- a comparação com o banco (incluir, alterar, inalterada, divergente, removida) também é junção
  entre o preparo e o núcleo, no mesmo banco;
- a regra testável fica pequena: cada regra é um arquivo com um comando SQL e um teste com
  linhas sintéticas no preparo (Q1, Q7).

**Alternativas**:

- **só os conjuntos de chaves na memória**, como sugeria a fonte detalhada ("Segundo plano e
  lotes"): cobre (b) e (c), mas não as regras C e R, que precisam de mais que chaves (datas,
  notas, padrões). Seria preciso reler os arquivos várias vezes;
- **SQLite ou DuckDB em arquivo temporário**: dependência nativa nova, mais um formato de dado
  pessoal em disco e a comparação com o banco teria de copiar o núcleo para lá;
- **ordenação externa em arquivos temporários** (merge join manual): reimplementa o que o banco
  faz, com muito mais código;
- **tabelas temporárias da sessão** (`CREATE TEMP TABLE`): somem se a conexão cair no meio de
  uma conferência de horas e exigem privilégio de criação para o papel do aplicativo;
- **tabelas comuns (logadas)**: dobram a escrita em disco (WAL) sem ganho, porque o preparo não
  precisa sobreviver a uma queda.

## R6. Carga do preparo sem dependência nova

**Decisão**: o escritor do preparo grava lotes de 5.000 linhas com
`INSERT ... SELECT * FROM unnest($1::int[], $2::text[], $3::date[], ...)`, um parâmetro de
vetor por coluna, numa conexão do processo filho. O lote seguinte só é lido do ZIP depois do
`INSERT` anterior (contrapressão, R4). A fatia 2 mede a vazão na base limpa; a meta de projeto é
carregar o preparo inteiro em até 40 minutos (parte do orçamento de 2 h do SC-004).

Se a medição mostrar que não cabe, a troca é por `COPY ... FROM STDIN` com o pacote
`pg-copy-streams` (puro JavaScript, sem dependência nativa, mantido no ecossistema do `pg`), com
nova justificativa registrada no PR. A troca fica isolada no escritor do preparo.

**Motivo**: `unnest` com vetores tipados evita o custo de JSON do método atual e tem vazão da
mesma ordem do `COPY` para lotes desse tamanho, sem dependência nova. A spec pede "sem
dependência nova se possível".

**Alternativas**: `json_populate_recordset` (o atual; mais lento por montar e analisar JSON);
`COPY` com `pg-copy-streams` desde o início (dependência nova sem medição que a justifique);
`INSERT` de várias linhas com parâmetros posicionais (limite de 65.535 parâmetros por comando).

## R7. Etapas do cruzamento: onde cada uma roda

**Decisão**:

| Etapa                     | Onde                               | O que faz                                                                                                                                                                                   |
| ------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pacote (P1 a P5, G1, ZIP) | TypeScript, antes de ler as linhas | Recusa o pacote inteiro; nada vai para o preparo                                                                                                                                            |
| (a) cada linha            | TypeScript, no fluxo               | G2 a G13, N1 a N38 (exceto N15, N20, N23, N37), normalizações G6, G8, G10, G11a, K1, K2; cifra os campos sensíveis (R8) e grava a linha no preparo com o estado `formato_ok` ou `rejeitada` |
| (b) chaves                | SQL                                | G4 (pelo resumo da linha bruta), K3 a K7, K17, K19 a K21, K24, K25                                                                                                                          |
| (c) integridade           | SQL                                | K8, K8a, K9, K10 a K16, K18, K22, K23, N15 e a cascata (R9)                                                                                                                                 |
| (d) coerência             | SQL                                | C1 a C18, com a regra "linha que falta porque foi rejeitada"                                                                                                                                |
| (e) recálculo             | SQL                                | R1 a R7, N20, N23 (estas duas em toda linha `formato_ok`, inclusive as rejeitadas em cascata)                                                                                               |
| (f) área                  | SQL                                | X1 a X6 (por junção com as tabelas de correspondência e as marcações) e N37 (só com `base_ipam` aprovada)                                                                                   |
| Comparação                | SQL                                | incluir, alterar, inalterada, divergente, removida (R10)                                                                                                                                    |

Cada etapa lê só as linhas que passaram pelas anteriores (FR-022): o estado da linha no preparo
é o filtro. As fórmulas e leituras adotadas são as da fonte detalhada e de
[medicao-regras-cr.md](medicao-regras-cr.md), sem nenhuma regra nova.

**Datas e arredondamento**: a soma de anos civis da R5 e da N30 usa `date + interval 'n years'`
do PostgreSQL, que leva 29/02 a 28/02 em ano não bissexto, como a regra exige; um teste fixa os
45 casos de 29/02 com datas sintéticas. R6 e R7 arredondam com `round(numeric, 2)`, que
arredonda a metade para longe do zero (**decisão aberta D10**, ligada à P7).

**Motivo**: a etapa (a) é por linha e precisa do valor bruto (para normalizar e registrar o
original); as demais são entre linhas e tabelas, e o SQL é a ferramenta certa (R5).

**Alternativas**: tudo em SQL, inclusive a etapa (a) (o preparo teria de guardar o texto bruto
de todos os campos, e as normalizações G11a e K2 ficam ilegíveis em SQL); tudo em TypeScript
(R5).

## R8. Privacidade no preparo, nas ocorrências e nos logs

**Decisão**:

- **campos sensíveis** (FR-065): os que o núcleo já cifra (CPF, nomes da mãe e do pai, RG,
  título, CTPS, PIS/PASEP, habilitação, logradouro, número, CEP, agência e conta, descrição e
  observação do histórico funcional) e os novos de mesma natureza (complemento do endereço,
  e-mail, telefone) entram no preparo **já cifrados** com o `ProtetorDados` existente; o CPF
  entra também como HMAC, que é a chave de junção das regras K. Nome, data de nascimento e
  valores financeiros ficam no preparo como ficam no núcleo (o núcleo guarda nome e valores em
  claro para busca e cálculo; FR-066 pede a mesma proteção, não uma nova);
- **ocorrência**: em campo sensível, o valor original e o normalizado (ou o esperado e o
  recebido) vão para colunas cifradas (`valor_original_cifrado`, `valor_novo_cifrado`), e as
  colunas em claro ficam vazias. A API e o CSV mostram "valor omitido". Nenhuma tela desta spec
  decifra esses valores. A lista de campos sensíveis é uma constante única em
  `packages/contratos/src/importacao-base/planilhas.ts`, usada pela etapa (a), pela API e por
  um teste que varre o relatório e o CSV das duas bases (SC-011);
- **logs** (Q13): só identificadores da carga, planilha, fase, contagens e duração; nunca valor
  de campo. A auditoria grava ação, carga e contagens (FR-063);
- **pacote**: apagado ao fim da leitura (R2); preparo esvaziado nos momentos de FR-067.

**Motivo**: o preparo é uma cópia temporária dos dados pessoais; cifrar ali o que o núcleo cifra
mantém o mesmo nível de proteção do núcleo (princípio VII), e o HMAC permite as junções sem
decifrar.

**Alternativas**: preparo todo em claro (mais simples, mas deixa CPF e endereço legíveis no
banco por horas); cifrar também nome e valores no preparo (as regras C e R usam valores e datas,
e o núcleo não os cifra).

## R9. Cascata e causa raiz, guardadas de forma compacta

**Decisão**:

- a cascata é calculada em SQL, na ordem da fonte detalhada: pessoa → vínculos (pelo par
  `cod_pessoa`, `cpf`) → as 12 tabelas filhas pela matrícula do SIARH e a comissão pelo membro →
  fatores pela avaliação; evento → lançamentos; fator → notas. A linha divergente (conflito com
  o banco) desce do mesmo jeito (FR-027, FR-035);
- toda linha da cascata aponta a **causa raiz original**, não a intermediária: o fator de uma
  avaliação de um vínculo de uma pessoa rejeitada aponta a linha da pessoa;
- cada causa raiz é **uma** ocorrência em `importacao.carga_ocorrencia`, com a contagem da
  cascata por planilha em `importacao.carga_cascata`;
- as linhas da cascata são guardadas por causa raiz e por arquivo como **vetor de números de
  linha** (`linhas integer[]`) em `carga_cascata`, não como uma ocorrência por linha. O CSV e a
  tela expandem o vetor quando pedidos;
- a regra "linha que falta porque foi rejeitada" (FR-029, FR-030) usa o critério da medição:
  existe linha rejeitada ou divergente da mesma matrícula (ou do mesmo `id_avaliacao`) na tabela
  da linha que falta; então a ocorrência aponta essa linha como causa raiz.

**Motivo**: sem a decisão da área (P5), um único código de vínculo sem correspondência (X5)
rejeita todos os vínculos daquele código e leva milhões de lançamentos em cascata. Uma linha de
ocorrência por linha em cascata chegaria a dezenas de milhões de registros; o vetor de inteiros
guarda 20 milhões de linhas em cerca de 80 MB (compactado pelo TOAST), e o relatório continua
completo (FR-027, FR-040).

**Alternativas**: uma ocorrência por linha em cascata (volume); só a contagem por causa raiz
(perde "cada linha da cascata aponta a causa raiz"); faixas de linhas (as linhas de um vínculo
no financeiro são espalhadas, e as faixas não comprimem).

## R10. Comparação com o banco e idempotência

**Decisão**:

- **chave de cada tabela**: a do quadro de chaves da fonte detalhada. Nos históricos do núcleo,
  a chave de carga é a planilha de origem mais o `id` ou a chave natural, guardada na coluna
  `chave_carga` (única), o que separa `ferias.movi_id` de `ato_funcional.id_ato` (FR-020). Os
  `id` dos históricos passam a ser gerados pelo banco;
- **comparação por colunas** em SQL, depois da normalização (`IS DISTINCT FROM` coluna a
  coluna). Nas tabelas com campo cifrado, a comparação usa a coluna `hash_sensivel`: HMAC-SHA-256
  (chave `hmac` da instalação, domínio próprio) da chave do registro mais os valores
  normalizados dos campos cifrados. A chave do registro entra no HMAC para que dois registros
  com o mesmo conteúdo sensível não tenham o mesmo resumo;
- **reenvio** (FR-045, SC-003): como a comparação é depois da normalização, o mesmo pacote dá
  100% de `inalterada`, inclusive nas linhas normalizadas;
- **componente da chave preenchido depois** (FR-021; padrão, a confirmar; P6): sem registro com a
  chave exata, procura no banco registros da mesma planilha e matrícula que diferem só num
  componente da chave natural que estava vazio no banco e veio preenchido. Com exatamente um,
  a linha vira `alterar`, com aviso, e a `chave_carga` do registro é atualizada; com mais de um,
  `divergente`;
- **removida** (FR-034): anti-junção entre o núcleo e as chaves de **todas** as linhas do pacote
  (inclusive rejeitadas e divergentes cuja chave se leu), por planilha. Registro do banco que não
  aparece em nenhuma linha vira ocorrência `removida`; nada é apagado. As tabelas que a base não
  traz (como `dependente`) seguem a regra geral até a P16 (**dependência P16**);
- **divergente** (FR-035): matrícula (`numfunc`) de outra pessoa, matrícula do SIARH ou
  `id_funcionario` de outro vínculo, `cod_pessoa` de outro CPF.

**Motivo**: a comparação coluna a coluna no banco evita trazer milhões de registros para o Node;
o HMAC resolve as colunas cifradas, cujo texto cifrado muda a cada gravação (IV aleatório).

**Alternativas**: decifrar no Node e comparar (funciona, mas traz 1,7 milhão de históricos
para a memória do filho em pedaços); resumo de linha inteira sem chave (vazaria igualdade de
conteúdo sensível entre registros).

## R11. Gravação em lotes, progresso, cancelamento e interrupção

**Decisão**:

- a gravação lê do preparo só as linhas com ação `incluir` ou `alterar`, por planilha, na ordem
  de carga da fonte detalhada, em **lotes por faixa de linha do preparo**: 20.000 linhas no
  financeiro e nas notas de fator, 5.000 nas demais (ajustáveis pela medição; cada lote deve
  durar menos de 20 s no servidor de teste, para o SC-006);
- cada lote é **uma transação**: grava no núcleo, grava as imagens anteriores dos alterados
  (R13), atualiza `carga_progresso` (lote, linhas) e o pulso da carga. Ou o lote inteiro fica, ou
  nada dele (FR-042);
- entre um lote e o seguinte, o filho lê `cancelamento_pedido_em`; se houver pedido, para e marca
  a carga `interrompida`, com quem cancelou e quando (FR-044). A falta de espaço em disco
  (`53100`) ou a queda da conexão desfazem só o lote em curso e deixam a carga `interrompida`;
- o progresso por planilha e por lote fica em `importacao.carga_progresso` e é lido pela tela a
  cada 5 s (SC-009 pede 30 s);
- **gatilhos**: o gatilho por linha `revisar_vinculo_do_historico` vira gatilho **por comando**,
  com tabela de transição, que atualiza cada vínculo afetado uma vez por lote (o comportamento
  para quem lê a revisão é o mesmo). O bloqueio da conferência da DOF continua só nas tabelas que
  a DOF e a DTC leem (pessoa, matrícula, vínculo, dependente, históricos); as tabelas novas não o
  tomam, porque nenhum documento as lê nesta spec (pendência P10). Como cada lote é curto, uma
  conferência de DOF espera no máximo um lote;
- ao fim, `ANALYZE` das tabelas tocadas (função `SECURITY DEFINER` estendida às novas).

**Motivo**: lotes curtos em transações próprias dão progresso real, cancelamento em menos de
1 minuto e nenhum lote pela metade. O gatilho por linha atualizaria o vínculo mais de 2 milhões
de vezes na carga inicial, inchando a tabela mais lida pelas telas.

**Alternativas**: uma transação por planilha (o financeiro seria uma transação de horas, sem
cancelamento útil, segurando bloqueios); desligar gatilhos durante a carga (exige privilégio de
dono e esconde a mudança de revisão das DOFs abertas).

## R12. Conferência válida para gravar e retomada da carga interrompida

**Decisão**:

- a conferência e a gravação são a **mesma carga**: a conferência cria a carga (`conferindo` →
  `conferida`), e gravar muda a mesma carga para `gravando`. Gravar exige (FR-041): carga
  `conferida`; preparo ainda dela; e nenhuma outra carga que tenha mudado de situação para
  `gravada`, `interrompida` ou `desfeita` depois do início dessa conferência. Senão, 409 com "Confira
  o pacote de novo";
- conferência sem nada a incluir ou alterar (reenvio, SC-003) termina `descartada`, com motivo
  "sem mudanças", e o relatório fica disponível; nenhuma carga é gravada (FR-045);
- **retomada** (FR-045): se o resumo do pacote é igual ao de uma carga `interrompida` ainda não
  retomada nem desfeita, a nova carga guarda `retoma_carga_id`. A comparação com o banco já vê
  os lotes que a interrompida gravou como `inalterada`, então a retomada grava só o que faltou,
  sem duplicar, e as contagens finais batem com as de uma gravação sem interrupção (SC-006);
- uma carga com retomada não desfeita não pode ser desfeita: a tela indica a retomada, a desfazer
  antes (US4 cena 3);
- pacote diferente sobre uma interrompida é uma carga comum, contra o banco como está.

**Motivo**: a idempotência da comparação (R10) já resolve a retomada; não é preciso guardar onde
a interrompida parou.

**Alternativas**: retomar do último lote gravado sem reconferir (exigiria manter o preparo e o
pacote depois da interrupção, contra FR-067).

## R13. Desfazer em escala

**Decisão**:

- **incluídos** não geram mais linha em `carga_alteracao`: cada registro do núcleo ganha a coluna
  `carga_inclusao_id` (a carga que o incluiu), além do `carga_id` atual (a última que o gravou). O
  desfazer remove `WHERE carga_inclusao_id = X`, em lotes, em ordem inversa à de carga
  (lançamentos primeiro, pessoa por último);
- **alterados** continuam com a **imagem anterior cifrada** em `carga_alteracao`, uma linha por
  registro alterado, com a chave do registro. A imagem é necessária para voltar ao estado anterior
  e contém dados pessoais, por isso continua cifrada (princípio VII). O volume fica proporcional ao
  que mudou de fato, não ao tamanho da base;
- **pré-checagem**, antes do primeiro lote (FR-048), recusando com a lista do conflito:
  1. carga de retomada não desfeita (R12);
  2. registro incluído ou alterado por esta carga cujo `carga_id` atual é de outra carga ainda
     `gravada` ou `interrompida`;
  3. DOF ou DTC, emitida ou em rascunho, ligada a pessoa ou vínculo incluídos por esta carga;
- o desfazer roda no processo filho (R1), com situação `desfazendo`, progresso por planilha e lote
  e pulso. Se parar no meio, volta a `interrompida` com a marca "desfazer incompleto" e pode ser
  pedido de novo: remover por `carga_inclusao_id` e restaurar a imagem anterior são idempotentes;
- termina `desfeita`, com quem, quando e o motivo (FR-047).

**Motivo**: na carga inicial da base limpa, quase tudo é inclusão (cerca de 28 milhões de
registros). Guardar uma linha por inclusão dobraria a escrita e o espaço; marcar o registro custa
16 bytes por linha e um índice. As alterações, que precisam da imagem, são poucas numa carga
comum.

**Alternativas**:

- manter a linha por registro incluído (28 milhões de linhas a mais e desfazer linha a linha);
- imagem anterior sem cifra (contra o princípio VII);
- desfazer por cópia de segurança do banco (desfaria também o que não é da carga, como
  documentos emitidos depois).

## R14. Uma importação por vez

**Decisão**: índice único parcial em `importacao.carga` sobre uma expressão constante, `WHERE
situacao IN ('conferindo', 'gravando', 'desfazendo')`, garante no banco que só uma carga está
ativa (FR-046). O envio novo nesse período recebe 409 com a situação da carga em andamento; a
atualização automática pula o horário e registra o motivo na situação. O bloqueio consultivo
atual (`CHAVE_BLOQUEIO_IMPORTACAO`) continua em cada lote, por segurança contra o pacote antigo
durante a transição.

**Motivo**: o bloqueio consultivo dura uma transação, e as tarefas novas duram horas, em muitas
transações. O índice único resolve sem processo de controle.

**Alternativas**: bloqueio consultivo de sessão segurado pelo filho (some se a conexão cair, e a
API não o enxerga para responder 409 com a situação).

## R15. Esquema: fechado na fatia 1, aditivo, e Produção só por `recriar-banco`

**Decisão**:

- todas as mudanças de esquema desta spec (núcleo ampliado, tabelas novas, `importacao`
  ampliada, esquema `preparo`, gatilho por comando, permissões) entram **de uma vez na fatia
  1**, no `esquema.sql`, com `specs/000-baseline/data-model.md` atualizado no mesmo PR
  (restrição de modelagem). As fatias 2 a 10 não mudam o esquema;
- a mudança é **aditiva** em relação ao que a DOF, a DTC, a ficha e a importação atual leem:
  colunas novas anuláveis, tamanhos maiores, uma restrição afrouxada (`evento_*` do histórico
  funcional) e `id` dos históricos gerado pelo banco quando não informado
  (`GENERATED BY DEFAULT AS IDENTITY`). A importação de 6 tabelas e o pull atual continuam
  funcionando até a fatia 9 (detalhe em [data-model.md](data-model.md), seção 6);
- a primeira carga da base exige o núcleo sem registros gravados pelo pacote de 6 tabelas (SC-001
  parte de "banco vazio ou recriado"); a conferência recusa com o motivo, e as cargas antigas
  podem ser desfeitas antes **(decisão aberta D11)**;
- na Produção, a mudança só entra pelo `npm run recriar-banco`, com confirmação explícita do
  responsável na hora, que também decide o momento **(decisão aberta D1)**.

**Motivo**: sem migrações, cada mudança de esquema na Produção é uma troca do banco. Concentrar a
troca numa fatia reduz o número de trocas a uma. A API não confere a versão do esquema ao subir,
então código que lê coluna nova num banco antigo falharia em tempo de execução; com o esquema
fechado, só a fatia 1 tem esse risco.

**Alternativas**: uma mudança de esquema por fatia (até 5 trocas da Produção); escrever um
mecanismo de migração (fora do escopo; a arquitetura decidiu não ter).

## R16. De-para e catálogo de regras versionados; correspondências como dados

**Decisão**:

- o **de-para** (campo da base → coluna do núcleo, ou "só cruzamento") e o **catálogo de regras**
  (código, etapa, condição, efeito, campo, "O que fazer") são **código versionado** em
  `packages/contratos/src/importacao-base/` (`depara.ts`, `catalogo-regras.ts`), com número de
  versão explícito. Um teste calcula o SHA-256 do conteúdo e falha se o conteúdo mudar sem a versão
  mudar;
- na primeira conferência de cada versão, a API grava em `importacao.versao_artefato` o tipo
  (`depara` ou `catalogo`), a versão, o resumo e o conteúdo em JSON; cada carga aponta as versões
  usadas (FR-008, FR-032, FR-064);
- as **tabelas de correspondência** (afastamento, situação das férias, `cod_vinculo`,
  `tipo_mudanca`) são **dados**, aprovados pela área e registrados pelo admin com a referência da
  aprovação (FR-014, FR-059): `importacao.correspondencia_versao` e
  `importacao.correspondencia_item`. A conferência usa a versão mais recente de cada tipo e grava
  as quatro versões na carga. Valor do núcleo fora dos `tipo` atuais é recusado no registro
  (FR-015: tipo novo só por revisão da spec);
- as **marcações de evento** ficam em `nucleo.evento_marcacao`, com uma linha por mudança
  (referência da aprovação, quem, quando) e a vigente sem `substituida_em` (FR-019, DI-11);
- o catálogo também diz se a regra está **ativa**: N37 só com `base_ipam` aprovada; regras ligadas
  a pendências sem decisão (art. 39 da P12, DIV-17 da P7) ficam fora do catálogo até a decisão.

**Motivo**: o de-para e as regras mudam o SQL e o código; versioná-los no repositório os põe sob
revisão de PR (é assim que o responsável os aprova). As correspondências mudam por decisão da área,
sem nova versão do sistema, por isso são dados.

**Alternativas**: de-para como dados editáveis na tela (permitiria mudar o destino de um campo
sem revisão de código e sem teste); correspondências no código (cada decisão da área exigiria uma
versão nova do SisDoc).

## R17. Relatório: contagens, causa raiz, filtros e CSV

**Decisão**:

- contagens por planilha (FR-036) em `importacao.carga_contagem`, calculadas por SQL ao fim da
  conferência; por regra (FR-037), por agregação das ocorrências;
- a ocorrência (FR-038) guarda planilha, arquivo, linha, regra, campo, efeito, causa raiz (id da
  ocorrência raiz) e os valores, em claro ou cifrados (R8). O texto "O que fazer" vem do catálogo
  pela regra, não é repetido em cada linha;
- a tela lista por página (cursor por id, 50 por página), com filtros por planilha, regra e efeito
  (FR-039), e as causas raiz em lista própria, uma vez cada, com a cascata por planilha (SC-008);
- o CSV é gerado **em fluxo** a partir de um cursor do banco, com `;` e UTF-8 com BOM, uma linha
  por ocorrência e uma por linha de cascata (o vetor é expandido), com "valor omitido" nos campos
  sensíveis (FR-039, FR-065);
- o resumo em frases (spec 002, US7) é montado na web a partir das contagens.

**Motivo**: a base limpa já gera dezenas de milhares de avisos conhecidos (DIV); a resposta atual
"até mil ocorrências" não serve. Paginação por cursor e CSV em fluxo mantêm a memória constante.

**Alternativas**: devolver tudo de uma vez (inviável); gerar o CSV em arquivo no servidor (mais
uma cópia de dados no disco).

## R18. Canal API: mesmo caminho, contrato definido pelo SisDoc

**Decisão**:

- o contrato que a futura API do SIARH deve atender ([contracts/api-siarh.md](contracts/api-siarh.md))
  entrega um **manifesto** (JSON) e **um CSV por arquivo**, no mesmo formato do ZIP. O SisDoc
  baixa os arquivos em fluxo para o diretório de pacotes, confere linhas e SHA-256 com o
  manifesto e entrega à mesma conferência, por uma fonte de arquivos comum ao ZIP e à API
  (`leitura/fonte-pacote.ts`). O manifesto é obrigatório no canal `api`;
- a carga é sempre **completa**, como a do ZIP, até a API existir (Assumptions da spec);
- com mudanças, a execução grava sem o diálogo da tela, como o pull faz hoje: a agenda
  configurada pelo admin é a decisão de gravar. O desfazer e o relatório são os mesmos do ZIP;
- **pacote idêntico**: se o resumo dos arquivos é igual ao da última conferência concluída, com
  as mesmas versões de de-para, catálogo e correspondências, e nenhuma carga mudou o banco depois
  dela, a execução termina "sem mudanças" sem reconferir;
- a agenda, a execução manual, as repetições, o disjuntor, a situação para todos os perfis e o
  aviso de dados possivelmente desatualizados continuam (FR-054), sobre `importacao.pull_estado`;
- o pacote de 6 tabelas (canal arquivo), o pull de pessoas, o leitor XLSX da importação e a CLI
  `npm run importacao` antigos são **retirados** na fatia 9 (FR-055). O bloco `sincronizacao` de
  `aplicacao.json` continua com o mesmo nome; o campo `limitePagina` passa a ser aceito e
  ignorado por uma versão, para que uma configuração existente não impeça o serviço de subir;
- execução sem mudanças e com as mesmas ocorrências da última carga não grava carga
  **(decisão aberta D5)**.

**Motivo**: CSV por arquivo é o mesmo formato do ZIP, com o mesmo leitor e o mesmo relatório
(SC-010). JSON paginado exigiria outro leitor e outro conjunto de testes. O atalho do pacote
idêntico evita 2 h de conferência a cada execução agendada quando nada mudou.

**Alternativas**: a API entregar o ZIP pronto (possível; o contrato aceita como variação, mas
perde a conferência por arquivo e a repetição de um arquivo só); JSON paginado por tabela (outro
leitor); manter o pull por pessoa (contrariaria FR-053).

## R19. Área Dados na web

**Decisão**: a área Dados da spec 002 (US7, FR-027; rotas `#/dados/importar`,
`#/dados/importacoes` e `#/dados/atualizacao` já previstas em
`specs/002-telas-operador/contracts/rotas-web.md`) é implementada em `apps/web/src/dados/`, que
substitui `apps/web/src/transferencia/`:

- **Importar planilhas**: assistente em 3 passos (Arquivo, Conferir, Gravar). Passo 1: cartões por
  grupo (cadastro e vínculo; histórico funcional e referências de dossiê; ficha financeira;
  avaliação e carreira), com arquivos, colunas obrigatórias e "Baixar modelo", campo da data de
  corte e envio. Passo 2: progresso por planilha e, ao fim, o relatório. Passo 3: diálogo com os
  totais (FR-041, FR-031 da spec 002) e progresso da gravação, com "Cancelar". O passo e a carga
  ficam na rota (`?carga={id}`), para sobreviver ao F5 e ao fechar a tela;
- **Importações realizadas**: lista com canal, situação, totais e problemas na linha; detalhe
  com resumo em frases, causas raiz, problemas filtráveis, CSV, versões usadas e "Desfazer";
  aba **Pendências para a área** com códigos sem correspondência e eventos sem marcação, e os
  formulários de registro;
- **Atualização automática**: situação em frases e "Atualizar agora"; sem configuração, frase
  explicativa, link "Importar planilhas" e "Para a equipe de TI" recolhido;
- o progresso é lido a cada 5 s só enquanto a tela está aberta e a carga ativa, sem auditoria
  (a consulta das ocorrências e o CSV são auditados);
- os modelos para baixar (FR-057) são gerados no build por
  `scripts/gerar-modelos-importacao.cjs`, com dados fictícios, como os de hoje.

**Motivo**: segue o desenho da spec 002 e o glossário (FR-033). A rota com a carga dá o
"fechar a tela e voltar" da US1.

**Alternativas**: manter `transferencia/` e só trocar o conteúdo (a spec 002 já decidiu a pasta
`dados/`); progresso por WebSocket ou SSE (canal novo na API para um ganho que a leitura a cada
5 s já dá).

## R20. Metas de desempenho e como medir sem afetar a Produção

**Decisão**:

| Meta                   | Valor                                                                                                                  | Como se mede                                                                                                                                                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SC-004 conferir        | até 2 h para a base limpa                                                                                              | `npm run importacao-base -- --conferir --pacote <zip> --metricas <json>` no servidor de teste; a CLI grava a duração de cada fase                                                                                                                                                      |
| SC-004 gravar          | até 4 h                                                                                                                | `--gravar <carga>` com as métricas                                                                                                                                                                                                                                                     |
| SC-004 memória         | processo filho com pico de memória residente até 768 MB e heap até 512 MB; nenhum ano do financeiro inteiro na memória | amostragem de `process.memoryUsage()` a cada 5 s nas métricas                                                                                                                                                                                                                          |
| SC-005 disponibilidade | 95% das buscas e fichas em até 3 s, sem erro                                                                           | `scripts/medir-disponibilidade.cjs`: N operadores virtuais (padrão 10) fazem busca e ficha em intervalos aleatórios durante a conferência, a gravação e o desfazer; registra o percentil 95 e os erros. Os termos de busca são sorteados do próprio banco de teste e não são impressos |
| SC-006 cancelamento    | parada em até 1 min; nenhum lote pela metade                                                                           | teste com cancelamento no meio do financeiro; conferência das contagens por lote                                                                                                                                                                                                       |
| SC-007 desfazer        | até 4 h; banco igual ao anterior                                                                                       | contagens e resumo de conteúdo por tabela antes da carga e depois do desfazer                                                                                                                                                                                                          |
| SC-009 progresso       | atualização a cada 30 s ou menos                                                                                       | marcação de tempo de cada atualização de `carga_progresso`                                                                                                                                                                                                                             |

Orçamento interno da conferência: leitura, etapa (a) e preparo até 40 min; etapas (b) a (f) até
50 min; comparação e contagens até 20 min; folga de 10 min. A sessão do filho usa `work_mem` de
64 MB e `maintenance_work_mem` de 256 MB (`SET` na sessão, sem mudar o servidor).

O **servidor de teste** tem a mesma configuração da Produção (CPU, memória, disco, PostgreSQL 16
com os mesmos parâmetros) e não é o servidor da Produção **(decisão aberta D2)**. As medições
nunca usam o banco nem os serviços da Produção.

**Motivo**: as metas da spec são medidas onde a carga real vai rodar; o roteiro de medição fica
versionado, os números ficam no relatório do aceite, sem dados.

**Alternativas**: medir no CI (máquinas diferentes da Produção e sem a base, que não sai do
servidor); medir na Produção fora do expediente (contra a Assumption "o mesmo servidor roda a
Produção" e o SC-005).

## R21. Testes: amostras sintéticas no CI, base fictícia no aceite

**Decisão**:

- **CI (Linux e Windows)**: só dados sintéticos gerados pelos testes, pequenos e determinísticos
  (semente fixa), por `tests/apoio/base18-sintetica.ts` (novo): gera as 18 planilhas para algumas
  centenas de servidores, com opção de injetar um caso de cada regra do catálogo. Três famílias:
  1. **por regra**: para cada código do catálogo, um caso que dispara e um que não dispara; um
     teste de cobertura falha se uma regra ativa do catálogo não tiver os dois;
  2. **de fluxo**: leitor de ZIP e CSV com arquivos montados em fluxo (ZIP64, senha, bomba,
     caractere partido entre pedaços, CRLF, BOM), com propriedades (fast-check) comparando o
     analisador incremental com o atual;
  3. **de ponta a ponta**: envio, conferência, gravação, cancelamento, retomada, reenvio e
     desfazer com o serviço e o PostgreSQL descartável (embedded-postgres), como os testes de
     importação atuais;
- **volume no CI**: um teste com 1 milhão de lançamentos sintéticos gerados em fluxo direto
  para o ZIP (nada em disco além do ZIP temporário), que mede o pico de memória do filho. Roda só
  com `SISDOC_TESTE_VOLUME=1`, num fluxo agendado separado, para não alongar o CI de cada PR;
- **aceite com a base fictícia** (manual, no servidor de teste): `tests/aceite-base-ficticia.test.ts`
  roda só quando `SISDOC_BASE_FICTICIA_LIMPA`, `SISDOC_BASE_FICTICIA_SUJA` e
  `SISDOC_BASE_FICTICIA_GABARITO` apontam para arquivos **fora do repositório** (o teste recusa
  caminho dentro do checkout). Confere SC-001, SC-002 (cruzando com `erros_injetados.csv`), SC-003
  e SC-011 e imprime só contagens. O pacote único é montado a partir dos 7 ZIPs por
  `scripts/montar-pacote-base-ficticia.cjs <pasta de origem> <destino>`, que se recusa a escrever
  dentro do repositório;
- nenhuma linha da base, nem relatório com linhas, entra no repositório, em issue ou em mensagem.

**Motivo**: o CI precisa ser rápido e não tem a base (que é tratada como dado pessoal e fica só
no servidor). O teste por regra dá o TDD (Q7) e o recall controlado; a base fictícia dá o volume e
o recall real.

**Alternativas**: versionar uma fatia da base fictícia (vedado: dado tratado como pessoal); usar o
`gerar.py` do fornecedor no CI (Python e numpy no CI, fora da pilha do projeto).

## R22. Liberação na Produção e amostra real (FR-068, SC-012)

**Decisão**:

- a área "Importar planilhas" e a atualização automática da base ficam atrás da chave
  `importacao.base18Liberada` de `aplicacao.json` (padrão `false`). Desligada, as rotas de envio e
  gravação respondem 403 com o motivo, e a tela mostra que a importação ainda não foi liberada;
- o teste de cada regra contra a **amostra real** (fornecida pela área, tratada como dado pessoal,
  fora do repositório) é registrado em `specs/003-importacao-base-18/ativacao-regras.md`, só com
  regra, data, quantidade de linhas da amostra, marcações e conclusão, sem nenhum valor;
- a chave só é ligada na Produção pelo responsável, depois do SC-012, e a primeira carga real
  também exige a confirmação dele (escrita no banco da Produção).

**Motivo**: a constituição exige o teste com amostra real antes de ativar qualquer regra, e a base
fictícia não substitui a amostra. A chave separa "código instalado" de "regra ativa".

**Alternativas**: não instalar o código na Produção até o SC-012 (atrasa a troca do esquema e
mistura duas decisões); ativar regra por regra (o pacote só faz sentido com o catálogo inteiro).

## R23. Aviso de carga em andamento nos documentos

**Decisão**: a pré-conferência da DOF e da DTC (`apps/api/src/documentos/preconferencia.ts`)
ganha um aviso, sem bloqueio, quando existe carga `gravando` ou `interrompida` (FR-050; padrão, a
confirmar), ao lado do aviso de idade dos dados que já existe. A DOF e a DTC continuam
preparadas e emitidas normalmente; o snapshot da emissão não muda (FR-049).

**Motivo**: o operador precisa saber que os dados podem estar no meio de uma carga, sem parar o
trabalho.

**Alternativas**: bloquear a emissão durante a gravação (contra FR-050 e o uso no expediente).

## R24. Retenção das conferências descartadas

**Decisão**: a carga `descartada` (cancelada, sem mudanças, recusada ou substituída) mantém
metadados, contagens e resumo do pacote. As ocorrências dela são apagadas depois de 30 dias
(padrão, a confirmar; **decisão aberta D6**), por uma limpeza que roda ao subir a API e a cada
dia. O gatilho de imutabilidade de `carga_ocorrencia` passa a permitir só esse caso. As cargas
`gravada`, `interrompida` e `desfeita` guardam o relatório completo (FR-040).

**Motivo**: a atualização automática pode conferir duas vezes por dia; com dezenas de milhares
de avisos conhecidos por conferência, guardar tudo para sempre não tem uso.

**Alternativas**: guardar tudo (crescimento sem limite); não guardar nada da descartada (perde o
relatório do reenvio, que a US4 mostra).

## R25. Pendências externas tratadas como dependência

| Pendência    | Efeito no plano                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| P1, P2       | `matricula` = `numfunc` e matrícula do SIARH por vínculo seguem a spec (FR-010); se a P1 mudar o entendimento, muda a versão do de-para |
| P3           | K19 rejeita vínculo sem `numfunc` (já no catálogo)                                                                                      |
| P4           | `texto_ocr` lido e não gravado (FR-018)                                                                                                 |
| P5           | sem as tabelas aprovadas, X3 a X6 rejeitam; os testes usam tabelas de teste pré-registradas                                             |
| P6           | chave natural e FR-021 até haver `id` estável                                                                                           |
| P7           | R6 e R7 marcadas como proposta no catálogo; arredondamento (D10)                                                                        |
| P9           | `dependente` não é alimentado; segue a regra geral da `removida` até a P16                                                              |
| P10          | marcações de evento guardadas, sem uso em DOF e DTC                                                                                     |
| P11          | manifesto opcional no ZIP; limites "padrão, a confirmar"                                                                                |
| P12          | art. 39 fora do catálogo                                                                                                                |
| P13          | `vinculo.valor_salario` gravado como recebido, sem uso como salário vigente                                                             |
| P14          | nomeação sem exoneração em vínculo desligado gera período sem fim, com aviso                                                            |
| P15          | G5a rejeita                                                                                                                             |
| P16          | pacote sem todos os anos do financeiro recusado; `removida` pela regra geral                                                            |
| Lotação      | vínculo sem órgão: pré-conferência da DOF bloqueada (decisão aberta D4 sobre onde gravar secretaria e local)                            |
| Comissões    | período `COMISSAO` pela DI-9; valor do período (decisão aberta D3)                                                                      |
| Amostra real | SC-012, antes da liberação (R22)                                                                                                        |
| API do SIARH | contrato proposto e testado com API simulada (R18)                                                                                      |

## Itens sem NEEDS CLARIFICATION

O Technical Context do [plan.md](plan.md) não deixou nenhum item em aberto: todos foram
resolvidos acima (R1 a R24) ou são dependência externa (R25). O que só o responsável decide está
em "Decisões abertas para o responsável" (D1 a D11), com recomendação.
