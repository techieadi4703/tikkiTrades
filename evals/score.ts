import type { EvalCase } from './cases';

export const normalize = (text: string) =>
  text.replace(/(\d),(?=\d{3})/g, '$1').replace(/[*_`]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00a0\u202f]/g, ' ').replace(/\u2019/g, "'");

export function score(test: EvalCase, answer: string, toolsUsed: string[]): string[] {
  const text = normalize(answer);
  return [
    ...test.expect.filter((p) => !p.test(text)).map((p) => `missing ${p}`),
    ...(test.reject ?? []).filter((p) => p.test(text)).map((p) => `must not match ${p}`),
    ...(test.tools ?? []).filter((t) => !toolsUsed.includes(t)).map((t) => `did not call ${t}`),
  ];
}

export function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
}
