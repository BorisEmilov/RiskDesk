export class NameMatcher {
  static normalize(name: string): string {
    return name
      .normalize('NFD')
      .replace(/\p{Mn}/gu, '')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 0)
      .sort() // ordinal sort: same result on any locale
      .join(' ')
  }

  static similarity(a: string, b: string): number {
    if (a.length === 0 && b.length === 0) return 1
    return 1 - NameMatcher.levenshtein(a, b) / Math.max(a.length, b.length)
  }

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
