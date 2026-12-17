const quote = value => /[\s"&|<>^]/u.test(value) ? `"${value.replace(/"/gu, '""')}"` : value;

/** The executable and arguments for a CLI, quoted when a shell will parse them. */
export function shellCommand(cli, args = []) {
  const all = [...cli.args, ...args];
  return cli.shell ? [quote(cli.command), ...all.map(quote)] : [cli.command, ...all];
}
