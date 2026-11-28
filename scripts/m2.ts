import { scanSemester, summarizeSemester } from '../src/m2.ts';

const nim = process.env.M1_NIM?.trim();
const password = process.env.M1_PASSWORD;
if (!nim || !/^\d{1,30}$/.test(nim) || !password?.trim()) {
  console.error('Siapkan M1_NIM dan M1_PASSWORD di .env.m1.local.');
  process.exitCode = 1;
} else {
  const scan = await scanSemester({ nim, password });
  const showDetails = process.argv.includes('--detail');
  console.log(JSON.stringify(showDetails ? scan : summarizeSemester(scan), null, 2));
  if (scan.state !== 'complete') process.exitCode = 1;
}
