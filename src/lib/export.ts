/** RFC 4180 CSV field quoting. */
function cell(v: unknown): string {
  if (v == null) return '';
  const s = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function rowsToCsv(header: string[], rows: unknown[][], preamble: string[] = []): string {
  const lines = [...preamble.map((p) => `# ${p.replace(/\r?\n/g, ' ')}`), header.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))];
  return lines.join('\r\n') + '\r\n';
}

export function columnsToCsv(columns: Record<string, ArrayLike<unknown>>, preamble: string[] = []): string {
  const keys = Object.keys(columns);
  const n = Math.max(0, ...keys.map((k) => columns[k]!.length));
  const rows = Array.from({ length: n }, (_, i) => keys.map((k) => columns[k]![i]));
  return rowsToCsv(keys, rows, preamble);
}

export function download(filename: string, text: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const safeName = (s: string) => s.replace(/[^a-z0-9._-]+/gi, '_').slice(0, 80);
