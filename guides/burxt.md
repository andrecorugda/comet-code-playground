# Burxt — reference for writing programs in the playground

Burxt is a small, strict, statically typed language (compiler 1.10.0). Its compiler **refuses** whole classes of
mistakes (silent rounding of money, unhandled enum cases, missing effect declarations, writing to immutable
things). Syntax resembles Rust/TypeScript only superficially: **do not guess — use the forms below.**
Expect to iterate: the checker's error messages are written as advice and name the fix.

## Playground limits

- Imports: `use "std/<name>.bx";` for the standard library and, in a project of several files, a path to one of your own files, read from the importing file's folder: `use "../ports/store.bx";`. Nothing else is read. `use` lines go first, before any other code.
- The program runs in a sandbox: **no network**, read-only filesystem (except where stated), **10 s time limit**.
- Uploaded images are readable read-only at `/work/assets/<name>` (use `file_read_bytes`, see "Files and input").
- Modules available: exactly those listed in "Standard library" below. There is no `png.bx`.

## Program shape

A file is a program: **top-level statements run in order**. There is no `main` (the name is reserved).
Functions and classes can be declared anywhere in the file, before or after use.

```burxt
let name: String = "world";
print("hello, " + name + "!");
```

- Comments: `//` to end of line only (no block comments).
- Statements end with `;`. Blocks use `{ }`. No `new`, no `null`, no floats, no exceptions, no closures,
  no inheritance, no operator overloading, no shadowing (a second `let x` in scope is an error).
- **Every function returns a value** (`-> T` is mandatory). A function with nothing to return conventionally
  returns `Int` (`return 0;`). A call may be used as a statement and its result ignored.
- `print(x)` writes one value and a newline. It accepts `Int`, `Bool`, `String`, `Decimal<N>` — not classes,
  enums, arrays or `Option`. `print_error(x)` writes to stderr.
- Builtin names (`print len push substring to_string read_file write_file hash exit old result main` …) cannot be redefined.

## Bindings

`let` is immutable; `let mutable` can be reassigned. Types are written at boundaries (parameters, returns,
fields); a `let` may infer from an obvious right-hand side.

```burxt
let count = 0;                    // Int
let mutable total: Int = 0;
total += 5;                       // also -=  *=
total = total * 2;
const LIMIT: Int = 100;           // top level only; usable inside functions
function over(n: Int) -> Bool { return n > LIMIT; }
print(total);
print(over(101));
```

A top-level `let` is NOT visible inside a function body (`unknown variable`): use `const` (a literal; `Int`
consts may be computed from earlier consts) or pass a parameter.

## Types at a glance

| Type | Notes |
|---|---|
| `Int` | signed 64-bit; **traps on overflow** (`arithmetic overflow` runtime error). Literals `42`, `0xFF`. |
| `Decimal<N>` | exact decimal with N places (N ≤ 18). Money. See next section. |
| `Bool` | `true` / `false`; `&&` `||` `!`. No truthiness: `if 1` is an error. |
| `String` | immutable bytes (UTF-8). `len` counts **bytes**. |
| `[T]` | growable array. `[T; 3]` fixed length. |
| `(A, B)` | tuple; read with `.0`, `.1`. |
| `Option<T>`, `Result<T, E>` | from `std/option.bx`, `std/result.bx` (must be imported). |

**There is no float type.** `1.5` is a `Decimal`, never a double. There is no `Int / Int` operator and no `%`.

## Int arithmetic: division must say how it rounds

`+ - *` work on `Int`. `a / b` on two Ints is **refused**; use the named functions (division by zero stops
the program). `remainder` takes the sign of the LEFT operand, like C's `%`.

```burxt
print(divide_floor(-7, 2));        // -4  (toward negative infinity)
print(divide_toward_zero(-7, 2));  // -3  (what C does)
print(remainder(-7, 2));           // -1
print(7 - 2 * 3);                  // 1   (usual precedence)
```

```burxt-refused
print(7 / 2);
```
```text
error: `/` on two Ints would have to round, and one operator cannot say which way: -7 divided by 2 is -3 rounding toward zero and -4 rounding down. Say which you mean — `divide_floor(a, b)`, `divide_toward_zero(a, b)`, or `remainder(a, b)` for the remainder.
```

Bit operations are functions: `bit_and bit_or bit_xor bit_not shift_left shift_right_zeros shift_right_sign`.
`std/math.bx`: `math_min math_max math_clamp math_abs math_pow math_gcd math_isqrt`, checked/saturating ops.

## Decimal and money

A `Decimal<N>` is an integer plus a scale N **in the type**. `Decimal<2>` and `Decimal<4>` are different types.

| You write | Type | Meaning |
|---|---|---|
| `19.99` or `$19.99` | `Decimal<2>` | `$` is decoration, not a currency |
| `-$3.50` | `Decimal<2>` | negation is a prefix on the whole literal |
| `8.25%` | `Decimal<4>` | exactly 0.0825 (a percent literal needs 2 more places than written) |
| `5` | `Int` | **not** a Decimal. `let a: Decimal<2> = 5;` is an error; write `5.00` |

A literal takes the scale of its context when nothing is lost; a literal with too many places is refused.

Rules (all enforced by the compiler):

1. `+ - ` and comparisons need **equal scales**. Scales are never converted silently.
2. `Decimal * Int` is exact and keeps the scale. `Decimal<A> * Decimal<B>` is exact with scale A+B.
3. Landing a product on fewer places means rounding, so **the binding must say how**:
   `Decimal<2, RoundHalfEven>` (banker's rounding, the usual choice) or `Decimal<2, RoundHalfUp>`.
   Or keep every digit by binding to the exact scale (`Decimal<6>`), or leave the type off (`let x = p * r;`).
4. **Division always needs a rounding contract on the dividend's type**, even when scales match.
5. A rounding contract may be added where a value has none (`Decimal<2>` → `Decimal<2, RoundHalfEven>`), and
   it travels through signatures: narrow once, as late as you can.
6. No Decimal↔Int cast. Pennies as `Int`: `decimal2_cents(x)`; back: `decimal2_from_cents(n)` (`std/decimal.bx`).
   Int count × money works directly: `$10.00 * n`.

```burxt
let price: Decimal<2> = $19.99;
let quantity: Int = 3;
let subtotal: Decimal<2> = price * quantity;                  // exact: 59.97
let rate: Decimal<4> = 8.25%;
let tax: Decimal<2, RoundHalfEven> = subtotal * rate;         // exact 4.947525, rounded to 4.95
let total: Decimal<2, RoundHalfEven> = subtotal + tax;
print(subtotal);
print(tax);
print(total);
let exact: Decimal<6> = price * rate;                         // keep every digit: 1.649175
print(exact);
let pool: Decimal<2, RoundHalfEven> = $100.00;
let third: Decimal<2, RoundHalfEven> = pool / 3;              // division: contract on the dividend
print(third);
```

Output: `59.97`, `4.95`, `64.92`, `1.649175`, `33.33`.

`"total: {total}"` and `to_string(total)` print the same digits as `print`.

```burxt
use "std/decimal.bx";
// money_split: parts always sum to the total exactly (largest remainder)
let parts: [Decimal<2>] = money_split($100.00, 3);
for p in parts {
    print(p);
}
print(decimal2_cents($12.34));                 // 1234
print(decimal2_percent_of($80.00, 12.5%));     // rate is a FRACTION: write 12.5%, not 12.5
```

Also in `std/decimal.bx`: `decimal2_from_cents`, `decimal2_abs`, `decimal2_sign`, `decimal2_round_to`, `decimal4_*`,
`decimal6_*`, `decimal7_*`. Dividing without a contract gives: `` `/` on Decimal<2> needs an explicit rounding contract ``.

### Refusals you will meet

```burxt-refused
let price: Decimal<2> = $19.99;
let rate: Decimal<4> = 8.25%;
print(price + rate);
```
```text
error: cannot + Decimal<2> and Decimal<4>: scales must match. Burxt does not silently rescale money.
```

```burxt-refused
let price: Decimal<2> = $19.99;
let rate: Decimal<4> = 8.25%;
let tax: Decimal<2> = price * rate;
```
```text
error: this multiplication of Decimal<2> by Decimal<4> has an exact product with 6 decimal places, and reaching Decimal<2> means rounding it. Say how — Decimal<2, RoundHalfEven> — or take the exact answer with Decimal<6>.
```


## Strings

Concatenate with `+` (String + String only — convert numbers with `to_string`). Interpolate with `{expr}`
inside a string literal. Strings compare with `== != < >` (by bytes). Escapes: `\\ \" \n \r \t \0`, and
**`\{` and `\}` write literal braces** — a bare `{` in a string literal starts an interpolation and is an error.

```burxt
let n: Int = 4;
let label: String = "n=" + to_string(n) + ", double={n * 2}";
print(label);
print("braces: \{ and \}, tab:\there, quote: \"q\"");
print(len("héllo"));                  // 6: bytes, not characters
print(substring("hello", 1, 3));     // ell  (from byte 1, count 3)
print(byte_at("A", 0));              // 65
print("abc" == "abc");
```

Builtins: `len`, `substring(s, from, count)`, `byte_at(s, i)`, `to_string(Int|Bool|Decimal)` (not String; user classes
have none — write a `shown()` method).

`std/string.bx` (all `string_*` names are byte-based; `char_*` are codepoint-based):

| Function | Answers |
|---|---|
| `string_find(text, needle) -> Int` | byte offset or -1; also `string_contains`, `string_starts_with`, `string_ends_with`, `string_count`; `string_trim`; `string_compare` |
| `string_split(text, sep) -> [String]` | also `string_split_space`, `string_split_no_empty`, `string_lines`, `string_split_once -> Option<(String,String)>` |
| `string_join(pieces, sep)` | inverse of split; also `string_repeat(text, times)` |
| `string_replace(text, from, to)` | also `string_replace_first`, `string_strip_prefix/suffix` |
| `string_parse_int(text) -> Option<Int>` | `string_to_int(text, fallback) -> Int` when a default is right |
| `string_to_upper_ascii`, `string_to_lower_ascii`, `string_capitalise`, `string_title_case` | ASCII only |
| `string_pad_start(text, width, fill)`, `string_pad_end` | by codepoints |
| `char_count`, `char_at(text, i)`, `codepoint_at`, `from_codepoint(n)`, `string_reverse` | codepoint level |

```burxt
use "std/string.bx";
use "std/option.bx";
let words: [String] = string_split("red,green,blue", ",");
print(string_join(words, " | "));
print(string_to_upper_ascii(string_trim("  hi  ")));
print(string_pad_start("7", 3, "0"));
match string_parse_int("42x") {
    None => { print("not a number"); }
    Some(v) => { print(v); }
}
```

## Control flow

`if / else if / else`, `while`, `for x in array`, `for i in a..b` (end exclusive, counts up only),
`break`, `continue`, `match`. Conditions must be `Bool`. The thing a `for x in` iterates must be a **name or a
field path** (`xs`, `self.items`), not a call — bind the call result first. The loop variable is an
immutable copy.

```burxt
function classify(n: Int) -> String {
    if n < 0 {
        return "negative";
    } else if n == 0 {
        return "zero";
    }
    return "positive";
}
let mutable sum: Int = 0;
for i in 0..5 {
    sum += i;
}
print(sum);
let mutable k: Int = 0;
while true {
    k += 1;
    if k == 2 { continue; }
    if k > 4 { break; }
    print(classify(k - 3));
}
```

A function must end with a `return` on every path (last statement a `return`, or an `if/else` whose
branches both return), else: `function f must end by returning an Int on every path`.

## Arrays

`[T]` grows; `[T; N]` has fixed length. An array binding must say which: `let xs = [1, 2, 3];` is an error.
`push(xs, v)` appends (returns the new length; may be used as a statement). Index with `xs[i]` (bounds are
always checked — an out-of-range index stops the program naming index and length). Write with `xs[i] = v;`
(binding must be `mutable`). `truncate(xs, n)` shortens.

```burxt
let mutable xs: [Int] = [];
push(xs, 10);
push(xs, 20);
xs[0] = 11;
let fixed: [Int; 3] = [1, 2, 3];
let mutable total: Int = 0;
for v in fixed {
    total += v;
}
for i in 0..len(xs) {
    total += xs[i];
}
print(total);                      // 6 + 11 + 20 = 37
let pair: (Int, String) = (1, "a");
print(pair.1);
```

- A function that grows or edits an array it was passed must declare the parameter `mutable xs: [T]`;
  otherwise `cannot modify xs: it was declared immutable`. Only aggregates (arrays, classes) may be `mutable`.
- **Assigning an array does not copy its storage** (`let mutable b = a;` aliases). Use `array_copy`.
- Arrays of arrays are refused (`a growable array cannot hold another array yet`): use a class element, e.g. a `Row` class holding `[Int]`.

`std/array.bx`: `array_contains array_index_of(-> Option<Int>) array_min array_max array_first array_last
array_sum_int array_copy array_slice(from, to-exclusive) array_concat array_sort(mutable) array_reverse array_swap
array_remove_at array_insert_at array_zip array_enumerate`; `array_map/filter/fold` take interface objects, not
lambdas (no closures; see `std/fn.bx`) — a plain `for` loop is usually simpler.

```burxt
use "std/array.bx";
let mutable xs: [Int] = [5, 3, 9];
let sorted: Int = array_sort(xs);
print(array_first(xs));
print(array_sum_int(xs));
print(array_contains(xs, 9));
```

## Classes

Fields are listed with types; methods live in the same block. **A literal must set every field.**
Classes are **values**: assigning, passing and storing copy. A constructor is just a function with no `self`
(called `Type.name(...)`). `private` fields/methods are reachable only from the class's own methods, and a
literal may set a private field only inside its own class — that is what makes constructors and `requires`
unbypassable.

- `function (self) m(...)` — read-only receiver. `function (mutable self) m(...)` — may assign `self.x`, and
  the caller's binding must be `let mutable`.
- Methods are called `value.m(args)`; fields read `value.field`; nested `a.b.c`.
- Methods may also be written outside the block: `function (self: Item) label() -> String { ... }`.

```burxt
class Account {
    owner: String,
    private balance: Decimal<2>,

    function open(owner: String, opening: Decimal<2>) -> Account
        requires opening >= $0.00
    {
        return Account { owner: owner, balance: opening };
    }
    function (self) balance_now() -> Decimal<2> { return self.balance; }
    function (mutable self) deposit(amount: Decimal<2>) -> Int
        requires amount > $0.00
        ensures self.balance == old(self.balance) + amount
    {
        self.balance += amount;
        return 0;
    }
    private function (self) audit() -> String { return self.owner; }
    function (self) report() -> String { return self.audit() + ": " + to_string(self.balance); }
}
let mutable a: Account = Account.open("ada", $10.00);
let done: Int = a.deposit($5.00);
print(a.balance_now());
print(a.report());
```

```burxt-refused
class Account { owner: String, private balance: Decimal<2> }
let eve: Account = Account { owner: "eve", balance: 1.00 };
```
```text
error: `Account.balance` is private, so `Account` cannot be built here: a literal may set a private field only inside `Account`. Give the class a constructor — `function open(...) -> Account` in its body, called as `Account.open(...)` — which is the point of making the field private.
```

Assigning to `self.x` in a `function (self)` method is refused (`cannot assign to self.n: self was declared
immutable. It is the RECEIVER: declare the method function (mutable self: Counter) ...`): use `mutable self`.

## Enums and match

`enum` variants may carry payloads. Construct with `Enum.Variant(args)` (or `Enum.Variant` when empty).
In `match`, arms are `Variant(bindings) => { ... }` with the enum name omitted. **`match` on an enum must list
every variant; there is no wildcard.** `match` on `Int`/`String`/`Bool` needs a catch-all `_ => { ... }`.
Each arm body is a block. Enums cannot be printed or compared with `==`; `match` them.

```burxt
enum Shape { Circle(Int), Rect(Int, Int), Empty }

function area(s: Shape) -> Int {
    match s {
        Circle(r) => { return 3 * r * r; }
        Rect(w, h) => { return w * h; }
        Empty => { return 0; }
    }
}
function name_of(code: Int) -> String {
    match code {
        200 => { return "ok"; }
        404 => { return "missing"; }
        _ => { return "unknown"; }
    }
}
print(area(Shape.Circle(2)));
print(area(Shape.Rect(2, 3)));
print(name_of(404));
```

## Absence and failure: Option and Result

No null, no exceptions. Import the types, then `match` both cases. There is **no `unwrap`**.

```burxt
use "std/option.bx";
use "std/result.bx";
use "std/string.bx";

function parse_port(text: String) -> Result<Int, String> {
    match string_parse_int(text) {
        None => { return Result.Error("not a number: " + text); }
        Some(n) => { return Result.Ok(n); }
    }
}
function next_port(text: String) -> Result<Int, String> {
    let n: Int = parse_port(text)?;       // the value, or return the Error from THIS function now
    return Result.Ok(n + 1);
}
match next_port("8080") {
    Ok(v) => { print(v); }
    Error(e) => { print(e); }
}
match next_port("x") {
    Ok(v) => { print(v); }
    Error(e) => { print(e); }
}
let found: Option<Int> = Option.Some(3);
print(option_or(found, 0));               // value or fallback
print(option_is_some(found));
```

- `?` works on `Result` (variant `Error`) and `Option` (variant `None`) in a function returning the same
  kind, and does not convert error types.
- Helpers: `option_or option_is_some option_is_none result_or result_is_ok result_context`; `std/result.bx` has
  `assert_that(cond, why)` and `panic(why)` (exit 70). Patterns drop the enum name: `Some(v)`, `None`, `Ok(v)`, `Error(e)`.
- `let x = Option.None;` alone is refused (it does not say what `T` is) — annotate: `let x: Option<Int> = Option.None;`.

## Functions, `pure`, effects

Signature: `function name(a: T, b: U) -> R { ... }`. Optional after the return type: effects, `allocates`,
then contracts. Parameters are copies; `mutable` parameters (aggregates only) change the caller's value.

**`pure function`** — the result depends only on the arguments: it may not print, read files, call impure
functions, or take `mutable` parameters. `pure` plus `touches` is a contradiction.

**Effects** are written, never inferred: `touches files | commands | clock | input | network | model`
(comma-separated for several). The compiler **demands** the stamp on any function that calls something that
carries it — transitively up the call chain — and tells you which call needs it. Top-level statements need no
stamps.

| Effect | Means | Examples |
|---|---|---|
| `files` | reads/writes the filesystem | `read_file`, `write_file`, `write_bytes`, `file_*` in `std/files.bx` |
| `commands` | runs another program | `os_run`, `os_capture`, `file_exists`, `file_copy` |
| `clock` | time, anything non-deterministic | `os_now`, `os_sleep`, `time_wall_micros` |
| `input` | stdin, arguments, environment | `argument`, `argument_count`, `os_read_line`, `os_env`, `secure_*` |
| `network` | sockets | `std/net.bx`, `std/http.bx` (the sandbox has no network) |
| `model` | asks a language model | none provided |

```burxt
use "std/files.bx";
use "std/option.bx";

pure function line_total(price: Decimal<2>, quantity: Int) -> Decimal<2> {
    return price * quantity;
}
function size_of(path: String) -> Int touches files {
    match file_size(path) {
        None => { return -1; }
        Some(n) => { return n; }
    }
}
print(line_total($2.50, 4));
print(size_of("/work/assets/does-not-exist.png"));
```

```burxt-refused
function load(path: String) -> String {
    return read_file(path);
}
```
```text
error: `read_file` touches files, but `load` does not say it does. Add `touches files` to `load`'s signature — so anyone reading it can see what this call can reach — or stop calling `read_file`.
```

**Memory** is automatic; `allocates` is inferred. `region name { ... }` releases early (rarely needed); a String
built inside a `region` may not be returned out of it.

## Contracts: `requires` / `ensures`

On the signature, after effects. `requires` is checked on entry, `ensures` on exit; `result` is the return
value and `old(expr)` the value on entry (only in `ensures`). Conditions must be `Bool` and side-effect-free.
There is **no mode that disables them**; failure stops the program (exit code 70) and quotes the clause:

```text
burxt runtime error: `requires amount <= balance` failed in `withdraw`
```

An `ensures` on a method returning a *class* is not supported yet (scalars are fine). Shorthand: a bracket on a
parameter or return type states the claim on that value (comma = and).

```burxt
function withdraw(balance: Decimal<2>, amount: Decimal<2>) -> Decimal<2>
    requires amount > $0.00
    requires amount <= balance
    ensures result >= $0.00
{
    return balance - amount;
}
function clamp_percent(n: Int [>= 0, <= 100]) -> Int { return n; }
print(withdraw($100.00, $30.00));
print(clamp_percent(50));
```

## Interfaces

`interface` lists method signatures; a class declares `implements`. Conformance is declared, not inferred.
An interface used as a parameter/field type means "any implementor" (dynamic dispatch). The argument must be
a **variable** (not a literal/temporary expression).

```burxt
interface Shape { function area(self) -> Int }
class Square implements Shape {
    side: Int,
    function (self) area() -> Int { return self.side * self.side; }
}
function show(s: Shape) -> Int {
    print(s.area());
    return 0;
}
let sq: Square = Square { side: 3 };
let a: Int = show(sq);
```

For an existing class: `implement Shape for Book { function (self) area() -> Int { ... } }`.

An interface method may return `Option<T>` or `Result<T, E>` (Burxt 1.8.2 and later). Build a variant with its
enum's name, `return Option.Some(a);` and `return Option.None;`; a `match` names it bare, `Some(a) =>`.

**A mutating method is called on a variable, never on a field.** `self.inner.bump()` is refused when `bump`
takes `mutable self`. Copy the field into a variable, call, and write it back:

```burxt-refused
class Counter { n: Int }
function (mutable self: Counter) bump() -> Int { self.n = self.n + 1; return self.n; }
class Wrap { inner: Counter }
function (mutable self: Wrap) bump() -> Int { return self.inner.bump(); }
```

```burxt
class Counter { n: Int }
function (mutable self: Counter) bump() -> Int { self.n = self.n + 1; return self.n; }
class Wrap { inner: Counter, calls: Int }
function (mutable self: Wrap) bump() -> Int {
    self.calls = self.calls + 1;
    let mutable inner: Counter = self.inner;
    let r: Int = inner.bump();
    self.inner = inner;
    return r;
}
let mutable w: Wrap = Wrap { inner: Counter { n: 0 }, calls: 0 };
let a: Int = w.bump();
print(w.inner.n);
```

An interface value cannot be taken from a field (`let x: Store = self.store;` is refused), so an object that
holds `dynamic Store` can call its read-only methods but not its `mutable self` ones. Pass the store to the
function that needs it instead: dependency injection by parameter, which is what Burxt does well.

## Projects: several files

`check` and `run` take `files` beside `source`: `source` is the main file (`main.bx`), and each other file is
`{path, text}` with a relative path. A file imports another from its own folder. A layered program:

```text
main.bx               use "adapters/memory.bx"; use "services/transfer.bx";  — wires the pieces
domain/account.bx     class Account { ... } and the rules every account keeps
ports/store.bx        use "../domain/account.bx";  interface AccountStore { ... }
adapters/memory.bx    use "../ports/store.bx";  implement AccountStore for MemoryStore { ... }
services/transfer.bx  use "../ports/store.bx";  function transfer(mutable store: dynamic AccountStore, ...)
```

Imports are one program: a declaration is visible everywhere once any file imports its file. Every file name
is letters, digits, `_`, `-` and `.`, at most three folders deep (`a/b/c/file.bx`), ending `.bx`; at most 32 files besides the
main one. A problem in another file comes back with that file's `path`.

## Generics

`function f<T>(x: T) -> T`, `class Pair<T> { a: T, b: T }`, `enum Holder<T> { Empty, Full(T) }`. Type arguments
are inferred (never written at call sites), or come from the annotation on the left. Bare `T` can be moved and
stored only; ask for more with bounds: `T: Ordered` (`Int`, `Decimal`, `String` — `< >`) or `T: Equatable`
(`Int`, `Decimal`, `Bool`, `String` — `==`). A method on a generic class names `T` in the receiver.

```burxt
class Pair<T> { a: T, b: T }
function (self: Pair<T>) first() -> T { return self.a; }
function larger<T: Ordered>(x: T, y: T) -> T {
    if x > y { return x; }
    return y;
}
let p: Pair<String> = Pair { a: "x", b: "y" };
print(p.first());
print(larger($1.50, $2.25));
print(larger(3, 9));
```

## Maps and sets

`std/map.bx`: `Map<K, V>` (key `Equatable`), insertion-ordered. Create with `map_new()` and an annotated
`let mutable`. Methods: `set(k, v) -> Int`, `get(k, fallback) -> V`, `find(k) -> Option<V>`, `has(k)`,
`count()`, `keys() -> [K]`, `values()`, `entries() -> [(K, V)]`, `remove(k) -> Bool`, `clear()`.
`std/set.bx`: `Set<T>` via `set_new()`; `add`, `has`, `count`, `items`, `remove`, `union`, `intersect`, `difference`.

```burxt
use "std/map.bx";
use "std/option.bx";
let mutable counts: Map<String, Int> = map_new();
let a: Int = counts.set("apples", 3);
let b: Int = counts.set("pears", 5);
print(counts.get("apples", 0));
print(counts.count());
match counts.find("figs") {
    None => { print("no figs"); }
    Some(n) => { print(n); }
}
let names: [String] = counts.keys();
for key in names {
    print(key);
}
```

## Files and input

`read_file(path) -> String` / `write_file(path, text) -> Int` are builtins carrying `touches files`;
**`read_file` of a missing file stops the program** (`cannot open file for reading`). Prefer the safe forms in
`std/files.bx`: `file_read_maybe(path) -> Option<String>`, `file_read_bytes(path) -> Option<[Int]>` (one byte per
element, 0–255 — use this for images in `/work/assets/`), `file_size`. In the sandbox the filesystem is
read-only apart from what the playground states, so writes may fail.

`std/os.bx`: `os_read_line() -> Option<String>` (None at end of input), `os_read_all()`,
`os_args()`, `os_env(name) -> Option<String>` — all `touches input`.

```burxt
use "std/files.bx";
use "std/option.bx";
function image_size(name: String) -> Int touches files {
    match file_read_bytes("/work/assets/" + name) {
        None => { return -1; }
        Some(bytes) => { return len(bytes); }
    }
}
print(image_size("logo.png"));    // -1 if no such upload
```

## Standard library (`use "std/<name>.bx";`)

| Module | What it is for |
|---|---|
| `string` | byte/codepoint string functions: find, split, join, trim, replace, pad, parse ints, ASCII case |
| `option`, `result` | `Option<T>` / `Result<T, E>` and helpers; `result` also has `assert_that`, `panic` |
| `decimal` | money helpers: `money_split`, cents/ticks conversion, `decimal2_percent_of`, abs/sign/round_to |
| `math` | `math_min/max/clamp/abs/pow/gcd/lcm/isqrt`, checked/saturating/wrapping Int ops, `INT_MAX/INT_MIN` |
| `array`, `fn` | sort, search, slice, concat, copy, insert/remove, zip; `fn` holds `Mapper`/`Predicate`/`Folder`/`Comparer` interfaces (no closures) |
| `map`, `set` | insertion-ordered `Map<K, V>`; `Set<T>` with union/intersect/difference |
| `json` | `Json` enum; `json_parse(text) -> Result<Json, String>`, `json_render`, builders `json_int/text/object/list/field`, accessors `json_at`, `json_as_int/text/...` |
| `csv` | `csv_parse(text) -> Result<[CsvRow], String>`, `csv_render` (RFC 4180) |
| `time` | UTC dates in whole seconds: `time_from_unix`, `time_to_unix`, `time_format_iso`, `time_parse_iso`, durations, weekday |
| `random` | **seeded** deterministic generator: `random_from(seed)`, `next_below`, `random_shuffle` (never for secrets) |
| `secure` | OS entropy: `secure_random_bytes`, `secure_uuid_v4`, `secure_token_hex`; constant-time compares |
| `hash` | `sha256`, `sha512`, `hmac_sha256`, crc32, adler32, `hash_hex` (digests are `[Int]` of bytes) |
| `encoding` | hex, base64, base64url encode/decode (decoders return `Option`) |
| `html` | HTML as a typed tree (`html_element`, `html_text`), escaped on render |
| `path` | lexical POSIX paths: `path_join`, `path_basename`, `path_dirname`, `path_extension`, `path_normalise` |
| `files`, `os` | files (`file_read_maybe`, `file_read_bytes`, `file_write`, directory ops), stdin/args/env/clock/commands; all effect-stamped |
| `test` | in-program test harness: `test_begin`, `check_int`, `check_money`, `check_string`, `test_end` |
| `log`, `vector` | levelled stderr logging; exact `Decimal<7>` vector math |
| `deflate`, `inflate`, `zip` | DEFLATE compress / decompress (RFC 1951); write ZIP archives |
| `cgi`, `http`, `net`, `tls` | CGI, HTTP/1.1, TCP, TLS — need a network; unusable in the sandbox |

## More compiler refusals and their fixes

Messages begin as shown; each names its own fix.

| Message starts | Fix |
|---|---|
| cannot assign to `x`: it was declared immutable | `let mutable x` |
| `a` is already declared — Burxt does not allow shadowing | new name, or assign if `mutable` |
| this `match` on `Shape` does not handle `Square`. Every variant must be handled | add the arm (no wildcard for enums) |
| `pure function f` may not print / may not read a file | pass the value in, or drop `pure` |
| type error: cannot apply `+` to String and Int | `to_string(n)` or `"{n}"` |
| an array literal does not say whether the array is fixed or growable | `let xs: [Int] = ...` or `[Int; 3]` |
| unknown generic type `Option` | add `use "std/option.bx";` (same for Result, Map, Set) |
| unknown variable: WIDTH — there is a top-level `let WIDTH`, but a function body cannot see one | `const WIDTH`, or pass it in |
| cannot modify `xs`: it was declared immutable. It is a PARAMETER | parameter `mutable xs: [Int]` |
| print does not know how to show a ... | `match` enums; write a `shown()` method for classes |
| `==` on the enum ... is not available yet | `match` |
| a literal `{` in a string must be written `\{` | write `\{` and `\}` |
| `X` touches files, but `f` does not say it does | add `touches files` to `f` |
| in the call to `f`, `a` (argument 1) must be Int, but it has type String | fix the argument |
| type mismatch in `let a`: declared Decimal<2>, but expression has type Int | write `5.00` / `decimal2_from_cents(n)` |
| `/` on Decimal<2> needs an explicit rounding contract | `Decimal<2, RoundHalfEven>` on the dividend |

## Checklist

`use` lines first and import `option`/`result`/`map`/`string` before using them; types on every parameter, return,
field and array binding; no `Int / Int`, `%` or floats; round Decimals with a contract; every enum `match` lists all
variants; every function returns on all paths; `touches ...` on anything reaching files/stdin/clock/commands;
`mutable` on mutated parameters, `let mutable` on mutated bindings, `mutable self` on mutating methods.
