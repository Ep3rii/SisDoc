# Feature Specification: Telas do SisDoc para a eficiência do operador

**Feature Branch**: `002-telas-operador`

**Created**: 27/11/2026

**Status**: Draft

**Input**: User description: "Reformular as telas do SisDoc para a eficiência do operador, conforme a auditoria visual de 27/11/2026 (docs/auditoria/auditoria-visual-2026-11-27.md) [...] entregas em fatias independentes que não quebram a Produção. Decisões pendentes do responsável (usar padrão recomendado e marcar para confirmação): D1 a D10."

**Fonte detalhada**: [Auditoria visual de 27/11/2026](../../docs/auditoria/auditoria-visual-2026-11-27.md).
A auditoria reúne:

- seção 1: diagnóstico;
- seção 2: críticas por tela;
- seção 3: alterações radicais R1 a R8;
- seção 4: inventário das telas;
- seção 5: passo a passo por objetivo, de (a) a (j);
- seção 6: requisitos não funcionais;
- seção 7: ordem de entrega.

Esta spec fixa o **que** muda e **como se verifica**. O detalhe tela a tela fica na auditoria.

## Clarifications

### Session 27/11/2026

- Q: D1. O admin deve conferir e emitir documentos de terceiros, como a matriz permite hoje, ou só consultar? → A: **Só consultar.** O admin consulta documentos e cuida de dados, usuários, auditoria, cancelamento e exclusão de emissões. Deixa de conferir, emitir e receber encaminhamentos. A matriz de permissões da API muda junto com a tela.
- Q: D3. Quem confere e quem emite DOF e DTC? → A: **Nos dois documentos, quem emite é o analista.** O coordenador confere para correção, ou seja, confere ou devolve, e **também pode emitir**. A DTC passa a ter encaminhamento ao coordenador, como a DOF.
- Q: A conferência do coordenador é obrigatória antes de o analista emitir? → A: **Opcional.** O analista pode emitir o próprio documento direto, ou encaminhar ao coordenador quando quiser uma revisão. Cada emissão registra quem emitiu e se houve conferência, por quem e quando (forma literal do registro: ver a decisão sobre a conferência do analista, abaixo).
- Q: D4. O motivo pode ser dispensado em algum salvamento? → A: **Dispensado no primeiro salvamento do próprio rascunho.** Nas alterações seguintes o motivo continua obrigatório. O primeiro salvamento continua registrado (quem e quando), com a indicação "criação do rascunho".
- Consequência (D2): a pergunta "o mesmo coordenador pode conferir e emitir" perde o sentido. Quem conferiu pode emitir, e quem preparou também.
- Q: Duas regras do banco impedem o analista de emitir e a DTC de ter encaminhamento. Como aplicar a mudança? → A: **Recriar o banco da Produção** (`npm run recriar-banco`), que ainda não tem servidores nem documentos. O registro das aprovações de modelo é refeito depois. Ver `contracts/bloqueio-banco.md`.
- Q: (P1) O termo de busca pode ser perdido ao recarregar a página (F5), para não ser gravado no navegador? → A: **Sim.** O termo fica só na memória da aba aberta, nunca em armazenamento do navegador, no endereço ou no título. Voltar e Avançar mantêm os resultados; o F5 na tela de **resultados** pede "Faça a busca de novo". A ficha e as demais telas sobrevivem ao F5 (FR-001, FR-002).
- Q: O analista pode conferir o próprio documento? O que a emissão mostra como "conferência"? → A: **O analista também confere o próprio documento, DOF e DTC**, como o coordenador. A conferência registra literalmente quem conferiu e quando: "Conferida pelo autor" quando o próprio autor conferiu, "Conferida por X" quando um coordenador conferiu, e "Emitida sem conferência" quando o autor emitiu direto, sem passar por "Conferir". A indicação é derivada na leitura dos registros que já existem, sem gravar valor derivado. Sai a regra anterior do plano, que só contava como conferência a feita por outra pessoa (FR-015b).

### Session 29/11/2026

- Q: Com o encaminhamento aberto, quem emite a DOF ou a DTC já conferida pelo coordenador destinatário? → A: **DOF e DTC iguais: o autor (analista ou coordenador) e o destinatário emitem.** O coordenador tem como função básica avaliar os analistas, mas pode emitir se quiser. A emissão mostra "Conferida por {coordenador}". No rascunho encaminhado, o autor continua retirando o encaminhamento antes de emitir direto; conferir e devolver continuam com o destinatário.

## User Scenarios & Testing *(mandatory)*

Perfis, depois das Clarifications:

- **analista**: prepara DOF e DTC, confere o próprio documento quando quer, emite e, quando quer revisão, encaminha ao coordenador;
- **coordenador**: recebe encaminhamentos, confere ou devolve para correção, e também pode preparar e emitir;
- **admin**: consulta documentos, cuida de dados, usuários e auditoria, e cancela ou exclui emissões. Não confere nem emite (FR-015a).

Cada história pode ir para a Produção sozinha, pelo procedimento normal de atualização, sem mudança no banco. A exceção é a parte que habilita a emissão pelo analista (US3 cena 6) e o encaminhamento da DTC (US4 cena 3): ela troca duas regras do banco e vai na fatia 3, pelo `recriar-banco` (SC-010).

### User Story 1 - Encontrar um servidor e ler a ficha e os históricos (Priority: P1)

O operador busca por nome, CPF ou matrícula em qualquer tela.

- Os resultados aparecem agrupados por pessoa, com o CPF mascarado e os vínculos como etiquetas.
- Ao escolher um vínculo, abre a ficha do servidor, com endereço próprio e em abas: Resumo, Histórico funcional, Histórico financeiro, Dependentes e Documentos.
- Os históricos aparecem em tabela legível, ordenada por data e com filtro por tipo. O financeiro vem agrupado em Salário, Comissão e Vantagem, com valores em R$.
- "Voltar aos resultados" leva de volta à mesma busca.
- O Início deixa de listar pessoas antes de qualquer busca.

**Why this priority**: É a tarefa mais frequente e a base de todas as outras. Hoje ela exige dezenas de telas de rolagem: cada registro ocupa cerca de 600 px e os rótulos são técnicos. Além disso, o Início mostra 50 vínculos com CPF sem busca, o que contraria o princípio VII.

**Independent Test**: Com dados fictícios, buscar por CPF pontuado, por matrícula e por nome. Abrir a ficha, alternar as abas, recarregar a página (F5) e usar o botão Voltar do navegador. Medir os cliques e conferir que nenhuma lista de pessoas aparece sem busca, nem na tela nem na resposta do sistema.

**Acceptance Scenarios**:

1. **Given** o operador está em qualquer tela, **When** digita um CPF pontuado no campo do cabeçalho e tecla Enter, **Then** vê os resultados daquele CPF, ou a ficha direto se houver uma única pessoa, e o termo continua no campo.
2. **Given** o operador acabou de entrar no sistema, **When** o Início carrega, **Then** nenhuma pessoa é listada e nenhum dado pessoal é pedido ao sistema sem um termo de busca.
3. **Given** a ficha está aberta na aba Histórico funcional, **When** o operador filtra por "Férias", **Then** vê só esses registros em tabela, com rótulos legíveis ("Data de início", "Terço constitucional") e valores com acento ("Férias").
4. **Given** a ficha está aberta, **When** o operador recarrega a página ou volta e avança no navegador, **Then** continua na mesma pessoa, vínculo e aba, e o endereço não contém CPF nem nome.
5. **Given** os resultados de uma busca, **When** o operador abre uma ficha e clica em "Voltar aos resultados", **Then** vê a mesma lista no mesmo ponto.

---

### User Story 2 - Preparar e encaminhar uma DOF em três etapas (Priority: P1)

A partir da ficha, o analista clica em "Nova DOF". O assistente tem três etapas: Lançamentos, Texto e processo, e Concluir.

- Há uma única gravação, com **no máximo um** motivo (nenhum no primeiro salvamento, D4), e uma prévia que pode ser recolhida.
- A tabela anual ocupa a largura toda, com legenda das siglas e um painel "Histórico funcional no período" só para leitura.
- Os totais se atualizam enquanto o analista digita.
- Na etapa Concluir, as pendências aparecem com "Corrigir", e o analista escolhe **"Emitir agora"** ou **"Enviar para conferência"** (o último coordenador fica sugerido).
- "Salvar e encaminhar" ou "Emitir" fecha o fluxo.

**Why this priority**: É o fluxo mais usado e o mais caro: hoje leva de 17 a 20 cliques, de 1 a 4 motivos, 4 botões de salvar e 5 trocas de aba.

**Independent Test**: Preparar uma DOF fictícia do início ao encaminhamento e contar cliques, motivos e gravações. Reabrir um rascunho criado na versão anterior e conferir que nada se perdeu.

**Acceptance Scenarios**:

1. **Given** a ficha está com o vínculo certo, **When** o analista clica em "Nova DOF", **Then** abre a etapa Lançamentos com o Início preenchido pela admissão do cadastro e o endereço próprio do rascunho.
2. **Given** há células vazias na tabela anual, **When** o analista avança, **Then** a tela destaca essas células e só as trata como zero se ele marcar a confirmação explícita. O sistema nunca preenche nada sozinho.
3. **Given** o rascunho tem alterações em várias etapas, **When** o analista salva (botão ou Ctrl+S), **Then** acontece uma única gravação com no máximo um motivo (nenhum, se for o primeiro salvamento), e o registro de quem, quando, valor anterior, valor novo e motivo continua completo.
4. **Given** a etapa Concluir sem pendências, **When** o analista escolhe enviar ao coordenador sugerido, marca "Revisei a prévia" e clica em "Salvar e encaminhar", **Then** a DOF aparece em Encaminhadas com o destinatário e a data, e o analista pode retirar o encaminhamento enquanto o coordenador não agir.
5. **Given** um rascunho criado antes desta mudança, **When** é aberto no assistente, **Then** todos os lançamentos, textos e processo aparecem, sem perda.

---

### User Story 3 - Revisar, devolver e emitir numa tela só, inclusive em fila (Priority: P1)

Quem emite é o analista. Ele pode emitir o próprio documento direto ou depois da conferência, feita por ele mesmo ou por um coordenador. O coordenador confere para correção e também pode emitir. A conferência é opcional (ver Clarifications).

Pelo Início ("Aguardando minha conferência" para o coordenador, "Prontas para emitir" para quem emite) ou pela lista, o operador abre uma **tela de revisão**. Ela tem a prévia legível e um painel de decisão:

- **coordenador**: Conferir, Devolver ao autor (com o motivo num diálogo) e Emitir;
- **analista**: Conferir e Emitir, no próprio documento, conferido ou não.

- Depois de emitir, "Emitir e abrir a próxima" leva ao documento seguinte.
- Para o lote, "Revisar e emitir selecionadas" abre uma **fila**, com uma prévia por vez e "Revisei e autorizo: emitir", "Pular" e "Devolver".
- Os inelegíveis aparecem com o motivo, em vez de sumir da seleção.
- Quando o modelo do tipo não tem aprovação formal, isso é dito **antes** da revisão.

**Why this priority**: Hoje o coordenador confere num lugar e emite em outro, cerca de 14 cliques no total. O lote custa 3N+3 cliques. A falta de aprovação do modelo só aparece no fim.

**Independent Test**: Com documentos fictícios encaminhados e conferidos, conferir um, devolver outro e emitir uma fila de 10. Contar os cliques e conferir que a autorização é registrada para cada documento.

**Acceptance Scenarios**:

1. **Given** há uma DOF encaminhada ao coordenador, **When** ele abre o cartão "Aguardando minha conferência", **Then** vê a tela de revisão daquela DOF, com autor, data de encaminhamento e alertas, e confere com no máximo 3 cliques.
2. **Given** a tela de revisão, **When** o coordenador escolhe "Devolver ao autor" e digita o motivo, **Then** o documento volta ao autor, que vê a faixa "Devolvida por X em dd/mm: motivo".
3. **Given** 10 documentos elegíveis, **When** quem emite (analista nos próprios, ou coordenador) seleciona todos e percorre a fila autorizando cada um, **Then** os 10 são emitidos com até 15 cliques, e um resumo mostra os números e a situação dos PDFs.
4. **Given** um documento cujos dados mudaram depois da conferência, **When** aparece em Conferidas, **Then** a seleção dele fica bloqueada e o motivo aparece visível ("Dados mudaram: devolver").
5. **Given** o modelo de um tipo sem aprovação formal, **When** quem emite vê a fila ou o cartão, **Then** lê "Emissão indisponível: modelo aguardando aprovação" antes de abrir qualquer documento.
6. **Given** um analista com um rascunho próprio, sem pendências e sem encaminhamento, **When** escolhe "Emitir agora" na etapa Concluir, **Then** o documento é emitido, e a emissão mostra "Emitida sem conferência". Se ele tivesse conferido o próprio documento antes, mostraria "Conferida pelo autor" com a data (FR-015b).
7. **Given** um admin, **When** abre qualquer documento, **Then** vê só consulta, sem Conferir, Emitir nem Devolver (restrição do admin: FR-015a).

---

### User Story 4 - DTC em tela única, com o motivo da devolução visível (Priority: P2)

A DTC passa a ter uma tela única por etapas. As etapas são Dados, Períodos, uma etapa conforme o tipo (Cargos no Comissionado, Documentação no INSS) e Revisar e conferir.

- Ela abre da ficha pelo botão "Nova DTC ▾", que pergunta o tipo.
- A grade de períodos tem cabeçalho agrupado (Deduções, Incorporações), legenda e coluna Ano fixa.
- Uma DTC devolvida mostra na lista e na própria tela **o motivo**, quem devolveu e quando.
- O aviso de limite do tipo aparece uma vez, como "Totais inferidos" no Comissionado ou "Modelo INSS provisório".

**Why this priority**: Hoje o motivo da devolução de uma DTC é gravado mas nunca aparece, e o analista precisa perguntar por fora. A preparação custa cerca de 13 cliques, 4 telas e 2 confirmações.

**Independent Test**: Criar uma DTC de cada tipo pela ficha, devolvê-la e conferir que o motivo aparece para o autor. Medir os cliques.

**Acceptance Scenarios**:

1. **Given** uma DTC devolvida, **When** o analista abre a aba Devolvidas, **Then** a linha mostra o motivo, quem devolveu e quando, e a DTC abre com a faixa da devolução e "Ir para a etapa".
2. **Given** a ficha com um vínculo ativo, **When** o analista escolhe "Nova DTC ▾ › Comissionado", **Then** abre a etapa Dados daquela DTC, com o tipo e o vínculo já definidos, sem filtro escondido.
3. **Given** a etapa Revisar, **When** o analista marca "Conferi a prévia com os documentos" e escolhe "Emitir agora" ou "Enviar para conferência", **Then** acontece uma gravação (com motivo, salvo no primeiro salvamento) e uma confirmação. A DTC é emitida ou vai para a fila do coordenador, como a DOF.
4. **Given** a leitura do motivo da devolução, que fica guardado cifrado, **When** ela acontece, **Then** fica registrada na auditoria, e só quem participa do documento a vê.

---

### User Story 5 - Início como área de trabalho e menu por objetivo (Priority: P2)

O menu passa a ser organizado por objetivo, cada item com subtítulo: Início, Servidores, DOFs, DTCs, Documentos emitidos, Dados (só admin) e Administração (só admin). Há contadores de "Devolvidas a mim" e "Aguardando minha conferência".

O Início mostra cartões de pendências conforme o perfil. Cada cartão abre o documento direto, quando há um só, ou a lista filtrada. Há também "Continuar de onde parei", com os últimos itens abertos.

**Why this priority**: O operador hoje precisa abrir cada fila para descobrir o que é dele. "Histórico" no menu se confunde com os históricos funcional e financeiro.

**Independent Test**: Entrar como cada perfil com pendências fictícias e conferir os cartões, os contadores e os destinos de cada cartão.

**Acceptance Scenarios**:

1. **Given** um analista com 2 DTCs devolvidas, **When** entra no sistema, **Then** vê o cartão "Devolvidas a mim (2)" e o contador no menu.
2. **Given** um coordenador, **When** abre o Início, **Then** vê também "Aguardando minha conferência" e "Prontas para emitir", com o aviso de modelo sem aprovação quando for o caso.
3. **Given** um admin, **When** abre o Início, **Then** vê o painel com a última importação, os problemas abertos, a próxima atualização automática, os usuários bloqueados e as exclusões pendentes ou com falha.
4. **Given** "Continuar de onde parei", **When** o operador fecha e reabre o navegador, **Then** os últimos itens aparecem, e o navegador guarda só identificadores, nunca nome ou CPF.

---

### User Story 6 - Localizar, baixar, copiar e cancelar documentos emitidos (Priority: P2)

"Documentos emitidos" substitui "Histórico".

- A busca pode ser por número, nome, matrícula e período, com filtros de tipo e situação, sempre no escopo de cada perfil.
- Cada linha tem "Baixar PDF" e "Mais ações": copiar como rascunho, para o analista na própria emissão e para o coordenador; cancelar, só para o admin.
- A cópia abre **direto** o rascunho novo.

**Why this priority**: Hoje só aparecem as 5 últimas emissões em "Minhas" ou as 50 últimas em "Todas". Uma emissão antiga não pode ser encontrada, nem para baixar, nem para corrigir ou cancelar.

**Independent Test**: Com mais de 50 emissões fictícias, achar uma antiga por número e por matrícula, copiá-la como rascunho e, como admin, cancelá-la.

**Acceptance Scenarios**:

1. **Given** 200 emissões fictícias, **When** o coordenador busca pelo número de uma das primeiras, **Then** ela aparece, com paginação.
2. **Given** uma emissão do próprio analista, **When** ele escolhe "Copiar como rascunho" e confirma, **Then** abre o rascunho novo com a faixa "Cópia de" seguida do número oficial, e a emissão original não muda.
3. **Given** um coordenador, **When** abre "Mais ações", **Then** não vê "Cancelar emissão", que é ação só do admin.
4. **Given** o admin cancela uma emissão no diálogo com resumo e motivo, **When** confirma, **Then** a linha mostra "Cancelada", e o filtro e a posição na lista continuam iguais.

---

### User Story 7 - Área Dados: importar em três passos e acompanhar a atualização automática (Priority: P3)

A área **Dados** tem três partes: Importar planilhas, Importações realizadas e Atualização automática.

- **Importar planilhas** é um assistente em três passos: Arquivo, Conferir e Gravar.
  - A origem exporta a base de 18 tabelas: um CSV por tabela, em 5 módulos (cadastro, vínculo, histórico funcional, financeiro e avaliação e carreira), com o financeiro em um arquivo por ano ([docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md), seção 5). A importação é única: um ZIP com as 18 tabelas, todas recebidas (decisões DI-1 e DI-8 de 04/12/2026, [docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md), seção 6).
  - Há um cartão para cada grupo de tabelas (cadastro e vínculo; histórico funcional e referências de dossiê; ficha financeira; avaliação e carreira), com os arquivos e as colunas obrigatórias de cada um e "Baixar modelo". O pacote é um só: os grupos organizam a tela e o relatório. O detalhe sai da spec da importação.
  - Conferir e Gravar rodam em segundo plano, em lotes, com o progresso na tela. A linha com problema e o que depende dela não entram; o resto é gravado (DI-4). A futura API do SIARH usa o mesmo caminho (DI-8).
  - O sistema reconhece cada arquivo pelo nome. Nos textos de tela, cada tabela da base é uma "planilha" e cada CSV um "arquivo" (glossário, FR-033).
  - O resumo vem em frases, e os problemas aparecem com a planilha, a linha real e "O que fazer", com a causa raiz quando o problema vem de outra linha, e com opção de baixar a lista em CSV.
  - Antes de gravar, um diálogo repete os totais.
- **Importações realizadas** mostra os totais e os problemas na própria linha e permite "Desfazer" com o motivo.
- **Atualização automática** mostra a situação em frases e o botão "Atualizar agora".

**Why this priority**: Depende da spec da importação única da base de 18 tabelas, que ainda não existe. As decisões do responsável foram tomadas em 04/12/2026 (DI-1 a DI-11 em [docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md), seção 6), e a spec sai de [docs/DADOS_E_IMPORTACAO.md](../../docs/DADOS_E_IMPORTACAO.md) (importação única e cruzamento interno). Depende também da emenda 2.0.0 da constituição. A [base fictícia de 04/12/2026](../../docs/BASE_FICTICIA.md) já está disponível para os testes. O que pode ser adiantado, como textos, estados e a área Dados no menu, segue nas fatias anteriores.

**Independent Test**: Importar a base fictícia (um CSV por tabela), conferir sem gravar, gravar e ver os problemas em Importações realizadas; com a base suja, conferir que os problemas apontam a tabela e a linha certas. Contar os cliques: o alvo é cerca de 5 para importar e 2 para ver os problemas.

**Acceptance Scenarios**:

1. **Given** um pacote com os CSV da base de 18 tabelas, **When** o admin escolhe os arquivos, **Then** vê qual planilha o sistema reconheceu pelo nome de cada arquivo; arquivo com nome fora da lista recusa o pacote, com o motivo (regra P1 de [docs/DADOS_E_IMPORTACAO.md](../../docs/DADOS_E_IMPORTACAO.md)).
2. **Given** a conferência terminou com problemas, **When** o admin vê o relatório, **Then** cada problema mostra a planilha, a linha real e o que fazer, sem CPF, nome ou valor, e nada foi gravado.
3. **Given** a atualização automática não está configurada, **When** o admin abre a área, **Then** vê uma frase explicativa e o link "Importar planilhas". A instrução técnica fica recolhida em "Para a equipe de TI".
4. **Given** a conferência apontou linhas com problema, **When** o admin grava, **Then** a gravação roda em segundo plano e grava só o que passou; as linhas com problema e as que dependem delas ficam em Importações realizadas, cada uma com a causa raiz.

---

### User Story 8 - Administração: usuários e auditoria que respondem perguntas (Priority: P3)

- **Usuários:** criação, edição e redefinição de senha em diálogos, com a descrição de cada perfil tirada da matriz de permissões e etiquetas "Inativo" e "Troca de senha pendente".
- **Auditoria:** filtros por período, usuário, ação e documento ou matrícula, aplicados no servidor; a ação aparece em frase, o usuário com nome e matrícula, e há exportação em CSV.

**Why this priority**: São tarefas menos frequentes, mas hoje a auditoria mostra códigos e identificadores técnicos e não responde a perguntas como "quem fez isto".

**Independent Test**: Criar e editar um usuário fictício sem rolagem, e filtrar a auditoria por usuário e documento.

**Acceptance Scenarios**:

1. **Given** o admin clica em "Editar" num usuário, **When** o diálogo abre, **Then** a matrícula aparece em destaque, só para leitura, e desativar alguém pede confirmação.
2. **Given** a auditoria, **When** o admin filtra pelo usuário X e pelo documento número oficial da DOF, **Then** vê as ações em frase ("Conferiu a número oficial da DOF"), com nome e matrícula, e pode exportar em CSV.

---

### Edge Cases

- **Busca com 11 dígitos sem pontuação:** pode ser CPF ou matrícula 2. O sistema procura pelos dois.
- **CPF pontuado com dígito errado:** o operador é avisado, e nenhuma busca é feita.
- **Sessão expirada no meio da edição:** depois do login, o operador volta à mesma tela. As alterações não salvas ficam protegidas pelo aviso de saída.
- **Rascunho aberto em duas abas ou por duas pessoas:** o conflito é avisado ao salvar, como hoje. O assistente não pode sobrescrever em silêncio.
- **Documento que muda de situação enquanto está aberto**, por exemplo emitido por outra pessoa: a tela informa e atualiza, sem permitir uma ação inválida.
- **Fila de emissão interrompida** (fechou a aba ou caiu a conexão): o que foi emitido continua emitido, e o resumo pode ser consultado nas listas.
- **PDF que falhou:** a tela mostra "PDF falhou; nova tentativa automática" em todos os lugares onde o documento aparece.
- **Largura de 1024 px e zoom de 150% a 200%:** sem rolagem horizontal da página. Tabelas largas rolam dentro de um contêiner, com a primeira coluna fixa. A prévia fica numa gaveta.
- **Perfil sem permissão que abre o endereço de uma tela restrita:** vê "Sem acesso" com o caminho de volta. A tela nunca mostra uma ação que o sistema recusaria.
- **Lista vazia, carregando ou com erro:** um único estado, no lugar do conteúdo, com frase própria, a próxima ação e "Tentar de novo".

## Requirements *(mandatory)*

### Functional Requirements

#### Navegação e estrutura

- **FR-001**: Toda tela de trabalho MUST ter endereço próprio que sobreviva a recarregar a página e ao Voltar/Avançar do navegador: ficha e aba, documento e etapa, revisão, fila, áreas de Dados e de Administração. **Exceção: os resultados da busca** têm endereço próprio e sobrevivem ao Voltar/Avançar, mas, ao recarregar a página (F5), a tela MUST pedir "Faça a busca de novo", porque o termo não é guardado (FR-002; decisão P1 de 27/11/2026).
- **FR-002**: Endereços e títulos de aba MUST conter só identificadores, nunca CPF ou nome. O termo de busca MUST ficar só na memória da aba aberta, nunca em armazenamento do navegador (`localStorage`, `sessionStorage` ou outro), no endereço ou no título.
- **FR-003**: O menu MUST ser organizado por objetivo, com subtítulos: Início, Servidores, DOFs, DTCs, Documentos emitidos, Dados e Administração. "Dados" e "Administração" aparecem só ao admin. Os contadores MUST mostrar "Devolvidas a mim" e "Aguardando minha conferência", este só para quem recebe encaminhamentos.
- **FR-004**: A busca MUST ficar no cabeçalho de todas as telas, com o atalho "/". Ela MUST rodar só com Enter, nunca enquanto o operador digita, e o termo MUST continuar no campo depois da busca.
- **FR-005**: Nenhuma tela e nenhuma resposta do sistema MUST listar pessoas sem um termo de busca.

#### Servidor e ficha

- **FR-006**: Os resultados MUST aparecer agrupados por pessoa, com o CPF mascarado (ver Assumptions, D8) e os vínculos como etiquetas clicáveis. Quando a busca por CPF ou matrícula encontra uma única pessoa, a ficha MUST abrir direto.
- **FR-007**: A ficha MUST ter as abas Resumo, Histórico funcional, Histórico financeiro, Dependentes e Documentos, e uma faixa fixa com nome, seletor de vínculo, "Nova DOF" e "Nova DTC ▾".
- **FR-008**: Os históricos MUST aparecer em tabela ordenada por data, com filtro por tipo, rótulos legíveis e valores para exibição (acentos, R$). O dado gravado não muda.
- **FR-009**: O financeiro MUST ser agrupado em Salário, Comissão e Vantagem, sem somatórios novos (princípio III).

#### DOF

- **FR-010**: A DOF MUST ser preparada num assistente de 3 etapas (Lançamentos, Texto e processo, Concluir), com uma única gravação por vez, prévia recolhível e indicador de alterações não salvas.
- **FR-011**: Toda gravação que altera um documento MUST continuar registrando quem, quando, valor anterior, valor novo e motivo. O número de gravações diminui, não o registro. O **primeiro salvamento do próprio rascunho** dispensa o motivo e é registrado como "criação do rascunho". As alterações seguintes exigem motivo (D4).
- **FR-012**: Nenhum dia, data ou cargo MUST ser preenchido sem ação explícita do operador. Um vazio MUST virar zero só com a confirmação explícita que já existe.
- **FR-013**: A etapa Concluir MUST listar as pendências com o atalho "Corrigir" para a etapa certa. Ela MUST oferecer "Emitir agora" e "Enviar para conferência", com o último coordenador sugerido e busca de outro. Isso vale para a DOF e para a DTC.
- **FR-014**: Os rascunhos existentes MUST abrir no assistente sem perda de informação.

#### Revisão e emissão

- **FR-015**: Conferir, devolver (com motivo) e emitir MUST acontecer numa única tela de revisão, com prévia legível e painel de decisão, para DOF e DTC:
  - o coordenador confere, devolve e emite;
  - o analista confere e emite o próprio documento, conferido ou não;
  - o admin só consulta (FR-015a).
- **FR-015a**: A matriz de permissões da API MUST ser ajustada às Clarifications. Este item é a **referência única** da restrição do admin; FR-026, FR-035 e US3 cena 7 remetem a ele.
  - o **analista** confere DOF e DTC próprias e passa a emiti-las; não confere nem emite documento de outro autor;
  - a **DTC** ganha encaminhamento e conferência pelo coordenador, como a DOF;
  - o **admin** deixa de conferir, emitir, receber encaminhamentos e editar documentos de terceiros, e mantém consulta, cancelamento e exclusão de emissões, dados, usuários e auditoria.
- **FR-015b**: Cada emissão MUST registrar quem emitiu e quando, e a tela MUST mostrar, literalmente, a conferência que liberou a emissão:
  - "Conferida pelo autor em dd/mm/aaaa", quando o próprio autor conferiu, em ato anterior à emissão;
  - "Conferida por {nome} em dd/mm/aaaa", quando um coordenador conferiu;
  - "Emitida sem conferência", quando o autor emitiu direto ("Emitir agora"), sem passar por "Conferir".

  A indicação é derivada na leitura dos registros que já existem. Nenhum valor derivado é gravado (princípio III).
- **FR-016**: A emissão em lote MUST ser uma fila: uma prévia por vez, "Revisei e autorizo: emitir", "Pular" e "Devolver", com a autorização registrada por documento e um resumo no fim.
- **FR-017**: Os documentos inelegíveis para emissão MUST aparecer com o motivo visível, sem sumir da seleção em silêncio.
- **FR-018**: A falta de aprovação formal do modelo de um tipo MUST ser informada nas filas, nos cartões e na revisão **antes** de quem emite revisar.
- **FR-019**: Depois de emitir, MUST existir a opção "Emitir e abrir a próxima".

#### DTC

- **FR-020**: A DTC MUST ser preparada numa tela única por etapas (Dados, Períodos, etapa do tipo, Revisar e conferir), aberta pela ficha com o tipo escolhido.
- **FR-021**: O motivo da última devolução de uma DTC MUST aparecer na lista Devolvidas e na própria DTC, só para quem participa do documento. Cada leitura MUST ser registrada na auditoria.
- **FR-022**: Os avisos de limite do documento (totais inferidos, modelo provisório) MUST continuar visíveis, uma vez por tela (princípio V).

#### Início e pendências

- **FR-023**: O Início MUST mostrar cartões de pendências por perfil, conforme a tabela da auditoria (R2), com contador e link direto:
  - analista: Meus rascunhos, Devolvidas a mim, Encaminhadas por mim e Prontas para emitir;
  - coordenador: Aguardando minha conferência, mais os cartões de quem prepara;
  - admin: um painel próprio de dados, sem filas de documento.
- **FR-024**: "Continuar de onde parei" MUST guardar no navegador só identificadores dos últimos itens abertos.

#### Documentos emitidos

- **FR-025**: "Documentos emitidos" MUST buscar no servidor, com paginação, por número, nome, matrícula, período, tipo e situação, no escopo de cada perfil.
- **FR-026**: "Copiar como rascunho" MUST abrir direto o rascunho criado. "Cancelar emissão" e "Excluir" MUST aparecer só a quem a matriz de permissões autoriza (hoje, só o admin; ver FR-015a).

#### Dados e administração

- **FR-027**: A área Dados MUST reunir Importar planilhas (assistente Arquivo, Conferir e Gravar), Importações realizadas e Atualização automática, com os textos do glossário. O assistente depende da spec própria da importação única da base de 18 tabelas (ZIP com os CSV, conferido e gravado em segundo plano e em lotes; a API do SIARH entra pelo mesmo caminho).
- **FR-028**: Usuários MUST ser criados, editados e ter a senha redefinida em diálogos, com a descrição de cada perfil tirada da matriz de permissões.
- **FR-029**: A auditoria MUST filtrar no servidor (período, usuário, ação, documento ou matrícula), mostrar a ação em frase com o nome e a matrícula do usuário, e exportar em CSV.

#### Transversais

- **FR-030**: Um único componente de estado (carregando, vazio, erro com "Tentar de novo") MUST aparecer no lugar do conteúdo. A faixa global fica só para sessão expirada ou sistema fora do ar.
- **FR-031**: Ações destrutivas ou irreversíveis MUST usar um diálogo próprio com o resumo do objeto, nunca a confirmação genérica do navegador. Isso vale para emitir, cancelar, excluir, gravar importação e desfazer importação.
- **FR-032**: Os botões desabilitados MUST parecer desabilitados em todas as variantes, e o motivo do bloqueio MUST aparecer em texto ao lado.
- **FR-033**: Todos os textos MUST seguir o glossário da auditoria (seção 6, "Textos e glossário"): situações no feminino, "SisDoc", "Documentos emitidos", "importação", "atualização automática", "para conferir" e "não gravada". O nome da DOF MUST ser igual ao do modelo aprovado (D7).
- **FR-034**: Nenhum atalho de tecla única MUST disparar ação irreversível ou com efeito jurídico. Ctrl+S salva o rascunho e Esc fecha diálogos.
- **FR-035**: A tela MUST mostrar só as ações que a matriz de permissões do sistema autoriza ao perfil (restrição do admin: FR-015a). Os dados de teste das telas MUST seguir a mesma matriz.

### Key Entities

Esta spec não cria nem altera entidades: nenhuma tabela, coluna ou entrada do dicionário muda. Ela consome as existentes, conforme `specs/000-baseline/data-model.md`:

- Pessoa, Matrícula, Vínculo, Históricos funcional e financeiro, Dependente;
- Documento (DOF e DTC), com situações e emissão;
- Importação (carga) e ocorrências;
- Usuário e Auditoria.

Pode ser preciso acrescentar campos de leitura ou filtros às respostas existentes, por exemplo a última devolução da DTC, a busca de emitidos e os contadores de pendências. Isso não muda o banco. A única mudança no banco é a da fatia 3: troca o corpo de duas funções de gatilho e cria uma trigger, sem tabela, coluna ou entrada do dicionário (SC-010; `contracts/bloqueio-banco.md`).

### Dados e conformidade

- **Dados pessoais exibidos**:
  - na busca, nome e CPF mascarado;
  - na ficha, os dados do cadastro, como hoje, com o "cadastro completo" recolhido;
  - nos documentos, o que o modelo aprovado exige.
  - Nada vai para o navegador além de identificadores (princípio VII).
- **Validações**: as telas só sinalizam. Nenhuma tela corrige ou infere dado, e as sugestões continuam revisáveis e identificadas pela origem (princípio II).
- **Dicionário de dados**: nenhuma mudança.
- **Modelos de documento**: o PDF emitido não muda. Mudar o título, os campos ou as siglas do PDF exige nova aprovação formal e está fora desta spec.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Preparar e encaminhar uma DOF a partir da ficha leva até 8 cliques, no máximo 1 motivo, 1 gravação e nenhuma troca de aba. Hoje são de 17 a 20 cliques, de 1 a 4 motivos e 4 gravações.
- **SC-002**: Conferir ou devolver um documento encaminhado leva até 3 cliques a partir do Início. Emitir uma fila de 10 documentos leva até 15 cliques; hoje são 33.
- **SC-003**: Ler os 20 registros mais recentes do histórico funcional de um vínculo cabe em até 2 telas de rolagem a 1366x768. Hoje são dezenas.
- **SC-004**: Qualquer emissão é localizada por número ou matrícula em até 3 cliques, sem o teto atual de 5 ou 50 emissões.
- **SC-005**: Nenhuma lista de pessoas aparece sem termo de busca, nem na tela nem na resposta do sistema. Nenhum CPF ou nome aparece em endereço, título de aba ou armazenamento do navegador. A verificação é feita por teste automatizado.
- **SC-006**: 100% das telas principais funcionam a 1024x768 e com zoom de 150% e de 200% sem rolagem horizontal da página. "Telas principais" são as do inventário da auditoria (seção 4). A auditoria visual automatizada cobre todas, inclusive Dados e Administração.
- **SC-007**: Nenhuma tela mostra uma ação que o sistema recusaria ao perfil. A verificação é feita por teste com a matriz de permissões real.
- **SC-008**: O motivo de devolução fica visível ao autor em 100% das devoluções, de DOF e de DTC.
- **SC-009**: Em teste com operadores (analista e coordenador), pelo menos 90% concluem cada objetivo (a) a (e) da auditoria na primeira tentativa, sem ajuda.
- **SC-010**: Nenhuma fatia exige nova aprovação de modelo. Todas, menos uma, vão para a Produção sem mudança no banco e sem indisponibilidade além da compilação. A exceção é a fatia que habilita a emissão pelo analista e o encaminhamento da DTC: ela troca duas regras do banco e vai pelo `recriar-banco`, por decisão do responsável de 27/11/2026.

## Assumptions

- **Base:** o detalhe de cada tela segue a auditoria de 27/11/2026, seções 4 e 5. Onde esta spec é mais genérica, vale a auditoria. Exceção: na área Dados, a base de 18 tabelas substitui os cartões de planilha, as abas e o adaptador das 3 planilhas da auditoria (seções 4 e 5, roteiro f); esse detalhe sai da spec da importação.
- **Fatias:** a entrega segue a ordem da auditoria, seção 7. Correções imediatas, textos e estados, e o motivo da devolução da DTC vêm antes da reestruturação dos fluxos.
- **Dependência:** a área Dados com o assistente de importação (US7) depende da spec da importação da base de 18 tabelas (CSV). A estrutura foi definida pelo responsável e chegou com uma base fictícia em 04/12/2026 ([docs/BASE_FICTICIA.md](../../docs/BASE_FICTICIA.md)), que serve para testar formato, chaves, volume e validação. O responsável decidiu em 04/12/2026 (DI-1 a DI-11 em [docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md), seção 6): importação única das 18 tabelas, adaptadas ao núcleo com cruzamento interno ([docs/DADOS_E_IMPORTACAO.md](../../docs/DADOS_E_IMPORTACAO.md)). As respostas D1 e D2 da importação já foram dadas (há código fixo por registro e nº do vínculo), mas a base ainda não traz o código em quatro tabelas (o importador usa chave natural) e falta confirmar no SIARH que o `NÚMERO` da matrícula `NÚMERO-N` é o `numfunc` (pendências P1, P2 e P6). A base é fictícia: pela constituição, toda regra de validação continua sendo testada contra amostra real antes de ser ativada.
- **Decisões do responsável:**
  - **D1, D2, D3 e D4:** resolvidas em 27/11/2026; ver Clarifications.
  - **Mudança na API:** as decisões D1 e D3 exigem ajustar a matriz de permissões e os fluxos de DOF e DTC na API. O banco só muda na fatia 3, sem tabela nem coluna nova (SC-010; `contracts/bloqueio-banco.md`). A conferência opcional usa as estruturas que já existem (`contracts/permissoes-e-emissao.md`, seção 6).
  - **Princípio da revisão por uma segunda pessoa:** a emissão sem conferência e a conferência pelo próprio autor foram decididas pelo responsável. A constituição não exige uma segunda pessoa, mas a emissão passa a mostrar literalmente quem conferiu, ou que não houve conferência (FR-015b).
  - **D5. Depois da troca obrigatória de senha:** padrão = entra direto.
  - **D6. Sugestões automáticas a partir do histórico:** fora desta spec. Exige spec própria, com a correspondência decidida por quem tem autoridade sobre o dado e teste contra amostra real. Fica só o painel de consulta, só leitura.
  - **D7. Nome oficial da DOF:** padrão = as telas usam o nome do modelo aprovado ("Declaração de Ocorrências Funcionais").
  - **D8. CPF nos resultados:** padrão = parcialmente mascarado (***.000.001-**). Completo, com máscara, só na ficha.
  - **D9. Pedido de cancelamento pelo coordenador:** padrão = fora desta spec. O cancelamento continua só para o admin e é pedido por fora do sistema.
  - **D10. Descartar rascunho:** padrão = fora desta spec, porque não há endpoint nem tela.
- **Testes:** as medições de cliques usam dados fictícios e a auditoria visual automatizada. O SC-009 depende de uma sessão com operadores reais, combinada com o responsável.
- **Plataforma:** os navegadores e resoluções são os já suportados (desktop, a partir de 1024 px). Uso em celular não faz parte.
