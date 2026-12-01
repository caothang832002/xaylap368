// TQ-4 (docs/58 D.3): ảnh thu nhỏ tạo lúc xem lần đầu rồi lưu, không đổi đường tải tệp lên.
// jpeg-js (BSD-3-Clause) và pngjs (MIT): không dùng sharp vì libvips là LGPL (docs/32). HEIC, WEBP chưa làm.
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { uploadDir } from '../attachments/attachments.controller.js';

const require = createRequire(import.meta.url);

interface JpegDecoded {
  width: number;
  height: number;
  data: Uint8Array;
}

interface JpegApi {
  decode(buf: Buffer, opts: { useTArray: boolean; formatAsRGBA: boolean; maxResolutionInMP?: number }): JpegDecoded;
  encode(img: { data: Uint8Array; width: number; height: number }, quality: number): { data: Uint8Array };
}

interface PngImage {
  width: number;
  height: number;
  data: Uint8Array;
}

interface PngCtor {
  new (opts: { width: number; height: number }): PngImage;
  sync: { read(buf: Buffer): PngImage; write(png: PngImage): Buffer };
}

const jpeg = require('jpeg-js') as JpegApi;
const { PNG } = require('pngjs') as { PNG: PngCtor };

export const THUMB_MAX_EDGE = 320;
const THUMB_MAX_PIXELS = 24_000_000;
const THUMB_QUALITY = 60;

export function encodeSolidJpeg(width: number, height: number, rgb: [number, number, number] = [20, 120, 200]): Buffer {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = 255;
  }
  return Buffer.from(jpeg.encode({ data, width, height }, THUMB_QUALITY).data);
}

export function encodeSolidPng(width: number, height: number, rgb: [number, number, number] = [10, 180, 40]): Buffer {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    png.data[i * 4] = rgb[0];
    png.data[i * 4 + 1] = rgb[1];
    png.data[i * 4 + 2] = rgb[2];
    png.data[i * 4 + 3] = 255;
  }
  return PNG.sync.write(png);
}

export function jpegSize(buf: Buffer): { width: number; height: number } {
  const decoded = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 24 });
  return { width: decoded.width, height: decoded.height };
}

function sniff(buf: Buffer): 'jpeg' | 'png' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  return null;
}

function fitted(width: number, height: number): { width: number; height: number } {
  const edge = Math.max(width, height);
  if (edge <= THUMB_MAX_EDGE) return { width, height };
  const scale = THUMB_MAX_EDGE / edge;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Hạ mẫu theo ô. Ô lớn thì lấy mẫu thưa (tối đa 8 điểm mỗi chiều) để ảnh điện thoại không kẹt máy. */
function boxDownsample(src: Uint8Array, sw: number, sh: number, dw: number, dh: number): Uint8Array {
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * sh) / dh);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / dh));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 8));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * sw) / dw);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / dw));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 8));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy += stepY) {
        const row = yy * sw;
        for (let xx = x0; xx < x1; xx += stepX) {
          const i = (row + xx) * 4;
          r += src[i];
          g += src[i + 1];
          b += src[i + 2];
          a += src[i + 3];
          n += 1;
        }
      }
      const alpha = n ? a / n / 255 : 1;
      const o = (y * dw + x) * 4;
      out[o] = Math.round((n ? r / n : 255) * alpha + 255 * (1 - alpha));
      out[o + 1] = Math.round((n ? g / n : 255) * alpha + 255 * (1 - alpha));
      out[o + 2] = Math.round((n ? b / n : 255) * alpha + 255 * (1 - alpha));
      out[o + 3] = 255;
    }
  }
  return out;
}

function toJpeg(width: number, height: number, rgba: Uint8Array): Buffer {
  if (width < 1 || height < 1 || width * height > THUMB_MAX_PIXELS) {
    throw new BadRequestException('Ảnh quá lớn để tạo ảnh thu nhỏ.');
  }
  const size = fitted(width, height);
  const data = size.width === width && size.height === height ? rgba : boxDownsample(rgba, width, height, size.width, size.height);
  return Buffer.from(jpeg.encode({ data, width: size.width, height: size.height }, THUMB_QUALITY).data);
}

export function thumbnailStoragePath(storageKey: string): string {
  return thumbPath(storageKey);
}

function thumbPath(storageKey: string): string {
  if (storageKey.includes('..') || storageKey.startsWith('/') || storageKey.startsWith('\\') || storageKey.includes('\\')) {
    throw new BadRequestException('Không tạo được ảnh thu nhỏ.');
  }
  return join(uploadDir(), 'thu-nho', `${storageKey}.jpg`);
}

/** Tạo JPEG thu nhỏ nếu chưa có. Ảnh không phải JPEG hoặc PNG thì từ chối, không trả tệp gốc. */
export async function ensureThumbnail(storageKey: string, bytes: Buffer, mimeType: string): Promise<Buffer> {
  if (!mimeType.startsWith('image/')) throw new BadRequestException('Tệp này không phải ảnh.');
  const dest = thumbPath(storageKey);
  try {
    return await readFile(dest);
  } catch {
    // Chưa có file thu nhỏ thì tạo bên dưới.
  }
  const kind = sniff(bytes);
  if (!kind) throw new BadRequestException('Định dạng ảnh này chưa xem được dạng thu nhỏ.');
  let decoded: { width: number; height: number; data: Uint8Array };
  try {
    decoded = kind === 'jpeg'
      ? jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 24 })
      : PNG.sync.read(bytes);
  } catch {
    throw new BadRequestException('Không đọc được ảnh để tạo ảnh thu nhỏ.');
  }
  const jpegBytes = toJpeg(decoded.width, decoded.height, decoded.data);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, jpegBytes);
  return jpegBytes;
}
