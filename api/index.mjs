import { app } from "../apps/api/dist/app.js";

// Keep the Vercel function in native ESM mode. The API workspace is built
// before Vercel bundles this entrypoint, and its package is type=module.
export default app;
