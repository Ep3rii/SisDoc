// Fatia 8: respostas fictícias das leituras do Início (pendências, recentes e painel do admin) para os mocks de API
// próprios dos testes de interface, que não usam a fixture da auditoria visual. Só zeros: nada pendente.
const zero = { DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] };

export function rotaDoInicio(caminho: string): boolean {
  return ['/api/v1/pendencias', '/api/v1/recentes', '/api/v1/admin/painel'].includes(caminho);
}

export function respostaDoInicio(caminho: string): unknown {
  if (caminho === '/api/v1/recentes') return { itens: [], descartados: [] };
  if (caminho === '/api/v1/admin/painel')
    return {
      ultimaCarga: null,
      atualizacaoAutomatica: { configurada: false, proximaEm: null, situacao: 'nao_configurada' },
      usuariosBloqueados: 0,
      exclusoes: { pendentes: 0, comFalha: 0 },
    };
  return {
    meusRascunhos: zero,
    devolvidasAMim: zero,
    encaminhadasPorMim: zero,
    aguardandoMinhaConferencia: null,
    prontasParaEmitir: zero,
    prontasComDadosAlterados: zero,
    modeloAprovado: { DOF: true, DTC_IPAM: true, DTC_COMISSIONADO: true, DTC_INSS: true },
  };
}
