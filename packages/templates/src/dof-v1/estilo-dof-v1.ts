/** CSS congelado da DOF v1, embutido no próprio documento. */
export const ESTILO_EMISSAO_DOF_V1 = `
@page{size:A4;margin:14mm 12mm 16mm 12mm}
body{font-family:"Times New Roman",Times,serif;color:#000;font-size:10pt;line-height:1.3;margin:0;overflow-wrap:anywhere}
header{text-align:center;margin-bottom:6pt}header p{margin:0}.orgao{font-weight:700}
h1{font-size:12pt;margin:6pt 0 2pt}h2{font-size:10.5pt;margin:8pt 0 4pt;text-transform:uppercase}h3{font-size:10pt;margin:6pt 0 2pt}
.fundamento{font-style:italic;font-size:9pt}.numero{font-weight:700;margin-top:4pt}
table{border-collapse:collapse;width:100%}
.dados td{border:1px solid #000;padding:2pt 3pt;vertical-align:top}.dados .rotulo{display:block;font-size:7pt;text-transform:uppercase}
.anual{table-layout:fixed;font-size:7.5pt}.anual th,.anual td{border:1px solid #000;padding:1pt 2pt;text-align:right}
.anual thead th{text-align:center;background:#eee}.anual .total td,.anual .total th{font-weight:700}
thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}
.pagina2{break-before:page;page-break-before:always}
.texto{white-space:pre-wrap;text-align:justify;margin:0}
.declaro{font-weight:700;margin-top:10pt}.linha-declaracao{margin:2pt 0 2pt 12pt}
.local{text-align:right;margin:18pt 0 28pt}
.assinaturas{display:grid;grid-template-columns:repeat(3,1fr);gap:14pt;text-align:center;break-inside:avoid}
.assinatura{border-top:1px solid #000;padding-top:3pt;font-size:9pt}
.servidor{margin:36pt auto 0;width:60%;text-align:center;border-top:1px solid #000;padding-top:3pt;font-size:9pt;break-inside:avoid}
.rodape{font-size:7pt;margin-top:12pt;text-align:center}
`;
