import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import ts from 'typescript';

// Inventory for migration, not a blanket assertion that every literal is interface text.
const findings: { file: string; line: number; kind: string; text: string }[] = [];
async function scan(dir: string): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) {
      await scan(file);
      continue;
    }
    if (!file.endsWith('.tsx')) continue;
    const source = ts.createSourceFile(
      file,
      await readFile(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const visit = (node: ts.Node) => {
      const jsx = ts.isJsxText(node);
      const attribute =
        ts.isJsxAttribute(node) &&
        ['title', 'placeholder', 'aria-label', 'alt'].includes(node.name.getText(source)) &&
        node.initializer &&
        ts.isStringLiteral(node.initializer);
      if (jsx || attribute) {
        const text = (
          jsx ? node.getText(source) : (node as ts.JsxAttribute).initializer!.getText(source)
        ).trim();
        if (/\p{L}/u.test(text))
          findings.push({
            file: file.replaceAll('\\', '/'),
            line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
            kind: jsx ? 'jsx-text' : 'attribute',
            text,
          });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
}
await scan('apps/web/src');
await mkdir('artifacts/stage122', { recursive: true });
await writeFile(
  'artifacts/stage122/hardcoded-ui.json',
  JSON.stringify({ status: 'migration-required', count: findings.length, findings }, null, 2) +
    '\n',
);
console.log(
  JSON.stringify({
    status: 'migration-required',
    count: findings.length,
    report: 'artifacts/stage122/hardcoded-ui.json',
  }),
);
