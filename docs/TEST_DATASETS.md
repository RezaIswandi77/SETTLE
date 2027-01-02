# External CSV test datasets

This register records public datasets used to broaden SETTLE's CSV parser validation beyond hand-authored fixtures. External data is never fetched during CI: tests must remain deterministic, offline, and independent of third-party uptime.

## Financial transactions sample (CC0)

- Source: https://fundata.dev/financial-transactions-sample-data
- Direct CSV download: https://fundata.dev/samples/transactions-1000.csv
- License: CC0 1.0, as stated by the publisher.
- Publisher describes the data as fully synthetic; the sample includes transaction IDs, ISO timestamps, account-like test identifiers, merchant, category, decimal amount, currency, status, and reference.
- In-repository fixture: `apps/api/test/fixtures/public-financial-transactions-preview.csv`
- Coverage: UTF-8, comma-delimited parsing, nine-column header preservation, ISO timestamp strings, decimal strings, currency/status values, and reference fields.
- Scope limitation: the checked-in file is a five-row excerpt of the publisher's public page preview, not the full downloadable 1,000-row file. It validates CSV parsing only; it is not an Xendit export and is not mapped to SETTLE's canonical transaction model.

## Retail POS sample (download/generate on source site)

- Source: https://mockdatafaker.com/sample/sample-retail-pos-data.html
- Publisher describes it as synthetic and free for commercial use; it can be generated and downloaded as CSV from the page.
- Published fields include transaction ID, datetime, store, product, department, quantity, unit price, line total, and payment method.
- Intended use: POS mapping/manual mapping UX exploration and line-item/basket edge cases.
- Scope limitation: this source is a retail line-item dataset, not a payment-ledger export. It does not contain a settlement currency or provider payment reference by default, so it must not be treated as directly importable into the current POS payment adapter without an explicit, semantically valid mapping or enrichment step. Do not fabricate currency or payment IDs merely to make it pass.

## Xendit report contract

- Official documentation: https://docs.xendit.co/docs/transactions-report
- The current Transactions Report format replaced the previous report formats starting 9 July 2026.
- The adapter fixture `apps/api/test/fixtures/xendit-transactions-report-current.synthetic.csv` remains explicitly synthetic. The official docs define field names and semantics, but do not provide a downloadable public report fixture in the documentation.
- Compatibility with a merchant's actual Xendit export must be stated as unverified until a real export or a provider-published downloadable sample is tested. Remove secrets and personal/customer data before sharing any export.

## Test policy

1. CI uses only checked-in fixtures; it never depends on a live dataset host.
2. Every third-party fixture records source URL, license/usage statement, data grain, and exactly what it tests.
3. A public dataset's presence does not prove vendor-specific compatibility.
4. POS line-item sales, payment ledger rows, provider settlement rows, and bank statement rows are different grains. Never map them interchangeably without a deliberate transformation and explicit business rules.
