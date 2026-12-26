# star — components for the comet playground (`.sbmx`, star-burxt v0.2.0)

A `.sbmx` file is a **document** (BMX markup: Markdown plus `:block:` elements) with an optional
`===bx` section of **Burxt** code. star compiles it to a Burxt component; the playground then builds
that to wasm and shows a live, clickable preview. Everything — slots, handlers, conditions, loops — is
type-checked before the page exists. For Burxt syntax (types, `match`, `allocates`, arrays, strings)
call the `guide` tool with language `burxt`; this page only covers star.

## Playground rules (read first)

- **Preview needs state.** A component only gets an interactive preview if its `===bx` section defines
  **`to_text`** and **`from_text`** (see "Carrying state"). Without them the run succeeds but shows the
  generated Burxt and says *"No interactive preview: this component does not carry its own state"*.
- Only `use "std/<name>.bx";` imports are allowed in `===bx`. **Importing another component
  (`use "./Badge.sbmx";`) is refused** here, so a playground component is always a single file and
  capitalised component blocks (`:Badge:`) are unavailable.
- Use `use "std/string.bx";` and `use "std/json.bx";` in every stateful component (`string_to_int`, the
  `json_*` functions).
- Checking is fast and does not need a sandbox; the preview build runs in a sandbox and can be slow or
  unprovisioned — a check that passes is still a correct component.
- Iterate on the checker's messages: they name the rule and the fix.

## File structure

```text
===bx                       (optional) Burxt: Model, Msg, update, to_text, from_text, helpers
...
===
===style.local              (optional) CSS scoped to this component
...
===
:props: model: Model        (required) what the component is given; first block of the document
:!props:
...document: Markdown, {{ slots }}, :blocks:...
```

Order: `===bx` first, then `===style…` sections, then the document, whose first block is `:props:`.
Each `===…` section ends with a line containing only `===`.

Two modes, chosen by whether a `===bx` section exists — **its presence is the switch**:

| | no `===bx` | with `===bx` |
|---|---|---|
| handler `on:click=…` | an *expression for the next value* of the first prop | a *message*, e.g. `Msg.More` |
| state | the first prop (`Int`, `String`, …) | a `Model` class in the first prop |
| preview in playground | **no** (no `to_text`/`from_text`) | yes, if `to_text` + `from_text` exist |

## Mode 1 — expression handlers (no `===bx`)

`on:click=count + 1` reads "when clicked, `count` becomes `count + 1`". You write what the next value
*is*, not code that mutates. `on:input=name` sets `name` to what was typed. The first prop is the state.

```sbmx
:props: count: Int
:!props:

# Counter

The count is {{ to_string(count) }}.

:button: on:click=count + 1
increment
:!button:

:button: on:click=0
reset
:!button:
```

This checks and generates Burxt, but has no live preview (no state functions). Use it for quick
checks; use Mode 2 for anything interactive.

## Mode 2 — Model / Msg / update

State is **a class**, events are **an enum of messages**, and one **pure `update`** maps
(message, old model) to the new model. `on:click=Msg.More` says what *happened*; `update` decides what
it means. The props line becomes `:props: model: Model`.

Required in `===bx`:

- `class Model { ... }` — the state (fields: `Int`, `String`, `Bool`, `Decimal<N>`, `[T]`, other classes)
- `enum Msg { ... }` — variants may carry data: `Toggle(Int)`, `Typed(String)`
- `pure function update(msg: Msg, m: Model) -> Model` — one `match` arm per variant (exhaustive).
  Add `allocates` after the return type if it builds arrays/strings.
- `to_text` and `from_text` (next section), if you want a preview

A `===bx` section **without `update`** is refused: `STAR-E008`.

## Carrying state: `to_text` / `from_text`

Nothing in Burxt keeps state between two calls, so the page holds the model as **JSON text** and hands it
back on every event. You write the pair:

- `pure function to_text(m: Model) -> String allocates` — Model → JSON text
- `function from_text(text: String) -> Model` — JSON text → Model. Be **total**: every failure path returns
  a default Model (the page starts from `from_text` of an initial `{}`, so defaults matter: this is how the
  initial state is defined).

Exact shape that works (the `json_*` names are from `std/json.bx`; `[Field]` is its field type):

```sbmx
===bx
use "std/string.bx";
use "std/json.bx";

class Model { count: Int }

enum Msg { More, Less }

pure function update(msg: Msg, m: Model) -> Model {
    match msg {
        More => { return Model { count: m.count + 1 }; }
        Less => { return Model { count: m.count - 1 }; }
    }
}

pure function to_text(m: Model) -> String allocates {
    let mutable top: [Field] = [];
    let c: Int = push(top, json_field("count", json_int(m.count)));
    return json_render(json_object(top));
}

function from_text(text: String) -> Model {
    match json_parse(text) {
        Error(e) => { return Model { count: 0 }; }
        Ok(value) => {
            match json_at(value, "count") {
                None => { return Model { count: 0 }; }
                Some(v) => {
                    match json_as_int(v) {
                        None => { return Model { count: 0 }; }
                        Some(n) => { return Model { count: n }; }
                    }
                }
            }
        }
    }
}
===

:props: model: Model
:!props:

# Counted {{ to_string(model.count) }}

:button: on:click=Msg.More
more
:!button:

:button: on:click=Msg.Less
less
:!button:
```

Rules of thumb for the pair:

- `to_text`: build `let mutable f: [Field] = [];`, `let a: Int = push(f, json_field("name", json_int(m.x)));`
  per field (every `push` result must be bound), return `json_render(json_object(f))`.
  Constructors: `json_int`, `json_text`, `json_truth` (Bool), `json_list([Json])`, `json_object([Field])`.
- `from_text`: `json_parse(text)` gives `Ok(value)`/`Error(e)`; `json_at(value, "key")` gives
  `Some(v)`/`None`; unwrap with `json_as_int`, `json_as_text`, `json_as_truth` (each `Some`/`None`).
  Matching a `Json` yourself needs all six arms: `Null`, `Truth(b)`, `Number(n)`, `Text(t)`, `Object(f)`,
  `List(rows)`.
- Nested classes/lists: encode each row as an object in a `[Json]` and `json_list` it (see the todo example).
- Enums in the model can't be compared with `==` (checker: "`==` on the enum … is not available yet … Use
  `match`"). Encode them as Bool/Int/text with a `match`, and decode the same way (see the match example).
- Keep names identical on both sides; a field you forget to read silently resets to its default.

## Props

```text
:props: model: Model
:!props:
```

Always the first block, empty body, a comma-separated `name: Type` list. The first prop is the state.
Types: `String`, `Int`, `Bool`, `Decimal<2>` (money), `[Thing]`, or your `Model`. Without a props block:
`STAR-E003`. A prop may not be named `handler`, `key` or `value` (`STAR-E019` — those are names star gives
every handler).

## Slots: `{{ expr }}`

Any Burxt expression, checked like the rest: `Hello {{ model.name }}`, `{{ to_string(model.count) }}`,
`{{ to_string(len(model.todos)) }} left`. Text goes in as-is; **everything else needs `to_string`**.
A typo is `unknown variable: nmae` / `unknown field: …`. Slots also work inside attribute values:
`:a: href=/posts/{{ to_string(model.id) }}`.

## Blocks

```text
:name: head tokens
body (Markdown, text, more blocks)
:!name:
```

The closer repeats the name (a closer naming the wrong block is refused), so nesting is readable;
indentation is optional and ignored. Blocks on separate lines — put a blank line between sibling blocks.
Short forms:

```text
:p: child={to_string(model.count) + " left"} :!p:       child= is the body, in the head
:button: -> [class=row, on:click=Msg.Save] Save it :!button:   delimited head; body after ] is parsed
```

**Elements** — any HTML element name is a block: `div span p section article header footer nav main
aside form label strong em h1`–`h6 ul ol li table tr td a button input textarea select img pre blockquote …`.
Three kinds:

- **text-level** (hold text only, no headings/lists/quotes/code/blocks inside): `a b button code em h1–h6 i
  label legend mark option q s small span strong sub summary sup textarea title u` — a heading inside a
  `:button:` is `STAR-E005`. (Elements nested inside, like `:span:` in a `:button:`, are allowed.)
- **void** (no body at all): `br hr img input col link meta source …` — a body gives `STAR-E004`
- everything else holds anything.

Not available: `template`, `svg`. Also unavailable here: star's `commands`/`watch` (fetch, timers) — model everything as state + `update`. Unknown block names: `STAR-E001`.

Markdown works in the document, inside and outside blocks: `# Heading`, `**bold**`, `*italic*`, `` `code` ``,
`[link](url)`, `- list`, `1. list`, `> quote`.

**Attributes** go in the head: `class=card id=main`, quoted when they contain spaces:
`class="tag muted"`, `placeholder="What needs doing?"`. A bare name is boolean: `:input: disabled`.
Interpolate with **double** braces: `class={{ row_class(todo.done) }}`. Single braces
(`class={x}`) are only for `child=` and are refused elsewhere (`STAR-E023`). Controlled input:
`:input: value={{ model.draft }} on:input=Msg.Typed(value)`.

## Events: `on:`

`on:click=Msg.Inc`, `on:input=Msg.Typed(value)`, `on:submit=Msg.Save` (on a `:form:`),
`on:keydown=Msg.Pressed(value)`. Wired events: click dblclick contextmenu, pointer*/mouse* (down up move
enter leave over out), keydown keyup, input change submit reset focus blur focusin focusout, dragstart
dragover dragleave drop dragend, touchstart touchmove touchend, wheel scroll, animation*/transition*.
`on:hover` etc. → `STAR-E002` (use `:hover` in CSS, or `mouseenter`/`mouseleave`).

- Every event carries **`value`, always a `String`**: typed text for `input`/`change` (checkbox:
  `"true"`/`"false"`), the key name for `keydown` (`"Enter"`), `"x,y"` for pointer events. Convert with
  `string_to_int(value, 0)`.
- **One `on:` per element**, and it runs to the end of the line: put every other attribute **before** it
  (`STAR-E022` otherwise).
- In Mode 2 the handler must be a message (`Msg.X` or `Msg.X(args)`); the args are checked Burxt
  expressions that may use `value` and `key` and the props.

## `:for:` and `:if:` / `:else:` / `:match:`

```text
:for: todo in model.todos key to_string(todo.id)
...body using todo...
:!for:
```

- `key <expr>` identifies a row across changes; always give a stable one (an id, never the index). It must
  be present if the body has a handler (`STAR-E018`).
- **A button inside a `for` gets its row as `key`, as text.** Write `on:click=Msg.Toggle(string_to_int(key, 0))`.
  **Naming the loop variable in a handler is refused** (`STAR-E007`): `Msg.Toggle(todo.id)` fails, because
  `todo` only exists while drawing. `update` then finds the row by id in the model it is given.
- `:if: len(model.todos) == 0` … `:!if:` — body present only when the Bool expression is true. A `:else:`
  block **immediately** after the `:!if:` (nothing between) is the other branch and takes no condition
  (`STAR-E015`/`STAR-E016`). `key` on an `if` is `STAR-E006`.
- `:match: model.mode` holds only `:case: Variant` / `:case: Variant(x)` blocks, one per enum variant
  (exhaustive; `x` is bound inside). Anything else inside is `STAR-E011`; no cases `STAR-E013`;
  a `case` outside a `match` `STAR-E014`; a `case` without a pattern `STAR-E012`; `match` with no
  subject `STAR-E010`.

## Styling

Put CSS in a `===style.local` section (scoped to this component) or `===style.global` (as written). You
must say which; there is no default. The preview loads it. Use `class=` in the document to hook into it.

```text
===style.local
.row { display: block; margin: 4px 0; }
.done { text-decoration: line-through; color: #888; }
===
```

## Full example: a todo list

Covers a record with a list, a row per item, a button per row (`key`), a controlled input, `:if:`/`:else:`,
a computed class, `===style.local`, and a complete `to_text`/`from_text` for nested data.

```sbmx
===bx
use "std/string.bx";
use "std/json.bx";

class Todo { id: Int, label: String, done: Bool }
class Model { todos: [Todo], draft: String, next_id: Int }

enum Msg { Toggle(Int), Typed(String), Add }

pure function with_toggled(todos: [Todo], id: Int) -> [Todo] allocates {
    let mutable out: [Todo] = [];
    let mutable i: Int = 0;
    while i < len(todos) {
        let t: Todo = todos[i];
        if t.id == id {
            let a: Int = push(out, Todo { id: t.id, label: t.label, done: !t.done });
        } else {
            let b: Int = push(out, t);
        }
        i += 1;
    }
    return out;
}

pure function update(msg: Msg, m: Model) -> Model allocates {
    match msg {
        Toggle(id) => { return Model { todos: with_toggled(m.todos, id), draft: m.draft, next_id: m.next_id }; }
        Typed(text) => { return Model { todos: m.todos, draft: text, next_id: m.next_id }; }
        Add => {
            if len(m.draft) == 0 { return m; }
            let mutable out: [Todo] = [];
            let mutable i: Int = 0;
            while i < len(m.todos) { let k: Int = push(out, m.todos[i]); i += 1; }
            let n: Int = push(out, Todo { id: m.next_id, label: m.draft, done: false });
            return Model { todos: out, draft: "", next_id: m.next_id + 1 };
        }
    }
}

pure function to_text(m: Model) -> String allocates {
    let mutable rows: [Json] = [];
    let mutable i: Int = 0;
    while i < len(m.todos) {
        let mutable f: [Field] = [];
        let a: Int = push(f, json_field("id", json_int(m.todos[i].id)));
        let b: Int = push(f, json_field("label", json_text(m.todos[i].label)));
        let c: Int = push(f, json_field("done", json_truth(m.todos[i].done)));
        let r: Int = push(rows, json_object(f));
        i += 1;
    }
    let mutable top: [Field] = [];
    let d: Int = push(top, json_field("todos", json_list(rows)));
    let e: Int = push(top, json_field("draft", json_text(m.draft)));
    let g: Int = push(top, json_field("next_id", json_int(m.next_id)));
    return json_render(json_object(top));
}

function from_text(text: String) -> Model allocates {
    let mutable out: [Todo] = [];
    let mutable draft: String = "";
    let mutable next_id: Int = 1;
    match json_parse(text) {
        Error(e) => { }
        Ok(value) => {
            match json_at(value, "draft") { None => { } Some(x) => { match json_as_text(x) { None => { } Some(t) => { draft = t; } } } }
            match json_at(value, "next_id") { None => { } Some(x) => { match json_as_int(x) { None => { } Some(n) => { next_id = n; } } } }
            match json_at(value, "todos") {
                None => { }
                Some(list) => {
                    match list {
                        Null => { }
                        Truth(b) => { }
                        Number(n) => { }
                        Text(t) => { }
                        Object(f) => { }
                        List(rows) => {
                            let mutable i: Int = 0;
                            while i < len(rows) {
                                let row: Json = rows[i];
                                let mutable id: Int = 0;
                                let mutable label: String = "";
                                let mutable done: Bool = false;
                                match json_at(row, "id") { None => { } Some(v) => { match json_as_int(v) { None => { } Some(n) => { id = n; } } } }
                                match json_at(row, "label") { None => { } Some(v) => { match json_as_text(v) { None => { } Some(t) => { label = t; } } } }
                                match json_at(row, "done") { None => { } Some(v) => { match json_as_truth(v) { None => { } Some(b) => { done = b; } } } }
                                let k: Int = push(out, Todo { id: id, label: label, done: done });
                                i += 1;
                            }
                        }
                    }
                }
            }
        }
    }
    return Model { todos: out, draft: draft, next_id: next_id };
}

pure function row_class(done: Bool) -> String {
    if done { return "row done"; }
    return "row";
}
===

===style.local
.row { display: block; margin: 4px 0; }
.done { text-decoration: line-through; color: #888; }
===

:props: model: Model
:!props:

# Todos ({{ to_string(len(model.todos)) }})

:if: len(model.todos) == 0
:p: child="Nothing to do yet." :!p:
:!if:

:else:
:ul:
:for: todo in model.todos key to_string(todo.id)
:li:
:button: class={{ row_class(todo.done) }} on:click=Msg.Toggle(string_to_int(key, 0))
{{ todo.label }}
:!button:
:!li:
:!for:
:!ul:
:!else:

:input: value={{ model.draft }} placeholder="What needs doing?" on:input=Msg.Typed(value)
:!input:

:button: on:click=Msg.Add
add
:!button:
```

## Example: `:match:` over an enum

```text
:match: model.mode
:case: Idle
# Idle after {{ to_string(model.runs) }} runs
:!case:
:case: Busy
# Busy
:!case:
:!match:
```

(Fragment for illustration, not a component. Drop a case and the build names the missing variant. To
persist an enum in `to_text`, `match` it into a Bool/Int/text, and `match` back in `from_text`.)

## Errors you will meet

The checker prints `STAR-Exxx at line:col: …` or a plain type message. Each is a refusal with a fix:

| code | cause | fix |
|---|---|---|
| `unknown variable: x` / `unknown field: f` | a slot or handler names something not in props / `Model` | fix spelling; add the field to `Model` / `:props:` |
| `type error: cannot apply `+` to Int and String` | mixed types | convert: `to_string(n)`, `string_to_int(s, 0)` |
| `STAR-E001` | unknown block name (e.g. `:mystery:`), or a component used without importing | use a real HTML element; components can't be imported in the playground |
| `STAR-E002` | `on:hover`, `on:keypress`, `on:mousemove`… not wired | `mouseenter`/`mouseleave`, `keydown`, `pointermove`; hover styling is CSS |
| `STAR-E003` | no `:props:` block | add `:props: model: Model` + `:!props:` as the first block |
| `STAR-E004` | body (or `child=`) on a void element (`input`, `img`, `br`, `hr`) | leave it empty; put text in a `:label:` beside it |
| `STAR-E005` | heading/list/quote/code/block inside a text-level element (`button`, `span`, `label`…) | use plain text inside; move the structure outside |
| `STAR-E006` | `key` on an `:if:` | drop the `key` |
| `STAR-E007` | handler names the `for` variable | use `key`: `Msg.X(string_to_int(key, 0))` |
| `STAR-E008` | `===bx` section but no `update` | add `pure function update(msg: Msg, m: Model) -> Model`, or drop `===bx` |
| `STAR-E009` | attribute value opens a quote and never closes it | close the quote |
| `STAR-E010`–`E014` | `match`: no subject / non-`case` child / no pattern / no cases / `case` outside `match` | `:match: x` containing only `:case: Pattern` blocks |
| `STAR-E015` | `:else:` with a condition | remove it; write a second `:if:` |
| `STAR-E016` | `:else:` not directly after `:!if:` | move it flush against the `if` |
| `STAR-E017` | component call missing a required prop | (components only) |
| `STAR-E018` | `for` with a handler but no `key` | add `key to_string(x.id)` |
| `STAR-E019` | prop named `handler`/`key`/`value` | rename the prop |
| `STAR-E020` | unquoted attribute value contains a space (`placeholder=What now?`) | quote it: `placeholder="What now?"` |
| `STAR-E021` | `child=` plus a body | pick one |
| `STAR-E022` | attribute (or second `on:`) after an `on:` binding | attributes first, one `on:` last |
| `STAR-E023` | `class={x}` single-brace attribute | `class={{ x }}` |
| `STAR-E024` | a quote inside an unquoted value | wrap the whole value in quotes |
| `only the standard library can be imported here` | `use "./X.sbmx";` or other path | only `use "std/<name>.bx";` |
| ``==` on the enum … is not available yet`` | comparing enum values | use `match` |
| `does not handle `X`` (wording may vary) | a `match` (in `update`, `from_text` or a `:match:`) misses a variant | add the arm |
| Burxt errors in `===bx` | ordinary Burxt rules (unbound `push` result, missing `allocates`, …) | see the `burxt` guide |

Examples the checker **refuses** (messages verbatim):

```sbmx-refused
:props: name: String
:!props:

Hello {{ nmae }}
```

```text
unknown variable: nmae
```

A `===bx` without `update`:

```sbmx-refused
===bx
class Model { count: Int }
enum Msg { More }
===

:props: model: Model
:!props:

:button: on:click=Msg.More
more
:!button:
```

```text
STAR-E008: this document has a `===bx` section, so its `on:` handlers are MESSAGES and something has to
turn a message into the next state. Add `pure function update(msg: Msg, m: Model) -> Model`, ...
```

The loop variable in a handler:

```sbmx-refused
===bx
class Row { id: Int }
class Model { rows: [Row] }
enum Msg { Remove(Int) }

pure function update(msg: Msg, m: Model) -> Model {
    match msg {
        Remove(id) => { return m; }
    }
}
===

:props: model: Model
:!props:

:for: row in model.rows key to_string(row.id)
:button: on:click=Msg.Remove(row.id)
remove
:!button:
:!for:
```

```text
STAR-E007: this handler names `row`, which does not exist where handlers run ... Use `key`, which
carries this row's `key` expression as text: `string_to_int(key, 0)` for a number
```

An attribute after the handler:

```sbmx-refused
:props: count: Int
:!props:

:button: on:click=count + 1 class=big
more
:!button:
```

```text
STAR-E022: `on:click` runs to the end of the head, so `class=` after it becomes part of the handler
instead of an attribute. Put every attribute BEFORE the `on:` binding
```

An unquoted value with spaces:

```sbmx-refused
:props: count: Int
:!props:

:input: placeholder=What needs doing? on:input=count
:!input:
```

```text
STAR-E020: `doing?` is not an attribute name. An unquoted value ends at the first space ... put the value
in quotes: `placeholder="What needs doing?"`
```

## Checklist before you submit

1. First block of the document is `:props:`; the first prop is your state (`model: Model`).
2. For a live preview: `===bx` has `Model`, `Msg`, `update`, `to_text`, `from_text`, and imports
   `std/string.bx` + `std/json.bx`.
3. Every `Msg` variant is handled in `update`; every enum variant has a `:case:`.
4. Handlers in a `for` use `key`, and the `for` has a `key`.
5. Attributes come before `on:`; values with spaces are quoted; `{{ }}` (double) inside attributes.
6. Check; read the first error and fix that — later ones are often consequences.
