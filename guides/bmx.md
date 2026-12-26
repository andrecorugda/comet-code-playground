# BMX — the markup language, as the playground runs it (BMX 0.12.1)

BMX is a Markdown-like document language with `{{ slots }}` that render values. A **run renders the
document to HTML**: `<article class="bmx">…</article>`. The playground gives you three inputs: the
document (`source`), optional **bindings** (a JSON object giving each slot its value), and the
workspace's uploaded assets.

BMX is **strict where Markdown is forgiving**: one spelling per construct, and anything malformed is an
**error with a code**, never literal text. So: write plain, regular documents, check, read the code, fix.

Check with no bindings first (structure only), then run with bindings.

## What exists (and what does not)

| Have | Don't have in the playground |
|---|---|
| headings `#`…`######`, paragraphs | tables (a `\| a \|` table renders as one paragraph of text) |
| `*emphasis*`, `**strong**`, `` `code` `` | horizontal rules (`---` renders as the text `---`) |
| `-` bullets, `1.` numbered lists | nested lists or quotes (BMX-E012) |
| `>` quotes | `*`/`+` bullets, `_em_`, `__strong__`, underlined headings |
| ``` fenced code blocks | an image syntax — see Images |
| `[text](target)` links | raw HTML (it is escaped, shown as text) |
| `{{ slot }}` values | `:name:` blocks / `::inline::` blocks (BMX-R003, below) |
| `<!-- comment -->` whole lines | slots inside link targets (BMX-E005) |

## Headings

```bmx
# Title
## Section
###### Smallest
```

One to six `#`, then **exactly one space**. `#Title` is BMX-E011; seven `#` is BMX-E011; an empty heading
is BMX-E011. Trailing `#` are content. Headings may hold inline markup and slots. Skipping a level
(`#` then `###`) is only a warning (BMX-W001) and the playground checker does not report it, but keep
the outline clean.

## Paragraphs and line breaks

A **blank line** is the only block separator. Consecutive non-blank lines form one paragraph (joined with
a newline). Trailing spaces are stripped; there is no two-space line break.

```bmx
First paragraph,
still the first paragraph.

Second paragraph.
```

## Emphasis, code, strong

```bmx
*emphasis*, **strong**, and `inline code`.
```

- Each marker must **close on the same line**. `*oops` is BMX-E002; an unclosed backtick is BMX-E020.
- Use `*` and `**` only. `_x_` and `__x__` are not markup — they render literally.
- **Do not nest** `*` and `**` inside each other (`*a **b** c*` renders as three adjacent `<em>`s, and
  `**a *b** c*` is BMX-E002). Put them side by side instead.
- Code spans are literal: a `{{ x }}` inside backticks is two braces, not a slot.

## Lists

```bmx
- first
- second

1. step one
2. step two
```

- `-` is the only bullet. Ordered items start `1. ` (any number; the browser numbers them, the digits are
  dropped from the output).
- **No nesting.** An indented `- `, `1. ` or `> ` is BMX-E012. Flatten the list, or split it into several
  lists with a heading or sentence between.
- A blank line between items starts a new `<ul>`.
- An item is one line. Do not wrap it onto an indented second line; write a shorter item.

## Quotes

```bmx
> A quotation
> over two lines
```

One `<blockquote>`; the `> ` lines join. No nesting.

## Code blocks

````bmx
Run it like this:

```text
burxt check main.bx
```
````

- Exactly three backticks; a word after the opening fence becomes `class="language-…"` (`text`, `burxt`,
  `json`, `bmx` …). There is no indented code block.
- The content is **never parsed**: `{{ name }}`, `*`, `[` are all literal inside.
- An unclosed fence is BMX-E003 (Markdown would silently swallow the rest of the page).
- To show a code fence inside a code block, you cannot — keep examples to one level.

## Links

```bmx
Read the [documentation](https://burxt-lang.org), mail [us](mailto:team@example.com),
or go to [the top](/#top).
```

- Target runs to the first `)` and **may not contain one**. Allowed schemes: `http`, `https`, `mailto`,
  and relative targets (`/path`, `page.html`, `#anchor`). Anything else (`javascript:`, `data:`, `ftp:`)
  is **BMX-R001**.
- `[text]` not followed by `(` is BMX-E004; so is a missing `)`. A literal `[` in prose must be written
  `\[`.
- A slot **in the text** is fine (`[{{ name }}](https://x.org)`); a slot **in the target** is BMX-E005.
  If you need a computed URL, there is no way to do it in the playground — write the URL out.
- `[text]()` (empty target) renders `href=""` and is only a warning the checker does not show. Don't.

## Images

**BMX 0.12 has no image construct.** `![logo](logo.png)` is *not* an image: it renders a literal `!`
followed by a link: `<p>!<a href="logo.png">logo</a></p>`. In the playground a bare asset name used as a
link target (`href="logo.png"`) is rewritten to the visitor's uploaded asset URL, so you can **link to an
uploaded file** — that is the whole feature:

```bmx
# Brand kit

Download the [logo](logo.png) or the [spec sheet](spec.pdf).
```

Do not promise the reader an inline picture. If a page needs one, say so and link the asset.

## Escaping

A backslash makes the next character literal. It works before exactly five characters:
`` ` ``, `*`, `[`, `{`, and `\`. A backslash before anything else is **BMX-E021**.

```bmx
Literal \*stars\*, \[brackets], \{{ braces }}, a \\ backslash and a \`tick.
```

Renders: `Literal *stars*, [brackets], {{ braces }}, a \ backslash and a `tick.` A plain `<`, `>` or `&`
needs no escape — all text is HTML-escaped on output (`<b>` shows as the characters `<b>`).

To show a literal `{{ x }}` in prose, escape the first brace as above or use a code span or fence.

## Comments

A comment is a **whole line** starting `<!--`; it may span lines but needs its `-->`. It is not rendered.

```bmx
<!-- Draft: check the figures before publishing. -->
# Report

Body text.
```

`Total: 5 <!-- note -->` (comment mid-line) is BMX-E007 — move it to its own line or put it in a code
span. A comment with no `-->` is BMX-E006.

## Slots: `{{ name }}`

```bmx
# Hello {{ name }}

Your balance is {{ balance }} and verified is {{ verified }}.
```

- `{{`, an expression, `}}` — on one line. Spaces inside are trimmed (`{{name}}` = `{{ name }}`).
- **The binding is looked up by the expression's exact text**, case-sensitive. `{{ user.name }}` needs the
  key `"user.name"` — a flat key containing a dot, not a nested object.
- The value is **always HTML-escaped**. There is no raw form. A value like `**x**` or `<b>` appears as
  those characters; Markdown inside a value is not interpreted.
- Slots work in paragraphs, headings, list items, quotes, strong/emphasis, and link *text*. They do not
  work in link targets (E005), and inside code spans/fences they are literal text.
- The checker with **no bindings** only checks structure, so the document above is "clean". Running it
  with no bindings fails with BMX-R002. Always supply the bindings for a run.

### Supplying bindings (the playground `bindings` JSON)

A JSON object whose values are strings, numbers, booleans or null:

```json
{ "name": "Ada", "balance": 12.50, "verified": true }
```

Rendered: `Hello Ada` / `Your balance is 12.50 and verified is true.` Numbers print as you wrote them
(`1e3` stays `1e3`, `12.50` stays `12.50`); `true`/`false` print as words; **`null` prints as an empty
string**. Keys that no slot uses are ignored.

An **object or a list** as a value is refused: the diagnostic reads
`the value for `name` is a list, and a slot holds one value`. Flatten it: use `"user.name": "Ada"`, or
write list items into the document yourself. Bindings that are not valid JSON are refused with
`the values are not JSON: …`.

**No loops, no conditions.** There is no `{{#each}}` or `{{ if }}`. A repeated list is repeated by
writing it out; to vary content, generate a different document.

## Blocks (`:name:`) — not usable here

BMX has a block syntax (`:card:` … `:!card:`, and inline `::key["Ctrl"]::`) that a *host* gives meaning
to (loops, components). **This playground's renderer declares no blocks**, so any block is refused:

```bmx-refused
:card: title="Pricing"
  Content.
:!card:
```

```text
BMX-R003: this renderer declares no blocks, and `card` is one. Compile the document instead.
```

Fix: delete the block and write the content as ordinary headings, paragraphs and lists. (The block errors
below — E030–E038 — only matter if you wrote one anyway; the real fix is still to remove it.)

## Errors you will meet

The checker stops at the **first** error, so fix, re-check, repeat. Each diagnostic starts with its code and
carries a line and column. `E…` = structural (the parser), `R…` = render-time (the renderer / bindings).

### BMX-E001 — unterminated slot

```bmx-refused
Hello {{ name
```

A `{{` with no `}}` on the same line. Close it, or escape the brace (`\{{`) if you meant it literally.

### BMX-E002 — unterminated emphasis or strong

```bmx-refused
This *never closes
```

Markdown would print the stars; BMX tells you. Close it on the same line, or escape the star (`\*`). A
line that starts `* item` is also E002 — bullets are `- `.

### BMX-E003 — unterminated code fence

```bmx-refused
Example:

```text
no closing fence
```

Add the closing ```` ``` ```` line.

### BMX-E004 — unterminated link, or `[text]` with no `(target)`

```bmx-refused
See [the docs](https://example.com
```

Close the `)`. For a literal bracket in prose, escape it: `\[like this]`. A target cannot contain `)`.

### BMX-E005 — a slot in a link target

```bmx-refused
[Home]({{ url }})
```

Targets are opaque; write the URL out. (A slot in the link *text* is fine.)

### BMX-E006 — comment with no `-->`

```bmx-refused
<!-- never closed
Hello
```

### BMX-E007 — a comment in the middle of a line

```bmx-refused
Total: 5 <!-- fix this -->
```

Put the comment on its own line, or write it in a code span.

### BMX-E010 — a tab in leading whitespace

A tab character in the indentation of a line that starts a block (`<TAB>text`). Use spaces, or no indentation at all.

### BMX-E011 — malformed heading

```bmx-refused
#Title
```

Exactly one space after one to six `#`, and some text after it.

### BMX-E012 — list or quote nesting

```bmx-refused
- one
  - nested
```

Put every `- ` in column 1; flatten the list.

### BMX-E020 — unterminated code span

```bmx-refused
Use the `check command
```

Close the backtick on the same line, or escape it (`` \` ``).

### BMX-E021 — invalid escape

```bmx-refused
a \q b
```

Only `` ` ``, `*`, `[`, `{` and `\` may follow a backslash. For a literal backslash write `\\`.

### BMX-E022 — empty slot

```bmx-refused
Hello {{ }}
```

Name the value, or remove the braces.

### BMX-E030 … E038 — block errors

Only produced by documents that use `:name:` blocks (which you should not): E030 block name is not a
name (`:9lives:`), E031 block never closed, E032 `:!name:` closer with nothing open, E033 two `#id`s on one
block, E034 unterminated `::inline[…]::`, E035 closer names the wrong block, E036 old `:::` fence syntax,
E037 `-> [head` without `]`, E038 text after `]` on a line that does not close. Fix: remove the blocks.
Example E031:

```bmx-refused
:card:
Body with no closer.
```

### BMX-R001 — disallowed link scheme

```bmx-refused
[click me](javascript:alert)
```

Only `http`, `https`, `mailto`, or a relative target. Message:
`BMX-R001: refused a link target whose scheme is not http, https or mailto: javascript:alert`.

### BMX-R002 — a slot with no binding

Raised **only when bindings are given** (the check with none is structure-only; a *run* with none fails).
For the document `Hello {{ name }} from {{ city }}.` with these bindings:

```json
{ "name": "Ada" }
```

the answer is `BMX-R002: no binding for slot `city` — add "city": … to the values`, with the position of the
slot. It is an error, never an empty string. Fix: add the key (spelled exactly as in the slot, including
case and dots), or delete the slot. Use `null` to deliberately print nothing.

### BMX-R003 — a block the renderer does not declare

See "Blocks" above. Remove the block.

### Binding errors (no code)

`the value for `x` is a list` / `… is an object` — flatten (see Slots). `the values are not JSON: …` —
fix the JSON (double quotes, no trailing commas, no comments).

## Working method for an agent

1. Write plain Markdown-ish text with the constructs above, one blank line between blocks.
2. Every dynamic value is a flat `{{ key }}`; collect the keys, build one flat JSON object.
3. `check` with no bindings (structure), then `check` with the bindings (R002), then `run` to get the HTML.
4. On an error: read the **code**, find it in the list above, apply the fix, re-check. Don't guess.

## A complete, correct document

```bmx
<!-- Order confirmation -->
# Order for {{ customer }}

Thanks, **{{ customer }}**. Your order number is {{ order }}.

## What happens next

1. We pack the order.
2. We ship it, and mail a tracking link to {{ email }}.

> Questions? Read the [help page](https://example.com/help) or write to [support](mailto:help@example.com).

- Total: {{ total }}
- Paid: {{ paid }}
```

Bindings that make it render:

```json
{ "customer": "Ada", "order": "A-1042", "email": "ada@example.com", "total": 42.5, "paid": true }
```
