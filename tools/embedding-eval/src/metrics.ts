/** Hit@k: 1 if ANY relevant chunk is in the top k (a question is answerable if one good chunk is retrieved). */
export function hitAt(ranking: string[], relevant: string[], k: number): number {
  const top = new Set(ranking.slice(0, k));
  return relevant.some((r) => top.has(r)) ? 1 : 0;
}
export function recallAt(ranking: string[], relevant: string[], k: number): number {
  const top = new Set(ranking.slice(0, k));
  return relevant.filter((r) => top.has(r)).length / relevant.length;
}
export function mrrAt(ranking: string[], relevant: string[], k: number): number {
  const i = ranking.slice(0, k).findIndex((id) => relevant.includes(id));
  return i === -1 ? 0 : 1 / (i + 1);
}
export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
