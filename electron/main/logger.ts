import fs from 'node:fs';
import path from 'node:path';

export class RotatingLogger {
  private readonly logDir: string;
  private readonly maxBytes: number;
  private readonly maxFiles: number;

  constructor(logDir: string, maxBytes = 5 * 1024 * 1024, maxFiles = 5) {
    this.logDir = logDir;
    this.maxBytes = maxBytes;
    this.maxFiles = maxFiles;
    fs.mkdirSync(this.logDir, { recursive: true });
  }

  private get mainLogPath(): string {
    return path.join(this.logDir, 'app.log');
  }

  private rotateIfNeeded(): void {
    try {
      if (!fs.existsSync(this.mainLogPath)) return;
      const stat = fs.statSync(this.mainLogPath);
      if (stat.size < this.maxBytes) return;

      for (let i = this.maxFiles - 1; i >= 1; i -= 1) {
        const src = path.join(this.logDir, `app.${i}.log`);
        const dst = path.join(this.logDir, `app.${i + 1}.log`);
        if (fs.existsSync(src)) {
          if (i + 1 > this.maxFiles) fs.rmSync(src, { force: true });
          else fs.renameSync(src, dst);
        }
      }
      fs.renameSync(this.mainLogPath, path.join(this.logDir, 'app.1.log'));
    } catch {
      // Ignore logger rotation failures
    }
  }

  public log(level: 'INFO' | 'WARN' | 'ERROR', context: string, message: string, detail?: unknown): void {
    try {
      this.rotateIfNeeded();
      const ts = new Date().toISOString();
      const safeDetail = detail instanceof Error ? `${detail.name}: ${detail.message}` : detail ? JSON.stringify(detail) : '';
      const line = `[${ts}] [${level}] [${context}] ${message}${safeDetail ? ` | ${safeDetail}` : ''}\n`;
      fs.appendFileSync(this.mainLogPath, line, 'utf8');
    } catch {
      // Do not crash app on log write failure
    }
  }

  public readRecent(lines = 100): string[] {
    try {
      if (!fs.existsSync(this.mainLogPath)) return [];
      const raw = fs.readFileSync(this.mainLogPath, 'utf8');
      const split = raw.trimEnd().split(/\r?\n/);
      return split.slice(-lines);
    } catch {
      return [];
    }
  }
}
