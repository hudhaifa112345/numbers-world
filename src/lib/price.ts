// How a price is drawn, the same on every page (the cards drawn at build time and the ones drawn in the browser on
// /search and /favorites). Safe for the browser: no number data is imported here.
export const ON_REQUEST = 'السعر عند الطلب';

/** "2,500,000 د.ع" as HTML: the amount never breaks and always reads left to right; only if a phone's own text size
    is very large does «د.ع» move to a second line, so no zero is ever cut. No price: «السعر عند الطلب». */
export const priceHtml = (p: number | null | undefined): string =>
  p ? `<bdi class="amount" dir="ltr">${p.toLocaleString('en-US')}</bdi> <span class="amount">د.ع</span>` : ON_REQUEST;
