# Подбор для котят и щенков (шаг 1): план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** вместо «напишите нам» показывать хозяину котёнка или щенка список сухих кормов из ассортимента, без граммов.

**Architecture:** у кормов для малышей нет норм, поэтому их нет в `shared/norms.json`, а взрослый каталог строится только по нему. Для малышей свои данные `data/young.json` (сборка из выгрузки WB и таблицы классов) и своя чистая функция `src/young-picker.js`. Анкета общая: `src/app.js` при ответе «до года» идёт по другой ветке. `pick()` и `data/catalog.json` не меняются.

**Tech Stack:** Node без зависимостей, классические скрипты в браузере, сборка `tools/build.mjs`, проверки `tests/check.mjs`.

**Spec:** `docs/young-spec.md`

## Global Constraints

- Только сухие корма (`Категория продавца` = «Корм сухой»). Без цен, граммов и лечебных советов.
- Строка вместо нормы: «Норма по возрасту указана на пачке, или спросите нас.»
- Подпись о наличии берётся из `rules.texts.stock`, как у взрослых.
- Наличие: всё из выгрузки WB от 01.12.2026, кроме id из `data/owner/out-of-stock.json`.
- Щенку крупной породы только корма для крупных или для всех пород; «не знаю» — только для всех пород.
- Корма для грызунов и кроликов в подбор не попадают.
- Тесты: сейчас 72 проходят, 1 падает («shared совпадает с лендингом»: в лендинге 14 новых кормов Almo Nature, сюда не перенесены). Этот план её не трогает; после каждой задачи падает только она.
- Работа в ветке `young-picker`. В `main` не вливать и не пушить до сверки владельцем таблицы `docs/catalog/young-review.csv`.

## Review Focus

- Ответили как за взрослого (полнота, вес), вернулись и выбрали «до года»: скрытые ответы не влияют на список (Task 2).
- Аллергик и корм с неразобранным составом: не показываем (Task 2).
- «Не знаем, на что аллергия»: только разобранные составы, по аллергенам не отсеиваем (Task 2).
- Под ответы нет ни одного корма: текст `fewData` и кнопки чата, а не пустой экран (Task 2).
- Опечатка в id в правках владельца: сборка падает (Task 1).

## Мои решения сверх дизайна (проверить при согласовании плана)

- «Sterilised Cat & Kitten» (Anima, 2 корма) — корм для стерилизованных взрослых, в котячий список не берём (`exclude` в правках).
- Корм с неясным размером (без пометки в названии) мелким и средним щенкам показываем, крупным и «не знаю» — нет.
- Если в списке больше 10 кормов, в сообщение продавцу идёт сводка ответов и число кормов, без перечисления.
- У малышей из особенностей остаются «аллергия», «симптомы», «нет». Вес и стерилизацию не спрашиваем.

---

### Task 1: Данные `data/young.json` и таблица на сверку

**Files:**
- Create: `tools/build-young.mjs`, `data/owner/young-overrides.json`, `data/young.json`, `docs/catalog/young-review.csv`
- Modify: `tools/build-catalog.mjs` (только добавить `export` к `SIZE` и `slug`), `tests/check.mjs` (перед итоговым `console.log`)

**Interfaces:**
- Consumes из `build-catalog.mjs`: `brandKey`, `cleanName`, `compositionOf`, `ambiguousOf`, `allergensOf`, `CHICKEN_FAT`, `FAT_NOT_ALLERGEN`, `SIZE`, `slug`; из `import-classes.mjs`: `classOfLabel`.
- Produces: `buildYoung(wbRows, classRows, owner): { foods, review }`, где `owner = { overrides: {id: patch}, outOfStock: [id] }`.
  Корм: `{ id, brand, name, species: 'cat'|'dog', class: 'premium'|'superpremium'|'holistic'|null, sizes: ['mini'|'medium'|'large']|null, allergens: {chicken,beef,fish,grains}, chickenFat, compositionParsed, inStock }`.
  `data/young.json` = `{ updated, foods }`.

**Правила сборки:**
- Колонки WB: артикул `r[2]`, название `r[3]`, категория `r[4]`, бренд `r[5]`, описание `r[6]`; данные с 5-й строки (`slice(4)`).
- Колонки таблицы классов (лист «По артикулам»): класс `r[2]`, артикул WB `r[4]`. Сопоставление по артикулу.
- Котёнок: `/к[оo]тят|kitten|babycat/i` (в выгрузке есть «кoтят» с латинской o); щенок: `/щен|puppy/i`; остальное не берём.
- Один корм на пару бренд + `cleanName`; `id` = `'young-' + slug(бренд-название)`.
- `sizes` у щенков: «все породы» (`/all\s*breeds|вс[её]х\s+(щенков\s+)?пор[оo]д/i`) → все три; ровно одно совпадение `SIZE` → `[оно]`; иначе `null`. У котят `null`.
- Состав и аллергены считаются так же, как в `buildCatalog` (включая куриный жир и аллергены из названия).
- `patch.exclude: true` убирает корм; остальные поля патча заменяют поля корма; неизвестный id — ошибка.

- [ ] **Step 1: Написать падающую проверку**

```js
{
  const { buildYoung } = await import('../tools/build-young.mjs');
  const wb = (art, brand, name, desc = 'Состав: ягнёнок, картофель, горох. Аналитический состав: белок') => ['', '', art, name, 'Корм сухой', brand, desc];
  const rows = [
    wb('1', 'A', 'Сухой корм для щенков крупных пород с ягнёнком, 2 кг'),
    wb('2', 'A', 'Сухой корм Puppy All Breeds с ягнёнком, 2 кг'),
    wb('3', 'A', 'Сухой корм для щенков с ягнёнком, 2 кг'),
    wb('4', 'A', 'Сухой корм для кoтят с ягнёнком, 2 кг'),
    wb('5', 'A', 'Корм для молодых кроликов Cuni Junior'),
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
```

- [ ] **Step 2:** `node tests/check.mjs` — ожидается ошибка импорта `build-young.mjs`.
- [ ] **Step 3:** Реализовать `buildYoung` и запуск `node tools/build-young.mjs <xlsx WB> <xlsx классов>`: пишет `data/young.json` и `docs/catalog/young-review.csv` (разделитель `;`, BOM; колонки: id, бренд, название, вид, класс, размеры, аллергены, состав разобран, статус, состав). Статус «спорно» с причиной: нет класса, размер неясен, состав не разобран.
- [ ] **Step 4:** В `young-overrides.json` поставить `exclude: true` двум «Sterilised Cat & Kitten», запустить сборку. Входы: xlsx из архива `C:\Work\фото\01.12.2026_18.01_Общие характеристики одним файлом.zip` (распаковать в scratchpad) и `C:\Work\фото\Корма WB по брендам и классам.xlsx`.
- [ ] **Step 5:** `node tests/check.mjs` — 74 passed, 1 failed (известная).
- [ ] **Step 6:** Коммит `✨ feat: каталог кормов для котят и щенков и таблица на сверку`.

### Task 2: Подбор `src/young-picker.js`

**Files:**
- Create: `src/young-picker.js`
- Modify: `src/picker.js` (добавить в `module.exports`: `CLASS_LABEL`, `ALLERGY_LABEL`, `LEVEL_LABEL`), `data/rules.json` (`texts.youngNorm`, `texts.youngSizeUnknown`), `tests/check.mjs`

**Interfaces:**
- Consumes: `data.young` из Task 1, `data.rules.texts` (`symptoms`, `fewData`, `youngNorm`, `youngSizeUnknown`).
- Produces (в браузере глобальные, в Node `module.exports`):
  - `pickYoung(answers, data)`, `answers = { species, adultSize: 'mini'|'medium'|'large'|'unknown', features, allergies, level }`, `data = { young, rules }`.
    Возвращает `{ kind: 'stop', reason: 'symptoms', text }` или `{ kind: 'young', count, groups: [{ brand, items: [{ id, name, classLabel, chickenFat }] }], fewData, notes: [] }`.
  - `youngMessage(answers, result): string`.
- Имена верхнего уровня в файле начинаются с `young`/`pickYoung`: скрипты на странице делят одну область видимости.

**Правила:** фильтр по виду и `inStock`; `level` — точный класс без соседних, `any` берёт все, включая `null`; размер по Global Constraints и «Моим решениям»; аллергия — как в `pick()`; `sensitive`, `weight`, `hair` игнорируются. Группы по бренду и корма внутри — по алфавиту. `notes`: всегда `youngNorm`, при `adultSize: 'unknown'` ещё `youngSizeUnknown`. `count === 0` → `fewData`.

- [ ] **Step 1: Написать падающую проверку**

```js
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
```

- [ ] **Step 2:** `node tests/check.mjs` — FAIL: нет `young-picker.js`.
- [ ] **Step 3:** Реализовать обе функции. Подписи из `picker.js` брать так же, как `picker.js` берёт `calculator.js` (в Node `require`, в браузере глобальные).
- [ ] **Step 4:** `node tests/check.mjs` — 75 passed, 1 failed (известная).
- [ ] **Step 5:** Коммит `✨ feat: подбор списка кормов для котят и щенков`.

### Task 3: Анкета и страница

**Files:**
- Modify: `index.html` (шаг `size`, вводный текст), `src/app.js`, `tools/build.mjs` (`PAGES['index.html']`: `YOUNG: ['young-data', 'data/young.json']`, скрипт `src/young-picker.js` после `picker.js`), `spec.md` (строки про котят и щенков: таблица вопросов и список «чего нет»), `tests/check.mjs`

**Interfaces:**
- Consumes: `pickYoung`, `youngMessage` из Task 2; `data.young` из `<script id="young-data">`.

**Поведение:**
- Шаги при `age === 'young'`: `species, age, [size — только собака], features, [allergies], level`. Уровень спрашиваем всегда.
- Новый `fieldset data-step="size"`: вопрос «Каким вырастет щенок?», radio `adultSize`: «Мелким, до 10 кг» `mini`, «Средним, 10–25 кг» `medium`, «Крупным, от 25 кг» `large`, «Не знаю» `unknown`. Маркеры `<!-- YOUNG:START -->`/`<!-- YOUNG:END -->` рядом с остальными данными.
- При `young` в `features` скрыть варианты `sensitive`, `weight`, `hair`; `answers()` их не возвращает, даже если отмечены раньше.
- Убрать «стоп» по возрасту из `stopAfter` и `canShowResult`.
- Результат: заголовок «Корма для котят» / «Корма для щенков», сводка с «Изменить», `notes`, по брендам `h3` и список названий с классом; при `chickenFat` и аллергии на курицу — та же пометка про жир, что у взрослых. Затем отправка продавцу (`sendBlock`, `youngMessage`), `texts.stock`, ссылка на наполнитель у котят, «Пройти анкету заново». При `stop` — нынешний экран «Сначала к ветеринару».
- Вводный текст: «Ответьте на несколько вопросов о питомце — покажем подходящие корма, взрослым и норму в день.»

- [ ] **Step 1: Написать падающую проверку**

```js
check('малыши: на странице есть шаг размера, данные и ветка анкеты', () => {
  const page = builtNow('index.html');
  assert(page.includes('data-step="size"') && page.includes('id="young-data"'), 'нет шага или данных');
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  assert(/pickYoung\(/.test(app), 'анкета не зовёт pickYoung');
  assert(!/name === 'age' && a\.age === 'young'/.test(app), 'анкета всё ещё обрывается на возрасте');
});
```

- [ ] **Step 2:** `node tests/check.mjs` — FAIL.
- [ ] **Step 3:** Внести правки, `node tools/build.mjs`.
- [ ] **Step 4:** `node tests/check.mjs` — 76 passed, 1 failed (известная).
- [ ] **Step 5:** Проверить в браузере (Playwright, локальный сервер, ширина 360): котёнок без аллергии; щенок крупный; щенок «не знаю»; симптомы; пустой результат; «взрослый с полнотой → назад → до года»; взрослая стерилизованная кошка даёт прежнюю подборку. Ошибок в консоли нет.
- [ ] **Step 6:** Коммит `✨ feat: анкета показывает корма для котят и щенков`.

## После плана

Отдать владельцу `docs/catalog/young-review.csv` на сверку. Его правки — в `young-overrides.json`, затем `build-young.mjs`, `build.mjs`, тесты. Только потом слияние в `main` и push.
