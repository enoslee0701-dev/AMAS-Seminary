// Legacy entrypoint shim — the real server now lives in ./index.mjs.
// This file exists only so the existing smoke-test scripts can spawn the API
// via the historical path. See ./README.md for the current layout.
import './index.mjs';
