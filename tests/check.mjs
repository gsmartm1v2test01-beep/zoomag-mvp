// Проверка MVP на Node без зависимостей: node tests/check.mjs
// Проверяет только итог: «ответы анкеты → подборка» через src/picker.js и совпадение shared/ с лендингом.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILES, defaultLanding } from '../tools/sync-from-landing.mjs';
import { PAGES, render, builtNow } from '../tools/build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const lf = (s) => s.replace(/\r\n/g, '\n');

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log(`ok ${name}`); }
  catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

// --- 1. Аллергены: ни один корм с аллергеном где угодно в составе и ни один с неразобранным составом ---
check('аллергены: в подборке аллергика нет корма с аллергеном и с неразобранным составом', () => {
  const { pick } = require('../src/picker.js');
  const data = { norms: readJson('shared/norms.json'), catalog: readJson('data/catalog.json'), rules: readJson('data/rules.json') };
  const byId = new Map(data.catalog.foods.map((f) => [f.id, f]));
  const ALLERGIES = ['chicken', 'beef', 'grains', 'fish'];
  const weights = { cat: [2.5, 4, 6.5], dog: [4, 15, 32] };
  let runs = 0, shown = 0;
  for (const species of ['cat', 'dog'])
    for (const age of ['adult', 'senior'])
      for (const level of ['premium', 'superpremium', 'holistic', 'any'])
        for (const weight of weights[species])
          for (const sterilised of species === 'cat' ? [true, false] : [null])
            for (const allergies of [...ALLERGIES.map((a) => [a]), ['unknown'], ALLERGIES])
              for (const extra of [[], ['sensitive', 'weight', 'hair']]) {
                const answers = { species, age, weight, sterilised, features: ['allergy', ...extra], allergies, level };
                const res = pick(answers, data);
                runs++;
                assert(res.kind === 'pick', `ожидалась подборка: ${JSON.stringify(answers)}`);
                for (const item of res.items) {
                  shown++;
                  const f = byId.get(item.id);
                  const where = `${item.id} для ${JSON.stringify(answers)}`;
                  assert(f, `нет в каталоге: ${where}`);
                  assert(f.compositionParsed, `состав не разобран: ${where}`);
                  for (const a of allergies) if (a !== 'unknown') assert(!f.allergens[a], `аллерген ${a}: ${where}`);
                }
              }
  assert(shown > 0, `проверка пустая: за ${runs} анкет не показано ни одного корма`);
  console.log(`   анкет ${runs}, показано кормов ${shown}`);
});

// Куриный жир не аллерген только в холистике и суперпремиуме, и только если другой курицы в составе нет.
{
  const { allergensOf } = await import('../tools/build-catalog.mjs');
  check('куриный жир: не аллерген в холистике и суперпремиуме, аллерген в премиуме', () => {
    const fat = ['ягнёнок, рис, куриный жир, свёкла', 'лосось, жир куриный 99%, горох', 'индейка, жир птицы, картофель',
      'утка, очищенный куриный жир 99%, яблоко', 'duck, chicken fat, peas', 'ягнёнок, жир курицы, тыква'];
    for (const t of fat) {
      assert(!allergensOf(t, true).chicken, `холистик, курица найдена в «${t}»`);
      assert(allergensOf(t, false).chicken, `премиум, курица не найдена в «${t}»`);
    }
    const meat = ['мука из курицы, куриный жир', 'куриный жир, мясо цыплёнка', 'жир птицы, мука птицы', 'куриная печень, рыбий жир', 'chicken, chicken fat'];
    for (const t of meat) assert(allergensOf(t, true).chicken, `курица кроме жира не найдена в «${t}»`);
  });
}

// «Животный жир (куриный жир)» — животное названо; «животный жир» без скобок и «животный белок (печень)» — нет.
{
  const { ambiguousOf } = await import('../tools/build-catalog.mjs');
  check('неясные компоненты: животный жир с животным в скобках не неясный', () => {
    for (const t of ['кролик, рис, животный жир (очищенный куриный жир 99,5%), шиповник', 'утка, животный жир (очищенный утиный жир 99,5%)', 'лосось, животный жир (рыбий жир), рис'])
      assert(!ambiguousOf(t), `найден неясный компонент в «${t}»`);
    for (const t of ['кролик, животный жир, рис', 'кролик, гидролизованный животный белок (печень), животный жир (куриный жир)', 'животный жир (стабилизирован токоферолами)'])
      assert(ambiguousOf(t), `не найден неясный компонент в «${t}»`);
  });
}

// --- 2. Страница собрана из текущих данных и скриптов ---
for (const page of Object.keys(PAGES)) {
  check(`${page} собран из текущих исходников`, () => {
    assert(builtNow(page) === render(page), `${page} устарел: node tools/build.mjs`);
  });
}

// Тикет #10: рядом с кнопками чатов — номер телефона текстом (на компьютере без Viber ссылка viber:// не откроется).
for (const name of Object.keys(PAGES)) {
  check(`${name}: номер телефона текстом рядом с кнопками чатов`, () => {
    const page = builtNow(name);
    const nojs = page.slice(page.indexOf('<div id="nojs">'), page.indexOf('<div id="app"'));
    assert(nojs.includes('+375 29 855-99-03'), 'в запасном блоке без скриптов нет номера');
    assert(nojs.includes('https://t.me/zoomag_by') && nojs.includes('viber://'), 'в запасном блоке без скриптов нет кнопок чатов');
    assert(/function chatButtons[\s\S]*?CHAT\.phoneText[\s\S]*?\n\}/.test(page), 'chatButtons не выводит номер');
  });
}

// Тикет #16: ссылки чатов и номер записаны в одном месте — в src/wizard.js. Страницы получают их сборкой.
check('контакты магазина записаны только в общем модуле', () => {
  const CONTACTS = ['t.me/zoomag_by', '375298559903', '855-99-03'];
  const generated = /<!-- (\w[\w-]*):START -->[\s\S]*?<!-- \1:END -->|\/\* (\w[\w-]*):START \*\/[\s\S]*?\/\* \2:END \*\//g;
  const sources = [
    ...readdirSync(join(root, 'src'), { withFileTypes: true }).filter((d) => d.isFile()).map((d) => `src/${d.name}`).filter((f) => f !== 'src/wizard.js'),
    ...Object.keys(PAGES),
  ];
  for (const f of sources) {
    const text = readFileSync(join(root, f), 'utf8').replace(generated, '');
    for (const c of CONTACTS) assert(!text.includes(c), `${f}: контакт «${c}» записан вне src/wizard.js`);
  }
});

// --- 4. Каталог наполнителей (#17): собранный data/litter.json ---
const litter = existsSync(join(root, 'data/litter.json')) ? readJson('data/litter.json') : { types: {}, items: [] };
check('наполнители: у каждого товара тип из пяти допустимых, фасовки и цена', () => {
  assert(litter.items.length > 0, 'каталог наполнителей пуст: node tools/build-litter.mjs <xlsx>');
  for (const i of litter.items) {
    assert(['bentonite', 'tofu', 'corn', 'wood', 'silica'].includes(i.type), `${i.id}: тип ${i.type}`);
    assert(i.sizes.length > 0, `${i.id}: нет фасовок`);
    assert([1, 2, 3].includes(i.price), `${i.id}: цена ${i.price}`);
  }
  assert(new Set(litter.items.map((i) => i.id)).size === litter.items.length, 'id повторяются');
});
check('наполнители: нет исключённых марок, бумажного, для грызунов и нейтрализаторов', () => {
  for (const i of litter.items) {
    assert(!/pi-pi|almo|felin|vitapol|sunflower|^borui$/i.test(i.brand), `${i.id}: марку ${i.brand} не берём`);
    assert(!/бумажн|грызун|нейтрализатор/i.test(i.name), `${i.id}: ${i.name}`);
  }
});
check('наполнители: Сима на месте — древесный, впитывающий, ₽, 3, 7 и 15 кг', () => {
  const s = litter.items.find((i) => i.brand === 'Сима');
  assert(s, 'Симы нет');
  assert(s.type === 'wood' && s.clumping === false && s.price === 1, `Сима: ${JSON.stringify(s)}`);
  assert(['3 кг', '7 кг', '15 кг'].every((x) => s.sizes.includes(x)), `Сима: фасовки ${s.sizes}`);
});
check('наполнители: древесный Benek (Super Pinio) — wood, комкующийся, ₽₽', () => {
  const p = litter.items.filter((i) => i.brand === 'Benek' && i.type === 'wood');
  assert(p.length > 0, 'нет древесного Benek');
  for (const i of p) assert(i.clumping === true && i.price === 2, `${i.id}: ${JSON.stringify(i)}`);
});
check('наполнители: силикагель котятам только «Звёздный песок»', () => {
  const ok = litter.items.filter((i) => i.type === 'silica' && i.kittenOk);
  assert(ok.length === 1 && ok[0].brand === 'Elegant Cat' && /Звезд|Звёзд/.test(ok[0].name), `разрешены котятам: ${ok.map((i) => i.id)}`);
  assert(litter.items.filter((i) => i.type !== 'silica').every((i) => i.kittenOk), 'несиликагель должен быть разрешён котятам');
});
check('наполнители: фасовки одной линейки объединены', () => {
  const tofu = litter.items.find((i) => i.brand === 'Cat Step' && /Tofu Original/.test(i.name));
  assert(tofu && tofu.sizes.join(' / ') === '6 л / 12 л', `Cat Step Tofu Original: ${tofu && tofu.sizes}`);
  const mb = litter.items.find((i) => i.brand === 'murkel' && /бентонитовый «Нейтральный»/.test(i.name));
  assert(mb && mb.sizes.join(' / ') === '5 л / 10 л / 20 л', `murkel бентонит «Нейтральный»: ${mb && mb.sizes}`);
});
check('наполнители: впитывающий бентонит FOR CATS — впитывающий', () => {
  const f = litter.items.find((i) => i.brand === 'FOR CATS' && i.type === 'bentonite' && /впитывающ/i.test(i.name));
  assert(f && f.clumping === false, `FOR CATS впитывающий: ${JSON.stringify(f)}`);
});

// --- 5. Подбор наполнителя (#17): «ответы анкеты → подборка» через src/litter-picker.js на настоящем каталоге ---
const LP = existsSync(join(root, 'src/litter-picker.js')) ? require('../src/litter-picker.js') : {};
const PETS = ['kitten', 'adult'], CURRENT = ['unknown', 'none'];
const onlyType = (t) => ({ ...litter, items: litter.items.filter((i) => i.type === t) });
check('подбор наполнителя: 2–3 товара разных типов или марок на любых ответах', () => {
  for (const pet of PETS) for (const current of CURRENT) {
    const r = LP.pick({ pet, current }, litter);
    assert(r.items.length >= 2 && r.items.length <= 3, `${pet}/${current}: ${r.items.length} товаров`);
    r.items.forEach((a, i) => r.items.slice(i + 1).forEach((b) => assert(a.type !== b.type || a.brand !== b.brand, `${pet}/${current}: ${a.id} и ${b.id} одного типа и марки`)));
  }
});
// Владелец 03.12.2026: человек знает свой наполнитель — показываем этот вид у разных производителей.
check('подбор наполнителя: знаю свой вид — только он, у разных производителей', () => {
  for (const t of ['bentonite', 'tofu', 'corn', 'wood', 'silica']) {
    const r = LP.pick({ pet: 'adult', current: t }, litter);
    assert(r.items.length >= 2 && r.items.length <= 3, `${t}: ${r.items.length} товаров`);
    assert(r.items.every((i) => i.type === t), `${t}: ${r.items.map((i) => i.id)}`);
    const brands = new Set(litter.items.filter((i) => i.type === t).map((i) => i.brand)).size;
    assert(new Set(r.items.map((i) => i.brand)).size === Math.min(brands, r.items.length), `${t}: марки ${r.items.map((i) => i.brand)}`);
    assert(new Set(r.items.map((i) => i.id)).size === r.items.length, `${t}: повтор товара`);
  }
  const wood = LP.pick({ pet: 'adult', current: 'wood' }, litter).items.map((i) => i.brand);
  assert(wood.includes('Сима') && wood.includes('Benek'), `древесный — и Сима, и Benek: ${wood}`);
  assert(/сейчас: бентонит/.test(LP.summary({ pet: 'adult', current: 'bentonite' }, litter)), 'в ответах нет «сейчас: бентонит»');
});
check('подбор наполнителя: котёнку, который знает силикагель, — только «Звёздный песок»', () => {
  const r = LP.pick({ pet: 'kitten', current: 'silica' }, litter);
  assert(r.items.length === 1 && r.items[0].brand === 'Elegant Cat', `котёнок/силикагель: ${r.items.map((i) => i.id)}`);
});
check('подбор наполнителя: среди одного типа — разные марки', () => {
  const r = LP.pick({ pet: 'adult', current: 'none' }, onlyType('silica'));
  assert(r.items.length === 3, `силикагель взрослой кошке: ${r.items.length}`);
  assert(new Set(r.items.map((i) => i.brand)).size === 3, `марки: ${r.items.map((i) => i.brand)}`);
});
check('подбор наполнителя: котёнку силикагель только «Звёздный песок»', () => {
  for (const current of CURRENT) {
    const all = LP.pick({ pet: 'kitten', current }, litter);
    assert(all.items.every((i) => i.type !== 'silica' || i.brand === 'Elegant Cat'), `котёнок/${current}: ${all.items.map((i) => i.id)}`);
    const silica = LP.pick({ pet: 'kitten', current }, onlyType('silica'));
    assert(silica.items.length === 1 && silica.items[0].brand === 'Elegant Cat', `котёнок, только силикагель: ${silica.items.map((i) => i.id)}`);
  }
});
check('подбор наполнителя: ничего не подошло — «подберём вручную», а не пустая страница', () => {
  const data = { ...litter, items: litter.items.filter((i) => i.type === 'silica' && i.brand !== 'Elegant Cat') };
  const r = LP.pick({ pet: 'kitten', current: 'none' }, data);
  assert(r.items.length === 0 && r.empty && /подберём вручную/.test(r.empty), `пустая выдача: ${JSON.stringify(r)}`);
});
check('подбор наполнителя: «Вам подойдёт» — типы показанных товаров, есть «почему»', () => {
  const r = LP.pick({ pet: 'adult', current: 'none' }, litter);
  const labels = r.items.map((i) => litter.types[i.type].label);
  assert(labels.every((l) => r.types.includes(l)) && r.types.length === new Set(labels).size, `типы: ${r.types} / ${labels}`);
  assert(r.why && r.why.length > 10, `почему: ${r.why}`);
});
check('подбор наполнителя: текст для чата — ответы и все показанные товары', () => {
  const a = { pet: 'kitten', current: 'none' };
  const r = LP.pick(a, litter);
  const m = LP.message(a, r);
  assert(/котёнок/.test(m) && /лотка ещё нет/.test(m), `ответы: ${m}`);
  for (const i of r.items) assert(m.includes(i.name), `нет ${i.name} в тексте`);
  assert(!/₽|руб/.test(m), 'в тексте рубли');
  const b = { pet: 'adult', current: 'unknown' };
  const mb = LP.message(b, LP.pick(b, litter));
  assert(/взрослая кошка/.test(mb) && /сейчас: не знаю/.test(mb), `взрослая / не знаю: ${mb}`);
  const c = { pet: 'adult', current: 'tofu' };
  assert(/сейчас: тофу/.test(LP.message(c, LP.pick(c, litter))), 'взрослая / тофу');
});

// --- 3. Нормы и калькулятор: копии в shared/ совпадают с лендингом ---
const landing = process.env.ZOOMAG_LANDING ? resolve(process.env.ZOOMAG_LANDING) : defaultLanding;
if (!existsSync(join(landing, 'data/norms.json'))) {
  console.log(`ПРОПУЩЕНО shared совпадает с лендингом: папки ${landing} нет рядом`);
} else {
  check('shared совпадает с лендингом', () => {
    for (const [name, read] of Object.entries(FILES)) {
      const mine = lf(readFileSync(join(root, 'shared', name), 'utf8'));
      assert(mine === read(landing), `shared/${name} отличается от лендинга: node tools/sync-from-landing.mjs`);
    }
  });
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
