/** Part of the window that scrolls, in CSS pixels from the top left corner of the window. */
export type Area = { top: number; left: number; width: number; height: number };

/** Sizes of a page, in CSS pixels. */
export type Layout = {
  /** Size of the window without the interface of the browser. */
  width: number;
  height: number;
  /** Part of the window that scrolls. */
  area: Area;
  /** Height of everything that scrolls through this part. */
  contentHeight: number;
  /** Height of the elements that are pinned to the bottom of the window. */
  footer: number;
};

/** One capture of the window and the rows of the picture that it gives, in CSS pixels. */
export type Tile = { scrollTop: number; from: number; to: number };

/** Largest side of a picture, in pixels. */
export const MAX_SIDE = 65_535;

/** Largest area of a picture, in pixels. */
export const MAX_AREA = 2 ** 27;

/** Returns the height of the picture of a page. */
export function getPictureHeight({ height, area, contentHeight }: Layout) {
  return height + Math.max(0, contentHeight - area.height);
}

/**
 * Splits a page into captures of the window.
 *
 * - scrolls by the height of the scrolling part
 * - ends exactly at the bottom of the page
 * - starts the last capture early enough to contain the elements that are pinned to the bottom
 */
export function planTiles(layout: Layout): Tile[] {
  const { area } = layout;
  const lastTop = Math.max(0, layout.contentHeight - area.height);
  const tops: number[] = [];
  for (let top = 0; top < lastTop; top += area.height) {
    tops.push(top);
  }
  tops.push(lastTop);

  const below = layout.height - area.top - area.height;
  const footer = Math.max(0, layout.footer - below);
  let from = 0;
  return tops.map((scrollTop, index) => {
    const start = from;
    const next = tops[index + 1];
    if (next === undefined) {
      return { scrollTop, from: start, to: getPictureHeight(layout) };
    }
    const end = scrollTop + area.height;
    const isBeforeLast = index === tops.length - 2;
    const cut = isBeforeLast
      ? Math.max(next, Math.min(end, next + area.height - footer))
      : end;
    from = area.top + cut;
    return { scrollTop, from: start, to: from };
  });
}

/**
 * Selects the number of picture pixels per CSS pixel and the height of the picture.
 *
 * - keeps the full resolution of the screen if the picture stays within the limits
 * - otherwise uses one pixel per CSS pixel
 * - cuts the page if it is still too long
 */
export function fitPicture(
  layout: Layout,
  ratio: number,
): { scale: number; layout: Layout; isCut: boolean } {
  const height = getPictureHeight(layout);
  const getLimit = (scale: number) =>
    Math.min(MAX_SIDE / scale, MAX_AREA / (layout.width * scale) / scale);
  if (height <= getLimit(ratio)) {
    return { scale: ratio, layout, isCut: false };
  }
  const scale = Math.min(1, ratio);
  const excess = Math.ceil(height - getLimit(scale));
  if (excess <= 0) {
    return { scale, layout, isCut: false };
  }
  const contentHeight = layout.contentHeight - excess;
  return { scale, layout: { ...layout, contentHeight }, isCut: true };
}
