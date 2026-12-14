// Mapa código → frase da auditoria (spec 002 FR-029, US8 cena 2; contracts/auditoria.md §3; research.md R9).
// A mesma frase serve a tela e o CSV. `{alvo|texto}` é trocado pelo rótulo do alvo ("DOF N° 12P/2026",
// "matrícula 15-1") quando a API o conhece, e por `texto` quando não conhece. Código sem frase aparece como
// "Ação registrada (código)". O teste tests/auditoria-filtros.test.ts lê o código-fonte de apps/api/src e exige
// uma frase para cada código gravado.

export const FRASES_AUDITORIA: Readonly<Record<string, string>> = Object.freeze({
  // Autenticação e autorização
  login: 'Entrou no sistema',
  login_falhou: 'Tentativa de entrada recusada',
  logout: 'Saiu do sistema',
  troca_senha: 'Trocou a própria senha',
  troca_senha_falhou: 'Tentativa de troca de senha recusada',
  acesso_negado: 'Tentou uma ação que o perfil não permite',

  // Usuários e auditoria
  usuarios_listados: 'Consultou a lista de usuários',
  usuario_criado: 'Criou o {alvo|usuário}',
  usuario_atualizado: 'Alterou o {alvo|usuário}',
  senha_redefinida: 'Redefiniu a senha do {alvo|usuário}',
  coordenadores_listados: 'Consultou a lista de coordenadores',
  auditoria_consultada: 'Consultou a auditoria',
  auditoria_exportada: 'Exportou a auditoria em CSV',

  // Cadastro de servidores
  servidores_pesquisados: 'Pesquisou servidores',
  servidor_consultado: 'Consultou o cadastro do servidor ({alvo|servidor})',
  ficha_servidor_consultada: 'Abriu a ficha do servidor ({alvo|servidor})',
  referencias_consultadas: 'Consultou os históricos do servidor ({alvo|servidor})',
  documentos_servidor_consultados: 'Consultou os documentos do servidor ({alvo|servidor})',
  recentes_consultados: 'Abriu "Continuar de onde parei" ({alvo|servidor})',
  calculo_solicitado: 'Calculou sem gravar ({alvo|servidor})',

  // Listas e consultas de documentos
  lista_documentos_consultada: 'Consultou uma lista de documentos',
  rascunhos_listados: 'Consultou a lista de rascunhos',
  encaminhamentos_listados: 'Consultou a lista de encaminhadas',
  retornos_listados: 'Consultou a lista de devolvidas',
  conferidos_dof_listados: 'Consultou a lista de DOFs conferidas',
  dtc_listadas: 'Consultou a lista de DTCs',
  notificacoes_consultadas: 'Consultou os avisos de documentos',
  historico_consultado: 'Consultou as próprias emissões',
  historico_geral_consultado: 'Buscou em todas as emissões',

  // Rascunho da DOF
  rascunho_criado: 'Criou o rascunho da {alvo|DOF}',
  rascunho_aberto: 'Abriu o rascunho da {alvo|DOF}',
  rascunho_editado: 'Alterou os lançamentos da {alvo|DOF}',
  rascunho_blocos_editados: 'Alterou os textos da {alvo|DOF}',
  rascunho_processo_editado: 'Alterou o processo da {alvo|DOF}',
  rascunho_salvo: 'Salvou as alterações da {alvo|DOF}',
  rascunho_admissao_alterada: 'Recusado: a admissão do servidor mudou ({alvo|DOF})',
  rascunho_regra_incompativel: 'Recusado: regra de cálculo incompatível ({alvo|DOF})',
  rascunho_fonte_ocupada: 'Recusado: dados do servidor em atualização ({alvo|DOF})',
  rascunho_conflito: 'Recusado: o documento mudou ({alvo|DOF})',
  rascunho_nao_encontrado: 'Pediu um rascunho não encontrado',
  rascunho_encaminhado: 'Encaminhou a {alvo|DOF} para conferência',
  rascunho_recolhido: 'Retirou o encaminhamento da {alvo|DOF}',
  rascunho_devolvido: 'Devolveu ao autor a {alvo|DOF}',
  rascunho_copiado_de_emissao: 'Criou um rascunho a partir da {alvo|DOF emitida}',
  inicio_ajustado_confirmado: 'Confirmou o início ajustado da {alvo|DOF}',
  confirmacao_inicio_negada: 'Recusado: confirmação do início ({alvo|DOF})',
  confirmacao_inicio_fonte_ocupada: 'Recusado: dados do servidor em atualização ({alvo|DOF})',
  copia_emissao_nao_encontrada: 'Pediu a cópia de uma emissão não encontrada',
  copia_emissao_fonte_ocupada: 'Recusado: dados do servidor em atualização na cópia ({alvo|documento})',

  // Prévia, pré-conferência e conferência da DOF
  previa_dof_aberta: 'Abriu a prévia da {alvo|DOF}',
  previa_conferido_dof_aberta: 'Abriu a prévia da {alvo|DOF} conferida',
  previa_fonte_invalida: 'Recusado: dados da prévia mudaram ({alvo|DOF})',
  previa_fonte_ocupada: 'Recusado: dados do servidor em atualização ({alvo|DOF})',
  previa_identidade_invalida: 'Recusado: identidade do servidor divergente ({alvo|DOF})',
  preconferencia_verificada: 'Verificou as pendências da {alvo|DOF}',
  preconferencia_fonte_alterada: 'Recusado: dados do servidor mudaram ({alvo|DOF})',
  preconferencia_fonte_ocupada: 'Recusado: dados do servidor em atualização ({alvo|DOF})',
  dof_conferida: 'Conferiu a {alvo|DOF}',
  dof_conferida_devolvida: 'Devolveu ao autor a {alvo|DOF} conferida',
  conferencia_dof_nao_encontrada: 'Pediu a conferência de uma DOF não encontrada',
  conferencia_dof_revisao_invalida: 'Recusado na conferência: o documento mudou ({alvo|DOF})',
  conferencia_dof_fonte_alterada: 'Recusado na conferência: dados do servidor mudaram ({alvo|DOF})',
  conferencia_dof_fonte_ocupada: 'Recusado na conferência: dados do servidor em atualização ({alvo|DOF})',
  conferencia_dof_relatorio_alterado: 'Recusado na conferência: pendências mudaram ({alvo|DOF})',
  conferencia_dof_com_pendencias: 'Recusado na conferência: há pendências ({alvo|DOF})',
  conferido_dof_nao_encontrado: 'Pediu uma DOF conferida não encontrada',
  devolucao_dof_consultada: 'Consultou a devolução da {alvo|DOF}',
  devolucao_dof_negada: 'Recusado: devolução da {alvo|DOF}',
  devolucao_conferido_dof_revisao_invalida: 'Recusado na devolução: o documento mudou ({alvo|DOF})',
  devolucao_motivo_invalido: 'Recusado: devolução sem motivo válido ({alvo|documento})',

  // Emissão da DOF
  dof_emitida: 'Emitiu a {alvo|DOF}',
  emissao_dof_nao_encontrada: 'Pediu a emissão de uma DOF não encontrada',
  emissao_dof_repetida: 'Repetiu o pedido de emissão já atendido ({alvo|DOF})',
  emissao_dof_chave_reutilizada: 'Recusado: chave de emissão já usada',
  emissao_dof_revisao_invalida: 'Recusado na emissão: o documento mudou ({alvo|DOF})',
  emissao_dof_fonte_alterada: 'Recusado na emissão: dados do servidor mudaram ({alvo|DOF})',
  emissao_dof_fonte_invalida: 'Recusado na emissão: dados da prévia mudaram ({alvo|DOF})',
  emissao_dof_fonte_ocupada: 'Recusado na emissão: dados do servidor em atualização ({alvo|DOF})',
  emissao_dof_com_pendencias: 'Recusado na emissão: há pendências ({alvo|DOF})',
  emissao_dof_bloqueada_sem_aprovacao: 'Recusado na emissão: modelo aguardando aprovação ({alvo|DOF})',
  emissao_dof_direta_sem_revisao: 'Recusado em "Emitir agora": prévia não revisada ({alvo|DOF})',
  emissao_dof_direta_encaminhada: 'Recusado em "Emitir agora": DOF encaminhada ({alvo|DOF})',
  emissao_dof_direta_com_pendencias: 'Recusado em "Emitir agora": há pendências ({alvo|DOF})',
  emissao_dof_direta_relatorio_alterado: 'Recusado em "Emitir agora": pendências mudaram ({alvo|DOF})',

  // DTC
  dtc_criada: 'Criou o rascunho da {alvo|DTC}',
  dtc_consultada: 'Abriu a {alvo|DTC}',
  dtc_atualizada: 'Alterou a {alvo|DTC}',
  dtc_copiada: 'Criou um rascunho a partir da {alvo|DTC emitida}',
  dtc_conflito: 'Recusado: a DTC mudou ({alvo|DTC})',
  dtc_fonte_ocupada: 'Recusado: dados do servidor em atualização ({alvo|DTC})',
  dtc_nao_encontrada: 'Pediu uma DTC não encontrada',
  previa_dtc_aberta: 'Abriu a prévia da {alvo|DTC}',
  previa_dtc_fonte_invalida: 'Recusado: dados da prévia mudaram ({alvo|DTC})',
  dtc_encaminhada: 'Encaminhou a {alvo|DTC} para conferência',
  dtc_alteracao_encaminhada: 'Recusado: a {alvo|DTC} está encaminhada',
  dtc_encaminhamento_recolhido: 'Retirou o encaminhamento da {alvo|DTC}',
  dtc_encaminhamento_devolvido: 'Devolveu ao autor a {alvo|DTC} encaminhada',
  dtc_conferida: 'Conferiu a {alvo|DTC}',
  dtc_conferida_devolvida: 'Devolveu ao autor a {alvo|DTC} conferida',
  conferencia_dtc_nao_encontrada: 'Pediu a conferência de uma DTC não encontrada',
  conferencia_dtc_fonte_alterada: 'Recusado na conferência: dados do servidor mudaram ({alvo|DTC})',
  conferencia_dtc_com_pendencias: 'Recusado na conferência: há pendências ({alvo|DTC})',
  conferido_dtc_nao_encontrado: 'Pediu uma DTC conferida não encontrada',
  devolucao_dtc_consultada: 'Consultou a devolução da {alvo|DTC}',
  devolucao_dtc_negada: 'Recusado: devolução da {alvo|DTC}',
  dtc_emitida: 'Emitiu a {alvo|DTC}',
  emissao_dtc_nao_encontrada: 'Pediu a emissão de uma DTC não encontrada',
  emissao_dtc_repetida: 'Repetiu o pedido de emissão já atendido ({alvo|DTC})',
  emissao_dtc_chave_reutilizada: 'Recusado: chave de emissão já usada',
  emissao_dtc_fonte_alterada: 'Recusado na emissão: dados do servidor mudaram ({alvo|DTC})',
  emissao_dtc_com_pendencias: 'Recusado na emissão: há pendências ({alvo|DTC})',
  emissao_dtc_encaminhada: 'Recusado na emissão: DTC encaminhada a outro coordenador ({alvo|DTC})',
  emissao_dtc_bloqueada_sem_aprovacao: 'Recusado na emissão: modelo aguardando aprovação ({alvo|DTC})',
  emissao_dtc_direta_sem_revisao: 'Recusado em "Emitir agora": prévia não revisada ({alvo|DTC})',

  // Emissões, PDF, cancelamento e exclusão
  emissao_consultada: 'Consultou a emissão {alvo|}',
  emissao_nao_encontrada: 'Pediu uma emissão não encontrada',
  pdf_baixado: 'Baixou o PDF da {alvo|emissão}',
  pdf_indisponivel: 'Pediu o PDF ainda não gerado da {alvo|emissão}',
  pdf_integridade_falhou: 'Falha na verificação do PDF da {alvo|emissão}',
  pdf_nao_encontrado: 'Pediu o PDF de uma emissão não encontrada',
  documento_emitido_cancelado: 'Cancelou a emissão da {alvo|declaração}',
  cancelamento_emitido_recusado: 'Recusado: a emissão já estava cancelada ({alvo|declaração})',
  cancelamento_emitido_nao_encontrado: 'Pediu o cancelamento de uma emissão não encontrada',
  documento_excluido_fisicamente: 'Excluiu fisicamente a {alvo|declaração}',

  // Importação, atualização automática e modelos
  carga_validada: 'Conferiu planilhas sem gravar',
  carga_gravada: 'Gravou uma importação de planilhas',
  carga_desfeita: 'Desfez uma importação de planilhas',
  cargas_consultadas: 'Consultou as importações realizadas',
  importacao_enviada: 'Enviou a base de 18 tabelas para conferência',
  importacao_recusada: 'Teve a base de 18 tabelas recusada no envio',
  importacoes_consultadas: 'Consultou as importações da base',
  importacao_cancelada: 'Cancelou a importação da base',
  importacao_descartada: 'Descartou a conferência da base',
  pull_solicitado: 'Pediu a atualização automática agora',
  pull_concluido: 'Atualização automática concluída',
  pull_falhou: 'Atualização automática falhou',
  modelo_aprovado: 'Registrou a aprovação de um modelo de documento',
});

/** Frase da ação, com o rótulo do alvo quando conhecido; código sem frase vira "Ação registrada (código)". */
export function fraseAuditoria(codigo: string, alvo: string | null): string {
  const modelo = Object.hasOwn(FRASES_AUDITORIA, codigo) ? FRASES_AUDITORIA[codigo] : null;
  if (modelo === null) return `Ação registrada (${codigo})`;
  return modelo
    .replace(/\{alvo\|([^}]*)\}/g, (_, padrao: string) => alvo ?? padrao)
    .replace(/\s+/g, ' ')
    .trim();
}
