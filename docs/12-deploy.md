# Выкладка: пять сайтов на Cloudflare (ADR-022)

Код один, сайтов пять. Каждый — отдельный проект Cloudflare (Workers со статикой), подключённый к одному репозиторию `yanyin.crm`. Каждый коммит в выбранную ветку сам пересобирает все пять сайтов.

| Проект Cloudflare | Что внутри | Временный адрес | Адрес после покупки домена |
|---|---|---|---|
| `yanyin-menu` | Меню гостя (QR) | yanyin-menu.satoshi-miyamoto78.workers.dev/m/<заведение> | menu.<домен> |
| `yanyin-crew` | Официант, повар, вход сотрудника | yanyin-crew.satoshi-miyamoto78.workers.dev | crew.<домен> |
| `yanyin-kitchen` | Экран кухни и бара | yanyin-kitchen.satoshi-miyamoto78.workers.dev | kitchen.<домен> |
| `yanyin-hq` | Кабинет владельца, новое заведение | yanyin-hq.satoshi-miyamoto78.workers.dev | hq.<домен> |
| `yanyin-core` | Панель платформы | yanyin-core.satoshi-miyamoto78.workers.dev | core.<домен> |
| `yanyin-site` | Сайт продукта (`apps/site`, статичный, без сборки) | yanyin-site.satoshi-miyamoto78.workers.dev | <домен> и www.<домен> |

**Статус (3 декабря 2026):** все шесть проектов созданы в аккаунте Cloudflare и подключены к репозиторию (ветка `claude/brave-heisenberg-sc94ur`). Сайты приложений пересобираются, когда push меняет `apps/web`, `packages` или файлы pnpm; сайт продукта — когда меняется `apps/site`; правки `docs/` ничего не пересобирают (Build watch paths). Сборки идут по очереди, новая заменяет ждущую в очереди (статус «skipped»). Claude управляет ими через коннектор Cloudflare (Workers Builds API): создать проект, запустить сборку, прочитать логи.

## Создать проект (один раз на каждую поверхность)

Cloudflare → Compute (Workers & Pages) → Create → Import a repository → `yanyin.crm`. Пример для `crew`, для остальных меняется только слово `crew`:

- **Project name:** `yanyin-crew` — по этим именам сайты ссылаются друг на друга.
- **Build command:** `node apps/web/scripts/build-surface.mjs crew`
- **Deploy command:** `npx wrangler deploy --assets=apps/web/dist/crew --name=yanyin-crew --compatibility-date=2026-11-01`
- **Preview command:** `npx wrangler versions upload --assets=apps/web/dist/crew --name=yanyin-crew --compatibility-date=2026-11-01`
- **Enable Preview builds:** выключено.
- **Build variables:** `NODE_VERSION` = `22`, `PNPM_VERSION` = `10.28.0`.
- **Ветка:** в настройках проекта → Build → Branch: рабочая ветка (пока `claude/brave-heisenberg-sc94ur`, потом `main`).

Адрес сайта: `https://yanyin-crew.satoshi-miyamoto78.workers.dev`. Если аккаунт Cloudflare сменится, адреса задаются переменной `NEXT_PUBLIC_WORKERS_HOST`.

## Сайт продукта (`yanyin-site`)

Сайт — один статичный файл `apps/site/index.html` и картинки в `apps/site/assets`, сборки нет. Проект создаётся так же, как остальные, с отличиями:

- **Project name:** `yanyin-site`
- **Build command:** пусто (или `true`)
- **Deploy command:** `npx wrangler deploy --assets=apps/site --name=yanyin-site --compatibility-date=2026-11-01`
- После покупки домена подключить корень домена и `www`.

**Демо внутри сайта (`apps/site/demo`).** Рабочие сайты (`yanyin-menu`, `crew`, `kitchen`, `hq`, `core`) работают без демо (ADR-034), поэтому все ссылки «Демо» на сайте продукта ведут в статичную демо-сборку по адресу `/demo/`: `samarkand.html?table=7`, `zabey.html?table=3`, `crew.html`, `kitchen.html`, `hq.html`. Это та же сборка, что в артефактах, на тестовых данных пилота. Пересобрать после заметных изменений в приложениях: `python3 apps/web/scripts/build-demo.py apps/site/demo` (около 5,5 МБ), затем закоммитить — сайт выложится сам.

Экраны на сайте — снимки демо. Когда интерфейс заметно изменится, их пересняли и положили в `apps/site/assets/screens` (webp, ширина 600 px для телефона, 1600 px для планшета и компьютера).

## Когда купим домен

1. В каждом проекте → Custom domains → добавить `crew.<домен>` (и т. д.).
2. В каждом проекте добавить переменную `NEXT_PUBLIC_DOMAIN` = `<домен>` и пересобрать — ссылки между сайтами перейдут на новые адреса.

## Установка на телефон

Открыть адрес сайта → меню браузера → «Добавить на главный экран» (Android: «Установить приложение»). Иконка `y`, имя «yanyin crew» / «yanyin hq» / «yanyin kitchen» / «yanyin core», открывается без адресной строки. Меню гостя не устанавливается — гость открывает его по QR.

## Проверка сборки у себя

```bash
node apps/web/scripts/build-surface.mjs crew
```

Демо-ссылка в claude.ai собирается по-старому (`apps/web/scripts/build-demo.py`) и не меняется.
