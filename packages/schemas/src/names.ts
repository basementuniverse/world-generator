import Type from "typebox";

export const NamedThing = Type.Object(
  {
    id: Type.String({ description: "The settlement, realm, culture, person, artifact, site, organisation, account, family, area, river or lake that has this name." }),
    name: Type.String({ minLength: 1 }),
    people: Type.String({ description: "The people who gave the name, as in the ruleset." }),
  },
  { title: "Name", description: "Names are kept apart from records, so that they can be replaced." },
);
export type NamedThing = Type.Static<typeof NamedThing>;
