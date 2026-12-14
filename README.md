# RStudio Themes for Positron <img src="images/logo.png" align="right" height="138" alt="RStudio Themes for Positron logo" />

Switching from RStudio to [Positron](https://positron.posit.co)? Bring your theme along.

![Positron with all 181 themes, one diagonal stripe per theme, from the lightest at the top left to the darkest at the bottom right](images/theme-stripes.png)

This extension includes all 34 editor themes that ship with RStudio, the 119 themes from [rsthemes](https://www.garrickadenbuie.com/project/rsthemes/) (including the base16 collection), and 28 popular community themes: [Catppuccin](https://github.com/catppuccin/rstudio), [rscodeio](https://github.com/anthonynorth/rscodeio), [Mojave Dark](https://github.com/patrickshox/Mojave-Dark-RStudio-Theme), [rscentheme](https://github.com/florale/rscentheme), [Ben Harrap's themes](https://github.com/benharrap/rsthemes), [Synthwave85](https://github.com/jnolis/synthwave85), [One Dark Pro](https://github.com/johnnybarrels/rstudio-one-dark-pro-theme), [Kiss](https://github.com/rileytwo/kiss), and [Pebble-Safe](https://github.com/DesiQuintans/Pebble-safe). It also converts any other RStudio theme (`.rstheme` file), such as the ones you added to RStudio yourself.

The website, **https://positron-rstudio-themes.jeroenjanssens.com**, has [installation instructions](https://positron-rstudio-themes.jeroenjanssens.com/installation.html), a page for every theme, an [Online Converter](https://positron-rstudio-themes.jeroenjanssens.com/converter.html), and a [map of all themes](https://positron-rstudio-themes.jeroenjanssens.com/themes.html) that puts similar themes close together, with filters for contrast, colorfulness, background tint, readable colors, and colorblind-friendliness.

## Features

- **Every RStudio theme**: all 34 themes that come with RStudio, all 119 from rsthemes, and 28 popular community themes, in Positron's theme picker.
- **Your colors, everywhere**: the theme's own colors, in the editor and also in the console, sidebar, tabs, and the rest of Positron.
- **One command to switch**: *Use My RStudio Theme* reads your RStudio settings and switches Positron to the same theme.
- **More than RStudio can show**: function calls, parameters, rainbow parentheses, and code inside strings like `f"{x}"` and `` `${x}` ``, all in the theme's colors.
- **R, Python, Quarto, and more**: carefully matched for R, Python, SQL, JavaScript, JSON, and YAML, including code chunks in Quarto and R Markdown.
- **Bring your own theme**: convert any `.rstheme` file, from your computer or a URL.

## Usage

Open the Command Palette (<kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>) and run:

- **RStudio Themes: Use My RStudio Theme** to switch to the theme you use in RStudio. The extension reads RStudio's settings on your computer. If the theme isn't one of the included ones, the extension converts it from RStudio's themes folder.
- **RStudio Themes: Browse RStudio Themes...** to preview all included themes. Use the arrow keys to preview, <kbd>Enter</kbd> to keep a theme, and <kbd>Esc</kbd> to go back to the theme you had.
- **RStudio Themes: Next RStudio Theme** and **Previous RStudio Theme** to cycle through all included themes, and **Random RStudio Theme** for a surprise. The status bar shows which theme you're on. On macOS, the shortcuts are <kbd>Ctrl</kbd>+<kbd>Option</kbd>+<kbd>Cmd</kbd>+<kbd>]</kbd> (next), <kbd>[</kbd> (previous), and <kbd>R</kbd> (random); on Windows and Linux, assign your own under **Preferences: Open Keyboard Shortcuts**. If Positron follows your system's light/dark mode, they stay with themes of the current kind.
- **RStudio Themes: Convert RStudio Theme...** to convert the themes you added to RStudio, `.rstheme` files, or a `.rstheme` URL (GitHub links work).

You can also right-click a `.rstheme` file in the Explorer and choose **Convert to Positron Theme**.

The included themes are named after where they come from: **RStudio Cobalt**, **rsthemes One Dark**, **rsthemes base16 Ocean**, **Catppuccin Mocha (RStudio)**, **rscodeio**, **rscentheme Rose of No Mans Land**, and so on. Type "RStudio", "rsthemes", "Catppuccin", "rscentheme", or "benharrap" in Positron's color theme picker (**Preferences: Color Theme**) to filter them.

Each converted theme becomes a small extension of its own, called "<theme name> (RStudio theme)". It appears in the color theme picker like any other theme. To remove one, uninstall it from the Extensions view.

## How the conversion works

An `.rstheme` file is CSS for the Ace editor that RStudio uses, plus some rules for RStudio's own UI. The converter keeps RStudio's colors, uses VS Code's richer syntax highlighting to show more of them (function calls, parameters, rainbow parentheses, embedded code, Quarto chunks), and derives about 320 workbench colors from the theme's palette, so nothing falls back to VS Code's stock colors. Tests tokenize sample R, Python, SQL, JavaScript, JSON, and Quarto with the grammars Positron uses and check every token's color for every included theme. See [How It Works](https://positron-rstudio-themes.jeroenjanssens.com/how-it-works.html) for the details and the known differences.

## Development

```sh
npm install
npm run build        # themes/, the Explore map, and dist/extension.cjs
npm test
npm run build:site   # the website, in site/_site/ (needs Quarto)
npm run dev:site     # preview the website, with live reload
npm run package      # positron-rstudio-themes-<version>.vsix
npm run fetch-themes # update vendor/ from RStudio and rsthemes
npm run screenshots  # images/theme-stripes.png (macOS, needs Positron and R)
npm run previews     # compare the website's previews with the real RStudio and Positron
npm run sample       # tokenize the previews' sample with the real RStudio and Positron
```

`npm run screenshots` opens Positron in a fresh, separate profile, takes a screenshot with every theme (`screenshots/`), and combines them into one image with a diagonal stripe per theme, from light to dark. It takes about 6 minutes; leave the window alone while it runs. Use `npm run screenshots:capture -- --only "<label>"` to retake some themes and `npm run screenshots:compose` to rebuild the image (add `-- --layout bands` or `-- --layout tiles` for horizontal bands or a grid).

The website's previews of RStudio and Positron (`src/site/preview/`) are built from measurements of the real apps. `npm run previews` takes screenshots of RStudio, Positron, and the previews with a few themes, in the same state, and puts them side by side in `screenshots/previews/compare/`. It also saves the layout of each real window (every element's position, size, font, and colors) next to the screenshots, to update the previews when RStudio or Positron changes. It needs macOS, RStudio, Positron, and R, and uses separate, throwaway settings for both apps; quit RStudio first, because it allows only one instance.

The previews show a Quarto document, `src/core/sample.qmd`. Each app tokenizes it its own way, so each preview draws its own app's tokens, from `src/core/sample-tokens.json`. `npm run sample` makes that file with the grammars of the installed Positron (and its Quarto extension) and with RStudio itself; run it after changing the sample or updating either app.

The Theme Editor (`site/editor.qmd`, `src/site/editor.ts`) edits a theme in parts (`src/core/edits.ts`): most edits are CSS rules appended to the `.rstheme`, which the converter reads like the theme's own, so everything it derives from them follows. `npm run previews:positron -- --edits edits.json`, `previews:mocks -- --edits edits.json`, and `previews:compose -- --edits edits.json` compare Positron with edited themes installed against the editor's preview.

The converter (`src/core/`) has no dependencies on Node or VS Code. The extension (`src/extension/`), the website's scripts (`src/site/`), and the build script (`scripts/build-themes.ts`) all use it.

The website is a [Quarto](https://quarto.org) website in `site/`. `scripts/prepare-site.js` bundles the scripts from `src/site/` into `site/assets/`, copies the themes into `site/data/`, and generates a page for every theme (`site/themes/`), the theme counts (`site/_variables.yml`), and the tables of commands and collections (`site/_generated/`) from the catalog and `package.json`. All of these are generated, so they aren't in git.

## Acknowledgments

This extension exists thanks to the people who made these themes. Thank you for sharing your work so freely! Every theme is used under its own license; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

- **RStudio's editor themes**, by [Posit](https://posit.co) and the RStudio team. Most are adapted from themes for the [Ace editor](https://ace.c9.io), which in turn build on classics such as Tomorrow by Chris Kempson, Monokai by Wimer Hazenberg, Solarized by Ethan Schoonover, and Dracula by Zeno Rocha.
- **[rsthemes](https://github.com/gadenbuie/rsthemes)**, by [Garrick Aden-Buie](https://www.garrickadenbuie.com), with palettes by many others: [base16](https://github.com/chriskempson/base16) (Chris Kempson and contributors), [Fairyfloss](https://github.com/sailorhg/fairyfloss) (Amy Wibowo), [Flat White](https://github.com/biletskyy/flatwhite-syntax) (Dmitry Biletskyy), [Nord](https://github.com/arcticicestudio/nord) (Sven Greb), [Oceanic Plus](https://github.com/marcoms/oceanic-plus) (Marco Scannadinari), One Dark and One Light (the Atom team), [Solarized](https://ethanschoonover.com/solarized) (Ethan Schoonover), [Horizon](https://horizontheme.netlify.app) (Jonathan Olaleye), [a11y-syntax-highlighting](https://github.com/ericwbailey/a11y-syntax-highlighting) (Eric Bailey), [Night Owl](https://github.com/sdras/night-owl-vscode-theme) (Sarah Drasner; first brought to RStudio by [Mara Averick](https://github.com/batpigandme/night-owlish)), [Material](https://material-theme.com) (contributed by Zac de Lusignan), [Serendipity](https://wvsc.dev) (wickedtemplates), [Embark](https://github.com/embark-theme) (Eric Hunt), [Everforest](https://github.com/sainnhe/everforest) (sainnhe), [Rosé Pine](https://rosepinetheme.com) (the Rosé Pine team), Elm, and Yule RStudio (Garrick Aden-Buie).
- **[Catppuccin](https://github.com/catppuccin/rstudio)**, by the Catppuccin team.
- **[rscodeio](https://github.com/anthonynorth/rscodeio)**, by Anthony North, with Miles McBain.
- **[Mojave Dark](https://github.com/patrickshox/Mojave-Dark-RStudio-Theme)**, by Patrick Botros.
- **[rscentheme](https://github.com/florale/rscentheme)**, by Flora Le.
- **[Corymbia, Ghost Gum, Knitted, Noodle, and Rosalie](https://github.com/benharrap/rsthemes)**, by Ben Harrap.
- **[Synthwave85](https://github.com/jnolis/synthwave85)**, by Jacqueline Nolis.
- **[One Dark Pro](https://github.com/johnnybarrels/rstudio-one-dark-pro-theme)** for RStudio, by johnnybarrels.
- **[Kiss](https://github.com/rileytwo/kiss)**, by Riley Roach.
- **[Pebble-Safe](https://github.com/DesiQuintans/Pebble-safe)**, by Desi Quintans.

Thanks also to:

- [Isabella Velásquez](https://ivelasq.rbind.io), for her inspiring blog post [about bringing Tomorrow Night Bright to Positron](https://ivelasq.rbind.io/blog/positron-theme/). It showed how much the colors around the editor matter, pointed to RStudio's own rainbow parentheses, and made a strong case for restraint in syntax highlighting. Thanks also to Gustavo Velásquez, with whom she made the Tomorrow Night Bright (R Classic) theme.
- Max Alletsee, whose [collection of RStudio themes](https://github.com/max-alletsee/rstudio-themes) helped find the community themes.
- The Positron and Quarto teams, whose syntax grammars the tests check every theme against, and the makers of [vscode-textmate](https://github.com/microsoft/vscode-textmate), [umap-js](https://github.com/PAIR-code/umap-js), [fflate](https://github.com/101arrowz/fflate), [esbuild](https://esbuild.github.io), and [Vitest](https://vitest.dev).

RStudio and Positron are trademarks of Posit Software, PBC.
