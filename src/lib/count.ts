/** "1 photo", "12 photos": a count with the singular or plural noun. One helper, so every page words counts the same way. */
export function countLabel(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
