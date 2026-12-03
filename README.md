# ZooMag: подборщик корма (MVP)

Страница-демо: покупатель отвечает на вопросы о питомце и видит до 5 сухих кормов с нормой в день,
а потом одной кнопкой отправляет подборку продавцу в Telegram или Viber. Задача и все решения
описаны в issue #1, исходный дизайн лежит в `spec.md` (если они расходятся, верна карточка).

## Что где лежит

| Путь | Что там |
|---|---|
| `index.html` | Страница одним файлом: всё встроено, работает с диска и на GitHub Pages |
| `src/picker.js` | Подбор: чистые функции `pick`, `summary`, `message` |
| `src/app.js` | Анкета, подборка, отправка в чат |
| `data/rules.json` | Правила подбора и тексты (сейчас черновик, ждёт владельца) |
| `data/catalog.json` | Каталог: признаки кормов. Собирается скриптом, руками не правят |
| `data/owner/` | Данные владельца: `classes.json` (классы из таблицы владельца, собирается скриптом), `class-aliases.json` (корм → карточки таблицы, если название другое), `classes-manual.json` (классы со слов владельца, важнее таблицы), `compositions.json` (составы с фото упаковок, важнее WB), `out-of-stock.json`, `catalog-overrides.json` |
| `docs/catalog/catalog-review.csv` | Сверка каталога: что спорно и почему |
| `shared/` | Копии из `zoomag-landing` (нормы, калькулятор, чтение xlsx, тема). Руками не править |
| `tools/` | Скрипты синхронизации, сборки каталога и страницы |
| `tests/check.mjs` | Проверка аллергенов, сборки страницы и совпадения с лендингом |

## Команды

```
node tools/sync-from-landing.mjs [путь к лендингу]   # обновить shared/ (по умолчанию ../zoomag-landing)
node tools/import-classes.mjs <таблица классов xlsx> # классы; корма не из таблицы в каталог не попадают
node tools/build-catalog.mjs <путь к xlsx WB>        # пересобрать каталог и CSV сверки
node tools/build.mjs                                 # встроить всё в index.html
node tests/check.mjs                                 # проверка перед push
```

Порядок при правке норм: правка и push лендинга → `sync-from-landing` → `build-catalog` → `build` → `check` → push MVP.
Новая таблица классов: `import-classes` → `build-catalog` → `build` → `check`.
Правка правил или данных владельца: `build-catalog` (если менялись файлы в `data/owner/`) → `build` → `check`.
