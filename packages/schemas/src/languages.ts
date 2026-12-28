import Type from "typebox";
import { Id } from "./common.ts";
import { HistoryDate } from "./history.ts";
import { RootLanguage } from "./ruleset.ts";

const { forms, persons, address } = RootLanguage.properties;

export const Language = Type.Object(
  {
    id: Id,
    culture: Type.String({ description: "Whose language it is. Every culture has its own." }),
    root: Type.String({ description: "The language in the ruleset that it comes from." }),
    parents: Type.Array(Type.String(), {
      description:
        "The languages that it grew out of. That of a mixed culture grew out of the first, and borrowed words from the second.",
    }),
    began: HistoryDate,
    changes: Type.Array(Type.String(), {
      description:
        "How it came to sound different from its first parent, as sound changes in the ruleset, in the order that they happened. Everything below already has them.",
    }),
    stems: Type.Array(
      Type.Object({
        form: Type.String({ minLength: 1 }),
        meaning: Type.String(),
        from: Type.Optional(
          Type.String({ description: "The language that it was borrowed from, if it was." }),
        ),
      }),
      { minItems: 1, description: "Parts of words that names are made of." },
    ),
    forms,
    persons,
    sounds: Type.Object(
      {
        starts: Type.Array(Type.String(), { description: "Consonants that begin a word." }),
        vowels: Type.Array(Type.String()),
        ends: Type.Array(Type.String(), { description: "Consonants that end a word." }),
      },
      { description: "The spellings that are found in its words, with the commonest first." },
    ),
    address,
    sayings: Type.Array(Type.String(), { description: "What people often say. They suit its culture." }),
    samples: Type.Object(
      { settlement: Type.Array(Type.String()), family: Type.Array(Type.String()) },
      {
        description:
          "Names as its speakers would give them, to train a name generator with. Some are also in use in the history.",
      },
    ),
  },
  { title: "Language", description: "How the people of a culture speak and name things." },
);
export type Language = Type.Static<typeof Language>;
