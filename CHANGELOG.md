# Histórico de mudanças

Registro resumido das entregas do SisDoc (emissão de DOF e DTC — SEMAD/Prefeitura
de São Luís), em ordem cronológica inversa. Decisões e justificativas ficam em
[docs/decisoes](docs/decisoes/); o planejamento das próximas etapas, em
[docs/ROADMAP.md](docs/ROADMAP.md).

## 14/12/2026 — spec 003, fatia 3: formato, chaves, integridade, cascata e correspondências (v0.17.0)

Terceira fatia da [spec 003](specs/003-importacao-base-18/spec.md). **Sem mudança de esquema** e com a
importação nova **desligada** (sem `importacao.base18Liberada`). A conferência passa a aplicar as regras do
cruzamento interno; nada é gravado no núcleo.

- **Etapa (a), linha a linha** — G2 a G13 e N1 a N38 (exceto N15, N20, N23 e N37), com as normalizações G6,
  G8, G10, G11a, K1, K2 e K8a gravando o valor original e o normalizado; CPF com dígito inválido rejeita (K3).
- **Etapas (b), (c) e (f), em SQL sobre o preparo** — chaves e duplicidade (G4, K4 a K7, K17, K19 a K21,
  K24, K25), integridade entre tabelas (K8 a K18, K22, K23, N15) e correspondências da área (X3 a X6) pela
  versão fixada na carga; sem versão registrada, toda linha do tipo é rejeitada (P5).
- **Cascata por causa raiz** — a rejeição desce de pessoa a vínculo, filhas, notas e lançamentos; cada linha
  aponta a causa raiz original, guardada de forma compacta por causa, planilha e arquivo.
- **Ocorrências e contagens** — cada ocorrência traz planilha, arquivo, linha, regra, campo e efeito; valor
  de campo sensível só cifrado. Contagens por planilha: lidas, normalizadas, rejeitadas diretas e em cascata
  e com aviso.
- **Listas fechadas do dicionário** — novas em `@sisdoc/contratos` (`dominios-fechados.ts`), fora do conteúdo
  versionado do catálogo.

## 14/12/2026 — spec 003, fatia 2: recebimento, leitura em fluxo e processo da importação (v0.16.0)

Segunda fatia da [spec 003](specs/003-importacao-base-18/spec.md). **Sem mudança de esquema** e com a
importação nova **desligada**: sem `importacao.base18Liberada`, o envio responde 403 e nada roda.

- **Recebimento** — `POST /api/v1/admin/importacoes` grava o ZIP em fluxo numa pasta configurada, com o
  SHA-256 calculado no caminho, e responde 202; o pacote é apagado ao fim da leitura (FR-067).
- **Leitores em fluxo, sem dependência nova** — ZIP por leitura posicional (ZIP64, senha, método, taxa,
  bomba de compressão, CRC-32) e CSV incremental (UTF-8 partido, BOM, CRLF, aspas, G1 a G3, limite de linhas),
  com contrapressão.
- **Regras do pacote** — P1 a P5, data de corte (FR-005) e formato antigo (D11), com a regra e o arquivo na
  recusa, sem dado pessoal.
- **Preparo** — lotes de 5.000 linhas com `unnest`, campos sensíveis já cifrados e CPF também em HMAC.
- **Processo da importação** — a conferência roda num processo filho com limite de memória e prioridade
  baixa, com pulso, cancelamento seguro, uma carga por vez (409) e recuperação ao subir a API.
- **Consultas** — `GET /admin/importacoes` e `GET /admin/importacoes/{id}`, `cancelar` e `descartar`.
- **CLI** — `npm run importacao-base -- --conferir | --situacao | --cancelar | --ajuda`.
- **Configuração** — bloco opcional `importacao` em `aplicacao.json`; o instalador cria a pasta `pacotes`.

## 12/12/2026 — spec 003, fatia 1: esquema fechado da importação da base de 18 tabelas (v0.15.0)

Primeira fatia da [spec 003](specs/003-importacao-base-18/spec.md). **A troca do esquema na
Produção é feita por `recriar-banco`, com confirmação do responsável.** A importação nova
continua desligada até o aceite (fatia 10).

- **Esquema** — núcleo ampliado com 13 tabelas novas (eventos, lançamentos financeiros, atos,
  referências de dossiê, avaliação e carreira) e colunas novas em pessoa, vínculo e históricos;
  matrícula do SIARH por vínculo; esquema `importacao` ampliado (arquivos, progresso, cascata,
  versões, correspondências; uma carga ativa por vez); esquema `preparo` com 18 tabelas
  `UNLOGGED`.
- **De-para e catálogo** — versão 1 do de-para (214 campos) e do catálogo de regras (116
  regras), versionados por SHA-256.
- **Busca e ficha** — a matrícula do SIARH aparece como "matrícula 2".
- **Troca** — o `recriar-banco` recusa a troca quando há importação em andamento.

## 25/11/2026 — spec 000-baseline (implementada; troca na Produção pendente)

Entrega da [spec 000-baseline](specs/000-baseline/spec.md), que leva o sistema ao
[modelo de dados alvo](docs/DADOS_SISDOC.md) (frente H do roadmap). **Ainda não publicada:**
a Produção segue no banco anterior até a troca (T065).

- **Especificação** — spec, plano, decisões, dicionário de dados
  ([data-model.md](specs/000-baseline/data-model.md)), contratos e 76 tarefas em 9 fases;
  PB, PV e LIC/PRE passam a ser os tipos `INCORPORACAO_PUBLICA`, `INCORPORACAO_PRIVADA` e
  `INCORPORACAO_LICENCA_PREMIO` do histórico funcional.
- **Banco de dados** — banco novo no esquema único: pessoa (CPF) → matrícula → vínculo
  (matrícula + número) → históricos funcional e financeiro (este por período: `SALARIO`,
  `COMISSAO`, `VANTAGEM`), dependentes por pessoa e nenhum campo de origem (o rastreio é pela
  carga). Esquema legado e planilha legada removidos.
- **Instalação** — `npm run setup` cria o banco novo e recebe os usuários preservados por
  `npm run exportar-usuarios`.
- **Importação** — importação única de um pacote no
  [layout do SisDoc](specs/000-baseline/contracts/layout-carga.md) (XLSX com uma aba por tabela,
  ZIP ou CSV/XLSX de uma tabela), validada inteira antes de gravar, com ocorrências por carga e
  desfazer carga; tipos de importação antigos, mapeamento de colunas, XML SisDoc v1, assistente
  Legado → Núcleo e sincronização antiga removidos.
- **Pull da API externa** — a cada 12 h (intervalo ou horários fixos configuráveis), pelo mesmo
  caminho da importação; a API real ainda não existe e o pull é testado contra a API simulada.
- **Consulta** — busca por CPF → matrícula → vínculo e ficha com pessoa, matrícula, vínculo,
  dependentes e históricos do vínculo; busca ordenada pela chave do vínculo, usando o índice.
- **Cadastro** — edição manual do cadastro, correção do cadastro dentro dos editores e sugestões
  cadastrais removidas; os ajustes por declaração permanecem.
- **Documentos** — DOF e DTC por matrícula + vínculo, com modelos v3 (`emissao-dof-3`,
  `emissao-dtc-ipam-3`, `emissao-dtc-comissionado-3`, `emissao-dtc-inss-3`) aprovados pelo
  responsável em 25/11/2026 ([decisão](docs/decisoes/emissao-pdf-e-modelos.md#aprovacao-formal));
  a v2 sai sem ter sido emitida. O registro com `npm run aprovar-modelo` é feito no banco novo,
  logo após a troca.
- **Troca da Produção** — `npm run recriar-banco`: 9 passos com confirmação digitada nos
  destrutivos, backup verificado por restauração num cluster temporário, cópia protegida do
  backup e reversão guiada. Ensaio em ambiente descartável (roteiro completo em 47 s e reversões
  forçadas depois dos passos 5 e 7) registrado em [ensaio-troca.md](specs/000-baseline/ensaio-troca.md);
  roteiro do dia da troca em [docs/OPERACAO.md](docs/OPERACAO.md).
- **Qualidade** — PostgreSQL 16 instalado no runner Linux do CI para o ensaio da troca; prazo
  próprio para o teste do `npm run setup` interativo; erro de conexão ociosa do pool ao encerrar
  o PostgreSQL de teste tratado.
- **Pendências** — troca na Produção (T065), teste das regras da carga com amostra real
  anonimizada (T072), conferência da DOF e de cada DTC v3 com dossiê real (T074) e divergências
  do total IPAM e da SOMA DEDUÇÕES, que aguardam informação do responsável.

## 24/11/2026

- **Plataforma** — o SisDoc passa a rodar em Linux e Windows com o mesmo código; serviços
  via systemd (Linux) e WinSW (Windows) e instalador portável que mantém as permissões restritas.
- **Segurança/rede** — HTTPS terminado somente no proxy Caddy; a API escuta HTTP em loopback
  e aceita apenas a origem pública configurada.
- **Login** — o IP real do cliente passa a ser obtido via proxy, corrigindo o bloqueio de
  login que atingia todos os usuários após falhas de qualquer pessoa.
- **Banco de dados** — migrações 001–025 e `npm run migrar` substituídas por um esquema
  consolidado único; o banco de Produção não precisou ser alterado. Guia de migração de máquina removido.
- **Inicialização** — configuração encontrada automaticamente na raiz padrão de cada sistema.
- **Qualidade** — integração contínua com testes em Linux e Windows; suítes de banco voltaram
  a rodar no servidor; código morto removido da web e da API.
- **Rascunhos/PDF/editores** — correção de bugs confirmados (incluindo erro 500 ao confirmar
  início de DOF por quem não é autor, agora recusado e auditado) e de bugs restantes da web.
- **Governança** — constituição do projeto v1.0.0 (princípios I–VII) ratificada no repositório.
- **Implantação** — versão portável implantada em Produção (TLS movido para o proxy, sem mudança no banco).
- **Repositório** — saídas dos testes visuais fora do Git, arquivos do Copilot removidos,
  apoios de teste reunidos e documentação consolidada (este histórico e o roadmap).

## 08/11/2026

- **Login** — ícone de mostrar senha centralizado, mensagens fora do cartão; copiar/colar
  bloqueado nos campos de senha a pedido do responsável.
- **Editor DOF** — editor e prévia em metades iguais acima de 900 px (empilhados abaixo);
  Salvar rascunho visível desde a abertura; fonte DOF reconsultada ao voltar à janela.
- **Acessibilidade e leitura** — auditoria visual automatizada (Playwright + axe) com correções
  de foco encoberto, altura da prévia, fontes ≥ 13 px, contraste, regiões roláveis e textos longos.
- **Apresentação** — datas em dd/mm/aaaa e competências em mm/aaaa; hierarquia de botões revisada
  (cancelar/devolver secundários, vermelho só para exclusão).
- **Usuários** — lista primeiro e cadastro de novo usuário em janela modal com regras de senha visíveis.
- **Navegação** — menu reduzido a Início, DOFs, DTCs, Histórico e Administração; listas DOF/DTC
  com abas Rascunhos/Encaminhadas/Devolvidas/Conferidas, contagens, ordenação e paginação no servidor.
- **Histórico do vínculo** — filtro único (período, competência, rubrica) aplicado no servidor.
- **Ficha do servidor** — Início como entrada de todos os perfis; matrícula única abre a ficha
  direto, com cálculo DOF e DTCs pré-selecionadas por vínculo.
- **Busca** — busca de servidor unificada no topo e no Início (matrícula ou nome inferidos; `/` foca).
- **Documentação** — invariantes do projeto reorganizados por tema.

## 05/11/2026

- **Implantação** — primeira publicação versionada (release v0.1.0: edição e homologação), com backup prévio do banco.
- **Ambiente** — instalação única editável chamada Produção, servida pelo próprio checkout; sem
  Homologação/staging (decisão [035](docs/decisoes/infraestrutura-e-implantacao.md#ambiente-unico-de-producao)).
- **Interface** — datas de tabelas padronizadas, login centralizado sem menu lateral, aviso de
  aprovação junto aos controles de emissão, contraste e estilos de botão uniformizados.
- **Importação** — tela reorganizada em etapas; menu recolhe abaixo de 900 px.
- **Histórico funcional/financeiro** — importação por vínculo separada em Histórico Funcional e
  Histórico Financeiro, com o grupo exigido e validado pela API.

## 04/11/2026

- **Edição contextual** — dados do servidor editáveis dentro da DOF e das três DTCs como ajuste
  exclusivo da declaração; correção do cadastro local separada e administrativa; sugestões
  cadastrais derivadas dos ajustes (decisão [033](docs/decisoes/dados-importacao-e-sincronizacao.md#ajuste-nesta-declaracao)).
- **Prévia** — atualização instantânea a cada alteração válida, com zoom, página inteira e ampliação.
- **Pendências** — contadores de Encaminhados e Retornos.
- **Importação do Núcleo** — mapeamento de colunas na própria tela, XML SisDoc v1 e escolha de aba XLSX.
- **Histórico funcional/financeiro** — registro por vínculo (férias, licenças, abonos, lançamentos
  com estornos), cifrado, com revisões, importação idempotente, filtros e totais globais e exportação.
- **DTC** — editor organizado em abas com resumo de totais.
- **Emissão em lote** — emissão sequencial de DOFs/DTCs conferidas, item a item, e motivos exigidos
  somente quando há mudança real (decisão [034](docs/decisoes/emissao-pdf-e-modelos.md#emissao-em-lote)).
- **Blocos da DOF (página 2)** — sugestão revisável a partir de eventos funcionais, sem classificação ou cálculo automático.
- **Desempenho** — telas carregadas sob demanda; carregamento inicial reduzido.
- **Implantação** — evolução do Núcleo e melhorias de UI/UX publicadas com backup cifrado verificado.

## 03/11/2026

- **Infraestrutura** — instalação limpa em VM dedicada (Windows Server), PostgreSQL restrito a loopback.
- **Serviços** — API e proxy Caddy registrados como serviços Windows automáticos; acesso pela rede
  local com escopo restrito por firewall (decisões [031](docs/decisoes/infraestrutura-e-implantacao.md#proxy-e-tls) e [032](docs/decisoes/infraestrutura-e-implantacao.md#proxy-e-tls)).
- **Perfis** — perfil Secretário Adjunto descontinuado; analista, coordenador e administrador podem
  consultar e editar rascunhos de terceiros (decisão [030](docs/decisoes/fundacao-dados-e-seguranca.md#perfis-e-autorizacao)).
- **Repositório** — publicação do estado atual no repositório remoto.

## 01/11/2026

- **Modelos oficiais** — DOF, DTC IPAM, DTC Comissionado e DTC INSS adaptados aos formulários
  oficiais (versão 2); emissões novas passam a exigir nova aprovação formal por tipo (decisão [029](docs/decisoes/emissao-pdf-e-modelos.md#modelos-oficiais-versionados)).
- **Segurança** — senhas com no mínimo 10 caracteres; somente coordenadores ativos recebem encaminhamentos.
- **Menu** — Administração (Usuários, Importação e exportação, Sincronização, Auditoria) reorganizada.
- **Prévias** — prévia da DOF carregada automaticamente ao reabrir; prévias com estilo correto sob a CSP.
- **Telas** — transferência em quatro abas, filtros padronizados nas listas, cadastro agrupado, ações
  destrutivas separadas, tabelas mais compactas.
- **Legado** — assistente Legado → mapeamento → validação → Núcleo, preservando edições manuais;
  busca de servidores com lista paginada por matrícula (decisão [028](docs/decisoes/dados-importacao-e-sincronizacao.md#conversao-do-legado)).
- **Arquitetura** — modularização da API e da web por domínio, com documentação das funções.
- **Operação** — diagnóstico somente leitura da instalação e manual resumido para ligar a aplicação.

## 31/10/2026

- **Fundação** — monólito com HTTPS, PostgreSQL 16, motor de cálculo compartilhado API/navegador e casos de referência.
- **Acesso** — autenticação, sessões, CSRF, perfis, auditoria e administração de usuários.
- **Consulta** — busca de servidores por nome, CPF ou matrícula, com vínculos e eventos.
- **DOF** — rascunhos, blocos, processo, encaminhamento, pré-conferência, conferência, devolução,
  numeração, PDF, histórico, cópia e cancelamento; emissão condicionada à aprovação formal.
- **DTC** — DTC IPAM, Comissionado e INSS de ponta a ponta (INSS com modelo provisório).
- **Importação** — CSV/XLSX pela CLI e pela tela, com quarentena, idempotência e conferência;
  base legada configurável e sincronização com API simulada.
- **Administração** — Informática com acesso funcional completo, edição do cadastro local com motivo
  e auditoria, exclusão controlada de documentos, exportação CSV/XLSX.
- **Implantação** — primeira instalação local com uso operacional autorizado; modelos v1 aprovados
  formalmente para DOF e as três DTCs.
