// Страница лечебных кормов: вид, направление из назначения ветеринара, список кормов, отправка продавцу.
// Классический скрипт: vetAreas, vetPick, vetSummary, vetMessage — из vet-picker.js, шаги и кнопки чатов — из wizard.js.

function initVetApp(doc, win, data) {
  const app = doc.getElementById('app');
  const form = doc.getElementById('quiz');
  const result = doc.getElementById('result');
  const live = doc.getElementById('live');
  const $ = (sel, el = doc) => el.querySelector(sel);
  const radio = (name) => { const r = $(`input[name="${name}"]:checked`, form); return r ? r.value : null; };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // Направления — только те, по которым у выбранного вида есть корма, и «Другое».
  function fillAreas() {
    const sp = radio('species');
    const box = $('#area-options', form);
    const keep = radio('area');
    box.textContent = '';
    for (const key of [...vetAreas(sp, data), 'other']) {
      const label = el('label', 'opt');
      const input = doc.createElement('input');
      input.type = 'radio';
      input.name = 'area';
      input.value = key;
      input.checked = key === keep;
      label.append(input, ' ' + (key === 'other' ? 'Другое' : data.areas[key]));
      box.append(label);
    }
  }

  const answers = () => ({ species: radio('species'), area: radio('area') });
  const steps = () => ['species', 'area'];
  const answered = { species: (a) => !!a.species, area: (a) => !!a.area };

  function showResult() {
    const a = answers();
    result.hidden = false;
    result.textContent = '';
    const res = vetPick(a, data);

    const h = el('h2', null, res.items.length ? 'Лечебные корма у нас' : 'Напишите нам');
    h.tabIndex = -1;
    const sum = el('div', 'card summary');
    sum.append(el('p', null, vetSummary(a, data)));
    const edit = el('button', 'link-btn', 'Изменить');
    edit.type = 'button';
    edit.addEventListener('click', () => wizard.restart());
    sum.append(edit);
    result.append(h, sum);

    if (res.items.length) {
      result.append(el('p', 'note', res.texts.choose));
      const ol = el('ol', 'picks');
      for (const it of res.items) {
        const li = el('li', 'card pick');
        li.append(el('h3', null, `${it.brand} — ${it.name}`));
        li.append(el('p', 'meta', ['сухой', it.packs.length ? 'фасовки: ' + it.packs.join(', ') : null].filter(Boolean).join(' · ')));
        ol.append(li);
      }
      result.append(ol, el('p', 'muted', res.texts.norm), el('p', 'muted', res.texts.notListed));
    } else {
      result.append(el('p', 'note', res.texts.empty));
    }

    result.append(el('h3', null, 'Спросить продавца'));
    result.append(...sendBlock(doc, win, vetMessage(a, res, data)), el('p', 'muted', 'Цену и наличие подтвердит продавец в чате.'),
      crossLink(doc, 'index.html', 'Подобрать обычный корм →'), backToStart());
    h.focus();
    live.textContent = res.items.length ? `Лечебных кормов: ${res.items.length}` : res.texts.empty;
  }

  function backToStart() {
    const b = el('button', 'link-btn', 'Начать заново');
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
    errors: { area: 'Выберите, что назначил ветеринар, или «Другое»' },
    showResult,
    onShowStep: (name) => {
      result.hidden = true;
      if (name === 'area') fillAreas();
    },
  });
  wizard.start(app, doc.getElementById('nojs'));
}

if (typeof document !== 'undefined') {
  initVetApp(document, window, JSON.parse(document.getElementById('vet-data').textContent));
}
