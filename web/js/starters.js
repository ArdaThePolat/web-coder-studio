// The four things to try on an empty page. The figures are invented and say so.
export const STARTERS = [
  { title: 'A website', brief: 'Build a site for a small neighbourhood bakery that takes bread orders for next-day pickup. Visitors choose loaves, see the total and pick a time slot. Warm, plain-spoken, not cute.' },
  { title: 'A slide deck', brief: 'Make a proposal deck asking a city council for $18,000 to turn an empty lot into a shared garden. An illustrative survey found 64 of 90 neighbours in favour. End with the decision needed.' },
  { title: 'An infographic', brief: 'Make a one-page infographic on 20 illustrative camping-gear returns: 9 missing parts, 6 unclear sizing and 5 changed plans, with a practical action beside each reason.' },
  { title: 'A dashboard from data', data: 'shop_sales', brief: 'Build a sales dashboard for the owner of a small chain of shops. Show revenue over time, compare the regions and the products, and let them filter by region. Lead with what changed.' },
];

/** Two years of made-up monthly sales: the same numbers every time. */
export const sampleData = {
  shop_sales() {
    let seed = 11; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const rows = [];
    for (let m = 0; m < 24; m++) for (const [region, r] of [['North', 1], ['South', 0.74], ['Coast', 1.22]]) for (const [product, base, price] of [['Coffee', 420, 14], ['Tea', 230, 11], ['Mugs', 90, 18]]) {
      const units = Math.round(base * r * (1 + m * (region === 'Coast' ? 0.022 : 0.006)) * (1 + 0.18 * Math.sin(((m + 9) / 12) * 2 * Math.PI)) * (0.93 + rand() * 0.14));
      rows.push({ month: `${2024 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`, region, product, units, revenue: units * price });
    }
    return { name: 'shop_sales', file: 'shop-sales-sample.csv', rows };
  },
};
