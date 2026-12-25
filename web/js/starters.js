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

/** What often comes next: requests this model handles well, and only for what the page does not have yet. */
export function ideas(html, data) {
  const has = (re) => re.test(html), deck = /@page[^{]*\{[^}]*landscape/i.test(html);
  return (deck ? [
    !has(/next steps?/i) && { title: 'Add next steps', ask: 'Add a slide with three next steps before the last slide' },
    { title: 'Shorter headline', ask: 'Make the headline on the first slide shorter and more direct' },
    !has(/source|assumption/i) && { title: 'Add sources', ask: 'Add a slide with the sources and assumptions behind the figures' },
  ] : data ? [
    !has(/next step|what to do/i) && { title: 'Add what to do next', ask: 'Add a section with three things to do next, based on the figures' },
    { title: 'Stronger headline', ask: 'Make the headline say the most important finding' },
    !has(/how to read|about th(?:is|e) data/i) && { title: 'Explain the data', ask: 'Add a short section that says where the data comes from and what period it covers' },
  ] : [
    !has(/type="email"|contact/i) && { title: 'Add contact details', ask: 'Add a section with contact details: address, phone and email, clearly marked as placeholders' },
    !has(/faq|frequently asked|questions/i) && { title: 'Add questions and answers', ask: 'Add a section with four frequently asked questions and short answers' },
    !has(/testimonial|“[^”]{30,}”/i) && { title: 'Add quotes', ask: 'Add a section with two short customer quotes, marked as examples' },
    !has(/how it works|step (?:1|one)/i) && { title: 'Add steps', ask: 'Add a section that explains how it works in three steps' },
    { title: 'Stronger headline', ask: 'Make the headline shorter and more direct' },
  ]).filter(Boolean).slice(0, 3);
}
