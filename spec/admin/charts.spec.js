import {describe, it, expect} from 'vitest';
import {sparkline, stackedBars} from '../../src/admin/charts.js';

function parse(svg) {
  const div = document.createElement('div');
  div.innerHTML = svg;
  return div.querySelector('svg');
}

describe('charts', () => {
  describe('sparkline', () => {
    const points = [
      {date: '2026-12-05', errors: 0, warnings: 2},
      {date: '2026-12-06', errors: 1, warnings: 3},
    ];

    it('renders one group per day carrying its tooltip text', () => {
      const svg = parse(sparkline(points));
      expect(svg.classList.contains('chart-sparkline')).toBe(true);
      const tips = [...svg.querySelectorAll('g')].map(g => g.dataset.tip);
      expect(tips).toEqual(['Sat, Dec 5: 0 errors, 2 warnings', 'Sun, Dec 6: 1 error, 3 warnings']);
    });

    it('links each day when given an href builder', () => {
      const svg = parse(sparkline(points, {href: p => `/admin/logs?day=${p.date}`}));
      expect([...svg.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['/admin/logs?day=2026-12-05', '/admin/logs?day=2026-12-06']);
    });
  });

  describe('stackedBars', () => {
    const points = [
      {date: '2026-12-05', exchange: 0, secretSanta: 0, linkMode: 0},
      {date: '2026-12-06', exchange: 1, secretSanta: 2, linkMode: 1},
    ];

    it('renders a segment per mode with a tooltip per day', () => {
      const svg = parse(stackedBars(points));
      expect(svg.classList.contains('chart-stacked')).toBe(true);
      const lastDay = svg.querySelectorAll('g')[1];
      expect(lastDay.dataset.tip).toBe('Sun, Dec 6: 1 emailed, 2 Secret Santa, 1 link');
      expect(lastDay.querySelectorAll('rect.seg-exchange, rect.seg-secretSanta, rect.seg-linkMode')).toHaveLength(3);
    });

    it('scales the tallest day to the full chart height', () => {
      const svg = parse(stackedBars(points));
      const heights = [...svg.querySelectorAll('g')[1].querySelectorAll('rect:not(.bar-hit)')].map(r => Number(r.getAttribute('height')));
      const [, , , viewHeight] = svg.getAttribute('viewBox').split(' ').map(Number);
      expect(heights.reduce((a, b) => a + b, 0)).toBeCloseTo(viewHeight);
    });

    it('labels the first, middle and last day and the tallest bar value', () => {
      const div = document.createElement('div');
      div.innerHTML = stackedBars([...points, {date: '2026-12-07', exchange: 0, secretSanta: 1, linkMode: 0}]);
      expect([...div.querySelectorAll('.chart-x-axis span')].map(s => s.textContent)).toEqual(['Dec 5', 'Dec 6', 'Dec 7']);
      expect(div.querySelector('.chart-y-max').textContent).toBe('4');
    });

    it('gives every day a full-height hover target, even with no data', () => {
      const svg = parse(stackedBars(points));
      const [, , , viewHeight] = svg.getAttribute('viewBox').split(' ').map(Number);
      const hit = svg.querySelectorAll('g')[0].querySelector('rect.bar-hit');
      expect(Number(hit.getAttribute('height'))).toBe(viewHeight);
    });

    it('renders all-zero data without NaN', () => {
      expect(stackedBars(points.slice(0, 1))).not.toContain('NaN');
      expect(sparkline([{date: '2026-12-06', errors: 0, warnings: 0}])).not.toContain('NaN');
    });
  });
});
