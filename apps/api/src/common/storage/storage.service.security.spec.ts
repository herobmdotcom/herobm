import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { StorageService } from './storage.service';

describe('StorageService security (ADV-281 & ADV-257)', () => {
  let tmpRoot: string;
  let service: StorageService;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'herobm-storage-sec-'));
    service = new StorageService({ storagePath: tmpRoot } as never);
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('rejects SVG uploads even if disguised with image/png mimetype', () => {
    const svgBuf = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><text>hello</text></svg>',
      'utf8',
    );
    const fakeFile = {
      originalname: 'logo.svg',
      mimetype: 'image/png',
      buffer: svgBuf,
      size: svgBuf.length,
    } as Express.Multer.File;

    expect(() => service.validateImageBuffer(fakeFile)).toThrow(
      BadRequestException,
    );
  });

  it('accepts valid PNG magic bytes and derives canonical .png extension', async () => {
    const pngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const file = {
      originalname: 'tricky.svg',
      mimetype: 'image/png',
      buffer: pngHeader,
      size: pngHeader.length,
    } as Express.Multer.File;

    const saved = await service.saveImage('organization', file);
    expect(saved.storagePath.endsWith('.png')).toBe(true);
    expect(saved.mimeType).toBe('image/png');
  });

  it('blocks sibling-directory prefix traversal in isWithinDirectory()', () => {
    const root = path.resolve('/app/data/storage');
    const sibling = path.resolve('/app/data/storage-backup/secret.txt');
    const child = path.resolve('/app/data/storage/products/img.png');

    expect(service.isWithinDirectory(root, sibling)).toBe(false);
    expect(service.isWithinDirectory(root, child)).toBe(true);
  });

  it('rejects path traversal in productId on saveProductImage()', async () => {
    const pngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const file = {
      originalname: 'img.png',
      mimetype: 'image/png',
      buffer: pngHeader,
      size: pngHeader.length,
    } as Express.Multer.File;

    await expect(service.saveProductImage('../escape', file)).rejects.toThrow(
      BadRequestException,
    );
  });
});
