export function greet(name) {
  return 'hello ' + name;
}

if (process.argv[1]?.endsWith('cli.mjs')) console.log(greet(process.argv[2] ?? 'world'));
