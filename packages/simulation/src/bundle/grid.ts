import { type GridInfo, numberTypes } from "@world-generator/schemas";

export type GridValues =
  | Uint8Array<ArrayBuffer>
  | Int16Array<ArrayBuffer>
  | Uint16Array<ArrayBuffer>
  | Int32Array<ArrayBuffer>
  | Uint32Array<ArrayBuffer>
  | Float32Array<ArrayBuffer>;

/** Turns map values into little-endian bytes, whatever the computer uses itself. */
export function encodeGrid(info: GridInfo, values: GridValues): Uint8Array<ArrayBuffer> {
  if (!(values instanceof arrayTypes[info.numberType])) {
    throw new Error(`${info.path} should hold ${info.numberType} values`);
  }
  if (values.length !== gridLength(info)) {
    throw new Error(`${info.path} has ${values.length} values, not ${gridLength(info)}`);
  }
  const bytes = new Uint8Array(
    values.buffer.slice(values.byteOffset, values.byteOffset + values.byteLength),
  );
  return swapIfBigEndian(bytes, numberTypes[info.numberType]);
}

/** Reads map values from the bytes of a bundle file. */
export function decodeGrid(info: GridInfo, bytes: Uint8Array): GridValues {
  const expected = gridBytes(info);
  if (bytes.length !== expected) {
    throw new Error(`${info.path} has ${bytes.length} bytes, but its map needs ${expected}`);
  }
  // Copying also gives the alignment that typed arrays need.
  const copy = swapIfBigEndian(new Uint8Array(bytes), numberTypes[info.numberType]);
  return new arrayTypes[info.numberType](copy.buffer);
}

export function gridBytes(info: GridInfo): number {
  return gridLength(info) * numberTypes[info.numberType];
}

function gridLength({ columns, rows, years }: GridInfo): number {
  return columns * rows * (years?.length ?? 1);
}

const arrayTypes = {
  uint8: Uint8Array,
  int16: Int16Array,
  uint16: Uint16Array,
  int32: Int32Array,
  uint32: Uint32Array,
  float32: Float32Array,
} as const;

const isBigEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 0;

function swapIfBigEndian(bytes: Uint8Array<ArrayBuffer>, size: number): Uint8Array<ArrayBuffer> {
  if (isBigEndian && size > 1) {
    for (let i = 0; i < bytes.length; i += size) bytes.subarray(i, i + size).reverse();
  }
  return bytes;
}
