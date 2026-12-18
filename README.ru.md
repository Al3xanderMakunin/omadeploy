# OmaDeploy

[English version](README.md)

![Превью OmaDeploy со списком сервисов Dokploy в панели Omarchy](preview.webp)

OmaDeploy — виджет Omarchy 4.5 и 4.6+ для Dokploy. Он показывает статистику проектов
и сервисов, историю деплоев и список серверов. Из панели можно найти сервис,
посмотреть логи приложения и подтвердить операцию с приложением или Compose-стеком.

Счётчики используют статусы Dokploy. Статус `done` означает успешный деплой.
Состояние контейнера проверяется отдельно. Когда API принимает запрос на деплой,
результат можно посмотреть в истории.

## Установка

Нужны Omarchy 4.5 или 4.6+, Node.js 22.18 или новее и `secret-tool` с работающим
поставщиком Secret Service.

Скачайте архив из релиза GitHub. Перед установкой проверьте подписанную
аттестацию сборки через авторизованный [GitHub CLI](https://cli.github.com/).
В каталоге загрузок выполните:

```sh
gh attestation verify omadeploy-1.0.1.tar.gz \
  --repo Al3xanderMakunin/omadeploy \
  --signer-workflow Al3xanderMakunin/omadeploy/.github/workflows/ci.yml \
  --source-ref refs/tags/v1.0.1 \
  --deny-self-hosted-runners &&
tar -xzf omadeploy-1.0.1.tar.gz &&
cd omadeploy-1.0.1 &&
./install.sh
```

Аттестация связывает архив с этим репозиторием, его workflow выпуска и тегом
версии. Файл `.sha256` создаётся той же сборкой, поэтому он выявляет только
повреждение при загрузке и не подтверждает происхождение архива.

Из локальной копии репозитория запустите `./install.sh` в каталоге проекта.

Для обновления запустите тот же установщик. Он сохраняет `instance.json`,
API-ключи и положение виджета в панели. Если Omarchy всё ещё показывает
старый интерфейс, выполните `omarchy restart shell` в разблокированной сессии.
Параметр `--no-enable` копирует плагин и CLI без изменений панели.

Для новой установки из Marketplace добавьте репозиторий через Omarchy,
затем запустите комплектный установщик, чтобы добавить CLI и виджет на панель:

```sh
omarchy plugin add https://github.com/Al3xanderMakunin/omadeploy.git
"${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/plugins/makunin.omadeploy/install.sh"
```

## Подключение Dokploy

Создайте API-ключ в Dokploy в разделе **Settings → Profile → API/CLI Keys**.
Передайте команде HTTPS-адрес инстанса и введите ключ по запросу:

```sh
omadeploy configure https://dokploy.example.com
```

Ключ хранится в Secret Service отдельно для каждого адреса. В `instance.json`
хранятся адреса и настройки. После подключения виджет читает `project.all`
раз в минуту. Левый клик открывает панель, правый обновляет данные.

Чтобы выключить виджет и остановить опрос API, выполните:

```sh
omarchy plugin disable makunin.omadeploy
```

## Действия и логи

Кнопка **«Действия»** открывает управление выбранным сервисом. Для приложений
доступны деплой, запуск, остановка, перезапуск и логи. Для Compose-стеков
доступны деплой, запуск и остановка. Операции в панели требуют подтверждения.
При просмотре логов приложения последние 150 строк обновляются каждые 5 секунд.

Для открытия с клавиатуры добавьте свободное сочетание в пользовательский
файл привязок Hyprland, затем перезагрузите конфигурацию и проверьте ошибки.

```lua
o.bind("SUPER + ALT + D", "OmaDeploy", { panel = "makunin.omadeploy" })
```

## CLI

Установщик добавляет `omadeploy` в `~/.local/bin`. Этот каталог должен быть
в `PATH`. CLI использует те же настройки и ключи, что и виджет.

```sh
omadeploy status
omadeploy instances
omadeploy servers
omadeploy projects
omadeploy apps
omadeploy deploy backend
omadeploy start backend
omadeploy stop backend
omadeploy restart backend
omadeploy logs backend -f
omadeploy logs stack -f --container=0123456789ab
```

Списки и результаты операций выводятся в JSON, логи — обычным текстом. Если
имена совпадают, укажите ID сервиса. Команда управления из CLI сразу
отправляется в Dokploy. Режим `-f` опрашивает API каждые три секунды и выводит
новые строки.

## Несколько инстансов и мониторинг

Добавьте ещё один инстанс командой `omadeploy configure https://second.example.com`.
Первый настроенный инстанс используется по умолчанию. Когда инстансов два
или больше, в панели появляется переключатель. В CLI укажите
`--instance=https://second.example.com`.

Вкладка **«Деплои»** показывает до 50 последних записей, доступных API-ключу.
Вкладка **«Серверы»** показывает статусы из Dokploy.

Уведомления об успешных и неудачных деплоях включаются отдельно:

```sh
omadeploy alerts on
omadeploy alerts off
```

С включёнными уведомлениями виджет раз в минуту проверяет историю выбранного
инстанса. Первый успешный запрос запоминает текущие записи. Последующие
проверки сообщают о новых завершившихся деплоях. SQLite хранит время последнего
обработанного завершения для каждого инстанса в `$XDG_STATE_HOME/omadeploy`
или в `~/.local/state/omadeploy` по умолчанию.

Для сбора метрик нужен агент мониторинга Dokploy, доступный по доверенному
HTTPS-адресу. Найдите ID сервера, добавьте адрес агента и введите его токен
по запросу:

```sh
omadeploy servers
omadeploy configure-metrics your-server-id https://metrics.example.com
omadeploy metrics your-server-id
```

После настройки у сервера появится кнопка **«Метрики»**. Плагин читает
`/metrics?limit=1` по запросу и отправляет на адрес агента только его токен.

## Диагностика

- При отказе в доступе проверьте API-ключ и разрешения на проекты, деплои и серверы.
- Доступность логов и метрик зависит от версии и конфигурации Dokploy.
- [Документация Dokploy REST API](https://docs.dokploy.com/docs/api)

## Сборка и выпуск

```sh
node dokploy.test.ts
bash scripts/test-package.sh
bash scripts/package.sh
```

Архив и контрольная сумма появятся в `dist/`. Тег, совпадающий с версией
манифеста, запускает CI, аттестует архив и создаёт черновик релиза GitHub.


## Удаление

Скопируйте `instance.json` из каталога плагина, если хотите сохранить настройки
подключения. Выполните `omarchy plugin remove makunin.omadeploy` и удалите
файл запуска `omadeploy` из `~/.local/bin` или `OMADEPLOY_BIN_DIR`.
Сохранённые ключи можно отдельно удалить через менеджер Secret Service.
