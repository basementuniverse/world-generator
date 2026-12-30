import Type, { type TSchema } from "typebox";

/** A kind followed by a short code, such as `settlement-7c2k9x4mq1t`. */
export const IdPattern = "^[a-z]+(-[a-z]+)*-[0-9a-z]{11}$";

/**
 * A relative path inside a bundle, with forward slashes. Every part starts with a letter or digit,
 * so a path can never leave the bundle's folder.
 */
export const FilePathPattern = "^[a-z0-9][a-z0-9._-]*(/[a-z0-9][a-z0-9._-]*)*$";

export const Id = Type.String({ pattern: IdPattern });

export const FilePath = Type.String({ pattern: FilePathPattern });

export const Version = Type.String({ pattern: "^\\d+\\.\\d+\\.\\d+$" });

export const Point = Type.Object({
  x: Type.Number({ description: "Metres east of the world's north-west corner." }),
  y: Type.Number({ description: "Metres south of the world's north-west corner." }),
});
export type Point = Type.Static<typeof Point>;

/**
 * One of a list of words that can become longer without raising the format version. The schema only
 * gives the known ones as examples, so a program that checks bundles accepts new ones too.
 */
export function OpenList<const T extends string>(
  known: readonly T[],
  { description }: { description?: string } = {},
) {
  return Type.Unsafe<T>(
    Type.String({
      examples: [...known],
      description: [description, `More can be added, so skip one that you do not know.`]
        .filter(Boolean)
        .join(" "),
    }),
  );
}

/**
 * The schema of a file that people write, as it is in a bundle. People get an error for a word that
 * is not known, because it is probably a mistake. In a bundle, it only means that the generator is
 * newer than the program that reads it.
 */
export function asFoundInBundle<S extends TSchema>(schema: S): S {
  return loosen(schema) as S;
}

function loosen(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(loosen);
  if (typeof value !== "object" || value === null) return value;
  const { additionalProperties, enum: known, ...rest } = value as Record<string, unknown>;
  return {
    ...Object.fromEntries(Object.entries(rest).map(([key, item]) => [key, loosen(item)])),
    ...(additionalProperties !== undefined &&
      additionalProperties !== false && { additionalProperties: loosen(additionalProperties) }),
    ...(known !== undefined && { type: "string", examples: known }),
  };
}
