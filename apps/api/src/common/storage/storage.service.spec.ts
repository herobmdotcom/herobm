import { InternalServerErrorException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { StorageService } from './storage.service';

describe('StorageService', () => {
  let service: StorageService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [StorageService],
    }).compile();

    service = module.get<StorageService>(StorageService);
  });

  it('should save and list images in a generic category', async () => {
    const mockFile: Express.Multer.File = {
      fieldname: 'file',
      originalname: 'test_logo.png',
      encoding: '7bit',
      mimetype: 'image/png',
      size: 120,
      buffer: Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      ]),
      stream: null as any,
      destination: '',
      filename: '',
      path: '',
    };

    const saved = await service.saveImage('organization', mockFile);
    expect(saved.storagePath).toContain('organization/');
    expect(saved.fileName).toBe('test_logo.png');
    expect(saved.mimeType).toBe('image/png');

    const images = await service.listImages('organization');
    expect(images.some((img) => img.fileName === 'test_logo.png')).toBe(true);

    const resolved = service.resolveFilePath(saved.storagePath);
    expect(resolved.exists).toBe(true);
    expect(resolved.fullPath).toBeDefined();

    const deleted = await service.deleteFile(saved.storagePath);
    expect(deleted).toBe(true);
  });

  it('should save and delete images in reports category with subdirectory', async () => {
    const mockFile: Express.Multer.File = {
      fieldname: 'file',
      originalname: 'chart.jpg',
      encoding: '7bit',
      mimetype: 'image/jpeg',
      size: 200,
      buffer: Buffer.from([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
      ]),
      stream: null as any,
      destination: '',
      filename: '',
      path: '',
    };

    const saved = await service.saveImage('reports', mockFile, 'monthly');
    expect(saved.storagePath).toContain('reports/monthly/');

    const resolved = service.resolveFilePath(saved.storagePath);
    expect(resolved.exists).toBe(true);

    const deleted = await service.deleteFile(saved.storagePath);
    expect(deleted).toBe(true);
  });

  it('should not allow deleting files outside allowed directories', async () => {
    const deleted = await service.deleteFile('../../../etc/passwd');
    expect(deleted).toBe(false);
  });

  it('should throw InternalServerErrorException when ensureDirectory fails', () => {
    expect(() => service.ensureDirectory('\0invalid_path')).toThrow(
      InternalServerErrorException,
    );
  });

  it('should throw InternalServerErrorException when saveImage fails due to directory creation error', async () => {
    jest.spyOn(service, 'ensureDirectory').mockImplementation(() => {
      throw new InternalServerErrorException(
        'Failed to create or access storage directory',
      );
    });

    const mockFile: Express.Multer.File = {
      fieldname: 'file',
      originalname: 'logo.jpg',
      encoding: '7bit',
      mimetype: 'image/jpeg',
      size: 100,
      buffer: Buffer.from([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
      ]),
      stream: null as any,
      destination: '',
      filename: '',
      path: '',
    };

    await expect(service.saveImage('organization', mockFile)).rejects.toThrow(
      InternalServerErrorException,
    );

    jest.restoreAllMocks();
  });
});
