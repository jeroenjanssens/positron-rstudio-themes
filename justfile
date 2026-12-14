# The previews' sample, as the previews have it: analysis.qmd in a folder of its own
sample_dir := "/tmp/positron-rstudio-themes-sample"
sample := sample_dir / "analysis.qmd"

# Preview the website, with live reload
preview:
    npm run dev:site

# Open the previews' sample (src/core/sample.qmd) as analysis.qmd in RStudio
rstudio: _sample
    open -a RStudio "{{sample}}"

# Open the previews' sample (src/core/sample.qmd) as analysis.qmd in Positron,
# with this extension as built from the repo (in an Extension Development Host
# window: nothing gets installed)
positron: _sample
    npm run build
    /Applications/Positron.app/Contents/Resources/app/bin/code --extensionDevelopmentPath="{{justfile_directory()}}" "{{sample_dir}}" "{{sample}}"

# A fresh copy of the sample, so that editing it doesn't change the one in the repo
_sample:
    mkdir -p "{{sample_dir}}"
    cp src/core/sample.qmd "{{sample}}"
