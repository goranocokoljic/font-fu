# The family page

Select a font to see its name and state in the line above the list. Press `Enter`
or click the name to open the family page. It shows everything about the family:
styles, axes, characters, features, license, notes and the data for developers.
Press `Esc` to go back. Press `Space` for a quick look without leaving the list.

![The family page of Asap Sharp: a large sample, sliders for weight and width, the named styles, and facts about the family on the right](img/family-page.webp "A family's page.")

## Read a passage

Open the **Text** section of the family page to read a passage at 12, 17 and 24 px.
**Measure** sets the line length and **Leading** sets the space between the lines.
**Paper** and **Ink** change the ground. The passage is your preview text when it has
more than 80 characters. Otherwise it is a stock passage. If the preview preset is
**Paragraph**, a family opens on this section.

## OpenType features

Open the **Features** section of the family page to see the OpenType features of the
font, for example small capitals or oldstyle figures. Turn a feature on or off and
the preview of that font changes. **Reset** sets the features back to the default.
Features that the text engine applies by itself show "applied automatically". The
app keeps your choices for each font until you quit it.

## Every character

Open the **Characters** section to see every character of the font, in groups by Unicode
block (for example Basic Latin or Cyrillic). Choose a block in the list to see only
that block. Type in the search field to find a character: type the character itself
(`Ж`), its code point (`U+0416` or `0416`) or its glyph name (`uni0416`). Click a
character to see its code point, glyph name and glyph id.

The **Characters** section also shows the shapes of the letters. [Match by
letters](letters.md) shows how to find fonts with the same shape.

## Color palettes

Some color fonts have more than one color palette. For such a font, the **Info**
section shows **Color palette** with the colors and the name of each palette. Click a
palette, or use the arrow keys, to choose it. All styles of the family then show in
that palette, in every view mode. Font Fu keeps your choice for the view.

## Notes

Write notes in the **Info** section. **Notes** are for the style that you selected.
**Family notes** are for all styles of the family. Font Fu saves a note when
you leave its field. To delete a note, clear its field. The **Notes** column of the
table shows the family notes. Notes stay when Font Fu reads the folder again.

## Your license

Record your license in the **License** section of the **Info** section. Set the license
type, the number of seats and the purchase date, then click **Save license**. The
license is for all styles of the family. To attach a receipt, choose where Font
Fu keeps its copy and click **Attach receipt…**. **Next to the font** puts the
copy in the `.fontlibrary` folder of the font's folder, so a synced folder carries
it to your team. Font Fu copies the receipt; your file stays where it is. When
you remove or replace a receipt, Font Fu moves its copy to the trash.

### A list of your licenses

To get a list of your licenses for a spreadsheet, open the command palette and
choose **Export license inventory…**, or click **Export license inventory…** on a
collection. Choose where to save the CSV file. The file has one row for each
family: its foundry, styles, formats, your license, the open license and the
embedding permission of the font, its license URL and its folder. From the palette,
the file lists the collection that is open, or all fonts.
