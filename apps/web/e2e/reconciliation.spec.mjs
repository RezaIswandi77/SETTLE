import { test, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";

const posFixture = fileURLToPath(new URL("../../api/test/fixtures/pos-payment-sample.synthetic.csv", import.meta.url));
const xenditFixture = fileURLToPath(new URL("../../api/test/fixtures/xendit-transactions-report-current.synthetic.csv", import.meta.url));

test("complete POS-to-Xendit reconciliation, investigation, reporting, and logout workflow", async ({ page }) => {
  const email = `e2e-${Date.now()}@example.test`;
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Buat akun" })).toBeVisible();

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("SETTLE-E2E-Strong-Password-2027");
  await page.getByRole("button", { name: "Buat akun" }).click();

  await expect(page.getByRole("heading", { name: "Import transaksi" })).toBeVisible();
  await page.getByLabel("Nama rekonsiliasi baru").fill("E2E reconciliation");
  await page.getByRole("button", { name: "Buat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Unggah file transaksi" })).toBeVisible();

  // Import POS: one successful payment is accepted; a pending payment remains in review.
  await page.getByLabel("File CSV (maks. 10 MiB)").setInputFiles(posFixture);
  await page.getByRole("button", { name: "Periksa struktur file" }).click();
  await expect(page.getByRole("heading", { name: "Hasil pemeriksaan" })).toBeVisible();

  const mappings = {
    "map-sourceRecordId": "payment_id",
    "map-reference": "order_ref",
    "map-amount": "paid_amount",
    "map-currency": "currency",
    "map-transactionKind": "payment_type",
    "map-transactionStatus": "payment_status",
  };
  for (const [id, value] of Object.entries(mappings)) {
    await page.locator(`#${id}`).selectOption(value);
  }
  await page.locator("#decimal-separator").selectOption(",");
  await page.locator("#group-separator").selectOption(".");
  await page.locator("#kind-map").fill('{"Card Payment":"PAYMENT"}');
  await page.locator("#status-map").fill('{"Paid":"SUCCESSFUL"}');

  await page.getByRole("button", { name: "Buat import preview" }).click();
  await expect(page.getByRole("heading", { name: "pos-payment-sample.synthetic.csv" })).toBeVisible();
  await expect(page.locator(".metrics .accepted strong")).toHaveText("1");
  await expect(page.locator(".metrics .review strong")).toHaveText("1");

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Konfirmasi 1 baris ACCEPTED" }).click();
  await expect(page.getByText(/1 transaksi berhasil dikonfirmasi/)).toBeVisible();
  await expect(page.getByText("COMMITTED", { exact: true })).toBeVisible();

  // Import the provider export; its ORDER-1001 record should match the accepted POS payment.
  await page.locator("#source").selectOption("XENDIT");
  await page.getByLabel("File CSV (maks. 10 MiB)").setInputFiles(xenditFixture);
  await page.getByRole("button", { name: "Periksa struktur file" }).click();
  await expect(page.getByRole("heading", { name: "Hasil pemeriksaan" })).toBeVisible();
  await page.getByRole("button", { name: "Buat import preview" }).click();
  await expect(page.getByRole("heading", { name: "xendit-transactions-report-current.synthetic.csv" })).toBeVisible();
  await expect(page.locator(".metrics .accepted strong")).toHaveText("2");

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Konfirmasi 2 baris ACCEPTED" }).click();
  await expect(page.getByText(/2 transaksi berhasil dikonfirmasi/)).toBeVisible();

  // Matching identifies one amount discrepancy and one provider-only unmatched result.
  await page.getByRole("button", { name: "Jalankan matching" }).click();
  await expect(page.getByText(/Matching selesai/)).toBeVisible();
  await expect(page.locator(".matching-panel .metrics div").nth(0).locator("strong")).toHaveText("0");
  await expect(page.locator(".matching-panel .metrics div").nth(1).locator("strong")).toHaveText("1");
  await expect(page.locator(".matching-panel .metrics div").nth(2).locator("strong")).toHaveText("1");
  await expect(page.locator(".investigation-panel .import-row").filter({ hasText: "ORDER-1002" })).toBeVisible();

  // Resolve the unmatched provider transaction with an auditable human decision.
  const unmatchedRow = page.locator(".investigation-panel .import-row").filter({ hasText: "ORDER-1002" });
  await unmatchedRow.getByRole("button", { name: "Buat kasus investigasi" }).click();
  await expect(page.getByRole("heading", { name: "OPEN", exact: true })).toBeVisible();
  await page.getByLabel("Catatan investigasi").fill("Provider record has no corresponding POS payment in this reconciliation.");
  await page.getByRole("button", { name: "Tambah catatan" }).click();
  await expect(page.getByText("Provider record has no corresponding POS payment in this reconciliation.")).toBeVisible();
  await page.getByLabel("Penjelasan resolusi (minimal 10 karakter)").fill("Reviewed source exports; no matching POS payment was supplied.");
  await page.getByRole("button", { name: "Tandai resolved" }).click();
  await expect(page.getByRole("heading", { name: "RESOLVED", exact: true })).toBeVisible();

  // Reporting must include all three committed canonical transactions and export a CSV.
  await expect(page.getByText(/3 transaksi kanonis/)).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Unduh CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^settle-reconciliation-.*\.csv$/);

  // A failed logout must not clear the authenticated workspace while the server
  // session cookie is still valid.
  await page.route("**/api/auth/logout", (route) => route.abort());
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByRole("heading", { name: "Import transaksi" })).toBeVisible();
  await expect(page.getByText(/Failed to fetch|fetch failed|NetworkError/i)).toBeVisible();
  await page.unroute("**/api/auth/logout");

  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByRole("heading", { name: "Masuk ke SETTLE" })).toBeVisible();
});
