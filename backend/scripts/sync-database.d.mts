export function syncDatabase(options: {
  run: (command: string, args: string[], options: { env: NodeJS.ProcessEnv; stdio: 'inherit' }) => { status: number | null; error?: Error };
  prismaCli: string;
  env: NodeJS.ProcessEnv;
}): number;
