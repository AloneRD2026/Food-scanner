(function () {
  'use strict';
  var L = window.Logic;
  var VERSION = '1.2.0';
  try { if (window.Android && Android.version) VERSION = Android.version(); } catch (e) {}
  document.getElementById('ver').textContent = 'v' + VERSION;

  function $(s) { return document.querySelector(s); }
  function sysDark() {
    try { if (window.Android && Android.isSystemDark) return !!Android.isSystemDark(); } catch (e) {}
    return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function applyTheme() {
    var t = (store('fs_settings') || {}).theme || 'system', dark = t === 'dark' || (t === 'system' && sysDark());
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    try { if (window.Android && Android.setTheme) Android.setTheme(dark); } catch (e) {}
  }
  window.onSystemTheme = applyTheme;
  try { if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { if (!(window.Android && Android.isSystemDark)) applyTheme(); }); } catch (e) {}
  applyTheme();
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(t) { var e = $('#toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(function () { e.style.display = 'none'; }, 2600); }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  var MODELS = [['gemini-flash-latest', 'Flash: fast, recommended'], ['gemini-flash-lite-latest', 'Flash-Lite: fastest, lightest'], ['gemini-pro-latest', 'Pro: smartest, slower']];
  function gModel() { return String(settings().model || 'gemini-flash-latest').replace(/^models\//, ''); }
  function settings() { var s = store('fs_settings') || {}; if (s.halal === undefined) s.halal = true; return s; }
  var view = 'scan', mode = 'barcode', stream = null, loopTimer = null;
  var video = $('#video'), work = document.createElement('canvas'), wctx = work.getContext('2d', { willReadFrequently: true });
  var cur = null; // current product context {code, p, src}

  /* ---------- camera ---------- */
  async function startCam() {
    if (stream) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Camera not available');
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    video.srcObject = stream;
    await video.play();
    var t = stream.getVideoTracks()[0], caps = {};
    try { caps = t.getCapabilities ? t.getCapabilities() : {}; } catch (e) {}
    try { if (caps.focusMode && caps.focusMode.indexOf('continuous') >= 0) await t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) {}
    $('#btnTorch').style.display = caps.torch ? '' : 'none';
    torchOn = false;
  }
  function stopCam() {
    clearTimeout(loopTimer); loopTimer = null;
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    video.srcObject = null;
  }
  var torchOn = false;
  $('#btnTorch').onclick = async function () {
    try { torchOn = !torchOn; await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: torchOn }] }); } catch (e) { toast('Torch not supported'); }
  };

  /* ---------- views ---------- */
  function show(v) {
    view = v;
    $('#vCam').style.display = (v === 'scan' || v === 'expiry') ? 'flex' : 'none';
    $('#vRes').style.display = v === 'result' ? 'block' : 'none';
    $('#vHist').style.display = v === 'history' ? 'block' : 'none';
    $('#vSet').style.display = v === 'settings' ? 'block' : 'none';
    $('#navScan').className = (v !== 'history' && v !== 'settings') ? 'on' : '';
    $('#navHist').className = v === 'history' ? 'on' : '';
  }

  async function goScan() {
    mode = 'barcode'; stopCam(); show('scan');
    $('#barcodePanel').style.display = ''; $('#expPanel').style.display = 'none';
    $('#frame').className = 'frame'; $('#camHint').textContent = 'Point the camera at the product barcode';
    try { await startCam(); scanLoop(); } catch (e) { $('#camHint').textContent = 'Camera unavailable. Allow camera permission, or type the barcode below.'; }
  }

  /* ---------- barcode ---------- */
  var hints = new Map();
  hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.EAN_8, ZXing.BarcodeFormat.UPC_A, ZXing.BarcodeFormat.UPC_E]);
  hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
  var reader = new ZXing.MultiFormatReader(); reader.setHints(hints);

  function decodeFrame() {
    var vw = video.videoWidth, vh = video.videoHeight; if (!vw) return null;
    var cw = Math.round(vw * 0.9), ch = Math.round(vh * 0.5), cx = Math.round((vw - cw) / 2), cy = Math.round((vh - ch) / 2);
    work.width = cw; work.height = ch; wctx.drawImage(video, cx, cy, cw, ch, 0, 0, cw, ch);
    try {
      var bmp = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.HTMLCanvasElementLuminanceSource(work)));
      return reader.decode(bmp).getText();
    } catch (e) { return null; }
  }
  function scanLoop() {
    clearTimeout(loopTimer);
    if (view !== 'scan' || mode !== 'barcode' || !stream) return;
    var code = decodeFrame();
    if (code) { try { navigator.vibrate && navigator.vibrate(60); } catch (e) {} openProduct(code); return; }
    loopTimer = setTimeout(scanLoop, 130);
  }
  $('#btnGo').onclick = function () {
    var c = $('#manual').value.replace(/\D/g, '');
    if (c.length < 6) { toast('Enter the full barcode number'); return; }
    openProduct(c);
  };

  /* ---------- lookup ---------- */
  var HOSTS = ['world.openfoodfacts.org', 'world.openproductsfacts.org', 'world.openbeautyfacts.org'];
  var FIELDS = 'code,product_name,product_name_en,generic_name,brands,quantity,serving_size,image_front_url,image_front_small_url,labels,labels_tags,categories,origins,manufacturing_places,countries,stores,packaging,ingredients_text,ingredients_text_en,allergens_tags,traces_tags,additives_tags,nutriscore_grade,nova_group,ecoscore_grade,environmental_score_grade,ingredients_analysis_tags,nutriments,expiration_date,conservation_conditions,link,ingredients_from_palm_oil_n,categories_tags,product_quantity,product_quantity_unit';

  async function lookup(code) {
    var netErr = false;
    for (var i = 0; i < HOSTS.length; i++) {
      try {
        var r = await fetch('https://' + HOSTS[i] + '/api/v2/product/' + code + '.json?fields=' + FIELDS);
        if (!r.ok) { if (r.status >= 500) netErr = true; continue; }
        var j = await r.json();
        if (j.status === 1 && j.product) return { p: j.product, src: HOSTS[i] };
      } catch (e) { netErr = true; }
    }
    return netErr ? { error: true } : null;
  }

  async function openProduct(code) {
    stopCam(); show('result');
    $('#vRes').innerHTML = '<div class="spin">Looking up ' + esc(code) + '…</div>';
    var r = await lookup(code);
    if (r && r.error) {
      $('#vRes').innerHTML = '<div class="card"><h3>No connection</h3>Could not reach the product database. Check your internet and try again.<div class="row"><button class="btn" id="bRetry">Retry</button><button class="btn ghost" id="bBack">Back</button></div></div>';
      $('#bRetry').onclick = function () { openProduct(code); }; $('#bBack').onclick = goScan; return;
    }
    cur = { code: code, p: r ? r.p : null, src: r ? r.src : null };
    if (r) addHistory(cur);
    render();
  }

  /* ---------- rendering ---------- */
  function clean(t) { return String(t || '').replace(/^[a-z]{2}:/, '').replace(/-/g, ' '); }
  function kv(k, v) { return v ? '<div class="kv"><span>' + esc(k) + '</span><span>' + esc(v) + '</span></div>' : ''; }
  function grade(g, label) {
    g = String(g || '').toUpperCase();
    if (!/^[A-E]$/.test(g)) return '';
    return '<div style="margin:6px 0"><span class="score s' + g + '">' + g + '</span>' + esc(label) + '</div>';
  }
  var NOVA = { 1: 'Unprocessed or minimally processed', 2: 'Processed culinary ingredient', 3: 'Processed food', 4: 'Ultra-processed food' };
  var NUTR = [['energy-kcal', 'Energy', 'kcal'], ['fat', 'Fat', 'g'], ['saturated-fat', 'Saturated fat', 'g'], ['carbohydrates', 'Carbohydrates', 'g'], ['sugars', 'Sugars', 'g'], ['fiber', 'Fibre', 'g'], ['proteins', 'Protein', 'g'], ['salt', 'Salt', 'g'], ['sodium', 'Sodium', 'g']];

  function expiryCard() {
    var e = (store('fs_expiry') || {})[cur.code];
    var h = '<div class="card"><h3>Expiry date</h3>';
    if (e) {
      var d = L.daysUntil(e.iso), st = L.expiryStatus(d);
      h += '<span class="badge big ' + st.cls + '">' + esc(st.text) + '</span>';
      h += kv('Date', e.iso + (e.monthOnly ? ' (end of month)' : '')) + '<div class="note">Saved on this phone for this barcode.</div>';
    } else {
      h += '<div class="muted">The barcode does not contain an expiry date. Scan the printed date on the pack.</div>';
    }
    h += '<div class="row"><button class="btn" id="bExp">' + (e ? 'Scan again' : 'Scan expiry date') + '</button></div>';
    var dbv = cur.p && cur.p.expiration_date;
    if (dbv) h += '<div class="note">Database value (may be from another batch): ' + esc(dbv) + '</div>';
    if (cur.p && cur.p.conservation_conditions) h += kv('Storage', cur.p.conservation_conditions);
    return h + '</div>';
  }

  function render() {
    var p = cur.p, h = '';
    if (!p && cur.code === 'last') {
      h += '<div class="card"><h3>Expiry check</h3>Product details are not loaded. Scan a barcode to see ingredients and organic status.</div>' + expiryCard() + '<div class="row"><button class="btn full" id="bAgain">Scan a barcode</button></div>';
      $('#vRes').innerHTML = h; wireResult(); return;
    }
    if (!p) {
      h += '<div class="card"><h3>Product not found</h3>Barcode <b>' + esc(cur.code) + '</b> is not in Open Food Facts, Open Products Facts or Open Beauty Facts yet. You can still scan its expiry date.</div>';
      h += expiryCard() + '<div class="row"><button class="btn full" id="bAgain">Scan another</button></div>';
      $('#vRes').innerHTML = h; wireResult(); return;
    }
    var name = p.product_name_en || p.product_name || p.generic_name || 'Unnamed product';
    var img = p.image_front_url || p.image_front_small_url;
    var food = cur.src === 'world.openfoodfacts.org';
    var org = L.isOrganic(p.labels_tags, p.labels);
    h += '<div class="card hero">' + (img ? '<img src="' + esc(img) + '" alt="">' : '') + '<div><div class="t">' + esc(name) + '</div><div class="s">' + esc(p.brands || '') + (p.quantity ? ' · ' + esc(p.quantity) : '') + '</div><div class="s">Barcode ' + esc(cur.code) + '</div></div></div>';

    if (food) {
      h += '<div class="card"><h3>Organic status</h3>' +
        (org ? '<span class="badge big good">✔ ORGANIC (label recorded)</span>' : '<span class="badge big neutral">Not labelled organic</span>') +
        '<div class="note">' + (org ? 'Based on organic labels listed for this product.' : 'No organic label is recorded for this product. That means it is not confirmed organic, so check the pack.') + '</div>';
      var labs = (p.labels_tags || []).map(clean).filter(Boolean);
      if (labs.length) h += '<div style="margin-top:8px">' + labs.map(function (x) { return '<span class="chip">' + esc(x) + '</span>'; }).join('') + '</div>';
      h += '</div>';
    }

    h += expiryCard();
    h += flagsCard(p);
    h += priceShell();
    h += promoCard();
    h += similarShell();
    h += aiCard();

    var ing = p.ingredients_text_en || p.ingredients_text;
    h += '<div class="card"><h3>Ingredients</h3>' + (ing ? esc(ing) : '<span class="muted">Ingredients not listed in the database.</span>') + '</div>';

    var al = (p.allergens_tags || []).map(clean), tr = (p.traces_tags || []).map(clean);
    h += '<div class="card"><h3>Allergens</h3>' + (al.length ? al.map(function (x) { return '<span class="chip al">' + esc(x) + '</span>'; }).join('') : '<span class="muted">None listed</span>');
    if (tr.length) h += '<div class="note">May contain traces of:</div>' + tr.map(function (x) { return '<span class="chip al">' + esc(x) + '</span>'; }).join('');
    h += '</div>';

    var ad = (p.additives_tags || []).map(function (x) { return clean(x).toUpperCase(); });
    h += '<div class="card"><h3>Additives</h3>' + (ad.length ? ad.map(function (x) { return '<span class="chip ad">' + esc(x) + '</span>'; }).join('') + '<div class="note">' + ad.length + ' additive' + (ad.length === 1 ? '' : 's') + ' (E-numbers) listed.</div>' : '<span class="muted">No additives listed</span>') + '</div>';

    var an = (p.ingredients_analysis_tags || []).map(clean);
    var q = '';
    q += grade(p.nutriscore_grade, 'Nutri-Score (nutrition quality)');
    if (p.nova_group) q += '<div style="margin:6px 0"><span class="score" style="background:' + (p.nova_group >= 4 ? '#d33a2c' : p.nova_group == 3 ? '#e8801a' : '#1e8f4e') + '">' + esc(p.nova_group) + '</span>NOVA ' + esc(p.nova_group) + ': ' + esc(NOVA[p.nova_group] || '') + '</div>';
    q += grade(p.ecoscore_grade || p.environmental_score_grade, 'Eco-Score (environment)');
    if (an.length) q += '<div style="margin-top:6px">' + an.map(function (x) { return '<span class="chip">' + esc(x) + '</span>'; }).join('') + '</div>';
    if (q) h += '<div class="card"><h3>Quality scores & diet</h3>' + q + '</div>';

    var n = p.nutriments || {}, rows = '';
    NUTR.forEach(function (r) {
      var v = n[r[0] + '_100g']; if (v == null || v === '') return;
      rows += kv(r[1], (Math.round(v * 100) / 100) + ' ' + (n[r[0] + '_unit'] || r[2]));
    });
    if (rows) h += '<div class="card"><h3>Nutrition per 100 g / 100 ml</h3>' + rows + (p.serving_size ? '<div class="note">Serving: ' + esc(p.serving_size) + '</div>' : '') + '</div>';

    var info = kv('Categories', p.categories) + kv('Origin of ingredients', p.origins) + kv('Made in', p.manufacturing_places) + kv('Packaging', p.packaging) + kv('Sold in', p.countries) + kv('Stores', p.stores) + (p.ingredients_from_palm_oil_n ? kv('Palm oil ingredients', p.ingredients_from_palm_oil_n) : '');
    if (info) h += '<div class="card"><h3>More details</h3>' + info + '</div>';

    h += '<div class="note">Data: ' + esc(cur.src) + ' (community database, may be incomplete or outdated).</div>';
    h += '<div class="row" style="margin-top:12px"><button class="btn full" id="bAgain">Scan another product</button></div>';
    $('#vRes').innerHTML = h; $('#vRes').scrollTop = 0; wireResult(); wirePromo(); loadPrices(); loadSimilar();
  }
  function flagsCard(p) {
    var r = window.Flags.analyse(p, settings()), h = '<div class="card"><h3>Ingredient check</h3>';
    if (!r.flags.length) {
      h += '<span class="badge big good">✔ No flags found</span><div class="note">Checked against a built-in list of concerning additives, ingredients and nutrition levels. This depends on the ingredients being listed in the database.</div>';
    } else {
      h += (r.counts.red ? '<span class="badge bad">' + r.counts.red + ' red flag' + (r.counts.red > 1 ? 's' : '') + '</span>' : '') + (r.counts.amber ? '<span class="badge warn">' + r.counts.amber + ' caution</span>' : '') + (r.counts.info ? '<span class="badge neutral">' + r.counts.info + ' note' + (r.counts.info > 1 ? 's' : '') + '</span>' : '');
      r.flags.forEach(function (f) { h += '<div class="flag ' + f.sev + '"><b>' + esc(f.title) + '</b><span>' + esc(f.why) + '</span></div>'; });
      h += '<div class="note">Halal notes are prompts to check the pack for a halal logo, not a certification. Not medical advice.</div>';
    }
    return h + '</div>';
  }
  function md(t) {
    return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[-*]\s+/gm, '• ').replace(/\n/g, '<br>');
  }
  function aiCard() {
    var c = (store('fs_ai') || {})[cur.code], h = '<div class="card"><h3>AI explanation</h3>';
    if (c) h += '<div class="ai" id="aiOut">' + md(c) + '</div>'; else h += '<div class="ai muted" id="aiOut">Get a plain-English summary of this product and why the flagged items matter.</div>';
    h += '<div class="row"><button class="btn full" id="bAI">' + (c ? 'Explain again' : '✨ Explain with AI') + '</button></div></div>';
    return h;
  }
  async function askAI() {
    var s = settings(), out = $('#aiOut'), btn = $('#bAI');
    if (!s.key) { out.className = 'ai'; out.innerHTML = 'Add your free Gemini API key in Settings (⚙ top right) first. Get one at aistudio.google.com/apikey'; return; }
    var p = cur.p, fl = window.Flags.analyse(p, s), n = p.nutriments || {};
    var data = { name: p.product_name_en || p.product_name, brand: p.brands, quantity: p.quantity, organic_label: L.isOrganic(p.labels_tags, p.labels), labels: p.labels_tags, ingredients: p.ingredients_text_en || p.ingredients_text, additives: p.additives_tags, allergens: p.allergens_tags, traces: p.traces_tags, nutriscore: p.nutriscore_grade, nova: p.nova_group, ecoscore: p.ecoscore_grade, nutrition_per_100g: { kcal: n['energy-kcal_100g'], fat: n.fat_100g, saturated_fat: n['saturated-fat_100g'], sugars: n.sugars_100g, salt: n.salt_100g, protein: n.proteins_100g, fibre: n.fiber_100g }, flags_found: fl.flags.map(function (f) { return f.sev + ': ' + f.title; }) };
    var prompt = 'You are a food label and nutrition expert helping a shopper in the UAE. Use the DATA below and, where useful, current online knowledge about additive safety, bans and warnings (EU, US FDA, GCC, WHO/IARC). Reply in plain English, under 280 words, with these parts: **What it is** (one sentence); **Verdict** (Good choice / OK sometimes / Limit it / Avoid, with one reason); **Online flags** (concerns that go BEYOND the flags_found list, each starting with 🔴 for serious or 🟠 for caution; write "None beyond the app check" if there are none); **How it affects your health** (short-term and long-term effects of the main ingredients and nutrition levels, for example blood sugar, heart and blood pressure, gut, weight, kids, pregnancy, asthma, allergies; say who should be most careful, and when it is fine in moderation); **Better habit** (one practical tip or swap). Be accurate and balanced: do not exaggerate risks, and say when evidence is limited or the amount eaten matters. If ingredient data is missing say so. This is not medical advice.\n\nDATA:\n' + JSON.stringify(data);
    btn.disabled = true; btn.textContent = 'Thinking…'; out.className = 'ai muted'; out.textContent = 'Analysing ingredients…';
    try {
      var body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3, maxOutputTokens: 1400 } };
      var hdr = { 'Content-Type': 'application/json', 'x-goog-api-key': s.key }, url = 'https://generativelanguage.googleapis.com/v1beta/models/' + gModel() + ':generateContent';
      body.tools = [{ google_search: {} }];
      var r = await fetch(url, { method: 'POST', headers: hdr, body: JSON.stringify(body) });
      if (!r.ok && r.status === 400) { delete body.tools; r = await fetch(url, { method: 'POST', headers: hdr, body: JSON.stringify(body) }); }
      var j = await r.json();
      if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? 'Your Gemini key was not accepted. Check it in Settings.' : r.status === 404 ? 'That Gemini model is not available for your key. Pick another in Settings.' : r.status === 429 ? 'Gemini free limit reached. Try again in a minute.' : ((j.error && j.error.message) || 'AI error ' + r.status));
      var txt = ((j.candidates || [{}])[0].content || { parts: [] }).parts.map(function (x) { return x.text || ''; }).join('').trim();
      if (!txt) throw new Error('The AI returned no answer. Try again.');
      var all = store('fs_ai') || {}; all[cur.code] = txt; store('fs_ai', all);
      out.className = 'ai'; out.innerHTML = md(txt); btn.textContent = 'Explain again';
    } catch (e) { out.className = 'ai'; out.innerHTML = '⚠ ' + esc(e.message || 'No connection'); btn.textContent = '✨ Explain with AI'; }
    btn.disabled = false;
  }
  function modelOptions(cur) {
    var seen = {}, o = '';
    MODELS.forEach(function (m) { seen[m[0]] = 1; o += '<option value="' + m[0] + '"' + ((cur || 'gemini-flash-latest') === m[0] ? ' selected' : '') + '>' + esc(m[0] + ' (' + m[1] + ')') + '</option>'; });
    (store('fs_models') || []).forEach(function (n) { if (seen[n]) return; seen[n] = 1; o += '<option value="' + esc(n) + '"' + (cur === n ? ' selected' : '') + '>' + esc(n) + '</option>'; });
    return o;
  }
  function isListed(m) { if (!m) return true; if (MODELS.some(function (x) { return x[0] === m; })) return true; return (store('fs_models') || []).indexOf(m) >= 0; }
  function showSettings() {
    stopCam(); show('settings'); var s = settings();
    $('#vSet').innerHTML = '<div class="card"><h3>Appearance</h3><div class="row">' + [['dark', 'Dark'], ['light', 'Light'], ['system', 'System']].map(function (t) { return '<button class="btn ' + ((s.theme || 'system') === t[0] ? '' : 'ghost') + '" data-th="' + t[0] + '" style="flex:1">' + t[1] + '</button>'; }).join('') + '</div><div class="note">System follows your phone\'s dark or light setting.</div></div>' +
      '<div class="card"><h3>Ingredient check profile</h3>' +
      '<label class="sw"><span>Flag halal concerns<br><span class="muted">pork, gelatine, alcohol, carmine…</span></span><input type="checkbox" id="sHalal"' + (s.halal ? ' checked' : '') + '></label>' +
      '<label class="sw"><span>Flag non-vegan ingredients</span><input type="checkbox" id="sVegan"' + (s.vegan ? ' checked' : '') + '></label>' +
      '<div style="margin-top:10px" class="muted">My allergens (comma separated)</div><textarea id="sAll" rows="2" placeholder="e.g. peanut, sesame, milk">' + esc(s.allergens || '') + '</textarea></div>' +
      '<div class="card"><h3>My prices</h3><div class="muted">Default currency when adding a price</div><input id="sCur" value="' + esc(s.currency || 'AED') + '" style="width:100%;margin-top:6px"></div>' +
      '<div class="card"><h3>AI model (Gemini)</h3><select id="sModel" style="width:100%;padding:11px;border-radius:10px;background:var(--bg);color:var(--txt);border:1px solid var(--line2)">' + modelOptions(s.model) + '</select><div class="row"><input id="sModelC" placeholder="or type any model name" value="' + esc(isListed(s.model) ? '' : (s.model || '')) + '"><button class="btn ghost" id="sModelR">Refresh list</button></div><div class="note" id="sModelN">Flash is best for everyday use. Pro is smarter but slower and may have tighter free limits. "Refresh list" loads the models your key can use.</div></div>' +
      '<div class="card"><h3>AI explanation (Gemini)</h3><div class="muted">Paste your free Gemini API key from aistudio.google.com/apikey. It stays on this phone and is only sent to Google when you tap Explain.</div><input id="sKey" type="password" placeholder="Gemini API key" value="' + esc(s.key || '') + '" style="width:100%;margin-top:8px"></div>' +
      '<div class="row"><button class="btn full" id="sSave">Save</button></div><div class="note" style="text-align:center">Food Scanner v' + esc(VERSION) + '</div>';
    $('#sModelR').onclick = async function () {
      var key = $('#sKey').value.trim() || s.key, n = $('#sModelN'); if (!key) { n.textContent = 'Paste your Gemini key first, then refresh.'; return; }
      n.textContent = 'Loading models…';
      try {
        var r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } }), j = await r.json();
        if (!r.ok) throw new Error('Key not accepted');
        var names = (j.models || []).filter(function (m) { return (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0 && /^models\/gemini/.test(m.name); }).map(function (m) { return m.name.replace(/^models\//, ''); });
        store('fs_models', names); $('#sModel').innerHTML = modelOptions($('#sModelC').value.trim() || $('#sModel').value); n.textContent = names.length + ' models available for your key.';
      } catch (e) { n.textContent = 'Could not load the list: ' + (e.message || 'no connection'); }
    };
    Array.prototype.forEach.call(document.querySelectorAll('[data-th]'), function (b) {
      b.onclick = function () { var st = settings(); st.theme = b.getAttribute('data-th'); store('fs_settings', st); applyTheme(); Array.prototype.forEach.call(document.querySelectorAll('[data-th]'), function (x) { x.className = 'btn' + (x === b ? '' : ' ghost'); }); };
    });
    $('#sSave').onclick = function () { store('fs_settings', Object.assign({}, settings(), { halal: $('#sHalal').checked, vegan: $('#sVegan').checked, allergens: $('#sAll').value.trim(), currency: ($('#sCur').value.trim() || 'AED').toUpperCase(), model: ($('#sModelC').value.trim() || $('#sModel').value || 'gemini-flash-latest'), key: $('#sKey').value.trim() })); toast('Saved'); goScan(); };
  }
  $('#btnSet').onclick = showSettings;
  /* ---------- prices ---------- */
  var pos = null;
  function getPos(force) {
    return new Promise(function (res) {
      if (pos && !force && Date.now() - pos.t < 300000) return res(pos);
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(function (p) { pos = { lat: p.coords.latitude, lon: p.coords.longitude, t: Date.now() }; res(pos); }, function () { res(null); }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 120000 });
    });
  }
  function km(a, b, c, d) {
    var R = 6371, t = Math.PI / 180, x = (c - a) * t, y = (d - b) * t;
    var h = Math.sin(x / 2) * Math.sin(x / 2) + Math.cos(a * t) * Math.cos(c * t) * Math.sin(y / 2) * Math.sin(y / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function ageOf(d) {
    var t = typeof d === 'number' ? d : Date.parse(d); if (!t) return { txt: '', old: false };
    var days = Math.max(0, Math.round((Date.now() - t) / 864e5));
    var txt = days === 0 ? 'today' : days === 1 ? 'yesterday' : days < 60 ? days + ' days ago' : days < 700 ? Math.round(days / 30) + ' months ago' : Math.round(days / 365) + ' years ago';
    return { txt: txt, old: days > 90 };
  }
  function promoActive(pr) {
    if (!pr) return false;
    if (pr.until) return pr.until >= isoDay(new Date().toISOString());
    if (pr.rep) return (Date.now() - Date.parse(pr.rep)) / 864e5 <= 30;
    return true;
  }
  function activePromoOf(code) {
    var m = null;
    ((store('fs_pricehist') || {})[code] || []).forEach(function (x) { if (x.promo && promoActive(x.promo)) m = m || x; });
    ((store('fs_prices') || {})[code] || []).forEach(function (x) { if (x.promo && promoActive(x.promo)) m = x; });
    return m;
  }
  function histSave(code, items) {
    if (!items || !items.length) return;
    try {
      var all = store('fs_pricehist') || {}, list = all[code] || [], seen = {};
      list.forEach(function (x) { seen[x.store + '|' + x.date + '|' + x.price + '|' + x.cur] = 1; });
      items.forEach(function (x) { var k = x.store + '|' + x.date + '|' + x.price + '|' + x.cur; if (seen[k]) return; seen[k] = 1; list.push({ store: x.store, branch: x.branch || '', price: x.price, cur: x.cur, date: x.date, lat: x.lat == null ? null : x.lat, lon: x.lon == null ? null : x.lon, promo: x.promo || null, fetched: Date.now() }); });
      list.sort(function (a, b) { return a.date < b.date ? 1 : -1; }); all[code] = list.slice(0, 60); store('fs_pricehist', all);
    } catch (e) {}
  }
  function priceBest(code) {
    var cutoff = Date.now() - 90 * 864e5, cu = settings().currency || 'AED', best = null, list = [];
    ((store('fs_prices') || {})[code] || []).forEach(function (x) { list.push({ price: x.price, cur: x.cur, t: x.ts, store: x.store, promo: x.promo }); });
    ((store('fs_pricehist') || {})[code] || []).forEach(function (x) { list.push({ price: x.price, cur: x.cur, t: Date.parse(x.date) || 0, store: x.store, promo: x.promo }); });
    list.forEach(function (x) { if (x.t < cutoff || x.cur !== cu || (x.promo && !promoActive(x.promo))) return; if (!best || x.price < best.price) best = x; });
    return best;
  }
  async function bgPrices(codes) {
    for (var i = 0; i < codes.length; i++) { var r = await fetchOnline(codes[i]); histSave(codes[i], r.items); }
  }
  function priceShell() { return '<div class="card" id="priceCard"><h3>Prices & stores</h3><div class="spin" style="padding:14px">Finding prices near you…</div></div>'; }
  function myPrices() { return (store('fs_prices') || {})[cur.code] || []; }

  async function fetchOnline(code) {
    try {
      var r = await fetch('https://prices.openfoodfacts.org/api/v1/prices?product_code=' + encodeURIComponent(code) + '&order_by=-date&size=60');
      if (!r.ok) return { err: true, items: [] };
      var j = await r.json(), arr = j.items || j.results || [], out = [], seen = {};
      arr.forEach(function (x) {
        var l = x.location || {}, name = l.osm_name || l.osm_brand || l.osm_display_name || ('Store #' + (x.location_id || '?'));
        var key = (x.location_id || name) + '|' + x.currency; if (seen[key]) return; seen[key] = 1;
        var br = [l.osm_address_city, l.osm_address_postcode].filter(Boolean).join(' ');
        if (!br && l.osm_display_name && l.osm_display_name !== name) br = String(l.osm_display_name).split(',').slice(1, 3).join(',').trim();
        out.push({ store: name, branch: br, price: +x.price, cur: x.currency, date: x.date, lat: l.osm_lat, lon: l.osm_lon, src: 'online', country: l.osm_address_country, promo: x.price_is_discounted ? { mech: 'Discount reported by a shopper', regular: x.price_without_discount ? +x.price_without_discount : null, until: null, rep: x.date } : null });
      });
      return { items: out };
    } catch (e) { return { err: true, items: [] }; }
  }

  async function loadPrices() {
    var box = $('#priceCard'); if (!box || !cur) return;
    var p = await getPos(false), on = await fetchOnline(cur.code); histSave(cur.code, on.items);
    var mine = myPrices().map(function (x) { return { store: x.store, branch: x.branch, price: x.price, cur: x.cur, date: x.ts, lat: x.lat, lon: x.lon, src: 'mine', id: x.ts, promo: x.promo || null }; });
    var all = on.items.concat(mine);
    all.forEach(function (x) { x.d = (p && x.lat != null && x.lon != null) ? km(p.lat, p.lon, +x.lat, +x.lon) : null; });
    var near = all.filter(function (x) { return x.d != null && x.d <= 10; }).sort(function (a, b) { return a.d - b.d; });
    var other = all.filter(function (x) { return !(x.d != null && x.d <= 10); }).sort(function (a, b) { return (a.d == null ? 1e9 : a.d) - (b.d == null ? 1e9 : b.d); });
    function lowest(list) { var m = {}; list.forEach(function (x) { if (ageOf(x.date).old) return; if (x.promo && !promoActive(x.promo)) return; if (m[x.cur] == null || x.price < m[x.cur]) m[x.cur] = x.price; }); return m; }
    var lo = lowest(all);
    function promoLine(x) {
      if (!x.promo) return '';
      var on = promoActive(x.promo);
      return '<span style="color:' + (on ? 'var(--promo)' : 'var(--mute2)') + '">🏷 ' + esc(x.promo.mech || 'Promotion') + (x.promo.regular ? ' · was ' + esc(x.cur) + ' ' + x.promo.regular : '') + (x.promo.until ? ' · ' + (on ? 'until ' : 'ended ') + esc(fmtDate(x.promo.until)) : (on ? '' : ' · ended?')) + '</span>';
    }
    function row(x) {
      var ag = ageOf(x.date);
      return '<div class="prow' + (x.price === lo[x.cur] && all.length > 1 ? ' low' : '') + '"><div class="l"><b>' + esc(x.store) + (x.src === 'mine' ? ' <span style="display:inline;color:var(--acc)">· mine</span>' : '') + '</b><span>' + esc(x.branch || (x.country || '')) + (x.d != null ? ' · ' + (x.d < 1 ? Math.round(x.d * 1000) + ' m' : x.d.toFixed(1) + ' km') : '') + '</span>' + promoLine(x) + '</div><div class="r"><b>' + esc(x.cur) + ' ' + (Math.round(x.price * 100) / 100) + '</b><span class="' + (ag.old ? 'old' : '') + '">' + esc(ag.txt) + (ag.old ? ' (old)' : '') + (x.src === 'mine' ? '<button class="x" data-del="' + x.id + '">✕</button>' : '') + '</span></div></div>';
    }
    var h = '<h3>Prices & stores</h3>';
    if (!p) h += '<div class="note" style="margin:0 0 6px">Location is off, so prices are not sorted by distance. Allow location to see what is near you.</div>';
    h += '<div class="sub">Near you (within 10 km)</div>' + (near.length ? near.slice(0, 8).map(row).join('') : '<div class="muted" style="padding:6px 0">No price reported near you yet.</div>');
    h += '<div class="sub">Other locations</div>' + (other.length ? other.slice(0, 8).map(row).join('') : '<div class="muted" style="padding:6px 0">No other prices found.</div>');
    if (on.err) h += '<div class="note">Online prices could not be loaded. Check your internet.</div>';
    h += '<div class="note">Prices are community-reported (Open Prices) and your own entries, not live shelf prices. Check the shelf tag. The lowest recent price (under 90 days) is highlighted.</div>';
    h += '<div class="row"><button class="btn" id="bAddP">＋ Add price I see here</button><button class="btn ghost" id="bLoc">Update location</button></div><div id="addP"></div>';
    box.innerHTML = h;
    $('#bLoc').onclick = async function () { pos = null; box.querySelector('.row').insertAdjacentHTML('beforebegin', ''); await getPos(true); loadPrices(); };
    $('#bAddP').onclick = openAddPrice;
    Array.prototype.forEach.call(box.querySelectorAll('[data-del]'), function (b) {
      b.onclick = function () { var all2 = store('fs_prices') || {}; all2[cur.code] = (all2[cur.code] || []).filter(function (x) { return String(x.ts) !== b.getAttribute('data-del'); }); store('fs_prices', all2); loadPrices(); };
    });
  }

  async function nearbyShops(p) {
    if (!p) return [];
    try {
      var q = '[out:json][timeout:8];nwr(around:200,' + p.lat + ',' + p.lon + ')[shop];out tags center 12;';
      var r = await fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q));
      var j = await r.json(), seen = {}, out = [];
      (j.elements || []).forEach(function (e) {
        var t = e.tags || {}; if (!t.name || seen[t.name]) return; seen[t.name] = 1;
        out.push({ name: t.name, branch: t['addr:suburb'] || t['addr:street'] || t['addr:city'] || t.branch || '' });
      });
      return out.slice(0, 6);
    } catch (e) { return []; }
  }
  async function openAddPrice() {
    var box = $('#addP'); box.innerHTML = '<div class="muted" style="padding:8px 0">Finding stores near you…</div>';
    var p = await getPos(false), shops = await nearbyShops(p), s = settings();
    var h = '<div class="card" style="margin:8px 0 0">' + (shops.length ? '<div class="muted">Tap the store you are in:</div><div class="chips">' + shops.map(function (x, i) { return '<span class="chip" data-s="' + i + '">' + esc(x.name) + '</span>'; }).join('') + '</div>' : '<div class="muted">Type the store and branch.</div>') +
      '<div class="row"><input id="pStore" placeholder="Store (e.g. Carrefour)"></div><div class="row"><input id="pBranch" placeholder="Branch / area (e.g. Al Rigga)"></div>' +
      '<div class="row"><input id="pPrice" inputmode="decimal" placeholder="Price"><input id="pCur" value="' + esc(s.currency || 'AED') + '" style="max-width:90px"></div>' +
      '<label class="sw" style="border:0"><span>On promotion?</span><input type="checkbox" id="pPromo"></label><div id="pPromoBox" style="display:none"><div class="chips">' + ['% off', 'Buy 1 Get 1', '2 for a set price', 'Multi-buy', 'Bundle', 'Loyalty price'].map(function (m) { return '<span class="chip" data-m="' + m + '">' + m + '</span>'; }).join('') + '</div><div class="row"><input id="pMech" placeholder="Mechanic (e.g. 20% off, Buy 2 Get 1 free)"></div><div class="row"><input id="pReg" inputmode="decimal" placeholder="Regular price"><input id="pUntil" type="date"></div><div class="note">Regular price and the date the promotion ends (optional).</div></div>' +
      '<div class="row"><button class="btn" id="pSave">Save price</button><button class="btn ghost" id="pCancel">Cancel</button></div></div>';
    box.innerHTML = h;
    Array.prototype.forEach.call(box.querySelectorAll('[data-s]'), function (c) { c.onclick = function () { var x = shops[+c.getAttribute('data-s')]; $('#pStore').value = x.name; $('#pBranch').value = x.branch; }; });
    $('#pCancel').onclick = function () { box.innerHTML = ''; };
    $('#pPromo').onchange = function () { $('#pPromoBox').style.display = this.checked ? '' : 'none'; };
    Array.prototype.forEach.call(box.querySelectorAll('[data-m]'), function (c) { c.onclick = function () { $('#pMech').value = c.getAttribute('data-m'); }; });
    $('#pSave').onclick = function () {
      var price = parseFloat(String($('#pPrice').value).replace(',', '.')), st = $('#pStore').value.trim();
      if (!st || !(price > 0)) { toast('Enter the store and a price'); return; }
      var all = store('fs_prices') || {}; (all[cur.code] = all[cur.code] || []).push({ store: st, branch: $('#pBranch').value.trim(), price: price, cur: ($('#pCur').value.trim() || 'AED').toUpperCase(), lat: p ? p.lat : null, lon: p ? p.lon : null, ts: Date.now(), promo: $('#pPromo').checked ? { mech: $('#pMech').value.trim() || 'Promotion', regular: parseFloat(String($('#pReg').value).replace(',', '.')) || null, until: $('#pUntil').value || null } : null });
      store('fs_prices', all); toast('Price saved'); loadPrices();
    };
  }

  function wireResult() {
    var ai = $('#bAI'); if (ai) ai.onclick = askAI;
    var a = $('#bAgain'); if (a) a.onclick = goScan;
    var b = $('#bExp'); if (b) b.onclick = startExpiry;
  }

  /* ---------- history ---------- */
  function addHistory(c) {
    c.p.code = c.p.code || c.code; dbSave(c.p, 'scan');
    var p = c.p, h = (store('fs_hist') || []).filter(function (x) { return x.code !== c.code; });
    h.unshift({ code: c.code, name: p.product_name_en || p.product_name || 'Unnamed', brand: p.brands || '', img: p.image_front_small_url || p.image_front_url || '', org: L.isOrganic(p.labels_tags, p.labels), ts: Date.now() });
    store('fs_hist', h.slice(0, 50));
  }
  function showHistory() { showDb(); }


  /* ---------- promotions (AI web check) ---------- */
  function promoCard() {
    var c = (store('fs_promo') || {})[cur.code], h = '<div class="card" id="promoCard"><h3>Promotions & mechanics</h3>';
    h += '<div id="promoOut" class="ai' + (c ? '' : ' muted') + '">' + (c ? promoHtml(c) : 'Check current offers for this brand and the other brands: promotion, mechanic (e.g. 20% off, Buy 1 Get 1), price, retailer and end date.') + '</div>';
    return h + '<div class="row"><button class="btn full" id="bPromo">🏷 ' + (c ? 'Check again' : 'Check promotions online (AI)') + '</button></div><div class="note">The AI searches the web for current UAE offers. It can miss in-store deals, so verify at the shelf. Offers you log with "On promotion" also show in the price list.</div></div>';
  }
  function promoHtml(c) {
    return md(c.text) + '<div class="note" style="margin-top:8px">Checked ' + esc(fmtDate(new Date(c.ts).toISOString())) + (c.live ? ' with live web search' : ' without web search (answer may be out of date)') + '</div>' + ((c.sources || []).length ? '<div style="margin-top:4px">' + c.sources.slice(0, 8).map(function (s) { return '<span class="chip">' + esc(s.title || s.uri) + '</span>'; }).join('') + '</div>' : '');
  }
  async function geminiSearch(prompt) {
    var s = settings(); if (!s.key) throw new Error('Add your free Gemini API key in Settings (⚙ top right) first.');
    var body = { contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2, maxOutputTokens: 1800 } }, live = true;
    var hdr = { 'Content-Type': 'application/json', 'x-goog-api-key': s.key }, url = 'https://generativelanguage.googleapis.com/v1beta/models/' + gModel() + ':generateContent';
    var r = await fetch(url, { method: 'POST', headers: hdr, body: JSON.stringify(body) });
    if (!r.ok && r.status === 400) { delete body.tools; live = false; r = await fetch(url, { method: 'POST', headers: hdr, body: JSON.stringify(body) }); }
    var j = await r.json();
    if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? 'Your Gemini key was not accepted. Check it in Settings.' : r.status === 404 ? 'That Gemini model is not available for your key. Pick another in Settings.' : r.status === 429 ? 'Gemini free limit reached. Try again in a minute.' : ((j.error && j.error.message) || 'AI error ' + r.status));
    var cand = (j.candidates || [{}])[0], t = ((cand.content || { parts: [] }).parts || []).map(function (x) { return x.text || ''; }).join('').trim();
    if (!t) throw new Error('The AI returned no answer. Try again.');
    var src = ((cand.groundingMetadata || {}).groundingChunks || []).map(function (c) { return c.web; }).filter(Boolean).map(function (w) { return { title: w.title, uri: w.uri }; });
    return { text: t, sources: src, live: live && src.length > 0 };
  }
  function wirePromo() {
    var b = $('#bPromo'); if (!b) return;
    b.onclick = async function () {
      var out = $('#promoOut'), p = cur.p, name = p.product_name_en || p.product_name || '', brand = String(p.brands || '').split(',')[0].trim();
      var alts = simList.slice(0, 5).map(function (r) { return r.brand + ' ' + r.name; });
      b.disabled = true; out.className = 'ai muted'; out.textContent = 'Searching the web for current offers…';
      var prompt = 'You are a UAE grocery promotions researcher. Today is ' + fmtDate(new Date().toISOString()) + '. Use Google Search to find promotions and offers that are CURRENT (valid today) in the UAE for: (1) the scanned product: ' + brand + ' ' + name + ' ' + (p.quantity || '') + '; (2) these alternative brands: ' + (alts.length ? alts.join('; ') : 'other brands of the same product type') + '. Check retailers such as Carrefour UAE, Lulu, Spinneys, Choithrams, Union Coop, Noon, Talabat Mart, Amazon.ae and the brand websites. For EACH brand give: **Promotion** (yes or no), **Mechanic** (for example 20% off, Buy 1 Get 1, 2 for AED X, multi-buy, bundle, loyalty price), **Price** (promo versus regular if found), **Retailer or branch**, **Valid until**. If you cannot find a current promotion write "No current promotion found". NEVER invent offers, prices or dates. Under 280 words. Finish with the line: Verify at the shelf.';
      try { var res = await geminiSearch(prompt); var all = store('fs_promo') || {}; res.ts = Date.now(); all[cur.code] = res; store('fs_promo', all); out.className = 'ai'; out.innerHTML = promoHtml(res); b.textContent = '🏷 Check again'; }
      catch (e) { out.className = 'ai'; out.innerHTML = '⚠ ' + esc(e.message || 'No connection'); }
      b.disabled = false;
    };
  }

  /* ---------- database ---------- */
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear(); }
  function num(v) { return v == null || v === '' || isNaN(+v) ? null : Math.round(+v * 100) / 100; }
  function dbLoad() {
    var db = store('fs_db');
    if (!db || Array.isArray(db)) {
      db = {};
      (store('fs_hist') || []).forEach(function (x) { db[x.code] = { code: x.code, name: x.name, brand: (x.brand || '').split(',')[0].trim(), qty: '', size: null, unit: '', cat: '', ns: '', nova: null, org: !!x.org, sugar: null, salt: null, sat: null, kcal: null, red: 0, amber: 0, img: x.img || '', savedAt: new Date(x.ts || Date.now()).toISOString(), updatedAt: new Date(x.ts || Date.now()).toISOString(), scans: 1, via: 'scan' }; });
    }
    return db;
  }
  function recOf(p) {
    var n = p.nutriments || {}, f = window.Flags.analyse(p, settings()), tags = p.categories_tags || [];
    return { code: p.code, name: p.product_name_en || p.product_name || 'Unnamed', brand: String(p.brands || '').split(',')[0].trim(), qty: p.quantity || '', size: num(p.product_quantity), unit: p.product_quantity_unit || '', cat: tags.length ? clean(tags[tags.length - 1]) : '', ns: String(p.nutriscore_grade || '').toUpperCase().replace(/[^A-E]/g, ''), nova: p.nova_group || null, org: L.isOrganic(p.labels_tags, p.labels), sugar: num(n.sugars_100g), salt: num(n.salt_100g), sat: num(n['saturated-fat_100g']), kcal: num(n['energy-kcal_100g']), red: f.counts.red, amber: f.counts.amber, img: p.image_front_small_url || p.image_front_url || '' };
  }
  function dbSave(p, via, simTo) {
    if (!p || !p.code) return;
    try {
      var db = dbLoad(), r = recOf(p), now = new Date().toISOString(), old = db[r.code];
      r.savedAt = old ? old.savedAt : now; r.updatedAt = now; r.scans = (old ? old.scans || 0 : 0) + (via === 'scan' ? 1 : 0);
      r.via = (old && old.via === 'scan') ? 'scan' : via; if (simTo || (old && old.simTo)) r.simTo = simTo || old.simTo; db[r.code] = r;
      var keys = Object.keys(db);
      if (keys.length > 1500) { keys.filter(function (k) { return db[k].via !== 'scan'; }).sort(function (x, y) { return db[x].updatedAt < db[y].updatedAt ? -1 : 1; }).slice(0, keys.length - 1500).forEach(function (k) { delete db[k]; }); }
      store('fs_db', db);
    } catch (e) {}
  }
  function minMine(code) { var m = null; ((store('fs_prices') || {})[code] || []).forEach(function (x) { if (!m || x.price < m.price) m = x; }); return m; }

  async function gemini(prompt) {
    var s = settings(); if (!s.key) throw new Error('Add your free Gemini API key in Settings (⚙ top right) first.');
    var body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3, maxOutputTokens: 1400 } };
    var hdr = { 'Content-Type': 'application/json', 'x-goog-api-key': s.key }, url = 'https://generativelanguage.googleapis.com/v1beta/models/' + gModel() + ':generateContent';
    var r = await fetch(url, { method: 'POST', headers: hdr, body: JSON.stringify(body) }), j = await r.json();
    if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? 'Your Gemini key was not accepted. Check it in Settings.' : r.status === 404 ? 'That Gemini model is not available for your key. Pick another in Settings.' : r.status === 429 ? 'Gemini free limit reached. Try again in a minute.' : ((j.error && j.error.message) || 'AI error ' + r.status));
    var t = ((j.candidates || [{}])[0].content || { parts: [] }).parts.map(function (x) { return x.text || ''; }).join('').trim();
    if (!t) throw new Error('The AI returned no answer. Try again.');
    return t;
  }

  /* ---------- similar products ---------- */
  var SFIELDS = 'code,product_name,product_name_en,brands,quantity,product_quantity,product_quantity_unit,nutriscore_grade,nova_group,labels_tags,labels,ingredients_text,ingredients_text_en,additives_tags,allergens_tags,traces_tags,nutriments,image_front_small_url,categories_tags,ingredients_analysis_tags';
  var simList = [];
  function similarShell() { return '<div class="card" id="simCard"><h3>Same product, other brands</h3><div class="spin" style="padding:14px">Finding similar products…</div></div>'; }
  var RANK = { A: 1, B: 2, C: 3, D: 4, E: 5 };
  function brandKey(b) { return String(b || '').split(',')[0].trim().toLowerCase(); }

  async function fetchSimilar(p) {
    var tags = p.categories_tags || []; if (!tags.length) return { items: [], noCat: true };
    var cat = tags[tags.length - 1], mine = brandKey(p.brands), sz = num(p.product_quantity), out = [], seenB = {}, failed = true;
    var variants = ['&countries_tags=en:united-arab-emirates', ''];
    for (var v = 0; v < variants.length && out.length < 6; v++) {
      try {
        var r = await fetch('https://world.openfoodfacts.org/api/v2/search?categories_tags=' + encodeURIComponent(cat) + variants[v] + '&fields=' + SFIELDS + '&page_size=60&sort_by=unique_scans_n');
        if (!r.ok) continue; failed = false;
        var j = await r.json();
        (j.products || []).forEach(function (x) {
          var nm = x.product_name_en || x.product_name, b = brandKey(x.brands);
          if (!x.code || x.code === cur.code || !nm || !b || b === mine) return;
          var xs = num(x.product_quantity);
          if (sz && xs && (xs < sz * 0.8 || xs > sz * 1.2)) return;
          if (sz && !xs) return;
          if (seenB[b]) return; seenB[b] = 1;
          if (out.some(function (o) { return o.code === x.code; })) return;
          out.push(x);
        });
      } catch (e) {}
    }
    return { items: out.slice(0, 10), failed: failed && !out.length, sizeKnown: !!sz, cat: clean(cat) };
  }

  async function loadSimilar() {
    var box = $('#simCard'); if (!box || !cur || !cur.p) return;
    var res = await fetchSimilar(cur.p);
    if (!$('#simCard')) return;
    var me = recOf(Object.assign({ code: cur.code }, cur.p));
    simList = res.items.map(function (x) { dbSave(x, 'similar', cur.code); var r = recOf(x); r.better = (RANK[r.ns] || 3) < (RANK[me.ns] || 3) || ((RANK[r.ns] || 3) === (RANK[me.ns] || 3) && r.red < me.red); return r; });
    simList.sort(function (a, b) { return (RANK[a.ns] || 3) - (RANK[b.ns] || 3) || a.red - b.red || (a.sugar == null ? 99 : a.sugar) - (b.sugar == null ? 99 : b.sugar); });
    var h = '<h3>Same product, other brands</h3>';
    if (res.noCat) h += '<div class="muted">This product has no category in the database, so similar products cannot be found.</div>';
    else if (res.failed) h += '<div class="muted">Could not load similar products. Check your internet.</div>';
    else if (!simList.length) h += '<div class="muted">No other brands found' + (res.sizeKnown ? ' in a similar pack size' : '') + '.</div>';
    else {
      h += '<div class="note" style="margin:0 0 6px">' + esc(res.cat) + (res.sizeKnown ? ' · similar pack size (±20%)' : ' · pack size unknown') + ' · saved to your database ' + esc(fmtDate(new Date().toISOString())) + '</div>';
      simList.forEach(function (r, i) {
        var lo = priceBest(r.code);
        h += '<div class="hrow" data-sim="' + i + '">' + (r.img ? '<img src="' + esc(r.img) + '" alt="">' : '<img alt="">') + '<div class="m"><b>' + esc(r.name) + '</b><span class="muted">' + esc(r.brand) + (r.qty ? ' · ' + esc(r.qty) : '') + '</span><div>' +
          (r.ns ? '<span class="score s' + r.ns + '" style="width:24px;height:24px;font-size:13px;margin-right:4px">' + r.ns + '</span>' : '') + (r.better ? '<span class="badge good">Better</span>' : '') + (r.org ? '<span class="badge good">Organic</span>' : '') + (r.red ? '<span class="badge bad">' + r.red + ' red</span>' : '') + (r.sugar != null ? '<span class="chip">sugar ' + r.sugar + ' g</span>' : '') + '<span class="chip" data-pc="' + esc(r.code) + '"' + (lo ? '' : ' style="display:none"') + '>' + (lo ? esc(lo.cur + ' ' + lo.price) : '') + '</span>' + (activePromoOf(r.code) ? '<span class="badge warn">🏷 Promo</span>' : '') + '</div></div></div>';
      });
      h += '<div class="row"><button class="btn full" id="bSimAI">✨ AI insight: compare brands</button></div><div class="ai" id="simOut"></div>';
    }
    box.innerHTML = h;
    Array.prototype.forEach.call(box.querySelectorAll('[data-sim]'), function (el) { el.onclick = function () { openProduct(simList[+el.getAttribute('data-sim')].code); }; });
    var b = $('#bSimAI'); if (b) b.onclick = simInsight;
    bgPrices(simList.slice(0, 8).map(function (r) { return r.code; })).then(function () {
      Array.prototype.forEach.call(document.querySelectorAll('#simCard [data-pc]'), function (el) { var bp = priceBest(el.getAttribute('data-pc')); if (bp) { el.textContent = bp.cur + ' ' + bp.price; el.style.display = ''; } });
    });
  }
  function compact(r) { var m = minMine(r.code); return { name: r.name, brand: r.brand, size: r.qty, nutriscore: r.ns, nova: r.nova, organic: r.org, sugar_g_100g: r.sugar, salt_g_100g: r.salt, sat_fat_g_100g: r.sat, kcal_100g: r.kcal, red_flags: r.red, caution_flags: r.amber, my_lowest_price: (function () { var q = priceBest(r.code); return q ? q.cur + ' ' + q.price + ' at ' + q.store : (m ? m.cur + ' ' + m.price : null); })(), active_promo: (activePromoOf(r.code) || {}).promo ? activePromoOf(r.code).promo.mech : null, saved: fmtDate(r.updatedAt || r.savedAt || '') }; }
  async function simInsight() {
    var out = $('#simOut'), btn = $('#bSimAI'), me = recOf(Object.assign({ code: cur.code }, cur.p));
    btn.disabled = true; out.className = 'ai muted'; out.textContent = 'Comparing brands…';
    var prompt = 'You are a food and shopping adviser in the UAE. Compare the scanned product with the alternatives below using ONLY this data. In plain English, under 200 words: **Best for health** (name and why), **Best for value** (only if prices are given, otherwise say no price data), **How the scanned product ranks**, **Who should choose what**, and **Caveat** (database data may be incomplete). Not medical advice.\\n\\nSCANNED: ' + JSON.stringify(compact(me)) + '\\nALTERNATIVES: ' + JSON.stringify(simList.slice(0, 8).map(compact));
    try { var t = await gemini(prompt); out.className = 'ai'; out.innerHTML = md(t); } catch (e) { out.className = 'ai'; out.innerHTML = '⚠ ' + esc(e.message || 'No connection'); }
    btn.disabled = false;
  }

  /* ---------- saved database view ---------- */
  var dbFilter = { q: '', cat: '', sort: 'new' };
  var COLS = [['name', 'Product'], ['brand', 'Brand'], ['qty', 'Size'], ['cat', 'Category'], ['ns', 'Nutri'], ['nova', 'NOVA'], ['org', 'Organic'], ['sugar', 'Sugar g'], ['salt', 'Salt g'], ['sat', 'Sat fat g'], ['kcal', 'kcal'], ['red', 'Red'], ['amber', 'Caution'], ['price', 'My price'], ['updatedAt', 'Date'], ['via', 'Source']];
  var dbView = { view: 'table', sk: 'updatedAt', dir: -1, org: false, ns: '', brand: '' };
  function cellVal(x, k) {
    if (k === 'price') { var m = minMine(x.code); return m ? m.price : null; }
    if (k === 'org') return x.org ? 1 : 0;
    return x[k];
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isoDay(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function exportRows(rows) {
    return rows.map(function (x) {
      var m = minMine(x.code);
      return { 'Barcode': x.code, 'Product': x.name, 'Brand': x.brand, 'Size': x.qty, 'Category': x.cat, 'Nutri-Score': x.ns, 'NOVA': x.nova == null ? '' : x.nova, 'Organic': x.org ? 'Yes' : 'No', 'Sugar g/100g': x.sugar == null ? '' : x.sugar, 'Salt g/100g': x.salt == null ? '' : x.salt, 'Sat fat g/100g': x.sat == null ? '' : x.sat, 'kcal/100g': x.kcal == null ? '' : x.kcal, 'Red flags': x.red, 'Cautions': x.amber, 'My lowest price': m ? m.price : '', 'Currency': m ? m.cur : '', 'First saved': isoDay(x.savedAt), 'Last updated': isoDay(x.updatedAt), 'Times scanned': x.scans || 0, 'Source': x.via === 'scan' ? 'Scanned' : 'Alternative' };
    });
  }
  function toB64(u8) { var s = '', i; for (i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); }
  function saveOut(name, mime, b64) {
    try {
      if (window.Android && Android.saveFile) { var r = String(Android.saveFile(name, mime, b64)); if (r.indexOf('ERROR') === 0) { toast('Could not save file'); return; } toast('Saved to Downloads: ' + name); return; }
      var bin = atob(b64), u8 = new Uint8Array(bin.length), i; for (i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type: mime })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('Saved: ' + name);
    } catch (e) { toast('Could not save file'); }
  }
  function stamp() { return isoDay(new Date().toISOString()); }
  function periodOf() { return { from: $('#dFrom') ? $('#dFrom').value : '', to: $('#dTo') ? $('#dTo').value : '' }; }
  function inPeriod(d, per) { d = String(d || '').slice(0, 10); if (!d) return false; if (per.from && d < per.from) return false; if (per.to && d > per.to) return false; return true; }
  function avg(list, k) { var v = list.filter(function (x) { return x[k] != null; }); return v.length ? Math.round(v.reduce(function (s, x) { return s + x[k]; }, 0) / v.length * 100) / 100 : ''; }

  function buildTables(rows, per) {
    var db = dbLoad(), all = Object.keys(db).map(function (k) { return db[k]; }), codes = {}, T = {};
    rows.forEach(function (x) { codes[x.code] = 1; });
    var scope = all.filter(function (x) { return codes[x.code] || (x.simTo && codes[x.simTo]); });
    var inScope = {}; scope.forEach(function (x) { inScope[x.code] = 1; });
    var roleOf = function (x) { return x.via === 'scan' ? 'Scanned' : 'Alternative'; };

    T['Products'] = exportRows(rows);

    var bc = [];
    rows.filter(function (x) { return x.via === 'scan'; }).forEach(function (sc) {
      [sc].concat(all.filter(function (a) { return a.simTo === sc.code && a.code !== sc.code; })).forEach(function (x) {
        var b = priceBest(x.code), pa = activePromoOf(x.code);
        bc.push({ 'Compared with': sc.name, 'Role': x.code === sc.code ? 'Scanned' : 'Alternative', 'Brand': x.brand, 'Product': x.name, 'Size': x.qty, 'Nutri-Score': x.ns, 'NOVA': x.nova == null ? '' : x.nova, 'Organic': x.org ? 'Yes' : 'No', 'Sugar g/100g': x.sugar == null ? '' : x.sugar, 'Salt g/100g': x.salt == null ? '' : x.salt, 'Sat fat g/100g': x.sat == null ? '' : x.sat, 'kcal/100g': x.kcal == null ? '' : x.kcal, 'Red flags': x.red, 'Cautions': x.amber, 'Lowest recent price': b ? b.price : '', 'Currency': b ? b.cur : '', 'Store': b ? b.store : '', 'Active promo': pa && pa.promo ? pa.promo.mech : '', 'Last updated': isoDay(x.updatedAt) });
      });
    });
    T['Brand comparison'] = bc;

    var g = {};
    scope.forEach(function (x) { var k = (x.cat || '-') + '|' + (x.brand || '-'); (g[k] = g[k] || []).push(x); });
    T['Brand summary'] = Object.keys(g).sort().map(function (k) {
      var l = g[k], gr = l.map(function (x) { return RANK[x.ns]; }).filter(Boolean), pr = l.map(function (x) { return priceBest(x.code); }).filter(Boolean).map(function (x) { return x.price; });
      return { 'Category': l[0].cat || '', 'Brand': l[0].brand || '', 'Products': l.length, 'Avg sugar g/100g': avg(l, 'sugar'), 'Avg salt g/100g': avg(l, 'salt'), 'Avg sat fat g/100g': avg(l, 'sat'), 'Avg kcal/100g': avg(l, 'kcal'), 'Best Nutri-Score': gr.length ? 'ABCDE'.charAt(Math.min.apply(null, gr) - 1) : '', 'Worst Nutri-Score': gr.length ? 'ABCDE'.charAt(Math.max.apply(null, gr) - 1) : '', 'Organic %': Math.round(l.filter(function (x) { return x.org; }).length / l.length * 100), 'Avg red flags': avg(l, 'red'), 'Lowest recent price': pr.length ? Math.min.apply(null, pr) : '', 'Products on promo': l.filter(function (x) { return activePromoOf(x.code); }).length, 'Last updated': l.map(function (x) { return isoDay(x.updatedAt); }).sort().pop() };
    });

    var pr = [], mine = store('fs_prices') || {}, hist = store('fs_pricehist') || {};
    function addP(code, x, date, src) {
      if (!inScope[code] || !inPeriod(date, per)) return; var d = db[code] || {};
      pr.push({ 'Barcode': code, 'Product': d.name || '', 'Brand': d.brand || '', 'Role': d.via ? roleOf(d) : '', 'Store': x.store, 'Branch / area': x.branch || '', 'Price': x.price, 'Currency': x.cur, 'Price date': date, 'Source': src, 'On promotion': x.promo ? 'Yes' : 'No', 'Promo mechanic': x.promo ? x.promo.mech : '', 'Regular price': x.promo && x.promo.regular ? x.promo.regular : '', 'Promo ends': x.promo && x.promo.until ? x.promo.until : '', 'Latitude': x.lat == null ? '' : x.lat, 'Longitude': x.lon == null ? '' : x.lon });
    }
    Object.keys(mine).forEach(function (c) { (mine[c] || []).forEach(function (x) { addP(c, x, isoDay(x.ts), 'My entry'); }); });
    Object.keys(hist).forEach(function (c) { (hist[c] || []).forEach(function (x) { addP(c, x, String(x.date).slice(0, 10), 'Open Prices'); }); });
    pr.sort(function (x, y) { return x.Product === y.Product ? (x['Price date'] < y['Price date'] ? 1 : -1) : String(x.Product).localeCompare(String(y.Product)); });
    T['Prices'] = pr;

    var pc = [], allc = store('fs_promo') || {};
    Object.keys(allc).forEach(function (code) { var c = allc[code], d = isoDay(new Date(c.ts).toISOString()); if (!inScope[code] || !inPeriod(d, per)) return; pc.push({ 'Barcode': code, 'Product': db[code] ? db[code].name : '', 'Brand': db[code] ? db[code].brand : '', 'Checked': d, 'Live web search': c.live ? 'Yes' : 'No', 'AI summary': String(c.text).replace(/\*\*/g, ''), 'Sources': (c.sources || []).map(function (s) { return s.title || s.uri; }).join('; ') }); });
    T['Promo checks'] = pc;

    var st = settings(), cnt = { scan: 0, alt: 0 }; scope.forEach(function (x) { if (x.via === 'scan') cnt.scan++; else cnt.alt++; });
    var cfg = [['App', 'Food Scanner'], ['App version', VERSION], ['Exported on', stamp()], ['Period from', per.from || 'all'], ['Period to', per.to || 'all'], ['Search filter', dbFilter.q || ''], ['Category filter', dbFilter.cat || 'all'], ['Brand filter', dbView.brand || 'all'], ['Nutri-Score filter', dbView.ns || 'any'], ['Organic only', dbView.org ? 'Yes' : 'No'],
      ['Products in export', rows.length], ['Scanned products in scope', cnt.scan], ['Alternative brand products in scope', cnt.alt], ['Price rows in period', pr.length], ['Promo checks in period', pc.length],
      ['Halal flags', st.halal === false ? 'Off' : 'On'], ['Vegan flags', st.vegan ? 'On' : 'Off'], ['My allergens', st.allergens || ''], ['Default currency', st.currency || 'AED'], ['Gemini model', gModel()], ['Gemini key saved', st.key ? 'Yes' : 'No'], ['Price sources', 'Open Prices (community) and my own entries; not live shelf prices']];
    T['Config'] = cfg.map(function (r) { return { 'Setting': r[0], 'Value': r[1] }; });
    return T;
  }
  var TABLES = ['Products', 'Brand comparison', 'Brand summary', 'Prices', 'Promo checks', 'Config'];
  function exportCsv(rows, table, per) {
    var data = buildTables(rows, per)[table] || []; if (!data.length) { toast('No rows in ' + table + ' for this selection'); return; }
    var cols = Object.keys(data[0]);
    var csv = '\ufeff' + cols.join(',') + '\r\n' + data.map(function (r) { return cols.map(function (c) { return '"' + String(r[c] == null ? '' : r[c]).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
    saveOut('Food Scanner ' + table + ' v' + VERSION + ' ' + stamp() + '.csv', 'text/csv', toB64(new TextEncoder().encode(csv)));
  }
  function exportXlsx(rows, per) {
    if (!window.XLSX) { toast('Excel library missing'); return; }
    var T = buildTables(rows, per), wb = XLSX.utils.book_new();
    TABLES.forEach(function (name) {
      var data = T[name]; if (!data.length) data = [{ 'No data for this selection': '' }];
      var ws = XLSX.utils.json_to_sheet(data), cols = Object.keys(data[0]);
      ws['!cols'] = cols.map(function (c) { var w = String(c).length; data.slice(0, 60).forEach(function (r) { w = Math.max(w, Math.min(60, String(r[c] == null ? '' : r[c]).length)); }); return { wch: Math.max(8, Math.min(60, w + 2)) }; });
      if (name !== 'Config') ws['!autofilter'] = { ref: ws['!ref'] };
      XLSX.utils.book_append_sheet(wb, ws, name);
    });
    saveOut('Food Scanner database v' + VERSION + ' ' + stamp() + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', XLSX.write(wb, { bookType: 'xlsx', type: 'base64' }));
  }

  function showDb() {
    stopCam(); show('history');
    var db = dbLoad(), all = Object.keys(db).map(function (k) { return db[k]; });
    var cats = {}, brands = {}; all.forEach(function (x) { if (x.cat) cats[x.cat] = (cats[x.cat] || 0) + 1; if (x.brand) brands[x.brand] = 1; });
    var sel = 'style="padding:10px;border-radius:10px;background:var(--bg);color:var(--txt);border:1px solid var(--line2);min-width:0;flex:1"';
    var h = '<div class="card"><h3>Saved products</h3><div id="dStats" class="note" style="margin:0 0 8px"></div>' +
      '<input id="dq" placeholder="Search name, brand or category" value="' + esc(dbFilter.q) + '" style="width:100%">' +
      '<div class="row"><select id="dcat" ' + sel + '><option value="">All categories</option>' + Object.keys(cats).sort().map(function (c) { return '<option value="' + esc(c) + '"' + (dbFilter.cat === c ? ' selected' : '') + '>' + esc(c) + ' (' + cats[c] + ')</option>'; }).join('') + '</select>' +
      '<select id="dbrand" ' + sel + '><option value="">All brands</option>' + Object.keys(brands).sort().map(function (c) { return '<option value="' + esc(c) + '"' + (dbView.brand === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
      '<div class="row"><select id="dns" ' + sel + '><option value="">Any Nutri-Score</option>' + ['A', 'B', 'C', 'D', 'E'].map(function (g) { return '<option' + (dbView.ns === g ? ' selected' : '') + '>' + g + '</option>'; }).join('') + '</select>' +
      '<label class="sw" style="border:0;flex:1;padding:0 4px"><span>Organic only</span><input type="checkbox" id="dorg"' + (dbView.org ? ' checked' : '') + '></label></div>' +
      '<div class="row"><button class="btn' + (dbView.view === 'table' ? '' : ' ghost') + '" id="vTable" style="flex:1">Table</button><button class="btn' + (dbView.view === 'cards' ? '' : ' ghost') + '" id="vCards" style="flex:1">Cards</button></div></div>' +
      '<div id="dlist"></div>' +
      '<div class="card"><h3>Export</h3><div class="muted">Period covered by prices and promo checks</div><div class="row"><input id="dFrom" type="date" value="' + esc(dbView.from || '') + '"><input id="dTo" type="date" value="' + esc(dbView.to || '') + '"></div><div class="chips"><span class="chip" data-p="7">7 days</span><span class="chip" data-p="30">30 days</span><span class="chip" data-p="90">90 days</span><span class="chip" data-p="365">1 year</span><span class="chip" data-p="0">All dates</span></div>' +
      '<div class="note" style="margin:0 0 8px">Exports what you see (current filters), including the other brands compared with each scanned product.</div>' +
      '<div class="row"><button class="btn full" id="dXlsx">Excel: all sheets (.xlsx)</button></div><div class="note" style="margin:0">Sheets: Products, Brand comparison, Brand summary, Prices, Promo checks, Config.</div>' +
      '<div class="row"><select id="dTable" ' + sel + '>' + TABLES.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select><button class="btn" id="dCsv">CSV</button></div><div class="note" style="margin:0">CSV exports the one table you pick. Files go to your Downloads folder.</div></div>' +
      '<div class="card"><h3>Ask AI about your saved products</h3><div class="ai muted" id="dOut">Ask anything, e.g. "Which saved milk has the least sugar?" or "What did I save this week?"</div><div class="row"><input id="dAsk" placeholder="Your question"><button class="btn" id="dGo">Ask</button></div></div>' +
      '<div class="row"><button class="btn ghost full" id="dClear">Clear all saved products</button></div>' +
      '<div class="note" style="text-align:center;margin-top:10px">Food Scanner v' + esc(VERSION) + '</div>';
    $('#vHist').innerHTML = h;
    var shown = [];
    function filtered() {
      var q = dbFilter.q.toLowerCase();
      var rows = all.filter(function (x) { return (!q || (x.name + ' ' + x.brand + ' ' + x.cat).toLowerCase().indexOf(q) >= 0) && (!dbFilter.cat || x.cat === dbFilter.cat) && (!dbView.brand || x.brand === dbView.brand) && (!dbView.ns || x.ns === dbView.ns) && (!dbView.org || x.org); });
      var k = dbView.sk, d = dbView.dir;
      rows.sort(function (a, b) {
        var va = cellVal(a, k), vb = cellVal(b, k), na = va == null || va === '', nb = vb == null || vb === '';
        if (na && nb) return 0; if (na) return 1; if (nb) return -1;
        if (k === 'ns') return ((RANK[va] || 9) - (RANK[vb] || 9)) * d;
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * d;
        return String(va).localeCompare(String(vb)) * d;
      });
      return rows;
    }
    function list() {
      var rows = shown = filtered(), o = '';
      var sug = rows.filter(function (x) { return x.sugar != null; }), avg = sug.length ? Math.round(sug.reduce(function (s, x) { return s + x.sugar; }, 0) / sug.length * 10) / 10 : null;
      $('#dStats').textContent = rows.length + ' of ' + all.length + ' products' + (avg != null ? ' · average sugar ' + avg + ' g/100 g' : '') + ' · ' + rows.filter(function (x) { return x.org; }).length + ' organic';
      if (!rows.length) o = '<div class="card muted">Nothing to show. Scan a product or change the filters.</div>';
      else if (dbView.view === 'table') {
        o = '<div class="tw"><table class="dt"><thead><tr>' + COLS.map(function (c) { return '<th data-k="' + c[0] + '">' + esc(c[1]) + (dbView.sk === c[0] ? (dbView.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.slice(0, 300).map(function (x) {
            var m = minMine(x.code);
            return '<tr data-c="' + esc(x.code) + '">' + COLS.map(function (c) {
              var k = c[0], v;
              if (k === 'ns') v = x.ns ? '<span class="score s' + x.ns + '" style="width:22px;height:22px;font-size:12px;margin:0">' + x.ns + '</span>' : '';
              else if (k === 'org') v = x.org ? '✔' : '';
              else if (k === 'price') v = m ? esc(m.cur + ' ' + m.price) : '';
              else if (k === 'updatedAt') v = esc(fmtDate(x.updatedAt));
              else if (k === 'via') v = x.via === 'scan' ? 'Scanned' : 'Alternative';
              else if (k === 'red') v = x.red ? '<b style="color:var(--redtxt)">' + x.red + '</b>' : '0';
              else v = esc(x[k] == null ? '' : x[k]);
              return '<td' + (k === 'name' ? ' class="fc"' : '') + '>' + v + '</td>';
            }).join('') + '</tr>';
          }).join('') + '</tbody></table></div><div class="note">Tap a column title to sort. Tap a row to open the product.' + (rows.length > 300 ? ' Showing the first 300; export to get all.' : '') + '</div>';
      } else {
        rows.slice(0, 150).forEach(function (x) {
          var e = (store('fs_expiry') || {})[x.code], tag = '';
          if (e) { var st = L.expiryStatus(L.daysUntil(e.iso)); tag = '<span class="badge ' + st.cls + '">' + esc(st.text) + '</span>'; }
          o += '<div class="hrow" data-c="' + esc(x.code) + '">' + (x.img ? '<img src="' + esc(x.img) + '" alt="">' : '<img alt="">') + '<div class="m"><b>' + esc(x.name) + '</b><span class="muted">' + esc(x.brand) + (x.qty ? ' · ' + esc(x.qty) : '') + (x.cat ? ' · ' + esc(x.cat) : '') + '</span><div>' + (x.ns ? '<span class="score s' + x.ns + '" style="width:22px;height:22px;font-size:12px;margin-right:4px">' + x.ns + '</span>' : '') + (x.org ? '<span class="badge good">Organic</span>' : '') + tag + '<span class="chip">' + (x.via === 'scan' ? 'scanned' : 'alternative') + ' · ' + esc(fmtDate(x.savedAt)) + '</span></div></div></div>';
        });
      }
      $('#dlist').innerHTML = o;
      Array.prototype.forEach.call(document.querySelectorAll('#dlist [data-c]'), function (el) { el.onclick = function () { openProduct(el.getAttribute('data-c')); }; });
      Array.prototype.forEach.call(document.querySelectorAll('#dlist th'), function (el) { el.onclick = function (ev) { ev.stopPropagation(); var k = el.getAttribute('data-k'); if (dbView.sk === k) dbView.dir = -dbView.dir; else { dbView.sk = k; dbView.dir = (k === 'updatedAt') ? -1 : 1; } list(); }; });
    }
    list();
    $('#dq').oninput = function () { dbFilter.q = this.value; list(); };
    $('#dcat').onchange = function () { dbFilter.cat = this.value; list(); };
    $('#dbrand').onchange = function () { dbView.brand = this.value; list(); };
    $('#dns').onchange = function () { dbView.ns = this.value; list(); };
    $('#dorg').onchange = function () { dbView.org = this.checked; list(); };
    $('#vTable').onclick = function () { dbView.view = 'table'; showDb(); };
    $('#vCards').onclick = function () { dbView.view = 'cards'; showDb(); };
    $('#dXlsx').onclick = function () { dbView.from = $('#dFrom').value; dbView.to = $('#dTo').value; exportXlsx(shown, periodOf()); };
    $('#dCsv').onclick = function () { dbView.from = $('#dFrom').value; dbView.to = $('#dTo').value; exportCsv(shown, $('#dTable').value, periodOf()); };
    Array.prototype.forEach.call(document.querySelectorAll('[data-p]'), function (c) {
      c.onclick = function () { var n = +c.getAttribute('data-p'); if (!n) { $('#dFrom').value = ''; $('#dTo').value = ''; return; } var t = new Date(), f = new Date(Date.now() - n * 864e5); $('#dTo').value = isoDay(t.toISOString()); $('#dFrom').value = isoDay(f.toISOString()); };
    });
    $('#dGo').onclick = async function () {
      var qn = $('#dAsk').value.trim(); if (!qn) { toast('Type a question'); return; }
      var out = $('#dOut'), btn = this; btn.disabled = true; out.className = 'ai muted'; out.textContent = 'Thinking…';
      var recent = all.slice().sort(function (a, b) { return a.updatedAt < b.updatedAt ? 1 : -1; }).slice(0, 80).map(compact);
      var prompt = 'You are a food, health and shopping adviser in the UAE. Today is ' + fmtDate(new Date().toISOString()) + '. Answer the question using ONLY the saved-products database below (each entry has the date it was saved). Name the products and dates you rely on. If the data cannot answer, say so. Plain English, under 220 words, not medical advice.\\n\\nQUESTION: ' + qn + '\\n\\nDATABASE (' + all.length + ' products, showing ' + recent.length + ' newest): ' + JSON.stringify(recent);
      try { var t = await gemini(prompt); out.className = 'ai'; out.innerHTML = md(t); } catch (e) { out.className = 'ai'; out.innerHTML = '⚠ ' + esc(e.message || 'No connection'); }
      btn.disabled = false;
    };
    $('#dClear').onclick = function () { if (confirm('Delete all saved products?')) { store('fs_db', {}); store('fs_hist', []); showDb(); } };
  }

  /* ---------- expiry OCR ---------- */
  var ocrWorker = null, ocrBusy = false, ocrTries = 0, lastIso = null, seen = 0, foundCand = null;

  async function getWorker() {
    if (ocrWorker) return ocrWorker;
    var base = location.origin + '/assets/lib/tess/';
    ocrWorker = await Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: false, workerBlobURL: false, cacheMethod: 'none' });
    await ocrWorker.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
    return ocrWorker;
  }

  async function startExpiry() {
    mode = 'expiry'; stopCam(); show('expiry'); ocrTries = 0; lastIso = null; seen = 0; foundCand = null;
    $('#barcodePanel').style.display = 'none'; $('#expPanel').style.display = '';
    $('#frame').className = 'frame exp'; $('#camHint').textContent = 'Hold steady with the printed date inside the box';
    $('#ocrFound').style.display = 'none'; $('#btnUseFound').style.display = 'none';
    $('#ocrState').textContent = 'Starting camera…';
    try { await startCam(); } catch (e) { $('#ocrState').textContent = 'Camera unavailable. Enter the date below.'; return; }
    $('#ocrState').textContent = 'Loading text reader (first time takes a few seconds)…';
    try { await getWorker(); } catch (e) { $('#ocrState').textContent = 'Text reader failed to load. Enter the date below.'; return; }
    $('#ocrState').textContent = 'Reading…';
    ocrLoop();
  }

  function captureForOcr(invert) {
    var vw = video.videoWidth, vh = video.videoHeight; if (!vw) return null;
    var cw = Math.round(vw * 0.9), ch = Math.round(vh * 0.64), cx = Math.round((vw - cw) / 2), cy = Math.round((vh - ch) / 2);
    var sc = Math.min(1, 1600 / cw);
    work.width = Math.round(cw * sc); work.height = Math.round(ch * sc);
    wctx.drawImage(video, cx, cy, cw, ch, 0, 0, work.width, work.height);
    var img = wctx.getImageData(0, 0, work.width, work.height), d = img.data, hist = new Array(256).fill(0), i, g;
    for (i = 0; i < d.length; i += 4) { g = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0; d[i] = g; hist[g]++; }
    var tot = d.length / 4, lo = 0, hi = 255, acc = 0;
    for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > tot * 0.02) { lo = i; break; } }
    acc = 0; for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > tot * 0.02) { hi = i; break; } }
    var span = Math.max(30, hi - lo);
    for (i = 0; i < d.length; i += 4) {
      g = Math.max(0, Math.min(255, ((d[i] - lo) * 255 / span) | 0)); if (invert) g = 255 - g;
      d[i] = d[i + 1] = d[i + 2] = g; d[i + 3] = 255;
    }
    wctx.putImageData(img, 0, 0);
    return work;
  }

  async function ocrLoop() {
    if (view !== 'expiry' || !stream || !ocrWorker) return;
    if (ocrBusy) { loopTimer = setTimeout(ocrLoop, 300); return; }
    ocrBusy = true; ocrTries++;
    try {
      var cand = null, text = '';
      for (var pass = 0; pass < 2 && !cand; pass++) {
        var c = captureForOcr(pass === 1); if (!c) break;
        var res = await ocrWorker.recognize(c); text = res.data.text || '';
        cand = L.pickExpiry(L.parseDates(text));
        if (view !== 'expiry') { ocrBusy = false; return; }
      }
      if (cand) {
        foundCand = cand;
        seen = (cand.iso === lastIso) ? seen + 1 : 1; lastIso = cand.iso;
        var f = $('#ocrFound'); f.style.display = ''; f.innerHTML = 'Found: <b>' + esc(cand.raw) + '</b> → ' + esc(cand.iso) + (cand.monthOnly ? ' (end of month)' : '');
        $('#btnUseFound').style.display = '';
        $('#ocrState').textContent = 'Confirming… (' + seen + '/2)';
        if (seen >= 2) { ocrBusy = false; acceptExpiry(cand); return; }
      } else {
        $('#ocrState').textContent = ocrTries > 6 ? 'Still no date found. Try the torch, move closer, or enter the date below.' : 'Reading… (' + ocrTries + ')';
      }
    } catch (e) { $('#ocrState').textContent = 'Reading error. Enter the date below.'; }
    ocrBusy = false;
    if (view === 'expiry') loopTimer = setTimeout(ocrLoop, 250);
  }

  function acceptExpiry(c) {
    var all = store('fs_expiry') || {}; if (Array.isArray(all)) all = {};
    all[cur ? cur.code : 'last'] = { iso: c.iso, monthOnly: !!c.monthOnly };
    store('fs_expiry', all);
    try { navigator.vibrate && navigator.vibrate(80); } catch (e) {}
    stopCam(); show('result');
    if (cur) render();
    toast('Expiry saved: ' + c.iso);
  }
  $('#btnUseFound').onclick = function () { if (foundCand) acceptExpiry(foundCand); };
  $('#btnUseManual').onclick = function () {
    var v = $('#manualDate').value; if (!v) { toast('Pick a date first'); return; }
    acceptExpiry({ iso: v, monthOnly: false });
  };
  $('#btnCancelExp').onclick = function () { if (cur) { stopCam(); show('result'); } else goScan(); };
  $('#btnExpOnly').onclick = function () { cur = { code: 'last', p: null, src: null }; startExpiry(); };

  /* ---------- nav / back ---------- */
  $('#navScan').onclick = function () { if (view !== 'scan') goScan(); };
  $('#navHist').onclick = showHistory;
  window.onBack = function () {
    if (view === 'expiry') { $('#btnCancelExp').onclick(); return true; }
    if (view === 'result' || view === 'history' || view === 'settings') { goScan(); return true; }
    return false;
  };
  document.addEventListener('visibilitychange', function () { if (document.hidden) stopCam(); else if (view === 'scan') goScan(); else if (view === 'expiry') startExpiry(); });

  goScan();
})();
