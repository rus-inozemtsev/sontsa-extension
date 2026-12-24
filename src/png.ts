/**
 * Writes a PNG picture row by row, so that its size does not depend on the limits of a canvas.
 *
 * @see https://www.w3.org/TR/png-3/#5Chunk-layout
 * @see https://www.w3.org/TR/png-3/#9Filter-types
 * @see https://www.w3.org/TR/png-3/#11pHYs
 * @see https://www.w3.org/TR/png-3/#D-CRCAppendix
 * @see https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream
 */

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);

/** Number of bytes per pixel in the picture and in the image data of a canvas. */
const CHANNELS = 3;
const SOURCE_CHANNELS = 4;

/** Pixels per meter of a display with one pixel per point. */
const BASE_DENSITY = 2834.5;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  return value;
});

/** Builds a chunk of a PNG file with its length and checksum. */
function createChunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const chunk = new Uint8Array(data.length + 12);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(new TextEncoder().encode(type), 4);
  chunk.set(data, 8);
  let crc = 0xffffffff;
  for (let index = 4; index < data.length + 8; index++) {
    crc = CRC_TABLE[(crc ^ chunk[index]) & 0xff] ^ (crc >>> 8);
  }
  view.setUint32(data.length + 8, ~crc >>> 0);
  return chunk;
}

/** Returns the distance of a filtered byte from zero. */
function getCost(byte: number) {
  return byte < 128 ? byte : 256 - byte;
}

/**
 * Filters a row, so that it compresses better.
 *
 * - calculates the differences from the row above and from the pixel on the left
 * - writes the differences with the smaller sum after the number of their filter
 */
function filterRow(
  row: Uint8Array,
  above: Uint8Array,
  up: Uint8Array,
  sub: Uint8Array,
): Uint8Array {
  let upCost = 0;
  let subCost = 0;
  for (let index = 0; index < row.length; index++) {
    const value = row[index];
    const left = index < CHANNELS ? 0 : row[index - CHANNELS];
    const upByte = (value - above[index]) & 0xff;
    const subByte = (value - left) & 0xff;
    up[index + 1] = upByte;
    sub[index + 1] = subByte;
    upCost += getCost(upByte);
    subCost += getCost(subByte);
  }
  return upCost <= subCost ? up : sub;
}

/** Writer of an opaque PNG picture. */
export class PngWriter {
  private readonly stream = new CompressionStream("deflate");
  private readonly writer = this.stream.writable.getWriter();
  private readonly chunks: Uint8Array<ArrayBuffer>[] = [];
  private readonly reading: Promise<void>;
  private above: Uint8Array;

  /** Starts a picture of a size in pixels. The density is the number of pixels per screen point. */
  constructor(
    private readonly width: number,
    height: number,
    density: number,
  ) {
    this.above = new Uint8Array(width * CHANNELS);
    const header = new DataView(new ArrayBuffer(13));
    header.setUint32(0, width);
    header.setUint32(4, height);
    header.setUint8(8, 8);
    header.setUint8(9, 2);
    const size = new DataView(new ArrayBuffer(9));
    const pixelsPerMeter = Math.round(BASE_DENSITY * density);
    size.setUint32(0, pixelsPerMeter);
    size.setUint32(4, pixelsPerMeter);
    size.setUint8(8, 1);
    this.chunks.push(
      SIGNATURE,
      createChunk("IHDR", new Uint8Array(header.buffer)),
      createChunk("sRGB", Uint8Array.of(0)),
      createChunk("pHYs", new Uint8Array(size.buffer)),
    );
    this.reading = this.read();
    // The error reaches the caller through write and finish.
    this.reading.catch(() => undefined);
  }

  /** Collects the compressed data. */
  private async read() {
    const reader = this.stream.readable.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        return;
      }
      this.chunks.push(createChunk("IDAT", value));
    }
  }

  /**
   * Adds rows of pixels from the image data of a canvas.
   *
   * - drops the transparency
   * - filters each row
   * - compresses the rows
   */
  async write(pixels: Uint8ClampedArray) {
    const rowLength = this.width * CHANNELS;
    const count = pixels.length / (this.width * SOURCE_CHANNELS);
    const output = new Uint8Array(count * (rowLength + 1));
    const up = new Uint8Array(rowLength + 1).fill(2, 0, 1);
    const sub = new Uint8Array(rowLength + 1).fill(1, 0, 1);
    let row = new Uint8Array(rowLength);
    let source = 0;
    for (let index = 0; index < count; index++) {
      for (let target = 0; target < rowLength; target += CHANNELS) {
        row[target] = pixels[source];
        row[target + 1] = pixels[source + 1];
        row[target + 2] = pixels[source + 2];
        source += SOURCE_CHANNELS;
      }
      output.set(filterRow(row, this.above, up, sub), index * (rowLength + 1));
      [this.above, row] = [row, this.above as Uint8Array<ArrayBuffer>];
    }
    await this.writer.write(output);
  }

  /** Completes the picture. */
  async finish(): Promise<Blob> {
    await this.writer.close();
    await this.reading;
    this.chunks.push(createChunk("IEND", new Uint8Array()));
    return new Blob(this.chunks, { type: "image/png" });
  }
}
