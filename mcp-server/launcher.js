// Launches the MCP server TypeScript entry via tsx CJS hook.
// Using a plain .js launcher avoids .cmd wrapper issues with spaces in Windows paths.
const path = require('path');
process.chdir(path.resolve(__dirname, '..'));
require('../node_modules/tsx/dist/cjs/index.cjs');
require('./index.ts');
