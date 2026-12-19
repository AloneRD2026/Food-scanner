(function (root) {
  'use strict';
  // sev: red = strong concern / banned somewhere, amber = caution. h = halal doubt, v = not vegetarian/vegan, m = maybe animal-derived
  var ADD = {
    E102: ['amber', 'Tartrazine (yellow dye)', 'Azo dye. EU requires a warning that it may affect activity and attention in children.'],
    E104: ['amber', 'Quinoline yellow (dye)', 'EU warning: may affect activity and attention in children.'],
    E110: ['amber', 'Sunset yellow (dye)', 'EU warning: may affect activity and attention in children.'],
    E122: ['amber', 'Carmoisine (red dye)', 'EU warning: may affect activity and attention in children.'],
    E124: ['amber', 'Ponceau 4R (red dye)', 'EU warning: may affect activity and attention in children.'],
    E129: ['amber', 'Allura red (dye)', 'EU warning: may affect activity and attention in children.'],
    E127: ['amber', 'Erythrosine (red dye)', 'Restricted in some countries; linked to thyroid effects at high intake.'],
    E123: ['red', 'Amaranth (red dye)', 'Banned as a food colour in the USA.'],
    E120: ['amber', 'Carmine (red from insects)', 'Made from cochineal insects: not vegetarian, and halal status is disputed.', { h: 1, v: 1 }],
    E150C: ['info', 'Caramel colour III', 'Processed caramel colour; ammonia process.'],
    E150D: ['amber', 'Caramel colour IV (sulphite ammonia)', 'May contain 4-MEI, a possible carcinogen at high levels.'],
    E171: ['red', 'Titanium dioxide', 'Banned as a food additive in the EU since 2022 over genotoxicity concerns.'],
    E211: ['amber', 'Sodium benzoate', 'Preservative; can form benzene with vitamin C; may affect children\'s behaviour with some dyes.'],
    E220: ['amber', 'Sulphur dioxide (sulphite)', 'Sulphites can trigger asthma and allergic reactions.'],
    E221: ['amber', 'Sodium sulphite', 'Sulphites can trigger asthma and allergic reactions.'],
    E223: ['amber', 'Sodium metabisulphite', 'Sulphites can trigger asthma and allergic reactions.'],
    E224: ['amber', 'Potassium metabisulphite', 'Sulphites can trigger asthma and allergic reactions.'],
    E228: ['amber', 'Potassium bisulphite', 'Sulphites can trigger asthma and allergic reactions.'],
    E249: ['amber', 'Potassium nitrite', 'Curing agent. Nitrites in processed meat are linked to cancer risk.'],
    E250: ['amber', 'Sodium nitrite', 'Curing agent. Nitrites in processed meat are linked to cancer risk.'],
    E251: ['amber', 'Sodium nitrate', 'Curing agent linked to nitrosamine formation.'],
    E252: ['amber', 'Potassium nitrate', 'Curing agent linked to nitrosamine formation.'],
    E320: ['amber', 'BHA', 'Antioxidant classed as possibly carcinogenic to humans (IARC 2B).'],
    E321: ['amber', 'BHT', 'Antioxidant; some studies raise concern at high intake.'],
    E407: ['amber', 'Carrageenan', 'Thickener; some people report digestive irritation.'],
    E433: ['amber', 'Polysorbate 80', 'Emulsifier; animal studies suggest effects on gut bacteria.'],
    E466: ['info', 'Carboxymethylcellulose', 'Emulsifier; may affect gut bacteria at high intake.'],
    E441: ['amber', 'Gelatine', 'Animal-derived (often pork or beef): not vegetarian; halal only if certified.', { h: 1, v: 1 }],
    E471: ['info', 'Mono- and diglycerides', 'Can be plant or animal derived (including pork fat). Check halal or vegan labelling.', { m: 1 }],
    E472: ['info', 'Esters of mono/diglycerides', 'Can be plant or animal derived.', { m: 1 }],
    E477: ['info', 'Propylene glycol esters', 'Can be plant or animal derived.', { m: 1 }],
    E542: ['amber', 'Edible bone phosphate', 'Made from animal bones: not vegetarian; halal needs certification.', { h: 1, v: 1 }],
    E570: ['info', 'Stearic acid', 'Can be animal or plant derived.', { m: 1 }],
    E621: ['amber', 'Monosodium glutamate (MSG)', 'Flavour enhancer; some people are sensitive. Often signals a highly processed product.'],
    E627: ['info', 'Disodium guanylate', 'Flavour enhancer, can be animal derived.', { m: 1 }],
    E631: ['info', 'Disodium inosinate', 'Flavour enhancer, can be animal (meat or fish) derived.', { m: 1 }],
    E635: ['info', 'Disodium ribonucleotides', 'Flavour enhancer, can be animal derived.', { m: 1 }],
    E904: ['amber', 'Shellac', 'Made from lac insects: not vegan; halal status is disputed.', { h: 1, v: 1 }],
    E920: ['amber', 'L-cysteine', 'Can be made from feathers or hair; check halal and vegetarian status.', { h: 1, v: 1 }],
    E924: ['red', 'Potassium bromate', 'Banned in the EU, UK and many countries (possible carcinogen).'],
    E950: ['amber', 'Acesulfame K', 'Artificial sweetener; long-term effects debated.'],
    E951: ['amber', 'Aspartame', 'Artificial sweetener classed as possibly carcinogenic (IARC 2B, 2023). Unsuitable for phenylketonuria.'],
    E952: ['red', 'Cyclamate', 'Artificial sweetener banned in the USA.'],
    E954: ['amber', 'Saccharin', 'Artificial sweetener.'],
    E955: ['amber', 'Sucralose', 'Artificial sweetener.'],
    E1105: ['amber', 'Lysozyme', 'Made from egg white: egg allergen, not vegan.', { v: 1 }]
  };
  var TXT = [
    [/palm\s*(kernel\s*)?(oil|fat)|palmitate/, 'amber', 'Palm oil', 'High in saturated fat and linked to deforestation.'],
    [/partially hydrogenated|hydrogenated/, 'red', 'Hydrogenated fat', 'Can contain artificial trans fats, which raise heart disease risk.'],
    [/high[- ]fructose|glucose[- ]fructose|fructose syrup|corn syrup|invert sugar|glucose syrup/, 'amber', 'Added sugar syrups', 'Highly refined sugars; a marker of ultra-processing.'],
    [/aspartame|acesulfame|sucralose|saccharin|cyclamate|sweeteners?/, 'amber', 'Artificial sweeteners', 'Zero-sugar sweeteners; long-term effects are still debated.'],
    [/monosodium glutamate|\bmsg\b|flavou?r enhancers?/, 'amber', 'Flavour enhancer (MSG)', 'Some people are sensitive; common in highly processed foods.'],
    [/artificial (flavou?rs?|colou?rs?)|artificially flavou?red/, 'amber', 'Artificial flavour or colour', 'Synthetic additives with no nutritional value.'],
    [/nitrites?|nitrates?|curing salt/, 'amber', 'Nitrite / nitrate curing', 'Linked to cancer risk in processed meat.'],
    [/sulph?ites?|sulphur dioxide|sulfur dioxide/, 'amber', 'Sulphites', 'Can trigger asthma and allergic reactions.'],
    [/caffeine|guarana|taurine/, 'amber', 'Caffeine or stimulants', 'Limit for children, pregnancy and sleep problems.']
  ];
  var HALAL_RED = /\bpork\b|\blard\b|\bbacon\b|\bham\b|\bswine\b|\bporcine\b/;
  var HALAL_AMB = /gelatin|gelatine|pepsin|rennet|carmine|cochineal|shellac|\balcohol\b|\bwine\b|\bbeer\b|\brum\b|brandy|whisk(e)?y|liqueur|vodka|\bsake\b|mirin|\bl-cysteine\b/;
  var ANIMAL = /\bmilk\b|whey|casein|lactose|\begg|honey|beef|chicken|\bfish\b|butter|cream|cheese|yogh?urt|gelatin|\bmeat\b|pork|lamb|anchov|shrimp|prawn|carmine|shellac/;

  function eKey(tag) { return String(tag || '').replace(/^[a-z]{2}:/, '').toUpperCase(); }
  function key(e) { var m = /^E(\d+)([A-Z]*)/.exec(e); return m ? ['E' + m[1] + m[2], 'E' + m[1]] : [e]; }
  function n(v) { return v == null || v === '' ? null : +v; }

  function analyse(p, opt) {
    opt = opt || {}; var out = [], seen = {};
    function add(sev, title, why) { if (seen[title]) return; seen[title] = 1; out.push({ sev: sev, title: title, why: why }); }
    var ing = String(p.ingredients_text_en || p.ingredients_text || '').toLowerCase();

    (p.additives_tags || []).forEach(function (t) {
      var k = key(eKey(t)), d = ADD[k[0]] || ADD[k[1]]; if (!d) return;
      var f = d[3] || {}, code = eKey(t);
      if (f.h && opt.halal !== false) add('amber', code + ' ' + d[1] + ' (halal check)', d[2]);
      else if (f.v && opt.vegan) add('amber', code + ' ' + d[1] + ' (not vegan)', d[2]);
      else if (f.m && (opt.halal !== false || opt.vegan)) add('info', code + ' ' + d[1], d[2]);
      else if (!f.h && !f.v && !f.m) add(d[0], code + ' ' + d[1], d[2]);
    });

    TXT.forEach(function (r) { if (r[0].test(ing)) add(r[1], r[2], r[3]); });
    if ((p.ingredients_analysis_tags || []).some(function (t) { return /(^|:)palm-oil$/.test(t); })) add('amber', 'Palm oil', 'High in saturated fat and linked to deforestation.');

    if (opt.halal !== false) {
      if (HALAL_RED.test(ing)) add('red', 'Pork-derived ingredient', 'Not halal. Listed in the ingredients.');
      var hm = HALAL_AMB.exec(ing); if (hm) add('amber', 'Halal check: ' + hm[0].trim(), 'Animal or alcohol-derived. Only halal if the pack carries a halal certification.');
    }
    if (opt.vegan && ANIMAL.test(ing)) add('amber', 'Contains animal-derived ingredient', 'Not suitable for a vegan diet.');

    var first = ing.split(',')[0] || '';
    if (/^\s*(sugar|glucose|syrup|dextrose|fructose|sucrose)/.test(first)) add('amber', 'Sugar is the first ingredient', 'The largest single ingredient by weight is sugar.');

    var all = ((p.allergens_tags || []).concat(p.traces_tags || [])).map(function (t) { return String(t).replace(/^[a-z]{2}:/, '').replace(/-/g, ' '); }).join(' ') + ' ' + ing;
    String(opt.allergens || '').toLowerCase().split(/[,;\n]+/).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (a) {
      if (all.indexOf(a) >= 0) add('red', 'Contains your allergen: ' + a, 'Matches your allergy list in Settings.');
    });

    var nu = p.nutriments || {}, s = n(nu.sugars_100g), f = n(nu.fat_100g), sf = n(nu['saturated-fat_100g']), sa = n(nu.salt_100g);
    if (s != null) { if (s > 22.5) add('red', 'Very high sugar (' + Math.round(s * 10) / 10 + ' g/100 g)', 'Above 22.5 g per 100 g is the red traffic-light level.'); else if (s > 5) add('amber', 'Medium to high sugar (' + Math.round(s * 10) / 10 + ' g/100 g)', 'Above 5 g per 100 g.'); }
    if (sf != null) { if (sf > 5) add('red', 'High saturated fat (' + Math.round(sf * 10) / 10 + ' g/100 g)', 'Above 5 g per 100 g is the red traffic-light level.'); else if (sf > 1.5) add('amber', 'Medium saturated fat (' + Math.round(sf * 10) / 10 + ' g/100 g)', 'Above 1.5 g per 100 g.'); }
    else if (f != null && f > 17.5) add('red', 'High fat (' + Math.round(f * 10) / 10 + ' g/100 g)', 'Above 17.5 g per 100 g.');
    if (sa != null) { if (sa > 1.5) add('red', 'High salt (' + Math.round(sa * 100) / 100 + ' g/100 g)', 'Above 1.5 g per 100 g is the red traffic-light level.'); else if (sa > 0.3) add('amber', 'Medium salt (' + Math.round(sa * 100) / 100 + ' g/100 g)', 'Above 0.3 g per 100 g.'); }

    if (+p.nova_group === 4) add('amber', 'Ultra-processed (NOVA 4)', 'Made mostly from industrial ingredients and additives.');
    var ns = String(p.nutriscore_grade || '').toLowerCase();
    if (ns === 'e') add('red', 'Nutri-Score E', 'Lowest nutrition quality grade.'); else if (ns === 'd') add('amber', 'Nutri-Score D', 'Below-average nutrition quality grade.');

    var rank = { red: 0, amber: 1, info: 2 };
    out.sort(function (a, b) { return rank[a.sev] - rank[b.sev]; });
    var c = { red: 0, amber: 0, info: 0 }; out.forEach(function (x) { c[x.sev]++; });
    return { flags: out, counts: c };
  }
  var api = { analyse: analyse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Flags = api;
})(typeof window !== 'undefined' ? window : this);
