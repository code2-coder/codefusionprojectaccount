"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RotatingLogger = void 0;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
class RotatingLogger {
    logDir;
    maxBytes;
    maxFiles;
    constructor(logDir, maxBytes = 5 * 1024 * 1024, maxFiles = 5) {
        this.logDir = logDir;
        this.maxBytes = maxBytes;
        this.maxFiles = maxFiles;
        node_fs_1.default.mkdirSync(this.logDir, { recursive: true });
    }
    get mainLogPath() {
        return node_path_1.default.join(this.logDir, 'app.log');
    }
    rotateIfNeeded() {
        try {
            if (!node_fs_1.default.existsSync(this.mainLogPath))
                return;
            const stat = node_fs_1.default.statSync(this.mainLogPath);
            if (stat.size < this.maxBytes)
                return;
            for (let i = this.maxFiles - 1; i >= 1; i -= 1) {
                const src = node_path_1.default.join(this.logDir, `app.${i}.log`);
                const dst = node_path_1.default.join(this.logDir, `app.${i + 1}.log`);
                if (node_fs_1.default.existsSync(src)) {
                    if (i + 1 > this.maxFiles)
                        node_fs_1.default.rmSync(src, { force: true });
                    else
                        node_fs_1.default.renameSync(src, dst);
                }
            }
            node_fs_1.default.renameSync(this.mainLogPath, node_path_1.default.join(this.logDir, 'app.1.log'));
        }
        catch {
            // Ignore logger rotation failures
        }
    }
    log(level, context, message, detail) {
        try {
            this.rotateIfNeeded();
            const ts = new Date().toISOString();
            const safeDetail = detail instanceof Error ? `${detail.name}: ${detail.message}` : detail ? JSON.stringify(detail) : '';
            const line = `[${ts}] [${level}] [${context}] ${message}${safeDetail ? ` | ${safeDetail}` : ''}\n`;
            node_fs_1.default.appendFileSync(this.mainLogPath, line, 'utf8');
        }
        catch {
            // Do not crash app on log write failure
        }
    }
    readRecent(lines = 100) {
        try {
            if (!node_fs_1.default.existsSync(this.mainLogPath))
                return [];
            const raw = node_fs_1.default.readFileSync(this.mainLogPath, 'utf8');
            const split = raw.trimEnd().split(/\r?\n/);
            return split.slice(-lines);
        }
        catch {
            return [];
        }
    }
}
exports.RotatingLogger = RotatingLogger;
//# sourceMappingURL=logger.js.map