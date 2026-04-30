# Catalyst Data Store schema

Create the following tables in Catalyst Console → Data Store. All money fields are `BIGINT` storing paise (₹ × 100).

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
| notes                 | TEXT     |                                      |
| CREATEDTIME           | DATETIME | auto                                 |
| MODIFIEDTIME          | DATETIME | auto                                 |

## Purchases

| Column        | Type     | Notes                                  |
|---------------|----------|----------------------------------------|
| ROWID         | BIGINT   | auto                                   |
| user_id       | VARCHAR  | indexed                                |
| card_id       | BIGINT   | FK → Cards.ROWID                       |
| amount        | BIGINT   | paise                                  |
| purchased_on  | DATE     | yyyy-mm-dd                             |
| description   | VARCHAR  |                                        |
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
| CREATEDTIME | DATETIME | auto                                   |
