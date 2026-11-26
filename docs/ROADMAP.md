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
Núcleo organizada por finalidade — sobre a base já existente (banco no
modelo de dados alvo pessoa → matrícula → vínculo, DOF e três DTCs por
vínculo, motor compartilhado, ajustes por declaração, importação única por
arquivo no layout do SisDoc, pull da API externa e históricos funcional e
financeiro por vínculo — spec `000-baseline`). Essa base é reutilizável, mas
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
  carga e revisões rastreáveis (sem campo de origem); valores derivados (idade, tempo de serviço,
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
integração externa, OCR automático ou reescrever documentos emitidos.

## 2. Frentes futuras

### A. Fichas financeiras — tabelas, relações e consulta

- **Objetivo:** registrar, consultar e reconciliar a ficha financeira por
  vínculo/exercício/competência, sem processar folha.
- **Já existe:** `nucleo.historico_financeiro` por vínculo, organizado por
  **período** (`SALARIO`, `COMISSAO`, `VANTAGEM`, com referência, vigência da
  tabela, código, símbolo e valor), alimentado pela carga e pelo pull
  (spec `000-baseline`). Não há lançamento mensal por competência/rubrica.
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
- **Dependências:** dicionário de dados
  ([`data-model.md`](../specs/000-baseline/data-model.md)), estrutura das
  fontes fornecida pela área responsável.
- **Ponto de retomada:** obter com o responsável a estrutura/dicionário das
  tabelas financeiras e exemplos sintéticos ou anonimizados, por canal institucional protegido.

### B. Histórico funcional — estrutura ainda a apurar

- **Objetivo:** linha do tempo consultável por pessoa e vínculo, preservando
  origem e revisões.
- **Já existe:** `nucleo.historico_funcional` por vínculo com tipos fechados
  (licenças, incorporações PB/PV/LIC-PRE, férias com período aquisitivo e
  terço constitucional, faltas, abonos, promoção, progressão, eventos,
  registro geral e observação), alimentado pela carga e pelo pull, e ficha do
  servidor com os históricos do vínculo (spec `000-baseline`); não há linha
  do tempo unificada nem reconciliação automática.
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
       página 2 da DOF e fórmulas desses blocos (não há mapeamento aprovado
       dos tipos do histórico funcional para esses blocos);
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
- **Já existe (spec `000-baseline`):** importação única de um pacote no
  [layout do SisDoc](../specs/000-baseline/contracts/layout-carga.md) (até
  seis tabelas — pessoa, matrícula, vínculo, dependente, históricos funcional
  e financeiro — em XLSX com uma aba por tabela, ZIP ou CSV/XLSX de uma
  tabela; XML recusado), validada inteira antes de gravar, com registro em
  `importacao.carga`, ocorrências em `importacao.carga_ocorrencia` e desfazer
  carga; o mesmo caminho recebe o pull da API externa. Os tipos de importação
  antigos e o mapeamento de colunas na tela foram removidos.
- **Falta:**
  1. Avaliar se a importação única basta para as novas fontes (A, B e C) ou
     se precisa de tipos por finalidade; separar na interface destino, tipo
     de dado e formato.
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
- **Ponto de retomada:** definir, a partir da apuração de A/B, se as novas
  fontes entram como tabelas do layout do SisDoc ou como tipos de importação
  próprios.

### F. Operação, backup e endurecimento (antigas fatias 8–9)

- **Objetivo:** operação recuperável e endurecida da instalação única de Produção.
- **Já existe:** serviços automáticos (WinSW/systemd), proxy Caddy com TLS,
  diagnóstico somente leitura, backups manuais protegidos antes de cada publicação.
- **Falta:**
  1. Rotina periódica de backup (banco + configuração/chaves + PDFs) com
     retenção definida e cópia fora da máquina — hoje só há backups manuais,
     locais e vinculados à conta/máquina (o backup do `npm run recriar-banco`
     é verificado por restauração, mas vale só para a troca).
  2. Ensaio de restauração em banco isolado que recupere emissão, PDF e hash.
  3. Endurecimento: testes negativos de segurança, falhas de disco/worker,
     `npm audit`, varredura de segredos, sem crítico/alto aberto.
  4. Ligar o pull à API externa real: o pull a cada 12 h (configurável) está
     implementado contra o [contrato esperado](../specs/000-baseline/contracts/api-pull.md),
     mas a API real ainda não existe e só a API simulada dos testes o atende.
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
- Prévia e ocorrências da carga: cabeçalho congelado, filtros por tabela e
  tipo de ocorrência e busca por posição (a confirmar).
- DOF conferida: área de decisão com Emitir como ação principal e devolução separada (a confirmar).
- Decisões pendentes: nome de download com servidor + tipo + data (altera
  contrato do backend); fonte mínima de 13 px nos modelos de PDF (exige nova
  versão e aprovação dos modelos).
- Verificações manuais nunca feitas: zoom nativo 100/125/150/200%, leitor de
  tela, Firefox/WebKit, comparação visual integral prévia × PDF aprovado por
  tipo e versão. Não declarar conformidade WCAG completa.
- Aceite com operadores: localizar pessoa, matrícula e vínculo, ajustar só a
  declaração, tratar retorno, conferir e emitir — medindo passos, tempo e erros sem registrar dados pessoais.

### H. Adequação ao modelo de dados alvo — implementada pela spec `000-baseline`

- **Objetivo:** levar o banco, a importação e os documentos ao modelo de
  [DADOS_SISDOC.md](DADOS_SISDOC.md), aprovado em 25/11/2026: hierarquia
  pessoa (CPF) → matrícula → vínculo (nº) → históricos, documentos por vínculo
  e **sem campo de origem**.
- **Situação:** implementada e testada na spec
  [`000-baseline`](../specs/000-baseline/spec.md) (fases 1–8 de
  [tasks.md](../specs/000-baseline/tasks.md)); **ainda não publicada**: a
  Produção continua no banco antigo até a troca (T065).
- **Entregue** (dicionário em [data-model.md](../specs/000-baseline/data-model.md)):
  1. Banco novo no esquema único: `nucleo.pessoa` (CPF cifrado + HMAC) →
     `nucleo.matricula` → `nucleo.vinculo` (matrícula + `numero_vinculo`) →
     `nucleo.historico_funcional` e `nucleo.historico_financeiro` (por período
     `SALARIO`/`COMISSAO`/`VANTAGEM`); `nucleo.dependente` por pessoa; campos
     novos da pessoa e do vínculo do modelo alvo.
  2. Nenhuma coluna de origem: o rastreio é feito pela carga
     (`importacao.carga`, com `carga_id` nos registros). Esquema legado,
     planilha legada, assistente Legado → Núcleo e sincronização antiga removidos.
  3. Importação única por arquivo no
     [layout do SisDoc](../specs/000-baseline/contracts/layout-carga.md), com
     ocorrências em `importacao.carga_ocorrencia` e desfazer carga, mais pull
     da API externa a cada 12 h (configurável) pelo mesmo caminho de gravação.
  4. Busca por CPF → matrícula → vínculo e ficha com pessoa, matrícula,
     vínculo, dependentes e históricos do vínculo.
  5. Edição manual do cadastro e sugestões cadastrais removidas; os ajustes
     por declaração permanecem.
  6. DOF e DTC por matrícula + vínculo, com modelos v3 (`emissao-dof-3`,
     `emissao-dtc-ipam-3`, `emissao-dtc-comissionado-3`, `emissao-dtc-inss-3`),
     aprovados pelo responsável em 25/11/2026
     ([decisão](decisoes/emissao-pdf-e-modelos.md#aprovacao-formal)).
  7. `npm run setup` cria o banco novo com os usuários preservados
     (`npm run exportar-usuarios`) e `npm run recriar-banco` faz a troca da
     Produção em 9 passos, com backup verificado por restauração num cluster
     temporário e reversão; ensaio em ambiente descartável registrado em
     [ensaio-troca.md](../specs/000-baseline/ensaio-troca.md).
- **Pendências restantes:**
  1. **T065 — troca na Produção** (`npm run recriar-banco`, roteiro em
     [OPERACAO.md](OPERACAO.md)): não executada; só com confirmação do
     responsável no momento, com dia e janela de manutenção definidos. Logo
     após a troca, registrar no banco novo a aprovação de cada modelo v3 com
     `npm run aprovar-modelo <TIPO>` (DOF, DTC_IPAM, DTC_COMISSIONADO, DTC_INSS).
  2. **T072 — amostra real da carga:** testar cada regra de validação contra
     uma amostra real anonimizada da nova exportação da origem antes de
     ativar a carga na Produção (gate da constituição; a área precisa
     fornecer a amostra por canal protegido).
  3. **T074 — conferência com dossiê real:** conferir a DOF e cada DTC v3,
     campo a campo, contra pelo menos um dossiê real (gate da constituição).
  4. **Divergências de cálculo** do total IPAM e da linha SOMA DEDUÇÕES:
     seguem aguardando informação do responsável (frente D); a spec não
     alterou os resultados dos cálculos.
  5. **Conflito de carga horária:** definição pendente no próprio
     [DADOS_SISDOC.md](DADOS_SISDOC.md).
  6. Fase 9 de [tasks.md](../specs/000-baseline/tasks.md) (documentação e
     verificações finais, T066–T076) em andamento.
- **Ponto de retomada:** combinar com o responsável o dia e a janela da troca
  (T065) e pedir a amostra anonimizada da nova exportação (T072).

## 3. Specs previstas pela constituição

O fluxo SDD (`/speckit-specify` → clarify → plan → tasks → analyze →
implement) se aplica às novas frentes. A spec
[`000-baseline`](../specs/000-baseline/spec.md) já existe e implementou a
frente H; seu [`data-model.md`](../specs/000-baseline/data-model.md) é o
dicionário de dados e contrato do banco (mudança de
coluna/tipo/tamanho/obrigatoriedade exige atualizá-lo no mesmo PR). Ainda não
existem no repositório:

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
de origem; o sistema (vínculo identificado por origem + matrícula, importação
rastreando origem/lote) foi ajustado pela spec `000-baseline` (frente H), sem
emenda; na Produção, o ajuste só vale depois da troca (T065).

## 4. Pendências operacionais conhecidas

- **Troca do banco da Produção (T065):** pendente. `npm run recriar-banco`
  segue o roteiro de [OPERACAO.md](OPERACAO.md) e só roda com confirmação do
  responsável no momento, com dia e janela de manutenção definidos. Até lá, a
  Produção continua no banco anterior à spec `000-baseline`.
- **Registro da aprovação dos modelos v3:** o responsável aprovou os templates
  v3 dos quatro tipos em 25/11/2026 (a v2 foi removida sem ter sido emitida);
  o registro em `documentos.aprovacao_modelo` com
  `npm run aprovar-modelo <TIPO>` (DOF, DTC_IPAM, DTC_COMISSIONADO, DTC_INSS)
  é feito no banco novo, logo após a troca.
- **Amostra real da carga (T072):** regras de validação ainda não testadas
  contra amostra real anonimizada da nova exportação da origem; a carga não
  é ativada na Produção antes disso.
- **Conferência com dossiê real (T074):** DOF e cada DTC v3 ainda não
  conferidas campo a campo contra pelo menos um dossiê real.
- **DTC INSS:** os textos oficiais do INSS não foram extraídos das
  referências; títulos, cabeçalho, ordem dos blocos, rótulos e assinaturas
  foram inferidos. O template v3 foi aprovado pelo responsável em 25/11/2026,
  mas esses pontos ainda entram na conferência com dossiê real (T074).
- **Divergências de cálculo** do total IPAM e da linha SOMA DEDUÇÕES:
  aguardando informação do responsável; não alterar antes disso.
- **Backup:** não há rotina periódica de backup nem política de retenção;
  só backups manuais. Fora da troca (cujo backup é conferido por restauração
  num cluster temporário), a restauração nunca foi ensaiada.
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
| --- | --- | --- |
| 0 | Concluir a spec `000-baseline`: troca na Produção (T065) e registro da aprovação dos modelos v3, amostra real da carga (T072), conferência com dossiê real (T074) e fase 9; pendências operacionais: backup periódico, baseline visual; acompanhar respostas sobre IPAM/SOMA DEDUÇÕES | Troca feita e verificada; rotina de backup definida e ensaiada |
| 1 | Spec `001-registro-divergencias`; apuração de A/B; inventário inicial de C; inventário de campos/regras de D e revisão de E sobre a importação única | Fontes, responsáveis e lacunas registrados |
| 2 | Proposta de modelo A/B e matriz campo–fonte–regra D (specs por documento); protocolo C quando houver material | Revisão do responsável, sem definir tabelas por suposição |
| 3 | Protótipo do layout E e contratos/modelos de importação por tipo conhecido | Modelo e dependências do tipo aprovados |
| 4 | Implementação em fatias completas: persistência, contratos, API, importação, tela e testes | Autorização específica e aceite da fatia anterior |
| 5 | Integração dos campos/cálculos D e homologação funcional por tipo documental | Regras, fontes e casos esperados confirmados |
| 6 | Revisão de ponta a ponta e publicação das entregas aprovadas | Testes, aceite, backup verificado e autorização |

O levantamento dos cálculos pode começar sem aguardar os dossiês; a
indefinição de C não bloqueia A/B/D/E. A frente G pode avançar em paralelo,
em lotes pequenos. Não há prazo estimado antes da apuração.

**Próxima ação:** combinar com o responsável o dia e a janela de manutenção
da troca (T065) e pedir a amostra anonimizada da nova exportação (T072); em
seguida, confirmar a frente prioritária e iniciar a etapa 1, pedindo apenas estrutura/dicionário e exemplos sintéticos ou
anonimizados por canal institucional protegido — nunca credenciais ou dados
pessoais no chat. Registrar antes de implementar: fontes/tabelas e quem valida
seu significado; exercícios e vínculos a cobrir; como distinguir lançamentos
repetidos, retificações e cargas complementares; estado dos dossiês; fontes
normativas de cada cálculo; tipos de importação a manter, renomear, agrupar ou acrescentar.
