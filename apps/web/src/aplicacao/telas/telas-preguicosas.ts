import { lazy } from 'react';

// Cada tela num pedaço próprio do pacote, carregado na primeira vez que abre.
export const Usuarios = lazy(() => import('../../administracao/usuarios').then((m) => ({ default: m.Usuarios })));
export const Auditoria = lazy(() => import('../../administracao/auditoria').then((m) => ({ default: m.Auditoria })));
export const Servidores = lazy(() => import('../../cadastro/servidores').then((m) => ({ default: m.Servidores })));
export const Emitidos = lazy(() => import('../../documentos/emitidos').then((m) => ({ default: m.Emitidos })));
export const ListaDocumentosTela = lazy(() =>
  import('../../documentos/lista-documentos').then((m) => ({ default: m.ListaDocumentosTela })),
);
export const NovaDof = lazy(() => import('../../dof/nova-dof').then((m) => ({ default: m.NovaDof })));
export const NovaDtc = lazy(() => import('../../dtc/nova-dtc').then((m) => ({ default: m.NovaDtc })));
export const ImportacaoAdmin = lazy(() =>
  import('../../transferencia/importacao').then((m) => ({ default: m.ImportacaoAdmin })),
);
