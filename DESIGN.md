# Design

**Status: in use.** The editor follows this page.

This page says how the web editor ([web/](web)) looks and behaves, so that a change to the interface can be
checked against a rule and not against taste. How the code is organized is in [ARCHITECTURE.md](ARCHITECTURE.md);
what each part of the editor does is in [docs/web.md](docs/web.md).

## Why

Versions 0.27.0 to 0.27.7 redesigned the editor. Search, keyboard access and validation messages got better. The
main parts got harder to read: actions lost their labels, the tree takes twice the height, and the page of a frame
has more controls around the bit layout. There was no written rule to weigh one against the other.

## Principles

1. **The bit layout comes first.** On the page of a frame nothing competes with it for attention or space.
2. **Main actions have words.** The menus and Save are words. An icon alone is for actions that are repeated and widely
   known (undo, redo, close, delete), always with a tooltip and an accessible name.
3. **One place for one thing.** A value is shown once on a page. Properties come first: on top of the page, with the
   layout or the lists under them. The menu bar lists every action of the program; only the ones used all the time also have a button. What is
   done with a node as a whole (duplicate, delete) is in its menu in the tree.
4. **Dense, not crowded.** Engineers compare many rows. Space is saved with small rows and plain tables, not by
   hiding data behind menus.
5. **Decoration has to mean something.** Colour marks a signal, a direction or a severity. Pills, capsules, shadows
   and tinted blocks that carry no meaning are removed.
6. **Nothing moves under the pointer.** Pointing at something may mark it or show a tip beside it, but never adds a
   line to the page or changes a panel. A page has one vertical scrollbar.
7. **A familiar place stays put.** Moving a main control needs a reason from use, written in the pull request.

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
| `--panel` | cards, bars, menus | `layer-01` | `#ffffff` | `#262626` |
| `--field` | fields to type into | `field-02` | `#f4f4f4` | `#393939` |
| `--hover` | row under the pointer | `layer-hover-01` | `#e8e8e8` | `#333333` |
| `--fg` | text | `text-primary` | `#161616` | `#f4f4f4` |
| `--muted` | labels, secondary text | `text-secondary` | `#525252` | `#c6c6c6` |
| `--placeholder` | hints inside empty fields | `text-helper` | `#6f6f6f` | `#a8a8a8` |
| `--line` | dividers | `border-subtle` | `#e0e0e0` | `#393939` |
| `--line-strong` | bottom edge of fields | `border-strong-01` | `#8d8d8d` | `#6f6f6f` |
| `--accent` | main action, links, selection edge | `link-primary` | `#0f62fe` | `#78a9ff` |
| `--accent-hover` | main action under the pointer | `link-primary-hover` | `#0043ce` | `#a6c8ff` |
| `--accent-fg` | text on the accent | white / Gray 100 | `#ffffff` | `#161616` |
| `--accent-soft` | selected row | `highlight` | `#d0e2ff` | `#001d6c` |
| `--error` | errors | Red 60 / Red 40 | `#da1e28` | `#ff8389` |
| `--error-fill` | close button of the window under the pointer | Red 60 | `#da1e28` | `#da1e28` |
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
| Corner radius | 0, as in Carbon; round only for avatars and dots |
| Shadow | menus, dialogs and tooltips only |

### Controls

One look for each role, on every page, in menus and in dialogs. Two roles never look alike, and one role never has two
looks side by side.

| Role | Look | Carbon |
|---|---|---|
| Action ("+ Frame", Cancel, Upload…) | a word in the accent colour, no frame; a ground under the pointer | ghost button |
| Main action of a page or a dialog (Save, Apply, Open) | filled with the accent, at most one | primary button |
| Action as an icon | the icon in grey, no frame | ghost icon button |
| Tabs, two views of one thing, values of a selector | words in a row, the current one underlined | line tabs |
| Several of a few (receivers) | words on a ground, the chosen ones with a tick | selectable tag |
| Field, list to choose from | a grey ground and a bottom edge | text input |
| Field in a table | plain text; the ground appears under the pointer and with the focus | |
| Menu of the top bar | a word; a ground while it is open | header menu |

So a frame around a word is never used: only what is typed into has a ground and an edge of its own. The class `switch`
in [style.css](web/src/style.css) is the one for tabs and views.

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

No standard is binding for the top of a window, but programs with documents have agreed on one since IBM's Common User
Access (1987), and Windows, macOS and CAD programs still follow it: a menu bar in the order File, Edit, View, the
program's own menus, Help; the name of the document in the title of the window; the tree of the project on the left, the work in the
middle, messages at the bottom. The editor follows it too. The window has one bar at the top, as in VS Code or Office:
the menus, the name of the file and the buttons of the window are in one row of 40 px.

| Place | What is there |
|---|---|
| Left | the logo and the menus File, Edit, View, Git, Export, Help |
| Middle | the name of the file |
| Right | "Not saved", "view only" or "offline", Editor / YAML, undo, redo, a newer version, Save, the profile; in the app on Windows also minimize, maximize and close |

- Every action is in a menu, so nothing is lost when a narrow window hides the buttons on the right. There is no "More"
  menu.
- With a menu open, the pointer and the Left and Right keys go to the next one.
- "Not saved" keeps its place while the map is saved, so an edit moves nothing.
- Git shows uncommitted changes and commits to push and pull beside its name. The branch is in its menu.
- In the app on Windows the free part of the bar moves the window, and a double click maximizes it. The buttons of the
  window are 46 px wide, with the close button red under the pointer, as Windows draws them. On other systems and in a
  browser the window keeps its own title bar.

### Tree

| What | Decision |
|---|---|
| Two-line rows | **Back**: one line, the name on the left and the ID on the right, all IDs in one column. A severity icon stands before the ID |
| Bit rate and counts of devices, frames and signals in each row | **Simplify**: on the page of the node and in the tooltip |
| Transmits / Receives as separate levels | **Remove**: the frames stand directly under the device, the sent ones first, then the received ones. The icon of a frame shows its direction by colour and arrow |
| Duplicate and delete | In a menu on the right button of the mouse or the menu key, not as icons on the page |
| Search that lists signals, keyboard access, severity icons, SVG arrows | **Keep** |

### Page of a frame

| What | Decision |
|---|---|
| Heading | The name, the ID, the sender and the receivers in one font and one size, the names of the devices as links. No path above it and no buttons: the tree has both |
| Bits as separate rounded blocks | **Back**: a table with visible lines between bits and bytes, also inside a signal |
| Properties beside the layout, with a scrollbar of their own | **Simplify**: on top of the layout, over the whole width, one scrollbar for the page. The form is low, so that the layout is in view with it: the name of a section is on the left of its fields, and the fields are in one row |
| Strip under the layout with the values under the pointer | **Simplify**: a tip beside the pointer at rest. The place of a selected signal is beside its heading |
| Layout and list of signals | Two views of one card, **Grid** and **Objects** (**Signals** outside CANopen), underlined as tabs. The choice is remembered |
| Selected signal | Keeps its colour while the others are dimmed; no outline |
| Capsule with bus, sender and receivers | **Simplify**: sender and receivers as one line of text with links; receivers are edited in the form |
| Frame name repeated in the heading of the layout | **Simplify**: only in the page heading |
| Form that folds into sections | **Simplify**: sections are open; Multiplexing and Object dictionary are folded while they are empty |
| Length and number of free bits in the heading of the layout, Ribbon | **Remove**: the length is in the form, and the grid shows the free bits |
| Links up and down between the layout, the list and the form | **Remove**: the page scrolls as one. "Back to frame" stays in the heading of a scrolled layout |
| Page of its own for a signal, layout kept in place | **Keep** |

### Validation panel

**Keep** the status bar of 0.27.7: one line on a clean map, opened by the first problem.

### Other pages

| What | Decision |
|---|---|
| Capsules beside the headings of the document, the history, a bus and a device | **Simplify**: removed, the page itself shows these values. The heading of a bus or a device is its name alone |
| Tabs of the document, a bus and a device | **Simplify**: words on a line with the open one underlined, as on the start screen |
| Properties of the document, a bus and a device | On top, over the whole width; the exchange or the lists are under them |
| Structures of a bus or a device | One group of tabs at the right edge, like a tab group of a browser: a click on **Structures** opens it. It is mirrored: it opens to the left, the cross of a tab is on its left, and **+** is before the first tab |
| Columns of ticks in the object dictionary and in structures | Headed with words ("In map", "Locked"), not icons |
| Editor / YAML, Grid / Objects, Enumeration / Bit mask | Underlined, as tabs |
| Page of what the tree does not show (a signal, a flag, a dictionary object) | **Keep** its icons for copying the path, duplicating and deleting |

### Menus and dialogs

- **Keep** the shared frame of menus and dialogs with actions in the footer.
- A menu opened with the keyboard starts at its first row, the arrows go through it, and Esc closes only the menu and
  gives the focus back to its button.
- A dialog puts the focus into its first field, keeps Tab inside, and gives the focus back when it closes.

## Open decisions

None. The form of a frame is on top of the layout. This can be checked by a test: three to five
engineers do the same tasks in 0.26.1 and in the new version (add a signal, move it, change a receiver, find a frame by
its ID, export a DBC). Note the time, the wrong clicks and the questions.

## Order of work

Each step is a pull request of its own with screenshots before and after, in both themes.

1. **Safety net** (done)**.** Screenshot comparison of the main screens ([web/visual](web/visual)), before anything
   changes.
2. **Tokens** (done)**.** New values, then every size, radius and colour outside the tokens replaced. Stylelint rejects
   new ones.
3. **Top bar** (done)**.**
4. **Tree** (done)**.**
5. **Page of a frame** (done)**.**
6. **The other pages, menus and dialogs** (done)**.**
7. **One look for every control, a standard menu bar and one scrollbar** (done)**.**
8. **One bar with the buttons of the window, structures as a group of tabs, a menu in the tree, properties first**
   (done)**.**

## Checklist for a change to the interface

- Only tokens: no new colours, sizes or radii. A control has the look of its role ([Controls](#controls)).
- Works with the keyboard, and the focus is visible.
- Checked in both themes and at 1000, 1280 and 1920 px.
- A main action is not hidden, moved or left without its label.
- `npm run e2e` passes, including the accessibility check, and `npm run visual` shows only the changes that were
  meant.
- [docs/web.md](docs/web.md) and the screenshots match.
