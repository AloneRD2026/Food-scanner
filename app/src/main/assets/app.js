(function () {
  'use strict';
  var L = window.Logic;
  var VERSION = '1.0.0';
  try { if (window.Android && Android.version) VERSION = Android.version(); } catch (e) {}
  document.getElementById('ver').textContent = 'v' + VERSION;

  function $(s) { return document.querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(t) { var e = $('#toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(function () { e.style.display = 'none'; }, 2600); }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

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
  var FIELDS = 'code,product_name,product_name_en,generic_name,brands,quantity,serving_size,image_front_url,image_front_small_url,labels,labels_tags,categories,origins,manufacturing_places,countries,stores,packaging,ingredients_text,ingredients_text_en,allergens_tags,traces_tags,additives_tags,nutriscore_grade,nova_group,ecoscore_grade,environmental_score_grade,ingredients_analysis_tags,nutriments,expiration_date,conservation_conditions,link,ingredients_from_palm_oil_n';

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
    $('#vRes').innerHTML = h; $('#vRes').scrollTop = 0; wireResult();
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
      var hdr = { 'Content-Type': 'application/json', 'x-goog-api-key': s.key }, url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent';
      body.tools = [{ google_search: {} }];
      var r = await fetch(url, { method: 'POST', headers: hdr, body: JSON.stringify(body) });
      if (!r.ok && r.status === 400) { delete body.tools; r = await fetch(url, { method: 'POST', headers: hdr, body: JSON.stringify(body) }); }
      var j = await r.json();
      if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? 'Your Gemini key was not accepted. Check it in Settings.' : r.status === 429 ? 'Gemini free limit reached. Try again in a minute.' : ((j.error && j.error.message) || 'AI error ' + r.status));
      var txt = ((j.candidates || [{}])[0].content || { parts: [] }).parts.map(function (x) { return x.text || ''; }).join('').trim();
      if (!txt) throw new Error('The AI returned no answer. Try again.');
      var all = store('fs_ai') || {}; all[cur.code] = txt; store('fs_ai', all);
      out.className = 'ai'; out.innerHTML = md(txt); btn.textContent = 'Explain again';
    } catch (e) { out.className = 'ai'; out.innerHTML = '⚠ ' + esc(e.message || 'No connection'); btn.textContent = '✨ Explain with AI'; }
    btn.disabled = false;
  }
  function showSettings() {
    stopCam(); show('settings'); var s = settings();
    $('#vSet').innerHTML = '<div class="card"><h3>Ingredient check profile</h3>' +
      '<label class="sw"><span>Flag halal concerns<br><span class="muted">pork, gelatine, alcohol, carmine…</span></span><input type="checkbox" id="sHalal"' + (s.halal ? ' checked' : '') + '></label>' +
      '<label class="sw"><span>Flag non-vegan ingredients</span><input type="checkbox" id="sVegan"' + (s.vegan ? ' checked' : '') + '></label>' +
      '<div style="margin-top:10px" class="muted">My allergens (comma separated)</div><textarea id="sAll" rows="2" placeholder="e.g. peanut, sesame, milk">' + esc(s.allergens || '') + '</textarea></div>' +
      '<div class="card"><h3>AI explanation (Gemini)</h3><div class="muted">Paste your free Gemini API key from aistudio.google.com/apikey. It stays on this phone and is only sent to Google when you tap Explain.</div><input id="sKey" type="password" placeholder="Gemini API key" value="' + esc(s.key || '') + '" style="width:100%;margin-top:8px"></div>' +
      '<div class="row"><button class="btn full" id="sSave">Save</button></div><div class="note" style="text-align:center">Food Scanner v' + esc(VERSION) + '</div>';
    $('#sSave').onclick = function () { store('fs_settings', { halal: $('#sHalal').checked, vegan: $('#sVegan').checked, allergens: $('#sAll').value.trim(), key: $('#sKey').value.trim() }); toast('Saved'); goScan(); };
  }
  $('#btnSet').onclick = showSettings;
  function wireResult() {
    var ai = $('#bAI'); if (ai) ai.onclick = askAI;
    var a = $('#bAgain'); if (a) a.onclick = goScan;
    var b = $('#bExp'); if (b) b.onclick = startExpiry;
  }

  /* ---------- history ---------- */
  function addHistory(c) {
    var p = c.p, h = (store('fs_hist') || []).filter(function (x) { return x.code !== c.code; });
    h.unshift({ code: c.code, name: p.product_name_en || p.product_name || 'Unnamed', brand: p.brands || '', img: p.image_front_small_url || p.image_front_url || '', org: L.isOrganic(p.labels_tags, p.labels), ts: Date.now() });
    store('fs_hist', h.slice(0, 50));
  }
  function showHistory() {
    stopCam(); show('history');
    var h = store('fs_hist') || [], ex = store('fs_expiry') || [], html = '<div class="note" style="margin:4px 0 8px">Scan history (stored on this phone only)</div>';
    if (!h.length) html += '<div class="card muted">No scans yet.</div>';
    h.forEach(function (x, i) {
      var e = (store('fs_expiry') || {})[x.code], tag = '';
      if (e) { var st = L.expiryStatus(L.daysUntil(e.iso)); tag = '<span class="badge ' + st.cls + '">' + esc(st.text) + '</span>'; }
      html += '<div class="hrow" data-i="' + i + '">' + (x.img ? '<img src="' + esc(x.img) + '" alt="">' : '<img alt="">') + '<div class="m"><b>' + esc(x.name) + '</b><span class="muted">' + esc(x.brand) + '</span><div>' + (x.org ? '<span class="badge good">Organic</span>' : '') + tag + '</div></div></div>';
    });
    if (h.length) html += '<div class="row"><button class="btn ghost full" id="bClear">Clear history</button></div>';
    html += '<div class="note" style="text-align:center;margin-top:14px">Food Scanner v' + esc(VERSION) + '</div>';
    $('#vHist').innerHTML = html;
    Array.prototype.forEach.call(document.querySelectorAll('.hrow'), function (el) { el.onclick = function () { openProduct(h[+el.getAttribute('data-i')].code); }; });
    var c = $('#bClear'); if (c) c.onclick = function () { store('fs_hist', []); showHistory(); };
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
