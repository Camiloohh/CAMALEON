// Resolve tsx from this checkout even when the host starts in another project.
// Reserve stdout for JSON-RPC and forward --manual unchanged.
import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
await tsImport('./mcp.ts', import.meta.url);
