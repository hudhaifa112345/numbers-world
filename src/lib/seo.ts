// Google visibility (contract item 15): one place for the indexing switch, the company facts used in structured
// data (schema.org JSON-LD), and the share image of each page.
//
// CLOSED to Google until the new site's own launch (SITE_LIVE below). To open it: SITE_LIVE = true
// SITE_LIVE = false below (meta robots + robots.txt follow it). Always hidden: /admin (worker headers), /favorites,
// the 404 page, and the first workers.dev link (its own X-Robots-Tag rule in public/_headers).
import type { Num } from './numbers';
import { fmt, ON_REQUEST, priceOf, STATUS } from './numbers';

export const SITE_LIVE = false; // NEW SITE: closed to Google until its own launch

export const COMPANY = {
  name: 'عالم الأرقام المميزة',
  // the registered English name, the name under the logo, and how people write the company's name when they search
  alternateName: ['عالم الارقام المميزة', 'عالم الأرقام'],
  description: 'شركة عراقية متخصصة ببيع أرقام آسياسيل المميزة، ووكيل معتمد لآسياسيل.',
  phone: '', // TODO: new company's phone
  email: '', // TODO: new company's email
  facebook: '', // TODO: new company's Facebook page
  city: 'بغداد',
};

/** the share image (public/og/*.jpg, made by scripts/og/render.py) for a page key */
export type OgKey = 'default' | 'numbers' | 'about' | 'contact' | 'faq' | 'privacy';
export const ogImage = (key: OgKey = 'default') => `/og/${key}.jpg`;

/** the number's price, or null for «السعر عند الطلب» */
export const realPrice = (n: Num): number | null => priceOf(n);

/** price words for descriptions and share text: the real price, or «السعر عند الطلب» */
export const seoPriceLabel = (n: Num) => {
  const p = realPrice(n);
  return p == null ? ON_REQUEST : `${p.toLocaleString('en-US')} د.ع`;
};

const abs = (site: URL, path: string) => new URL(path, site).href;

export function organization(site: URL) {
  return {
    '@type': 'Organization',
    '@id': abs(site, '/#org'),
    name: COMPANY.name,
    alternateName: COMPANY.alternateName,
    url: abs(site, '/'),
    logo: abs(site, '/brand/admin-icon-512.png'), // TODO: no logo yet; the plain red icon stands in
    image: abs(site, ogImage()),
    description: COMPANY.description,
    telephone: COMPANY.phone,
    email: COMPANY.email,
    sameAs: [COMPANY.facebook],
    address: { '@type': 'PostalAddress', addressLocality: COMPANY.city, addressCountry: 'IQ' },
    areaServed: { '@type': 'Country', name: 'العراق' },
    contactPoint: [{ '@type': 'ContactPoint', telephone: COMPANY.phone, contactType: 'sales', availableLanguage: ['ar'], areaServed: 'IQ' }],
  };
}

export function website(site: URL) {
  return {
    '@type': 'WebSite',
    '@id': abs(site, '/#site'),
    name: COMPANY.name,
    alternateName: COMPANY.alternateName,
    url: abs(site, '/'),
    inLanguage: 'ar',
    publisher: { '@id': abs(site, '/#org') },
  };
}

export function breadcrumbs(site: URL, items: [string, string][]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(site, path) })),
  };
}

const AVAILABILITY = { available: 'https://schema.org/InStock', reserved: 'https://schema.org/Reserved', sold: 'https://schema.org/SoldOut' } as const;

/** one number as a Product. The Offer (price) is added ONLY when the number has a real price. */
export function product(site: URL, n: Num) {
  const shown = fmt(n.msisdn);
  const url = abs(site, `/n/${n.msisdn}`);
  const price = realPrice(n);
  return {
    '@type': 'Product',
    '@id': url + '#product',
    name: `رقم آسياسيل مميز ${shown}`,
    description: `رقم آسياسيل المميز ${shown}. الحالة: ${STATUS[n.status].word}.`,
    sku: n.msisdn,
    category: 'أرقام هواتف مميزة',
    brand: { '@type': 'Brand', name: 'آسياسيل' },
    image: abs(site, ogImage('numbers')),
    url,
    seller: { '@id': abs(site, '/#org') },
    ...(price != null && {
      offers: {
        '@type': 'Offer',
        url,
        price,
        priceCurrency: 'IQD',
        availability: AVAILABILITY[n.status],
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@id': abs(site, '/#org') },
      },
    }),
  };
}

/** JSON-LD text safe inside <script>: `<` is escaped so no value can close the tag */
export const jsonLd = (nodes: object[]) =>
  JSON.stringify({ '@context': 'https://schema.org', '@graph': nodes }).replace(/</g, '\\u003c');
