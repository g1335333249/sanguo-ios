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
  net.nickname = read('nickname') || '神秘玩家';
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
function seatLabel(r, index) {
  return tr('numberedSeat', {
    n: index + 1,
    ruler: person(data.world[r.scene].factions[r.seats[index]].ruler),
  });
}
function actorLabel(r) {
  const i = r.seats.indexOf(r.actor);
  return seatLabel(r, i) + ' · ' + (r.names?.[i] || '神秘玩家');
}
function rosterRows(r) {
  return (
    '<ol class="roomRoster">' +
    r.seats
      .map(
        (id, i) =>
          '<li><strong>' +
          safeText(seatLabel(r, i)) +
          '</strong><span>' +
          safeText(r.names?.[i] || '神秘玩家') +
          '</span>' +
          (i === 0 ? '<b>' + tr('hostSeat') + '</b>' : '') +
          (id === r.me ? '<small>' + tr('mySeat') + '</small>' : '') +
          '</li>',
      )
      .join('') +
    '</ol>'
  );
}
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
      '<label>' +
      tr('playerName') +
      '<input id="netNickname" maxlength="40" autocomplete="nickname" value="' +
      safeText(net.nickname) +
      '"></label>' +
      netBtn('saveAddress', 'saveProfile') +
      '<label>' +
      tr('roomCode') +
      '<input id="netCode" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" value="' +
      safeText(net.code || '') +
      '"></label>' +
      '<div class="netRow">' +
      netBtn('lookup', 'joinRoom') +
      netBtn('createForm', 'createRoom') +
      '</div>' +
      net.sessions
        .map(
          (s, i) =>
            '<div class="historyRoom">' +
            btn(
              'net-resume:' + i,
              tr('resumeRoom') +
                ' · ' +
                safeText(s.code?.length === 8 ? tr('legacyRoom') : s.code || tr('pendingRoom')) +
                ' · ' +
                safeText(s.url),
              'minor',
            ) +
            (s.code ? btn('net-manage:' + i, tr('manageRoom'), 'minor') : '') +
            '</div>',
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
      '</p>' +
      rosterRows(r) +
      (r.host ? netBtn('start', 'startRoom', r.seats.length < 2) : '<p>' + tr('waitHost') + '</p>') +
      netBtn('leave', 'leaveLobby') +
      (r.host ? netBtn('manageCurrent', 'manageRoom') : '');
  } else if (screen === 'manage' || screen === 'dismissConfirm') {
    const { room: r } = net.management;
    body =
      '<p>' +
      tr('roomCode') +
      ' <strong class="lobbyCode">' +
      safeText(r.code) +
      '</strong></p>' +
      (screen === 'dismissConfirm'
        ? '<p>' + tr('dismissWarning') + '</p>' + netBtn('dismiss', 'confirmDismiss')
        : rosterRows(r) +
          btn('net-resume:' + net.sessions.indexOf(net.management.session), tr('resumeRoom'), 'minor') +
          (r.host ? netBtn('confirmDismiss', 'dismissRoom') : ''));
  }
  setGateHTML(
    '<header><h2>' +
      tr(
        screen === 'lobby'
          ? 'roomLobby'
          : screen === 'manage' || screen === 'dismissConfirm'
            ? 'manageRoom'
            : 'onlineMode',
      ) +
      '</h2>' +
      languageButton() +
      netBtn('back', 'exit') +
      '</header><div class="netForm">' +
      body +
      notice +
      '</div>',
  );
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'netCode')
    e.target.value = e.target.value
      .normalize('NFKC')
      .replace(/[^0-9]/g, '')
      .slice(0, 6);
});
async function saveNickname() {
  const input = el('netNickname');
  if (!input) return;
  const name = input.value.trim() || '神秘玩家';
  if ([...name].length > 20 || /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(name))
    throw Error('badNickname');
  if (name !== read('nickname')) {
    if (!(await write('nickname', name))) throw Error('storageError');
  }
  net.nickname = input.value = name;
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
      !result.nudged &&
      !result.signals &&
      (!Number.isInteger(result.rev) || !Array.isArray(result.seats) || !data.world[result.scene]))
  )
    throw Error('connectFailed');
  return result;
}
async function saveSessions() {
  if (!(await write('rooms', JSON.stringify(net.sessions)))) throw Error('storageError');
}
function detach() {
  net.after = 0;
  el('netReminder').hidden = true;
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
        : tr('waitRuler', { name: actorLabel(r) });
  document.body.classList.add('roomGame');
  el('netBar').innerHTML =
    '<span>' +
    safeText(r.code) +
    ' · ' +
    safeText(net.failed ? tr('reconnecting') : next) +
    '</span>' +
    '<nav>' +
    (r.actor != null && r.me !== r.actor ? netBtn('nudge', 'nudge') : '') +
    netBtn('manageCurrent', 'manageRoom') +
    netBtn('title', 'modeMenu') +
    '</nav>';
}
function showReminders(r) {
  const fresh = (r.reminders || []).filter((x) => x.seq > (net.after || 0));
  if (!fresh.length) return;
  net.after = fresh[fresh.length - 1].seq;
  el('netReminder').hidden = false;
  el('netReminder').innerHTML =
    '<span>' +
    safeText(tr('nudgedYou', { name: fresh.map((x) => x.name).join('、') })) +
    '</span>' +
    netBtn('hideReminder', 'close');
}
function applyRoom(r) {
  if (!r || (net.room && r.rev < net.room.rev)) return;
  const old = net.room;
  if (old?.turn !== r.turn || old?.actor !== r.actor) el('netReminder').hidden = true;
  if (old?.game && old.playRev === r.playRev && r.game && old.rev <= r.rev && r.playRev != null) {
    net.room = r;
    net.failed = false;
    renderNetBar();
    showReminders(r);
    return;
  }
  clearTimeout(travelTimer);
  el('netTravel').replaceChildren();
  sound.endRide();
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
  showReminders(r);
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
    const r = await request(
      session.url,
      '/' + session.code + '?since=' + net.room.rev + '&after=' + (net.after || 0),
      session.token,
    );
    if (epoch !== net.epoch || locked || net.busy) return;
    if (r?.signals) {
      if (r.rev !== net.room.rev || net.room.actor !== net.room.me) return;
      net.failed = false;
      renderNetBar();
      showReminders(r);
    } else if (r && r.rev > net.room.rev) applyRoom(r);
    else if (net.failed) {
      net.failed = false;
      net.notice = '';
      renderNetBar();
      if (net.screen === 'lobby') showGate('lobby');
    }
  } catch (e) {
    if (epoch === net.epoch && ['seatMissing', 'roomMissing'].includes(e.message)) {
      await forgetRoom(session, 'roomRemoved');
      return;
    }
    if (epoch === net.epoch && !net.failed) {
      net.failed = true;
      notifyNet('reconnecting');
      renderNetBar();
    }
  } finally {
    net.polling = false;
  }
}
async function forgetRoom(session, message) {
  net.sessions = net.sessions.filter((s) => s !== session);
  await saveSessions();
  detach();
  net.management = null;
  showGate('network');
  notifyNet(message);
}
async function withSeat(session, operation) {
  try {
    return await operation();
  } catch (e) {
    if (!['roomMissing', 'seatMissing'].includes(e.message)) throw e;
    await forgetRoom(session, 'roomRemoved');
    return null;
  }
}
async function enter(session) {
  const suffix = session.code ? '/' + session.code : session.join ? '/' + session.join + '/join' : '';
  let r = await withSeat(session, () =>
    request(
      session.url,
      suffix,
      session.token,
      session.code ? undefined : { scene: session.scene, faction: session.faction, name: net.nickname },
    ),
  );
  if (!r) return;
  if (!Array.isArray(r.names)) throw Error('upgradeRoomServer');
  if (r.names[r.seats.indexOf(r.me)] !== net.nickname) {
    r = await withSeat(session, () =>
      request(session.url, '/' + r.code + '/profile', session.token, { name: net.nickname }),
    );
    if (!r) return;
  }
  session.code = r.code;
  await saveSessions();
  net.epoch++;
  net.room = null;
  net.after = 0;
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
    case 'hideReminder':
      el('netReminder').hidden = true;
      return;
    case 'manage':
    case 'manageCurrent': {
      const session = key === 'manage' ? net.sessions[Number(arg)] : net.session;
      const room = await withSeat(session, () => request(session.url, '/' + session.code, session.token));
      if (!room) return;
      if (!room.names) throw Error('upgradeRoomServer');
      session.code = room.code;
      await saveSessions();
      detach();
      net.management = { session, room };
      showGate('manage');
      return;
    }
    case 'confirmDismiss':
      if (net.screen === 'manage' && net.management.room.host) showGate('dismissConfirm');
      return;
    case 'dismiss': {
      if (net.screen !== 'dismissConfirm' || !net.management.room.host) return;
      const { session } = net.management;
      const reply = await withSeat(session, () =>
        request(session.url, '/' + session.code + '/dismiss', session.token, {}),
      );
      if (reply?.left) await forgetRoom(session, 'roomDismissed');
      return;
    }
    case 'nudge': {
      const r = net.room,
        s = net.session;
      if (r.actor == null || r.actor === r.me) return;
      await request(s.url, '/' + s.code + '/nudge', s.token, {
        target: r.actor,
        turn: r.turn,
        id: randomKey(12),
      });
      notifyNet('nudgeSent');
      return;
    }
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
      if (net.screen === 'dismissConfirm') {
        showGate('manage');
        return;
      }
      if (net.screen === 'network') {
        showGate('title');
        return;
      }
      if (net.screen === 'lobby') detach();
      net.preview = null;
      showGate('network');
      return;
    case 'saveAddress':
      await saveNickname();
      await address();
      notifyNet('profileSaved');
      return;
    case 'lookup': {
      await saveNickname();
      await address();
      net.code = el('netCode').value.trim().toUpperCase();
      if (!/^\d{6}$/.test(net.code)) throw Error('badRoomCode');
      const saved = net.sessions.find((s) => s.url === net.address && s.code === net.code);
      if (saved) return enter(saved);
      net.preview = await request(net.address, '/' + net.code);
      if (net.preview.started) throw Error('roomStarted');
      showGate('choose');
      return;
    }
    case 'createForm':
      await saveNickname();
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
      await saveNickname();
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
      net.nickname = el('netNickname').value;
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
