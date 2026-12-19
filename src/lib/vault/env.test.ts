import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  clearEnvKey,
  KNOWN_KEY_NAMES,
  maskKey,
  parseEnvFile,
  readEnv,
  setEnvKey,
} from './env';

let vaultDir: string;
const envFile = () => path.join(vaultDir, '.flowr', '.env');
const readRaw = () => fs.readFileSync(envFile(), 'utf8');

beforeEach(() => {
  vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-env-'));
});

afterEach(() => {
  fs.rmSync(vaultDir, { recursive: true, force: true });
});

describe('parseEnvFile', () => {
  it('parses plain, quoted and commented lines', () => {
    const env = parseEnvFile(
      [
        '# comment',
        '',
        'PLAIN=abc123',
        'WITH_EQUALS=sk-abc=def==',
        '  SPACED  =  trimmed  ',
        'DOUBLE="value with spaces #and hash"',
        'ESCAPED="say \\"hi\\""',
        "SINGLE='single quoted'",
        'EMPTY=',
        'export EXPORTED=yes',
        'not a valid line',
      ].join('\n'),
    );
    expect(env).toEqual({
      PLAIN: 'abc123',
      WITH_EQUALS: 'sk-abc=def==',
      SPACED: 'trimmed',
      DOUBLE: 'value with spaces #and hash',
      ESCAPED: 'say "hi"',
      SINGLE: 'single quoted',
      EMPTY: '',
      EXPORTED: 'yes',
    });
  });

  it('accepts CRLF input', () => {
    expect(parseEnvFile('A=1\r\nB=2\r\n')).toEqual({ A: '1', B: '2' });
  });
});

describe('setEnvKey / readEnv / clearEnvKey', () => {
  it('creates .flowr/.env and round-trips values (including = and quotes)', () => {
    expect(readEnv(vaultDir)).toEqual({});
    setEnvKey(vaultDir, 'OPENROUTER_API_KEY', 'sk-or=abc==');
    setEnvKey(vaultDir, 'GEMINI_API_KEY', 'AIz"quoted"key');
    setEnvKey(vaultDir, 'BRAVE_SEARCH_API_KEY', 'with spaces # hash');
    setEnvKey(vaultDir, 'EXA_API_KEY', "it's fine");
    setEnvKey(vaultDir, 'TAVILY_API_KEY', '');
    expect(readEnv(vaultDir)).toEqual({
      OPENROUTER_API_KEY: 'sk-or=abc==',
      GEMINI_API_KEY: 'AIz"quoted"key',
      BRAVE_SEARCH_API_KEY: 'with spaces # hash',
      EXA_API_KEY: "it's fine",
      TAVILY_API_KEY: '',
    });
  });

  it('preserves comments and line order when updating an existing key', () => {
    fs.mkdirSync(path.join(vaultDir, '.flowr'), { recursive: true });
    fs.writeFileSync(
      envFile(),
      '# my keys\nGEMINI_API_KEY=old\n# keep me between\nOPENROUTER_API_KEY=sk-old\n',
    );
    setEnvKey(vaultDir, 'GEMINI_API_KEY', 'new');
    expect(readRaw()).toBe('# my keys\nGEMINI_API_KEY=new\n# keep me between\nOPENROUTER_API_KEY=sk-old\n');

    setEnvKey(vaultDir, 'MCP_TOKEN', 'tok_123');
    expect(readRaw()).toBe(
      '# my keys\nGEMINI_API_KEY=new\n# keep me between\nOPENROUTER_API_KEY=sk-old\nMCP_TOKEN=tok_123\n',
    );
  });

  it('clearEnvKey removes only that line and preserves the rest', () => {
    fs.mkdirSync(path.join(vaultDir, '.flowr'), { recursive: true });
    fs.writeFileSync(envFile(), '# comment\nA=1\nB=2\nC=3\n');
    clearEnvKey(vaultDir, 'B');
    expect(readRaw()).toBe('# comment\nA=1\nC=3\n');
    clearEnvKey(vaultDir, 'MISSING');
    expect(readRaw()).toBe('# comment\nA=1\nC=3\n');

    clearEnvKey(vaultDir, 'A');
    clearEnvKey(vaultDir, 'C');
    expect(readRaw()).toBe('# comment\n');
  });

  it('clearEnvKey on a missing file is a no-op and creates nothing', () => {
    clearEnvKey(vaultDir, 'ANYTHING');
    expect(fs.existsSync(envFile())).toBe(false);
  });

  it('rejects invalid key names', () => {
    expect(() => setEnvKey(vaultDir, 'bad name', 'x')).toThrow(/invalid env key/);
    expect(() => setEnvKey(vaultDir, '1LEADING', 'x')).toThrow(/invalid env key/);
    expect(() => setEnvKey(vaultDir, 'A-B', 'x')).toThrow(/invalid env key/);
  });

  it('creates the file with mode 0600 on POSIX', () => {
    if (process.platform === 'win32') return;
    setEnvKey(vaultDir, 'OPENROUTER_API_KEY', 'sk-test');
    expect(fs.statSync(envFile()).mode & 0o777).toBe(0o600);
  });
});

describe('maskKey and KNOWN_KEY_NAMES', () => {
  it('reveals only the last 4 characters', () => {
    expect(maskKey('sk-or-v1-1234567890abcd')).toEqual({ last4: 'abcd' });
    expect(maskKey('1234')).toEqual({ last4: '' });
    expect(maskKey('')).toEqual({ last4: '' });
  });

  it('lists the known providers keys', () => {
    expect(KNOWN_KEY_NAMES).toContain('OPENROUTER_API_KEY');
    expect(KNOWN_KEY_NAMES).toContain('GEMINI_API_KEY');
    expect(KNOWN_KEY_NAMES).toContain('BRAVE_SEARCH_API_KEY');
    expect(KNOWN_KEY_NAMES).toContain('MCP_TOKEN');
  });
});
