import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  Optional,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { EnvService } from '../config/env.service';

export interface SavedFileMetadata {
  storagePath: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly storageRoot: string;

  constructor(@Optional() private readonly env?: EnvService) {
    const configuredPath = this.env?.storagePath || process.env.STORAGE_PATH;
    // Priority: Explicit env var -> Container standard path -> Monorepo paths
    const candidates = [
      configuredPath ? path.resolve(process.cwd(), configuredPath) : null,
      '/app/data/storage',
      path.resolve(process.cwd(), 'data/storage'),
      path.resolve(process.cwd(), '../../data/storage'),
      path.resolve(__dirname, '../../../../data/storage'),
    ].filter(Boolean) as string[];

    this.storageRoot =
      candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];

    try {
      this.ensureDirectory(this.storageRoot);
      this.ensureDirectory(path.join(this.storageRoot, 'products'));
      this.ensureDirectory(path.join(this.storageRoot, 'products', 'uploads'));
      this.ensureDirectory(path.join(this.storageRoot, 'organization'));
      this.ensureDirectory(path.join(this.storageRoot, 'reports'));
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Storage initialization warning for root "${this.storageRoot}": ${errorMsg}. Uploads will fail until permissions or mount paths are resolved.`,
      );
    }
  }

  public getStorageRoot(): string {
    return this.storageRoot;
  }

  public ensureDirectory(dirPath: string): void {
    try {
      if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to ensure directory: ${dirPath} (${errorMsg})`);
      throw new InternalServerErrorException(
        `Failed to create or access storage directory "${dirPath}": ${errorMsg}`,
      );
    }
  }

  /**
   * ADV-257: Strict directory containment check immune to sibling-prefix bypasses
   * (e.g. `/app/data/storage-evil` vs `/app/data/storage`).
   */
  public isWithinDirectory(rootDir: string, targetPath: string): boolean {
    const resolvedRoot = path.resolve(rootDir);
    const resolvedTarget = path.resolve(targetPath);
    const rel = path.relative(resolvedRoot, resolvedTarget);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  }

  /**
   * ADV-252: Validate raster image uploads by magic bytes (disallowing SVG/HTML/script uploads)
   * and derive canonical extension + MIME type from actual file content rather than originalname.
   */
  public validateImageBuffer(file: Express.Multer.File): {
    ext: string;
    mimeType: string;
  } {
    if (!file || !file.buffer || file.buffer.length < 12) {
      throw new BadRequestException('Invalid or empty image file');
    }

    const buf = file.buffer;

    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { ext: '.jpg', mimeType: 'image/jpeg' };
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return { ext: '.png', mimeType: 'image/png' };
    }

    // GIF: GIF87a or GIF89a
    const header6 = buf.subarray(0, 6).toString('ascii');
    if (header6 === 'GIF87a' || header6 === 'GIF89a') {
      return { ext: '.gif', mimeType: 'image/gif' };
    }

    // WebP: RIFF....WEBP
    if (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { ext: '.webp', mimeType: 'image/webp' };
    }

    throw new BadRequestException(
      'Invalid or disallowed image format. Only verified JPG, PNG, WebP, and GIF images are permitted (SVG is disallowed).',
    );
  }

  /**
   * Save an uploaded product image file to disk.
   */
  async saveProductImage(
    productId: string,
    file: Express.Multer.File,
  ): Promise<SavedFileMetadata> {
    if (!productId || !/^[a-zA-Z0-9_-]{1,128}$/.test(productId)) {
      throw new BadRequestException('Invalid product ID for image storage');
    }

    const { ext, mimeType } = this.validateImageBuffer(file);
    const uploadDir = path.join(
      this.storageRoot,
      'products',
      'uploads',
      productId,
    );
    if (
      !this.isWithinDirectory(
        path.join(this.storageRoot, 'products', 'uploads'),
        uploadDir,
      )
    ) {
      throw new BadRequestException('Invalid product upload directory');
    }
    this.ensureDirectory(uploadDir);

    const origExt = path.extname(file.originalname || '');
    const baseName =
      path
        .basename(file.originalname || 'image', origExt)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 80) || 'image';
    const safeFileName = `${Date.now()}_${baseName}${ext}`;
    const destinationPath = path.join(uploadDir, safeFileName);

    try {
      await fs.promises.writeFile(destinationPath, file.buffer);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Failed to write product image file to ${destinationPath}: ${errorMsg}`,
      );
      throw new InternalServerErrorException(
        `Failed to save product image to storage: ${errorMsg}`,
      );
    }

    const relativeStoragePath = `products/uploads/${productId}/${safeFileName}`;

    return {
      storagePath: relativeStoragePath,
      fileName: file.originalname,
      mimeType,
      byteSize: file.size,
    };
  }

  /**
   * Save an uploaded image file under a specific storage category (e.g. 'reports', 'organization', 'products').
   */
  async saveImage(
    category: string,
    file: Express.Multer.File,
    subDirectory?: string,
  ): Promise<SavedFileMetadata> {
    const { ext, mimeType } = this.validateImageBuffer(file);
    const safeCategory = category.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeSubDir = subDirectory
      ? subDirectory.replace(/[^a-zA-Z0-9_-]/g, '_')
      : '';
    const uploadDir = safeSubDir
      ? path.join(this.storageRoot, safeCategory, safeSubDir)
      : path.join(this.storageRoot, safeCategory);
    if (!this.isWithinDirectory(this.storageRoot, uploadDir)) {
      throw new BadRequestException('Invalid storage category');
    }
    this.ensureDirectory(uploadDir);

    const origExt = path.extname(file.originalname || '');
    const baseName =
      path
        .basename(file.originalname || 'image', origExt)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 80) || 'image';
    const safeFileName = `${Date.now()}_${baseName}${ext}`;
    const destinationPath = path.join(uploadDir, safeFileName);

    try {
      await fs.promises.writeFile(destinationPath, file.buffer);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Failed to write image file to ${destinationPath}: ${errorMsg}`,
      );
      throw new InternalServerErrorException(
        `Failed to save image to storage: ${errorMsg}`,
      );
    }

    const relativeStoragePath = safeSubDir
      ? `${safeCategory}/${safeSubDir}/${safeFileName}`
      : `${safeCategory}/${safeFileName}`;

    return {
      storagePath: relativeStoragePath,
      fileName: file.originalname,
      mimeType,
      byteSize: file.size,
    };
  }

  /**
   * List image files in a specific storage category.
   */
  async listImages(category: string): Promise<SavedFileMetadata[]> {
    const safeCategory = category.replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetDir = path.join(this.storageRoot, safeCategory);
    if (!fs.existsSync(targetDir)) {
      return [];
    }

    const mimeTypes: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml',
    };

    const results: SavedFileMetadata[] = [];
    const files = await fs.promises.readdir(targetDir, { withFileTypes: true });

    for (const file of files) {
      if (file.isFile()) {
        const ext = path.extname(file.name).toLowerCase();
        if (mimeTypes[ext]) {
          const fullPath = path.join(targetDir, file.name);
          const stat = await fs.promises.stat(fullPath);
          results.push({
            storagePath: `${safeCategory}/${file.name}`,
            fileName: file.name.replace(/^\d+_/, ''),
            mimeType: mimeTypes[ext],
            byteSize: stat.size,
          });
        }
      }
    }

    return results;
  }

  /**
   * Safely resolve a relative storage path or product image path.
   * Handles path traversal prevention and case-insensitive fallback on Linux.
   */
  resolveFilePath(relativePath: string): {
    fullPath: string | null;
    exists: boolean;
  } {
    if (!relativePath || typeof relativePath !== 'string') {
      return { fullPath: null, exists: false };
    }

    // Clean leading slashes and normalize
    const cleanPath = relativePath.replace(/^(\/|\\)+/, '').replace(/\\/g, '/');

    // Build candidate paths to check:
    // 1. As provided (e.g. 'products/uploads/uuid/img.jpg' or 'products/img.jpg')
    // 2. Resolved within 'products/' if not already starting with 'products/' (e.g. 'img.jpg' -> 'products/img.jpg')
    // 3. Legacy fallback for 'abm/' -> 'products/abm/'
    const targetRelatives: string[] = [cleanPath];
    if (!cleanPath.startsWith('products/')) {
      targetRelatives.push(path.join('products', cleanPath));
    }
    if (cleanPath.startsWith('abm/')) {
      targetRelatives.push(path.join('products', cleanPath));
    }

    for (const targetRelative of targetRelatives) {
      const resolvedPath = path.resolve(this.storageRoot, targetRelative);

      // ADV-257: Prevent directory traversal and sibling-prefix bypass attacks
      if (!this.isWithinDirectory(this.storageRoot, resolvedPath)) {
        throw new BadRequestException('Invalid file path');
      }

      // 1. Direct file check (canonicalized via realpathSync to prevent symlink escape)
      if (fs.existsSync(resolvedPath)) {
        const realRoot = fs.existsSync(this.storageRoot)
          ? fs.realpathSync(this.storageRoot)
          : this.storageRoot;
        const realPath = fs.realpathSync(resolvedPath);
        if (!this.isWithinDirectory(realRoot, realPath)) {
          throw new BadRequestException('Invalid file path');
        }
        const stat = fs.statSync(realPath);
        if (stat.isFile()) {
          return { fullPath: realPath, exists: true };
        }
      }

      // 2. Case-insensitive fallback lookup for Linux container environments
      const fallbackPath = this.findFileCaseInsensitive(
        this.storageRoot,
        targetRelative,
      );
      if (fallbackPath) {
        const realRoot = fs.existsSync(this.storageRoot)
          ? fs.realpathSync(this.storageRoot)
          : this.storageRoot;
        const realFallback = fs.realpathSync(fallbackPath);
        if (!this.isWithinDirectory(realRoot, realFallback)) {
          throw new BadRequestException('Invalid file path');
        }
        return { fullPath: realFallback, exists: true };
      }
    }

    return {
      fullPath: path.resolve(this.storageRoot, targetRelatives[0]),
      exists: false,
    };
  }

  /**
   * Delete an uploaded file if it exists inside the uploads directory.
   */
  async deleteFile(relativePath: string): Promise<boolean> {
    let fullPath: string | null = null;
    let exists = false;
    try {
      const resolved = this.resolveFilePath(relativePath);
      fullPath = resolved.fullPath;
      exists = resolved.exists;
    } catch {
      return false;
    }
    if (!exists || !fullPath) return false;

    // Safety guard: only allow deleting files within designated upload subdirectories
    const realRoot = fs.existsSync(this.storageRoot)
      ? fs.realpathSync(this.storageRoot)
      : this.storageRoot;
    const allowedDirs = [
      path.resolve(realRoot, 'products', 'uploads'),
      path.resolve(realRoot, 'organization'),
      path.resolve(realRoot, 'reports'),
    ];
    const isAllowed = allowedDirs.some((dir) =>
      this.isWithinDirectory(dir, fullPath),
    );
    if (!isAllowed) {
      return false;
    }

    try {
      await fs.promises.unlink(fullPath);
      return true;
    } catch (err) {
      this.logger.warn(`Failed to delete file: ${fullPath}`, err);
      return false;
    }
  }

  /**
   * Case-insensitive file traversal helper.
   */
  private findFileCaseInsensitive(
    root: string,
    relPath: string,
  ): string | null {
    const parts = relPath.split(/[/\\]+/).filter(Boolean);
    let currentDir = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i].toLowerCase();
      const isLast = i === parts.length - 1;

      try {
        const entries = fs.readdirSync(currentDir);
        const match = entries.find((e) => e.toLowerCase() === part);
        if (!match) return null;

        currentDir = path.join(currentDir, match);

        if (isLast) {
          const stat = fs.statSync(currentDir);
          return stat.isFile() ? currentDir : null;
        }
      } catch {
        return null;
      }
    }

    return null;
  }
}
