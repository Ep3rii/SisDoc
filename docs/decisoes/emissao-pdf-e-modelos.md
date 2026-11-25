# Emissão, PDF e modelos

Escopo: aprovação formal de modelo, emissão com numeração e snapshot, processamento e armazenamento de PDF, consulta, cópia, cancelamento, exclusão física, modelos oficiais versionados e emissão em lote.

<a id="aprovacao-formal"></a>

## Aprovação formal de modelo

**Decisão.**

- `documentos.aprovacao_modelo` registra tipo, versão de regra (`regra_versao_id`), versão de template (`template_versao_id`, coerente com o tipo), `aprovado_por`, `referencia_decisao`, `registrado_por` (`current_user`) e `aprovado_em`. É única por tipo+regra+template, imutável por gatilho e gravável apenas pelo papel proprietário do banco; o aplicativo só lê.
- O registro é feito por `npm run aprovar-modelo [DOF|DTC_IPAM|DTC_COMISSIONADO|DTC_INSS]`: comando interativo que mostra regra e template vigentes, pede aprovador e referência da decisão e exige digitar `APROVAR <TIPO>`. É auditado (`modelo_aprovado`) e permanente. Nunca é executado automaticamente.
- A aprovação vale para o tipo e a versão de template exatos: aprovar um tipo não libera outro, e aprovar v1 não libera v2.
- Sem aprovação da regra e do template vigentes do tipo, a emissão é recusada com mensagem que orienta registrar a aprovação. Não existe chave, flag ou configuração que transforme modelo provisório em oficial.

**Motivo.** Regra de cálculo e templates são provisórios até validação formal pela área responsável; a liberação precisa ser um ato humano, explícito e rastreável.

**Aprovação dos modelos v3 (25/11/2026).** O responsável aprovou os templates v3 dos quatro tipos (`emissao-dof-3`, `emissao-dtc-ipam-3`, `emissao-dtc-comissionado-3`, `emissao-dtc-inss-3`), que substituem a v2 (nunca emitida). Como a recriação do banco preserva só os usuários, o registro em `documentos.aprovacao_modelo` é feito no banco novo, logo após a troca (T065), com `npm run aprovar-modelo <TIPO>` para cada tipo, citando esta seção como referência.

Origem: decisões 002, 022, 023, 029

<a id="emissao"></a>

## Emissão

**Decisão.**

- DOF: `POST /api/v1/documentos/:id/emitir`; DTC: `POST /api/v1/dtc/:id/emitir`. Coordenador ou administrador. Cabeçalho `Idempotency-Key` obrigatório: mesma chave e mesmo documento devolvem a mesma emissão; reuso em outro documento ou revisão retorna 409.
- Revalida na revisão atual: conferência, prova de fonte (pessoa, vínculo, revisões e, na DTC, períodos IPAM), regra vigente e aprovação do modelo.
- Numa única transação: `SELECT … FOR UPDATE` em `documentos.numeracao` (tipo, ano em `America/Sao_Paulo`); reserva do próximo número (DOF `N° {n}P/{ano}`, DTC `N° {n}/{ano}`); snapshot cifrado completo (fonte, cálculo, blocos, processo, assinaturas, regra, template, aprovação; contexto `documentos/emissao/<id>/snapshot_cifrado`); inserção de `emissao`, `emissao_aprovacao` (vínculo imutável à aprovação usada, validado por gatilho) e `job_pdf`; documento → `emitido`; auditoria (`dof_emitida` etc.).
- Emissão oficial é apenas a que tem linha em `emissao_aprovacao`. O número nunca é reutilizado.
- PDF só é gerado depois do commit, reprocessando a mesma emissão e o mesmo número.

**Motivo.** Número, snapshot e job precisam nascer juntos e de forma idempotente; a conferência sozinha não basta para emitir.

Origem: decisões 017, 018, 022, 023

<a id="worker-de-pdf"></a>

## Worker de PDF

**Decisão.**

- `WorkerPdfEmissao` inicia com a API: ciclo de 1 s, lote de até 10, posse de 2 min. A reivindicação usa `FOR UPDATE SKIP LOCKED`, incrementa tentativas e associa UUID de posse e prazo; `sem_trabalho` significa apenas que não havia job elegível naquele instante.
- Após o commit da posse: decifra e valida o snapshot e a identidade do documento, renderiza e [grava](#armazenamento-de-pdf). O UUID da posse identifica arquivo e artefato da tentativa. A conclusão bloqueia o job e confere que a mesma posse continua vigente antes de inserir caminho e SHA-256 em `artefato_pdf` e concluir, atomicamente; tentativa que perdeu a posse não conclui nem sobrescreve.
- Falha só marca `falhou` com posse válida; o banco recebe mensagem genérica (`erro_sanitizado`) e a exceção original não vai para log sem sanitização. Jobs falhos são reagendados automaticamente com espera crescente, até 5 tentativas, mantendo emissão e número. Posse expirada sem tentativas restantes encerra como falha. Jobs de documento em exclusão pendente ficam de fora.
- Renderização: HTML escapado em contexto isolado do Chromium, JavaScript e downloads desabilitados, requisições bloqueadas, CSP restritiva, contexto sempre encerrado; páginas A4 com número de página, cabeçalho de tabela repetido e sem quebra no interior das linhas. Nenhum log de dados.
- `SISDOC_WORKER_PDF=desligado` desliga o worker (somente testes). A conta do serviço precisa ter o Chromium do Playwright disponível.

**Motivo.** Processar fora da transação de emissão, com recuperação de falhas sem duplicar emissões ou números.

**Consequências/limites.** A posse não é renovada: prazo insuficiente pode repetir trabalho e deixar arquivo órfão. Após falha ou resultado incerto pode existir arquivo sem registro; não apagar arquivos só pela ausência momentânea de metadados.

**Em aberto.** Coleta segura de órfãos e procedimento de recuperação após interrupção abrupta; reprocessamento manual auditado; autorização e reprodutibilidade das fontes tipográficas do sistema usadas no PDF.

Origem: decisões 018, 020, 022

<a id="armazenamento-de-pdf"></a>

## Armazenamento de PDF

**Decisão.** Diretório em `pdf.diretorio` de `aplicacao.json` (absoluto, fora do repositório); sem ele, `pdf` na raiz da instalação. Nome interno `<uuid>.pdf`, nunca derivado de caminho, CPF ou matrícula. O componente rejeita raiz de volume e junções/links na pasta ou no arquivo; cria temporário exclusivo na mesma pasta, grava, sincroniza, fecha, relê e compara SHA-256 e tamanho; publica com hard link sem sobrescrever e remove o temporário. Leitura exige o SHA-256 esperado. Mesma tentativa com bytes iguais reconhece o arquivo existente; bytes diferentes geram erro sem sobrescrita. A pasta deve ter permissão restrita à conta do serviço.

**Motivo.** Gravação atômica e verificável, sem nome controlado pelo usuário.

**Consequências/limites.** O arquivo não é cifrado nem imutável para outros processos com escrita na pasta; o hash detecta alteração. A verificação de junções não é atômica e não substitui a ACL. Temporários órfãos após interrupção abrupta precisam de procedimento de limpeza.

Origem: decisões 019, 022, 036

<a id="nome-do-arquivo-pdf"></a>

## Nome do arquivo PDF

**Decisão.** Nome de download `NOME_TIPO_AAAA-MM-DD.pdf`, com a data do instante em `America/Sao_Paulo`. A parte do nome remove acentos, caracteres especiais e dígitos; entradas sem letras utilizáveis são rejeitadas; limite de 80 caracteres incluindo sufixo e extensão. Colisões do mesmo dia: a primeira sem sufixo, depois `_2`, `_3`… O formatador não aceita CPF, matrícula ou caminho.

**Motivo.** Nome legível sem expor identificadores pessoais.

Origem: decisões 018, 022, 023

<a id="consulta-copia-e-cancelamento"></a>

## Consulta, download, histórico, cópia e cancelamento

**Decisão.**

- `GET /api/v1/emissoes/:id`: situação da emissão e do PDF.
- `GET /api/v1/emissoes/:id/pdf`: autor ou emitente, coordenador e administrador; demais recebem 404. Cada acesso é auditado (`pdf_baixado`, `pdf_nao_encontrado`, `pdf_indisponivel`).
- `GET /api/v1/historico?tipo=DOF|DTC&escopo=proprio|todos`: `proprio` = últimas 5 emissões em que o usuário é autor ou emitente; `todos` = últimas 50 (coordenador e administrador). Auditado. Documentos com exclusão pendente não aparecem.
- `POST /api/v1/documentos/:id/copia` (DTC: `/dtc/:id/copia`): analista participante ou coordenador; cria rascunho a partir do snapshot sem alterar a emissão. O administrador não copia.
- `POST /api/v1/documentos/:id/cancelar`: somente administrador; motivo obrigatório cifrado (`motivo_cancelamento_cifrado`), quem e quando. O número não é reutilizado e o snapshot não muda.

**Motivo.** Rastreabilidade de cada acesso ao documento emitido e anulação sem apagar histórico.

Origem: decisões 022, 023, 027, 030

<a id="exclusao-fisica-de-documentos"></a>

## Exclusão física de documentos

**Decisão.** Somente o administrador pode apagar fisicamente documentos e PDFs, inclusive emitidos. Exige motivo com ao menos 15 caracteres, revisão atual e a confirmação `EXCLUIR DOCUMENTO <UUID>`. O PDF é removido pelo componente de armazenamento antes dos registros; falhas ficam em fila persistente para o worker (`exclusao_documento` pendente). Cópias dependentes impedem a exclusão. A auditoria permanece e a numeração não volta a ficar disponível. A sugestão de cadastro derivada do documento também desaparece.

**Motivo.** Decisão do responsável para corrigir documentos indevidos.

**Consequências/limites.** Exclusão não é cancelamento e não substitui a anulação de declaração já entregue; cópias baixadas, impressas ou em backup não são removidas.

Origem: decisões 027, 033

<a id="modelos-oficiais-versionados"></a>

## Modelos oficiais versionados

**Decisão.**

- A referência oficial de saída são as imagens-modelo da pasta de modelos (fora do Git, pois contêm exemplos de documentos). Só o brasão municipal, sem dados pessoais, é incorporado ao HTML, sem rede.
- Versões vigentes de template: `emissao-dof-3`, `emissao-dtc-ipam-3`, `emissao-dtc-comissionado-3`, `emissao-dtc-inss-3` (identificação por matrícula + vínculo e situação), usadas nas novas emissões, nas prévias e na CLI de aprovação. A v2 foi removida sem ter sido emitida.
- Templates e aprovações anteriores são imutáveis; os renderizadores v1 continuam selecionados pela versão gravada no snapshot e PDFs antigos não são regravados. Versão desconhecida falha explicitamente.
- Formulários: DOF com cabeçalho e brasão, identificação em grade, frequência com cabeçalhos agrupados (deduções, incorporações, tempo), nota das licenças e segunda página com blocos, declaração e assinaturas; DTC IPAM (Anexo III) e Comissionado (Anexo VIII) com órgão/CNPJ, dados pessoais, cargo, períodos/total, responsabilidade, visto, local/data e observações (Comissionado com atos de nomeação/exoneração por cargo); DTC INSS em formulário RGPS com categorias por período e segunda página de licenças, documentação, observações e responsabilidade; demonstrativo DTC como anexo separado.
- Paginação sem corte, sem escala global e sem limite de páginas: conteúdo extenso gera mais folhas.
- Todo conteúdo é dinâmico; marcações vêm do conteúdo salvo, nunca do exemplo. O campo **Classe** da DOF fica vazio (não há fonte; não se infere de nível/referência).
- A CSP autoriza o CSS fixo por SHA-256 e imagens locais/`data:` para o brasão; scripts e estilos arbitrários continuam bloqueados. Frontend, templates e API são publicados juntos.

**Motivo.** Reproduzir os formulários oficiais sem alterar documentos já emitidos.

**Consequências/limites.** A mudança de desenho não alterou nem aprovou as regras de cálculo.

Origem: decisões 022, 023, 029

<a id="emissao-em-lote"></a>

## Emissão em lote

**Decisão.** A emissão em lote é conveniência da interface, não nova transição. DOF usa a página atual de conferidas; DTC usa os conferidos carregados do tipo selecionado; o escopo exibido é indicado ao operador. Cada item exige prévia atual, prova de fonte compatível com documento/revisão, fonte explicitamente válida e revisão individual. A tela chama a emissão individual, sequencialmente, com `Idempotency-Key` própria por documento. Não há transação global nem rollback do lote; falha de um item não oculta as emissões concluídas. Repetir item incerto reutiliza a chave enquanto a página estiver aberta; após recarregar, resolver pelo Histórico, nunca por nova emissão presumida.

**Motivo.** Agilizar o trabalho mantendo todas as validações no servidor por documento.

Origem: decisão 034
