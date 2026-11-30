# Voice language modes

The selector chooses a transcript parser. It does not change the app's English interface or set Wispr's input language. Set the proposed language separately in the installed Wispr app. Use **Hinglish** for the primary demo. For mixed modes other than Hinglish, use the corresponding regional language setting and review the returned transcript. The setting names are suggestions and have not been live-tested.

<!-- language-readiness:start -->
| Mode | Readiness | Fixtures | Authored |
| --- | --- | ---: | --- |
| English | Experimental | 16 | true |
| Hindi | Experimental | 16 | true |
| Hinglish | Experimental | 16 | true |
| Kanglish | Experimental | 16 | true |
| Kannada | Experimental | 16 | true |
| Manglish | Experimental | 16 | true |
| Malayalam | Experimental | 16 | true |
| Tamil | Experimental | 16 | true |
| Tanglish | Experimental | 16 | true |
| Telugu | Experimental | 16 | true |
| Tenglish | Experimental | 16 | true |
<!-- language-readiness:end -->

Each regional pack includes a starter dictionary with native and Romanized forms, Indian digit normalization, English units and brand names, and machine-drafted native aliases for the illustrative catalog. Vocabulary and templates are limited. The compiler uses longest full-word matches and preserves decimals and clause boundaries so punctuation cannot silently change a count. Unknown phrases require clarification. Reorder phrases refer only to a confirmed order from the selected wholesaler. If multiple eligible orders exist, select one before continuing.

All 11 modes use the same order, strength, packing, and receipt preview endpoints. The same selector requests the matching base speech locale from the browser microphone, including Malayalam, Tamil, and Telugu. Mixed modes use their regional base locale, and recognition depends on the browser. The optional in-app Wispr API requests English, Hindi, or Kannada when available and uses auto-detect for Malayalam, Tamil, and Telugu. The manual desktop or pasted path can use any transcript mode. Read-aloud remains hidden unless a pack is marked tested for it.

Run the evaluation from the repository root:

```sh
npm --prefix procurement run voice:eval
npm --prefix procurement run voice:eval -- tests/wispr-transcript-variants.json
```

The second argument is relative to `procurement/`. Add only actual transcripts to the empty JSON object, keyed by fixture ID such as `hinglish-4`. The original 40 fixtures still use keys 1 through 40. The evaluator reports wording differences in supplied transcripts separately from extraction errors. There are no recorded transcripts bundled with the app.

Use [the fluent-speaker checklist](LANGUAGE_VERIFICATION.md) for human review. If vocabulary or fixtures change, regenerate the checklist from the root with `node procurement/scripts/language-checklist.js`. Human sign-off belongs in the reviewer notes before a pack flag is changed.
