# Changelog

The release notes of each version; the tag's message is the version's section.

## 0.4.4

- Underline, subscript and superscript in a note (`<u>`, `<sub>`, `<sup>`) are exported
  as formatting in Word, PDF, EPUB and HTML, where they came out as raw tags.
- With the first-line indent on, a Chinese paragraph opens two characters in and a
  Japanese one a single character, every paragraph including the first under a
  heading; other languages keep the book's rule.
- A paragraph's direction follows most of its words, not its first letter: a Hebrew
  sentence that opens with an English term is exported right to left.

## 0.4.3

- Passes the directory review again: the last inline style the review flagged in
  PureWrite's engine is gone (PureWrite 8dd74af). The build now lints the engine with
  the review's own rules (eslint-plugin-obsidianmd 0.5.1), so this fails before a
  release rather than after.

## 0.4.2

- Loads again on iPhone and iPad with iOS before 16.4: no regular expression in the
  plugin uses a lookbehind, which those versions cannot read. The build now fails if
  one appears. This is what failed the directory review of 0.4.1.

## 0.4.1

- The description says what the plugin now does: HTML, math equations and Mermaid
  diagrams, beside Word, PDF and EPUB.

## 0.4.0

- Formulas reach Word as real equations, editable in Word: fractions, roots, sub- and
  superscripts, sums and integrals with their limits, accents, and matrices and
  `\left…\right` in brackets that grow with them. In EPUB,
  PDF and HTML they are MathML. A formula KaTeX cannot read stays as its TeX.
- Mermaid diagrams are exported as pictures, drawn by Obsidian's own mermaid at twice
  their size for a sharp print, in Word, PDF, EPUB and HTML. A diagram mermaid cannot
  draw stays as its code.
- A `<details>` block is exported open, under its summary in bold.
- New format: HTML — the note or the folder as one web page, images inside it.
- PureWrite's engine at 1c5c02c: link definitions are left out and links keep their
  URL, and a block of raw HTML is kept as its source.
