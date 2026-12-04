# Relatório da auditoria visual do SisDoc (versão revisada)

**Base:** `C:\SisDocSpec`, HEAD `8bbcd7fe`. Só li, não alterei nada, e não toquei em `C:\SisDoc`.

**Fontes:**
- capturas com API fictícia em `C:\SisDocSpec\tests\visual\screenshots\<cenário>\`;
- código das telas em `C:\SisDocSpec\apps\web\src`;
- permissões em `apps\api\src\seguranca\permissoes.ts`;
- constituição em `.specify\memory\constitution.md`;
- quatro avaliações por grupo de telas: entrada e busca, DOF, DTC, dados e administração.

**Capturas que vi pessoalmente:**
- `inicio\analista-1366x768-dados.png`
- `ficha-servidor\analista-1366x768-dados.png`
- `editor-dof\analista-1366x768-dados.png`
- `dof-tabela\analista-1024x768-dados.png`
- `dof-conferida\coordenador-1366x768-dados.png`
- `historico-emissoes\coordenador-1366x768-dados.png`
- `dtc_comissionado-editor-2\analista-1366x768-dados.png`
- `dtcs-devolvidas\analista-1366x768-dados.png`

O restante vem das avaliações dos grupos. Nos caminhos de código, a pasta `apps\web\src` fica subentendida.

**Limites da auditoria**
- Os dados são fictícios.
- **A API fictícia nem sempre segue as permissões reais.** As capturas mostram "Cancelar" para o coordenador em Documentos emitidos (`tests\visual\fixtures.ts:169`). A API real só libera essa ação ao admin (`apps\api\src\documentos\emissoes.ts:222`; `permissoes.ts:17`). Por isso, as capturas não provam permissões.
- A Sincronização só foi capturada no estado "não configurada" (`fixtures.ts:88`).
- Dados e Administração não têm capturas com zoom de 150%.
- Algumas telas não têm captura:
  - "Selecionar servidor" da DTC;
  - "DOF emitida";
  - cancelamento de emissão;
  - devolução de DTC;
  - retirada de encaminhamento;
  - exclusão pendente ou com falha.
- Onde algo foi inferido, o texto diz.

**Três observações iniciais**
1. **A busca por CPF já funciona neste HEAD** (`cadastro\busca-global.tsx:16-24`). O levantamento anterior (`telas.md`) dizia que não.
2. **O nome da DOF diverge.** O modelo exibido na prévia tem o título "DECLARAÇÃO DE OCORRÊNCIAS FUNCIONAIS", com base na Portaria MPS 154/2008 (`dof-conferida\coordenador-1366x768-dados.png`). A descrição do sistema diz "Ocupação Funcional". O título do PDF faz parte do modelo aprovado. Mudá-lo exige nova aprovação formal. As telas devem usar o nome do modelo até que o responsável decida o contrário (D7).
3. **Os avisos "provisório" refletem uma regra real.** A emissão só acontece se houver aprovação formal do modelo para o tipo:
   - verificação em `apps\api\src\documentos\emissao-dof.ts:134` e `documentos\dtcs.ts:532`;
   - a aprovação é registrada fora da web, por `apps\api\src\setup\aprovacao-modelo.ts`.

   Os avisos podem ser unificados e ficar mais claros, mas não podem sumir. O princípio V exige que o documento declare os seus limites, por exemplo "totais da DTC Comissionado inferidos" e "modelo INSS provisório".

---

## 1. Diagnóstico geral: os achados que mais custam tempo ao operador

| # | Achado | Severidade | Onde aparece |
|---|---|---|---|
| 1 | **O editor da DOF tem quatro botões de salvar.** Ficam no rodapé, na aba Dados, na aba Blocos e na aba Conferência, e cada um pede o seu motivo. Quando algo fica pendente numa aba, as outras ficam travadas sem dizer onde está a pendência. Uma DOF nova até a conferência custa de 12 a 20 cliques, de 1 a 4 motivos e 5 trocas de aba. | Crítica | `dof\use-editor-dof.ts:308-311`; `editor-dof\analista-1366x768-dados.png` |
| 2 | **Os históricos funcional e financeiro não podem ser lidos como linha do tempo.** Cada registro é uma pilha de campos, um por linha (cerca de 600 px). Os rótulos são nomes técnicos de coluna ("data inicio", "terco constitucional"). São 50 por página, sem tabela, ordem ou filtro. Conferir férias ou comissões exige dezenas de telas de rolagem. Isso pesa ainda mais porque **o editor da DOF não carrega as ocorrências sozinho** (`dof\calculo-dof.tsx:42`): o operador precisa ler o histórico para lançar os dias. | Crítica | `cadastro\referencias.tsx:48-55`; `referencias-financeiro\analista-1366x768-dados.png` |
| 3 | **O motivo da devolução de uma DTC é gravado (cifrado), mas nunca aparece.** O analista vê a DTC em Devolvidas e não sabe o que corrigir. Na DOF, o motivo aparece no editor (`dof\devolucao-dof.tsx:44-56`). | Crítica | API `documentos\dtcs.ts:431-437`; contrato `dtc.ts:282-295`; `dtc\documento.tsx`; `dtcs-devolvidas\analista-1366x768-dados.png` |
| 4 | **Documentos emitidos mostra só as 5 últimas emissões ("Minhas", todos os perfis) ou as 50 últimas ("Todas"), sem busca no servidor.** Uma emissão antiga não pode ser achada para baixar, copiar ou cancelar. | Crítica | `documentos\historico.tsx:20`; API `emissoes.ts:209` (`todos ? 50 : 5`) |
| 5 | **Botões secundários e de perigo desabilitados parecem ativos.** `button:disabled` (`estilos.css:16`) perde para `button.secundario` (`:155`) e `button.perigo` (`:165`), que têm a mesma especificidade e vêm depois. O botão primário desabilitado está certo. O defeito atinge "Próxima página", os botões de DTC na ficha, ações de linha e "Confirmar exclusão". | Alta | `compartilhado\estilos.css:16,155,165` |
| 6 | **Nenhuma tela de trabalho tem endereço próprio.** Ficha, editor, DOF conferida e Cargas vivem só no estado da página. F5 ou Voltar levam ao Início. As edições não salvas têm só o aviso nativo do navegador (`app.tsx:92-97`). Não dá para mandar o link de um rascunho. O menu marca "Início" com a ficha aberta. O título da aba é sempre "SisDoc". | Alta | `aplicacao\rotas.ts`; `app.tsx:205,237`; `index.html:6` |
| 7 | **O Início mostra uma lista de 50 vínculos com CPF completo antes de qualquer busca.** Isso contraria o princípio VII (acesso mínimo). A API também lista tudo quando não há termo (`apps\api\src\servidores\servidores.ts:79`). Antes da tabela vêm três parágrafos técnicos. Há duas caixas de busca iguais. O termo some depois da busca. | Alta | `cadastro\servidores.tsx:33,55-58,68`; `inicio\analista-1366x768-dados.png` |
| 8 | **O coordenador trabalha em duas telas para um documento, e o lote custa mais que a emissão individual.** Ele confere no editor e emite em outra tela de prévia. O lote fica num bloco fechado e custa 3N+3 cliques: marcar, abrir a prévia e marcar "Revisei" para cada documento. Os documentos cujos dados mudaram saem da seleção do lote sem aviso; continuam só na tabela. | Alta | `documentos\emissao-em-lote.tsx:119-165`; `lista-documentos.tsx:181-182` |
| 9 | **A tabela anual (DOF e DTC) não cabe na tela e usa siglas sem legenda.** As siglas são T/S, P/F, I/P, PB e PV; na DTC a grafia muda (TS, PF). Com 1024 px aparecem 3,5 das 10 colunas, e as datas quebram no meio ("01/01/20 / 20"). Na DOF, a prévia ao lado fica com letra de cerca de 5 px. | Alta | `dof\contexto-editor-dof.ts:21-24`; `dtc\editor.tsx:198-200`; `estilos.css:208`; `dof-tabela\analista-1024x768-dados.png`; `dtc_comissionado-editor-2\analista-1366x768-dados.png` |
| 10 | **A linguagem é de sistema e não de RH**, sobretudo em Dados: "pacote", "tabela", "pull", "carga completa", "canal", "snapshot", "revisão N", UUIDs. Na Auditoria, códigos crus e UUIDs impedem responder "quem fez isto". | Alta | `transferencia\importacao.tsx:227-263`; `administracao\auditoria.tsx:37-42` |
| 11 | **Nenhuma fila avisa antes que a emissão está bloqueada por falta de aprovação do modelo.** O coordenador revisa e só descobre na hora de emitir, quando a API recusa. O aviso genérico fica num `<details>` fechado (`compartilhado\aviso-aprovacao-modelo.tsx`). | Alta | `emissao-dof.ts:134`; `dtcs.ts:532`; `conferidos-dof.tsx`; `emissao-em-lote.tsx:121` |

**Padrões que se repetem em várias telas**
- O erro aparece numa faixa no topo, em 13 px, longe da falha. Vários estados de erro têm só um botão "Tentar…" sem texto.
- O carregamento é um texto "Carregando tela…" em 13 px, sem esqueleto da tela.
- A paginação por cursor só anda para frente: Início, Usuários, Auditoria e Cargas (`servidores.tsx:82`, `usuarios.tsx:207`, `auditoria.tsx:50`, `importacao.tsx:159`). Cada tela usa rótulos diferentes. As listas de DOF e DTC já têm "Anterior · Página 1 de N · Próxima" (`lista-documentos.tsx:235-237`), e esse padrão deve ser adotado nas outras.
- Decisões críticas usam `window.confirm` ou explicações em `title`.
- Os avisos "provisório" e "sem validade" se repetem até três vezes na mesma prévia (`dtc_comissionado-editor-2`). Precisam ser unificados, não removidos.
- A barra lateral fixa de 237 px ocupa 23% da tela a 1024 px e 26% com zoom de 150%.

---

## 2. Críticas por tela, da maior para a menor prioridade

Legenda:
- Severidade: **C** = crítica, **A** = alta, **M** = média, **B** = baixa.
- Tipo: **I** = mudança incremental, **R** = mudança radical (muda a estrutura).

### 2.1 Entrada, busca e ficha do servidor

| Sev. | Tela | Problema | Impacto | Sugestão | Tipo |
|---|---|---|---|---|---|
| C | Históricos (referências) | Blocos com um campo por linha, rótulos técnicos, sem ordem nem filtro (`referencias.tsx:52-55`) | Dezenas de telas de rolagem; período esquecido na declaração | Tabela com cabeçalho fixo, ordenada pela data de início, com filtro por tipo (a API já aceita `tipoRegistro`). Rótulos de `ROTULOS_COLUNAS_CARGA`, que já tem "Dias" e "Portaria". Datas e R$ formatados. O financeiro fica agrupado em Salário, Comissão e Vantagem, **sem somatórios**: um total de valores não tem regra em spec (princípios III e V) | R |
| C | Ficha | Página única na ordem dos dados: vínculos (cerca de 175 px cada), dependentes, DTC, documentos, históricos (`detalhe.tsx:60-108`). Com 50 vínculos, cerca de 8.700 px até a DTC | O operador perde de vista de quem é a ficha; risco de usar o vínculo errado (princípio IV) | Ficha em abas com rota; faixa fixa com nome, CPF mascarado e vínculo ativo; vínculos em tabela compacta | R |
| A | Global | Botão secundário ou de perigo desabilitado igual ao habilitado (`estilos.css:16` contra `:155` e `:165`) | "O sistema travou" | Regra `button.secundario:disabled, button.perigo:disabled` depois da linha 165. Quando a ação depende de uma escolha, dizer qual ("Escolha o vínculo") | I |
| A | Login e troca de senha | Colar a senha bloqueado (`autenticacao\acesso.tsx:18-19`); matrícula com `autoComplete="off"` | Fere o critério WCAG 3.3.8; impede gerenciador de senha | Permitir colar; `autoComplete="username"`, `current-password` e `new-password` | I |
| A | Início | Lista 50 vínculos com CPF sem busca; três parágrafos técnicos; a tabela começa em y≈480 | Exposição de dados pessoais sem finalidade; pendências invisíveis | Nenhuma consulta sem termo, na tela **e na API** (recusar `q` vazio em `servidores.ts:79`); Início com "Minhas pendências" | R |
| A | Início e ficha | O termo buscado some (`busca-global.tsx:49`, `app.tsx:164,263`); "Trocar servidor" volta à lista geral (`app.tsx:265`) | Redigitar o termo a cada homônimo | Manter o termo no estado da sessão (não na URL; ver R8); título "N pessoas para 'x'"; "Voltar aos resultados" | I |
| A | Ficha | Criar DOF ("Calcular DOF" no vínculo) e criar DTC (seção "Emitir outro documento" com outro select de vínculo) seguem padrões diferentes. O admin vê "Calcular DOF" e, mais abaixo, a frase de que não pode criar (`detalhe.tsx:74,88-100`) | Dois gestos para a mesma intenção; vínculo escolhido duas vezes | "Nova DOF" e "Nova DTC ▾" no vínculo ativo; ações de criação ocultas para o admin (`criar_rascunho` não inclui admin, `permissoes.ts:11`) | I |
| A | Documentos do servidor | As linhas não abrem nada; falta a coluna Vínculo; situação no masculino; tipo como "DTC COMISSIONADO" (`documentos-servidor.tsx:18,24-26`) | Retomar um rascunho custa de 4 a 5 cliques por outro caminho | Linhas clicáveis; colunas Vínculo e Responsável; `ROTULOS_DTC`; situações no feminino | I |
| A | Navegação | Sem rota, sem título por tela, o menu marca "Início" com a ficha aberta | F5 perde o contexto; o leitor de tela não informa onde o operador está | Rotas próprias, `document.title` por tela, nome da pessoa como título visível | R |
| M | Referências | Três nomes para a mesma área; "Dependentes" duplicado; "Cadastro completo" sempre aberto e recarregado a cada troca | Leitura e rolagem repetidas | Nome único "Históricos"; cadastro recolhido e carregado uma vez | I |
| M | Ficha (vínculo pré-selecionado) | Quando a busca acha uma pessoa só, o 1º vínculo vem destacado e com o único botão primário (`servidores.tsx:39-41`, `detalhe.tsx:64,74`) | DOF do vínculo errado | Só destacar o vínculo clicado; com mais de um vínculo, pedir "Escolha o vínculo" | I |
| M | Ficha vazia | "Matrícula 15" sem mensagem; botões de DTC parecem ativos | O operador não sabe o que fazer | "Esta matrícula não tem vínculo no cadastro. Avise o responsável pela importação." | I |
| M | Identificadores | CPF sem máscara e quebrado no meio ("000000001 / 91"); valores em caixa alta sem acento ("ESTATUTARIO", "UNICA") | Erro de transcrição | Máscara 000.000.000-00, `nowrap`, dicionário de exibição. Muda só a tela; o dado gravado e o PDF continuam iguais | I |
| M | Cabeçalho | A Sincronização é só um ponto colorido (`transferencia\sincronizacao.tsx:45-47`), âmbar até no login | O operador não sabe de quando são os dados | Texto "Dados de 25/11 08:00"; nada antes do login. A data da última importação por planilha hoje só aparece para o admin (Cargas); exibi-la a todos exige um campo na resposta de situação (inferido) | I |
| M | Início | Duas buscas iguais; borda do campo do topo com contraste de cerca de 1,4:1 (`estilos.css:74`); atalho "/" invisível (`app.tsx:80-89`) | Confusão; campo pouco visível | Uma busca só, a do topo; borda #627988; dica "Atalho: /" | I |
| M | Erros (Início, ficha, referências) | Botão sem texto no lugar da falha; duas ações iguais | O operador não sabe o que falhou | Componente de erro local com frase e "Tentar de novo" | I |
| M | Troca de senha | Requisito repetido; não confere ao vivo se as senhas coincidem; novo login depois da troca (`app.tsx:243`) | 3 telas e 3 envios para começar | Conferência ao vivo; entrada direta depois da troca, se a política permitir (D5) | I |
| B | Barra lateral | Marca escrita "SisDOC"; sem subtítulos (o estilo já existe em `estilos.css:47`); 237 px fixos | Siglas sem explicação; pouco espaço a 1024 px | "SisDoc" na interface; subtítulos e contadores; lateral recolhível abaixo de 1280 px | I |
| B | Paginação por cursor | Só anda para frente; rótulos diferentes | Para voltar uma página, recomeça do início | Pilha de cursores no navegador, sem mudar a API: "‹ Anterior · 51–100 · Próxima ›", o mesmo padrão das listas de documentos | I |

### 2.2 DOF

| Sev. | Tela | Problema | Impacto | Sugestão | Tipo |
|---|---|---|---|---|---|
| C | Editor (todas as abas) | Quatro gravações e quatro motivos que se bloqueiam (`blocos-dof.tsx:318`, `processo-dof.tsx:81`, `preconferencia-dof.tsx:106`, `encaminhamento-dof.tsx:100`) | De 2 a 4 motivos por DOF; campos travados sem pista; alterações perdidas | Já: ponto "não salvo" na aba e link "Ir para a pendência". Depois: um único "Salvar rascunho" com um único motivo por gravação, que vale para todas as alterações daquele envio (ver D4) | R |
| A | Editor › Dados do servidor | Formulário editável no primeiro foco; qualquer tecla apaga o cálculo (`use-editor-dof.ts:343-347`); o bloqueio do Salvar é explicado só em `title` | Uma correção de nome custa 6 passos | Resumo só de leitura com "Ajustar nesta declaração" por campo (o componente já existe em `compartilhado\ajustes-declaracao.tsx`). Só a admissão invalida o cálculo. Ajuste sempre com motivo e etiqueta "Ajustado" | I |
| A | Período e Tabela | "Preparar tabela" e "Calcular DOF" são passos redundantes: a prévia já calcula no navegador (`use-editor-dof.ts:325-342`); a tabela de resultado repete a de entrada | 4 gestos a mais; os mesmos números em 3 lugares | Datas no topo da tabela; linhas geradas sozinhas; totais ao vivo; validação do servidor ao salvar | R |
| A | Tabela (lançamento) | O operador precisa sair do editor para ler o histórico funcional e depois digitar os dias (`calculo-dof.tsx:42`: "As ocorrências da fonte não são carregadas automaticamente") | Ida e volta entre telas; risco de esquecer período | **Painel lateral "Histórico funcional no período"**, só leitura, filtrado pelas datas da DOF, ao lado da grade. Não preenche nada: respeita o princípio II e pode entrar já. Pré-preenchimento só como "sugestão revisável" (ver D6) | I |
| A | Tabela | Siglas sem legenda; a explicação existe só na prévia, em cerca de 5 px | Erro de lançamento num documento oficial | Cabeçalho com o nome completo ("Licença saúde (T/S)") e legenda fixa; mesma grafia na DTC | I |
| A | Tabela a 1024 e 1366 px | A tabela divide a largura com a prévia; datas quebradas; linhas de cerca de 140 px | 2 a 3 anos por tela; rolagem em dois sentidos | Prévia recolhível na etapa de lançamentos; intervalo "jan–dez" na tela; coluna Ano fixa; Enter e setas navegam pela grade; colar uma coluna de valores vinda de planilha | I |
| A | Editor (altura útil e zoom) | Rodapé fixo de 2 linhas (120 a 220 px) e título de 4 linhas: sobram de 200 a 300 px úteis; com zoom de 150%, as abas quebram em 3 linhas | O operador quase não vê o que edita | Rodapé de 1 linha; título de 1 linha; etapas numeradas que não quebram | I |
| A | Conferência | Ações de pessoas diferentes empilhadas; textos negativos em série; encaminhamento abaixo da dobra | O analista não sabe se confere ou encaminha | Etapa "Concluir" com verificação automática e a escolha "Eu confiro / Enviar ao coordenador" (`conferir` inclui o analista, `permissoes.ts:14`) | R |
| A | DOF conferida | "Emitir" fica abaixo de toda a prévia; título "conferida provisoriamente" (`conferidos-dof.tsx:134`) | Rolagem e hesitação a cada documento | Prévia à esquerda e painel de decisão fixo à direita; título "Conferida — aguardando emissão" e o aviso de modelo só quando o tipo ainda não tiver aprovação | R |
| A | Emissão em lote | Escondida num bloco fechado; 3N+3 cliques; inelegíveis saem da seleção sem aviso | Tarefa principal escondida; DOF com dados alterados esquecida | Seleção na própria tabela e uma fila "Emitir e próxima"; inelegíveis visíveis com o selo "Dados mudaram" | R |
| M | Rodapé | "Emitir PDF · após conferir" sempre desabilitado; nenhum botão primário | Parece defeito | Remover; uma ação primária que muda conforme a etapa | I |
| M | Encaminhamento | Select paginado de coordenadores; o termo "recolher" | Cliques extras; jargão | Busca por nome com o último destinatário sugerido; "Retirar encaminhamento" | I |
| M | Blocos | Jargão; dois selects de tipo; bloco novo nasce inativo; as "Sugestões revisáveis do histórico funcional" (`blocos-dof.tsx:236`) ficam escondidas | Textos que não saem no documento sem o operador perceber | Aba "Texto da declaração"; bloco nasce ativo; sugestões num painel lateral | I |
| M | Prévia | Página com cerca de 330 a 490 px; não indica o modo ativo; "sem validade" repetido | A prévia não serve para conferir | "Ver em tela cheia"; modo ativo marcado; um único selo por situação. Se o selo vier do mesmo renderizador do PDF, um teste de regressão deve provar que o PDF não muda | I |
| M | Depois de emitir | Só "Baixar PDF" e "Voltar" | Cerca de 7 cliques por DOF | "Emitir e abrir a próxima (N restantes)" | I |
| M | Listas (4 abas) | Colunas iguais em todas as abas; a coluna "Situação" repete o nome da aba; faltam "para quem", "quem devolveu e por quê", "quem conferiu"; sem filtro (só Histórico, Usuários e Auditoria usam `FiltrosLista`) | O operador abre documento por documento | Colunas próprias de cada aba; filtro por nome ou matrícula | I |
| M | Coordenador › DOF encaminhada | Cai no editor completo em modo leitura; confere numa tela e emite em outra | Cerca de 12 cliques e 2 telas | Tela única de revisão do coordenador | R |
| M | Nova DOF (lista) | Leva ao Início; o editor não tem rota | De 3 a 4 telas | Diálogo "Nova DOF" com busca e vínculo; rotas `#/dofs/{id}` | I |
| M | Saída do editor | O botão muda de nome e fica abaixo do rodapé fixo (`calculo-dof.tsx:245-249`) | O operador não acha a saída | Trilha "← DOFs › Rascunhos" fixa acima do título | I |
| B | Listas vazias, com erro ou carregando | "Buscar servidor" em todas as abas; erro fora da área da lista | Ruído | Mensagem própria por aba; erro dentro da tabela; esqueleto | I |
| B | Exclusão (admin) | Menu "⋯" com uma única opção, alvo de cerca de 30x26 px | Ação escondida | Botão "Excluir…" explícito | I |

### 2.3 DTC

| Sev. | Tela | Problema | Impacto | Sugestão | Tipo |
|---|---|---|---|---|---|
| C | Devolvidas e detalhe | O motivo da devolução nunca aparece | Retrabalho; contato por fora do sistema | Faixa "Devolvida por X em dd/mm: motivo" e coluna em Devolvidas, como na DOF. O motivo é cifrado (`dtcs.ts:437`): a API decifra, registra a leitura na auditoria e mostra só ao autor e a quem já participa do documento | I |
| A | Nova DTC | Com "Todos os tipos", o botão cria IPAM (`dtcs-devolvidas\analista-1366x768-dados.png`); "Selecionar servidor" não tem campo de busca (`dtc\busca-servidor.tsx:43`); três caminhos para criar | DTC do tipo errado; operador perdido | "Nova DTC" abre um diálogo com busca, vínculo e cartões de tipo | I |
| A | Editor | Salvar só existe na aba "Conferência"; "Revisar e salvar" só troca de aba; o nome colide com o ato "Conferir" | Dois cliques e rolagem para salvar; achar que já conferiu | Barra de ações fixa com "Salvar rascunho" e o motivo do bloqueio; aba renomeada "Revisão" | I |
| A | Editor e detalhe | Confirmação dupla (salvar e conferir) | O operador marca sem ler | Uma única confirmação, ao conferir. O motivo continua em cada gravação: a API grava valor original, valor novo e motivo cifrados por campo (`dtcs.ts:98-112,184,314`). Isso é a trilha de auditoria; ver D4 | I |
| A | Detalhe e editor | São duas telas alternadas, sem rota; um ajuste pequeno custa de 7 a 8 cliques | Troca de contexto; perda de contexto no F5 | Tela única da DTC em etapas, com rota `#/dtcs/{id}` | R |
| A | Períodos | Siglas sem legenda; PV e Licença-prêmio escondidas a 1366 px (captura `dtc_comissionado-editor-2`); 8 campos por ano, quase todos zero | Lançamento na coluna errada; muitos zeros digitados | Cabeçalho agrupado (Deduções / Incorporações) e legenda; painel lateral do histórico no período (só leitura); depois, D6 | R |
| A | Editor e detalhe a 1024 px | Duas colunas até 900 px: o campo "Fim" fica cortado e a prévia ilegível (`estilos.css:208,266`) | Formulário inutilizável | Abaixo de 1280 px, prévia numa gaveta e formulário com a largura toda | I |
| M | Identificação | 17 campos sempre editáveis (cerca de 1.300 px), incluindo CPF e nome | Alteração acidental | Leitura com "Ajustar" por linha; etiqueta "Ajustado" | I |
| M | Matrícula | "15-1" no cabeçalho e "15" no campo e na prévia (`dtc\editor.tsx:34`). Na prévia isso vem do layout do modelo, que separa "Matrícula nº" e "Vínculo" | Conferência confusa | Padronizar **só na tela** "matrícula 15 · vínculo 1". O PDF não muda | I |
| M | Conferida (coordenador) | "Emitir PDF" ao lado de um aviso de que a emissão depende de aprovação; `window.confirm`; "Devolver" abaixo da dobra | Insegurança e rolagem | Barra "Emitir / Devolver…" com diálogo de resumo. Se o tipo não tiver modelo aprovado, "Emitir" desabilitado com o motivo em texto | I |
| M | Detalhe | Sem linha do tempo (quem criou, quem conferiu, próximo passo); selo "revisão N" | O analista não sabe a quem cobrar | Linha do tempo curta; "salva em dd/mm hh:mm" | I |
| M | Listas | A coluna "Situação" repete a aba ("Devolvidas" no plural, em cada linha); tipo em letra pequena; sem filtro | Coluna desperdiçada | Coluna Tipo com etiqueta; colunas próprias de cada aba; filtro | I |
| M | Encaminhadas | A aba fica sempre vazia, com uma nota técnica (a API não tem encaminhamento de DTC) | Clique inútil | Remover a aba (rever se D3 criar encaminhamento) | I |
| M | Conferidas | Lote num bloco fechado | Tarefa principal escondida | Seleção na tabela e barra "Emitir selecionadas (N)" | I |
| M | Cabeçalho do editor | Cerca de 250 px de avisos antes das abas; abas de 13 px sem progresso | Rolagem em toda aba | Cabeçalho de 1 linha; etapas numeradas com marca de concluída ou de pendência | I |
| M | Validação | Pendências numa lista única, sem dizer a aba ou o campo; erro de salvamento no topo | Procura aba por aba | Contador por etapa e link "Ir para o campo" | I |
| M | Erro e carregando | Botão "Tentar novamente" sem texto; sem esqueleto | Parece defeito | Componente de estado padrão | I |
| B | Admin | Vê "Editar" e "Conferir" em rascunhos de terceiros (a matriz permite: `permissoes.ts:12,14`) | Ação por engano | Decisão D1 | I |
| B | Remover período ou cargo | Apaga sem confirmação nem desfazer | Perda de uma grade inteira já digitada | Aviso temporário com "Desfazer"; resumo do bloco quando recolhido | I |

### 2.4 Dados, administração e documentos emitidos

| Sev. | Tela | Problema | Impacto | Sugestão | Tipo |
|---|---|---|---|---|---|
| C | Documentos emitidos | Teto de 5 ou 50 emissões, sem busca no servidor | Emissão antiga não pode ser achada | Busca paginada no servidor por número, nome, matrícula, período, tipo e situação, respeitando o escopo de cada perfil: o analista só vê as suas (`emissoes.ts:110-113`). Cada busca geral fica auditada (`historico_geral_consultado`) | R |
| A | Documentos emitidos | Linhas de cerca de 170 px; ações dentro da célula; "Cancelad/a" quebrado (`historico-emissoes\coordenador-1366x768-dados.png`) | Rolagem; risco de clicar na ação errada | Linha de uma altura; "Baixar PDF" e menu "Mais ações" com diálogos. Cada ação só aparece para quem pode: **Cancelar só para o admin**; Copiar para quem pode criar rascunho (o analista só nas suas emissões, `emissoes.ts:220-222`) | I |
| A | Excluir documento | Pede para digitar "EXCLUIR DOCUMENTO {UUID de 36 caracteres}"; mínimo de 15 caracteres no motivo sem aviso; a tela não mostra número nem matrícula. A frase é conferida pela API (`apps\api\src\documentos\admin-documentos.ts:70`). A exclusão tem duas fases (solicitar e finalizar, com falha registrada, `:78,158,166`) e o estado pendente não aparece | Erro de digitação; dúvida sobre o que se apaga; documento "sumido" durante a exclusão pendente | Diálogo com quadro-resumo e contador "0/15". O admin digita o **número do documento** e a tela monta a frase exigida pela API, sem mudar o contrato. Mostrar "Exclusão em andamento" ou "Exclusão falhou: tentar de novo" | I |
| A | Importar | Relatório abaixo da dobra; "Gravar carga" acima dele; `window.confirm` sem totais | Decisão crítica tomada sem os números à vista | Assistente Arquivo → Conferir → Gravar, com a ação junto do resumo | R |
| A | Importar | Linguagem de sistema; 6 "tabelas"; modelo indicado como caminho do repositório; controle de arquivo em inglês | O admin de RH não sabe o que enviar | 3 cartões de planilha com "Baixar modelo"; abas reconhecidas sozinhas e **mostradas para confirmação**; glossário aplicado | R |
| A | Cargas | Sem totais, embora a API já os mande (`carga.ts:89`); ocorrências no fim da página, identificadas por UUID; erro sem o botão Atualizar (`importacao.tsx:120`) | Abrir carga por carga; beco sem saída | Colunas de resultado; problemas abertos na própria linha; CSV; botão de nova tentativa no estado de erro | I |
| A | Usuários › Editar | Painel abaixo da lista (até cerca de 2.200 px); sem aviso de alterações não salvas | "Nada acontece" ao clicar; pessoa errada editada | Diálogo, como no "Novo usuário" | I |
| A | Auditoria | Códigos crus e UUIDs; filtro só na página carregada | Não dá para responder "quem fez isto?" | Ação em frase; usuário com nome e matrícula; filtros no servidor; CSV | R |
| M | Cargas | `<td className="acoes">` desalinha a coluna (`importacao.tsx:148`) | A tabela parece quebrada | Pôr os botões num `<div>` dentro da célula | I |
| M | Cargas | "Desfazer" some sem dizer por quê; erro com mensagem contraditória | Admin sem saída | Botão desabilitado com o motivo; diálogo próprio | I |
| M | Administração (navegação) | 3 níveis e 2 seções para os dados; entra em Usuários; sem rotas | De 2 a 3 cliques por tarefa | Áreas "Dados" e "Administração" com rotas; painel inicial do admin | R |
| M | Sincronização | Jargão ("pull"); botões inúteis quando não está configurada; ponto verde ambíguo | O admin não entende | "Atualização automática" em linguagem simples; instrução técnica num bloco "Para a equipe de TI" | I |
| M | Usuários | Perfis sem descrição; inativos e "troca de senha pendente" não aparecem; lista vazia sem mensagem | Perfil dado errado | Descrição de cada perfil, tirada da matriz real; etiquetas; linha "Nenhum usuário" | I |
| M | Documentos emitidos | "Cancelar" ambíguo; troca a tela inteira e perde o filtro; manda para "Meus rascunhos", que não existe (`historico.tsx:79`) | Confusão | "Cancelar emissão…" em diálogo (só admin); textos corrigidos | I |
| M | Erros e vazios | Erro de 13 px no topo; "0 de 0 registros" durante o erro | Parece que não há registros | Componente de estado no lugar da tabela | I |
| M | Tabelas | Letra de 13 px nas tabelas e 16 px nos botões; quebras feias a 1024 px | Leitura cansativa | 14 a 15 px; `nowrap` nas colunas curtas | I |
| B | Novo usuário | Caixa marcada que não pode ser desmarcada; senha digitada às cegas | Ruído | Uma frase no lugar da caixa; "Mostrar senha" | I |
| B | Testes visuais | Sincronização configurada nunca é capturada; **a API fictícia dá "Cancelar" ao coordenador** (`fixtures.ts:169`) | Defeitos e permissões erradas ficam fora da revisão | Cenários ok, atrasada, suspensa e em andamento; tirar as permissões da fixture da matriz real (`papeisPermitidos`) | I |

### 2.5 Telas e recursos sem interface (fora do escopo, registrados)
- **Modelos e blocos padrão.** As ações `gerenciar_blocos` e `gerenciar_templates` (só admin, `permissoes.ts:21-22`) não têm tela. A aprovação formal do modelo é registrada pelo setup (`apps\api\src\setup\aprovacao-modelo.ts`). Uma tela para isso precisa de spec própria e não pode contornar a aprovação formal (princípio V). Fica fora deste inventário.
- **Cancelar rascunho.** A matriz prevê `cancelar_rascunho` (`permissoes.ts:16`), mas a auditoria não achou endpoint nem tela para descartar um rascunho de DOF ou DTC. Rascunhos abandonados ficam para sempre na fila "Rascunhos". Precisa de decisão (D10).

---

## 3. Alterações radicais recomendadas

### R1. Menu organizado por objetivo, com subtítulos e contadores
- **Como fica:** Início · Servidores · DOFs · DTCs · Documentos emitidos · **Dados** (só admin) · **Administração** (só admin).
- **Subtítulos:** "DOFs · Declarações de ocorrências funcionais" (seguir D7), "DTCs · IPAM, Comissionado e INSS", "Dados · Importar planilhas e atualização automática". O estilo para isso já existe em `estilos.css:47`.
- **Contadores:** "Devolvidas a mim" (DOFs e DTCs) e "Aguardando minha conferência" (só para quem tem `receber_encaminhamento`: coordenador e admin). As abas das listas já mostram contadores (`dtcs-devolvidas\analista-1366x768-dados.png`), e esse dado pode ser reaproveitado.
- **Por quê:** hoje "Histórico" colide com histórico funcional e financeiro; a entrada de dados fica espalhada por 3 níveis e 2 seções; o admin entra em Usuários, a tarefa menos frequente.
- **Ganho:** de 1 a 2 cliques a menos em toda tarefa de dados (o pull com verificação do resultado passa de 8 para 3 cliques). O operador vê o trabalho pendente sem abrir as filas.

### R2. Início como "área de trabalho" com Minhas pendências
- **Cartões com contador e link direto, por perfil:**
  - **Analista:** Meus rascunhos, Devolvidas a mim, Encaminhadas por mim (para retirar ou cobrar).
  - **Coordenador:** também Encaminhadas a mim e Conferidas para emitir. Cada cartão mostra "Emissão indisponível: modelo aguardando aprovação" quando for o caso.
  - **Admin:** última importação, problemas abertos, próxima atualização automática, usuários bloqueados, exclusões pendentes ou com falha.
- **Cada cartão abre direto o documento** quando há só um, ou a lista filtrada.
- **"Continuar de onde parei":** os 5 últimos documentos e servidores abertos. A tela guarda só identificadores, nunca nome ou CPF no navegador, e busca os nomes na API.
- **Busca:** fica no topo de todas as telas, com o atalho "/". O Início não lista ninguém sem busca.
- **Por quê:** a tela inicial mostra 50 CPFs que ninguém pediu (princípio VII) e esconde o que importa.
- **Ganho:** retomar uma devolvida passa de 3 cliques mais leitura para 1 clique.

### R3. Ficha do servidor como centro das ações, com rota própria
- **Rota:** `#/servidor/{pessoaId}?vinculo={vinculoId}&aba={resumo|funcional|financeiro|dependentes|documentos}`. A rota leva só identificadores opacos, nunca CPF ou nome.
- **Faixa fixa:** nome, CPF mascarado, seletor de vínculo e os botões **Nova DOF** e **Nova DTC ▾** (IPAM, Comissionado, INSS), ocultos para o admin.
- **Atalho "Nova DOF a partir da última emitida":** aparece quando existe uma DOF emitida do mesmo vínculo. Usa a cópia de emissão que já existe (`api.copiarEmitido`). O rascunho novo mostra o que difere do cadastro atual. A emissão original não muda.
- **Abas:**
  - Resumo: vínculos em tabela, uma linha cada.
  - Histórico funcional: tabela.
  - Histórico financeiro: tabela agrupada em Salário, Comissão e Vantagem, sem somatórios.
  - Dependentes.
  - Documentos (n): linhas que abrem o documento.
- **Por quê:** hoje são 8.700 px de cartões no pior caso, dois padrões para criar documento e históricos ilegíveis.
- **Ganho:**
  - DTC a partir da ficha: de 3 a 4 cliques com rolagens para 2 cliques, sem rolagem.
  - Histórico financeiro: de 4 cliques e muitas telas para 1 clique, com cerca de 20 registros por tela.
  - Retomar um documento: de 4 a 5 cliques para 2.
  - F5, Voltar e link passam a funcionar.

### R4. Assistente de documento em etapas, com gravação única e prévia lateral recolhível

**DOF, em 3 etapas:**
1. **Lançamentos:**
   - datas;
   - T/S e P/F acumulados antes do período, com a origem (`calculo-dof.tsx:91-93`);
   - tabela anual gerada sozinha, totais ao vivo;
   - painel lateral "Histórico funcional no período", só leitura;
   - dados do servidor como resumo com "Ajustar".
2. **Texto e processo:** blocos, sugestões revisáveis do histórico e número do processo.
3. **Concluir:** verificação automática e a escolha "Eu confiro agora" ou "Enviar ao coordenador".

**DTC, em 4 etapas:** Dados do servidor → Períodos → Cargos (Comissionado) ou Documentação (INSS) → Revisar e conferir. A IPAM não tem a etapa 3.

**Regras comuns:**
- Navegar entre etapas não grava. As alterações ficam marcadas como "não salvas", com aviso ao sair.
- "Salvar rascunho" num rodapé de 1 linha, disponível a qualquer momento, com **um** motivo por gravação.
- A ação final ("Encaminhar" ou "Conferir") grava antes as alterações pendentes no mesmo gesto e com o mesmo motivo. Na prática são duas chamadas à API, mas um clique do operador.
- Ajustes ao cadastro ("Ajustar nesta declaração") sempre pedem motivo e ficam marcados "Ajustado".
- Uma ação primária que muda conforme a etapa.
- Prévia à direita a partir de 1280 px; abaixo disso, numa gaveta. Botão "Ver em tela cheia".
- Legenda e grafia iguais das siglas na DOF e na DTC.
- Rotas `#/dofs/{id}` e `#/dtcs/{id}`.
- Atalhos: Ctrl+S salva; Enter e setas navegam pela grade; colar um bloco de valores preenche várias células. **Nenhum atalho de tecla única** para conferir, encaminhar, emitir ou excluir.

**Por quê:** hoje são 5 abas, 4 gravações, de 2 a 4 motivos, passos redundantes ("Preparar", "Calcular") e detalhe e editor separados na DTC.

**Ganho:**
- DOF nova até encaminhada: de cerca de 17 a 20 cliques, 1 a 4 motivos e 5 trocas de aba para cerca de 6 cliques e 1 motivo.
- DTC nova até conferida: de cerca de 13 cliques, 4 telas e 2 confirmações para cerca de 6 a 8 cliques, 1 tela e 1 confirmação.
- Corrigir uma DTC: de 8 cliques para 4.

### R5. Tela de revisão do coordenador e emissão em fila
- **Uma tela só** para DOF encaminhada, DOF conferida e DTC conferida. Prévia legível à esquerda. Painel fixo à direita com:
  - autor;
  - conferida por e em;
  - alertas ("Dados mudaram"; "Modelo deste tipo aguardando aprovação: emissão indisponível");
  - ☐ Revisei;
  - botão primário Conferir ou Emitir;
  - Devolver ao autor, que abre um diálogo com o motivo.
- **Depois de emitir:** "Emitir e abrir a próxima (N restantes)".
- **Lote:**
  - Seleção na própria tabela Conferidas e a barra "Revisar e emitir selecionadas (N)".
  - Abre uma fila com uma prévia grande por vez e os botões [Emitir e próxima], [Pular] e [Devolver].
  - A prévia já aparece aberta. O botão diz "Revisei e autorizo: emitir", o que mantém a autorização individual que o lote atual exige (`emissao-em-lote.tsx:153-160`) sem um clique a mais.
  - No fim, um resumo com números e PDFs.
  - Os inelegíveis continuam visíveis, com o selo "Dados mudaram: devolver".
- **Por quê:** hoje a decisão ocupa 2 telas (cerca de 12 cliques), a emissão individual custa cerca de 6 cliques e uma rolagem, e o lote custa 3N+3 cliques.
- **Ganho:** de 2 a 3 cliques por documento, sem rolagem. Lote de 10 DOFs: de 33 para cerca de 15 cliques (4 para abrir a fila, 10 emissões, 1 no resumo), com revisão de cada documento.

### R6. Área "Dados" com assistente de importação
- **Três rotas:**
  - **Importar planilhas:**
    - 3 passos: Arquivo → Conferir → Gravar.
    - Cartões Dados Funcionais, Histórico Funcional, Histórico Financeiro e Dependentes (opcional), cada um com "Baixar modelo".
    - Abas reconhecidas sozinhas e mostradas para confirmação.
    - Botão "Gravar no SisDoc (120 novos, 45 atualizados)" junto do resumo.
  - **Importações realizadas:** planilha e atualização automática juntas, com totais e problemas na própria linha, CSV e "Desfazer" (com o motivo quando estiver indisponível).
  - **Atualização automática.**
- **Regra:** a importação só sinaliza problemas. Nenhuma correção ou complementação automática (princípio II). A lista de problemas sai sem CPF, nome ou valores.
- **Ganho:**
  - Importar: de 9 a 13 cliques e 2 a 4 rolagens para 5 cliques, sem rolagem obrigatória.
  - Conferir os problemas de uma importação: de 4 cliques mais rolagem para 2.

### R7. Documentos emitidos com busca no servidor; Auditoria que responde perguntas
- **Documentos emitidos:**
  - Busca paginada no servidor por número, nome, matrícula, período, tipo e situação, sem o teto de 5 ou 50.
  - Escopo por perfil: o analista vê as próprias emissões; coordenador e admin veem todas, com a consulta auditada.
  - A tela abre em "Minhas emissões". A busca geral roda só quando o operador pesquisa, o que evita exibir dados de terceiros sem finalidade.
  - Linhas de uma altura. Ações em diálogo, conforme a permissão.
- **Auditoria:** filtros no servidor (período, usuário, ação, documento ou matrícula), ação em frase, usuário com nome e matrícula, CSV.
- **Ganho:** tarefas hoje impossíveis (achar a emissão número 51 ou mais; descobrir quem fez uma ação) passam a 2 ou 3 cliques.

### R8. Rotas próprias e título por tela (base para as demais)
- Rotas como `#/servidores`, `#/servidor/{id}`, `#/dofs/{id}`, `#/dtcs/{id}`, `#/dados/importar` e `#/dados/importacoes`.
- **O termo buscado não vai para a URL.** Um CPF ou nome em `#/servidores?q=` ficaria no histórico do navegador (princípio VII). O termo fica no estado da sessão (`sessionStorage`), e a rota leva só identificadores.
- `document.title` por tela, também sem nome nem CPF (por exemplo, "DOF em rascunho · SisDoc").
- Trilha de navegação ("DOFs › Rascunhos › Nome").
- Manter os aliases das rotas antigas (`rotas.ts:6-10`).
- **Ganho:** F5 e Voltar deixam de perder o contexto; os links podem ser compartilhados; o leitor de tela anuncia a página (WCAG 2.4.2).

---

## 4. Inventário das telas necessárias

Situação: **Existe** (fica como está ou com ajuste pequeno) · **Muda** (reestruturada) · **Nova** · **Some**.

| # | Tela | Situação | Perfis | Propósito e conteúdo | De onde se chega | Rota proposta |
|---|---|---|---|---|---|---|
| 1 | Login | Existe (ajustes) | Todos | Matrícula e senha (colar permitido); erro dentro do cartão; sem indicador de sincronização; aviso "Sessão expirada, entre de novo", que volta à tela de origem | Endereço do sistema; Sair; sessão expirada | `#/login` |
| 2 | Troca de senha | Existe (ajustes) | Todos | Nova senha e confirmação, conferidas ao vivo; entrada direta depois, se a política permitir (D5) | Primeiro acesso; senha redefinida | `#/senha` |
| 3 | Início (Minhas pendências) | Muda | Analista, coordenador | Cartões com contadores (rascunhos, devolvidas, encaminhadas por mim; encaminhadas a mim e prontas para emitir só para o coordenador); "Continuar de onde parei"; nenhuma lista de pessoas | Menu; depois do login | `#/inicio` |
| 4 | Painel do admin | Nova (variante do Início) | Admin | Última importação, problemas abertos, próxima atualização, usuários bloqueados, exclusões pendentes ou com falha | Menu; depois do login | `#/inicio` |
| 5 | Resultados da busca | Muda (sai do Início) | Todos | "N pessoas para 'x'", agrupado por pessoa, CPF mascarado (D8), vínculos como etiquetas, paginação com Anterior | Busca do topo; "Voltar aos resultados" | `#/servidores` (termo na sessão) |
| 6 | Ficha › Resumo | Muda | Todos (admin sem ações de criação) | Faixa fixa (nome, CPF, seletor de vínculo, Nova DOF, Nova DTC ▾, "a partir da última emitida"); vínculos em tabela; aviso de matrícula sem vínculo | Resultados; Documentos; editor ("ver ficha") | `#/servidor/{id}?vinculo=&aba=resumo` |
| 7 | Ficha › Histórico funcional | Muda (era "Dados de referência") | Todos | Tabela ordenada por data, filtro por tipo, rótulos legíveis, cadastro completo recolhido | Aba da ficha | `…&aba=funcional` |
| 8 | Ficha › Histórico financeiro | Muda | Todos | Tabela agrupada em Salário, Comissão e Vantagem, em R$, sem somatórios | Aba da ficha | `…&aba=financeiro` |
| 9 | Ficha › Dependentes | Muda (sai do select) | Todos | Tabela de dependentes | Aba da ficha | `…&aba=dependentes` |
| 10 | Ficha › Documentos | Muda | Todos | Linhas clicáveis: Tipo, Vínculo, Situação no feminino, Responsável, Atualizado | Aba da ficha | `…&aba=documentos` |
| 11 | Diálogo "Novo documento" | Nova (substitui "Selecionar servidor" da DTC e o "Nova DOF → Início") | Analista, coordenador | Busca embutida, escolha do vínculo e do tipo (DOF, DTC IPAM, Comissionado, INSS) | "Nova DOF" e "Nova DTC" das listas e do Início | (diálogo) |
| 12 | Lista de DOFs | Muda | Todos (admin sem "Nova") | Abas Rascunhos, Encaminhadas, Devolvidas e Conferidas com colunas próprias; filtro; seleção para lote em Conferidas (só quem emite); "Retirar encaminhamento" na linha da Encaminhadas para o autor | Menu; Início | `#/dofs/{aba}` |
| 13 | Editor da DOF (assistente em 3 etapas) | Muda (5 abas viram 3 etapas) | Analista, coordenador (autor); admin conforme D1 | Lançamentos (com painel do histórico) · Texto e processo · Concluir; rodapé de 1 linha; prévia recolhível; trilha; faixa da última devolução | Ficha; diálogo 11; linha de Rascunhos ou Devolvidas | `#/dofs/{id}?etapa=` |
| 14 | Revisão do coordenador | Nova (junta o editor em modo leitura e a DOF conferida) | Coordenador; admin conforme D1 | Prévia legível e painel de decisão (Conferir, Emitir, Devolver); "Emitir e próxima"; aviso de modelo sem aprovação | Linha de Encaminhadas ou Conferidas; Início | `#/dofs/{id}/revisao` |
| 15 | Fila de emissão em lote | Nova (substitui o bloco fechado) | Coordenador, admin | Uma prévia por vez: "Revisei e autorizo: emitir", Pular, Devolver; resumo no fim | Conferidas › "Revisar e emitir selecionadas (N)" | `#/dofs/lote` e `#/dtcs/lote` |
| 16 | Documento emitido (resultado) | Existe (ajustes) | Coordenador, admin | Número, PDF (ou "PDF falhou; nova tentativa automática"), "Emitir e abrir a próxima", "Voltar à fila" | Depois de emitir | (no fluxo de 14 ou 15) |
| 17 | Lista de DTCs | Muda | Todos | Abas Rascunhos, Devolvidas e Conferidas (Encaminhadas sai, salvo D3); coluna Tipo; motivo da devolução na linha | Menu; Início | `#/dtcs/{aba}` |
| 18 | DTC (tela única em etapas) | Muda (junta detalhe e editor) | Analista, coordenador; admin conforme D1 | Dados · Períodos · Cargos (Comissionado) ou Documentação (INSS) · Revisar e conferir; faixa da devolução; linha do tempo | Ficha; diálogo 11; linha da lista | `#/dtcs/{id}?etapa=` |
| 19 | DTC conferida (decisão) | Muda | Coordenador, admin | Mesmo layout da tela 14: Emitir, Devolver… | Linha de Conferidas | `#/dtcs/{id}/revisao` |
| 20 | Documentos emitidos | Muda (era "Histórico") | Todos (analista: só as próprias; copiar: analista nas próprias e coordenador; **cancelar e excluir: só admin**) | Busca no servidor; linhas compactas; "Baixar PDF" e "Mais ações" conforme a permissão | Menu | `#/emitidos` |
| 21 | Diálogos Cancelar emissão / Excluir documento / Copiar como rascunho | Muda (eram painéis e telas inteiras) | Cancelar: admin. Excluir: admin. Copiar: analista (próprias) e coordenador | Quadro-resumo; motivo com contador; para excluir, digitar o número do documento (a tela monta a frase da API); estado "Exclusão em andamento" ou "falhou" | Telas 20, 12 e 17 | (diálogo) |
| 22 | Dados › Importar planilhas | Muda | Admin | Assistente Arquivo → Conferir → Gravar; cartões das planilhas; Baixar modelo; CSV de problemas | Menu Dados; painel do admin | `#/dados/importar` |
| 23 | Dados › Importações realizadas | Muda (era Importação › Cargas) | Admin | Forma, totais, situação e motivo; problemas na linha; Desfazer com motivo | Menu Dados; painel; resultado da importação ou da atualização | `#/dados/importacoes` |
| 24 | Dados › Atualização automática | Muda (era Sincronização) | Admin | Situação em frases; última e próxima atualização; "Atualizar agora"; resultado no cartão; instrução para a TI recolhida | Menu Dados; painel; aviso do cabeçalho | `#/dados/atualizacao` |
| 25 | Administração › Usuários | Existe (ajustes) | Admin | Etiquetas Inativo e Troca de senha pendente; diálogos Novo, Editar e Redefinir senha; descrição dos perfis tirada da matriz | Menu | `#/admin/usuarios` |
| 26 | Administração › Auditoria | Muda | Admin | Filtros no servidor; ação em frase; usuário com nome e matrícula; CSV | Menu | `#/admin/auditoria` |
| — | Modelos, blocos padrão e aprovação | **Sem tela (fora do escopo)** | Admin | A matriz prevê `gerenciar_blocos` e `gerenciar_templates`; a aprovação é feita pelo setup. Exige spec própria (princípio V) | — | — |
| — | "Selecionar servidor" (DTC) | **Some** | — | Substituída pela busca do topo e pelo diálogo 11 | — | — |
| — | Lista de 50 vínculos no Início | **Some** | — | Substituída por Minhas pendências e Resultados | — | — |
| — | Aba "Encaminhadas" das DTCs | **Some** (salvo D3) | — | Sempre vazia | — | — |
| — | Abas "Período" e "Conferência" e a tabela de resultado da DOF | **Some** | — | Absorvidas pelas etapas 1 e 3 | — | — |
| — | Seção "Emitir outro documento" da ficha | **Some** | — | Vira os botões da faixa fixa | — | — |
| — | Bloco "Emitir em lote" | **Some** | — | Vira a fila (tela 15) | — | — |

---

## 5. Passo a passo das telas por objetivo

Formato: **tela → o que o operador vê → o que faz → o que acontece**. Os cliques contam a partir de uma tela qualquer, depois do login. Os números de hoje vêm das avaliações e são estimativas.

### (a) Encontrar um servidor e consultar a ficha e os históricos (todos os perfis)
1. **Qualquer tela, cabeçalho.** O operador vê o campo "Nome, CPF ou matrícula (atalho /)". Digita e tecla Enter. Abre Resultados, e o termo continua no campo. A busca só roda com Enter, nunca enquanto ele digita: cada busca é auditada e expõe dados.
2. **Resultados.** Vê "3 pessoas para 'termo'", com CPF mascarado e os vínculos como etiquetas ("15-1 · Cargo · Ativo"). Clica na etiqueta do vínculo (1). Abre a ficha com esse vínculo ativo. Se a busca por CPF ou matrícula acha uma pessoa só, a ficha abre direto, sem destacar vínculo quando houver mais de um.
3. **Ficha › Resumo.** Vê a faixa fixa e a tabela de vínculos. Clica em "Histórico funcional" (2).
4. **Ficha › Histórico funcional.** Vê uma tabela ordenada por data (Tipo de registro, Início, Fim, Dias, Portaria) com filtro por tipo. Lê cerca de 20 registros por tela.
5. **Ficha › Histórico financeiro** (3). Vê os grupos Salário, Comissão e Vantagem, em R$.
6. **"Voltar aos resultados"** (4). Volta à mesma busca, no mesmo ponto da lista.

**Hoje:**
- A lista geral de 50 vínculos aparece antes de buscar.
- Busca (1) → rolar → "Ver vínculos" (2) → rolar até o fim da ficha → select de vínculo (3) → select de tipo (4) → rolar além do cadastro → blocos de cerca de 600 px por registro.
- Trocar para o financeiro recarrega e exige rolar de novo. "Trocar servidor" perde o termo.

**Ganho:** cerca de 1 clique a menos e, sobretudo, de dezenas de telas de rolagem para quase nenhuma.

### (b) Preparar e encaminhar uma DOF (analista)
1. **Ficha › faixa fixa.** Com o vínculo certo ativo, o analista clica em **Nova DOF** (1). Se houver DOF emitida do mesmo vínculo, pode escolher "a partir da última emitida". Abre `#/dofs/{id}` na etapa 1. Pela lista de DOFs, o diálogo de busca e vínculo acrescenta 2 cliques.
2. **Etapa 1 · Lançamentos.**
   - Vê uma linha de resumo do servidor com "Ajustar nesta declaração", o Início (admissão já preenchida, vinda do cadastro) e o Fim.
   - Se for preciso, preenche o acumulado anterior de T/S e P/F e a origem. Numa DOF copiada, vêm sugeridos com a origem "DOF/2026/n".
   - Digita o Fim. A tabela anual aparece com a largura toda, a legenda das siglas e o painel "Histórico funcional no período" ao lado, só para leitura.
   - Lança os dias; Enter desce para a célula de baixo; pode colar valores de uma planilha. Os totais se atualizam ao vivo.
   - Se sobrarem campos vazios, a tela destaca as células e mostra a caixa explícita "Tratar estes 3 campos vazios como zero", a mesma confirmação de hoje (`calculo-dof.tsx:121-125`). Nada vira zero sem essa confirmação.
3. **Rodapé.** "Próximo: texto" (2). Não precisa salvar ainda: as alterações ficam marcadas como não salvas. Pode salvar a qualquer momento com Ctrl+S ou "Salvar rascunho".
4. **Etapa 2 · Texto e processo.** Vê o número do processo, as seções do documento com "+ Adicionar texto" e o painel lateral "Sugestões do histórico funcional", que já existe. Preenche e clica em "Próximo: concluir" (3).
5. **Etapa 3 · Concluir.**
   - A verificação de pendências roda sozinha. Cada bloqueio tem "Corrigir", que leva à etapa certa.
   - Se estiver tudo certo, vê a escolha "Eu confiro agora" / **"Enviar para um coordenador"**.
   - Escolhe enviar e o último destinatário já vem sugerido; confirma ou busca outro (4).
   - Abre a prévia em tela cheia, se quiser; marca "Revisei a prévia" (5).
   - Digita **um** motivo (exigido pela regra atual; ver D4) e clica em **Salvar e encaminhar** (6).
6. **Resultado.** A DOF aparece em "Encaminhadas" com "Encaminhada a: X, desde dd/mm". O autor pode "Retirar encaminhamento" na linha enquanto o coordenador não agir.

**Hoje:**
- busca (1) → Ver vínculos (2) → Calcular DOF (3) → aba Período, Fim, "Preparar tabela" (4) → tabela com rolagem nos dois sentidos → marcar a confirmação (5) → "Calcular DOF" (6) → rolar até o motivo → Salvar (7);
- aba Dados, Processo, motivo, "Salvar processo" (8–9);
- aba Blocos, adicionar, ativar, motivo, salvar (10–13);
- aba Conferência (14) → rolar até Encaminhamento → "Escolher coordenador" (15) → select paginado (16) → Encaminhar (17).

**Ganho:** de cerca de 17 a 20 cliques, 1 a 4 motivos, 4 botões de salvar e 5 trocas de aba para cerca de 6 cliques, 1 motivo, 1 gravação e nenhuma troca de aba.

### (c) Conferir, devolver ou emitir uma DOF (coordenador), inclusive em lote

**Conferir uma DOF encaminhada**
1. **Início.** O coordenador vê o cartão "Aguardando minha conferência (3)" e clica (1). Abre a primeira DOF na tela de revisão.
2. **Revisão.** Vê a prévia legível e o painel fixo com o autor, a data de encaminhamento e os alertas. Marca ☐ Revisei (2) e clica em **Conferir** (3). Se D2 permitir, vê também "Conferir e emitir". O painel oferece "Abrir a próxima".

**Devolver**
1. Na mesma tela, clica em **Devolver ao autor** (2).
2. Digita o motivo no diálogo e confirma (3).
3. O autor vê a faixa "Devolvida por X em dd/mm: motivo", que já existe na DOF.

**Emitir uma DOF**
1. **Início › "Prontas para emitir (N)"** (1). Se o modelo DOF não tiver aprovação formal, o cartão diz "Emissão indisponível: modelo aguardando aprovação", e o coordenador não perde tempo revisando.
2. **Revisão.** Vê "Conferida por Y em dd/mm" e, se for o caso, "Dados mudaram". Marca Revisei (2) e clica em **Emitir DOF** (3).
3. **Documento emitido.** Vê o número oficial, "Baixar PDF" e **"Emitir e abrir a próxima (N restantes)"** (4).

**Emitir em lote**
1. **DOFs › Conferidas** (1–2). A tabela tem uma coluna de seleção. Os inelegíveis aparecem com a caixa desabilitada e o selo "Dados mudaram: devolver".
2. Marca "Selecionar todas as elegíveis" (3) e clica em **Revisar e emitir selecionadas (10)** (4).
3. **Fila.** Vê uma prévia aberta por vez e os botões [Revisei e autorizo: emitir] (+1 por documento), [Pular] e [Devolver].
4. **Resumo** (+1). Vê os números emitidos, a situação dos PDFs e "Baixar todos".

**Hoje:**
- Encaminhada até conferida: DOFs, Encaminhadas, linha, aba Conferência, Verificar, marcar, Conferir = 7 cliques, no editor em modo leitura.
- Emitir: outra tela, com Conferidas, linha, rolar, marcar, Emitir, Baixar, Voltar = cerca de 7 cliques.
- Lote: 3N+3 cliques (33 para 10 DOFs), com prévias empilhadas e os inelegíveis fora da seleção, sem aviso.

**Ganho:** de 2 a 3 cliques por decisão, numa tela, sem rolagem. Lote de 10: cerca de 15 cliques contra 33.

### (d) Preparar uma DTC IPAM, Comissionado ou INSS (analista)
1. **Ficha › faixa fixa.** O analista clica em **Nova DTC ▾** (1) e escolhe o tipo (2). Abre `#/dtcs/{id}` na etapa 1. Pela lista, o diálogo de busca, vínculo e tipo custa cerca de 3 cliques; o tipo escondido no filtro deixa de existir.
2. **Etapa 1 · Dados do servidor.** Vê os dados em leitura, com "Ajustar" por linha. CPF, nome e matrícula pedem confirmação extra. Normalmente só confere. O cabeçalho mostra "matrícula 15 · vínculo 1".
3. **Etapa 2 · Períodos.** Vê Início e Fim, a grade com cabeçalho agrupado (Deduções: Faltas, T/S, P/F, I/P, Outros; Incorporações: PB, PV, Licença-prêmio), a legenda, a coluna Ano fixa e o painel "Histórico funcional no período". Digita os dias. Sugestões pré-preenchidas só se D6 for aprovada.
4. **Etapa 3, conforme o tipo:**
   - **IPAM:** não há esta etapa.
   - **Comissionado:** "Cargos em comissão" (7 campos por cargo); remover oferece "Desfazer".
   - **INSS:** "Documentação-base e observações".
5. **Etapa 4 · Revisar e conferir.**
   - Vê os totais, o processo, as pendências com "Ir para o campo" e a prévia.
   - Vê o aviso aplicável ao tipo, como "Totais da DTC Comissionado inferidos" ou "Modelo INSS provisório", uma única vez.
   - Digita um motivo (regra atual), marca "Conferi a prévia com os documentos" (3) e clica em **Salvar e conferir** (4).
   - A DTC vai para Conferidas. A linha do tempo mostra "Conferida por você em… → Aguardando emissão (coordenador)".

**Hoje (Comissionado pela lista):**
- DTCs (1) → filtro de tipo (2–3) → "Nova DTC Comissionado" (4) → tela sem campo de busca → busca no topo e Enter (5) → Selecionar (6);
- Identificação com 17 campos (cerca de 1.300 px) → Períodos (7), com colunas escondidas → Cargos (8);
- "Revisar e salvar", que só troca de aba (9) → confirmação (10) → Salvar (11);
- detalhe → caixa (12) → Conferir (13).

**Ganho:** de cerca de 13 cliques, 4 telas e 2 confirmações para cerca de 4 a 6 cliques a partir da ficha (6 a 8 pela lista), 1 tela e 1 confirmação.

### (e) Corrigir uma DTC devolvida e emitir uma DTC
**Hoje a DTC é conferida pelo próprio autor e não tem encaminhamento.** D3 decide se passa a seguir o fluxo da DOF.

**Analista corrige uma DTC devolvida**
1. **Início › "Devolvidas a mim (2)"** (1), ou a aba Devolvidas, que já mostra na linha o motivo, quem devolveu e quando.
2. **DTC.** Vê a faixa "Devolvida por X em dd/mm: motivo" com "Ir para a etapa" (2). Corrige no lugar, vai à etapa 4, digita o motivo, marca a caixa e clica em **Salvar e conferir** (3–4).

**Coordenador emite**
1. **DTCs › Conferidas** (1–2). Vê a coluna Tipo com etiqueta e "Conferida por · em". Se o tipo não tiver modelo aprovado, a linha mostra "Emissão indisponível". Clica na linha (3).
2. **Decisão.** Vê a prévia e a barra "Emitir / Devolver…". Clica em **Emitir** (4). Abre um diálogo de resumo (tipo, servidor, matrícula, totais) no lugar do `window.confirm`. Confirma (5). Chega ao documento emitido, com "Emitir e abrir a próxima".
3. **Devolver:** "Devolver…" → diálogo com o motivo → Devolver.
4. **Lote:** a mesma fila do item (c).

**Hoje:**
- A devolvida não mostra o motivo; o analista pergunta por fora e depois faz cerca de 8 cliques de correção.
- A emissão custa 5 cliques, com `window.confirm`.
- "Devolver" fica abaixo da dobra a 768 px.

**Ganho:** a devolvida é resolvida no sistema em cerca de 4 cliques; a emissão continua com cerca de 5 cliques, com confirmação informativa e sem rolagem.

### (f) Importar as planilhas e tratar os problemas (admin)
1. **Menu Dados › Importar planilhas** (1). O admin vê:
   - os cartões Dados Funcionais ("uma linha por vínculo"), Histórico Funcional ("uma linha por registro"), Histórico Financeiro ("uma linha por período de Salário, Comissão ou Vantagem") e Dependentes (opcional);
   - em cada cartão, as colunas obrigatórias e **Baixar modelo**;
   - a área "Arraste o arquivo ou clique para escolher";
   - a opção "Conferir ausências: quem está no SisDoc e não veio no arquivo será listado (nada é apagado)".
2. **Passo Arquivo.** Escolhe o arquivo (2). O sistema mostra que planilha reconheceu em cada aba, e o admin pode trocar. Clica em **Conferir arquivo** (3). Nada é gravado ainda.
3. **Passo Conferir.**
   - Vê o resumo em frases ("120 novos · 45 atualizados · 8 linhas com problema").
   - Vê a tabela por planilha e os problemas agrupados com planilha, linha real e "O que fazer", sem CPF, nome ou valores. Nada é corrigido pelo sistema.
   - Vê "Baixar lista de problemas (CSV)" e a barra fixa [Voltar] / **[Gravar no SisDoc (120 novos, 45 atualizados)]**.
   - Clica em Gravar (4); um diálogo repete os totais; confirma (5).
4. **Passo Gravado.** Vê "Importação gravada em 25/11 08:00" e "Ver em Importações realizadas".
5. **Problemas depois:** em **Dados › Importações realizadas** (1), cada linha mostra quando, a forma, os totais e a situação. "Ver problemas" (2) expande a linha com o CSV. "Desfazer…" abre um diálogo com o que será revertido, ou aparece desabilitado com o motivo.

**Hoje:**
- Importar: Administração (abre em Usuários) → Importação → "Choose File" → escolher "tabela" (e "Consultar abas" no XLSX) → "Validar pacote" → rolar até o relatório → voltar para cima → "Gravar carga" → `window.confirm` sem totais. São de 9 a 13 cliques e 2 a 4 rolagens.
- Problemas: 4 cliques por carga, mais rolagem até o painel identificado por UUID.

**Ganho:** importar com 5 cliques e decisão com os números à vista; problemas em 2 cliques.

*Depende das decisões D1 e D2 da proposta de importação e do adaptador das 3 planilhas, que ainda não existe.*

*Nota de 04/12/2026: a importação pelas 3 planilhas foi substituída pela base de 18 tabelas em CSV ([DADOS_E_IMPORTACAO.md](../DADOS_E_IMPORTACAO.md#formato-da-base-de-18-tabelas)). Os cartões de planilha e as abas deste roteiro e da seção 4 dão lugar aos da spec da importação da base de 18 tabelas.*

### (g) Acompanhar a atualização automática (admin; o aviso no cabeçalho vale para todos)
1. **Cabeçalho (todos).** Vê "Dados de 25/11 08:00". Com atraso, vê um ícone e "Dados de 23/11: confira antes de emitir". O detalhe técnico fica só para o admin. Cobrir a importação por planilha exige um campo novo na API (inferido).
2. **Dados › Atualização automática** (1, admin).
   - **Configurada:** cartões Última atualização, Próxima e Resultado, e situações em frase.
   - **Não configurada:** um bloco só, "A atualização automática não está ativa. Os dados chegam pela importação de planilhas", com o link "Importar planilhas" e a instrução técnica recolhida em "Para a equipe de TI".
3. **"Atualizar agora"** (2). Um diálogo pede confirmação (3). O resultado aparece no cartão, com link para a importação gerada.

**Hoje:** Administração → Sincronização → "Pull incremental agora" → confirm → Atualizar → Importação → Cargas → Ocorrências = 8 cliques em 2 seções.

**Ganho:** 3 cliques numa seção só, com o estado dos dados em texto para todos.

### (h) Gerir usuários e consultar a auditoria (admin)
**Criar um usuário**
1. **Administração › Usuários** (1). Vê as etiquetas "Inativo" e "Troca de senha pendente". Clica em **Novo usuário** (2).
2. **Diálogo.** Vê matrícula, nome, e-mail e perfil, com a descrição tirada da matriz:
   - "Analista: consulta servidores, prepara, confere e encaminha DOF e DTC; não emite";
   - "Coordenador: também recebe encaminhamentos, devolve e emite; vê as emissões de todos";
   - "Administrador: dados, usuários e auditoria; cancela e exclui emissões; não cria rascunhos".

   Vê a senha inicial com "Mostrar senha". Clica em **Criar usuário** (3).

**Editar ou desativar**
1. Filtra a lista e clica em **Editar** na linha (2). Com mais de 50 usuários, a busca precisa ser feita no servidor (inferido).
2. **Diálogo** com a matrícula em destaque e só leitura. Altera e salva (3).
   - Desativar alguém ou mudar o próprio perfil pede confirmação.
   - Fechar com alterações pendentes também pede confirmação.
3. **Redefinir senha:** "Redefinir senha…" → diálogo → digitar duas vezes → Redefinir (3 cliques).

**Auditoria**
1. **Administração › Auditoria** (1). Vê os filtros Período, Usuário, Ação e Documento ou matrícula.
2. Preenche e clica em **Filtrar** (2). Vê Data, Usuário (nome e matrícula), Ação em frase e Alvo ("DOF/2026/12", "matrícula 15-1"), com paginação Anterior e Próxima. Pode clicar em "Exportar CSV" (3).

**Hoje:** o painel de edição abre fora da tela; a auditoria mostra códigos crus e UUIDs, com filtro só na página.

**Ganho:** editar em 3 cliques, sem rolagem; a auditoria responde perguntas em 2 ou 3 cliques.

### (i) Localizar, baixar e cancelar um documento emitido
**Localizar e baixar (todos, no escopo de cada perfil)**
1. **Menu Documentos emitidos** (1). Vê a busca por número, nome, matrícula e período, os filtros Tipo e Situação, e linhas de uma altura: Número · Servidor · Emitida em · Situação · PDF.
2. Digita "DOF/2026/1" ou a matrícula. A busca roda no servidor, paginada. Clica em **Baixar PDF** (2).
3. **PDF com falha persistente:** "Gerar PDF novamente", se a API permitir, ou a orientação "Avise o administrador".

**Cancelar (só admin; `cancelar_emitido`, `permissoes.ts:17`)**
1. Na linha, **Mais ações** (2) › **Cancelar emissão…** (3).
2. **Diálogo** com o resumo (número, servidor, data), o motivo com contador e a frase "O cancelamento é definitivo; o número não é reutilizado e o motivo fica registrado".
3. Clica em **Cancelar emissão DOF/2026/1** (4). A linha mostra "Cancelada"; o filtro e a posição ficam como estavam.

O coordenador não vê "Cancelar". As capturas atuais mostram essa ação por erro da fixture. Se o coordenador precisar pedir um cancelamento, ver D9.

**Hoje:**
- Histórico (1) → escopo "Todas (50 últimas)" (2–3) → filtrar só o que já foi carregado. Uma emissão fora das 50 últimas (ou das 5, em "Minhas") não pode ser achada.
- "Cancelar" (4) troca a tela inteira → motivo → marcar (5) → confirmar (6) → volta à lista recarregada, sem o filtro.

**Ganho:** de 2 a 3 cliques a menos e, principalmente, o fim do teto de 5 ou 50.

### (j) Corrigir um documento já emitido (objetivo que faltava)
1. **Documentos emitidos** (1). O analista, na própria emissão, ou o coordenador acha a emissão e abre **Mais ações › Copiar como rascunho** (2–3). O diálogo diz "A emissão original não é alterada" e confirma (4). Essa permissão já existe (`emissoes.ts:220`); o admin não copia porque não cria rascunho.
2. **Abre direto o rascunho novo** (`#/dofs/{id}` ou `#/dtcs/{id}`), em vez da mensagem atual que manda procurar em "Meus rascunhos". A faixa diz "Cópia de DOF/2026/1".
3. Segue (b) ou (d) até conferir, e depois (c) ou (e) até a nova emissão.
4. **Cancelar a emissão antiga:** o admin segue (i). O diálogo sugere citar no motivo o número da emissão que a substitui.

**Hoje:**
- A cópia fica escondida no Histórico, que só lista 5 ou 50.
- A mensagem aponta uma aba que não existe.
- O operador procura o rascunho na lista.
- O cancelamento depende do admin, sem nenhum aviso de que ele precisa ser feito.

**Ganho:** cerca de 3 cliques e nenhuma busca para chegar ao rascunho de correção. Fica explícito que a emissão antiga continua válida até o admin cancelá-la.

---

## 6. Requisitos não funcionais de interface

**Acessibilidade (meta: WCAG 2.2 AA)**
- **Estado desabilitado:** visível em todas as variantes de botão (`estilos.css:16` contra `:155` e `:165`). O motivo do bloqueio fica em texto ao lado, nunca só em `title`.
- **Contraste:** pelo menos 3:1 para bordas de campos (a busca do topo tem cerca de 1,4:1) e 4,5:1 para textos. As abas do editor (13 px, #536b7a) precisam ser revistas.
- **Cor:** nenhuma informação só por cor. O indicador de sincronização vira texto.
- **Foco:**
  - visível em todos os controles;
  - vai para o painel, diálogo ou resultado que abrir, e volta à origem quando o diálogo fecha;
  - erros recebem foco e `aria-describedby`.
- **Leitura de tela:**
  - `document.title` (sem dados pessoais) e h1 visível por tela;
  - contagem de resultados em `aria-live`;
  - `aria-pressed` nos modos;
  - papéis corretos em abas e etapas.
- **Alvos:** no mínimo 24x24 px; 44 px nos alvos principais. Rótulo clicável nas caixas de seleção. Select de zoom com 32 px ou mais.
- **Autenticação:** colar a senha e gerenciador de senhas permitidos (WCAG 3.3.8), com `autoComplete` correto.
- **Zoom e reflow:** a 150% ou 200%, nenhuma barra de abas quebra em várias linhas e nenhum rodapé fixo ocupa mais de 15% da altura.
- **Texto:** tabelas com 14 a 15 px; controles com 16 px; erro com no mínimo 16 px.
- **Teclado:**
  - "/" foca a busca (já existe);
  - Ctrl+S salva o rascunho;
  - Enter e setas navegam nas grades;
  - Esc fecha diálogos;
  - nenhum atalho de tecla única dispara ação irreversível ou de efeito jurídico (conferir, encaminhar, emitir, cancelar, excluir, gravar importação).

**Largura de 1024 px (e janela dividida)**
- Sem rolagem horizontal da página. Tabelas largas rolam dentro de um contêiner que indique as colunas ocultas, com a primeira coluna fixa.
- Barra lateral recolhível abaixo de 1280 px.
- Editores em uma coluna abaixo de 1280 px, com a prévia numa gaveta ou em "Ver prévia".
- Datas, números, CPF, matrícula, situação e número do documento com `nowrap`. Fim de `overflow-wrap: anywhere` nas colunas numéricas.
- Capturas de todas as telas principais a 1024x768 e com zoom de 150%, inclusive Dados e Administração.

**Estados**
- **Componente único de estado**, sempre no lugar do conteúdo:
  - carregando: esqueleto;
  - vazio: frase própria e a próxima ação;
  - erro: o que falhou, se algo se perdeu, [Tentar de novo] e a quem recorrer.
- **Estados que faltam hoje:**
  - "Emissão indisponível: modelo de {tipo} aguardando aprovação formal" nas filas e nas telas de decisão;
  - "Exclusão em andamento" e "Exclusão falhou";
  - "PDF falhou; nova tentativa automática", que já aparece no Histórico e deve valer em toda a interface;
  - "Sessão expirada": volta à mesma tela depois do login, e as edições não salvas ficam protegidas pelo aviso de saída.
- **Faixa global:** só para sessão expirada ou sistema fora do ar.
- **Durante erro ou carregamento:** filtros, contadores e paginação escondidos.
- **Paginação:** um componente só, "‹ Anterior · 51–100 de N · Próxima ›". Nas listas por cursor, o navegador guarda a pilha de cursores.
- **Ações destrutivas ou irreversíveis** (excluir, cancelar emissão, desfazer importação, gravar importação, emitir): diálogo próprio com o resumo do objeto. Nunca `window.confirm`.
- **Alterações não salvas:** indicador visível e confirmação ao sair, inclusive na edição de usuário.
- **Remover itens digitados** (período, cargo, bloco): aviso temporário com "Desfazer".
- **Testes visuais:**
  - incluir as telas sem captura;
  - Sincronização configurada, atrasada e suspensa;
  - relatório de importação validado;
  - modelo sem aprovação;
  - exclusão pendente;
  - novas rotas;
  - **tirar as permissões das fixtures de `papeisPermitidos`**, para que as capturas não mostrem ações que a API recusa.

**Conformidade com a constituição (vale para todas as fatias)**
- **Princípio II (o sistema não corrige o dado):**
  - nenhum preenchimento automático de dias, datas ou cargos sem confirmação explícita;
  - sugestões aparecem como "sugestão revisável", com a referência do registro de origem, seguindo o padrão de `blocos-dof.tsx:236`;
  - vazio só vira zero com a confirmação que já existe;
  - a importação só sinaliza.
- **Princípios III e V:** nenhum número derivado novo na tela (totais financeiros, por exemplo) sem regra escrita em spec. Os avisos de limite do documento (regra ou modelo provisório, totais inferidos) continuam visíveis, unificados.
- **Princípio V (modelos):** mudar telas e prévias de tela não exige nova aprovação. Mudar o PDF exige, e isso inclui título, campos, siglas, separação matrícula/vínculo e o selo de prévia quando ele sai do mesmo renderizador. Toda mudança perto do renderizador precisa de teste de regressão do PDF.
- **Princípio VII:**
  - CPF mascarado nas listas (D8);
  - nenhum CPF ou nome em URL, título de aba ou armazenamento do navegador;
  - nenhuma lista de pessoas sem busca, na tela e na API;
  - nenhuma busca enquanto o operador digita (cada consulta é auditada);
  - leitura de motivo cifrado (devolução, cancelamento) também auditada.
- **Rastreabilidade:** cada gravação que altera um documento continua registrando quem, quando, o valor original, o novo e o motivo (`dtcs.ts:98-112`). A simplificação reduz o número de gravações e de motivos digitados, não o registro.

**Textos e glossário** (aplicar o da proposta, seção 4.3)
- **Dados:** carga → importação; pacote → arquivo; tabela → planilha; pull e sincronização → atualização automática; validar → conferir; rejeitada → não gravada; divergente → para conferir; carga completa → conferir ausências.
- **Origem:** **cadastro** (dados no SisDoc) e **sistema de origem**. "Servidor" fica reservado para a pessoa.
- **Situações:** sempre no feminino (Rascunho, Encaminhada, Devolvida, Conferida, Emitida, Cancelada). A coluna não repete o nome da aba.
- **Ações:** "Nova DOF", "Nova DTC IPAM, Comissionado ou INSS", "Retirar encaminhamento", "Salvar e encaminhar", "Salvar e conferir".
- **Versões:** sai "revisão N", entra "salva em dd/mm hh:mm".
- **Termos técnicos:** snapshot, UUID, cifrado e idempotência saem ou são explicados.
- **Grafias:** "SisDoc" na interface; "Histórico" no menu vira "Documentos emitidos"; nome da DOF igual ao do modelo aprovado (D7).
- **Rótulos:** os de `packages\contratos\src\rotulos-carga.ts`. Valores com acento, caixa normal e R$ só na exibição.
- **Siglas da tabela anual:** uma grafia na tela para DOF e DTC, com legenda visível. O PDF segue o modelo aprovado.
- **Avisos:** um aviso de LGPD e auditoria, discreto. Um selo por situação ("Prévia — sem validade"; "Conferida — aguardando emissão"). O aviso de modelo aparece só para o tipo que ainda não tem aprovação. Frases afirmativas.

---

## 7. Ordem de entrega sugerida

Fatias independentes, cada uma num PR próprio, pelo procedimento normal de atualização da Produção, sem migração de banco. As fatias 1 a 3 são quase só de interface e de baixo risco.

| Fatia | Conteúdo | Por que nesta ordem | Risco para a Produção |
|---|---|---|---|
| **1. Correções imediatas** (2 a 3 dias) | CSS dos botões desabilitados e do `td.acoes`; colar senha e `autoComplete`; Início sem lista sem termo, **na tela e na API**; manter o termo e "Voltar aos resultados"; máscara e `nowrap`; remover "Emitir PDF · após conferir" e a aba Encaminhadas das DTCs; "Nova DTC" sem tipo escondido; mensagem de "sem vínculo"; "SisDoc"; "Copiar como rascunho" abrindo o rascunho criado; botão de nova tentativa no erro de Cargas; **corrigir a fixture de permissões** | Tira os maiores tropeços sem mudar fluxo | Muito baixo. Recusar `q` vazio é uma mudança pequena de API. Atualizar as capturas |
| **2. Textos, rótulos e estados** (3 a 4 dias) | Glossário; `ROTULOS_COLUNAS_CARGA`; `ROTULOS_DTC` e situações no feminino; legenda das siglas; componentes de estado e de paginação (pilha de cursores); "Dados de dd/mm hh:mm"; diálogos próprios no lugar de `window.confirm`; descrição dos perfis; avisos unificados por situação; estado "modelo sem aprovação" | Prepara linguagem e componentes | Baixo. Atualizar os testes de texto exato. Não mexer no renderizador do PDF, ou provar por regressão que o PDF não muda |
| **3. Motivo da devolução da DTC e colunas das filas** (2 a 3 dias) | A API devolve a última devolução da DTC, com decifração auditada e só a quem participa; faixa e coluna em Devolvidas; colunas próprias e filtro nas filas; Documentos do servidor clicáveis | Resolve o único defeito crítico de informação gravada e nunca exibida | Baixo. Acrescenta um campo a uma resposta da API |
| **4. Rotas e menu** (3 a 5 dias) | Rotas só com identificadores (termo na sessão); `document.title` sem dados pessoais; trilha; menu com subtítulos e contadores; "Documentos emitidos"; áreas Dados e Administração; lateral recolhível | Base para as fatias 5 a 10 | Médio-baixo. Manter os aliases (`rotas.ts:6-10`) |
| **5. Ficha em abas e históricos em tabela** (4 a 6 dias) | Faixa fixa com Nova DOF, Nova DTC ▾ e "a partir da última emitida"; abas; tabelas com filtro por tipo, sem somatórios | Maior ganho de leitura | Baixo. Só leitura; a cópia usa um endpoint que já existe |
| **6. Início "Minhas pendências" e painel do admin** (3 a 4 dias) | Cartões e contadores por perfil; "Continuar de onde parei" guardando só identificadores (reaproveitar as contagens das abas; um endpoint de contagem pode ser necessário, inferido) | Depende das rotas e das filas | Baixo |
| **7. Documentos emitidos e Auditoria com busca no servidor** (4 a 6 dias) | Busca paginada no escopo de cada perfil; linhas compactas; diálogos de cancelar (só admin) e excluir (número digitado, frase montada pela tela, estado pendente ou com falha); Auditoria com filtros, frases, nomes e CSV | Torna possíveis tarefas hoje impossíveis | Médio-baixo. Novos parâmetros de API, compatíveis com os atuais |
| **8. Dados: importação em 3 passos** (acompanha a etapa 2 do plano de importação) | Assistente; Importações realizadas; Atualização automática; cenários visuais configurados | Depende de D1 e D2 da importação e do adaptador; precisa estar pronta antes da primeira carga real | Médio. Manter o formato antigo na API e na CLI durante a transição |
| **9. Assistente da DOF** (1 a 2 semanas) | 3 etapas; gravação única com um motivo; "Salvar e encaminhar"; totais ao vivo; painel do histórico no período; colar valores; Ctrl+S; prévia recolhível; etapa Concluir; busca de coordenador | Muda o fluxo mais usado; precisa das fatias 2 e 4 | Médio. Os rascunhos antigos precisam abrir. Testar com dados reais anonimizados |
| **10. Revisão do coordenador e fila de emissão** (1 semana) | Tela única de decisão (DOF e DTC); "Emitir e próxima"; fila com autorização por documento; inelegíveis visíveis | Depende das fatias 4 e 9 | Médio. D2 decidida antes |
| **11. DTC em tela única** (1 semana) | Etapas com rota; barra fixa; confirmação única; grade agrupada; painel do histórico. Depois, D6 | Aproveita os componentes das fatias 9 e 10 | Médio. Sugestões automáticas só com spec (ver D6) |

### Decisões que dependem do responsável (antes das fatias indicadas)
- **D1 (fatias 7, 10 e 11).** O admin deve poder conferir, emitir e editar rascunhos de terceiros, como permite a matriz (`permissoes.ts:12,14,15`), ou só consultar? A tela e a matriz precisam dizer a mesma coisa.
- **D2 (fatia 10).** O mesmo coordenador pode conferir e emitir a mesma DOF? Hoje a API não impede.
- **D3 (fatia 11).** A DTC passa a ter conferência por coordenador, como a DOF, ou continua conferida pelo autor?
- **D4 (fatias 9 e 11).** Hoje toda gravação exige motivo, e a DTC registra por campo o valor original, o novo e o motivo. **Recomendação:** manter o motivo em toda gravação que altere o documento, um por gravação, e reduzir as gravações pela gravação única. Dispensar o motivo, por exemplo no primeiro salvamento do próprio rascunho, só com decisão de quem responde pela auditoria. Ajustes ao cadastro ("Ajustar nesta declaração") sempre com motivo.
- **D5 (fatia 1).** Depois da troca obrigatória de senha, o usuário entra direto ou faz login de novo?
- **D6 (fatia 11 e, para a DOF, depois da 9).** Sugerir dias e cargos a partir do Histórico Funcional? Isso exige:
  - spec com a correspondência entre tipo de registro e coluna, decidida por quem tem autoridade sobre o dado (gestão de pessoas e previdência);
  - teste contra amostra real (gates da constituição);
  - exibição como sugestão revisável que o operador aceita linha a linha, com a referência do registro.

  Sem isso, fica só o painel de consulta, só leitura. A interface atual declara que não carrega ocorrências sozinha (`calculo-dof.tsx:42`).
- **D7 (fatias 1 e 2).** Nome oficial da DOF. O modelo exibido usa "Declaração de Ocorrências Funcionais". As telas seguem o modelo, e mudar o PDF exige nova aprovação formal.
- **D8 (fatia 5).** CPF nos resultados: parcialmente mascarado (***.000.001-**) ou completo com máscara?
- **D9 (fatia 7).** Só o admin cancela emissões (`cancelar_emitido`). O coordenador deve ter um "Solicitar cancelamento" que crie uma pendência para o admin, ou continua pedindo por fora do sistema? Mudar a permissão em si exige mudar a matriz da API, não só a tela.
- **D10 (fora das fatias).** A matriz prevê `cancelar_rascunho`, mas não há endpoint nem tela. Rascunhos abandonados devem poder ser descartados, com motivo e registro, ou ficam para sempre?
- Mais as decisões D1 a D15 da proposta de importação, das quais D1 e D2 bloqueiam a fatia 8.

### Arquivos citados com mais frequência (em `C:\SisDocSpec\apps\web\src`)
- `compartilhado\estilos.css`, `compartilhado\aviso-aprovacao-modelo.tsx`, `compartilhado\ajustes-declaracao.tsx`, `aplicacao\app.tsx`, `aplicacao\rotas.ts`
- `cadastro\servidores.tsx`, `cadastro\busca-global.tsx`, `cadastro\detalhe.tsx`, `cadastro\referencias.tsx`, `cadastro\documentos-servidor.tsx`
- `dof\calculo-dof.tsx`, `dof\use-editor-dof.ts`, `dof\blocos-dof.tsx`, `dof\preconferencia-dof.tsx`, `dof\encaminhamento-dof.tsx`, `dof\conferidos-dof.tsx`, `dof\devolucao-dof.tsx`
- `dtc\editor.tsx`, `dtc\documento.tsx`, `dtc\busca-servidor.tsx`
- `documentos\lista-documentos.tsx`, `documentos\emissao-em-lote.tsx`, `documentos\historico.tsx`, `documentos\exclusao-documento.tsx`
- `transferencia\importacao.tsx`, `transferencia\sincronizacao.tsx`, `administracao\usuarios.tsx`, `administracao\auditoria.tsx`, `autenticacao\acesso.tsx`

Fora dessa pasta:
- `C:\SisDocSpec\apps\api\src\seguranca\permissoes.ts`
- `C:\SisDocSpec\apps\api\src\documentos\emissoes.ts`, `C:\SisDocSpec\apps\api\src\documentos\dtcs.ts`, `C:\SisDocSpec\apps\api\src\documentos\admin-documentos.ts`, `C:\SisDocSpec\apps\api\src\documentos\emissao-dof.ts`
- `C:\SisDocSpec\apps\api\src\servidores\servidores.ts`, `C:\SisDocSpec\apps\api\src\setup\aprovacao-modelo.ts`
- `C:\SisDocSpec\packages\contratos\src\rotulos-carga.ts`, `C:\SisDocSpec\packages\contratos\src\dtc.ts`
- `C:\SisDocSpec\tests\visual\fixtures.ts`
- `C:\SisDocSpec\.specify\memory\constitution.md`

---

## Revisão crítica (o que mudou em relação à versão anterior)

**Permissões corrigidas**
1. **Cancelar emissão é só do admin** (`permissoes.ts:17`; `emissoes.ts:222`; `emissoes.controller.ts:48`). A versão anterior dava a ação ao coordenador no inventário (telas 20 e 21) e no passo (i). A captura enganava porque a fixture dá "Cancelar" ao coordenador (`fixtures.ts:169`). Isso entrou nos limites, nos achados de testes visuais e na fatia 1, e criou a decisão D9.
2. **"Copiar como rascunho":** o analista só copia as próprias emissões, o coordenador copia qualquer uma e o admin não copia (`emissoes.ts:220`).
3. **Escopo de Documentos emitidos:** a fatia 1 abria a tela em "Todas" para coordenador e admin. Isso saiu, porque a consulta geral é auditada e expõe terceiros sem finalidade. A tela abre em "Minhas", e o teto se resolve com a busca no servidor (fatia 7).

**Constituição e modelo de dados**
4. **D4 (motivo) reformulada.** A API registra, por campo, o valor original, o novo e o motivo cifrados (`dtcs.ts:98-112`). Dispensar o motivo não fica mais como recomendação. O ganho vem de um motivo por gravação e de menos gravações; ajustes ao cadastro sempre exigem motivo.
5. **D6 (pré-preenchimento) condicionada ao princípio II e aos gates:** exige spec da correspondência, autoridade sobre o dado, amostra real e sugestão revisável. O painel de consulta só leitura entrou como ganho imediato e seguro.
6. **Avisos "provisório":** consolidar, não remover. Eles refletem a aprovação formal exigida na emissão (`emissao-dof.ts:134`, `dtcs.ts:532`). Entraram o novo achado nº 11 e o estado "Emissão indisponível: modelo sem aprovação".
7. **Nome da DOF:** o modelo aprovado usa "Ocorrências Funcionais". Mudar o PDF exige nova aprovação; as telas seguem o modelo.
8. **O histórico financeiro perdeu os totais:** seriam número derivado sem spec (princípios III e V).
9. **Matrícula "15" na prévia:** é o layout do modelo; padronizar só a tela.
10. **LGPD:**
    - o termo buscado não vai para a URL, o título da aba ou o armazenamento do navegador;
    - a lista sem termo também é bloqueada na API;
    - nada de busca enquanto o operador digita;
    - a leitura do motivo cifrado da devolução da DTC passa a ser auditada.

**Fatos corrigidos**
11. **Paginação:** as listas de DOF e DTC já têm "Anterior" (`lista-documentos.tsx:235-237`). Só as listas por cursor andam apenas para frente.
12. **F5:** perde o contexto, e as edições não salvas têm aviso do navegador (`app.tsx:92-97`). A frase anterior, "descarta o trabalho", exagerava.
13. **Exclusão:** "Digite EXCLUIR" exigiria mudar a API (`admin-documentos.ts:70`). A alternativa é o admin digitar o número do documento e a tela montar a frase. Entrou o estado de exclusão pendente ou com falha.
14. **Lote:** custa 3N+3 (33 para 10), não 3N+4. A proposta custa cerca de 15, não 12. A autorização individual continua, no botão da fila. Os inelegíveis saem só da seleção do lote, não da tabela.
15. **Botões desabilitados:** só as variantes secundária e de perigo estão erradas; o primário está certo.

**Objetivos e telas que faltavam**
16. **Novo passo (j), corrigir um documento já emitido:** cópia → nova emissão → cancelamento pelo admin.
17. "Retirar encaminhamento" agora aparece no fluxo (b) e na tela 12.
18. Novos estados: sessão expirada, exclusão pendente, PDF com falha, modelo sem aprovação.
19. Nova seção 2.5 com o que não tem tela: modelos e blocos (`gerenciar_blocos`, `gerenciar_templates`; aprovação pelo setup) e `cancelar_rascunho` sem endpoint (D10).
20. O passo (b) agora inclui os campos de acumulado anterior de T/S e P/F e a origem (`calculo-dof.tsx:91-93`), que estavam omitidos.

**Passos a passo**
21. **Passos desnecessários removidos:** os salvamentos intermediários obrigatórios entre etapas saíram, e entraram "Salvar e encaminhar" e "Salvar e conferir". A DOF cai de cerca de 7 para cerca de 6 cliques; a DTC a partir da ficha fica entre 4 e 6.

**Ganhos maiores que não estavam propostos**
22. Os ganhos novos são:
    - Nova DOF a partir da última emitida do mesmo vínculo, usando a cópia que já existe;
    - painel do histórico no período ao lado da grade;
    - colar valores de planilha na grade;
    - Ctrl+S e navegação por teclado nas grades, sem atalho para ações irreversíveis;
    - último coordenador sugerido;
    - "Continuar de onde parei" guardando só identificadores;
    - cartões do Início que abrem o documento direto;
    - contadores reaproveitados das abas;
    - aviso de modelo sem aprovação antes da revisão, que evita trabalho perdido do coordenador.
