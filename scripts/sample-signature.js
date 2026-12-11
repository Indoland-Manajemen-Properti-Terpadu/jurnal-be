/**
 * A sample signature image for the demo scripts: a PNG with a transparent background and a scribble, written to
 * ./uploads as the upload would, returned in the shape of a multer file.
 */
const fs = require('fs');
const zlib = require('zlib');

const crc32 = (buffer) => {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; // eslint-disable-line no-bitwise
    return c >>> 0; // eslint-disable-line no-bitwise
  });
  let crc = 0xffffffff;
  buffer.forEach((byte) => {
    crc = table[(crc ^ byte) & 255] ^ (crc >>> 8); // eslint-disable-line no-bitwise
  });
  return (crc ^ 0xffffffff) >>> 0; // eslint-disable-line no-bitwise
};

const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};

const scribble = (w, h, rgb) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const offset = y * (w * 4 + 1) + 1 + x * 4;
      const onStroke = Math.abs(x * 0.3 + Math.sin(x / 8) * 9 - (h - 6 - y)) < 2.2 && x > 8 && x < w - 8;
      raw.set([rgb[0], rgb[1], rgb[2], onStroke ? 255 : 0], offset);
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

/** @returns {{path: string, originalname: string, mimetype: string, size: number}} */
const sampleSignature = (name, rgb = [15, 25, 100]) => {
  fs.mkdirSync('uploads', { recursive: true });
  const file = `uploads/demo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${name}.png`;
  fs.writeFileSync(file, scribble(220, 70, rgb));
  return { path: file, originalname: `${name}.png`, mimetype: 'image/png', size: fs.statSync(file).size };
};

// an opaque gradient in place of a photo
const photo = (w, h) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 2; // RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) raw.set([90 + (x % 120), 110 + (y % 100), 130], y * (w * 3 + 1) + 1 + x * 3);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

/** A sample evidence photo, in the shape of a multer file. */
const samplePhoto = (name) => {
  fs.mkdirSync('uploads', { recursive: true });
  const file = `uploads/demo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${name}.png`;
  fs.writeFileSync(file, photo(360, 220));
  return { path: file, originalname: `${name}.png`, mimetype: 'image/png', size: fs.statSync(file).size };
};

module.exports = { sampleSignature, samplePhoto };
