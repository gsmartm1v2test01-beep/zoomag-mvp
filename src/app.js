// Страница подборщика корма: вопросы анкеты, подборка, отправка продавцу.
// Классический скрипт: pick, summary, message — из picker.js, pickYoung, youngMessage — из young-picker.js,
// parseWeight — из calculator.js,
// шаги анкеты, кнопки чатов и ссылка на подбор наполнителя — из wizard.js.
// Котёнку и щенку (до года) веса и стерилизации не задаём: у них список кормов без граммов.
// Ответы живут только в форме на странице: после обновления анкета начинается заново.

// Особенности, которых у малышей не спрашиваем.
const YOUNG_HIDDEN = ['sensitive', 'weight', 'hair'];

function initApp(doc, win, data) {
  const app = doc.getElementById('app');
  const form = doc.getElementById('quiz');
  const result = doc.getElementById('result');
  const live = doc.getElementById('live');
  const $ = (sel, el = doc) => el.querySelector(sel);
  const $$ = (sel, el = doc) => Array.from(el.querySelectorAll(sel));
  const radio = (name) => { const r = $(`input[name="${name}"]:checked`, form); return r ? r.value : null; };
  const checks = (name) => $$(`input[name="${name}"]:checked`, form).map((c) => c.value);

  // Вопрос об уровне задаём, только если у владельца есть классы для кормов этого вида.
  // Пока классов нет, показываем разные корма: без класса фильтр по уровню всегда пуст.
  const speciesOf = new Map(data.norms.foods.map((f) => [f.id, f.species]));
  const hasClasses = (sp) => data.catalog.foods.some((f) => f.class && speciesOf.get(f.id) === sp);

  function answers() {
    const st = radio('sterilised');
    const sp = radio('species');
    const age = radio('age');
    // Отмеченное до ответа «до года» и скрытое теперь не считается.
    const checked = checks('features').filter((x) => age !== 'young' || !YOUNG_HIDDEN.includes(x));
    const features = checked.filter((x) => x !== 'none');
    return {
      species: sp,
      age,
      adultSize: age === 'young' && sp === 'dog' ? radio('adultSize') : null,
      weight: parseWeight($('#weight', form).value),
      sterilised: sp !== 'cat' || st === null ? null : st === 'yes',
      features,
      featuresChosen: checked.length > 0,
      allergies: features.includes('allergy') ? checks('allergies') : [],
      level: age !== 'young' && sp && !hasClasses(sp) ? 'any' : radio('level'),
    };
  }

  // Шаги для текущих ответов: стерилизация — только у кошек, «на что аллергия» — только при аллергии.
  function steps(a) {
    if (a.age === 'young') {
      const s = a.species === 'dog' ? ['species', 'age', 'size', 'features'] : ['species', 'age', 'features'];
      if (a.features.includes('allergy')) s.push('allergies');
      return s.concat('level');
    }
    const s = ['species', 'age', 'weight'];
    if (a.species !== 'dog') s.push('sterilised');
    s.push('features');
    if (a.features.includes('allergy')) s.push('allergies');
    if (!a.species || hasClasses(a.species)) s.push('level');
    return s;
  }
  const answered = {
    species: (a) => !!a.species,
    age: (a) => !!a.age,
    size: (a) => !!a.adultSize,
    weight: (a) => a.weight !== null,
    sterilised: (a) => a.sterilised !== null,
    features: (a) => a.featuresChosen,
    allergies: (a) => a.allergies.length > 0,
    level: (a) => !!a.level,
  };
  const ERRORS = {
    weight: 'Введите вес числом, например 4,5',
    features: 'Отметьте особенности или «Нет»',
    allergies: 'Отметьте, на что аллергия, или «Не знаем»',
  };
  const stopAfter = (name, a) => name === 'features' && a.features.includes('symptoms');

  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // Котята и щенки: корма по маркам, без граммов, и та же отправка продавцу.
  function showYoung(a, res, toLitter) {
    const h = el('h2', null, a.species === 'dog' ? 'Корма для щенков' : 'Корма для котят');
    h.tabIndex = -1;
    result.append(h, summaryCard(youngMessage(a, res).split('\n')[1]));
    for (const n of res.notes) result.append(el('p', 'note', n));
    for (const g of res.groups) {
      const card = el('div', 'card');
      const ul = el('ul');
      for (const it of g.items) {
        const li = el('li', null, it.name);
        li.append(el('span', 'meta', ` · ${it.classLabel || 'класс уточнит продавец'}`));
        if (it.chickenFat) li.append(el('p', 'source', data.rules.texts.youngChickenFat));
        ul.append(li);
      }
      card.append(el('h3', null, g.brand), ul);
      result.append(card);
    }
    if (res.fewData) result.append(el('p', 'note', res.fewData));
    result.append(el('h3', null, 'Отправить список продавцу'));
    result.append(...sendBlock(doc, win, youngMessage(a, res)), el('p', 'muted', data.rules.texts.stock),
      ...toLitter(), backToStart());
    h.focus();
    live.textContent = res.count ? `Подходящих кормов: ${res.count}` : res.fewData;
  }

  function summaryCard(text) {
    const sum = el('div', 'card summary');
    sum.append(el('p', null, text));
    const edit = el('button', 'link-btn', 'Изменить');
    edit.type = 'button';
    edit.addEventListener('click', () => wizard.restart());
    sum.append(edit);
    return sum;
  }

  function showResult() {
    const a = answers();
    const young = a.age === 'young';
    const res = young ? pickYoung(a, data) : pick(a, data);
    result.hidden = false;
    result.textContent = '';
    const who = a.species === 'dog' ? 'вашей собаки' : 'вашей кошки';
    // Подбор наполнителя — для кошачьего лотка: собачнику ссылку не показываем.
    const toLitter = () => (a.species === 'cat' ? [crossLink(doc, 'litter.html', 'Ещё нужен наполнитель? Подобрать →')] : []);

    if (res.kind === 'stop') {
      const h = el('h2', null, 'Сначала к ветеринару');
      h.tabIndex = -1;
      // При симптомах не отвлекаем: сначала ветеринар (решение владельца 03.12.2026).
      // При симптомах — ссылка на лечебные корма: когда ветеринар назначит корм, его можно найти там (06.12.2026).
      const toVet = res.reason === 'symptoms' ? [crossLink(doc, 'vet.html', 'Ветеринар уже назначил корм? Лечебные корма →')] : [];
      result.append(h, el('p', null, res.text), chatButtons(doc, null), ...toVet, backToStart());
      h.focus();
      live.textContent = res.text;
      return;
    }

    if (res.kind === 'young') return showYoung(a, res, toLitter);

    const h = el('h2', null, `Подборка для ${who}`);
    h.tabIndex = -1;
    result.append(h, summaryCard(summary(a)));

    for (const n of res.notes) result.append(el('p', 'note', n));

    if (res.items.length) {
      const ol = el('ol', 'picks');
      for (const it of res.items) {
        const li = el('li', 'card pick');
        li.append(el('h3', null, `${it.brand} — ${it.name}`));
        const meta = [it.classLabel || 'Класс уточнит продавец', 'сухой'];
        const m = el('p', 'meta', meta.join(' · '));
        if (it.nearest) m.append(el('span', 'tag', 'ближайший по уровню'));
        li.append(m);
        if (it.reasons.length) {
          const ul = el('ul', 'reasons');
          for (const r of it.reasons) ul.append(el('li', null, r));
          li.append(ul);
        }
        if (it.norm.mixed) li.append(el('p', 'meta', `${it.norm.mixed} Нормы только для сухого корма на упаковке нет — уточним в чате.`),
          el('p', 'source', 'Источник: ' + it.norm.source));
        else li.append(el('p', 'norm', it.norm.text || 'Норму уточним в чате'));
        if (it.norm.text) li.append(el('p', 'source', (it.norm.portion < 1
          ? `По таблице производителя минус ${Math.round((1 - it.norm.portion) * 100)} %: ` : 'По таблице производителя: ') + it.norm.source));
        ol.append(li);
      }
      result.append(ol, el('p', 'muted', data.rules.texts.meals[a.species]));
    }
    if (res.fewData) result.append(el('p', 'note', res.fewData));
    if (res.explain.length) {
      const p = el('p', 'explain');
      p.append(el('strong', null, 'Чем отличаются: '), doc.createTextNode(res.explain.join(' ')));
      result.append(p);
    }
    result.append(el('p', 'muted', data.rules.texts.wet), el('p', 'muted', data.rules.texts.switching),
      el('p', 'muted', data.rules.texts.composition));

    result.append(el('h3', null, 'Отправить подборку продавцу'));
    result.append(...sendBlock(doc, win, message(a, res)), el('p', 'muted', data.rules.texts.stock),
      ...toLitter(), backToStart());
    h.focus();
    live.textContent = res.items.length ? `Подобрано кормов: ${res.items.length}` : res.fewData;
  }

  function backToStart() {
    const b = el('button', 'link-btn', 'Пройти анкету заново');
    b.type = 'button';
    b.addEventListener('click', () => { form.reset(); wizard.restart(); });
    const home = el('a', 'btn btn-back', 'На главную');
    home.href = 'https://gsmartm1v2test01-beep.github.io/zoomag-landing/';
    const box = el('div', 'end');
    box.append(home, b);
    return box;
  }

  // «Нет» снимает остальные особенности, любая особенность снимает «Нет». То же с «Не знаем» в аллергии.
  form.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'features') {
      if (t.value === 'none' && t.checked) $$('input[name="features"]', form).forEach((c) => { if (c !== t) c.checked = false; });
      else if (t.checked) $('input[name="features"][value="none"]', form).checked = false;
    }
    if (t.name === 'allergies') {
      if (t.value === 'unknown' && t.checked) $$('input[name="allergies"]', form).forEach((c) => { if (c !== t) c.checked = false; });
      else if (t.checked) $('input[name="allergies"][value="unknown"]', form).checked = false;
    }
  });

  const wizard = initWizard(doc, win, {
    form,
    progress: doc.getElementById('progress'),
    back: $('#back'),
    answers,
    steps,
    answered,
    errors: ERRORS,
    stopAfter,
    // Симптомы открывают стоп-экран, хотя дальше не отвечали.
    canShowResult: (a) => a.features.includes('symptoms'),
    showResult,
    onShowStep: () => {
      result.hidden = true;
      const young = radio('age') === 'young';
      for (const v of YOUNG_HIDDEN) $(`input[name="features"][value="${v}"]`, form).closest('label').hidden = young;
    },
  });
  wizard.start(app, doc.getElementById('nojs'));
}

if (typeof document !== 'undefined') {
  const j = (id) => JSON.parse(document.getElementById(id).textContent);
  initApp(document, window, { norms: j('norms-data'), catalog: j('catalog-data'), rules: j('rules-data'), young: j('young-data') });
}
