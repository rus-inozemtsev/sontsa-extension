/**
 * Tests the extension in Google Chrome without a window and with a temporary profile.
 * A small program stands in for the app.
 * SCREENSHOTS is a folder for pictures of the window and of the pages.
 *
 * @see https://pptr.dev/guides/chrome-extensions
 * @see https://pptr.dev/api/puppeteer.extension
 * @see https://bun.com/docs/test/writing-tests
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import puppeteer, {
  type Browser,
  type Extension,
  type Page,
} from "puppeteer-core";
import manifest from "../src/manifest.json";

setDefaultTimeout(90_000);

const CHROME =
  process.env.CHROME ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SCREENSHOTS = process.env.SCREENSHOTS;
const NAME = "dev.sontsa.desktop";
const WIDTH = 1000;
const HEIGHT = 700;
const SCALE = 2;

/** Size of the page. Zero keeps the scale of the browser. */
const VIEWPORT = { width: WIDTH, height: HEIGHT, deviceScaleFactor: 0 };

/** Pixels per meter by which the app recognizes a picture of a Retina display. */
const RETINA_DENSITY = 5669;

/** Bands of different colors, so that each row of a page has a known color. */
const BANDS = `<script>
  function addBands(parent, count) {
    for (let index = 0; index < count; index++) {
      const band = document.createElement("div");
      band.style.cssText = "height:100px;background:rgb(" + (index % 200 + 20) + ",100,150)";
      parent.append(band);
    }
  }</script>`;

const HEAD = `<!doctype html><title>Page</title><style>body{margin:0}</style>${BANDS}`;

const PAGES: Record<string, string> = {
  "/long": `${HEAD}<body><script>addBands(document.body, 25)</script>`,
  "/short": `${HEAD}<body><script>addBands(document.body, 3)</script>`,
  "/pinned": `${HEAD}<body style="scroll-behavior:smooth">
    <header style="position:sticky;top:0;height:50px;background:rgb(255,0,0)"></header>
    <div id="top" style="position:fixed;top:60px;left:0;width:50px;height:50px;background:rgb(0,255,0);transition:opacity 2s"></div>
    <div id="bottom" style="position:fixed;bottom:0;left:0;width:100%;height:80px;background:rgb(0,0,255)"></div>
    <script>addBands(document.body, 25)</script>`,
  "/lazy": `${HEAD}<body><script>
    addBands(document.body, 15);
    const box = document.createElement("div");
    box.style.height = "100px";
    document.body.append(box);
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setTimeout(() => { box.style.background = "rgb(1,2,3)"; }, 50);
    }).observe(box);
    addBands(document.body, 10);
    let added = 0;
    addEventListener("scroll", () => {
      if (added < 2 && scrollY + innerHeight > document.body.scrollHeight - 10) {
        added++;
        setTimeout(() => addBands(document.body, 5), 100);
      }
    });</script>`,
  "/inner": `${HEAD}<body style="background:rgb(9,9,9)">
    <div style="height:100px;background:rgb(255,0,0)"></div>
    <div style="display:flex;height:600px">
      <div style="width:200px;background:rgb(0,255,0)"></div>
      <div id="main" style="flex:1;overflow:auto"></div>
    </div><script>addBands(document.querySelector("#main"), 15)</script>`,
  "/endless": `${HEAD}<body><script>addBands(document.body, 700)</script>`,
};

let directory: string;
let browser: Browser;
let extension: Extension;
let page: Page;
const server: Bun.Server<undefined> = Bun.serve({
  port: 0,
  fetch(request): Response {
    const { pathname } = new URL(request.url);
    const html = PAGES[pathname];
    return new Response(html, {
      status: html ? 200 : 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'",
      },
    });
  },
});

/** Calculates the identifier of the extension from its key. */
function getExtensionId() {
  return new Bun.CryptoHasher("sha256")
    .update(Buffer.from(manifest.key, "base64"))
    .digest("hex")
    .slice(0, 32)
    .replace(/./g, (digit) =>
      String.fromCharCode("a".charCodeAt(0) + Number.parseInt(digit, 16)),
    );
}

async function setHost(isInstalled: boolean) {
  const file = join(directory, "NativeMessagingHosts", `${NAME}.json`);
  if (!isInstalled) {
    await rm(file, { force: true });
    return;
  }
  await mkdir(join(directory, "NativeMessagingHosts"), { recursive: true });
  await Bun.write(
    file,
    JSON.stringify({
      name: NAME,
      description: "Sontsa",
      path: resolve(import.meta.dir, "host.ts"),
      type: "stdio",
      allowed_origins: [`chrome-extension://${getExtensionId()}/`],
    }),
  );
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "sontsa-extension-"));
  if (SCREENSHOTS) {
    await mkdir(SCREENSHOTS, { recursive: true });
  }
  await setHost(true);
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    pipe: true,
    enableExtensions: true,
    userDataDir: directory,
    args: [`--force-device-scale-factor=${SCALE}`, "--lang=en"],
    defaultViewport: VIEWPORT,
    env: { ...process.env, SONTSA_TEST_DIR: directory },
  });
  extension = await browser.installExtension(resolve("dist/chrome"));
  expect(extension.id).toBe(getExtensionId());
  page = await browser.newPage();
});

afterAll(async () => {
  await browser?.close();
  server.stop(true);
  await rm(directory, { recursive: true, force: true });
});

beforeEach(async () => {
  await rm(join(directory, "opened.png"), { force: true });
});

/** Clicks the icon of the extension and returns its window. */
async function click(): Promise<Page> {
  await extension.triggerAction(page);
  const target = await browser.waitForTarget((candidate) =>
    candidate.url().startsWith(`chrome-extension://${extension.id}/popup`),
  );
  return target.asPage();
}

async function shoot(popup: Page, name: string) {
  if (SCREENSHOTS) {
    await popup.screenshot({ path: `${SCREENSHOTS}/${name}.png` });
  }
}

/** Presses a key and waits until the window closes itself. */
async function finish(popup: Page, key: "Enter" | "Escape") {
  const closed = new Promise((done) => popup.once("close", done));
  await popup.keyboard.press(key).catch(() => undefined);
  await closed;
}

/** Lists the elements of the page with their inline styles, whose order does not matter. */
function readStyles() {
  return page.$$eval("*", (elements) =>
    (elements as HTMLElement[])
      .map(({ tagName, style, attributes }) =>
        [
          tagName,
          attributes.length,
          ...[...style]
            .map((name) => name + style.getPropertyValue(name))
            .sort(),
        ].join(),
      )
      .join("\n"),
  );
}

/** Opens a page, captures it and opens the picture in the app. */
async function capture(path: string, scale = SCALE) {
  await page.goto(`http://localhost:${server.port}${path}`);
  const before = await readStyles();
  const popup = await click();
  await popup.waitForSelector("#actions:not([hidden])", { timeout: 80_000 });
  await shoot(popup, path.slice(1));
  await finish(popup, "Enter");
  const isRestored = before === (await readStyles());
  const file = Bun.file(join(directory, "opened.png"));
  const bytes = Buffer.from(await file.arrayBuffer());
  if (SCREENSHOTS) {
    await Bun.write(`${SCREENSHOTS}/page-${path.slice(1)}.png`, bytes);
  }
  return { ...(await readPicture(bytes, scale)), isRestored };
}

/** Decodes a picture and returns its size and a function that reads a pixel at a point of the page. */
async function readPicture(bytes: Buffer, scale: number) {
  const reader = await browser.newPage();
  await reader.setContent("<canvas></canvas>");
  const { width, height, columns } = await reader.evaluate(
    async (data, scale) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.querySelector("canvas")!;
      canvas.width = 1;
      canvas.height = image.naturalHeight / scale;
      const context = canvas.getContext("2d")!;
      const read = (x: number) => {
        for (let top = 0; top < canvas.height; top += 1) {
          context.drawImage(image, x * scale, top * scale, 1, 1, 0, top, 1, 1);
        }
        return [...context.getImageData(0, 0, 1, canvas.height).data];
      };
      return {
        width: image.naturalWidth,
        height: image.naturalHeight,
        columns: { 10: read(10), 600: read(600) } as Record<number, number[]>,
      };
    },
    bytes.toString("base64"),
    scale,
  );
  await reader.close();
  await page.bringToFront();
  const at = (x: 10 | 600, y: number) =>
    columns[x].slice(y * 4, y * 4 + 3).join();
  const density = bytes.readUInt32BE(bytes.indexOf("pHYs") + 4);
  return { width, height, density, at };
}

const band = (index: number) => `${(index % 200) + 20},100,150`;

test("captures a page of several screens without gaps and repeats", async () => {
  const { width, height, density, at } = await capture("/long");
  expect([width, height]).toEqual([WIDTH * SCALE, 2500 * SCALE]);
  expect(density).toBe(RETINA_DENSITY);
  for (let y = 0; y < 2500; y++) {
    expect(at(600, y)).toBe(band(Math.floor(y / 100)));
  }
});

test("captures a zoomed page in the resolution of the screen", async () => {
  await page.goto(`http://localhost:${server.port}/long`);
  const popup = await click();
  await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true });
    await chrome.tabs.setZoom(tab.id!, 1.5);
  });
  await finish(popup, "Escape");
  const { height, density, at } = await capture("/long", SCALE * 1.5);
  const zoomed = await page.evaluate(() => devicePixelRatio);
  const reset = await click();
  await reset.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true });
    await chrome.tabs.setZoom(tab.id!, 1);
  });
  await finish(reset, "Escape");
  expect(zoomed).toBe(SCALE * 1.5);
  expect(height).toBe(2500 * SCALE * 1.5);
  for (let y = 0; y < 2500; y++) {
    expect(at(600, y)).toBe(band(Math.floor(y / 100)));
  }
  expect(density).toBe(RETINA_DENSITY);
});

test("captures a page that fits into the window", async () => {
  const { height, at } = await capture("/short");
  expect(height).toBe(HEIGHT * SCALE);
  expect(at(600, 299)).toBe(band(2));
  expect(at(600, 400)).toBe("255,255,255");
});

test("shows pinned elements once and restores the page", async () => {
  const { height, at, isRestored } = await capture("/pinned");
  expect(height).toBe(2550 * SCALE);
  expect(at(600, 20)).toBe("255,0,0");
  expect(at(10, 80)).toBe("0,255,0");
  for (let y = 120; y < 2470; y++) {
    expect(at(10, y)).toBe(band(Math.floor((y - 50) / 100)));
  }
  expect(at(600, 2500)).toBe("0,0,255");
  expect(isRestored).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("loads the content that appears on scrolling", async () => {
  const { height, at } = await capture("/lazy");
  expect(height).toBe(3600 * SCALE);
  expect(at(600, 1550)).toBe("1,2,3");
});

test("captures a page that scrolls inside", async () => {
  const { height, at } = await capture("/inner");
  expect(height).toBe(1600 * SCALE);
  expect(at(600, 50)).toBe("255,0,0");
  expect(at(10, 300)).toBe("0,255,0");
  expect(at(10, 1000)).toBe("9,9,9");
  for (let y = 100; y < 1600; y++) {
    expect(at(600, y)).toBe(band(Math.floor((y - 100) / 100)));
  }
});

test("returns to the previous place when the user cancels", async () => {
  await page.goto(`http://localhost:${server.port}/long`);
  await page.evaluate(() => scrollTo(0, 333));
  const popup = await click();
  await popup.waitForSelector("#preview:not([hidden])");
  await shoot(popup, "progress");
  await finish(popup, "Escape");
  await page.waitForFunction(() => scrollY === 333);
  expect(await page.$$("style")).toHaveLength(1);
});

test("explains that the app is missing and switches the language", async () => {
  await setHost(false);
  await page.goto(`http://localhost:${server.port}/short`);
  const popup = await click();
  await popup.waitForSelector("#actions:not([hidden])");
  await popup.keyboard.press("Enter");
  await popup.waitForSelector("#install:not([hidden])");
  await shoot(popup, "missing");
  for (const language of ["be", "ru"]) {
    await popup.keyboard.press("KeyL");
    expect(await popup.$eval("html", ({ lang }) => lang)).toBe(language);
    expect(
      await popup.$eval("#website", (link) => (link as HTMLAnchorElement).href),
    ).toBe(`https://sontsa.plotno.by/${language}`);
    await shoot(popup, `missing-${language}`);
  }
  await popup.click("#en");
  await setHost(true);
  await finish(popup, "Escape");
});

test("copies the picture", async () => {
  await page.goto(`http://localhost:${server.port}/short`);
  const popup = await click();
  await popup.waitForSelector("#actions:not([hidden])");
  // The clipboard of the user must stay as it is.
  await popup.evaluate(() => {
    navigator.clipboard.write = async ([item]) => {
      document.title = item.types.join();
    };
  });
  await popup.keyboard.press("KeyC");
  await popup.waitForFunction(() => document.title === "image/png");
  await finish(popup, "Escape");
});

test("explains that a page of the browser cannot be captured", async () => {
  await page.goto("chrome://version");
  const popup = await click();
  await popup.waitForSelector("#problem:not([hidden])");
  await shoot(popup, "forbidden");
  await finish(popup, "Escape");
});

test("lowers the resolution of a very long page and cuts it", async () => {
  // A tall window needs fewer captures.
  await page.setViewport({ ...VIEWPORT, height: HEIGHT * 3 });
  await page.goto(`http://localhost:${server.port}/endless`);
  const popup = await click();
  await popup.waitForSelector("#actions:not([hidden])", { timeout: 85_000 });
  await shoot(popup, "endless");
  expect(await popup.$eval("#size", (item) => item.textContent)).toStartWith(
    "1000 × 65535",
  );
  expect(
    await popup.$eval("#note", (item) => (item as HTMLElement).hidden),
  ).toBe(false);
  await finish(popup, "Escape");
});

test("offers a new version and hides the button when there is none", async () => {
  await page.goto(`http://localhost:${server.port}/short`);
  const remember = (popup: Page, version: string) =>
    popup.evaluate((version) => {
      const check = { version, time: Date.now() };
      localStorage.setItem("update", JSON.stringify(check));
    }, version);
  const first = await click();
  await first.waitForSelector("#actions:not([hidden])");
  await remember(first, "99.1.0");
  await first.close();

  const popup = await click();
  await popup.waitForSelector("#actions:not([hidden])");
  await popup.waitForSelector("#update:not([hidden])");
  expect(await popup.$eval("#update", (item) => item.textContent)).toContain(
    "99.1.0",
  );
  await shoot(popup, "update");
  const opened = browser.waitForTarget((target) =>
    target.url().includes("/docs/sontsa/browser-extension#update"),
  );
  await popup.keyboard.press("KeyU").catch(() => undefined);
  await (await (await opened).asPage()).close();
  await page.bringToFront();

  const next = await click();
  await next.waitForSelector("#actions:not([hidden])");
  await remember(next, "0.0.1");
  await next.close();
  const last = await click();
  await last.waitForSelector("#actions:not([hidden])");
  await Bun.sleep(500);
  expect(await last.$("#update:not([hidden])")).toBeNull();
  await last.close();
});
