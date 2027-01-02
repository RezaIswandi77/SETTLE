# Deployment notes

The web build uses same-origin `/api` requests by default, so the compiled artifact does not bake in a developer localhost URL. In production, serve the web assets and reverse-proxy `/api/*` to the SETTLE API on the same origin. For a separate API origin, build with an explicit `VITE_API_BASE_URL` and configure CORS and trusted-origin settings.

The GitHub Actions artifact is a CI build, not a production deployment. It still requires target-environment API/database configuration, secrets, TLS, and reverse-proxy setup.
