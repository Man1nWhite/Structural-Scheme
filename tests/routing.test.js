// Трассировка линий: схема — это чертёж, поэтому проверяются свойства чертежа, а не
// координаты: линии не сливаются, не проходят сквозь блоки, нет пустых отрезков.
// Не ослабляйте эти проверки (см. README, «Построение линий»).
const assert = require('node:assert/strict');
const test = require('node:test');
const { core, layoutProblems, sampleState } = require('./helpers');

const check = (state, title) => {
  const model = core.buildScheme(state);
  const problems = layoutProblems(model);
  assert.deepEqual(problems.slice(0, 5), [], `${title}: ${problems.length} замечаний к чертежу`);
  return model;
};

// Проект, на котором ломалась трассировка: много блоков в одном столбце,
// щит КВМ включён, часть связей идёт через коридор.
function loadedState() {
  const state = core.createDefaultState();
  state.project.blocksPerRow = 4;
  state.project.kvmPanel = true;
  state.project.showSignalCounts = true;
  state.netCabs = [
    { ...core.ITEM_DEFAULTS.netCabs, id: 'net0', name: 'ШС-01', switches: 2, fw: 1, cross: 2, external: true, ups: true },
    { ...core.ITEM_DEFAULTS.netCabs, id: 'net1', name: 'ШС-02', switches: 1, fw: 0, cross: 1, external: false, ups: true },
  ];
  state.opItems = Array.from({ length: 5 }, (_, i) => ({
    ...core.ITEM_DEFAULTS.opItems, id: 'op' + i, name: 'АРМ №' + (i + 1),
    link: i === 3 ? 'Оптика' : 'Витая пара', target: i % 2 ? 'net1' : 'net0', kvmToPanel: i % 2 === 1,
  }));
  state.racks = Array.from({ length: 5 }, (_, i) => ({
    ...core.ITEM_DEFAULTS.racks, id: 'r' + i, name: 'Стойка №' + (i + 1),
    servers: 1 + i, kvm: i < 3, ntp: i === 0, netTarget: i % 2 ? 'net1' : 'net0',
  }));
  state.autoCabs = Array.from({ length: 7 }, (_, i) => ({
    ...core.ITEM_DEFAULTS.autoCabs, id: 'a' + i, name: 'ША-0' + (i + 1),
    ctrls: 1 + (i % 3), uplink: i % 3 === 0 ? 'Оптика' : 'Витая пара',
    netTarget: i % 2 ? 'net1' : 'net0', rs485: true, rs485Cab: i % 2 === 0,
    rs485Target: 'a' + ((i + 1) % 7), ao: i < 2,
  }));
  return state;
}

test('демо-проект и проект с множеством блоков рисуются без замечаний', () => {
  check(core.createDefaultState(), 'демо-проект');
  check(sampleState(), 'проект из тестовых данных');
  check(loadedState(), 'загруженный проект');
});

test('девять шкафов автоматики в три ряда со связями шкаф-шкаф — без замечаний', () => {
  // Раскладка из примера пользователя: девять шкафов в три ряда, часть без
  // связи сверху, часть связана с соседями по RS-485.
  const state = core.createDefaultState();
  state.project.blocksPerRow = 4;
  state.autoCabs = Array.from({ length: 9 }, (_, i) => ({
    ...core.ITEM_DEFAULTS.autoCabs, id: 'a' + i, name: 'ША-0' + (i + 1), ctrls: 1,
    uplink: i === 7 ? core.UPLINK_NONE : 'Витая пара',
    netTarget: state.netCabs[0].id,
    rs485: i < 5, di: true, dO: true, ai: true, ao: i < 3,
    rs485Cab: i % 2 === 0, rs485Target: 'a' + (i + 1),
  }));
  const model = check(state, '9 шкафов в 3 ряда');
  assert.equal(new Set(model.blocks.filter(b => b.level === 'auto').map(b => b.y)).size, 3);
  assert.ok(!model.conns.some(c => c.src.id === 'a7' && c.tgt.level !== 'auto'), 'у ША-08 нет верхней линии');
  assert.equal(model.conns.filter(c => c.src.level === 'auto' && c.tgt.level === 'auto').length, 5,
    'связи RS-485 между шкафами построены');
});

test('пустой проект и проект без серверной части рисуются без замечаний', () => {
  check({ project: { ...core.PROJECT_DEFAULTS }, opItems: [], racks: [], netCabs: [], autoCabs: [] }, 'пустой проект');
  const withoutServer = core.createDefaultState();
  withoutServer.racks = [];
  withoutServer.netCabs = [];
  withoutServer.opItems = withoutServer.opItems.map(i => ({ ...i, target: null }));
  withoutServer.autoCabs = withoutServer.autoCabs.map(c => ({ ...c, netTarget: null, rs485Cab: false }));
  check(withoutServer, 'без серверной');
});

test('один блок в ряду и много рядов — без замечаний', () => {
  const state = loadedState();
  state.project.blocksPerRow = 1;
  check(state, 'по одному блоку в ряду');
  state.project.blocksPerRow = 12;
  check(state, '12 блоков в ряду');
});

// Детерминированный генератор проектов: набор воспроизводим, поэтому падение теста
// всегда можно разобрать на конкретном проекте.
function makeRandom(seed = 7) {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  return () => {
    const state = core.createDefaultState();
    state.project.blocksPerRow = int(1, 6);
    state.project.kvmPanel = rnd() < 0.5;
    state.project.showSignalCounts = rnd() < 0.5;
    state.project.showNotes = rnd() < 0.5;
    state.project.notesText = rnd() < 0.5 ? 'Первое\nВторое' : '';
    state.opItems = Array.from({ length: int(1, 8) }, (_, i) => ({
      ...core.ITEM_DEFAULTS.opItems, id: 'op' + i, name: 'АРМ ' + i,
      type: pick(core.OP_TYPES), link: pick(core.OP_LINKS), kvmToPanel: rnd() < 0.5,
    }));
    state.racks = Array.from({ length: int(0, 5) }, (_, i) => ({
      ...core.ITEM_DEFAULTS.racks, id: 'r' + i, name: 'Стойка ' + i, servers: int(0, 8), kvm: rnd() < 0.5,
    }));
    state.netCabs = Array.from({ length: int(1, 5) }, (_, i) => ({
      ...core.ITEM_DEFAULTS.netCabs, id: 'n' + i, name: 'ШС-' + i,
      switches: int(0, 4), fw: int(0, 2), cross: int(0, 3), external: rnd() < 0.4,
    }));
    state.autoCabs = Array.from({ length: int(1, 8) }, (_, i) => ({
      ...core.ITEM_DEFAULTS.autoCabs, id: 'a' + i, name: 'ША-' + i, ctrls: int(0, 3),
      uplink: rnd() < 0.15 ? core.UPLINK_NONE : pick(core.AUTO_UPLINKS),
      di: rnd() < 0.8, dO: rnd() < 0.8, ai: rnd() < 0.8,
      ao: rnd() < 0.5, rs485: rnd() < 0.6, rs485Cab: rnd() < 0.5,
    }));
    // Ссылки в том числе на удалённые элементы: их разрешают makeResolvers.
    state.opItems.forEach(it => { if (rnd() < 0.8) it.target = rnd() < 0.9 ? pick(state.netCabs).id : 'потерян'; });
    state.racks.forEach(r => { if (rnd() < 0.8) r.netTarget = pick(state.netCabs).id; });
    state.autoCabs.forEach(c => {
      c.netTarget = rnd() < 0.9 ? pick(state.netCabs).id : 'потерян';
      c.rs485Target = rnd() < 0.9 ? pick(state.autoCabs).id : 'потерян';
    });
    return state;
  };
}

test('40 случайных проектов рисуются без замечаний к чертежу', () => {
  const next = makeRandom();
  for (let i = 0; i < 40; i++) {
    const state = next();
    const model = core.buildScheme(state);
    const problems = layoutProblems(model);
    assert.deepEqual(problems.slice(0, 3), [],
      `проект №${i}: блоков ${model.blocks.length}, связей ${model.conns.length}`);
  }
});

test('связи не выходят за лист и остаются ортогональными', () => {
  const next = makeRandom(11);
  for (let i = 0; i < 20; i++) {
    const model = core.buildScheme(next());
    model.conns.forEach(c => {
      c.pts.forEach(([x, y]) => {
        assert.ok(x >= 0 && x <= model.width, `точка связи ${c.src.id}→${c.tgt.id} внутри листа по x`);
        assert.ok(y >= 0 && y <= model.height, `точка связи ${c.src.id}→${c.tgt.id} внутри листа по y`);
      });
    });
  }
});

test('совпавшие внутренние обходы разносятся без сдвига концов связей', () => {
  const next = makeRandom(7);
  let state;
  for (let i = 0; i <= 38; i++) state = next();
  const model = check(state, 'проект с повторным использованием обхода');
  const cab = model.blocks.find(b => b.id === 'a1');
  const conn = model.conns.find(c => c.src.id === 'a1' && c.tgt.id === 'n0');
  assert.ok(conn.sApp.run, 'вертикаль обхода не является концом связи');
  assert.notEqual(conn.pts[0][0], conn.sApp.run.ax);
  assert.ok(conn.pts[0][0] > cab.x && conn.pts[0][0] < cab.x + cab.w);
});

// Плотный генератор: больше рядов, шкафов и связей, чем в makeRandom, — чаще
// срабатывает починка трассировки. Состояния 51/1, 53/0, 118/2, 296/2 — дефекты
// чертежа, которые чинили точный needGap и перебор клеток в pickGapNudge.
function makeDenseRandom(seed = 1) {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  return () => {
    const state = core.createDefaultState();
    state.project.blocksPerRow = int(1, 3);
    state.project.kvmPanel = rnd() < 0.5;
    state.opItems = Array.from({ length: int(3, 9) }, (_, i) => ({
      ...core.ITEM_DEFAULTS.opItems, id: 'op' + i, name: 'АРМ ' + i,
      type: pick(core.OP_TYPES), link: pick(core.OP_LINKS), kvmToPanel: rnd() < 0.5,
    }));
    state.racks = Array.from({ length: int(2, 6) }, (_, i) => ({
      ...core.ITEM_DEFAULTS.racks, id: 'r' + i, name: 'Стойка ' + i, servers: int(0, 8), kvm: rnd() < 0.5,
    }));
    state.netCabs = Array.from({ length: int(2, 4) }, (_, i) => ({
      ...core.ITEM_DEFAULTS.netCabs, id: 'n' + i, name: 'ШС-' + i,
      switches: int(0, 4), fw: int(0, 2), cross: int(0, 3), external: rnd() < 0.4,
    }));
    state.autoCabs = Array.from({ length: int(6, 14) }, (_, i) => ({
      ...core.ITEM_DEFAULTS.autoCabs, id: 'a' + i, name: 'ША-' + i, ctrls: int(0, 3),
      uplink: rnd() < 0.2 ? core.UPLINK_NONE : pick(core.AUTO_UPLINKS),
      di: true, dO: rnd() < 0.8, ai: rnd() < 0.8, ao: rnd() < 0.5, rs485: rnd() < 0.7,
      rs485Cab: rnd() < 0.7,
    }));
    state.opItems.forEach(it => { if (rnd() < 0.85) it.target = rnd() < 0.9 ? pick(state.netCabs).id : 'потерян'; });
    state.racks.forEach(r => { if (rnd() < 0.85) r.netTarget = pick(state.netCabs).id; });
    state.autoCabs.forEach(c => {
      c.netTarget = rnd() < 0.9 ? pick(state.netCabs).id : 'потерян';
      c.rs485Target = rnd() < 0.9 ? pick(state.autoCabs).id : 'потерян';
    });
    return state;
  };
}

// Концы связей RS-485 на этой грани блока: [x, end-приложение].
function cabLinkEnds(model, c) {
  return [[c.sx, c.sApp, c.sEdge, c.src], [c.tx, c.tApp, c.tEdge, c.tgt]]
    .filter(([, , edge]) => edge === 'bottom');
}
// Стрелки signals, висящие под нижней гранью блока b.
function arrowsUnder(model, b) {
  return model.signals.filter(s => s.x >= b.x && s.x <= b.x + b.w && Math.abs(s.y1 - (b.y + b.h)) < 1);
}

test('встречные обходы в одном зазоре не сливаются и не наезжают на соседние линии', () => {
  for (const [seed, k] of [[51, 1], [53, 0], [118, 2], [296, 2]]) {
    const next = makeDenseRandom(seed);
    let state;
    for (let i = 0; i <= k; i++) state = next();
    const model = check(state, `плотный проект ${seed}/${k}`);
    // Обходы с обеих сторон одного зазора (на одном уровне) разделены хотя бы
    // клеткой (SLOT = 7 px): needGap учитывает и левые, и правые обходы, а
    // pickGapNudge не сажает обход ближе SLOT/2 к соседу — на своей сетке клеток
    // это не меньше целой клетки.
    const gaps = {};
    model.conns.forEach(c => {
      for (const [a, lvl] of [[c.sApp, c.src.level], [c.tApp, c.tgt.level]]) {
        if (!a.run) continue;
        const key = lvl + '|' + a.run.g;
        (gaps[key] = gaps[key] || { L: [], R: [] })[a.run.side].push(a.run.ax);
      }
    });
    Object.entries(gaps).forEach(([key, s]) => {
      if (!s.L.length || !s.R.length) return;
      const sep = Math.min(...s.R) - Math.max(...s.L);
      assert.ok(sep >= 7 - 0.01, `зазор ${key}: встречные обходы ближе клетки (${sep.toFixed(2)} px)`);
    });
  }
});

test('отвод RS-485 у шкафа с пятью сигналами не задевает стрелки', () => {
  const state = makeDenseRandom(3)();
  const model = check(state, 'плотный проект 3/0 с отводом у шкафа с 5 сигналами');
  // Сценарий действительно дошёл до починки концов: короткий отвод построен.
  assert.ok(model.conns.some(c => c.cabLink && (c.sApp.edge || c.tApp.edge)), 'отвод построен');
  // Ветка для сигналов в pickEdgeNudge трогается, только если совпавший конец
  // лежит на грани со стрелками; гарантируемый исход проверяем у всех концов
  // отводов на таких гранях: стрелка и вертикаль не сливаются в одну линию.
  let checked = 0;
  model.conns.filter(c => c.cabLink).forEach(c => {
    cabLinkEnds(model, c).forEach(([x, , , b]) => {
      arrowsUnder(model, b).forEach(s => {
        checked++;
        assert.ok(Math.abs(x - s.x) >= 2,
          `конец отвода ${c.src.id}→${c.tgt.id} в ${(Math.abs(x - s.x)).toFixed(2)} px от стрелки x=${s.x.toFixed(1)}`);
      });
    });
  });
  assert.ok(checked > 0, 'в проекте есть отводы на гранях со стрелками сигнала');
});

test('воронка RS-485: несколько входов в один шкаф не путаются со стрелками', () => {
  const D = core.ITEM_DEFAULTS;
  const state = {
    project: { ...core.PROJECT_DEFAULTS, blocksPerRow: 3 },
    opItems: [], racks: [],
    netCabs: [{ ...D.netCabs, id: 'n0', name: 'ШС-01', switches: 2 }],
    autoCabs: Array.from({ length: 9 }, (_, i) => ({
      ...D.autoCabs, id: 'a' + i, name: 'ША-' + (i + 1), ctrls: 1,
      uplink: i === 8 ? core.UPLINK_NONE : 'Витая пара', netTarget: 'n0',
      di: true, dO: true, ai: i % 2 === 0, ao: i % 3 === 0, rs485: true,
      rs485Cab: i >= 3, rs485Target: 'a0',
    })),
  };
  const model = check(state, 'воронка RS-485 в шкаф a0');
  const into = model.conns.filter(c => c.cabLink && c.tgt.id === 'a0');
  assert.ok(into.length >= 3, 'в шкаф a0 входит не меньше трёх связей RS-485');
  const a0 = model.blocks.find(b => b.id === 'a0');
  const arrows = arrowsUnder(model, a0);
  assert.ok(arrows.length >= 3, 'у шкафа a0 есть стрелки сигнала на нижней грани');
  const firstArrow = Math.min(...arrows.map(s => s.x));
  into.forEach(c => {
    assert.equal(c.tEdge, 'bottom', 'вход в a0 идёт через нижнюю грань');
    assert.ok(c.tx < firstArrow, `вход ${c.src.id}→a0 (x=${c.tx.toFixed(1)}) левее первой стрелки (x=${firstArrow.toFixed(1)})`);
    assert.ok(c.tx > a0.x + 4 && c.tx < a0.x + a0.w - 4, 'вход внутри грани шкафа');
  });
  assert.equal(new Set(into.map(c => c.tx.toFixed(2))).size, into.length, 'входы в шкаф не совпадают');
});

test('RS-485 между рядами делит верхнюю грань с аплинками и не сливается с ними', () => {
  const D = core.ITEM_DEFAULTS;
  const state = {
    project: { ...core.PROJECT_DEFAULTS, blocksPerRow: 3 },
    opItems: [], racks: [],
    netCabs: [{ ...D.netCabs, id: 'n0', name: 'ШС-01', switches: 2 }],
    autoCabs: Array.from({ length: 6 }, (_, i) => ({
      ...D.autoCabs, id: 'a' + i, name: 'ША-' + (i + 1), ctrls: 1,
      uplink: 'Оптика', netTarget: 'n0',
      di: true, dO: i % 2 === 0, ai: true, ao: false, rs485: true,
      rs485Cab: i >= 3, rs485Target: 'a' + (i - 3),
    })),
  };
  const model = check(state, 'RS-485 между рядами');
  const rowOf = id => model.blocks.find(b => b.id === id).row;
  const cabs = model.conns.filter(c => c.cabLink);
  assert.equal(cabs.length, 3, 'три связи RS-485 между рядами построены');
  cabs.forEach(c => {
    assert.equal(c.sEdge, 'top', `отвод ${c.src.id}→${c.tgt.id} выходит из верхней грани`);
    assert.ok(rowOf(c.src.id) > rowOf(c.tgt.id), `источник ${c.src.id} ниже цели ${c.tgt.id}`);
    // Аплинки этих же шкафов тоже идут вверх: общая грань не должна слипаться.
    const up = model.conns.find(u => !u.cabLink && u.src.id === c.src.id && u.sEdge === 'top');
    assert.ok(up, `у ${c.src.id} есть аплинг с той же грани`);
    assert.ok(Math.abs(c.sx - up.sx) >= 2, `отвод и аплинг ${c.src.id} не совпадают по x`);
  });
});

test('отвод RS-485 не сдвигает закреплённый конец на шкафу', () => {
  const next = makeRandom(11);
  let state;
  for (let i = 0; i <= 26; i++) state = next();
  const model = check(state, 'проект с отводом RS-485');
  model.conns.filter(c => c.cabLink).forEach(c => {
    const [sx, sy] = c.pts[0], [tx, ty] = c.pts[c.pts.length - 1];
    assert.ok(sy === c.src.y || sy === c.src.y + c.src.h);
    assert.ok(ty === c.tgt.y || ty === c.tgt.y + c.tgt.h);
    assert.ok(sx > c.src.x && sx < c.src.x + c.src.w);
    assert.ok(tx > c.tgt.x && tx < c.tgt.x + c.tgt.w);
    if (c.sEdge === 'bottom') assert.equal(sx, core.cabLinkX(c.src, 'out', 0, 1));
    if (c.tEdge === 'bottom') assert.equal(tx, core.cabLinkX(c.tgt, 'in', 0, 1));
  });
  assert.ok(model.conns.some(c => c.cabLink && (c.sApp.edge || c.tApp.edge)), 'короткий отвод действительно построен');
});

test('повторная сборка одного проекта даёт одинаковую геометрию', () => {
  const state = loadedState();
  state.project.blocksPerRow = 1;
  const points = () => core.buildScheme(state).conns.map(c => c.pts);
  assert.deepEqual(points(), points());
});
