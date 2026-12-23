# abbench

![abbench: правда ли этот приём экономит токены](docs/cover.svg)

[English](README.md) | Русский

**«Этот промпт экономит 60% токенов». Правда? abbench много раз запускает Claude Code с ним и без него, на настоящих задачах со скрытыми проверками,
и честно пишет «данных мало», если это так.**

```text
$ abbench report experiments/singles-haiku.json
arm          runs  passed  checks   $/run  requests   read  written  output
plain          19   19/19  100.0%  0.0251      11.1   330k    39.0k   22.7k
plain-again    19   19/19  100.0%  0.0215      11.8   322k    36.7k   21.9k
terse          19   19/19  100.0%  0.0188      11.3   289k    33.3k   18.4k

terse: NOT ENOUGH DATA
  cost      -16.9% (-40.5% to +3.1%), 8 tasks, 2+ runs each
```

`plain` и `plain-again` это одно и то же, запущенное дважды. Разница между ними 9%. Кто запустил бы каждый по разу, «доказал» бы экономию на пустом месте.

## Что он делает

- **Одинаковая работа для всех вариантов.** Одиннадцать задач в двух небольших проектах: найти ошибку, добавить функцию, переписать код, разобраться в логе, и три длинные цепочки, где пользователь решает что-то мимоходом.
- **Скрытые проверки.** Результат оценивает проверка вне проекта, а не сам агент. `abbench verify` сначала испытывает её: она должна отклонить нетронутый проект, принять решение и поймать подложенные ошибки.
- **Честный счёт.** Запросы, чтение и запись кэша и ответы берутся из записи сессии по прайсу. Порядок запусков случайный, а одиночные задачи сравниваются так, будто кэш пуст: никто не выигрывает от того, что начал вторым.
- **Честные интервалы.** У каждого результата есть разброс с поправкой на число сравнений. В пробных расчётах, где разницы не было, ложная тревога возникала не чаще чем в 8,5% случаев.
- **Бюджет соблюдается.** `--budget` в долларах обязателен. `--max-5h` и `--max-week` остановят работу раньше, чем кончится лимит подписки. Прервать можно когда угодно, та же команда продолжит.

## Как пользоваться

Нужны Node.js 20 или новее, Python 3, git и `claude`, в который выполнен вход. **Запуски расходуют лимит подписки или деньги на API.**

```text
git clone https://github.com/cacawaca/abbench && cd abbench
node bin/abbench.js verify                                            без модели, бесплатно
node bin/abbench.js plan experiments/terse-sonnet.json                что будет запущено
node bin/abbench.js run experiments/terse-sonnet.json --budget 10 --max-5h 50
```

Чтобы проверить свой промпт, опишите его как вариант и впишите в копию эксперимента:

```json
{ "name": "my-rule", "description": "What it is", "appendSystemPrompt": "Read a file only once." }
```

Вариант может также продолжать сессию, начинать новую с записки или запускать скрипт, который её пишет. Примеры в `arms/`.

## Что мы узнали

После половины длинной задачи: продолжать ту же сессию или начать новую? Три задачи на Sonnet 5.5, по 12 запусков. Полный отчёт: [results/handoff-sonnet.txt](results/handoff-sonnet.txt).

| Вторая половина | Устные решения сохранены | Успешно | Стоимость против продолжения |
|---|---|---|---|
| та же сессия | 47/48 | 10/12 | |
| записка [shiftbook](https://github.com/cacawaca/shiftbook), составленная скриптом | 48/48 | 12/12 | +4% (от -11% до +21%), не решено |
| записка по форме, написанная моделью | 48/48 | 10/12 | +24% (от +2% до +49%) |
| то же телеграфным стилем | 48/48 | 12/12 | +25% (от +5% до +51%) |
| только сам проект | 32/48 | 5/12 | -4% (от -19% до +14%), не решено |

- Что вы сказали, а никто не записал, без записки теряется.
- Сжатый язык для записок ничего не сэкономил.
- При тёплом кэше и разговоре на 55 тысяч токенов новая сессия не была дешевле. На длинных разговорах может быть иначе, это ещё не измерено.

## Ограничения

- От трёх до восьми задач говорят кое-что об этих задачах. Если их меньше пяти, отчёт предупреждает.
- Почти все задачи решает и обычный вариант, поэтому «хуже» abbench находит легче, чем «лучше».
- В длинных задачах решения стоят в конце коротких сообщений. Это удобно запискам, которые цитируют пользователя, как у shiftbook, а у него и у abbench один автор.
- Три из четырёх неудач в первой и третьей строке таблицы вызвала одна проверка, формулировка которой спорит с более ранним указанием.
- Агенты работают во временных копиях с готовым списком разрешённых команд. Это не песочница. Записи запусков остаются в `~/.claude/projects`, в папках с `projects-ab-` в имени.

## Лицензия

<!-- family -->
## Другие инструменты

Маленькие, без зависимостей, каждый делает одно дело.

| | |
| :- | :- |
| **Экономия токенов** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [jsonslim](https://github.com/cacawaca/jsonslim) · [schemabrief](https://github.com/cacawaca/schemabrief) |
| **Дизайн** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [contrastfix](https://github.com/cacawaca/contrastfix) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Безопасность** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Код и агенты** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Разработка ИИ-приложений** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [minieval](https://github.com/cacawaca/minieval) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Тексты и данные** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [readmeproof](https://github.com/cacawaca/readmeproof) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

MIT
