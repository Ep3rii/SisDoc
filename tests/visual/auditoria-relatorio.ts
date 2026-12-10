// Resumo e relatório da auditoria visual: a baseline lida antes, e o resumo.json, a cópia para a baseline (na fase
// "baseline") e o relatorio.html gravados no fim, juntando as telas que não rodaram desta vez com o resumo anterior.
import fs from 'node:fs/promises';
import path from 'node:path';

export type Registro = {
  tela: string;
  perfil: string;
  estado: string;
  viewport: string;
  zoom: number;
  captura: string;
  axe: string;
  problemas: string[];
  erro?: string;
};
export const escapeHtml = (texto: string) =>
  texto.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function carregarBaseline(raiz: string): Promise<Registro[]> {
  try {
    const dados: { registros: Registro[] } = JSON.parse(await fs.readFile(path.join(raiz, 'baseline.json'), 'utf8'));
    return dados.registros;
  } catch (erro) {
    throw new Error('Baseline visual ausente ou inválida. Execute primeiro com SISDOC_VISUAL_PHASE=baseline.', {
      cause: erro,
    });
  }
}

/** Execução parcial: as telas que não rodaram desta vez vêm do resumo anterior, se houver um. */
async function juntarResumoAnterior(arquivoResumo: string, telasExecutadas: Set<string>, registros: Registro[]) {
  try {
    const anterior: { registros: Registro[] } = JSON.parse(await fs.readFile(arquivoResumo, 'utf8'));
    registros.push(...anterior.registros.filter((r) => !telasExecutadas.has(r.tela)));
  } catch (erro) {
    if (!(erro instanceof Error && 'code' in erro && erro.code === 'ENOENT')) throw erro;
  }
}

export async function gravarResumoERelatorio(raiz: string, fase: string, registros: Registro[], totalCenarios: number) {
  const arquivoResumo = path.join(raiz, 'resultados', 'resumo.json');
  const telasExecutadas = new Set(registros.map((r) => r.tela));
  if (telasExecutadas.size < totalCenarios) await juntarResumoAnterior(arquivoResumo, telasExecutadas, registros);
  registros.sort((a, b) =>
    `${a.tela}${a.perfil}${a.viewport}${a.estado}${a.zoom}`.localeCompare(
      `${b.tela}${b.perfil}${b.viewport}${b.estado}${b.zoom}`,
    ),
  );
  await fs.writeFile(
    arquivoResumo,
    JSON.stringify(
      {
        fase,
        navegador: 'Chromium',
        telasExecutadas: [...telasExecutadas],
        temaEscuro: 'não suportado',
        total: registros.length,
        registros,
      },
      null,
      2,
    ),
  );
  if (fase === 'baseline')
    await fs.copyFile(path.join(raiz, 'resultados', 'resumo.json'), path.join(raiz, 'baseline.json'));
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>QA visual SisDoc</title>
    <style>body{font:16px system-ui;margin:24px;color:#172b3a}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbcbd5;padding:8px;text-align:left}input{font:inherit;padding:8px;width:40%}a{color:#074568}</style>
    <h1>QA visual SisDoc — ${escapeHtml(fase)}</h1><p>${registros.length} combinações; dados exclusivamente fictícios. Axe não substitui inspeção humana.</p>
    <label>Filtrar <input oninput="for(const r of document.querySelectorAll('tbody tr'))r.hidden=!r.textContent.toLowerCase().includes(this.value.toLowerCase())"></label>
    <table><thead><tr><th>Tela</th><th>Configuração</th><th>Evidência</th><th>Ocorrências</th></tr></thead><tbody>${registros
      .map(
        (r) =>
          `<tr><td>${escapeHtml(r.tela)}</td><td>${escapeHtml(`${r.perfil} · ${r.viewport} · ${r.estado} · ${r.zoom}%`)}</td><td><a href="${r.captura}">Captura</a> · <a href="${r.axe}">Axe/medidas</a></td><td>${escapeHtml(r.erro ?? r.problemas.join(', ')) || 'Nenhuma ocorrência automatizada'}</td></tr>`,
      )
      .join('')}</tbody></table></html>`;
  await fs.writeFile(path.join(raiz, 'relatorio.html'), html);
}
