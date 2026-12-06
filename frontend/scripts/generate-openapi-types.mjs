import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const frontendRoot = resolve(__dirname, '..');

const openApiUrl =
  process.env.VITE_OPENAPI_URL?.trim() || 'http://localhost:3000/api/docs-json';
const outputPath = resolve(frontendRoot, 'src/api/generated/openapi.ts');
const cliEntryPath = resolve(
  frontendRoot,
  'node_modules/openapi-typescript/bin/cli.js',
);

mkdirSync(dirname(outputPath), { recursive: true });

if (!existsSync(cliEntryPath)) {
  console.error(
    `[api:types] No se encontró openapi-typescript en ${cliEntryPath}. Ejecutá "npm install" en frontend/.`,
  );
  process.exit(1);
}

console.log(`[api:types] Generando tipos OpenAPI desde: ${openApiUrl}`);

const result = spawnSync(
  process.execPath,
  [cliEntryPath, openApiUrl, '-o', outputPath],
  {
    cwd: frontendRoot,
    stdio: 'inherit',
  },
);

if (result.error) {
  console.error(
    `[api:types] Error al ejecutar openapi-typescript: ${result.error.message}`,
  );
  process.exit(1);
}

if (result.status !== 0) {
  console.error(
    `[api:types] Falló la generación de tipos desde ${openApiUrl}. Verificá que el backend esté levantado y accesible.`,
  );
  process.exit(result.status ?? 1);
}

const header = `/**
 * Archivo generado automáticamente por openapi-typescript desde /api/docs-json.
 * NO EDITAR MANUALMENTE. Regenerar con: npm run api:types
 */

`;

const generatedContent = readFileSync(outputPath, 'utf8');
if (!generatedContent.startsWith('/**\n * Archivo generado automáticamente')) {
  writeFileSync(outputPath, `${header}${generatedContent}`, 'utf8');
}

console.log(`[api:types] Tipos generados correctamente en ${outputPath}`);
