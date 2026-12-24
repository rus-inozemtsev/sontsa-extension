/**
 * Scrolls and prepares the page for the captures. It runs in the page only after a click on the icon.
 *
 * @see https://developer.chrome.com/docs/extensions/develop/concepts/messaging#connect
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Document/scrollingElement
 * @see https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/loading
 * @see https://developer.mozilla.org/en-US/docs/Web/CSS/position
 */
import { api } from "./browser";
import { type Layout, MAX_SIDE } from "./plan";

/** Request of the window of the extension. */
export type PageRequest =
  | { type: "prepare" }
  | { type: "scroll"; top: number; isFirst: boolean; isLast: boolean };

/** Description of the prepared page. */
export type PageInfo = Layout & { background: string; pixelRatio: number };

/** Answer to a request: the description of the page, or its actual scroll position. */
export type PageAnswer = { page: PageInfo } | { scrollTop: number };

/** Name of the connection with the window of the extension. */
export const CONNECTION = "sontsa";

/** Pause after each step while the page loads its content, in milliseconds. */
const LOAD_PAUSE = 80;

/** Pause at the bottom of the page, in which it can add more content, in milliseconds. */
const GROWTH_PAUSE = 400;

/** Pause after a scroll, in which the page can change its header, in milliseconds. */
const SCROLL_PAUSE = 120;

/** Longest time for scrolling through the page, in milliseconds. */
const SCROLL_LIMIT = 15_000;

/** Longest time for the images that are still loading, in milliseconds. */
const IMAGE_LIMIT = 5_000;

/** Longest time for a frame, in milliseconds. */
const FRAME_LIMIT = 200;

/** Smallest part of the window that a scrolling element has to fill to be the main one. */
const MAIN_AREA = 0.5;

/** Styles that stop smooth scrolling and transitions and hide the scroll bars. */
const STYLES = `
  *, *::before, *::after {
    transition: none !important;
    scroll-behavior: auto !important;
    scroll-snap-type: none !important;
  }
  *::-webkit-scrollbar { display: none !important; }
`;

type StyledElement = HTMLElement | SVGElement;

function wait(time: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, time));
}

/** Waits until the page is painted. A background page paints nothing, so the time is limited. */
async function waitForPaint() {
  const painted = new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  await Promise.race([painted, wait(FRAME_LIMIT)]);
}

/** Lists all elements, also from open shadow trees. */
function* walk(root: Document | ShadowRoot): Generator<StyledElement> {
  for (const element of root.querySelectorAll<StyledElement>("*")) {
    if (!element.style) {
      continue;
    }
    yield element;
    if (element.shadowRoot) {
      yield* walk(element.shadowRoot);
    }
  }
}

/** Changes of the inline styles that can be undone. */
class Overrides {
  private readonly saved = new Map<
    StyledElement,
    { hasAttribute: boolean; values: Map<string, [string, string]> }
  >();

  set(element: StyledElement, property: string, value: string) {
    const { style } = element;
    let item = this.saved.get(element);
    if (!item) {
      const hasAttribute = element.hasAttribute("style");
      item = { hasAttribute, values: new Map() };
      this.saved.set(element, item);
    }
    if (!item.values.has(property)) {
      item.values.set(property, [
        style.getPropertyValue(property),
        style.getPropertyPriority(property),
      ]);
    }
    style.setProperty(property, value, "important");
  }

  has(element: StyledElement, property: string) {
    return this.saved.get(element)?.values.has(property) ?? false;
  }

  /** Returns a property to its original value. */
  reset(element: StyledElement, property: string) {
    const item = this.saved.get(element);
    const original = item?.values.get(property);
    if (!item || !original) {
      return;
    }
    element.style.setProperty(property, ...original);
    item.values.delete(property);
    const isEmpty = element.style.length === 0 && element.hasAttribute("style");
    if (!item.hasAttribute && isEmpty) {
      element.removeAttribute("style");
    }
  }

  resetAll() {
    for (const [element, { values }] of this.saved) {
      for (const property of [...values.keys()]) {
        this.reset(element, property);
      }
    }
    this.saved.clear();
  }
}

/**
 * Finds the element that scrolls the page.
 *
 * - selects the page itself if it scrolls by a noticeable distance
 * - otherwise selects the element with the longest content that fills a large part of the window
 */
function findScroller(): Element {
  const root = document.scrollingElement ?? document.documentElement;
  const rootDistance = root.scrollHeight - innerHeight;
  if (rootDistance > innerHeight / 2) {
    return root;
  }
  let scroller: Element = root;
  let distance = Math.max(0, rootDistance);
  for (const element of walk(document)) {
    const hidden = element.scrollHeight - element.clientHeight;
    const size = element.clientWidth * element.clientHeight;
    if (
      hidden > distance &&
      size >= innerWidth * innerHeight * MAIN_AREA &&
      /auto|scroll|overlay/.test(getComputedStyle(element).overflowY)
    ) {
      scroller = element;
      distance = hidden;
    }
  }
  return scroller;
}

/** Page that is prepared for the captures. */
class PreparedPage {
  private readonly overrides = new Overrides();
  private readonly style = document.createElement("style");
  private readonly scroller = findScroller();
  private readonly start = {
    top: this.scroller.scrollTop,
    left: this.scroller.scrollLeft,
  };
  private readonly isRoot =
    this.scroller === (document.scrollingElement ?? document.documentElement);
  private isRestored = false;

  /**
   * Prepares the page.
   *
   * - stops transitions and hides the scroll bars
   * - returns the elements that stick to the window to their places
   * - loads the content that appears on scrolling
   * - returns the sizes of the page
   */
  async prepare(): Promise<PageInfo> {
    this.style.textContent = STYLES;
    document.documentElement.append(this.style);
    for (const element of [document.documentElement, this.scroller]) {
      this.overrides.set(element as StyledElement, "scrollbar-width", "none");
    }
    this.updatePinned(true, false);
    await this.loadContent();
    await this.scroll(0, true, false);

    const { scroller } = this;
    const rect = scroller.getBoundingClientRect();
    const area = this.isRoot
      ? { top: 0, left: 0, width: innerWidth, height: innerHeight }
      : {
          top: Math.max(0, rect.top + scroller.clientTop),
          left: Math.max(0, rect.left + scroller.clientLeft),
          width: scroller.clientWidth,
          height: Math.min(
            scroller.clientHeight,
            innerHeight - Math.max(0, rect.top + scroller.clientTop),
          ),
        };
    return {
      width: innerWidth,
      height: innerHeight,
      area,
      contentHeight: Math.max(
        area.height,
        scroller.scrollHeight -
          (this.isRoot ? 0 : scroller.clientHeight - area.height),
      ),
      footer: this.getFooterHeight(),
      background: this.getBackground(),
      pixelRatio: devicePixelRatio,
    };
  }

  /**
   * Scrolls the page and returns the actual position.
   *
   * - gives the page time to change its header
   * - hides the elements that would repeat in every capture
   */
  async scroll(top: number, isFirst: boolean, isLast: boolean) {
    this.scroller.scrollTo({ top, left: this.start.left, behavior: "instant" });
    await wait(SCROLL_PAUSE);
    this.updatePinned(isFirst, isLast);
    await waitForPaint();
    return this.scroller.scrollTop;
  }

  /** Returns the page to its original state. */
  restore() {
    if (this.isRestored) {
      return;
    }
    this.isRestored = true;
    this.overrides.resetAll();
    this.scroller.scrollTo({ ...this.start, behavior: "instant" });
    this.style.remove();
  }

  /**
   * Loads the content that the page loads on scrolling.
   *
   * - requests the images that wait for scrolling
   * - scrolls through the page until it stops growing or the time runs out
   * - waits for the images
   */
  private async loadContent() {
    for (const image of document.images) {
      image.loading = "eager";
    }
    const { scroller } = this;
    const deadline = performance.now() + SCROLL_LIMIT;
    let top = 0;
    while (performance.now() < deadline && !this.isRestored) {
      scroller.scrollTo({ top, left: this.start.left, behavior: "instant" });
      await wait(LOAD_PAUSE);
      const isAtEnd = () =>
        top + scroller.clientHeight >=
        Math.min(scroller.scrollHeight, MAX_SIDE);
      if (isAtEnd()) {
        await wait(GROWTH_PAUSE);
        if (isAtEnd()) {
          break;
        }
      }
      top += scroller.clientHeight;
    }
    const loading = [...document.images].filter(
      (image) => !image.complete && image.getClientRects().length > 0,
    );
    const loaded = loading.map(
      (image) =>
        new Promise<void>((resolve) => {
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        }),
    );
    await Promise.race([Promise.all(loaded), wait(IMAGE_LIMIT)]);
  }

  /**
   * Updates the elements that do not scroll with the page.
   *
   * - puts sticky elements in their places in the text
   * - shows fixed elements of the upper half of the window only in the first capture
   * - shows fixed elements of the lower half only in the last capture
   * - keeps fixed backgrounds
   */
  private updatePinned(isFirst: boolean, isLast: boolean) {
    for (const element of walk(document)) {
      const style = getComputedStyle(element);
      if (style.backgroundAttachment.includes("fixed")) {
        this.overrides.set(element, "background-attachment", "scroll");
      }
      if (style.position === "sticky") {
        this.overrides.set(element, "position", "relative");
        for (const side of ["top", "right", "bottom", "left"]) {
          this.overrides.set(element, side, "auto");
        }
      } else if (style.position === "fixed" && !(Number(style.zIndex) < 0)) {
        const isBottom = element.getBoundingClientRect().top >= innerHeight / 2;
        if (isBottom ? isLast : isFirst) {
          this.overrides.reset(element, "opacity");
        } else if (!this.overrides.has(element, "opacity")) {
          this.overrides.set(element, "opacity", "0");
        }
      }
    }
  }

  /** Measures the elements that are pinned to the bottom of the window. */
  private getFooterHeight() {
    let height = 0;
    for (const element of walk(document)) {
      const style = getComputedStyle(element);
      if (style.position !== "fixed" || style.visibility !== "visible") {
        continue;
      }
      const rect = element.getBoundingClientRect();
      const isVisible = rect.width > 0 && rect.height > 0;
      if (isVisible && rect.top >= innerHeight / 2 && rect.top < innerHeight) {
        height = Math.max(height, innerHeight - rect.top);
      }
    }
    return height;
  }

  /** Returns the color behind the content of the page. */
  private getBackground() {
    const colors = [document.body, document.documentElement].map((element) =>
      element ? getComputedStyle(element).backgroundColor : "",
    );
    return (
      colors.find((color) => color && !/^rgba\(.*, 0\)$/.test(color)) ?? "white"
    );
  }
}

/**
 * Answers the requests of one window of the extension.
 *
 * - prepares and scrolls the page
 * - restores the page when the window closes
 */
function handleConnection(port: chrome.runtime.Port) {
  if (port.name !== CONNECTION) {
    return;
  }
  const page = new PreparedPage();
  port.onDisconnect.addListener(() => page.restore());
  port.onMessage.addListener(async (request: PageRequest) => {
    const answer: PageAnswer =
      request.type === "prepare"
        ? { page: await page.prepare() }
        : {
            scrollTop: await page.scroll(
              request.top,
              request.isFirst,
              request.isLast,
            ),
          };
    try {
      port.postMessage(answer);
    } catch {
      page.restore();
    }
  });
}

/** Marks a page that already listens to the extension. */
const scope = globalThis as { isSontsaReady?: boolean };
if (!scope.isSontsaReady) {
  scope.isSontsaReady = true;
  api.runtime.onConnect.addListener(handleConnection);
}
