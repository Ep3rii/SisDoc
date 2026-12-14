# Operação

Manual operacional do SisDoc: perfis, fluxos de DOF e DTC, administração e
falhas comuns. Para instalar, ligar, atualizar e fazer backup, veja
[INSTALACAO.md](INSTALACAO.md); formatos de arquivo e sincronização estão em
[DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md).

O uso operacional local foi autorizado em 31/10/2026 (decisão [021](decisoes/fundacao-dados-e-seguranca.md#autorizacao-de-uso-operacional)). As
emissões v1 foram aprovadas por tipo na mesma data (decisão [022](decisoes/emissao-pdf-e-modelos.md#aprovacao-formal)); os modelos
v2 vigentes exigem aprovação própria por tipo (decisão [029](decisoes/emissao-pdf-e-modelos.md#modelos-oficiais-versionados)). Prévias não têm
validade oficial.

## Perfis e permissões

| Ação | Analista | Coordenador | Administrador |
| --- | :-: | :-: | :-: |
| Consultar servidores, calcular, consultar documentos | sim | sim | sim |
| Criar DOF/DTC e copiar emitido como novo rascunho | sim | sim | — |
| Editar rascunho (qualquer autor, só em estado `rascunho`) | sim | sim | sim |
| Conferir | sim | sim | sim |
| Receber encaminhamento, devolver | — | sim | sim |
| Emitir | — | sim | sim |
| Cancelar documento emitido | — | — | sim |
| Histórico de emissões de terceiros | — | sim | sim |
| Usuários, auditoria, importação/exportação, sincronização, edição do cadastro, exclusão física | — | — | sim |

Analista e coordenador formam o setor de Cadastro. O administrador é da
Informática: opera documentos existentes, inclusive de terceiros, mas não
cria DOF/DTC nem cópias (decisões [026](decisoes/fundacao-dados-e-seguranca.md#perfis-e-autorizacao) e [027](decisoes/emissao-pdf-e-modelos.md#exclusao-fisica-de-documentos)). O perfil Secretário Adjunto não
existe mais (decisão [030](decisoes/fundacao-dados-e-seguranca.md#perfis-e-autorizacao)). A autorização é sempre conferida no servidor;
ocultar um botão não muda permissões. Dados de trabalho (inclusive CPF) são
exibidos completos a todos os perfis autenticados (decisão [028](decisoes/dados-importacao-e-sincronizacao.md#conversao-do-legado)), sem ampliar
ações.

## Navegação e listas

- Menu: **Início**, **DOFs**, **DTCs**, **Histórico** e, só para o
  administrador, **Administração** (Usuários, Importação e exportação,
  Sincronização, Auditoria).
- URLs: `/#/inicio`, `/#/dofs/<aba>`, `/#/dtcs/<aba>?tipo=DTC_IPAM|DTC_COMISSIONADO|DTC_INSS`,
  `/#/historico`, `/#/administracao/<seção>`. Aliases antigos
  (`/#/rascunhos`, `/#/dofs-conferidas`, `/#/todos-os-encaminhados`,
  `/#/retornos-para-ajustes`) levam às abas DOF correspondentes.
- DOFs e DTCs têm abas **Rascunhos**, **Encaminhadas**, **Devolvidas** e
  **Conferidas**, com contagem total. O analista vê nelas os próprios
  rascunhos; coordenador e administrador veem todos (escopo de lista, não de
  acesso individual). DTC não tem encaminhamento: a aba fica vazia.
  Emitidos e cancelados ficam em **Histórico**.
- A ordenação pelos cabeçalhos é feita no servidor sobre todo o conjunto
  antes de paginar (50 por página).
- **Filtrar lista carregada** filtra somente os registros já carregados, não
  o banco. Para pesquisar servidores use a busca global; o histórico do
  vínculo tem filtros próprios no servidor.
- Os contadores de **Encaminhados** e **Retornos** indicam pendências, não
  leituras: abrir não zera; uma nova gravação atende o retorno. Atualizam
  após escritas, ao focar a janela e a cada 30 segundos.
- Sair de uma tela com edição não salva pede confirmação. Sessão expirada
  (30 minutos sem uso ou 8 horas) perde as alterações não salvas.

## Consulta de servidores

- Use a busca do topo ou a central no **Início** (tecla **/** foca a busca).
  Números e matrículas com sufixo (`15-1`) procuram matrícula exata; outros
  termos procuram nome, com pelo menos três caracteres.
- Se todos os resultados forem da mesma pessoa, a ficha abre direto. A ficha
  mostra os vínculos (com **Calcular DOF** por vínculo; sem admissão o cálculo
  fica indisponível), **Emitir outro documento** (DTC IPAM, Comissionado ou
  INSS), documentos do servidor, histórico funcional, eventos e referências.
- **Dados de referência do vínculo** mostra CPF, filiação, documentos,
  endereço e registros; o acesso é auditado.
- Matrículas duplicadas aparecem com sua origem, sem escolha automática.
- O termo de busca trafega na URL (`q`) e não é auditado, mas extensões e
  intermediários podem registrar URLs; não habilite logs de acesso no proxy
  sem suprimir parâmetros.

## DOF

### Cálculo e rascunho

1. Na ficha, escolha **Calcular DOF** no vínculo. O editor tem as abas
   **Dados do servidor**, **Período**, **Tabela ano a ano**, **Blocos de
   texto** e **Conferência**.
2. Informe o período e prepare a tabela anual. Afastamentos e incorporações
   **não** são carregados automaticamente: confira na origem e lance os dias
   por ano. Campos vazios valem zero.
3. Se o início for posterior à admissão, informe os acumulados anteriores de
   T/S e P/F e sua origem. Início anterior à admissão faz o cálculo usar a
   admissão; nesse caso, com o rascunho salvo, marque a confirmação e use
   **Confirmar ajuste do início** antes de encaminhar (reconfirme se o cálculo
   mudar).
4. Calcular não grava nada. Salve como rascunho; o motivo é exigido somente
   quando há diferença em relação ao estado salvo (decisão [034](decisoes/emissao-pdf-e-modelos.md#emissao-em-lote)).
5. Antes de excluir anos por mudança de período, confira os anos exibidos;
   os valores anteriores ficam cifrados no registro de ajustes.

Regras de segurança do rascunho:

- A revisão impede sobrescrita concorrente. Em conflito, anote os valores,
  reabra e confira a versão salva.
- Se a comunicação falhar ao salvar, consulte a lista antes de repetir: a
  gravação pode ter ocorrido.
- Admissão alterada na fonte exige preparar a tabela novamente; admissão
  ausente ou regra de cálculo diferente bloqueia a edição (o resultado salvo
  continua consultável).
- Se pessoa ou vínculo estiverem sendo atualizados, o salvamento retorna
  conflito: aguarde e tente de novo.

### Ajustes na declaração e cadastro

- **Ajustar nesta declaração** altera só o documento (com revisão, motivo e
  auditoria) e gera sugestão no Cadastro; não altera a fonte.
- **Corrigir cadastro local** é ação do administrador, com motivo,
  revisão e confirmação. Não altera fontes externas nem snapshots emitidos.

### Blocos de texto e prévia

- Com o rascunho salvo, adicione, edite, reordene e ative/desative blocos;
  blocos salvos não são apagados, só desativados. Limites: 200 blocos, 8.000
  caracteres por bloco e 20.000 no total.
- Eventos funcionais podem ser copiados para um bloco **inativo** como
  sugestão; revise antes de ativar (não é texto oficial nem cálculo).
- Cálculo, blocos e processo compartilham a mesma revisão: salve ou descarte
  uma categoria antes de editar outra.
- A prévia de edição é local e não grava; a prévia auditada (CPF completo,
  nome da mãe) é a da revisão salva. Se a fonte mudar, feche e reabra a
  prévia. Zoom e ampliação não afetam o PDF.

### Processo

O número do processo só pode ser incluído ou substituído se houver máscaras
em `processos.mascaras` de `aplicacao.json`: `#` dígito, `@` letra ASCII, `*`
letra ou dígito; letras, números, espaços internos e `. / -` são literais.
Até 10 máscaras de até 100 caracteres, sem partes opcionais. Exemplo
**sintético**:

```json
"processos": { "mascaras": ["####/####"] }
```

Edite só essa propriedade, preservando o resto do arquivo, e reinicie a API.
As máscaras valem para DOF e DTC. A remoção de um processo incorreto (com
confirmação e motivo) é possível mesmo sem máscara. Não rode setup nem
aprove modelos para contornar o bloqueio.

### Encaminhamento

- Na aba **Conferência**, o autor (ou o administrador) escolhe um
  coordenador ativo, diferente do remetente, e usa **Encaminhar rascunho**.
  Administradores não podem ser destinatários.
- Com encaminhamento ativo, ninguém edita o rascunho. Para corrigir ou trocar
  o destinatário, use **Recolher encaminhamento** com motivo.
- O destinatário consulta cálculo, blocos, processo e prévia e pode
  **Devolver rascunho** com motivo; a devolução não registra conferência. Ao
  reabrir, o autor vê a última devolução (data, coordenador e motivo).
- Destinatário inativo ou que deixou de ser coordenador perde o acesso; o
  autor recolhe e encaminha de novo.
- Encaminhar não autoriza emitir.

### Pré-conferência e conferência

1. Salve tudo, abra a prévia e use **Verificar pendências para
   conferência**. Bloqueios típicos: CPF inválido, matrícula divergente ou
   duplicada, vínculo removido, admissão alterada, divergência de
   período/cálculo, processo fora das máscaras, variáveis indisponíveis em
   blocos ativos e, por precaução, nascimento, nome da mãe, regime, cargo,
   referência ou órgão ausentes. Dados sem sincronização, com mais de 24
   horas ou com data futura geram avisos.
2. Resolva os bloqueios, leia os avisos e use **Conferir DOF provisória**
   (autor, coordenador destinatário ou administrador). A conferência
   revalida fonte e relatório na mesma transação; se algo mudou, feche e
   reabra a prévia e verifique de novo.
3. Em **Conferidas**, o coordenador pode devolver para ajustes com motivo
   (a conferência anterior é preservada).

Afastamentos e incorporações não são confrontados automaticamente com os
lançamentos. Se a comunicação falhar, consulte as listas antes de repetir.

### Emissão

- Sem aprovação registrada do modelo do tipo, a emissão responde "Emissão
  operacional bloqueada".
- Com aprovação, coordenador ou administrador emite em **Conferidas**,
  confirmando que revisou a prévia. Número (`N° nP/AAAA` na DOF), snapshot
  cifrado e job de PDF são gravados juntos; repetir a mesma tentativa não gera
  outro número. O PDF é gerado depois pelo worker e reprocessado com o mesmo
  número em caso de falha.
- **Emissão em lote** percorre só os itens exibidos, um a um, cada um com
  prévia atual, fonte válida e revisão individual; não há rollback do lote.
  Resultado incerto se resolve pelo Histórico, não por nova emissão.

## DTC IPAM, Comissionado e INSS

- Analista ou coordenador abre **DTCs**, escolhe o tipo, seleciona o servidor
  e o vínculo (ou parte de **Emitir outro documento** na ficha) e cria o
  rascunho: até quatro períodos (anos gerados para lançar faltas e
  afastamentos), até três cargos em comissão (Comissionado), cargo/função e
  categoria por período, licenças, documentação-base e observação (INSS),
  incorporações PB/PV/licença-prêmio por ano e processo.
- Abas: Identificação, Períodos, Cargos/Documentação conforme o tipo e
  Conferência. Salve pela Conferência; motivo só quando há diferença.
- Conferência na prévia; coordenador ou administrador devolve com motivo ou
  emite. Numeração própria por tipo (`N° n/AAAA`). Períodos IPAM fazem parte
  da prova de revisão: mudanças exigem nova conferência.
- Totais do Comissionado e do INSS e linhas de incorporação seguem perfis
  provisórios. PDFs v1 mantêm a marca de modelo INSS provisório (decisão [023](decisoes/dtc.md#fluxo-e-dados-dtc));
  os formulários v2 trazem os cálculos em anexo e exigem aprovação própria.

## Histórico, cópia, cancelamento e exclusão

- **Histórico** mostra as cinco últimas emissões próprias; coordenador e
  administrador podem ver as 50 últimas de todos. Permite baixar o PDF
  (auditado) e copiar como novo rascunho (analista/coordenador).
- **Cancelar** (administrador) exige motivo; registro e número são
  preservados e o número não é reutilizado.
- **Exclusão física** (administrador): **Excluir** no menu **⋯** das listas
  ou no Histórico. Motivo com pelo menos 15 caracteres, revisão atual e
  digitação exata de `EXCLUIR DOCUMENTO <UUID>`. Documentos com cópias
  dependentes são recusados (exclua as cópias antes). A auditoria e a
  numeração reservada são mantidas. Se a resposta for **pendente**, o worker
  tenta novamente sozinho a cada ciclo; não há fila na tela. Cópias baixadas,
  impressas ou em backup não são apagadas.

## Administração de usuários

- Em **Administração → Usuários**: criar, editar, desativar e redefinir
  senha. Senhas de 10 a 1024 caracteres, fora da lista de senhas comuns; toda
  conta nova troca a senha no primeiro acesso. Mudar perfil, desativar ou
  redefinir senha revoga as sessões. Não é possível remover o último
  administrador ativo.
- Pela linha de comando, com a API em execução e a mesma configuração:

  ```sh
  npm run usuario -- criar
  ```

  O comando autentica um administrador na API em loopback e pede as senhas
  sem eco; nunca passe senhas por argumento ou variável de ambiente. Após
  falha de comunicação, consulte a lista antes de repetir.
- Sem `seguranca.listaSenhas` configurada, criar ou trocar senha falha.
- Bloqueio de login: 5 falhas por matrícula ou 20 por IP em 15 minutos.

## Aprovação formal de modelos

Só depois da validação formal da regra e do layout pela área responsável, o
operador autorizado executa, em terminal interativo, no código compilado:

```sh
npm run aprovar-modelo -- DOF    # ou DTC_IPAM, DTC_COMISSIONADO, DTC_INSS
```

O comando usa o papel proprietário do provisionamento, mostra a regra e o
template vigentes, pede nome/cargo de quem aprovou e a referência (ofício,
processo ou decisão) e exige digitar `APROVAR <TIPO>`. A aprovação é por tipo,
permanente e auditada; nova versão de regra ou template exige nova aprovação.
Não aprove para "destravar" a emissão nem aprove `DTC_INSS` sem os textos
oficiais. `npm run verificar-instalacao` mostra quais tipos estão pendentes.

## Importação e pull da API

Os dados funcionais entram por uma **importação única**, com dois canais que
passam pelas mesmas validações: o arquivo no layout do SisDoc e o pull da API
externa. Não há planilha legada, campo de origem nem edição manual do
cadastro: o que estiver errado é corrigido na origem e chega na próxima carga.
Formatos, regras e configuração estão em
[DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md).

Carga por arquivo (administrador):

1. Guarde arquivos reais só em `dados-reais/` (fora do Git) e faça backup do
   banco antes da primeira carga.
2. Monte o pacote com as tabelas do layout (`pessoa`, `matricula`,
   `vinculo`, `dependente`, `historico_funcional`, `historico_financeiro`):
   um XLSX com uma aba por tabela, um ZIP com um arquivo por tabela ou um
   arquivo de uma tabela só. Os modelos fictícios estão em
   `referencias/modelos-importacao/`.
3. Em **Administração → Importação**, aba **Importar**, escolha o arquivo
   (e a tabela, se for um só) e use **Validar pacote**. Nada é gravado.
   Marque **Carga completa** só quando o pacote trouxer tudo da origem: o que
   faltar vira ocorrência para conferência, nunca exclusão.
4. Revise o relatório: rejeitadas e divergentes não são gravadas e precisam
   de correção na origem; o sistema não corrige nem completa dados.
5. **Gravar carga** grava tudo ou nada. Pacote igual ao banco não grava
   carga.
6. Na aba **Cargas**, confira as ocorrências de cada carga. **Desfazer**
   devolve os registros ao estado anterior enquanto nenhuma carga posterior
   tiver alterado os mesmos registros e nenhum documento depender dos dados
   incluídos.

Pela linha de comando, o equivalente é
`npm run importacao -- --arquivo <pacote> --usuario <matrícula admin>`
(valida) e o mesmo comando com `--commit` (valida e grava na mesma execução,
sem a confirmação da tela); `--desfazer <id da carga> --usuario <matrícula
admin>` desfaz.

Pull da API externa (**Administração → Sincronização**):

- Sem o bloco `sincronizacao` na configuração, o pull aparece como não
  configurado e os dados chegam só por arquivo. Configurado, roda
  automaticamente a cada 12 horas (ou no intervalo ou nos horários
  definidos), em modo incremental; enquanto não houver cursor guardado, o
  pull é executado como completo. Mudanças na configuração exigem reiniciar
  o serviço.
- Depois de configurar, use **Pull completo agora** para a primeira carga,
  fora do horário de uso; os seguintes podem ser incrementais.
- Cada pull com mudanças ou ocorrências aparece em **Importação → Cargas**
  como carga do canal API, com ocorrências e desfazer. Pull sem mudanças e
  sem ocorrências não grava carga. Desfazer uma carga do pull não volta o
  cursor: para trazer os dados de novo, use **Pull completo agora**.
- Registro alterado por carga de arquivo depois do último pull não é
  sobrescrito pelo pull: a diferença aparece como divergente.
- Após 5 falhas seguidas o pull fica suspenso por um tempo (padrão 15
  minutos); verifique URL, arquivo de token e disponibilidade da API externa
  antes de tentar de novo.
- O aviso de dados possivelmente desatualizados (nenhum pull concluído,
  último pull há mais de duas vezes o intervalo ou pull suspenso) não
  bloqueia busca, cálculo, conferência ou emissão.

## Troca do banco da Produção (`npm run recriar-banco`)

Procedimento único da spec 000-baseline: o banco atual é substituído por um
banco novo no modelo de [DADOS_SISDOC.md](DADOS_SISDOC.md). O banco novo
**começa sem servidores** e mantém só os usuários e as senhas. Cadastro,
planilha legada, rascunhos, auditoria e aprovações antigas são descartados,
depois de um backup verificado. Contrato:
[troca-producao.md](../specs/000-baseline/contracts/troca-producao.md).

Executar somente com autorização explícita do responsável e depois de o
mesmo roteiro passar no ensaio em ambiente descartável
([ensaio-troca.md](../specs/000-baseline/ensaio-troca.md)). Tempo-alvo: até
30 minutos de indisponibilidade.

### Troca da fatia 3 da spec 002 (analista emite; DTC encaminhada)

A fatia 3 da spec 002-telas-operador muda funções do banco (sem tabela, coluna
ou dado novo): o **analista passa a emitir o próprio documento**, a **DTC pode
ser encaminhada a um coordenador** (com os cargos protegidos enquanto o
encaminhamento estiver aberto), qualquer coordenador ativo devolve a DOF
conferida pelo próprio autor e o administrador sai das regras de conferência,
devolução e encaminhamento no banco
([bloqueio-banco.md](../specs/002-telas-operador/contracts/bloqueio-banco.md)).
O projeto não tem migrações: a Produção recebe o esquema novo por este mesmo
`npm run recriar-banco`, por decisão do responsável de 27/11/2026, com
autorização explícita no momento da troca. **Pré-condição:** a Produção ainda
**não tem servidores nem documentos** (nenhuma carga real); se já houver carga,
pare e peça nova decisão, porque o banco volta vazio. Perdem-se só a auditoria
e o registro das aprovações de modelo; os usuários e as senhas ficam. Depois da
troca, refaça as quatro aprovações (`npm run aprovar-modelo`, seção
**Depois**, passo 1) e confira com `npm run verificar-instalacao` que nenhum
tipo ficou pendente. O ensaio `tests/troca-producao.test.ts` confere que o
banco recriado tem a trigger `cargo_encaminhado` e a regra do analista autor.
Avise os operadores do que muda nas telas: o analista vê **Emitir agora** no
próprio rascunho (DOF e DTC) e a emissão mostra "Emitida sem conferência" ou
"Conferida pelo autor"; a DTC ganha **Enviar para conferência** (com a escolha
do coordenador), **Retirar encaminhamento** e a aba **Encaminhadas**; o
coordenador destinatário confere, emite ou devolve ao autor a DTC encaminhada.

### Importação da base de 18 tabelas (spec 003, a partir da fatia 2)

O código da importação da base chega desligado. Sem o bloco `importacao` em
`aplicacao.json`, a importação aparece como não configurada; com o bloco e
`base18Liberada: false` (o padrão), o envio responde 403. **Na Produção, só o
responsável liga a chave**, depois do aceite com a base fictícia e do teste
das regras com a amostra real (SC-012). O bloco
([contrato](../specs/003-importacao-base-18/contracts/configuracao.md)) tem
`diretorioPacotes` (caminho absoluto fora do repositório e do diretório de
PDF; a instalação nova cria `pacotes`), `ambiente`, `memoriaProcessoMb`,
`pausaEntreLotesMs` e `retencaoDescartadasDias`.

Na máquina de medição, com `importacao.ambiente = "teste"`, a CLI roda sem a
liberação: `npm run importacao-base -- --conferir --pacote <zip fora do
repositório> --usuario <matrícula admin> [--data-corte AAAA-MM-DD]`, e
`--situacao <id>`, `--cancelar <id> --usuario <matrícula>` e `--ajuda`. A
saída mostra só fase, progresso e contagens. Códigos de saída: 0 concluída,
2 pacote recusado, 3 outra carga ativa, 4 interrompida ou descartada, 1 erro.

### Troca da fatia 1 da spec 003 (esquema da base de 18 tabelas)

A fatia 1 da spec 003-importacao-base-18 fecha, de uma vez, todo o esquema da
importação única da base de 18 tabelas do SIARH
([data-model.md](../specs/003-importacao-base-18/data-model.md)): colunas
novas em `pessoa`, `vinculo` e nos dois históricos (entre elas a matrícula do
SIARH por vínculo, mostrada como "matrícula 2" na ficha e na busca), 13
tabelas novas do núcleo (eventos, lançamentos da folha, atos, referências de
dossiê e o módulo de avaliação e carreira), a importação ampliada (situações
novas da carga, arquivos, progresso, contagens, cascata, versões e
correspondências) e o esquema `preparo`, que só tem linhas durante uma
conferência. É a única troca da spec (decisão D1): as fatias 2 a 10 entram
pela atualização normal, com a importação desligada. **Pré-condição:** a
Produção ainda **não tem servidores nem documentos**; se já houver, pare e
peça nova decisão, porque o banco volta vazio. O `npm run recriar-banco`
também recusa, sem mudar nada, quando há carga em `conferindo`, `gravando` ou
`desfazendo` ou linha no `preparo`. Perdem-se só a auditoria e o registro das
aprovações de modelo; os usuários e as senhas ficam. Depois da troca, refaça
as quatro aprovações (`npm run aprovar-modelo`, seção **Depois**, passo 1) e
confira com `npm run verificar-instalacao`. O ensaio
`tests/troca-producao.test.ts` confere que o banco recriado tem as tabelas
novas e o `preparo` vazio e que a troca para na verificação durante uma
importação. Nenhuma tela muda de aparência.

### Antes (dia anterior)

1. Avise os operadores sobre a janela de manutenção e sobre o que muda:
   - o banco volta vazio e só recebe servidores na primeira carga da nova
     exportação da origem;
   - a **edição manual do cadastro deixa de existir**: correções de dados são
     feitas na origem e chegam pela carga ou pelo pull, e na declaração só
     cabem os ajustes por declaração;
   - DOF e DTC passam a ser emitidas por matrícula + vínculo (modelos v3).
2. Confira que o PostgreSQL 16 tem `pg_dump`, `pg_restore`, `initdb` e
   `pg_ctl` em `C:\Program Files\PostgreSQL\16\bin` (ou defina
   `SISDOC_PG_BIN`) e que o disco tem pelo menos 3 vezes o tamanho do banco
   livre.
3. Confira o provisionamento (`C:\ProgramData\SisDoc\provisionamento\banco.json`)
   e o Caddyfile (`C:\ProgramData\SisDoc\proxy\Caddyfile`, ou
   `SISDOC_CADDYFILE`).

### Durante (PowerShell como administrador, no checkout `C:\SisDoc`)

1. Anote o commit atual (`git rev-parse --short HEAD`): ele é o ponto de
   retorno da reversão.
2. Pare os serviços: `Stop-Service SisDocCaddy; Stop-Service SisDoc`.
3. Atualize e compile: `git pull`, `npm ci`, `npm run build`.
4. Rode `npm run recriar-banco` e siga o terminal. O comando:
   1. verifica as pré-condições (main limpo e compilado, serviços, espaço,
      ferramentas do PostgreSQL 16, credencial) e encerra sem mudar nada se
      alguma falhar;
   2. faz o backup (`pg_dump -Fc`), restaura-o por completo num PostgreSQL
      temporário, compara a contagem de linhas de cada tabela e grava a cópia
      cifrada com DPAPI (`sisdoc.dump.dpapi`);
   3. copia `config` e o Caddyfile e exporta os usuários, com SHA-256;
   4. pede `PARAR`, `APAGAR <banco>` e `ARQUIVAR` antes dos passos
      destrutivos: parar os serviços, esvaziar o banco (o banco, o dono e o
      papel do aplicativo ficam) e renomear a instalação atual para
      `instalacao-anterior-<data>`;
   5. roda o setup oficial com o arquivo de usuários, sobe os serviços e
      confere o `/api/v1/health` em loopback e no HTTPS;
   6. confere 0 servidores, todos os usuários e a estrutura igual ao esquema,
      e pede que você entre no SisDoc com seu usuário e senha e digite `OK`.
5. Tudo fica em `instalacao-anterior-<data>\backup\recriar-banco-<data>`:
   dump, cópia cifrada, configuração anterior, arquivo de usuários e o log.
   O log (sem dados pessoais) também é copiado para `instalacao\logs`. Guarde
   a pasta até o responsável decidir o descarte.

### Depois

1. Registre a aprovação de cada modelo v3 no banco novo (seção anterior):
   `npm run aprovar-modelo -- DOF`, `DTC_IPAM`, `DTC_COMISSIONADO` e
   `DTC_INSS`, citando a
   [decisão de 25/11/2026](decisoes/emissao-pdf-e-modelos.md#aprovacao-formal).
2. As chaves de cifra e HMAC são novas: guarde o `config\aplicacao.json` novo
   junto com o próximo backup.
3. Configure o pull (bloco `sincronizacao`) e faça a primeira carga da nova
   exportação ([DADOS_E_IMPORTACAO.md](DADOS_E_IMPORTACAO.md)).
4. Rode `npm run verificar-instalacao` com a conta do serviço.
5. Registre o resultado em
   [ensaio-troca.md](../specs/000-baseline/ensaio-troca.md).

### Reversão

Se qualquer passo falhar depois da parada, o comando oferece a reversão
(digite `REVERTER`). Ela:

1. para os serviços;
2. esvazia o banco novo e restaura o dump do passo 1 (`pg_restore
   --single-transaction`), conferindo a contagem de linhas;
3. renomeia a instalação nova para `instalacao-falha-<data>` e devolve
   `instalacao-anterior-<data>` ao lugar; restaura o Caddyfile se ele mudou.

Os serviços ficam parados. Para religar: `git checkout <commit anotado>`,
`npm ci`, `npm run build`, `Start-Service SisDoc; Start-Service SisDocCaddy`,
e confira o health e o login.

Se a reversão automática parar ou for recusada, faça o mesmo à mão:
restaure o dump conforme [INSTALACAO.md](INSTALACAO.md) (seção 9), com o banco
esvaziado pelo papel proprietário, devolva a pasta arquivada ao nome
`instalacao` e siga os passos acima para religar.

## Falhas comuns

Falhas para ligar o sistema ou no `npm run verificar-instalacao` estão em
[INSTALACAO.md](INSTALACAO.md) (seções 6 e 7).

| Sintoma | O que fazer |
| --- | --- |
| Conflito de revisão | Reabra o documento, confira a versão salva e refaça a alteração. |
| "Fonte está sendo atualizada" | Aguarde (importação/sincronização em andamento) e tente de novo. |
| Falha de comunicação ao salvar/enviar/conferir | Consulte a lista antes de repetir; a operação pode ter sido concluída. |
| "A fonte mudou desde a prévia" | Feche e reabra a prévia e refaça a verificação. |
| Emissão bloqueada | Confira conferência, processo e aprovação do modelo do tipo. |
| PDF não aparece | Verifique Chromium e permissões da pasta PDF; o worker reprocessa com o mesmo número. |
| Processo recusado | Configure ou corrija `processos.mascaras` e reinicie a API. |
| Criação de senha falha | Confira `seguranca.listaSenhas` e se a conta do serviço lê o arquivo. |
| Sincronização recusada (409) | "Não configurada" ou disjuntor aberto; veja o horário de liberação. |
| Login bloqueado | Aguarde o fim do bloqueio (janela de 15 minutos) antes de tentar de novo. |

## Limites atuais

- Não há backup agendado nem recuperação automática de chaves
  (procedimento manual em [INSTALACAO.md](INSTALACAO.md)).
- Regras de cálculo ambíguas e campos institucionalmente obrigatórios ainda
  dependem de validação da área responsável.
- Afastamentos, incorporações, eventos e períodos IPAM não vêm da
  sincronização nem entram automaticamente no cálculo.
- Pendências e planos: [ROADMAP](ROADMAP.md).
