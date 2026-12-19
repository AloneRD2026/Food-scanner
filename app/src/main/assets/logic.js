(function (root) {
  'use strict';
  var MONTHS = { JAN:1, FEB:2, FEV:2, MAR:3, MRZ:3, APR:4, ABR:4, AVR:4, MAY:5, MAI:5, JUN:6, JUL:7, AUG:8, AOU:8, AGO:8, SEP:9, OCT:10, OKT:10, NOV:11, DEC:12, DEZ:12, DIC:12, ENE:1 };
  var MON_RE = 'JAN|FEB|FEV|MAR|MRZ|APR|ABR|AVR|MAY|MAI|JUN|JUL|AUG|AOU|AGO|SEP|OCT|OKT|NOV|DEC|DEZ|DIC|ENE';
  var EXP_KW = /(EXP|BBE|BB\b|BEST\s*BEFORE|BEST\s*BY|USE\s*BY|USE\s*BEFORE|EXPIR|CONSUME|SELL\s*BY|BEFORE|MHD|DLC|DLUO|CONSUM|VENCE|CADUC|ENDING)/;
  var PROD_KW = /(MFG|MFD|MANUF|PROD|PKD|PACKED|PACKING|PKG|PD\b|BATCH)/;

  function dim(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fixYear(y) { y = parseInt(y, 10); return y < 100 ? 2000 + y : y; }
  function mk(y, m, d, monthOnly) {
    y = fixYear(y); m = parseInt(m, 10);
    if (y < 2015 || y > 2050 || m < 1 || m > 12) return null;
    if (d == null) d = dim(y, m);
    d = parseInt(d, 10);
    if (d < 1 || d > dim(y, m)) return null;
    return { iso: y + '-' + pad(m) + '-' + pad(d), monthOnly: !!monthOnly };
  }

  function normalize(text) {
    var s = String(text || '').toUpperCase().replace(/[\r\n\t]+/g, ' ');
    s = s.replace(/(\d)[OQ]/g, '$10').replace(/[OQ](\d)/g, '0$1');
    s = s.replace(/(\d)[IL|]/g, '$11').replace(/[IL|](\d)/g, '1$1');
    s = s.replace(/(\d)[,;:](?=\d)/g, '$1.');
    return s;
  }

  function parseDates(text) {
    var s = normalize(text);
    var used = [];
    function free(a, b) { for (var i = 0; i < used.length; i++) if (a < used[i][1] && b > used[i][0]) return false; return true; }
    var out = [], m, re;

    function push(m, dt) {
      if (!dt) return;
      var a = m.index, b = a + m[0].length;
      if (!free(a, b)) return;
      used.push([a, b]);
      var before = s.slice(Math.max(0, a - 28), a);
      var kind = PROD_KW.test(before.slice(-14)) && !EXP_KW.test(before.slice(-14)) ? 'production' : (EXP_KW.test(before) ? 'expiry' : 'unknown');
      if (PROD_KW.test(before) && !EXP_KW.test(before.slice(-14))) kind = 'production';
      out.push({ iso: dt.iso, monthOnly: dt.monthOnly, kind: kind, raw: m[0].trim() });
    }

    re = /(\d{4})\s*[.\/\-]\s*(\d{1,2})\s*[.\/\-]\s*(\d{1,2})(?!\d)/g;
    while ((m = re.exec(s))) push(m, mk(m[1], m[2], m[3]));

    re = /(?:^|\D)(\d{1,2})\s*[.\/\-\s]\s*(\d{1,2})\s*[.\/\-\s]\s*(\d{4}|\d{2})(?!\d)/g;
    while ((m = re.exec(s))) {
      var lead = m[0].match(/^\D/) ? 1 : 0;
      var fake = { index: m.index + lead, 0: m[0].slice(lead) };
      var d = +m[1], mo = +m[2], dt = null;
      if (mo > 12 && d <= 12) { var t = d; d = mo; mo = t; }
      dt = mk(m[3], mo, d);
      push(fake, dt);
    }

    re = new RegExp('(?:(\\d{1,2})\\s*[.\\/\\- ]?\\s*)?(' + MON_RE + ')[A-Z]{0,6}\\.?\\s*[.\\/\\- ]?\\s*(\\d{4}|\\d{2})(?!\\d)', 'g');
    while ((m = re.exec(s))) push(m, mk(m[3], MONTHS[m[2]], m[1] ? m[1] : null, !m[1]));

    re = /(?:^|\D)(0?[1-9]|1[0-2])\s*[.\/\-]\s*(\d{4}|\d{2})(?!\d)/g;
    while ((m = re.exec(s))) {
      var lead2 = m[0].match(/^\D/) ? 1 : 0;
      push({ index: m.index + lead2, 0: m[0].slice(lead2) }, mk(m[2], m[1], null, true));
    }

    re = /(?:^|\D)(0?[1-9]|1[0-2])\s+(20\d{2})(?!\d)/g;
    while ((m = re.exec(s))) {
      var lead4 = m[0].match(/^\D/) ? 1 : 0;
      push({ index: m.index + lead4, 0: m[0].slice(lead4) }, mk(m[2], m[1], null, true));
    }

    re = /(?:^|\D)(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(20\d{2}|\d{2})(?!\d)/g;
    while ((m = re.exec(s))) {
      var lead3 = m[0].match(/^\D/) ? 1 : 0;
      var a2 = m.index + lead3;
      if (!EXP_KW.test(s.slice(Math.max(0, a2 - 14), a2))) continue;
      push({ index: a2, 0: m[0].slice(lead3) }, mk(m[3], m[2], m[1]));
    }
    return out;
  }

  function pickExpiry(cands) {
    var c = cands.filter(function (x) { return x.kind !== 'production'; });
    var ex = c.filter(function (x) { return x.kind === 'expiry'; });
    var pool = ex.length ? ex : c;
    if (!pool.length) return null;
    pool.sort(function (a, b) { return a.iso < b.iso ? 1 : a.iso > b.iso ? -1 : 0; });
    return pool[0];
  }

  function daysUntil(iso, now) {
    now = now || new Date();
    var p = iso.split('-').map(Number);
    var t = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - t) / 864e5);
  }

  function expiryStatus(days) {
    if (days < 0) return { cls: 'bad', text: 'EXPIRED ' + (-days) + ' day' + (days === -1 ? '' : 's') + ' ago' };
    if (days === 0) return { cls: 'bad', text: 'Expires TODAY' };
    if (days <= 7) return { cls: 'warn', text: days + ' day' + (days === 1 ? '' : 's') + ' left, use soon' };
    if (days <= 30) return { cls: 'mid', text: days + ' days left' };
    var mo = Math.floor(days / 30);
    return { cls: 'good', text: days + ' days left (about ' + mo + ' month' + (mo === 1 ? '' : 's') + ')' };
  }

  function isOrganic(tags, labelsText) {
    var all = (tags || []).join(' ').toLowerCase() + ' ' + String(labelsText || '').toLowerCase();
    return /organic|agriculture-biologique|\bbio\b|-bio\b|biologisch|biologico|ecologico|eu-organic|usda-organic|demeter|bioland|naturland|ecocert|soil-association|krav/.test(all);
  }

  var api = { parseDates: parseDates, pickExpiry: pickExpiry, daysUntil: daysUntil, expiryStatus: expiryStatus, isOrganic: isOrganic };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(typeof window !== 'undefined' ? window : this);
