/**
 * Reciprocal rank fusion. Score = Σ 1/(k + rank), ranks 1-based, normalised so that an id ranked
 * first in every list scores 1.0.
 */
export function rrf(lists: { id: string }[][], k = 60): { id: string; score: number }[] {
  const nonEmpty = lists.length || 1;
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((item, i) => scores.set(item.id, (scores.get(item.id) ?? 0) + 1 / (k + i + 1)));
  }
  const max = nonEmpty / (k + 1);
  return [...scores]
    .map(([id, s]) => ({ id, score: Math.round((s / max) * 1e6) / 1e6 }))
    .sort((a, b) => b.score - a.score);
}
