import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const INK = [0x17, 0x10, 0x33, 255];
const LIME = [0xb3, 0xf3, 0x6b, 255];
const PINK = [0xf6, 0x5e, 0xa9, 255];
const CYAN = [0x54, 0xd8, 0xe8, 255];
const GOLD = [0xff, 0xd3, 0x6e, 255];
const VIOLET = [0x88, 0x57, 0xf2, 255];
const WHITE = [255, 255, 255, 255];

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function canvas(size, color) {
  const buf = Buffer.alloc(size * size * 4);
  if (color) {
    for (let i = 0; i < size * size; i += 1) {
      buf[i * 4] = color[0];
      buf[i * 4 + 1] = color[1];
      buf[i * 4 + 2] = color[2];
      buf[i * 4 + 3] = color[3];
    }
  }
  return buf;
}

function rect(buf, size, x, y, width, height, color) {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(size, x + width);
  const y1 = Math.min(size, y + height);
  for (let yy = y0; yy < y1; yy += 1) {
    for (let xx = x0; xx < x1; xx += 1) {
      const i = (yy * size + xx) * 4;
      buf[i] = color[0];
      buf[i + 1] = color[1];
      buf[i + 2] = color[2];
      buf[i + 3] = color[3];
    }
  }
}

function mark(buf, size, origin, scale, structure) {
  const s = (n) => Math.round(n * scale);
  const put = (x, y, width, height, color) => rect(buf, size, origin + s(x), origin + s(y), s(width), s(height), color);
  put(4, 4, 56, 5, structure);
  put(4, 55, 56, 5, structure);
  put(4, 4, 5, 56, structure);
  put(55, 4, 5, 56, structure);
  put(11, 11, 10, 10, PINK);
  put(43, 11, 10, 10, CYAN);
  put(11, 43, 10, 10, GOLD);
  put(43, 43, 10, 10, VIOLET);
  put(24, 9, 16, 46, structure);
  put(9, 24, 46, 16, structure);
}

function writeMark(path, size, { background = null, scale, structure = LIME }) {
  const buf = canvas(size, background);
  const origin = Math.round((size - 64 * scale) / 2);
  mark(buf, size, origin, scale, structure);
  writeFileSync(path, png(size, size, buf));
}

const root = new URL("../assets/images/", import.meta.url);
writeMark(new URL("icon.png", root), 1024, { background: INK, scale: 12 });
writeMark(new URL("favicon.png", root), 64, { background: INK, scale: 1 });
writeMark(new URL("splash-icon.png", root), 256, { scale: 4 });
writeMark(new URL("android-icon-foreground.png", root), 512, { scale: 5 });
writeMark(new URL("android-icon-monochrome.png", root), 432, { scale: 4, structure: WHITE });
writeFileSync(new URL("android-icon-background.png", root), png(512, 512, canvas(512, INK)));
