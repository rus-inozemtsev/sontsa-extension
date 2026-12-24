# Sontsa for Chrome and Safari

A browser extension of the [Sontsa](https://github.com/rus-inozemtsev/sontsa) screenshot app. It captures a whole web page, from top to bottom, in one picture. You can open the picture in the app to mark it up and share it, or save and copy it without the app.

## Install

### Chrome

1. Download [`sontsa-extension-chrome.zip`](https://github.com/rus-inozemtsev/sontsa-extension/releases/latest/download/sontsa-extension-chrome.zip) and unpack it into a folder that you will keep.
2. Open `chrome://extensions` and turn on "Developer mode".
3. Click "Load unpacked" and choose the folder.
4. Pin Sontsa with the puzzle icon in the toolbar.

When there is a new version, the window of the extension shows a button with its number, which opens [the steps of the update](https://plotno.by/docs/sontsa/browser-extension#update): replace the files in the folder and click the reload icon of Sontsa on `chrome://extensions`.

To open pictures in the app, you need [Sontsa for Mac](https://github.com/rus-inozemtsev/sontsa-desktop/releases/latest) 0.4.0 or newer. Open it once, so that Chrome finds it.

### Safari

The extension is inside Sontsa for Mac 0.4.0 or newer and needs Safari 18.4 or newer. Open Safari, then Settings → Extensions, and turn on Sontsa. The app updates it.

## Use

Click the icon, or press `⌃⇧S`, on the page. The extension scrolls through the page, captures it and returns to the place where you were. The keys can be changed on `chrome://extensions/shortcuts` in Chrome.

| Keys    | Action                                    |
| ------- | ----------------------------------------- |
| `Enter` | Opens the picture in Sontsa               |
| `S`     | Saves the picture to the downloads folder |
| `C`     | Copies the picture                        |
| `L`     | Changes the language                      |
| `U`     | Opens the steps of the update             |
| `Esc`   | Closes the window, also stops the capture |

- Keep the window of the extension open and do not switch tabs during the capture. Chrome allows two captures per second, so a page of twenty screens takes about ten seconds.
- Content that loads on scrolling is loaded first.
- Headers that stick to the window appear once. A panel at the bottom of the window appears at the end of the page.
- If the page itself does not scroll, but a large part of it does, this part is captured in full.
- The picture has the resolution of the screen. A very long page is captured with one pixel per point. A page that is still too long is cut, and the window says so.
- The window is in English, Belarusian and Russian. It starts in the language of the browser and remembers the one you choose.

It does not capture the content that scrolls inside small blocks and frames, and the pages that browsers close to extensions, such as the settings and the extension stores.

## Privacy

- The extension reads a page only after a click, and only that page: it has the permission `activeTab` and no access to websites. It has no background script.
- The picture stays on your computer. The extension stores only the chosen language and the latest version.
- When you open the window, an extension that was installed by hand asks GitHub for the latest version, at most once a day. GitHub sees your IP address. The extension from Safari or from a store makes no network requests, because it is updated for you.
- `nativeMessaging` passes the picture to the Sontsa app when you press "Open in Sontsa", and in Safari also when you save it. `scripting` scrolls the page.

## Development

```bash
bun install
bun run build
```

`dist/chrome` is the extension for Chrome. The `key` in `src/manifest.json` keeps its identifier the same on every computer. The app accepts only this identifier, see `native_host.rs` in [sontsa-desktop](https://github.com/rus-inozemtsev/sontsa-desktop).

| File             | Purpose                                                                |
| ---------------- | ---------------------------------------------------------------------- |
| `src/page.ts`    | Runs in the page: scrolls it, loads its content, hides repeats         |
| `src/plan.ts`    | Splits the page into captures and limits the size                      |
| `src/capture.ts` | Takes the captures and joins them                                      |
| `src/png.ts`     | Writes the picture row by row, so its size does not depend on a canvas |
| `src/sontsa.ts`  | Passes the picture to the app in parts                                 |

`bun run build:safari` makes `dist/SontsaExtension.appex` for sontsa-desktop. It needs the command line tools of Xcode and the Developer ID certificate in `APPLE_SIGNING_IDENTITY`.

`bun icons` makes the icons from the icon of the Mac app. `store` has the texts and the pictures for the extension stores.

## Checks

`bun install` sets up a pre-commit hook that runs the linter, the formatter and the type checker of Bun:

```bash
bun run check
```

```bash
bun run test
```

The tests in Google Chrome run without a window, with a temporary profile and pages of a local server. A small program stands in for the app:

```bash
bun run test:browser
```

## License

[PolyForm Strict License 1.0.0](LICENSE) with [additional permissions](ADDITIONAL-PERMISSIONS.md). The font Commissioner has its own license, `src/fonts/OFL.txt`.
