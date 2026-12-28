# Design

**Status: in use.** The editor follows this page ([Order of work](#order-of-work)). [Open decisions](#open-decisions)
lists what is still to be agreed.

This page says how the web editor ([web/](web)) looks and behaves, so that a change to the interface can be
checked against a rule and not against taste. How the code is organized is in [ARCHITECTURE.md](ARCHITECTURE.md);
what each part of the editor does is in [docs/web.md](docs/web.md).

## Why

Versions 0.27.0 to 0.27.7 redesigned the editor. Search, keyboard access and validation messages got better. The
main parts got harder to read: actions lost their labels, the tree takes twice the height, and the page of a frame
has more controls around the bit layout. There was no written rule to weigh one against the other.

## Principles

1. **The bit layout comes first.** On the page of a frame nothing competes with it for attention or space.
2. **Main actions have words.** File, Git, Export and Save are labelled buttons. An icon alone is for actions that
   are repeated and widely known (undo, redo, close, delete), always with a tooltip and an accessible name.
3. **One place for one thing.** An action has one main place, and a value is shown once on a page.
4. **Dense, not crowded.** Engineers compare many rows. Space is saved with small rows and plain tables, not by
   hiding data behind menus.
5. **Decoration has to mean something.** Colour marks a signal, a direction or a severity. Pills, capsules, shadows
   and tinted blocks that carry no meaning are removed.
6. **A familiar place stays put.** Moving a main control needs a reason from use, written in the pull request.

## Foundation: Carbon

The rules come from the [Carbon Design System](https://carbondesignsystem.com) by IBM (Apache-2.0): its colours,
spacing, type sizes and component guidance. When this page says nothing about a case, Carbon's guidance applies.

- **Tokens and guidance only, no Carbon component library.** `@carbon/vue` is a community project built on the
  older Carbon 10, so our components stay our own Vue components.
- **Keys of menus, tabs and dialogs** (focus, arrow keys, Esc) are ours too: one short file for all menus and tabs
  ([popups.ts](web/src/popups.ts)) and the shared [Modal.vue](web/src/components/Modal.vue). A library such as
  [Reka UI](https://reka-ui.com) would replace less code than it adds.
- **The bit layout is ours.** Carbon has nothing like it. It uses the tokens and the rules below.
- **The brand stays mapcan's.** We take Carbon's system, not IBM's identity: our logo, our icons and system fonts.
- **The VS Code extension keeps the theme of VS Code** (`--vscode-*`). It shares the principles, words and order
  of fields, not the colours.

## Tokens

Token values live in one place, [web/src/tokens.css](web/src/tokens.css). The light theme is Carbon's Gray 10, the
dark one Gray 100. `npm run lint` in `web/` rejects colours, text sizes, radii and gaps outside the tokens.

### Colour

| Variable | Use | Carbon token | Light | Dark |
|---|---|---|---|---|
| `--bg` | page | `background` | `#f4f4f4` | `#161616` |
| `--panel` | cards, bars, fields | `layer-01` | `#ffffff` | `#262626` |
| `--hover` | row under the pointer | `layer-hover-01` | `#e8e8e8` | `#333333` |
| `--fg` | text | `text-primary` | `#161616` | `#f4f4f4` |
| `--muted` | labels, secondary text | `text-secondary` | `#525252` | `#c6c6c6` |
| `--line` | dividers | `border-subtle` | `#e0e0e0` | `#393939` |
| `--line-strong` | edges of fields and buttons | `border-strong-01` | `#8d8d8d` | `#6f6f6f` |
| `--accent` | main action, links, selection edge | `link-primary` | `#0f62fe` | `#78a9ff` |
| `--accent-hover` | main action under the pointer | `link-primary-hover` | `#0043ce` | `#a6c8ff` |
| `--accent-fg` | text on the accent | white / Gray 100 | `#ffffff` | `#161616` |
| `--accent-soft` | selected row | `highlight` | `#d0e2ff` | `#001d6c` |
| `--error` | errors | Red 60 / Red 40 | `#da1e28` | `#ff8389` |
| `--warning` | warnings, receives | Yellow 60 / Yellow 30 | `#8e6a00` | `#f1c21b` |
| `--ok` | valid, transmits | Green 60 / Green 40 | `#198038` | `#42be65` |
| `--info` | notes | `support-info` / Blue 40 | `#0043ce` | `#78a9ff` |

- `--warning` and `--ok` are darker than Carbon's `support-*` colours in the light theme on purpose: we use them for
  text, and `support-warning` has a contrast of only 1.7:1 on white, `support-success` 3.4:1.
- Text has a contrast of at least 4.5:1, edges of controls and icons at least 3:1.
- On a hovered or selected row the text is `--fg` or `--muted`. The accent and severity colours reach only 3.8 to
  4.1:1 there in the light theme, enough for icons but not for text.
- Colour is never the only sign. A direction also has an arrow, and a severity has an icon.
- Signal colours come from `PALETTE` in [docmodel.py](src/mapcan/docmodel.py), shared with the PDF and HTML
  documents. They are data, not theme, and keep dark text in both themes.

### Spacing, size, shape

| What | Values |
|---|---|
| Gaps and padding | 2, 4, 8, 12, 16, 24, 32, 40, 48 px |
| Height of a tree row | 24 px |
| Height of buttons, fields, menu rows | 32 px |
| Height of controls inside tables, groups of buttons and card headings | 24 px |
| Corner radius | 0 inside the bit layout and tables, 4 px for everything else; round only for avatars and dots |
| Shadow | menus, dialogs and tooltips only |

### Type

System fonts, no download: `Segoe UI` or the system's font for text, `Cascadia Mono` or `Consolas` for data.

| Use | Size | Weight |
|---|---|---|
| Page heading | 20 px | 600 |
| Dialog heading | 16 px | 600 |
| Card heading | 14 px | 600 |
| Text, fields, tree, tables | 14 px | 400 |
| Labels, hints, secondary data | 12 px | 400 |
| Table headers | 12 px | 600 |

- The line height is 1.29, as in Carbon's compact text: 18 px at 14 px.
- Nothing is smaller than 12 px.
- Monospace is for what is compared or copied: identifiers, CAN IDs, bits, file names, YAML.

## The main parts

"Back" restores the behaviour before 0.27, "keep" leaves 0.27.7 as it is, and "simplify" keeps the function with
fewer elements.

### Top bar

| What | Decision |
|---|---|
| File menu behind the logo | **Back**: a labelled "File" button. The logo is not a menu |
| Git as an icon in the central pill | **Back**: a labelled "Git" button with its counters |
| Export and Save without words in a narrower window | **Back**: words down to a window of 1000 px, the More menu below that |
| Central pill | **Simplify**: the file name, its state and refresh as plain text beside File |
| Second menu on Save | **Simplify**: Save is one button; Save as and Close stay in File |
| "Not saved" in words, SVG icons, More menu, update chip | **Keep** |

Order: logo, File, file name, refresh and state, Editor / YAML; then undo, redo, Git, Export, Save, update, profile.
"Not saved" keeps its place while the map is saved, so an edit moves nothing.

### Tree

| What | Decision |
|---|---|
| Two-line rows | **Back**: one line, the name on the left and the ID on the right, all IDs in one column. A severity icon stands before the ID |
| Bit rate and counts of devices, frames and signals in each row | **Simplify**: on the page of the node and in the tooltip |
| Transmits / Receives as separate levels | **Keep**: the groups fold and show their counts, which helps on devices with dozens of frames |
| Search that lists signals, keyboard access, severity icons, SVG arrows | **Keep** |

### Page of a frame

| What | Decision |
|---|---|
| Bits as separate rounded blocks | **Back**: a table with visible lines between bits and bytes, also inside a signal |
| Capsule with bus, sender and receivers | **Simplify**: sender and receivers as one line of text with links; the bus is in the path above, receivers are edited in the form |
| Frame name repeated in the heading of the layout | **Simplify**: only in the page heading |
| Form that folds into sections | **Simplify**: sections are open; Multiplexing and Object dictionary are folded while they are empty |
| Number of free bits, value strip of the selected signal, links in long frames | **Keep** |
| Page of its own for a signal, layout kept in place | **Keep** |

### Validation panel

**Keep** the status bar of 0.27.7: one line on a clean map, opened by the first problem.

### Other pages

| What | Decision |
|---|---|
| Capsules beside the headings of the document, the history, a bus and a device | **Simplify**: removed, the page itself shows these values. A bus keeps its protocol and bit rate as text |
| Tabs of the document, a bus and a device | **Simplify**: words on a line with the open one underlined, as on the start screen |
| Editor / YAML, Grid / Ribbon, Enumeration / Bit mask | **Keep** as a switch: two views or values of one thing, not pages |
| Menu "…" beside the tabs | **Keep**, only where it has an action |

### Menus and dialogs

- **Keep** the shared frame of menus and dialogs with actions in the footer.
- A menu opened with the keyboard starts at its first row, the arrows go through it, and Esc closes only the menu and
  gives the focus back to its button.
- A dialog puts the focus into its first field, keeps Tab inside, and gives the focus back when it closes.

## Open decisions

| Question | Proposal | Why it is open |
|---|---|---|
| Place of the frame's form | Under the layout at every width | Beside the layout it needs no scrolling on a wide screen |
| Ribbon view of the layout | Remove, unless someone uses it | It may be better for 64-byte CAN FD frames |

They are best settled by a test: three to five engineers do the same tasks in 0.26.1 and 0.27.7 (add a
signal, move it, change a receiver, find a frame by its ID, export a DBC). Note the time, the wrong clicks and the
questions.

## Order of work

Each step is a pull request of its own with screenshots before and after, in both themes.

1. **Safety net** (done)**.** Screenshot comparison of the main screens ([web/visual](web/visual)), before anything
   changes.
2. **Tokens** (done)**.** New values, then every size, radius and colour outside the tokens replaced. Stylelint rejects
   new ones.
3. **Top bar** (done)**.**
4. **Tree** (done)**.**
5. **Page of a frame** (done, except the open decisions)**.**
6. **The other pages, menus and dialogs** (done)**.**

## Checklist for a change to the interface

- Only tokens: no new colours, sizes or radii.
- Works with the keyboard, and the focus is visible.
- Checked in both themes and at 1000, 1280 and 1920 px.
- A main action is not hidden, moved or left without its label.
- `npm run e2e` passes, including the accessibility check, and `npm run visual` shows only the changes that were
  meant.
- [docs/web.md](docs/web.md) and the screenshots match.
