# Принтеры чеков и кухонных тикетов (исследование, декабрь 2026)

Цель: печатать чек гостя и тикет кухни/бара из браузера (yanyin.crew, yanyin.kitchen, yanyin.hq) без установки программ, в Вьетнаме (пилот: Samarkand и Zabey, Дананг).

Оговорка: публичного рейтинга продаж POS-принтеров по Вьетнаму нет. Список ниже — модели, которые вьетнамские магазины POS-техники (An Phát, HACOM, Phúc Anh, Phong Vũ, FPT Shop, Meta.vn, MISA eShop) продают и продвигают для ресторанов и кафе. Цены — розница в VND, часто акционные. «Не проверено» — не удалось подтвердить по источникам.

## 1. Что продаётся ресторанам во Вьетнаме

| Модель | Лента | Подключение | Команды | Цена, VND | Где | Отрезчик / зуммер |
|---|---|---|---|---|---|---|
| Xprinter XP-Q805KL (Q805K — только USB) | 80 | USB + LAN | ESC/POS | ~1,2 млн | чек, кухня/бар по сети | да / не проверено |
| Xprinter XP-Q80BS / Q80C | 80 | USB + LAN | ESC/POS | ~1,0 млн | чек | да / не проверено |
| Xprinter XP-Q200L | 80 | USB + LAN | ESC/POS | ~2,0 млн | кухня (продаётся как влагостойкий) | да / не проверено |
| Xprinter XP-T80L, XP-K200L, Q260 | 80 | USB + LAN (Q260 + RS232) | ESC/POS | 1,5–1,9 млн | чек / кухня | да / не проверено |
| Xprinter XP-Q807K-UW | 80 | USB + Wi-Fi | ESC/POS | — | чек | да |
| Epson TM-T82III / TM-T82IV | 80 (58 переключается) | USB + LAN (IV + serial) | ESC/POS (ePOS-Print на LAN — проверить) | 3,5–4,2 млн | чек, кухня | да / внешний зуммер (не проверено) |
| Epson TM-m30III | 80 (58 опция) | USB + LAN + Wi-Fi + BT (зависит от SKU) | ESC/POS, ePOS-Print, Server Direct Print | цена во Вьетнаме не найдена; ~€400 в ЕС | касса, планшетный POS | да |
| Sunmi V2s / V2 Pro (терминал со встроенным принтером) | 58 | встроенный (Android 11) | Sunmi print service | 5,2 / 6,6 млн | официант, счёт у стола | нет (отрывная планка) |
| Bixolon SRP-350III | 80 | USB / LAN | ESC/POS | не проверено | чек | да |
| HPRT TP808, ATP A868-UL, Antech AP250 | 80 | USB (A868-UL: USB + LAN) | ESC/POS | ~1,0 млн | бюджетный чек | да |

Итог: **Xprinter** — массовый бюджетный сегмент с LAN (1–2 млн VND), его продают «под KiotViet, Sapo, CukCuk, POS365, iPOS». **Epson TM-T82** — стандарт среднего уровня (3,5–4 млн). **Sunmi** — типичный терминал «всё в одном» у официанта. Star во вьетнамской рознице почти не встречается.

## 2. Как браузер может печатать

| Способ | Статус | Заметки |
|---|---|---|
| **Epson ePOS SDK для JavaScript** (HTTP/HTTPS к принтеру) | Работает, **только Epson** (TM-m30/m30II/m30III, LAN-версии TM-T82 — сверить со списком SDK) | С HTTPS-страницы принтер нужен по HTTPS с самоподписанным сертификатом; персонал один раз принимает его на устройстве |
| **Epson Server Direct Print / Star CloudPRNT** (принтер сам забирает задания с нашего сервера) | Работает, браузер не нужен | Нет проблем с mixed content и локальной сетью, идеально для кухни. Нужна модель с поддержкой (TM-m30III, mC-Print3) |
| **Star WebPRNT** | mC-Print2/3 и часть TSP | Chrome 94+ блокирует HTTP-запросы с HTTPS-страниц; SSL зависит от модели и прошивки |
| **WebUSB + ESC/POS** | Chrome/Edge на Android, macOS, Linux | На **Windows** стандартный драйвер блокирует WebUSB (нужна замена через Zadig — не для продакшена) |
| **Web Bluetooth** | **Только BLE** | Дешёвые BT-принтеры работают по Classic SPP — Web Bluetooth их не видит. В iOS Safari Web Bluetooth нет |
| **Web Serial** | Только десктопный Chrome/Edge (USB-serial, BT SPP с Chrome 117) | На Android и iOS нет |
| **Встроенный принтер Sunmi** | Из обычного Chrome API нет | Нужна своя Android-оболочка (WebView/Capacitor) или RawBT (принтер виден как виртуальный BT) |
| **Raw TCP 9100** (Xprinter LAN и т. п.) | **Из браузера невозможно** | Нужен мост: **RawBT** (Android), **QZ Tray** (десктоп, WebSocket 8181, нужен сертификат подписи), PrintNode или свой агент |
| **HTTPS → HTTP в локальной сети** | Меняется | Chrome: разрешение Local Network Access (с Chrome 138, по запросу пользователя). **Safari блокирует** — iPad не достучится до HTTP-принтера |

## 3. Вьетнамский текст

Кодовые страницы ESC/POS для вьетнамского несовместимы между моделями (у Epson WPC1258 = 52, TCVN-3 = 30; у китайских клонов таблиц часто нет или номера другие, а CP1258 ломается на комбинируемых диакритиках).

**Решение: печатаем тикет картинкой.** В браузере рендерим тикет на canvas (шрифт с вьетнамскими и кириллическими глифами — Onest или Noto Sans), переводим в 1-бит, ширина 576 px для 80 мм и 384 px для 58 мм (203 dpi), отправляем ESC/POS-растром (`GS v 0`) или через ePOS `addImage`. Работает на любом принтере и на любом языке (VI, RU, EN). Текстовый режим — только запасной, для ASCII-тикетов по медленному Bluetooth.

## 4. Рекомендация

**Один рендерер (тикет → картинка → растровые байты ESC/POS) и транспорты по порядку:**

1. **Epson ePOS-Print (JS, HTTPS) + Epson Server Direct Print** — для заведений, которые оснащаем мы. Без установки, работает с Android-планшета, iPad и ПК; Server Direct Print печатает тикеты кухни прямо с сервера, даже когда браузер закрыт.
2. **Android-мост RawBT** (потом — своё маленькое приложение «yanyin print agent») — для заведений, где уже стоят Xprinter LAN/Bluetooth или Sunmi.
3. **WebUSB** — USB-принтер, подключённый прямо к Android-планшету или Mac/ChromeOS. На Windows — QZ Tray, если заведение настаивает на Windows-ПК.

**Принтеры для пилота:**

- **Касса: Epson TM-m30III** (SKU с USB + LAN + Wi-Fi/BT). Модель для планшетного POS: ePOS-Print в браузере, Server Direct Print из облака, 80/58 мм, отрезчик. Дороже Xprinter, но меньше всего рисков интеграции.
- **Кухня и бар: Epson TM-T82III или TM-T82IV, LAN** (3,5–4 млн VND, отрезчик, продаётся везде, сервис рядом). Один производитель — один транспорт для обеих станций.
- **Бюджетная альтернатива для кухни: Xprinter XP-Q200L или XP-Q805KL (LAN)**, 1,2–2 млн VND, через мост RawBT. Брать вариант с буквой «L» (LAN); обычный Q805K — только USB.

**Проверить до покупки:** поддержку ePOS-Print у TM-T82III/IV в актуальном списке Epson; наличие зуммера (встроенного или внешнего) для шумной кухни; цену TM-m30III у Epson Vietnam.

## Источники

Магазины: [MISA eShop XP-Q805KL](https://www.misaeshop.vn/41363/may-in-hoa-don-xprinter-xp-q805kl/), [HACOM Q805K](https://hacom.vn/may-in-hoa-don-xprinter-q805k-usb-lan), [An Phát Q80BS](https://www.anphatpc.com.vn/may-in-hoa-don-xprinter-xp-q80bs-2-cong-usb-lan.html), [HACOM XP-Q200L](https://hacom.vn/may-in-hoa-don-xprinter-xp-q200l), [An Phát XP-K200L](https://www.anphatpc.com.vn/may-in-hoa-don-xprinter-xp-k200l.html), [FPT XP-Q807K-UW](https://fptshop.com.vn/may-in/may-in-hoa-don-xprinter-xp-q807k-uw-usb-wifi), [Phúc Anh TM-T82III](https://www.phucanh.vn/may-in-hoa-don-sieu-thi-epson-tm-t82iii-usb-lan.html), [Phúc Anh TM-T82IV](https://www.phucanh.vn/may-in-hoa-don-epson-tm-t82iv-c31cl47412-usb-serial-lan.html), [Phong Vũ T82III](https://phongvu.vn/may-in-hoa-don-epson-t82iii-cong-ket-noi-usb-lan--s230104626), [Epson SG TM-m30III](https://www.epson.com.sg/p/C31CK50302), [Meta Sunmi V2s](https://meta.vn/may-pos-ban-hang-cam-tay-sunmi-v2s-p102901), [Meta V2 Pro](https://meta.vn/may-pos-ban-hang-cam-tay-sunmi-v2-pro-p73228), [An Phát HPRT TP808](https://www.anphatpc.com.vn/may-in-hoa-don-hprt-tp808-usb.html), [An Phát Antech AP250](https://www.anphatpc.com.vn/may-in-hoa-don-antech-ap250-use.html).

Технологии: [Epson ePOS SDK JS v2.27](https://download3.ebz.epson.net/dsc/f/03/00/15/16/08/912403dcd72ccb22fc13f41eec229b35e2a1ea9c/ov_ePOS_SDK_JavaScript_v2.27.0.pdf), [Epson TM-m30III](https://epson.com/For-Work/Printers/POS/OmniLink-TM-m30III-POS-Thermal-Receipt-Printer/p/C31CK50021), [Star CloudPRNT](https://star-m.jp/starcloudprnt-introduction.html), [Star webPRNT](https://star-m.jp/products/s_print/mcprint3/manual/en/settings/settingsWebPRNT.htm), [WebZLP: драйверы Windows](https://cellivar.github.io/WebZLP/docs/windows_driver), [WebUSBReceiptPrinter](https://github.com/NielsLeenheer/WebUSBReceiptPrinter), [Chrome: serial over Bluetooth](https://developer.chrome.com/blog/serial-over-bluetooth), [Chrome Local Network Access](https://developer.chrome.com/blog/local-network-access), [QZ Tray raw](https://qz.io/docs/raw), [RawBT](https://github.com/402d/Virtual_POS_printer), [capacitor-sunmi-printer](https://github.com/kduma-autoid/capacitor-sunmi-printer), [Epson ESC t](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/esc_lt.html), [Windows-1258](https://en.wikipedia.org/wiki/Windows-1258).

## 5. Что сделано (ADR-031, §114)

Код: `apps/web/src/lib/print/`.

- `doc.ts` — описание слипа (строки текста, линии, отступы); `slips.ts` — кухонный тикет и предчек.
- `render.ts` — рисует слип на canvas шрифтом Onest (576 точек для 80 мм, 384 для 58 мм).
- `escpos.ts` — 1-бит растр с размытием Флойда–Стейнберга, команды ESC/POS: `ESC @`, зуммер `ESC B`, растр `GS v 0` полосами по 128 строк, подача и отрезка `GS V B`.
- `drivers.ts` — `epos` (XML на `/cgi-bin/epos/service.cgi?devid=local_printer`, картинка `mode="mono"`, звук, отрезка), `webusb` (класс принтера 7, пакеты по 16 КБ), `rawbt` (ссылка `rawbt:base64,…`, только Android), `browser` (окно печати).
- `index.ts` — `print(job, doc)` отправляет на все принтеры, которые печатают это задание; если ни один не ответил — окно печати браузера.

**Настройка Epson по сети:** включить ePOS-Print в веб-настройках принтера, на планшете один раз открыть `https://<ip-принтера>` и принять сертификат. Без этого браузер не пустит запрос, и печать уйдёт в окно браузера.
