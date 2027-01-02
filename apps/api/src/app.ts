import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { authRouter } from "./auth/routes.js";
import { requireTrustedOrigin } from "./auth/middleware.js";
import { reconciliationRouter } from "./workspaces/routes.js";
import { importRouter } from "./imports/routes.js";
import { matchingRouter } from "./matching/routes.js";
import { investigationRouter } from "./investigations/routes.js";
import { reportRouter } from "./reports/routes.js";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin: process.env.WEB_ORIGIN ?? "http://localhost:5173",
  credentials: true,
}));
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_request, response) => {
  response.status(200).json({ status: "ok", service: "settle-api" });
});

app.use("/api/auth", requireTrustedOrigin, authRouter);
app.use("/api/reconciliations", requireTrustedOrigin, reconciliationRouter);
app.use("/api/reconciliations/:reconciliationId/imports", requireTrustedOrigin, importRouter);
app.use("/api/reconciliations/:reconciliationId/matching-runs", requireTrustedOrigin, matchingRouter);
app.use("/api/reconciliations/:reconciliationId/investigations", requireTrustedOrigin, investigationRouter);
app.use("/api/reconciliations/:reconciliationId/reports", requireTrustedOrigin, reportRouter);

app.use((_request, response) => {
  response.status(404).json({
    error: { code: "NOT_FOUND", message: "Endpoint tidak ditemukan." },
  });
});

app.use((
  error: unknown,
  _request: express.Request,
  response: express.Response,
  _next: express.NextFunction,
) => {
  if (typeof error === "object" && error !== null && "type" in error && error.type === "entity.too.large") {
    response.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Ukuran file melebihi batas 10 MiB." } });
    return;
  }
  console.error(error);
  response.status(500).json({
    error: { code: "INTERNAL_SERVER_ERROR", message: "Terjadi kesalahan pada server." },
  });
});
