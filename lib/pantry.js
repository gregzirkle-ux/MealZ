// Mealz pantry rules: matches grocery names to pantry names and works out what
// the pantry already covers. Works in the browser (window.MealzPantry) and in Node.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MealzPantry = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LEVELS = ['have', 'low', 'out'];
  const HERBS = 'basil|cilantro|parsley|dill|mint|thyme|rosemary|sage|oregano|chives?|tarragon|bay lea(?:f|ves)';

  // Things you pour, scoop or shake. Nobody counts these, so they are Have, Low or Out.
  const LEVEL_RULE = new RegExp([
    '\\b(?:salt|peppercorns?|flour|sugar|rice|quinoa|oats?|oatmeal|cornstarch|cornmeal|breadcrumbs?|panko|baking (?:soda|powder)|yeast|cocoa)\\b',
    '\\b(?:black|white|cayenne|ground|lemon) pepper\\b', '\\bpepper flakes\\b',
    '\\b(?:oil|vinegar|honey|syrup|molasses|ketchup|mustard|mayo|mayonnaise|relish|hot sauce|soy sauce|tamari|fish sauce|oyster sauce|hoisin|worcestershire|sriracha|bbq sauce|barbecue sauce|salad dressing|dressing|vanilla|extract)\\b',
    '\\b(?:powder|seasoning|spice|paprika|cumin|cinnamon|turmeric|nutmeg|cloves, ground|ground cloves|curry|garam masala|italian seasoning|allspice|cardamom|coriander seed|sesame seeds?|bouillon)\\b',
    `\\b(?:dried|ground) (?:${HERBS}|ginger|mustard|coriander)\\b`, '\\boregano\\b', '\\bbay lea(?:f|ves)\\b', '\\bmilk\\b(?!.*\\b(?:coconut|condensed|evaporated)\\b)', '\\bnut butter\\b', '\\bpeanut butter\\b'
  ].join('|'), 'i');
  const COUNT_FIRST = /\b(?:coconut milk|condensed milk|evaporated milk|rice noodles?|rice paper|rice vinegar noodles?|taco seasoning packets?|sugar snap peas?|cauliflower rice|bell pepper|sausage)\b/i;

  // Different names for the same grocery. The right side is what both become.
  const SAME = [
    [/^(?:kosher|sea|table|fine|coarse|flaky|iodized)(?: (?:kosher|sea))? salt$/, 'salt'],
    [/^(?:freshly )?(?:ground |cracked )*(?:black )?pepper$/, 'black pepper'],
    [/^(?:all purpose|plain|white|ap) flour$/, 'flour'],
    [/^(?:granulated|white|cane)(?: white)? sugar$/, 'sugar'],
    [/^(?:yellow|white|sweet|brown|vidalia) onion$/, 'onion'],
    [/^(?:scallion|spring onion|green onion)$/, 'green onion'],
    [/^(?:garlic clove|clove garlic|clove of garlic|garlic bulb|garlic head|head garlic)$/, 'garlic'],
    [/^(?:light |pure )?olive oil$/, 'olive oil'],
    [/^(chicken|beef|vegetable) stock$/, '$1 broth'],
    [/^(?:crushed )?red pepper flake$|^chili flake$|^red chili flake$/, 'red pepper flake'],
    [/^corn starch$/, 'cornstarch'],
    [/^(?:mayo|mayonnaise)$/, 'mayonnaise'],
    [/^(?:long grain )?white rice$/, 'rice'],
    [/^garbanzo bean$/, 'chickpea'],
    [/^(?:2%|1%|whole|skim|nonfat|reduced fat) milk$/, 'milk']
  ];

  const DROP = /\b(?:extra virgin|extra large|low sodium|reduced sodium|no salt added|all natural|large|medium|small|jumbo|organic|raw|ripe|boneless|skinless|unsalted|salted|freshly|good quality|store bought)\b/g;

  function singular(word) {
    if (/^(?:hummus|asparagus|couscous|molasses|swiss|bass|octopus|citrus|brussels)$/.test(word)) return word;
    if (/leaves$/.test(word)) return word.replace(/leaves$/, 'leaf');
    if (/loaves$/.test(word)) return word.replace(/loaves$/, 'loaf');
    if (/(?:tomato|potato|mango)es$/.test(word)) return word.replace(/es$/, '');
    if (/[a-z]{2,}ies$/.test(word) && !/^(?:cookies|brownies|smoothies)$/.test(word)) return word.replace(/ies$/, 'y');
    if (/(?:ch|sh|x|ss)es$/.test(word)) return word.replace(/es$/, '');
    if (/[^s]s$/.test(word) && word.length > 3) return word.replace(/s$/, '');
    return word;
  }

  const seen = new Map();

  // The name used to decide whether two groceries are the same thing.
  function canonical(name) {
    const raw = String(name || '');
    if (!seen.has(raw)) {
      if (seen.size > 5000) seen.clear();
      seen.set(raw, workOutName(raw));
    }
    return seen.get(raw);
  }

  function workOutName(name) {
    let text = String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(',')[0]
      .replace(/[-–—_]/g, ' ').replace(/[^\p{L}\p{N}%& ]/gu, '').replace(/\s+/g, ' ').trim();
    text = text.replace(DROP, ' ').replace(new RegExp(`\\bfresh\\b(?!\\s+(?:${HERBS})\\b)`, 'g'), ' ')
      .replace(/\bcanned (?=diced|crushed|whole|stewed)/g, ' ').replace(/\s+/g, ' ').trim();
    text = text.split(' ').map(singular).join(' ');
    for (const [rule, to] of SAME) if (rule.test(text)) return text.replace(rule, to);
    return text || String(name || '').toLowerCase().trim();
  }

  function guessKind(name) {
    const text = String(name || '');
    return !COUNT_FIRST.test(text) && LEVEL_RULE.test(text) ? 'level' : 'count';
  }

  // Keeps only values the database accepts.
  function cleanItem(item = {}) {
    const kind = item.kind === 'level' || item.kind === 'count' ? item.kind : guessKind(item.name);
    const qty = item.qty === '' || item.qty == null ? 1 : Number(item.qty);
    return {
      name: String(item.name || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      category: String(item.category || 'Pantry'),
      kind,
      level: kind === 'level' ? (LEVELS.includes(item.level) ? item.level : 'have') : null,
      qty: kind === 'count' ? Math.round(Math.max(0, Math.min(9999, Number.isFinite(qty) ? qty : 1)) * 100) / 100 : null,
      unit: kind === 'count' ? String(item.unit || '').trim().toLowerCase().slice(0, 20) : ''
    };
  }

  // Adds the few everyday conversions recipes need, so a head of garlic can cover cloves.
  function measureFor(rows, U) {
    const m = U.emptyMeasure();
    rows.forEach(row => {
      const unit = U.normalizeUnit(row.unit);
      const qty = Number(row.qty) || 0;
      const key = canonical(row.name);
      if (key === 'garlic' && (unit === 'head' || unit === '')) U.addToMeasure(m, qty * 10, 'clove');
      else if (key === 'butter' && unit === 'stick') U.addToMeasure(m, qty * 8, 'tbsp');
      else if (key === 'butter' && U.dimensionOf(unit) === 'weight') U.addToMeasure(m, qty * U.WEIGHT[unit] * 2, 'tbsp');
      else U.addToMeasure(m, qty, unit);
    });
    return m;
  }

  function sameTerms(key, measure, U) {
    if (!measure || (key !== 'garlic' && key !== 'butter')) return measure;
    const m = U.combineMeasures(measure, null);
    if (key === 'garlic') {
      m.c.clove = (m.c.clove || 0) + (m.c.head || 0) * 10 + (m.c[''] || 0);
      delete m.c.head; delete m.c[''];
    } else {
      m.v += (m.c.stick || 0) * 24 + m.w * 6; m.w = 0; delete m.c.stick;
      if (m.v && !m.vu.length) m.vu.push('tbsp');
    }
    return m;
  }

  // need: { name, measure, amount } from the grocery list. pantry: all pantry rows.
  // reserved: a measure for the same grocery already spoken for by earlier dinners.
  // Returns status: covered (nothing to buy), partial (buy less), low (staple running
  // low), check (have some, amounts cannot be compared) or none.
  function coverage(need, pantry, U, prefs, reserved = null) {
    const key = canonical(need.name);
    const rows = pantry.filter(p => canonical(p.name) === key);
    const levels = rows.filter(p => p.kind === 'level');
    if (levels.some(p => p.level === 'have')) return { status: 'covered', have: 'Have it' };
    const counted = rows.filter(p => p.kind === 'count' && Number(p.qty) > 0);
    if (!counted.length) return levels.some(p => p.level === 'low') ? { status: 'low', have: 'Running low' } : { status: 'none', have: '' };

    const label = counted.map(p => U.formatLineAmount(p.qty, p.unit, prefs)).join(' + ');
    const have = `Have ${label}`;
    const want = sameTerms(key, need.measure, U);
    if (!want || U.isEmptyMeasure(want)) return { status: need.amount ? 'check' : 'covered', have };

    const got = measureFor(counted, U);
    const held = sameTerms(key, reserved, U);
    const minus = (a, b) => Math.max(0, (Number(a) || 0) - (Number(b) || 0));
    const free = { v: minus(got.v, held?.v), w: minus(got.w, held?.w), c: {} };
    Object.entries(got.c).forEach(([unit, qty]) => { free.c[unit] = minus(qty, held?.c?.[unit]); });

    const parts = [];
    if (want.v > 0) parts.push([want.v, free.v, got.v > 0]);
    if (want.w > 0) parts.push([want.w, free.w, got.w > 0]);
    Object.entries(want.c).forEach(([unit, qty]) => { if (qty > 0) parts.push([qty, free.c[unit] || 0, (got.c[unit] || 0) > 0]); });
    if (!parts.some(([, , comparable]) => comparable)) return { status: 'check', have };
    const enough = ([wanted, on]) => on >= wanted * 0.98;
    const exact = !(need.extras || []).length;
    if (exact && parts.every(enough)) return { status: 'covered', have };
    if (!parts.some(([, on]) => on > 0)) return { status: 'none', have: 'Saved for an earlier dinner' };

    const buy = U.emptyMeasure();
    const left = (wanted, on) => (on >= wanted * 0.98 ? 0 : wanted - on);
    buy.v = left(want.v, free.v); buy.vu = [...(want.vu || [])];
    buy.w = left(want.w, free.w);
    Object.entries(want.c).forEach(([unit, qty]) => { const n = left(qty, free.c[unit] || 0); if (n > 0) buy.c[unit] = n; });
    return { status: exact ? 'partial' : 'check', have, buy };
  }

  // Reads a plain amount such as "2 lb" or "1 1/2 cups + 1 cup". Anything less clear returns null.
  function readAmount(text, U) {
    const parts = String(text || '').split(' + ').filter(Boolean);
    if (!parts.length) return null;
    const m = U.emptyMeasure();
    for (const part of parts) {
      const hit = part.trim().match(/^(?:(\d+)\s+)?(\d+)\/(\d+)(?:\s+([a-z ]+?)\.?)?$|^(\d+(?:\.\d+)?)(?:\s*([a-z ]+?)\.?)?$/i);
      if (!hit) return null;
      const qty = hit[5] != null ? Number(hit[5]) : Number(hit[1] || 0) + Number(hit[2]) / Number(hit[3]);
      if (!Number.isFinite(qty)) return null;
      U.addToMeasure(m, qty, U.normalizeUnit(hit[6] || hit[4] || ''));
    }
    return U.isEmptyMeasure(m) ? null : m;
  }

  // Common things to tap when setting up. Each is Have, Low or Out unless it is counted.
  const STAPLES = [
    ['Spices', 'Pantry', ['Salt', 'Black pepper', 'Garlic powder', 'Onion powder', 'Paprika', 'Smoked paprika', 'Chili powder', 'Cumin', 'Dried oregano', 'Italian seasoning', 'Red pepper flakes', 'Cinnamon', 'Cayenne pepper', 'Dried thyme', 'Bay leaves']],
    ['Oils and sauces', 'Pantry', ['Olive oil', 'Vegetable oil', 'Avocado oil', 'Sesame oil', 'Soy sauce', 'Worcestershire sauce', 'Hot sauce', 'Red wine vinegar', 'Apple cider vinegar', 'Balsamic vinegar', 'Honey', 'Ketchup', 'Mustard', 'Mayonnaise']],
    ['Baking', 'Pantry', ['Flour', 'Sugar', 'Brown sugar', 'Baking powder', 'Baking soda', 'Cornstarch', 'Vanilla extract', 'Breadcrumbs']],
    ['Grains', 'Pantry', ['Rice', 'Brown rice', 'Quinoa', 'Oats']],
    ['Fridge', 'Dairy', ['Milk']]
  ];

  return { LEVELS, STAPLES, canonical, guessKind, cleanItem, coverage, readAmount };
});
