Add a command that imports a price list from a supplier:

    python -m depot --db shop.json product import-prices FILE [--dry-run] [--max-change PERCENT]

The function behind it is `importer.import_prices(shop, path, dry_run=False, max_change=50)`; it returns `(changed, unchanged)` as two numbers.

- The file is CSV with the columns `sku` and `price`. Column names may be in any case and order and have spaces around them; other columns are ignored.
- Files come from Excel: there may be a UTF-8 byte order mark, and the separator is `,` or `;`. With `;` prices are written like `1 234,50` or `1234.50` (the space can also be a non-breaking space); with `,` like `1234.50` or, in quotes, `"1234,50"`.
- SKUs in the file may be lower case or have spaces around them. Empty lines are skipped.
- All or nothing, as in the delivery import: collect every problem with its line number and import nothing if there is one. Problems are: unknown SKU, a price that is not an amount or is negative, the same SKU twice, and a price that changes by more than `max_change` percent of the old price (exactly that much is fine; a product whose old price is 0 can get any price).
- With `--dry-run` nothing is changed, but the result and the problems are the same.
- Orders that exist already keep their prices.
- The command prints `N prices changed, M unchanged`, and with `--dry-run` the same line with ` (dry run)` at the end.
