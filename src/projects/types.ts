import { getUiLanguage } from "../ui-language";
import type { RefObject } from "react";
import type { Controls } from "../coordination";
import type { ExperimentsController } from "../experiments-controller";
import type { SessionListing } from "../machines";
import type { OverviewGroup, OverviewMember, OverviewSource } from "../overview-data";
import type { Resources } from "../overview-resources";
import type { TerminalPane } from "../terminal-deck";
import type { SaveProject } from "./library";
import type { Project, ProjectDoc } from "./model";

export type ProjectSource = OverviewSource & {
  experiments: ExperimentsController;
  controls: Controls;
  resources: Resources;
  terminal: (key: string) => Pick<TerminalPane<unknown, unknown>, "terminal" | "active" | "browsing"> | undefined;
  refreshTarget: (machineId: string) => Promise<SessionListing>;
  writable: boolean;
  active: boolean;
};
export type ProjectActions = {
  open: (key: string) => void;
  openSpace: (id: string) => void;
  group: (id: string, tab?: "inbox" | "external") => void;
  workflow: (id: string) => void;
  room: (id: string) => void;
  now: number;
  ignore: (id: string) => void;
  plan?: (title: string, text: string) => void;
};
export type FileSample = { revision: string; text: string };
export type Context = {
  project: Project; source: ProjectSource; current: RefObject<ProjectSource>;
  actions: ProjectActions; save: SaveProject; edit: (doc: ProjectDoc) => void;
  receipt: (notice: import("./delivery").Notice) => void;
  inspectingQuota?: boolean;
  samples?: Map<string, FileSample>;
  sample?: (key: string, revision: string, text?: string) => void;
  desktop: boolean; resources: () => void; attention: () => void;
};
export type Catalog = { groups: OverviewGroup[]; members: OverviewMember[] };
export const errorMessage = (e: unknown) => e instanceof Error ? e.message : String(e);
export const unique = () => crypto.randomUUID();
export const seconds = () => Math.floor(Date.now() / 1000);
export const when = (n: number) => new Date(n * 1000).toLocaleString(getUiLanguage() === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
