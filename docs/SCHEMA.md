# Catalyst Data Store schema

Create the following tables in Catalyst Console → Data Store. All money fields are `BIGINT` storing paise (₹ × 100).

## Soft delete

Cards, Purchases, Payments, and Incomes all support soft delete. Add an optional `deleted_at` column (Text/VARCHAR(40)) to each — when set to an ISO timestamp the row is hidden from normal listings and surfaces in **Trash**. Restoring sets it back to empty. The backend tolerates the column being missing (falls back to hard delete) so soft-delete is opt-in per table.

## Cards

| Column                | Type     | Notes                                |
|-----------------------|----------|--------------------------------------|
| ROWID                 | BIGINT   | auto                                 |
| user_id               | VARCHAR  | indexed; Catalyst user id (string)   |
| name                  | VARCHAR  | required                             |
| bank                  | VARCHAR  |                                      |
| last4                 | VARCHAR  | length 4                             |
| credit_limit_amount   | BIGINT   | paise                                |
| statement_day         | INT      | 1–31                                 |
| due_day               | INT      | 1–31                                 |
| due_offset_months     | INT      | 0/1/2 (optional). 1 = due falls in month after statement |
| card_type             | VARCHAR(10) | optional; `credit` or `debit`     |
| network               | VARCHAR(20) | optional; visa/mastercard/rupay/amex/discover/diners/other |
| card_number           | VARCHAR(25) | optional; full PAN (12–19 digits) |
| expiry                | VARCHAR(7)  | optional; MM/YYYY                 |
| cvv                   | VARCHAR(4)  | optional; 3–4 digits              |
| notes                 | TEXT     |                                      |
| deleted_at            | VARCHAR(40) | optional; ISO timestamp = soft-deleted |
| CREATEDTIME           | DATETIME | auto                                 |
| MODIFIEDTIME          | DATETIME | auto                                 |

A "Cash" pseudo-card is auto-created on first cash purchase (name="Cash", no last4, no credit_limit).

### Card vault (plaintext)

The optional `card_number`, `expiry`, and `cvv` columns store full card details in plaintext for convenience (e.g. quick-copy from the **Cards** tab). All three are optional; rows without these columns continue to work because writes auto-retry without the missing columns.

## Purchases

| Column        | Type     | Notes                                  |
|---------------|----------|----------------------------------------|
| ROWID         | BIGINT   | auto                                   |
| user_id       | VARCHAR  | indexed                                |
| card_id       | BIGINT   | FK → Cards.ROWID                       |
| amount        | BIGINT   | paise                                  |
| purchased_on  | DATE     | yyyy-mm-dd                             |
| description   | VARCHAR  |                                        |
| tags          | TEXT     | optional, comma-separated tags         |
| deleted_at    | VARCHAR(40) | optional; ISO timestamp = soft-deleted |
| CREATEDTIME   | DATETIME | auto                                   |

## Payments

| Column      | Type     | Notes                                  |
|-------------|----------|----------------------------------------|
| ROWID       | BIGINT   | auto                                   |
| user_id     | VARCHAR  | indexed                                |
| card_id     | BIGINT   | FK → Cards.ROWID                       |
| amount      | BIGINT   | paise                                  |
| paid_on     | DATE     | yyyy-mm-dd                             |
| note        | VARCHAR  |                                        |
| deleted_at  | VARCHAR(40) | optional; ISO timestamp = soft-deleted |
| CREATEDTIME | DATETIME | auto                                   |

## AuditLogs

| Column      | Type        | Notes                                  |
|-------------|-------------|----------------------------------------|
| ROWID       | BIGINT      | auto                                   |
| user_id     | VARCHAR(50) | indexed                                |
| action      | VARCHAR(50) | e.g. `card.create`, `payment.delete`   |
| entity      | VARCHAR(50) | `card` / `purchase` / `payment` / etc. |
| entity_id   | VARCHAR(50) | optional ROWID of the affected row     |
| details     | TEXT        | optional JSON (≤ 1000 chars)           |
| CREATEDTIME | DATETIME    | auto                                   |

## Incomes

| Column      | Type        | Notes                                  |
|-------------|-------------|----------------------------------------|
| ROWID       | BIGINT      | auto                                   |
| user_id     | VARCHAR(50) | indexed                                |
| ym          | VARCHAR(7)  | yyyy-mm                                |
| amount      | BIGINT      | paise                                  |
| note        | VARCHAR     | optional                               |
| deleted_at  | VARCHAR(40) | optional; ISO timestamp = soft-deleted |
| CREATEDTIME | DATETIME    | auto                                   |

## ShareTokens

Read-only share links pointing to a user's Dashboard snapshot.

| Column      | Type        | Notes                                          |
|-------------|-------------|------------------------------------------------|
| ROWID       | BIGINT      | auto                                           |
| user_id     | VARCHAR(50) | owner; indexed                                 |
| token       | VARCHAR(40) | URL-safe random; indexed                       |
| label       | VARCHAR     | optional human label                           |
| revoked     | INT         | 0 = active, 1 = revoked                        |
| CREATEDTIME | DATETIME    | auto                                           |

## PurchaseDrafts

Pending purchases parsed from bank SMS (or pasted by the user) before the user reviews and converts them into real Purchases. Same `user_id` scope. Required for the SMS auto-import feature used by the Android APK.

| Column        | Type        | Notes                                                  |
|---------------|-------------|--------------------------------------------------------|
| ROWID         | BIGINT      | auto                                                   |
| user_id       | VARCHAR(50) | indexed                                                |
| source        | VARCHAR(20) | `sms` / `manual`                                       |
| raw_text      | TEXT        | the original SMS body (for debugging / re-parsing)     |
| amount        | BIGINT      | paise; nullable if parser failed                       |
| last4         | VARCHAR(4)  | optional                                               |
| merchant      | VARCHAR(200)| optional                                               |
| occurred_on   | DATE        | yyyy-mm-dd; nullable                                   |
| card_id       | BIGINT      | optional FK → Cards.ROWID (auto-matched by last4)      |
| tags          | VARCHAR(500)| comma-separated                                        |
| description   | VARCHAR(500)| optional                                               |
| status        | VARCHAR(20) | `pending` / `saved` / `dismissed`                      |
| bank_hint     | VARCHAR(30) | parser-detected bank id (e.g. `hdfc`, `icici`)         |
| dedup_hash    | VARCHAR(64) | sha256 of `last4|amount|occurred_on|merchant`; per-user uniqueness enforced in app code |
| deleted_at    | VARCHAR(40) | optional; ISO timestamp = soft-deleted                 |
| CREATEDTIME   | DATETIME    | auto                                                   |

## MobileTokens

Long-lived bearer tokens issued to the Android APK after a one-time browser-based sign-in. The APK stores the token locally and sends it as `Authorization: Bearer <token>` on every API call. Required because the Capacitor WebView cannot complete Catalyst's cookie-based OAuth flow.

| Column         | Type        | Notes                                                  |
|----------------|-------------|--------------------------------------------------------|
| ROWID          | BIGINT      | auto                                                   |
| user_id        | VARCHAR(50) | indexed                                                |
| token          | VARCHAR(80) | URL-safe random; indexed; treat as a secret            |
| label          | VARCHAR(50) | optional human label, e.g. "Pixel 7"                   |
| last_used_at   | VARCHAR(40) | optional ISO timestamp                                 |
| revoked        | INT         | 0 = active, 1 = revoked                                |
| CREATEDTIME    | DATETIME    | auto                                                   |
