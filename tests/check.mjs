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
