import { expect, it } from 'vitest';
import { cases, type EvalCase } from '../../evals/cases';
import { percentile, score } from '../../evals/score';

it('has 50 cases with unique ids', () => {
  expect(cases).toHaveLength(50);
  expect(new Set(cases.map((c) => c.id)).size).toBe(50);
});

it('scores facts, forbidden text and tool use', () => {
  const test: EvalCase = { id: 'x', category: 'lookup', query: '', expect: [/6436\.50/], reject: [/buy/], tools: ['get_portfolio'] };
  expect(score(test, 'It is worth **$6,436.50**.', ['get_portfolio'])).toEqual([]);
  expect(score(test, 'It is $6,000, buy more', [])).toHaveLength(3);
});

it('computes nearest-rank percentiles', () => {
  expect(percentile([4, 1, 3, 2], 50)).toBe(2);
  expect(percentile([4, 1, 3, 2], 95)).toBe(4);
});
