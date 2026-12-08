'use strict';
const el = (id) => document.getElementById(id);
const art = (file) => window.packedArt?.[file] || 'Art/' + file;
function read(key) {
  try {
    return window.initialStore ? window.initialStore[key] : localStorage.getItem('bw1.' + key);
  } catch {
    return null;
  }
}
async function write(key, value) {
  try {
    if (window.initialStore) {
      await window.webkit.messageHandlers.save.postMessage({ key, value });
      window.initialStore[key] = value;
    } else localStorage.setItem('bw1.' + key, value);
    return true;
  } catch {
    toast(tr('storageError'));
    return false;
  }
}
function loadGame(key) {
  try {
    const s = JSON.parse(read(key));
    if (s?.regions?.length === 41 && s.factions?.[s.player] && area(s, s.focus) && s.log && s.directions)
      return upgrade(s);
  } catch {}
  return null;
}
const systemLang = /^zh-(Hant|TW|HK|MO)/i.test(navigator.language) ? 'zh-Hant' : 'zh-Hans';
let lang = locales[read('lang')] ? read('lang') : systemLang;
let game = loadGame('auto') || newGame(0, 2, 1),
  modal = null,
  locked = false,
  toastTimer;
const strings = () => locales[lang];
const tr = (key, values = {}) => strings()[key].replace(/\{(\w+)\}/g, (_, k) => values[k]);
const person = (id) => strings().names[id];
const province = (n) => strings().provinces[geo(n).province];
const country = (n) => tr('country', { n });
const place = (n) => province(n) + ' · ' + country(n);
const date = (s) => tr('date', s);
const delta = (n) => (n > 0 ? '+' : '') + n;
const fmt = (n) => n.toLocaleString('en-US');
const palette = [
  '#255789',
  '#267459',
  '#a43122',
  '#84517a',
  '#995a17',
  '#376370',
  '#755136',
  '#388380',
  '#61375d',
  '#596eaf',
  '#795976',
  '#955e3d',
  '#7f6231',
  '#234f5f',
  '#ab4c3c',
];
function color(id) {
  if ([55, 220].includes(id)) return palette[2];
  if (id === 281) return palette[0];
  return palette[id % palette.length];
}
for (const key of Object.keys(sheets))
  document.documentElement.style.setProperty('--p' + key, 'url("' + art('a' + key + '.jpg') + '")');
const icon = (name) => '<i aria-hidden="true">&#x' + icons[name] + ';</i>';
const disabled = (on) => (on ? 'disabled' : '');
const btn = (action, label, type = 'minor', off = false, hint = '') =>
  '<button data-action="' +
  action +
  '" class="' +
  type +
  '" ' +
  (hint ? 'aria-disabled="true" title="' + hint + '"' : disabled(off)) +
  '>' +
  label +
  '</button>';
const ibtn = (action, name, label, type = 'hud') =>
  '<button class="' +
  type +
  '" data-action="' +
  action +
  '" title="' +
  tr(label) +
  '" aria-label="' +
  tr(label) +
  '">' +
  icon(name) +
  '</button>';
function languageButton() {
  return (
    '<button class="hud" data-action="lang" aria-label="' +
    tr('changeLang') +
    '" title="' +
    tr('changeLang') +
    '"><span class="lang">' +
    tr('lang') +
    '</span></button>'
  );
}
function flag(id) {
  return '<span class="flag" style="--color:' + color(id) + '">' + person(id)[0] + '</span>';
}
const active = () => area(game, game.focus);
const mine = (r) => r.faction === game.player;
function toast(s) {
  el('toast').textContent = s;
  el('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el('toast').hidden = true), 2750);
}
function select(n, recenter = false) {
  game.focus = n;
  if (recenter) atlas.focus(n, 1.8);
  render();
}
function openModal(type, opts = {}) {
  modal = { type, ...opts };
  el('toast').hidden = true;
  renderDialog();
}
function close() {
  modal = null;
  renderDialog();
}
function dialog(title, body, footer = '', kind = 'full') {
  return (
    '<article role="dialog" aria-modal="true" class="dialog ' +
    kind +
    '"><header><h2>' +
    title +
    '</h2><span class="spacer"></span>' +
    languageButton() +
    ibtn('close', 'x-lg', 'close') +
    '</header><div class="body">' +
    body +
    '</div>' +
    (footer ? '<footer>' + footer + '</footer>' : '') +
    '</article>'
  );
}
function confirmBox(title, note, action) {
  return dialog(
    tr(title),
    '<p>' + note + '</p>',
    btn('close', tr('cancel')) + btn(action, tr('confirm'), 'primary'),
    'narrow',
  );
}
function render() {
  document.documentElement.lang = lang;
  document.title = tr('title');
  const scene = strings().scenes[game.scene];
  el('bar').innerHTML =
    '<h1 class="brand">' +
    tr('title') +
    '</h1><span class="divider"></span>' +
    '<div class="flex"><span class="season">' +
    tr('season')[Math.floor((game.month - 1) / 3)] +
    '</span><b class="date">' +
    date(game) +
    '</b></div>' +
    '<span class="spacer"></span>' +
    (net.room?.game ? '<span>'+scene+'</span>' : btn('new', scene + ' ' + icon('chevron-down'), 'hud')) +
    btn('logs', icon('journal-text') + tr('logs'), 'hud') +
    '<span class="divider"></span>' +
    languageButton() +
    ibtn('sound', sound.muted() ? 'volume-mute' : 'volume-up', sound.muted() ? 'audioOff' : 'audioOn') +
    ibtn('menu', 'list', 'system');
  el('tools').innerHTML =
    ibtn('out', 'dash-lg', 'zoomOut', '') +
    ibtn('in', 'plus-lg', 'zoomIn', '') +
    ibtn('map', 'arrows-fullscreen', 'allMap', '') +
    ibtn('home', 'crosshair', 'capital', '');
  el('routeHint').textContent = tr('route');
  el('rotate').textContent = tr('rotate');
  renderDistrict();
  atlas.refresh();
  renderDialog();
}
const signs = {
  gold: 'coin',
  food: 'basket2',
  troops: 'shield',
  officers: 'people',
  land: 'flower1',
  water: 'water',
  support: 'heart',
  population: 'houses',
  horses: 'flag',
  price: 'cash-coin',
};
function metric(key, num) {
  return '<span class="metric">' + icon(signs[key]) + tr(key) + '<b>' + fmt(num) + '</b></span>';
}
function details(r, all = false) {
  const stats = { ...r.state, troops: Rules.soldiers(r.officers), officers: r.officers.length };
  const fields = all ? Object.keys(signs) : ['gold', 'food', 'troops', 'officers'];
  return '<div class="resources">' + fields.map((k) => metric(k, stats[k])).join('') + '</div>';
}
function renderDistrict() {
  const r = active(),
    f = factionOf(game, r.no),
    u = r.officers[0],
    owned = mine(r);
  let hero;
  if (u) {
    const role = f.ruler === u.id ? 'ruler' : 'governor';
    hero =
      portrait(u) +
      '<span class="shade"></span><span class="faction">' +
      flag(f.ruler) +
      (owned ? tr('mine') : person(f.ruler)) +
      '</span>' +
      '<span class="herotext"><small class="gold">' +
      tr(role) +
      '</small><b>' +
      person(u.id) +
      '</b></span>';
  } else
    hero =
      '<span class="coverArt"></span><span class="shade"></span><span class="herotext"><b>' +
      tr('free') +
      '</b></span>';
  const commands = owned
    ? Object.keys(divisions).map((d, i) => ['group:' + d, divisionIcons[i], d])
    : [
        ['details', 'file-earmark-text', 'details'],
        u ? ['roster', 'people', 'officers'] : ['near', 'map', 'neighbors'],
        ['origin', 'signpost-split', u ? 'attackTo' : 'moveTo'],
      ];
  el('district').innerHTML =
    '<button class="hero" data-action="' +
    (u ? 'roster' : 'details') +
    '">' +
    hero +
    '</button>' +
    '<div class="districtBody"><button class="between place" data-action="details"><b>' +
    province(r.no) +
    '</b><small>' +
    country(r.no) +
    '　' +
    icon('chevron-right') +
    '</small></button>' +
    details(r) +
    '<div class="commands ' +
    (owned ? 'eight' : '') +
    '">' +
    commands.map(([a, i, l]) => btn(a, icon(i) + tr(l), '', net.room?.game && net.room.me!==net.room.actor && !['details','roster','near'].includes(a))).join('') +
    '</div>' +
    btn(
      owned ? 'end' : 'home',
      tr(owned ? 'end' : 'returnHome') +
        ' ' +
        icon(owned ? 'chevron-double-right' : 'arrow-return-left'),
      'primary', owned && net.room?.game && net.room.me!==net.room.actor,
    ) +
    '</div>';
}
const status = (u) => tr(Rules.available(u) ? 'ready' : u.flags & 1 ? 'used' : 'unable');
function officerList(r, test, off, desc) {
  return (
    '<div class="scroll" id="unitList">' +
    r.officers
      .map((u, i) => {
        const info = desc ? desc(u, i) : tr('troops') + ' ' + u.troops + ' · ' + status(u);
        return btn(
          'unit:' + u.id,
          portrait(u) +
            '<span><b>' +
            person(u.id) +
            '</b><small>' +
            info +
            '</small></span><span class="spacer"></span>' +
            (test(u) ? icon('check2') : ' '),
          'cell ' + (test(u) ? 'selected' : ''),
          off ? off(u, i) : false,
        );
      })
      .join('') +
    '</div>'
  );
}
function meter(key, value) {
  return (
    '<div class="stat"><div class="between">' +
    tr(key) +
    '<b class="gold">' +
    value +
    '</b></div><meter min="0" max="100" value="' +
    value +
    '"></meter></div>'
  );
}
function rosterBox(m, r) {
  const u = actorByID(r, m.id);
  const stats = ['intellect', 'might', 'charm', 'training'].map((k) => meter(k, u[k])).join('');
  const loyal = u.id === factionOf(game, r.no).ruler ? '—' : u.loyalty;
  const weapons = u.troops ? Math.min(100, Math.floor(u.arms / u.troops)) : 100;
  const body =
    officerList(r, (o) => o.id === m.id) +
    '<div class="scroll"><div class="flex">' +
    portrait(u, 'largeFace') +
    '<div><b class="name">' +
    person(u.id) +
    '</b><p>' +
    tr('troops') +
    ' ' +
    u.troops +
    '</p><small>' +
    tr('loyalty') +
    ' ' +
    loyal +
    ' · ' +
    tr('arms') +
    ' ' +
    weapons +
    '</small></div></div>' +
    stats +
    '</div>';
  return dialog(
    place(r.no) + '　' + tr('roster'),
    '<div class="split">' + body + '</div>',
    mine(r) ? btn('workUnit', tr('civic'), 'primary', !Rules.available(u)) : '',
  );
}
function tabs(items, current) {
  return (
    '<div class="tabs">' +
    items
      .map(([action, value, key]) =>
        btn(action + ':' + value, tr(key), value === current ? 'selected' : ''),
      )
      .join('') +
    '</div>'
  );
}
function amount(key, value, min, max, label) {
  return (
    '<div><label class="between">' +
    label +
    '<input type="number" inputmode="numeric" data-key="' +
    key +
    '" min="' +
    min +
    '" max="' +
    max +
    '" value="' +
    value +
    '"></label>' +
    '<div class="amount">' +
    btn('minus:' + key, icon('dash'), 'square') +
    '<input type="range" aria-label="' +
    label +
    '" data-key="' +
    key +
    '" min="' +
    min +
    '" max="' +
    max +
    '" value="' +
    value +
    '">' +
    btn('plus:' + key, icon('plus'), 'square') +
    btn('max:' + key, tr('maxAmount')) +
    '</div></div>'
  );
}
function civBox(m, r) {
  const u = actorByID(r, m.id);
  const currency = m.key === 'support' ? 'food' : 'gold',
    max = Math.min(100, floor(r.state[currency] / (m.ids.length || 1)));
  m.amount = Math.min(max, Math.max(1, m.amount));
  const list = officerList(
    r,
    (o) => m.ids.includes(o.id),
    (o) => !Rules.available(o),
    (o) =>
      Rules.available(o)
        ? tr('intellect') + ' ' + o.intellect + ' · ' + tr('charm') + ' ' + o.charm
        : status(o),
  );
  const reason = r.state[m.key] >= 100 ? tr('limit') : !max ? tr('low', { key: tr(currency) }) : '';
  const panel =
    '<div class="scroll stack">' +
    tabs(
      ['land', 'water', 'support'].map((k) => ['cmd', k, k + 'Cmd']),
      m.key,
    ) +
    '<div class="well">' +
    metric(currency, r.state[currency]) +
    '</div>' +
    (reason
      ? '<p>' + reason + '</p>'
      : amount('amount', m.amount, 1, max, tr('perOfficer', { key: tr(currency) })) +
        '<div id="gain" class="gold"></div>') +
    '</div>';
  return dialog(
    place(r.no) + '　' + tr('civic'),
    '<div class="split">' + list + panel + '</div>',
    '<small>' +
      tr('actions', { n: r.officers.filter(Rules.available).length, total: r.officers.length }) +
      '</small>' +
      btn('batchCivic', tr(m.batch ? 'singleOfficer' : 'multipleOfficers')) +
      btn('perform', tr('perform') + tr(m.key + 'Cmd'), 'primary', !!reason || !m.ids.length),
  );
}
function previewGain() {
  if (!el('gain')) return;
  const m = modal,
    r = active(),
    projection = copy(r);
  let spent = 0;
  for (const id of m.ids) {
    if (projection.state[m.key] === 100) break;
    projection.state[m.key] += playerGain(game, projection, m.key, actorByID(projection, id), m.amount);
    spent += m.amount;
  }
  const gain = projection.state[m.key] - r.state[m.key];
  el('gain').textContent = gain
    ? tr('gain', { key: tr(m.key), v: r.state[m.key], after: r.state[m.key] + gain }) +
      ' · ' +
      tr('resourceCost', { key: tr(m.key === 'support' ? 'food' : 'gold'), n: spent })
    : tr(m.ids.length ? 'zero' : 'only');
}
function neighborList(n, mode, ids = geo(n).slots.filter(Boolean)) {
  if (mode === 'from') ids = ids.filter((x) => mine(area(game, x)));
  return (
    '<div class="options">' +
    ids
      .map((x) => {
        const f = factionOf(game, x);
        return btn(
          mode + ':' + x,
          (f ? flag(f.ruler) : icon('diamond')) +
            '<span><b>' +
            place(x) +
            '</b><small>' +
            (f
              ? person(f.ruler) + ' · ' + tr('troops') + ' ' + Rules.soldiers(area(game, x).officers)
              : tr('free')) +
            '</small></span>',
          'cell',
        );
      })
      .join('') +
    '</div>'
  );
}
function openRoute(from, to) {
  if (net.room?.game && net.room.actor !== net.room.me) return toast(tr('notYourTurn'));
  if (!to || !geo(from).slots.includes(to)) return toast(tr('adjacentOnly'));
  const dest = area(game, to),
    attack = dest.faction !== 255 && !mine(dest);
  if (attack && allied(factionOf(game, from), factionOf(game, to))) return toast(tr('treatyLock'));
  openModal('transfer', {
    from,
    to,
    attack,
    ids: [],
    gold: 0,
    food: attack ? Math.min(300, area(game, from).state.food) : 0,
  });
}
function transferBox(m) {
  const a = area(game, m.from),
    b = area(game, m.to);
  const selected = (u) => m.ids.includes(u.id);
  const forbidden = (u, i) => !Rules.available(u) || (m.attack && !u.troops);
  const desc = (u, i) =>
    tr('troops') + ' ' + u.troops + ' · ' + (m.ids[0] === u.id ? tr('commander') : status(u));
  const list = officerList(a, selected, forbidden, desc);
  const amounts = ['gold', 'food']
    .map((k) =>
      amount(
        k,
        m[k],
        0,
        m.attack ? a.state[k] : Math.min(a.state[k], 30000 - b.state[k]),
        tr(k === 'gold' ? 'supplyGold' : 'supplyFood'),
      ),
    )
    .join('');
  const body =
    '<div class="split">' +
    list +
    '<div class="scroll stack"><b>' +
    place(m.from) +
    ' → ' +
    place(m.to) +
    '</b>' +
    amounts +
    '<p class="infoText">' +
    tr(m.attack ? 'battleNote' : 'stayNote') +
    '</p>' +
    (a.officers.every(forbidden) ? '<p>' + tr('emptyUnits') + '</p>' : '') +
    '</div></div>';
  return dialog(
    tr(m.attack ? 'attackTitle' : 'moveTitle'),
    body,
    '<small>' +
      tr('picked', { n: m.ids.length, troops: Rules.soldiers(a.officers.filter(selected)) }) +
      '</small>' +
      btn(m.attack ? 'calc' : 'move', tr(m.attack ? 'calculate' : 'goMove'), 'primary', !m.ids.length),
  );
}
function scores(c, to, ids) {
  const e = c.neighbors.find((n) => n.no === to),
    a = Rules.assess(c, e, ids);
  const line = (label, n) =>
    '<div class="between">' + tr(label) + ' <strong class="gold">' + n + '</strong></div>';
  const leader = c.officers.find((o) => o.id === ids[0]);
  const count = Rules.soldiers(c.officers.filter((u) => ids.includes(u.id)));
  return {
    pass: a.pass,
    body:
      '<div class="flex">' +
      portrait(leader, 'largeFace') +
      '<div class="stack spacer"><b>' +
      ids.map(person).join('、') +
      '</b>' +
      line('troops', count) +
      line('attackValue', a.off) +
      line('defendValue', a.def) +
      '</div></div>',
  };
}

function replayBox(m) {
  const plan = m.plans[m.index],
    c = data.samples[m.index].context;
  const assessment = scores(c, plan.target, plan.chosen);
  return dialog(
    tr('replay'),
    tabs(
      [
        ['month', 0, 'july'],
        ['month', 1, 'august'],
      ],
      m.index,
    ) +
      '<p>' +
      tr('replayRegion') +
      '</p>' +
      assessment.body +
      '<p class="banner">' +
      tr(plan.launch ? 'launch' : 'defer') +
      '</p><p>' +
      (plan.launch ? tr('provisions', plan) : tr('replayReason') + tr('remember', { n: plan.planned })) +
      '</p><p class="infoText">' +
      tr('replayIntro') +
      '</p>',
    '',
    'narrow',
  );
}
function message(entry) {
  if (entry.type === 'embassy') return courtStatus(entry);
  switch (entry.type) {
    case 'order':
    case 'battleResult':
      return orderMessage(entry);
    case 'worked':
      return tr('spent', {
        ...entry,
        name: person(entry.id),
        key: tr(entry.key),
        cmd: tr(entry.key + 'Cmd'),
        unit: tr(entry.currency),
      });
    case 'moved':
      return tr('movement', { ...entry, to: place(entry.to), names: entry.ids.map(person).join('、') });
    case 'income':
      return tr('income', { key: tr(entry.key), delta: delta(entry.change) });
    case 'cpu':
      return Object.entries(entry.changes)
        .map(([k, n]) => tr(k) + ' ' + delta(n))
        .join('　');
    default:
      return tr(entry.type === 'launch' ? 'cpuLaunch' : 'cpuDefer', {
        names: person(entry.ids[0]),
        troops: entry.count,
        to: place(entry.to),
      });
  }
}
function logBox(m) {
  const items = game.log.filter(
    (e) =>
      m.filter === 0 || (e.owner === game.player || e.defender === game.player) === (m.filter === 1),
  );
  const list = items
    .map(
      (e) =>
        '<div class="item"><small>' +
        date(e) +
        '　' +
        place(e.no) +
        '　' +
        person(e.leader) +
        '</small><div>' +
        message(e) +
        '</div></div>',
    )
    .join('');
  return dialog(
    tr('logs') + '　' + date(game),
    tabs(
      [
        ['filter', 0, 'filterAll'],
        ['filter', 1, 'filterPlayer'],
        ['filter', 2, 'filterCPU'],
      ],
      m.filter,
    ) + (list || '<p>' + tr('logEmpty') + '</p>'),
  );
}
function newBox(m) {
  const scenario = data.world[m.scene];
  const years = data.world
    .map((s, i) =>
      btn(
        'scene:' + i,
        '<b class="gold">' + s.year + '</b>' + strings().scenes[i],
        'cell ' + (i === m.scene ? 'selected' : ''),
      ),
    )
    .join('');
  const rulers = scenario.factions
    .map((f) => {
      const r = area(scenario, f.order[0]);
      return btn(
        'ruler:' + f.id,
        portrait(r.officers[0]) +
          '<span><b>' +
          person(f.ruler) +
          '</b><small>' +
          province(r.no) +
          ' ' +
          r.no +
          '</small></span>',
        'cell ' + (f.id === m.player ? 'selected' : ''),
      );
    })
    .join('');
  const levels = [1, 2, 3]
    .map((d) => btn('level:' + d, d, 'square ' + (d === m.difficulty ? 'selected' : '')))
    .join('');
  return dialog(
    tr('choose') + ' · ' + tr('chooseRuler'),
    '<div class="split" style="grid-template-columns:.7fr 1.3fr"><div class="scroll" id="yearList">' +
      years +
      '</div><div class="scroll" id="rulers"><div class="options">' +
      rulers +
      '</div></div></div>',
    tr('diff') +
      levels +
      '<span class="spacer"></span>' +
      btn('confirmNew', tr('start') + ' · ' + person(scenario.factions[m.player].ruler), 'primary'),
  );
}
function menu() {
  if(net.room?.game) return dialog(tr('roomLobby'), '<p>'+tr('roomCode')+' '+safeText(net.room.code)+'</p>',netBtn('title','modeMenu'),'narrow');
  const save = loadGame('manual');
  return dialog(
    tr('title') + ' · ' + tr('sample'),
    '<div class="stack">' +
      btn('new', tr('new')) +
      netBtn('title','modeMenu') + btn('replay', tr('replay')) +
      '<div class="options">' +
      btn('save', tr('stored')) +
      btn('load', tr('load'), 'minor', !save) +
      '</div>' +
      '<small>' +
      (save
        ? tr('saveSlot', { date: date(save), name: person(save.factions[save.player].ruler) })
        : tr('noSave')) +
      '<br>' +
      tr('autonote') +
      '</small>' +
      btn('help', tr('help')) +
      '</div>',
    '',
    'narrow',
  );
}
function contents(m) {
  const r = active(),
    n = r.no;
  const extra = councilBox(m, r);
  if (extra) return extra;
  switch (m.type) {
    case 'menu':
      return menu();
    case 'help':
      return dialog(
        tr('help'),
        ['guide1', 'guide2', 'guide3', 'guide4'].map((k) => '<p>' + tr(k) + '</p>').join(''),
        btn('menu', tr('exit')),
        '',
      );
    case 'new':
      return newBox(m);
    case 'confirmNew':
      return confirmBox('new', tr('replace'), 'start');
    case 'save':
      return confirmBox('stored', tr('saveNote'), 'store');
    case 'load':
      return confirmBox('load', tr('loadNote'), 'restore');
    case 'logs':
      return logBox(m);
    case 'details':
      return dialog(
        place(n),
        details(r, true) + '<h3>' + tr('neighbors') + '</h3>' + neighborList(n, 'inspect'),
        '',
        '',
      );
    case 'near':
      return dialog(tr('neighbors'), neighborList(n, 'inspect'), '', '');
    case 'roster':
      return rosterBox(m, r);
    case 'civic':
      return civBox(m, r);
    case 'route':
      return dialog(tr('selectTarget'), neighborList(n, 'to'), '', '');
    case 'origin':
      return dialog(tr('origin'), neighborList(n, 'from'), '', '');
    case 'transfer':
      return transferBox(m);
    case 'evaluation': {
      const assessment = scores(context(game, area(game, m.from)), m.to, m.ids);
      return dialog(
        tr('attackTitle'),
        assessment.body +
          '<p class="banner">' +
          tr(assessment.pass ? 'favorable' : 'unfavorable') +
          '</p><p class="infoText">' +
          tr('estimate') +
          tr('battleNote') +
          '</p>',
        btn('reselect', tr('backPick')) + btn('invade', tr('invade'), 'primary'),
        'narrow',
      );
    }
    case 'replay':
      return replayBox(m);
    case 'end': {
      const units = game.regions.filter(mine).flatMap((a) => a.officers);
      return confirmBox(
        'endTitle',
        tr('left', { n: units.filter(Rules.available).length }) + '<br>' + tr('endInfo'),
        'advance',
      );
    }
    case 'busy':
      return '<div class="banner">' + tr('busy') + '</div>';
  }
}
function renderDialog() {
  clearTimeout(courtTimer);
  sound.endRide();
  sound.scene(game.battle ? 'battle' : game.court?.phase === 'audience' ? 'audience' : 'campaign');
  const cover = el('cover');
  cover.hidden = !modal;
  if (!modal) {
    delete cover.dataset.type;
    cover.replaceChildren();
    return;
  }
  const scroll = {};
  if (cover.dataset.type === modal.type) {
    for (const node of cover.querySelectorAll('.scroll[id]')) scroll[node.id] = node.scrollTop;
  }
  cover.dataset.type = modal.type;
  cover.innerHTML = contents(modal);
  for (const id of Object.keys(scroll)) if (el(id)) el(id).scrollTop = scroll[id];
  previewGain();
  previewOrder();
  mountScene();
}
function openWork(id, key = 'land') {
  const u = id === undefined ? active().officers.find(Rules.available) : actorByID(active(), id);
  if (!u) return toast(tr('idle'));
  openModal('civic', { key, id: u.id, ids: [u.id], amount: 50 });
}
function syncAmount(key, n, source) {
  const inputs = document.querySelectorAll('input[data-key="' + key + '"]');
  const value = Math.max(+inputs[0].min, Math.min(+inputs[0].max, Math.trunc(n) || 0));
  modal[key] = value;
  inputs.forEach((x) => {
    if (x !== source || x.validity.badInput || n < 0 || n > +x.max) x.value = value;
  });
  previewGain();
  previewOrder();
}
function persist() {
  return net.room?.game ? false : write('auto', JSON.stringify(game));
}
function commit(s, recenter = true) {
  if (net.room?.game) throw Error('Online command must be confirmed by the room');
  game = s;
  close();
  select(s.focus, recenter);
  persist();
  resumeDialog();
}
async function handle(action) {
  const [key, str] = action.split(':'),
    v = Number(str),
    r = active(),
    m = modal;
  if (await interceptNet(key,str)) return;
  if (['answer', 'nextVisit', 'fastCourt'].includes(key)) return stepCourt(key, str);
  if (councilAction(key, str, v, m, r)) return;
  switch (key) {
    case 'sound':
      sound.toggle();
      render();
      return;
    case 'lang':
      lang = lang === 'zh-Hans' ? 'zh-Hant' : 'zh-Hans';
      el('toast').hidden = true;
      render();
      await write('lang', lang);
      return;
    case 'in':
      atlas.scaleBy(1.3);
      return;
    case 'out':
      atlas.scaleBy(1 / 1.3);
      return;
    case 'map':
      atlas.focus(game.focus, 1);
      return;
    case 'home':
      select(capital(game), true);
      return;
    case 'close':
      if (m?.type === 'confirmNew') {
        m.type = 'new';
        break;
      }
      close();
      return;
    case 'save':
    case 'menu':
    case 'load':
    case 'details':
    case 'route':
    case 'end':
    case 'help':
    case 'near':
      openModal(key);
      return;
    case 'store':
      if (await write('manual', JSON.stringify(game))) {
        close();
        toast(tr('saveOK'));
      }
      return;
    case 'restore': {
      const saved = loadGame('manual');
      if (saved) commit(saved);
      else toast(tr('badSave'));
      return;
    }
    case 'new':
      openModal('new', { scene: game.scene, player: game.player, difficulty: game.difficulty });
      return;
    case 'scene':
      m.scene = v;
      m.player = 0;
      el('rulers').scrollTop = 0;
      break;
    case 'ruler':
      m.player = v;
      break;
    case 'level':
      m.difficulty = v;
      break;
    case 'confirmNew':
      m.type = 'confirmNew';
      break;
    case 'start':
      commit(newGame(m.scene, m.player, m.difficulty));
      return;
    case 'logs':
      openModal('logs', { filter: 0 });
      return;
    case 'filter':
      m.filter = v;
      break;
    case 'roster':
      openModal('roster', { id: r.officers[0].id });
      return;
    case 'inspect':
      close();
      select(v, true);
      return;
    case 'civic':
      openWork();
      return;
    case 'workUnit':
      openWork(m.id);
      return;
    case 'batchCivic':
      m.batch = !m.batch;
      if (!m.batch) m.ids = [m.ids[0] ?? m.id];
      break;
    case 'unit':
      if (m.type === 'civic' && !m.batch) {
        m.id = v;
        m.ids = [v];
        break;
      }
      if (m.type === 'transfer' || m.type === 'civic') {
        if (m.ids.includes(v)) m.ids = m.ids.filter((i) => i !== v);
        else if (m.attack && m.ids.length === 5) return toast(tr('noMore'));
        else m.ids.push(v);
      } else m.id = v;
      break;
    case 'cmd':
      m.key = str;
      break;
    case 'max':
      syncAmount(str, Number(el('cover').querySelector('input[data-key="' + str + '"]').max));
      return;
    case 'minus':
    case 'plus':
      syncAmount(str, m[str] + (key === 'plus' ? 1 : -1));
      return;
    case 'perform': {
      const next = copy(game);
      for (const id of m.ids) {
        if (area(next, r.no).state[m.key] === 100) break;
        develop(next, r.no, m.key, id, m.amount);
      }
      commit(next, false);
      toast(message(next.log[0]));
      return;
    }
    case 'origin': {
      const from = geo(r.no).slots.filter((n) => n && mine(area(game, n)));
      if (from.length === 1) openRoute(from[0], r.no);
      else if (from.length) openModal('origin');
      else toast(tr('noSource'));
      return;
    }
    case 'to':
      openRoute(r.no, v);
      return;
    case 'from':
      openRoute(v, r.no);
      return;
    case 'move': {
      const next = copy(game);
      transfer(next, m.from, m.to, m.ids, m.gold, m.food);
      commit(next);
      toast(message(next.log[0]));
      return;
    }
    case 'calc':
      if (!m.food) return toast(tr('needRations'));
      m.type = 'evaluation';
      break;
    case 'reselect':
      m.type = 'transfer';
      break;
    case 'month':
      m.index = v;
      break;
    case 'replay': {
      const plans = await Promise.all(data.samples.map((c) => strategy('attack', c)));
      openModal('replay', { plans, index: 0 });
      return;
    }
    case 'advance': {
      if (!game.pending) fastCourt = false;
      openModal('busy');
      const next = await nextMonth(game);
      commit(next, false);
      if (!modal) openModal('logs', { filter: 0 });
      return;
    }
  }
  renderDialog();
}
async function dispatch(action) {
  if (locked) return;
  locked = true;
  try {
    await handle(action);
  } catch (e) {
    console.error(e);
    close();
    resumeDialog();
    toast(tr('failed'));
  } finally {
    locked = false;
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (b && !b.disabled) dispatch(b.dataset.action);
  if (e.target === el('cover')) dispatch('close');
});
document.addEventListener('beforeinput', (e) => {
  if (e.target.type === 'number' && e.target.dataset.key && /[-−]/.test(e.data || '')) e.preventDefault();
});
document.addEventListener('input', (e) => {
  const i = e.target;
  if (i.dataset.key) syncAmount(i.dataset.key, Number(i.value), i.type === 'number' ? i : null);
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.key) syncAmount(e.target.dataset.key, Number(e.target.value));
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') dispatch(modal ? 'close' : 'menu');
});
const atlas = makeAtlas(el('atlas'), { selected: () => game.focus, select, route: openRoute });
select(game.focus);
atlas.focus(game.focus, 1);
netInit();
