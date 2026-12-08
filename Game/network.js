'use strict';
const net = {
  screen: 'title',
  room: null,
  session: null,
  preview: null,
  scene: 0,
  sessions: [],
  busy: false,
  epoch: 0,
  polling: false,
  failed: false,
  notice: '',
  timer: 0,
};
function netInit() {
  try {
    net.sessions = JSON.parse(read('rooms') || '[]');
  } catch {}
  if (!Array.isArray(net.sessions)) net.sessions = [];
  net.address = read('server') || '';
  document.documentElement.style.setProperty('--opening-map', 'url("' + art('a0.jpg') + '")');
  document.documentElement.style.setProperty(
    '--opening-rider',
    'url("' + art('courier-gallop.png') + '")',
  );
  showGate('title');
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pollRoom();
  });
  window.addEventListener('online', pollRoom);
  net.timer = setInterval(pollRoom, 1600);
}
const safeText = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const netBtn = (key, label, off = false) => btn('net-' + key, tr(label), 'minor', off);
function setGateHTML(body) {
  el('gate').innerHTML = '<section class="gatePanel">' + body + '</section>';
}
function showGate(screen) {
  net.screen = screen;
  el('gate').hidden = !screen;
  if (screen) {
    clearTimeout(travelTimer);
    el('netTravel').replaceChildren();
    sound.endRide();
  }
  document.querySelector('main').inert = !!screen;
  el('cover').inert = !!screen;
  if (!screen) return;
  el('gate').dataset.screen = screen;
  el('gate').setAttribute('aria-label', tr('title'));
  if (screen === 'title') {
    setGateHTML(
      '<div class="openingRider" aria-hidden="true"><i></i></div><div class="titleScene"><h1>' +
        tr('title') +
        '</h1><div class="modeButtons">' +
        btn('net-solo', tr('soloMode'), 'primary') +
        netBtn('online', 'onlineMode') +
        languageButton() +
        '</div></div>',
    );
    return;
  }
  const notice = '<p id="netNotice" role="status">' + safeText(net.notice) + '</p>';
  let body = '';
  if (screen === 'network') {
    body =
      '<label>' +
      tr('serverAddress') +
      '<input id="netAddress" type="url" placeholder="https://example.com" autocapitalize="none" value="' +
      safeText(net.address) +
      '"></label>' +
      netBtn('saveAddress', 'saveAddress') +
      '<label>' +
      tr('roomCode') +
      '<input id="netCode" maxlength="8" autocapitalize="characters" value="' +
      safeText(net.code || '') +
      '"></label>' +
      '<div class="netRow">' +
      netBtn('lookup', 'joinRoom') +
      netBtn('createForm', 'createRoom') +
      '</div>' +
      net.sessions
        .map((s, i) =>
          btn(
            'net-resume:' + i,
            tr('resumeRoom') + ' · ' + safeText(s.code || tr('pendingRoom')) + ' · ' + safeText(s.url),
            'minor',
          ),
        )
        .join('');
  } else if (screen === 'choose') {
    const scene = net.preview?.scene ?? net.scene;
    const options = data.world[scene].factions.filter(
      (f) => f.order.length && !net.preview?.seats.includes(f.id),
    );
    body =
      '<label>' +
      tr('choose') +
      '<select id="netScene" ' +
      (net.preview ? 'disabled' : '') +
      '>' +
      strings()
        .scenes.map(
          (s, i) =>
            '<option value="' + i + '" ' + (i === scene ? 'selected' : '') + '>' + s + '</option>',
        )
        .join('') +
      '</select></label>' +
      '<label>' +
      tr('chooseRuler') +
      '<select id="netFaction">' +
      options.map((f) => '<option value="' + f.id + '">' + person(f.ruler) + '</option>').join('') +
      '</select></label>' +
      netBtn('take', net.preview ? 'joinRoom' : 'createRoom', !options.length);
  } else if (screen === 'lobby') {
    const r = net.room;
    body =
      '<p>' +
      tr('roomCode') +
      ' <strong class="lobbyCode">' +
      safeText(r.code) +
      '</strong></p><p>' +
      strings().scenes[r.scene] +
      '</p><ul>' +
      r.seats
        .map(
          (id, i) =>
            '<li>' +
            person(data.world[r.scene].factions[id].ruler) +
            (id === r.me ? ' · ' + tr('mySeat') : '') +
            (i === 0 ? ' · ' + tr('hostSeat') : '') +
            '</li>',
        )
        .join('') +
      '</ul>' +
      (r.host ? netBtn('start', 'startRoom', r.seats.length < 2) : '<p>' + tr('waitHost') + '</p>') +
      netBtn('leave', 'leaveLobby');
  }
  setGateHTML(
    '<header><h2>' +
      tr(screen === 'lobby' ? 'roomLobby' : 'onlineMode') +
      '</h2>' +
      languageButton() +
      netBtn('back', 'exit') +
      '</header><div class="netForm">' +
      body +
      notice +
      '</div>',
  );
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'netScene') {
    net.scene = Number(e.target.value);
    showGate('choose');
  }
});
function randomKey(bytes) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
function notifyNet(key) {
  net.notice = tr(key);
  const node = el('netNotice');
  if (net.screen && node) node.textContent = net.notice;
  else toast(net.notice);
}
async function address() {
  let url;
  try {
    url = new URL(el('netAddress').value.trim());
  } catch {
    throw Error('badAddress');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw Error('badAddress');
  net.address = url.href.replace(/\/+$/, '');
  if (!(await write('server', net.address))) throw Error('storageError');
  return net.address;
}
async function request(url, route, token, body) {
  const href = url + '/v1/rooms' + route,
    headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  let status, payload;
  const native = window.webkit?.messageHandlers?.roomRequest || androidRoom;
  if (native) {
    const res = await native.postMessage({
      url: href,
      token: token || '',
      body: body ? JSON.stringify(body) : '',
    });
    status = res.status;
    payload = res.text;
  } else {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(href, {
        method: body ? 'POST' : 'GET',
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
        cache: 'no-store',
        redirect: 'error',
        credentials: 'omit',
      });
      status = res.status;
      payload = await res.text();
    } finally {
      clearTimeout(timer);
    }
  }
  if (status === 204) return null;
  let result;
  try {
    result = JSON.parse(payload);
  } catch {
    throw Error('connectFailed');
  }
  if (status !== 200)
    throw Error(Object.hasOwn(strings(), result?.error) ? result.error : 'connectFailed');
  if (
    !result ||
    (!result.left &&
      (!Number.isInteger(result.rev) || !Array.isArray(result.seats) || !data.world[result.scene]))
  )
    throw Error('connectFailed');
  return result;
}
async function saveSessions() {
  if (!(await write('rooms', JSON.stringify(net.sessions)))) throw Error('storageError');
}
function detach() {
  document.body.classList.remove('roomGame');
  net.epoch++;
  net.room = null;
  net.session = null;
  net.failed = false;
  game = loadGame('auto') || newGame(0, 2, 1);
  modal = null;
  fastCourt = false;
  render();
  atlas.focus(game.focus, 1);
  el('netBar').hidden = true;
}
function renderNetBar() {
  const r = net.room;
  el('netBar').hidden = !r?.game || !!net.screen;
  if (el('netBar').hidden) return;
  const next =
    r.actor == null
      ? tr('roomOver')
      : r.actor === r.me
        ? tr('yourTurn')
        : tr('waitRuler', { name: person(game.factions[r.actor].ruler) });
  document.body.classList.add('roomGame');
  el('netBar').innerHTML =
    '<span>' +
    safeText(r.code) +
    ' · ' +
    (net.failed ? tr('reconnecting') : next) +
    '</span>' +
    netBtn('title', 'modeMenu');
}
function applyRoom(r) {
  if (!r || (net.room && r.rev < net.room.rev)) return;
  clearTimeout(travelTimer);
  el('netTravel').replaceChildren();
  sound.endRide();
  const old = net.room;
  net.room = r;
  net.failed = false;
  net.notice = '';
  if (!r.game) {
    showGate('lobby');
    return;
  }
  const focus = old?.game ? game.focus : r.game.focus;
  game = r.game;
  game.focus = focus;
  modal = null;
  fastCourt = false;
  showGate(null);
  render();
  if (!old?.game) atlas.focus(focus, 1);
  resumeDialog();
  renderNetBar();
  if (old?.game && r.game.visits?.length) showVisits(r.game.visits);
}
let travelTimer;
function showVisits(visits) {
  clearTimeout(travelTimer);
  const marker = el('netTravel');
  // Display dispatches locally; animation speed cannot advance another player's turn.
  let index = 0;
  function next() {
    marker.replaceChildren();
    if (!net.room?.game || net.screen || index >= visits.length) return;
    const v = visits[index++],
      box = el('atlas').getBoundingClientRect();
    const [x, y] = atlas.project(v.from),
      [u, z] = atlas.project(v.to);
    const horse = document.createElement('div');
    horse.className = 'courier';
    horse.innerHTML = '<i class="riderSprite"></i>';
    for (const [prop, value] of Object.entries({
      sx: box.left + x + 'px',
      sy: box.top + y + 'px',
      ex: box.left + u + 'px',
      ey: box.top + z + 'px',
      face: u < x ? -1 : 1,
    }))
      horse.style.setProperty('--' + prop, value);
    document.documentElement.style.setProperty('--riders', 'url("' + art('courier-gallop.png') + '")');
    marker.append(horse);
    const label = document.createElement('span');
    label.textContent = courtStatus(v);
    marker.append(label);
    sound.startRide(horse);
    travelTimer = setTimeout(next, 1080);
  }
  next();
}
async function pollRoom() {
  if (!net.session || !net.room || net.busy || locked || net.polling || document.hidden) return;
  const session = net.session,
    epoch = net.epoch;
  net.polling = true;
  try {
    const r = await request(session.url, '/' + session.code + '?since=' + net.room.rev, session.token);
    if (epoch !== net.epoch || locked || net.busy) return;
    if (r && r.rev > net.room.rev) applyRoom(r);
    else if (net.failed) {
      net.failed = false;
      net.notice = '';
      renderNetBar();
      if (net.screen === 'lobby') showGate('lobby');
    }
  } catch {
    if (epoch === net.epoch && !net.failed) {
      net.failed = true;
      notifyNet('reconnecting');
      renderNetBar();
    }
  } finally {
    net.polling = false;
  }
}
async function enter(session) {
  const suffix = session.code ? '/' + session.code : session.join ? '/' + session.join + '/join' : '';
  const r = await request(
    session.url,
    suffix,
    session.token,
    session.code ? undefined : { scene: session.scene, faction: session.faction },
  );
  session.code = r.code;
  await saveSessions();
  net.epoch++;
  net.room = null;
  net.session = session;
  applyRoom(r);
}
async function sendRoom(action, command) {
  const s = net.session,
    r = net.room;
  const reply = await request(s.url, '/' + s.code + '/' + action, s.token, {
    rev: r.rev,
    id: randomKey(12),
    command,
  });
  if (action === 'leave') {
    net.sessions = net.sessions.filter((x) => x !== s);
    await saveSessions();
    detach();
    showGate('network');
  } else applyRoom(reply);
}
async function networkAction(key, arg) {
  net.notice = '';
  switch (key) {
    case 'title':
      detach();
      showGate('title');
      return;
    case 'solo':
      detach();
      showGate(null);
      resumeDialog();
      return;
    case 'online':
      net.preview = null;
      showGate('network');
      return;
    case 'back':
      if (net.screen === 'network') {
        showGate('title');
        return;
      }
      if (net.screen === 'lobby') detach();
      net.preview = null;
      showGate('network');
      return;
    case 'saveAddress':
      await address();
      notifyNet('addressSaved');
      return;
    case 'lookup': {
      await address();
      net.code = el('netCode').value.trim().toUpperCase();
      if (!/^[0-9A-F]{8}$/.test(net.code)) throw Error('badRoomCode');
      const saved = net.sessions.find((s) => s.url === net.address && s.code === net.code);
      if (saved) return enter(saved);
      net.preview = await request(net.address, '/' + net.code);
      if (net.preview.started) throw Error('roomStarted');
      showGate('choose');
      return;
    }
    case 'createForm':
      await address();
      net.preview = null;
      showGate('choose');
      return;
    case 'take': {
      const faction = Number(el('netFaction').value),
        scene = net.preview?.scene ?? net.scene;
      const s = { url: net.address, token: randomKey(32), join: net.preview?.code, scene, faction };
      net.sessions.push(s);
      await saveSessions();
      try {
        await enter(s);
      } catch (e) {
        if (['invalidFaction', 'seatUsed', 'roomMissing'].includes(e.message)) {
          net.sessions = net.sessions.filter((x) => x !== s);
          await saveSessions();
          showGate('network');
        }
        throw e;
      }
      return;
    }
    case 'resume':
      await enter(net.sessions[Number(arg)]);
      return;
    case 'start':
      return sendRoom('start');
    case 'leave':
      return sendRoom('leave');
  }
}
function onlineCommand(key, str, m, r) {
  switch (key) {
    case 'advance':
      return { type: 'advance' };
    case 'answer':
      return { type: 'answer', reply: str };
    case 'releaseEnvoy':
      return { type: 'release', no: r.no, id: Number(str) };
    case 'perform':
      return { type: 'develop', no: r.no, key: m.key, ids: m.ids, amount: m.amount };
    case 'invade':
    case 'move':
      return { type: key, no: m.from, to: m.to, ids: m.ids, gold: m.gold, food: m.food };
    case 'assign':
    case 'execute': {
      if (key === 'execute' && ['levy', 'organize', 'dismiss', 'tax', 'breakPact', 'plant'].includes(m.k))
        return;
      const options = { ...m };
      if (m.type === 'allocation') options.allocation = r.officers.map((u) => m['n' + u.id]);
      return { type: 'order', no: r.no, k: m.k, options };
    }
    case 'fightEnd':
      return { type: m.type === 'retreat' ? 'retreat' : 'automatic' };
    case 'endSide':
      return { type: 'endSide' };
    case 'wait':
      return { type: 'fight', id: m.id, pos: -1, mode: 'wait' };
    case 'tile': {
      const unit = onTile(game.battle, Number(str));
      if (unit?.side === game.battle.playerSide && !unit.done) return;
      const selected = game.battle.units.find((x) => x.id === m.id);
      if (!legalTile(game.battle, selected, Number(str), m.mode)) return { type: 'ignore' };
      return { type: 'fight', id: m.id, pos: Number(str), mode: m.mode };
    }
  }
}
async function interceptNet(key, str) {
  if (key === 'lang' && net.screen) {
    if (net.screen === 'network') {
      net.address = el('netAddress').value;
      net.code = el('netCode').value;
    }
    lang = lang === 'zh-Hans' ? 'zh-Hant' : 'zh-Hans';
    await write('lang', lang);
    document.documentElement.lang = lang;
    showGate(net.screen);
    return true;
  }
  if (key.startsWith('net-') || net.screen || net.room?.game) {
    try {
      net.busy = true;
      if (key.startsWith('net-')) {
        await networkAction(key.slice(4), str);
        return true;
      }
      if (net.screen) return true;
      if (
        [
          'save',
          'load',
          'store',
          'restore',
          'new',
          'start',
          'confirmNew',
          'nextVisit',
          'fastCourt',
          'replay',
        ].includes(key)
      )
        return true;
      if (
        net.room.actor !== net.room.me &&
        ![
          'lang',
          'sound',
          'map',
          'in',
          'out',
          'home',
          'logs',
          'filter',
          'close',
          'details',
          'roster',
          'inspect',
          'help',
          'menu',
        ].includes(key)
      ) {
        notifyNet(net.room.actor == null ? 'roomOver' : 'notYourTurn');
        return true;
      }
      const command = onlineCommand(key, str, modal, active());
      if (command?.type === 'ignore') return true;
      if (command) {
        await sendRoom('command', command);
        if (!modal && command.type === 'order' && game.log[0]?.type === 'order')
          toast(message(game.log[0]));
        return true;
      }
    } catch (e) {
      const msg = Object.hasOwn(strings(), e.message) ? e.message : 'connectFailed';
      if (msg === 'staleRoom') {
        try {
          applyRoom(await request(net.session.url, '/' + net.session.code, net.session.token));
        } catch {}
      }
      notifyNet(msg);
      return true;
    } finally {
      net.busy = false;
    }
  }
  return false;
}
