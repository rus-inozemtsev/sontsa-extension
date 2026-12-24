/**
 * @see https://bun.com/docs/test/writing-tests
 * @see https://ss64.com/mac/sips.html
 */
import { expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { PngWriter } from "../src/png";

test("writes a picture that other programs read", async () => {
  const [width, height] = [7, 5];
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < pixels.length; index++) {
    pixels[index] = index % 4 === 3 ? 255 : (index * 37) % 256;
  }
  const png = new PngWriter(width, height, 2);
  await png.write(pixels.subarray(0, width * 4 * 2));
  await png.write(pixels.subarray(width * 4 * 2));

  const name = join(tmpdir(), `sontsa-${crypto.randomUUID()}`);
  try {
    await Bun.write(`${name}.png`, await png.finish());
    await $`sips -s format bmp ${name}.png --out ${name}.bmp`.quiet();
    const bmp = Buffer.from(await Bun.file(`${name}.bmp`).arrayBuffer());
    const start = bmp.readUInt32LE(10);
    const size = bmp.readUInt16LE(28) / 8;
    const rowLength = Math.ceil((width * size) / 4) * 4;
    const isTopDown = bmp.readInt32LE(22) < 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const row = isTopDown ? y : height - 1 - y;
        const offset = start + row * rowLength + x * size;
        const [blue, green, red] = bmp.subarray(offset, offset + 3);
        const source = (y * width + x) * 4;
        expect([red, green, blue]).toEqual([
          ...pixels.subarray(source, source + 3),
        ]);
      }
    }
    const info = await $`sips -g dpiWidth ${name}.png`.text();
    expect(info).toContain("dpiWidth: 144");
  } finally {
    await rm(`${name}.png`, { force: true });
    await rm(`${name}.bmp`, { force: true });
  }
});
