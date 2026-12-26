// Opens the app with the computer. Only the downloaded app can do this, and only if the user has it switched on.
import { execFile } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isSea } from 'node:sea';

const NAME = 'Your Job For You', ID = 'io.github.harrisongreener.your-job-for-you', KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const command = (file, args) => new Promise((ok, no) => execFile(file, args, { windowsHide: true }, e => e ? no(e) : ok()));
const xml = t => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/** The arguments are replaced in tests. */
export function startup({ can = isSea(), platform = process.platform, exe = process.execPath, home = homedir(), run = command } = {}) {
  const plist = join(home, 'Library/LaunchAgents', `${ID}.plist`);
  return {
    can: can && (platform === 'win32' || platform === 'darwin'),
    /** Called each time the app opens too, in case its file has been moved. */
    async on() {
      if (platform === 'win32') return run('reg', ['add', KEY, '/v', NAME, '/t', 'REG_SZ', '/d', `"${exe}" --background`, '/f']);
      // A Mac runs a newly downloaded app from a temporary place until it is moved.
      if (exe.includes('/AppTranslocation/')) throw Object.assign(new Error('Move the app into your Applications folder and open it from there. Then turn this on.'), { shown: true });
      await mkdir(join(home, 'Library/LaunchAgents'), { recursive: true });
      await writeFile(plist, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>${ID}</string><key>ProgramArguments</key><array><string>${xml(exe)}</string><string>--background</string></array><key>RunAtLoad</key><true/></dict></plist>\n`);
    },
    async off() { if (platform === 'win32') await run('reg', ['delete', KEY, '/v', NAME, '/f']).catch(() => {}); else await rm(plist, { force: true }); },
  };
}
