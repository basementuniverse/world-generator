import Type from "typebox";
import { HistoryDate } from "./history.ts";

export const NamedThing = Type.Object(
  {
    id: Type.String({ description: "The settlement, realm, culture, person, artifact, site, organisation, account, family, area, river or lake that has this name." }),
    name: Type.String({ minLength: 1, description: "The latest one." }),
    language: Type.String({ description: "The language that it comes from. It can be that of earlier inhabitants." }),
    earlier: Type.Optional(
      Type.Array(
        Type.Object({
          name: Type.String({ minLength: 1 }),
          language: Type.String(),
          until: HistoryDate,
          event: Type.String({ description: "The event that brought the next name about." }),
        }),
        { minItems: 1, description: "Names that it had before, in order." },
      ),
    ),
    people: Type.String({ description: "The people who gave the name, as in the ruleset." }),
  },
  { title: "Name", description: "Names are kept apart from records, so that they can be replaced." },
);
export type NamedThing = Type.Static<typeof NamedThing>;
