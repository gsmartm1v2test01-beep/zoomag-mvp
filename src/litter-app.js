// Страница подбора наполнителя: вопросы анкеты, подборка, отправка продавцу.
// Классический скрипт: pick, message, sizesText — из litter-picker.js, шаги, кнопки чатов и ссылка на подбор корма — из wizard.js.
// Ответы живут только в форме на странице: после обновления анкета начинается заново.

function initLitterApp(doc, win, data) {
  const app = doc.getElementById('app');
  const form = doc.getElementById('quiz');
  const result = doc.getElementById('result');
  const live = doc.getElementById('live');
  const $ = (sel, el = doc) => el.querySelector(sel);
  const radio = (name) => { const r = $(`input[name="${name}"]:checked`, form); return r ? r.value : null; };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const checks = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((c) => c.value);

  // Флажки «Что не подошло?» и «Что для вас важнее?» — из таблицы причин в данных: владелец добавит причину,
  // она появится здесь. Во втором шаге — только причины с подписью want.
  function reasonBoxes(name, text) {
    const box = $(`#${name}-options`, form);
    for (const [key, r] of Object.entries(data.reasons)) {
      if (!text(r)) continue;
      const label = el('label', 'opt');
      const input = doc.createElement('input');
      input.type = 'checkbox';
      input.name = name;
      input.value = key;
      label.append(input, ' ' + text(r));
      box.append(label);
    }
  }
  reasonBoxes('reasons', (r) => r.label);
  reasonBoxes('wants', (r) => r.want);

  // «Ещё нет лотка» — только для котёнка: у взрослой кошки лоток уже есть (решение владельца 03.12.2026).
  const noneAllowed = (pet) => pet !== 'adult';
  function answers() {
    const pet = radio('pet');
    const current = radio('current');
    // «Всё устраивает?» и причины — только когда нынешний вид известен; при «Не знаю» и «Ещё нет лотка» их нет.
    const keep = knowsType({ current }) ? radio('keep') : null;
    return {
      pet,
      current: current === 'none' && !noneAllowed(pet) ? null : current,
      keep,
      reasons: keep === 'change' ? checks('reasons') : [],
      // «Что для вас важнее?» — только без известного вида; у знающего свой вид — «устраивает» и «что не подошло».
      wants: knowsType({ current }) ? [] : checks('wants'),
      form: radio('form'),
      base: radio('base'),
      // Бентонит смывать нельзя: вопрос про смыв не задаём, старый ответ не учитываем.
      flush: radio('base') === 'bentonite' ? 'no' : radio('flush'),
      budget: radio('budget'),
    };
  }
  // Знает свой вид и он устраивает — вид, основа и смыв не нужны: показываем этот вид у разных производителей.
  // Хочет сменить — спрашиваем, что не подошло, и дальше как без вида.
  // Не знает свой вид или ещё без лотка — спрашиваем, что важнее (шаг можно пропустить).
  const knowsType = (a) => !!data.types[a.current];
  function steps(a) {
    if (knowsType(a) && a.keep !== 'change') return ['pet', 'current', 'keep', 'budget'];
    const s = knowsType(a) ? ['pet', 'current', 'keep', 'reasons'] : ['pet', 'current', 'wants'];
    s.push('form', 'base');
    if (a.base !== 'bentonite') s.push('flush');
    s.push('budget');
    return s;
  }
  const answered = {
    pet: (a) => !!a.pet,
    current: (a) => !!a.current,
    keep: (a) => !!a.keep,
    reasons: (a) => a.reasons.length > 0,
    wants: () => true,
    form: (a) => !!a.form,
    base: (a) => !!a.base,
    flush: (a) => !!a.flush,
    budget: (a) => !!a.budget,
  };

  function showResult() {
    const a = answers();
    const res = pick(a, data);
    result.hidden = false;
    result.textContent = '';

    const h = el('h2', null, res.items.length ? `Вам подойдёт: ${res.types.join(', ')}` : 'Подберём вместе');
    h.tabIndex = -1;
    const sum = el('div', 'card summary');
    sum.append(el('p', null, res.summary));
    const edit = el('button', 'link-btn', 'Изменить');
    edit.type = 'button';
    edit.addEventListener('click', () => wizard.restart());
    sum.append(edit);
    result.append(h, sum);

    if (res.items.length) {
      result.append(el('p', 'note', res.why));
      const ol = el('ol', 'picks');
      for (const it of res.items) {
        const li = el('li', 'card pick');
        li.append(el('h3', null, `${it.brand} — ${it.name}`));
        li.append(el('p', 'meta', [it.typeLabel, it.clumping ? 'комкующийся' : 'впитывающий', sizesText(it.sizes)].join(' · ')));
        const price = el('p', 'price');
        const signs = el('span', null, '₽'.repeat(it.price));
        signs.setAttribute('aria-hidden', 'true');
        // ₽ — цена внутри вида (решение владельца 03.12.2026), так и подписываем: «₽₽ среди тофу».
        price.append(signs, el('span', 'visually-hidden', `Цена: ${it.priceLabel}`), el('span', 'muted', ` среди: ${it.typeLabel}`));
        li.append(price);
        ol.append(li);
      }
      result.append(ol);
      if (res.explain.length) {
        // Каждый вид — отдельным пунктом: внутри фразы уже есть «;» (свойства; слой).
        const box = el('div', 'explain');
        const ul = el('ul');
        for (const line of res.explain) ul.append(el('li', null, line));
        box.append(el('strong', null, 'Чем отличаются:'), ul);
        result.append(box);
      }
    } else {
      result.append(el('p', 'note', res.empty));
    }

    result.append(el('h3', null, res.items.length ? 'Отправить подборку продавцу' : 'Написать нам'));
    result.append(...sendBlock(doc, win, message(a, res)), el('p', 'muted', 'Цену и наличие подтвердит продавец в чате.'),
      crossLink(doc, 'index.html', 'Подобрать корм →'), backToStart());
    h.focus();
    live.textContent = res.items.length ? `Подобрано наполнителей: ${res.items.length}` : res.empty;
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

  const wizard = initWizard(doc, win, {
    form,
    progress: doc.getElementById('progress'),
    back: $('#back'),
    answers,
    steps,
    answered,
    errors: { reasons: 'Отметьте, что не подошло' },
    showResult,
    onShowStep: (name) => {
      result.hidden = true;
      if (name === 'current') {
        const none = $('#opt-none', form);
        none.hidden = !noneAllowed(radio('pet'));
        if (none.hidden) $('input', none).checked = false;
      }
    },
  });
  wizard.start(app, doc.getElementById('nojs'));
}

if (typeof document !== 'undefined') {
  initLitterApp(document, window, JSON.parse(document.getElementById('litter-data').textContent));
}
