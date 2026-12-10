/** CSS congelado da v1 da DTC; o público (ESTILO_DOCUMENTO_DTC) é o dos modelos oficiais atuais. */
export const ESTILO_DOCUMENTO_DTC_V1 = `
@page{size:A4;margin:14mm 12mm 16mm 12mm}
body{font-family:"Times New Roman",Times,serif;color:#000;background:#fff;font-size:10pt;line-height:1.3;margin:0;overflow-wrap:anywhere}
header{text-align:center;margin-bottom:6pt}header p{margin:0}.orgao{font-weight:700}.anexo{font-weight:700;margin-top:4pt}
.marca{font-weight:700;border:1px solid #000;padding:2pt;margin-bottom:4pt!important}
h1{font-size:12pt;margin:4pt 0 2pt}h2{font-size:10pt;margin:8pt 0 3pt;text-transform:uppercase}h3{font-size:9.5pt;margin:6pt 0 2pt}
.subtitulo{font-weight:700}.fundamento{font-style:italic;font-size:9pt}.numero{font-weight:700;margin-top:4pt}
table{border-collapse:collapse;width:100%;table-layout:fixed}
.dados td{border:1px solid #000;padding:2pt 3pt;vertical-align:top}.dados .rotulo{display:block;font-size:7pt;text-transform:uppercase}
.cargo{margin-bottom:4pt}
.periodos,.totais,.anual{font-size:8pt}.periodos th,.periodos td,.totais th,.totais td,.anual th,.anual td{border:1px solid #000;padding:1pt 2pt;text-align:right}
.periodos thead th,.totais thead th,.anual thead th{text-align:center;background:#eee}
.periodos .texto-celula,.totais .rotulo-total{text-align:left}
.totais thead th:first-child,.totais .rotulo-total{width:46%}
.anual{font-size:7.5pt}.anual .total td,.anual .total th{font-weight:700}
thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}
.texto{white-space:pre-wrap;text-align:justify;margin:3pt 0}
.nota{font-size:7.5pt;margin:2pt 0}.provisorio{font-weight:400;font-size:8pt;text-transform:none}
.ipam{margin:2pt 0 2pt 14pt;padding:0}
.fechamento{break-inside:avoid;page-break-inside:avoid}
.local{text-align:right;margin:14pt 0 26pt}
.assinaturas{display:grid;grid-template-columns:repeat(2,1fr);gap:24pt;text-align:center;margin-bottom:26pt}
.assinatura{border-top:1px solid #000;padding-top:3pt;font-size:9pt}
.area-ipam{border:1px solid #000;padding:4pt;text-align:center;min-height:40pt;font-size:9pt}
.area-ipam p{margin:0}
.sem-emendas{text-align:center;font-weight:700;margin-top:10pt}
.avisos{border:1px solid #7d1717;padding:2pt 6pt;margin-top:6pt}
.rodape{font-size:7pt;margin-top:8pt;text-align:center}
`;
