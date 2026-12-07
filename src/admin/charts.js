const GAP = 1;

function stackedChart(points, {className, width, height, segments, title}) {
  const max = Math.max(1, ...points.map(p => segments.reduce((sum, s) => sum + p[s.key], 0)));
  const slot = width / Math.max(points.length, 1);
  const barWidth = Math.max(slot - GAP, 1);

  const groups = points.map((point, i) => {
    let y = height;
    const rects = segments.map(({key, className: segClass}) => {
      const h = (point[key] / max) * height;
      y -= h;
      return `<rect class="${segClass}" x="${i * slot}" y="${y}" width="${barWidth}" height="${h}"></rect>`;
    }).join('');
    return `<g><title>${title(point)}</title>${rects}</g>`;
  }).join('');

  return `<svg class="${className}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img">${groups}</svg>`;
}

export function sparkline(points) {
  return stackedChart(points, {
    className: 'chart-sparkline',
    width: 300,
    height: 60,
    segments: [{key: 'errors', className: 'bar-error'}, {key: 'warnings', className: 'bar-warning'}],
    title: p => `${p.date}: ${p.errors} errors, ${p.warnings} warnings`,
  });
}

export function stackedBars(points) {
  return stackedChart(points, {
    className: 'chart-stacked',
    width: 600,
    height: 120,
    segments: [
      {key: 'exchange', className: 'seg-exchange'},
      {key: 'secretSanta', className: 'seg-secretSanta'},
      {key: 'linkMode', className: 'seg-linkMode'},
    ],
    title: p => `${p.date}: ${p.exchange} emailed, ${p.secretSanta} Secret Santa, ${p.linkMode} link`,
  });
}
