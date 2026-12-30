# Sample bundles

One small world for each version of the bundle format, made from the same inputs. They have almost everything that a bundle can have, so they are also a good way to try a program that reads bundles.

| Folder     | Made by version |
| ---------- | --------------- |
| `format-0` | 0.39.0          |
| `format-1` | 0.40.0          |

`packages/simulation/test/migrate.test.ts` converts each of them to the present format and checks it. **Never edit or replace a sample once a release has used its format.** If the test fails, a change to the format is a breaking one, and section 9.4 of the [specification](../../docs/specification.md) says what to do. After raising the format version, add a sample of the new one:

```sh
npm run worldgen -- generate --settings tests/samples/settings.json --deep-history deep-histories/general-fantasy.json --out tests/samples/format-2
```
