// Reads recipes written as Markdown (.md) or plain text, such as the ones Claude writes.
// Give it text, get back recipes in the same shape the other importers use.
(() => {
  'use strict';

  const CATEGORIES = ['Produce', 'Meat', 'Dairy', 'Bakery', 'Pantry', 'Frozen', 'Other'];
  const COURSE_WORDS = [
    ['side', /\bsides?\b/i], ['app', /\b(app|apps|appetizers?|starters?|snacks?)\b/i],
    ['dessert', /\bdesserts?\b/i], ['entree', /\b(entr[eé]es?|mains?|dinners?)\b/i]
  ];
  const INGREDIENT_HEAD = /^(ingredients?|ingredient list|what you(?:'|’)?ll need|what you need|shopping list)\b/i;
  const STEP_HEAD = /^(directions?|instructions?|method|steps?|preparation|how to make(?: it)?|cooking (?:steps|instructions|directions)|procedure)\b/i;
  const NOTE_HEAD = /^(notes?|tips?|chef(?:'|’)?s notes?|cook(?:'|’)?s notes?|recipe notes?|tips? (?:and|&) .*|storage|make ahead|variations?|substitutions?|leftovers?|serving suggestions?|to serve)\b/i;

  const META = [
    ['servings', /^(servings?|serves|yields?|makes|portions?)$/i],
    ['prep', /^(prep|prep(?:aration)? time|active time|hands on time)$/i],
    ['cook', /^(cook|cook(?:ing)? time|bake time|baking time|grill time)$/i],
    ['total', /^(total|total time|time|ready in)$/i],
    ['cuisine', /^cuisine$/i],
    ['dish', /^(dish|dish type|protein|type)$/i],
    ['course', /^(course|category|meal)$/i],
    ['difficulty', /^(difficulty|level|skill level)$/i],
    ['source', /^(source|url|link|source url|recipe source)$/i],
    ['title', /^(title|name|recipe|recipe name)$/i],
    ['tags', /^(tags|keywords)$/i]
  ];

  const NUM = '(?:\\d+\\s+\\d+\\s*[/⁄]\\s*\\d+|\\d+\\s*[/⁄]\\s*\\d+|\\d*\\s?[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\\d+(?:\\.\\d+)?)';
  const UNIT = '(?:cups?|c\\.|tablespoons?|tbsps?\\.?|tbs\\.?|teaspoons?|tsps?\\.?|fluid ounces?|fl\\.? oz\\.?|ounces?|oz\\.?|pounds?|lbs?\\.?|grams?|g\\.?|kilograms?|kg\\.?|milliliters?|ml\\.?|liters?|l\\.?|pints?|pt\\.?|quarts?|qt\\.?|gallons?|cloves?|cans?|jars?|bottles?|packages?|packets?|pkgs?\\.?|bags?|boxes|box|containers?|bunch(?:es)?|pinch(?:es)?|dash(?:es)?|handfuls?|slices?|stalks?|ribs?|heads?|sprigs?|sticks?|ears?|fillets?|pieces?)';
  // Second word in an amount like 14 oz jar or 1 lb bag.
  const CONTAINER = '(?:cans?|jars?|bottles?|packages?|packets?|pkgs?\\.?|bags?|boxes|box|containers?|tubs?)';
  const AMOUNT = `(?:about |approx\\.? |~\\s?)?${NUM}(?:\\s*(?:[-–—]|to|or)\\s*${NUM})?(?:\\s*\\([^)]*\\d[^)]*\\))?(?:(?:\\s*|-)${UNIT}(?![a-z])(?:\\s+${CONTAINER}(?![a-z]))?)?`;
  const QTY_FIRST = new RegExp(`^(${AMOUNT}|(?:a|an) (?:pinch|dash|handful|splash|drizzle))(?:\\s+of)?\\s+(.+)$`, 'i');
  const QTY_ONLY = new RegExp(`^${AMOUNT}$`, 'i');

  function squeeze(value) {
    return String(value ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Drops Markdown marks and keeps the words.
  function plain(value) {
    return squeeze(String(value ?? '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~|`)/g, '')
      .replace(/(^|[\s(])[*_](?=\S)([^*_]+?)[*_](?=$|[\s).,;:!?])/g, '$1$2')
      .replace(/\\([\\`*_{}[\]()#+.!|-])/g, '$1'));
  }

  function headingText(value) {
    return plain(value).replace(/^[^\p{L}\p{N}]+/u, '').replace(/[\s:#]+$/, '');
  }

  function minutes(value) {
    const text = squeeze(value).toLowerCase();
    if (!text) return 0;
    const clock = text.match(/^(\d+):(\d{2})$/);
    if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
    // For a range such as 20 to 25 minutes, use the longer time.
    const last = text.replace(/(\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)/g, '$2').replace(/(\d+)\s*½/g, '$1.5').replace(/(\d+)\s+1\/2/g, '$1.5');
    const hours = last.match(/(\d+(?:\.\d+)?)\s*h(?:ou)?r?s?\b/);
    const mins = last.match(/(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?\b/);
    if (hours || mins) return Math.round(Number(hours?.[1] || 0) * 60 + Number(mins?.[1] || 0));
    const bare = last.match(/^(\d+)$/);
    return bare ? Number(bare[1]) : 0;
  }

  function metaKey(label) {
    const text = headingText(label);
    const hit = META.find(([, rule]) => rule.test(text));
    return hit ? hit[0] : null;
  }

  // "**Serves:** 4 | Prep: 15 min" becomes [['servings', '4'], ['prep', '15 min']].
  function metaPairs(line) {
    const text = plain(line).replace(/^[-*+•]\s+/, '').replace(/^\||\|$/g, '');
    const out = [];
    text.split(/\s*[|•·]\s*|\s{3,}/).forEach(part => {
      const colon = part.match(/^([^:]{2,24}):\s*(.+)$/);
      const key = colon ? metaKey(colon[1]) : null;
      if (key) { out.push([key, colon[2].trim()]); return; }
      const serves = part.match(/^(?:serves|makes)\s+(\d.*)$/i);
      if (serves) { out.push(['servings', serves[1]]); return; }
      const count = part.match(/^(\d+(?:\s*(?:-|–|to)\s*\d+)?)\s+servings?$/i);
      if (count) out.push(['servings', count[1]]);
    });
    return out;
  }

  function categoryName(text) {
    const word = headingText(text).toLowerCase();
    const direct = CATEGORIES.find(c => c.toLowerCase() === word);
    if (direct) return direct;
    if (/^(meat|protein|proteins|seafood|fish|meat (?:and|&) seafood)$/.test(word)) return 'Meat';
    if (/^(dry goods|spices|spices (?:and|&) seasonings|seasonings|canned goods)$/.test(word)) return 'Pantry';
    if (/^(dairy (?:and|&) eggs|vegetables|veggies|fruit)$/.test(word)) return word.startsWith('dairy') ? 'Dairy' : 'Produce';
    return '';
  }

  function guessCategory(name) {
    const guess = text => window.MealzRecipeKeeper?.splitIngredient?.(text)?.category || 'Pantry';
    const first = guess(name);
    if (first !== 'Pantry') return first;
    // The shared rules list single words, so try again with carrots as carrot.
    return guess(name.replace(/([a-z]{2,})oes\b/gi, '$1o').replace(/([a-z]{2,})ies\b/gi, '$1y').replace(/([a-z]{2,}[^s\s])s\b/gi, '$1'));
  }

  function ingredientFrom(line, category = '') {
    const text = plain(line).replace(/^\[[ xX]?\]\s*/, '').replace(/\|/g, ' ').trim();
    if (!text) return null;
    const front = squeeze(text).match(QTY_FIRST);
    let amount = '';
    let name = squeeze(text);
    if (front) { amount = front[1]; name = front[2]; }
    else {
      // "Chicken thighs: 2 lb" or "Chicken thighs (2 lb)"
      const back = name.match(/^(.+?)\s*(?::|\s[-–—]\s)\s*([^:]+)$/) || name.match(/^(.+?)\s*\(([^()]+)\)$/);
      if (back && QTY_ONLY.test(back[2].trim())) { name = back[1].trim(); amount = back[2].trim(); }
    }
    return { amount: squeeze(amount), name, category: category || guessCategory(name) };
  }

  function tableCells(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(plain);
  }

  function isTableRule(line) {
    return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('-');
  }

  // Works out which column is which, with or without a header row.
  function ingredientsFromTable(lines, category) {
    const ruled = lines.findIndex(isTableRule);
    let rows = lines.filter(l => !isTableRule(l)).map(tableCells);
    let col = null;
    const head = rows[0] || [];
    if (ruled === 1 || head.some(c => /^(ingredients?|item|amount|qty|quantity)$/i.test(c))) {
      const find = rule => head.findIndex(c => rule.test(c));
      col = {
        name: find(/ingredient|item|name/i), amount: find(/amount|qty|quantity|measure/i),
        unit: find(/^units?$/i), category: find(/category|aisle|section|department/i), note: find(/notes?|prep/i)
      };
      rows = rows.slice(1);
      if (col.name < 0) col = null;
    }
    return rows.map(cells => {
      if (col) {
        const at = i => (i >= 0 ? cells[i] || '' : '');
        const name = [at(col.name), at(col.note)].filter(Boolean).join(', ');
        if (!at(col.name)) return null;
        const cat = categoryName(at(col.category)) || category || guessCategory(at(col.name));
        const amount = squeeze(`${at(col.amount)} ${at(col.unit)}`);
        return amount ? { amount, name, category: cat } : ingredientFrom(name, cat);
      }
      const [amount = '', name = '', cat = ''] = cells;
      if (!name) return ingredientFrom(amount, category);
      return { amount, name, category: categoryName(cat) || category || guessCategory(name) };
    }).filter(i => i && i.name);
  }

  function parseIngredients(lines) {
    const out = [];
    let category = '';
    for (let i = 0; i < lines.length; i += 1) {
      const { text, heading } = lines[i];
      if (!text.trim()) continue;
      if (heading) { category = categoryName(text); continue; }
      if (text.includes('|')) {
        const block = [];
        while (i < lines.length && lines[i].text.includes('|') && !lines[i].heading) { block.push(lines[i].text); i += 1; }
        i -= 1;
        out.push(...ingredientsFromTable(block, category));
        continue;
      }
      const marked = /^\s*(?:[-*+•]|\d+[.)])\s+/.test(text);
      const body = text.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '');
      const words = plain(body);
      // "For the sauce:" is a group label, not something to buy.
      if (/:$/.test(words) || (!marked && /^for (?:the )?/i.test(words) && words.length < 40)) { category = categoryName(words); continue; }
      const item = ingredientFrom(body, category);
      if (item) out.push(item);
    }
    return out;
  }

  function parseSteps(lines) {
    const out = [];
    let group = '';
    let open = false;
    lines.forEach(({ text, heading }) => {
      if (!text.trim()) { open = false; return; }
      if (heading) { group = headingText(text).replace(/^step\s*\d+\s*[.:)]?\s*/i, ''); open = false; return; }
      const item = text.match(/^(\s*)(?:[-*+•]|\d+[.)]|step\s*\d+\s*[.:)])\s+(.*)$/i);
      const words = plain(item ? item[2] : text).replace(/^\[[ xX]?\]\s*/, '');
      if (!words) return;
      const nested = item && item[1].replace(/\t/g, '    ').length >= 2;
      const indented = !item && /^\s{2,}/.test(text);
      if (out.length && (nested || indented || (!item && open))) {
        const last = out[out.length - 1];
        out[out.length - 1] = `${last}${/[.!?:;,]$/.test(last) || !nested ? '' : '.'} ${words}`;
        open = true;
        return;
      }
      out.push(group ? `${group}: ${words}` : words);
      group = '';
      open = true;
    });
    return out;
  }

  function parseNotes(lines) {
    return parseSteps(lines.map(l => (l.heading ? { text: '' } : l))).map(note => `Recipe note: ${note}`);
  }

  function splitFrontMatter(text) {
    const match = text.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
    if (!match || !/^[\w ]+:/m.test(match[1])) return { pairs: [], body: text };
    const pairs = [];
    let listKey = null;
    match[1].split('\n').forEach(line => {
      const item = line.match(/^\s+-\s+(.+)$|^-\s+(.+)$/);
      if (item && listKey === 'tags') { pairs.push(['tags', item[1] || item[2]]); return; }
      const pair = line.match(/^([\w ]+):\s*(.*)$/);
      if (!pair) return;
      const key = metaKey(pair[1].replace(/_/g, ' ').replace(/ minutes$/i, ''));
      listKey = key;
      const value = pair[2].trim().replace(/^["']|["']$/g, '');
      if (key && value) pairs.push([key, value.replace(/^\[|\]$/g, '')]);
    });
    return { pairs, body: text.slice(match[0].length) };
  }

  // Turns the text into lines that know whether they are a heading. A line that is
  // only bold text, or only a section name, counts as a heading too.
  function toLines(body) {
    return body.split('\n').map(raw => {
      const hash = raw.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
      if (hash) return { text: hash[2], heading: hash[1].length };
      const bold = raw.trim().match(/^(?:\*\*|__)([^*_]+)(?:\*\*|__):?$/);
      if (bold && !metaPairs(raw).length) return { text: bold[1], heading: 7 };
      const words = headingText(raw);
      const isName = !/^\s*([-*+•]|\d+[.)])\s/.test(raw) && words.length < 32 && !/[.!?]$/.test(raw.trim())
        && !/:\s*\S/.test(plain(raw));
      if (isName && [INGREDIENT_HEAD, STEP_HEAD, NOTE_HEAD].some(rule => (words.match(rule)?.[0] || '').length === words.length && words)) return { text: words, heading: 7 };
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) return { text: '' };
      return { text: raw.replace(/^\s*>\s?/, '') };
    });
  }

  function sectionKind(text) {
    const words = headingText(text);
    if (INGREDIENT_HEAD.test(words)) return 'ingredients';
    if (STEP_HEAD.test(words) && !/^step\s*\d/i.test(words)) return 'steps';
    if (NOTE_HEAD.test(words)) return 'notes';
    return null;
  }

  function parseOne(lines, startPairs, fallbackName) {
    const meta = {};
    const tags = [];
    const setMeta = pairs => pairs.forEach(([key, value]) => {
      if (key === 'tags') tags.push(...value.split(',').map(plain).filter(Boolean));
      else if (!meta[key]) meta[key] = value;
    });
    setMeta(startPairs);
    const parts = { ingredients: [], steps: [], notes: [] };
    let section = null;
    let level = 0;
    let title = meta.title || '';
    let source = '';

    lines.forEach(line => {
      if (line.heading) {
        const kind = sectionKind(line.text);
        if (kind) { section = kind; level = line.heading; return; }
        if (!title && !section) { title = headingText(line.text).replace(/^recipe\s*:\s*/i, ''); return; }
        // A smaller heading, or a bold line, is a group inside the section it is in.
        // One at the same size starts something Mealz does not keep, such as Nutrition.
        if (section && section !== 'skip' && line.heading > level) { parts[section].push(line); return; }
        // "Step 1: Brown the meat" style headings stay with the directions.
        if (section === 'steps' && /^step\s*\d/i.test(headingText(line.text))) { parts.steps.push(line); return; }
        section = section && section !== 'skip' && line.heading === 7 ? section : 'skip';
        if (section !== 'skip') parts[section].push(line);
        return;
      }
      const url = line.text.match(/https?:\/\/[^\s)>\]]+/);
      const pairs = section === 'ingredients' || section === 'steps' ? [] : metaPairs(line.text);
      if (pairs.length) {
        if (url && pairs.some(([key]) => key === 'source')) source = source || url[0];
        setMeta(pairs);
        return;
      }
      if (section && section !== 'skip') parts[section].push(line);
      else if (!title && !section && plain(line.text)) title = headingText(line.text);
    });

    const ingredients = parseIngredients(parts.ingredients);
    const steps = [...parseSteps(parts.steps), ...parseNotes(parts.notes)];
    const prep = minutes(meta.prep);
    const total = minutes(meta.total);
    const cook = meta.cook ? minutes(meta.cook) : Math.max(0, total - prep);
    const courseText = plain(meta.course || '');
    const course = (COURSE_WORDS.find(([, rule]) => rule.test(courseText)) || [null])[0];
    const servings = Number((String(meta.servings || '').match(/\d+/) || [])[0]) || null;
    const link = String(meta.source || '').match(/https?:\/\/[^\s)>\]]+/);
    const difficulty = /very easy/i.test(meta.difficulty || '') ? 'Very Easy'
      : /easy|beginner/i.test(meta.difficulty || '') ? 'Easy'
        : /moderate|medium|intermediate|hard|advanced|difficult/i.test(meta.difficulty || '') ? 'Moderate'
          : prep + cook && prep + cook <= 35 ? 'Very Easy' : 'Easy';

    const recipe = {
      name: plain(title) || fallbackName || '',
      cuisine: plain(meta.cuisine || ''),
      prep_minutes: Math.min(240, prep),
      cook_minutes: Math.min(360, cook),
      difficulty, favorite: false, rating: '', is_new: true,
      servings, course, ingredients, steps,
      source_url: source || (link ? link[0] : '')
    };
    const dish = plain(meta.dish || '');
    recipe.dish_type = dish ? dish[0].toUpperCase() + dish.slice(1)
      : (window.MealzRecipeKeeper?.inferDishType?.({ name: recipe.name, ingredients }) || 'Other');
    recipe.tags = [...new Set([`dish:${recipe.dish_type}`, ...tags])];
    return recipe;
  }

  // One file can hold several recipes, each starting with its own # title.
  function splitRecipes(lines) {
    for (const size of [1, 2]) {
      const starts = lines.map((l, i) => (l.heading === size && !sectionKind(l.text) ? i : -1)).filter(i => i >= 0);
      const chunks = starts.map((s, i) => lines.slice(s, starts[i + 1] ?? lines.length));
      const real = chunks.filter(c => c.some(l => l.heading && sectionKind(l.text) === 'ingredients'));
      if (real.length > 1) return real;
    }
    return [lines];
  }

  function nameFromFile(fileName) {
    const base = squeeze(String(fileName || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' '));
    return base ? base[0].toUpperCase() + base.slice(1) : '';
  }

  // Returns every recipe found. Each one may have problems: a list of what is missing.
  function parse(text, fileName = '') {
    let source = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    const fence = source.match(/^```[a-z]*\n([\s\S]*?)\n```$/i);
    if (fence) source = fence[1].trim();
    if (!source) return [];
    const { pairs, body } = splitFrontMatter(source);
    const chunks = splitRecipes(toLines(body));
    return chunks.map(lines => {
      const recipe = parseOne(lines, chunks.length === 1 ? pairs : [], nameFromFile(fileName));
      const problems = [];
      if (!recipe.name) problems.push('a name');
      if (!recipe.ingredients.length) problems.push('ingredients');
      if (!recipe.steps.length) problems.push('directions');
      return { recipe, problems };
    });
  }

  window.MealzMarkdown = { parse, guessCategory };
})();
