import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

for (const file of [
  resolve(__dirname, '../../.env'),
  resolve(__dirname, '../.env'),
]) {
  if (existsSync(file)) process.loadEnvFile(file);
}
