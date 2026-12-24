import { useSettings } from "../state/settings";
import type { Language } from "../lib/settingsStore";
import * as common from "./sections/common";
import * as actions from "./sections/actions";
import * as screens from "./sections/screens";
import * as review from "./sections/review";
import * as grid from "./sections/grid";
import * as event from "./sections/event";
import * as shell from "./sections/shell";
import * as card from "./sections/card";
import * as report from "./sections/report";
import * as choose from "./sections/choose";
import * as done from "./sections/done";

const en = {
  common: common.en,
  /** Names of what can be done to photos, the same in every view. */
  actions: actions.en,
  /** Settings, save warning, quit, unsaved decisions. */
  screens: screens.en,
  /** Single view, compare, the photo viewer. */
  review: review.en,
  /** Grid, videos, media tabs, job progress. */
  grid: grid.en,
  /** Categories, labels, agenda, clocks, the event window. */
  event: event.en,
  /** The frame around every step: menu, shortcuts, errors. */
  shell: shell.en,
  card: card.en,
  report: report.en,
  choose: choose.en,
  done: done.en,
};

/** Every text of the UI. The Polish one must have all the English one has. */
export type Dict = typeof en;

const pl: Dict = {
  common: common.pl,
  actions: actions.pl,
  screens: screens.pl,
  review: review.pl,
  grid: grid.pl,
  event: event.pl,
  shell: shell.pl,
  card: card.pl,
  report: report.pl,
  choose: choose.pl,
  done: done.pl,
};

export type Lang = "en" | "pl";

export const dicts: Record<Lang, Dict> = { en, pl };

/** The language to show: the setting, or the system's when it is "auto"
 * (Polish for a Polish system, English otherwise). */
export function resolveLang(setting: Language, system?: string): Lang {
  if (setting !== "auto") return setting;
  const sys = system ?? (typeof navigator === "undefined" ? "en" : navigator.language);
  return /^pl\b/i.test(sys) ? "pl" : "en";
}

export function useLang(): Lang {
  const { settings } = useSettings();
  return resolveLang(settings.language);
}

/** The texts in the chosen language: `t.common.undo`, `t.common.photos(3)`. */
export function useT(): Dict {
  return dicts[useLang()];
}
