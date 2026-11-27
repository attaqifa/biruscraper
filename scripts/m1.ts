import { runOnce, settings } from '../src/m1.ts';

try {
  const config = settings(process.env);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const result = await runOnce(config);
    console.log(JSON.stringify({ attempt, ...result }));
    if (!result.ok) { process.exitCode = 1; break; }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Konfigurasi belum siap.');
  process.exitCode = 1;
}
