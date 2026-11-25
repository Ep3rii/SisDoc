# Cálculo e DOF

Escopo: motor de cálculo, cálculo interativo e todo o ciclo do rascunho DOF até a conferência provisória (blocos, prévia, processo, encaminhamento, verificação preliminar, confirmação de início, fonte, devolução, conferência, listas e motivos).

<a id="motor-de-calculo"></a>

## Motor de cálculo

**Decisão.**

- `@sisdoc/calculo` é puro: recebe datas, valores e `RegrasVersao` explicitamente, sem banco, rede ou relógio; roda igual na API e no navegador. Não aprova regras nem libera emissão. O perfil de regra vigente está identificado como provisório.
- DOF aplica os excessos acumulados ao exercício de cada ano; IPAM aplica-os ao total do período e mantém as linhas anuais sem abatimento. Comissionado e INSS usam o perfil por período como inferência, com aviso `perfil_inferido`.
- Todos os anos são gerados (sem limite de 41), com datas civis inclusivas e conversão pelas bases configuradas 365/30. A contribuição não desconta T/S nem P/F; PB, PV e licença-prêmio entram no total da DOF.
- Cada ano do intervalo efetivo exige valores explícitos; valores de ano civil completo não são rateados para ano parcial: valor não nulo em ano parcial exige indicação de que foi conferido para o intervalo. Afastamentos por intervalo podem ser distribuídos por ano com datas exatas, sem associação automática ao documento.
- Escopo por vínculo com início posterior à posse exige acumulado anterior de T/S e P/F com origem, mesmo zero. O motor recusa acumulados incompatíveis com o tempo decorrido e afastamentos acima dos dias disponíveis: devolve erros/avisos, nunca valores negativos ou rateio presumido.
- Início anterior à posse é ajustado à posse, com aviso que exige [confirmação](#confirmacao-do-inicio). Fim igual ao início é aceito (um dia inclusivo).
- O resumo textual preserva milhar, singular/plural e as omissões da seção 1.4; zero gera texto vazio; sem dias residuais não há ponto final (comportamento da planilha).
- A calculadora de incorporação recebe origem e convenção inclusiva/exclusiva e não alimenta totais sozinha.
- Casos dourados em `packages/calculo/casos/` (GT-01, GT-REF, GT-02 a GT-11) e testes de propriedade (soma anual, conversão, contribuição × exercício) protegem o comportamento.

**Motivo.** Um motor determinístico e compartilhado garante que prévia, conferência e emissão calculem o mesmo resultado.

**Consequências/limites.** Incorporações anuais nas DTCs têm regra própria provisória (ver [incorporações nas DTCs](dtc.md#incorporacoes-nas-dtc)).

**Em aberto.** Fim igual ao início (escolha provisória a confirmar antes da emissão oficial); definição administrativa sobre fronteiras e ocorrências sobrepostas.

Origem: decisões 001, 003

<a id="calculo-interativo"></a>

## Cálculo interativo

**Decisão.** A API calcula para uma pessoa e um vínculo locais relacionados. A admissão vem da fonte e a data de referência é a data atual em `America/Sao_Paulo`; nem elas nem a versão da regra são escolhidas pelo cliente. Admissão ausente impede o cálculo com mensagem explícita. Campos vazios só viram zero após confirmação expressa, desfeita quando os dados mudam. O cálculo avulso não cria documento, ajuste, snapshot, número ou PDF; exige sessão, CSRF e perfil revalidado e é auditado sem os valores.

**Motivo.** Expor o cálculo sem simular emissão e sem permitir que o cliente escolha parâmetros que determinam o resultado.

Origem: decisão 006

<a id="rascunhos-dof"></a>

## Rascunhos DOF

**Decisão.**

- Analista e coordenador criam rascunhos; analista, coordenador e administrador editam qualquer rascunho (ver [perfis](fundacao-dados-e-seguranca.md#perfis-e-autorizacao)). Pessoa e vínculo não podem ser trocados.
- O servidor recalcula ao salvar e grava entrada e resultado cifrados. Lançamentos iniciais e cada alteração são registrados em `ajuste_campo` por período, ano ou acumulado anterior, com valores e motivo cifrados. A aplicação nunca altera a fonte.
- Revisão otimista e bloqueio da linha do documento impedem sobrescrita concorrente. Reduzir o período exige confirmação explícita dos anos removidos; os valores anteriores ficam nos ajustes. A DOF não remove períodos.
- O cliente informa a admissão que conferiu apenas como pré-condição; o servidor compara com a fonte e calcula com a admissão da fonte. Se a admissão atual diferir da salva, é preciso preparar e confirmar a tabela de novo; mudança só de admissão gera ajuste justificado.
- Versão ou configuração de regra antiga bloqueia a edição em vez de recalcular sob outra versão.
- Criação e edição obtêm o [bloqueio da fonte](#bloqueio-da-fonte) antes de ler e recalcular e o mantêm até o fim da transação; escrita de fonte em curso causa conflito explícito.

**Motivo.** Preservar a rastreabilidade de cada valor lançado e impedir resultados calculados sob regra ou fonte diferentes das registradas.

Origem: decisões 007, 030

<a id="blocos-e-previa"></a>

## Blocos de texto e prévia

**Decisão.**

- Tipos de bloco: contratação/nomeação, transposição/enquadramento, progressão e complementares, com versões técnicas vazias (sem texto institucional). O editor permite várias ocorrências, ordenar, ativar/desativar e texto livre.
- Texto cifrado com contexto do registro; ajuste com antes/depois e motivo cifrados. Gravação exige revisão e bloqueio do documento; ordem única ao fim da transação (permite trocas). Bloco salvo não é apagado, apenas desativado; tipo de bloco salvo não muda; identificadores duplicados e alterações obsoletas são rejeitados.
- Limites técnicos: 200 blocos, 8.000 caracteres por bloco e 20.000 no total (não são validação de modelo oficial).
- `GET documentos/:id/previa` devolve HTML da revisão salva, com autorização, auditoria, `no-store`, CSP sem recursos externos e `sandbox`. A interface usa `GET documentos/:id/dados-previa` (auditada) e o mesmo renderizador puro para refletir os blocos locais em `iframe sandbox` sem permissões; cada tecla não é auditada nem gravada. O cálculo exibido é sempre o salvo.
- Conteúdo e valores são escapados como texto; variáveis desconhecidas são destacadas; variáveis ausentes ou malformadas em blocos ativos bloqueiam a conferência.
- A prévia é marcada como sem validade oficial; não simula número, data de emissão nem assinatura.

**Motivo.** Permitir a redação dos blocos sem inventar texto institucional e com o mesmo renderizador da emissão.

Origem: decisões 008, 029, 033

<a id="numero-de-processo"></a>

## Número de processo

**Decisão.** O número de processo é validado por até dez máscaras em `processos.mascaras` da configuração. Sem máscara, não é possível incluir ou substituir o número (a remoção continua possível). Notação: `#` dígito, `@` letra ASCII, `*` letra ou dígito, demais caracteres ASCII permitidos são literais; comparação caractere a caractere, sem regex vinda de configuração; número normalizado para maiúsculas; limite de 100 caracteres por máscara e por número. O número é gravado cifrado em `processo_cifrado`; inclusão, alteração e remoção usam a revisão do rascunho, exigem motivo e registram antes/depois cifrados; remoção exige confirmação. Gatilho impede alterar o processo fora de `rascunho`. A prévia usa só o processo salvo (`{{processo}}`).

**Motivo.** O prompt exige máscara configurável sem fornecer o formato institucional.

**Em aberto.** Formato institucional do número; a notação não suporta partes opcionais (usar várias máscaras).

Origem: decisão 009

<a id="encaminhamento"></a>

## Encaminhamento

**Decisão.**

- O rascunho DOF pode ser encaminhado a um coordenador ativo escolhido explicitamente, para análise. Não muda o status `rascunho`, não registra conferência e não autoriza emissão. No máximo um encaminhamento ativo por documento.
- Com encaminhamento ativo, ninguém edita cálculo, período, processo ou blocos (gatilhos reforçam). Para editar ou trocar o destinatário, o autor recolhe com motivo ou recebe a [devolução](#devolucao-de-rascunho).
- Envio, recolhimento e devolução incrementam a revisão e são auditados com o identificador do destinatário, sem o motivo. Motivos são cifrados; o registro encerrado é imutável (as colunas `recolhido_por`/`recolhido_em` registram o encerramento por autor ou destinatário; o ator distingue os casos).
- O destinatário tem leitura revalidada após o bloqueio de leitura do documento. Se deixar de ser coordenador ativo, perde o acesso e o autor é avisado.
- O bloqueio do destinatário no envio é tentado sem espera (conflito em vez de ciclo de bloqueios). A lista de coordenadores é paginada e mostra só nome e matrícula.
- DTC não tem encaminhamento.

**Motivo.** Permitir análise por coordenador sem edição concorrente do conteúdo.

**Consequências/limites.** Cópias já entregues ao navegador não podem ser recuperadas.

Origem: decisões 010, 015, 030

<a id="verificacao-preliminar"></a>

## Verificação preliminar (pré-conferência)

**Decisão.** A consulta de pendências não é conferência. Executam-na quem pode conferir o documento (autor, coordenador destinatário, administrador). Resposta: revisão, instante, bloqueios e avisos; auditada sem CPF nem conteúdo dos blocos. Verifica: integridade do CPF protegido e do HMAC; matrícula normalizada e duplicidade entre vínculos ativos; remoção na fonte; admissão; nascimento posterior à admissão; período persistido; versão de regra e recálculo; processo e máscaras atuais; variáveis sem valor ou malformadas em blocos ativos; [filiação](#filiacao); campos de referência ausentes (bloqueio conservador); início anterior à admissão sem [confirmação](#confirmacao-do-inicio). Referência sem hífen e vínculo sem data, antigo ou futuro geram aviso. A interface descarta o resultado se houver alterações locais ou mudança de revisão.

**Motivo.** Mostrar pendências antes da transição, com o mesmo resolvedor de variáveis da prévia.

**Consequências/limites.** Não confronta afastamentos e incorporações com a fonte nem todas as datas de origem; o resultado é pontual, não reserva.

Origem: decisões 011, 017

<a id="bloqueio-da-fonte"></a>

## Bloqueio da fonte

**Decisão.** Gatilhos por comando em `nucleo.pessoa` e `nucleo.vinculo` fazem cada escrita adquirir um bloqueio advisory transacional exclusivo global. Leituras que precisam de fonte estável (criação/edição de rascunho, prévia, pré-conferência, confirmação, conferência, emissão) bloqueiam o documento, tentam a versão compartilhada sem esperar, retornam conflito se houver escrita em curso e relêem a fonte após obter o bloqueio. DTCs também bloqueiam `nucleo.periodo_ipam` (ver [prova de fonte DTC](dtc.md#prova-de-fonte-dtc)).

**Motivo.** Impedir que dados ou duplicidades mudem durante a verificação, sem conceder escrita de fonte à aplicação.

**Consequências/limites.** O bloqueio é global e não cobre outras tabelas de fonte; pode reduzir a concorrência de importações e sincronizações.

Origem: decisões 007, 011, 012, 023

<a id="confirmacao-do-inicio"></a>

## Confirmação do início ajustado à admissão

**Decisão.** Quando o início informado precede a admissão, quem edita o rascunho deve confirmar o ajuste antes da conferência; rascunho encaminhado precisa ser recolhido antes. A confirmação guarda cifrados início informado, admissão usada, autor e instante; incrementa a revisão e é auditada sem as datas. Vale só para o início e a admissão do resultado salvo e enquanto a admissão da fonte coincidir. Toda edição do cálculo remove a confirmação; processo e blocos não. O banco rejeita alterá-la com encaminhamento ativo ou fora de `rascunho`.

**Motivo.** O ajuste altera o período declarado e precisa de manifestação humana explícita.

Origem: decisões 012, 030

<a id="filiacao"></a>

## Filiação na verificação

**Decisão.** O nome da mãe é autenticado e decifrado com o contexto da pessoa e deve ser UTF-8 válido, não vazio, sem caracteres de controle, com até 2.000 caracteres. Cifra corrompida, texto inválido ou ausência geram bloqueio, sem expor o conteúdo na resposta ou na auditoria.

**Motivo.** A presença de bytes não prova cifra íntegra nem texto utilizável.

**Consequências/limites.** Campo íntegro não prova que o nome corresponde à pessoa; a obrigatoriedade institucional depende do modelo aprovado.

Origem: decisão 013

<a id="dados-da-fonte-na-previa"></a>

## Dados da fonte na prévia

**Decisão.** A prévia mostra nome, matrícula, CPF, nascimento, nome da mãe, regime, cargo, nível, referência, órgão e admissão da fonte (ou o [ajuste nesta declaração](dados-importacao-e-sincronizacao.md#ajuste-nesta-declaracao)). O nível usa o motor compartilhado (vazio com aviso se a referência não tem hífen). Sinaliza vínculo removido e admissão divergente da usada no cálculo. As rotas HTML e JSON validam a identidade protegida e mantêm os bloqueios do documento e da fonte até o fim; fonte ocupada ou identidade inconsistente retornam conflito. Respostas `no-store`; dados só em memória na interface; resposta de outra revisão é rejeitada e a prévia fecha quando a revisão muda. CPF e filiação nunca vão para auditoria ou URL. A prévia de documento conferido usa a fonte atual, não snapshot, e informa isso.

**Motivo.** Permitir conferência humana dos dados que entrarão na declaração.

Origem: decisões 014, 017, 028

<a id="devolucao-de-rascunho"></a>

## Devolução de rascunho encaminhado

**Decisão.** O coordenador destinatário de encaminhamento ativo pode devolver o rascunho com motivo obrigatório (cifrado no registro do encaminhamento). O documento continua `rascunho`; o encaminhamento é encerrado, a revisão incrementada e a edição liberada. A API bloqueia o documento antes de revalidar encaminhamento, perfil e revisão; se um recolhimento concorrente vencer, a devolução não ocorre. O autor lê a última devolução (texto puro, sem HTML); motivo protegido inválido retorna conflito auditado. Após devolver, o destinatário perde o acesso. Falha de comunicação exige consultar o estado antes de repetir.

**Motivo.** Devolver para ajuste sem confundir com conferência ou aprovação.

Origem: decisões 015, 030

<a id="prova-de-revisao-da-fonte"></a>

## Prova de revisão da fonte

**Decisão.** `nucleo.pessoa` e `nucleo.vinculo` têm revisão positiva iniciada em 1 e incrementada por gatilho em toda atualização (mesmo sem mudança de valor; restaurar um valor não restaura a revisão). A rota JSON da prévia devolve uma prova HMAC das identidades e revisões de documento, pessoa e vínculo, mantida só em memória no navegador (nunca no HTML, URL ou auditoria). A pré-conferência recebe a prova no cabeçalho `X-Sisdoc-Fonte-Dof`: malformado → 400; divergente → 409 auditado; ausente → consulta disponível com `fontePreviaValidada: false`; válida → `true`. Fechar a prévia descarta a prova.

**Motivo.** Vincular a conferência à fonte que o usuário de fato viu.

**Consequências/limites.** Cobre apenas pessoa e vínculo selecionados e a revisão do documento; não prova revisão humana nem reserva os dados.

Origem: decisão 016

<a id="conferencia-provisoria"></a>

## Conferência provisória e devolução de conferida

**Decisão.**

- Conferem: autor (analista ou coordenador), coordenador destinatário do encaminhamento e administrador. A conferência é **provisória**: registra revisão humana dos dados e avisos, não aprova regras, campos obrigatórios ou modelo e não autoriza emissão por si.
- Bloqueio conservador para nascimento, nome da mãe, regime jurídico, cargo, referência/padrão e órgão ausentes, além das verificações da [pré-conferência](#verificacao-preliminar).
- Fluxo: abrir a prévia salva, consultar pendências e confirmar expressamente a revisão de prévia, dados, lançamentos e avisos. A pré-conferência vinculada à prévia devolve prova HMAC do relatório (sessão, prova da fonte, revisão, bloqueios, avisos). Na mesma transação a API bloqueia o documento, obtém o bloqueio da fonte, compara a prova da fonte, recalcula a verificação e compara a prova do relatório; divergência ou bloqueio impede a transição.
- `conferencia_dof` registra evento imutável (usuário, instante, revisão do documento, revisões de pessoa e vínculo, códigos dos avisos); a transição para `conferido` exige o evento.
- O coordenador autor ou destinatário, ou o administrador, devolve DOF conferida a `rascunho` com motivo cifrado obrigatório (`devolucao_conferido_dof`): incrementa a revisão, preserva a conferência anterior e encerra encaminhamento ativo.
- Falha de comunicação deixa o resultado incerto: consultar o estado antes de repetir.

**Motivo.** Registrar a revisão humana de forma atômica contra a fonte e o relatório exibidos.

**Consequências/limites.** Afastamentos e incorporações exigem conferência humana, pois não são confrontados automaticamente. A emissão revalida tudo de novo (ver [emissão](emissao-pdf-e-modelos.md#emissao)).

Origem: decisões 017, 026

<a id="listas-e-contadores"></a>

## Listas e contadores

**Decisão.** Nas abas DOFs/DTCs, o analista vê na lista apenas os próprios rascunhos; coordenador e administrador veem todos. É escopo de listagem: os endpoints individuais mantêm o acesso compartilhado. Rascunhos devolvidos sem ajuste e DOFs com encaminhamento ativo ficam em abas próprias, sem duplicação em Rascunhos; em DTC, Encaminhadas fica vazia. Os círculos de **Encaminhados** e **Retornos** contam declarações pendentes de ação (não "não lidas"): abrir a lista não zera. Encaminhados respeitam destinatário (administrador vê todos). Retornos pertencem ao autor (todos para administrador) após devolução por terceiro ou devolução de conferido, sem encaminhamento ativo ou exclusão pendente; nova gravação atende o retorno. A contagem não se limita à página, atualiza após escritas, ao focar e a cada 30 segundos; falha é exibida, não convertida em zero.

**Motivo.** Organizar o trabalho pendente sem criar transições novas.

Origem: decisões 030, 033

<a id="motivos-condicionais"></a>

## Motivos condicionais

**Decisão.** Motivos de edição do cálculo, processo e blocos da DOF e do conteúdo da DTC só são exibidos e exigidos quando há diferença em relação ao estado persistido; restaurar os valores originais remove motivo e pendência. Dados preenchidos na criação são lançamento e seguem a regra de justificativa aplicável. Motivos de devolução e transição não mudam. A prévia de edição é local, automática e não grava a cada tecla; entradas inválidas mostram pendências, não totais antigos. Ajustes visuais (largura, zoom, abas) não alteram conteúdo nem a versão emitida.

**Motivo.** Evitar justificativas vazias sem perder rastreabilidade das mudanças reais.

Origem: decisões 033, 034

<a id="extracao-de-blocos"></a>

## Extração de blocos a partir de eventos

**Decisão.** A tela pode carregar eventos funcionais e copiar campos de um evento escolhido para um bloco **inativo**; o operador escolhe o destino manualmente. A sugestão não classifica eventos, não calcula períodos ou direitos, não é texto oficial e precisa ser revisada antes de ativar. Eventos incompletos não são completados por inferência.

**Motivo.** Não há mapeamento aprovado de eventos para os tipos de bloco nem fórmulas aprovadas.

**Em aberto.** Classificação e cálculo automáticos dependem de validação da área responsável (categorias, precedência, eventos incompletos/conflitantes, fórmulas).

Origem: decisão 034
