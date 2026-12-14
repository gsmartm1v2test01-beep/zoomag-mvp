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
  const { allergensOf, ambiguousOf } = await import('../tools/build-catalog.mjs');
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
  // «Беззерновой» и «Coat» в названии не злаки (04.12.2026: Natura Wild Rocky Plain, Nature's Protection Red Coat).
  check('злаки: «беззерновой», «grain free» и «Coat» не злаки, овёс и рис — злаки', () => {
    for (const t of ['Беззерновой корм Rocky Plain Sterilaized Cat(Курица)', 'Red Coat с ягненком', 'Skin + Coat', 'Grain Free с уткой', 'корм без зерна'])
      assert(!allergensOf(t).grains, `злаки найдены в «${t}»`);
    for (const t of ['ягнёнок, овёс, рис', 'oatmeal, lamb', 'brown rice', 'беззерновой корм, но кукуруза'])
      assert(allergensOf(t).grains, `злаки не найдены в «${t}»`);
  });
  // «Мясо индейки» — конкретное мясо, а «мясо и субпродукты» — нет (04.12.2026: Natura Wild Tiny, Yukon Lake).
  check('состав: «мясо индейки» понятен, «мясо и субпродукты» — спорно', () => {
    for (const t of ['лосось 42%, дегидратированное мясо индейки 19%, горох', 'мясо ягнёнка, мясо утки'])
      assert(!ambiguousOf(t), `спорно «${t}»: ${ambiguousOf(t)}`);
    for (const t of ['мясо и субпродукты 30%', 'курица, мясо и продукты переработки'])
      assert(ambiguousOf(t), `не спорно «${t}»`);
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

// --- 1б. Подбор корма на вопросах из чата (#13, владелец 04.12.2026) ---
{
  const { pick } = require('../src/picker.js');
  const data = { norms: readJson('shared/norms.json'), catalog: readJson('data/catalog.json'), rules: readJson('data/rules.json') };
  const food = (a) => pick({ features: [], allergies: [], level: 'any', sterilised: null, ...a }, data);
  // Вопрос «Как подобрать по возрасту?»: кормов для пожилых нет среди показанных — так и говорим.
  check('подбор корма: пожилому без корма для пожилых — строка «показываем для взрослых»', () => {
    const NONE = /Кормов для пожилых (кошек|собак) у нас на сайте нет — показываем корма для взрослых/;
    for (const weight of [4, 10, 30]) {
      const dog = food({ species: 'dog', age: 'senior', weight });
      assert(dog.notes.some((n) => /пожилых собак/.test(n) && NONE.test(n)), `собака ${weight} кг: ${dog.notes}`);
    }
    // Стерилизованной кошке Ageing (не для стерилизованных) не показан — строка есть; не стерилизованной показан — нет.
    const sterile = food({ species: 'cat', age: 'senior', weight: 4, sterilised: true });
    assert(sterile.items.every((it) => !it.reasons.some((r) => /пожилых/.test(r))), `стерилизованная: ${sterile.items.map((i) => i.id)}`);
    assert(sterile.notes.some((n) => /пожилых кошек/.test(n)), `стерилизованная: ${sterile.notes}`);
    const intact = food({ species: 'cat', age: 'senior', weight: 4, sterilised: false });
    assert(!intact.notes.some((n) => NONE.test(n)), `не стерилизованная, Ageing показан: ${intact.notes}`);
    assert(!food({ species: 'dog', age: 'adult', weight: 10 }).notes.some((n) => NONE.test(n)), 'строка у взрослой собаки');
  });
  check('подбор корма: у корма для пожилых — с какого возраста, по названию («Ageing 11+» — с 11 лет)', () => {
    const r = food({ species: 'cat', age: 'senior', weight: 4, sterilised: false });
    const ageing = r.items.find((it) => /Ageing 11\+/.test(it.name));
    assert(ageing && ageing.reasons.includes('для пожилых (с 11 лет)'), `Ageing 11+: ${JSON.stringify(ageing && ageing.reasons)}`);
  });
  // Вопрос «Что значат показатели и калорийность?»: нормы показанных кормов заметно разные (больше чем на 20 %) — объясняем почему.
  check('подбор корма: нормы разные больше чем на 20 % — строка про калорийность, близкие — без неё', () => {
    const DIFF = /Норма у кормов разная, потому что разная калорийность/;
    // Середина нормы, как её видит покупатель: «≈ 45 г в день» или «≈ 40–50 г в день».
    const mid = (t) => { const m = /≈ (\d+)(?:–(\d+))? г в день/.exec(t || ''); return m ? (Number(m[1]) + Number(m[2] || m[1])) / 2 : null; };
    const grams = (r) => r.items.map((it) => mid(it.norm.text)).filter(Boolean);
    let seen = { differ: 0, close: 0 };
    for (const species of ['cat', 'dog'])
      for (const weight of species === 'cat' ? [3, 4, 6] : [5, 12, 30])
        for (const sterilised of species === 'cat' ? [true, false] : [null])
          for (const level of ['premium', 'superpremium', 'holistic', 'any']) {
            const r = food({ species, age: 'adult', weight, sterilised, level });
            const g = grams(r);
            const differ = g.length > 1 && Math.max(...g) > Math.min(...g) * 1.2;
            seen[differ ? 'differ' : 'close']++;
            assert(DIFF.test(r.notes.join(' ')) === differ, `${species} ${weight} кг ${level}: нормы ${g}, строки ${r.notes}`);
          }
    assert(seen.differ && seen.close, `проверка не покрыла оба случая: ${JSON.stringify(seen)}`);
  });
  // Вопрос «Как быть при чувствительном пищеварении?» (владелец 04.12.2026): в кормах Go! — и кошачьих, и собачьих — пребиотики,
  // это корма для чувствительного пищеварения.
  check('подбор корма: все корма Go! — для чувствительного пищеварения', () => {
    const go = data.catalog.foods.filter((f) => /^go-/.test(f.id));
    assert(go.length >= 8, `кормов Go! мало: ${go.length}`);
    for (const f of go) assert(f.purpose.includes('sensitive'), `${f.id}: нет sensitive (${f.purpose})`);
    // Skin + Coat остаётся и для кожи и шерсти.
    assert(go.find((f) => /skin-coat/.test(f.id)).purpose.includes('skin-coat'), 'Go! Skin + Coat потерял skin-coat');
  });
  // Стерилизованной кошке с чувствительным пищеварением — «Sterilised» суперпремиум Nature's Protection, Monge, Brit Care,
  // OAKs FARM и Dibaq Sense Sterilized: они и для чувствительного пищеварения (владелец 04.12.2026).
  check('подбор корма: стерилизованной кошке с чувствительным пищеварением — корм и для стерилизованных, и для ЖКТ', () => {
    for (const weight of [3, 4, 6])
      for (const level of ['any', 'superpremium', 'holistic']) {
        const r = food({ species: 'cat', age: 'adult', weight, sterilised: true, features: ['sensitive'], level });
        const both = (it) => it.reasons.includes('для стерилизованных') && it.reasons.includes('для чувствительного пищеварения');
        assert(r.items.length && both(r.items[0]), `кошка ${weight} кг, ${level}: ${r.items.map((it) => `${it.name} [${it.reasons}]`).join(' | ')}`);
      }
  });
  // Вопрос «Можно ли стерилизованным обычный корм?» (владелец 06.12.2026, «помягче»): для стерилизованных и для контроля веса —
  // первыми, обычные — ниже, с порцией на 20 % меньше и объяснением. Склонной к полноте обычные не показываем.
  check('подбор корма: стерилизованной кошке обычный корм — ниже, порция на 20 % меньше', () => {
    const OTHER = /^обычный корм: порция на 20 % меньше/;
    const byId = new Map(data.norms.foods.map((f) => [f.id, f]));
    const calc = require('../shared/calculator.js');
    let others = 0;
    for (const weight of [3, 4, 6])
      for (const level of ['premium', 'superpremium', 'holistic', 'any'])
        for (const features of [[], ['hair'], ['weight']]) {
          const r = food({ species: 'cat', age: 'adult', weight, sterilised: true, features, level });
          const where = `кошка ${weight} кг, ${level}, ${features}: ${r.items.map((it) => it.name).join(' | ')}`;
          const isOther = r.items.map((it) => it.reasons.some((x) => OTHER.test(x)));
          assert(isOther.every((o, i) => !o || isOther.slice(i).every(Boolean)), 'обычный выше корма для стерилизованных: ' + where);
          if (features.includes('weight')) assert(!isOther.some(Boolean), 'склонной к полноте показан обычный: ' + where);
          r.items.forEach((it, i) => {
            assert(isOther[i] === (it.norm.portion === 0.8), 'порция и пояснение расходятся: ' + where);
            if (!isOther[i] || !it.norm.text) return;
            others++;
            // Корм с одной строкой таблицы: норма ровно 0,8 от таблицы производителя.
            const v = byId.get(it.id).variants;
            if (v.length !== 1) return;
            const n = calc.normFor(v[0].points, weight);
            assert(it.norm.text === calc.formatResult({ lo: n.lo * 0.8, hi: n.hi * 0.8 }), `порция не 80 %: ${it.name} ${it.norm.text}; ${where}`);
          });
        }
    assert(others > 0, 'проверка пустая: обычных кормов стерилизованной кошке не показано');
    // Нестерилизованной порцию не трогаем.
    const intact = food({ species: 'cat', age: 'adult', weight: 4, sterilised: false, level: 'holistic' });
    assert(intact.items.every((it) => it.norm.portion === 1 && !it.reasons.some((x) => OTHER.test(x))), 'нестерилизованной уменьшена порция');
  });
  // Вопрос «Можно ли сочетать сухой и влажный?»: норма в подборке — для одного сухого, при смешанном его меньше.
  check('подбор корма: под подборкой — сухой и влажный можно сочетать, сухого тогда меньше нормы', () => {
    assert(/Сухой и влажный можно сочетать — тогда сухого давайте меньше нормы выше/.test(data.rules.texts.wet), `texts.wet: ${data.rules.texts.wet}`);
    assert(/подберём в чате/.test(data.rules.texts.wet), 'texts.wet: нет «подберём в чате»');
    // Вопрос «Нужны ли витамины при полнорационном корме?»: нет, добавки — только по назначению ветеринара.
    assert(/Витамины к полнорационному корму не нужны — он уже сбалансирован; добавки — только если назначил ветеринар./.test(data.rules.texts.wet), 'texts.wet: нет про витамины');
    assert(!/добавлены [^.]*витамин/.test(Object.values(data.rules.explain).join(' ')), 'explain: «добавлены витамины» — будто в других кормах их нет');
  });
  // Вопрос «Самый дорогой = лучший?»: «Чем отличаются» — по строке на каждый показанный класс, теми же словами,
  // что на шаге выбора (владелец 14.12.2026), в конце — «дороже не значит лучше». Один класс в подборке — абзаца нет.
  check('подбор корма: «Чем отличаются» — строка на каждый показанный класс и «дороже не значит лучше»', () => {
    const myth = /^Дороже — не значит лучше для вашего питомца/;
    const all3 = food({ species: 'cat', age: 'adult', weight: 3, sterilised: true });
    assert(new Set(all3.items.map((it) => it.class)).size === 3, 'сценарий: нужны три класса');
    assert(all3.explain.length === 4, `три класса: ${all3.explain.join(' | ')}`);
    const { premium, superpremium, holistic } = data.rules.explain;
    assert(premium === 'Премиум — простой состав: сушёное мясо и злаки.'
      && superpremium === 'Суперпремиум — мясо обычно занимает от трети до половины состава.'
      && holistic === 'Холистик — свежее мясо, овощи и травы, часто без злаков.', `тексты классов: ${JSON.stringify(data.rules.explain)}`);
    assert(all3.explain.slice(0, 3).join('|') === [premium, superpremium, holistic].join('|'), `порядок: ${all3.explain.join(' | ')}`);
    assert(myth.test(all3.explain[3]), `в конце нет «дороже не значит лучше»: ${all3.explain[3]}`);
    // Нужна анкета, где холистика один и добавляется суперпремиум. С 04.12.2026 стерилизованным кошкам
    // холистиков два (Dibaq и Natura Wild Rocky Plain), а с 06.12.2026 при аллергии на курицу добавился
    // «Холистик Премьер» с говядиной, поэтому берём аллергию на рыбу: холистик один (GO! с уткой).
    const hs = food({ species: 'cat', age: 'adult', weight: 3, sterilised: false, features: ['allergy'], allergies: ['fish'], level: 'holistic' });
    assert(hs.explain.length === 3 && hs.explain[0] === superpremium && hs.explain[1] === holistic && myth.test(hs.explain[2]), `холистик+суперпремиум: ${hs.explain.join(' | ')}`);
    const one = food({ species: 'cat', age: 'adult', weight: 3, sterilised: true, level: 'premium' });
    assert(one.explain.length === 0, `один класс — без абзаца: ${one.explain.join(' | ')}`);
  });
  // Вопрос «При аллергии — монобелковые или гипоаллергенные»: Monge Monoprotein видны аллергику с подписью
  // «один источник белка». «Гидролизованный животный белок (печень)» без вида считаем курицей (владелец 04.12.2026).
  check('подбор корма: аллергику — монобелковые Monge, при аллергии на курицу — только без печени неизвестно чьей', () => {
    const mono = (r) => r.items.filter((it) => it.reasons.includes('один источник белка')).map((it) => it.id);
    const liver = (id) => id.startsWith('monge-natural-superpremium') && id.includes('monoprotein');
    const catBeef = food({ species: 'cat', age: 'adult', weight: 4, sterilised: false, features: ['allergy'], allergies: ['beef'] });
    assert(mono(catBeef).length > 0 && catBeef.items[0].reasons.includes('один источник белка'), `кошка, аллергия на говядину: ${catBeef.items.map((it) => it.id).join(', ')}`);
    const catSter = food({ species: 'cat', age: 'adult', weight: 4, sterilised: true, features: ['allergy'], allergies: ['unknown'] });
    assert(mono(catSter).length > 0, `стерилизованная, «не знаем»: ${catSter.items.map((it) => it.id).join(', ')}`);
    const dogBeef = food({ species: 'dog', age: 'adult', weight: 20, features: ['allergy'], allergies: ['beef'] });
    assert(mono(dogBeef).length > 0, `собака, аллергия на говядину: ${dogBeef.items.map((it) => it.id).join(', ')}`);
    const dogChicken = food({ species: 'dog', age: 'adult', weight: 5, features: ['allergy'], allergies: ['chicken'] });
    assert(mono(dogChicken).includes('monge-dog-monoprotein-mini-s-lososem'), `собака 5 кг, курица: нет Mini с лососем: ${dogChicken.items.map((it) => it.id).join(', ')}`);
    for (const species of ['cat', 'dog']) for (const level of ['any', 'premium', 'superpremium', 'holistic']) {
      const r = food({ species, age: 'adult', weight: species === 'cat' ? 4 : 20, features: ['allergy'], allergies: ['chicken'], level });
      assert(!r.items.some((it) => liver(it.id)), `${species} ${level}, аллергия на курицу: показан Monge с печенью`);
    }
  });
  // Вопрос «Как учесть размер / породу»: корм под размер собаки — выше кормов для всех пород; глюкозамин или хондроитин
  // в составе — признак joints, его подпись и подъём — собакам от 25 кг и пожилым (владелец 04.12.2026).
  check('подбор корма: корм под размер собаки — первым, хондропротекторы — крупным и пожилым', () => {
    const JOINTS = 'с глюкозамином и хондроитином для суставов';
    const joints = data.catalog.foods.filter((f) => f.tags.includes('joints')).map((f) => f.id);
    for (const id of ['dibaq-wild-dlya-sobak-s-oleninoy', 'monge-dog-monoprotein-mini-s-lososem', 'monge-natural-superpremium-all-breeds-adult-monoprotein-s-yagnenkom-risom-i-kartofelem'])
      assert(joints.includes(id), `нет признака joints: ${id}`);
    const big = food({ species: 'dog', age: 'adult', weight: 35, level: 'holistic' });
    assert(big.items[0].id === 'almo-nature-dlya-sobak-krupnyh-porod-s-yagnenkom', `35 кг, холистик: первым ${big.items[0].id}`);
    assert(big.items[1].reasons.includes(JOINTS), `35 кг, холистик: вторым не корм для суставов: ${big.items.map((it) => `${it.id} [${it.reasons}]`).join(' | ')}`);
    for (const level of ['any', 'premium', 'superpremium', 'holistic']) {
      const small = food({ species: 'dog', age: 'adult', weight: 3, level });
      assert(small.items[0].reasons.includes('для мелких пород'), `3 кг, ${level}: первым не корм для мелких: ${small.items[0].id}`);
      assert(!small.items.some((it) => it.reasons.includes(JOINTS)), `3 кг, ${level}: подпись про суставы у мелкой взрослой собаки`);
    }
    const mid = food({ species: 'dog', age: 'adult', weight: 15, level: 'superpremium' });
    assert(!mid.items.some((it) => it.reasons.includes(JOINTS)), '15 кг: подпись про суставы у средней взрослой собаки');
    const old = food({ species: 'dog', age: 'senior', weight: 15, level: 'superpremium' });
    assert(old.items[0].reasons.includes('для средних пород') && old.items[1].reasons.includes(JOINTS), `пожилая 15 кг: не «размер, потом суставы»: ${old.items.map((it) => it.id).join(', ')}`);
    const bigSuper = food({ species: 'dog', age: 'adult', weight: 35, level: 'superpremium' });
    assert(bigSuper.items[0].reasons.includes(JOINTS), `35 кг, суперпремиум: первым не корм для суставов: ${bigSuper.items.map((it) => it.id).join(', ')}`);
  });
  // Вопрос «Чем кормить кошку: как правильно и сколько раз в день?»: строка о приёмах и воде — своя у кошки и собаки,
  // первой под подборкой, перед строкой о влажном (владелец 04.12.2026).
  check('подбор корма: под подборкой — сколько раз в день кормить и вода', () => {
    const m = data.rules.texts.meals || {};
    assert(/на 2–4 приёма/.test(m.cat || '') && /не досыпать сверх неё/.test(m.cat) && /Свежая вода/.test(m.cat), `texts.meals.cat: ${m.cat}`);
    assert(/на 2 приёма, утром и вечером/.test(m.dog || '') && /Свежая вода/.test(m.dog), `texts.meals.dog: ${m.dog}`);
    const app = readFileSync(join(root, 'src/app.js'), 'utf8');
    const show = app.slice(app.indexOf('function showResult'), app.indexOf('function backToStart'));
    const meals = show.indexOf('texts.meals[a.species]');
    assert(meals > show.indexOf('result.append(ol)') && meals < show.indexOf('res.fewData') && meals < show.indexOf('res.explain.length'),
      'строка о приёмах не первой под списком кормов (до «мало данных» и «Чем отличаются»)');
  });
  // Вопрос «Про классы»: деление условное — подсказка на шаге выбора класса, до подборки (владелец 04.12.2026).
  check('подбор корма: на шаге «Какой уровень корма?» — деление на классы условное', () => {
    const page = readFileSync(join(root, 'index.html'), 'utf8');
    const step = page.slice(page.indexOf('data-step="level"'), page.indexOf('</fieldset>', page.indexOf('data-step="level"')));
    assert(step.includes('<p class="muted">Деление на классы условное: важнее состав и то, подходит ли корм вашему питомцу. Не знаете — выберите «покажите разные».</p>'), 'нет подсказки про условное деление');
    assert(step.indexOf('</legend>') < step.indexOf('Деление на классы') && step.indexOf('Деление на классы') < step.indexOf('class="options"'), 'подсказка не между заголовком и вариантами');
  });
  // Чем отличаются классы, человек видит до выбора: строка под каждым вариантом (владелец 14.12.2026).
  // Без процентов: официальных границ нет, свежее и сушёное мясо в составах напрямую не сравнить.
  check('подбор корма: под каждым классом на шаге выбора — одна строка, чем он отличается', () => {
    const page = readFileSync(join(root, 'index.html'), 'utf8');
    const step = page.slice(page.indexOf('data-step="level"'), page.indexOf('</fieldset>', page.indexOf('data-step="level"')));
    for (const [value, name, text] of [
      ['premium', 'Премиум', 'простой состав: сушёное мясо и злаки'],
      ['superpremium', 'Суперпремиум', 'мясо — обычно от трети до половины состава'],
      ['holistic', 'Холистик', 'свежее мясо, овощи и травы, часто без злаков'],
    ]) assert(step.includes(`value="${value}"><span>${name}<small>${text}</small></span></label>`), `нет пояснения: ${name}`);
  });
  // Вопрос «Что читать в списке ингредиентов?»: общая строка под подборкой, корма не меняются (владелец 04.12.2026).
  check('подбор корма: под подборкой — как читать состав', () => {
    const t = data.rules.texts.composition || '';
    for (const w of ['по убыванию веса', 'первым стоит конкретное мясо или рыба', '«продукты животного происхождения»'])
      assert(t.includes(w), `texts.composition без «${w}»: ${t}`);
    const app = readFileSync(join(root, 'src/app.js'), 'utf8');
    const show = app.slice(app.indexOf('function showResult'), app.indexOf('function backToStart'));
    assert(/texts\.switching[\s\S]*texts\.composition[\s\S]*sendBlock\(/.test(show), 'строка о составе не выводится после строки о переходе и до кнопок чата');
  });
  // Вопрос «Как понять, что корм подходит?»: как переводить и на что смотреть; при тревожных признаках — к ветеринару.
  check('подбор корма: под подборкой — как перейти на корм и понять, что он подошёл', () => {
    const t = data.rules.texts.switching || '';
    for (const w of ['7–10 дней', 'подмешивая', 'стул', 'зуд', '3–4 недели', 'к ветеринару'])
      assert(t.includes(w), `texts.switching без «${w}»: ${t}`);
    // Вопрос «Можно ли смешивать корма разных производителей?»: два сухих разных марок постоянно — нет.
    assert(/Постоянно смешивать два сухих корма разных марок не нужно/.test(t), `texts.switching: нет про смешивание двух сухих: ${t}`);
    const app = readFileSync(join(root, 'src/app.js'), 'utf8');
    const show = app.slice(app.indexOf('function showResult'), app.indexOf('function backToStart'));
    assert(/texts\.wet[\s\S]*texts\.switching[\s\S]*sendBlock\(/.test(show), 'строка о переходе не выводится после строки о влажном и до кнопок чата');
  });
}

check('в конце подборки: кнопка «На главную», под ней анкета заново', () => {
  for (const file of ['src/app.js', 'src/litter-app.js', 'src/vet-app.js']) {
    const app = readFileSync(join(root, file), 'utf8');
    const end = app.slice(app.indexOf('function backToStart'), app.indexOf('const wizard = initWizard'));
    assert(end.includes('https://gsmartm1v2test01-beep.github.io/zoomag-landing/'), file + ': в конце нет ссылки на главную');
    assert(end.includes('box.append(home, b)'), file + ': кнопка главной не над анкетой заново');
  }
});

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
check('на всех страницах подбора есть ссылка на главную над заголовком', () => {
  for (const page of ['index.html', 'litter.html', 'vet.html']) {
    const html = readFileSync(new URL('../' + page, import.meta.url), 'utf8');
    const link = html.indexOf('<a href="https://gsmartm1v2test01-beep.github.io/zoomag-landing/">← На главную</a>');
    assert(link > 0 && link < html.indexOf('<h1'), page + ': нет ссылки на главную');
  }
});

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
    // Котёнку — сначала натуральные (владелец 04.12.2026), бюджет — среди них.
    if (pet === 'kitten') assert(litter.types[cheap[0].type].natural || cheap[0].id === 'cat-step-dlya-kotyat', `${pet}/${current} подешевле: ${cheap.map((i) => i.id)}`);
    else assert(cheap[0].type === 'bentonite' && cheap[0].price === 1, `${pet}/${current} подешевле: ${cheap.map((i) => i.id)}`);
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
// Тикет #21, вопрос из чата «Какой наполнитель лучше, если в квартире несколько котов?» (владелец 04.12.2026).
check('подбор наполнителя: «Кошек несколько» — сначала с углём, потом бентонит; продавец видит', () => {
  const r = LP.pick({ pet: 'adult', current: 'unknown', form: 'any', base: 'any', flush: 'no', budget: 'any', wants: ['many'] }, litter);
  assert((r.items[0].tags || []).includes('carbon'), `первым не уголь: ${ids(r)}`);
  const a = { pet: 'adult', current: 'unknown', form: 'any', base: 'any', flush: 'no', budget: 'any', wants: ['many'] };
  assert(/важно: кошек несколько/.test(LP.message(a, LP.pick(a, litter))), 'нет «кошек несколько» в тексте для чата');
  const c = { pet: 'adult', current: 'tofu', keep: 'change', reasons: ['many'] };
  assert(/хочу сменить — не справляется с несколькими кошками/.test(LP.message(c, LP.pick(c, litter))), 'нет причины в тексте для чата');
});
// Тикет #21, вопрос из чата «Какой наполнитель безопаснее для котёнка?» (владелец 04.12.2026):
// котёнку сначала натуральные, среди них — без запаха; бентонит не убираем, только опускаем.
check('наполнители: признак «без запаха» ставит сборка по названию', () => {
  const got = litter.items.filter((i) => (i.tags || []).includes('unscented')).map((i) => i.id).sort();
  const want = ['benek-bez-zapakha', 'benek-compact-natural', 'benek-corn-cat-natural-ultra-bez-zapakha', 'benek-naturalny', 'benek-naturalnyy',
    'benek-standard-naturalny', 'cat-step-arctic-blue-bez-zapakha', 'cat-step-grey-original', 'cat-step-tofu-original-bez-otdushek',
    'elegant-cat-zvezdnyy-pesok-bez-zapakha', 'for-cats-s-bez-zapakha', 'for-cats-tofu-natural-bez-zapakha', 'murkel-neytralnyy-bentonite',
    'murkel-neytralnyy-silica', 'murkel-tofu-neytralnyy', 'ro-cat-bez-zapakha',
    'sima-drevesnyy'].sort(); // Сима без запаха — со слов владельца 04.12.2026, в названии этого нет
  assert(got.join() === want.join(), `без запаха: лишние ${got.filter((x) => !want.includes(x))}, нет ${want.filter((x) => !got.includes(x))}`);
});
check('подбор наполнителя: котёнку без нынешнего вида — сначала натуральные без запаха, и строка почему', () => {
  const natural = (it) => litter.types[it.type].natural || it.id === 'cat-step-dlya-kotyat';
  for (const current of ['none', 'unknown']) for (const budget of ['any', 'cheap', 'mid']) {
    const r = LP.pick({ pet: 'kitten', current, form: 'any', base: 'any', flush: 'no', budget }, litter);
    assert(r.items.every(natural), `${current}/${budget}: не только натуральные: ${ids(r)}`);
    assert(r.items.filter((it) => it.id !== 'cat-step-dlya-kotyat').every((it) => it.tags.includes('unscented')), `${current}/${budget}: есть с запахом: ${ids(r)}`);
    assert(r.why.includes('натуральные без ароматов'), `${current}/${budget}: нет строки про котёнка: ${r.why}`);
  }
  // Cat Step «для котят» сделан для котят — владелец 04.12.2026: поднимаем, котёнку он в подборке.
  for (const budget of ['any', 'cheap', 'mid']) {
    const r = LP.pick({ pet: 'kitten', current: 'none', form: 'any', base: 'any', flush: 'no', budget }, litter);
    assert(ids(r).includes('cat-step-dlya-kotyat'), `${budget}: нет Cat Step для котят: ${ids(r)}`);
  }
  // Подешевле — Сима (₽, без запаха) котёнку в подборке.
  const cheapK = LP.pick({ pet: 'kitten', current: 'none', form: 'any', base: 'any', flush: 'no', budget: 'cheap' }, litter);
  assert(ids(cheapK).includes('sima-drevesnyy'), `котёнок подешевле, нет Симы: ${ids(cheapK)}`);
  // «Только бентонит» котёнку — бентонит остаётся, первым Cat Step для котят.
  const bent = LP.pick({ pet: 'kitten', current: 'none', form: 'any', base: 'bentonite', budget: 'any' }, litter);
  assert(bent.items.length && bent.items.every((it) => it.type === 'bentonite') && bent.items[0].id === 'cat-step-dlya-kotyat', `котёнок, бентонит: ${ids(bent)}`);
  // Котёнок уже на своём виде и тот устраивает — ничего не меняем; взрослой кошке — тоже без изменений.
  const keep = (pet) => ids(LP.pick({ pet, current: 'bentonite', keep: 'yes' }, litter)).join();
  assert(keep('kitten') === keep('adult'), `котёнку на бентоните поменяли выдачу: ${keep('kitten')}`);
  const adult = LP.pick({ pet: 'adult', current: 'unknown', form: 'any', base: 'any', flush: 'no', budget: 'any' }, litter);
  assert(!adult.why.includes('Котёнку'), 'строка про котёнка у взрослой кошки');
});
// Ревью #21: строки котёнку говорят только про то, что правда показали.
check('подбор наполнителя: котёнку — строка про натуральные и про Cat Step «для котят», только если они показаны', () => {
  const NATURAL = /натуральные без ароматов/;
  const FOR_KITTENS = /Cat Step «для котят»/;
  const kit = (more) => LP.pick({ pet: 'kitten', current: 'unknown', form: 'any', base: 'any', flush: 'no', budget: 'any', ...more }, litter);
  // Только бентонит: натуральных нет — про них молчим, Cat Step для котят показан — про него говорим.
  const bent = kit({ base: 'bentonite' });
  assert(!NATURAL.test(bent.why) && FOR_KITTENS.test(bent.why), `бентонит: ${bent.why}`);
  // Натуральный и смываемый: Cat Step для котят (бентонит) не показан — про него молчим.
  const flush = kit({ base: 'natural', flush: 'yes' });
  assert(NATURAL.test(flush.why) && !FOR_KITTENS.test(flush.why), `натуральный: ${flush.why}`);
  // Котёнок меняет бентонит: правило котёнка действует (выбирает новый), но бентонита и Cat Step для котят нет.
  const change = LP.pick({ pet: 'kitten', current: 'bentonite', keep: 'change', reasons: ['smell'], form: 'any', base: 'any', flush: 'no', budget: 'any' }, litter);
  assert(change.items.every((it) => it.type !== 'bentonite') && litter.types[change.items[0].type].natural, `меняет бентонит: ${ids(change)}`);
  assert(NATURAL.test(change.why) && !FOR_KITTENS.test(change.why), `меняет бентонит: ${change.why}`);
  // Котёнку силикагель не предлагаем — так и говорим, даже рядом со строкой про натуральные.
  assert(/кроме мелкого «Звёздного песка»/.test(kit({}).why), `нет строки про силикагель: ${kit({}).why}`);
  // «Чтобы не пахло» у котёнка: подъёмы складываются — первым тофу с углём, Cat Step для котят выше угольного бентонита.
  const smell = ids(kit({ wants: ['smell'] }));
  assert(smell[0] === 'cat-step-s-aktivirovannym-uglem' && smell[1] === 'cat-step-dlya-kotyat', `котёнок, не пахло: ${smell}`);
});
// Тикет #21, вопрос из чата «Что лучше контролирует запах?» (владелец 04.12.2026): кто не знает свой наполнитель
// или ещё без лотка, отмечает «Что для вас важнее?» — те же причины и те же подъёмы, что у «Хочу сменить».
const fresh = (wants, more = {}) => LP.pick({ pet: 'adult', current: 'unknown', form: 'any', base: 'any', flush: 'no', budget: 'any', wants, ...more }, litter);
check('подбор наполнителя: «важнее — чтобы не пахло» без нынешнего вида — сначала с углём, потом силикагель', () => {
  for (const current of ['unknown', 'none']) {
    const r = fresh(['smell'], { current });
    assert((r.items[0].tags || []).includes('carbon'), `${current}: первым не уголь: ${ids(r)}`);
    const firstSilica = r.items.findIndex((it) => it.type === 'silica');
    const lastCarbon = r.items.map((it) => (it.tags || []).includes('carbon')).lastIndexOf(true);
    assert(firstSilica < 0 || lastCarbon < firstSilica, `${current}: силикагель выше угля: ${ids(r)}`);
    assert(/важнее/.test(r.why), `${current}: «почему» не говорит про важное: ${r.why}`);
  }
});
check('подбор наполнителя: «Что для вас важнее?» — без «не ходит в лоток»; пропуск ничего не меняет; в тексте для чата', () => {
  assert(!litter.reasons.avoids.want, '«не ходит в лоток» не должна быть в «Что для вас важнее?»');
  for (const r of ['smell', 'dust', 'scatter', 'clump', 'heavy', 'price']) assert(litter.reasons[r].want, `у ${r} нет want`);
  assert(ids(fresh([])).join() === ids(fresh(undefined)).join(), 'пустой выбор поменял выдачу');
  assert(ids(fresh(['avoids'])).join() === ids(fresh([])).join(), '«не ходит в лоток» как важное поменял выдачу');
  const light = fresh(['heavy']);
  assert(!['bentonite'].includes(light.items[0].type), `«лёгкий» — первым бентонит: ${ids(light)}`);
  const a = { pet: 'adult', current: 'unknown', form: 'any', base: 'any', flush: 'no', budget: 'any', wants: ['smell', 'heavy'] };
  assert(/важно: чтобы не пахло, лёгкий/.test(LP.message(a, LP.pick(a, litter))), `текст для чата: ${LP.message(a, LP.pick(a, litter))}`);
  // При известном виде «важнее» не учитывается: там свои «устраивает» и «что не подошло».
  const keep = LP.pick({ pet: 'adult', current: 'tofu', keep: 'yes', wants: ['smell'] }, litter);
  assert(ids(keep).join() === ids(LP.pick({ pet: 'adult', current: 'tofu', keep: 'yes' }, litter)).join(), '«важнее» сработало при известном виде');
  // «Лёгкий» при основе «бентонит» поднять нечего — «почему» так и говорит, а не молчит.
  const nothing = fresh(['heavy'], { base: 'bentonite' });
  assert(/«лёгкий» .*ничего не нашлось/.test(nothing.why) && !/Сначала то, что для вас важнее/.test(nothing.why), `лёгкий + бентонит: ${nothing.why}`);
});
// Тикет #21, вопрос из чата «Какой тип выбрать?» (владелец 04.12.2026): под подборкой — чем отличаются показанные виды.
check('подбор наполнителя: «Чем отличаются» — по фразе на каждый показанный вид; один вид — строки нет', () => {
  const r = LP.pick({ pet: 'adult', current: 'unknown', form: 'any', base: 'any', flush: 'no', budget: 'any' }, litter);
  assert(r.types.length > 1, `ожидались разные виды: ${r.types}`);
  assert(r.explain.length === r.types.length, `строк ${r.explain.length}, видов ${r.types.length}`);
  r.types.forEach((t, i) => assert(r.explain[i].startsWith(t + ' — '), `строка ${i}: ${r.explain[i]}`));
  assert(r.explain.some((s) => s === 'бентонит — самый недорогой, хорошо комкуется, но тяжёлый и в унитаз нельзя; слой 5–7 см, тоньше — комки прилипают ко дну'), `текст бентонита: ${r.explain}`);
  const one = LP.pick({ pet: 'adult', current: 'tofu', keep: 'yes' }, litter);
  assert(one.explain.length === 0, `один вид, а есть «чем отличаются»: ${one.explain}`);
});
// Тикет #21, вопрос из чата «Как перевести на другой наполнитель?» (владелец 04.12.2026):
// совет про второй лоток — всем, кто меняет наполнитель, по любой причине, и один раз.
check('подбор наполнителя: «хочу сменить» — совет, как перевести, один раз; без смены совета нет', () => {
  // «Можно ли смешивать?» — владелец 04.12.2026: не смешивать.
  const ADVICE = 'Как перевести: поставьте рядом второй лоток с новым наполнителем и не убирайте сразу старый — кошка выберет сама. Старый и новый не смешивайте.';
  for (const rs of [['smell'], ['price'], ['avoids'], ['smell', 'avoids']]) {
    const r = change('bentonite', rs);
    assert(r.why.split(ADVICE).length === 2, `${rs}: совет «как перевести» не ровно один раз: ${r.why}`);
    assert((r.why.match(/второй лоток/g) || []).length === 1, `${rs}: второй лоток повторяется: ${r.why}`);
  }
  for (const a of [{ pet: 'adult', current: 'bentonite', keep: 'yes' }, { pet: 'adult', current: 'unknown' }, { pet: 'kitten', current: 'none' }]) {
    assert(!LP.pick(a, litter).why.includes('второй лоток'), `без смены есть совет: ${JSON.stringify(a)}`);
  }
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

// --- 6. Лечебные корма по назначению ветеринара (владелец 06.12.2026): data/vet.json и src/vet-picker.js ---
{
  const vet = readJson('data/vet.json');
  const owner = readJson('data/owner/vet-foods.json');
  const VP = require('../src/vet-picker.js');
  const { buildVet, packGrams, LOOKS_VET } = await import('../tools/build-vet.mjs');
  check('лечебные корма: собраны из списка владельца, направления и виды известны', () => {
    assert(vet.foods.length >= 15, 'лечебных кормов мало: ' + vet.foods.length + ' — node tools/build-vet.mjs <xlsx>');
    assert(new Set(vet.foods.map((f) => f.id)).size === vet.foods.length, 'id повторяются');
    for (const f of vet.foods) {
      assert(vet.areas[f.area] && (f.species === 'cat' || f.species === 'dog'), f.id);
      assert(owner.foods.some((o) => o.brand === f.brand && o.name === f.name && o.area === f.area), 'не из списка владельца: ' + f.id);
      assert(!('norm' in f), 'норм пока нет — ждём фото упаковок: ' + f.id);
    }
    // Обычные корма «для чувствительных» — не лечебные.
    assert(!vet.foods.some((f) => /^Dibaq/.test(f.brand) || (f.brand === 'Monge' && /^Dog Hypoallergenic/.test(f.name))), 'обычный корм среди лечебных');
  });
  check('лечебные корма: сборка падает на незаписанной лечебной карточке и объединяет карточки одного корма', () => {
    const row = (name) => [null, null, null, 'Сухой корм ' + name, 'Корм сухой', 'Monge', ''];
    const mini = { areas: { liver: 'Печень' }, notVet: [], foods: [{ brand: 'Monge', name: 'VetSolution Hepatic', species: 'cat', area: 'liver',
      wb: ['MONGE|для кошек при заболеваниях печени', 'MONGE|для кошек, при заболеваниях печени'] }] };
    const r = buildVet([row('для кошек при заболеваниях печени, 1,5 кг'), row('для кошек, при заболеваниях печени, 400 г')], mini);
    assert(r.foods.length === 1 && r.foods[0].packs.join() === '400 г,1,5 кг', 'две карточки — один корм с двумя фасовками: ' + JSON.stringify(r.foods));
    let threw = false;
    try { buildVet([row('VetSolution Cat Renal, 1,5 кг')], mini); } catch (e) { threw = /нет в data\/owner\/vet-foods\.json/.test(e.message); }
    assert(threw, 'новая лечебная карточка должна остановить сборку');
    assert(packGrams('Сухой корм X, 7.5кг.') === 7500 && packGrams('Сухой корм X, 350 гр.') === 350, 'фасовки');
    assert(LOOKS_VET.test('Urinary S/O') && LOOKS_VET.test('при почечной недостаточности'), 'признаки лечебного');
  });
  check('лечебные корма: показываем все корма вида и направления, ничего не советуем', () => {
    const cat = VP.vetPick({ species: 'cat', area: 'urinary' }, vet);
    const names = cat.items.map((it) => it.brand + ' ' + it.name);
    for (const n of ['Royal Canin Urinary S/O', 'Monge VetSolution Urinary Oxalate', 'Monge VetSolution Urinary Struvite'])
      assert(names.includes(n), 'нет ' + n + ': ' + names.join(' | '));
    assert(cat.items.length === vet.foods.filter((f) => f.species === 'cat' && f.area === 'urinary').length, 'показаны не все');
    assert(cat.items.every((it) => !('reasons' in it)), 'у лечебных нет «почему подходит»');
    assert(/назвал ветеринар/.test(cat.texts.choose) && /не взаимозаменяемы/.test(cat.texts.choose), 'текст «берите назначенный»');
    assert(/если он не назначил порцию/i.test(cat.texts.norm), 'пометка про порцию ветеринара');
    // Направления — только с кормами для вида: у собак нет почек, есть аллергия и диабет.
    assert(VP.vetAreas('dog', vet).join() === 'allergy,diabetes', 'направления собак: ' + VP.vetAreas('dog', vet));
    assert(VP.vetAreas('cat', vet).includes('renal') && !VP.vetAreas('cat', vet).includes('diabetes'), 'направления кошек');
    const other = VP.vetPick({ species: 'dog', area: 'other' }, vet);
    assert(other.items.length === 0 && /другое/.test(VP.vetSummary({ species: 'dog', area: 'other' }, vet)), '«Другое» — без кормов');
    assert(VP.vetSummary({ species: 'cat', area: 'gi' }, vet) === 'Кошка. Назначение ветеринара: желудок и кишечник (ЖКТ).', VP.vetSummary({ species: 'cat', area: 'gi' }, vet));
    const msg = VP.vetMessage({ species: 'cat', area: 'renal' }, VP.vetPick({ species: 'cat', area: 'renal' }, vet), vet);
    assert(/Ветеринар назначил:/.test(msg) && /Royal Canin Renal/.test(msg) && /наличие и цену/.test(msg), msg);
  });
  check('лечебные корма: ссылки из подбора корма — на старте и при симптомах', () => {
    const page = builtNow('index.html');
    const markup = page.slice(page.indexOf('<div id="app"'), page.indexOf('<form id="quiz"'));
    assert(markup.includes('href="vet.html"'), 'нет ссылки на vet.html на старте');
    const app = readFileSync(join(root, 'src/app.js'), 'utf8');
    assert(/res\.reason === 'symptoms' \? \[crossLink\(doc, 'vet\.html'/.test(app), 'нет ссылки при симптомах');
    assert(/crossLink\(doc, 'index\.html'/.test(readFileSync(join(root, 'src/vet-app.js'), 'utf8')), 'со страницы лечебных нет ссылки на подбор корма');
  });
}

{
  const { buildYoung } = await import('../tools/build-young.mjs');
  const wb = (art, brand, name, desc = 'Состав: ягнёнок, картофель, горох. Аналитический состав: белок') => ['', '', art, name, 'Корм сухой', brand, desc];
  const rows = [
    wb('1', 'A', 'Сухой корм для щенков крупных пород с ягнёнком, 2 кг'),
    wb('2', 'A', 'Сухой корм Puppy All Breeds с ягнёнком, 2 кг'),
    wb('3', 'A', 'Сухой корм для щенков с ягнёнком, 2 кг'),
    wb('4', 'A', 'Сухой корм для кoтят с ягнёнком, 2 кг'),
    wb('5', 'A', 'Корм для молодых кроликов Cuni Junior'),
    wb('6', 'A', 'Плющеный горох для грызунов'),
  ];
  const cls = [['', 'A', 'Суперпремиум', 'Сухой', '1']];
  const none = { overrides: {}, outOfStock: [] };
  check('малыши: вид, размер, класс; кролики не попадают', () => {
    const { foods } = buildYoung(rows, cls, none);
    assert(foods.length === 4, `кормов ${foods.length}`);
    const by = (s) => foods.find((f) => f.name.includes(s));
    assert(String(by('крупных').sizes) === 'large' && by('крупных').class === 'superpremium', 'крупные');
    assert(String(by('All Breeds').sizes) === 'mini,medium,large', 'все породы');
    assert(by('для щенков с').sizes === null && by('для щенков с').class === null, 'неясный размер');
    assert(by('тят').species === 'cat' && by('тят').sizes === null, 'котёнок с латинской o');
  });
  check('малыши: правки владельца — исключение, наличие, опечатка в id', () => {
    const [a, b] = buildYoung(rows, cls, none).foods;
    const { foods } = buildYoung(rows, cls, { overrides: { [a.id]: { exclude: true } }, outOfStock: [b.id] });
    assert(!foods.some((f) => f.id === a.id), 'exclude');
    assert(foods.find((f) => f.id === b.id).inStock === false, 'out-of-stock');
    let threw = false;
    try { buildYoung(rows, cls, { overrides: { 'young-net-takogo': {} }, outOfStock: [] }); } catch { threw = true; }
    assert(threw, 'неизвестный id не уронил сборку');
  });
}

check('малыши: размер, класс, аллергия, лишние ответы, пусто, симптомы', () => {
  const { pickYoung, youngMessage } = require('../src/young-picker.js');
  const al = (o = {}) => ({ chicken: false, beef: false, fish: false, grains: false, ...o });
  const f = (id, sizes, extra = {}) => ({ id, brand: 'B', name: id, species: 'dog', class: 'premium', sizes, allergens: al(), chickenFat: false, compositionParsed: true, inStock: true, ...extra });
  const data = { rules: readJson('data/rules.json'), young: { foods: [
    f('large', ['large']), f('all', ['mini', 'medium', 'large']), f('unclear', null), f('mini', ['mini']),
    f('chick', ['large'], { allergens: al({ chicken: true }) }), f('raw', ['large'], { compositionParsed: false }),
    f('gone', ['large'], { inStock: false }),
  ] } };
  const ids = (a) => pickYoung({ species: 'dog', features: [], allergies: [], level: 'any', ...a }, data).groups.flatMap((g) => g.items.map((i) => i.id)).join(',');
  assert(ids({ adultSize: 'large' }) === 'all,chick,large,raw', ids({ adultSize: 'large' }));
  assert(ids({ adultSize: 'unknown' }) === 'all', ids({ adultSize: 'unknown' }));
  assert(ids({ adultSize: 'mini' }) === 'all,mini,unclear', ids({ adultSize: 'mini' }));
  assert(ids({ adultSize: 'large', features: ['allergy'], allergies: ['chicken'] }) === 'all,large', 'аллергия');
  assert(ids({ adultSize: 'large', features: ['allergy'], allergies: ['unknown'] }) === 'all,chick,large', 'не знаем на что');
  assert(ids({ adultSize: 'large', features: ['weight', 'sensitive'], weight: 30 }) === 'all,chick,large,raw', 'лишние ответы');
  const empty = pickYoung({ species: 'dog', adultSize: 'large', features: [], level: 'holistic' }, data);
  assert(empty.count === 0 && empty.fewData === data.rules.texts.fewData, 'пусто');
  assert(pickYoung({ species: 'dog', features: ['symptoms'] }, data).reason === 'symptoms', 'симптомы');
  const a = { species: 'dog', adultSize: 'large', features: [], allergies: [], level: 'any' };
  const msg = youngMessage(a, pickYoung(a, data));
  assert(msg.includes('Щенок') && msg.includes('B all') && msg.endsWith('Подскажите наличие и цену.'), msg);
  const many = { kind: 'young', count: 11, groups: [{ brand: 'B', items: Array.from({ length: 11 }, (_, i) => ({ id: 'x' + i, name: 'x' + i })) }] };
  assert(!youngMessage(a, many).includes('x10') && youngMessage(a, many).includes('11'), 'длинный список не перечисляем');
});

check('малыши: на странице есть шаг размера, данные и ветка анкеты', () => {
  const page = builtNow('index.html');
  assert(page.includes('data-step="size"') && page.includes('id="young-data"'), 'нет шага или данных');
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  assert(/pickYoung\(/.test(app), 'анкета не зовёт pickYoung');
  assert(!/name === 'age' && a\.age === 'young'/.test(app), 'анкета всё ещё обрывается на возрасте');
});

{
  const { buildYoung } = await import('../tools/build-young.mjs');
  const row = (art, name) => ['', '', art, name, 'Корм сухой', 'A', ''];
  check('малыши: Babydog — щенячий корм', () => {
    const { foods } = buildYoung([row('1', 'Сухой корм Mini Starter Mother & Babydog, 1кг.')], [], { overrides: {}, outOfStock: [] });
    assert(foods.length === 1 && foods[0].species === 'dog' && String(foods[0].sizes) === 'mini', JSON.stringify(foods));
  });
  check('малыши: в таблице сверки видны правки и исключённые корма', () => {
    const rows = [row('1', 'Сухой корм для щенков раз'), row('2', 'Сухой корм для щенков два')];
    const [a, b] = buildYoung(rows, [], { overrides: {}, outOfStock: [] }).foods;
    const { foods, review } = buildYoung(rows, [], { overrides: { [a.id]: { exclude: true, note: 'не щенячий' }, [b.id]: { sizes: ['large'], note: 'из описания' } }, outOfStock: [] });
    assert(foods.length === 1, 'exclude в данных');
    const of = (id) => review.find((r) => r.food.id === id);
    assert(of(a.id) && of(a.id).status === 'исключено' && of(a.id).edit === 'не щенячий', 'исключённого нет в таблице');
    assert(of(b.id).edit === 'sizes: из описания', 'правка не видна: ' + of(b.id).edit);
  });
}

check('корм без таблицы нормы (смешанное кормление): подбор не падает и передаёт слова производителя', () => {
  const { pick, message } = require('../src/picker.js');
  const data = { norms: readJson('shared/norms.json'), catalog: readJson('data/catalog.json'), rules: readJson('data/rules.json') };
  const mixed = data.norms.foods.find((f) => f.mixed);
  const only = { ...data, catalog: { foods: data.catalog.foods.filter((f) => f.id === mixed.id) } };
  const a = { species: 'cat', age: 'adult', weight: 4, sterilised: false, features: [], allergies: [], level: 'any' };
  const res = pick(a, only);
  assert(res.items.length === 1 && res.items[0].norm.text === null && res.items[0].norm.mixed === mixed.mixed, JSON.stringify(res.items[0]?.norm));
  assert(!/г\/день/.test(message(a, res)), 'граммы из ниоткуда');
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
