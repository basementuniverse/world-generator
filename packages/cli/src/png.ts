import { crc32, deflateSync } from "node:zlib";

/** Writes an image with three bytes for each pixel as a PNG file. */
export function encodePng(columns: number, rows: number, pixels: Uint8Array): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(columns, 0);
  header.writeUInt32BE(rows, 4);
  // 8 bits for each of red, green and blue.
  header.set([8, 2, 0, 0, 0], 8);
  // Each row starts with a number that says how it was filtered, which is not at all.
  const lines = Buffer.alloc(rows * (columns * 3 + 1));
  for (let row = 0; row < rows; row++) {
    const from = row * columns * 3;
    lines.set(pixels.subarray(from, from + columns * 3), row * (columns * 3 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    createChunk("IHDR", header),
    createChunk("IDAT", deflateSync(lines)),
    createChunk("IEND", Buffer.alloc(0)),
  ]);
}

function createChunk(type: string, data: Buffer): Buffer {
  const content = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const result = Buffer.alloc(content.length + 8);
  result.writeUInt32BE(data.length, 0);
  content.copy(result, 4);
  result.writeUInt32BE(crc32(content), content.length + 4);
  return result;
}
