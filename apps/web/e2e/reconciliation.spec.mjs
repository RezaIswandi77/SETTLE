import { test, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const fixture = fileURLToPath(new URL("../../api/test/fixtures/pos-payment-sample.synthetic.csv", import.meta.url));

test("register, create reconciliation, preview and confirm a POS CSV", async ({ page }) => {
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

  await page.getByLabel("File CSV (maks. 10 MiB)").setInputFiles(fixture);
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

  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByRole("heading", { name: "Masuk ke SETTLE" })).toBeVisible();
});
