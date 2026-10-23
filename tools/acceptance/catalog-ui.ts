import ts from 'typescript';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
const translations = JSON.parse(
  await readFile('tools/acceptance/ui-translations.json', 'utf8'),
) as Record<string, string>;
const path = 'packages/i18n/src/locales/ru.json';
let catalog: Record<string, string> = {};
try {
  catalog = JSON.parse(await readFile(path, 'utf8'));
} catch {
  /* initial migration */
}
const normalize = (raw: string) => {
  const lines = raw.replaceAll('\t', ' ').split(/\r?\n/),
    last = lines.findLastIndex((s) => s.trim());
  return lines
    .map((s, i) => {
      if (i) s = s.trimStart();
      if (i < lines.length - 1) s = s.trimEnd();
      return s + (s && i < last ? ' ' : '');
    })
    .join('')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
    .replaceAll('&nbsp;', '\u00a0')
    .replaceAll('&quot;', '"');
};
const translate = (text: string) => {
  const key = text.trim();
  return translations[key] === undefined ? text : text.replace(key, translations[key]!);
};
const keyFor = (text: string) => {
  const key = 'ui.' + createHash('sha256').update(text).digest('hex').slice(0, 12);
  catalog[key] = translate(text);
  return key;
};
let changed = 0;
async function migrate(dir: string): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) {
      await migrate(file);
      continue;
    }
    if (!file.endsWith('.tsx')) continue;
    const raw = await readFile(file, 'utf8'),
      source = ts.createSourceFile(file, raw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
      edits: { start: number; end: number; text: string }[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isJsxText(node)) {
        const text = normalize(node.getFullText(source));
        if (/\p{L}/u.test(text)) {
          const key = keyFor(text);
          edits.push({ start: node.pos, end: node.end, text: `{ui(${JSON.stringify(key)})}` });
          if (
            ts.isJsxElement(node.parent) &&
            node.parent.openingElement.tagName.getText(source) === 'option' &&
            !node.parent.openingElement.attributes.properties.some(
              (a) => ts.isJsxAttribute(a) && a.name.getText(source) === 'value',
            ) &&
            node.parent.children.length === 1
          ) {
            const at = node.parent.openingElement.end - 1;
            edits.push({ start: at, end: at, text: ` value=${JSON.stringify(text)}` });
          }
        }
      }
      if (
        ts.isJsxAttribute(node) &&
        ['title', 'placeholder', 'aria-label', 'alt', 'label'].includes(
          node.name.getText(source),
        ) &&
        node.initializer &&
        ts.isStringLiteral(node.initializer)
      ) {
        const text = node.initializer.text;
        if (/\p{L}/u.test(text))
          edits.push({
            start: node.initializer.getStart(source),
            end: node.initializer.end,
            text: `{ui(${JSON.stringify(keyFor(text))})}`,
          });
      }
      if (ts.isStringLiteral(node)) {
        let parent: ts.Node | undefined = node.parent,
          copy = false;
        while (parent && !ts.isFunctionLike(parent)) {
          if (ts.isCallExpression(parent)) {
            copy =
              ts.isIdentifier(parent.expression) &&
              ['setMessage', 'setError'].includes(parent.expression.text);
            break;
          }
          parent = parent.parent;
        }
        if (copy && /\p{L}/u.test(node.text))
          edits.push({
            start: node.getStart(source),
            end: node.end,
            text: `ui(${JSON.stringify(keyFor(node.text))})`,
          });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (edits.length) {
      let result = raw;
      for (const e of edits.sort((a, b) => b.start - a.start))
        result = result.slice(0, e.start) + e.text + result.slice(e.end);
      if (!/import \{ ui \} from ['"]@vega\/i18n['"]/.test(raw))
        result = "import { ui } from '@vega/i18n';\n" + result;
      await writeFile(file, result);
      changed++;
    }
  }
}
await migrate('apps/web/src');
await mkdir('packages/i18n/src/locales', { recursive: true });
await writeFile(
  path,
  JSON.stringify(Object.fromEntries(Object.entries(catalog).sort()), null, 2) + '\n',
);
// Preserve product assertions; translate exact static accessibility selectors only.
async function selectors(dir: string): Promise<void> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, e.name);
    if (e.isDirectory()) {
      await selectors(file);
      continue;
    }
    if (!file.endsWith('.ts')) continue;
    let raw = await readFile(file, 'utf8');
    for (const [before, after] of Object.entries(translations)) {
      const escaped = before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      raw = raw.replace(
        new RegExp(`(getBy(?:Label|Text)\\(\\s*['"])${escaped}(['"])`, 'g'),
        `$1${after}$2`,
      );
      raw = raw.replace(new RegExp(`(name:\\s*['"])${escaped}(['"])`, 'g'), `$1${after}$2`);
    }
    await writeFile(file, raw);
  }
}
await selectors('tests');
console.log(JSON.stringify({ files: changed, keys: Object.keys(catalog).length }));
