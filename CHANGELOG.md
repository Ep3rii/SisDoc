# Histórico de mudanças

Registro resumido das entregas do SisDoc (emissão de DOF e DTC — SEMAD/Prefeitura
de São Luís), em ordem cronológica inversa. Decisões e justificativas ficam em
[docs/decisoes](docs/decisoes/); o planejamento das próximas etapas, em
[docs/ROADMAP.md](docs/ROADMAP.md).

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
