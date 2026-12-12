# Collections and tags

This page shows how to put fonts into collections, how to tag them, and how to make a
collection that fills itself.

## Drag fonts onto a collection, a tag or the Studio

Select fonts, then drag one of them. A small tag follows beside the pointer. It
shows "Aa" in the font and the font's name. When you drag more than one font, it
also shows how many. The fonts you drag stay in the list, faded. Drop them on:

- a collection in the sidebar. The collection shows its count now and after
  the drop, for example **31 → 34**.
- a tag in the sidebar. The tag also shows its count now and after the drop.
- **Studio** in the selection bar. The Studio opens with the fonts.

The tag tells you what the drop will do, for example **Add to Editorial**. When
the fonts are already there, it says **Already in Editorial** and the drop
changes nothing. You cannot drop fonts on a smart collection, because it fills
itself from its rules: the tag says **Fills itself**. Over the sidebar, the tag
stays beside it, so you can read every row. Press `Esc` to stop a drag; nothing changes. To do the same with the
keyboard, use **Collection** and **Tag** in the selection bar.

## Filter by tag from the sidebar

Click a tag under **Tags** in the sidebar. The list shows only the fonts with
that tag, and the tag looks pressed. Click it again to remove the filter. Click
more tags to show only the fonts that have all of them. This is the same filter
as **Tag** in **Filters**: a chip above the list shows each tag, and when you
remove the chip, the tag in the sidebar is no longer pressed. The filter stays
when you open a collection, a library view such as **Favorites**, or a foundry.
A drop of fonts on a tag only tags them; it does not change the filter.

With the keyboard, press `Tab` or the arrow keys to go from tag to tag, and
press `Space` or `Enter` to turn the filter on or off.

## Give a collection a colour

Open the **More actions** menu of a collection in the sidebar and click one of
the eight colours. A dot of this colour shows before the name of the collection.
When you open the collection, the strip of its fonts above the list has this
colour too. To remove the colour, click the same colour again.

## Make a smart collection

A smart collection fills itself from rules. Point at the heading and click the **New smart collection** icon in the
**Collections** group of the sidebar, or choose **New smart collection** in the
command palette. Give the collection a name. Then make the rules:

1. In each rule, choose what the rule tests (for example **Class**, **Weight**,
   **Supports language** or **Tag**). Then choose its value. The values come from
   your library.
2. Choose **all of** to keep fonts that match every rule, or **any of** to keep fonts
   that match one rule.
3. Click **Add group** to put rules in a group with its own **all of** or **any of**.
   For example: Class is Sans serif, and a group of **any of** with Cyrillic and
   Greek.

The editor shows how many families match while you work. Click **Save**. When a rule
cannot be saved (for example, a group with no rules, or a lowest weight above the
highest weight), the editor tells you why and saves nothing. To change the rules
later, click **Edit rules** on the smart collection. All controls work from the
keyboard: `Tab` moves between them, `Enter` adds or removes a rule, `Esc` closes the
editor.
