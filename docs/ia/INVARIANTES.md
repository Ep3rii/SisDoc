# Invariantes

Regras obrigatórias para desenvolver e operar o SisDoc. Os identificadores
permitem citar uma regra em tarefas, revisões e testes. Este documento não é
um relatório de conformidade: uma regra escrita não comprova sua implementação.
Confirme comportamento no código e nos testes; registre entregas no
[CHANGELOG](../../CHANGELOG.md). Conflitos com decisões vigentes ou com a
constituição (`.specify/memory/constitution.md`) devem ser explicitados, não
resolvidos por suposição.

## Instalação única e operação

- **OP-01 — Só existe Produção.** A única instalação operacional é o checkout
  `C:\SisDoc`, cujo build é servido pelo serviço SisDoc. Esse checkout não é
  usado para desenvolvimento, builds de verificação ou testes: eles são
  feitos em worktree descartável (`git worktree`), removido ao final. Em
  `C:\SisDoc` o build só ocorre dentro do procedimento de atualização, com os
  serviços parados. Não criar Homologação, staging, banco operacional
  duplicado ou fluxo de promoção entre ambientes; um worktree descartável não
  é ambiente. Commits e tags históricos não são instalações ativas. Arquivos
  externos de configuração, TLS, PDFs, logs e backups não constituem outro
  ambiente.
- **OP-02 — Testes não usam a base real.** Recursos temporários e descartáveis
  dos testes existentes são permitidos; não representam um segundo ambiente
  operacional. Não redirecionar testes ao banco de Produção nem executar nele
  seeds fictícios, testes destrutivos ou ensaios de restauração. Fixtures e
  planilhas de teste são inteiramente fictícias.
- **OP-03 — Manutenção exige salvaguardas.** Não há migrações automáticas: o
  banco nasce de `esquema.sql`. Antes de manutenção direta de schema/dados
  reais, registrar o código em commit (com `esquema.sql` atualizado quando a
  estrutura mudar) e obter backup verificado fora do Git. Só então aplicar o
  script SQL revisado, com janela e serviços parados quando necessário.
  Isso não substitui as confirmações das operações funcionais da aplicação.
  Não usar `npm run setup` para iniciar ou atualizar uma instalação existente.
  A recriação do banco da Produção (troca para o modelo novo) só é feita por
  `npm run recriar-banco`, depois do ensaio em ambiente descartável e com a
  autorização do responsável confirmada no momento, com dia e janela de
  manutenção; o comando exige backup verificado por restauração antes de
  remover qualquer coisa e oferece reversão. Essa troca (T065) ainda está
  pendente.
- **OP-04 — Build afeta Produção.** Em `C:\SisDoc`, o build substitui os
  arquivos servidos; não é uma verificação somente leitura. Validar a versão
  antes (fora da Produção) e, após atualizar, conferir health e
  `npm run verificar-instalacao` conforme [Instalação](../INSTALACAO.md).
  Não iniciar outra cópia manual enquanto o serviço estiver ativo.
- **OP-05 — Rede e serviços têm escopo explícito.** Banco e backend escutam
  apenas em loopback; a API serve HTTP somente para o proxy e o acesso
  operacional é via Caddy com HTTPS confiável. `X-Forwarded-For` só é aceito
  de conexões em loopback. Serviços, firewall e fontes reais não são alterados
  sem autorização. Não ignorar validação TLS nem reescrever `Origin` para
  contornar controles de segurança.
- **OP-06 — Linux e Windows são suportados.** Código, instalador, diagnóstico,
  testes e CI funcionam nos dois sistemas; diferenças ficam isoladas
  (permissões no instalador, `tests/ambiente-servico.ts`, `ops/`). Ferramentas
  do sistema são chamadas por caminho absoluto, não pelo PATH.

Referências: [Instalação](../INSTALACAO.md), decisões [035](../decisoes/infraestrutura-e-implantacao.md#ambiente-unico-de-producao) e [036](../decisoes/infraestrutura-e-implantacao.md#esquema-consolidado) e
[Operação](../OPERACAO.md).

## Cálculo, documentos e emissão

- **DOC-01 — Emissão exige aprovação específica.** Exigir autorização, dados
  conferidos e regra e template aprovados por tipo: DOF, DTC IPAM, DTC
  Comissionado e DTC INSS. Aprovar um tipo não libera outro. Aviso ou
  configuração não transforma material provisório em oficial; textos não
  extraídos da fonte oficial permanecem marcados como provisórios.
- **DOC-02 — Snapshot e layout são versionados.** Selecionar o layout pela
  versão imutável do snapshot. Os modelos v3 vigentes exigem aprovação
  própria por tipo, registrada no banco com `npm run aprovar-modelo`; a
  aprovação dada pelo responsável fora do sistema só libera emissão depois
  desse registro. Versões v1 e PDFs existentes não são substituídos por uma
  atualização de template. Imagens-modelo completas não entram no Git.
- **DOC-03 — Cálculo é determinístico.** Receber todas as entradas, inclusive
  a data de referência, sem acessar relógio, banco ou rede. Preservar o motor
  compartilhado API/navegador e o significado de datas civis, sem deslocá-las
  por conversão de fuso.
- **DOC-04 — Ajuste documental não altera cadastro.** Ajustes de cálculo ou
  conteúdo pertencem ao documento e não modificam sua fonte cadastral. Não
  há edição manual do cadastro: a correção acontece na origem e chega pela
  importação única. Não reintroduzir edição do cadastro sem spec.
- **DOC-05 — Emissão é atômica e idempotente.** Gravar número, snapshot e job
  de PDF atomicamente. Produzir PDF após o commit; falha posterior reprocessa
  o mesmo job e número, sem emitir novamente ou consumir nova numeração.
- **DOC-06 — Cancelamento não é exclusão física.** Cancelamento preserva
  registro e número. A exclusão física controlada pode remover documento e
  PDF conforme a decisão [027](../decisoes/emissao-pdf-e-modelos.md#exclusao-fisica-de-documentos), mas preserva auditoria e impede reutilização
  da numeração. Exige motivo, revisão atual e confirmação explícita; não
  substitui anulação administrativa de documento entregue nem remove cópias
  baixadas, impressas ou existentes em backups.
- **DOC-07 — Conflitos e falhas são explícitos.** Nas operações com controle
  de revisão, exigir a revisão atual e rejeitar conflito sem sobrescrita
  silenciosa. Não informar conclusão quando a operação falhou ou está
  pendente; retentativas preservam os contratos de idempotência.
- **DOC-08 — Um documento, um vínculo.** Todo documento pertence a um único
  vínculo (matrícula + número do vínculo) e usa só os registros desse
  vínculo; nunca soma nem mistura vínculos ou matrículas sem declarar isso no
  próprio documento. O cabeçalho mostra matrícula, número do vínculo e
  situação.

Referências: decisões [027](../decisoes/emissao-pdf-e-modelos.md#exclusao-fisica-de-documentos) e [029](../decisoes/emissao-pdf-e-modelos.md#modelos-oficiais-versionados).
Cobertura representativa a consultar:
[cálculo](../../tests/calculo.test.ts),
[API/navegador](../../tests/calculo-navegador.test.ts),
[emissão](../../tests/emissao-numeracao.test.ts) e
[transações](../../tests/resultado-transacao.test.ts).

## Autenticação, permissões e auditoria

- **SEG-01 — Autorização é no servidor.** Ocultar um botão não concede nem
  revoga permissão. O administrador de Informática pode consultar e operar
  documentos existentes, inclusive de terceiros; não pode criar DOF/DTC ou
  reabrir emissões como cópia. Exclusão controlada, importação e pull manual
  seguem seus requisitos próprios. Os demais perfis mantêm seus limites.
- **SEG-02 — Visibilidade não amplia ações.** Dados de trabalho são exibidos
  completos aos perfis autenticados conforme a decisão [028](../decisoes/fundacao-dados-e-seguranca.md#acesso-a-dados-pessoais), sem ampliar os
  limites de ações de cada perfil.
- **SEG-03 — Auditoria é preservada.** Consultas e ações sensíveis são
  auditadas; a aplicação não altera nem apaga registros de auditoria.
  Inspeção de telas e consultas podem produzir auditoria mesmo sem editar
  um cadastro; não prometer ausência de escrita apenas por usar leitura.
- **SEG-04 — Senhas e sessões mantêm as proteções.** Usar Argon2id, mínimo
  de 10 caracteres e verificação local contra senhas comuns; cinco falhas
  bloqueiam por 15 minutos, com mensagem de falha única. Sessões permanecem
  no servidor, revogáveis, com cookie `__Host-` seguro, validação de origem
  e CSRF nas escritas autenticadas.
- **SEG-05 — Entrada e prévia são protegidas.** Validar entrada no servidor,
  escapar HTML e impedir execução de scripts na prévia. Não guardar dados
  pessoais em `localStorage` ou `sessionStorage`.

Referências: decisões [026](../decisoes/fundacao-dados-e-seguranca.md#perfis-e-autorizacao), [027](../decisoes/emissao-pdf-e-modelos.md#exclusao-fisica-de-documentos) e [028](../decisoes/fundacao-dados-e-seguranca.md#acesso-a-dados-pessoais).
Cobertura representativa:
[permissões](../../tests/permissoes.test.ts),
[sessão e origem](../../tests/tokens.test.ts) e
[senhas](../../tests/politica-senhas.test.ts).

## Proteção de dados e certificados

- **DAD-01 — Dados reais não são material de desenvolvimento.** Não colocar
  dados pessoais ou segredos no Git, em memórias, logs técnicos, capturas de
  teste ou serviços externos não autorizados. Auditoria funcional protegida
  pode conter os dados previstos no seu contrato; não equivale a log técnico
  nem autoriza registrar payloads completos indiscriminadamente.
- **DAD-02 — Cifra e pesquisa são preservadas.** Normalizar e cifrar CPF,
  pesquisando-o por HMAC; cifrar os demais identificadores exigidos. Proteger
  também snapshots, a imagem anterior das cargas, relatórios e backups.
  Chaves ficam fora do banco e do repositório.
- **DAD-03 — Certificado público não é chave privada.** Arquivos operacionais
  TLS ficam fora do checkout, com ACLs adequadas. O certificado público da CA
  interna pode ser distribuído por canal administrativo confiável aos clientes
  autorizados. Nunca distribuir sua chave privada, incluí-la no Git ou
  registrá-la em logs. O certificado do servidor deve validar o nome/IP
  usado no acesso; pertencer à mesma rede não estabelece confiança na CA.

Cobertura representativa:
[proteção de dados](../../tests/protecao-dados.test.ts) e
[instalação](../../tests/verificar-instalacao.test.ts).

## Importação, sincronização e fonte cadastral

- **IMP-01 — Ausência não prova remoção.** Nenhuma carga apaga registro por
  ausência no arquivo ou na API: na carga completa, o que existe e não veio
  no pacote vira ocorrência `removida` para conferência. Cargas são
  rastreáveis e podem ser desfeitas pela imagem anterior, desde que nenhuma
  carga posterior ainda gravada tenha alterado os mesmos registros. Não
  resolver duplicidades ou vínculos ambíguos em silêncio.
- **IMP-02 — A carga não corrige o dado.** Arquivo e pull são canais da
  mesma importação única, com as mesmas validações: o que não se encaixa é
  rejeitado com motivo e nada é corrigido, completado ou inferido.
  Divergência vira ocorrência, sem sobrescrita silenciosa (o pull não
  sobrescreve o que uma carga de arquivo alterou depois do último pull).
  Em `/admin/cargas`, gravar exige a validação do mesmo pacote com as mesmas
  opções; nunca há duas cargas gravando ao mesmo tempo (bloqueio consultivo
  comum a arquivo e pull).
- **IMP-03 — Sem campo de origem.** Nenhuma tabela registra de qual sistema
  legado veio um registro, e nenhuma feature presume isso. O rastreio é feito
  pela carga (`carga_id`, `importacao.carga`). A planilha legada não é
  convertida pelo sistema; dossiês físicos não entram na importação. A
  emenda 2.0.0 da constituição (proposta em 04/12/2026, decisão DI-7) admite
  o campo de origem que a própria fonte traz (`ato_funcional.origem`),
  gravado como veio (o uso fica para a spec), e referências a dossiês sem a
  imagem. Isso só muda o sistema
  com a spec da importação única da base de 18 tabelas.

Referências: [Dados do SisDoc](../DADOS_SISDOC.md),
[Dados e importação](../DADOS_E_IMPORTACAO.md) e os contratos
`specs/000-baseline/contracts/layout-carga.md` e `api-pull.md`.
Cobertura representativa:
[importação](../../tests/importacao.test.ts) e
[sincronização](../../tests/sincronizacao.test.ts).
