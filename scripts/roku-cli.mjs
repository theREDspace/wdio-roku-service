#!/usr/bin/env node
/**
 * Interactive command line remote for a Roku, built on the ECP bindings in this package.
 *
 * Usage:
 *   npm run remote -- [ip]
 *   node scripts/roku-cli.mjs --ip 192.168.1.50
 *
 * The Roku IP is taken from the argument, then ROKU_IP in the environment, then a .env file.
 * Screenshots and sideloading also need ROKU_USER / ROKU_PW.
 *
 * Screenshots are drawn in the terminal when it supports an inline image protocol, falling back to
 * chafa/viu/imgcat/catimg if one is installed. Set ROKU_IMAGE_RENDERER to override the choice.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (Number(process.versions.node.split('.')[0]) < 20) {
  console.error(`This script needs Node 20 or newer (running ${process.version}).`);
  process.exit(1);
}

/** Load KEY=VALUE pairs from a .env file without overwriting anything already in the environment. */
const loadEnv = (file) => {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match || line.trimStart().startsWith('#')) continue;
    const value = match[2].trim().replace(/^["']|["']$/g, '');
    if (value && process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
};
loadEnv(path.join(process.cwd(), '.env'));
loadEnv(path.join(root, '.env'));

// The bindings are consumed as compiled ESM, so build them if this is a fresh checkout.
const npm = (args, message) => {
  console.log(message);
  const result = spawnSync('npm', args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) {
    console.error(`\`npm ${args.join(' ')}\` failed. Run it manually in ${root} and try again.`);
    process.exit(1);
  }
};
if (!fs.existsSync(path.join(root, 'node_modules'))) npm(['install'], 'Installing dependencies...');
if (!fs.existsSync(path.join(root, 'dist', 'controller.js'))) npm(['run', 'build'], 'Building the bindings...');

const load = (file) => import(pathToFileURL(path.join(root, 'dist', file)).href);
const { Buttons, keyPress, keyDown, keyUp, keySequence, keyboardInput } = await load('controller.js');
const { ECP, endpoints } = await load('ecp.js');
const { sleep, getAuthHeaders } = await load('utils.js');
const { deeplink, exitChannel, getChannelState, inputChannel, launchChannel } = await load('channel.js');
const { installByID } = await load('install.js');
const {
  getActiveApp,
  getAppIcon,
  getAppUI,
  getApps,
  getDeviceInfo,
  getPlayer,
  getSGNodes,
  getSGOrphans,
  getScreenshot,
} = await load('info.js');

const argv = process.argv.slice(2);
const ipFlag = argv.indexOf('--ip');
const ipArg = ipFlag >= 0 ? argv[ipFlag + 1] : argv.find((arg) => !arg.startsWith('-'));
if (ipArg) process.env.ROKU_IP = ipArg;

if (!process.stdin.isTTY) {
  console.error('This script needs an interactive terminal.');
  process.exit(1);
}

if (!process.env.ROKU_IP) {
  process.env.ROKU_IP = await ask('Roku IP address: ');
  if (!process.env.ROKU_IP) process.exit(1);
}

/* --------------------------------------------------------------------- output helpers */

const dim = (text) => `\x1b[2m${text}\x1b[0m`;
const bold = (text) => `\x1b[1m${text}\x1b[0m`;
const info = (text) => console.log(text);
const good = (text) => console.log(`\x1b[32m✓\x1b[0m ${text}`);
const bad = (text) => console.log(`\x1b[31m✗\x1b[0m ${text}`);

const report = (error) => bad(error instanceof Error ? error.message : String(error));

/** Print a check or cross for an ECP response and return whether it succeeded. */
const checkResponse = async (response, label) => {
  if (response.ok) {
    good(label);
    return true;
  }
  bad(`${label} — Roku returned ${response.status} ${response.statusText}`);
  return false;
};

const timestamped = (extension) => `roku-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`;

/** Pull `<tag>value</tag>` pairs out of an ECP XML response. */
const parseTags = (xml) => {
  const result = {};
  for (const [, tag, value] of xml.matchAll(/<([a-zA-Z0-9-_]+)>([^<]*)<\/\1>/g)) result[tag] = value.trim();
  return result;
};

const printTags = (tags, keys) => {
  const shown = keys ? keys.filter((key) => tags[key] !== undefined) : Object.keys(tags);
  if (shown.length === 0) return info(dim('  (no data)'));
  const width = Math.max(...shown.map((key) => key.length));
  for (const key of shown) info(`  ${key.padEnd(width)}  ${tags[key]}`);
};

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (answer) => (rl.close(), resolve(answer.trim()))));
}

/* --------------------------------------------------------------------- screenshots */

const shotDir = path.join(os.tmpdir(), 'roku-cli');

const which = (tool) => spawnSync('which', [tool], { encoding: 'utf8' }).status === 0;

/** How wide, in terminal cells, to draw a screenshot. */
const imageWidth = () => Math.max(20, Math.min(process.stdout.columns ?? 80, 100));

/**
 * Pick how to draw images. Terminals that speak an inline image protocol get the real picture;
 * otherwise fall back to an image-to-text tool, and failing that just report the file path.
 * Override with ROKU_IMAGE_RENDERER or the `renderer` command.
 */
const detectRenderer = () => {
  const program = (process.env.TERM_PROGRAM ?? '').toLowerCase();
  if (process.env.TERM === 'xterm-kitty' || process.env.KITTY_WINDOW_ID || program === 'ghostty') return 'kitty';
  if (process.env.KONSOLE_VERSION) return 'iterm';
  if (['iterm.app', 'wezterm', 'hyper', 'vscode', 'cursor', 'tabby', 'rio'].includes(program)) return 'iterm';
  return ['chafa', 'viu', 'imgcat', 'catimg'].find(which) ?? 'none';
};

let renderer = process.env.ROKU_IMAGE_RENDERER?.trim() || detectRenderer();

/** tmux swallows unknown escape sequences unless they are wrapped in its passthrough sequence. */
const writeEscape = (sequence) => {
  if (process.env.TMUX) process.stdout.write(`\x1bPtmux;${sequence.replaceAll('\x1b', '\x1b\x1b')}\x1b\\`);
  else process.stdout.write(sequence);
};

/** iTerm2 inline image protocol, also understood by WezTerm, Konsole, Hyper and VS Code style terminals. */
const drawIterm = (image, name) => {
  const args = `inline=1;size=${image.length};width=${imageWidth()};preserveAspectRatio=1;name=${Buffer.from(name).toString('base64')}`;
  writeEscape(`\x1b]1337;File=${args}:${image.toString('base64')}\x07`);
  process.stdout.write('\n');
};

/** Kitty graphics protocol, which only accepts PNG, sent in the 4096 byte chunks the spec asks for. */
const drawKitty = (pngPath) => {
  const data = fs.readFileSync(pngPath).toString('base64');
  for (let offset = 0; offset < data.length; offset += 4096) {
    const chunk = data.slice(offset, offset + 4096);
    const more = offset + 4096 < data.length ? 1 : 0;
    const control = offset === 0 ? `a=T,f=100,c=${imageWidth()},m=${more}` : `m=${more}`;
    writeEscape(`\x1b_G${control};${chunk}\x1b\\`);
  }
  process.stdout.write('\n');
};

const toPng = (jpgPath) => {
  const pngPath = jpgPath.replace(/\.jpg$/, '.png');
  const converters = [
    ['sips', ['-s', 'format', 'png', jpgPath, '--out', pngPath]],
    ['magick', [jpgPath, pngPath]],
    ['convert', [jpgPath, pngPath]],
  ];
  for (const [tool, args] of converters) {
    if (which(tool) && spawnSync(tool, args).status === 0 && fs.existsSync(pngPath)) return pngPath;
  }
  return undefined;
};

const drawWithTool = (tool, file) => {
  const width = imageWidth();
  const args = {
    chafa: ['--size', `${width}x`, file],
    viu: ['-w', String(width), file],
    imgcat: [file],
    catimg: ['-w', String(width * 2), file],
  }[tool] ?? [file];
  spawnSync(tool, args, { stdio: 'inherit' });
};

const drawImage = (image, file) => {
  if (renderer === 'iterm') return drawIterm(image, path.basename(file));
  if (renderer === 'kitty') {
    const png = toPng(file);
    if (png) return drawKitty(png);
    info(dim('  Could not convert the screenshot to PNG for the kitty protocol.'));
  } else if (renderer !== 'none' && which(renderer)) {
    return drawWithTool(renderer, file);
  }
  info(dim(`  No inline image support detected — open ${file} to view it.`));
  info(dim('  Install chafa or set ROKU_IMAGE_RENDERER (iterm, kitty, chafa, viu, imgcat, catimg) to draw it here.'));
};

/**
 * The developer screenshot utility only captures the sideloaded "dev" channel. Anything else in the
 * foreground makes the Roku answer "Screenshot not ok" and never write /pkgs/dev.jpg, which the
 * bindings surface as an authentication failure, so spell out the real reason.
 */
const screenshotHint = async () => {
  try {
    const xml = await (await getActiveApp()).text();
    const id = /<app[^>]*\bid="([^"]*)"/.exec(xml)?.[1];
    const name = /<app[^>]*>([^<]*)<\/app>/.exec(xml)?.[1]?.trim();
    if (id && id !== 'dev') {
      return `The Roku only screenshots the sideloaded "dev" channel, and ${name || id} (id ${id}) is in the foreground — run \`launch dev\` first.`;
    }
  } catch {
    // Fall through to the generic advice when the device will not say what is running.
  }
  return 'Check that the developer server is on and that ROKU_USER / ROKU_PW are right (set them with `creds <user> <password>`).';
};

/**
 * Capture the screen through the package bindings, save it, and draw it in the terminal.
 * The bindings authenticate with ROKU_USER / ROKU_PW, defaulting to rokudev / 1234.
 */
const captureScreenshot = async (file = path.join(shotDir, timestamped('jpg'))) => {
  // The bindings print the whole stack trace when the digest handshake fails, which buries the
  // remote. Collect it instead and fold the useful part into one line.
  const describe = (value) =>
    value instanceof Error ? [value.message, value.cause?.message].filter(Boolean).join(': ') : String(value);
  const noise = [];
  const consoleError = console.error;
  console.error = (...args) => noise.push(args.map(describe).join(' '));

  let response;
  try {
    response = await getScreenshot();
  } catch (error) {
    const detail = noise.length > 0 ? ` (${noise[0]})` : '';
    throw new Error(`${describe(error).replace(/[.!]+$/, '')}${detail}. ${await screenshotHint()}`);
  } finally {
    console.error = consoleError;
  }
  const image = Buffer.from(await response.arrayBuffer());
  // A Roku that never took the shot answers with an HTML error page rather than an image.
  if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8) {
    throw new Error(`The Roku returned ${image.length} bytes that are not a JPEG. ${await screenshotHint()}`);
  }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, image);
  return { image, file };
};

/* --------------------------------------------------------------------- the dev channel */

/** The Roku prints the outcome of an install or delete in a red font element on the returned page. */
const pageMessage = (html) => {
  const highlighted = /<font color="red">([\s\S]*?)<\/font>/i.exec(html)?.[1];
  return (highlighted ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
};

/**
 * Post a form to the Roku developer server on port 80, authenticating with the package's digest helper.
 *
 * getAuthHeaders returns `Content-Type: application/json` alongside the Authorization header, which
 * would stop fetch from adding the multipart boundary the Roku needs to read the form, so it is
 * dropped here. The helper's own probe posts a Delete, which is harmless ahead of either of these.
 */
const devConsole = async (fields, archive) => {
  const headers = await getAuthHeaders(endpoints.load, 'POST');
  if (headers === undefined) {
    throw new Error('The Roku rejected the developer credentials — check ROKU_USER / ROKU_PW, or use `creds`.');
  }
  const { 'Content-Type': _multipartIsSetByFetch, ...auth } = headers;

  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  if (archive) form.append('archive', new Blob([fs.readFileSync(archive)]), path.basename(archive));
  else form.append('archive', '');

  const response = await ECP(endpoints.load, 'POST', false, form, auth);
  if (!response.ok) throw new Error(`The developer server returned ${response.status} ${response.statusText}`);
  return pageMessage(await response.text());
};

/** The sideloaded channel always has the id "dev". */
const devChannel = async () => {
  const xml = await (await getApps()).text();
  const match = /<app\s+id="dev"([^>]*)>([^<]*)<\/app>/.exec(xml);
  if (!match) return undefined;
  return { name: match[2].trim() || 'dev', version: /version="([^"]*)"/.exec(match[1])?.[1] ?? '' };
};

const describeChannel = (channel) => `${channel.name}${channel.version ? ` ${channel.version}` : ''}`;

/* --------------------------------------------------------------------- commands */

const commands = {
  help: {
    usage: 'help',
    description: 'List these commands',
    run: () => printHelp(),
  },
  apps: {
    usage: 'apps',
    description: 'List the installed channels',
    run: async () => {
      const xml = await (await getApps()).text();
      const apps = [...xml.matchAll(/<app\s+([^>]*)>([^<]*)<\/app>/g)].map(([, attrs, name]) => ({
        id: /id="([^"]*)"/.exec(attrs)?.[1] ?? '?',
        version: /version="([^"]*)"/.exec(attrs)?.[1] ?? '',
        name: name.trim(),
      }));
      const width = Math.max(...apps.map((app) => app.id.length));
      for (const app of apps) info(`  ${app.id.padEnd(width)}  ${app.name} ${dim(app.version)}`);
    },
  },
  info: {
    usage: 'info [all]',
    description: 'Device info',
    run: async (args) => {
      const tags = parseTags(await (await getDeviceInfo()).text());
      const summary = [
        'friendly-device-name',
        'model-name',
        'model-number',
        'serial-number',
        'software-version',
        'software-build',
        'power-mode',
        'developer-enabled',
        'network-type',
        'user-device-location',
      ];
      printTags(tags, args[0] === 'all' ? undefined : summary);
    },
  },
  active: {
    usage: 'active',
    description: 'Show the channel currently in the foreground',
    run: async () => {
      const xml = await (await getActiveApp()).text();
      const app = /<app(?:\s+([^>]*))?>([^<]*)<\/app>/.exec(xml);
      info(`  ${app?.[2]?.trim() || 'unknown'} ${dim(/id="([^"]*)"/.exec(app?.[1] ?? '')?.[1] ?? '')}`);
    },
  },
  player: {
    usage: 'player',
    description: 'Media player state (position, duration, errors)',
    run: async () => {
      const xml = await (await getPlayer()).text();
      info(`  state  ${/state="([^"]*)"/.exec(xml)?.[1] ?? 'unknown'}`);
      printTags(parseTags(xml));
    },
  },
  ui: {
    usage: 'ui [file]',
    description: 'Dump the current scene XML (saved to a file when given a path)',
    run: async (args) => {
      const xml = await (await getAppUI()).text();
      if (args[0]) {
        fs.writeFileSync(args[0], xml);
        return good(`Scene XML written to ${args[0]}`);
      }
      const lines = xml.split('\n');
      info(lines.slice(0, 200).join('\n'));
      if (lines.length > 200) info(dim(`  ...${lines.length - 200} more lines, pass a file path to save the full XML`));
    },
  },
  nodes: {
    usage: 'nodes [orphans] [file]',
    description: 'Dump the SceneGraph node tree',
    run: async (args) => {
      const orphans = args[0] === 'orphans';
      const xml = await (await (orphans ? getSGOrphans() : getSGNodes())).text();
      const file = orphans ? args[1] : args[0];
      if (file) {
        fs.writeFileSync(file, xml);
        return good(`Nodes written to ${file}`);
      }
      info(xml.split('\n').slice(0, 200).join('\n'));
    },
  },
  perf: {
    usage: 'perf',
    description: 'Channel performance counters',
    run: async () => info(await (await ECP(endpoints.performance, 'GET')).text()),
  },
  icon: {
    usage: 'icon <channelId> [file]',
    description: 'Download a channel icon',
    run: async ([channelId, file = timestamped('png')]) => {
      if (!channelId) throw new Error('A channel ID is required');
      const response = await getAppIcon(channelId);
      if (!response.ok) throw new Error(`Roku returned ${response.status}`);
      fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
      good(`Icon written to ${file}`);
    },
  },
  screenshot: {
    usage: 'screenshot [file]',
    description: 'Capture the screen, draw it here and save it (needs ROKU_USER / ROKU_PW)',
    run: async ([target]) => {
      const { image, file } = await captureScreenshot(target ?? path.join(shotDir, timestamped('jpg')));
      drawImage(image, file);
      good(`Screenshot saved to ${file}`);
    },
  },
  show: {
    usage: 'show <file>',
    description: 'Draw a local image, such as a screenshot saved earlier',
    run: ([file]) => {
      if (!file) throw new Error('A path to an image is required');
      drawImage(fs.readFileSync(file), path.resolve(file));
    },
  },
  renderer: {
    usage: 'renderer [iterm|kitty|chafa|viu|imgcat|catimg|none]',
    description: 'Show or change how screenshots are drawn in this terminal',
    run: ([choice]) => {
      if (choice) renderer = choice;
      info(`  Drawing screenshots with "${renderer}"`);
    },
  },
  launch: {
    usage: 'launch <channelId>',
    description: 'Launch a channel and wait for it to be ready',
    run: async ([channelId]) => {
      if (!channelId) throw new Error('A channel ID is required');
      await launchChannel(channelId);
      good(`Launched ${channelId}`);
    },
  },
  deeplink: {
    usage: 'deeplink <channelId> <contentId> <mediaType>',
    description: 'Launch a channel straight into a piece of content',
    run: async ([channelId, contentId, mediaType]) => {
      if (!channelId || !contentId || !mediaType) throw new Error('Needs a channel ID, content ID and media type');
      await deeplink(channelId, contentId, mediaType);
      good(`Deeplinked ${channelId} to ${contentId} (${mediaType})`);
    },
  },
  input: {
    usage: 'input <key=value> [key=value ...]',
    description: 'Send custom input events to the running channel',
    run: async (args) => {
      if (args.length === 0) throw new Error('At least one key=value pair is required');
      const params = Object.fromEntries(
        args.map((arg) => {
          const index = arg.indexOf('=');
          if (index < 0) throw new Error(`"${arg}" is not a key=value pair`);
          return [arg.slice(0, index), arg.slice(index + 1)];
        }),
      );
      await checkResponse(await inputChannel(params), `Sent ${args.join(' ')}`);
    },
  },
  state: {
    usage: 'state <channelId>',
    description: 'Query a channel state',
    run: async ([channelId]) => {
      if (!channelId) throw new Error('A channel ID is required');
      info(await (await getChannelState(channelId)).text());
    },
  },
  close: {
    usage: 'close',
    description: 'Exit or suspend the running channel (RokuOS 13+)',
    run: async () => await checkResponse(await exitChannel(), 'Closed the channel'),
  },
  install: {
    usage: 'install <channelId>',
    description: 'Install a channel by ID and launch it',
    run: async ([channelId]) => {
      if (!channelId) throw new Error('A channel ID is required');
      await installByID(channelId);
      good(`Installed ${channelId}`);
    },
  },
  dev: {
    usage: 'dev',
    description: 'Show the sideloaded dev channel, if there is one',
    run: async () => {
      const channel = await devChannel();
      info(channel ? `  ${describeChannel(channel)}` : dim('  No dev channel is installed.'));
    },
  },
  sideload: {
    usage: 'sideload [path-to-zip]',
    description: 'Install or replace the dev channel from a zip (defaults to ROKU_APP_PATH)',
    run: async ([target]) => {
      const source = target ?? process.env.ROKU_APP_PATH;
      if (!source) throw new Error('A path to a zip is required (or set ROKU_APP_PATH)');
      const archive = path.resolve(source);
      if (!fs.existsSync(archive)) throw new Error(`No such file: ${archive}`);

      const before = await devChannel();
      info(dim(`  ${before ? `Replacing ${describeChannel(before)}` : 'Installing'} from ${archive}...`));
      const message = await devConsole({ mysubmit: before ? 'Replace' : 'Install' }, archive);

      const after = await devChannel();
      if (!after) throw new Error(`The Roku did not install the archive${message ? ` — ${message}` : ''}`);
      good(`Sideloaded ${describeChannel(after)}${message ? ` — ${message}` : ''}`);
    },
  },
  remove: {
    usage: 'remove',
    description: 'Delete the sideloaded dev channel',
    run: async () => {
      const before = await devChannel();
      if (!before) return info(dim('  No dev channel is installed.'));

      const message = await devConsole({ mysubmit: 'Delete' });

      const after = await devChannel();
      if (after) throw new Error(`The Roku still reports ${describeChannel(after)}${message ? ` — ${message}` : ''}`);
      good(`Removed ${describeChannel(before)}${message ? ` — ${message}` : ''}`);
    },
  },
  press: {
    usage: 'press <key> [times]',
    description: 'Press any ECP key, e.g. press Info, press Down 5, press Lit_a',
    run: async ([key, times = '1']) => {
      if (!key) throw new Error('A key is required, see `keys`');
      const resolved = resolveKey(key);
      const count = Number(times);
      if (!Number.isInteger(count) || count < 1) throw new Error(`"${times}" is not a valid repeat count`);
      const sent = count === 1 ? (await keyPress(resolved)).ok : await keySequence(Array(count).fill(resolved));
      if (sent) good(`${resolved} x${count}`);
      else bad(`${resolved} was rejected by the Roku`);
    },
  },
  hold: {
    usage: 'hold <key> <milliseconds>',
    description: 'Hold a key down then release it',
    run: async ([key, ms = '1000']) => {
      if (!key) throw new Error('A key is required, see `keys`');
      const resolved = resolveKey(key);
      await keyDown(resolved);
      await sleep(Number(ms));
      await checkResponse(await keyUp(resolved), `Held ${resolved} for ${ms}ms`);
    },
  },
  type: {
    usage: 'type <text>',
    description: 'Type text into the focused field (does not press Enter)',
    run: async (args, raw) => {
      if (!raw) throw new Error('Some text is required');
      if (await keyboardInput(raw)) good(`Typed "${raw}"`);
      else bad('The Roku rejected some of the characters');
    },
  },
  keys: {
    usage: 'keys',
    description: 'List the named keys the bindings expose',
    run: () => info(`  ${Object.values(Buttons).join(', ')}`),
  },
  raw: {
    usage: 'raw <METHOD> <endpoint>',
    description: 'Send an arbitrary ECP request, e.g. raw GET query/device-info',
    run: async ([method, endpoint]) => {
      if (!method || !endpoint) throw new Error('A method and an endpoint are required');
      const response = await ECP(endpoint, method.toUpperCase());
      const body = await response.text();
      info(`  ${response.status} ${response.statusText}`);
      if (body.trim()) info(body.slice(0, 4000));
    },
  },
  ip: {
    usage: 'ip [address]',
    description: 'Show or change the Roku being controlled',
    run: ([address]) => {
      if (address) process.env.ROKU_IP = address;
      info(`  ROKU_IP is ${process.env.ROKU_IP}`);
    },
  },
  creds: {
    usage: 'creds <user> <password>',
    description: 'Set the developer credentials for this session',
    run: ([user, password]) => {
      if (!user || !password) throw new Error('A username and password are required');
      process.env.ROKU_USER = user;
      process.env.ROKU_PW = password;
      good('Credentials set');
    },
  },
  quit: {
    usage: 'quit',
    description: 'Leave the CLI',
    run: () => quit(),
  },
};

const aliases = {
  '?': 'help',
  h: 'help',
  exit: 'quit',
  q: 'quit',
  shot: 'screenshot',
  dl: 'deeplink',
  uninstall: 'remove',
  delete: 'remove',
};

/** Accept both the friendly names in the Buttons enum and raw ECP key names. */
const resolveKey = (key) => Object.values(Buttons).find((button) => button.toLowerCase() === key.toLowerCase()) ?? key;

const printHelp = () => {
  info(bold('\nCommands'));
  const width = Math.max(...Object.values(commands).map((command) => command.usage.length));
  for (const command of Object.values(commands)) info(`  ${command.usage.padEnd(width)}  ${dim(command.description)}`);
  info(dim('\n  A blank line returns to the remote.\n'));
};

const runCommand = async (line) => {
  const [name, ...args] = line.split(/\s+/);
  const command = commands[aliases[name] ?? name];
  if (!command) return bad(`Unknown command "${name}" — type help`);
  await command.run(args, line.slice(name.length).trim());
};

/* --------------------------------------------------------------------- remote and command modes */

const keyMap = {
  up: [Buttons.UP, '↑'],
  down: [Buttons.DOWN, '↓'],
  left: [Buttons.LEFT, '←'],
  right: [Buttons.RIGHT, '→'],
  return: [Buttons.SELECT, '⏎'],
  enter: [Buttons.SELECT, '⏎'],
  escape: [Buttons.BACK, '⎋'],
  h: [Buttons.HOME, '⌂'],
  // The star button on the Roku remote is called Info over ECP.
  o: [Buttons.INFO, '✱'],
};

// Presses are queued so that holding down an arrow key still reaches the Roku in order.
let pending = Promise.resolve();
let exiting = false;

/** Run work on the key queue so a burst of presses still reaches the Roku in order. */
const enqueue = (work) => {
  pending = pending.then(work);
};

const onKeypress = (_string, key) => {
  if (!key) return;
  if (key.ctrl && key.name === 'c') return quit();
  if (key.sequence === ':') {
    stopRemote();
    return commandMode();
  }
  if (key.name === 'space') {
    return enqueue(async () => {
      process.stdout.write(`\n${dim('Taking a screenshot...')}\n`);
      try {
        const { image, file } = await captureScreenshot();
        drawImage(image, file);
        info(dim(`  ${file}`));
      } catch (error) {
        report(error);
      }
    });
  }
  // Keep a shortcut like Ctrl+H from reaching the Home binding. Only the single letter bindings are
  // filtered, because Node reports a lone Escape with meta set.
  const shortcut = (key.ctrl || key.meta) && key.name?.length === 1;
  const mapped = shortcut ? undefined : keyMap[key.name];
  if (!mapped) return;
  const [button, symbol] = mapped;
  enqueue(async () => {
    try {
      const response = await keyPress(button);
      process.stdout.write(response.ok ? `${symbol} ` : `\n\x1b[31m✗ ${button} (${response.status})\x1b[0m\n`);
    } catch (error) {
      process.stdout.write(`\n\x1b[31m✗ ${button}: ${error.message}\x1b[0m\n`);
    }
  });
};

const startRemote = () => {
  info(
    [
      '',
      bold(`Roku remote — ${process.env.ROKU_IP}`),
      `  ${'↑ ↓ ← →'.padEnd(8)} ${dim('Up / Down / Left / Right')}`,
      `  ${'Enter'.padEnd(8)} ${dim('Select')}`,
      `  ${'Esc'.padEnd(8)} ${dim('Back')}`,
      `  ${'h'.padEnd(8)} ${dim('Home')}`,
      `  ${'o'.padEnd(8)} ${dim('Options (the * button)')}`,
      `  ${'Space'.padEnd(8)} ${dim(`screenshot (drawn with "${renderer}")`)}`,
      `  ${':'.padEnd(8)} ${dim('command mode')}`,
      `  ${'Ctrl+C'.padEnd(8)} ${dim('quit')}`,
      '',
    ].join('\n'),
  );
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on('keypress', onKeypress);
};

const stopRemote = () => {
  process.stdin.removeListener('keypress', onKeypress);
  process.stdin.setRawMode(false);
  process.stdout.write('\n');
};

const completer = (line) => {
  const names = [...Object.keys(commands), ...Object.keys(aliases)];
  const hits = names.filter((name) => name.startsWith(line));
  return [hits.length ? hits : names, line];
};

const commandMode = () => {
  info(dim('Command mode — type help for commands, or press Enter on an empty line to go back.'));
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    completer,
    prompt: `${bold('roku')} ${dim(process.env.ROKU_IP)}> `,
  });
  rl.prompt();
  rl.on('line', async (line) => {
    const input = line.trim();
    if (input === '') return rl.close();
    rl.pause();
    try {
      await runCommand(input);
    } catch (error) {
      report(error);
    }
    if (exiting) return;
    rl.resume();
    rl.setPrompt(`${bold('roku')} ${dim(process.env.ROKU_IP)}> `);
    rl.prompt();
  });
  rl.on('SIGINT', () => quit());
  rl.on('close', () => {
    if (!exiting) startRemote();
  });
};

function quit() {
  exiting = true;
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  console.log('\nBye.');
  process.exit(0);
}

readline.emitKeypressEvents(process.stdin);
startRemote();
