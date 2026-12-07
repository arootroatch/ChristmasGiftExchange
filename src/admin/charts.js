const GAP = 1;

const DAY_LABEL = new Intl.DateTimeFormat('en-US', {weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC'});
export const dayLabel = (date) => DAY_LABEL.format(new Date(`${date}T00:00:00Z`));
const SHORT_DAY = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
const shortDay = (date) => SHORT_DAY.format(new Date(`${date}T00:00:00Z`));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function stackedChart(points, {className, width, height, segments, tip, href}) {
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
    const hit = `<rect class="bar-hit" x="${i * slot}" y="0" width="${slot}" height="${height}"></rect>`;
    const group = `<g data-tip="${dayLabel(point.date)}: ${tip(point)}">${hit}${rects}</g>`;
    return href ? `<a href="${href(point).replaceAll('&', '&amp;')}">${group}</a>` : group;
  }).join('');

  const svg = `<svg class="${className}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img">${groups}</svg>`;
  const ticks = points.length ? [points[0], points[Math.floor(points.length / 2)], points.at(-1)] : [];
  const xAxis = ticks.map(p => `<span>${shortDay(p.date)}</span>`).join('');
  return `<div class="chart"><div class="chart-plot"><span class="chart-y-max">${max}</span>${svg}</div><div class="chart-x-axis">${xAxis}</div></div>`;
}

export function sparkline(points, {href} = {}) {
  return stackedChart(points, {
    href,
    className: 'chart-sparkline',
    width: 300,
    height: 60,
    segments: [{key: 'errors', className: 'bar-error'}, {key: 'warnings', className: 'bar-warning'}],
    tip: p => `${plural(p.errors, 'error')}, ${plural(p.warnings, 'warning')}`,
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
    tip: p => `${p.exchange} emailed, ${p.secretSanta} Secret Santa, ${p.linkMode} link`,
  });
}
