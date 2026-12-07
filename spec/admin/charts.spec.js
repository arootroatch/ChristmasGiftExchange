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

    it('renders one titled group per day', () => {
      const svg = parse(sparkline(points));
      expect(svg.classList.contains('chart-sparkline')).toBe(true);
      const titles = [...svg.querySelectorAll('g > title')].map(t => t.textContent);
      expect(titles).toEqual(['2026-12-05: 0 errors, 2 warnings', '2026-12-06: 1 errors, 3 warnings']);
    });
  });

  describe('stackedBars', () => {
    const points = [
      {date: '2026-12-05', exchange: 0, secretSanta: 0, linkMode: 0},
      {date: '2026-12-06', exchange: 1, secretSanta: 2, linkMode: 1},
    ];

    it('renders a segment per mode with a titled group per day', () => {
      const svg = parse(stackedBars(points));
      expect(svg.classList.contains('chart-stacked')).toBe(true);
      const lastDay = svg.querySelectorAll('g')[1];
      expect(lastDay.querySelector('title').textContent).toBe('2026-12-06: 1 emailed, 2 Secret Santa, 1 link');
      expect(lastDay.querySelectorAll('rect.seg-exchange, rect.seg-secretSanta, rect.seg-linkMode')).toHaveLength(3);
    });

    it('scales the tallest day to the full chart height', () => {
      const svg = parse(stackedBars(points));
      const heights = [...svg.querySelectorAll('g')[1].querySelectorAll('rect')].map(r => Number(r.getAttribute('height')));
      const [, , , viewHeight] = svg.getAttribute('viewBox').split(' ').map(Number);
      expect(heights.reduce((a, b) => a + b, 0)).toBeCloseTo(viewHeight);
    });

    it('renders all-zero data without NaN', () => {
      expect(stackedBars(points.slice(0, 1))).not.toContain('NaN');
      expect(sparkline([{date: '2026-12-06', errors: 0, warnings: 0}])).not.toContain('NaN');
    });
  });
});
