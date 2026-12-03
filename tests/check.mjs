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

// Тикет #20: под подборкой — ссылка на соседний подбор. Относительная (работает с диска и на GitHub Pages),
// только в показе подборки после кнопок чата, а не в разметке первого экрана и анкеты.
const CROSS = { 'index.html': ['litter.html', 'Ещё нужен наполнитель? Подобрать →'], 'litter.html': ['index.html', 'Подобрать корм →'] };
for (const [name, [href, text]] of Object.entries(CROSS)) {
  check(`${name}: под подборкой ссылка на ${href}`, () => {
    const page = builtNow(name);
    const markup = page.slice(0, page.indexOf('<script>'));
    assert(!markup.includes(`href="${href}"`), `ссылка на ${href} в разметке страницы, а не под подборкой`);
    const show = page.slice(page.indexOf('function showResult'), page.indexOf('function backToStart'));
    const calls = [...show.matchAll(new RegExp(`crossLink\\(doc,\\s*['"]${href.replace('.', '\\.')}['"]`, 'g'))];
    assert(calls.length > 0, `в показе подборки нет ссылки на ${href}`);
    assert(show.includes(text), `нет текста «${text}»`);
    // Каждый вывод ссылки (сам crossLink или toLitter() у корма) — в том же result.append, что и кнопки чата, и после них.
    const outs = show.split('result.append(').slice(1).map((s) => s.slice(0, s.indexOf(');\n'))).filter((s) => /crossLink\(|toLitter\(\)/.test(s));
    assert(outs.length > 0, 'ссылка не выводится под подборкой');
    for (const s of outs) {
      const link = s.search(/crossLink\(|toLitter\(\)/);
      const chat = s.search(/chatButtons\(|sendBlock\(/);
      assert(chat >= 0 && chat < link, 'ссылка стоит не после кнопок чата');
    }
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
check('наполнители: древесный Benek (Super Pinio) — wood, комкующийся', () => {
  const p = litter.items.filter((i) => i.brand === 'Benek' && i.type === 'wood');
  assert(p.length > 0, 'нет древесного Benek');
  for (const i of p) assert(i.clumping === true, `${i.id}: ${JSON.stringify(i)}`);
});
// Владелец 03.12.2026: ₽ — цена внутри вида. Cat Step дороже всех, Benek средне, RO-CAT и murkel дешевле;
// остальные марки дешевле Cat Step. Древесный: Сима дешевле, Benek Pinio дороже.
check('наполнители: ₽ — цена внутри вида, по маркам со слов владельца', () => {
  const tier = (brand, type) => [...new Set(litter.items.filter((i) => i.brand === brand && i.type === type).map((i) => i.price))];
  const want = [['Cat Step', 'bentonite', 3], ['Cat Step', 'tofu', 3], ['Cat Step', 'silica', 3], ['Benek', 'bentonite', 2],
    ['RO-CAT', 'bentonite', 1], ['murkel', 'bentonite', 1], ['murkel', 'tofu', 1], ['murkel', 'silica', 1], ['Benek', 'wood', 3], ['Сима', 'wood', 1]];
  for (const [b, t, p] of want) assert(tier(b, t).join() === String(p), `${b} / ${t}: ${tier(b, t)}, нужно ${p}`);
  for (const i of litter.items) if (i.brand !== 'Cat Step' && i.type !== 'wood') assert(i.price < 3, `${i.id}: дешевле Cat Step, а цена ${i.price}`);
  for (const t of Object.keys(litter.types)) assert([1, 2, 3].includes(litter.types[t].price), `тип ${t}: цена вида ${litter.types[t].price}`);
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

// --- 6. Вид, основа, смыв, бюджет (#18) ---
const NATURAL = ['tofu', 'corn', 'wood'];
check('подбор наполнителя: «комкующийся» и «впитывающий» оставляют только этот вид, «не знаю» не фильтрует', () => {
  for (const pet of PETS) {
    const c = LP.pick({ pet, current: 'none', form: 'clumping' }, litter);
    assert(c.items.length >= 2 && c.items.every((i) => i.clumping), `${pet}/комкующийся: ${c.items.map((i) => i.id)}`);
    const a = LP.pick({ pet, current: 'none', form: 'absorbing' }, litter);
    assert(a.items.length >= 2 && a.items.every((i) => !i.clumping), `${pet}/впитывающий: ${a.items.map((i) => i.id)}`);
  }
  const any = LP.pick({ pet: 'adult', current: 'none', form: 'any' }, litter);
  assert(any.items.length === LP.pick({ pet: 'adult', current: 'none' }, litter).items.length, '«не знаю» сократил выдачу');
});
check('подбор наполнителя: «натуральный» — тофу, кукуруза, древесный; «бентонит» — только бентонит', () => {
  const n = LP.pick({ pet: 'adult', current: 'none', base: 'natural' }, litter);
  assert(n.items.length >= 2 && n.items.every((i) => NATURAL.includes(i.type)), `натуральный: ${n.items.map((i) => i.type)}`);
  const b = LP.pick({ pet: 'adult', current: 'none', base: 'bentonite' }, litter);
  assert(b.items.length >= 2 && b.items.every((i) => i.type === 'bentonite'), `бентонит: ${b.items.map((i) => i.type)}`);
});
check('подбор наполнителя: «смываю в унитаз» не показывает бентонит и силикагель', () => {
  for (const pet of PETS) for (const form of ['clumping', 'absorbing', 'any']) {
    const r = LP.pick({ pet, current: 'none', form, flush: 'yes' }, litter);
    assert(r.items.every((i) => i.type !== 'bentonite' && i.type !== 'silica'), `${pet}/${form}: ${r.items.map((i) => i.id)}`);
  }
});
check('подбор наполнителя: бюджет меняет порядок, но не сокращает выдачу', () => {
  for (const pet of PETS) for (const current of CURRENT) {
    const base = { pet, current };
    const cheap = LP.pick({ ...base, budget: 'cheap' }, litter).items;
    const mid = LP.pick({ ...base, budget: 'mid' }, litter).items;
    const any = LP.pick({ ...base, budget: 'any' }, litter).items;
    assert(cheap.length === any.length && mid.length === any.length, `${pet}/${current}: ${cheap.length}/${mid.length}/${any.length}`);
    // Вид не известен: сначала дешёвые виды (бентонит), внутри вида — дешёвые марки.
    assert(cheap[0].type === 'bentonite' && cheap[0].price === 1, `${pet}/${current} подешевле: ${cheap.map((i) => i.id)}`);
    const tp = (i) => litter.types[i.type].price;
    assert(cheap.every((i, k) => k === 0 || tp(cheap[k - 1]) <= tp(i)), `${pet}/${current} подешевле, виды: ${cheap.map(tp)}`);
    assert(tp(mid[0]) === 2 && mid[0].price === 2, `${pet}/${current} средний: ${mid.map((i) => i.id)}`);
  }
  // Вид известен: порядок по цене марки внутри вида.
  const tofu = LP.pick({ pet: 'adult', current: 'tofu', budget: 'cheap' }, litter).items;
  assert(tofu[0].brand === 'murkel' && tofu.every((i, k) => k === 0 || tofu[k - 1].price <= i.price), `тофу подешевле: ${tofu.map((i) => i.brand)}`);
  const tofuMid = LP.pick({ pet: 'adult', current: 'tofu', budget: 'mid' }, litter).items;
  assert(tofuMid[0].price === 2, `тофу средний: ${tofuMid.map((i) => i.brand)}`);
  const wood = LP.pick({ pet: 'adult', current: 'wood', budget: 'cheap' }, litter).items;
  assert(wood[0].brand === 'Сима', `древесный подешевле: ${wood.map((i) => i.brand)}`);
});
check('подбор наполнителя: невозможные ответы — «подберём вручную» и кнопки чата', () => {
  const r = LP.pick({ pet: 'adult', current: 'none', form: 'absorbing', base: 'bentonite', flush: 'yes' }, litter);
  assert(r.items.length === 0 && /подберём вручную/.test(r.empty), `пусто: ${r.items.map((i) => i.id)}`);
  assert(/подберите/.test(LP.message({ pet: 'adult', current: 'none', form: 'absorbing', base: 'bentonite', flush: 'yes' }, r)), 'текст для чата при пустой выдаче');
});
check('подбор наполнителя: знаю свой вид — вид, основа и смыв не учитываются', () => {
  const r = LP.pick({ pet: 'adult', current: 'bentonite', form: 'absorbing', base: 'natural', flush: 'yes' }, litter);
  assert(r.items.length >= 2 && r.items.every((i) => i.type === 'bentonite'), `бентонит: ${r.items.map((i) => i.id)}`);
});
check('подбор наполнителя: «почему» и текст для чата учитывают новые ответы', () => {
  const a = { pet: 'adult', current: 'none', form: 'clumping', base: 'natural', flush: 'yes', budget: 'mid' };
  const r = LP.pick(a, litter);
  assert(/комку/.test(r.why) && /натуральн/.test(r.why) && /унитаз/.test(r.why) && /средние по цене/.test(r.why), `почему: ${r.why}`);
  const m = LP.message(a, r);
  assert(/комкующийся/.test(m) && /натуральный/.test(m) && /смываю в унитаз/.test(m) && /средний бюджет/.test(m), `текст: ${m}`);
  // Ревью #18: «сначала средние» без единого ₽₽ в выдаче — неправда.
  const ab = LP.pick({ pet: 'adult', current: 'unknown', form: 'absorbing', budget: 'mid' }, litter);
  assert(ab.items.some((i) => i.price === 2) || !/средние/.test(ab.why), `впитывающий, средний: ${ab.why} / ${ab.items.map((i) => i.price)}`);
  // Силикагель убран ответами, а не котёнком, — пометки про котёнка нет.
  const kf = LP.pick({ pet: 'kitten', current: 'none', flush: 'yes' }, litter);
  assert(!/силикагел/.test(kf.why), `котёнок, смыв: ${kf.why}`);
  // Один подходящий товар — так и говорим.
  const one = LP.pick({ pet: 'adult', current: 'unknown', form: 'absorbing', base: 'natural' }, litter);
  assert(one.items.length === 1 && /один вариант/.test(one.why), `впитывающий натуральный: ${one.items.map((i) => i.id)} / ${one.why}`);
  // Кукуруза только Benek, цена одна: бюджет порядок не меняет, и «почему» не должно говорить «сначала подешевле».
  const t = LP.pick({ pet: 'adult', current: 'corn', budget: 'cheap' }, litter);
  assert(!/по цене|дешевле/.test(t.why), `кукуруза, подешевле: ${t.why}`);
});

// --- 7. Устраивает или сменить, причины смены (#19) ---
const ids = (r) => r.items.map((i) => i.id);
const change = (current, reasons, more = {}) => LP.pick({ pet: 'adult', current, keep: 'change', reasons, ...more }, litter);
check('наполнители: признак «с углём» ставит сборка по словам уголь / угол / carbon', () => {
  const carbon = litter.items.filter((i) => (i.tags || []).includes('carbon')).map((i) => i.id).sort();
  assert(carbon.join() === ['cat-step-carbon-power', 'cat-step-carbon-power-plus', 'cat-step-compact-white-carbon', 'cat-step-s-aktivirovannym-uglem', 'murkel-ugol'].join(), `с углём: ${carbon}`);
  for (const r of ['smell', 'dust', 'scatter', 'clump', 'heavy', 'price', 'avoids']) assert(litter.reasons && litter.reasons[r] && litter.reasons[r].label, `нет причины ${r}`);
});
const { CARBON } = await import('../tools/build-litter.mjs');
check('наполнители: «с углём» — слова уголь, угол, углём, carbon, но не «треугольный» и «угловой»', () => {
  for (const s of ['с активированным углём', 'с углем', 'бентонитовый «Уголь»', 'угля', 'Carbon Power', 'Сarbon', 'угол']) assert(CARBON.test(s), `не нашёл уголь: ${s}`);
  for (const s of ['треугольный лоток', 'прямоугольный', 'угловой лоток']) assert(!CARBON.test(s), `уголь там, где его нет: ${s}`);
});
check('подбор наполнителя: «устраивает» — только нынешний вид, котёнок и бюджет действуют', () => {
  const r = LP.pick({ pet: 'kitten', current: 'silica', keep: 'yes', form: 'absorbing', base: 'natural' }, litter);
  assert(r.items.length === 1 && r.items[0].brand === 'Elegant Cat', `котёнок/силикагель устраивает: ${ids(r)}`);
  const t = LP.pick({ pet: 'adult', current: 'tofu', keep: 'yes', budget: 'cheap' }, litter);
  assert(t.items.every((i) => i.type === 'tofu') && t.items[0].price === 1, `тофу устраивает: ${ids(t)}`);
});
check('подбор наполнителя: «хочу сменить» убирает нынешний вид, древесный — и Симу, и Pinio', () => {
  for (const t of ['bentonite', 'tofu', 'corn', 'wood', 'silica']) {
    const r = change(t, []);
    assert(r.items.length >= 2 && r.items.every((i) => i.type !== t), `сменить ${t}: ${ids(r)}`);
  }
  // При смене действуют вид, основа и смыв.
  const n = change('bentonite', [], { base: 'natural', flush: 'yes' });
  assert(n.items.every((i) => ['tofu', 'corn', 'wood'].includes(i.type)), `сменить бентонит на натуральный: ${ids(n)}`);
});
check('подбор наполнителя: «пахнет» ставит товары с углём выше силикагеля', () => {
  const r = change('corn', ['smell']);
  const carbon = (i) => (i.tags || []).includes('carbon');
  const lastCarbon = r.items.map(carbon).lastIndexOf(true), firstSilica = r.items.findIndex((i) => i.type === 'silica');
  assert(carbon(r.items[0]) && firstSilica > lastCarbon, `пахнет: ${ids(r)}`);
});
// Владелец 03.12.2026: «Растаскивает» — и Сима, и древесный Benek, и тофу; поднятое причиной занимает места раньше неподнятого другого вида.
check('подбор наполнителя: «растаскивает» — древесный Сима и Benek, тофу; без кукурузы', () => {
  for (const budget of ['any', 'cheap', 'mid']) {
    const r = change('bentonite', ['scatter'], { budget });
    assert(r.items.some((i) => i.id === 'sima-drevesnyy') && r.items.some((i) => i.type === 'wood' && i.brand === 'Benek')
      && r.items.some((i) => i.type === 'tofu'), `растаскивает, ${budget}: ${ids(r)}`);
  }
});
check('подбор наполнителя: подъёмы от нескольких причин складываются', () => {
  // «Пахнет» поднимает уголь, «Дорого» — Симу и бентонит: бентонит с углём получает оба подъёма и выходит первым.
  const r = change('corn', ['smell', 'price']);
  assert(r.items[0].type === 'bentonite' && (r.items[0].tags || []).includes('carbon'), `пахнет + дорого: ${ids(r)}`);
  const one = change('corn', ['price']);
  assert(one.items[0].id === 'sima-drevesnyy', `дорого: ${ids(one)}`);
});
check('подбор наполнителя: причины меняют только порядок, а «не ходит в лоток» — ещё и не порядок', () => {
  const base = change('tofu', []);
  const many = change('tofu', ['smell', 'dust', 'scatter', 'clump', 'heavy', 'price']);
  assert(many.items.length === base.items.length, `причины сократили выдачу: ${ids(many)}`);
  const avoids = change('tofu', ['avoids']);
  assert(ids(avoids).join() === ids(base).join(), `не ходит в лоток поменял порядок: ${ids(avoids)}`);
  assert(avoids.why.includes('Если кошка перестала ходить в лоток внезапно — покажите её ветеринару. Если дело в наполнителе, напишите нам, подберём вместе'), `строка про ветеринара: ${avoids.why}`);
  // Владелец 03.12.2026: предложить дополнительный вариант — второй лоток с новым наполнителем.
  assert(/второй лоток/.test(avoids.why), `совет про второй лоток: ${avoids.why}`);
});
check('подбор наполнителя: текст для чата — «сейчас бентонит, хочу сменить — пахнет, пылит»', () => {
  const a = { pet: 'adult', current: 'bentonite', keep: 'change', reasons: ['smell', 'dust'] };
  const m = LP.message(a, LP.pick(a, litter));
  assert(m.includes('сейчас бентонит, хочу сменить — пахнет, пылит'), `текст: ${m}`);
  const k = { pet: 'adult', current: 'bentonite', keep: 'yes' };
  assert(/сейчас: бентонит, устраивает/.test(LP.message(k, LP.pick(k, litter))), 'устраивает в тексте');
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
