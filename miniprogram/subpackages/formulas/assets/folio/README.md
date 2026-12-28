# Formula folio assets

`curve.svg`, `reader-curve.svg` and `dice.svg` are original geometric drawings for the A2-1a formula folio.
Each curve has one continuous path; `reader-curve.svg` fades the stroke at both ends for the D2 handout. The die has a thin outline and three pips.

The three bookmark variants reuse the geometry of the existing
`miniprogram/assets/icons/mobile-controls/bookmark.svg` from Lucide.
Only stroke width, stroke colour and the selected fill change.
Source and pinned upstream revision are documented in
`miniprogram/assets/icons/mobile-controls/README.md`; the upstream ISC and
inherited Feather MIT notices are retained in `LICENSE` here.

The reader's `book-open.svg`, `chevron-left.svg`, `chevron-right.svg` and
`chevron-down.svg` reuse the same pinned Lucide geometry with the folio ink
colour. The mobile control `expand.svg` now uses Lucide `maximize-2` geometry
to match the diagonal formula-reading affordance.

The recitation front uses the two user-supplied background images, converted
to WebP at their original 756 × 1344 resolution (quality 75, no crop). The lower
quality keeps the soft watercolor and bamboo gradients visually equivalent while
meeting the miniprogram aggregate media source budget:

- `bg-celadon.webp`: R1i 青瓷晕染, from `Gemini_Generated_Image_42a38ad70c21f45f (1).jpeg`.
- `bg-bamboo.webp`: R1g 竹影斜光, from `Gemini_Generated_Image_42a38ad70c21f45f.jpeg`.

`formula-card` selects the front background from the raw study-card type,
falling back to its Chinese label only when the raw type is absent. Unknown
types use celadon. Covers use `aspectFill`; text and controls remain separate.
The answer face uses plain `#FBFDFC` with no cover or header art. These assets
replace the earlier screenshot-derived `recall-paper.jpg`.
