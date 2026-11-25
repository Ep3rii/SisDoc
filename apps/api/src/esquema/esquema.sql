-- Esquema consolidado do SisDoc (PostgreSQL 16).
--
-- 25/11/2026: núcleo e importação reescritos no modelo de dados alvo (spec 000-baseline,
-- dicionário em specs/000-baseline/data-model.md); esquema legado e colunas de origem removidos.
--
-- Gerado em 24/11/2026 a partir do dump completo de um banco descartável criado
-- pela fundação do instalador e pelas migrações 001-modelo a 025-historico-servidor
-- (commit 67aa461b), substituindo o sistema de migrações incrementais.
-- A equivalência foi verificada comparando pg_dump do banco antigo e do novo.
--
-- Aplicado uma única vez, pelo instalador, em um banco vazio, dentro da transação
-- do papel proprietário. {{PAPEL_APLICATIVO}} é substituído pelo papel do aplicativo
-- já validado e entre aspas. Alterações futuras de schema são manuais, com backup.

SET LOCAL statement_timeout = 0;
SET LOCAL lock_timeout = 0;
SET LOCAL idle_in_transaction_session_timeout = 0;
SET LOCAL client_encoding = 'UTF8';
SET LOCAL standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', true);
SET LOCAL check_function_bodies = false;
SET LOCAL xmloption = content;
SET LOCAL client_min_messages = warning;
SET LOCAL row_security = off;

--
-- Name: documentos; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA documentos;


--
-- Name: extensoes; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA extensoes;


--
-- Name: nucleo; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA nucleo;


--
-- Name: seguranca; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA seguranca;


--
-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensoes;



--
-- Name: bloquear_documento_em_exclusao(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.bloquear_documento_em_exclusao() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'documentos'
    AS $$
      DECLARE alvo uuid; id_emissao_alvo uuid; origem uuid;
      BEGIN
        IF TG_TABLE_NAME = 'documento' THEN
          IF TG_OP = 'DELETE' THEN alvo := OLD.id; ELSE alvo := NEW.id; END IF;
          IF TG_OP = 'INSERT' AND NEW.substitui_id IS NOT NULL THEN
            origem := NEW.substitui_id;
            PERFORM pg_advisory_xact_lock_shared(hashtextextended(origem::text, 0));
            PERFORM 1 FROM documentos.documento WHERE id = origem;
            IF NOT FOUND OR EXISTS (
              SELECT 1 FROM documentos.exclusao_documento x
              WHERE x.documento_id = origem AND x.status = 'pendente'
            ) THEN
              RAISE EXCEPTION 'A emissão está sendo excluída e não pode gerar cópias.' USING ERRCODE = '55000';
            END IF;
          END IF;
        ELSIF TG_TABLE_NAME = 'emissao' THEN
          IF TG_OP = 'DELETE' THEN alvo := OLD.documento_id; ELSE alvo := NEW.documento_id; END IF;
        ELSIF TG_TABLE_NAME = 'job_pdf' THEN
          IF TG_OP = 'DELETE' THEN id_emissao_alvo := OLD.emissao_id; ELSE id_emissao_alvo := NEW.emissao_id; END IF;
          SELECT e.documento_id INTO alvo FROM documentos.emissao e WHERE e.id = id_emissao_alvo;
        ELSIF TG_TABLE_NAME = 'artefato_pdf' THEN
          IF TG_OP = 'DELETE' THEN id_emissao_alvo := OLD.emissao_id; ELSE id_emissao_alvo := NEW.emissao_id; END IF;
          SELECT e.documento_id INTO alvo FROM documentos.emissao e WHERE e.id = id_emissao_alvo;
        ELSE
          IF TG_OP = 'DELETE' THEN alvo := OLD.documento_id; ELSE alvo := NEW.documento_id; END IF;
        END IF;
        IF TG_OP = 'DELETE' AND documentos.exclusao_admin_autorizada(alvo) THEN RETURN OLD; END IF;
        IF EXISTS (
          SELECT 1 FROM documentos.exclusao_documento x
          WHERE x.documento_id = alvo AND x.status = 'pendente'
        ) THEN
          RAISE EXCEPTION 'O documento está aguardando exclusão administrativa.' USING ERRCODE = '55000';
        END IF;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: bloquear_mutacao_documento(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.bloquear_mutacao_documento() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'documentos'
    AS $$
      DECLARE alvo uuid;
      BEGIN
        IF TG_TABLE_NAME = 'emissao_aprovacao' THEN
          SELECT e.documento_id INTO alvo FROM documentos.emissao e WHERE e.id = OLD.emissao_id;
        ELSE
          alvo := OLD.documento_id;
        END IF;
        IF TG_OP = 'DELETE' AND documentos.exclusao_admin_autorizada(alvo) THEN
          RETURN OLD;
        END IF;
        RAISE EXCEPTION 'Registro imutável não pode ser alterado ou apagado.'
          USING ERRCODE = '55000';
      END;
      $$;


--
-- Name: consultar_exclusao_admin(uuid); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.consultar_exclusao_admin(p_solicitacao uuid) RETURNS TABLE(status text, numero_formatado text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'documentos'
    AS $$
        SELECT x.status, x.numero_formatado
        FROM documentos.exclusao_documento x WHERE x.id = p_solicitacao
      $$;


--
-- Name: exclusao_admin_autorizada(uuid); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.exclusao_admin_autorizada(p_documento uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'documentos'
    AS $$
        SELECT EXISTS (
          SELECT 1 FROM documentos.contexto_exclusao_admin c
          WHERE c.transacao_id = txid_current() AND c.documento_id = p_documento
        )
      $$;


--
-- Name: exigir_destinatario_coordenador(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.exigir_destinatario_coordenador() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
        BEGIN
          PERFORM 1 FROM seguranca.usuario
            WHERE id = NEW.destinatario_id AND ativo AND papel = 'coordenador' FOR SHARE;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Destinatário deve ser coordenador ativo.' USING ERRCODE = '23514';
          END IF;
          RETURN NEW;
        END;
        $$;


--
-- Name: exigir_evento_conferencia_dof(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.exigir_evento_conferencia_dof() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF NEW.tipo <> 'DOF' THEN RETURN NEW; END IF;
        IF OLD.status = 'rascunho' AND NEW.status = 'conferido' THEN
          IF NEW.revisao <> OLD.revisao + 1 OR NOT EXISTS (
            SELECT 1 FROM documentos.conferencia_dof c
            WHERE c.documento_id = OLD.id AND c.revisao_documento = NEW.revisao
              AND c.conferido_por = NEW.conferido_por AND c.conferido_em = NEW.conferido_em
          ) THEN
            RAISE EXCEPTION 'Conferência exige evento correspondente.' USING ERRCODE = '23514';
          END IF;
        ELSIF OLD.status = 'conferido' AND NEW.status = 'rascunho' THEN
          IF NEW.revisao <> OLD.revisao + 1 OR NOT EXISTS (
            SELECT 1 FROM documentos.devolucao_conferido_dof v
            JOIN documentos.conferencia_dof c ON c.id = v.conferencia_id
            WHERE v.documento_id = OLD.id AND c.revisao_documento = OLD.revisao
              AND v.devolvido_por = NEW.atualizado_por
          ) THEN
            RAISE EXCEPTION 'Devolução exige evento correspondente.' USING ERRCODE = '23514';
          END IF;
        ELSIF OLD.status = 'conferido' AND NEW.status = 'conferido' AND NEW.revisao <> OLD.revisao THEN
          RAISE EXCEPTION 'A revisão de documento conferido não pode ser alterada.' USING ERRCODE = '55000';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: exigir_evento_conferencia_dtc(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.exigir_evento_conferencia_dtc() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF NEW.tipo = 'DOF' THEN RETURN NEW; END IF;
        IF OLD.status = 'rascunho' AND NEW.status = 'conferido' THEN
          IF NEW.revisao <> OLD.revisao + 1 OR NOT EXISTS (
            SELECT 1 FROM documentos.conferencia_dtc c
            WHERE c.documento_id = OLD.id AND c.revisao_documento = NEW.revisao
              AND c.conferido_por = NEW.conferido_por AND c.conferido_em = NEW.conferido_em
          ) THEN
            RAISE EXCEPTION 'Conferência exige evento correspondente.' USING ERRCODE = '23514';
          END IF;
        ELSIF OLD.status = 'conferido' AND NEW.status = 'rascunho' THEN
          IF NEW.revisao <> OLD.revisao + 1 OR NOT EXISTS (
            SELECT 1 FROM documentos.devolucao_conferido_dtc v
            JOIN documentos.conferencia_dtc c ON c.id = v.conferencia_id
            WHERE v.documento_id = OLD.id AND c.revisao_documento = OLD.revisao
              AND v.devolvido_por = NEW.atualizado_por
          ) THEN
            RAISE EXCEPTION 'Devolução exige evento correspondente.' USING ERRCODE = '23514';
          END IF;
        ELSIF OLD.status = 'conferido' AND NEW.status = 'conferido' AND NEW.revisao <> OLD.revisao THEN
          RAISE EXCEPTION 'A revisão de documento conferido não pode ser alterada.' USING ERRCODE = '55000';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: finalizar_exclusao_documento_admin(uuid, boolean); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.finalizar_exclusao_documento_admin(p_solicitacao uuid, p_pdf_removido boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'documentos', 'seguranca'
    AS $$
      DECLARE x record; pessoa uuid;
      BEGIN
        SELECT * INTO x FROM documentos.exclusao_documento
          WHERE id = p_solicitacao AND status = 'pendente' FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Solicitação de exclusão pendente não encontrada.' USING ERRCODE = 'P0002'; END IF;
        IF NOT EXISTS (
          SELECT 1 FROM seguranca.usuario u WHERE u.id = x.solicitado_por AND u.papel = 'admin'
        ) THEN
          RAISE EXCEPTION 'Solicitante da exclusão não identificado como administrador.' USING ERRCODE = '42501';
        END IF;
        IF x.artefato_id IS NOT NULL AND p_pdf_removido IS DISTINCT FROM true THEN
          RAISE EXCEPTION 'PDF da emissão não foi removido; exclusão física cancelada.' USING ERRCODE = '55000';
        END IF;
        PERFORM pg_advisory_xact_lock(hashtextextended(x.documento_id::text, 0));
        PERFORM 1 FROM documentos.documento WHERE id = x.documento_id FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Documento não encontrado para exclusão física.' USING ERRCODE = 'P0002';
        END IF;
        IF (SELECT revisao FROM documentos.documento WHERE id = x.documento_id) IS DISTINCT FROM x.revisao THEN
          RAISE EXCEPTION 'A revisão do documento mudou após a solicitação.' USING ERRCODE = '40001';
        END IF;
        IF EXISTS (SELECT 1 FROM documentos.documento copia WHERE copia.substitui_id = x.documento_id) THEN
          RAISE EXCEPTION 'Documento possui cópias dependentes; exclusão física recusada.' USING ERRCODE = '23503';
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM documentos.emissao e
          JOIN documentos.emissao_aprovacao a ON a.emissao_id = e.id
          WHERE e.documento_id = x.documento_id
        ) AND EXISTS (SELECT 1 FROM documentos.emissao WHERE documento_id = x.documento_id) THEN
          RAISE EXCEPTION 'A emissão não possui vínculo de aprovação íntegro.' USING ERRCODE = '55000';
        END IF;
        SELECT pessoa_id INTO pessoa FROM documentos.documento WHERE id = x.documento_id;
        INSERT INTO documentos.contexto_exclusao_admin (transacao_id, documento_id)
          VALUES (txid_current(), x.documento_id);

        DELETE FROM documentos.documento_bloco WHERE documento_id = x.documento_id;
        DELETE FROM documentos.documento_periodo WHERE documento_id = x.documento_id;
        DELETE FROM documentos.documento_cargo_comissionado WHERE documento_id = x.documento_id;
        DELETE FROM documentos.ajuste_campo WHERE documento_id = x.documento_id;
        DELETE FROM documentos.encaminhamento_dof WHERE documento_id = x.documento_id;
        DELETE FROM documentos.devolucao_conferido_dof WHERE documento_id = x.documento_id;
        DELETE FROM documentos.conferencia_dof WHERE documento_id = x.documento_id;
        DELETE FROM documentos.devolucao_conferido_dtc WHERE documento_id = x.documento_id;
        DELETE FROM documentos.conferencia_dtc WHERE documento_id = x.documento_id;
        DELETE FROM documentos.artefato_pdf a USING documentos.emissao e
          WHERE a.emissao_id = e.id AND e.documento_id = x.documento_id;
        DELETE FROM documentos.job_pdf j USING documentos.emissao e
          WHERE j.emissao_id = e.id AND e.documento_id = x.documento_id;
        DELETE FROM documentos.emissao_aprovacao a USING documentos.emissao e
          WHERE a.emissao_id = e.id AND e.documento_id = x.documento_id;
        DELETE FROM documentos.emissao WHERE documento_id = x.documento_id;
        DELETE FROM documentos.documento WHERE id = x.documento_id;

        INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, pessoa_id, detalhes)
        VALUES (
          x.solicitado_por, 'documento_excluido_fisicamente', 'documento', x.documento_id, pessoa,
          jsonb_build_object(
            'solicitacaoId', x.id, 'tipo', x.tipo, 'statusAnterior', x.status_anterior,
            'revisao', x.revisao, 'motivo', x.motivo, 'numero', x.numero_formatado,
            'pdfRemovido', p_pdf_removido, 'artefatoId', x.artefato_id
          )
        );
        DELETE FROM documentos.contexto_exclusao_admin
          WHERE transacao_id = txid_current() AND documento_id = x.documento_id;
        UPDATE documentos.exclusao_documento SET status = 'concluido', erro_sanitizado = NULL,
          pdf_removido = p_pdf_removido, concluido_em = clock_timestamp()
          WHERE id = x.id AND status = 'pendente';
      END;
      $$;


--
-- Name: listar_exclusoes_pendentes_admin(integer); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.listar_exclusoes_pendentes_admin(p_limite integer) RETURNS TABLE(id uuid)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'documentos'
    AS $$
        SELECT x.id FROM documentos.exclusao_documento x
        WHERE x.status = 'pendente'
          AND (x.ultima_tentativa_em IS NULL
            OR x.ultima_tentativa_em <= clock_timestamp() - interval '5 seconds')
        ORDER BY x.solicitado_em, x.id
        LIMIT LEAST(GREATEST(COALESCE(p_limite, 1), 1), 5)
      $$;


--
-- Name: proteger_confirmacao_inicio(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.proteger_confirmacao_inicio() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF NEW.confirmacao_inicio_cifrada IS DISTINCT FROM OLD.confirmacao_inicio_cifrada
           AND (OLD.status <> 'rascunho' OR EXISTS (
             SELECT 1 FROM documentos.encaminhamento_dof
             WHERE documento_id = OLD.id AND recolhido_em IS NULL
           )) THEN
          RAISE EXCEPTION 'Confirmação só pode ser alterada em rascunho não encaminhado.' USING ERRCODE = '55000';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: proteger_conteudo_encaminhado(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.proteger_conteudo_encaminhado() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF EXISTS (SELECT 1 FROM documentos.encaminhamento_dof WHERE documento_id = OLD.id AND recolhido_em IS NULL)
           AND ROW(NEW.processo_numero, NEW.processo_cifrado, NEW.entrada_cifrada, NEW.ajustes_cifrados,
                   NEW.resultado_calculo_cifrado, NEW.template_versao_id, NEW.regra_versao_id, NEW.substitui_id)
             IS DISTINCT FROM
               ROW(OLD.processo_numero, OLD.processo_cifrado, OLD.entrada_cifrada, OLD.ajustes_cifrados,
                   OLD.resultado_calculo_cifrado, OLD.template_versao_id, OLD.regra_versao_id, OLD.substitui_id) THEN
          RAISE EXCEPTION 'Recolha o encaminhamento antes de alterar o conteúdo.' USING ERRCODE = '55000';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: proteger_filho_encaminhado(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.proteger_filho_encaminhado() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE alvo uuid;
      BEGIN
        IF TG_OP = 'DELETE' THEN alvo := OLD.documento_id; ELSE alvo := NEW.documento_id; END IF;
        IF TG_OP = 'DELETE' AND documentos.exclusao_admin_autorizada(alvo) THEN RETURN OLD; END IF;
        IF EXISTS (
          SELECT 1 FROM documentos.exclusao_documento x
          WHERE x.documento_id = alvo AND x.status = 'pendente'
        ) THEN
          RAISE EXCEPTION 'O documento está aguardando exclusão administrativa.' USING ERRCODE = '55000';
        END IF;
        PERFORM 1 FROM documentos.documento WHERE id = alvo FOR UPDATE;
        IF EXISTS (SELECT 1 FROM documentos.encaminhamento_dof WHERE documento_id = alvo AND recolhido_em IS NULL) THEN
          RAISE EXCEPTION 'Recolha o encaminhamento antes de alterar o conteúdo.' USING ERRCODE = '55000';
        END IF;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: proteger_processo_cifrado(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.proteger_processo_cifrado() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF OLD.status <> 'rascunho' AND NEW.processo_cifrado IS DISTINCT FROM OLD.processo_cifrado THEN
          RAISE EXCEPTION 'Processo de documento conferido não pode ser alterado.' USING ERRCODE = '55000';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: registrar_falha_exclusao_documento_admin(uuid); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.registrar_falha_exclusao_documento_admin(p_solicitacao uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'documentos'
    AS $$
        UPDATE documentos.exclusao_documento SET tentativas = tentativas + 1,
          ultima_tentativa_em = clock_timestamp(),
          erro_sanitizado = 'A exclusão aguarda a remoção segura do PDF ou a resolução de uma dependência. O registro permanece íntegro.'
        WHERE id = p_solicitacao AND status = 'pendente'
      $$;


--
-- Name: reservar_exclusao_pendente_admin(uuid); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.reservar_exclusao_pendente_admin(p_solicitacao uuid) RETURNS TABLE(id uuid, documento_id uuid, solicitado_por uuid, artefato_id uuid, sha256_pdf bytea, status text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'documentos'
    AS $$
        SELECT x.id, x.documento_id, x.solicitado_por, x.artefato_id, x.sha256_pdf, x.status
        FROM documentos.exclusao_documento x
        WHERE x.id = p_solicitacao AND x.status = 'pendente'
        FOR UPDATE OF x SKIP LOCKED
      $$;


--
-- Name: restringir_remocao_periodo_dof(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.restringir_remocao_periodo_dof() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF documentos.exclusao_admin_autorizada(OLD.documento_id) THEN RETURN OLD; END IF;
        IF EXISTS (SELECT 1 FROM documentos.documento WHERE id = OLD.documento_id AND tipo = 'DOF') THEN
          RAISE EXCEPTION 'O período da DOF não pode ser removido.' USING ERRCODE = '55000';
        END IF;
        RETURN OLD;
      END;
      $$;


--
-- Name: solicitar_exclusao_documento_admin(uuid, uuid, integer, text, text); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.solicitar_exclusao_documento_admin(p_documento uuid, p_ator uuid, p_revisao integer, p_motivo text, p_confirmacao text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'documentos', 'seguranca'
    AS $$
      DECLARE registro_documento record; arquivo record; id_solicitacao uuid;
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM seguranca.usuario u
          WHERE u.id = p_ator AND u.ativo AND NOT u.troca_senha_obrigatoria AND u.papel = 'admin'
        ) THEN
          RAISE EXCEPTION 'Exclusão exige administrador ativo.' USING ERRCODE = '42501';
        END IF;
        IF p_revisao IS NULL OR p_revisao < 1 OR p_motivo IS NULL
           OR char_length(btrim(p_motivo)) NOT BETWEEN 15 AND 2000
           OR p_confirmacao IS DISTINCT FROM 'EXCLUIR DOCUMENTO ' || p_documento::text THEN
          RAISE EXCEPTION 'Confirmação, revisão ou motivo de exclusão inválido.' USING ERRCODE = '22023';
        END IF;
        PERFORM pg_advisory_xact_lock(hashtextextended(p_documento::text, 0));
        SELECT doc.id, doc.tipo, doc.status, doc.revisao, doc.pessoa_id
          INTO registro_documento FROM documentos.documento doc WHERE doc.id = p_documento FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Documento não encontrado.' USING ERRCODE = 'P0002';
        END IF;
        IF registro_documento.revisao IS DISTINCT FROM p_revisao THEN
          RAISE EXCEPTION 'A revisão do documento mudou. Atualize a lista antes de excluir.' USING ERRCODE = '40001';
        END IF;
        IF EXISTS (SELECT 1 FROM documentos.documento copia WHERE copia.substitui_id = p_documento) THEN
          RAISE EXCEPTION 'Documento possui cópias dependentes; remova essas cópias antes.' USING ERRCODE = '23503';
        END IF;
        SELECT e.numero_formatado, a.id AS artefato_id, a.sha256
          INTO arquivo
          FROM documentos.emissao e
          LEFT JOIN documentos.artefato_pdf a ON a.emissao_id = e.id
          WHERE e.documento_id = p_documento;
        INSERT INTO documentos.exclusao_documento (
          documento_id, tipo, status_anterior, revisao, solicitado_por, motivo, numero_formatado,
          artefato_id, sha256_pdf
        ) VALUES (
          registro_documento.id, registro_documento.tipo, registro_documento.status, registro_documento.revisao,
          p_ator, btrim(p_motivo), arquivo.numero_formatado,
          arquivo.artefato_id, arquivo.sha256
        ) RETURNING id INTO id_solicitacao;
        RETURN id_solicitacao;
      END;
      $$;


--
-- Name: validar_conferencia_dof(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.validar_conferencia_dof() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE documento record;
      BEGIN
        SELECT d.tipo, d.status, d.revisao, d.criado_por,
          p.revisao_fonte AS revisao_pessoa, v.revisao_fonte AS revisao_vinculo
        INTO documento
        FROM documentos.documento d
        JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        WHERE d.id = NEW.documento_id FOR UPDATE OF d;
        IF documento.tipo IS DISTINCT FROM 'DOF' OR documento.status IS DISTINCT FROM 'rascunho'
           OR NEW.revisao_documento IS DISTINCT FROM documento.revisao + 1
           OR NEW.revisao_pessoa IS DISTINCT FROM documento.revisao_pessoa
           OR NEW.revisao_vinculo IS DISTINCT FROM documento.revisao_vinculo
           OR NOT EXISTS (
             SELECT 1 FROM seguranca.usuario u WHERE u.id = NEW.conferido_por AND u.ativo
               AND (u.papel = 'admin' OR (
                 u.papel IN ('analista', 'coordenador')
                 AND (documento.criado_por = u.id OR (
                   u.papel = 'coordenador' AND EXISTS (
                     SELECT 1 FROM documentos.encaminhamento_dof e
                     WHERE e.documento_id = NEW.documento_id AND e.destinatario_id = u.id AND e.recolhido_em IS NULL
                   )
                 ))
               ))
           ) THEN
          RAISE EXCEPTION 'Conferência incompatível com o documento, a fonte ou o usuário.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: validar_conferencia_dtc(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.validar_conferencia_dtc() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE documento record;
      BEGIN
        SELECT d.tipo, d.status, d.revisao, d.criado_por,
          p.revisao_fonte AS revisao_pessoa, v.revisao_fonte AS revisao_vinculo
        INTO documento
        FROM documentos.documento d
        JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        WHERE d.id = NEW.documento_id FOR UPDATE OF d;
        IF documento.tipo IS NULL OR documento.tipo = 'DOF'
           OR documento.status IS DISTINCT FROM 'rascunho'
           OR NEW.revisao_documento IS DISTINCT FROM documento.revisao + 1
           OR NEW.revisao_pessoa IS DISTINCT FROM documento.revisao_pessoa
           OR NEW.revisao_vinculo IS DISTINCT FROM documento.revisao_vinculo
           OR NOT EXISTS (
             SELECT 1 FROM seguranca.usuario u WHERE u.id = NEW.conferido_por AND u.ativo
               AND (u.papel IN ('coordenador', 'admin') OR (u.papel = 'analista' AND u.id = documento.criado_por))
           ) THEN
          RAISE EXCEPTION 'Conferência incompatível com o documento, a fonte ou o usuário.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: validar_devolucao_conferido_dof(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.validar_devolucao_conferido_dof() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE documento record;
      BEGIN
        SELECT d.tipo, d.status, d.revisao, d.criado_por, c.revisao_documento
        INTO documento
        FROM documentos.documento d
        JOIN documentos.conferencia_dof c ON c.documento_id = d.id AND c.id = NEW.conferencia_id
        WHERE d.id = NEW.documento_id FOR UPDATE OF d;
        IF documento.tipo IS DISTINCT FROM 'DOF' OR documento.status IS DISTINCT FROM 'conferido'
           OR documento.revisao IS DISTINCT FROM documento.revisao_documento
           OR NOT EXISTS (
             SELECT 1 FROM seguranca.usuario u WHERE u.id = NEW.devolvido_por AND u.ativo
               AND (u.papel = 'admin' OR (u.papel = 'coordenador'
                 AND (documento.criado_por = u.id OR EXISTS (
                   SELECT 1 FROM documentos.encaminhamento_dof e
                   WHERE e.documento_id = NEW.documento_id AND e.destinatario_id = u.id AND e.recolhido_em IS NULL
                 ))
               ))
           ) THEN
          RAISE EXCEPTION 'Devolução incompatível com o documento ou o usuário.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: validar_devolucao_conferido_dtc(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.validar_devolucao_conferido_dtc() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE documento record;
      BEGIN
        SELECT d.tipo, d.status, d.revisao, c.revisao_documento
        INTO documento
        FROM documentos.documento d
        JOIN documentos.conferencia_dtc c ON c.documento_id = d.id AND c.id = NEW.conferencia_id
        WHERE d.id = NEW.documento_id FOR UPDATE OF d;
        IF documento.tipo IS NULL OR documento.tipo = 'DOF'
           OR documento.status IS DISTINCT FROM 'conferido'
           OR documento.revisao IS DISTINCT FROM documento.revisao_documento
           OR NOT EXISTS (
             SELECT 1 FROM seguranca.usuario u
             WHERE u.id = NEW.devolvido_por AND u.ativo AND u.papel IN ('coordenador', 'admin')
           ) THEN
          RAISE EXCEPTION 'Devolução incompatível com o documento ou o usuário.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: validar_documento(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.validar_documento() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE total_periodos integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'rascunho' THEN
      RAISE EXCEPTION 'Documento novo deve ser rascunho.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.tipo IS DISTINCT FROM OLD.tipo
     OR NEW.pessoa_id IS DISTINCT FROM OLD.pessoa_id OR NEW.vinculo_id IS DISTINCT FROM OLD.vinculo_id
     OR NEW.criado_por IS DISTINCT FROM OLD.criado_por OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
    RAISE EXCEPTION 'Identidade do documento não pode ser alterada.' USING ERRCODE = '55000';
  END IF;
  IF OLD.status = 'cancelado' OR (OLD.status = 'emitido' AND NEW.status <> 'cancelado') THEN
    RAISE EXCEPTION 'Documento encerrado não pode ser alterado.' USING ERRCODE = '55000';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'rascunho' AND NEW.status IN ('conferido', 'cancelado'))
    OR (OLD.status = 'conferido' AND NEW.status IN ('rascunho', 'emitido', 'cancelado'))
    OR (OLD.status = 'emitido' AND NEW.status = 'cancelado')
  ) THEN
    RAISE EXCEPTION 'Transição de documento inválida.' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'rascunho' AND ROW(
    NEW.tipo, NEW.pessoa_id, NEW.vinculo_id, NEW.processo_numero, NEW.entrada_cifrada,
    NEW.ajustes_cifrados, NEW.resultado_calculo_cifrado, NEW.template_versao_id,
    NEW.regra_versao_id, NEW.substitui_id, NEW.criado_por, NEW.criado_em
  ) IS DISTINCT FROM ROW(
    OLD.tipo, OLD.pessoa_id, OLD.vinculo_id, OLD.processo_numero, OLD.entrada_cifrada,
    OLD.ajustes_cifrados, OLD.resultado_calculo_cifrado, OLD.template_versao_id,
    OLD.regra_versao_id, OLD.substitui_id, OLD.criado_por, OLD.criado_em
  ) THEN
    RAISE EXCEPTION 'Conteúdo conferido não pode ser alterado.' USING ERRCODE = '55000';
  END IF;
  IF OLD.status IN ('conferido', 'emitido') AND NEW.status <> 'rascunho'
     AND ROW(NEW.conferido_por, NEW.conferido_em) IS DISTINCT FROM ROW(OLD.conferido_por, OLD.conferido_em) THEN
    RAISE EXCEPTION 'Conferência registrada não pode ser alterada.' USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'conferido' AND OLD.status <> 'conferido' THEN
    SELECT count(*) INTO total_periodos FROM documentos.documento_periodo WHERE documento_id = NEW.id;
    IF total_periodos < 1 OR (NEW.tipo = 'DOF' AND total_periodos <> 1) THEN
      RAISE EXCEPTION 'Quantidade de períodos inválida.' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.status = 'emitido' AND OLD.status <> 'emitido' AND NOT EXISTS (
    SELECT 1 FROM documentos.emissao WHERE documento_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Emissão requer snapshot registrado.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: validar_emissao(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.validar_emissao() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE estado text; tipo_documento text;
BEGIN
  SELECT status, tipo INTO estado, tipo_documento
    FROM documentos.documento WHERE id = NEW.documento_id FOR UPDATE;
  IF estado IS DISTINCT FROM 'conferido' OR tipo_documento IS DISTINCT FROM NEW.tipo THEN
    RAISE EXCEPTION 'Emissão exige documento conferido do mesmo tipo.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: validar_emissao_aprovacao(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.validar_emissao_aprovacao() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE dados record;
      BEGIN
        SELECT e.tipo AS emissao_tipo, e.emitido_por, d.regra_versao_id AS regra_documento,
          a.regra_versao_id AS regra_aprovada, a.tipo AS aprovacao_tipo
        INTO dados
        FROM documentos.emissao e
        JOIN documentos.documento d ON d.id = e.documento_id
        JOIN documentos.aprovacao_modelo a ON a.id = NEW.aprovacao_id
        WHERE e.id = NEW.emissao_id;
        IF dados IS NULL OR dados.emissao_tipo IS DISTINCT FROM NEW.tipo
           OR dados.aprovacao_tipo IS DISTINCT FROM NEW.tipo
           OR dados.regra_documento IS DISTINCT FROM dados.regra_aprovada
           OR NOT EXISTS (
             SELECT 1 FROM seguranca.usuario u
             WHERE u.id = dados.emitido_por AND u.ativo AND u.papel IN ('coordenador', 'admin')
           ) THEN
          RAISE EXCEPTION 'Emissão incompatível com a aprovação formal ou com o emitente.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: validar_encaminhamento_dof(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.validar_encaminhamento_dof() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE autor uuid; tipo_documento text; estado text;
      BEGIN
        SELECT criado_por, tipo, status INTO autor, tipo_documento, estado
          FROM documentos.documento WHERE id = NEW.documento_id FOR UPDATE;
        IF estado IS DISTINCT FROM 'rascunho' OR tipo_documento IS DISTINCT FROM 'DOF' THEN
          RAISE EXCEPTION 'Encaminhamento requer rascunho DOF.' USING ERRCODE = '23514';
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF autor IS DISTINCT FROM NEW.encaminhado_por AND NOT EXISTS (
            SELECT 1 FROM seguranca.usuario WHERE id = NEW.encaminhado_por AND ativo AND papel = 'admin'
          ) THEN
            RAISE EXCEPTION 'Encaminhamento exige autor ou administrador ativo.' USING ERRCODE = '23514';
          END IF;
          IF NEW.recolhido_em IS NOT NULL OR NOT EXISTS (
            SELECT 1 FROM seguranca.usuario
            WHERE id = NEW.destinatario_id AND ativo AND papel IN ('coordenador', 'admin')
          ) THEN
            RAISE EXCEPTION 'Destinatário deve ser coordenador ou administrador ativo.' USING ERRCODE = '23514';
          END IF;
        ELSE
          IF ROW(NEW.id, NEW.documento_id, NEW.encaminhado_por, NEW.destinatario_id, NEW.encaminhado_em)
               IS DISTINCT FROM ROW(OLD.id, OLD.documento_id, OLD.encaminhado_por, OLD.destinatario_id, OLD.encaminhado_em)
             OR OLD.recolhido_em IS NOT NULL OR NEW.recolhido_em IS NULL OR NEW.motivo_cifrado IS NULL
             OR (NEW.recolhido_por IS DISTINCT FROM autor
                 AND NEW.recolhido_por IS DISTINCT FROM OLD.encaminhado_por
                 AND NEW.recolhido_por IS DISTINCT FROM OLD.destinatario_id
                 AND NOT EXISTS (
                   SELECT 1 FROM seguranca.usuario WHERE id = NEW.recolhido_por AND ativo AND papel = 'admin'
                 )) THEN
            RAISE EXCEPTION 'Encaminhamento só pode ser encerrado uma vez pelo autor, destinatário ou administrador.'
              USING ERRCODE = '55000';
          END IF;
          IF NEW.recolhido_por = OLD.destinatario_id AND NOT EXISTS (
            SELECT 1 FROM seguranca.usuario
            WHERE id = OLD.destinatario_id AND ativo AND papel IN ('coordenador', 'admin')
          ) THEN
            RAISE EXCEPTION 'Devolução exige destinatário ativo.' USING ERRCODE = '23514';
          END IF;
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: validar_filho(); Type: FUNCTION; Schema: documentos; Owner: -
--

CREATE FUNCTION documentos.validar_filho() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE alvo uuid; tipo_documento text; estado text;
      BEGIN
        IF TG_OP = 'DELETE' THEN alvo := OLD.documento_id; ELSE alvo := NEW.documento_id; END IF;
        IF TG_OP = 'DELETE' AND documentos.exclusao_admin_autorizada(alvo) THEN RETURN OLD; END IF;
        IF TG_OP = 'UPDATE' AND NEW.documento_id <> OLD.documento_id THEN
          RAISE EXCEPTION 'Não é permitido mover item entre documentos.' USING ERRCODE = '23514';
        END IF;
        IF EXISTS (
          SELECT 1 FROM documentos.exclusao_documento x
          WHERE x.documento_id = alvo AND x.status = 'pendente'
        ) THEN
          RAISE EXCEPTION 'O documento está aguardando exclusão administrativa.' USING ERRCODE = '55000';
        END IF;
        SELECT tipo, status INTO tipo_documento, estado
          FROM documentos.documento WHERE id = alvo FOR UPDATE;
        IF estado IS DISTINCT FROM 'rascunho' THEN
          RAISE EXCEPTION 'Itens só podem ser alterados em rascunho.' USING ERRCODE = '55000';
        END IF;
        IF TG_TABLE_NAME = 'documento_periodo' AND TG_OP <> 'DELETE' THEN
          IF tipo_documento = 'DOF' AND NEW.ordem <> 1 THEN
            RAISE EXCEPTION 'DOF permite apenas um período.' USING ERRCODE = '23514';
          END IF;
          IF EXISTS (
            SELECT 1 FROM documentos.documento_periodo p
            WHERE p.documento_id = alvo AND p.id <> NEW.id
              AND daterange(p.inicio, p.fim, '[]') && daterange(NEW.inicio, NEW.fim, '[]')
          ) THEN
            RAISE EXCEPTION 'Períodos não podem se sobrepor.' USING ERRCODE = '23514';
          END IF;
        END IF;
        IF TG_TABLE_NAME = 'documento_cargo_comissionado' AND tipo_documento <> 'DTC_COMISSIONADO' THEN
          RAISE EXCEPTION 'Cargo comissionado incompatível com o tipo do documento.' USING ERRCODE = '23514';
        END IF;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: atualizar_revisao_fonte(); Type: FUNCTION; Schema: nucleo; Owner: -
--

CREATE FUNCTION nucleo.atualizar_revisao_fonte() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF TG_OP = 'INSERT' THEN
          NEW.revisao_fonte := 1;
        ELSE
          IF OLD.revisao_fonte = 9223372036854775807 THEN
            RAISE EXCEPTION 'A revisão da fonte atingiu o limite.' USING ERRCODE = '22003';
          END IF;
          NEW.revisao_fonte := OLD.revisao_fonte + 1;
        END IF;
        RETURN NEW;
      END;
      $$;


--
-- Name: bloquear_escrita_na_conferencia(); Type: FUNCTION; Schema: nucleo; Owner: -
--

CREATE FUNCTION nucleo.bloquear_escrita_na_conferencia() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        PERFORM pg_advisory_xact_lock(1936286821, 1);
        RETURN NULL;
      END;
      $$;


--
-- Name: bloquear_mutacao(); Type: FUNCTION; Schema: seguranca; Owner: -
--

CREATE FUNCTION seguranca.bloquear_mutacao() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'Registro imutável não pode ser alterado ou apagado.' USING ERRCODE = '55000';
END;
$$;


SET LOCAL default_tablespace = '';

SET LOCAL default_table_access_method = heap;

--
-- Name: ajuste_campo; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.ajuste_campo (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    documento_id uuid NOT NULL,
    campo text NOT NULL,
    valor_original_cifrado bytea,
    valor_novo_cifrado bytea NOT NULL,
    motivo_cifrado bytea NOT NULL,
    usuario_id uuid NOT NULL,
    em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ajuste_campo_motivo_cifrado_check CHECK ((octet_length(motivo_cifrado) > 0)),
    CONSTRAINT ajuste_campo_valor_novo_cifrado_check CHECK ((octet_length(valor_novo_cifrado) > 0))
);


--
-- Name: aprovacao_modelo; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.aprovacao_modelo (
    id uuid NOT NULL,
    tipo text NOT NULL,
    regra_versao_id uuid NOT NULL,
    template_versao_id uuid NOT NULL,
    aprovado_por text NOT NULL,
    referencia_decisao text NOT NULL,
    registrado_por text DEFAULT CURRENT_USER NOT NULL,
    aprovado_em timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT aprovacao_modelo_aprovado_por_check CHECK (char_length(aprovado_por) BETWEEN 3 AND 200 AND aprovado_por = btrim(aprovado_por)),
    CONSTRAINT aprovacao_modelo_referencia_decisao_check CHECK (char_length(referencia_decisao) BETWEEN 3 AND 200 AND referencia_decisao = btrim(referencia_decisao)),
    CONSTRAINT aprovacao_modelo_tipo_check CHECK ((tipo = ANY (ARRAY['DOF'::text, 'DTC_IPAM'::text, 'DTC_COMISSIONADO'::text, 'DTC_INSS'::text])))
);


--
-- Name: artefato_pdf; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.artefato_pdf (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    emissao_id uuid NOT NULL,
    job_id uuid NOT NULL,
    caminho_relativo text NOT NULL,
    sha256 bytea NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT artefato_pdf_sha256_check CHECK ((octet_length(sha256) = 32))
);


--
-- Name: bloco_texto; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.bloco_texto (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    codigo text NOT NULL,
    titulo text NOT NULL,
    tipos_documento text[] NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    CONSTRAINT bloco_texto_tipos_documento_check CHECK (((cardinality(tipos_documento) > 0) AND (tipos_documento <@ ARRAY['DOF'::text, 'DTC_IPAM'::text, 'DTC_COMISSIONADO'::text, 'DTC_INSS'::text])))
);


--
-- Name: bloco_versao; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.bloco_versao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bloco_id uuid NOT NULL,
    versao text NOT NULL,
    conteudo text NOT NULL,
    esquema_variaveis jsonb NOT NULL,
    vigente_de date NOT NULL
);


--
-- Name: conferencia_dof; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.conferencia_dof (
    id uuid NOT NULL,
    documento_id uuid NOT NULL,
    revisao_documento integer NOT NULL,
    revisao_pessoa bigint NOT NULL,
    revisao_vinculo bigint NOT NULL,
    conferido_por uuid NOT NULL,
    conferido_em timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    avisos text[] NOT NULL,
    CONSTRAINT conferencia_dof_avisos_check CHECK (((cardinality(avisos) <= 20) AND (array_position(avisos, NULL::text) IS NULL))),
    CONSTRAINT conferencia_dof_revisao_documento_check CHECK ((revisao_documento > 1)),
    CONSTRAINT conferencia_dof_revisao_pessoa_check CHECK ((revisao_pessoa > 0)),
    CONSTRAINT conferencia_dof_revisao_vinculo_check CHECK ((revisao_vinculo > 0))
);


--
-- Name: conferencia_dtc; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.conferencia_dtc (
    id uuid NOT NULL,
    documento_id uuid NOT NULL,
    revisao_documento integer NOT NULL,
    revisao_pessoa bigint NOT NULL,
    revisao_vinculo bigint NOT NULL,
    conferido_por uuid NOT NULL,
    conferido_em timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    avisos text[] NOT NULL,
    CONSTRAINT conferencia_dtc_avisos_check CHECK (((cardinality(avisos) <= 40) AND (array_position(avisos, NULL::text) IS NULL))),
    CONSTRAINT conferencia_dtc_revisao_documento_check CHECK ((revisao_documento > 1)),
    CONSTRAINT conferencia_dtc_revisao_pessoa_check CHECK ((revisao_pessoa > 0)),
    CONSTRAINT conferencia_dtc_revisao_vinculo_check CHECK ((revisao_vinculo > 0))
);


--
-- Name: contexto_exclusao_admin; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.contexto_exclusao_admin (
    transacao_id bigint NOT NULL,
    documento_id uuid NOT NULL
);


--
-- Name: devolucao_conferido_dof; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.devolucao_conferido_dof (
    id uuid NOT NULL,
    documento_id uuid NOT NULL,
    conferencia_id uuid NOT NULL,
    devolvido_por uuid NOT NULL,
    devolvido_em timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    motivo_cifrado bytea NOT NULL,
    CONSTRAINT devolucao_conferido_dof_motivo_cifrado_check CHECK ((octet_length(motivo_cifrado) > 0))
);


--
-- Name: devolucao_conferido_dtc; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.devolucao_conferido_dtc (
    id uuid NOT NULL,
    documento_id uuid NOT NULL,
    conferencia_id uuid NOT NULL,
    devolvido_por uuid NOT NULL,
    devolvido_em timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    motivo_cifrado bytea NOT NULL,
    CONSTRAINT devolucao_conferido_dtc_motivo_cifrado_check CHECK ((octet_length(motivo_cifrado) > 0))
);


--
-- Name: documento; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.documento (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tipo text NOT NULL,
    pessoa_id uuid NOT NULL,
    vinculo_id uuid NOT NULL,
    status text DEFAULT 'rascunho'::text NOT NULL,
    processo_numero text,
    entrada_cifrada bytea NOT NULL,
    ajustes_cifrados bytea,
    resultado_calculo_cifrado bytea,
    template_versao_id uuid NOT NULL,
    regra_versao_id uuid NOT NULL,
    substitui_id uuid,
    criado_por uuid NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_por uuid NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    conferido_por uuid,
    conferido_em timestamp with time zone,
    cancelado_por uuid,
    cancelado_em timestamp with time zone,
    motivo_cancelamento_cifrado bytea,
    revisao integer DEFAULT 1 NOT NULL,
    processo_cifrado bytea,
    confirmacao_inicio_cifrada bytea,
    CONSTRAINT documento_check CHECK (((substitui_id IS NULL) OR (substitui_id <> id))),
    CONSTRAINT documento_check1 CHECK (((conferido_por IS NULL) = (conferido_em IS NULL))),
    CONSTRAINT documento_check2 CHECK (((status <> 'rascunho'::text) OR (conferido_por IS NULL))),
    CONSTRAINT documento_check3 CHECK (((status <> ALL (ARRAY['conferido'::text, 'emitido'::text])) OR (conferido_por IS NOT NULL))),
    CONSTRAINT documento_check4 CHECK ((((status = 'cancelado'::text) AND (cancelado_por IS NOT NULL) AND (cancelado_em IS NOT NULL) AND (motivo_cancelamento_cifrado IS NOT NULL) AND (octet_length(motivo_cancelamento_cifrado) > 0)) OR ((status <> 'cancelado'::text) AND (cancelado_por IS NULL) AND (cancelado_em IS NULL) AND (motivo_cancelamento_cifrado IS NULL)))),
    CONSTRAINT documento_confirmacao_inicio_cifrada_check CHECK (((confirmacao_inicio_cifrada IS NULL) OR (octet_length(confirmacao_inicio_cifrada) > 0))),
    CONSTRAINT documento_entrada_cifrada_check CHECK ((octet_length(entrada_cifrada) > 0)),
    CONSTRAINT documento_processo_cifrado_check CHECK (((processo_cifrado IS NULL) OR (octet_length(processo_cifrado) > 0))),
    CONSTRAINT documento_revisao_check CHECK ((revisao > 0)),
    CONSTRAINT documento_status_check CHECK ((status = ANY (ARRAY['rascunho'::text, 'conferido'::text, 'emitido'::text, 'cancelado'::text]))),
    CONSTRAINT documento_tipo_check CHECK ((tipo = ANY (ARRAY['DOF'::text, 'DTC_IPAM'::text, 'DTC_COMISSIONADO'::text, 'DTC_INSS'::text])))
);


--
-- Name: documento_bloco; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.documento_bloco (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    documento_id uuid NOT NULL,
    bloco_versao_id uuid NOT NULL,
    ordem integer NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    variaveis_cifradas bytea,
    texto_final_cifrado bytea,
    CONSTRAINT documento_bloco_ordem_check CHECK ((ordem > 0))
);


--
-- Name: documento_cargo_comissionado; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.documento_cargo_comissionado (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    documento_id uuid NOT NULL,
    ordem integer NOT NULL,
    cargo text NOT NULL,
    decreto_nomeacao text NOT NULL,
    publicacao_nomeacao text NOT NULL,
    data_entrada_exercicio date NOT NULL,
    decreto_exoneracao text,
    publicacao_exoneracao text,
    data_encerramento date,
    CONSTRAINT documento_cargo_comissionado_cargo_check CHECK ((btrim(cargo) <> ''::text)),
    CONSTRAINT documento_cargo_comissionado_check CHECK ((((decreto_exoneracao IS NULL) AND (publicacao_exoneracao IS NULL) AND (data_encerramento IS NULL)) OR ((decreto_exoneracao IS NOT NULL) AND (btrim(decreto_exoneracao) <> ''::text) AND (publicacao_exoneracao IS NOT NULL) AND (btrim(publicacao_exoneracao) <> ''::text) AND (data_encerramento IS NOT NULL) AND (data_encerramento >= data_entrada_exercicio)))),
    CONSTRAINT documento_cargo_comissionado_decreto_nomeacao_check CHECK ((btrim(decreto_nomeacao) <> ''::text)),
    CONSTRAINT documento_cargo_comissionado_ordem_check CHECK (((ordem >= 1) AND (ordem <= 3))),
    CONSTRAINT documento_cargo_comissionado_publicacao_nomeacao_check CHECK ((btrim(publicacao_nomeacao) <> ''::text))
);


--
-- Name: documento_periodo; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.documento_periodo (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    documento_id uuid NOT NULL,
    ordem integer NOT NULL,
    inicio date NOT NULL,
    fim date NOT NULL,
    cargo text,
    categoria text,
    observacao_cifrada bytea,
    CONSTRAINT documento_periodo_check CHECK ((fim >= inicio)),
    CONSTRAINT documento_periodo_ordem_check CHECK (((ordem >= 1) AND (ordem <= 4)))
);


--
-- Name: emissao; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.emissao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    documento_id uuid NOT NULL,
    tipo text NOT NULL,
    ano integer NOT NULL,
    numero bigint NOT NULL,
    numero_formatado text NOT NULL,
    chave_idempotencia text NOT NULL,
    snapshot_cifrado bytea NOT NULL,
    emitido_por uuid NOT NULL,
    emitido_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT emissao_ano_check CHECK (((ano >= 1) AND (ano <= 9999))),
    CONSTRAINT emissao_chave_idempotencia_check CHECK ((btrim(chave_idempotencia) <> ''::text)),
    CONSTRAINT emissao_numero_check CHECK ((numero > 0)),
    CONSTRAINT emissao_numero_formatado_check CHECK ((btrim(numero_formatado) <> ''::text)),
    CONSTRAINT emissao_snapshot_cifrado_check CHECK ((octet_length(snapshot_cifrado) > 0)),
    CONSTRAINT emissao_tipo_check CHECK ((tipo = ANY (ARRAY['DOF'::text, 'DTC_IPAM'::text, 'DTC_COMISSIONADO'::text, 'DTC_INSS'::text])))
);


--
-- Name: emissao_aprovacao; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.emissao_aprovacao (
    emissao_id uuid NOT NULL,
    aprovacao_id uuid NOT NULL,
    tipo text NOT NULL
);


--
-- Name: encaminhamento_dof; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.encaminhamento_dof (
    id uuid NOT NULL,
    documento_id uuid NOT NULL,
    encaminhado_por uuid NOT NULL,
    destinatario_id uuid NOT NULL,
    encaminhado_em timestamp with time zone DEFAULT now() NOT NULL,
    recolhido_por uuid,
    recolhido_em timestamp with time zone,
    motivo_cifrado bytea,
    CONSTRAINT encaminhamento_dof_check CHECK ((encaminhado_por <> destinatario_id)),
    CONSTRAINT encaminhamento_dof_check1 CHECK ((((recolhido_por IS NULL) AND (recolhido_em IS NULL) AND (motivo_cifrado IS NULL)) OR ((recolhido_por IS NOT NULL) AND (recolhido_em IS NOT NULL) AND (motivo_cifrado IS NOT NULL) AND (octet_length(motivo_cifrado) > 0))))
);


--
-- Name: exclusao_documento; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.exclusao_documento (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    documento_id uuid NOT NULL,
    tipo text NOT NULL,
    status_anterior text NOT NULL,
    revisao integer NOT NULL,
    solicitado_por uuid NOT NULL,
    motivo text NOT NULL,
    solicitado_em timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    numero_formatado text,
    artefato_id uuid,
    sha256_pdf bytea,
    status text DEFAULT 'pendente'::text NOT NULL,
    tentativas integer DEFAULT 0 NOT NULL,
    ultima_tentativa_em timestamp with time zone,
    erro_sanitizado text,
    pdf_removido boolean,
    concluido_em timestamp with time zone,
    CONSTRAINT exclusao_documento_check CHECK (((artefato_id IS NULL) = (sha256_pdf IS NULL))),
    CONSTRAINT exclusao_documento_check1 CHECK (((status = 'concluido'::text) = (concluido_em IS NOT NULL))),
    CONSTRAINT exclusao_documento_check2 CHECK (((status <> 'concluido'::text) OR (erro_sanitizado IS NULL))),
    CONSTRAINT exclusao_documento_motivo_check CHECK (((char_length(btrim(motivo)) >= 15) AND (char_length(btrim(motivo)) <= 2000))),
    CONSTRAINT exclusao_documento_revisao_check CHECK ((revisao > 0)),
    CONSTRAINT exclusao_documento_sha256_pdf_check CHECK (((sha256_pdf IS NULL) OR (octet_length(sha256_pdf) = 32))),
    CONSTRAINT exclusao_documento_status_anterior_check CHECK ((status_anterior = ANY (ARRAY['rascunho'::text, 'conferido'::text, 'emitido'::text, 'cancelado'::text]))),
    CONSTRAINT exclusao_documento_status_check CHECK ((status = ANY (ARRAY['pendente'::text, 'concluido'::text]))),
    CONSTRAINT exclusao_documento_tentativas_check CHECK ((tentativas >= 0)),
    CONSTRAINT exclusao_documento_tipo_check CHECK ((tipo = ANY (ARRAY['DOF'::text, 'DTC_IPAM'::text, 'DTC_COMISSIONADO'::text, 'DTC_INSS'::text])))
);


--
-- Name: job_pdf; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.job_pdf (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    emissao_id uuid NOT NULL,
    status text NOT NULL,
    tentativas integer DEFAULT 0 NOT NULL,
    erro_sanitizado text,
    posse uuid,
    posse_expira_em timestamp with time zone,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT job_pdf_check CHECK (((posse IS NULL) = (posse_expira_em IS NULL))),
    CONSTRAINT job_pdf_status_check CHECK ((status = ANY (ARRAY['pendente'::text, 'processando'::text, 'concluido'::text, 'falhou'::text]))),
    CONSTRAINT job_pdf_tentativas_check CHECK ((tentativas >= 0))
);


--
-- Name: numeracao; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.numeracao (
    tipo text NOT NULL,
    ano integer NOT NULL,
    ultimo_numero bigint DEFAULT 0 NOT NULL,
    sufixo text NOT NULL,
    CONSTRAINT numeracao_ano_check CHECK (((ano >= 1) AND (ano <= 9999))),
    CONSTRAINT numeracao_tipo_check CHECK ((tipo = ANY (ARRAY['DOF'::text, 'DTC_IPAM'::text, 'DTC_COMISSIONADO'::text, 'DTC_INSS'::text]))),
    CONSTRAINT numeracao_ultimo_numero_check CHECK ((ultimo_numero >= 0))
);


--
-- Name: regra_versao; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.regra_versao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    codigo text NOT NULL,
    versao text NOT NULL,
    configuracao jsonb NOT NULL,
    evidencia text NOT NULL,
    vigente_de date NOT NULL,
    CONSTRAINT regra_versao_evidencia_check CHECK ((evidencia = ANY (ARRAY['formula'::text, 'estrutura'::text, 'inferido'::text])))
);


--
-- Name: template_versao; Type: TABLE; Schema: documentos; Owner: -
--

CREATE TABLE documentos.template_versao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tipo text NOT NULL,
    versao text NOT NULL,
    html text NOT NULL,
    css text NOT NULL,
    vigente_de date NOT NULL,
    CONSTRAINT template_versao_tipo_check CHECK ((tipo = ANY (ARRAY['DOF'::text, 'DTC_IPAM'::text, 'DTC_COMISSIONADO'::text, 'DTC_INSS'::text])))
);


--
-- Modelo de dados alvo (spec 000-baseline; dicionário em specs/000-baseline/data-model.md).
-- Pessoa (CPF cifrado + HMAC) -> matrícula -> vínculo (matrícula + número) -> históricos.
-- Nenhuma coluna de origem: o rastreio é feito pela carga (importacao.carga).
--

CREATE SCHEMA importacao;


CREATE TABLE importacao.carga (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    canal text NOT NULL,
    modo text NOT NULL,
    usuario_id uuid,
    hash_pacote text,
    situacao text NOT NULL,
    contagens jsonb DEFAULT '{}'::jsonb NOT NULL,
    iniciada_em timestamp with time zone DEFAULT now() NOT NULL,
    concluida_em timestamp with time zone,
    desfeita_em timestamp with time zone,
    CONSTRAINT carga_pkey PRIMARY KEY (id),
    CONSTRAINT carga_canal_check CHECK ((canal = ANY (ARRAY['arquivo'::text, 'api'::text]))),
    CONSTRAINT carga_modo_check CHECK ((modo = ANY (ARRAY['incremental'::text, 'completa'::text]))),
    CONSTRAINT carga_situacao_check CHECK ((situacao = ANY (ARRAY['validada'::text, 'gravada'::text, 'falhou'::text, 'desfeita'::text]))),
    CONSTRAINT carga_hash_pacote_check CHECK (((hash_pacote IS NULL) OR (hash_pacote ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT carga_usuario_canal_check CHECK (((canal = 'api'::text) OR (usuario_id IS NOT NULL))),
    CONSTRAINT carga_desfeita_check CHECK (((situacao = 'desfeita'::text) = (desfeita_em IS NOT NULL)))
);


CREATE TABLE nucleo.pessoa (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cpf_cifrado bytea NOT NULL,
    cpf_hash bytea NOT NULL,
    nome text NOT NULL,
    nome_busca text NOT NULL,
    data_nascimento date NOT NULL,
    sexo text,
    estado_civil text,
    nacionalidade text,
    naturalidade text,
    nome_mae_cifrado bytea,
    nome_pai_cifrado bytea,
    rg_numero_cifrado bytea,
    rg_orgao_emissor text,
    rg_data_expedicao date,
    titulo_eleitor_cifrado bytea,
    titulo_zona text,
    titulo_secao text,
    ctps_numero_cifrado bytea,
    ctps_serie text,
    pis_pasep_cifrado bytea,
    habilitacao_cifrada bytea,
    end_logradouro_cifrado bytea,
    end_numero_cifrado bytea,
    end_bairro text,
    end_cidade text,
    end_uf text,
    end_cep_cifrado bytea,
    forma_pagamento text,
    banco text,
    agencia_cifrada bytea,
    conta_corrente_cifrada bytea,
    sindicato text,
    revisao_fonte bigint DEFAULT 1 NOT NULL,
    carga_id uuid,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pessoa_pkey PRIMARY KEY (id),
    CONSTRAINT pessoa_cpf_hash_key UNIQUE (cpf_hash),
    CONSTRAINT pessoa_cpf_cifrado_check CHECK ((octet_length(cpf_cifrado) > 0)),
    CONSTRAINT pessoa_cpf_hash_check CHECK ((octet_length(cpf_hash) = 32)),
    CONSTRAINT pessoa_nome_check CHECK (((btrim(nome) <> ''::text) AND (char_length(nome) <= 120))),
    CONSTRAINT pessoa_nome_busca_check CHECK ((btrim(nome_busca) <> ''::text)),
    CONSTRAINT pessoa_sexo_check CHECK (((sexo IS NULL) OR (sexo = ANY (ARRAY['F'::text, 'M'::text])))),
    CONSTRAINT pessoa_estado_civil_check CHECK (((estado_civil IS NULL) OR (char_length(estado_civil) <= 20))),
    CONSTRAINT pessoa_nacionalidade_check CHECK (((nacionalidade IS NULL) OR (char_length(nacionalidade) <= 30))),
    CONSTRAINT pessoa_naturalidade_check CHECK (((naturalidade IS NULL) OR (char_length(naturalidade) <= 60))),
    CONSTRAINT pessoa_rg_orgao_emissor_check CHECK (((rg_orgao_emissor IS NULL) OR (char_length(rg_orgao_emissor) <= 15))),
    CONSTRAINT pessoa_titulo_zona_check CHECK (((titulo_zona IS NULL) OR (char_length(titulo_zona) <= 5))),
    CONSTRAINT pessoa_titulo_secao_check CHECK (((titulo_secao IS NULL) OR (char_length(titulo_secao) <= 5))),
    CONSTRAINT pessoa_ctps_serie_check CHECK (((ctps_serie IS NULL) OR (char_length(ctps_serie) <= 10))),
    CONSTRAINT pessoa_end_bairro_check CHECK (((end_bairro IS NULL) OR (char_length(end_bairro) <= 60))),
    CONSTRAINT pessoa_end_cidade_check CHECK (((end_cidade IS NULL) OR (char_length(end_cidade) <= 60))),
    CONSTRAINT pessoa_end_uf_check CHECK (((end_uf IS NULL) OR (end_uf ~ '^[A-Z]{2}$'::text))),
    CONSTRAINT pessoa_forma_pagamento_check CHECK (((forma_pagamento IS NULL) OR (char_length(forma_pagamento) <= 20))),
    CONSTRAINT pessoa_banco_check CHECK (((banco IS NULL) OR (char_length(banco) <= 40))),
    CONSTRAINT pessoa_sindicato_check CHECK (((sindicato IS NULL) OR (char_length(sindicato) <= 60))),
    CONSTRAINT pessoa_revisao_fonte_check CHECK ((revisao_fonte > 0))
);


CREATE TABLE nucleo.matricula (
    matricula text NOT NULL,
    pessoa_id uuid NOT NULL,
    matricula_2 text,
    carga_id uuid,
    CONSTRAINT matricula_pkey PRIMARY KEY (matricula),
    CONSTRAINT matricula_matricula_pessoa_id_key UNIQUE (matricula, pessoa_id),
    CONSTRAINT matricula_matricula_2_key UNIQUE (matricula_2),
    CONSTRAINT matricula_matricula_check CHECK (((btrim(matricula) = matricula) AND (matricula <> ''::text) AND (char_length(matricula) <= 10))),
    CONSTRAINT matricula_matricula_2_check CHECK (((matricula_2 IS NULL) OR ((btrim(matricula_2) <> ''::text) AND (char_length(matricula_2) <= 15))))
);


CREATE TABLE nucleo.vinculo (
    matricula text NOT NULL,
    numero_vinculo integer NOT NULL,
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pessoa_id uuid NOT NULL,
    situacao text NOT NULL,
    categoria text,
    regime_juridico text NOT NULL,
    tipo_vinculo text,
    motivo text,
    data_nomeacao date,
    data_posse date,
    data_exercicio date,
    data_admissao date NOT NULL,
    data_desligamento date,
    cargo_codigo text NOT NULL,
    cargo_descricao text NOT NULL,
    cargo_cbo text,
    classe text,
    nivel text,
    referencia text,
    codigo_orgao text,
    orgao text,
    orgao_vinculacao text,
    setor_sigla text,
    setor text,
    unidade_exercicio text,
    turno text,
    jornada_semanal integer,
    horario_inicio time without time zone,
    horario_fim time without time zone,
    vinculo_anterior text,
    vinculo_posterior text,
    revisao_fonte bigint DEFAULT 1 NOT NULL,
    carga_id uuid,
    CONSTRAINT vinculo_pkey PRIMARY KEY (matricula, numero_vinculo),
    CONSTRAINT vinculo_id_key UNIQUE (id),
    CONSTRAINT vinculo_id_pessoa_id_key UNIQUE (id, pessoa_id),
    CONSTRAINT vinculo_numero_vinculo_check CHECK ((numero_vinculo >= 1)),
    CONSTRAINT vinculo_situacao_check CHECK (((btrim(situacao) <> ''::text) AND (char_length(situacao) <= 20))),
    CONSTRAINT vinculo_categoria_check CHECK (((categoria IS NULL) OR (char_length(categoria) <= 40))),
    CONSTRAINT vinculo_regime_juridico_check CHECK (((btrim(regime_juridico) <> ''::text) AND (char_length(regime_juridico) <= 30))),
    CONSTRAINT vinculo_tipo_vinculo_check CHECK (((tipo_vinculo IS NULL) OR (char_length(tipo_vinculo) <= 30))),
    CONSTRAINT vinculo_motivo_check CHECK (((motivo IS NULL) OR (char_length(motivo) <= 60))),
    CONSTRAINT vinculo_desligamento_check CHECK (((data_desligamento IS NULL) OR (data_desligamento >= data_admissao))),
    CONSTRAINT vinculo_cargo_codigo_check CHECK (((btrim(cargo_codigo) <> ''::text) AND (char_length(cargo_codigo) <= 10))),
    CONSTRAINT vinculo_cargo_descricao_check CHECK (((btrim(cargo_descricao) <> ''::text) AND (char_length(cargo_descricao) <= 100))),
    CONSTRAINT vinculo_cargo_cbo_check CHECK (((cargo_cbo IS NULL) OR (char_length(cargo_cbo) <= 10))),
    CONSTRAINT vinculo_classe_check CHECK (((classe IS NULL) OR (char_length(classe) <= 10))),
    CONSTRAINT vinculo_nivel_check CHECK (((nivel IS NULL) OR (char_length(nivel) <= 10))),
    CONSTRAINT vinculo_referencia_check CHECK (((referencia IS NULL) OR (char_length(referencia) <= 10))),
    CONSTRAINT vinculo_codigo_orgao_check CHECK (((codigo_orgao IS NULL) OR (char_length(codigo_orgao) <= 10))),
    CONSTRAINT vinculo_orgao_check CHECK (((orgao IS NULL) OR (char_length(orgao) <= 100))),
    CONSTRAINT vinculo_orgao_vinculacao_check CHECK (((orgao_vinculacao IS NULL) OR (char_length(orgao_vinculacao) <= 100))),
    CONSTRAINT vinculo_setor_sigla_check CHECK (((setor_sigla IS NULL) OR (char_length(setor_sigla) <= 15))),
    CONSTRAINT vinculo_setor_check CHECK (((setor IS NULL) OR (char_length(setor) <= 100))),
    CONSTRAINT vinculo_unidade_exercicio_check CHECK (((unidade_exercicio IS NULL) OR (char_length(unidade_exercicio) <= 100))),
    CONSTRAINT vinculo_turno_check CHECK (((turno IS NULL) OR (char_length(turno) <= 15))),
    CONSTRAINT vinculo_jornada_semanal_check CHECK (((jornada_semanal IS NULL) OR ((jornada_semanal >= 1) AND (jornada_semanal <= 168)))),
    CONSTRAINT vinculo_vinculo_anterior_check CHECK (((vinculo_anterior IS NULL) OR (char_length(vinculo_anterior) <= 30))),
    CONSTRAINT vinculo_vinculo_posterior_check CHECK (((vinculo_posterior IS NULL) OR (char_length(vinculo_posterior) <= 30))),
    CONSTRAINT vinculo_revisao_fonte_check CHECK ((revisao_fonte > 0))
);


CREATE TABLE nucleo.dependente (
    pessoa_id uuid NOT NULL,
    seq integer NOT NULL,
    nome_cifrado bytea NOT NULL,
    cpf_dependente_cifrado bytea,
    cpf_dependente_hash bytea,
    parentesco text NOT NULL,
    data_nascimento date NOT NULL,
    carga_id uuid,
    CONSTRAINT dependente_pkey PRIMARY KEY (pessoa_id, seq),
    CONSTRAINT dependente_pessoa_id_cpf_dependente_hash_key UNIQUE (pessoa_id, cpf_dependente_hash),
    CONSTRAINT dependente_seq_check CHECK ((seq >= 1)),
    CONSTRAINT dependente_nome_cifrado_check CHECK ((octet_length(nome_cifrado) > 0)),
    CONSTRAINT dependente_cpf_check CHECK ((((cpf_dependente_cifrado IS NULL) AND (cpf_dependente_hash IS NULL)) OR ((octet_length(cpf_dependente_cifrado) > 0) AND (octet_length(cpf_dependente_hash) = 32)))),
    CONSTRAINT dependente_parentesco_check CHECK (((btrim(parentesco) <> ''::text) AND (char_length(parentesco) <= 20)))
);


CREATE TABLE nucleo.historico_funcional (
    id bigint NOT NULL,
    matricula text NOT NULL,
    numero_vinculo integer NOT NULL,
    tipo text NOT NULL,
    data_inicio date NOT NULL,
    data_fim date,
    dias integer,
    descricao_cifrada bytea,
    codigo_ocorrencia text,
    portaria text,
    aquisitivo_inicio date,
    aquisitivo_fim date,
    situacao text,
    terco_constitucional text,
    evento_setor text,
    evento_cargo text,
    evento_referencia text,
    evento_jornada_semanal integer,
    observacao_cifrada bytea,
    carga_id uuid,
    CONSTRAINT historico_funcional_pkey PRIMARY KEY (id),
    CONSTRAINT historico_funcional_id_check CHECK ((id >= 1)),
    CONSTRAINT historico_funcional_tipo_check CHECK ((tipo = ANY (ARRAY['LICENCA_PREMIO'::text, 'LICENCA_SAUDE'::text, 'LICENCA_SEM_REMUNERACAO'::text, 'INCORPORACAO_PUBLICA'::text, 'INCORPORACAO_PRIVADA'::text, 'INCORPORACAO_LICENCA_PREMIO'::text, 'LICENCA_CAPACITACAO'::text, 'LICENCA_OUTRA'::text, 'FERIAS'::text, 'FALTA'::text, 'ABONO'::text, 'PROMOCAO'::text, 'PROGRESSAO'::text, 'EVENTO'::text, 'REGISTRO_GERAL'::text, 'OBSERVACAO'::text]))),
    CONSTRAINT historico_funcional_periodo_check CHECK (((data_fim IS NULL) OR (data_fim >= data_inicio))),
    CONSTRAINT historico_funcional_dias_check CHECK (((dias IS NULL) OR (dias >= 0))),
    CONSTRAINT historico_funcional_codigo_ocorrencia_check CHECK (((codigo_ocorrencia IS NULL) OR (char_length(codigo_ocorrencia) <= 5))),
    CONSTRAINT historico_funcional_portaria_check CHECK (((portaria IS NULL) OR (char_length(portaria) <= 15))),
    CONSTRAINT historico_funcional_ferias_check CHECK (((tipo = 'FERIAS'::text) OR ((aquisitivo_inicio IS NULL) AND (aquisitivo_fim IS NULL) AND (situacao IS NULL) AND (terco_constitucional IS NULL)))),
    CONSTRAINT historico_funcional_aquisitivo_check CHECK (((aquisitivo_fim IS NULL) OR (aquisitivo_inicio IS NULL) OR (aquisitivo_fim >= aquisitivo_inicio))),
    CONSTRAINT historico_funcional_situacao_check CHECK (((situacao IS NULL) OR (situacao = ANY (ARRAY['GOZADAS'::text, 'PARCIAL'::text, 'PROGRAMADA'::text])))),
    CONSTRAINT historico_funcional_terco_check CHECK (((terco_constitucional IS NULL) OR (terco_constitucional = ANY (ARRAY['S'::text, 'N'::text])))),
    CONSTRAINT historico_funcional_evento_check CHECK (((tipo = 'EVENTO'::text) OR ((evento_setor IS NULL) AND (evento_cargo IS NULL) AND (evento_referencia IS NULL) AND (evento_jornada_semanal IS NULL)))),
    CONSTRAINT historico_funcional_evento_setor_check CHECK (((evento_setor IS NULL) OR (char_length(evento_setor) <= 100))),
    CONSTRAINT historico_funcional_evento_cargo_check CHECK (((evento_cargo IS NULL) OR (char_length(evento_cargo) <= 100))),
    CONSTRAINT historico_funcional_evento_referencia_check CHECK (((evento_referencia IS NULL) OR (char_length(evento_referencia) <= 10))),
    CONSTRAINT historico_funcional_evento_jornada_check CHECK (((evento_jornada_semanal IS NULL) OR ((evento_jornada_semanal >= 1) AND (evento_jornada_semanal <= 168))))
);


CREATE TABLE nucleo.historico_financeiro (
    id bigint NOT NULL,
    matricula text NOT NULL,
    numero_vinculo integer NOT NULL,
    tipo text NOT NULL,
    data_inicio date NOT NULL,
    data_fim date,
    referencia text,
    vigencia_tabela date,
    codigo text,
    simbolo text,
    descricao text,
    valor numeric(15,2) NOT NULL,
    observacao text,
    carga_id uuid,
    CONSTRAINT historico_financeiro_pkey PRIMARY KEY (id),
    CONSTRAINT historico_financeiro_id_check CHECK ((id >= 1)),
    CONSTRAINT historico_financeiro_tipo_check CHECK ((tipo = ANY (ARRAY['SALARIO'::text, 'COMISSAO'::text, 'VANTAGEM'::text]))),
    CONSTRAINT historico_financeiro_periodo_check CHECK (((data_fim IS NULL) OR (data_fim >= data_inicio))),
    CONSTRAINT historico_financeiro_valor_check CHECK ((valor >= (0)::numeric)),
    CONSTRAINT historico_financeiro_referencia_check CHECK (((referencia IS NULL) OR (char_length(referencia) <= 15))),
    CONSTRAINT historico_financeiro_codigo_check CHECK (((codigo IS NULL) OR (char_length(codigo) <= 10))),
    CONSTRAINT historico_financeiro_simbolo_check CHECK (((simbolo IS NULL) OR (char_length(simbolo) <= 10))),
    CONSTRAINT historico_financeiro_descricao_check CHECK (((descricao IS NULL) OR (char_length(descricao) <= 150))),
    CONSTRAINT historico_financeiro_observacao_check CHECK (((observacao IS NULL) OR (char_length(observacao) <= 255)))
);


CREATE TABLE importacao.carga_alteracao (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    carga_id uuid NOT NULL,
    tabela text NOT NULL,
    chave jsonb NOT NULL,
    acao text NOT NULL,
    anterior_cifrado bytea,
    CONSTRAINT carga_alteracao_pkey PRIMARY KEY (id),
    CONSTRAINT carga_alteracao_tabela_check CHECK ((tabela = ANY (ARRAY['pessoa'::text, 'matricula'::text, 'vinculo'::text, 'dependente'::text, 'historico_funcional'::text, 'historico_financeiro'::text]))),
    CONSTRAINT carga_alteracao_acao_check CHECK ((acao = ANY (ARRAY['incluido'::text, 'alterado'::text]))),
    CONSTRAINT carga_alteracao_anterior_check CHECK (((acao = 'alterado'::text) = ((anterior_cifrado IS NOT NULL) AND (octet_length(anterior_cifrado) > 0))))
);


CREATE TABLE importacao.carga_ocorrencia (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    carga_id uuid NOT NULL,
    tabela text NOT NULL,
    posicao integer,
    tipo text NOT NULL,
    motivo text NOT NULL,
    CONSTRAINT carga_ocorrencia_pkey PRIMARY KEY (id),
    CONSTRAINT carga_ocorrencia_tabela_check CHECK ((tabela = ANY (ARRAY['pessoa'::text, 'matricula'::text, 'vinculo'::text, 'dependente'::text, 'historico_funcional'::text, 'historico_financeiro'::text]))),
    CONSTRAINT carga_ocorrencia_posicao_check CHECK (((posicao IS NULL) OR (posicao >= 1))),
    CONSTRAINT carga_ocorrencia_tipo_check CHECK ((tipo = ANY (ARRAY['rejeitada'::text, 'divergente'::text, 'removida'::text]))),
    CONSTRAINT carga_ocorrencia_motivo_check CHECK (((btrim(motivo) <> ''::text) AND (char_length(motivo) <= 500)))
);


CREATE TABLE importacao.pull_estado (
    id integer DEFAULT 1 NOT NULL,
    cursor text,
    ultimo_sucesso_em timestamp with time zone,
    proximo_previsto_em timestamp with time zone,
    falhas_consecutivas integer DEFAULT 0 NOT NULL,
    suspenso_ate timestamp with time zone,
    ultima_tentativa_em timestamp with time zone,
    ultimo_resultado text,
    ultima_carga_id uuid,
    CONSTRAINT pull_estado_pkey PRIMARY KEY (id),
    CONSTRAINT pull_estado_resultado_check CHECK (((ultimo_resultado IS NULL) OR ((btrim(ultimo_resultado) <> ''::text) AND (char_length(ultimo_resultado) <= 300)))),
    CONSTRAINT pull_estado_carga_fkey FOREIGN KEY (ultima_carga_id) REFERENCES importacao.carga(id),
    CONSTRAINT pull_estado_id_check CHECK ((id = 1)),
    CONSTRAINT pull_estado_cursor_check CHECK (((cursor IS NULL) OR (char_length(cursor) <= 500))),
    CONSTRAINT pull_estado_falhas_check CHECK ((falhas_consecutivas >= 0))
);


--
-- Name: auditoria; Type: TABLE; Schema: seguranca; Owner: -
--

CREATE TABLE seguranca.auditoria (
    id bigint NOT NULL,
    usuario_id uuid,
    acao text NOT NULL,
    entidade text NOT NULL,
    entidade_id uuid,
    pessoa_id uuid,
    ip inet,
    detalhes jsonb DEFAULT '{}'::jsonb NOT NULL,
    em timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: auditoria_id_seq; Type: SEQUENCE; Schema: seguranca; Owner: -
--

CREATE SEQUENCE seguranca.auditoria_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: auditoria_id_seq; Type: SEQUENCE OWNED BY; Schema: seguranca; Owner: -
--

ALTER SEQUENCE seguranca.auditoria_id_seq OWNED BY seguranca.auditoria.id;


--
-- Name: limite_login; Type: TABLE; Schema: seguranca; Owner: -
--

CREATE TABLE seguranca.limite_login (
    escopo text NOT NULL,
    identificador_hash bytea NOT NULL,
    falhas integer DEFAULT 0 NOT NULL,
    janela_inicio timestamp with time zone DEFAULT now() NOT NULL,
    bloqueado_ate timestamp with time zone,
    CONSTRAINT limite_login_escopo_check CHECK ((escopo = ANY (ARRAY['ip'::text, 'matricula'::text]))),
    CONSTRAINT limite_login_falhas_check CHECK ((falhas >= 0)),
    CONSTRAINT limite_login_identificador_hash_check CHECK ((octet_length(identificador_hash) = 32))
);


--
-- Name: sessao; Type: TABLE; Schema: seguranca; Owner: -
--

CREATE TABLE seguranca.sessao (
    id_hash bytea NOT NULL,
    usuario_id uuid NOT NULL,
    criada_em timestamp with time zone DEFAULT now() NOT NULL,
    expira_em timestamp with time zone NOT NULL,
    ultimo_uso timestamp with time zone NOT NULL,
    ip inet,
    user_agent text,
    CONSTRAINT sessao_check CHECK ((expira_em > criada_em)),
    CONSTRAINT sessao_id_hash_check CHECK ((octet_length(id_hash) = 32))
);


--
-- Name: usuario; Type: TABLE; Schema: seguranca; Owner: -
--

CREATE TABLE seguranca.usuario (
    id uuid NOT NULL,
    matricula text NOT NULL,
    nome text NOT NULL,
    email text,
    senha_hash text NOT NULL,
    papel text NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    tentativas_falhas integer DEFAULT 0 NOT NULL,
    bloqueado_ate timestamp with time zone,
    troca_senha_obrigatoria boolean DEFAULT true NOT NULL,
    ultimo_login timestamp with time zone,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT usuario_matricula_nao_vazia CHECK ((btrim(matricula) <> ''::text)),
    CONSTRAINT usuario_papel_check CHECK ((papel = ANY (ARRAY['analista'::text, 'coordenador'::text, 'admin'::text]))),
    CONSTRAINT usuario_tentativas_falhas_check CHECK ((tentativas_falhas >= 0))
);


--
-- Name: auditoria id; Type: DEFAULT; Schema: seguranca; Owner: -
--

ALTER TABLE ONLY seguranca.auditoria ALTER COLUMN id SET DEFAULT nextval('seguranca.auditoria_id_seq'::regclass);


--
-- Data for Name: ajuste_campo; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: aprovacao_modelo; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: artefato_pdf; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: bloco_texto; Type: TABLE DATA; Schema: documentos; Owner: -
--

INSERT INTO documentos.bloco_texto (id, codigo, titulo, tipos_documento, ativo) VALUES ('8f46e350-6d3b-4d47-b41c-830d0b1db14f', 'contratacao', 'Contratação ou nomeação', '{DOF}', true);
INSERT INTO documentos.bloco_texto (id, codigo, titulo, tipos_documento, ativo) VALUES ('cf210e11-1b31-43f5-bd30-dfdfeee2a195', 'transposicao', 'Transposição ou enquadramento', '{DOF}', true);
INSERT INTO documentos.bloco_texto (id, codigo, titulo, tipos_documento, ativo) VALUES ('12172745-5a55-482e-9b2f-fd3dd8c0bada', 'progressao', 'Progressão', '{DOF}', true);
INSERT INTO documentos.bloco_texto (id, codigo, titulo, tipos_documento, ativo) VALUES ('b3a4274b-c883-49ee-b141-de7e1d19d918', 'complementares', 'Informações complementares', '{DOF}', true);


--
-- Data for Name: bloco_versao; Type: TABLE DATA; Schema: documentos; Owner: -
--

INSERT INTO documentos.bloco_versao (id, bloco_id, versao, conteudo, esquema_variaveis, vigente_de) VALUES ('7b69c25a-216a-4712-86ab-d48981edd46a', '8f46e350-6d3b-4d47-b41c-830d0b1db14f', 'referencia-vazia-1', '', '{}', CURRENT_DATE);
INSERT INTO documentos.bloco_versao (id, bloco_id, versao, conteudo, esquema_variaveis, vigente_de) VALUES ('c2925277-eb10-4094-84e0-7df207c5755f', 'cf210e11-1b31-43f5-bd30-dfdfeee2a195', 'referencia-vazia-1', '', '{}', CURRENT_DATE);
INSERT INTO documentos.bloco_versao (id, bloco_id, versao, conteudo, esquema_variaveis, vigente_de) VALUES ('4588ea0a-ff1a-4c2d-b292-3de4072c37f0', '12172745-5a55-482e-9b2f-fd3dd8c0bada', 'referencia-vazia-1', '', '{}', CURRENT_DATE);
INSERT INTO documentos.bloco_versao (id, bloco_id, versao, conteudo, esquema_variaveis, vigente_de) VALUES ('d18d1d85-2500-4e53-8798-a0b895a15684', 'b3a4274b-c883-49ee-b141-de7e1d19d918', 'referencia-vazia-1', '', '{}', CURRENT_DATE);


--
-- Data for Name: conferencia_dof; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: conferencia_dtc; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: contexto_exclusao_admin; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: devolucao_conferido_dof; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: devolucao_conferido_dtc; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: documento; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: documento_bloco; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: documento_cargo_comissionado; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: documento_periodo; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: emissao; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: emissao_aprovacao; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: encaminhamento_dof; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: exclusao_documento; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: job_pdf; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: numeracao; Type: TABLE DATA; Schema: documentos; Owner: -
--



--
-- Data for Name: regra_versao; Type: TABLE DATA; Schema: documentos; Owner: -
--

INSERT INTO documentos.regra_versao (id, codigo, versao, configuracao, evidencia, vigente_de) VALUES ('8e846888-1699-437e-8e68-1f1c42dbfe82', 'planilha', '1', '{"codigo": "planilha", "versao": "1", "diasAno": 365, "diasMes": 30, "limitePf": 180, "limiteTs": 730, "classificacao": "provisoria", "escopoPorTipo": {"DOF": "vinculo", "DTC_INSS": "periodo", "DTC_IPAM": "periodo", "DTC_COMISSIONADO": "periodo"}, "pfEntraNaSoma": true}', 'formula', CURRENT_DATE);


--
-- Data for Name: template_versao; Type: TABLE DATA; Schema: documentos; Owner: -
--

INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de) VALUES ('3a2ce1d3-a830-4f64-97c0-d6def0648a68', 'DOF', 'referencia-sem-modelo-oficial-1', '<!-- Modelo oficial não disponível; emissão bloqueada. -->', '', CURRENT_DATE);
INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de) VALUES ('60a55651-1946-41d0-b7ae-1fdaef6f47dd', 'DOF', 'emissao-dof-1', '<!-- Layout de emissão: @sisdoc/templates renderizarEmissaoDof v1; uso operacional exige aprovação formal registrada. -->', '', CURRENT_DATE);
INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de) VALUES ('228f64ae-c6eb-4275-be20-fae1892654a8', 'DTC_IPAM', 'emissao-dtc-ipam-1', '<!-- Layout: @sisdoc/templates renderizarDocumentoDtc (Anexo III) v1; emissão exige aprovação formal. -->', '', CURRENT_DATE);
INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de) VALUES ('ef646b35-e9ac-4572-990c-597837dd0345', 'DTC_COMISSIONADO', 'emissao-dtc-comissionado-1', '<!-- Layout: @sisdoc/templates renderizarDocumentoDtc (Anexo VIII) v1; totais inferidos; emissão exige aprovação formal. -->', '', CURRENT_DATE);
INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de) VALUES ('ad3f4bb4-cae1-4bc3-b180-4326e9332b31', 'DTC_INSS', 'emissao-dtc-inss-provisorio-1', '<!-- Layout PROVISÓRIO: textos oficiais do INSS não extraídos; emissão exige aprovação formal. -->', '', CURRENT_DATE);
INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de) VALUES ('da7555e4-4bd5-430b-b3b6-fdd4283512f9', 'DOF', 'emissao-dof-3', '<!-- Modelo de saída baseado nas referências locais; renderer v3 @sisdoc/templates (matrícula + vínculo + situação). Exige aprovação formal própria. -->', '', CURRENT_DATE);
INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de) VALUES ('7c23af31-2bf7-4c86-a079-0380c4699562', 'DTC_IPAM', 'emissao-dtc-ipam-3', '<!-- Modelo de saída baseado nas referências locais; renderer v3 @sisdoc/templates (matrícula + vínculo + situação). Exige aprovação formal própria. -->', '', CURRENT_DATE);
INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de) VALUES ('8ed65b42-dc89-4e85-96a3-b6e818b60c31', 'DTC_COMISSIONADO', 'emissao-dtc-comissionado-3', '<!-- Modelo de saída baseado nas referências locais; renderer v3 @sisdoc/templates (matrícula + vínculo + situação). Exige aprovação formal própria. -->', '', CURRENT_DATE);
INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de) VALUES ('d128a74a-925e-451e-af05-e4a075bb8a01', 'DTC_INSS', 'emissao-dtc-inss-3', '<!-- Modelo de saída baseado nas referências locais; renderer v3 @sisdoc/templates (matrícula + vínculo + situação). Exige aprovação formal própria. -->', '', CURRENT_DATE);


--
-- Data for Name: planilha_linha; Type: TABLE DATA; Schema: legado; Owner: -
--



--
-- Data for Name: planilha_lote; Type: TABLE DATA; Schema: legado; Owner: -
--



--
-- Data for Name: afastamento; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: edicao_servidor_auditoria; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: evento_funcional; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: historico_servidor; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: historico_servidor_revisao; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: importacao_lote; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: importacao_registro; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: incorporacao; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: periodo_ipam; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: pessoa; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: pessoa_origem; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: sincronizacao_estado; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: sincronizacao_lote; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: staging_api; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: vinculo; Type: TABLE DATA; Schema: nucleo; Owner: -
--



--
-- Data for Name: auditoria; Type: TABLE DATA; Schema: seguranca; Owner: -
--



--
-- Data for Name: limite_login; Type: TABLE DATA; Schema: seguranca; Owner: -
--



--
-- Data for Name: sessao; Type: TABLE DATA; Schema: seguranca; Owner: -
--



--
-- Data for Name: usuario; Type: TABLE DATA; Schema: seguranca; Owner: -
--



--
-- Name: auditoria_id_seq; Type: SEQUENCE SET; Schema: seguranca; Owner: -
--

SELECT pg_catalog.setval('seguranca.auditoria_id_seq', 1, false);


--
-- Name: ajuste_campo ajuste_campo_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.ajuste_campo
    ADD CONSTRAINT ajuste_campo_pkey PRIMARY KEY (id);


--
-- Name: aprovacao_modelo aprovacao_modelo_id_tipo_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.aprovacao_modelo
    ADD CONSTRAINT aprovacao_modelo_id_tipo_key UNIQUE (id, tipo);


--
-- Name: aprovacao_modelo aprovacao_modelo_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.aprovacao_modelo
    ADD CONSTRAINT aprovacao_modelo_pkey PRIMARY KEY (id);


--
-- Name: aprovacao_modelo aprovacao_modelo_tipo_regra_versao_id_template_versao_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.aprovacao_modelo
    ADD CONSTRAINT aprovacao_modelo_tipo_regra_versao_id_template_versao_id_key UNIQUE (tipo, regra_versao_id, template_versao_id);


--
-- Name: artefato_pdf artefato_pdf_emissao_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.artefato_pdf
    ADD CONSTRAINT artefato_pdf_emissao_id_key UNIQUE (emissao_id);


--
-- Name: artefato_pdf artefato_pdf_job_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.artefato_pdf
    ADD CONSTRAINT artefato_pdf_job_id_key UNIQUE (job_id);


--
-- Name: artefato_pdf artefato_pdf_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.artefato_pdf
    ADD CONSTRAINT artefato_pdf_pkey PRIMARY KEY (id);


--
-- Name: bloco_texto bloco_texto_codigo_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.bloco_texto
    ADD CONSTRAINT bloco_texto_codigo_key UNIQUE (codigo);


--
-- Name: bloco_texto bloco_texto_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.bloco_texto
    ADD CONSTRAINT bloco_texto_pkey PRIMARY KEY (id);


--
-- Name: bloco_versao bloco_versao_bloco_id_versao_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.bloco_versao
    ADD CONSTRAINT bloco_versao_bloco_id_versao_key UNIQUE (bloco_id, versao);


--
-- Name: bloco_versao bloco_versao_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.bloco_versao
    ADD CONSTRAINT bloco_versao_pkey PRIMARY KEY (id);


--
-- Name: conferencia_dof conferencia_dof_documento_id_revisao_documento_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dof
    ADD CONSTRAINT conferencia_dof_documento_id_revisao_documento_key UNIQUE (documento_id, revisao_documento);


--
-- Name: conferencia_dof conferencia_dof_id_documento_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dof
    ADD CONSTRAINT conferencia_dof_id_documento_id_key UNIQUE (id, documento_id);


--
-- Name: conferencia_dof conferencia_dof_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dof
    ADD CONSTRAINT conferencia_dof_pkey PRIMARY KEY (id);


--
-- Name: conferencia_dtc conferencia_dtc_documento_id_revisao_documento_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dtc
    ADD CONSTRAINT conferencia_dtc_documento_id_revisao_documento_key UNIQUE (documento_id, revisao_documento);


--
-- Name: conferencia_dtc conferencia_dtc_id_documento_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dtc
    ADD CONSTRAINT conferencia_dtc_id_documento_id_key UNIQUE (id, documento_id);


--
-- Name: conferencia_dtc conferencia_dtc_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dtc
    ADD CONSTRAINT conferencia_dtc_pkey PRIMARY KEY (id);


--
-- Name: contexto_exclusao_admin contexto_exclusao_admin_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.contexto_exclusao_admin
    ADD CONSTRAINT contexto_exclusao_admin_pkey PRIMARY KEY (transacao_id, documento_id);


--
-- Name: devolucao_conferido_dof devolucao_conferido_dof_conferencia_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.devolucao_conferido_dof
    ADD CONSTRAINT devolucao_conferido_dof_conferencia_id_key UNIQUE (conferencia_id);


--
-- Name: devolucao_conferido_dof devolucao_conferido_dof_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.devolucao_conferido_dof
    ADD CONSTRAINT devolucao_conferido_dof_pkey PRIMARY KEY (id);


--
-- Name: devolucao_conferido_dtc devolucao_conferido_dtc_conferencia_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.devolucao_conferido_dtc
    ADD CONSTRAINT devolucao_conferido_dtc_conferencia_id_key UNIQUE (conferencia_id);


--
-- Name: devolucao_conferido_dtc devolucao_conferido_dtc_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.devolucao_conferido_dtc
    ADD CONSTRAINT devolucao_conferido_dtc_pkey PRIMARY KEY (id);


--
-- Name: documento_bloco documento_bloco_documento_id_ordem_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_bloco
    ADD CONSTRAINT documento_bloco_documento_id_ordem_key UNIQUE (documento_id, ordem) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: documento_bloco documento_bloco_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_bloco
    ADD CONSTRAINT documento_bloco_pkey PRIMARY KEY (id);


--
-- Name: documento_cargo_comissionado documento_cargo_comissionado_documento_id_ordem_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_cargo_comissionado
    ADD CONSTRAINT documento_cargo_comissionado_documento_id_ordem_key UNIQUE (documento_id, ordem);


--
-- Name: documento_cargo_comissionado documento_cargo_comissionado_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_cargo_comissionado
    ADD CONSTRAINT documento_cargo_comissionado_pkey PRIMARY KEY (id);


--
-- Name: documento_periodo documento_periodo_documento_id_ordem_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_periodo
    ADD CONSTRAINT documento_periodo_documento_id_ordem_key UNIQUE (documento_id, ordem);


--
-- Name: documento_periodo documento_periodo_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_periodo
    ADD CONSTRAINT documento_periodo_pkey PRIMARY KEY (id);


--
-- Name: documento documento_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_pkey PRIMARY KEY (id);


--
-- Name: emissao_aprovacao emissao_aprovacao_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.emissao_aprovacao
    ADD CONSTRAINT emissao_aprovacao_pkey PRIMARY KEY (emissao_id);


--
-- Name: emissao emissao_chave_idempotencia_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.emissao
    ADD CONSTRAINT emissao_chave_idempotencia_key UNIQUE (chave_idempotencia);


--
-- Name: emissao emissao_documento_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.emissao
    ADD CONSTRAINT emissao_documento_id_key UNIQUE (documento_id);


--
-- Name: emissao emissao_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.emissao
    ADD CONSTRAINT emissao_pkey PRIMARY KEY (id);


--
-- Name: emissao emissao_tipo_ano_numero_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.emissao
    ADD CONSTRAINT emissao_tipo_ano_numero_key UNIQUE (tipo, ano, numero);


--
-- Name: encaminhamento_dof encaminhamento_dof_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.encaminhamento_dof
    ADD CONSTRAINT encaminhamento_dof_pkey PRIMARY KEY (id);


--
-- Name: exclusao_documento exclusao_documento_documento_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.exclusao_documento
    ADD CONSTRAINT exclusao_documento_documento_id_key UNIQUE (documento_id);


--
-- Name: exclusao_documento exclusao_documento_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.exclusao_documento
    ADD CONSTRAINT exclusao_documento_pkey PRIMARY KEY (id);


--
-- Name: job_pdf job_pdf_emissao_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.job_pdf
    ADD CONSTRAINT job_pdf_emissao_id_key UNIQUE (emissao_id);


--
-- Name: job_pdf job_pdf_id_emissao_id_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.job_pdf
    ADD CONSTRAINT job_pdf_id_emissao_id_key UNIQUE (id, emissao_id);


--
-- Name: job_pdf job_pdf_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.job_pdf
    ADD CONSTRAINT job_pdf_pkey PRIMARY KEY (id);


--
-- Name: numeracao numeracao_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.numeracao
    ADD CONSTRAINT numeracao_pkey PRIMARY KEY (tipo, ano);


--
-- Name: regra_versao regra_versao_codigo_versao_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.regra_versao
    ADD CONSTRAINT regra_versao_codigo_versao_key UNIQUE (codigo, versao);


--
-- Name: regra_versao regra_versao_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.regra_versao
    ADD CONSTRAINT regra_versao_pkey PRIMARY KEY (id);


--
-- Name: template_versao template_versao_id_tipo_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.template_versao
    ADD CONSTRAINT template_versao_id_tipo_key UNIQUE (id, tipo);


--
-- Name: template_versao template_versao_pkey; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.template_versao
    ADD CONSTRAINT template_versao_pkey PRIMARY KEY (id);


--
-- Name: template_versao template_versao_tipo_versao_key; Type: CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.template_versao
    ADD CONSTRAINT template_versao_tipo_versao_key UNIQUE (tipo, versao);


--
-- Name: auditoria auditoria_pkey; Type: CONSTRAINT; Schema: seguranca; Owner: -
--

ALTER TABLE ONLY seguranca.auditoria
    ADD CONSTRAINT auditoria_pkey PRIMARY KEY (id);


--
-- Name: limite_login limite_login_pkey; Type: CONSTRAINT; Schema: seguranca; Owner: -
--

ALTER TABLE ONLY seguranca.limite_login
    ADD CONSTRAINT limite_login_pkey PRIMARY KEY (escopo, identificador_hash);


--
-- Name: sessao sessao_pkey; Type: CONSTRAINT; Schema: seguranca; Owner: -
--

ALTER TABLE ONLY seguranca.sessao
    ADD CONSTRAINT sessao_pkey PRIMARY KEY (id_hash);


--
-- Name: usuario usuario_matricula_key; Type: CONSTRAINT; Schema: seguranca; Owner: -
--

ALTER TABLE ONLY seguranca.usuario
    ADD CONSTRAINT usuario_matricula_key UNIQUE (matricula);


--
-- Name: usuario usuario_pkey; Type: CONSTRAINT; Schema: seguranca; Owner: -
--

ALTER TABLE ONLY seguranca.usuario
    ADD CONSTRAINT usuario_pkey PRIMARY KEY (id);


--
-- Name: documento_pessoa_tipo; Type: INDEX; Schema: documentos; Owner: -
--

CREATE INDEX documento_pessoa_tipo ON documentos.documento USING btree (pessoa_id, tipo, criado_em DESC);


--
-- Name: documento_tipo_status_autor; Type: INDEX; Schema: documentos; Owner: -
--

CREATE INDEX documento_tipo_status_autor ON documentos.documento USING btree (tipo, status, criado_por, atualizado_em DESC);


--
-- Name: emissao_emitente_data; Type: INDEX; Schema: documentos; Owner: -
--

CREATE INDEX emissao_emitente_data ON documentos.emissao USING btree (emitido_por, emitido_em DESC);


--
-- Name: emissao_tipo_data; Type: INDEX; Schema: documentos; Owner: -
--

CREATE INDEX emissao_tipo_data ON documentos.emissao USING btree (tipo, emitido_em DESC);


--
-- Name: encaminhamento_dof_ativo; Type: INDEX; Schema: documentos; Owner: -
--

CREATE UNIQUE INDEX encaminhamento_dof_ativo ON documentos.encaminhamento_dof USING btree (documento_id) WHERE (recolhido_em IS NULL);


--
-- Name: encaminhamento_dof_destinatario; Type: INDEX; Schema: documentos; Owner: -
--

CREATE INDEX encaminhamento_dof_destinatario ON documentos.encaminhamento_dof USING btree (destinatario_id, documento_id) WHERE (recolhido_em IS NULL);


--
-- Name: exclusao_documento_pendente; Type: INDEX; Schema: documentos; Owner: -
--

CREATE INDEX exclusao_documento_pendente ON documentos.exclusao_documento USING btree (ultima_tentativa_em, solicitado_em) WHERE (status = 'pendente'::text);


--
-- Name: auditoria_pessoa_data; Type: INDEX; Schema: seguranca; Owner: -
--

CREATE INDEX auditoria_pessoa_data ON seguranca.auditoria USING btree (pessoa_id, em);


--
-- Name: auditoria_usuario_data; Type: INDEX; Schema: seguranca; Owner: -
--

CREATE INDEX auditoria_usuario_data ON seguranca.auditoria USING btree (usuario_id, em);


--
-- Name: limite_login_janela; Type: INDEX; Schema: seguranca; Owner: -
--

CREATE INDEX limite_login_janela ON seguranca.limite_login USING btree (janela_inicio);


--
-- Name: sessao_expiracao; Type: INDEX; Schema: seguranca; Owner: -
--

CREATE INDEX sessao_expiracao ON seguranca.sessao USING btree (expira_em);


--
-- Name: usuario_matricula_normalizada; Type: INDEX; Schema: seguranca; Owner: -
--

CREATE UNIQUE INDEX usuario_matricula_normalizada ON seguranca.usuario USING btree (upper(btrim(matricula)));


--
-- Name: ajuste_campo ajuste_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER ajuste_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.ajuste_campo FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: ajuste_campo ajuste_imutavel; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER ajuste_imutavel BEFORE DELETE OR UPDATE ON documentos.ajuste_campo FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_mutacao_documento();


--
-- Name: ajuste_campo ajuste_rascunho; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER ajuste_rascunho BEFORE INSERT ON documentos.ajuste_campo FOR EACH ROW EXECUTE FUNCTION documentos.validar_filho();


--
-- Name: ajuste_campo ajuste_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER ajuste_sem_truncar BEFORE TRUNCATE ON documentos.ajuste_campo FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: aprovacao_modelo aprovacao_modelo_imutavel; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER aprovacao_modelo_imutavel BEFORE DELETE OR UPDATE ON documentos.aprovacao_modelo FOR EACH ROW EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: aprovacao_modelo aprovacao_modelo_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER aprovacao_modelo_sem_truncar BEFORE TRUNCATE ON documentos.aprovacao_modelo FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: artefato_pdf artefato_pdf_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER artefato_pdf_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.artefato_pdf FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: documento_bloco bloco_encaminhado; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER bloco_encaminhado BEFORE INSERT OR DELETE OR UPDATE ON documentos.documento_bloco FOR EACH ROW EXECUTE FUNCTION documentos.proteger_filho_encaminhado();


--
-- Name: documento_bloco bloco_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER bloco_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.documento_bloco FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: documento_bloco bloco_rascunho; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER bloco_rascunho BEFORE INSERT OR DELETE OR UPDATE ON documentos.documento_bloco FOR EACH ROW EXECUTE FUNCTION documentos.validar_filho();


--
-- Name: bloco_versao bloco_versao_imutavel; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER bloco_versao_imutavel BEFORE DELETE OR UPDATE ON documentos.bloco_versao FOR EACH ROW EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: bloco_versao bloco_versao_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER bloco_versao_sem_truncar BEFORE TRUNCATE ON documentos.bloco_versao FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: documento_cargo_comissionado cargo_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER cargo_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.documento_cargo_comissionado FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: documento_cargo_comissionado cargo_rascunho; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER cargo_rascunho BEFORE INSERT OR DELETE OR UPDATE ON documentos.documento_cargo_comissionado FOR EACH ROW EXECUTE FUNCTION documentos.validar_filho();


--
-- Name: conferencia_dof conferencia_dof_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER conferencia_dof_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.conferencia_dof FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: conferencia_dof conferencia_dof_sem_mutacao; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER conferencia_dof_sem_mutacao BEFORE DELETE OR UPDATE ON documentos.conferencia_dof FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_mutacao_documento();


--
-- Name: conferencia_dof conferencia_dof_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER conferencia_dof_sem_truncar BEFORE TRUNCATE ON documentos.conferencia_dof FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: conferencia_dof conferencia_dof_valida; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER conferencia_dof_valida BEFORE INSERT ON documentos.conferencia_dof FOR EACH ROW EXECUTE FUNCTION documentos.validar_conferencia_dof();


--
-- Name: conferencia_dtc conferencia_dtc_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER conferencia_dtc_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.conferencia_dtc FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: conferencia_dtc conferencia_dtc_sem_mutacao; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER conferencia_dtc_sem_mutacao BEFORE DELETE OR UPDATE ON documentos.conferencia_dtc FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_mutacao_documento();


--
-- Name: conferencia_dtc conferencia_dtc_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER conferencia_dtc_sem_truncar BEFORE TRUNCATE ON documentos.conferencia_dtc FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: conferencia_dtc conferencia_dtc_valida; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER conferencia_dtc_valida BEFORE INSERT ON documentos.conferencia_dtc FOR EACH ROW EXECUTE FUNCTION documentos.validar_conferencia_dtc();


--
-- Name: documento confirmacao_inicio_protegida; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER confirmacao_inicio_protegida BEFORE UPDATE ON documentos.documento FOR EACH ROW EXECUTE FUNCTION documentos.proteger_confirmacao_inicio();


--
-- Name: documento conteudo_encaminhado; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER conteudo_encaminhado BEFORE UPDATE ON documentos.documento FOR EACH ROW EXECUTE FUNCTION documentos.proteger_conteudo_encaminhado();


--
-- Name: devolucao_conferido_dof devolucao_conferido_dof_sem_mutacao; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER devolucao_conferido_dof_sem_mutacao BEFORE DELETE OR UPDATE ON documentos.devolucao_conferido_dof FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_mutacao_documento();


--
-- Name: devolucao_conferido_dof devolucao_conferido_dof_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER devolucao_conferido_dof_sem_truncar BEFORE TRUNCATE ON documentos.devolucao_conferido_dof FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: devolucao_conferido_dof devolucao_conferido_dof_valida; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER devolucao_conferido_dof_valida BEFORE INSERT ON documentos.devolucao_conferido_dof FOR EACH ROW EXECUTE FUNCTION documentos.validar_devolucao_conferido_dof();


--
-- Name: devolucao_conferido_dtc devolucao_conferido_dtc_sem_mutacao; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER devolucao_conferido_dtc_sem_mutacao BEFORE DELETE OR UPDATE ON documentos.devolucao_conferido_dtc FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_mutacao_documento();


--
-- Name: devolucao_conferido_dtc devolucao_conferido_dtc_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER devolucao_conferido_dtc_sem_truncar BEFORE TRUNCATE ON documentos.devolucao_conferido_dtc FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: devolucao_conferido_dtc devolucao_conferido_dtc_valida; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER devolucao_conferido_dtc_valida BEFORE INSERT ON documentos.devolucao_conferido_dtc FOR EACH ROW EXECUTE FUNCTION documentos.validar_devolucao_conferido_dtc();


--
-- Name: devolucao_conferido_dof devolucao_dof_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER devolucao_dof_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.devolucao_conferido_dof FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: devolucao_conferido_dtc devolucao_dtc_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER devolucao_dtc_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.devolucao_conferido_dtc FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: documento documento_conferencia_dof; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER documento_conferencia_dof BEFORE UPDATE ON documentos.documento FOR EACH ROW EXECUTE FUNCTION documentos.exigir_evento_conferencia_dof();


--
-- Name: documento documento_conferencia_dtc; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER documento_conferencia_dtc BEFORE UPDATE ON documentos.documento FOR EACH ROW EXECUTE FUNCTION documentos.exigir_evento_conferencia_dtc();


--
-- Name: documento documento_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER documento_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.documento FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: documento documento_transicoes; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER documento_transicoes BEFORE INSERT OR UPDATE ON documentos.documento FOR EACH ROW EXECUTE FUNCTION documentos.validar_documento();


--
-- Name: emissao_aprovacao emissao_aprovacao_imutavel; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER emissao_aprovacao_imutavel BEFORE DELETE OR UPDATE ON documentos.emissao_aprovacao FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_mutacao_documento();


--
-- Name: emissao_aprovacao emissao_aprovacao_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER emissao_aprovacao_sem_truncar BEFORE TRUNCATE ON documentos.emissao_aprovacao FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: emissao_aprovacao emissao_aprovacao_valida; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER emissao_aprovacao_valida BEFORE INSERT ON documentos.emissao_aprovacao FOR EACH ROW EXECUTE FUNCTION documentos.validar_emissao_aprovacao();


--
-- Name: emissao emissao_documento; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER emissao_documento BEFORE INSERT ON documentos.emissao FOR EACH ROW EXECUTE FUNCTION documentos.validar_emissao();


--
-- Name: emissao emissao_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER emissao_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.emissao FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: emissao emissao_imutavel; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER emissao_imutavel BEFORE DELETE OR UPDATE ON documentos.emissao FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_mutacao_documento();


--
-- Name: emissao emissao_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER emissao_sem_truncar BEFORE TRUNCATE ON documentos.emissao FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: encaminhamento_dof encaminhamento_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER encaminhamento_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.encaminhamento_dof FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: encaminhamento_dof encaminhamento_sem_apagar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER encaminhamento_sem_apagar BEFORE DELETE ON documentos.encaminhamento_dof FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_mutacao_documento();


--
-- Name: encaminhamento_dof encaminhamento_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER encaminhamento_sem_truncar BEFORE TRUNCATE ON documentos.encaminhamento_dof FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: encaminhamento_dof encaminhamento_valido; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER encaminhamento_valido BEFORE INSERT OR UPDATE ON documentos.encaminhamento_dof FOR EACH ROW EXECUTE FUNCTION documentos.validar_encaminhamento_dof();


--
-- Name: encaminhamento_dof exigir_destinatario_coordenador; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER exigir_destinatario_coordenador BEFORE INSERT ON documentos.encaminhamento_dof FOR EACH ROW EXECUTE FUNCTION documentos.exigir_destinatario_coordenador();


--
-- Name: job_pdf job_pdf_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER job_pdf_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.job_pdf FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: documento_periodo periodo_dof_sem_remocao; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER periodo_dof_sem_remocao BEFORE DELETE ON documentos.documento_periodo FOR EACH ROW EXECUTE FUNCTION documentos.restringir_remocao_periodo_dof();


--
-- Name: documento_periodo periodo_encaminhado; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER periodo_encaminhado BEFORE INSERT OR DELETE OR UPDATE ON documentos.documento_periodo FOR EACH ROW EXECUTE FUNCTION documentos.proteger_filho_encaminhado();


--
-- Name: documento_periodo periodo_exclusao_pendente; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER periodo_exclusao_pendente BEFORE INSERT OR DELETE OR UPDATE ON documentos.documento_periodo FOR EACH ROW EXECUTE FUNCTION documentos.bloquear_documento_em_exclusao();


--
-- Name: documento_periodo periodo_rascunho; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER periodo_rascunho BEFORE INSERT OR DELETE OR UPDATE ON documentos.documento_periodo FOR EACH ROW EXECUTE FUNCTION documentos.validar_filho();


--
-- Name: documento processo_conferido; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER processo_conferido BEFORE UPDATE ON documentos.documento FOR EACH ROW EXECUTE FUNCTION documentos.proteger_processo_cifrado();


--
-- Name: regra_versao regra_versao_imutavel; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER regra_versao_imutavel BEFORE DELETE OR UPDATE ON documentos.regra_versao FOR EACH ROW EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: regra_versao regra_versao_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER regra_versao_sem_truncar BEFORE TRUNCATE ON documentos.regra_versao FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: template_versao template_versao_imutavel; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER template_versao_imutavel BEFORE DELETE OR UPDATE ON documentos.template_versao FOR EACH ROW EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: template_versao template_versao_sem_truncar; Type: TRIGGER; Schema: documentos; Owner: -
--

CREATE TRIGGER template_versao_sem_truncar BEFORE TRUNCATE ON documentos.template_versao FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: auditoria auditoria_imutavel; Type: TRIGGER; Schema: seguranca; Owner: -
--

CREATE TRIGGER auditoria_imutavel BEFORE DELETE OR UPDATE ON seguranca.auditoria FOR EACH ROW EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: auditoria auditoria_sem_truncar; Type: TRIGGER; Schema: seguranca; Owner: -
--

CREATE TRIGGER auditoria_sem_truncar BEFORE TRUNCATE ON seguranca.auditoria FOR EACH STATEMENT EXECUTE FUNCTION seguranca.bloquear_mutacao();


--
-- Name: ajuste_campo ajuste_campo_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.ajuste_campo
    ADD CONSTRAINT ajuste_campo_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES documentos.documento(id);


--
-- Name: ajuste_campo ajuste_campo_usuario_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.ajuste_campo
    ADD CONSTRAINT ajuste_campo_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES seguranca.usuario(id);


--
-- Name: aprovacao_modelo aprovacao_modelo_regra_versao_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.aprovacao_modelo
    ADD CONSTRAINT aprovacao_modelo_regra_versao_id_fkey FOREIGN KEY (regra_versao_id) REFERENCES documentos.regra_versao(id);


--
-- Name: aprovacao_modelo aprovacao_modelo_template_versao_id_tipo_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.aprovacao_modelo
    ADD CONSTRAINT aprovacao_modelo_template_versao_id_tipo_fkey FOREIGN KEY (template_versao_id, tipo) REFERENCES documentos.template_versao(id, tipo);


--
-- Name: artefato_pdf artefato_pdf_emissao_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.artefato_pdf
    ADD CONSTRAINT artefato_pdf_emissao_id_fkey FOREIGN KEY (emissao_id) REFERENCES documentos.emissao(id);


--
-- Name: artefato_pdf artefato_pdf_job_id_emissao_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.artefato_pdf
    ADD CONSTRAINT artefato_pdf_job_id_emissao_id_fkey FOREIGN KEY (job_id, emissao_id) REFERENCES documentos.job_pdf(id, emissao_id);


--
-- Name: bloco_versao bloco_versao_bloco_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.bloco_versao
    ADD CONSTRAINT bloco_versao_bloco_id_fkey FOREIGN KEY (bloco_id) REFERENCES documentos.bloco_texto(id);


--
-- Name: conferencia_dof conferencia_dof_conferido_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dof
    ADD CONSTRAINT conferencia_dof_conferido_por_fkey FOREIGN KEY (conferido_por) REFERENCES seguranca.usuario(id);


--
-- Name: conferencia_dof conferencia_dof_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dof
    ADD CONSTRAINT conferencia_dof_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES documentos.documento(id);


--
-- Name: conferencia_dtc conferencia_dtc_conferido_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dtc
    ADD CONSTRAINT conferencia_dtc_conferido_por_fkey FOREIGN KEY (conferido_por) REFERENCES seguranca.usuario(id);


--
-- Name: conferencia_dtc conferencia_dtc_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.conferencia_dtc
    ADD CONSTRAINT conferencia_dtc_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES documentos.documento(id);


--
-- Name: devolucao_conferido_dof devolucao_conferido_dof_conferencia_id_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.devolucao_conferido_dof
    ADD CONSTRAINT devolucao_conferido_dof_conferencia_id_documento_id_fkey FOREIGN KEY (conferencia_id, documento_id) REFERENCES documentos.conferencia_dof(id, documento_id);


--
-- Name: devolucao_conferido_dof devolucao_conferido_dof_devolvido_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.devolucao_conferido_dof
    ADD CONSTRAINT devolucao_conferido_dof_devolvido_por_fkey FOREIGN KEY (devolvido_por) REFERENCES seguranca.usuario(id);


--
-- Name: devolucao_conferido_dtc devolucao_conferido_dtc_conferencia_id_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.devolucao_conferido_dtc
    ADD CONSTRAINT devolucao_conferido_dtc_conferencia_id_documento_id_fkey FOREIGN KEY (conferencia_id, documento_id) REFERENCES documentos.conferencia_dtc(id, documento_id);


--
-- Name: devolucao_conferido_dtc devolucao_conferido_dtc_devolvido_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.devolucao_conferido_dtc
    ADD CONSTRAINT devolucao_conferido_dtc_devolvido_por_fkey FOREIGN KEY (devolvido_por) REFERENCES seguranca.usuario(id);


--
-- Name: documento documento_atualizado_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_atualizado_por_fkey FOREIGN KEY (atualizado_por) REFERENCES seguranca.usuario(id);


--
-- Name: documento_bloco documento_bloco_bloco_versao_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_bloco
    ADD CONSTRAINT documento_bloco_bloco_versao_id_fkey FOREIGN KEY (bloco_versao_id) REFERENCES documentos.bloco_versao(id);


--
-- Name: documento_bloco documento_bloco_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_bloco
    ADD CONSTRAINT documento_bloco_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES documentos.documento(id);


--
-- Name: documento documento_cancelado_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_cancelado_por_fkey FOREIGN KEY (cancelado_por) REFERENCES seguranca.usuario(id);


--
-- Name: documento_cargo_comissionado documento_cargo_comissionado_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_cargo_comissionado
    ADD CONSTRAINT documento_cargo_comissionado_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES documentos.documento(id);


--
-- Name: documento documento_conferido_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_conferido_por_fkey FOREIGN KEY (conferido_por) REFERENCES seguranca.usuario(id);


--
-- Name: documento documento_criado_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES seguranca.usuario(id);


--
-- Name: documento_periodo documento_periodo_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento_periodo
    ADD CONSTRAINT documento_periodo_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES documentos.documento(id);


--
-- Name: documento documento_pessoa_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_pessoa_id_fkey FOREIGN KEY (pessoa_id) REFERENCES nucleo.pessoa(id);


--
-- Name: documento documento_regra_versao_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_regra_versao_id_fkey FOREIGN KEY (regra_versao_id) REFERENCES documentos.regra_versao(id);


--
-- Name: documento documento_substitui_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_substitui_id_fkey FOREIGN KEY (substitui_id) REFERENCES documentos.documento(id);


--
-- Name: documento documento_template_versao_id_tipo_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_template_versao_id_tipo_fkey FOREIGN KEY (template_versao_id, tipo) REFERENCES documentos.template_versao(id, tipo);


--
-- Name: documento documento_vinculo_id_pessoa_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.documento
    ADD CONSTRAINT documento_vinculo_id_pessoa_id_fkey FOREIGN KEY (vinculo_id, pessoa_id) REFERENCES nucleo.vinculo(id, pessoa_id);


--
-- Name: emissao_aprovacao emissao_aprovacao_aprovacao_id_tipo_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.emissao_aprovacao
    ADD CONSTRAINT emissao_aprovacao_aprovacao_id_tipo_fkey FOREIGN KEY (aprovacao_id, tipo) REFERENCES documentos.aprovacao_modelo(id, tipo);


--
-- Name: emissao_aprovacao emissao_aprovacao_emissao_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.emissao_aprovacao
    ADD CONSTRAINT emissao_aprovacao_emissao_id_fkey FOREIGN KEY (emissao_id) REFERENCES documentos.emissao(id);


--
-- Name: emissao emissao_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.emissao
    ADD CONSTRAINT emissao_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES documentos.documento(id);


--
-- Name: emissao emissao_emitido_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.emissao
    ADD CONSTRAINT emissao_emitido_por_fkey FOREIGN KEY (emitido_por) REFERENCES seguranca.usuario(id);


--
-- Name: encaminhamento_dof encaminhamento_dof_destinatario_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.encaminhamento_dof
    ADD CONSTRAINT encaminhamento_dof_destinatario_id_fkey FOREIGN KEY (destinatario_id) REFERENCES seguranca.usuario(id);


--
-- Name: encaminhamento_dof encaminhamento_dof_documento_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.encaminhamento_dof
    ADD CONSTRAINT encaminhamento_dof_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES documentos.documento(id);


--
-- Name: encaminhamento_dof encaminhamento_dof_encaminhado_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.encaminhamento_dof
    ADD CONSTRAINT encaminhamento_dof_encaminhado_por_fkey FOREIGN KEY (encaminhado_por) REFERENCES seguranca.usuario(id);


--
-- Name: encaminhamento_dof encaminhamento_dof_recolhido_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.encaminhamento_dof
    ADD CONSTRAINT encaminhamento_dof_recolhido_por_fkey FOREIGN KEY (recolhido_por) REFERENCES seguranca.usuario(id);


--
-- Name: exclusao_documento exclusao_documento_solicitado_por_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.exclusao_documento
    ADD CONSTRAINT exclusao_documento_solicitado_por_fkey FOREIGN KEY (solicitado_por) REFERENCES seguranca.usuario(id);


--
-- Name: job_pdf job_pdf_emissao_id_fkey; Type: FK CONSTRAINT; Schema: documentos; Owner: -
--

ALTER TABLE ONLY documentos.job_pdf
    ADD CONSTRAINT job_pdf_emissao_id_fkey FOREIGN KEY (emissao_id) REFERENCES documentos.emissao(id);


--
-- Name: auditoria auditoria_pessoa_id_fkey; Type: FK CONSTRAINT; Schema: seguranca; Owner: -
--

ALTER TABLE ONLY seguranca.auditoria
    ADD CONSTRAINT auditoria_pessoa_id_fkey FOREIGN KEY (pessoa_id) REFERENCES nucleo.pessoa(id);


--
-- Name: auditoria auditoria_usuario_id_fkey; Type: FK CONSTRAINT; Schema: seguranca; Owner: -
--

ALTER TABLE ONLY seguranca.auditoria
    ADD CONSTRAINT auditoria_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES seguranca.usuario(id);


--
-- Name: sessao sessao_usuario_id_fkey; Type: FK CONSTRAINT; Schema: seguranca; Owner: -
--

ALTER TABLE ONLY seguranca.sessao
    ADD CONSTRAINT sessao_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES seguranca.usuario(id);


--
-- Name: SCHEMA documentos; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA documentos TO {{PAPEL_APLICATIVO}};


--
-- Name: SCHEMA extensoes; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA extensoes TO {{PAPEL_APLICATIVO}};


--
-- Name: SCHEMA nucleo; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA nucleo TO {{PAPEL_APLICATIVO}};


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

REVOKE USAGE ON SCHEMA public FROM PUBLIC;


--
-- Name: SCHEMA seguranca; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA seguranca TO {{PAPEL_APLICATIVO}};


--
-- Name: FUNCTION bloquear_documento_em_exclusao(); Type: ACL; Schema: documentos; Owner: -
--

REVOKE ALL ON FUNCTION documentos.bloquear_documento_em_exclusao() FROM PUBLIC;


--
-- Name: FUNCTION bloquear_mutacao_documento(); Type: ACL; Schema: documentos; Owner: -
--

REVOKE ALL ON FUNCTION documentos.bloquear_mutacao_documento() FROM PUBLIC;


--
-- Name: FUNCTION consultar_exclusao_admin(p_solicitacao uuid); Type: ACL; Schema: documentos; Owner: -
--

REVOKE ALL ON FUNCTION documentos.consultar_exclusao_admin(p_solicitacao uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION documentos.consultar_exclusao_admin(p_solicitacao uuid) TO {{PAPEL_APLICATIVO}};


--
-- Name: FUNCTION exclusao_admin_autorizada(p_documento uuid); Type: ACL; Schema: documentos; Owner: -
--

REVOKE ALL ON FUNCTION documentos.exclusao_admin_autorizada(p_documento uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION documentos.exclusao_admin_autorizada(p_documento uuid) TO {{PAPEL_APLICATIVO}};


--
-- Name: FUNCTION finalizar_exclusao_documento_admin(p_solicitacao uuid, p_pdf_removido boolean); Type: ACL; Schema: documentos; Owner: -
--

REVOKE ALL ON FUNCTION documentos.finalizar_exclusao_documento_admin(p_solicitacao uuid, p_pdf_removido boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION documentos.finalizar_exclusao_documento_admin(p_solicitacao uuid, p_pdf_removido boolean) TO {{PAPEL_APLICATIVO}};


--
-- Name: FUNCTION listar_exclusoes_pendentes_admin(p_limite integer); Type: ACL; Schema: documentos; Owner: -
--

REVOKE ALL ON FUNCTION documentos.listar_exclusoes_pendentes_admin(p_limite integer) FROM PUBLIC;
GRANT ALL ON FUNCTION documentos.listar_exclusoes_pendentes_admin(p_limite integer) TO {{PAPEL_APLICATIVO}};


--
-- Name: FUNCTION registrar_falha_exclusao_documento_admin(p_solicitacao uuid); Type: ACL; Schema: documentos; Owner: -
--

REVOKE ALL ON FUNCTION documentos.registrar_falha_exclusao_documento_admin(p_solicitacao uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION documentos.registrar_falha_exclusao_documento_admin(p_solicitacao uuid) TO {{PAPEL_APLICATIVO}};


--
-- Name: FUNCTION reservar_exclusao_pendente_admin(p_solicitacao uuid); Type: ACL; Schema: documentos; Owner: -
--

REVOKE ALL ON FUNCTION documentos.reservar_exclusao_pendente_admin(p_solicitacao uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION documentos.reservar_exclusao_pendente_admin(p_solicitacao uuid) TO {{PAPEL_APLICATIVO}};


--
-- Name: FUNCTION solicitar_exclusao_documento_admin(p_documento uuid, p_ator uuid, p_revisao integer, p_motivo text, p_confirmacao text); Type: ACL; Schema: documentos; Owner: -
--

REVOKE ALL ON FUNCTION documentos.solicitar_exclusao_documento_admin(p_documento uuid, p_ator uuid, p_revisao integer, p_motivo text, p_confirmacao text) FROM PUBLIC;
GRANT ALL ON FUNCTION documentos.solicitar_exclusao_documento_admin(p_documento uuid, p_ator uuid, p_revisao integer, p_motivo text, p_confirmacao text) TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE ajuste_campo; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.ajuste_campo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN ajuste_campo.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.ajuste_campo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN ajuste_campo.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.ajuste_campo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN ajuste_campo.campo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(campo) ON TABLE documentos.ajuste_campo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN ajuste_campo.valor_original_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(valor_original_cifrado) ON TABLE documentos.ajuste_campo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN ajuste_campo.valor_novo_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(valor_novo_cifrado) ON TABLE documentos.ajuste_campo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN ajuste_campo.motivo_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(motivo_cifrado) ON TABLE documentos.ajuste_campo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN ajuste_campo.usuario_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(usuario_id) ON TABLE documentos.ajuste_campo TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE aprovacao_modelo; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.aprovacao_modelo TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE artefato_pdf; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.artefato_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN artefato_pdf.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.artefato_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN artefato_pdf.emissao_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(emissao_id) ON TABLE documentos.artefato_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN artefato_pdf.job_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(job_id) ON TABLE documentos.artefato_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN artefato_pdf.caminho_relativo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(caminho_relativo) ON TABLE documentos.artefato_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN artefato_pdf.sha256; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(sha256) ON TABLE documentos.artefato_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE bloco_texto; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.bloco_texto TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE bloco_versao; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.bloco_versao TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE conferencia_dof; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.conferencia_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dof.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.conferencia_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dof.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.conferencia_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dof.revisao_documento; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(revisao_documento) ON TABLE documentos.conferencia_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dof.revisao_pessoa; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(revisao_pessoa) ON TABLE documentos.conferencia_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dof.revisao_vinculo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(revisao_vinculo) ON TABLE documentos.conferencia_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dof.conferido_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(conferido_por) ON TABLE documentos.conferencia_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dof.avisos; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(avisos) ON TABLE documentos.conferencia_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE conferencia_dtc; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.conferencia_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dtc.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.conferencia_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dtc.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.conferencia_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dtc.revisao_documento; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(revisao_documento) ON TABLE documentos.conferencia_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dtc.revisao_pessoa; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(revisao_pessoa) ON TABLE documentos.conferencia_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dtc.revisao_vinculo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(revisao_vinculo) ON TABLE documentos.conferencia_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dtc.conferido_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(conferido_por) ON TABLE documentos.conferencia_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN conferencia_dtc.avisos; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(avisos) ON TABLE documentos.conferencia_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE devolucao_conferido_dof; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.devolucao_conferido_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dof.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.devolucao_conferido_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dof.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.devolucao_conferido_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dof.conferencia_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(conferencia_id) ON TABLE documentos.devolucao_conferido_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dof.devolvido_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(devolvido_por) ON TABLE documentos.devolucao_conferido_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dof.motivo_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(motivo_cifrado) ON TABLE documentos.devolucao_conferido_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE devolucao_conferido_dtc; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.devolucao_conferido_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dtc.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.devolucao_conferido_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dtc.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.devolucao_conferido_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dtc.conferencia_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(conferencia_id) ON TABLE documentos.devolucao_conferido_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dtc.devolvido_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(devolvido_por) ON TABLE documentos.devolucao_conferido_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN devolucao_conferido_dtc.motivo_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(motivo_cifrado) ON TABLE documentos.devolucao_conferido_dtc TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE documento; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.tipo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(tipo) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.pessoa_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(pessoa_id) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.vinculo_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(vinculo_id) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.status; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(status) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.entrada_cifrada; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(entrada_cifrada),UPDATE(entrada_cifrada) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.resultado_calculo_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(resultado_calculo_cifrado),UPDATE(resultado_calculo_cifrado) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.template_versao_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(template_versao_id) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.regra_versao_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(regra_versao_id) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.substitui_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(substitui_id) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.criado_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(criado_por) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.atualizado_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(atualizado_por),UPDATE(atualizado_por) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.atualizado_em; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(atualizado_em) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.conferido_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(conferido_por) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.conferido_em; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(conferido_em) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.cancelado_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(cancelado_por) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.cancelado_em; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(cancelado_em) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.motivo_cancelamento_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(motivo_cancelamento_cifrado) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.revisao; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(revisao) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.processo_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(processo_cifrado) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento.confirmacao_inicio_cifrada; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(confirmacao_inicio_cifrada) ON TABLE documentos.documento TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE documento_bloco; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.documento_bloco TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_bloco.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.documento_bloco TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_bloco.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.documento_bloco TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_bloco.bloco_versao_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(bloco_versao_id) ON TABLE documentos.documento_bloco TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_bloco.ordem; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(ordem),UPDATE(ordem) ON TABLE documentos.documento_bloco TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_bloco.ativo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(ativo),UPDATE(ativo) ON TABLE documentos.documento_bloco TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_bloco.texto_final_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(texto_final_cifrado),UPDATE(texto_final_cifrado) ON TABLE documentos.documento_bloco TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE documento_cargo_comissionado; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT,DELETE ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.ordem; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(ordem) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.cargo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(cargo) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.decreto_nomeacao; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(decreto_nomeacao) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.publicacao_nomeacao; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(publicacao_nomeacao) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.data_entrada_exercicio; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(data_entrada_exercicio) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.decreto_exoneracao; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(decreto_exoneracao) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.publicacao_exoneracao; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(publicacao_exoneracao) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_cargo_comissionado.data_encerramento; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(data_encerramento) ON TABLE documentos.documento_cargo_comissionado TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE documento_periodo; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT,DELETE ON TABLE documentos.documento_periodo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_periodo.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.documento_periodo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_periodo.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.documento_periodo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_periodo.ordem; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(ordem) ON TABLE documentos.documento_periodo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_periodo.inicio; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(inicio),UPDATE(inicio) ON TABLE documentos.documento_periodo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_periodo.fim; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(fim),UPDATE(fim) ON TABLE documentos.documento_periodo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_periodo.cargo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(cargo) ON TABLE documentos.documento_periodo TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN documento_periodo.categoria; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(categoria) ON TABLE documentos.documento_periodo TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE emissao; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao.tipo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(tipo) ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao.ano; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(ano) ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao.numero; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(numero) ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao.numero_formatado; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(numero_formatado) ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao.chave_idempotencia; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(chave_idempotencia) ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao.snapshot_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(snapshot_cifrado) ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao.emitido_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(emitido_por) ON TABLE documentos.emissao TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE emissao_aprovacao; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.emissao_aprovacao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao_aprovacao.emissao_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(emissao_id) ON TABLE documentos.emissao_aprovacao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao_aprovacao.aprovacao_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(aprovacao_id) ON TABLE documentos.emissao_aprovacao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN emissao_aprovacao.tipo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(tipo) ON TABLE documentos.emissao_aprovacao TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE encaminhamento_dof; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.encaminhamento_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN encaminhamento_dof.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.encaminhamento_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN encaminhamento_dof.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(documento_id) ON TABLE documentos.encaminhamento_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN encaminhamento_dof.encaminhado_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(encaminhado_por) ON TABLE documentos.encaminhamento_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN encaminhamento_dof.destinatario_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(destinatario_id) ON TABLE documentos.encaminhamento_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN encaminhamento_dof.recolhido_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(recolhido_por) ON TABLE documentos.encaminhamento_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN encaminhamento_dof.recolhido_em; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(recolhido_em) ON TABLE documentos.encaminhamento_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN encaminhamento_dof.motivo_cifrado; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(motivo_cifrado) ON TABLE documentos.encaminhamento_dof TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(id) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.documento_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(documento_id) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.solicitado_por; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(solicitado_por) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.solicitado_em; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(solicitado_em) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.numero_formatado; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(numero_formatado) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.artefato_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(artefato_id) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.sha256_pdf; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(sha256_pdf) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.status; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(status) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.tentativas; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(tentativas) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN exclusao_documento.ultima_tentativa_em; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT(ultima_tentativa_em) ON TABLE documentos.exclusao_documento TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE job_pdf; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.job_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN job_pdf.id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(id) ON TABLE documentos.job_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN job_pdf.emissao_id; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(emissao_id) ON TABLE documentos.job_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN job_pdf.status; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(status),UPDATE(status) ON TABLE documentos.job_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN job_pdf.tentativas; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(tentativas) ON TABLE documentos.job_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN job_pdf.erro_sanitizado; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(erro_sanitizado) ON TABLE documentos.job_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN job_pdf.posse; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(posse) ON TABLE documentos.job_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN job_pdf.posse_expira_em; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(posse_expira_em) ON TABLE documentos.job_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN job_pdf.atualizado_em; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(atualizado_em) ON TABLE documentos.job_pdf TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE numeracao; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.numeracao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN numeracao.tipo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(tipo) ON TABLE documentos.numeracao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN numeracao.ano; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(ano) ON TABLE documentos.numeracao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN numeracao.ultimo_numero; Type: ACL; Schema: documentos; Owner: -
--

GRANT UPDATE(ultimo_numero) ON TABLE documentos.numeracao TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN numeracao.sufixo; Type: ACL; Schema: documentos; Owner: -
--

GRANT INSERT(sufixo) ON TABLE documentos.numeracao TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE regra_versao; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.regra_versao TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE template_versao; Type: ACL; Schema: documentos; Owner: -
--

GRANT SELECT ON TABLE documentos.template_versao TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE auditoria; Type: ACL; Schema: seguranca; Owner: -
--

GRANT SELECT,INSERT ON TABLE seguranca.auditoria TO {{PAPEL_APLICATIVO}};


--
-- Name: SEQUENCE auditoria_id_seq; Type: ACL; Schema: seguranca; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE seguranca.auditoria_id_seq TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE limite_login; Type: ACL; Schema: seguranca; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE seguranca.limite_login TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE sessao; Type: ACL; Schema: seguranca; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE seguranca.sessao TO {{PAPEL_APLICATIVO}};


--
-- Name: TABLE usuario; Type: ACL; Schema: seguranca; Owner: -
--

GRANT SELECT ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.id; Type: ACL; Schema: seguranca; Owner: -
--

GRANT INSERT(id) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.matricula; Type: ACL; Schema: seguranca; Owner: -
--

GRANT INSERT(matricula) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.nome; Type: ACL; Schema: seguranca; Owner: -
--

GRANT INSERT(nome),UPDATE(nome) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.email; Type: ACL; Schema: seguranca; Owner: -
--

GRANT INSERT(email),UPDATE(email) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.senha_hash; Type: ACL; Schema: seguranca; Owner: -
--

GRANT INSERT(senha_hash),UPDATE(senha_hash) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.papel; Type: ACL; Schema: seguranca; Owner: -
--

GRANT INSERT(papel),UPDATE(papel) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.ativo; Type: ACL; Schema: seguranca; Owner: -
--

GRANT INSERT(ativo),UPDATE(ativo) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.tentativas_falhas; Type: ACL; Schema: seguranca; Owner: -
--

GRANT UPDATE(tentativas_falhas) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.bloqueado_ate; Type: ACL; Schema: seguranca; Owner: -
--

GRANT UPDATE(bloqueado_ate) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.troca_senha_obrigatoria; Type: ACL; Schema: seguranca; Owner: -
--

GRANT INSERT(troca_senha_obrigatoria),UPDATE(troca_senha_obrigatoria) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- Name: COLUMN usuario.ultimo_login; Type: ACL; Schema: seguranca; Owner: -
--

GRANT UPDATE(ultimo_login) ON TABLE seguranca.usuario TO {{PAPEL_APLICATIVO}};


--
-- PostgreSQL database dump complete
--

--
-- ACL explícita somente do proprietário (equivale ao REVOKE da migração 017).
--

REVOKE ALL ON TABLE documentos.exclusao_documento FROM PUBLIC;
REVOKE ALL ON TABLE documentos.contexto_exclusao_admin FROM PUBLIC;

--
-- Modelo de dados alvo: chaves estrangeiras, índices, gatilhos e permissões
-- (spec 000-baseline). Fica no fim porque depende das chaves de seguranca.usuario.
--

ALTER TABLE ONLY importacao.carga
    ADD CONSTRAINT carga_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES seguranca.usuario(id);

ALTER TABLE ONLY nucleo.pessoa
    ADD CONSTRAINT pessoa_carga_id_fkey FOREIGN KEY (carga_id) REFERENCES importacao.carga(id);

ALTER TABLE ONLY nucleo.matricula
    ADD CONSTRAINT matricula_pessoa_id_fkey FOREIGN KEY (pessoa_id) REFERENCES nucleo.pessoa(id);
ALTER TABLE ONLY nucleo.matricula
    ADD CONSTRAINT matricula_carga_id_fkey FOREIGN KEY (carga_id) REFERENCES importacao.carga(id);

ALTER TABLE ONLY nucleo.vinculo
    ADD CONSTRAINT vinculo_matricula_pessoa_id_fkey FOREIGN KEY (matricula, pessoa_id) REFERENCES nucleo.matricula(matricula, pessoa_id) ON UPDATE CASCADE;
ALTER TABLE ONLY nucleo.vinculo
    ADD CONSTRAINT vinculo_carga_id_fkey FOREIGN KEY (carga_id) REFERENCES importacao.carga(id);

ALTER TABLE ONLY nucleo.dependente
    ADD CONSTRAINT dependente_pessoa_id_fkey FOREIGN KEY (pessoa_id) REFERENCES nucleo.pessoa(id);
ALTER TABLE ONLY nucleo.dependente
    ADD CONSTRAINT dependente_carga_id_fkey FOREIGN KEY (carga_id) REFERENCES importacao.carga(id);

ALTER TABLE ONLY nucleo.historico_funcional
    ADD CONSTRAINT historico_funcional_vinculo_fkey FOREIGN KEY (matricula, numero_vinculo) REFERENCES nucleo.vinculo(matricula, numero_vinculo);
ALTER TABLE ONLY nucleo.historico_funcional
    ADD CONSTRAINT historico_funcional_carga_id_fkey FOREIGN KEY (carga_id) REFERENCES importacao.carga(id);

ALTER TABLE ONLY nucleo.historico_financeiro
    ADD CONSTRAINT historico_financeiro_vinculo_fkey FOREIGN KEY (matricula, numero_vinculo) REFERENCES nucleo.vinculo(matricula, numero_vinculo);
ALTER TABLE ONLY nucleo.historico_financeiro
    ADD CONSTRAINT historico_financeiro_carga_id_fkey FOREIGN KEY (carga_id) REFERENCES importacao.carga(id);

ALTER TABLE ONLY importacao.carga_alteracao
    ADD CONSTRAINT carga_alteracao_carga_id_fkey FOREIGN KEY (carga_id) REFERENCES importacao.carga(id);
ALTER TABLE ONLY importacao.carga_ocorrencia
    ADD CONSTRAINT carga_ocorrencia_carga_id_fkey FOREIGN KEY (carga_id) REFERENCES importacao.carga(id);


CREATE INDEX pessoa_nome_busca_trgm ON nucleo.pessoa USING gin (nome_busca extensoes.gin_trgm_ops);
CREATE INDEX matricula_pessoa_id ON nucleo.matricula USING btree (pessoa_id, matricula);
CREATE INDEX vinculo_pessoa_id ON nucleo.vinculo USING btree (pessoa_id, matricula, numero_vinculo);
CREATE INDEX historico_funcional_vinculo ON nucleo.historico_funcional USING btree (matricula, numero_vinculo, tipo, data_inicio);
CREATE INDEX historico_financeiro_vinculo ON nucleo.historico_financeiro USING btree (matricula, numero_vinculo, tipo, data_inicio);
CREATE INDEX carga_alteracao_carga ON importacao.carga_alteracao USING btree (carga_id, id);
CREATE INDEX carga_alteracao_chave ON importacao.carga_alteracao USING btree (tabela, chave);
CREATE INDEX carga_ocorrencia_carga ON importacao.carga_ocorrencia USING btree (carga_id, id);
CREATE INDEX carga_iniciada ON importacao.carga USING btree (iniciada_em DESC);


-- Dependente: o CPF do dependente nunca é o do titular (comparação pelo HMAC).
CREATE FUNCTION nucleo.validar_cpf_dependente() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.cpf_dependente_hash IS NOT NULL AND EXISTS (
    SELECT 1 FROM nucleo.pessoa WHERE id = NEW.pessoa_id AND cpf_hash = NEW.cpf_dependente_hash
  ) THEN
    RAISE EXCEPTION 'O CPF do dependente não pode ser o CPF do titular.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- Histórico de um vínculo alterado: incrementa a revisão do vínculo (prova de revisão dos rascunhos).
CREATE FUNCTION nucleo.revisar_vinculo_do_historico() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE nucleo.vinculo SET revisao_fonte = revisao_fonte
      WHERE matricula = OLD.matricula AND numero_vinculo = OLD.numero_vinculo;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    UPDATE nucleo.vinculo SET revisao_fonte = revisao_fonte
      WHERE matricula = NEW.matricula AND numero_vinculo = NEW.numero_vinculo;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER dependente_cpf_titular BEFORE INSERT OR UPDATE ON nucleo.dependente FOR EACH ROW EXECUTE FUNCTION nucleo.validar_cpf_dependente();

CREATE TRIGGER pessoa_conferencia BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON nucleo.pessoa FOR EACH STATEMENT EXECUTE FUNCTION nucleo.bloquear_escrita_na_conferencia();
CREATE TRIGGER matricula_conferencia BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON nucleo.matricula FOR EACH STATEMENT EXECUTE FUNCTION nucleo.bloquear_escrita_na_conferencia();
CREATE TRIGGER vinculo_conferencia BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON nucleo.vinculo FOR EACH STATEMENT EXECUTE FUNCTION nucleo.bloquear_escrita_na_conferencia();
CREATE TRIGGER dependente_conferencia BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON nucleo.dependente FOR EACH STATEMENT EXECUTE FUNCTION nucleo.bloquear_escrita_na_conferencia();
CREATE TRIGGER historico_funcional_conferencia BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON nucleo.historico_funcional FOR EACH STATEMENT EXECUTE FUNCTION nucleo.bloquear_escrita_na_conferencia();
CREATE TRIGGER historico_financeiro_conferencia BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON nucleo.historico_financeiro FOR EACH STATEMENT EXECUTE FUNCTION nucleo.bloquear_escrita_na_conferencia();

CREATE TRIGGER pessoa_revisao_fonte BEFORE INSERT OR UPDATE ON nucleo.pessoa FOR EACH ROW EXECUTE FUNCTION nucleo.atualizar_revisao_fonte();
CREATE TRIGGER vinculo_revisao_fonte BEFORE INSERT OR UPDATE ON nucleo.vinculo FOR EACH ROW EXECUTE FUNCTION nucleo.atualizar_revisao_fonte();
CREATE TRIGGER historico_funcional_revisa_vinculo AFTER INSERT OR DELETE OR UPDATE ON nucleo.historico_funcional FOR EACH ROW EXECUTE FUNCTION nucleo.revisar_vinculo_do_historico();
CREATE TRIGGER historico_financeiro_revisa_vinculo AFTER INSERT OR DELETE OR UPDATE ON nucleo.historico_financeiro FOR EACH ROW EXECUTE FUNCTION nucleo.revisar_vinculo_do_historico();

CREATE TRIGGER carga_alteracao_imutavel BEFORE DELETE OR UPDATE ON importacao.carga_alteracao FOR EACH ROW EXECUTE FUNCTION seguranca.bloquear_mutacao();
CREATE TRIGGER carga_ocorrencia_imutavel BEFORE DELETE OR UPDATE ON importacao.carga_ocorrencia FOR EACH ROW EXECUTE FUNCTION seguranca.bloquear_mutacao();


-- Permissões do aplicativo. A importação única inclui, altera e, ao desfazer uma carga,
-- remove o que ela incluiu; por isso há DELETE nas tabelas de dado do núcleo.
GRANT USAGE ON SCHEMA importacao TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE nucleo.pessoa TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE nucleo.matricula TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE nucleo.vinculo TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE nucleo.dependente TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE nucleo.historico_funcional TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE nucleo.historico_financeiro TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT ON TABLE importacao.carga TO {{PAPEL_APLICATIVO}};
GRANT UPDATE(situacao, contagens, concluida_em, desfeita_em) ON TABLE importacao.carga TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT ON TABLE importacao.carga_alteracao TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT ON TABLE importacao.carga_ocorrencia TO {{PAPEL_APLICATIVO}};
GRANT SELECT,INSERT,UPDATE ON TABLE importacao.pull_estado TO {{PAPEL_APLICATIVO}};
