import Type from "typebox";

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
