import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../../database/errors';

export function validateCustomerPhotoPath(businessAssetsDir: string, photoPath?: string): string {
  if (!photoPath) return '';

  const assetRoot = path.resolve(businessAssetsDir);
  let resolvedPath: string;
  try {
    resolvedPath = fs.realpathSync(photoPath);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Customer photo must be selected from the image picker.');
  }
  const realAssetRoot = fs.realpathSync(assetRoot);
  const relativePath = path.relative(realAssetRoot, resolvedPath);
  if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
    throw new AppError('VALIDATION_ERROR', 'Customer photo must be stored in the business assets folder.');
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    throw new AppError('VALIDATION_ERROR', 'Customer photo must be a JPG, PNG, or WebP image.');
  }
  const stat = fs.statSync(resolvedPath);
  if (!stat.isFile() || stat.size > 5 * 1024 * 1024) {
    throw new AppError('VALIDATION_ERROR', 'Customer photo must be a file smaller than 5 MB.');
  }
  return resolvedPath;
}
