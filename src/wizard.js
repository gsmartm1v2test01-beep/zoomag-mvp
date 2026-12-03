// Общее для всех анкет: контакты магазина, кнопки чатов, копирование текста, шаги анкеты,
// ссылка на соседний подбор под подборкой.
// Классический скрипт: в браузере функции глобальные, в Node (сборка) берутся через require.
// Контакты записаны только здесь: блок «без скриптов» на страницах сборка делает из nojsChat().

const CHAT = {
  tg: 'https://t.me/zoomag_by',
  viber: 'viber://chat?number=%2B375298559903',
  phoneText: '+375 29 855-99-03',
  phoneTel: 'tel:+375298559903',
};

// Кнопки чатов и номер для страницы без JavaScript: те же кнопки и подписи, что у chatButtons(doc, null),
// только без общей обёртки <div> — блок встаёт прямо в #nojs.
function nojsChat() {
  return [
    '<div class="actions">',
    `  <a class="btn btn-tg" href="${CHAT.tg}" target="_blank" rel="noopener">Написать в Telegram</a>`,
    `  <a class="btn btn-viber" href="${CHAT.viber}">Написать в Viber</a>`,
    '</div>',
    `<p class="muted phone">Viber и телефон: <a href="${CHAT.phoneTel}">${CHAT.phoneText}</a></p>`,
  ].join('\n');
}

// Кнопки Telegram и Viber и номер текстом. С текстом подборки клик по кнопке сперва копирует его (onSend).
function chatButtons(doc, text, onSend) {
  const wrap = doc.createElement('div');
  wrap.className = 'actions';
  const mk = (cls, href, label) => {
    const a = doc.createElement('a');
    a.className = 'btn ' + cls;
    a.href = href;
    a.textContent = label;
    if (href.startsWith('http')) { a.target = '_blank'; a.rel = 'noopener'; }
    if (text && onSend) a.addEventListener('click', () => onSend(text));
    wrap.appendChild(a);
  };
  mk('btn-tg', CHAT.tg, text ? 'Отправить в Telegram' : 'Написать в Telegram');
  mk('btn-viber', CHAT.viber, text ? 'Отправить в Viber' : 'Написать в Viber');
  // Номер текстом: на компьютере без Viber ссылка viber:// ничего не откроет.
  const phone = doc.createElement('p');
  phone.className = 'muted phone';
  phone.append(doc.createTextNode('Viber и телефон: '));
  const tel = doc.createElement('a');
  tel.href = CHAT.phoneTel;
  tel.textContent = CHAT.phoneText;
  phone.appendChild(tel);
  const box = doc.createElement('div');
  box.append(wrap, phone);
  return box;
}

// Блок «отправить продавцу»: кнопки чатов, подсказка о копировании и поле с текстом для ручного выделения.
// Возвращает узлы по порядку; перед ними страница ставит свой заголовок, после — свои примечания.
function sendBlock(doc, win, text) {
  const ta = doc.createElement('textarea');
  ta.id = 'message';
  ta.readOnly = true;
  ta.rows = 6;
  ta.value = text;
  const hint = doc.createElement('p');
  hint.className = 'hint';
  hint.id = 'copy-hint';
  hint.hidden = true;
  hint.setAttribute('role', 'status');
  const label = doc.createElement('label');
  label.className = 'msg-label';
  label.textContent = 'Текст сообщения';
  label.htmlFor = 'message';

  // Текст в буфер: сначала синхронно через выделение (работает и с диска), потом Clipboard API.
  const say = (copied) => {
    hint.hidden = false;
    hint.textContent = copied
      ? 'Текст подборки скопирован. Вставьте его в чат и отправьте.'
      : 'Скопируйте текст ниже и вставьте его в чат.';
  };
  function copy(t) {
    ta.value = t;
    ta.select();
    let ok = false;
    try { ok = doc.execCommand('copy'); } catch (e) { ok = false; }
    say(ok);
    if (!ok && win.navigator.clipboard) win.navigator.clipboard.writeText(t).then(() => say(true), () => say(false));
  }
  return [chatButtons(doc, text, copy), hint, label, ta];
}

// Строка под подборкой — ссылка на соседний подбор: «Ещё нужен наполнитель? Подобрать →».
// Ссылка — вся строка, а не только «Подобрать →»: экранный диктор в списке ссылок читает её без соседнего текста.
// Адрес относительный — страница рядом, так ссылка работает и с диска, и на GitHub Pages.
function crossLink(doc, href, text) {
  const p = doc.createElement('p');
  p.className = 'cross';
  const a = doc.createElement('a');
  a.href = href;
  a.textContent = text;
  p.append(a);
  return p;
}

// Анкета по шагам на адресах #step-<имя>, подборка на #result.
// opts: form, progress, back — элементы; answers() — ответы из формы; steps(a) — имена шагов для ответов;
//       answered[имя](a) — ответ на шаге есть; errors[имя] — текст ошибки (по умолчанию «Выберите вариант»);
//       stopAfter(имя, a) — после шага сразу к подборке; canShowResult(a) — можно показать подборку,
//       хотя не все шаги отвечены (стоп-ответы); showResult() — нарисовать подборку; onShowStep() — шаг показан.
function initWizard(doc, win, opts) {
  const { form, progress, back, answers, steps, answered } = opts;
  const errors = opts.errors || {};
  const stopAfter = opts.stopAfter || (() => false);
  const canShowResult = opts.canShowResult || (() => false);
  const stepOf = (h) => (h.match(/^#step-(\w+)$/) || [])[1];
  const fieldset = (name) => form.querySelector(`fieldset[data-step="${name}"]`);
  const first = () => steps(answers())[0];

  function go(hash) { if (win.location.hash === hash) render(); else win.location.hash = hash; }
  const restart = () => go(`#step-${first()}`);

  function showStep(name) {
    const list = steps(answers());
    const i = list.indexOf(name);
    form.querySelectorAll('fieldset[data-step]').forEach((f) => { f.hidden = f.dataset.step !== name; });
    form.hidden = false;
    progress.hidden = false;
    progress.textContent = `Шаг ${i + 1} из ${list.length}`;
    back.hidden = i === 0;
    const fs = fieldset(name);
    const err = fs.querySelector('.error');
    if (err) err.textContent = '';
    if (opts.onShowStep) opts.onShowStep(name);
    fs.querySelector('h2').focus();
  }

  function next() {
    const a = answers();
    const list = steps(a);
    const name = stepOf(win.location.hash) || list[0];
    if (!answered[name](a)) {
      const err = fieldset(name).querySelector('.error');
      if (err) err.textContent = errors[name] || 'Выберите вариант';
      return;
    }
    if (stopAfter(name, a)) return go('#result');
    const i = list.indexOf(name);
    go(i === list.length - 1 ? '#result' : `#step-${list[i + 1]}`);
  }

  function render() {
    const h = win.location.hash;
    const a = answers();
    const list = steps(a);
    if (h === '#result') {
      // Подборку показываем, только когда на все шаги ответили (или сработал стоп-ответ).
      if (list.some((s) => !answered[s](a)) && !canShowResult(a)) return win.location.replace(`#step-${list[0]}`);
      form.hidden = true;
      progress.hidden = true;
      return opts.showResult();
    }
    const name = stepOf(h);
    // Открыли на середине без ответов (обновление страницы, ссылка) или шага больше нет в анкете
    // (ответ поменялся, а браузер вернул «Вперёд» на старый шаг) — на первый неотвеченный шаг.
    if (!name || !list.includes(name) || list.slice(0, list.indexOf(name)).some((s) => !answered[s](a))) {
      const target = list.find((s) => !answered[s](a)) || list[list.length - 1];
      if (h !== `#step-${target}`) return win.location.replace(`#step-${target}`);
      return showStep(target);
    }
    showStep(name);
  }

  // Ответ снимает ошибку на своём шаге.
  form.addEventListener('change', (e) => {
    const fs = e.target.closest('fieldset');
    const err = fs && fs.querySelector('.error');
    if (err) err.textContent = '';
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); next(); });
  back.addEventListener('click', () => win.history.back());
  win.addEventListener('hashchange', render);

  return {
    restart,
    // Запуск: форма с чистого листа, блок «без скриптов» прячется, анкета показывается.
    start(app, nojs) {
      app.hidden = false;
      nojs.hidden = true;
      form.reset();
      render();
    },
  };
}

if (typeof module !== 'undefined') module.exports = { CHAT, nojsChat, chatButtons, sendBlock, crossLink, initWizard };
