import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Buffer } from 'node:buffer';
const { transpileModule, ScriptTarget, ModuleKind } = createRequire(import.meta.url)('typescript');
const url = new URL('../ef399ScopedWebEvidence.ts', import.meta.url);
const output = transpileModule(await readFile(url, 'utf8'), {
  compilerOptions: { target: ScriptTarget.ES2022, module: ModuleKind.ESNext },
}).outputText;
export const { EF399_WEB_EVIDENCE_INPUTS, makeEf399ScopedWebEvidence } =
  await import('data:text/javascript;base64,' + Buffer.from(output).toString('base64'));
