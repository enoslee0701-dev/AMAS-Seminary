// @ts-expect-error node builtin has no typings in this project (no @types/node)
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtin has no typings in this project
import { fileURLToPath } from 'node:url';
// @ts-expect-error node builtin has no typings in this project
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const stylesPath = resolve(here, './styles.css');
const stylesSource = readFileSync(stylesPath, 'utf8') as string;

describe('design tokens in styles.css', () => {
  const lines = stylesSource.split('\n');
  const headLines = lines.slice(0, 200).join('\n');
  const bodyLines = lines.slice(200).join('\n');

  it('defines at least 20 custom properties in the token layer', () => {
    const definitions = headLines.match(/--[\w-]+\s*:/g) ?? [];
    expect(definitions.length).toBeGreaterThanOrEqual(20);
  });

  it('uses at least 100 var(--token) references in the rest of the file', () => {
    const usages = bodyLines.match(/var\(--[\w-]+\)/g) ?? [];
    expect(usages.length).toBeGreaterThanOrEqual(100);
  });

  it('exposes a dark-mode override block for the token layer', () => {
    expect(stylesSource).toMatch(/@media\s*\(prefers-color-scheme:\s*dark\)/);
  });
});
