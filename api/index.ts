import { app } from "../apps/api/src/app.js";

// Vercel Node.js Function entrypoint. The Express app handles both /api/*
// routes and the lightweight /health endpoint through vercel.json rewrites.
export default app;
