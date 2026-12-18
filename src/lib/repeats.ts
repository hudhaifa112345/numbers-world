// The search by repetition (/search): how many times in a row a digit appears in a number, counted on the whole
// number as the visitor sees it (dots ignored). Pure, so the page, its script and the tests share it.

/** the shortest repetition the search offers (777) */
export const MIN_REPEAT = 3;

/** the longest run of `digit` in the number: [where it starts, how long], or null when shorter than MIN_REPEAT */
export function longestRepeat(msisdn: string, digit: string): [number, number] | null {
  let best: [number, number] | null = null;
  for (let i = 0; i < msisdn.length; i++) {
    let j = i;
    while (j < msisdn.length && msisdn[j] === digit) j++;
    if (j - i >= MIN_REPEAT && (!best || j - i > best[1])) best = [i, j - i];
    if (j > i) i = j;
  }
  return best;
}

/** does any digit repeat MIN_REPEAT times or more? */
export const hasRepeat = (msisdn: string) => [...'0123456789'].some((d) => longestRepeat(msisdn, d));
