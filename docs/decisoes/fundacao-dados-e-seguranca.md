# Fundação, dados e segurança

Escopo: referências de regra adotadas, proteção e integridade dos dados no banco, autenticação, perfis, autorização, acesso a dados pessoais, auditoria e autorização de uso operacional.

<a id="referencias-e-regras-provisorias"></a>

## Referências e regras provisórias

**Decisão.** Nos conflitos históricos entre as referências, vale:

| Tema | Escolha | Condição |
|---|---|---|
| P/F | excedente acima de 180 entra na dedução | provisório, versionado |
| Escopo T/S e P/F | por vínculo na DOF; por período no IPAM; perfil IPAM inferido para Comissionado/INSS (com aviso) | aprovação pendente |
| Cabeçalho DOF | exibir dias brutos e tempo líquido com rótulos distintos | não alterar textos oficiais |
| Referência sem hífen | nível vazio e aviso | não reproduzir `#VALUE!` |
| Totais após 41 anos | somar todos os anos | não reproduzir o limite da planilha |

O cálculo principal usa datas inclusivas; a calculadora auxiliar de incorporação aceita convenção inclusiva ou exclusiva. No IPAM, o excesso de licenças é aplicado ao total, não às linhas anuais. Regras e layouts não aprovados formalmente bloqueiam a emissão (ver [aprovação formal](emissao-pdf-e-modelos.md#aprovacao-formal)).

**Motivo.** O prompt de construção consolidou divergências entre planilhas e anexos; a escolha precisa ser explícita e rastreável enquanto a área responsável não valida as regras.

**Em aberto.** Convenção de intervalos de incorporação e tratamento de afastamentos anteriores a períodos parciais continuam pendentes de validação institucional.

Origem: decisões 001, 003

<a id="protecao-de-dados"></a>

## Proteção de dados e cifragem

**Decisão.**

- Campos pessoais, entradas, ajustes, staging, snapshots e motivos que exigem proteção são `bytea` cifrado. Conteúdo JSON é serializado, validado e cifrado antes da gravação; nunca é pesquisado como JSON no banco. Nome e nome de busca ficam em texto para permitir a busca.
- Cifra AES-256-GCM, nonce aleatório de 12 bytes, tag de 16 bytes e envelope versionado. Schema, tabela, UUID do registro e campo são autenticados como contexto (AAD): o UUID é definido antes da cifra e o mesmo contexto é exigido na leitura.
- CPF validado e normalizado recebe HMAC-SHA-256 (`cpf_hash`) com chave separada, para busca e unicidade. As chaves são externas ao repositório e não intercambiáveis.
- A filiação (nome da mãe) é texto UTF-8 diretamente no envelope, não JSON (contrato obrigatório para importação e sincronização).
- Todo caminho de escrita e leitura de campo protegido usa o componente de proteção e tem teste; o banco não consegue provar que um `bytea` contém cifra válida.
- Dados pessoais não vão para logs, metadados de auditoria, URLs persistidas nem armazenamento persistente do navegador.

**Motivo.** Dados funcionais e pessoais de servidores exigem confidencialidade em repouso e vínculo criptográfico de cada valor ao seu registro.

**Consequências/limites.** Disco, backup e custódia das chaves continuam sujeitos a controles operacionais. URLs de consulta podem conter CPF ou matrícula: qualquer componente intermediário (proxy, logs) deve suprimir esses parâmetros.

Origem: decisões 002, 005, 013, 026

<a id="integridade-e-imutabilidade"></a>

## Integridade, imutabilidade e privilégios no banco

**Decisão.**

- O banco valida relações pessoa/vínculo e documento/template, formatos anuais ou por intervalo, limites de períodos e cargos, sobreposição e transições de estado. Alterar itens de um documento bloqueia a linha do documento.
- Auditoria, emissões/snapshots, ajustes, eventos de conferência/devolução, aprovações e versões de regra/template são protegidos por gatilho contra `UPDATE`, `DELETE` e `TRUNCATE`. Cancelar um documento não altera seu snapshot.
- O papel da aplicação recebe apenas concessões mínimas, por coluna quando possível, acompanhando cada funcionalidade e seus testes. Não tem escrita em `aprovacao_modelo`, não altera eventos imutáveis e não apaga dados pessoais. A existência de uma tabela não implica permissão.
- O schema `legado` guarda apenas a área de recepção de planilhas (ver [recepção do legado](dados-importacao-e-sincronizacao.md#recepcao-do-legado)).

**Motivo.** Garantias de integridade e de trilha de auditoria não podem depender só da API.

**Consequências/limites.** Administradores do PostgreSQL podem alterar permissões ou desabilitar gatilhos; a custódia dessas contas e a auditoria operacional continuam necessárias. A estrutura vigente está em `apps/api/src/esquema/esquema.sql` (ver [esquema consolidado](infraestrutura-e-implantacao.md#esquema-consolidado)).

Origem: decisões 002, 004, 022, 036

<a id="autenticacao-e-sessoes"></a>

## Autenticação e sessões

**Decisão.**

- Senhas com Argon2id; mensagem única para credenciais inválidas. A lista local de senhas proibidas é obrigatória para criar ou alterar senhas. A senha inicial é temporária e bloqueia as demais rotas até ser trocada.
- Limite de 5 falhas por matrícula e 20 por IP em janela de 15 minutos; os identificadores dos limites são HMACs com separação de domínio. Matrículas de usuário são únicas após normalização de espaço e caixa.
- O IP do cliente é o último item de `X-Forwarded-For`, aceito somente quando a conexão vem de loopback (o proxy local); fora de loopback o cabeçalho é ignorado.
- Cada login cria token aleatório de 256 bits; o banco guarda só o SHA-256 e o token anterior apresentado é revogado. Sessões expiram após 30 minutos de inatividade ou 8 horas. Logout, alteração de perfil, desativação e redefinição de senha revogam as sessões pertinentes.
- Cookie com prefixo `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`; HSTS ativo. O token CSRF é derivado por HMAC da sessão e fica só em memória na interface. Escritas autenticadas e o login exigem CSRF e `Origin` igual a `proxy.origemPublica`, a única origem aceita.
- Rotas sem política são negadas por padrão; apenas health e login são públicos.
- A administração de usuários revalida a sessão na transação, serializa mudanças de administradores e impede desativar ou rebaixar o último administrador ativo.

**Motivo.** Minimizar o valor de credenciais e tokens vazados e impedir CSRF; atrás do proxy, sem ler o IP real, 20 falhas de qualquer pessoa bloqueariam o login de todos.

**Consequências/limites.** Processos locais da máquina podem forjar `X-Forwarded-For`; o limite por matrícula é independente. O proxy não pode reescrever `Origin`.

**Em aberto.** Limitação sob carga e limpeza/retenção da tabela de limites de tentativas.

Origem: decisões 004, 036

<a id="perfis-e-autorizacao"></a>

## Perfis e autorização

**Decisão.**

- Perfis ativos: `analista`, `coordenador` e `admin` (administrador). O perfil Secretário Adjunto foi extinto: contas antigas foram convertidas para analista, inativadas e tiveram as sessões revogadas, sem transferir permissões exclusivas.
- A matriz é por ação, sem hierarquia implícita (fonte: `apps/api/src/seguranca/permissoes.ts`). Toda mutação revalida sessão, perfil e autorização na própria transação.
- Analista e coordenador são os perfis do setor de Cadastro de Pessoas: criam DOF/DTC, calculam, editam rascunhos, conferem; só o coordenador emite e recebe encaminhamento.
- Rascunhos (DOF e DTC) podem ser consultados e editados por analista, coordenador e administrador independentemente da autoria, apenas no estado `rascunho`. Encaminhamento DOF ativo continua bloqueando a edição até recolhimento ou devolução. Isso não amplia conferência, emissão, cancelamento, encaminhamento nem consulta de documentos conferidos.
- O administrador é da Informática e tem permissões explícitas: consulta dados pessoais completos e documentos de terceiros; edita, confere e emite documentos existentes; cancela emissões; exclui fisicamente documentos e PDFs; edita o cadastro local; administra usuários, auditoria, importação, exportação e sincronização. **Não** cria DOF/DTC nem gera cópia de emissão.
- Alterar permissões nunca aprova templates; aprovação formal, CSRF, sessão, revisão, auditoria, numeração e imutabilidade continuam obrigatórios para todos.

**Motivo.** Decisões do responsável: o sistema é ferramenta do Cadastro, a Informática opera documentos existentes e a autoria não deve bloquear o trabalho compartilhado em rascunhos.

Origem: decisões 004, 007, 026, 027, 030

<a id="acesso-a-dados-pessoais"></a>

## Acesso a dados pessoais completos

**Decisão.** Todos os perfis autenticados consultam dados de trabalho completos, sem mascaramento por perfil: CPF completo na listagem, no resumo, nos detalhes e na prévia (contrato `pessoa.cpf`). Selecionar um vínculo nos detalhes do servidor abre os dados pessoais completos e as referências paginadas (eventos, afastamentos, incorporações, períodos IPAM). Todo acesso completo é auditado, sem gravar o termo pesquisado, o CPF ou outros valores pessoais na auditoria. Login, cifra em repouso, CSRF e as permissões de alteração, emissão, exportação e exclusão permanecem independentes.

**Motivo.** O setor precisa dos dados completos para preparar e conferir as declarações; o controle é feito por autenticação e auditoria.

Origem: decisões 005, 014, 026, 028

<a id="auditoria"></a>

## Auditoria

**Decisão.** Eventos de acesso, administração, acesso negado, consultas funcionais, transições, emissão, download e transferência de dados são auditados sem senhas, tokens, corpos de requisição, provas HMAC, CPF, filiação ou motivos em texto. A consulta de auditoria (somente administrador) retorna dados minimizados e só identifica o alvo quando é um usuário. Erros de cálculo ou de negócio não apagam o registro de auditoria da tentativa.

**Atualização (01/12/2026): sessões de acesso.** A pedido do responsável, a consulta mostra o nome e a matrícula de quem praticou cada ato (usuário do sistema, não dado de servidor) e ganhou a visão **Sessões de acesso**: nome e matrícula, IP do login, hora do login, hora do logout, tempo da sessão e como ela terminou. Sem mudança de esquema:

- o evento `login` grava em `detalhes.sessao` uma referência opaca (HMAC do hash da sessão com a chave da instalação), que não permite recuperar nem usar a sessão;
- todo término grava a mesma referência: `logout` (Sair), `sessao_encerrada` com `detalhes.motivo` (`troca_senha`, `administrador` ou `novo_login`) e `sessao_expirada` com `motivo` (`inatividade` ou `limite_8h`) e `detalhes.fim`, o momento real do vencimento;
- uma varredura a cada 5 minutos, e antes de cada consulta de sessões, registra e remove as sessões vencidas, que antes ficavam na tabela;
- o término por ato do administrador fica no nome de quem perdeu a sessão, sem IP; o ato do administrador continua no seu próprio evento (`usuario_atualizado`, `senha_redefinida`);
- logins anteriores a 01/12/2026 não têm referência e aparecem com "Término não registrado".

**Motivo.** Rastreabilidade sem transformar a auditoria em nova cópia de dados sensíveis. Para os acessos, responder quem entrou, de onde, quando e por quanto tempo.

Origem: decisões 004, 006, 017

<a id="autorizacao-de-uso-operacional"></a>

## Autorização de uso operacional

**Decisão.** O uso operacional é autorizado por instalação, por registro expresso do responsável. A instalação de Produção está autorizada para as funções existentes e verificadas. Uma instalação nova começa sem autorização e exige registro próprio. A liberação de emissão por tipo depende ainda da [aprovação formal](emissao-pdf-e-modelos.md#aprovacao-formal) do modelo. Prévias e regras provisórias continuam identificadas como tal na interface, e documentos devem ser conferidos pelo responsável antes do uso.

**Motivo.** Agilizar a busca de dados e a preparação das declarações sem confundir disponibilidade técnica com validação institucional.

**Em aberto.** Não há marcador técnico dessa autorização na aplicação; o registro é documental.

Origem: decisões 021, 029
