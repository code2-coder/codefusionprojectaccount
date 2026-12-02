const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function waitForVite(url, retries = 60) {
  return new Promise((resolve, reject) => {
    const check = (attempt) => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (attempt >= retries) {
          reject(new Error('Vite dev server did not start in time.'));
        } else {
          setTimeout(() => check(attempt + 1), 300);
        }
      });
    };
    check(0);
  });
}

async function run() {
  let tsc;
  let vite;
  let electronProc;
  let restartingElectron = false;
  let restartTimer;

  const electronBuildReady = new Promise((resolve, reject) => {
    let initialBuildComplete = false;
    let pendingOutput = '';

    tsc = spawn(npxCmd, ['tsc', '-p', 'tsconfig.electron.json', '--watch'], {
      cwd: rootDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    });

    const handleOutput = (stream, chunk) => {
      stream.write(chunk);
      pendingOutput += chunk.toString();
      const lines = pendingOutput.split(/\r?\n/);
      pendingOutput = lines.pop() || '';

      for (const line of lines) {
        if (/File change detected|Starting compilation in watch mode/.test(line)) {
          clearTimeout(restartTimer);
        }

        const result = line.match(/Found (\d+) errors?\./);
        if (!result) continue;

        const hasErrors = Number(result[1]) > 0;
        if (!initialBuildComplete) {
          initialBuildComplete = true;
          if (hasErrors) {
            reject(new Error(`Electron TypeScript build failed: ${line}`));
          } else {
            resolve();
          }
        } else if (!hasErrors) {
          clearTimeout(restartTimer);
          restartTimer = setTimeout(() => {
            if (electronProc && !restartingElectron) {
              restartingElectron = true;
              electronProc.kill();
            }
          }, 300);
        }
      }
    };

    tsc.stdout.on('data', (chunk) => handleOutput(process.stdout, chunk));
    tsc.stderr.on('data', (chunk) => handleOutput(process.stderr, chunk));
    tsc.on('error', reject);
    tsc.on('close', (code) => {
      if (!initialBuildComplete) {
        reject(new Error(`Electron TypeScript watcher exited before compiling (code ${code}).`));
      }
    });
  });

  vite = spawn(npxCmd, ['vite', '--port', '5173'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  await Promise.all([waitForVite('http://localhost:5173'), electronBuildReady]);

  const electronBin = require('electron');
  const startElectron = () => {
    electronProc = spawn(electronBin, ['.'], {
      cwd: rootDir,
      stdio: 'inherit',
      env: { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' },
    });
    electronProc.on('close', (code) => {
      if (restartingElectron) {
        restartingElectron = false;
        startElectron();
        return;
      }
      tsc.kill();
      vite.kill();
      process.exit(code ?? 0);
    });
  };

  startElectron();

  process.on('SIGINT', () => {
    tsc.kill();
    vite.kill();
    electronProc?.kill();
    process.exit(0);
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
