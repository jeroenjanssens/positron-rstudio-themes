# RStudio Themes for Positron

Switching from RStudio to [Positron](https://positron.posit.co)? Bring your theme along.

This extension includes all 34 editor themes that ship with RStudio and the 119 themes from [rsthemes](https://www.garrickadenbuie.com/project/rsthemes/) (including the base16 collection). It also converts any other RStudio theme (`.rstheme` file), such as the ones you added to RStudio yourself.

Try the themes and the converter online at **https://positron-rstudio-themes.jeroenjanssens.com**.

## Usage

Open the Command Palette (<kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>) and run:

- **RStudio Themes: Use My RStudio Theme** to switch to the theme you use in RStudio. The extension reads RStudio's settings on your computer. If the theme isn't one of the included ones, the extension converts it from RStudio's themes folder.
- **RStudio Themes: Browse RStudio Themes...** to preview all included themes. Use the arrow keys to preview, <kbd>Enter</kbd> to keep a theme, and <kbd>Esc</kbd> to go back to the theme you had.
- **RStudio Themes: Convert RStudio Theme...** to convert the themes you added to RStudio, `.rstheme` files, or a `.rstheme` URL (GitHub links work).

You can also right-click a `.rstheme` file in the Explorer and choose **Convert to Positron Theme**.

The included themes are named after where they come from: **RStudio Cobalt**, **rsthemes One Dark**, **rsthemes base16 Ocean**, and so on. Type "RStudio" or "rsthemes" in Positron's color theme picker (**Preferences: Color Theme**) to filter them.

Each converted theme becomes a small extension of its own, called "<theme name> (RStudio theme)". It appears in the color theme picker like any other theme. To remove one, uninstall it from the Extensions view.

## How the conversion works

An `.rstheme` file is CSS for the Ace editor that RStudio uses, plus some rules for RStudio's own UI. The converter:

- **Resolves syntax colors the way RStudio does.** It runs a small CSS cascade over the Ace rules for the token types RStudio's R tokenizer produces. For example, brackets are `paren.keyword.operator`, so `.ace_keyword.ace_operator` beats `.ace_paren`. The results are mapped to the scopes of Positron's R grammar. Function calls and arguments stay uncolored, as in RStudio's default. `library()`, `return()`, and `function` are colored as keywords. Roxygen tags and parameters are colored like in RStudio. A test tokenizes sample code with Positron's real R grammar and checks every included theme against RStudio's colors.
- **Maps other languages generically.** Ace's token names come from TextMate, so `.ace_support.ace_function` becomes the scope `support.function`, and so on. A few extra mappings cover Markdown and Quarto.
- **Derives the rest of the UI** from the editor colors, as RStudio does. For rsthemes, which style the whole IDE, it uses their pane, toolbar, tab, border, popup, and scrollbar colors. It also sets Positron-specific colors (console, data grid, tooltips, dialogs) that would otherwise clash.
- **Keeps the console colors**: RStudio's 16 ANSI colors (`.xtermColor0`-`15`) become the terminal and console colors.
- **Matches RStudio's brackets**: bracket pair colorization uses the bracket color, unless the theme defines rainbow parentheses.

Known differences: Positron colors commas like operators, and RStudio's chunk background and indent-guide styles have no equivalent in Positron.

## Development

```sh
npm install
npm run build        # themes/, dist/extension.cjs, and site-dist/
npm test
npm run watch:site   # http://localhost:8123
npm run package      # positron-rstudio-themes-<version>.vsix
npm run fetch-themes # update vendor/ from RStudio and rsthemes
```

The converter (`src/core/`) has no dependencies on Node or VS Code. The extension (`src/extension/`), the website (`src/site/`), and the build script (`scripts/build-themes.ts`) all use it.

## Credits

The themes come from [RStudio](https://github.com/rstudio/rstudio) and from [rsthemes](https://github.com/gadenbuie/rsthemes) by Garrick Aden-Buie, which in turn credits many palette authors. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

RStudio and Positron are trademarks of Posit Software, PBC.
