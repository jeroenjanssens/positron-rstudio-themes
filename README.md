# RStudio Themes for Positron

Switching from RStudio to [Positron](https://positron.posit.co)? Bring your theme along.

This extension includes all 34 editor themes that ship with RStudio, the 119 themes from [rsthemes](https://www.garrickadenbuie.com/project/rsthemes/) (including the base16 collection), and 26 popular community themes: [rscodeio](https://github.com/anthonynorth/rscodeio), [Mojave Dark](https://github.com/patrickshox/Mojave-Dark-RStudio-Theme), [rscentheme](https://github.com/florale/rscentheme), [Ben Harrap's themes](https://github.com/benharrap/rsthemes), [Synthwave85](https://github.com/jnolis/synthwave85), [One Dark Pro](https://github.com/johnnybarrels/rstudio-one-dark-pro-theme), [Kiss](https://github.com/rileytwo/kiss), and [Pebble-Safe](https://github.com/DesiQuintans/Pebble-safe). It also converts any other RStudio theme (`.rstheme` file), such as the ones you added to RStudio yourself.

Try the themes and the converter online at **https://positron-rstudio-themes.jeroenjanssens.com**.

## Features

- **Every RStudio theme**: all 34 themes that come with RStudio, all 119 from rsthemes, and 26 popular community themes, in Positron's theme picker.
- **Your colors, everywhere**: the theme's own colors, in the editor and also in the console, sidebar, tabs, and the rest of Positron.
- **One command to switch**: *Use My RStudio Theme* reads your RStudio settings and switches Positron to the same theme.
- **More than RStudio can show**: function calls, parameters, rainbow parentheses, and code inside strings like `f"{x}"` and `` `${x}` ``, all in the theme's colors.
- **R, Python, Quarto, and more**: carefully matched for R, Python, SQL, JavaScript, JSON, and YAML, including code chunks in Quarto and R Markdown.
- **Bring your own theme**: convert any `.rstheme` file, from your computer or a URL.

## Usage

Open the Command Palette (<kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>) and run:

- **RStudio Themes: Use My RStudio Theme** to switch to the theme you use in RStudio. The extension reads RStudio's settings on your computer. If the theme isn't one of the included ones, the extension converts it from RStudio's themes folder.
- **RStudio Themes: Browse RStudio Themes...** to preview all included themes. Use the arrow keys to preview, <kbd>Enter</kbd> to keep a theme, and <kbd>Esc</kbd> to go back to the theme you had.
- **RStudio Themes: Convert RStudio Theme...** to convert the themes you added to RStudio, `.rstheme` files, or a `.rstheme` URL (GitHub links work).

You can also right-click a `.rstheme` file in the Explorer and choose **Convert to Positron Theme**.

The included themes are named after where they come from: **RStudio Cobalt**, **rsthemes One Dark**, **rsthemes base16 Ocean**, **rscodeio**, **rscentheme Rose of No Mans Land**, and so on. Type "RStudio", "rsthemes", "rscentheme", or "benharrap" in Positron's color theme picker (**Preferences: Color Theme**) to filter them.

Each converted theme becomes a small extension of its own, called "<theme name> (RStudio theme)". It appears in the color theme picker like any other theme. To remove one, uninstall it from the Extensions view.

## How the conversion works

An `.rstheme` file is CSS for the Ace editor that RStudio uses, plus some rules for RStudio's own UI. The converter keeps RStudio's colors and uses VS Code's richer syntax highlighting to show more of them:

- **Resolves colors the way RStudio does.** It runs a small CSS cascade over the theme's Ace rules for each token type, e.g. brackets are `paren.keyword.operator` in RStudio, so `.ace_keyword.ace_operator` beats `.ace_paren`.
- **Highlights more than RStudio can, with the theme's own colors.** R function calls and `pkg::` are colored like in RStudio's "Highlight R function calls" mode, and commas like operators. Function definitions, calls, parameters, and `self`/`this` in R, Python, JavaScript, and TypeScript get the theme's colors for those (e.g. `.ace_variable.ace_parameter`). If a theme has no color for something, it looks like in RStudio.
- **Turns on semantic highlighting.** Every standard semantic token type (functions, parameters, namespaces, classes, ...) is mapped to the theme's colors, so language servers can add information without introducing foreign colors.
- **Colors bracket pairs** with RStudio's rainbow parentheses: the theme's own (all rsthemes define them), or else RStudio's standard rainbow palette.
- **Handles embedded code like VS Code's own themes.** Code inside JavaScript template literals (`${...}`) and Python f-strings (`{...}`) keeps its colors; the rest of the string, including placeholders like `%s` and format specs like `:.2f`, stays string-colored. JSON keys get RStudio's key color.
- **Highlights Quarto and R Markdown like RStudio.** Code in chunks gets the same colors as in `.R` and `.py` files (Positron marks chunk contents as `meta.embedded.block.r` rather than `source.r`, so every language rule covers both). Headings, bold, italic, inline code, links, lists, and quotes follow RStudio's R Markdown mode, and YAML front matter and `#|` chunk options follow its YAML mode. RStudio's chunk background becomes the Quarto extension's cell background; the extension offers once to turn that on (`"quarto.cells.background.color": "useTheme"`).
- **Maps other languages generically.** Ace's token names come from TextMate, so `.ace_support.ace_function` becomes the scope `support.function`, and so on. This covers C++, HTML, CSS, YAML, and others reasonably well. A few extra mappings cover Markdown and Quarto.
- **Derives the rest of the UI** from the editor colors, as RStudio does. For rsthemes, which style the whole IDE, it uses their pane, toolbar, tab, border, popup, and scrollbar colors. It also sets Positron-specific colors (console, data grid, tooltips, dialogs) that would otherwise clash.
- **Keeps the console colors**: RStudio's 16 ANSI colors (`.xtermColor0`-`15`) become the terminal and console colors.
- **Fills in the rest of the workbench from the theme's palette**, so nothing falls back to VS Code's stock colors: errors, warnings, git and diff colors come from the console's red, yellow, green, and blue (adjusted to be readable on the editor background); icons in the outline and autocomplete get the syntax colors of what they stand for (functions, variables, strings, ...); and inlay hints, code blocks in hovers and help, the minimap, the debugger, and Positron's tab strip and activity bar are covered too. Each theme sets about 320 workbench colors.

Tests tokenize sample R, Python, SQL, JavaScript, JSON, and Quarto with the grammars Positron uses and check every token's color for every included theme.

Known differences: Positron's R grammar scopes commas like other operators, so a theme that styles punctuation separately (iPlastic) can't be followed. In SQL, VS Code's grammar leaves parentheses unscoped, treats words like `name` as keywords, and gives `NULL` the same scope as `ON`. In JavaScript, `from` is a keyword in VS Code's grammar. RStudio's chunk background and indent-guide styles have no equivalent in Positron.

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

The themes come from [RStudio](https://github.com/rstudio/rstudio); from [rsthemes](https://github.com/gadenbuie/rsthemes) by Garrick Aden-Buie, which in turn credits many palette authors; and from [rscodeio](https://github.com/anthonynorth/rscodeio) by Anthony North, [Mojave Dark](https://github.com/patrickshox/Mojave-Dark-RStudio-Theme) by Patrick Botros, [rscentheme](https://github.com/florale/rscentheme), [Ben Harrap](https://github.com/benharrap/rsthemes), [Synthwave85](https://github.com/jnolis/synthwave85) by Jacqueline Nolis, [One Dark Pro](https://github.com/johnnybarrels/rstudio-one-dark-pro-theme), [Kiss](https://github.com/rileytwo/kiss) by Riley Roach, and [Pebble-Safe](https://github.com/DesiQuintans/Pebble-safe) by Desi Quintans. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

RStudio and Positron are trademarks of Posit Software, PBC.
