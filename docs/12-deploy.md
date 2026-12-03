# Выкладка: пять сайтов на Cloudflare Pages (ADR-022)

Код один, сайтов пять. Каждый — отдельный проект Cloudflare Pages, подключённый к одному репозиторию `yanyin.crm`. Каждый коммит в выбранную ветку сам пересобирает все пять сайтов.

| Проект Cloudflare | Что внутри | Временный адрес | Адрес после покупки домена |
|---|---|---|---|
| `yanyin-menu` | Меню гостя (QR) | yanyin-menu.pages.dev/m/<заведение> | menu.<домен> |
| `yanyin-crew` | Официант, повар, вход сотрудника | yanyin-crew.pages.dev | crew.<домен> |
| `yanyin-kitchen` | Экран кухни и бара | yanyin-kitchen.pages.dev | kitchen.<домен> |
| `yanyin-hq` | Кабинет владельца, новое заведение | yanyin-hq.pages.dev | hq.<домен> |
| `yanyin-core` | Панель платформы | yanyin-core.pages.dev | core.<домен> |

## Создать проект (один раз на каждую поверхность)

Cloudflare → Workers & Pages → Create → Pages → Connect to Git → `yanyin.crm`.

- **Project name:** ровно как в таблице (`yanyin-crew` и т. д.) — по этим именам сайты ссылаются друг на друга.
- **Production branch:** рабочая ветка (пока `claude/brave-heisenberg-sc94ur`, потом `main`).
- **Framework preset:** None.
- **Build command:** `node apps/web/scripts/build-surface.mjs crew` (последнее слово — поверхность проекта).
- **Build output directory:** `apps/web/dist/crew` (то же слово).
- **Root directory:** пусто (корень репозитория).
- **Environment variables:** `NODE_VERSION` = `22`, `PNPM_VERSION` = `10.28.0`.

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
