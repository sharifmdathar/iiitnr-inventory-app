# UI Guidelines

Interaction and copy rules for the shared Compose UI. Layout, width caps, cards
and theming live in [ui-conventions.md](ui-conventions.md); this page covers how
filters, dialogs, quantities and status text behave. Extend the shared pieces in
`app/shared/src/commonMain/.../ui/components/common/` instead of re-creating them.

## Spacing and alignment

- Screen headers (search + filters) use `padding(horizontal = 16.dp, vertical = 8.dp)` and are width-capped.
- The first filter dropdown uses `FirstFilterButtonPadding` (start 0, end 6) so its label lines up with the search bar's left edge. Later dropdowns use 6dp horizontal.
- A dialog's context header is followed by a `16.dp` spacer before the item list.
- Spacer rhythm in practice: 4, 8, 12 and 16dp.

## Filter bars and dropdowns

- A multi-select trigger is a `TextButton` with the label and a `FilterIndicator`: a chevron when nothing is selected, a count square otherwise.
- Every multi-select menu starts with `SelectAllDropdownItem` (a `TriStateCheckbox` labelled "All" plus a `HorizontalDivider`). Use `groupToggleState` and `toggleGroup` from `GroupSelection.kt`. Clicking All selects the whole dropdown, or clears only that dropdown when everything is already selected.
- Menus stay open after an item is clicked.
- An empty selection means no filter.
- "Clear" resets every filter in the bar.
- The Completed filter options match the badge a card shows (Returned, Expired, Settled, Fine Due), using the same resolution logic as `Badges.kt`.
- Filter dots inside the Issued group use distinct colours on purpose, so options are easy to tell apart in the menu.
- Audit Log and User Management use single-select pill rows with their own "All" pill. That is intentional and does not use `SelectAllDropdownItem`.
- When a list is empty, keep the pagination bar visible so the user can page back.

## Dialogs

- Titles are Title Case (`Return Items`, `Log Out`, `Cancel Cash Request?`).
- Issue and Return dialogs show the project title, then `student ← faculty` in the accent colour (`requestPeopleLine`). If only one name exists, show that one; if neither, omit the line.
- Buttons: `Cancel` on the left and the action on the right (`Issue`, `Confirm`, `Save`).
- A confirm button is disabled whenever submitting would do nothing: an empty quantity map (`canIssueItems`, `canReturnItems`), a blank required input, or a pending save.

## Quantity controls

- Use `QuantityStepper` (`— N +`) with explicit `minValue` and `maxValue`. The `—` button disables at the minimum and `+` at the maximum.
- `CartDialog` keeps a compact 32dp stepper because it sits inside a table cell.
- Numeric text fields are only for entering stock totals in `ComponentDialog`.

## Quantity and status copy

- Request cards use `<count> <verb>`: `5 requested`, `2/5 issued`, `3/5 returned`, `5/5 settled` (`itemQuantityLabel`).
- Dialog subtexts: `Borrowed: X • Returned: Y` (plus `Consumed` and `Lost` when above zero) and `Requested: X` (plus `Issued`). Zero counts are hidden.
- Outcome chips in the Return dialog are Returned, Consumed and Lost. They are disabled and shown unselected while the item's quantity is 0.

## Badges, colours and tables

- Status colours come from `requestStatusColor` in `Badges.kt`. Ended requests are coloured by what is outstanding: Settled is neutral, Fine Due is warning, Expired is danger.
- `RequestItemsTable` shows separate CON and LOST columns at 520dp or wider. Below that, consumed and lost counts stack under the returned number with a wider RET column.
- In rows, the name takes `Modifier.weight(1f)` with one line and ellipsis, plus a small end gap, so long names never collide with a value.
- Prefer stacking lines to truncating a value that carries information.
