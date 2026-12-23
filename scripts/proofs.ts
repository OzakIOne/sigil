// Proves that the mistakes in forbidden/ do not compile. Each file holds one
// mistake; tsc (the repo's, with the Effect language service) must reject it
// with exactly the errors listed here, on the listed line, and nothing else.
// A file that compiles, fails elsewhere or fails for another reason is a
// broken proof: the script prints it and exits 1. forbidden/notes.ts holds
// what the proofs share and must compile.
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

interface Expected {
  /** tsc's code, such as `TS2345`; `TS377004` is the Effect language service's missingEffectContext. */
  readonly code: string
  /** A substring of tsc's message, its follow-up lines included. */
  readonly text: string
  /** Its line, when not the proof's: a follow-on error of the same mistake. */
  readonly line?: number
}

interface Proof {
  readonly file: string
  readonly line: number
  readonly errors: ReadonlyArray<Expected>
}

interface Diagnostic {
  readonly file: string
  readonly line: number
  readonly code: string
  readonly text: string
}

const root = path.resolve(import.meta.dirname, "..")
const dir = path.join(root, "forbidden")
const shared = ["notes.ts"]

/** A service that nothing provides: tsc's error and the language service's. */
const missing = (service: string): ReadonlyArray<Expected> => [
  {
    code: "TS2379",
    text: `Type '${service}' is not assignable to type 'never'.`,
  },
  {
    code: "TS377004",
    text: `missing from the expected Effect context: \`${service}\``,
  },
]

const proofs: ReadonlyArray<Proof> = [
  {
    file: "i18n-locale-lacks-a-key.ts",
    line: 9,
    errors: [
      {
        code: "TS2322",
        text: "Property 'empty' is missing in type '{ title: \"Leçons\"; }'",
      },
    ],
  },
  {
    file: "i18n-placeholder-without-value.ts",
    line: 10,
    errors: [{ code: "TS2554", text: "Expected 2 arguments, but got 1." }],
  },
  {
    file: "port-request-unhandled-timeout.ts",
    line: 17,
    errors: [
      { code: "TS2769", text: "No overload matches this call." },
      {
        code: "TS377003",
        text: "Missing errors PortTimeout in the expected Effect type.",
      },
      {
        code: "TS7006",
        text: "Parameter 'text' implicitly has an 'any' type.",
        line: 21,
      },
    ],
  },
  {
    file: "each-unhandled-failure.ts",
    line: 17,
    errors: [
      { code: "TS2769", text: "No overload matches this call." },
      {
        code: "TS377003",
        text: "Missing errors string in the expected Effect type.",
      },
    ],
  },
  {
    file: "each-run-returns-a-value.ts",
    line: 16,
    errors: [{ code: "TS2769", text: "No overload matches this call." }],
  },
  {
    file: "port-listen-maps-to-a-string.ts",
    line: 7,
    errors: [
      {
        code: "TS2322",
        text: "Type 'string' is not assignable to type '{ readonly _tag: \"Heard\"; }'.",
      },
    ],
  },
  {
    file: "port-send-incoming-message.ts",
    line: 4,
    errors: [
      {
        code: "TS2322",
        text: "Type '\"Said\"' is not assignable to type '\"Say\"'.",
      },
    ],
  },
  {
    file: "port-listen-unknown-field.ts",
    line: 7,
    errors: [
      {
        code: "TS2339",
        text: "Property 'from' does not exist on type '{ readonly _tag: \"Said\"; readonly text: string; }'.",
      },
    ],
  },
  {
    file: "port-handle-wrong-json.ts",
    line: 7,
    errors: [
      {
        code: "TS2322",
        text: "Type 'number' is not assignable to type 'string'.",
      },
    ],
  },
  {
    file: "port-handle-unknown-port.ts",
    line: 7,
    errors: [
      {
        code: "TS2339",
        text: "Property 'presence' does not exist on type 'Handles<",
      },
    ],
  },
  {
    file: "port-not-connected.ts",
    line: 30,
    errors: missing('Connected<"chat">').map((expected) =>
      expected.code === "TS2379"
        ? {
            code: "TS2379",
            text: "Argument of type 'Effect<void, never, Connected<\"chat\">>' is not assignable",
          }
        : expected,
    ),
  },
  {
    file: "port-eventsource-without-post.ts",
    line: 5,
    errors: [{ code: "TS2554", text: "Expected 3 arguments, but got 2." }],
  },
  {
    file: "port-serve-without-receive.ts",
    line: 6,
    errors: [
      {
        code: "TS2345",
        text: "Property 'receive' is missing in type",
      },
    ],
  },
  {
    file: "port-not-json.ts",
    line: 7,
    errors: [
      {
        code: "TS2322",
        text: "Type 'Date' is not assignable to type 'Codec<Date, Json, never, never>'.",
      },
    ],
  },
  {
    file: "render-missing-service.ts",
    line: 12,
    errors: missing("Notes"),
  },
  {
    file: "hydrate-missing-service.ts",
    line: 12,
    errors: missing("Notes"),
  },
  {
    file: "task-needs-a-service.ts",
    line: 32,
    errors: missing("Notes"),
  },
  {
    file: "app-creates-a-signal.ts",
    line: 2,
    errors: [
      {
        code: "TS2305",
        text: "Module '\"sigil/signal\"' has no exported member 'signal'.",
      },
    ],
  },
  {
    file: "projection-is-read-only.ts",
    line: 18,
    errors: [
      {
        code: "TS2540",
        text: "Cannot assign to 'title' because it is a read-only property.",
      },
    ],
  },
  {
    file: "render-unsafe-needs-service.ts",
    line: 11,
    errors: [
      {
        code: "TS2345",
        text: '"needs `render` (a scoped Effect) to provide": Notes | Scope',
      },
    ],
  },
  {
    file: "render-tree-unsafe-needs-service.ts",
    line: 12,
    errors: [
      {
        code: "TS2345",
        text: '"needs `renderTree` (a scoped Effect) to provide": Notes | Scope',
      },
    ],
  },
  {
    file: "jsx-child-needs-a-service.tsx",
    line: 11,
    errors: [
      {
        code: "TS2786",
        text: "Its return type 'Effect<View<\"h1\", never, never>, never, Notes>' is not a valid JSX element.",
      },
    ],
  },
  {
    file: "router-loader-missing-service.ts",
    line: 20,
    errors: missing("Notes"),
  },
  {
    file: "server-fn-outside-request.ts",
    line: 20,
    errors: missing("ServerFns"),
  },
  {
    file: "server-fn-handler-missing-service.ts",
    line: 17,
    errors: [
      // `toWebHandler`'s handler then needs the request's context: the missing service.
      { code: "TS2554", text: "Expected 2 arguments, but got 1." },
    ],
  },
  {
    file: "scene-layer-missing-service.ts",
    line: 17,
    errors: [
      {
        code: "TS2375",
        text: "Type 'Notes' is missing the following properties from type 'Scope'",
      },
      {
        code: "TS377004",
        text: "missing from the expected Effect context: `Notes`",
      },
    ],
  },
  {
    file: "scene-run-missing-service.ts",
    line: 11,
    errors: [
      {
        code: "TS2379",
        text: "Type 'Notes' is not assignable to type 'Provided'.",
      },
      {
        code: "TS377004",
        text: "missing from the expected Effect context: `Notes`",
      },
    ],
  },
  {
    file: "fallback-missing-service.ts",
    line: 25,
    errors: missing("Notes"),
  },
  {
    file: "router-layer-missing-service.ts",
    line: 23,
    errors: missing("Notes"),
  },
  {
    file: "router-without-reactivity.ts",
    line: 14,
    errors: missing("Reactivity"),
  },
  {
    file: "router-without-history.ts",
    line: 14,
    errors: missing("History"),
  },
  {
    file: "query-get-without-client.ts",
    line: 27,
    errors: missing("QueryClient"),
  },
  {
    file: "link-missing-params.ts",
    line: 5,
    errors: [{ code: "TS2345", text: "Property 'params' is missing" }],
  },
  {
    file: "link-wrong-param-name.ts",
    line: 6,
    errors: [
      {
        code: "TS2353",
        text: "'slug' does not exist in type 'Accessor<{ readonly id: number; }> | { readonly id: number; }'",
      },
    ],
  },
  {
    file: "link-wrong-param-type.ts",
    line: 6,
    errors: [
      {
        code: "TS2322",
        text: "Type 'string' is not assignable to type 'number'",
      },
    ],
  },
  {
    file: "link-wrong-search-type.ts",
    line: 9,
    errors: [
      {
        code: "TS2322",
        text: "Type 'number' is not assignable to type 'string'",
      },
    ],
  },
  {
    file: "href-missing-param.ts",
    line: 4,
    errors: [{ code: "TS2554", text: "Expected 1 arguments, but got 0." }],
  },
  {
    file: "navigate-missing-params.ts",
    line: 7,
    errors: [{ code: "TS2554", text: "Expected 2 arguments, but got 1." }],
  },
  {
    file: "redirect-wrong-search-field.ts",
    line: 7,
    errors: [
      {
        code: "TS2561",
        text: "'tabs' does not exist in type 'Partial<{ readonly tab: string; }>'",
      },
    ],
  },
  {
    file: "page-reads-another-routes-data.ts",
    line: 7,
    errors: [
      { code: "TS2532", text: "Object is possibly 'undefined'." },
      // The expression that does not type-check is TypeScript's error type, which
      // makes the view's errors `any`: the page is refused a second time.
      {
        code: "TS2345",
        line: 6,
        text: "Type 'any' is not assignable to type 'never'.",
      },
    ],
  },
  {
    file: "page-given-another-routes-match.ts",
    line: 9,
    errors: [
      {
        code: "TS2345",
        text: "Types of parameters 'match' and 'match' are incompatible.",
      },
    ],
  },
  {
    file: "page-param-wrong-type.ts",
    line: 7,
    errors: [
      {
        code: "TS2339",
        text: "Property 'toUpperCase' does not exist on type 'number'.",
      },
      // The expression that does not type-check is TypeScript's error type, which
      // makes the view's errors `any`: the page is refused a second time.
      {
        code: "TS2345",
        line: 6,
        text: "Type 'any' is not assignable to type 'never'.",
      },
    ],
  },
  {
    file: "keys-misspelt-name.ts",
    line: 4,
    errors: [
      {
        code: "TS2345",
        text: 'Argument of type \'"nots"\' is not assignable to parameter of type \'"note" | "notes"\'.',
      },
    ],
  },
  {
    file: "keys-wrong-id-type.ts",
    line: 4,
    errors: [
      {
        code: "TS2345",
        text: "Argument of type 'string' is not assignable to parameter of type 'number'.",
      },
    ],
  },
  {
    file: "keys-plain-string.ts",
    line: 9,
    errors: [
      {
        code: "TS2322",
        text: "Type 'string' is not assignable to type 'ReactivityKey'.",
      },
    ],
  },
  {
    file: "list-holds-a-paragraph.ts",
    line: 4,
    errors: [
      {
        code: "TS2769",
        text: "Argument of type 'View<\"p\", never, never>' is not assignable to parameter of type 'Only<\"li\">'.",
      },
    ],
  },
  {
    file: "avatar-group-holds-a-div.ts",
    line: 5,
    errors: [
      {
        code: "TS2322",
        text: "Type 'View<\"div\", never, never>' is not assignable to type 'Members<\"AvatarGroup\">'.",
      },
    ],
  },
  {
    file: "avatar-outside-its-group.ts",
    line: 5,
    errors: [
      {
        code: "TS2769",
        text: "Argument of type 'View<Inside<\"AvatarGroup\", \"Avatar\">, never, never>' is not assignable to parameter of type 'Child<unknown>'.\nType 'View<Inside<\"AvatarGroup\", \"Avatar\">, never, never>' is not assignable to type 'View<string, unknown, unknown>'.\nType 'Inside<\"AvatarGroup\", \"Avatar\">' is not assignable to type 'string'.",
      },
    ],
  },
  {
    file: "avatar-at-render-root.ts",
    line: 5,
    errors: [
      {
        code: "TS2345",
        text: "Argument of type 'View<Inside<\"AvatarGroup\", \"Avatar\">, never, never>' is not assignable to parameter of type 'Child'.",
      },
    ],
  },
  {
    file: "page-is-an-avatar.ts",
    line: 5,
    errors: [
      {
        code: "TS2345",
        text: "Type 'Inside<\"AvatarGroup\", \"Avatar\">' is not assignable to type 'string'.",
      },
    ],
  },
  {
    file: "jsx-avatar-group-holds-a-div.tsx",
    line: 6,
    errors: [
      {
        code: "TS2322",
        text: "Type 'ServiceFreeChild' is not assignable to type 'Members<\"AvatarGroup\">'.",
      },
    ],
  },
  {
    file: "jsx-avatar-in-a-div.tsx",
    line: 4,
    errors: [
      {
        code: "TS2322",
        text: "Type 'View<Inside<\"AvatarGroup\", \"Avatar\">, never, never>' is not assignable to type 'ServiceFreeChild'.",
      },
    ],
  },
  {
    file: "jsx-avatar-tag.tsx",
    line: 6,
    errors: [
      {
        code: "TS2786",
        text: "'Avatar' cannot be used as a JSX component.\nIts return type 'View<Inside<\"AvatarGroup\", \"Avatar\">, never, never>' is not a valid JSX element.",
      },
      {
        code: "TS2322",
        text: "Type 'ServiceFreeChild' is not assignable to type 'Members<\"AvatarGroup\">'.",
      },
    ],
  },
  {
    file: "member-reads-context-outside-provider.ts",
    line: 5,
    errors: [
      {
        code: "TS2322",
        text: "Type 'View<Inside<\"AvatarGroup\", \"Avatar\">, never, AvatarSize | Scope>' is not assignable to type 'Members<\"AvatarGroup\">'.\nType 'View<Inside<\"AvatarGroup\", \"Avatar\">, never, AvatarSize | Scope>' is not assignable to type 'View<Inside<\"AvatarGroup\", string>, never, Scope>'.\nType 'AvatarSize | Scope' is not assignable to type 'Scope'.",
      },
    ],
  },
  {
    file: "parent-does-not-provide.ts",
    line: 9,
    errors: missing("AvatarSize"),
  },
  {
    file: "jsx-parent-does-not-provide.tsx",
    line: 5,
    errors: [
      {
        code: "TS2786",
        text: "'ForgetfulGroup' cannot be used as a JSX component.\nIts return type 'View<\"AvatarGroup\", never, AvatarSize | Scope>' is not a valid JSX element.\nType 'View<\"AvatarGroup\", never, AvatarSize | Scope>' is not assignable to type 'View<string, never, Scope>'.\nType 'AvatarSize | Scope' is not assignable to type 'Scope'.",
      },
    ],
  },
  {
    file: "render-unhandled-typed-error.ts",
    line: 13,
    errors: [
      {
        code: "TS2345",
        text: "Type 'NoteMissing' is not assignable to type 'never'.",
      },
      ...missing("unknown"),
    ],
  },
  {
    file: "handler-is-an-effect.ts",
    line: 8,
    errors: [
      {
        code: "TS2769",
        text: "'onClick' does not exist in type",
      },
    ],
  },
  {
    file: "class-list-holds-a-count.ts",
    line: 6,
    errors: [
      {
        code: "TS2769",
        text: "'class' does not exist in type",
      },
    ],
  },
  {
    file: "match-missing-a-tag.ts",
    line: 11,
    errors: [
      {
        code: "TS2741",
        text: "Property 'Retrying' is missing",
      },
    ],
  },
  {
    file: "handler-returns-an-effect.ts",
    line: 9,
    errors: [
      {
        code: "TS2769",
        text: "'onClick' does not exist in type",
      },
    ],
  },
  {
    file: "sender-wrong-fields.ts",
    line: 15,
    errors: [
      {
        code: "TS2322",
        text: "Type 'number' is not assignable to type 'string'.",
      },
    ],
  },
  {
    file: "run-without-its-arg.ts",
    line: 18,
    errors: [
      {
        code: "TS2554",
        text: "Expected 1 arguments, but got 0.",
      },
    ],
  },
  {
    file: "machine-without-name.ts",
    line: 7,
    errors: [
      {
        code: "TS2741",
        text: "Property 'name' is missing in type",
      },
    ],
  },
  {
    file: "tools-unknown-event.ts",
    line: 14,
    errors: [
      {
        code: "TS2353",
        text: "'Ad' does not exist in type '{ readonly Add?: string | false; }'",
      },
    ],
  },
  {
    file: "send-own-event.ts",
    line: 14,
    errors: [
      {
        code: "TS2339",
        text: "Property '$run' does not exist on type 'Senders<",
      },
    ],
  },
  {
    file: "event-without-handler.ts",
    line: 10,
    errors: [
      {
        code: "TS2769",
        text: "Property 'Clear' is missing in type '{ Typed: (_: string, { title }: { readonly title: string; }) => string; }' but required in type 'ValueHandlers<string,",
      },
    ],
  },
  {
    file: "handler-for-undeclared-event.ts",
    line: 12,
    errors: [
      {
        code: "TS2769",
        text: "Object literal may only specify known properties, and 'Clear' does not exist in type 'ValueHandlers<string,",
      },
    ],
  },
  {
    file: "task-input-as-value.ts",
    line: 11,
    errors: [
      {
        code: "TS2339",
        text: "Property 'length' does not exist on type '{ readonly redirectUri: string; }'.",
      },
    ],
  },
  {
    file: "defer-field-read-as-loaded.ts",
    line: 12,
    errors: [
      {
        code: "TS2339",
        text: "Property 'value' does not exist on type 'AsyncResult<string[], never>'.",
      },
    ],
  },
  {
    file: "page-error-wrong-field.ts",
    line: 15,
    errors: [
      {
        code: "TS2339",
        text: "Property 'status' does not exist on type 'Offline'.",
      },
    ],
  },
  {
    file: "error-component-on-child.ts",
    line: 8,
    errors: [
      {
        code: "TS2353",
        text: "'errorComponent' does not exist in type",
      },
    ],
  },
  {
    file: "retain-unknown-search-field.ts",
    line: 9,
    errors: [
      {
        code: "TS2322",
        text: "Type '\"filter\"' is not assignable to type '\"sortBy\"'.",
      },
    ],
  },
  {
    file: "schema-not-the-loader-data.ts",
    line: 9,
    errors: [
      {
        code: "TS2322",
        text: "Type '{ title: string; }' is not assignable to type '{ readonly title: number; }'.",
      },
    ],
  },
  {
    file: "style-color-not-a-role.ts",
    line: 4,
    errors: [
      {
        code: "TS2322",
        text: `Type '"#ff0000"' is not assignable to type`,
      },
    ],
  },
  {
    file: "style-property-not-in-preset.ts",
    line: 4,
    errors: [
      {
        code: "TS2353",
        text: "Object literal may only specify known properties, and 'float' does not exist in type 'WebStyle<",
      },
    ],
  },
  {
    file: "portable-style-takes-a-role.ts",
    line: 5,
    errors: [
      {
        code: "TS2322",
        text: `Type '"panel"' is not assignable to type 'FillValue<`,
      },
    ],
  },
  {
    file: "portable-style-css-property.ts",
    line: 4,
    errors: [
      {
        code: "TS2353",
        text: "Object literal may only specify known properties, and 'color' does not exist in type 'PortableStyle<",
      },
    ],
  },
  {
    file: "binding-with-dom-props.ts",
    line: 4,
    errors: [
      {
        code: "TS2353",
        text: "'onClick' does not exist in type 'Binding'.",
      },
    ],
  },
  {
    file: "binding-unknown-role.ts",
    line: 4,
    errors: [
      {
        code: "TS2820",
        text: `Type '"dialogue"' is not assignable to type 'Role | undefined'.`,
      },
    ],
  },
  {
    file: "terminal-color-not-in-palette.ts",
    line: 6,
    errors: [
      {
        code: "TS2353",
        text: `Object literal may only specify known properties, and '"$pink-500"' does not exist in type`,
      },
    ],
  },
  {
    file: "sigil-style-not-a-css.ts",
    line: 5,
    errors: [
      {
        code: "TS2322",
        text: "is not assignable to type 'Css<DesignPreset> | undefined'.",
      },
    ],
  },
]

/** Runs tsc once over forbidden/ and reads its errors, each with its follow-up lines. */
const typeCheck = (): ReadonlyArray<Diagnostic> => {
  let output: string
  try {
    output = execFileSync(
      process.execPath,
      [
        path.join(root, "node_modules/typescript/bin/tsc"),
        "--noEmit",
        "--pretty",
        "false",
        "-p",
        path.join(dir, "tsconfig.json"),
      ],
      { cwd: root, encoding: "utf8" },
    )
  } catch (error) {
    output = (error as { stdout?: string }).stdout ?? ""
  }
  const diagnostics: Array<Diagnostic> = []
  for (const line of output.split("\n")) {
    const head = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(line)
    if (head !== null) {
      diagnostics.push({
        file: path.relative(dir, path.resolve(root, head[1]!)),
        line: Number(head[2]),
        code: head[3]!,
        text: head[4]!,
      })
    } else if (line.trim() !== "" && diagnostics.length > 0) {
      const last = diagnostics.pop()!
      diagnostics.push({ ...last, text: `${last.text}\n${line.trim()}` })
    } else if (line.trim() !== "") {
      diagnostics.push({ file: "(tsc)", line: 0, code: "-", text: line })
    }
  }
  return diagnostics
}

const show = (d: Diagnostic) =>
  `    ${d.file}:${d.line} ${d.code} ${d.text.split("\n").join("\n      ")}`

const diagnostics = typeCheck()
const failures: Array<string> = []
const files = fs
  .readdirSync(dir)
  .filter((name) => /\.tsx?$/.test(name) && !shared.includes(name))

for (const name of files)
  if (!proofs.some((proof) => proof.file === name))
    failures.push(
      `${name}: no proof expects its errors (add it to scripts/proofs.ts)`,
    )

const stray = diagnostics.filter(
  (d) => !proofs.some((proof) => proof.file === d.file),
)
if (stray.length > 0)
  failures.push(`errors outside the proofs:\n${stray.map(show).join("\n")}`)

for (const proof of proofs) {
  const found = diagnostics.filter((d) => d.file === proof.file)
  const unmatched = [...found]
  const absent = proof.errors.filter((expected) => {
    const at = unmatched.findIndex(
      (d) =>
        d.line === (expected.line ?? proof.line) &&
        d.code === expected.code &&
        d.text.includes(expected.text),
    )
    if (at === -1) return true
    unmatched.splice(at, 1)
    return false
  })
  const problem = !fs.existsSync(path.join(dir, proof.file))
    ? "file not found"
    : found.length === 0
      ? "COMPILES"
      : absent.length > 0 || unmatched.length > 0
        ? "fails for another reason"
        : undefined
  if (problem === undefined) {
    console.log(
      `  rejected  ${proof.file}:${proof.line} ${proof.errors.map((e) => e.code).join(" ")}`,
    )
    continue
  }
  console.log(`  BROKEN    ${proof.file}: ${problem}`)
  failures.push(
    [
      `${proof.file}: ${problem}`,
      ...absent.map(
        (e) =>
          `  expected on line ${e.line ?? proof.line}: ${e.code} ${e.text}`,
      ),
      ...(unmatched.length > 0
        ? ["  unexpected:", ...unmatched.map(show)]
        : []),
    ].join("\n"),
  )
}

if (failures.length > 0) {
  console.error(`\n${failures.length} broken proof(s) in forbidden/:\n`)
  console.error(failures.join("\n\n"))
  process.exit(1)
}
console.log(`\n${proofs.length} forbidden files rejected as expected.`)
