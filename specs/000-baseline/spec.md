# Feature Specification: Banco do SisDoc recriado no modelo de dados alvo

**Feature Branch**: `000-baseline`

**Created**: 2026-11-25

**Status**: Draft

**Input**: User description: "Recriar o banco de dados do SisDoc do zero conforme o modelo de dados alvo em docs/DADOS_SISDOC.md (aprovado em 25/11/2026), com criação pelo instalador oficial, sem passos manuais. Hierarquia pessoa (CPF) → matrícula → vínculo → históricos; dependentes por pessoa; sem campo de origem; documentos por vínculo; banco novo vazio de servidores; preservar somente usuários e senhas; histórico financeiro por períodos; commit + backup verificado antes de apagar a Produção; testar antes em ambiente descartável."

> Esta spec é a `000-baseline` prevista pela constituição: o `data-model.md` gerado no
> plano passa a ser o dicionário de dados contratual do SisDoc. A referência de negócio é
> [docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Instalar o SisDoc com o banco novo, sem passos manuais (Priority: P1)

O responsável pela operação executa a instalação oficial do SisDoc numa máquina (ou
reinstala na Produção). Ao final, o banco existe com a estrutura do modelo alvo — pessoa,
matrícula, vínculo, dependente, histórico funcional e histórico financeiro, além das
estruturas de usuários, documentos e auditoria —, vazio de servidores, e o serviço do
SisDoc sobe e responde. Nenhuma etapa exige rodar comandos de banco à mão.

**Why this priority**: é a base de tudo; sem o banco no modelo novo nenhuma outra história
existe. É também o que o responsável pediu explicitamente ("criação pelo instalador").

**Independent Test**: numa máquina/ambiente descartável sem banco do SisDoc, executar a
instalação oficial e verificar que a estrutura criada corresponde, tabela a tabela e
coluna a coluna, ao dicionário de dados, que não há nenhum campo de origem e que o
serviço fica disponível.

**Acceptance Scenarios**:

1. **Given** um ambiente sem banco do SisDoc, **When** o operador executa a instalação
   oficial, **Then** o banco é criado com todas as tabelas do dicionário de dados, sem
   servidores cadastrados, e o serviço inicia sem erro.
2. **Given** um banco já instalado, **When** o operador executa a instalação de novo,
   **Then** a instalação recusa sobrescrever o banco existente e informa o motivo.
3. **Given** a estrutura criada, **When** se inspeciona qualquer tabela, **Then** nenhuma
   tem coluna que indique o sistema legado de procedência do registro.

---

### User Story 2 - Trocar o banco da Produção preservando os usuários (Priority: P1)

O responsável autoriza a troca. O operador faz o backup completo do banco atual e o
verifica, o banco atual é removido, o banco novo é criado pela instalação oficial e os
três usuários atuais voltam a entrar com as mesmas matrículas, senhas e perfis. Todo o
resto do banco antigo (cadastro, planilha legada, rascunhos, auditoria, versões de modelo
e regra) não é levado para o banco novo.

**Why this priority**: é a entrega que o responsável pediu ("apagar o banco atual e
recriar"); sem ela o modelo novo nunca chega à Produção.

**Independent Test**: ensaiar a troca completa num ambiente descartável que reproduza a
Produção (com banco antigo sintético e três usuários), conferindo backup verificado,
banco novo vazio de servidores e login dos três usuários com as senhas antigas.

**Acceptance Scenarios**:

1. **Given** o banco atual da Produção, **When** a troca é iniciada, **Then** ela só
   prossegue depois de existir um backup completo, verificado por restauração de teste, e
   o código correspondente estar versionado.
2. **Given** a troca concluída, **When** cada um dos três usuários entra com sua matrícula
   e senha anteriores, **Then** o acesso é concedido com o mesmo perfil de antes.
3. **Given** a troca concluída, **When** se consulta o banco novo, **Then** não há
   servidores, rascunhos, auditoria antiga nem planilha legada.
4. **Given** uma falha em qualquer etapa da troca, **When** o operador segue o roteiro de
   reversão, **Then** o banco antigo volta a funcionar a partir do backup.

---

### User Story 3 - Localizar o servidor por CPF ou matrícula e escolher o vínculo (Priority: P2)

Depois que houver dados carregados, o analista busca um servidor por CPF ou por
matrícula. Pelo CPF, o sistema lista as matrículas da pessoa; o analista escolhe a
matrícula e, dentro dela, o vínculo. A ficha mostra os dados pessoais (uma vez, na
pessoa), os dados da matrícula e do vínculo escolhido e os dependentes.

**Why this priority**: é a jornada de entrada de todo documento; com o modelo novo, a
escolha passa a ser matrícula → vínculo em vez de uma "matrícula" única com sufixo.

**Independent Test**: com dados sintéticos de uma pessoa com duas matrículas, uma delas
com dois vínculos, buscar por CPF e por matrícula e verificar a lista e a navegação até
o vínculo.

**Acceptance Scenarios**:

1. **Given** uma pessoa com duas matrículas, **When** o analista busca pelo CPF, **Then**
   o sistema lista as duas matrículas para escolha.
2. **Given** uma matrícula com dois vínculos, **When** o analista a escolhe, **Then** o
   sistema mostra os dois vínculos (nº 1 e nº 2) para escolha.
3. **Given** um vínculo escolhido, **When** a ficha é aberta, **Then** os históricos
   exibidos pertencem só àquele vínculo.

---

### User Story 4 - Carregar os dados no modelo novo (Priority: P2)

O administrador carrega, a partir de arquivos no layout do modelo novo, as pessoas,
matrículas, vínculos, dependentes, histórico funcional e histórico financeiro. A carga é
validada antes de gravar, mostra o que será incluído, rejeitado ou divergente, e não
corrige nem completa nenhum dado. A mesma importação também recebe, automaticamente, o
que a API externa entregar no pull periódico (história 6).

**Why this priority**: o banco novo começa vazio; sem uma forma de carga ele não tem uso.
Pode ser entregue depois do P1, quando a nova exportação da origem estiver disponível.

**Independent Test**: carregar arquivos sintéticos no layout novo e conferir contagens,
rejeições e a ausência de qualquer correção automática.

**Acceptance Scenarios**:

1. **Given** um arquivo válido de pessoas, **When** o administrador valida e confirma a
   carga, **Then** as pessoas ficam disponíveis para busca.
2. **Given** um vínculo cuja matrícula não existe, **When** a carga é validada, **Then** a
   linha é rejeitada com o motivo e nada é inventado para completá-la.
3. **Given** uma carga confirmada, **When** o administrador a desfaz, **Then** o banco
   volta ao estado anterior a ela, sem depender de campo de origem.

---

### User Story 5 - Emitir DOF e DTC sobre o modelo novo (Priority: P3)

O analista prepara, confere e emite DOF e DTC para um vínculo, como hoje, com os dados
vindos do modelo novo. O cabeçalho identifica matrícula e número do vínculo
separadamente, com a situação do vínculo (o bloco do dependente fica para spec própria).

**Why this priority**: a emissão já existe; aqui ela é reapontada para o modelo novo.
Depende de dados carregados (P2) e de nova versão de modelo com aprovação formal.

**Independent Test**: com dados sintéticos, emitir uma DOF e cada DTC para um vínculo e
conferir cabeçalho, períodos e totais contra os casos de cálculo já homologados.

**Acceptance Scenarios**:

1. **Given** um vínculo com histórico, **When** a DOF é emitida, **Then** ela cobre só
   aquele vínculo e o cabeçalho mostra matrícula e nº do vínculo em campos separados.
2. **Given** os mesmos dados de entrada dos casos de cálculo atuais, **When** os cálculos
   são refeitos sobre o modelo novo, **Then** os resultados são idênticos.

---

### User Story 6 - Receber atualizações da API externa a cada 12 horas (Priority: P3)

Sem ação de ninguém, o SisDoc busca na API externa, a cada 12 horas (intervalo
configurável), o que mudou desde a última busca e grava como uma carga da importação
única. O administrador acompanha a situação, pode disparar uma busca manual e é avisado
se as buscas estiverem falhando.

**Why this priority**: mantém o banco atualizado sem carga manual, mas depende da API real
(hoje inexistente); até lá funciona contra uma API simulada.

**Independent Test**: com a API simulada, deixar passar o intervalo configurado (reduzido
para o teste), conferir que só as mudanças foram gravadas como uma carga, desfazê-la, e
simular falhas para ver a suspensão e o aviso.

**Acceptance Scenarios**:

1. **Given** o intervalo configurado, **When** ele se completa, **Then** o SisDoc busca só
   as mudanças desde o último pull bem-sucedido e registra uma carga com relatório.
2. **Given** a API fora do ar várias vezes seguidas, **When** o limite de falhas é
   atingido, **Then** as tentativas são suspensas por um tempo e o administrador vê o aviso.
3. **Given** uma carga de arquivo em andamento, **When** chega a hora do pull, **Then** o
   pull espera e não grava ao mesmo tempo.
4. **Given** um pull que trouxe dados com erro, **When** o administrador desfaz a carga,
   **Then** o banco volta ao estado anterior ao pull.

---

### Edge Cases

- **Instalação interrompida no meio**: nenhuma estrutura parcial fica para trás; a
  instalação pode ser repetida do início.
- **Backup que não restaura**: a troca da Produção não começa; o banco atual fica intacto.
- **Usuário preservado com senha que hoje viola a política**: continua entrando; a regra
  de troca obrigatória existente se aplica como antes.
- **Pessoa sem matrícula, matrícula sem vínculo**: a carga aceita a pessoa e a matrícula,
  mas não há documento sem vínculo.
- **Dependente sem CPF**: aceito (`cpf_dependente` é opcional); o cabeçalho segue a regra
  de exibição de campo vazio.
- **CPF do dependente igual ao do titular**: rejeitado na carga.
- **Mesmo CPF de dependente repetido para o mesmo titular**: rejeitado na carga.
- **Histórico financeiro com dois registros no mesmo período e vigências de tabela
  diferentes**: aceito, diferenciados pela vigência da tabela.
- **Vínculos da mesma pessoa com horários sobrepostos**: nada é bloqueado ou corrigido; o
  tratamento (exibir ou sinalizar) fica para spec própria, quando houver os dados.
- **Serviço parado na hora do pull**: ao voltar, o SisDoc faz o pull atrasado uma única vez
  (não acumula várias execuções) e retoma o intervalo normal.
- **Pull que traz um registro alterado por carga de arquivo depois do último pull
  bem-sucedido** (a última carga que gravou o registro é de canal `arquivo` e posterior ao
  último pull): o registro não é sobrescrito; a diferença vira ocorrência `divergente` para
  conferência.
- **API devolve registro removido na origem**: o registro é marcado para conferência, nunca
  apagado automaticamente.

## Requirements *(mandatory)*

### Functional Requirements

#### Estrutura e instalação

- **FR-001**: A instalação oficial MUST criar o banco completo do SisDoc no modelo do
  dicionário de dados, sem nenhuma etapa manual de banco.
- **FR-002**: O banco MUST seguir a hierarquia pessoa (identificada pelo CPF) → matrícula
  → vínculo (identificado por matrícula + número do vínculo) → registros de histórico
  funcional e de histórico financeiro, com dependentes pertencendo à pessoa.
- **FR-003**: Nenhuma tabela MUST ter campo que identifique o sistema legado de
  procedência de um registro (princípio I).
- **FR-004**: A pessoa MUST concentrar os dados pessoais, cadastrais e de pagamento
  listados em DADOS_SISDOC.md §4.1; a matrícula MUST pertencer à pessoa do CPF e guardar a
  matrícula 2; o vínculo MUST guardar os dados funcionais listados em §4.1. (Logicamente a
  matrícula aponta para o CPF; fisicamente, para o identificador da pessoa, com o CPF
  cifrado — research.md R1.)
- **FR-005**: O dependente MUST ser identificado pelo CPF do titular + sequência (fisicamente,
  identificador da pessoa + sequência — R1); o CPF do dependente MUST ser opcional, diferente
  do CPF do titular e único dentro do titular.
- **FR-006**: O histórico funcional MUST aceitar exatamente os tipos de DADOS_SISDOC.md §4.2
  e os campos de férias (período aquisitivo, situação, terço constitucional).
- **FR-007**: O histórico financeiro MUST ser registrado por período, com os tipos
  SALARIO, COMISSAO e VANTAGEM e os campos de §4.3; "vigente" MUST ser derivado de data
  final vazia, sem coluna própria.
- **FR-008**: Não MUST ser armazenados valores derivados: idade, tempo de serviço, mapa
  anual, indicador de vigente e salário base vigente (princípio III).
- **FR-009**: CPF MUST ser guardado só com números e ser único; datas MUST ser datas e
  valores monetários MUST ter duas casas decimais exatas.
- **FR-010**: CPF, RG, título de eleitor, PIS/PASEP, dados bancários, endereço e
  dependentes MUST continuar protegidos em repouso e com acesso mínimo, no mesmo nível de
  proteção do sistema atual (princípio VII).
- **FR-011**: A instalação MUST recusar sobrescrever um banco do SisDoc já existente.

#### Troca da Produção

- **FR-012**: A troca MUST exigir, antes de remover o banco atual, o código versionado e um
  backup completo verificado por restauração de teste.
- **FR-013**: A troca MUST preservar os usuários atuais com matrícula, nome, perfil, senha
  e situação (ativo/inativo); nada mais do banco atual MUST ser levado.
- **FR-014**: A troca MUST ter roteiro de reversão a partir do backup, ensaiado em
  ambiente descartável antes da execução na Produção.
- **FR-015**: A troca MUST ser ensaiada de ponta a ponta em ambiente descartável, nunca
  com dados ou configuração reais nos testes.

#### Uso do modelo novo

- **FR-016**: A busca MUST aceitar CPF e matrícula; pelo CPF MUST listar as matrículas da
  pessoa; ao escolher a matrícula MUST listar seus vínculos.
- **FR-017**: Todo documento MUST ser emitido para um único vínculo e nunca misturar
  registros de vínculos ou matrículas diferentes (princípio IV).
- **FR-018**: Toda carga de dados MUST validar antes de gravar, rejeitar com motivo o que
  não se encaixa e nunca corrigir, completar ou inferir dado (princípio II).
- **FR-019**: Toda carga confirmada MUST poder ser desfeita sem uso de campo de origem.
- **FR-020**: O cabeçalho dos documentos MUST mostrar matrícula, número do vínculo e
  situação em campos separados. O bloco do dependente com os rótulos "CPF do titular" e
  "CPF do dependente" (DADOS_SISDOC.md §3.5) fica **fora desta feature**: nenhum documento
  atual se refere a dependente, e quais documentos o usam e como o dependente é escolhido
  são pendências do DADOS_SISDOC.md; entra por spec própria.
- **FR-021**: Toda emissão MUST continuar registrada com quem emitiu, quando, matrícula e
  vínculo.

#### Abrangência (decidida pelo responsável em 25/11/2026)

- **FR-022**: Esta feature MUST reapontar a emissão de DOF e DTC e o motor de cálculo para
  o modelo novo. As referências que hoje vêm de afastamentos e incorporações MUST passar a
  vir dos registros do histórico funcional e financeiro do vínculo (PB, PV e LIC/PRE pelos
  tipos `INCORPORACAO_PUBLICA`, `INCORPORACAO_PRIVADA` e `INCORPORACAO_LICENCA_PREMIO`).
  Os **períodos IPAM** da DTC IPAM MUST vir somente do que o analista informa no rascunho:
  a base deixa de pré-carregá-los (decisão confirmada em 25/11/2026; research.md R6). Os
  casos de cálculo homologados MUST continuar dando o mesmo resultado.
- **FR-023**: Esta feature MUST incluir a carga no layout do SisDoc, com um arquivo por
  tabela do modelo (pessoa, matrícula, vínculo, dependente, histórico funcional, histórico
  financeiro) e colunas iguais às do dicionário de dados. Modelos de arquivo sintéticos
  MUST acompanhar o layout.
- **FR-024**: A importação MUST ser um único processo, com dois canais de entrada que
  passam pelas mesmas validações, regras e registro de carga: o **arquivo** no layout do
  SisDoc (FR-023) e o **pull da API externa** (FR-025 a FR-031). A conversão da planilha
  legada MUST ser removida.

#### Pull da API externa (canal automático da importação única)

- **FR-025**: O SisDoc MUST buscar as informações na API externa automaticamente a cada
  **12 horas** por padrão. O intervalo MUST ser configurável na instalação, sem mudança de
  código, porque o valor definitivo ainda será decidido.
- **FR-026**: Cada pull MUST trazer só o que mudou desde o último pull bem-sucedido; uma
  busca completa MUST poder ser feita por decisão do administrador.
- **FR-027**: Cada pull que grava algo MUST virar uma carga como as do arquivo: validada,
  com relatório de incluídos, alterados, rejeitados e divergentes, e que pode ser desfeita.
- **FR-028**: O administrador MUST poder disparar um pull manual a qualquer momento e ver
  a situação: último pull, próximo previsto, resultado e falhas.
- **FR-029**: Falhas repetidas da API MUST suspender temporariamente as tentativas e avisar
  o administrador quando o último pull bem-sucedido passar do prazo esperado (por padrão,
  duas vezes o intervalo).
- **FR-030**: O pull MUST seguir as mesmas regras do arquivo: não corrige nem completa
  dado, rejeita com motivo e transforma divergência em pendência (princípio II); um pull
  nunca roda ao mesmo tempo que outra carga.
- **FR-031**: A API MUST entregar os dados no modelo novo (pessoa, matrícula, vínculo,
  dependente, históricos). Enquanto a API real não existir, o contrato esperado MUST ser
  definido pelo SisDoc e testado com uma API simulada.

### Key Entities *(include if feature involves data)*

- **Pessoa**: o servidor como indivíduo, identificado pelo CPF; reúne dados pessoais,
  documentos, endereço e dados de pagamento. Tem N matrículas e N dependentes.
- **Matrícula**: identificação funcional da pessoa na prefeitura; pertence a uma pessoa;
  pode ter matrícula 2 alternativa; tem N vínculos.
- **Vínculo**: cada relação funcional dentro de uma matrícula (nº 1, 2...); guarda
  situação, regime, cargo, lotação, jornada e datas. É a unidade de emissão de documentos.
- **Dependente**: pessoa dependente do titular, com sequência, nome, parentesco,
  nascimento e CPF opcional.
- **Registro de histórico funcional**: fato do vínculo (licença, férias, falta, abono,
  promoção, progressão, evento, registro geral, observação) com período e detalhes.
- **Registro de histórico financeiro**: período salarial, comissão ou vantagem do vínculo,
  com valor exato e vigência derivada da data final.
- **Usuário**: quem acessa o sistema (preservado da instalação atual).
- **Documento emitido**: DOF ou DTC de um vínculo, com registro de emissão.
- **Carga**: uma importação confirmada, que pode ser desfeita (sem identificar sistema legado).

### Documento emitido *(obrigatório se a feature cria ou altera um modelo de documento)*

Esta feature altera só o **cabeçalho de identificação** de DOF e DTC; corpo, blocos e
cálculos não mudam. A nova versão do modelo exige aprovação formal antes de ir para a
Produção.

| Campo | Fonte (tabela.coluna) | Regra de exibição quando vazio | Observação |
| ----- | ---------------------- | ------------------------------ | ---------- |
| Servidor (titular) | pessoa.nome | — (obrigatório) | |
| CPF | pessoa.cpf | — (obrigatório) | Passa a "CPF do titular" quando o bloco do dependente existir (spec própria) |
| Matrícula | matricula.matricula | — (obrigatório) | Sem o sufixo do vínculo |
| Vínculo | vinculo.numero_vinculo | — (obrigatório) | Campo novo |
| Situação | vinculo.situacao | — (obrigatório) | Campo novo |

**Regras de cálculo**: sem mudança; os casos de cálculo homologados hoje são os testes de
aceitação (mesma entrada, mesmo resultado).

**Vínculos**: cada documento cobre um único vínculo (`matricula` + `numero_vinculo`).

**Limites declarados**: mantém-se a declaração atual de histórico possivelmente incompleto.

### Dados e conformidade *(obrigatório se a feature lê ou valida dados)*

- **Dados pessoais exibidos**: os mesmos de hoje nos documentos e telas; dependentes só
  onde o documento se refere a eles.
- **Validações**: CPF (formato e unicidade), CPF do dependente ≠ CPF do titular, unicidade
  do dependente no titular, existência de pessoa/matrícula/vínculo referenciados, tipos de
  histórico permitidos; tudo vira rejeição ou pendência, nunca correção.
- **Dicionário de dados**: criado nesta feature em `specs/000-baseline/data-model.md`, a
  partir de DADOS_SISDOC.md §4.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Uma instalação nova, do início ao serviço respondendo, é concluída pelo
  operador seguindo só o guia de instalação, sem nenhum comando de banco manual.
- **SC-002**: 100% das tabelas e colunas do dicionário de dados existem no banco criado, e
  0 colunas identificam sistema de procedência.
- **SC-003**: Após a troca na Produção, os 3 usuários entram na primeira tentativa com as
  senhas anteriores e o banco tem 0 servidores, 0 rascunhos e 0 registros de auditoria antigos.
- **SC-004**: A troca na Produção deixa o sistema indisponível por no máximo 30 minutos, e
  a reversão, se necessária, devolve o banco antigo em no máximo 30 minutos.
- **SC-005**: O ensaio completo (backup, verificação, troca, login, reversão) passa em
  ambiente descartável antes de qualquer ação na Produção.
- **SC-006**: Com dados sintéticos, 100% dos casos de cálculo homologados dão o mesmo
  resultado sobre o modelo novo.
- **SC-008**: Com a API simulada, o pull automático acontece no intervalo configurado com
  tolerância de até 5 minutos, e 100% dos pulls que gravam algo podem ser desfeitos.
- **SC-009**: Um arquivo de cada tabela no layout do SisDoc, com 40 mil linhas sintéticas,
  é validado e gravado sem erro e sem nenhum valor alterado pelo sistema.
- **SC-007**: A busca por CPF ou matrícula continua respondendo em menos de 1 segundo com
  volume representativo (ordem de 35 mil pessoas e 40 mil vínculos sintéticos).

## Assumptions

- O sistema de usuários, sessões, perfis e auditoria é mantido como está; só o histórico
  de auditoria antigo é descartado (a auditoria recomeça vazia no banco novo).
- As versões de modelo de PDF e a regra de cálculo são recriadas pela própria instalação,
  como hoje; o descarte das versões antigas não perde nada, pois não há documento emitido
  nem PDF na Produção.
- A rastreabilidade de carga sem campo de origem é feita pela identificação da própria
  carga (qual importação gravou cada registro), o que não revela sistema legado e não
  conflita com o princípio I.
- Os novos documentos ficha funcional e histórico funcional completo ficam fora desta
  feature; cada um exige spec própria (princípio V).
- O tratamento de conflito de carga horária entre vínculos fica fora desta feature
  (pendência do DADOS_SISDOC.md), mas os campos de turno, jornada e horário já são criados.
- Os campos cuja origem está pendente no DADOS_SISDOC.md (lotação, eventos do vínculo,
  comissões) são criados como descritos lá; a decisão de criar `evento_vinculo` separada
  fica para o plano, sem mudar o que o negócio enxerga.
- A instalação continua suportando Windows e Linux como serviço, como hoje.
- O pull de 12 horas reaproveita o que a sincronização atual já oferece (busca
  incremental, suspensão após falhas, aviso de atraso, intervalo configurável), que hoje
  aceita no máximo 24 horas; o contrato com a API muda para o modelo novo.
- O pull não usa campo de origem: a API é apenas um canal de entrada da importação única,
  e a carga registra quando e por qual canal entrou, sem gravar procedência nos registros.
- Não existem documentos emitidos nem PDFs na Produção (verificado em 25/11/2026), então
  nenhum registro com efeito jurídico é perdido na troca.
