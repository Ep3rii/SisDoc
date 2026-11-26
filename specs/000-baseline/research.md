# Research: 000-baseline — banco recriado no modelo de dados alvo

Decisões técnicas que resolvem as incógnitas do plano. Cada uma registra a decisão, o
motivo e as alternativas descartadas. Itens marcados **(confirmar com a área)** são
decisões provisórias sobre significado de dado: valem para o plano, mas precisam de
confirmação de quem tem autoridade antes da fatia que os usa (gate da constituição).

Levantamento feito em 25/11/2026 sobre o código em `main` (7b55c93c) e a estrutura da
Produção (somente leitura, sem dados pessoais).

## R1. Chaves físicas e proteção do CPF

**Decisão**: o modelo lógico do DADOS_SISDOC.md é seguido, com estas traduções físicas:

| Lógico (DADOS_SISDOC.md) | Físico |
| --- | --- |
| `pessoa.cpf` PK | `pessoa.id` (UUID) PK + `cpf_hash` UNIQUE + `cpf_cifrado` |
| `matricula.cpf` FK | `matricula.pessoa_id` FK |
| `dependente.cpf_titular` + `seq` PK | `dependente.pessoa_id` + `seq` PK |
| `vinculo` PK `matricula` + `numero_vinculo` | igual (chave natural) |
| históricos FK `matricula` + `numero_vinculo` | igual (chave natural) |

**Motivo**: o CPF é dado pessoal protegido em repouso (princípio VII e decisão de proteção
de dados vigente: cifrado + HMAC para busca/unicidade). Uma PK com o CPF em claro
espalharia o CPF por todas as FKs, índices e logs. A matrícula não é dado sensível e pode
ser chave natural, como o documento pede.

**Complemento (implementação, 25/11/2026)**: o vínculo mantém a PK natural
(`matricula`, `numero_vinculo`) e ganha também `id` (UUID único e estável) e `pessoa_id`
(redundante, garantido por FK composta com a matrícula). Assim as tabelas, funções e
gatilhos de `documentos`, que referenciam (`vinculo_id`, `pessoa_id`), seguem inalterados,
e a mudança fica restrita ao núcleo. A chave contratual continua sendo matrícula + vínculo.

**Alternativas**: CPF em claro como PK (viola VII); trocar todas as referências de
`documentos` para (`matricula`, `numero_vinculo`) (reescreve dezenas de funções, gatilhos e
consultas sem ganho funcional).

## R2. Sem campo de origem: rastreio e desfazer pela carga

**Decisão**: removem-se de todas as tabelas `sistema_origem`, `id_origem`, `fonte`,
`origem`, `hash_conteudo`, `sincronizado_em`, `removido_na_fonte_em` e `pessoa_origem`.
O rastreio passa a ser feito por **carga**:

- `importacao.carga`: cada importação confirmada (canal `arquivo` ou `api`, quem, quando,
  contagens, situação, desfeita em).
- `importacao.carga_alteracao`: para cada registro tocado, tabela, chave, ação
  (incluído/alterado/removido) e a imagem anterior cifrada — é o que permite desfazer.
- `importacao.carga_ocorrencia`: rejeições e divergências da carga, com linha/posição e
  motivo, sem dado pessoal em claro.
- Cada registro de dado guarda `carga_id` (última carga que o gravou).

**Motivo**: o princípio I proíbe saber de qual sistema legado veio o registro; saber
*qual importação* o gravou não revela sistema legado e é indispensável para desfazer
(FR-019) e auditar. É o mesmo mecanismo de hoje (`importacao_registro`), sem a coluna de origem.

**Alternativas**: sem nenhum rastreio (impossibilita desfazer); manter `sistema_origem`
(viola a decisão do responsável).

## R3. Identidade dos registros de histórico entre cargas

**Decisão**: o `id` dos históricos (DADOS_SISDOC.md §4.2 e §4.3: `id INTEIRO PK`) vem do
arquivo/API, não é gerado pelo SisDoc. Recarga com o mesmo `id` = alteração; `id` novo =
inclusão; `id` ausente numa carga completa = item para conferência (nunca exclusão automática).

**Motivo**: sem campo de origem, a única forma de repetir uma carga de modo idempotente é
a chave do próprio registro. Gerar o id localmente duplicaria registros a cada recarga.

**Alternativas**: chave composta por conteúdo (frágil: qualquer correção vira registro
novo); id local + hash de conteúdo (reintroduz o `hash_conteudo` de origem).

## R4. Quais colunas são cifradas

**Decisão**: cifrados em repouso (com HMAC quando há busca/unicidade):
CPF (titular e dependente), nome da mãe e do pai, RG (número), título de eleitor
(número), CTPS (número), PIS/PASEP, habilitação, logradouro, número e CEP do endereço,
agência e conta, nome do dependente, descrição e observação dos históricos funcionais
(podem conter dado de saúde). Em claro: nome do titular (busca), datas, órgão emissor,
zona/seção, bairro/cidade/UF, banco, sindicato, dados funcionais e financeiros.

**Motivo**: segue a lista do princípio VII e o padrão atual (CPF, mãe, pai, PIS, RG,
título e endereço já são cifrados), estendido aos campos novos.

**Alternativas**: cifrar tudo (inviabiliza busca e ordenação); cifrar só CPF (abaixo do
nível atual — viola FR-010).

## R5. Eventos do vínculo

**Decisão**: tabela única `historico_funcional` com o tipo `EVENTO` e quatro colunas
opcionais próprias (`evento_setor`, `evento_cargo`, `evento_referencia`,
`evento_jornada_semanal`), preenchíveis só quando `tipo = 'EVENTO'`. Sem tabela
`evento_vinculo`. **Confirmado pelo responsável em 25/11/2026.**

**Motivo**: mantém "um vínculo → N registros" numa só linha do tempo (§3.3) e evita
guardar dado estruturado em `descricao`.

**Alternativas**: tabela `evento_vinculo` (dois lugares para a mesma linha do tempo);
tudo em `descricao` (não consultável).

## R6. Cálculo e documentos sobre o modelo novo

**Levantamento**: o motor de cálculo (`packages/calculo`) é puro e recebe períodos,
afastamentos e incorporações **do rascunho**, digitados/confirmados pelo analista. O
banco hoje serve de: (a) identificação e dados de cabeçalho (pessoa + vínculo); (b) painel
de referências (afastamentos, eventos, incorporações, períodos IPAM); (c) "prova de
revisão da fonte" que invalida rascunhos quando a fonte muda.

**Decisão**:

- O motor e as regras não mudam; os 13 casos de cálculo homologados (GT-01, GT-REF,
  GT-02…GT-11) e as propriedades são o teste de aceitação.
- (a) Os documentos passam a referenciar o vínculo por `matricula` + `numero_vinculo`; o
  cabeçalho lê pessoa, matrícula e vínculo (campos novos: vínculo e situação).
- (b) O painel de referências lê `historico_funcional` filtrado por tipo e
  `historico_financeiro`.
- (c) A prova de revisão passa a cobrir pessoa, matrícula, vínculo e históricos do vínculo.
- **Períodos IPAM** (`nucleo.periodo_ipam`, hoje por pessoa) não existem no modelo alvo.
  A DTC IPAM deixa de pré-carregar períodos da base e usa só os informados no rascunho,
  como já é possível hoje. **Confirmado pelo responsável em 25/11/2026**; se os períodos de
  contribuição ao IPAM passarem a vir da base, isso entra por spec própria.
- **Incorporações PB/PV**: PB = incorporação pública e PV = incorporação privada (tempo de
  serviço averbado, informado pelo responsável em 25/11/2026). Ganham dois tipos próprios no
  histórico funcional, `INCORPORACAO_PUBLICA` e `INCORPORACAO_PRIVADA`, com período
  (`data_inicio`/`data_fim`), `dias` informados, `portaria` (ato de averbação) e
  `descricao` (órgão ou empresa). Os dias informados são usados como estão; a convenção de
  contagem continua explícita no rascunho, como hoje. LIC/PRE = incorporação de licença-prêmio
  (licença-prêmio contada como tempo, somada ao total da DOF junto com PB e PV) ganha o tipo
  próprio `INCORPORACAO_LICENCA_PREMIO`; `LICENCA_PREMIO` fica só para a licença gozada.
  Confirmado pelo responsável em 25/11/2026.

**Alternativas**: manter tabelas de afastamento/incorporação/IPAM ao lado do modelo novo
(dois registros do mesmo fato — viola a "fonte única").

## R7. Edição manual de cadastro e histórico

**Decisão**: a edição local de cadastro e de histórico (editor de cadastro, histórico
editável com revisões, sugestões cadastrais) é **removida**. Correção de dado acontece
na origem e chega por carga (princípio II). Os **ajustes por declaração** (valor ajustado
só no documento, com motivo) continuam, pois não alteram o dado do banco.

**Motivo**: o princípio II proíbe corrigir/complementar dado no sistema; com a carga
desfazível e o pull periódico, o caminho de correção é a origem.

**Alternativas**: manter a edição local (conflita com o princípio II e com o pull, que
sobrescreveria a edição ou geraria divergência permanente).

> Esta decisão remove funcionalidade visível. **Confirmada pelo responsável em 25/11/2026.**

## R8. Instalação e preservação dos usuários

**Levantamento**: o instalador (`apps/api/src/setup/instalador.ts`) já exige banco vazio,
cria o esquema a partir de `esquema/esquema.sql`, cria o primeiro administrador e recusa
substituir instalação ou banco existentes.

**Decisão**:

- `esquema.sql` é reescrito no modelo novo (o arquivo consolidado continua sendo a única
  fonte do esquema).
- Novo comando `npm run exportar-usuarios` (somente leitura) gera um arquivo de usuários
  (matrícula, nome, e-mail, perfil, hash de senha, ativo, troca obrigatória) com
  SHA-256, gravado na pasta de backup da instalação (ACL só do administrador).
- O instalador ganha a opção de **importar usuários** desse arquivo no lugar de criar o
  administrador; exige ao menos um administrador ativo no arquivo.
- As chaves de cifragem são geradas de novo na instalação (o banco novo não tem dado
  cifrado antigo a ler). Hashes de senha (argon2) não dependem dessas chaves.

**Motivo**: reaproveita o caminho oficial (FR-001, FR-011) e preserva credenciais sem
copiar o banco antigo.

**Alternativas**: copiar `seguranca.usuario` por SQL na troca (passo manual de banco —
viola FR-001); recriar usuários com senha nova (descumpre FR-013).

## R9. Troca da Produção

**Decisão**: roteiro em [contracts/troca-producao.md](contracts/troca-producao.md),
executado por um comando guiado (`npm run recriar-banco`) que encadeia, com confirmação
explícita em cada passo destrutivo: verificação de commit limpo → backup `pg_dump -Fc`
+ verificação por restauração completa em banco temporário → exportação de usuários →
parada dos serviços → remoção e recriação do banco vazio (papel proprietário) →
arquivamento da configuração antiga → instalação com importação de usuários → subida dos
serviços → verificação (health, login). A reversão restaura o dump e a configuração arquivada.

**Motivo**: SC-004 (≤ 30 min) e FR-012/FR-014; um comando ensaiável em ambiente
descartável é mais seguro que passos manuais.

**Alternativas**: passos manuais documentados (sujeitos a erro, não ensaiáveis de ponta a ponta).

## R10. Importação única: arquivo e pull

**Decisão**:

- Um único serviço de importação recebe **pacotes**: do arquivo (CSV/XLSX, um arquivo
  por tabela, cabeçalho = nome lógico da coluna) ou da API (JSON por pessoa). Os dois
  canais convertem para o mesmo formato interno e passam pela mesma validação, gravação,
  registro de carga e desfazer.
- Ordem de aplicação dentro do pacote: pessoa → matrícula → vínculo → dependente →
  históricos. Linha que referencia algo inexistente é rejeitada com motivo.
- O pull reaproveita a infraestrutura atual de sincronização (cliente HTTP com timeout,
  repetição, respeito a 429, disjuntor, cursor incremental, bloqueio exclusivo), com o
  contrato novo de [contracts/api-pull.md](contracts/api-pull.md).
- Agendamento: intervalo padrão de **720 minutos** (12 h), configurável; o limite atual
  de 1.440 min sobe para 10.080 (7 dias). Opcionalmente, horários fixos
  (`horarios: ["06:00","18:00"]`) no lugar do intervalo, para rodar fora do expediente.
- Serviço parado na hora prevista: um único pull de recuperação ao subir.
- Aviso de atraso: quando o último pull bem-sucedido passar de 2× o intervalo.
- Registro "removido" na API: vira ocorrência de conferência; nada é apagado.

**Motivo**: FR-024 a FR-031; a infraestrutura de sincronização já cobre o difícil
(resiliência e concorrência), e só o contrato e a gravação mudam.

**Alternativas**: um importador separado para a API (dois caminhos para o mesmo dado —
viola "importação única").

## R11. Remoções

**Decisão**: removidos código, telas, rotas, contratos e testes de: conversão e promoção
da planilha legada (esquema `legado`), sincronização no formato antigo (`staging_api`,
lotes antigos), tipos de importação antigos (dados funcionais, afastamentos,
incorporações, períodos IPAM, eventos funcionais), formato XML SisDoc v1 (substituído
pelo layout novo), edição manual (R7).

**Motivo**: FR-024 e simplificação; nada disso tem dado a preservar (banco começa vazio).

## R12. Testes

**Decisão**: a suíte atual (≈295 testes) é adaptada fatia a fatia; dados sintéticos
(`tests/apoio/*`) são reescritos no modelo novo. Novos testes: estrutura do banco contra
o dicionário (SC-002), instalação com importação de usuários, carga por arquivo (validação,
idempotência, desfazer, 40 mil linhas — SC-009), pull com API simulada (intervalo,
incremental, disjuntor, recuperação — SC-008), busca CPF→matrícula→vínculo (SC-007),
casos de cálculo inalterados (SC-006) e ensaio da troca com reversão (SC-005).
Nada usa banco ou configuração reais.
