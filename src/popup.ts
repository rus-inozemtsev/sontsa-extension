/**
 * Window that opens and captures the page when the user clicks the icon of the extension.
 *
 * @see https://developer.chrome.com/docs/extensions/reference/api/tabs#method-query
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/write
 * @see https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code
 */
import { api } from "./browser";
import { capturePage, ForbiddenPageError, type Picture } from "./capture";
import {
  type Language,
  LANGUAGES,
  loadLanguage,
  type Messages,
  saveLanguage,
} from "./messages";
import { openPicture, savePicture, SontsaError } from "./sontsa";
import { findUpdate } from "./update";

/** Address from which the app can be downloaded. */
const DOWNLOAD_URL =
  "https://github.com/rus-inozemtsev/sontsa-desktop/releases/latest";

/** Address of the website of the app. */
const SITE_URL = "https://sontsa.plotno.by";

/** Address of the website of the studio. */
const STUDIO_URL = "https://plotno.by";

/** Path of the steps of the update on the website of the studio. */
const UPDATE_PATH = "/docs/sontsa/browser-extension#update";

/** Largest height of the preview, in pixels. */
const PREVIEW_LIMIT = 16_000;

const IS_MAC = navigator.userAgent.includes("Mac");
const IS_SAFARI = api.runtime.getURL("").startsWith("safari-web-extension:");

/** Groups of buttons. */
type Screen = "busy" | "actions" | "problem";

function get<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`There is no element "${id}"`);
  }
  return element as T;
}

const preview = get("preview");
const canvas = get<HTMLCanvasElement>("canvas");
const openButton = get<HTMLButtonElement>("open");
const saveButton = get<HTMLButtonElement>("save");
const install = get<HTMLAnchorElement>("install");

let language = loadLanguage();
let screen: Screen = "busy";
/** Selects the text of the status in the current language. */
let status: { select: (texts: Messages) => string; isError: boolean } = {
  select: () => "",
  isError: false,
};
let picture: (Picture & { name: string }) | undefined;
/** Whether an action is running, so that a repeated key does not start it again. */
let isBusy = false;
/** New version of the extension. */
let update: string | undefined;

/** Shows the current status. */
function renderStatus() {
  const element = get("status");
  element.textContent = status.select(LANGUAGES[language]);
  element.classList.toggle("error", status.isError);
  element.setAttribute("role", status.isError ? "alert" : "status");
}

function setStatus(select: (texts: Messages) => string, isError = false) {
  status = { select, isError };
  renderStatus();
}

/** Shows the button of the new version. It stays hidden during a capture, which a new tab would stop. */
function renderUpdate() {
  const button = get("update");
  button.hidden = !update || screen === "busy";
  const label = button.querySelector("span");
  if (label && update) {
    label.textContent = LANGUAGES[language].update(update);
  }
}

function show(next: Screen) {
  screen = next;
  renderUpdate();
  for (const id of ["busy", "actions", "problem"]) {
    get(id).hidden = id !== next;
  }
  const main = IS_MAC ? openButton : saveButton;
  ({ busy: get("cancel"), actions: main, problem: get("again") })[next].focus();
}

/** Builds the name of the file from the address of the page and the local time. */
function getFileName(url: string) {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  const [date, time] = local.toISOString().slice(0, 19).split("T");
  const host = new URL(url).hostname.replace(/^www\./, "");
  const site = host.replace(/[^\p{L}\p{N}.-]/gu, "") || "page";
  return `sontsa-${site}-${date}-${time.replaceAll(":", "-")}.png`;
}

/** Draws the finished rows in the preview and scrolls to them. */
function drawPreview(rows: HTMLCanvasElement, top: number) {
  const scale = canvas.width / rows.width;
  const context = canvas.getContext("2d");
  context?.drawImage(
    rows,
    0,
    top * scale,
    canvas.width,
    Math.ceil(rows.height * scale),
  );
  preview.scrollTop =
    ((top + rows.height) * scale * canvas.clientWidth) / canvas.width -
    preview.clientHeight;
}

/** Shows the size of the picture. */
function renderSize() {
  if (!picture) {
    return;
  }
  const { width, height, blob } = picture;
  const megabytes = new Intl.NumberFormat(language, {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 1,
  }).format(Math.max(0.1, blob.size / 1_000_000));
  get("size").textContent = `${width} × ${height}, ${megabytes}`;
}

/**
 * Captures the page of the active tab.
 *
 * - shows each finished part in the preview
 * - offers what to do with the picture
 * - explains a failure
 */
async function capture() {
  install.hidden = true;
  setStatus((texts) => texts.preparing);
  show("busy");
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined || !tab.url) {
      throw new ForbiddenPageError("The tab has no page");
    }
    const { id, windowId } = tab;
    const result = await capturePage(
      { id, windowId },
      {
        onStart(pictureWidth, pictureHeight) {
          preview.hidden = false;
          canvas.width = canvas.clientWidth * devicePixelRatio;
          canvas.height = Math.min(
            PREVIEW_LIMIT,
            Math.ceil((pictureHeight * canvas.width) / pictureWidth),
          );
        },
        onTile: (index, count) =>
          setStatus((texts) => texts.capturing(index + 1, count)),
        onRows: drawPreview,
      },
    );
    picture = { ...result, name: getFileName(tab.url) };
    preview.scrollTop = 0;
    renderSize();
    setStatus(() => "");
    get("note").hidden = !result.isCut;
    show("actions");
  } catch (error) {
    console.error(error);
    preview.hidden = true;
    const isForbidden = error instanceof ForbiddenPageError;
    setStatus((texts) => (isForbidden ? texts.forbidden : texts.failed), true);
    show("problem");
  }
}

/** Runs one action with the picture at a time and shows its result. */
async function run(
  action: (
    current: NonNullable<typeof picture>,
  ) => Promise<(texts: Messages) => string>,
) {
  if (isBusy || !picture) {
    return;
  }
  isBusy = true;
  install.hidden = true;
  try {
    setStatus(await action(picture));
  } catch (error) {
    console.error(error);
    const isMissing =
      error instanceof SontsaError && error.code === "not_installed";
    setStatus(
      (texts) => (isMissing ? texts.notInstalled : texts.actionFailed),
      true,
    );
    install.hidden = !isMissing;
  } finally {
    isBusy = false;
  }
}

/** Opens the picture in the app and closes the window. */
function open() {
  return run(async ({ blob }) => {
    setStatus((texts) => texts.opening);
    await openPicture(blob);
    window.close();
    return () => "";
  });
}

/** Saves the picture as a file. Safari does not download files of extensions, so the app part saves it. */
function save() {
  return run(async ({ blob, name }) => {
    if (IS_SAFARI) {
      await savePicture(blob, name);
    } else {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
    }
    return (texts) => texts.saved;
  });
}

function copy() {
  return run(async ({ blob }) => {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    return (texts) => texts.copied;
  });
}

/** Returns the part of an address that chooses the current language. */
function getLanguagePath() {
  return language === "en" ? "" : `/${language}`;
}

/** Looks for a new version and shows its button. */
async function checkUpdate() {
  update = await findUpdate();
  renderUpdate();
}

/** Opens the steps of the update in a new tab and closes the window. */
async function openUpdate() {
  await api.tabs.create({ url: STUDIO_URL + getLanguagePath() + UPDATE_PATH });
  window.close();
}

/**
 * Handles the keys of the window.
 *
 * - finds letters by the position of the key, so that they work in every layout
 * - leaves Enter to the focused button, except the main action
 */
function handleKey(event: KeyboardEvent) {
  if (event.repeat || event.altKey || event.shiftKey) {
    return;
  }
  const isPreview =
    document.activeElement === document.body ||
    document.activeElement === preview;
  const actions: Record<string, (() => unknown) | undefined> = {
    Escape: () => window.close(),
    KeyL: chooseNextLanguage,
    KeyS: screen === "actions" ? save : undefined,
    KeyC: screen === "actions" ? copy : undefined,
    KeyU: update && screen !== "busy" ? openUpdate : undefined,
    Enter: isPreview && screen === "actions" && IS_MAC ? open : undefined,
  };
  const action = actions[event.code];
  if (action) {
    event.preventDefault();
    action();
  }
}

/** Writes all texts in the current language. */
function translate() {
  const texts = LANGUAGES[language];
  document.documentElement.lang = language;
  for (const id of ["open", "save", "copy", "cancel", "again"] as const) {
    const label = get(id).querySelector("span");
    if (label) {
      label.textContent = texts[id];
    }
  }
  get("title").textContent = texts.feature;
  get("note").textContent = texts.cut;
  preview.setAttribute("aria-label", texts.preview);
  install.textContent = texts.install;
  get("languages").setAttribute("aria-label", texts.languages);
  for (const button of get("languages").children) {
    button.setAttribute("aria-pressed", String(button.id === language));
  }
  const path = getLanguagePath();
  get<HTMLAnchorElement>("website").href = SITE_URL + path;
  get<HTMLAnchorElement>("studio").href = STUDIO_URL + path;
  renderStatus();
  renderSize();
  renderUpdate();
}

/** Changes the language of the window and remembers it. */
function chooseLanguage(next: Language) {
  language = next;
  saveLanguage(next);
  translate();
}

/** Chooses the next language of the switcher. */
function chooseNextLanguage() {
  const codes = Object.keys(LANGUAGES) as Language[];
  chooseLanguage(codes[(codes.indexOf(language) + 1) % codes.length]);
}

/** Adds the buttons that choose the language. */
function createLanguages() {
  for (const code of Object.keys(LANGUAGES) as Language[]) {
    const button = document.createElement("button");
    button.id = code;
    button.type = "button";
    button.tabIndex = 0;
    button.textContent = code;
    button.addEventListener("click", () => chooseLanguage(code));
    get("languages").append(button);
  }
}

createLanguages();
translate();
install.href = DOWNLOAD_URL;
openButton.hidden = !IS_MAC;
if (!IS_MAC) {
  saveButton.className = "ui-button ui-button-primary";
}
openButton.addEventListener("click", open);
saveButton.addEventListener("click", save);
get("copy").addEventListener("click", copy);
get("cancel").addEventListener("click", () => window.close());
get("again").addEventListener("click", capture);
get("update").addEventListener("click", openUpdate);
document.addEventListener("keydown", handleKey);
void capture();
void checkUpdate();
