'use strict';
function makeAtlas(canvas, view) {
  const ctx = canvas.getContext('2d');
  const terrain = new Image(),
    fort = new Image();
  terrain.src = art('a0.jpg');
  fort.src = art('city.png');
  // Keep the relative layout of the original map, with offsets for the new coast and labels.
  const offsets = {
    1: [26.2, 4.6],
    2: [22.8, 4.6],
    8: [23.65, 7.9],
    16: [24.2, 10],
    24: [26.4, 12],
    26: [25, 15.2],
    27: [22.6, 15.6],
    37: [21.5, 17.45],
    38: [17.6, 18.35],
    41: [11, 18.8],
    35: [3.65, 16],
    36: [6.25, 17.2],
  };
  const points = data.geo.map((g, i) => {
    const [x, y] = offsets[i + 1] || [g.x, g.y];
    return [(x - 1) / 28, (y - 2.8) / 18];
  });
  let width = 1,
    height = 1,
    zoom = 1.8,
    cx = 0.5,
    cy = 0.5,
    frame = 0;
  let move = null,
    route = null,
    pinch = null,
    timer,
    gesture = new Map();
  function project(n) {
    const [x, y] = points[n - 1];
    return [width * (0.5 + (x - cx) * zoom), height * (0.5 + (y - cy) * zoom)];
  }
  function refresh() {
    const edge = 0.5 / zoom;
    cx = Math.max(edge, Math.min(1 - edge, cx));
    cy = Math.max(edge, Math.min(1 - edge, cy));
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function focus(n, scale = zoom) {
    zoom = scale;
    [cx, cy] = points[n - 1];
    refresh();
  }
  function scaleBy(factor, at = [width / 2, height / 2]) {
    const old = zoom;
    zoom = Math.max(1, Math.min(3.3, zoom * factor));
    cx += (at[0] / width - 0.5) * (1 / old - 1 / zoom);
    cy += (at[1] / height - 0.5) * (1 / old - 1 / zoom);
    refresh();
  }
  function size() {
    return Math.min(width / 650, height / 390) * Math.min(1.45, 0.34 + 0.4 * zoom);
  }
  function road(from, to, strong) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.lineTo(...to);
    ctx.lineWidth = size() * (strong ? 5 : 3.8);
    ctx.strokeStyle = '#63431cc9';
    ctx.stroke();
    ctx.lineWidth = size() * (strong ? 3 : 2);
    ctx.strokeStyle = '#ffdc7e';
    ctx.stroke();
    ctx.setLineDash([size() * 3, size() * 4]);
    ctx.strokeStyle = '#fffbe2';
    ctx.stroke();
    ctx.restore();
  }
  function oval(y, xr, yr, fill, line) {
    ctx.beginPath();
    ctx.ellipse(0, y, xr, yr, 0, 0, 2 * Math.PI);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (line) {
      ctx.strokeStyle = line;
      ctx.stroke();
    }
  }
  function plaque(left, top, w, h, fill, stroke) {
    const cut = 4;
    ctx.beginPath();
    ctx.moveTo(left + cut, top);
    ctx.lineTo(left + w - cut, top);
    ctx.lineTo(left + w, top + cut);
    ctx.lineTo(left + w, top + h - cut);
    ctx.lineTo(left + w - cut, top + h);
    ctx.lineTo(left + cut, top + h);
    ctx.lineTo(left, top + h - cut);
    ctx.lineTo(left, top + cut);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
  function marker(n, selected) {
    const [x, y] = project(n),
      k = size();
    if (x < -60 * k || x > width + 60 * k || y < -48 * k || y > height + 48 * k) return;
    const f = factionOf(game, n),
      near = geo(view.selected()).slots.includes(n),
      active = selected || route?.over === n;
    const small = zoom < 1.55 && !active;
    const z = k * (active ? 1.15 : 1);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(z, z);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.lineWidth = 1.2;
    if (active) {
      ctx.shadowColor = '#fff098';
      ctx.shadowBlur = z * 14;
      oval(0, 35, 21, '#e6b55b91', '#fff1a1');
      ctx.shadowBlur = 0;
      oval(0, 31, 17, null, '#fff0ac');
    }
    if (!f && !active) {
      const wide = small ? 37 : 57;
      plaque(-wide / 2, -10, wide, 21, '#f8edcced', near ? '#735722' : '#847554');
      ctx.fillStyle = '#473d2d';
      ctx.font = (small ? 'bold 17' : 'bold 13') + 'px "Songti SC",serif';
      ctx.fillText(small ? n : province(n) + ' ' + n, 0, 1);
      ctx.restore();
      return;
    }
    oval(4, 27, 6, '#1e1b15a3');
    if (fort.naturalWidth) ctx.drawImage(fort, -26, -28, 52, 35);
    const ink = f ? color(f.ruler) : '#726d55';
    ctx.shadowColor = '#37230c88';
    ctx.shadowBlur = z * 3;
    ctx.shadowOffsetY = z * 2;
    const labelWidth = small ? 58 : 80;
    plaque(
      -labelWidth / 2,
      4,
      labelWidth,
      23,
      active ? '#f3d591' : '#102427f7',
      active ? '#fff3ab' : '#dab578',
    );
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = ink;
    ctx.fillRect(-labelWidth / 2 + 3, 6, 19, 19);
    ctx.font = '17px Brush,Classic,serif';
    ctx.fillStyle = '#fff5d6';
    ctx.fillText(f ? person(f.ruler)[0] : '◇', -labelWidth / 2 + 12.5, 16);
    ctx.fillStyle = active ? '#36220b' : '#ffedc3';
    ctx.font = (small ? 'bold 19' : 'bold 14') + 'px "Songti SC",serif';
    ctx.fillText(small ? n : province(n) + ' ' + n, 10, 16.5);
    if (active) {
      ctx.beginPath();
      ctx.moveTo(-6, -35);
      ctx.lineTo(0, -28);
      ctx.lineTo(6, -35);
      ctx.closePath();
      ctx.fillStyle = '#ffd97a';
      ctx.fill();
      ctx.strokeStyle = '#6f481c';
      ctx.stroke();
    }
    ctx.restore();
  }
  function paint() {
    frame = 0;
    if (terrain.naturalWidth) {
      ctx.drawImage(
        terrain,
        width * (0.5 - cx * zoom),
        height * (0.5 - cy * zoom),
        width * zoom,
        height * zoom,
      );
    }
    const selected = view.selected();
    for (const n of geo(selected).slots) if (n) road(project(selected), project(n), false);
    if (route) road(project(selected), route.to, true);
    for (let n = 1; n <= 41; n++) if (n !== selected) marker(n, false);
    marker(selected, true);
  }
  function hit(pos) {
    let best = 1,
      id = 0;
    const k = size();
    for (let n = 1; n <= 41; n++) {
      const [x, y] = project(n);
      const dx = (pos[0] - x) / Math.max(20, 47 * k),
        dy = (pos[1] - y) / Math.max(20, 34 * k);
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      if (distance < best) {
        id = n;
        best = distance;
      }
    }
    return id;
  }
  const coords = (e) => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  function span() {
    const [a, b] = gesture.values();
    return {
      dist: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])),
      mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    };
  }
  function clear() {
    clearTimeout(timer);
    move = null;
    route = null;
    pinch = null;
    document.getElementById('routeHint').hidden = true;
    refresh();
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const pos = coords(e);
    canvas.setPointerCapture(e.pointerId);
    gesture.set(e.pointerId, pos);
    if (gesture.size > 1) {
      clear();
      pinch = span();
      return;
    }
    const n = hit(pos);
    move = { pos, cx, cy, n, panning: false };
    if (n && area(game, n).faction === game.player) {
      timer = setTimeout(() => {
        view.select(n);
        route = { from: n, to: pos, over: 0 };
        document.getElementById('routeHint').hidden = false;
        refresh();
      }, 360);
    }
  };
  canvas.onpointermove = (e) => {
    if (!gesture.has(e.pointerId)) return;
    const pos = coords(e);
    gesture.set(e.pointerId, pos);
    if (pinch && gesture.size > 1) {
      const next = span();
      scaleBy(next.dist / pinch.dist, pinch.mid);
      cx -= (next.mid[0] - pinch.mid[0]) / width / zoom;
      cy -= (next.mid[1] - pinch.mid[1]) / height / zoom;
      pinch = next;
      refresh();
      return;
    }
    if (route) {
      route.to = pos;
      route.over = hit(pos);
      refresh();
      return;
    }
    if (!move) return;
    const dx = pos[0] - move.pos[0],
      dy = pos[1] - move.pos[1];
    if (!move.panning && Math.hypot(dx, dy) < 6) return;
    move.panning = true;
    clearTimeout(timer);
    cx = move.cx - dx / width / zoom;
    cy = move.cy - dy / height / zoom;
    refresh();
  };
  function finish(e) {
    if (!gesture.delete(e.pointerId)) return;
    const path = route,
      tap = move && !move.panning && move.n;
    clear();
    if (gesture.size >= 2) pinch = span();
    if (e.type !== 'pointerup') return;
    if (path) {
      const n = hit(coords(e));
      if (n !== path.from) view.route(path.from, n);
    } else if (tap) view.select(tap);
  }
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = finish;
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      scaleBy(Math.exp(-e.deltaY * 0.0025), coords(e));
    },
    { passive: false },
  );
  new ResizeObserver(() => {
    width = canvas.clientWidth || 1;
    height = canvas.clientHeight || 1;
    const dpr = Math.min(devicePixelRatio, 3);
    canvas.width = Math.round(dpr * width);
    canvas.height = Math.round(dpr * height);
    ctx.scale(canvas.width / width, canvas.height / height);
    refresh();
  }).observe(canvas);
  terrain.onload = fort.onload = refresh;
  document.fonts.ready.then(refresh);
  return { focus, scaleBy, refresh, project };
}
