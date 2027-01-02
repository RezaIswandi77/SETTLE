import type { Router } from "express";
import { Readable } from "node:stream";
import { parseCsv } from "./csv-parser.js";
import { uploadBody, findReconciliation, readUpload, readMetadata, parseOptions, parserError } from "./shared.js";

export function registerInspectionRoutes(router: Router) {
router.post("/inspect", uploadBody, async (request, response, next) => {
  try {
    if (!await findReconciliation(request, response)) return;
    const bytes = readUpload(request, response);
    if (!bytes) return;
    const metadata = readMetadata(request, response);
    if (!metadata) return;
    const parsed = await parseCsv(Readable.from([bytes]), parseOptions(metadata));
    if (parsed.status !== "success" && parsed.status !== "success_with_warnings") {
      response.status(422).json({ error: parserError(parsed), detection: parsed.detection });
      return;
    }
    response.json({
      data: {
        headers: parsed.headers,
        sampleRows: parsed.records.slice(0, 5).map((row) => ({ rowNumber: row.rowNumber, values: row.values })),
        rowCount: parsed.records.length,
        bytesRead: parsed.bytesRead,
        detection: parsed.detection,
        diagnostics: parsed.diagnostics,
      },
    });
  } catch (error) { next(error); }
});
}
