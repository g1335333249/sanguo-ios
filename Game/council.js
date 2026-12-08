'use strict';
const divisionIcons = [
  'journal-text',
  'shield-shaded',
  'people',
  'shop',
  'bank',
  'flag',
  'feather',
  'signpost-split',
];
const backTo = (k) => btn('group:' + branch(k), tr('exit'));
const note = (k) => tr(k + 'Help');
const relationLabel = (f, g) =>
  f === g
    ? tr('mine')
    : [
        allied(f, g) ? tr(f.marriage === g.id || g.marriage === f.id ? 'wed' : 'alliance') : '',
        tr('enmity') + ' ' + g.relations[f.id],
      ]
        .filter(Boolean)
        .join(' · ');
function orderMessage(e) {
  if (e.type === 'battleResult')
    return (
      tr('battleLog', {
        to: place(e.to),
        won: person(e.winner ? game.factions[e.defender].ruler : e.leader),
        days: e.day,
        atk: e.costs[0],
        def: e.costs[1],
      }) + (e.spies.length ? ' · ' + tr('returnSpy') + ' ' + e.spies.map(person).join('、') : '')
    );
  let parts = [
    tr(e.k),
    e.ids ? e.ids.map(person).join('、') : person(e.id),
    e.dest ? place(e.dest) : '',
  ];
  if (e.method) parts.push(tr(e.method));
  for (const f of [e.other, e.second]) if (f != null) parts.push(person(game.factions[f].ruler));
  if (e.subject != null) parts.push(person(e.subject));
  parts.push(
    tr(e.ok ? (e.k === 'seek' ? 'foundOfficer' : 'success') : e.k === 'seek' ? 'noneFound' : 'declined'),
  );
  for (const [k, v] of Object.entries(e.changes)) parts.push(tr(k) + ' ' + delta(v));
  return parts.filter(Boolean).join(' · ');
}
function councilHome(d, r) {
  const groups = Object.keys(divisions)
    .map((a, i) =>
      btn('group:' + a, icon(divisionIcons[i]) + tr(a), 'minor ' + (a === d ? 'selected' : '')),
    )
    .join('');
  const body = divisions[d]
    .map((k) =>
      btn(
        'order:' + k,
        '<b>' + tr(k) + '</b><small>' + note(k) + '</small>' + icon('chevron-right'),
        'mandate',
        false,
        d === 'market' && !r.state.shop ? tr('noMerchant') : '',
      ),
    )
    .join('');
  return dialog(
    place(r.no) + '　' + tr(d),
    '<nav class="grps">' + groups + '</nav><section class="mandates">' + body + '</section>',
    '<small>' +
      tr('actions', { n: r.officers.filter(Rules.available).length, total: r.officers.length }) +
      '　' +
      tr(r.state.shop ? 'visiting' : 'absent') +
      '</small>' +
      btn('close', tr('exit')),
  );
}
function infoSheet(k, r) {
  const f = factionOf(game, r.no);
  let labels, rows;
  if (k === 'enemy' || k === 'holdings') {
    labels = [
      'territory',
      'governor',
      'troops',
      'food',
      'gold',
      k === 'enemy' ? 'diplomatic' : 'support',
    ];
    rows = game.regions
      .filter((b) => (k === 'enemy' ? !mine(b) : mine(b)))
      .map((b) => {
        const g = factionOf(game, b.no);
        return [
          btn('inspect:' + b.no, place(b.no), 'rowBtn'),
          b.officers.length ? person(b.officers[0].id) : tr('free'),
          army(b),
          b.state.food,
          b.state.gold,
          k === 'enemy' ? (g ? person(g.ruler) + ' · ' + relationLabel(f, g) : '—') : b.state.support,
        ];
      });
  } else {
    labels =
      k === 'list1'
        ? ['officers', 'intellect', 'might', 'charm', 'loyalty', 'rank']
        : ['officers', 'troops', 'training', 'arms', 'stock', 'actionState'];
    rows = [...r.officers, ...r.wandering].map((u) => {
      const serving = !!actorByID(r, u.id);
      const name = serving ? btn('profile:' + u.id, person(u.id), 'rowBtn') : person(u.id);
      return k === 'list1'
        ? [
            name,
            u.intellect,
            u.might,
            u.charm,
            !serving || u.id === f.ruler ? '—' : u.loyalty,
            tr(
              !serving
                ? 'wanderer'
                : u.id === f.ruler
                  ? 'ruler'
                  : u === r.officers[0]
                    ? 'governor'
                    : u.id === f.adviser
                      ? 'adviser'
                      : 'serving',
            ),
          ]
        : [name, u.troops, u.training, weaponLevel(u), u.arms, serving ? status(u) : tr('wanderer')];
    });
  }
  const table =
    '<table class="ledger"><thead><tr>' +
    labels.map((a) => '<th>' + tr(a) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map((row) => '<tr>' + row.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') +
    '</tbody></table>';
  return dialog(
    tr(k) + '　' + place(r.no),
    table +
      (k === 'list1'
        ? (r.captives || [])
            .map((c) =>
              btn('releaseEnvoy:' + c.officer.id, tr('releaseEnvoy') + ' · ' + person(c.officer.id)),
            )
            .join('')
        : ''),
    '<small>' +
      tr('adviser') +
      ' ' +
      (person(f.adviser) || '—') +
      '　' +
      tr('credit') +
      ' ' +
      f.credit +
      '</small>' +
      backTo(k),
  );
}
function optionText(o, m) {
  if (o.label) return tr(o.label);
  if (o.u) {
    const u = o.u,
      b = area(game, m.dest || game.focus);
    return [
      person(u.id),
      b.wandering.includes(u) ? tr('wanderer') : tr('loyalty') + ' ' + u.loyalty,
      tr('intellect') + ' ' + u.intellect,
      tr('might') + ' ' + u.might,
    ].join(' · ');
  }
  if (o.region) {
    const b = o.region,
      g = factionOf(game, b.no);
    return (
      place(b.no) +
      ' · ' +
      (g ? person(g.ruler) : tr('free')) +
      (b.wandering.length ? ' · ' + tr('wanderer') + ' ' + b.wandering.length : '')
    );
  }
  return person(o.faction.ruler) + ' · ' + relationLabel(game.factions[game.player], o.faction);
}
function orderForm(m, r) {
  const k = m.k;
  let spec = orderSpec(game, r, k, m);
  if (spec.actor) m.id = spec.actor.id;
  const selects = spec.fields
    .map(({ key, options }) => {
      if (!options.some((o) => o.value === m[key])) m[key] = options[0]?.value;
      return (
        '<label class="between">' +
        tr(key) +
        '<select data-pick="' +
        key +
        '">' +
        options
          .map(
            (o) =>
              '<option value="' +
              o.value +
              '" ' +
              (m[key] === o.value ? 'selected' : '') +
              '>' +
              optionText(o, m) +
              '</option>',
          )
          .join('') +
        '</select></label>'
      );
    })
    .join('');
  for (const key of ['subject', 'dest', 'method', 'other', 'second'])
    if (!spec.fields.some((x) => x.key === key)) delete m[key];
  spec = orderSpec(game, r, k, m);
  const inputs = spec.limits
    .map(({ key, min, max, label }) => {
      m[key] = Math.min(
        max,
        Math.max(min, m[key] ?? (min === 0 ? 0 : k === 'steed' ? 1 : k === 'sell' ? r.state.price : 50)),
      );
      return max >= min ? amount(key, m[key], min, max, tr(label) + ' / ' + max) : '';
    })
    .join('');
  if (k === 'train' && !m.ids) m.ids = m.id == null ? [] : [m.id];
  const left = spec.freeOrder
    ? '<div class="scroll">' +
      details(r, true) +
      '<p>' +
      tr('adviser') +
      ' ' +
      (person(factionOf(game, r.no).adviser) || '—') +
      '</p></div>'
    : officerList(
        r,
        (u) => (k === 'train' ? m.ids.includes(u.id) : u.id === m.id),
        (u) => !spec.actors.includes(u),
        (u) =>
          !Rules.available(u)
            ? status(u)
            : k === 'equip'
              ? tr('arms') + ' ' + weaponLevel(u) + ' · ' + tr('stock') + ' ' + u.arms
              : ['might', 'intellect', 'charm'].map((a) => tr(a).slice(0, 1) + ' ' + u[a]).join(' · '),
      );
  const panel =
    '<div id="params" class="stack scroll"><small>' +
    ['gold', 'food', 'horses'].map((j) => tr(j) + ' ' + r.state[j]).join('　') +
    '</small><small>' +
    note(k) +
    '</small>' +
    selects +
    inputs +
    '<b id="estimate" class="gold"></b></div>';
  return dialog(
    place(r.no) + '　' + tr(k),
    '<div class="split">' + left + panel + '</div>',
    '<small id="orderHint"></small>' +
      (k === 'train'
        ? btn('allTrainers', tr('allTrainers'), 'minor', !!spec.reason || m.ids.length === spec.actors.length)
        : '') +
      backTo(k) +
      btn('execute', tr(['levy', 'organize'].includes(k) ? 'allocate' : 'perform'), 'primary'),
  );
}
function previewOrder() {
  const m = modal,
    r = active();
  if (m?.type === 'allocation') {
    const rest = m.total - r.officers.reduce((a, u) => a + m['n' + u.id], 0);
    for (const input of el('cover').querySelectorAll('.alloc input[data-key]'))
      input.max = Math.min(100, m[input.dataset.key] + rest);
    el('remainder').textContent = tr('remainder') + ' ' + rest + ' / ' + m.total;
    document.querySelector('[data-action=assign]').disabled = !!rest;
  }
  if (m?.type !== 'order') return;
  const k = m.k,
    st = r.state,
    n = m.qty,
    spec = orderSpec(game, r, k, m);
  let reason = spec.reason,
    values = {};
  switch (k) {
    case 'levy':
      values = { gold: -10 * n, food: -n, population: -n };
      break;
    case 'train':
      if (!m.ids.length) reason = 'only';
      values.training = Math.min(
        100 - Math.min(...r.officers.map((u) => u.training)),
        m.ids.reduce((sum, id) => sum + drill(r, actorByID(r, id)), 0),
      );
      break;
    case 'sell':
      values = { food: -n, gold: floor(n / st.price) * 100 };
      if (!values.gold) reason = reason || 'smallSale';
      break;
    case 'buy':
      values = { food: n, gold: -Math.ceil((n * 100) / st.price) };
      break;
    case 'steed':
      values = { gold: -100 * n, horses: n };
      break;
    case 'equip':
      values = { gold: -n, stock: Math.min(n * 100, 10000 - (spec.actor?.arms || 0)) };
      break;
    case 'supply':
      if (!m.gold && !m.food) reason = reason || 'needCargo';
      break;
  }
  if (m.method === 'gold' || k === 'present') values.gold = -n;
  if (m.method === 'steed') values.horses = -1;
  el('estimate').textContent =
    (['sell', 'buy'].includes(k) ? tr('rate', { n: st.price }) + '　' : '') +
    Object.entries(values)
      .map(([key, v]) =>
        v < 0 ? tr('resourceCost', { key: tr(key), n: -v }) : tr(key) + ' ' + delta(v),
      )
      .join('　');
  const f = factionOf(game, r.no);
  const seer = f.order.flatMap((i) => area(game, i).officers).find((u) => u.id === f.adviser);
  if (
    !reason &&
    seer &&
    (['seek', 'enlist', 'ally', 'wed', 'surrender'].includes(k) || branch(k) === 'plots')
  ) {
    const projected = copy(game);
    issue(projected, r.no, k, m);
    const accurate = Rules.random(game.seed ^ seer.id).draw(100) < seer.intellect;
    el('estimate').textContent +=
      '　' + person(seer.id) + ' · ' + tr(accurate === projected.log[0].ok ? 'recommend' : 'discourage');
  }
  el('orderHint').textContent = reason ? tr(reason) : spec.freeOrder ? tr('freeOrder') : tr('usesTurn');
  document.querySelector('[data-action=execute]').disabled = !!reason;
}
function fillArmy(m, r, reset = false) {
  let left = m.total;
  for (const u of r.officers) {
    m['n' + u.id] = reset ? 0 : u.troops;
    left -= m['n' + u.id];
  }
  if (reset) return;
  for (const u of [actorByID(r, m.id), ...r.officers]) {
    const n = Math.min(left, 100 - m['n' + u.id]);
    m['n' + u.id] += n;
    left -= n;
  }
}
function allocationBox(m, r) {
  return dialog(
    tr(m.k) + ' · ' + tr('allocate'),
    '<div class="alloc">' +
      r.officers
        .map(
          (u) =>
            '<div class="well">' +
            amount(
              'n' + u.id,
              m['n' + u.id],
              0,
              100,
              person(u.id) + ' · ' + tr('might') + ' ' + u.might,
            ) +
            '</div>',
        )
        .join('') +
      '</div>',
    '<small id="remainder"></small>' +
      btn('returnForm', tr('exit')) +
      btn('clearArmy', tr('clearArmy')) +
      btn('fillArmy', tr('resetArmy')) +
      btn('assign', tr('confirm'), 'primary'),
  );
}
function resumeDialog() {
  if (net.room?.game && net.room.actor !== net.room.me) {
    if (game.battle && game.battle.playerSide >= 0) openModal('battle');
    return;
  }
  if (game.court) openModal('court');
  else if (game.battle) openModal('battle');
  else if (outcome(game)) openModal('ending');
  else if (game.pending) openModal('continued');
}
function battleBox(m) {
  const w = game.battle,
    side = w.playerSide;
  if (net.room?.game && net.room.actor !== net.room.me) {
    const current = sideUnits(w,w.turn).find(u=>!u.done);
    m.id = current.id;
    return dialog(place(w.to)+' · '+tr('day',{n:w.day}), fieldMarkup(w,current,'watch'),
      safeText(tr('waitRuler',{name:actorLabel(net.room)})), 'warDialog');
  }
  const idle = sideUnits(w, side).filter((o) => !o.done);
  const x = idle.find((o) => o.id === m.id) || idle[0];
  m.id = x.id;
  m.mode = m.mode || 'strike';
  const board = fieldMarkup(w, x, m.mode);
  const body =
    '<div class="warLayout">' +
    board +
    '<aside class="warRail"><div class="warGeneral">' +
    portrait(x) +
    '<div><b>' +
    person(x.id) +
    '</b><small>' +
    tr('troops') +
    ' ' +
    x.count +
    ' · ' +
    tr('ground_' + w.terrain[x.pos]) +
    '</small></div></div>' +
    '<small>' +
    tr('provisions', { a: w.food[side], b: w.food[1 - side] }) +
    '</small><div class="warOrders">' +
    ['strike', 'charge', 'flame']
      .map((a) => btn('style:' + a, tr(a), 'minor ' + (m.mode === a ? 'selected' : '')))
      .join('') +
    btn('wait', tr('wait')) +
    '</div><div class="warZoom">' +
    btn('fieldZoom:1', tr('wholeField'), 'minor ' + (fieldCamera.zoom === 1 ? 'selected' : '')) +
    btn(
      'fieldZoom:1.6',
      icon('zoom-in') + tr('nearField'),
      'minor ' + (fieldCamera.zoom > 1 ? 'selected' : ''),
    ) +
    '</div>' +
    '<small>' +
    tr('fieldHelp') +
    '</small></aside></div>';
  const last = w.last
    ? person(w.last.id) +
      ' −' +
      w.last.hurt +
      ' · ' +
      tr(w.last.mode) +
      ' · ' +
      person(w.last.foe) +
      ' −' +
      w.last.loss
    : tr('fortNote');
  return dialog(
    place(w.to) + '　' + tr(side ? 'defending' : 'invading') + ' · ' + tr('day', { n: w.day }),
    body,
    '<small>' +
      last +
      '</small>' +
      btn('retreat', tr('retreat')) +
      btn('automatic', tr('automatic')) +
      btn('endSide', tr('endSide'), 'primary'),
    'warDialog',
  );
}
function councilBox(m, r) {
  switch (m.type) {
    case 'group':
      return councilHome(m.group, r);
    case 'infoSheet':
      return infoSheet(m.k, r);
    case 'order':
      return orderForm(m, r);
    case 'allocation':
      return allocationBox(m, r);
    case 'decision':
      return dialog(
        tr(m.k),
        '<p>' +
          note(m.k) +
          '</p><b>' +
          [
            person(m.subject),
            m.other != null ? person(game.factions[m.other].ruler) : '',
            m.method ? tr(m.method) : '',
          ]
            .filter(Boolean)
            .join(' · ') +
          '</b>',
        btn('returnForm', tr('exit')) + btn('assign', tr('confirm'), 'primary'),
        'narrow',
      );
    case 'routes': {
      const list = geo(r.no).slots.filter(
        (n) => n && (!mine(area(game, n)) && area(game, n).faction !== 255) === (m.k === 'war'),
      );
      return dialog(
        tr(m.k),
        list.length ? neighborList(r.no, 'to', list) : tr('noTargets'),
        backTo(m.k),
        '',
      );
    }
    case 'court':
      return courtBox();
    case 'battle':
      return battleBox(m);
    case 'automatic':
    case 'retreat':
      return confirmBox(m.type, net.room?.game && m.type==='automatic' ? tr('roomAutoSide') : note(m.type), 'fightEnd');
    case 'result':
    case 'continued':
    case 'ending': {
      const title =
        m.type === 'ending' ? outcome(game) : game.log[0]?.type === 'order' ? game.log[0].k : 'war';
      const next =
        m.type === 'ending'
          ? btn('load', tr('load'), 'minor', !loadGame('manual')) + btn('new', tr('new'), 'primary')
          : m.type === 'continued'
            ? btn('advance', tr('continueMonth'), 'primary')
            : (game.log[0].k === 'seek' && game.log[0].ok ? btn('order:enlist', tr('enlist')) : '') +
              btn('close', tr('done'), 'primary');
      return dialog(
        tr(title),
        '<p>' + (game.log[0] ? message(game.log[0]) : date(game)) + '</p>',
        next,
        'narrow',
      );
    }
  }
}
function executeOrder(m, r) {
  const next = copy(game);
  issue(next, r.no, m.k, m);
  commit(next, false);
  if (!modal) openModal('result');
}
function councilAction(key, str, v, m, r) {
  switch (key) {
    case 'close':
      if ((!net.room?.game || net.room.me === net.room.actor) && (game.battle || game.court || game.pending || outcome(game))) {
        resumeDialog();
        return true;
      }
      return false;
    case 'group':
      openModal('group', { group: str });
      break;
    case 'profile':
      openModal('roster', { id: v });
      break;
    case 'order':
      if (branch(str) === 'market' && !r.state.shop) {
        toast(tr('noMerchant'));
        break;
      }
      if (str === 'officers') openModal('roster', { id: r.officers[0].id });
      else if (branch(str) === 'intelligence') openModal('infoSheet', { k: str });
      else if (['war', 'relocate'].includes(str)) openModal('routes', { k: str });
      else if (str.endsWith('Cmd')) openWork(undefined, str.slice(0, -3));
      else
        openModal('order', { k: str, subject: m?.type === 'result' ? game.log[0].subject : undefined });
      break;
    case 'allTrainers':
      if (m?.type === 'order' && m.k === 'train') {
        m.ids = orderSpec(game, r, m.k, m).actors.map((u) => u.id);
        m.id = m.ids[0];
        renderDialog();
      }
      break;
    case 'unit':
      if (m.type !== 'order' || m.k !== 'train') return false;
      if (m.ids.includes(v)) m.ids = m.ids.filter((id) => id !== v);
      else m.ids.push(v);
      m.id = m.ids[0];
      renderDialog();
      break;
    case 'execute':
      if (['levy', 'organize'].includes(m.k)) {
        m.type = 'allocation';
        m.total = army(r) + (m.k === 'levy' ? m.qty : 0);
        fillArmy(m, r);
        renderDialog();
      } else if (['dismiss', 'tax', 'breakPact', 'plant'].includes(m.k)) {
        m.type = 'decision';
        renderDialog();
      } else executeOrder(m, r);
      break;
    case 'assign':
      if (m.type === 'allocation') m.allocation = r.officers.map((u) => m['n' + u.id]);
      executeOrder(m, r);
      break;
    case 'clearArmy':
    case 'fillArmy':
      fillArmy(m, r, key === 'clearArmy');
      renderDialog();
      break;
    case 'returnForm':
      m.type = 'order';
      renderDialog();
      break;
    case 'fieldZoom':
      fieldCamera.zoom = v;
      mountField();
      renderDialog();
      break;
    case 'releaseEnvoy': {
      const next = copy(game);
      releaseEnvoy(next, r.no, v);
      commit(next, false);
      openModal('infoSheet', { k: 'list1' });
      break;
    }
    case 'style':
      m.mode = str;
      renderDialog();
      break;
    case 'automatic':
    case 'retreat':
      openModal(key);
      break;
    case 'tile':
    case 'invade':
    case 'fightEnd':
    case 'wait':
    case 'endSide': {
      const s = copy(game),
        w = s.battle;
      if (key === 'invade') startWar(s, m.from, m.to, m.ids, m.gold, m.food);
      else if (key === 'fightEnd') {
        if (m.type === 'automatic') automateWar(s, true);
        else finishWar(s, 1 - w.playerSide);
      } else if (key === 'endSide') endSide(s);
      else if (key === 'wait') fight(s, m.id, -1, 'wait');
      else {
        const u = onTile(w, v);
        if (u && !u.done && u.side === w.playerSide) {
          m.id = u.id;
          renderDialog();
          return true;
        }
        const x = w.units.find((o) => o.id === m.id);
        if (!legalTile(w, x, v, m.mode)) return true;
        fight(s, m.id, v, m.mode);
      }
      automateWar(s);
      commit(s, !s.battle);
      if (!modal) openModal('result');
      break;
    }
    default:
      return false;
  }
  return true;
}
document.addEventListener('change', (e) => {
  const field = e.target.dataset.pick;
  if (!field) return;
  modal[field] = field === 'method' ? e.target.value : Number(e.target.value);
  renderDialog();
});
// Swipe an available unit to a neighboring tile. Taps use the same rules.
let dragUnit;
document.addEventListener('pointerdown', (e) => {
  const tile = e.target.closest('.hex.ours:not(.spent)');
  if (tile) dragUnit = { pointer: e.pointerId, tile };
});
document.addEventListener('pointercancel', () => (dragUnit = null));
document.addEventListener('pointerup', (e) => {
  if (dragUnit?.pointer !== e.pointerId) return;
  const source = dragUnit.tile;
  dragUnit = null;
  const dest = document.elementFromPoint(e.clientX, e.clientY)?.closest('.hex');
  if (!dest || source === dest || modal?.type !== 'battle') return;
  modal.id = onTile(game.battle, Number(source.dataset.action.split(':')[1])).id;
  dispatch(dest.dataset.action);
  renderDialog();
});
