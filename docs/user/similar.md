# Similar fonts

Font Fu can show the fonts of your library that look like a font you choose, closest
first.

## Open it

Select a font and press `S`. You can also:

- click **Similar** on the row (point to the row to see it),
- click **Find similar** on the family page,
- run **Find similar fonts** in the command palette.

**Similar to** opens in place of the font list. Its heading names the font you started
from and says how many fonts were found.

## Read the results

The font you started from is at the top, marked **Reference**. Under it are the fonts
that look like it. Each one shows:

- the preview text in that font,
- how similar it is, in percent,
- why, after **Why:**.

A family shows once, with its closest style. When more of its styles are close, the row
says so, for example **+2 more styles**.

Press `Enter` on a font, or click it, to open its family page. Press `Esc` there to come
back to the similar fonts. If a search or a filter hides the font in the list, its family
page still shows it.

## Go back

Click **Back to library** or press `Esc`. The list is as you left it.

## When nothing is listed

- **Nothing is close enough**: no other font in your library looks enough like this one.
  Weak matches are left out.
- **This font cannot be compared**: Font Fu has no measured drawing of this font to
  compare with.

Icon fonts are compared with icon fonts only.

## Keys

| Key | What it does |
|-----|--------------|
| `S` | Open the similar fonts of the selected font |
| `Up` and `Down` | Go to the previous or next font |
| `Home` and `End` | Go to the first or last font |
| `Enter` | Open the family page of the font |
| `Tab` | Go to the next font, or to the back and close buttons |
| `Esc` | Go back to the library |

On the command line, `fm similar <font>` lists the same fonts.
