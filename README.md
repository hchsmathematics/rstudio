# HCHS RStudio

An RStudio-style R environment for Higher Applications of Mathematics, running entirely in the browser with [webR](https://docs.r-wasm.org/webr/latest/).

Live at https://hchsmathematics.github.io/rstudio/

## Using a CSV file

1. **Session > Set Working Directory > Choose Directory…** and pick the folder holding your file.
2. `mydata <- read.csv("excel_data.csv")`
3. `attach(mydata)` … and `detach(mydata)` when finished.

In Chrome and Edge the folder is re-read before each command, so newly saved files appear. Other browsers take a one-off copy.
Nothing is uploaded: files stay on the computer. Files that R writes stay in the browser until downloaded from the Files pane.

## Hosting

GitHub Pages, from the `main` branch, root folder. No build step. `.nojekyll` must stay.

## Licences

`webr/` holds the unmodified webR runtime, including R (GPL). See `webr/LICENSE.md`; sources are at https://github.com/r-wasm/webr.
Not affiliated with Posit; RStudio is their trademark.
