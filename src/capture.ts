/**
 * @see https://developer.chrome.com/docs/extensions/reference/api/tabs#method-captureVisibleTab
 * @see https://developer.chrome.com/docs/extensions/reference/api/scripting#method-executeScript
 * @see https://developer.chrome.com/docs/extensions/develop/concepts/activeTab
 * @see https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/drawImage
 */
import { api } from "./browser";
import {
  CONNECTION,
  type PageAnswer,
  type PageInfo,
  type PageRequest,
} from "./page";
import { fitPicture, getPictureHeight, planTiles, type Tile } from "./plan";
import { PngWriter } from "./png";

/** Finished picture of a page. */
export type Picture = {
  blob: Blob;
  width: number;
  height: number;
  /** Whether the end of the page is missing, because the page is too long. */
  isCut: boolean;
};

/** Receiver of the progress. */
export type Progress = {
  /** Receives the size of the picture before the first capture. */
  onStart: (width: number, height: number) => void;
  /** Receives finished rows of the picture. */
  onRows: (rows: HTMLCanvasElement, top: number) => void;
  /** Receives the number of the capture that begins. */
  onTile: (index: number, count: number) => void;
};

/** Error of a page that the browser does not let extensions read. */
export class ForbiddenPageError extends Error {}

/** Extra time between captures, because the browser counts them by its own clock, in milliseconds. */
const CAPTURE_MARGIN = 50;

/** Pause before a capture is repeated after a refusal, in milliseconds. */
const RETRY_PAUSE = 1_000;

/** Largest number of repeated captures. */
const RETRIES = 3;

/** Largest difference between equal pixel ratios, which rounding to whole pixels causes. */
const RATIO_TOLERANCE = 0.02;

/** Shortest time between captures. Only Chrome limits their number. */
const CAPTURE_INTERVAL = api.tabs.MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND
  ? 1_000 / api.tabs.MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND + CAPTURE_MARGIN
  : 0;

function wait(time: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, time));
}

/** Connection with the script in the page. */
class PageConnection {
  private constructor(private readonly port: chrome.runtime.Port) {}

  /** Starts the script in the main frame of a tab and connects to it. */
  static async open(tabId: number) {
    try {
      await api.scripting.executeScript({
        target: { tabId },
        files: ["page.js"],
      });
    } catch (error) {
      throw new ForbiddenPageError("The page cannot be read", { cause: error });
    }
    return new PageConnection(
      api.tabs.connect(tabId, { name: CONNECTION, frameId: 0 }),
    );
  }

  /** Sends a request and waits for its answer. */
  private send(request: PageRequest): Promise<PageAnswer> {
    return new Promise((resolve, reject) => {
      const { port } = this;
      const finish = () => {
        port.onMessage.removeListener(handleAnswer);
        port.onDisconnect.removeListener(handleDisconnect);
      };
      const handleAnswer = (answer: PageAnswer) => {
        finish();
        resolve(answer);
      };
      const handleDisconnect = () => {
        finish();
        reject(new Error("The page was closed"));
      };
      port.onMessage.addListener(handleAnswer);
      port.onDisconnect.addListener(handleDisconnect);
      port.postMessage(request);
    });
  }

  async prepare(): Promise<PageInfo> {
    const answer = await this.send({ type: "prepare" });
    if (!("page" in answer)) {
      throw new Error("The page gave a wrong answer");
    }
    return answer.page;
  }

  async scroll(top: number, isFirst: boolean, isLast: boolean) {
    const answer = await this.send({ type: "scroll", top, isFirst, isLast });
    if (!("scrollTop" in answer)) {
      throw new Error("The page gave a wrong answer");
    }
    return answer.scrollTop;
  }

  /** Disconnects from the page, which then restores itself. */
  close() {
    this.port.disconnect();
  }
}

/** Takes captures of the visible part of a window as often as the browser allows. */
class Camera {
  private nextTime = 0;

  constructor(private readonly windowId: number) {}

  /**
   * Takes one capture.
   *
   * - waits until the browser allows it
   * - repeats a refused capture
   * - returns the decoded image
   */
  async take(): Promise<ImageBitmap> {
    for (let attempt = 0; ; attempt++) {
      await wait(this.nextTime - performance.now());
      this.nextTime = performance.now() + CAPTURE_INTERVAL;
      try {
        const url = await api.tabs.captureVisibleTab(this.windowId, {
          format: "png",
        });
        return await createImageBitmap(await (await fetch(url)).blob());
      } catch (error) {
        if (attempt === RETRIES) {
          throw error;
        }
        await wait(RETRY_PAUSE);
      }
    }
  }
}

/**
 * Draws the rows that a capture adds to the picture.
 *
 * - fills the rows with the background of the page
 * - draws the part of the page that scrolls
 * - draws what is around it: above in the first capture, below in the last one
 */
function drawTile(
  context: CanvasRenderingContext2D,
  image: ImageBitmap,
  page: PageInfo,
  tile: Tile & { actualTop: number; isFirst: boolean; isLast: boolean },
  scale: number,
  ratio: number,
) {
  const { canvas } = context;
  const { area } = page;
  const top = Math.round(tile.from * scale);
  const offset = Math.round(tile.actualTop * scale) - top;
  const areaEnd = area.top + area.height;

  /** Draws a part of the window. The parts have the same coordinates as the window. */
  const draw = (x: number, y: number, width: number, height: number) => {
    const [left, right] = [x, x + width].map((side) =>
      Math.round(side * scale),
    );
    const [start, end] = [y, y + height].map((side) =>
      Math.round(side * scale),
    );
    const source = ratio / scale;
    context.drawImage(
      image,
      left * source,
      start * source,
      (right - left) * source,
      (end - start) * source,
      left,
      start + offset,
      right - left,
      end - start,
    );
  };

  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = page.background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  draw(area.left, area.top, area.width, area.height);
  if (tile.isFirst) {
    draw(0, 0, page.width, areaEnd);
  }
  if (tile.isLast) {
    draw(0, areaEnd, page.width, page.height - areaEnd);
  }
}

/** Scales of a capture. */
type Scales = {
  /** Number of captured pixels per CSS pixel. */
  ratio: number;
  /** Number of captured pixels per point of the screen. */
  screen: number;
};

/**
 * Measures the scales of a capture.
 *
 * - Chrome adds the zoom of the page to its pixel ratio, so the zoom is removed for the screen
 * - Safari does not add it, so the ratio comes from the width of the capture
 */
async function measureScales(
  tabId: number,
  page: PageInfo,
  image: ImageBitmap,
): Promise<Scales> {
  const { pixelRatio } = page;
  const ratio = image.width / page.width;
  if (Math.abs(ratio - pixelRatio) > RATIO_TOLERANCE) {
    return { ratio, screen: pixelRatio };
  }
  const zoom = await api.tabs.getZoom(tabId);
  return { ratio: pixelRatio, screen: pixelRatio / zoom };
}

/** Removes a partly visible CSS pixel at the bottom of the window, which a zoomed page can have. */
function alignHeight(page: PageInfo, visibleHeight: number): PageInfo {
  const { area } = page;
  const height = Math.min(page.height, Math.floor(visibleHeight));
  const areaHeight = Math.min(area.height, height - area.top);
  return { ...page, height, area: { ...area, height: areaHeight } };
}

/**
 * Takes a picture of a whole page.
 *
 * - prepares the page and measures it
 * - scrolls the page and captures each part of it
 * - adds the rows of each part to the picture
 * - returns the page to its original state
 */
export async function capturePage(
  tab: { id: number; windowId: number },
  progress: Progress,
): Promise<Picture> {
  const connection = await PageConnection.open(tab.id);
  try {
    const prepared = await connection.prepare();
    const camera = new Camera(tab.windowId);
    let image = await camera.take();
    const { ratio, screen } = await measureScales(tab.id, prepared, image);
    const page = alignHeight(prepared, image.height / ratio);
    const { scale, layout, isCut } = fitPicture(page, ratio);
    const tiles = planTiles(layout);
    const width =
      scale === ratio ? image.width : Math.round(page.width * scale);
    const height = Math.round(getPictureHeight(layout) * scale);
    const density = (scale / ratio) * screen;
    const png = new PngWriter(width, height, density);
    progress.onStart(width, height);

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new Error("The canvas is not available");
    }
    for (const [index, tile] of tiles.entries()) {
      const isFirst = index === 0;
      const isLast = index === tiles.length - 1;
      progress.onTile(index, tiles.length);
      let actualTop = 0;
      if (!isFirst || isLast) {
        actualTop = await connection.scroll(tile.scrollTop, isFirst, isLast);
        image.close();
        image = await camera.take();
      }
      const top = Math.round(tile.from * scale);
      canvas.width = width;
      canvas.height = (isLast ? height : Math.round(tile.to * scale)) - top;
      if (canvas.height === 0) {
        continue;
      }
      drawTile(
        context,
        image,
        page,
        { ...tile, actualTop, isFirst, isLast },
        scale,
        ratio,
      );
      await png.write(context.getImageData(0, 0, width, canvas.height).data);
      progress.onRows(canvas, top);
    }
    image.close();
    return { blob: await png.finish(), width, height, isCut };
  } finally {
    connection.close();
  }
}
