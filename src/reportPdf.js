import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { statusMeta } from './theme';

// Los títulos y nombres los escribe el usuario: se escapan antes de insertarlos en el HTML.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

// report: { author, date, filters: [[etiqueta, valor]], indicators: [[valor, etiqueta]],
//           sections: [{ title, rows: [[etiqueta, n, total, textoDerecha?]] }], list: [tarea] }
export function reportHtml({ author, date, filters, indicators, sections, list }) {
  const bars = ({ title, rows }) => `
    <h2>${esc(title)}</h2>
    <table class="bars">${rows.map(([label, n, total, right]) => `
      <tr><td class="lbl">${esc(label)}</td>
          <td class="mid"><div class="track"><div style="width:${pct(n, total)}%"></div></div></td>
          <td class="val">${esc(right ?? `${n} · ${pct(n, total)}%`)}</td></tr>`).join('') || '<tr><td>Sin datos</td></tr>'}
    </table>`;

  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<style>
  @page { margin: 36px; }
  body { font-family: Helvetica, Arial, sans-serif; color: #1f2d3d; font-size: 11px; }
  header { background: #1f2d3d; color: #fff; padding: 14px 16px; }
  header small { color: #9fb4cf; letter-spacing: 2px; }
  h1 { font-size: 18px; margin: 4px 0 0; }
  h2 { font-size: 11px; letter-spacing: 1px; text-transform: uppercase; margin: 18px 0 6px; }
  .meta { color: #7a8594; margin: 10px 0; }
  .kpis { width: 100%; border-collapse: separate; border-spacing: 6px 0; margin: 10px -6px; }
  .kpis td { border: 1px solid #d9dde4; text-align: center; padding: 10px 4px; width: 25%; }
  .kpis b { display: block; font-size: 18px; }
  .kpis span { font-size: 8px; letter-spacing: 1px; color: #7a8594; }
  .bars { width: 100%; border-collapse: collapse; }
  .bars td { padding: 4px 0; }
  .mid { padding: 4px 10px !important; }
  .lbl { width: 28%; } .val { width: 22%; text-align: right; color: #7a8594; }
  .track { background: #e3e7ee; height: 6px; border-radius: 3px; overflow: hidden; }
  .track div { background: #5b84b8; height: 6px; }
  .list { width: 100%; border-collapse: collapse; }
  .list th { background: #e8eff8; text-align: left; font-size: 9px; letter-spacing: .5px; }
  .list th, .list td { border: 1px solid #d9dde4; padding: 5px 6px; }
  .list tr { page-break-inside: avoid; }
</style></head><body>
  <header><small>WEBSTRATEGY S.A.C.</small><h1>Reporte de tareas</h1></header>
  <p class="meta">Generado el ${esc(date)} por ${esc(author)}<br>
    ${filters.map(([k, v]) => `${esc(k)}: <b>${esc(v)}</b>`).join(' &nbsp;·&nbsp; ')}</p>
  <table class="kpis"><tr>${indicators.map(([n, l]) => `<td><b>${esc(n)}</b><span>${esc(l)}</span></td>`).join('')}</tr></table>
  ${sections.map(bars).join('')}
  <h2>Listado (${list.length})</h2>
  <table class="list">
    <tr><th>CÓDIGO</th><th>TAREA</th><th>PROYECTO</th><th>RESPONSABLE</th><th>VENCE</th><th>PRIORIDAD</th><th>ESTADO</th></tr>
    ${list.map((t) => `<tr><td>${esc(t.code)}</td><td>${esc(t.title)}</td><td>${esc(t.project.name)}</td><td>${esc(t.assignee.name)}</td>
      <td>${esc(t.due || '—')}</td><td>${esc(t.priority)}</td><td>${esc(statusMeta[t.status]?.label)}</td></tr>`).join('')
      || '<tr><td colspan="7">Ninguna tarea coincide con los filtros</td></tr>'}
  </table>
</body></html>`;
}

// Genera el PDF (tamaño A4) y abre el diálogo del sistema para guardarlo o compartirlo.
export async function exportReportPdf(report) {
  const html = reportHtml(report);
  if (!(await Sharing.isAvailableAsync())) return Print.printAsync({ html }); // web: usa el diálogo de impresión
  const { base64 } = await Print.printToFileAsync({ html, width: 595, height: 842, base64: true });
  // Se guarda en la caché propia de la app: compartir el archivo temporal de expo-print falla en Expo Go
  // ("Not allowed to read file"), y así además el PDF sale con un nombre legible.
  const file = new File(Paths.cache, `Reporte_tareas_${report.date}.pdf`);
  file.write(base64, { encoding: 'base64' });
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: '.pdf', dialogTitle: 'Reporte de tareas' });
}
