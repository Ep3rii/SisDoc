# Roadmap — futuras implementações do SisDoc

Plano vivo das próximas etapas. Consolida o rascunho de conclusão funcional
(04/11/2026), as fases ainda não concluídas do plano de evolução do Núcleo, as
specs previstas pela [constituição](../.specify/memory/constitution.md) e as
pendências operacionais conhecidas. O que já foi entregue está no
[CHANGELOG](../CHANGELOG.md).

> Este roadmap **não autoriza** implementação, alteração de regras, importação
> ou publicação. Cada frente depende de apuração, confirmação do responsável e
> autorização específica. As propostas não são contratos definitivos de
> tabelas, arquivos ou cálculos. Itens marcados "a confirmar" precisam ser
> verificados antes de serem tratados como pendentes ou concluídos.

## 1. Objetivo e critérios transversais

**Objetivo:** concluir a aplicação — fichas financeiras, histórico funcional,
tratamento dos dossiês antigos, regras de cálculo homologadas e importação do
Núcleo organizada por finalidade — sobre a base já existente (cadastro local,
DOF e três DTCs, motor compartilhado, ajustes por declaração, sugestões
cadastrais, importação mapeada CSV/XLSX/XML SisDoc v1 e histórico
funcional/financeiro genérico por vínculo). Essa base é reutilizável, mas
**não comprova** que fichas financeiras, histórico definitivo ou dossiês
estejam completos.

Critérios de conclusão válidos para todas as frentes:

- Monólito modular e motor de cálculo compartilhado preservados; reutilizar
  entidades e helpers existentes, sem importadores ou registros paralelos.
- Escritas locais com permissões e auditoria; nenhuma escrita em fonte externa.
- Identidade por pessoa/vínculo (`matricula` + `numero_vinculo`), sem fusões
  heurísticas por nome nem sobrescrita silenciosa. Nenhum documento mistura
  vínculos sem declarar isso (princípio IV).
- O sistema não corrige nem infere dado funcional/financeiro: validações
  apenas sinalizam e geram pendência (princípio II).
- Valores exatos (DECIMAL(15,2)), datas como DATA, ausência distinta de zero,
  origem e revisões rastreáveis; valores derivados (idade, tempo de serviço,
  vigência) não são armazenados (princípio III).
- Documento reflete o banco e declara seus limites; nenhum modelo vai para
  produção sem spec com lista de campos, fonte de cada campo e regras de
  cálculo (princípio V).
- Dados pessoais com acesso mínimo e toda emissão registrada (princípio VII).
- Dados reais e materiais sensíveis fora do Git e das memórias; somente
  exemplos sintéticos em documentação e testes; nada de testes ou seeds em Produção.
- Typecheck/build, testes direcionados e regressão afetada: importação
  repetida, divergência, concorrência, totais, casos de cálculo e
  equivalência API/navegador.
- Clarificações sobre significado de dado respondidas por quem tem autoridade
  (gestão de pessoas, folha, previdência); regra de validação testada contra
  amostra real antes de ativar; documento novo/alterado conferido campo a
  campo contra pelo menos um dossiê real.
- Homologar com o responsável uma jornada de consulta/importação, correção,
  preparação, conferência e emissão por tipo, sem liberar modelos por teste.
- Medir desempenho com volume representativo aprovado (histórico extenso e
  relações); os testes atuais não certificam escala ilimitada.
- Documentar separadamente implementado, testado, homologado, publicado e pendente.

**Fora do escopo presumido** (exige definição e autorização próprias):
processar folha ou tributos, conceder direitos, integração bancária, nova
integração externa, OCR automático, excluir o legado ou reescrever documentos
emitidos.

## 2. Frentes futuras

### A. Fichas financeiras — tabelas, relações e consulta

- **Objetivo:** registrar, consultar e reconciliar a ficha financeira por
  vínculo/exercício/competência, sem processar folha.
- **Já existe:** histórico financeiro genérico por vínculo (competência,
  rubrica, valores exatos em centavos, estornos vinculados, cifragem,
  revisões, importação idempotente, filtros e totais globais no servidor,
  exportação XLSX).
- **Falta:**
  1. Identificar as tabelas/arquivos que compõem a ficha, dicionário de campos
     e chaves, e como se relacionam com pessoa, matrícula e vínculo.
  2. Apurar competência, exercício, folha (normal/complementar), rubricas,
     proventos/descontos, bases e contribuições quando presentes, retroativos,
     cancelamentos e estornos — sem presumir que toda coluna exista.
  3. Distinguir competência de referência e de pagamento, cadastro da rubrica
     e lançamento, previsto/informado/pago/estornado, valor informado e
     pagamento comprovado.
  4. Comparar com o histórico financeiro existente e decidir o que reutilizar,
     complementar ou especializar, sem um segundo registro concorrente do mesmo fato.
  5. Associar pagamento a férias/abono/licença/ato só com evidência; permitir
     lançamento sem evento identificado.
  6. Consulta por vínculo/exercício/competência/rubrica com detalhamento,
     totais reconciliáveis, exportação autorizada e rastreabilidade; sem
     inferir contribuição previdenciária ou direitos.
- **Entregáveis:** inventário das fontes, mapa de relações, proposta de modelo
  canônico, exemplos sintéticos de ficha e de reconciliação.
- **Aceite:** lançamentos e totais explicáveis até a origem; complementares e
  retroativos não viram duplicatas; ausência de dado não vira zero; direitos
  informados não aparecem como valores pagos.
- **Dependências:** dicionário de dados (spec `000-baseline`), estrutura das
  fontes fornecida pela área responsável.
- **Ponto de retomada:** obter com o responsável a estrutura/dicionário das
  tabelas financeiras e exemplos sintéticos ou anonimizados, por canal institucional protegido.

### B. Histórico funcional — estrutura ainda a apurar

- **Objetivo:** linha do tempo consultável por pessoa e vínculo, preservando
  origem e revisões.
- **Já existe:** histórico funcional genérico por vínculo (férias, licenças,
  abonos, eventos, afastamentos, incorporações), ficha do servidor com
  histórico recolhido e contagem; não há linha do tempo unificada de todas as
  fontes nem reconciliação automática.
- **Falta:**
  1. Apurar quais tabelas contêm o histórico e se há tabela consolidada ou
     composição de várias fontes.
  2. Mapear eventos, atos, cargos, lotações, regimes, afastamentos, férias
     (período aquisitivo, concessão, gozo fracionado, saldo, interrupção,
     conversão em abono), licenças (espécie, intervalo, ato, efeitos
     informados) e abonos (pecuniário, permanência e outros, sem categoria genérica).
  3. Distinguir fato ocorrido, ato publicado, vigência, período aquisitivo,
     concessão/gozo e retificação/cancelamento.
  4. Confrontar com eventos/afastamentos/incorporações e histórico local
     existentes; definir a representação canônica de cada fato.
  5. Tratar vínculos sucessivos/simultâneos, lacunas, sobreposições
     (sinalizadas) e divergências, sem consolidação automática por nome.
  6. Propor a linha do tempo unificada e revisar a seleção de eventos para
     DOF/DTC, sem contagem em duplicidade.
- **Entregáveis:** catálogo de fatos e relações, lacunas conhecidas, proposta
  de modelo e consulta.
- **Aceite:** fatos contraditórios identificáveis até revisão; um evento não
  é contado duas vezes; nenhum efeito no cálculo ativado só por existir no histórico.
- **Dependências:** spec `000-baseline`; valores de `tipo` do histórico só
  mudam por spec (restrição da constituição).
- **Ponto de retomada:** identificar com o responsável as tabelas/arquivos
  disponíveis do histórico funcional (junto com a frente A).

### C. Dossiês antigos — preparação e incorporação posterior

- **Objetivo:** permitir que o SisDoc aponte para os dossiês anteriores à
  informatização, com protocolo de tratamento definido.
- **Já existe:** nada específico.
- **Restrição da constituição (princípio VI):** dossiês físicos são
  digitalizados e mantidos em sistema separado, como imagens; **não entram**
  na importação nem nas tabelas de dados funcionais, histórico funcional e
  histórico financeiro — o SisDoc pode, no máximo, apontar para eles.
  Integração com o sistema de dossiês é somente leitura ou link e exige spec
  própria (princípio I). As etapas abaixo do rascunho original que previam
  extrair informação para o cadastro precisam ser reavaliadas à luz desse princípio.
- **Falta:**
  1. Inventariar formatos e finalidade (documentos, imagens, planilhas,
     registros estruturados).
  2. Definir critérios de identificação, vínculo, origem, data, integridade,
     duplicidade, acesso e guarda, após conhecer o material.
  3. Separar evidência documental original de informação extraída e validada;
     não presumir OCR nem tratá-lo como escopo aprovado.
  4. Fila de conferência para correspondências ambíguas; dado não confirmado
     não alimenta cadastro ou cálculo silenciosamente.
  5. Decidir armazenamento/consulta/link e a forma de o documento declarar
     histórico possivelmente incompleto (princípio V).
- **Entregáveis:** protocolo de tratamento, metadados mínimos, proposta de
  vínculo/consulta.
- **Aceite:** cada informação aproveitada aponta para evidência e validação,
  sem confundir documento antigo com prova de pagamento ou direito.
- **Dependências:** material ainda não tratado (formato, qualidade e alcance
  indefinidos). Não bloqueia A, B, D e E.
- **Ponto de retomada:** saber o formato e o estado do tratamento dos dossiês
  e o que deve ser consultável.

### D. Regras de cálculo e alimentação dos campos

- **Objetivo:** catálogo versionado e homologado de regras para DOF, DTC IPAM,
  DTC Comissionado e DTC INSS, sem presumir que as regras atuais estejam
  erradas nem que já sejam a regra institucional final.
- **Já existe:** motor puro compartilhado API/navegador com casos de
  referência; perfis de regra marcados como provisórios; ajustes exclusivos da
  declaração; sugestão revisável de blocos da página 2 a partir de eventos
  (sem classificação nem cálculo).
- **Falta:**
  1. Matriz por campo: origem, transformação, regra, obrigatoriedade,
     possibilidade de ajuste, destino na prévia/PDF e situação de validação.
  2. Fontes institucionais vigentes, aplicabilidade temporal e responsável
     pelo aceite de cada regra; registrar dúvidas sem inventar respostas.
  3. Revisar datas/contagem, limites e sobreposições, afastamentos, faltas,
     incorporações, contribuições e arredondamentos.
  4. Precedência entre referência, correção canônica e ajuste exclusivo da
     declaração, incluindo ausência, inconsistência e invalidação da conferência.
  5. Definir quais fatos históricos/financeiros podem alimentar quais campos
     (registro financeiro não implica contribuição nem efeito no tempo).
  6. Casos de referência sintéticos homologáveis, executando o mesmo motor na
     API e no navegador e conferindo prévia, snapshot e PDF.
  7. Itens provisórios já conhecidos a resolver:
     - divergências do **total IPAM** e da linha **SOMA DEDUÇÕES** — aguardam
       validação/informações da área de negócio; **não alterar antes disso**;
     - regras marcadas como provisórias no motor (ex.: excedente de P/F acima
       de 180 dias entrando na dedução — decisões [001](decisoes/fundacao-dados-e-seguranca.md#referencias-e-regras-provisorias) e [003](decisoes/calculo-e-dof.md#motor-de-calculo));
     - totais da DTC Comissionado e da DTC INSS inferidos da estrutura do IPAM
       (saem com `*`);
     - linhas de PB, PV, PB/PV e licença-prêmio sempre provisórias nas DTCs;
     - classificação automática dos eventos para os quatro tipos de bloco da
       página 2 da DOF e fórmulas desses blocos (tipos de evento importados são
       texto livre; não há mapeamento aprovado);
     - confronto automático de afastamentos e incorporações da fonte com os
       lançamentos na pré-conferência DOF (não implementado);
     - campo **Classe** da DOF sem fonte contratada (fica vazio; não inferir);
     - formato oficial da numeração das DTCs (hoje sem sufixo, independente por tipo);
     - formato institucional do número de processo (máscaras configuráveis — a confirmar).
- **Entregáveis:** matriz campo–fonte–regra, catálogo versionado de regras,
  casos de referência com responsável pelo aceite e specs por documento (seção 3).
- **Aceite:** resultados reproduzíveis e rastreáveis; nenhuma alteração em
  documentos emitidos; aprovação de regra e de modelo explícita por tipo.
- **Dependências:** fontes normativas e exemplos esperados da área de
  negócio; pode começar sem aguardar os dossiês.
- **Ponto de retomada:** levantar as fontes normativas e exemplos esperados
  de cada cálculo/campo e obter a resposta da área de negócio sobre total IPAM
  e SOMA DEDUÇÕES.

### E. Importação do Núcleo — tipos e layout

- **Objetivo:** o operador escolhe o tipo de importação pela finalidade, com
  destino e efeitos claros antes de gravar.
- **Já existe:** recepção protegida, seleção de aba XLSX, mapeamento de
  colunas, XML SisDoc v1, validação, diferenças, confirmação e relatórios; o
  importador administrativo ainda apresenta os tipos de origem Dados
  Funcionais, Afastamentos, Incorporações, Períodos IPAM e Eventos
  Funcionais; o histórico por vínculo já separa Funcional/Financeiro. Os
  modelos genéricos atuais são provisórios.
- **Falta:**
  1. Inventariar os tipos atuais e sua correspondência com entidades
     canônicas; separar na interface destino, tipo de dado e formato.
  2. Revisar rótulos, ajuda e agrupamentos após a apuração de A/B/C —
     agrupamento a avaliar: cadastro/vínculos; histórico funcional; fichas
     financeiras; dossiês somente quando houver tratamento definido.
  3. Reutilizar o fluxo existente; não criar importadores paralelos.
  4. Modelos e versionamento por tipo, campos obrigatórios, chaves,
     dependências entre cargas e relações entre abas/tabelas. XML de terceiros
     só com perfil conhecido e versionado, nunca genericamente.
  5. Mostrar o que será incluído, complementado, preservado, rejeitado ou
     enviado à revisão, incluindo ambiguidade de pessoa/vínculo e duplicatas.
  6. Revisar divergência/correção manual, repetição idempotente, confirmação
     vinculada à validação atual e permissões, do contrato à tela.
  7. Lotes grandes com progresso/status e cancelamento seguro, conforme
     capacidade medida (a confirmar se necessário).
- **Entregáveis:** matriz tipo–entidade–formato–dependência, esboço do
  assistente, modelos sintéticos.
- **Aceite:** tipos ainda não definidos não aparecem como importação
  disponível; nada é sobrescrito silenciosamente.
- **Dependências:** apuração de A/B (o layout pode ser prototipado cedo, mas
  contratos especializados só fecham depois de conhecer os dados).
- **Ponto de retomada:** definir quais tipos devem permanecer, ser renomeados,
  agrupados ou acrescentados.

### F. Operação, backup e endurecimento (antigas fatias 8–9)

- **Objetivo:** operação recuperável e endurecida da instalação única de Produção.
- **Já existe:** serviços automáticos (WinSW/systemd), proxy Caddy com TLS,
  diagnóstico somente leitura, backups manuais protegidos antes de cada publicação.
- **Falta:**
  1. Rotina periódica de backup (banco + configuração/chaves + PDFs) com
     retenção definida e cópia fora da máquina — hoje só há backups manuais,
     locais e vinculados à conta/máquina.
  2. Ensaio de restauração em banco isolado que recupere emissão, PDF e hash.
  3. Endurecimento: testes negativos de segurança, falhas de disco/worker,
     `npm audit`, varredura de segredos, sem crítico/alto aberto.
  4. Sincronização com a API externa real (hoje só simulada; só servidores e
     vínculos) — depende de definição e spec própria (princípio I).
  5. Concluir a revisão integral do código (serviços/helpers, componentes
     DOF/transferência, telas, setup/ferramentas e funções das suítes) — a confirmar o estado após a limpeza de 24/11.
- **Dependências:** autorização do responsável (o pacote de fatias 8–9 foi
  tratado como extra).
- **Ponto de retomada:** definir política de backup/retenção e destino da cópia externa.

### G. Evolução de interface remanescente

Itens da avaliação de UI/UX e da auditoria visual ainda não implementados:

- Auditoria: filtros globais por período, usuário e ação e rótulos legíveis
  (hoje só filtro da página carregada e códigos técnicos).
- Histórico de emissões: filtros globais por matrícula, número, tipo, situação
  e datas; Baixar PDF como ação direta e demais ações em menu.
- Usuários: busca por nome/matrícula no servidor e edição em painel contextual (a confirmar).
- Prévia do Legado/ocorrências: cabeçalho e matrícula congelados, filtros por
  tipo de ocorrência e busca por linha (a confirmar).
- Sincronização: cartão de situação com última execução e próximo passo (a confirmar).
- DOF conferida: área de decisão com Emitir como ação principal e devolução separada (a confirmar).
- Decisões pendentes: consolidar os dois pontos de acesso ao histórico na
  ficha; nome de download com servidor + tipo + data (altera contrato do
  backend); fonte mínima de 13 px nos modelos de PDF (exige nova versão e
  aprovação dos modelos).
- Verificações manuais nunca feitas: zoom nativo 100/125/150/200%, leitor de
  tela, Firefox/WebKit, comparação visual integral prévia × PDF aprovado por
  tipo e versão. Não declarar conformidade WCAG completa.
- Aceite com operadores: localizar vínculo, ajustar só a declaração, tratar
  sugestão cadastral, corrigir cadastro com motivo, tratar retorno, conferir e
  emitir — medindo passos, tempo e erros sem registrar dados pessoais.

### H. Adequação ao modelo de dados alvo

- **Objetivo:** levar o banco, a importação e os documentos ao modelo de
  [DADOS_SISDOC.md](DADOS_SISDOC.md), aprovado em 25/11/2026: hierarquia
  pessoa (CPF) → matrícula → vínculo (nº) → históricos, documentos por vínculo
  e **sem campo de origem**.
- **Já está de acordo:** pessoa identificada por CPF com os dados pessoais num
  só lugar; documentos emitidos por vínculo, sem misturar vínculos; busca por
  nome, CPF e matrícula; dados do vínculo sempre do titular.
- **Diferenças apuradas em 25/11/2026** (estrutura e contagens, sem ler dados pessoais):
  1. **Matrícula e nº do vínculo juntos:** `nucleo.vinculo.matricula` vem como
     `NÚMERO-N` em 100% das linhas (N de 1 a 5; o número-base nunca se repete
     entre pessoas). Separar em matrícula + `numero_vinculo` não exige
     reimportação. Não há tabela/nível `matricula` nem `matricula_2`; a busca
     por CPF lista vínculos, não matrículas.
  2. **Campo de origem:** o banco tem `sistema_origem`/`fonte`/`origem` em
     quase todas as tabelas, e a chave do vínculo é (origem, matrícula). A
     remoção afeta a importação, o desfazer importação, a sincronização e o
     Legado — tratar na spec com alternativa de rastreio (por exemplo, só o lote).
  3. **Campos ausentes na pessoa:** sexo, estado civil, nacionalidade,
     naturalidade, zona/seção do título, CTPS, habilitação, endereço em partes
     (hoje um campo único cifrado), forma de pagamento, banco, agência, conta,
     sindicato. `nome_pai` existe mas está vazio (não veio na planilha).
  4. **Campos ausentes no vínculo:** situação, categoria, tipo de vínculo,
     motivo, nomeação/posse/exercício, código do cargo e CBO, órgão de
     vinculação, sigla do setor, unidade de exercício, turno, jornada,
     horários, vínculo anterior/posterior. `classe` e `nivel` existem mas estão vazios.
  5. **Dependentes:** não há tabela (alvo: chave `cpf_titular` + `seq`,
     `cpf_dependente` opcional).
  6. **Histórico funcional:** quatro tabelas (afastamento, evento_funcional,
     incorporacao, historico_servidor) com 0 registros; faltam código de
     ocorrência, mapa anual (derivado), terço constitucional, promoção e
     observação como tipos. Mudança de `tipo` só por spec.
  7. **Histórico financeiro:** modelado como lançamento mensal (competência,
     rubrica, provento/desconto); o alvo é por **período** (SALARIO, COMISSAO,
     VANTAGEM, com referência, vigência da tabela, código e símbolo). 0 registros.
  8. **Cabeçalho dos documentos:** os modelos mostram só "CPF" e a matrícula
     junta (`NÚMERO-N`); faltam os campos Vínculo e Situação e o bloco do
     dependente. Exige nova versão de modelo e aprovação formal.
  9. **Conflito de carga horária:** sem dados de turno/horário não há como
     exibir ou sinalizar (definição pendente no próprio documento).
- **Dependências:** cabeçalhos/layout da exportação da origem (quais campos
  novos existem de fato); spec `000-baseline` a partir de DADOS_SISDOC.md;
  frentes A, B e E.
- **Ponto de retomada:** obter os cabeçalhos da exportação da origem e abrir a
  spec do modelo (itens 1, 2 e 5 primeiro, por mexerem em chaves).

## 3. Specs previstas pela constituição

O fluxo SDD (`/speckit-specify` → clarify → plan → tasks → analyze →
implement) se aplica às novas frentes. Ainda não existem no repositório:

- `specs/000-baseline/data-model.md` — dicionário de dados, contrato do
  banco, partindo de [DADOS_SISDOC.md](DADOS_SISDOC.md); mudança de coluna/tipo/tamanho/obrigatoriedade exige atualizá-lo no mesmo PR.
- `specs/001-registro-divergencias` — registro de pendências: toda
  divergência detectada vira pendência com referência ao registro de origem (princípio II).
- Specs de documento (princípio V) com lista exata de campos, fonte e regras
  de cálculo com exemplos numéricos: ficha funcional, histórico funcional
  completo, DOF, DTC IPAM, DTC Comissionado e DTC INSS.
- Spec de integração com o sistema de dossiês digitalizados (princípios I e VI), quando houver.

Pendências da própria constituição: ratificação formal pela SEMAD
(`TODO(RATIFICACAO_SEMAD)`); confirmar o princípio VII com a SEMAD
(`TODO(PRINCIPIO_VII)`); verificar a conformidade do sistema atual com os
princípios. **Decidido em 25/11/2026:** vale o princípio I — não haverá campo
de origem; o sistema atual (vínculo identificado por origem + matrícula,
importação rastreando origem/lote) será ajustado pela frente H, sem emenda.

## 4. Pendências operacionais conhecidas

- **Aprovação formal dos templates v2** de DOF, DTC_IPAM, DTC_COMISSIONADO e
  DTC_INSS ainda pendente (`npm run aprovar-modelo <TIPO>`, interativo, após
  validação da área responsável). A aprovação v1 não autoriza a v2.
- **DTC INSS:** textos oficiais do INSS pendentes; o modelo é provisório
  (títulos, cabeçalho, ordem dos blocos, rótulos e assinaturas inferidos).
- **Divergências de cálculo** do total IPAM e da linha SOMA DEDUÇÕES:
  aguardando validação/informações da área de negócio; não alterar antes disso.
- **Backup:** não há rotina periódica de backup nem política de retenção;
  só backups manuais. Restauração nunca ensaiada.
- **CI:** verde em Linux e Windows desde 25/11/2026. Nos runners, os limites
  de tempo dos testes de desempenho têm folga (`tests/apoio/tempo.ts`); os
  limites reais só são conferidos localmente.
- **Auditoria visual:** revisar o baseline (específico do Windows de Produção
  e fora do CI) após a remoção das saídas versionadas.
- **Aceite funcional institucional** com operadores e confirmação do formato
  institucional do número de processo (a confirmar se já realizados).
- **Pacote de fatias 8–9** (endurecimento, backup/restauração) não autorizado até agora.

## 5. Sequência sugerida

| Etapa | Trabalho | Condição para avançar |
|---|---|---|
| 0 | Pendências operacionais: backup periódico, baseline visual; acompanhar aprovações v2 e respostas sobre IPAM/SOMA DEDUÇÕES | Rotina de backup definida e ensaiada |
| 1 | Specs `000-baseline` (a partir de DADOS_SISDOC.md) e `001-registro-divergencias`; chaves da frente H; apuração de A/B; inventário inicial de C; inventário de campos/regras de D e tipos atuais de E | Fontes, responsáveis e lacunas registrados |
| 2 | Proposta de modelo A/B e matriz campo–fonte–regra D (specs por documento); protocolo C quando houver material | Revisão do responsável, sem definir tabelas por suposição |
| 3 | Protótipo do layout E e contratos/modelos de importação por tipo conhecido | Modelo e dependências do tipo aprovados |
| 4 | Implementação em fatias completas: persistência, contratos, API, importação, tela e testes | Autorização específica e aceite da fatia anterior |
| 5 | Integração dos campos/cálculos D e homologação funcional por tipo documental | Regras, fontes e casos esperados confirmados |
| 6 | Revisão de ponta a ponta e publicação das entregas aprovadas | Testes, aceite, backup verificado e autorização |

O levantamento dos cálculos pode começar sem aguardar os dossiês; a
indefinição de C não bloqueia A/B/D/E. A frente G pode avançar em paralelo,
em lotes pequenos. Não há prazo estimado antes da apuração.

**Próxima ação:** confirmar com o responsável a frente prioritária e iniciar
a etapa 1, pedindo apenas estrutura/dicionário e exemplos sintéticos ou
anonimizados por canal institucional protegido — nunca credenciais ou dados
pessoais no chat. Registrar antes de implementar: fontes/tabelas e quem valida
seu significado; exercícios e vínculos a cobrir; como distinguir lançamentos
repetidos, retificações e cargas complementares; estado dos dossiês; fontes
normativas de cada cálculo; tipos de importação a manter, renomear, agrupar ou acrescentar.
