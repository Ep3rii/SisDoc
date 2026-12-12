# Feature Specification: Importação única da base de 18 tabelas do SIARH

**Feature Branch**: `003-importacao-base-18`

**Created**: 11/12/2026

**Status**: Draft

**Input**: User description: "Importação única da base de 18 tabelas do SIARH (dependência da fatia 13 da spec 002), conforme docs/DADOS_E_IMPORTACAO.md, docs/DADOS_SISDOC.md §6 (DI-1 a DI-11 e P1–P16), docs/BASE_FICTICIA.md e docs/ROADMAP.md frente E. Decisões tomadas: um só pacote com as 18 tabelas, todas entram (DI-1); adaptado ao núcleo atual por de-para versionado campo a campo numa tabela de correspondência aprovada, ampliando o núcleo onde não há destino (DI-2); matrícula NÚMERO-N = numfunc-numvinc e matrícula SIARH de 7 dígitos em matricula_2; erro rejeita a linha e o que depende dela com a causa raiz no relatório, o resto é gravado (DI-4); formatos óbvios normalizados com aviso; valores calculados que vêm prontos são gravados e recalculados, divergência vira ocorrência (DI-5); carga completa sem apagar (DI-6); canal ZIP pela tela em segundo plano e a futura API pelo mesmo caminho, em lotes, com progresso e cancelamento seguro (DI-8); ato_funcional.origem e documento_digitalizado (referência, sem imagens) entram (emenda 2.0.0 da constituição já aprovada); cargo efetivo no vínculo, comissão como período; historico_vinculo manda sobre atos/progressão/promoção. Volume: ~19,8 milhões de lançamentos financeiros (~4 milhões/ano), acima do limite atual de 500 mil linhas e 64 MB por tabela e da gravação tudo ou nada; o desfazer precisa caber em milhões de registros. Também entra a área Dados da spec 002 (US7, fatia 13): assistente de importação em 3 passos (enviar, conferir relatório, gravar), Importações realizadas e Atualização automática. Restrições: nenhuma regra ativa sem teste contra amostra real (constituição); a base fictícia é critério de aceite (base limpa: zero rejeições e só avisos conhecidos DIV-x; base suja: 100% dos 47.335 erros injetados detectados com cascatas atribuídas à causa raiz; reenvio do mesmo pacote sem mudanças); nada de dado pessoal fora do necessário; mudanças de esquema vão para a Produção só por recriar-banco com confirmação explícita; padrões adotados a confirmar (CPF chave única, chaves naturais compostas, tamanhos ampliados, correspondências de cod_vinculo, afastamento e férias) entram marcados para confirmação; pendências P1 (NÚMERO = numfunc), P5 (tabelas de correspondência da área) e P6 (código fixo por registro) ficam como dependências externas."

**Fonte detalhada**: [docs/DADOS_E_IMPORTACAO.md](../../docs/DADOS_E_IMPORTACAO.md), seção
"Importação única da base de 18 tabelas", na versão do commit `bf73d76e`. Ela reúne:

- o formato do pacote e as regras do pacote (P1 a P5, G1);
- a ordem de carga (passos 1 a 12);
- o de-para para o núcleo (DI-2) e o quadro de chaves;
- o cruzamento interno, etapas (a) a (f), com as regras G, K, N, C, R e X e o efeito de cada uma;
- o relatório, a gravação, o modo e o desfazer;
- o critério de aceite com a base fictícia.

O dicionário campo a campo das 18 tabelas está em
[docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md), seção 5. As decisões DI-1 a DI-11 e as
pendências P1 a P16 estão na seção 6 do mesmo documento.

Esta spec fixa **o que** a importação faz e **como se verifica**. O catálogo de regras
(códigos, condição e efeito), o quadro de chaves, a cascata e a ordem de carga da fonte
detalhada, nessa versão, fazem parte desta spec como contrato. O que a fonte marca como
"proposta" só vale quando esta spec o adota, com a marca "padrão, a confirmar". Mudança na
fonte depois dessa versão exige revisão desta spec.

**Marcas usadas no texto:**

- **(padrão, a confirmar)**: padrão adotado sem pergunta, que vale até o responsável
  confirmar ou mudar.
- **(pendência Pn)**: depende de resposta externa, listada em Assumptions.

## Clarifications

### Session 11/12/2026

- Q: Por quanto tempo o pacote recebido fica no servidor depois de a carga terminar? → A: É
  apagado ao fim da gravação ou do descarte da conferência (também se cancelada ou
  interrompida); a retomada exige enviar o pacote de novo (FR-067).
- Q: Qual chave decide que duas linhas são a mesma pessoa? → A: O CPF, com o `cod_pessoa`
  guardado e cruzado; discordância entre os dois é problema na linha (FR-011).
- Q: Quando o recalculado diverge do recebido, qual valor vai para DOF e DTC? → A: O
  recebido; a divergência é só aviso (FR-030).
- Q: Quem registra no SisDoc as correspondências e marcações aprovadas pela área? → A: O
  admin, com a referência da aprovação; não há perfil novo (FR-019).
- Q: O que acontece com o pacote atual de 6 tabelas e o pull atual? → A: Os dois são
  retirados; os dependentes aguardam a P9 (FR-055).
- Q: Qual meta de tempo e de disponibilidade vale para a carga completa? → A: Conferir em
  até 2 h, gravar e desfazer em até 4 h, com o SisDoc em uso (95% das buscas e fichas em até
  3 s); a carga pode rodar no expediente (SC-004, SC-005, SC-007).

## User Scenarios & Testing *(mandatory)*

Perfis:

- **admin**: envia o pacote, confere o relatório, grava, cancela e desfaz cargas, acompanha
  a atualização automática e registra as tabelas de correspondência e as marcações de evento
  aprovadas pela área (FR-015a da spec 002).
- **analista** e **coordenador**: não importam. Usam os dados gravados nas telas da spec 002.
- **área** (gestão de pessoas, folha, previdência): aprova as tabelas de correspondência e as
  marcações de evento. Não opera a importação; o admin registra o que ela aprovou, com a
  referência da aprovação (confirmado em 11/12/2026).

Termos de tela (glossário da spec 002, FR-033): cada tabela da base é uma **planilha**, cada
CSV um **arquivo**, e cada ocorrência um **problema** ou **aviso**.

### User Story 1 - Enviar o pacote e conferir o relatório sem gravar nada (Priority: P1)

O admin abre **Dados › Importar planilhas** e envia um ZIP com as 18 tabelas.

- O sistema reconhece cada arquivo pelo nome e mostra qual planilha reconheceu.
- O pacote é conferido inteiro: formato, chaves, integridade, coerência entre as tabelas e
  recálculo dos valores que vêm prontos.
- Cada linha é comparada com o banco: incluir, alterar, inalterada, divergente ou removida.
- O relatório mostra os totais por planilha e os problemas. Nada é gravado.
- A conferência roda em segundo plano. O admin pode fechar a tela e voltar depois.

**Why this priority**: É o primeiro passo de toda carga e a única forma de saber, antes de
gravar, o que vai mudar. Hoje a carga atual recusa os arquivos da base como vêm, e o volume
não cabe nos limites atuais.

**Independent Test**: Enviar a base fictícia limpa, num único ZIP, e conferir o relatório
sem gravar. Conferir que o banco não mudou e que os totais por planilha batem com as linhas
dos arquivos.

**Acceptance Scenarios**:

1. **Given** um ZIP com as 17 planilhas não financeiras e os 5 anos do financeiro, **When**
   o admin envia o pacote, **Then** vê cada arquivo com a planilha reconhecida e o andamento
   da conferência por planilha.
2. **Given** um ZIP com um arquivo de nome fora da lista, **When** o admin envia, **Then** o
   pacote inteiro é recusado com o motivo e o nome do arquivo, e nada é lido nem gravado
   (regra P1).
3. **Given** a conferência da base limpa terminou, **When** o admin abre o relatório,
   **Then** vê por planilha as linhas lidas, a incluir, a alterar, inalteradas, normalizadas,
   rejeitadas, com aviso, divergentes e removidas, e o banco continua igual.
4. **Given** a conferência está em andamento, **When** o admin fecha a tela e volta,
   **Then** encontra a mesma conferência, com o progresso atualizado.
5. **Given** o admin abre Importar planilhas, **When** vê o primeiro passo, **Then** encontra
   um cartão por grupo de planilhas, com os arquivos, as colunas obrigatórias e "Baixar
   modelo", e o modelo baixado traz só dados fictícios.
6. **Given** um envio sem manifesto e sem data de corte, ou com data de corte posterior à
   data do envio, **When** o admin envia, **Then** o pacote é recusado antes da leitura, com
   o motivo.

---

### User Story 2 - Entender cada problema pela causa raiz (Priority: P1)

No relatório, o admin vê cada problema com a planilha, o arquivo, a linha real, a regra, o
campo, o efeito e "O que fazer".

- Uma linha rejeitada que derruba outras aparece **uma vez**, com a contagem do que levou,
  por planilha.
- Cada linha da cascata aponta a causa raiz (planilha, linha e regra).
- Formatos normalizados aparecem como aviso, com o valor original e o normalizado, salvo em
  campo sensível (FR-065).
- Valores recalculados que não batem aparecem como aviso, com o esperado e o recebido.
- O admin filtra por planilha, regra e efeito, e baixa a lista completa em CSV.

**Why this priority**: Sem a causa raiz, um erro numa matrícula vira milhares de problemas
soltos. Na base suja, 40 erros na matrícula do vínculo deixam 10.186 linhas filhas órfãs.
A origem precisa saber o que corrigir.

**Independent Test**: Conferir a base suja e cruzar o relatório com a lista de erros
injetados: cada erro aparece pela regra do seu tipo, no campo certo, e toda outra marcação
aponta uma causa raiz ou é um aviso conhecido.

**Acceptance Scenarios**:

1. **Given** um vínculo rejeitado por matrícula do SIARH repetida, **When** o admin abre o
   relatório, **Then** vê o vínculo uma vez, com a contagem das linhas filhas que ele levou
   em cada planilha, e cada linha filha aponta esse vínculo como causa raiz.
2. **Given** uma data de início de férias `dd/mm/aaaa` válida, **When** o admin vê o
   relatório, **Then** a linha entra com a data no formato do dicionário, e o aviso mostra o
   valor original e o normalizado.
3. **Given** uma nota final recebida diferente da recalculada, **When** o admin vê o
   relatório, **Then** o aviso mostra o valor esperado e o recebido, e o recebido continua
   sendo o gravado.
4. **Given** problemas ou normalizações em campo sensível, como CPF, nome, endereço ou o
   valor de um lançamento, **When** o admin vê o relatório ou baixa o CSV, **Then** o valor
   aparece como "valor omitido" nos dois.
5. **Given** um recálculo cuja linha de entrada foi rejeitada, **When** o admin vê o aviso,
   **Then** lê que o valor não foi recalculado e qual é a causa raiz.

---

### User Story 3 - Gravar em segundo plano, com progresso, e cancelar com segurança (Priority: P1)

Depois de conferir, o admin escolhe **Gravar**. Um diálogo repete os totais. A gravação roda
em segundo plano e grava só o que passou.

- O progresso aparece por planilha e por lote.
- O admin pode fechar a tela. O sistema continua disponível para os demais perfis (SC-005).
- O admin pode **cancelar**. A carga para ao fim do lote em curso e fica **interrompida**. Os
  lotes já gravados continuam gravados e íntegros.
- Ao terminar, a carga fica **gravada**, com o relatório.

**Why this priority**: O volume (cerca de 19,8 milhões de lançamentos, 4 milhões por ano)
não cabe na gravação tudo ou nada. Sem lotes, progresso e cancelamento, uma carga de horas
trava o servidor, que também roda a Produção.

**Independent Test**: Gravar a base limpa inteira no servidor de teste com a mesma
configuração da Produção, medir o tempo, usar a busca e a ficha durante a gravação,
cancelar no meio de uma segunda carga e conferir que nenhum lote ficou pela metade.

**Acceptance Scenarios**:

1. **Given** uma conferência terminada, **When** o admin clica em Gravar, **Then** um
   diálogo mostra os totais a incluir, alterar, rejeitar e as removidas, e pede confirmação.
2. **Given** a gravação está em andamento, **When** um analista busca um servidor e abre a
   ficha, **Then** a tela responde dentro da meta do SC-005.
3. **Given** a gravação está no financeiro, **When** o admin cancela, **Then** a carga para
   ao fim do lote em curso, fica interrompida com quem cancelou e quando, e cada lote está
   gravado inteiro ou não gravado.
4. **Given** a conferência foi feita e outra carga foi gravada, interrompida ou desfeita
   depois dela, **When** o admin tenta gravar, **Then** o sistema pede uma nova conferência.
5. **Given** uma DOF emitida antes da carga, **When** a carga altera dados do vínculo dela,
   **Then** a DOF emitida e o registro da emissão continuam iguais.
6. **Given** uma carga gravando, **When** um analista prepara a DOF de um vínculo, **Then** a
   pré-conferência mostra o aviso de carga em andamento, sem bloquear.

---

### User Story 4 - Reenviar o mesmo pacote sem mudanças e retomar uma carga interrompida (Priority: P2)

O admin reenvia um pacote já gravado, ou o pacote de uma carga interrompida.

- Pacote já gravado: todas as linhas saem **inalteradas**, inclusive as normalizadas, e
  nenhuma carga nova é gravada. As ocorrências se repetem iguais.
- Carga interrompida: o mesmo pacote gera uma carga nova, ligada à interrompida, que
  completa o que faltou, sem duplicar o que já foi gravado.

**Why this priority**: A origem reenvia o pacote completo a cada vez (DI-6). Sem
idempotência, cada reenvio criaria registros repetidos e alterações falsas.

**Independent Test**: Gravar a base limpa, reenviá-la e conferir 100% de inalteradas. Cancelar
uma gravação no meio, reenviar o mesmo pacote e conferir que o resultado final é igual ao de
uma gravação sem interrupção.

**Acceptance Scenarios**:

1. **Given** a base limpa gravada, **When** o admin reenvia o mesmo ZIP, **Then** o relatório
   mostra 100% de inalteradas e nenhuma carga nova é gravada.
2. **Given** uma carga interrompida no financeiro de 2023, **When** o admin reenvia o mesmo
   pacote e grava, **Then** uma carga nova, ligada à interrompida, grava só o que faltou, e as
   contagens finais batem com as de uma gravação sem interrupção.
3. **Given** a carga de retomada gravada, **When** o admin tenta desfazer a interrompida,
   **Then** o desfazer é recusado e a tela indica a carga de retomada, a desfazer antes.
4. **Given** um afastamento gravado com o número do ato vazio, **When** o reenvio traz o mesmo
   afastamento com o número do ato preenchido, **Then** a linha sai como alteração, com
   aviso, e não como inclusão.

---

### User Story 5 - Desfazer uma carga grande (Priority: P2)

O admin escolhe **Desfazer** numa carga gravada ou interrompida, informa o motivo e
confirma.

- Os registros que a carga incluiu são removidos. Os que ela alterou voltam ao estado
  anterior.
- O desfazer roda em segundo plano, com progresso, e desfaz a carga inicial da base limpa
  inteira (SC-007).
- É recusado, com a lista do conflito, quando uma carga posterior ainda gravada alterou os
  mesmos registros, ou quando documentos dependem de dados incluídos pela carga.

**Why this priority**: É a rede de segurança de uma carga errada. O desfazer atual não
comporta milhões de registros.

**Independent Test**: Gravar a base limpa num banco de teste, desfazer e conferir que o
banco voltou ao estado anterior, com contagens e conteúdo idênticos.

**Acceptance Scenarios**:

1. **Given** a carga inicial da base limpa gravada, **When** o admin a desfaz, **Then** o
   banco volta ao estado anterior à carga, e a carga fica desfeita, com quem, quando e o
   motivo.
2. **Given** uma DOF emitida ou em rascunho com dados incluídos pela carga, **When** o admin
   tenta desfazer, **Then** o desfazer é recusado e a tela mostra o motivo.
3. **Given** duas cargas gravadas que alteraram o mesmo vínculo, **When** o admin tenta
   desfazer a mais antiga, **Then** o desfazer é recusado e a tela indica a carga a desfazer
   antes.

---

### User Story 6 - Guardar os dados que hoje não têm destino (Priority: P2)

Todas as 18 tabelas entram (DI-1). O que cabe no núcleo atual vai para ele, por um de-para
versionado campo a campo. O que não cabe amplia o núcleo (DI-2):

- dados novos da pessoa, do vínculo e dos históricos;
- catálogo de eventos da folha e lançamentos da folha;
- atos funcionais, com a origem como veio (DI-7);
- referências de dossiê, sem as imagens (DI-7);
- avaliação e carreira: estágio, avaliações, fatores, progressões, promoções, capacitações e
  comissão de desenvolvimento.

O histórico funcional recebe fatos só de `historico_vinculo`, `ferias` e
`afastamento_licenca`. Atos, progressões e promoções ficam nas próprias tabelas e são
cruzados com o histórico. Nenhum fato é contado duas vezes (DI-10).

**Why this priority**: Sem o núcleo ampliado, 125 dos 214 campos da base se perdem, e as
frentes de folha (A), dossiês (C) e avaliação e carreira (I) não têm dados.

**Independent Test**: Gravar a base limpa e conferir, por planilha, que o número de
registros gravados bate com o de linhas recebidas (menos as rejeitadas), e que cada campo do
dicionário está gravado e consultável ou marcado como "só cruzamento".

**Acceptance Scenarios**:

1. **Given** a base limpa gravada, **When** o admin consulta os totais da carga, **Then** cada
   uma das 18 planilhas aparece com o número de registros gravados.
2. **Given** um efetivo com nomeação e exoneração em comissão em `historico_vinculo`, **When**
   a carga é gravada, **Then** o vínculo mostra o cargo efetivo e o histórico financeiro
   ganha um período de comissão com início e fim (DI-9).
3. **Given** um comissionado puro (`cod_vinculo` 4) com períodos em `historico_cargo`,
   **When** a carga é gravada, **Then** o histórico financeiro ganha um período de salário e
   um período de comissão para cada período recebido (padrão, a confirmar).
4. **Given** uma progressão concedida e a linha correspondente em `historico_vinculo`,
   **When** a carga é gravada, **Then** o histórico funcional tem um único registro desse
   fato.
5. **Given** um ato com origem DOSSIÊ FÍSICO, **When** a carga é gravada, **Then** o ato
   guarda a origem como veio e aponta a referência da página, sem imagem.

---

### User Story 7 - Acompanhar as importações realizadas e as pendências da área (Priority: P2)

Em **Dados › Importações realizadas**, o admin vê cada carga com canal, situação,
responsável, data, totais e problemas na própria linha.

- Abre o relatório completo de uma carga e baixa as ocorrências em CSV.
- Vê as pendências para a área: códigos sem correspondência aprovada (tipo de afastamento,
  situação das férias, tipo de vínculo, tipo de movimento) e eventos novos sem marcação.
- Registra uma nova versão de tabela de correspondência aprovada pela área, ou as marcações
  de um evento, com a referência da aprovação e o registro de quem e quando.
- Desfaz uma carga, com motivo (US5).

**Why this priority**: As linhas rejeitadas por falta de correspondência só entram depois que
a área decide. O admin precisa ver o que falta e para quem.

**Independent Test**: Gravar a base limpa com um código de afastamento sem correspondência,
ver a pendência, registrar a correspondência, reenviar e conferir que as linhas entram.
Contar os cliques: no máximo 5 para importar e 2 para ver os problemas (spec 002, US7).

**Acceptance Scenarios**:

1. **Given** cargas gravadas, interrompidas e desfeitas, **When** o admin abre Importações
   realizadas, **Then** vê cada uma com situação, totais e problemas, e o botão Desfazer só
   onde o desfazer é possível.
2. **Given** a primeira carga com 28 eventos sem marcação, **When** o admin abre as
   pendências, **Then** vê os 28 eventos, e marcar um deles registra a referência da
   aprovação, quem marcou e quando.
3. **Given** um `tipo_afastamento` sem correspondência aprovada, **When** a carga é
   conferida, **Then** as linhas desse tipo são rejeitadas, e a pendência aparece para a área
   com o código e a contagem.
4. **Given** a área aprovou uma nova versão da correspondência de afastamento, **When** o
   admin a registra com a referência da aprovação, **Then** a versão fica com quem registrou
   e quando, e a próxima conferência usa essa versão.
5. **Given** uma carga gravada, **When** o admin abre os detalhes dela, **Then** vê canal,
   modo, responsável, data de corte, resumo criptográfico do pacote e as versões do de-para,
   do catálogo de regras e das tabelas de correspondência.
6. **Given** um analista ou coordenador, **When** tenta abrir a área Dados ou chamar
   qualquer ação de importação, **Then** o acesso é recusado.

---

### User Story 8 - Atualização automática pelo mesmo caminho (Priority: P3)

A futura API do SIARH entrega as mesmas 18 tabelas, com os mesmos nomes de tabela e de
campo. Cada execução passa pela mesma conferência, gera o mesmo relatório e vira uma carga
do canal `api`, com gravação em lotes e desfazer.

- **Dados › Atualização automática** mostra a situação em frases e o botão "Atualizar
  agora".
- Execução sem mudanças e sem ocorrências não grava carga.
- Falhas repetidas suspendem as tentativas e avisam o admin, como hoje.

**Why this priority**: A API do SIARH ainda não existe. O caminho precisa estar pronto, mas o
uso real depende dela.

**Independent Test**: Servir a base limpa por uma API simulada com o contrato das 18 tabelas
e conferir que o relatório e a carga são iguais aos do mesmo pacote enviado por ZIP.

**Acceptance Scenarios**:

1. **Given** a API simulada entrega a base limpa, **When** a atualização automática roda,
   **Then** o relatório é igual ao do ZIP e a carga fica registrada como canal `api`.
2. **Given** a atualização automática não está configurada, **When** o admin abre a área,
   **Then** vê uma frase explicativa e o link "Importar planilhas"; a instrução técnica fica
   recolhida em "Para a equipe de TI".
3. **Given** uma carga por ZIP está conferindo, gravando ou desfazendo, **When** chega a hora
   da atualização automática, **Then** ela não começa e fica para o próximo horário, com o
   motivo na situação.

---

### Edge Cases

- **Pacote incompleto:** falta uma planilha não financeira, ou não há nenhum ano do
  financeiro: o pacote é recusado inteiro, com o nome do que faltou (P2). Até a decisão da
  P16, o pacote sem todos os anos do financeiro que já existem no banco também é recusado
  (P2).
- **Mesma planilha ou mesmo ano duas vezes**, inclusive em pastas diferentes do ZIP: o pacote
  é recusado (P3).
- **Arquivo vazio, sem cabeçalho ou fora de UTF-8:** o pacote é recusado (P4).
- **ZIP corrompido, protegido por senha ou com taxa de compressão anômala:** o pacote é
  recusado antes de ler as linhas, com o motivo.
- **Manifesto presente e diferente dos arquivos** (linhas ou resumo criptográfico): o pacote
  é recusado (P5). Sem manifesto, o admin informa a data de corte no envio.
- **Data de corte ausente, inválida ou posterior à data do envio:** o pacote é recusado antes
  da leitura.
- **Coluna do dicionário ausente do cabeçalho:** o pacote é recusado (G1). **Coluna a
  mais:** aviso, e a coluna é ignorada (G2).
- **Linha com número de campos diferente do cabeçalho:** a linha é rejeitada (G3).
- **Linha copiada exatamente:** a cópia é rejeitada e a primeira entra (G4). **Chave
  repetida em linhas diferentes:** as duas são rejeitadas, porque não dá para saber qual está
  certa (K17).
- **Órfãos:** filho sem vínculo, membro da comissão de desenvolvimento sem vínculo, fator sem
  avaliação, lançamento sem evento: rejeitado, com a causa raiz quando o pai foi rejeitado
  (K10, K12 a K15). Avaliador, documento e conferente inexistentes viram aviso, e o valor
  recebido fica gravado (K11, K16, K22).
- **Matrícula ambígua:** `numfunc` com mais de um CPF, CPF com mais de um `numfunc`,
  `numfunc` + `numvinc` repetido ou `numfunc` vazio: as linhas envolvidas são rejeitadas, com
  a cascata (K19 a K21). Matrícula do SIARH fora do formato de 7 dígitos: aviso (K7).
- **Matrícula que já pertence a outra pessoa no banco:** divergente; a linha e a cascata não
  são gravadas.
- **Mesma pessoa com dois `cod_pessoa`, ou o contrário:** as duas linhas são rejeitadas
  (K4, K5) (padrão, a confirmar).
- **Afastamento cujo número do ato era vazio e passa a vir preenchido:** com chave natural, a
  chave muda. O sistema trata como o mesmo afastamento (alteração), com aviso, quando há
  exatamente um registro no banco que difere só nesse campo antes vazio; havendo mais de um,
  a linha fica divergente. O mesmo fato nunca entra duas vezes (padrão, a confirmar; pendência
  P6).
- **Divergência de recálculo:** aviso com o esperado e o recebido; o recebido é gravado.
- **Cancelamento no meio:** a carga para ao fim do lote em curso e fica interrompida.
  Cancelar a conferência descarta a conferência; nada foi gravado.
- **Queda do serviço ou falta de espaço em disco no meio da gravação:** a carga fica
  interrompida, com o último lote completo. Nenhum lote fica pela metade.
- **Carga concorrente:** nunca há duas cargas conferindo, gravando ou desfazendo ao mesmo
  tempo. Um envio novo nesse período é recusado com a situação da carga em andamento; a
  atualização automática fica para o próximo horário.
- **Banco mudou depois da conferência** (outra carga gravada, interrompida ou desfeita):
  gravar exige conferir de novo.
- **Pacote diferente sobre uma carga interrompida:** é conferido como uma carga completa
  comum, contra o banco como está, inclusive com os lotes que a interrompida gravou.
- **Reenvio:** o mesmo pacote não inclui nem altera nada e não grava carga nova.
- **Registro do banco que não veio no pacote:** vira `removida`, sem apagar. Registro cuja
  linha veio mas foi rejeitada ou divergente fica como está, sem `removida`.
- **Linha que falta porque foi rejeitada:** uma regra de coerência ou de recálculo não marca
  a falta de uma linha que foi rejeitada no mesmo pacote; aponta a causa raiz. Critério: existe
  linha rejeitada da mesma matrícula (ou do mesmo `id_avaliacao`) na tabela da linha que falta.
- **Volume acima dos limites** (FR-007): o tamanho descompactado é conferido antes de ler; o
  limite de linhas recusa o pacote assim que é excedido. Nos dois casos, nada é gravado.
- **Pacote entregue em vários ZIPs** (como a base fictícia, em 7): não é aceito como uma
  carga; o admin envia um único ZIP com as 18 tabelas.
- **Vínculo sem órgão depois da carga:** a base não traz órgão, órgão de vinculação nem
  setor. A pré-conferência da DOF desses vínculos fica bloqueada até a origem ou um ajuste
  na declaração (pendência de lotação).

## Requirements *(mandatory)*

### Functional Requirements

#### Pacote e formato

- **FR-001**: A importação da base MUST receber **um único pacote** com as 18 tabelas: as 17
  não financeiras e o financeiro em um arquivo por ano (DI-1). Todas entram.
- **FR-002**: O pacote MUST ser um ZIP com um CSV por tabela, reconhecido pelo nome do
  arquivo (`<tabela>.csv` e `lancamento_financeiro_<aaaa>.csv`), mesmo dentro de pasta.
  Arquivos que começam com ponto e a pasta `__MACOSX/` MUST ser ignorados.
- **FR-003**: O CSV MUST seguir o formato da fonte detalhada: UTF-8 com ou sem BOM, separador
  `;`, fim de linha LF ou CRLF, cabeçalho com os nomes do dicionário na ordem dele, aspas
  opcionais no padrão RFC 4180, datas `aaaa-mm-dd`, decimais com ponto, sim/não como `SIM` e
  `NÃO`, vazio como sem informação. Os campos MUST ser lidos pelo nome; ordem diferente da do
  dicionário MUST NOT recusar o pacote, porque só a coluna ausente recusa (G1) e a coluna a
  mais gera aviso (G2) (padrão, a confirmar).
- **FR-004**: O pacote inteiro MUST ser recusado, sem gravar nada, nas regras P1 a P5 e G1,
  e quando o ZIP está corrompido, protegido por senha ou com taxa de compressão anômala, com
  o motivo e o arquivo. Até a decisão da pendência P16, a regra P2 MUST recusar também o
  pacote sem todos os anos do financeiro que já existem no banco.
- **FR-005**: A data de corte MUST ser parâmetro da carga, nunca constante: vem do manifesto,
  quando houver, ou é informada pelo admin no envio. Ela MUST ser obrigatória, válida e não
  posterior à data do envio; sem isso, o pacote MUST ser recusado antes da leitura. Ela fica
  registrada na carga.
- **FR-006**: O manifesto MUST ser opcional enquanto a origem não o fornecer (pendência P11).
  Quando presente, MUST ser conferido contra os arquivos (P5).
- **FR-007**: A importação MUST aceitar pelo menos o volume da base fictícia limpa com folga
  de duas vezes: pacote de até 3 GB descompactado e até 10 milhões de linhas por arquivo
  (padrão, a confirmar; pendência P11). Os limites atuais (500 mil linhas e 64 MB por tabela,
  256 MB descompactados) não valem para este pacote. O tamanho descompactado MUST ser
  conferido antes de ler as linhas. O limite de linhas MUST recusar o pacote assim que for
  excedido, com o limite indicado e sem gravar nada.

#### De-para e núcleo ampliado

- **FR-008**: Cada campo das 18 tabelas MUST ser gravado e consultável, ou marcado no de-para
  como "só cruzamento" (lido e conferido, não gravado). O de-para MUST ser versionado, e cada
  carga MUST registrar a versão usada (DI-2).
- **FR-009**: Os dados sem destino no núcleo atual MUST ser guardados (DI-2): campos novos da
  pessoa, do vínculo e dos históricos, catálogo de eventos, lançamentos da folha, atos,
  referências de dossiê e avaliação e carreira. Os dados que já têm destino MUST continuar
  nele.
- **FR-010**: A matrícula do núcleo MUST ser `numfunc`, e o número do vínculo, `numvinc`
  (`NÚMERO-N`; DI-3; pendência P1). A matrícula do SIARH (7 dígitos) MUST ser guardada,
  única e buscável. Como quem tem dois vínculos tem duas matrículas do SIARH para o mesmo
  `numfunc`, ela MUST ser guardada por vínculo e mostrada como matrícula 2 (proposta da P2,
  adotada; padrão, a confirmar).
- **FR-011**: A pessoa MUST ser identificada pelo CPF. O `cod_pessoa` MUST ser guardado e
  cruzado com o CPF (K4, K5, K8, K9); quando os dois discordam, a linha fica com problema
  (confirmado em 11/12/2026).
- **FR-012**: O vínculo MUST mostrar o cargo efetivo (DI-9). Os períodos de
  `historico_cargo` MUST entrar como períodos de salário no histórico financeiro, e a classe
  do período aberto MUST ser a classe do vínculo. O cargo em comissão MUST entrar como
  período de comissão no histórico financeiro:
  - nos efetivos e estabilizados (`cod_vinculo` 1 e 2), a partir da nomeação e da exoneração
    em `historico_vinculo`;
  - nos comissionados puros (`cod_vinculo` 4), a partir dos próprios períodos em
    `historico_cargo` (tabela `TAB-CC`) (padrão, a confirmar).

  Nomeação sem exoneração em vínculo desligado MUST gerar período sem fim, com aviso, até a
  decisão da pendência P14.
- **FR-013**: Só `historico_vinculo`, `ferias` e `afastamento_licenca` MUST gerar registros
  no histórico funcional. `historico_vinculo` manda. Atos, progressões e promoções MUST ficar
  nas próprias tabelas e ser cruzados com o histórico (C7, C8). Nenhum fato MUST ser contado
  duas vezes (DI-10).
- **FR-014**: Regime jurídico e tipo de vínculo (a partir de `cod_vinculo`), tipo do
  histórico (a partir de `tipo_afastamento`) e situação das férias (a partir de `status`)
  MUST vir só de tabelas de correspondência aprovadas pela área, sem suposição (padrão, a
  confirmar; X3 a X5). O tipo do histórico a partir de `tipo_mudanca` MUST vir da tabela de
  correspondência aprovada do de-para (DI-2; X6). Todas dependem da pendência P5. Código sem
  correspondência MUST rejeitar a linha e abrir pendência para a área.
- **FR-015**: Os valores de `tipo` do histórico funcional e financeiro MUST continuar os
  atuais. Se uma tabela de correspondência aprovada exigir tipo novo, ele MUST entrar por
  revisão desta spec (restrição de modelagem da constituição).
- **FR-016**: Os valores de `nivel`, `referencia` e `situacao` da base MUST ser gravados sem
  corte (G13) (padrão, a confirmar).
- **FR-017**: `ato_funcional.origem` MUST ser gravado como veio (SIARH, DOSSIÊ FÍSICO,
  CADASTRO MANUAL), sem uso em cálculo (DI-7; princípio I).
- **FR-018**: `documento_digitalizado` MUST ser gravado só como referência: caminho, página,
  tipo, situação e conferência do OCR, sem a imagem (DI-7; princípio VI). O `texto_ocr` MUST
  ser lido e não gravado até a decisão da pendência P4 (padrão, a confirmar: recomendação de
  não importar).
- **FR-019**: O sistema MUST gravar o código, o nome e o tipo de cada evento recebido. Evento
  sem esses campos MUST rejeitar a linha (G5). As marcações `base_ipam`, `base_inss`,
  `usar_em_dof` e `usar_em_dtc` MUST ser mantidas no SisDoc, registradas pelo admin com a
  referência da aprovação da área, quem mudou e quando. Marcação do pacote diferente da do
  SisDoc MUST gerar aviso, e vale a do SisDoc (DI-11; X1, X2).
- **FR-020**: A chave de cada tabela MUST ser a do quadro de chaves da fonte detalhada. Onde
  a base não traz `id`, MUST valer a chave natural composta (padrão, a confirmar; pendência
  P6). Registros de tabelas de origem diferentes que vão para o mesmo histórico MUST NOT
  colidir (por exemplo, `ferias.movi_id` e `ato_funcional.id_ato` com o mesmo número).
- **FR-021**: Quando uma linha difere de exatamente um registro do banco só num componente da
  chave natural que estava vazio no banco e agora veio preenchido (como o número do ato no
  afastamento), MUST ser tratada como alteração desse registro, com aviso. Com mais de um
  candidato, MUST ficar divergente (padrão, a confirmar).

#### Cruzamento interno

- **FR-022**: Antes de gravar, o pacote inteiro MUST passar pelo cruzamento interno, nas seis
  etapas da fonte detalhada, nesta ordem: (a) cada linha; (b) chaves e duplicidade; (c)
  integridade entre tabelas; (d) coerência entre tabelas; (e) recálculo dos valores que vêm
  prontos; (f) o que fica para a área. Cada etapa MUST avaliar só o que passou pelas
  anteriores.
- **FR-023**: As regras de formato MUST valer para todo campo preenchido, obrigatório ou não.
- **FR-024**: A normalização MUST se limitar à lista fechada: data `dd/mm/aaaa` (G6),
  decimal com vírgula nos padrões aceitos (G8), espaços nas pontas (G10), codificação
  recuperável sem resíduo (G11a), CPF com máscara (K1), CPF sem os zeros à esquerda quando o
  dígito verificador confere (K2) e `cod_pessoa` com zero à esquerda (K8a). Toda
  normalização MUST gerar ocorrência `normalizada` com o valor original e o normalizado
  (DI-4; princípio II), respeitando FR-065. O que não se converte com segurança MUST ser
  rejeitado.
- **FR-025**: O sistema MUST NOT corrigir, completar nem deduzir conteúdo, nem gravar vazio no
  lugar de um valor recebido. Campo opcional com valor ilegível MUST rejeitar a linha.
- **FR-026**: Campo obrigatório vazio MUST rejeitar a linha (G5). Na pessoa, os obrigatórios
  com preenchimento parcial na origem (G5a) MUST rejeitar até a decisão da pendência P15.
- **FR-027**: Uma linha rejeitada ou divergente MUST levar junto tudo o que depende dela
  (cascata da fonte detalhada), e cada linha da cascata MUST apontar a causa raiz: planilha,
  linha e regra (DI-4).
- **FR-028**: Avaliador, documento e conferente inexistentes MUST gerar aviso, sem cascata, e
  o valor recebido MUST ser gravado como referência pendente (K11, K16, K22).
- **FR-029**: As regras de coerência entre tabelas (C1 a C18) MUST gerar aviso: a linha entra
  e a divergência fica para conferência. Elas MUST NOT marcar a falta de uma linha que foi
  rejeitada ou ficou divergente no mesmo pacote; nesse caso, apontam a causa raiz. A falta é
  atribuída quando existe linha rejeitada ou divergente da mesma matrícula (ou do mesmo
  `id_avaliacao`) na tabela da linha que falta.
- **FR-030**: Os valores calculados recebidos prontos (R1 a R7, N20, N23) MUST ser gravados
  como recebidos, identificados como valor da origem, e recalculados pelas fórmulas da fonte
  detalhada. Diferença MUST gerar aviso com o esperado e o recebido. O SisDoc MUST NOT trocar
  o recebido pelo recalculado (DI-5; princípio III). O documento que usar esses valores MUST
  usar o recebido; o recalculado só aparece na ocorrência (confirmado em 11/12/2026). Quando uma
  linha de entrada foi rejeitada, o aviso MUST dizer que o valor não foi recalculado e
  apontar a causa raiz. N20 e N23 usam só a própria linha e MUST rodar em toda linha que
  passou na etapa de formato, inclusive nas rejeitadas em cascata. R6 e R7 MUST comparar o
  recebido e o recalculado arredondados para 2 casas.
- **FR-031**: As fórmulas das médias de progressão e promoção (R6, R7) MUST ficar marcadas
  como proposta até a decisão da pendência P7. A conferência do IPAM (N37) MUST rodar só com a
  marcação `base_ipam` aprovada e fica fora do critério de aceite (padrão, a confirmar).
- **FR-032**: O catálogo de regras (códigos, condição e efeito) MUST ser versionado, e cada
  carga MUST registrar a versão usada.

#### Comparação com o banco e modo

- **FR-033**: Cada linha que passou MUST ser comparada com o banco pela chave da tabela,
  depois da normalização, e virar incluir, alterar (a origem prevalece), inalterada ou
  divergente.
- **FR-034**: A carga MUST ser **completa, sem apagar** (DI-6). Registro do banco cuja chave
  não aparece em nenhuma linha do pacote MUST virar ocorrência `removida`, e nada é apagado.
  Registro cuja linha veio mas foi rejeitada ou divergente MUST ficar como está, sem
  `removida`. O pacote com só parte dos anos do financeiro é recusado até a decisão da P16
  (FR-004). As tabelas que a base não traz (como os dependentes) dependem também da P16; sem
  a decisão, vale a regra geral.
- **FR-035**: Conflito com o banco (matrícula de outra pessoa, `id` de outro vínculo) MUST
  gerar ocorrência `divergente`. A linha e a cascata MUST NOT ser gravadas.

#### Relatório

- **FR-036**: O relatório MUST mostrar, por planilha: linhas lidas, normalizadas, rejeitadas
  (diretas e em cascata), com aviso, a incluir, a alterar, inalteradas, divergentes e
  removidas.
- **FR-037**: O relatório MUST mostrar a contagem por regra, com o efeito, e cada causa raiz
  **uma vez**, com a contagem da cascata por planilha.
- **FR-038**: Cada ocorrência MUST trazer planilha, arquivo, linha (cabeçalho = linha 1),
  regra, campo, efeito, "O que fazer" e, quando for o caso, a causa raiz. Na normalização, o
  valor original e o normalizado; no recálculo, o esperado e o recebido. Em campo sensível
  (FR-065), os valores MUST aparecer como "valor omitido".
- **FR-039**: A tela MUST filtrar as ocorrências por planilha, regra e efeito, e a lista
  completa MUST poder ser baixada em CSV. O resumo MUST vir em frases (spec 002, US7).
- **FR-040**: O relatório MUST ficar guardado na carga, com todas as ocorrências, e MUST
  poder ser reaberto depois.

#### Gravação, cancelamento e desfazer

- **FR-041**: A gravação MUST começar só depois de o pacote inteiro ser conferido, e só com o
  resultado de uma conferência do mesmo pacote, sem nenhuma carga gravada, interrompida ou
  desfeita depois dela. Ela MUST pedir confirmação num diálogo com os totais (spec 002,
  FR-031).
- **FR-042**: A gravação MUST rodar em segundo plano, por tabela, na ordem de carga da fonte
  detalhada, em lotes. Cada lote MUST ser gravado inteiro ou não ser gravado.
- **FR-043**: A carga MUST mostrar a situação (conferindo, conferida, gravando, gravada,
  interrompida, desfazendo, desfeita) e o progresso por planilha e por lote, atualizado
  enquanto roda (SC-009).
- **FR-044**: O admin MUST poder cancelar a conferência ou a gravação. Cancelar a gravação
  MUST parar ao fim do lote em curso e deixar a carga interrompida, com quem cancelou e
  quando. A parada do serviço ou a falta de espaço em disco no meio MUST ter o mesmo efeito.
- **FR-045**: Reenviar o mesmo pacote MUST NOT incluir nem alterar nada: todas as linhas saem
  inalteradas, inclusive as normalizadas, nenhuma carga nova é gravada e as ocorrências se
  repetem iguais. Numa carga interrompida, reenviar o mesmo pacote MUST gerar uma carga nova,
  ligada à interrompida, que completa o que faltou. As duas MUST ser desfeitas na ordem
  inversa: primeiro a de retomada.
- **FR-046**: MUST NOT haver duas cargas (arquivo, API ou desfazer) conferindo, gravando ou
  desfazendo ao mesmo tempo. Um envio novo nesse período MUST ser recusado com a situação da
  carga em andamento; a atualização automática MUST ficar para o próximo horário.
- **FR-047**: Uma carga gravada ou interrompida MUST poder ser desfeita, com motivo: os
  registros incluídos são removidos e os alterados voltam ao estado anterior. O desfazer MUST
  rodar em segundo plano, mostrar progresso e desfazer a carga inicial da base limpa inteira
  dentro da meta do SC-007.
- **FR-048**: O desfazer MUST ser recusado, com a lista do conflito, quando uma carga
  posterior ainda gravada alterou os mesmos registros, ou quando documentos emitidos ou em
  rascunho (DOF e DTC) usam dados incluídos pela carga.
- **FR-049**: Uma carga MUST NOT alterar documento já emitido nem o registro da emissão.
  Nenhuma carga apaga registro que não incluiu.
- **FR-050**: Enquanto uma carga está gravando ou interrompida, a preparação e a emissão de
  DOF e DTC MUST seguir normais. A pré-conferência MUST mostrar o aviso de carga em andamento
  ou interrompida, sem bloquear, como o aviso de idade dos dados da fonte detalhada (padrão, a
  confirmar).
- **FR-051**: Durante a conferência, a gravação e o desfazer, o sistema MUST continuar
  disponível para todos os perfis, dentro da meta do SC-005.

#### Canais: tela e API

- **FR-052**: A tela e a API MUST usar o mesmo caminho: mesma conferência, mesmo relatório,
  mesmo tipo de carga, mesma gravação e mesmo desfazer (DI-8). A carga MUST registrar o canal
  (`arquivo` ou `api`).
- **FR-053**: O canal `api` MUST receber as mesmas 18 tabelas, com os mesmos nomes de tabela e
  de campo. Enquanto a API do SIARH não existir, o contrato MUST ser definido pelo SisDoc e
  testado com uma API simulada. O contrato atual do pull (um pacote por pessoa, com 6
  tabelas) MUST ser substituído.
- **FR-054**: A atualização automática MUST manter o que já existe para o pull: agenda
  configurável, execução manual pelo admin, repetições, suspensão depois de falhas seguidas,
  aviso de dados possivelmente desatualizados e situação para todos os perfis. Execução sem
  mudanças e sem ocorrências MUST NOT gravar carga.
- **FR-055**: Depois desta spec, o pacote atual de 6 tabelas (canal arquivo) MUST ser retirado
  junto com o pull atual, porque a importação é única (DI-1; ROADMAP frente E). Os
  dependentes, que a base não traz, aguardam a pendência P9; até lá, nenhum documento exige o
  bloco do dependente (confirmado em 11/12/2026).

#### Área Dados (spec 002, US7)

- **FR-056**: **Importar planilhas** MUST ser um assistente em três passos: Arquivo, Conferir
  e Gravar. Ele MUST mostrar um cartão por grupo de planilhas (cadastro e vínculo; histórico
  funcional e referências de dossiê; ficha financeira; avaliação e carreira), com os arquivos,
  as colunas obrigatórias e "Baixar modelo". Os grupos organizam a tela e o relatório; o
  pacote é um só.
- **FR-057**: Os modelos para baixar MUST ter só dados fictícios.
- **FR-058**: **Importações realizadas** MUST listar as cargas dos dois canais, com situação,
  totais e problemas na própria linha, o relatório completo e "Desfazer" só onde é possível.
  Ela MUST mostrar as pendências para a área: códigos sem correspondência e eventos sem
  marcação, com a contagem de linhas afetadas.
- **FR-059**: O admin MUST poder registrar uma nova versão de tabela de correspondência
  aprovada pela área, com a referência da aprovação, quem registrou e quando. A versão usada
  MUST ficar registrada em cada carga.
- **FR-060**: **Atualização automática** MUST mostrar a situação em frases e "Atualizar
  agora". Sem configuração, MUST mostrar a frase explicativa e o link "Importar planilhas",
  com a instrução técnica recolhida.
- **FR-061**: Os textos MUST seguir o glossário da spec 002 (FR-033).

#### Permissões e auditoria

- **FR-062**: Só o admin MUST enviar, conferir, gravar, cancelar e desfazer cargas, ver as
  ocorrências, registrar correspondências e marcar eventos (spec 002, FR-015a). Os demais
  perfis MUST ser recusados.
- **FR-063**: Envio, conferência, gravação, cancelamento, desfazer, consulta das ocorrências,
  download do CSV, registro de correspondência e marcação de evento MUST ser auditados, sem
  dado pessoal.
- **FR-064**: Cada carga MUST registrar canal, modo, responsável, data de corte, resumo
  criptográfico do pacote, versões do de-para, do catálogo de regras e das tabelas de
  correspondência, a carga interrompida que ela retoma, contagens e situação.

#### Privacidade

- **FR-065**: Nenhuma ocorrência, tela, CSV, log ou registro de auditoria MUST mostrar dado
  de campo sensível em claro. Campo sensível é:
  - todo dado pessoal do princípio VII (CPF, RG, título de eleitor, PIS/PASEP, dados
    bancários, endereço e dependentes);
  - nome, nome da mãe e do pai e data de nascimento;
  - valores financeiros (salário e valor de lançamento).

  Nesses campos, a ocorrência MUST mostrar "valor omitido". O valor original MUST ficar
  guardado com a mesma proteção dos dados pessoais do núcleo, legível só nas telas que
  precisam dele (princípio VII). Os demais valores (datas fora da pessoa, notas, dias,
  códigos e conceitos) podem aparecer na ocorrência.
- **FR-066**: Os campos sensíveis novos do núcleo ampliado MUST ter a mesma proteção e a mesma
  forma de busca dos campos sensíveis atuais.
- **FR-067**: O pacote recebido MUST ser guardado só no servidor, fora do repositório, e MUST
  ser apagado ao fim da gravação ou do descarte da conferência, inclusive quando a carga é
  cancelada ou interrompida. Para retomar ou reenviar, o admin envia o pacote de novo; a
  auditoria guarda só o relatório e o resumo criptográfico do pacote.

#### Ativação das regras

- **FR-068**: A importação da base MUST NOT ser liberada na Produção antes de cada regra do
  catálogo ser testada contra uma amostra real, com o resultado registrado (constituição,
  gates). A base fictícia não substitui esse teste. Regra que falhar no teste MUST voltar
  para revisão desta spec.

### Key Entities

- **Pacote**: o ZIP enviado pela tela, ou o conjunto entregue pela API, com as 18 tabelas,
  a data de corte e, quando houver, o manifesto. Identificado pelo resumo criptográfico.
- **Manifesto**: versão do layout, data de corte e, por arquivo, linhas e resumo
  criptográfico. Opcional até a origem fornecer (P11).
- **Tabela de origem (planilha)**: uma das 18 tabelas do pacote, com os campos do
  dicionário. O financeiro tem um arquivo por ano.
- **Carga**: uma conferência e, se gravada, a gravação de um pacote. Tem canal, modo,
  responsável, data de corte, versões usadas, situação, progresso, contagens e relatório. A
  carga de retomada aponta a carga interrompida que completa.
- **Lote**: parte de uma tabela gravada de uma vez, inteira ou não gravada.
- **Ocorrência**: o que a conferência marcou numa linha: normalizada, rejeitada, aviso,
  divergente ou removida. Tem planilha, arquivo, linha, regra, campo, efeito e, quando for o
  caso, causa raiz, valor original e normalizado, ou esperado e recebido.
- **Causa raiz**: a linha e a regra que levaram outras linhas junto. Agrupa a cascata no
  relatório.
- **Regra**: um item do catálogo (P, G, K, N, C, R, X), com condição e efeito. O catálogo é
  versionado.
- **De-para**: correspondência campo a campo das 18 tabelas com o núcleo, versionada.
- **Tabela de correspondência**: código da origem → valor do núcleo (tipo de afastamento,
  situação das férias, `cod_vinculo`, `tipo_mudanca`), aprovada pela área e versionada, com a
  referência da aprovação.
- **Marcação de evento**: as quatro marcações de um evento da folha, mantidas no SisDoc, com
  a referência da aprovação, quem mudou e quando.
- **Núcleo ampliado**: os dados novos que a carga grava: campos novos da pessoa, do vínculo e
  dos históricos; catálogo de eventos e lançamentos da folha; atos funcionais com origem;
  referências de dossiê; estágio, avaliações, fatores, progressões, promoções, capacitações e
  comissão de desenvolvimento.

### Documento emitido

Não se aplica. Esta spec não cria nem altera modelo de documento. O uso dos dados novos em
DOF e DTC fica para as specs das frentes A, D e I (pendência P10).

### Dados e conformidade

- **Dados pessoais exibidos**:
  - no relatório e nas ocorrências, nenhum: a linha é identificada pela planilha, pela
    posição no arquivo e por chave não sensível (matrícula, código); o valor de campo
    sensível aparece como "valor omitido" (FR-065);
  - nos modelos para baixar, só dados fictícios;
  - a base fictícia é tratada como dado pessoal: nenhuma linha dela vai para documento,
    issue, commit ou mensagem.
- **Validações**: o sistema rejeita, avisa ou marca divergência, e normaliza só o formato da
  lista fechada (FR-024), com o valor original registrado. Não corrige, não completa e não
  deduz conteúdo (princípio II). Divergência vira pendência para conferir na origem.
- **Dicionário de dados**: muda. `specs/000-baseline/data-model.md` MUST ser atualizado no
  mesmo PR da implementação, com:
  - os campos novos da pessoa, do vínculo e dos históricos (proposta na seção 5 de
    `docs/DADOS_SISDOC.md`);
  - os dados novos: catálogo de eventos, lançamentos da folha, atos funcionais, referências
    de dossiê e avaliação e carreira;
  - os tamanhos de `nivel`, `referencia` e `situacao`;
  - a matrícula do SIARH por vínculo;
  - a marcação de valor calculado recebido da origem (princípio III).

## Success Criteria *(mandatory)*

### Measurable Outcomes

Com as tabelas de correspondência de teste registradas para a base fictícia (X3 a X6):

- **SC-001**: **Base limpa**, a partir de um banco vazio ou recriado: zero rejeições, zero
  normalizações e zero divergentes. Os avisos são só os conhecidos: X1 na primeira carga (28
  eventos sem marcação) e DIV-3 a DIV-10, DIV-12 a DIV-16 e DIV-20 a DIV-24 de
  `docs/BASE_FICTICIA.md`, cada um pela regra indicada lá. N37 fica de fora (DIV-1 e DIV-2).
- **SC-002**: **Base suja**, a partir de um banco vazio ou recriado: 100% dos 47.335 erros
  injetados detectados, cada um pela regra do seu tipo e no campo certo (quadro da fonte
  detalhada). Toda outra marcação é cascata ou vítima atribuída à causa raiz, ou um aviso DIV
  conhecido. Nenhuma marcação sem causa. As vítimas de chave alterada pelo injetor (a linha que falta
  ficou órfã sob outra chave) contam como cascata quando o teste as atribui pelo
  `valor_original` do gabarito; na medição de 11/12/2026 foram 4.881
  (`medicao-regras-cr.md`).
- **SC-003**: **Reenvio:** a partir do banco com a base limpa gravada, reenviar o mesmo
  pacote dá 100% de inalteradas, e nenhuma carga nova é gravada.
- **SC-004**: **Volume:** no servidor de teste com a mesma configuração da Produção, a base
  limpa inteira (17 planilhas e os 5 anos do financeiro, cerca de 19,8 milhões de
  lançamentos) é conferida em até 2 horas e gravada em até 4 horas, sem carregar um ano
  inteiro do financeiro na memória (confirmado em 11/12/2026).
- **SC-005**: **Disponibilidade:** no mesmo servidor de teste, durante a conferência, a
  gravação e o desfazer da base limpa, 95% das buscas e aberturas de ficha respondem em até 3
  segundos, sem indisponibilidade; a carga pode rodar no expediente (confirmado em 11/12/2026).
- **SC-006**: **Cancelamento e retomada:** depois de cancelar, a carga para em até 1 minuto
  (padrão, a confirmar); nenhum lote fica gravado pela metade; reenviar o mesmo pacote leva
  ao mesmo resultado de uma gravação sem interrupção.
- **SC-007**: **Desfazer:** no mesmo servidor de teste, desfazer a carga inicial da base limpa
  devolve o banco ao estado anterior, com contagens e conteúdo idênticos, em até 4 horas
  (confirmado em 11/12/2026).
- **SC-008**: **Relatório:** cada causa raiz aparece uma vez, com a contagem da cascata. O
  admin chega à planilha e à linha de qualquer problema em no máximo 2 cliques a partir de
  Importações realizadas, e importa um pacote em no máximo 5 cliques (spec 002, US7).
- **SC-009**: **Progresso:** a tela mostra o progresso por planilha e por lote, atualizado
  pelo menos a cada 30 segundos (padrão, a confirmar).
- **SC-010**: **Mesmo caminho:** a base limpa servida pela API simulada gera o mesmo
  relatório e as mesmas contagens que o mesmo pacote enviado por ZIP.
- **SC-011**: **Privacidade:** nenhum valor de campo sensível (FR-065) em claro no relatório,
  no CSV, nos logs ou na auditoria. A verificação é feita por teste automatizado com as duas
  bases fictícias.
- **SC-012**: **Ativação:** 100% das regras do catálogo testadas contra amostra real, com o
  resultado registrado, antes da liberação na Produção.

## Assumptions

- **Fonte:** vale a seção "Importação única da base de 18 tabelas" de
  `docs/DADOS_E_IMPORTACAO.md`, na versão do commit `bf73d76e`, com o dicionário da seção 5 e
  as decisões da seção 6 de `docs/DADOS_SISDOC.md`. Decisões DI-1 a DI-11 tomadas pelo
  responsável em 04/12/2026. Os nomes de coluna e de tabela novos, que a fonte diz "a fixar
  na spec", ficam para o plano e para o dicionário de dados, porque são desenho de esquema.
- **Constituição:** a emenda 2.0.0 (princípios I, II, III e VI) está aprovada. Esta spec
  fecha o TODO(SPEC_IMPORTACAO_18):
  - a lista de normalizações (FR-024);
  - a lista de valores recebidos conferidos por recálculo (FR-030);
  - o uso do campo de origem (FR-017: gravado, fora de cálculo);
  - qual valor o documento usa: o recebido; o recalculado só aparece na ocorrência (FR-030;
    confirmado em 11/12/2026).
- **Spec 002:** esta spec refina a US7 cena 2 da spec 002 ("sem CPF, nome ou valor"). Na
  ocorrência podem aparecer só valores não sensíveis (datas fora da pessoa, notas, dias,
  códigos e conceitos). Os valores financeiros são tratados como sensíveis e aparecem como
  "valor omitido" (FR-065).
- **Spec 001 (registro de divergências):** ainda não existe. Até lá, a ocorrência da carga
  (aviso, divergente, removida) é a pendência do princípio II, com referência à linha de
  origem. A spec 001 as absorve.
- **Testes de US1 a US3:** as tabelas de correspondência de teste (X3 a X6) e as marcações de
  evento são pré-registradas para a base fictícia. O registro pela tela é testado na US7.
- **Padrões confirmados pelo responsável em 11/12/2026** (seção Clarifications): CPF como
  chave da pessoa, com `cod_pessoa` cruzado (FR-011); o documento usa o valor recebido
  (FR-030); o admin registra correspondências e marcações aprovadas pela área, com a
  referência da aprovação, sem perfil novo (FR-019, FR-059; a DI-11 diz "mantidas pela
  área"); retirada do pacote de 6 tabelas e do pull atual (FR-055); metas de tempo e
  disponibilidade (SC-004, SC-005, SC-007).
- **Padrões adotados, a confirmar pelo responsável:**
  - chave natural composta onde a base não traz `id` (FR-020) e o tratamento do componente
    preenchido depois (FR-021);
  - valores de `nivel`, `referencia` e `situacao` gravados sem corte (FR-016);
  - correspondências de `cod_vinculo`, tipo de afastamento e situação das férias, aprovadas
    pela área (FR-014; X3 a X5);
  - matrícula do SIARH guardada por vínculo (FR-010). É a proposta da P2, fixada aqui. Ela
    difere da letra da DI-3 (matrícula do SIARH na matrícula), porque quem tem dois vínculos
    tem duas matrículas do SIARH (8.000 pessoas na base limpa);
  - período de comissão do comissionado puro a partir de `historico_cargo` (FR-012);
  - leitura dos campos pelo nome, sem exigir a ordem do dicionário (FR-003);
  - DOF e DTC seguem normais durante a carga, com aviso (FR-050);
  - `texto_ocr` não importado (FR-018);
  - limites do pacote (FR-007) e metas de cancelamento e progresso (SC-006, SC-009);
  - a base fictícia não é referência numérica para cálculo (IPAM, eventos 116 e 117; N37
    fora do aceite).
- **Dependências externas (pendências de `docs/DADOS_SISDOC.md`, seção 6):**
  - **P1:** confirmar no SIARH real que o `NÚMERO` da matrícula da Produção é o `numfunc`.
  - **P3:** `numfunc` sempre preenchido na origem; vínculo sem ele é rejeitado (K19).
  - **P4:** importar ou não o `texto_ocr`.
  - **P5:** tabelas de correspondência aprovadas pela área. Sem elas, as linhas dependentes
    são rejeitadas.
  - **P6:** código fixo por registro na exportação e na API; até lá, chave natural.
  - **P7:** fórmulas das médias de progressão e promoção e arredondamento da média ≥ 70.
  - **P8:** composição de "referência/padrão" e "Classe" nos documentos.
  - **P9:** exportação dos dependentes; a base não os traz.
  - **P10:** uso das marcações de evento em DOF e DTC.
  - **P11:** manifesto do pacote e limites definitivos.
  - **P12:** regra do art. 39 no estágio; não gera ocorrência até a decisão.
  - **P13:** semântica do salário do vínculo.
  - **P14:** nomeação em comissão sem exoneração em vínculo desligado (FR-012).
  - **P15:** obrigatórios parciais da pessoa (G5a); até a decisão, rejeitam.
  - **P16:** pacote com parte dos anos do financeiro e exceções à comparação da carga
    completa (FR-004, FR-034). Até a decisão, o pacote parcial é recusado.
  - **Lotação:** a base não traz órgão, órgão de vinculação nem setor. Depois da carga, os
    vínculos sem órgão ficam com a pré-conferência da DOF bloqueada, até a origem trazer o
    dado ou um ajuste na declaração.
  - **Comissões:** confirmar se a nomeação em comissão (ficha) e a designação em comissão
    (histórico) são o mesmo evento. Isso afeta o período de comissão (FR-012; DI-9).
  - **Amostra real do SIARH:** fornecida pela área, para o teste de cada regra (FR-068). É
    tratada como dado pessoal e fica fora do repositório.
  - **API do SIARH:** ainda não existe. O contrato do canal `api` é definido pelo SisDoc e
    testado com API simulada. A forma de entrega (pacote completo ou só o que mudou) depende
    dela; até lá, a carga da API é completa, como a do ZIP.
- **Base fictícia:** serve para testar formato, chaves, volume, recall e cruzamento, como
  critério de aceite. Não serve de amostra real nem de referência numérica de cálculo. Ela foi
  entregue em 7 ZIPs; para o teste, as 18 tabelas são reunidas num único pacote.
- **Regras C e R na base suja:** medidas em 11/12/2026 (`medicao-regras-cr.md`): 38.625
  marcações, nenhuma sem causa. As leituras adotadas onde a fonte era ambígua estão lá e na
  fonte detalhada.
- **Divergências do gerador:** DIV-11 e DIV-17 dependem das pendências P12 e P7 e não geram
  ocorrência até lá. DIV-18 deixa de existir com a chave natural, e DIV-19 não gera
  ocorrência.
- **`validar.py` do fornecedor:** não é critério de aceite.
- **Consultas dos dados novos:** telas de consulta da folha (frente A), dos dossiês (frente C)
  e de avaliação e carreira (frente I) ficam para specs próprias. Esta spec garante que os
  dados estão gravados, ligados à carga e completos.
- **Produção:** a mudança de esquema vai para a Produção só pelo `recriar-banco`, com
  confirmação explícita do responsável na hora. Gravar a base na Produção também exige essa
  confirmação. As metas de desempenho são medidas no servidor de teste com a mesma
  configuração.
- **Servidor:** o mesmo servidor roda a Produção. A importação roda um processo pesado por
  vez (FR-046).
- **Qualidade de código:** a reescrita da importação segue as regras Q1 a Q13 da
  constituição, sem dívida nova.
- **Plataforma:** desktop, como na spec 002.
