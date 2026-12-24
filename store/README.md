# Texts for the extension stores

The Chrome Web Store needs the archive `dist/sontsa-extension-chrome.zip`, the icon `icons/128.png` and the pictures from this folder. The App Store needs a separate app with the extension, signed with a certificate for the App Store. The extension for Safari now comes inside Sontsa for Mac.

Remove `key` from the manifest if the store refuses it. The store then gives the extension another identifier, which has to be added to `native_host.rs` in sontsa-desktop.

- Category: Tools
- Website: https://sontsa.plotno.by
- Privacy policy: https://sontsa.plotno.by/legal/privacy

## Single purpose

Captures a whole web page in one picture.

## Permissions

- `activeTab`: captures the page on which the user clicks the icon.
- `scripting`: scrolls this page to capture all of it and returns it to its place.
- `nativeMessaging`: passes the picture to the Sontsa app on the same computer when the user asks for it.

The extension collects no data, makes no network requests and runs no remote code. Only a copy that was installed by hand asks GitHub for the latest version.

## English

Capture a whole web page, from top to bottom, with one click.

- Loads the content that appears on scrolling and shows sticky headers once
- Saves or copies the picture without an app and without an account
- Opens the picture in Sontsa for Mac, where you can add arrows and texts and send a link
- Works from the keyboard
- The picture stays on your computer
- Source code is open under PolyForm Strict 1.0.0 with additional permissions

## Беларуская

Здымайце старонку цалкам, ад пачатку да канца, адным націскам.

- Загружае тое, што з’яўляецца пры пракрутцы, і паказвае замацаваныя шапкі адзін раз
- Захоўвае або капіюе здымак без праграмы і без рэгістрацыі
- Адкрывае здымак у Sontsa для Mac, дзе можна дадаць стрэлкі і тэксты і даслаць спасылку
- Працуе з клавіятуры
- Здымак застаецца на вашым камп’ютары
- Адкрыты код, ліцэнзія PolyForm Strict 1.0.0 з дадатковымі дазволамі

## Русский

Снимайте страницу целиком, от начала до конца, одним нажатием.

- Загружает то, что появляется при прокрутке, и показывает закреплённые шапки один раз
- Сохраняет или копирует снимок без приложения и без регистрации
- Открывает снимок в Sontsa для Mac, где можно добавить стрелки и тексты и отправить ссылку
- Работает с клавиатуры
- Снимок остаётся на вашем компьютере
- Открытый код, лицензия PolyForm Strict 1.0.0 с дополнительными разрешениями
