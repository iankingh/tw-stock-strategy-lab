import { readFile, writeFile } from 'node:fs/promises';
import symbols from './inputs/symbols.json' with { type: 'json' };

export { symbols };
export const historyFile = new URL('inputs/history.csv', import.meta.url);

export async function readHistory() {
  const text = await readFile(historyFile, 'utf8');
  const [header, ...lines] = text.trimEnd().split(/\r?\n/);
  if (header !== ['date', ...symbols].join(',')) {
    throw new Error('封存行情表頭與 research/inputs/symbols.json 的代號或順序不符');
  }
  // 保留原始換行供個股回測計算資料摘要與版本。
  return { text, rows: lines.map(line => line.split(',')) };
}

export async function outputBacktest(reportFile, markdown, parameterFile, parameters) {
  if (!process.argv.includes('--write')) {
    process.stdout.write(markdown);
    return;
  }
  await writeFile(new URL('parameters/' + parameterFile, import.meta.url), JSON.stringify(parameters, null, 2) + '\n');
  await writeFile(new URL('reports/' + reportFile, import.meta.url), markdown);
}
