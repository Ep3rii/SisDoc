# Dados, importação e sincronização

Escopo: consulta de servidores, importação, sincronização com a API externa, exportação, recepção e conversão do legado, edição do cadastro local, ajuste contextual na declaração e histórico do servidor.

> **Situação (26/11/2026).** A spec [000-baseline](../../specs/000-baseline/spec.md) substituiu parte destas decisões: o
> modelo passou a ser pessoa (CPF) → matrícula → vínculo, sem campo de origem; a importação é única, no layout SisDoc,
> com pull da API externa a cada 12 h; o esquema legado, a recepção de planilhas, a conversão do legado e a edição
> manual do cadastro foram removidos (os ajustes por declaração continuam). As seções que tratam desses temas ficam
> como registro histórico. O comportamento atual está em [DADOS_E_IMPORTACAO.md](../DADOS_E_IMPORTACAO.md) e
> [DADOS_SISDOC.md](../DADOS_SISDOC.md).
>
> **Revisão de 04/12/2026.** Decidido: a importação única passará a usar as 18 tabelas da base construída a partir
> da documentação extraída do SIARH, adaptada ao núcleo (DI-1, DI-2), e não mais o layout SisDoc de 6 tabelas. O campo
> de origem que a própria fonte traz (`ato_funcional.origem`) e as referências a dossiês, sem a imagem, entram
> pela DI-7, que revê o "sem campo de origem" de 25/11/2026 e pede a emenda 2.0.0 da constituição (proposta;
> vale com a aprovação do PR). Decisões em [DADOS_SISDOC.md](../DADOS_SISDOC.md#6-pendências), seção 6; regras em
> [DADOS_E_IMPORTACAO.md](../DADOS_E_IMPORTACAO.md#importação-única-da-base-de-18-tabelas). Até a spec da
> importação, o sistema atual segue como descrito acima.

<a id="consulta-de-servidores"></a>

## Consulta de servidores

**Decisão.**

- Busca por nome usa a coluna normalizada e trata `%`, `_` e o caractere de escape como literais. Matrícula: igualdade após remover espaços nas bordas e normalizar caixa, sem alterar pontuação ou sufixo. CPF válido é normalizado e buscado pelo HMAC. Sem tipo explícito, a API combina os critérios aplicáveis; a interface exige que o usuário escolha o tipo.
- Todas as correspondências são exibidas com a origem, sem seleção implícita de vínculo duplicado.
- A tela Buscar Servidores carrega vínculos sem exigir termo. Listagem e busca são ordenadas e paginadas no PostgreSQL por matrícula natural crescente (2 antes de 10, inclusive sufixos numéricos), desempate por origem e UUID, 50 vínculos por página, cursor = UUID do último vínculo. A chave natural é uma função imutável por segmentos texto/dígitos, com índices globais e por pessoa. Eventos são paginados por UUID. A consulta de eventos confere que o vínculo pertence à pessoa.
- Sessão e perfil são revalidados na transação que lê e audita; a auditoria não recebe o termo pesquisado nem o CPF retornado. Dados completos: ver [acesso a dados pessoais](fundacao-dados-e-seguranca.md#acesso-a-dados-pessoais).

**Motivo.** Distinguir matrículas iguais em fontes diferentes, preservar sufixos e não percorrer CPF cifrado.

Origem: decisões 005, 026, 028

<a id="importacao"></a>

## Importação

**Decisão.**

- Núcleo único em `apps/api/src/importacao/`, usado pela CLI (`npm run importacao`), pela tela e pelo legado. Lê CSV, XLSX (seleção explícita de aba) e XML no perfil SisDoc versão 1 (não qualquer XML de folha), nos cinco tipos de arquivo existentes, com sinônimos de cabeçalho (`ADMISSAO` duplicada tratada como `EXPEDICAO`).
- Dry-run por padrão: a validação executa a gravação na transação e faz `ROLLBACK`, para que as contagens (inseridos, atualizados, inalterados, matrícula inexistente) sejam reais. A gravação pela tela só é liberada depois de validar o mesmo arquivo.
- Gravação em transação única sob bloqueio consultivo. Idempotência por SHA-256 do arquivo por (tipo, origem) e `hash_conteudo` HMAC por registro.
- Consolidação: pessoa por CPF; vínculo por (origem, matrícula). Dados divergentes do mesmo CPF mantêm o primeiro valor e são reportados.
- `nucleo.importacao_lote` (status `processando`, `concluido`, `falhou`, `desfeito`) e `nucleo.importacao_registro` (tabela, chave, ação e estado anterior). O aplicativo só insere registros; leitura e rollback exigem o papel proprietário.
- Rollback LIFO a partir do estado anterior, recusado se houver lote posterior, emissão para servidor afetado ou referência por chave estrangeira (inclusive auditoria).
- A importação não remove registros ausentes do arquivo.
- Base legada PostgreSQL: mapeamento JSON (campo canônico → coluna), senha por variável de ambiente ou arquivo fora do repositório, leitura `REPEATABLE READ READ ONLY`, verificação prévia das colunas em `information_schema`.
- Tela: Administração → Importação e exportação; API `admin/importacoes`, corpo `application/octet-stream` até 64 MB, ação `administrar_importacao` (administrador).

**Motivo.** Importação idempotente, auditada e reversível, sem conceder `DELETE` em dados pessoais ao aplicativo.

**Em aberto.** Esquema real da base legada externa (o mapeamento de exemplo é ilustrativo); corte de 2019, matrículas reaproveitadas e totais anuais em períodos parciais dependem da área responsável.

Origem: decisões 024, 026, 027, 033

<a id="sincronizacao"></a>

## Sincronização com a API externa

**Decisão.**

- Contrato em `packages/contratos/src/sincronizacao.ts`: página `{itens, proximo_cursor, gerado_em}` com até 50 itens; servidor com `id`, `alterado_em`, CPF validado, dados pessoais e 1–20 vínculos com identificadores e matrículas únicos.
- Bloco opcional `sincronizacao` na configuração: origem, URL, arquivo de token (absoluto, fora do repositório), limites (aviso 24 h, timeout 10 s, página ≤ 50), intervalo periódico opcional, pausa do disjuntor e mapeamento de nomes de campos. URL real e token nunca entram no Git.
- Cliente: `fetch` com timeout, sem seguir redirecionamentos, corpo até 10 MB, token Bearer. Até 3 repetições para rede, timeout, 5xx e 429, com espera exponencial ou `Retry-After` (recusado acima de 60 s). 401/403, outros 4xx, JSON inválido e violação de contrato não são repetidos. Erros são mensagens fixas, sem eco da resposta.
- Cada item é gravado cifrado em `nucleo.staging_api` (AAD com o id da linha) e aplicado numa transação curta por servidor com `SAVEPOINT`; item inválido vira erro `{posição, referência HMAC de 16 hex, motivo}` sem dados pessoais e não aborta os demais.
- UPSERT por `(sistema_origem, id_origem)` comparando `hash_conteudo`: sem mudança, nada é gravado e `revisao_fonte` não muda. Pessoa sem origem conhecida é associada pelo `cpf_hash` (a fonte prevalece) ou inserida. Divergência de CPF, vínculo de outro servidor ou mudança de matrícula de vínculo existente são erros do item.
- Cursor `{proximo, marco, desde, fim}` salvo após cada página; lote falho é retomado pela próxima execução do mesmo tipo em até 24 h. O `marco` (`gerado_em` da primeira página) vira `cursor_incremental` ao concluir e é enviado como `alterado_desde`.
- Remoção lógica só na carga completa, após todas as páginas: marca `removido_na_fonte_em` em origens e vínculos não vistos. Suspensa (com motivo no lote) se houver item sem identificador, nenhum servidor ou ausências acima de 10 registros **e** 20% dos ativos. Vínculos de servidores com item inválido são preservados; reaparecimento desfaz a marca. Nada é apagado.
- Execução exclusiva por origem (verificação em memória + `pg_try_advisory_lock` de sessão); lotes órfãos em `processando` viram `falhou` (retomáveis).
- Disjuntor em `nucleo.sincronizacao_estado`: 5 falhas consecutivas abrem; durante a pausa (padrão 15 min) o início é recusado com 409 auditado; depois, uma tentativa de meia-abertura; sucesso zera. Encerramento do serviço não conta como falha.
- Expurgo do staging após cada conclusão: só linhas processadas há mais de 30 dias de lotes concluídos (gatilho `staging_retencao` reforça).
- Rotas: `POST`/`GET /api/v1/admin/sincronizacoes` (ação `administrar_sincronizacao`, administrador); `GET /api/v1/sincronizacao/situacao` (todos os perfis). Início, recusa, conclusão, falha e consulta são auditados com detalhes mínimos. Execução periódica incremental só com `intervaloMinutos`, desativável por `SISDOC_SINCRONIZACAO_AGENDADA=desligado`.
- A web mostra a última sincronização no cabeçalho, aviso não bloqueante após o limite e a tela Administração → Sincronização (somente API). A emissão não depende da sincronização.

**Motivo.** Carga completa e incremental segura, idempotente e tolerante a falhas da API externa.

**Consequências/limites.** Afastamentos, incorporações, eventos funcionais e períodos IPAM não são sincronizados; não há sincronização individual. `sincronizado_em` reflete a última mudança aplicada, não a última verificação. Até 200 erros por lote. Staging de lotes falhos abandonados não é expurgado automaticamente.

Origem: decisões 025, 027

<a id="exportacao"></a>

## Exportação

**Decisão.** Exclusiva do administrador, com confirmação explícita e auditoria `dados_exportados`, na tela Importação e exportação. Gera CSV UTF-8 ou XLSX por origem, nos cinco formatos da importação, só com registros ativos, em transação `REPEATABLE READ`. Afastamentos anuais e por intervalo são exportados separadamente. XLSX grava células como texto; CSV com valor interpretável como fórmula é recusado. Incorporações anuais/exclusivas e afastamentos anuais ambíguos são recusados em vez de exportados com perda. Limite de 100 mil linhas e 64 MB por arquivo, sem truncamento silencioso.

**Motivo.** Transferir dados sem acesso direto ao PostgreSQL e sem perda silenciosa.

**Consequências/limites.** O arquivo contém dados pessoais completos sem cifra da aplicação: deve ficar em local protegido, fora do Git, só entre autorizados. Exportação não é backup (não inclui sessões, auditoria, PDFs, snapshots nem metadados técnicos).

Origem: decisões 026, 027

<a id="recepcao-do-legado"></a>

## Recepção de planilhas no legado

**Decisão.** O schema `legado` recebe planilhas sem criar tabelas inferidas do arquivo: `legado.planilha_lote` (origem, cabeçalhos, contagem, SHA-256, usuário, data) e `legado.planilha_linha` (número e valores por posição, cifrados). Preservam-se cabeçalhos e valores textuais; não fórmulas, estilos, macros nem o arquivo Excel. Cabeçalhos vazios, repetidos ou longos demais e células sem cabeçalho são rejeitados. Limites: 64 MB, 100 mil linhas, 256 colunas. Gravação atômica; repetir arquivo/origem não cria outro lote; validação não grava. A exportação do legado reproduz cabeçalhos e valores do lote em CSV ou XLSX. Os seletores escolhem schemas do banco local, nunca conexões externas.

**Motivo.** Preservar a planilha pronta do responsável sem DDL nem nomes de tabela fornecidos.

**Consequências/limites.** Guardar um lote não disponibiliza servidores na busca nem nas declarações; isso exige a [conversão](#conversao-do-legado).

Origem: decisões 002, 027

<a id="conversao-do-legado"></a>

## Conversão do legado para o Núcleo

**Decisão.**

- Fluxo: Legado → prévia/mapeamento → validação → confirmação → Núcleo. Autorizar a implementação não autoriza carga real: a carga exige confirmação posterior após conferência do relatório, com backup antes da primeira carga real de uma origem.
- A base cadastral DOF/DTC tem 18 campos canônicos; colunas extras ficam no legado, sem inferência de significado. Os 18 campos não substituem frequência, atos funcionais, incorporações nem períodos contributivos.
- O assistente oferece os cinco tipos, sugere mapeamento por sinônimos, mostra prévia das primeiras 20 linhas, valida obrigatórias e rejeita posições repetidas ou ausentes. Campos não mapeados não são inventados.
- A conversão usa o importador canônico (pessoa por CPF, vínculo por origem/matrícula), preenche só campos vazios e conserva valores existentes, inclusive edições manuais; divergências são reportadas por linha/campo/referência, sem fila de resolução automática. Referências complementares divergentes são preservadas.
- Validação simula e desfaz. Aplicação exige assinatura HMAC vinculada a sessão, lote, mapeamento e estado das pessoas/vínculos sob locks; mudança entre validar e aplicar exige nova validação. Períodos IPAM usam digest com identificadores/datas/`xmin`.
- Linhas rejeitadas e em quarentena não são aplicadas; as demais são aplicadas atomicamente. O hash da conversão (lote, tipo, mapeamento, política) impede duplicação. A auditoria registra o id do lote legado no lote canônico. Snapshots emitidos não mudam.
- Relatório na tela limitado a mil ocorrências; "Baixar todas as ocorrências em XLSX" revalida sem gravar (arquivo com dados pessoais, até 64 MB, não é backup).

**Motivo.** Disponibilizar o legado às declarações com conferência humana e sem sobrescrever correções locais.

Origem: decisão 028

<a id="edicao-do-cadastro-local"></a>

## Edição do cadastro local

**Decisão.** Só o administrador corrige dados de pessoa/vínculo no Núcleo local, independentemente da origem, com revisão concorrente, CPF validado e cifrado, motivo e confirmação do alcance; o motivo fica em auditoria cifrada. Não atualiza o banco ou a API externa. O cadastro mostra sugestões derivadas dos [ajustes nas declarações](#ajuste-nesta-declaracao) que divergem do cadastro atual, identificadas por vínculo, documento e revisão; nunca são aplicadas automaticamente, continuam consultáveis após emissão/cancelamento e somem quando deixam de divergir, quando o ajuste é removido ou quando o documento é excluído.

**Motivo.** Corrigir a fonte local de forma rastreável, separada do ajuste pontual de uma declaração.

Origem: decisões 027, 033

<a id="ajuste-nesta-declaracao"></a>

## Ajuste nesta declaração

**Decisão.** "Ajustar nesta declaração" é o padrão nos editores DOF/DTC: o valor ajustado fica na entrada cifrada da declaração, com revisão, motivo e auditoria, sem escrever no cadastro nem em fontes externas; remover o ajuste restaura a referência canônica. Respeita estado, perfis e bloqueios (encaminhamento DOF ativo impede). Valores efetivos participam de cálculo, prévia, conferência e snapshot. CPF/matrícula ajustados não trocam a identidade pessoa/vínculo nem reconciliam duplicidades; fonte íntegra e provas de revisão continuam exigidas.

**Motivo.** Permitir corrigir a declaração sem alterar o cadastro canônico.

Origem: decisão 033

<a id="historico-do-servidor"></a>

## Histórico do servidor

**Decisão.**

- Histórico por pessoa/vínculo separa fatos funcionais (férias, licenças, abono pecuniário, abono de permanência e outros) de lançamentos financeiros. Não calcula direitos, tributos, saldos legais ou folha.
- A importação de histórico é do vínculo selecionado e declara um único grupo (funcional ou financeiro); linhas de outro grupo são rejeitadas; divergências ficam para revisão, sem sobrescrita de correções manuais. Relações usam IDs de registros existentes do mesmo vínculo, sem associação heurística.
- Valores são strings decimais exatas; somas em centavos inteiros. Previsto, informado, pago e estornado são estados distintos. Estorno exige pagamento do mesmo vínculo, mesmo valor e natureza, não pode duplicar, e pagamento estornado não admite alteração incompatível.
- Conteúdo e revisões cifrados; revisões append-only com antes/depois, motivo, autoria e data; importações preservam lote/linha e origem/id.
- Consulta com `consultar_pessoa`; escrita, importação e exportação são administrativas. O XLSX exportado inclui metadados de rastreabilidade e não é modelo de reimportação direta.

**Motivo.** Registrar o histórico funcional e financeiro sem misturar com cálculo de direitos.

**Em aberto.** Modelos e campos finais das tabelas funcionais e financeiras dependem de exemplos de origem e não devem ser inferidos do modelo genérico.

Origem: decisão 033
