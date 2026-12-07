'use strict';
const fieldArt = new Image();
const fieldCamera = { view: null, zoom: 1.6, point: null, unit: null };
let baked = null;
const gridInfo = (w) => ({ cols: w.width || 7, rows: w.height || 5 });
function tileCenter(w, p) {
  const { cols } = gridInfo(w),
    x = p % cols,
    y = floor(p / cols);
  return legacyBattle(w) ? [x + 0.5 + (y % 2) * 0.5, y + 0.5] : [x + 2 / 3, y + 0.5 + (x % 2) * 0.5];
}
function boardExtent(w) {
  const { cols, rows } = gridInfo(w);
  return legacyBattle(w) ? [cols + 0.5, rows] : [cols + 1 / 3, rows + 0.5];
}
function bakeField(w) {
  const key = w.to + '-' + w.terrain.join(',');
  if (baked?.key === key) return baked.canvas;
  const canvas = document.createElement('canvas'),
    scale = 65,
    [width, height] = boardExtent(w);
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d');
  const slot = { field: 0, river: 1, hill: 2, mountain: 3, woods: 4, village: 5, fort: 6 };
  const colors = {
    field: '#839059',
    river: '#377877',
    hill: '#76834b',
    mountain: '#a68f6d',
    woods: '#355939',
    village: '#af956e',
    fort: '#796744',
  };
  const step = fieldArt.naturalWidth / 3;
  // Each brush contains one terrain illustration with a feathered edge.
  const brushes = {};
  if (step)
    for (const [name, i] of Object.entries(slot)) {
      const brush = document.createElement('canvas');
      brush.width = 128;
      brush.height = 118;
      const b = brush.getContext('2d');
      b.drawImage(
        fieldArt,
        (i % 3) * step + 2,
        floor(i / 3) * step + 2,
        step - 4,
        step - 4,
        0,
        0,
        128,
        118,
      );
      b.save();
      b.scale(1, 118 / 128);
      const g = b.createRadialGradient(64, 64, 34, 64, 64, 65);
      g.addColorStop(0, '#000');
      g.addColorStop(0.56, '#000f');
      g.addColorStop(1, '#0000');
      b.globalCompositeOperation = 'destination-in';
      b.fillStyle = g;
      b.fillRect(0, 0, 128, 128);
      b.restore();
      brushes[name] = brush;
    }
  ctx.fillStyle = colors.field;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  function hex(cx, cy) {
    ctx.beginPath();
    for (const [i, [dx, dy]] of [
      [-2 / 3, 0],
      [-1 / 3, -0.5],
      [1 / 3, -0.5],
      [2 / 3, 0],
      [1 / 3, 0.5],
      [-1 / 3, 0.5],
    ].entries()) {
      const x = cx + dx * scale,
        y = cy + dy * scale;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  }
  for (const [p, t] of w.terrain.entries()) {
    const [x, y] = tileCenter(w, p);
    hex(x * scale, y * scale);
    ctx.fillStyle = colors[t];
    ctx.fill();
  }
  // Draw woodlands and rocky ridges after the ground, and towns above vegetation.
  for (const layer of [['field'], ['hill'], ['mountain'], ['woods'], ['river'], ['village', 'fort']]) {
    for (const [p, t] of w.terrain.entries()) {
      if (!layer.includes(t) || !brushes[t]) continue;
      const [x, y] = tileCenter(w, p),
        cx = x * scale,
        cy = y * scale;
      ctx.save();
      ctx.translate(cx, cy);
      if ((p * 13) % 7 < 3 && t !== 'fort' && t !== 'village') ctx.scale(-1, 1);
      ctx.drawImage(brushes[t], -scale * 0.89, -scale * 0.8, scale * 1.78, scale * 1.6);
      ctx.restore();
    }
  }
  for (const [p, t] of w.terrain.entries()) {
    const [x, y] = tileCenter(w, p);
    hex(x * scale, y * scale);
    ctx.strokeStyle = t === 'river' ? '#c3e5dc32' : '#302b1f26';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  if (step) baked = { key, canvas };
  return canvas;
}
function fieldMarkup(w, x, mode) {
  const [width, height] = boardExtent(w),
    reach = destinations(w, x);
  const cells = w.terrain
    .map((t, p) => {
      const unit = onTile(w, p),
        [cx, cy] = tileCenter(w, p);
      const label = tr('ground_' + t) + (unit ? ' · ' + person(unit.id) + ' ' + unit.count : '');
      const css =
        'left:' +
        (100 * cx) / width +
        '%;top:' +
        (100 * cy) / height +
        '%;width:' +
        100 / width +
        '%;height:' +
        100 / height +
        '%';
      const team = unit ? (unit.side === w.playerSide ? ' ours' : ' theirs') : '';
      const commander = unit && w.units.find((o) => o.side === unit.side) === unit;
      const soldier = unit
        ? '<i class="warPiece" style="--piece:' +
          (((commander ? 0 : 2) + (unit.side === w.playerSide ? 0 : 1)) * 100) / 3 +
          '%"></i>'
        : '';
      const visible = unit
        ? soldier + '<span class="standard">' + person(unit.id) + '</span><b>' + unit.count + '</b>'
        : '';
      return (
        '<button aria-label="' +
        label +
        '" title="' +
        label +
        '" data-action="tile:' +
        p +
        '" style="' +
        css +
        '" class="hex squareTile' +
        team +
        (unit === x ? ' active' : '') +
        (unit?.done ? ' spent' : '') +
        (legalTile(w, x, p, mode, reach) ? ' legal' : '') +
        '">' +
        visible +
        '</button>'
      );
    })
    .join('');
  return (
    '<div class="battleViewport" id="battleView"><div class="groundMap" id="groundMap"><canvas id="fieldPaint"></canvas>' +
    cells +
    '</div></div>'
  );
}
function mountField() {
  const view = el('battleView'),
    map = el('groundMap'),
    w = game.battle;
  if (!view || !w) return;
  map.style.setProperty('--fieldUnits', 'url("' + art('field-units.png') + '")');
  if (!fieldArt.src) {
    fieldArt.onload = () => {
      if (modal?.type === 'battle') mountField();
    };
    fieldArt.src = art('campaign-atlas.jpg');
  }
  const id = w.from + '/' + w.to;
  if (fieldCamera.view !== id) {
    fieldCamera.view = id;
    fieldCamera.unit = null;
    fieldCamera.point = null;
  }
  const [width, height] = boardExtent(w),
    fit = Math.min(view.clientWidth / width, view.clientHeight / height);
  const step = Math.max(2, fit * fieldCamera.zoom);
  map.style.width = width * step + 'px';
  map.style.height = height * step + 'px';
  const image = bakeField(w),
    canvas = el('fieldPaint');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d').drawImage(image, 0, 0);
  const unit = w.units.find((o) => o.id === modal.id);
  let at = fieldCamera.point;
  if (!at || unit.id !== fieldCamera.unit) {
    const [x, y] = tileCenter(w, unit.pos);
    at = [x / width, y / height];
    fieldCamera.unit = unit.id;
  }
  view.scrollLeft = at[0] * map.clientWidth - view.clientWidth / 2;
  view.scrollTop = at[1] * map.clientHeight - view.clientHeight / 2;
  view.onscroll = () => {
    fieldCamera.point = [
      (view.scrollLeft + view.clientWidth / 2) / map.clientWidth,
      (view.scrollTop + view.clientHeight / 2) / map.clientHeight,
    ];
  };
}
window.addEventListener('resize', () => {
  if (document.getElementById('battleView')) requestAnimationFrame(mountField);
});
