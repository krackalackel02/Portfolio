/**
 * Splits YAML prose (a `|-` block such as site.yaml's `about`) into paragraphs at blank lines. Lines
 * inside a paragraph are joined with a space, and empty paragraphs are dropped.
 */
export function paragraphs(text: string): string[] {
  return text
    .split(/\r?\n\s*\r?\n/)
    .map((block) => block.trim().replace(/\s*\r?\n\s*/g, ' '))
    .filter(Boolean);
}
