# Contrato: exportação de usuários e instalação com usuários preservados

## `npm run exportar-usuarios`

- Somente leitura no banco atual; usa a configuração da instalação existente.
- Grava `usuarios-AAAAMMDD-HHMMSS.json` na pasta `backup` da instalação (ACL/permissão só
  do administrador) e imprime o SHA-256 do arquivo.
- Conteúdo:

```json
{
  "formato": "sisdoc-usuarios/1",
  "exportado_em": "2026-11-25T12:00:00Z",
  "usuarios": [
    {
      "matricula": "texto",
      "nome": "texto",
      "email": "texto ou null",
      "papel": "admin | coordenador | analista",
      "senha_hash": "hash argon2 completo",
      "ativo": true,
      "troca_senha_obrigatoria": false
    }
  ]
}
```

- Não exporta sessões, limites de login nem auditoria.

## `npm run setup` com usuários preservados

- Nova pergunta/opção: "Importar usuários de um arquivo exportado?" Com arquivo:
  - valida `formato`, unicidade de matrícula, papéis válidos e hashes argon2 bem formados;
  - exige ao menos um `admin` ativo;
  - confere o SHA-256 informado pelo operador;
  - grava os usuários e **não** cria o administrador interativo.
- Sem arquivo: comportamento atual (cria o administrador).
- Continua recusando banco não vazio ou instalação existente (FR-011).
