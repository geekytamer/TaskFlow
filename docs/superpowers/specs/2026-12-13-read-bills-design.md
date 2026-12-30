# Reading supplier bills and receipts (2026-12-13)

Status: proposed, waiting for the owner's yes. No code written.

## What it does

A person adds a photo or PDF of a supplier bill or receipt. TaskFlow reads it
and fills the normal "new bill" or "new expense" window. The person compares it
with the paper beside it, corrects it and saves. Nothing is saved before that.

## What production shows today (read-only check, 2026-12-13)

- 114 vendor bills: 113 belong to a campaign, one does not. None has VAT.
- 1 expense in all companies.
- 25 image files on 25 bills, 24 of them added on 2026-12-02. They were not
  opened; all 25 bills are paid, so they are most likely transfer receipts.
- No payment has a note. `vendor_bill_payments` has no field for a bank reference.

So this does not speed up much existing typing. Its value is getting rent,
purchases, fuel and other costs into the system at all, where they are missing
now. Transfer receipts are the paper that already arrives in quantity, so they
come second, right after.

## Stages

1. **Supplier bills and expense receipts** (this spec).
2. **Transfer receipts**: from a photo, find the open bill by payee and amount,
   and fill date, amount and bank reference in the payment window. Own short spec.
3. Not planned until 1 and 2 are used: reading files that arrive by WhatsApp or
   email, several papers at once, matching lines to stock items.

## Approaches considered

| Approach | Verdict |
|---|---|
| A. A button in the existing bill and expense windows | **Chosen.** Same checks, approvals and permissions as today; little to learn. |
| B. Through the assistant chat | Later. Harder to compare paper and fields side by side. |
| C. An inbox that creates drafts by itself | No. Wrong drafts pile up and nobody has checked them. |

The model is Claude Haiku 5.5, already connected. The local model reads text
only, so there is no fallback: when Claude is unavailable or the monthly limit
is reached, the window says so and typing works as before. The file stays chosen
and is still attached on save.

## The person's steps

1. Payables → new bill, or Expenses → new expense: **Read from a photo or file**.
   On a phone it can open the camera.
2. The paper shows beside the fields (above them on a phone). Filled fields are
   marked "read from the paper"; the mark goes when the person edits one.
3. Warnings sit next to the field they concern. A field the model could not read
   stays empty; it is never guessed.
4. Save creates the record through today's routes, then attaches the paper to it.
   If attaching fails, the record stays and the window offers to try again.

A bill is always saved as **Draft** from this path unless the person changes it.
If the person already typed something, reading fills empty fields only.

## What is read

Supplier name and VAT number, buyer name and VAT number, the supplier's invoice
number, issue date, due date, currency, amount before VAT, VAT rate and amount,
total, lines (description, quantity, total), payment method, and whether the
paper is a bill, a receipt or something else.

- Bills have no line table, so lines go into the notes as short text.
- Expenses have no VAT field. When a receipt in the expense window shows VAT and
  a supplier VAT number, the window suggests recording it as a bill, because
  that is where the VAT is kept. The person decides.

## Checks done by our code, not by the model

| Check | Result |
|---|---|
| Before VAT + VAT = total, within 0.005 | Warning on the amount |
| Lines add up to the total or to the amount before VAT | Warning on the amount |
| Currency differs from the company's | Amount left empty, the read amount shown: the person enters the converted amount |
| Same supplier and invoice number already recorded | Warning with a link to that bill |
| Same supplier, amount and date within 3 days | "May be a duplicate", with a link |
| Buyer on the paper is another company of the group | Warning naming that company, if the person may see it |
| Date in the future, over a year old, or in a closed period | Warning on the date |
| Not a bill or receipt | Nothing is filled |

The supplier is matched to existing suppliers by VAT number, then by name
(ignoring case, spaces, Arabic letter variants and company suffixes). One exact
match is selected. Several, or only a close one, are offered as choices. A new
supplier is never created by itself.

## Safety

- The route needs the same role as creating a bill or expense in that company,
  and the assistant to be on there and allowed for that role.
- The model gets the paper and a fixed instruction: no tools, no TaskFlow data.
  It can only return the fixed fields, so text printed on a paper cannot make it
  do anything. Values are still checked for type, length and range.
- The file is not stored by the reading step. It is stored only as the
  attachment, on save. Logs hold the result and cost, never the paper's content.
- The paper goes to Anthropic. The window says so in one line.

## Cost

A page is at most about 4,800 tokens, so reading a paper should cost about a
tenth of a cent to half a cent. It counts in the same $20 monthly limit. Limits:
JPEG, PNG, WebP or PDF, 10 MB, 5 pages, and 30 papers per person per hour.

## Parts

- `src/assistant/claude.ts`: the limit and reservation move into one shared
  `SpendGuard` used by the chat and the reader; two separate counters could pass
  the limit together. The reader reserves by page count: the chat's byte-based
  estimate would make one photo look like millions of tokens.
- `src/finance/read-paper.ts` (new): the file and the fixed fields in, checked
  values out. Uses the SDK's structured output, no streaming to the person.
- `src/finance/paper-checks.ts` (new): the checks and the supplier match. Pure
  functions, no network.
- `POST /companies/:companyId/read-paper` (new): file in, values and warnings
  out. Saves nothing except the spend.
- Frontend: one `PaperReader` component used by both windows. Photos are turned
  upright and reduced to 2,576 px on the long side in the browser before upload.
- No new table and no migration.

Found on the way and fixed in this work: expenses round to 2 decimals
(`store.createExpense`), but the rial has 3, so 1.235 is saved as 1.24. They
will round to the company currency's decimals. Saved expenses are not changed.

## Testing

- Unit tests for every check, with the model replaced by a fixed answer,
  including a paper carrying instructions, and the shared limit under
  simultaneous use.
- A test that reading creates no record and stores no file.
- A reading score like the assistant's: 40 made-up papers, Arabic, English and
  mixed, clear and poor photos, thermal receipts, with and without VAT, 3 decimals,
  Arabic digits, foreign currency, handwritten.
- To publish: the total is right on at least 38 of 40, and **no wrong total
  without a warning**. Then 10 real papers chosen by the owner.
- Both windows checked in the browser, Arabic and English, phone and desktop.

## Publishing

Only on the owner's yes, with the usual backup and rollback. Switching the
assistant off in a company switches reading off there too.
