"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateCustomerPhotoPath = validateCustomerPhotoPath;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const errors_1 = require("../../database/errors");
function validateCustomerPhotoPath(businessAssetsDir, photoPath) {
    if (!photoPath)
        return '';
    const assetRoot = node_path_1.default.resolve(businessAssetsDir);
    let resolvedPath;
    try {
        resolvedPath = node_fs_1.default.realpathSync(photoPath);
    }
    catch {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Customer photo must be selected from the image picker.');
    }
    const realAssetRoot = node_fs_1.default.realpathSync(assetRoot);
    const relativePath = node_path_1.default.relative(realAssetRoot, resolvedPath);
    if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${node_path_1.default.sep}`) || node_path_1.default.isAbsolute(relativePath)) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Customer photo must be stored in the business assets folder.');
    }
    const ext = node_path_1.default.extname(resolvedPath).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Customer photo must be a JPG, PNG, or WebP image.');
    }
    const stat = node_fs_1.default.statSync(resolvedPath);
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Customer photo must be a file smaller than 5 MB.');
    }
    return resolvedPath;
}
//# sourceMappingURL=customerPhoto.js.map