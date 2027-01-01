/* 군산 오프라인 보조 플로터 - 공통 로직 (UI 없음)
 * 순수 계산(거리·방위·DMM·어획 통계·GPX·저장소)만 담는다. 브라우저와 테스트(qjs) 양쪽에서 동작.
 */
(function (root) {
  'use strict';

  var SPECIES = [
    { id: 'octopus',     name: '문어',     short: '문', day: '#7C3AED', night: '#C4A7FF' },
    { id: 'seabream',    name: '참돔',     short: '참', day: '#DC2626', night: '#FF7A7A' },
    { id: 'rockfish',    name: '우럭',     short: '우', day: '#2563EB', night: '#7DB4FF' },
    { id: 'flatfish',    name: '광어',     short: '광', day: '#15803D', night: '#5FE08F' },
    { id: 'cuttlefish',  name: '갑오징어', short: '갑', day: '#0891B2', night: '#4FD8E8' },
    { id: 'scorpionfish',name: '쏨뱅이',   short: '쏨', day: '#C2410C', night: '#FFA24A' },
    { id: 'grouper',     name: '붉바리',   short: '붉', day: '#BE185D', night: '#FF7DC0' }
  ];
  var SPECIES_BY_ID = {};
  SPECIES.forEach(function (s) { SPECIES_BY_ID[s.id] = s; });

  function spById(id) { return SPECIES_BY_ID[id] || null; }
  function spName(id) { var s = SPECIES_BY_ID[id]; return s ? s.name : (id || ''); }
  function spColor(id, theme) {
    var s = SPECIES_BY_ID[id];
    if (!s) return theme === 'night' ? '#c9d1d9' : '#374151';
    return theme === 'night' ? s.night : s.day;
  }
  function detectSpecies(text) {
    if (!text) return null;
    for (var i = 0; i < SPECIES.length; i++) {
      if (text.indexOf(SPECIES[i].name) >= 0) return SPECIES[i].id;
    }
    return null;
  }

  /* ---------------- 지리 계산 ---------------- */
  var D2R = Math.PI / 180, R2D = 180 / Math.PI;
  var EARTH_M = 6371008.8;
  var M_PER_DEG_LAT = 111132.0;

  function distanceMeters(lat1, lon1, lat2, lon2) {
    var p1 = lat1 * D2R, p2 = lat2 * D2R;
    var dp = (lat2 - lat1) * D2R, dl = (lon2 - lon1) * D2R;
    var a = Math.sin(dp / 2) * Math.sin(dp / 2) +
            Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * EARTH_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function bearingDeg(lat1, lon1, lat2, lon2) {
    var p1 = lat1 * D2R, p2 = lat2 * D2R, dl = (lon2 - lon1) * D2R;
    var y = Math.sin(dl) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    var b = Math.atan2(y, x) * R2D;
    return (b + 360) % 360;
  }
  function padZero(v, n) {
    var s = String(v);
    while (s.length < n) s = '0' + s;
    return s;
  }
  /* DMM: 35°50.12'N 126°24.30'E */
  function fmtDMM(lat, lon) {
    function one(v, pos, neg) {
      var a = Math.abs(v);
      var d = Math.floor(a);
      var m = Math.round((a - d) * 6000) / 100;   // 소수 둘째 자리까지 반올림
      if (m >= 60) { d += 1; m = 0; }
      var ms = m.toFixed(2);
      if (ms.length < 5) ms = ('000' + ms).slice(-5);
      return d + '°' + ms + "'" + (v >= 0 ? pos : neg);
    }
    return one(lat, 'N', 'S') + ' ' + one(lon, 'E', 'W');
  }
  function fmtDMMLat(v) {
    var a = Math.abs(v), d = Math.floor(a), m = Math.round((a - d) * 6000) / 100;
    if (m >= 60) { d += 1; m = 0; }
    var ms = m.toFixed(2); if (ms.length < 5) ms = ('000' + ms).slice(-5);
    return d + '°' + ms + "'" + (v >= 0 ? 'N' : 'S');
  }
  function fmtDMMLon(v) {
    var a = Math.abs(v), d = Math.floor(a), m = Math.round((a - d) * 6000) / 100;
    if (m >= 60) { d += 1; m = 0; }
    var ms = m.toFixed(2); if (ms.length < 5) ms = ('000' + ms).slice(-5);
    return d + '°' + ms + "'" + (v >= 0 ? 'E' : 'W');
  }
  /* 격자 눈금 라벨: 분 단위 step(min) */
  function fmtDMMGrid(v, hemiPos, hemiNeg, stepMin) {
    var a = Math.abs(v), d = Math.floor(a + 1e-9), m = (a - d) * 60;
    var dec = (stepMin < 1) ? (stepMin < 0.1 ? 2 : 1) : 0;
    var mr = Number(m.toFixed(dec));
    if (mr >= 60 - 1e-9) { d += 1; mr = 0; }
    var ms = dec ? mr.toFixed(dec) : padZero(Math.round(mr), 2);
    return d + '°' + ms + "'" + (v >= 0 ? hemiPos : hemiNeg);
  }
  function formatDuration(minutes) {
    if (!isFinite(minutes) || minutes < 0) return '–';
    var m = Math.round(minutes);
    if (m < 1) return '1분 미만';
    if (m < 60) return m + '분';
    var h = Math.floor(m / 60), r = m % 60;
    return h + '시간 ' + padZero(r, 2) + '분';
  }
  function pad2(n) { return padZero(Math.round(n), 2); }
  function fmtDateTime(d) {
    if (!(d instanceof Date)) d = new Date(d);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtDateShort(d) {
    if (!(d instanceof Date)) d = new Date(d);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function fmtClock(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function toLocalInputValue(d) {
    if (!(d instanceof Date)) d = new Date(d);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fromLocalInputValue(s) {
    if (!s) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0);
  }
  function knotsFromMps(v) { return (v == null || isNaN(v)) ? null : v * 1.943844; }
  function dayOfYear(d) {
    var start = new Date(d.getFullYear(), 0, 1);
    return Math.floor((d.getTime() - start.getTime()) / 86400000) + 1;
  }
  function daysInYear(y) {
    return ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 366 : 365;
  }
  function circularDayDiff(a, b, len) {
    var d = Math.abs(a - b);
    return Math.min(d, len - d);
  }

  /* ---------------- 어획 마크 · 통계 · 추천 ---------------- */
  function normQty(q) {
    q = Math.round(Number(q));
    if (!isFinite(q) || q < 1) return 1;
    return Math.min(q, 999);
  }
  function filterCatches(catches, opts) {
    opts = opts || {};
    var out = [];
    if (opts.mode === 'month') {
      var mo = Number(opts.month);
      catches.forEach(function (c) {
        var d = new Date(c.ts);
        if (d.getMonth() + 1 === mo) out.push(c);
      });
      return out;
    }
    var now = opts.now instanceof Date ? opts.now : new Date();
    var half = opts.halfWindow == null ? 15 : opts.halfWindow;
    var todayDoy = dayOfYear(now), todayLen = daysInYear(now.getFullYear());
    catches.forEach(function (c) {
      var d = new Date(c.ts);
      var len = daysInYear(d.getFullYear());
      var diff = circularDayDiff(dayOfYear(d), todayDoy, len);
      if (diff <= half || diff <= half * len / todayLen) out.push(c);
    });
    return out;
  }
  function clusterSpots(catches, radiusNM) {
    var radiusM = (radiusNM == null ? 0.4 : radiusNM) * 1852;
    var clusters = [];
    var sorted = catches.slice().sort(function (a, b) { return new Date(b.ts) - new Date(a.ts); });
    sorted.forEach(function (c) {
      var best = null, bestD = Infinity;
      for (var i = 0; i < clusters.length; i++) {
        var cl = clusters[i];
        var d = distanceMeters(c.lat, c.lon, cl.lat, cl.lon);
        if (d <= radiusM && d < bestD) { best = cl; bestD = d; }
      }
      var qty = normQty(c.qty);
      if (!best) {
        best = { lat: c.lat, lon: c.lon, qty: 0, marks: 0, spQty: {}, lastTs: c.ts, firstTs: c.ts,
                 _sumLat: 0, _sumLon: 0, members: [] };
        clusters.push(best);
      }
      best.marks += 1;
      best.qty += qty;
      best._sumLat += c.lat; best._sumLon += c.lon;
      best.lat = best._sumLat / best.marks;
      best.lon = best._sumLon / best.marks;
      best.spQty[c.sp] = (best.spQty[c.sp] || 0) + qty;
      if (new Date(c.ts) > new Date(best.lastTs)) best.lastTs = c.ts;
      if (new Date(c.ts) < new Date(best.firstTs)) best.firstTs = c.ts;
      best.members.push(c.id);
    });
    clusters.forEach(function (cl) { delete cl._sumLat; delete cl._sumLon; });
    clusters.sort(function (a, b) { return (b.qty - a.qty) || (b.marks - a.marks); });
    return clusters;
  }
  function aggregateBySpecies(catches, radiusNM) {
    var totalQty = 0, bySp = {};
    catches.forEach(function (c) {
      var q = normQty(c.qty);
      totalQty += q;
      if (!bySp[c.sp]) bySp[c.sp] = { sp: c.sp, name: spName(c.sp), qty: 0, marks: 0, list: [] };
      bySp[c.sp].qty += q; bySp[c.sp].marks += 1; bySp[c.sp].list.push(c);
    });
    var rows = Object.keys(bySp).map(function (k) {
      var r = bySp[k];
      var spots = clusterSpots(r.list, radiusNM).length;
      return { sp: r.sp, name: r.name, qty: r.qty, marks: r.marks, spots: spots,
               share: totalQty ? r.qty / totalQty : 0 };
    });
    rows.sort(function (a, b) { return (b.qty - a.qty) || (b.marks - a.marks); });
    return { totalQty: totalQty, totalMarks: catches.length, rows: rows };
  }
  function recommend(catches, opts) {
    opts = opts || {};
    var matched = filterCatches(catches, opts);
    var radiusNM = opts.radiusNM == null ? 0.4 : opts.radiusNM;
    var agg = aggregateBySpecies(matched, radiusNM);
    var clusters = clusterSpots(matched, radiusNM);
    return { matched: matched, totalAll: catches.length, agg: agg, clusters: clusters,
             top: agg.rows[0] || null };
  }
  function clustersForSpecies(clusters, sp) {
    if (!sp) return clusters.slice();
    var out = clusters.filter(function (c) { return (c.spQty[sp] || 0) > 0; });
    out.sort(function (a, b) { return ((b.spQty[sp] || 0) - (a.spQty[sp] || 0)) || (b.qty - a.qty); });
    return out;
  }

  /* ---------------- GPX ---------------- */
  function escXml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }
  function decodeXml(s) {
    return String(s == null ? '' : s)
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); })
      .replace(/&amp;/g, '&');
  }
  function isoNoMs(ms) {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  }
  function buildGPX(opts) {
    opts = opts || {};
    var now = opts.now instanceof Date ? opts.now : new Date();
    var L = [];
    L.push('<?xml version="1.0" encoding="UTF-8"?>');
    L.push('<gpx version="1.1" creator="Gunsan Backup Plotter" xmlns="http://www.topografix.com/GPX/1/1">');
    L.push('  <metadata><name>' + escXml(opts.title || '군산 보조 플로터 내보내기') + '</name>' +
           '<time>' + isoNoMs(now.getTime()) + '</time></metadata>');
    (opts.waypoints || []).forEach(function (w) {
      var t = w.ts ? new Date(w.ts) : null;
      L.push('  <wpt lat="' + Number(w.lat).toFixed(6) + '" lon="' + Number(w.lon).toFixed(6) + '">' +
        '<name>' + escXml(w.name || '포인트') + '</name>' +
        (w.memo ? '<desc>' + escXml(w.memo) + '</desc>' : '') +
        (t && !isNaN(t.getTime()) ? '<time>' + isoNoMs(t.getTime()) + '</time>' : '') +
        '<type>waypoint</type></wpt>');
    });
    (opts.catches || []).forEach(function (c) {
      var nm = spName(c.sp) || c.sp || '어종';
      var qty = normQty(c.qty);
      var t = new Date(c.ts);
      L.push('  <wpt lat="' + Number(c.lat).toFixed(6) + '" lon="' + Number(c.lon).toFixed(6) + '">' +
        '<name>' + escXml('어획 ' + nm + ' ×' + qty) + '</name>' +
        '<desc>' + escXml('어종: ' + nm + ' | 수량: ' + qty + (c.memo ? ' | 메모: ' + c.memo : '')) + '</desc>' +
        (isNaN(t.getTime()) ? '' : '<time>' + isoNoMs(t.getTime()) + '</time>') +
        '<type>' + escXml('catch:' + nm) + '</type></wpt>');
    });
    if (opts.track && opts.track.length) {
      L.push('  <trk><name>항적</name><trkseg>');
      opts.track.forEach(function (p) {
        var t = p[2] ? '<time>' + isoNoMs(p[2]) + '</time>' : '';
        L.push('    <trkpt lat="' + Number(p[0]).toFixed(6) + '" lon="' + Number(p[1]).toFixed(6) + '">' + t + '</trkpt>');
      });
      L.push('  </trkseg></trk>');
    }
    L.push('</gpx>');
    return L.join('\n') + '\n';
  }
  function xmlTag(block, tag) {
    var m = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + tag + '>', 'i').exec(block);
    return m ? decodeXml(m[1].replace(/<[^>]+>/g, '')).trim() : '';
  }
  function xmlAttr(attrs, name) {
    var m = new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"', 'i').exec(attrs) ||
            new RegExp("\\b" + name + "\\s*=\\s*'([^']*)'", 'i').exec(attrs);
    return m ? m[1] : null;
  }
  function parseGPX(xml, idPrefix) {
    var waypoints = [], catches = [], track = [];
    if (!xml || typeof xml !== 'string') return { waypoints: waypoints, catches: catches, track: track };
    var prefix = idPrefix || 'x';
    var seq = 0;
    function nextId() { seq += 1; return prefix + Date.now().toString(36) + seq.toString(36); }
    var reWpt = /<wpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/wpt>)/gi, m;
    while ((m = reWpt.exec(xml))) {
      var attrs = m[1], body = m[2] || '';
      var lat = parseFloat(xmlAttr(attrs, 'lat')), lon = parseFloat(xmlAttr(attrs, 'lon'));
      if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      var name = xmlTag(body, 'name') || xmlTag(body, 'desc') || '가져온 포인트';
      var desc = xmlTag(body, 'desc');
      var type = xmlTag(body, 'type');
      var timeStr = xmlTag(body, 'time');
      var t = timeStr ? new Date(timeStr) : null;
      var ts = (t && !isNaN(t.getTime())) ? t.toISOString() : new Date().toISOString();
      var sp = detectSpecies(name) || detectSpecies(desc) || detectSpecies(type);
      if (sp) {
        var qm = /수량\s*[:x×]?\s*(\d+)/.exec(desc) || /×\s*(\d+)/.exec(name) || /(\d+)\s*마리/.exec(name + ' ' + desc);
        var memo = '';
        var mm = /메모\s*[:：]\s*([^|]+)/.exec(desc);
        if (mm) memo = mm[1].trim();
        if (!memo && desc && detectSpecies(desc) == null) memo = desc;
        catches.push({ id: nextId(), sp: sp, qty: qm ? normQty(qm[1]) : 1, memo: memo,
                       lat: lat, lon: lon, ts: ts });
      } else {
        waypoints.push({ id: nextId(), name: name, memo: desc || '', lat: lat, lon: lon, ts: ts });
      }
    }
    var reTrk = /<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/gi;
    while ((m = reTrk.exec(xml))) {
      var lat2 = parseFloat(xmlAttr(m[1], 'lat')), lon2 = parseFloat(xmlAttr(m[1], 'lon'));
      if (!isFinite(lat2) || !isFinite(lon2)) continue;
      var ts2 = xmlTag(m[2] || '', 'time');
      var d2 = ts2 ? new Date(ts2) : null;
      track.push([Number(lat2.toFixed(5)), Number(lon2.toFixed(5)),
                  (d2 && !isNaN(d2.getTime())) ? d2.getTime() : 0]);
    }
    return { waypoints: waypoints, catches: catches, track: track };
  }

  /* ---------------- 저장소(localStorage) ---------------- */
  var K_CATCH = 'catch:', K_WP = 'wp:', K_TRACK = 'plotter.track';
  var K_PREF = 'pref.';
  function safeGet(store, k) { try { return store.getItem(k); } catch (e) { return null; } }
  function safeSet(store, k, v) { try { store.setItem(k, v); return true; } catch (e) { return false; } }
  function safeRemove(store, k) { try { store.removeItem(k); return true; } catch (e) { return false; } }
  function listByPrefix(store, prefix) {
    var out = [];
    if (!store) return out;
    var keys = [];
    try {
      for (var i = 0; i < store.length; i++) {
        var k = store.key(i);
        if (k && k.indexOf(prefix) === 0) keys.push(k);
      }
    } catch (e) { return out; }
    keys.sort();
    keys.forEach(function (k) {
      var raw = safeGet(store, k);
      if (raw == null) return;
      try {
        var v = JSON.parse(raw);
        if (v && typeof v === 'object') { if (!v.id) v.id = k.slice(prefix.length); out.push(v); }
      } catch (e) { /* 손상된 값은 건너뜀 */ }
    });
    return out;
  }
  function makeId(prefix) {
    return (prefix || 'm') + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
  }
  function loadCatches(store) {
    return listByPrefix(store, K_CATCH).filter(function (c) {
      return c && isFinite(c.lat) && isFinite(c.lon) && c.sp;
    }).sort(function (a, b) { return new Date(a.ts) - new Date(b.ts); });
  }
  function saveCatch(store, c) {
    if (!c.id) c.id = makeId('c');
    return safeSet(store, K_CATCH + c.id, JSON.stringify(c));
  }
  function deleteCatch(store, id) { return safeRemove(store, K_CATCH + id); }
  function loadWaypoints(store) {
    return listByPrefix(store, K_WP).filter(function (w) {
      return w && isFinite(w.lat) && isFinite(w.lon);
    }).sort(function (a, b) { return new Date(a.ts) - new Date(b.ts); });
  }
  function saveWaypoint(store, w) {
    if (!w.id) w.id = makeId('w');
    return safeSet(store, K_WP + w.id, JSON.stringify(w));
  }
  function deleteWaypoint(store, id) { return safeRemove(store, K_WP + id); }
  function loadTrack(store) {
    var raw = safeGet(store, K_TRACK);
    if (!raw) return [];
    try {
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (p) {
        return Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]);
      }).map(function (p) { return [Number(p[0]), Number(p[1]), Number(p[2]) || 0]; });
    } catch (e) { return []; }
  }
  function saveTrack(store, pts) {
    return safeSet(store, K_TRACK, JSON.stringify(pts));
  }
  function getPref(store, key, def) {
    var raw = safeGet(store, K_PREF + key);
    if (raw == null) return def;
    try { return JSON.parse(raw); } catch (e) { return def; }
  }
  function setPref(store, key, val) { return safeSet(store, K_PREF + key, JSON.stringify(val)); }

  var api = {
    SPECIES: SPECIES, spById: spById, spName: spName, spColor: spColor, detectSpecies: detectSpecies,
    distanceMeters: distanceMeters, bearingDeg: bearingDeg,
    fmtDMM: fmtDMM, fmtDMMLat: fmtDMMLat, fmtDMMLon: fmtDMMLon, fmtDMMGrid: fmtDMMGrid,
    formatDuration: formatDuration, fmtDateTime: fmtDateTime, fmtDateShort: fmtDateShort, fmtClock: fmtClock,
    pad2: pad2, toLocalInputValue: toLocalInputValue, fromLocalInputValue: fromLocalInputValue,
    knotsFromMps: knotsFromMps, dayOfYear: dayOfYear, daysInYear: daysInYear, circularDayDiff: circularDayDiff,
    normQty: normQty, filterCatches: filterCatches, clusterSpots: clusterSpots,
    aggregateBySpecies: aggregateBySpecies, recommend: recommend, clustersForSpecies: clustersForSpecies,
    escXml: escXml, decodeXml: decodeXml, buildGPX: buildGPX, parseGPX: parseGPX,
    loadCatches: loadCatches, saveCatch: saveCatch, deleteCatch: deleteCatch,
    loadWaypoints: loadWaypoints, saveWaypoint: saveWaypoint, deleteWaypoint: deleteWaypoint,
    loadTrack: loadTrack, saveTrack: saveTrack, getPref: getPref, setPref: setPref,
    listByPrefix: listByPrefix, makeId: makeId,
    M_PER_DEG_LAT: M_PER_DEG_LAT
  };
  root.PlotterCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
