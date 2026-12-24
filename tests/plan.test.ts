/**
 * @see https://bun.com/docs/test/writing-tests
 */
import { expect, test } from "bun:test";
import {
  fitPicture,
  getPictureHeight,
  type Layout,
  MAX_AREA,
  MAX_SIDE,
  planTiles,
} from "../src/plan";

function createLayout(contentHeight: number, footer = 0): Layout {
  return {
    width: 1000,
    height: 800,
    area: { top: 0, left: 0, width: 1000, height: 800 },
    contentHeight,
    footer,
  };
}

test("captures a short page once", () => {
  expect(planTiles(createLayout(800))).toEqual([
    { scrollTop: 0, from: 0, to: 800 },
  ]);
});

test("covers a long page without gaps", () => {
  expect(planTiles(createLayout(2000))).toEqual([
    { scrollTop: 0, from: 0, to: 800 },
    { scrollTop: 800, from: 800, to: 1600 },
    { scrollTop: 1200, from: 1600, to: 2000 },
  ]);
});

test("does not repeat the last capture of a page of whole screens", () => {
  expect(planTiles(createLayout(1600))).toHaveLength(2);
});

test("takes the pinned footer from the last capture", () => {
  const tiles = planTiles(createLayout(1650, 100));
  expect(tiles.at(-1)).toEqual({ scrollTop: 850, from: 1550, to: 1650 });
});

test("includes what is above and below the scrolling part", () => {
  const layout: Layout = {
    ...createLayout(1500),
    area: { top: 100, left: 200, width: 800, height: 600 },
  };
  expect(getPictureHeight(layout)).toBe(1700);
  expect(planTiles(layout)).toEqual([
    { scrollTop: 0, from: 0, to: 700 },
    { scrollTop: 600, from: 700, to: 1300 },
    { scrollTop: 900, from: 1300, to: 1700 },
  ]);
});

test("keeps the resolution of the screen within the limits", () => {
  const fitted = fitPicture(createLayout(20_000), 2);
  expect(fitted).toMatchObject({ scale: 2, isCut: false });
});

test("lowers the resolution of a long page and cuts an endless one", () => {
  expect(fitPicture(createLayout(50_000), 2)).toMatchObject({
    scale: 1,
    isCut: false,
  });
  const { scale, layout, isCut } = fitPicture(createLayout(900_000), 2);
  const height = getPictureHeight(layout) * scale;
  expect(isCut).toBe(true);
  expect(height).toBeLessThanOrEqual(MAX_SIDE);
  expect(height * layout.width).toBeLessThanOrEqual(MAX_AREA);
});
