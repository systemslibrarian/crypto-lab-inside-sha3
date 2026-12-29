import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const run = (command, args, allowFailure = false) => {
  try {
    return { status: 0, output: execFileSync(command, args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }) };
  } catch (error) {
    const result = { status: error.status ?? 1, output: `${error.stdout ?? ''}${error.stderr ?? ''}` };
    if (!allowFailure) throw new Error(`${command} ${args.join(' ')} failed:\n${result.output}`);
    return result;
  }
};
const bundleHash = () => {
  const directory = path.join(root, 'dist', 'assets');
  const hash = createHash('sha256');
  for (const file of readdirSync(directory).filter((name) => name.endsWith('.js')).sort()) {
    hash.update(file);
    hash.update(readFileSync(path.join(directory, file)));
  }
  return hash.digest('hex');
};

const mutations = [
  {
    name: 'Rho offset 62 → 61',
    file: 'src/keccak.ts',
    anchor: '0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14,',
    replacement: '0, 1, 61, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14,',
    testName: 'uses the supplied rho offsets and first three FIPS round constants',
  },
  {
    name: 'Pi source and destination terms swapped',
    file: 'src/keccak.ts',
    anchor: 'b[y + 5 * ((2 * x + 3 * y) % 5)] = a[x + 5 * y];',
    replacement: 'b[x + 5 * y] = a[y + 5 * ((2 * x + 3 * y) % 5)];',
    testName: 'round one pi puts the eleven changed cubes at the supplied coordinates',
  },
  {
    name: 'NOT dropped from chi',
    file: 'src/keccak.ts',
    anchor: 'a[x + 5 * y] = (b[x + 5 * y] ^ (~b[((x + 1) % 5) + 5 * y] & b[((x + 2) % 5) + 5 * y])) & MASK64;',
    replacement: 'a[x + 5 * y] = (b[x + 5 * y] ^ (b[((x + 1) % 5) + 5 * y] & b[((x + 2) % 5) + 5 * y])) & MASK64;',
    testName: 'published SHA3-256 vectors, including two-block inputs',
  },
  {
    name: 'SHA-3 padding 0x06 → legacy Keccak 0x01',
    file: 'src/keccak.ts',
    anchor: 'padded[message.length] ^= 0x06;',
    replacement: 'padded[message.length] ^= 0x01;',
    testName: 'published SHA3-256 vectors, including two-block inputs',
  },
  {
    name: 'Rho switch forced on',
    file: 'src/keccak.ts',
    anchor: 'if (switches[step]) {\n        applyStep(a, step, round);',
    replacement: "if (switches[step] || step === 'rho') {\n        applyStep(a, step, round);",
    testName: 'rho off matches the supplied round counts',
  },
];

run('npm', ['run', 'test:unit', '--', '--retry=0']);
run('npm', ['run', 'build']);
const baselineHash = bundleHash();
console.log(`Baseline: unit suite green; bundle ${baselineHash}`);
const observed = [];

for (const mutation of mutations) {
  const file = path.join(root, mutation.file);
  const original = readFileSync(file, 'utf8');
  const occurrences = original.split(mutation.anchor).length - 1;
  if (occurrences !== 1) throw new Error(`${mutation.name}: anchor occurs ${occurrences} times, expected exactly once`);
  const patched = original.replace(mutation.anchor, mutation.replacement);
  if (patched === original) throw new Error(`${mutation.name}: patch produced no source diff`);
  writeFileSync(file, patched);
  let killed = false;
  try {
    if (readFileSync(file, 'utf8') === original) throw new Error(`${mutation.name}: source did not change on disk`);
    run('npm', ['run', 'build']);
    const mutatedHash = bundleHash();
    if (mutatedHash === baselineHash) throw new Error(`${mutation.name}: bundle hash did not move; not a kill`);
    const failing = run('npx', ['vitest', 'run', 'src/keccak.test.ts', '-t', mutation.testName, '--retry=0'], true);
    if (failing.status === 0) throw new Error(`${mutation.name}: owning test stayed green; SURVIVOR`);
    if (/Failed to load|Transform failed|Build failed|ERR_CONNECTION_REFUSED|No test files|No test suite found|No tests found/.test(failing.output)) {
      throw new Error(`${mutation.name}: red run was infrastructure/test-selection failure, not an owning assertion:\n${failing.output}`);
    }
    if (!/AssertionError|expected .* to|expected .* deeply/.test(failing.output)) {
      throw new Error(`${mutation.name}: failing run did not contain an owning assertion failure:\n${failing.output}`);
    }
    killed = true;
    observed.push({ mutation: mutation.name, sourceDiff: true, build: 'passed', baselineHash, mutatedHash, owningTest: mutation.testName, result: 'killed' });
    console.log(`KILLED: ${mutation.name}; ${mutation.testName} went red; bundle moved ${baselineHash.slice(0, 12)} → ${mutatedHash.slice(0, 12)}`);
  } finally {
    writeFileSync(file, original);
    if (readFileSync(file, 'utf8') !== original) throw new Error(`${mutation.name}: restore failed`);
  }
  run('npm', ['run', 'build']);
  if (bundleHash() !== baselineHash) throw new Error(`${mutation.name}: restored bundle hash differs from baseline`);
  run('npx', ['vitest', 'run', 'src/keccak.test.ts', '-t', mutation.testName, '--retry=0']);
  console.log(`RESTORED GREEN: ${mutation.name}`);
  if (!killed) throw new Error(`${mutation.name}: internal mutation-state error`);
}

console.log(JSON.stringify({ baseline: 'passed', mutations: observed }, null, 2));
console.log(`Mutation result: ${observed.filter((entry) => entry.result === 'killed').length}/${mutations.length} killed; all restored green.`);
