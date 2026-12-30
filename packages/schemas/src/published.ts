import type { TSchema } from "typebox";
import { asFoundInBundle } from "./common.ts";
import { AccountBrief, AncientSiteBrief, ArtifactBrief, CommunityBrief, HookBrief, PersonBrief, SettlementBrief, SiteBrief } from "./briefs.ts";
import { Artifact, Culture, Grievance, HistoryEvent, Mine, Person, Power, Realm, Religion, Road, Settlement, TradeLeg, Treaty, War } from "./history.ts";
import { Account, Era, Hook, Organisation, Site, Story } from "./legacy.ts";
import { Area, Deposit, Lake, Place, River } from "./land.ts";
import { AncientSite, DeepHistory, Magic, Tale } from "./deep-history.ts";
import { Language } from "./languages.ts";
import { Manifest } from "./manifest.ts";
import { MapEntry } from "./maps.ts";
import { NamedThing } from "./names.ts";
import { Ruleset } from "./ruleset.ts";
import { SettingsFile } from "./settings.ts";

const BundleRuleset = asFoundInBundle(Ruleset);
const BundleDeepHistory = asFoundInBundle(DeepHistory);

/** The schemas written to `schemas/`, by file name. */
export const publishedSchemas: Record<string, TSchema> = {
  "account-brief.schema.json": AccountBrief,
  "account.schema.json": Account,
  "area.schema.json": Area,
  "artifact-brief.schema.json": ArtifactBrief,
  "artifact.schema.json": Artifact,
  "bundle-deep-history.schema.json": BundleDeepHistory,
  "bundle-ruleset.schema.json": BundleRuleset,
  "culture.schema.json": Culture,
  "ancient-site.schema.json": AncientSite,
  "deep-history.schema.json": DeepHistory,
  "deposit.schema.json": Deposit,
  "era.schema.json": Era,
  "hook.schema.json": Hook,
  "hook-brief.schema.json": HookBrief,
  "story.schema.json": Story,
  "event.schema.json": HistoryEvent,
  "grievance.schema.json": Grievance,
  "lake.schema.json": Lake,
  "language.schema.json": Language,
  "magic.schema.json": Magic,
  "manifest.schema.json": Manifest,
  "map.schema.json": MapEntry,
  "mine.schema.json": Mine,
  "name.schema.json": NamedThing,
  "organisation.schema.json": Organisation,
  "person-brief.schema.json": PersonBrief,
  "person.schema.json": Person,
  "place.schema.json": Place,
  "power.schema.json": Power,
  "realm.schema.json": Realm,
  "religion.schema.json": Religion,
  "river.schema.json": River,
  "road.schema.json": Road,
  "route.schema.json": TradeLeg,
  "ruleset.schema.json": Ruleset,
  "settings.schema.json": SettingsFile,
  "settlement.schema.json": Settlement,
  "site-brief.schema.json": SiteBrief,
  "settlement-brief.schema.json": SettlementBrief,
  "community-brief.schema.json": CommunityBrief,
  "ancient-site-brief.schema.json": AncientSiteBrief,
  "site.schema.json": Site,
  "tale.schema.json": Tale,
  "treaty.schema.json": Treaty,
  "war.schema.json": War,
};

/** The schema that each JSON file in a bundle follows, by path. */
export const bundleFileSchemas: Record<string, TSchema> = {
  "deep-history.json": BundleDeepHistory,
  "manifest.json": Manifest,
  "ruleset.json": BundleRuleset,
};

/** The schema that each line follows, for files in a bundle that hold one JSON value per line. */
export const bundleLineSchemas: Record<string, TSchema> = {
  "briefs/accounts.ndjson": AccountBrief,
  "briefs/artifacts.ndjson": ArtifactBrief,
  "briefs/hooks.ndjson": HookBrief,
  "briefs/people.ndjson": PersonBrief,
  "briefs/sites.ndjson": SiteBrief,
  "briefs/settlements.ndjson": SettlementBrief,
  "briefs/communities.ndjson": CommunityBrief,
  "briefs/ancient-sites.ndjson": AncientSiteBrief,
  "history/events.ndjson": HistoryEvent,
  "land/areas.ndjson": Area,
  "land/deposits.ndjson": Deposit,
  "land/lakes.ndjson": Lake,
  "land/places.ndjson": Place,
  "land/rivers.ndjson": River,
  "legacy/accounts.ndjson": Account,
  "legacy/eras.ndjson": Era,
  "legacy/hooks.ndjson": Hook,
  "legacy/stories.ndjson": Story,
  "legacy/grievances.ndjson": Grievance,
  "legacy/tales.ndjson": Tale,
  "maps/index.ndjson": MapEntry,
  "languages/languages.ndjson": Language,
  "names/names.ndjson": NamedThing,
  "records/ancient-sites.ndjson": AncientSite,
  "records/artifacts.ndjson": Artifact,
  "records/cultures.ndjson": Culture,
  "records/magic.ndjson": Magic,
  "records/mines.ndjson": Mine,
  "records/organisations.ndjson": Organisation,
  "records/people.ndjson": Person,
  "records/powers.ndjson": Power,
  "records/realms.ndjson": Realm,
  "records/religions.ndjson": Religion,
  "records/roads.ndjson": Road,
  "records/routes.ndjson": TradeLeg,
  "records/settlements.ndjson": Settlement,
  "records/sites.ndjson": Site,
  "records/treaties.ndjson": Treaty,
  "records/wars.ndjson": War,
};
