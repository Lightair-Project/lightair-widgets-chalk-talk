// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Chalk Talk's theme (chalkboard / whiteboard) and hand-drawn SVG helpers, shared by every widget.
var CT = (function () {
  var root = document.documentElement;

  function rgb(hex) {
    var h = String(hex || '#F2D675').trim().replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) return [242, 214, 117];
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); });
  }

  function theme(f) {
    f = f || {};
    var ch = f.board !== 'whiteboard';
    var a = String(f.accent || '#F2D675').trim();
    var op = f.plateOpacity == null ? 0.96 : +f.plateOpacity;
    if (isNaN(op)) op = 0.96;
    if (op > 1) op = op / 100;
    op = Math.max(0.3, Math.min(1, op));
    var isDef = a.toUpperCase() === '#F2D675';
    var rg = rgb(a);
    var base = ch ? a : (isDef ? '#1F5FB8' : a);
    var ar = rgb(base);
    var a1 = ch ? a : (isDef ? '#1F5FB8' : 'rgb(' + rg.map(function (v) { return Math.round(v * 0.5); }).join(',') + ')');
    var fs = f.textSize == null ? 1 : +f.textSize;
    if (isNaN(fs)) fs = 1;
    if (fs > 10) fs = fs / 100;
    fs = Math.max(0.8, Math.min(1.4, fs));

    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--bg', ch ? 'rgba(32,44,40,' + op + ')' : 'rgba(248,247,243,' + op + ')');
    set('--ink', ch ? '#F4F2EA' : '#1D2A3A');
    set('--sub', ch ? '#BFC9C2' : '#46525F');
    set('--a1', a1);
    set('--a2', ch ? '#F4A9BC' : '#C42B3A');
    set('--a3', ch ? '#93C9EA' : '#1F5FB8');
    set('--a4', ch ? '#A5DDB0' : '#1E7B45');
    set('--fr', ch ? '#8A6A47' : '#B7BCC4');
    set('--soft', 'rgba(' + ar.join(',') + ',' + (ch ? 0.28 : 0.16) + ')');
    set('--dust', ch ? 'rgba(255,255,255,.05)' : 'rgba(30,40,60,.04)');
    set('--fs', String(fs));
  }

  theme({});
  Kit.onFields(theme);

  var paths = {
    follow: '<circle cx="10" cy="8" r="4"/><path d="M3 20c0-4 3-6 7-6s7 2 7 6M19 6v6M16 9h6"/>',
    sub: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    paid: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.8c0-1 1-1.6 2.5-1.6s2.5.6 2.5 1.6-1 1.5-2.5 1.9-2.5.9-2.5 2 1 1.8 2.5 1.8 2.5-.7 2.5-1.8"/>',
    cheer: '<path d="M12 3l8 6-8 12L4 9zM4 9h16"/>',
    raid: '<path d="M5 21V4M5 5h13l-2.5 4 2.5 4H5"/>',
    redeem: '<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4zM14 6v3M14 11v2M14 15v3"/>',
    mod: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    host: '<circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5a6 6 0 0 0 0 9M16.5 7.5a6 6 0 0 1 0 9"/>',
    vip: '<path d="M12 3l8 6-8 12L4 9zM4 9h16"/>'
  };

  function icon(name, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || '') + '</svg>';
  }

  function ringIcon(name) {
    return '<svg class="ring" width="76" height="76" viewBox="0 0 76 76" aria-hidden="true">' +
      '<path d="M38 6C58 4 72 20 70 40 68 60 52 72 36 70 18 68 4 54 6 36 8 20 22 8 38 6z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>' +
      '<g transform="translate(20 20) scale(1.5)" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + (paths[name] || '') + '</g>' +
      '</svg>';
  }

  function checkbox(done, animateTick) {
    return '<svg class="chk' + (animateTick ? ' pop' : '') + '" width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">' +
      '<path d="M5 6L27 5 28 27 6 28z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>' +
      (done ? '<path class="tk-mark" pathLength="1" d="M8 17l6 7L29 5" fill="none" stroke="var(--a1)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>' : '') +
      '</svg>';
  }

  function nameColour(n) {
    var s = String(n || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return 'var(--a' + (h % 4 + 1) + ')';
  }

  return { icon: icon, ringIcon: ringIcon, checkbox: checkbox, nameColour: nameColour };
})();

// Chalk Talk question queue: viewers add questions with !q, host steps through with buttons.
var titleEl = document.getElementById('title');
var countEl = document.getElementById('count');
var itemsEl = document.getElementById('items');

var queue = [];

function save() {
  Kit.put('queue', queue);
}

function draw() {
  var f = Kit.fields();
  var waiting = Math.max(0, queue.length - 1);
  titleEl.textContent = f.title || 'Questions';
  countEl.textContent = waiting + ' ' + (f.waitingWord || 'waiting');

  if (!queue.length) {
    itemsEl.innerHTML = '<div class="sb empty">' + Kit.esc(f.emptyText || 'Ask a question with !q in chat') + '</div>';
    return;
  }

  var html = [];
  var first = queue[0];
  html.push(
    '<div class="q-now">' +
    '<div class="hd q-lbl ell">' + Kit.esc(f.nowLabel || 'Answering now') + ' · ' + Kit.esc(first.name) + '</div>' +
    '<div class="q-txt">' + Kit.esc(first.text) + '</div>' +
    '</div>'
  );
  if (queue[1]) {
    html.push(
      '<div class="q-item">' +
      '<span class="sb q-meta ell">' + Kit.esc(f.nextLabel || 'Next') + ' · ' + Kit.esc(queue[1].name) + '</span>' +
      '<div class="q-txt">' + Kit.esc(queue[1].text) + '</div>' +
      '</div>'
    );
  }
  if (queue[2]) {
    html.push(
      '<div class="q-item">' +
      '<span class="sb q-meta ell">' + Kit.esc(f.thenLabel || 'Then') + ' · ' + Kit.esc(queue[2].name) + '</span>' +
      '<div class="q-txt">' + Kit.esc(queue[2].text) + '</div>' +
      '</div>'
    );
  }
  itemsEl.innerHTML = html.join('');
}

function loadState() {
  var saved = Kit.get('queue', []);
  queue = Array.isArray(saved) ? saved : [];
  draw();
}

lightair.on('load', loadState);
lightair.on('storage', loadState);
Kit.onFields(draw);

lightair.on('button', function (name) {
  if (name === 'next' && queue.length) {
    queue.shift();
    save();
    draw();
  } else if (name === 'clear') {
    queue = [];
    save();
    draw();
  }
});

lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') {
    var k = e.kind || {};
    var before = queue.length;
    queue = queue.filter(function (q) {
      return !((k.native_id && q.msgId === k.native_id) || (k.user_id && q.userId === k.user_id));
    });
    if (queue.length !== before) { save(); draw(); }
    return;
  }
  if (Kit.kind(e) !== 'message' || !e.user) return;
  var f = Kit.fields();
  var cmd = String(f.command || '!q').trim().toLowerCase();
  if (!cmd) return;
  var text = String(e.text || '').trim();
  if (text.toLowerCase().indexOf(cmd) !== 0) return;
  var rest = text.slice(cmd.length);
  if (rest && !/^\s/.test(rest)) return;
  var body = rest.trim();
  if (!body) return;

  var uid = e.user.id || '';
  if (f.onePerViewer !== false && uid) {
    var idx = -1;
    for (var i = 0; i < queue.length; i++) {
      if (queue[i].userId === uid) { idx = i; break; }
    }
    if (idx >= 0) {
      queue[idx].text = body;
      queue[idx].msgId = e.native_id || String(e.id || '');
      save();
      draw();
      return;
    }
  }
  queue.push({
    name: Kit.name(e),
    text: body,
    userId: uid,
    msgId: e.native_id || String(e.id || '')
  });
  if (queue.length > 50) queue = queue.slice(0, 50);
  save();
  draw();
});
