# Colour scheme v3: Grey & Blue

*Status: **instructions only, not applied.** Max chose this scheme on 2026-12-12 to replace the yellow and black brand colours of [ADR-035](DECISIONS.md#adr-035). The platform still uses ADR-035; the live colour values are in [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#21-colour). Applying this scheme needs a new ADR that supersedes ADR-035's colours and a plan Max confirms. The visual proposal it came from is the "lift.md Grey & Blue" design-system page.*

## The idea

- An **industrial steel-grey frame** and a **concrete-grey page** with white cards.
- **One blue** for everything you can act on. There is no second accent colour: the blue is the accent.
- The **dark theme is dark industrial grey, not black.** Only the left navigation bar (and the phone's bottom navigation, its phone version) is fully black.

## Core colours

| Role | Light | Dark |
|---|---|---|
| Page background | `#ECECEA` concrete grey | `#1E2125` industrial grey |
| Cards, tables, forms | `#FFFFFF` | `#272A2F` |
| Menus, dialogs (raised) | `#FFFFFF` | `#30343A` |
| Left navigation bar | `#2B2F36` steel grey | `#000000` black, the only black surface |
| Top bar | `#2B2F36` steel grey | `#272A2F` card grey |
| Buttons, active nav item, avatars, checked controls | `#1F4FB8` Lift Blue, white text | `#3A68D8`, white text |
| Button hover | `#183F94` | `#2F5BC4` |
| Links, focus ring, selected outlines | `#1F4FB8` | `#8EB0FF` |
| Selected row, active filter chip | `#E8EEFB` | `#25324F` |
| Text | `#16181B` | `#EDEDEE` |
| Secondary text, labels | `#53575E` | `#B0B3B9` |
| Hints, placeholders, timestamps | `#62666D` | `#9A9EA5` |
| Dividers, card edges | `#D3D3CF` | `#3A3E45` |
| Input and checkbox outlines | `#83878E` | `#757A82` |
| Table header and stripes | `#F2F2F0` | `#2E3136` |
| Hover on rows | `#E6E6E3` | `#353940` |

## Status colours

Each status has a text colour and a pale background for its badge or banner. Statuses always carry an icon and a label; colour is never the only signal.

| Status | Light text / background | Dark text / background | Used for |
|---|---|---|---|
| Success | `#11764A` / `#E3F4EA` | `#4CC98C` / `#1D3328` | paid, active, done, signed |
| Warning | `#8F5500` / `#FDF1DC` | `#F0B45A` / `#3A2E1A` | due soon, needs attention, reported |
| Danger | `#B81F33` / `#FCE8EA` | `#FF7A86` / `#3D2024` | overdue, errors, rejected |
| Danger button | `#B81F33`, white text (hover `#971A2A`) | `#C4283C`, white text (hover `#A82133`) | destructive actions |
| Info | `#0B6683` / `#E1F2F7` | `#5CC3DE` / `#1B333B` | draft, in progress, uploaded |
| Idle | `#53575E` / `#E6E6E3` | `#9AA3B5` / `#353940` | elevator idle or stopped |

## Charts

Use the series in this fixed order, never cycled, at most five:

| Series | Light | Dark |
|---|---|---|
| 1 | `#1F4FB8` blue | `#6E95F5` |
| 2 | `#0E8A8A` teal | `#2BB3A8` |
| 3 | `#5E86E3` light blue | `#A3BBF2` |
| 4 | `#16181B` ink | `#EDEDEE` |
| 5 | `#83878E` steel grey | `#9A9EA5` |
| Separator between fills | `#FFFFFF` (card colour) | `#272A2F` |
| Grid lines | `#E6E6E3` | `#353940` |

This order passes the dataviz validator's colour-blind check (worst neighbouring pair ΔE 13.2 light, 10.9 dark) and normal-vision check (15.7 and 16.1). Ink, white and grey fail its lightness and chroma checks by design, as the v2 palette did, so every multi-series chart keeps its legend with values and a table view. Don't make dark series 3 lighter: it must stay distinct from series 4.

## Rules

1. **Blue means "you can click this".** Use it for buttons, links, the active nav item, checked controls and focus, not for decoration.
2. **In dark, text-blue and button-blue differ.** Links use `#8EB0FF`; filled buttons use `#3A68D8` with white text.
3. **Always white on blue fills**, in both themes.
4. **Info is teal, not blue,** so an information banner never looks like a button.
5. **Only the left navigation bar is black in dark.** The top bar is card grey, the page is industrial grey.
6. **Inline links are underlined,** so they don't rely on colour alone.
7. **The selected tab** is marked by a 2 px blue line under a semibold label.
8. **Type stays as it is:** Inter for text, Space Grotesk 700 for headings and KPI numbers (Inter 700 in Russian).

## Contrast (WCAG 2.2)

All pairs pass: 4.5:1 for text, 3:1 for control outlines and chart series.

| Pair | Ratio |
|---|---|
| Text / secondary / hint on white | 17.8 / 7.3 / 5.8 |
| Text / secondary / hint on the light page | 15.0 / 6.1 / 4.9 |
| White on light blue button `#1F4FB8` | 7.3 |
| White on dark blue button `#3A68D8` | 5.1 |
| Light-theme link on white / on the page | 7.3 / 6.2 |
| Dark-theme link `#8EB0FF` on cards | 6.7 |
| Nav text `#EDEDEE` on steel / on black | 11.5 / 18.0 |
| Input outline, light / dark | 3.6 / 3.3 |
| White on the danger button, light / dark | 6.4 / 5.7 |

Every status text also passes 4.5:1 on its own badge background and on cards in both themes.

## Applying it later

Token names match `src/ui/theme/tokens.css`, so applying the scheme is mostly a change of values:

1. `src/ui/theme/brand.css`: replace the yellow and black brand values with the blue, steel, ink, black and industrial-grey values above.
2. `src/ui/theme/tokens.css`: set every token to the values above, in both themes.
3. The chrome: the sidebar, top bar and phone navigation already carry the `dark` class. They need their own background colours (steel in light; black for the sidebar and phone navigation, card grey for the top bar, in dark). Set those colours only on the root element, so the nested `dark` class doesn't override them.
4. Tabs: the thick yellow tab bar becomes a 2 px blue line.
5. Favicon: blue square, white mark.
6. Docs in the same PR: a new ADR superseding ADR-035's colours, DESIGN-SYSTEM section 2.1, UI-COMPONENTS (Tabs, Badge, Avatar, SidebarNav) and PROGRESS. Then run the axe checks in both themes.
