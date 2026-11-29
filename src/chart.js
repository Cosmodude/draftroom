export function parseChart(csv) {
  const lines = csv.trim().split(/\r?\n/).map(l => l.split(',').map(v => v.trim()));
  if (lines.length < 3 || lines.length > 502) throw new Error('Use a header and 2–500 rows of numeric CSV data.');
  const labels = lines.shift();
  if (labels.length < 2 || labels.length > 7) throw new Error('Use an x column and 1–6 data series.');
  const rows = lines.map(row => {
    if (row.length !== labels.length || row.some(v => !v || !Number.isFinite(Number(v)))) throw new Error('Every data cell must be a finite number, with the same number of columns.');
    return row.map(Number);
  });
  return { labels, rows };
}
