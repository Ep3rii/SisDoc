/**
 * Identificadores fixos gravados pelo esquema consolidado e usados pela aplicação.
 * Mudar qualquer valor exige alterar também `esquema.sql` e as bases já instaladas.
 */

/** Chave do bloqueio consultivo compartilhado que protege a leitura da fonte (pessoa/vínculo) das DOFs. */
export const CHAVE_BLOQUEIO_FONTE_DOF = [1936286821, 1] as const;

/** Versão técnica vazia dos blocos de texto da DOF, sem texto institucional. */
export const VERSAO_BLOCO_VAZIO = 'referencia-vazia-1';

/** Template técnico do rascunho DOF anterior ao modelo oficial; nunca autoriza emissão. */
export const TEMPLATE_DOF_PROVISORIO = 'referencia-sem-modelo-oficial-1';
