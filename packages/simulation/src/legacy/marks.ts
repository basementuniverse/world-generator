import type { Artifact, Ruleset } from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";

/**
 * Gives every artifact something that people know it by. Those that were made first choose first, so an
 * earlier year has the same ones.
 */
export function markArtifacts(
  { marks }: Ruleset,
  artifacts: readonly Artifact[],
  streams: RandomStreams,
): Artifact[] {
  const used = new Set<string>();
  const chosen = new Map<string, Artifact["mark"]>();
  const inOrder = [...artifacts].sort((a, b) =>
    isBefore(a.made, b.made) ? -1 : isBefore(b.made, a.made) ? 1 : 0,
  );
  for (const { id, kind, maker, owners } of inOrder) {
    const able = marks.filter(({ on }) => on.includes(kind));
    if (able.length === 0) continue;
    const free = able.filter((mark) => !used.has(`${kind} ${mark.id}`));
    const mark = streams.open(`legacy/${id}/mark`).pick(free.length > 0 ? free : able);
    used.add(`${kind} ${mark.id}`);
    const names = mark.names && { owner: owners[0]!.person, maker }[mark.names];
    chosen.set(id, { kind: mark.id, ...(names !== undefined && { names }) });
  }
  return artifacts.map((artifact) => {
    const mark = chosen.get(artifact.id);
    return mark ? { ...artifact, mark } : artifact;
  });
}
