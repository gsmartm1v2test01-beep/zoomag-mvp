// Страница подборщика: анкета по шагам, подборка, отправка продавцу.
// Классический скрипт: pick, summary, message — из picker.js, parseWeight — из calculator.js.
// Ответы живут только в форме на странице: после обновления анкета начинается заново.

const TG_URL = 'https://t.me/zoomag_by';
const VIBER_URL = 'viber://chat?number=%2B375298559903';
const PHONE_TEXT = '+375 29 855-99-03';
const PHONE_TEL = 'tel:+375298559903';

function initApp(doc, win, data) {
  const app = doc.getElementById('app');
  const form = doc.getElementById('quiz');
  const progress = doc.getElementById('progress');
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
    const features = checks('features').filter((x) => x !== 'none');
    return {
      species: sp,
      age: radio('age'),
      weight: parseWeight($('#weight', form).value),
      sterilised: sp !== 'cat' || st === null ? null : st === 'yes',
      features,
      featuresChosen: checks('features').length > 0,
      allergies: features.includes('allergy') ? checks('allergies') : [],
      level: sp && !hasClasses(sp) ? 'any' : radio('level'),
    };
  }

  // Шаги для текущих ответов: стерилизация — только у кошек, «на что аллергия» — только при аллергии.
  function steps(a) {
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
  const stopAfter = (name, a) => (name === 'age' && a.age === 'young') || (name === 'features' && a.features.includes('symptoms'));

  function go(hash) { if (win.location.hash === hash) render(); else win.location.hash = hash; }

  function showStep(name) {
    const a = answers();
    const list = steps(a);
    const i = list.indexOf(name);
    $$('fieldset[data-step]', form).forEach((f) => { f.hidden = f.dataset.step !== name; });
    result.hidden = true;
    form.hidden = false;
    progress.hidden = false;
    progress.textContent = `Шаг ${i + 1} из ${list.length}`;
    $('#back').hidden = i === 0;
    const fs = $(`fieldset[data-step="${name}"]`, form);
    $('.error', fs) && ($('.error', fs).textContent = '');
    $('h2', fs).focus();
  }

  function next() {
    const a = answers();
    const list = steps(a);
    const name = (win.location.hash.match(/^#step-(\w+)$/) || [])[1] || list[0];
    if (!answered[name](a)) {
      const err = $(`fieldset[data-step="${name}"] .error`, form);
      if (err) err.textContent = ERRORS[name] || 'Выберите вариант';
      return;
    }
    if (stopAfter(name, a)) return go('#result');
    const i = list.indexOf(name);
    go(i === list.length - 1 ? '#result' : `#step-${list[i + 1]}`);
  }

  function chatButtons(text) {
    const wrap = doc.createElement('div');
    wrap.className = 'actions';
    const mk = (cls, href, label) => {
      const el = doc.createElement('a');
      el.className = 'btn ' + cls;
      el.href = href;
      el.textContent = label;
      if (href.startsWith('http')) { el.target = '_blank'; el.rel = 'noopener'; }
      if (text) el.addEventListener('click', () => copy(text));
      wrap.appendChild(el);
    };
    mk('btn-tg', TG_URL, text ? 'Отправить в Telegram' : 'Написать в Telegram');
    mk('btn-viber', VIBER_URL, text ? 'Отправить в Viber' : 'Написать в Viber');
    // Номер текстом: на компьютере без Viber ссылка viber:// ничего не откроет.
    const phone = doc.createElement('p');
    phone.className = 'muted phone';
    phone.append(doc.createTextNode('Viber и телефон: '));
    const tel = doc.createElement('a');
    tel.href = PHONE_TEL;
    tel.textContent = PHONE_TEXT;
    phone.appendChild(tel);
    const box = doc.createElement('div');
    box.append(wrap, phone);
    return box;
  }

  // Текст в буфер: сначала синхронно через выделение (работает и с диска), потом Clipboard API.
  function copy(text) {
    const ta = $('#message', result);
    let ok = false;
    if (ta) {
      ta.value = text;
      ta.select();
      try { ok = doc.execCommand('copy'); } catch (e) { ok = false; }
    }
    const hint = $('#copy-hint', result);
    const say = (copied) => {
      if (!hint) return;
      hint.hidden = false;
      hint.textContent = copied
        ? 'Текст подборки скопирован. Вставьте его в чат и отправьте.'
        : 'Скопируйте текст ниже и вставьте его в чат.';
    };
    say(ok);
    if (!ok && win.navigator.clipboard) win.navigator.clipboard.writeText(text).then(() => say(true), () => say(false));
  }

  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function showResult() {
    const a = answers();
    const list = steps(a);
    const firstMissing = list.find((s) => !answered[s](a));
    const stopped = (a.age === 'young' && answered.age(a)) || (a.features.includes('symptoms'));
    if (firstMissing && !stopped) return win.location.replace('#step-species');

    const res = pick(a, data);
    form.hidden = true;
    progress.hidden = true;
    result.hidden = false;
    result.textContent = '';
    const who = a.species === 'dog' ? 'вашей собаки' : 'вашей кошки';

    if (res.kind === 'stop') {
      const h = el('h2', null, res.reason === 'young' ? 'Подберём в чате' : 'Сначала к ветеринару');
      h.tabIndex = -1;
      result.append(h, el('p', null, res.text), chatButtons(null), backToStart());
      h.focus();
      live.textContent = res.text;
      return;
    }

    const h = el('h2', null, `Подборка для ${who}`);
    h.tabIndex = -1;
    const sum = el('div', 'card summary');
    sum.append(el('p', null, summary(a)));
    const edit = el('button', 'link-btn', 'Изменить');
    edit.type = 'button';
    edit.addEventListener('click', () => go('#step-species'));
    sum.append(edit);
    result.append(h, sum);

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
        li.append(el('p', 'norm', it.norm.text || 'Норму уточним в чате'));
        if (it.norm.text) li.append(el('p', 'source', 'По таблице производителя: ' + it.norm.source));
        ol.append(li);
      }
      result.append(ol);
    }
    if (res.fewData) result.append(el('p', 'note', res.fewData));
    if (res.explain.length) {
      const p = el('p', 'explain');
      p.append(el('strong', null, 'Чем отличаются: '), doc.createTextNode(res.explain.join(' ')));
      result.append(p);
    }
    result.append(el('p', 'muted', data.rules.texts.wet));

    const text = message(a, res);
    result.append(el('h3', null, 'Отправить подборку продавцу'));
    result.append(chatButtons(text));
    const hint = el('p', 'hint');
    hint.id = 'copy-hint';
    hint.hidden = true;
    hint.setAttribute('role', 'status');
    const label = el('label', 'msg-label', 'Текст сообщения');
    label.htmlFor = 'message';
    const ta = el('textarea');
    ta.id = 'message';
    ta.readOnly = true;
    ta.rows = 6;
    ta.value = text;
    result.append(hint, label, ta, el('p', 'muted', data.rules.texts.stock), backToStart());
    h.focus();
    live.textContent = res.items.length ? `Подобрано кормов: ${res.items.length}` : res.fewData;
  }

  function backToStart() {
    const b = el('button', 'link-btn', 'Пройти анкету заново');
    b.type = 'button';
    b.addEventListener('click', () => { form.reset(); go('#step-species'); });
    return b;
  }

  function render() {
    const h = win.location.hash;
    const a = answers();
    if (h === '#result') return showResult();
    const name = (h.match(/^#step-(\w+)$/) || [])[1];
    const list = steps(a);
    // Открыли на середине без ответов (обновление страницы, ссылка) — с первого шага.
    if (!name || !list.includes(name) || list.slice(0, list.indexOf(name)).some((s) => !answered[s](a))) {
      if (h !== '#step-species') return win.location.replace('#step-species');
    }
    showStep(name && list.includes(name) ? name : 'species');
  }

  // «Нет» снимает остальные особенности, любая особенность снимает «Нет».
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
    const err = t.closest('fieldset') && $('.error', t.closest('fieldset'));
    if (err) err.textContent = '';
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); next(); });
  $('#back').addEventListener('click', () => win.history.back());
  win.addEventListener('hashchange', render);

  app.hidden = false;
  doc.getElementById('nojs').hidden = true;
  form.reset();
  render();
}

if (typeof document !== 'undefined') {
  const j = (id) => JSON.parse(document.getElementById(id).textContent);
  initApp(document, window, { norms: j('norms-data'), catalog: j('catalog-data'), rules: j('rules-data') });
}
