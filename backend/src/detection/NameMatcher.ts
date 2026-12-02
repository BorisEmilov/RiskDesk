// What it is: name normalization and similarity (Levenshtein distance) for sanctions screening.
// Connection: SanctionsScreeningDetector, WatchlistController and the seed. Pure, tested logic.
export class NameMatcher {
  /** "Pérez, Juana" and "juana perez" become equal: no accents or symbols, lowercase and sorted. */
  static normalize(name: string): string {
    return name
      .normalize('NFD') // splits "é" into "e" + accent mark
      .replace(/\p{Mn}/gu, '') // removes the diacritical marks (Unicode category "Mn")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u) // anything that is not a letter or digit separates words
      .filter((w) => w.length > 0)
      .sort() // sorted by character code (ordinal), the same on any machine
      .join(' ')
  }

  /** Similarity between 0 and 1 of two ALREADY normalized names. */
  static similarity(a: string, b: string): number {
    if (a.length === 0 && b.length === 0) return 1
    return 1 - NameMatcher.levenshtein(a, b) / Math.max(a.length, b.length)
  }

  /** Edit distance with dynamic programming using only two rows (O(n) memory). */
  static levenshtein(a: string, b: string): number {
    let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
    let current = new Array<number>(b.length + 1).fill(0)

    for (let i = 1; i <= a.length; i++) {
      current[0] = i
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1
        current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost)
      }
      ;[previous, current] = [current, previous]
    }
    return previous[b.length]!
  }
}
