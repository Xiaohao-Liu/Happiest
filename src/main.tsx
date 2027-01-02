import { WorkspaceNotice, WorkspaceSettings } from "./workspace-settings";
import { retainedProcesses } from "./workspace-migration";
import { hosted, viewOnlyWorkspace, canScheduleLocally, workspaceState } from "./workspace-client";
import { useWorkspaceAccess, useWorkspaceSync, useReviewLease } from "./workspace-hooks";
import { mergePairedMetadata, collapsedGroupsKey, pinnedGroupsKey, machineRemovalsKey, removedMachine,
  type MachineRemovals, type SharedSpaces, type WorkspaceMetadata, type PhonePair, type WorkspaceSync } from "./paired-metadata";
import { workspaceStorage as localStorage } from "./workspace-storage";
import { cleanSyncedSessions, withoutRemovedKeys, withoutRemovedSessions, type SyncedSessionData } from "./sync-cleanup";
import { readPinRecords, pinRecordsKey, newerPin, type SessionRecord, type RecentSession, type PinRecord } from "./session-pins";
import { useMenuBar, revealMenuItem } from "./menu-bar";
import { useOverview, overviewId, overviewSpace, OverviewButton } from "./overview";
import { AnnotationEditor } from "./preview-annotation-notes";
import { AboutSettings } from "./about-settings";
import { getUiLanguage, setUiLanguage, uiText, type UiLanguage } from "./ui-language";
import { Channel, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowLeft, ArrowRight, BookOpen, ChevronDown, ChevronRight, CircleAlert, ClipboardCheck, Copy, Folder, Ghost, Info,
  Keyboard, Link2, LoaderCircle, LogOut, PanelsTopLeft, PanelRightClose, PanelRightOpen, Pin, Plus, QrCode, RefreshCw, Server,
  Tag, Terminal as TerminalIcon, X,
} from "lucide-react";
import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Dialog } from "./dialog";
import { MachineGroupSettings } from "./machine-group-settings";
import { gatewayChain, agentMachine, fleetMachines, machineSessionStats, registeredHosts } from "./machine-groups";
import { MachineOverviewDialog } from "./machine-overview-dialog";
import { checkTailnetOffline, useTailnetOffline, withTailscaleHint } from "./tailscale-devices";
import { PendingButton } from "./async-feedback";
import { MachineConnectionForm, type HostKey, type MachineAuth } from "./machine-connection-form";
import { useMachineConnectionOptions, type SshChallenge } from "./machine-connection-options";
import type { SessionFileBrowsing } from "./remote-details";
import { MachineSettings } from "./machine-settings";
import { SettingsDialog, type SettingsDestination } from "./settings-dialog";
import { AddContextFile, clipboardImageName, ContextFileList, ContextFilePicker, fileData, fileReference, type ContextFiles } from "./terminal-tools";
import { TerminalContextMenu } from "./terminal-clipboard";
import { RetainedSpaceViews, useRetainedSpaceFocus, useRetainedSpaceScroll, useSpaceState } from "./retained-space";
import { useRestoreSpaceTerminals } from "./space-terminal-restore";
import { runWorkspaceOperation } from "./workspace-operation";
import { TerminalPool, terminalStream, type TerminalEvent } from "./terminal-pool";
import { terminalBytes } from "./terminal-bytes";
import { fitTerminalPane, MirrorSize, sessionDragType, slots, TerminalDeck, TerminalPaneView, useTerminalLayout, useTerminalPanes, type Slot, type TerminalPane } from "./terminal-deck";
import { broadcastSharedSync, currentWindowLabel, openNewWorkbenchWindow, PaneTakenOverlay, useMultiWindowBridge, windowStorageKey } from "./multi-window";
import { createSharedSyncGuard, serializeSharedSpaces, stripActiveSpace, writePerWindowActiveSpace } from "./shared-sync";
import { TmuxInstallPanel } from "./tmux-install-panel";
import { ShortcutSettings, shortcutAccelerator, shortcutBinding, shortcutText, useNavigationShortcuts, useShortcuts } from "./workbench-shortcuts";
import { SessionHistory, type HistoryItem } from "./session-history";
import { usePhoneWorkspace } from "./phone-workspace";
import { keepUnchanged } from "./polling-value";
import { useHostWorkspace, usePublishPairedSpaces } from "./paired-workspace";
import { SessionCloudBackground } from "./session-cloud-background";
import { archivedKey, useSessionArchives } from "./session-archives";
import { SessionActions } from "./session-actions";
import { SessionIdCopy } from "./session-id-copy";
import { useNativeSpaceKeys } from "./native-space-keys";
import { SessionManagement } from "./session-management";
import { SessionSearch } from "./session-search";
import { EphemeralSessionHint, MachineRemovalDialog, MachineRenameDialog, SessionEditDialog, SessionExitDialog } from "./session-dialogs";
import { removeWorktree, useWorktreeDraft, WorktreeStatus, WorktreeTag, type WorktreeRemovalChoice } from "./worktree-ui";
import { forgetReviews, InspectorTabs, ReviewButton, ReviewHost } from "./review-panel";
import { stageAttachedDraft, stageApproval, readyRecipient, guardedAgyPaste } from "./tied-delivery";
import { autoCandidates, useTiedAuto } from "./tied-auto";
import { otherTiedQueues, tiedApprovalQueue } from "./tied-queue";
import { useTiedMemberRequests } from "./tied-spawn";
import { useDiaDesign } from "./dia-design";
import { sidebarDesignTargets } from "./design-targets";
import { jumpPlaces, SessionNameField, setNewSessionName, takeNewSessionName, type SettingsPage } from "./jump-places";
import { forgetSessionGit, groupingDirectory, rememberSessionGit, sessionGit } from "./worktrees";
import { SidebarToolbar, SidebarTools } from "./sidebar-toolbar";
import { SpaceDots, SpaceSwitcher, useSpaceSwipe } from "./space-switcher";
import { interfaceScaleOptions } from "./workbench-scale";
import { archiveSpace, defaultSpace, defaultSpaceView, pruneRemovedSessions, noteTieEdits, readSpaces, sessionSpace, spacesKey, type Spaces } from "./spaces";
import { mergeTiedTags, readTiedGroups, type TiedGroup } from "./tied-sessions";
import { TiedBranches, TiedMemberStrip, TiedMonitorSummary, TiedMonitorTime, useTiedBoardClock, type TiedBoardSession } from "./tied-board";
import { initialMonitor, type MonitorConfig, type ProjectMemoryState } from "./tied-monitor";
import { SessionTiedFields } from "./session-tied-fields";
import { saveCouncilGroup } from "./council";
import { bridgePeer, useTiedBridge } from "./tied-bridge";
import { tiedRegistration, useTiedInboxes } from "./tied-inboxes";
import { tiedEndpoint, useTiedRooms } from "./tied-room-host";
import { RoomButton, RoomPanels, requestRooms, roomName, useRoomPanel } from "./tied-room-panel";
import { roomArtifactSource } from "./room-artifacts";
import { TiedSettings, type TiedSettingsTab } from "./tied-settings";
import { createAgentSession, SessionRotation, type SessionTie } from "./session-rotation";
import { SessionAgentChoices } from "./session-agent-choices";
import { VeryHappyProbe, useVeryHappy } from "./very-happy";
import { PluginsSettings } from "./todos"; import { openTodos, SidebarTodos, TodosPopover } from "./todos-drawer";
import { useOverleaf } from "./overleaf-controller";
import { OverleafChooser, OverleafIcon } from "./overleaf-settings";
import { OverleafDivider, OverleafEditor, OverleafPdf, useOverleafWorkspace } from "./overleaf-workspace";
import { useTodos } from "./todos-controller";
import { tiedExchange, tiedSettingsExchange, type HostOperation, type MemoryOperation, type TiedHost, type TiedHostCandidate, type TiedInbox, type TiedMessage, type TiedBridgeOperation } from "./tied-exchange";
import { SpaceSettings } from "./space-settings";
import { SpaceQuotas, spaceQuotaTargets } from "./space-quotas";
import { useSpaceActivity } from "./space-activity";
import { SidebarActivity } from "./sidebar-activity";
import { ExperimentBoard, ExperimentToolbar, experimentStagedMessage } from "./experiments";
import { type Coordination } from "./coordination";
import { useDeliveryQueue, track, record } from "./work-log";
import { useExperiments } from "./experiments-controller";
import { SidebarRows, visibleMemberStrips } from "./sidebar-rows";
import { useSidebarReveal } from "./sidebar-reveal";
import { RailActivityPopover, RailHoverCard, RailSessionTile, RailStatusIcon, type RailCardData, type RailCardState, type RailStatus, type RailTiedInfo } from "./sidebar-rail";
import { AgentLogo } from "./agent-logo";
import { agentAvailable, agentNames, agents, type Agent, type AgentAvailability } from "./agents";
import { compactDirectory } from "./directory-label";
import { DirectoryLabel } from "./directory-label-view";
import { PanelResize, type SidebarWidths } from "./panel-resize";
import { terminalFilePath } from "./terminal-links";
import { useSessionFileDrop } from "./session-file-drop";
import { formatDroppedPath } from "./terminal-drop-path";
import { SelectField } from "./select-field";
import { PortLinkPrompt, loopbackLink, type LoopbackLink } from "./port-links";
import {
  readSavedWebPreviews, usePreviewRefreshShortcut, WebPreview, WebPreviewShelf,
  type ListedWebPreview, type WebPreviewEntry,
} from "./web-preview";
import { initialDockedPreview, useWorkbenchWebPreviews } from "./workbench-web-previews";
import { sessionIsLive, useViewedSession, waitingIcon, waitingLabel } from "./agent-attention";
import { isUnreadActivityNotice, useAgentCompletions, type AgentNotice } from "./agent-completions";
import { WorkbenchSettings, type WorkbenchDefaults } from "./workbench-settings";
import { androidClient, invoke, macTerminal, mobileClient } from "./native";
import { MobileKeys, MobileConnections, MobileSearch, MobileTerminalMenu } from "./phone-workbench";
import { terminalFontKey, defaultTerminalFont, minTerminalFont, maxTerminalFont, readTerminalFont } from "./terminal-font";
import { TerminalReturn, useAndroidBackNavigation } from "./back-navigation";
import { useAndroidWindow } from "./android-window";
import { MacSync, PhoneSync, syncUnavailable, useAndroidUpdate, type SyncConnection } from "./lan-sync";
import { parseTags, readPreference, terminalThemes, type SessionDetails, type Theme } from "./preferences";
import { rememberOutput, remapSessionOutputs, type SessionOutput } from "./session-outputs";
import {
  automaticTitle, emptyEndpoint, endpointId, endpointKey, hostId, machineAddress, machineName, profilesKey, readEndpoint, readLegacyPins, readProfiles,
  sessionKey, type Endpoint, type MachineStoreSnapshot, type Profile, type Session, type SessionListing, type TmuxInstall,
} from "./machines";
import { shouldMarkMachineUnreachable, useSessionPolling } from "./session-polling";
import { useNearbyMacs } from "./nearby-macs";
import "@xterm/xterm/css/xterm.css";
import "./style.css";
import "./desktop.css";
import "./phone-workbench.css";
import "./overview.css";
import "./overview-dashboard.css";
import "./overview-resources.css";
import { remapSessionKey, remapSharedSpaceMachine } from "./space-mapping";
import { nativeContext, useDesktop, useAppearance } from "./desktop";
const RemoteDetails = lazy(() => import("./remote-details"));
const nativeChrome = !mobileClient && isTauri() && navigator.platform.startsWith("Mac");
const supportsVeryHappy = nativeChrome || (isTauri() && mobileClient);
const windowDrag = nativeChrome ? "deep" : undefined;
const wideWorkbench = matchMedia("(min-width: 721px)");

type WorkspaceSession = Session & { machine: Profile; machineId: string; needsConnection?: boolean };
type WorkspacePane = TerminalPane<WorkspaceSession, Profile>;
function canResumeSession(session: WorkspaceSession) {
  return session.exited && (Boolean(session.agentSessionId) || session.agent === "codex" || session.agent === "claude");
}

type LocalMachine = { host: string; username: string; listing: SessionListing };
type ProvisionResult = { agents: AgentAvailability; issues: string[] };
type Connection = SessionListing & { remembered: boolean; warning: string | null };
type MobileLayout = "phone" | "hd";
const mobileLayoutKey = "happiest.mobileLayout";
const interfaceScaleKey = "happiest.hdInterfaceScale";
// One Android APK serves phones and tablets: large screens (shortest side ≥ 600 dp) start in the HD layout.
// The layout setting overrides this once chosen.
const defaultMobileLayout = import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT === "hd" || import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT === "phone"
  ? import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT
  : Math.min(screen.width, screen.height) >= 600 ? "hd" : "phone";

type TemporaryShell = { id: string; machine: Profile; space: string; screen: string; pending: string[]; pendingSize: number; agent?: Agent; cwd?: string };
type Login = { method: "interactive" } | { method: "password"; password: string } | { method: "key"; privateKey: string; passphrase: string };

const recentSessionsKey = "happiest.recentSessions";
const webPreviewsKey = windowStorageKey("happiest.webPreviews");
const sidebarWidthsKey = windowStorageKey("happiest.sidebarWidths");
const sidebarCollapsedKey = windowStorageKey("happiest.sidebarCollapsed");
const sidebarNarrowKey = windowStorageKey("happiest.sidebarNarrow");
const themeKey = "happiest.theme";
const defaultsKey = "happiest.workbenchDefaults";
const sessionDetailsKey = "happiest.sessionDetails";
const sessionRefreshInterval = 8_000;
const knownSessionActivity = new Set(["idle", "running", "background", "waiting", "unknown"]);
const syncAddressKey = "happiest.syncMacAddress";
const syncMacProfileKey = "happiest.syncMacProfile";
const sharedMacSessionsKey = "happiest.syncMacSessions";
const syncedSessionDataKey = "happiest.syncedSessionData";
const emptyContextFiles: ContextFiles = { paths: [], uploading: false, error: "" };
const tiedCollapseKey = (id: string) => "tied:" + id;

function describe(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return uiText("操作失败。", "The operation failed.");
}

function isHostKey(error: unknown): error is HostKey {
  return Boolean(error && typeof error === "object" && "kind" in error && error.kind === "hostKey");
}

function App({ initialPreview }: { initialPreview?: WebPreviewEntry }) {
  const { offline: hostOffline, writable: workspaceWritable } = useWorkspaceAccess();
  const [wasRetained] = useState(() => hosted() || mobileClient ? () => false : retainedProcesses());
  const [language, setLanguage] = useState(getUiLanguage);
  function changeLanguage(next: UiLanguage) {
    setUiLanguage(next);
    setLanguage(next);
  }
  const [sidebarWidths, setSidebarWidths] = useState(() => readPreference<SidebarWidths>(sidebarWidthsKey, {}));
  const [sidebarNarrow, setSidebarNarrow] = useState(() => readPreference(sidebarNarrowKey, false));
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => readPreference<boolean>(sidebarCollapsedKey, false));
  const [railCard, setRailCard] = useState<RailCardState | null>(null);
  const railCardTimers = useRef<{ open?: number; close?: number }>({});
  const [fullscreen, setFullscreen] = useState(false);
  const sidebarPanel = useRef<HTMLElement>(null);
  const revealTiedKey = useRef<string | null>(null);
  usePreviewRefreshShortcut(nativeChrome);
  const [mobileLayout, setMobileLayout] = useState<MobileLayout>(() => readPreference(mobileLayoutKey, defaultMobileLayout) === "hd" ? "hd" : "phone");
  const [hdInterfaceScale, setHdInterfaceScale] = useState(() => {
    const value = readPreference<number>(interfaceScaleKey, 100);
    return interfaceScaleOptions.find((option) => option === value) ?? 100;
  });
  const hdAndroid = androidClient && mobileLayout === "hd";
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (hdAndroid) {
      root.style.setProperty("--interface-scale", String(hdInterfaceScale / 100));
      localStorage.setItem(interfaceScaleKey, JSON.stringify(hdInterfaceScale));
    }
    return () => { root.style.removeProperty("--interface-scale"); };
  }, [hdAndroid, hdInterfaceScale]);
  const [settingsTab, setSettingsTab] = useState<SettingsDestination | null>(() => workspaceState().recovery ? "workspace" : null);
  const openSettings = () => setSettingsTab(mobileClient ? "index" : "general");
  const pluginsOpen = settingsTab === "todos" || settingsTab === "plugins" || settingsTab === "veryHappy";
  const [storedSpaces, setSpaces] = useState(() => readSpaces<SessionRecord>());
  const [overviewOrigin, setOverviewOrigin] = useState<string>();
  const onOverview = storedSpaces.active === overviewOrigin;
  const spaces = onOverview ? { ...storedSpaces, active: overviewId } : storedSpaces;
  useEffect(() => { if (!onOverview) setOverviewOrigin(undefined); }, [onOverview]);
  const spaceIds = [overviewId, ...spaces.items.map(({ id }) => id)];
  const navigableSpaces = [overviewSpace(), ...spaces.items.filter(({ id }) => id !== archiveSpace)];
  useRetainedSpaceFocus(nativeChrome, spaces.active, spaceIds);
  const previews = useWorkbenchWebPreviews(nativeChrome, webPreviewsKey, spaces.active, initialPreview);
  const spaceWebPreviews = previews.docked.filter((item) => item.space === spaces.active);
  const webPreview = spaceWebPreviews.find(({ key, dormant }) => key === previews.activeKey && !dormant);
  const deckLayout = useTerminalLayout(spaces.active);
  const paneBank = useTerminalPanes<WorkspaceSession, Profile>(spaces.active, spaceIds);
  const { panes, allPanes, workspacePanel, inspectorPanel, previewPanel } = paneBank;
  const [windowHeight, setWindowHeight] = useState(window.innerHeight);
  const layoutSupported = nativeChrome || hdAndroid;
  const splitTerminals = layoutSupported && deckLayout.value.split && windowHeight >= 405 * (hdAndroid ? hdInterfaceScale / 100 : 1);
  const focusedSlot = layoutSupported ? deckLayout.value.focus : 0;
  const focusedPane = panes[focusedSlot];
  const focusedPaneRef = useRef(focusedPane);
  focusedPaneRef.current = focusedPane;
  const { selected, temporary, link, readOnly, terminalBrowsing } = focusedPane.state.current;
  const { terminal, active, area: terminalArea, gestures: touchControls, browsing: browsingTerminal } = focusedPane;
  useEffect(() => {
    const resize = () => setWindowHeight(window.innerHeight);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  const [keyboardSpacePreview, setSpacePreview] = useState<string | null>(null);
  const [trackpadSpacePreview, setTrackpadSpacePreview] = useState<string | null>(null);
  const spacePreview = keyboardSpacePreview ?? trackpadSpacePreview;
  const spaceSwipePanel = useSpaceSwipe(mobileClient, navigableSpaces, spaces.active, focusSpace);
  const [moving, setMoving] = useState<{ session: WorkspaceSession; destination: string } | null>(null);
  const lastSpaceSession = useRef(new Map<string, string>());
  const [defaults, setDefaults] = useState<WorkbenchDefaults>(() => ({
    defaultAgent: "claude", dockDetails: true, rememberSsh: mobileClient, agentNotices: true,
    activityLayout: "expanded", activityAnimation: true,
    ...readPreference<Partial<WorkbenchDefaults>>(defaultsKey, {}),
  }));
  const clipboardEnabled = useRef(true);
  clipboardEnabled.current = defaults.allowTerminalClipboard !== false;
  const dockPreference = useRef(defaults.dockDetails);
  dockPreference.current = defaults.dockDetails;
  const [portLink, setPortLink] = useState<{ machine: Profile; link: LoopbackLink; session?: string } | null>(null);
  const [openingPortLink, setOpeningPortLink] = useState(false);
  const [wideLayout, setWideLayout] = useState(wideWorkbench.matches);
  const nearby = useNearbyMacs(androidClient);
  const [syncCandidate, setSyncCandidate] = useState("");
  const [macStatus, setMacStatus] = useState({ active: false, devices: 0 });
  const [syncPaired, setSyncPaired] = useState(false);
  const syncDisplayName = useRef("");
  const [syncAddress, setSyncAddress] = useState(() => readPreference(syncAddressKey, ""));
  const [macTerminalAccess, setMacTerminalAccess] = useState<boolean>();
  const [syncMacProfileId, setSyncMacProfileId] = useState(() => readPreference(syncMacProfileKey, "") ||
    readPreference<RecentSession[]>(sharedMacSessionsKey, [])[0]?.machineId ||
    (readProfiles().filter((profile) => profile.syncMac).map(endpointId)[0] ?? ""));
  const currentMacProfile = useRef(syncMacProfileId);
  const [sharedMacSessions, setSharedMacSessions] = useState<RecentSession[]>(() => readPreference(sharedMacSessionsKey, []));
  const androidUpdate = useAndroidUpdate(syncPaired);
  const [syncConnection, setSyncConnection] = useState<SyncConnection>(syncAddress ? "offline" : "checking");
  const [syncedSessionData, setSyncedSessionData] = useState<SyncedSessionData>(() => {
    const { details, sessionCatalog, pendingLegacyRemovalKeys, archives } = readPreference<
      SyncedSessionData & { archives?: Pick<SessionRecord, "machineId" | "id">[] }
    >(syncedSessionDataKey, {});
    return { details, sessionCatalog, pendingLegacyRemovalKeys: pendingLegacyRemovalKeys ?? archives?.map(sessionKey) };
  });
  const macWasOffline = useRef(false);
  const acknowledgedSpaceRevision = useRef(0);
  const syncRevision = useRef(0);
  const syncing = useRef<Promise<void> | null>(null);
  const [endpoint, setEndpoint] = useState(readEndpoint);
  const [machineRemovals, setMachineRemovals] = useState<MachineRemovals>(() => readPreference(machineRemovalsKey, {}));
  const currentMachineRemovals = useRef(machineRemovals);
  currentMachineRemovals.current = machineRemovals;
  const [profiles, setProfiles] = useState<Profile[]>(() => {
    const profiles = readProfiles().filter(profile => profile.local || !removedMachine(readPreference<MachineRemovals>(machineRemovalsKey, {}), profile, endpointId(profile)));
    if (!hosted() || !hostOffline) return profiles;
    const host = workspaceState().link!;
    const machines = readPreference<{ id: string; name: string }[]>("happiest.workspaceMachines", []);
    return [{ local: true, host: host.name, port: "", username: "", name: host.name, remembered: false }, ...profiles,
      ...machines.map(m => ({ veryHappy: m.id, name: m.name, host: m.name, username: "Very Happy", port: "", remembered: false }))];
  });
  const tailnetOffline = useTailnetOffline(nativeChrome && profiles.some(({ tailscale }) => Boolean(tailscale)));
  const withMachineName = (item: ListedWebPreview): ListedWebPreview => {
    const machine = profiles.find((profile) => endpointId(profile) === item.source.machineId);
    return machine ? { ...item, source: { ...item.source, machineName: machineName(machine) } } : item;
  };
  const listedWebPreviews = [
    ...spaceWebPreviews.map((item) => withMachineName({ ...item, status: item.key === previews.activeKey ? "right" : "minimized" })),
    ...previews.floating.map(({ label, url, source, minimized }) => withMachineName({
      key: label, url, source: source ?? { machineId: "local", machineName: uiText("本机", "This Mac") }, status: minimized ? "minimized" : "window",
    })),
  ];
  const [machineStoreReady, setMachineStoreReady] = useState(false); const pinnedHosts = useRef(new Set(Object.keys(readLegacyPins())));
  const currentProfiles = useRef(profiles);
  currentProfiles.current = profiles;
  const [recent, setRecent] = useState<RecentSession[]>(() => readPreference(recentSessionsKey, []));
  const pendingGroupTerminal = useRef<string | null>(null);
  const pendingSession = useRef<WorkspaceSession | null>(null);
  const outgoingMetadata = useRef<WorkspaceMetadata>({ profiles: [], recent: [] });
  outgoingMetadata.current = {
    profiles: profiles.filter((profile) => !profile.local && !profile.syncMac && !profile.veryHappy).slice(0, 128)
      .map(({ host, port, username, name, updatedAt, tailscale }) => ({ host, port, username, name, updatedAt, tailscale })),
    recent: recent.filter((session) => !session.machineId.startsWith("vh:") && session.machineId !== "local" && !profiles.some((profile) => profile.syncMac && endpointId(profile) === session.machineId)).slice(0, 64),
    machineRemovals,
  };
  const [keychain, setKeychain] = useState(false);
  const keychainCheck = useRef<Promise<boolean> | null>(null);
  const [remember, setRemember] = useState(defaults.rememberSsh);
  const [useSaved, setUseSaved] = useState(true);
  const [auth, setAuth] = useState<MachineAuth>("password");
  const [sshChallenge, setSshChallenge] = useState<SshChallenge | null>(null);
  const [verifiedHost, setVerifiedHost] = useState<{ trusted?: string } | null>(null);
  const connectionOptions = useMachineConnectionOptions();
  const [secret, setSecret] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [pendingKey, setPendingKey] = useState<HostKey | null>(null);
  const [fleetOpen, setFleetOpen] = useState(false);
  const [installing, setInstalling] = useState<Map<string, Agent | null>>(() => new Map());
  const [installIssues, setInstallIssues] = useState<Record<string, string[]>>({});
  const installations = useRef(new Map<string, Agent | null>());
  const [machineForm, setMachineForm] = useState<"add" | "connect" | null>(null);
  const [sessionMode, setSessionMode] = useState<"history" | "new" | "ephemeral">("new");
  const [ephemeralCwd, setEphemeralCwd] = useState("");
  const [tieTarget, setTieTarget] = useState<string | null>(null);
  const [tieContext, setTieContext] = useState<string | null>(null);
  const [newTieRole, setNewTieRole] = useState("");
  const [newTieMonitor, setNewTieMonitor] = useState(() => initialMonitor());
  const [tiedSettingsTab, setTiedSettingsTab] = useState<TiedSettingsTab>("collaboration");
  const [tiedSettingsId, setTiedSettingsId] = useState<string | null>(null);
  const [tiedInboxes, setTiedInboxes] = useState<Record<string, TiedInbox>>({});
  const tiedInboxRevision = useRef(0);
  const [tiedError, setTiedError] = useState("");
  const [autoFilled, setAutoFilled] = useState<string[]>([]);
  const [tiedBusy, setTiedBusy] = useState(false);
  const [sessionForm, setSessionForm] = useState<"agent" | "temporary" | null>(null);
  const [temporaryShell, setTemporaryShell] = useState<TemporaryShell | null>(null);
  const liveTemporary = useRef<TemporaryShell | null>(null);
  const [renamingMachine, setRenamingMachine] = useState<Profile | null>(null);
  const [machineDraft, setMachineDraft] = useState("");
  const [removalsReady, setRemovalsReady] = useState(!isTauri());
  const [exitForm, setExitForm] = useState<WorkspaceSession | null>(null);
  const [machineRemoval, setMachineRemoval] = useState<Profile | null>(null);
  const [connectedMachine, setConnectedMachine] = useState<Endpoint | null>(null);
  const [listings, setListings] = useState<Record<string, SessionListing>>({});
  const currentListings = useRef(listings);
  currentListings.current = listings;
  const [unreachable, setUnreachable] = useState<Set<string>>(() => new Set());
  const [machineChecks, setMachineChecks] = useState<Record<string, "checking" | "reachable" | "unreachable">>({});
  const [pinRecords, setPinRecords] = useState(readPinRecords);
  const currentPins = useRef(pinRecords);
  currentPins.current = pinRecords;
  const acknowledgedPins = useRef(new Map<string, PinRecord>());
  const [contextFiles, setContextFiles] = useState<Record<string, ContextFiles>>({});
  const [filePickerKey, setFilePickerKey] = useState<string | null>(null);
  const filePickerArea = useRef<HTMLDivElement>(null);
  const fileTransfers = useRef(new Set<string>());
  const [terminalTip, setTerminalTip] = useState<{ attachmentId: string; text: string } | null>(null);
  const [sessionTarget, setSessionTarget] = useState("");
  const [details, setDetails] = useState<Record<string, SessionDetails>>(() => readPreference(sessionDetailsKey, {}));
  const detailsRef = useRef(details); detailsRef.current = details;
  const spacesRef = useRef(spaces); spacesRef.current = spaces;
  const sharedSync = useRef(createSharedSyncGuard(localStorage, (key) => { if (nativeChrome && !hosted()) broadcastSharedSync(key); }));
  const [editing, setEditing] = useState<WorkspaceSession | null>(null);
  const [inspector, setInspector, spaceInspectors] = useSpaceState<{ machine: Profile; session?: WorkspaceSession; initialTab?: "files" | "forwarding"; file?: { path: string; request: number }; chooseFile?: number; showFiles?: number } | null>(spaces.active, null);
  const sessionBrowsing = useRef(new Map<string, SessionFileBrowsing>());
  const sessionInspectors = useRef(new Map<string, {
    open: boolean; docked: boolean; width?: number; session: WorkspaceSession; file?: { path: string; request: number };
  }>());
  const fileLinkRequest = useRef(0);
  const [inspectorDocked, setInspectorDocked] = useSpaceState(spaces.active, false);
  const [inspectorWidth, setInspectorWidth] = useSpaceState<number | undefined>(spaces.active, undefined);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>(() => {
    const saved = readPreference<unknown>(collapsedGroupsKey, []);
    return Array.isArray(saved) ? saved.filter((key) => typeof key === "string") : [];
  });
  const [pinnedGroups, setPinnedGroups] = useState<string[]>(() => {
    const saved = readPreference<unknown>(pinnedGroupsKey, []);
    return Array.isArray(saved) ? saved.filter((key) => typeof key === "string") : [];
  });
  const sharedSpacesRef = useRef<SharedSpaces>({ ...storedSpaces, collapsedGroups, pinnedGroups });
  sharedSpacesRef.current = { ...storedSpaces, collapsedGroups, pinnedGroups };
  useEffect(() => {
    const valid = new Set((spaces.ties ?? []).map(({ id }) => tiedCollapseKey(id)));
    const next = collapsedGroups.filter((key) => !key.startsWith("tied:") || valid.has(key));
    if (next.length !== collapsedGroups.length) {
      setCollapsedGroups(next);
      localStorage.setItem(collapsedGroupsKey, JSON.stringify(next));
    }
  }, [spaces.ties, collapsedGroups]);
  const [draftName, setDraftName] = useState("");
  const [draftTags, setDraftTags] = useState("");
  const sidebarSpaceId = spacePreview && spaceIds.includes(spacePreview) ? spacePreview : spaces.active, previewOverview = sidebarSpaceId === overviewId;
  const [spaceSettingsId, setSpaceSettingsId] = useState<string>();
  const spaceBeingEdited = spaces.items.find((space) => space.id !== archiveSpace && space.id === spaceSettingsId);
  const committedSpace = spaces.items.find((space) => space.id === spaces.active);
  const appearance = useAppearance(committedSpace?.appearance);
  const { theme, setTheme, effective: effectiveTheme, terminal: terminalMode } = appearance;
  const spaceColor = committedSpace?.color ?? "default";
  const previewSpaceColor = spaces.items.find((space) => space.id === sidebarSpaceId)?.color ?? "default";
  const [agent, setAgent] = useState<Agent>(defaults.defaultAgent);
  const [cwd, setCwd] = useState("");
  const worktreeDraft = useWorktreeDraft({ machineId: sessionTarget, cwd, role: newTieRole, agent,
    available: sessionForm === "agent" && sessionMode === "new" && Boolean(sessionTarget) && !profiles.find((item) => endpointId(item) === sessionTarget)?.syncMac });
  const [newSessionTags, setNewSessionTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sessionShown, setShowTerminal] = useSpaceState(spaces.active, false), showTerminal = !onOverview && sessionShown;
  useAndroidBackNavigation(() => {
    if (onOverview) { if (!overview.goBack()) focusSpace(storedSpaces.active); return true; }
    if (!showTerminal) return false;
    if (!busy && !controlBusy.current) backToSessions();
    return true;
  });
  const [fontSize, setFontSize] = useState(readTerminalFont);

  useEffect(() => {
    if (!nativeChrome) return;
    const window = getCurrentWindow();
    let mounted = true;
    let unlisten: (() => void) | undefined;
    const updateFullscreen = () => {
      void window.isFullscreen().then((value) => { if (mounted) setFullscreen(value); }).catch(() => {});
    };
    updateFullscreen();
    void window.onResized(updateFullscreen).then((stop) => {
      if (mounted) unlisten = stop;
      else stop();
    }).catch(() => {});
    return () => { mounted = false; unlisten?.(); };
  }, []);

  const sidebarScroll = useRetainedSpaceScroll(sidebarSpaceId, spaceIds);
  const [terminals] = useState(() => new TerminalPool());
  const controlBusy = useRef(false);
  const controlRevision = useRef(0);
  const initialLoads = useRef(new Map<string, Promise<SessionListing | undefined>>());
  const connectedId = connectedMachine ? endpointId(connectedMachine) : null;
  const tmuxInstall = connectedId ? listings[connectedId]?.tmuxInstall : null;
  const connectedProfiles = profiles.filter((machine) => Boolean(listings[endpointId(machine)]) && !unreachable.has(endpointId(machine)));
  const topLevelMachines = profiles.filter(agentMachine);
  const temporaryMachines = connectedProfiles.filter((machine) => agentMachine(machine) && !machine.syncMac);
  const syncedDetails = Object.fromEntries(Object.entries(syncedSessionData.details ?? {}).flatMap(([key, detail]) => {
    if (!key.startsWith('["local",')) return [[key, detail] as const];
    if (!syncMacProfileId) return [];
    const [, id] = JSON.parse(key) as [string, string];
    return [[sessionKey({ machineId: syncMacProfileId, id }), detail] as const];
  }));
  const displayDetails = { ...syncedDetails, ...details };
  const removedKeys = new Set(spaces.sessionRemovals);
  const removedPins = new Set((spaces.sessionRemovals ?? []).map((key) => remapSessionKey(key, syncMacProfileId, "local")));
  const hiddenKeys = new Set([...removedKeys, ...(syncedSessionData.pendingLegacyRemovalKeys ?? [])
    .map((key) => remapSessionKey(key, "local", syncMacProfileId || "local"))]);
  const readyMachines = topLevelMachines.filter(machine => machine.veryHappy ||
    (connectedProfiles.includes(machine) && !listings[endpointId(machine)].tmuxInstall));
  const hasTerminal = selected !== null || temporary !== null;
  const anyTerminal = panes.some(({ state }) => state.current.selected || state.current.temporary);
  const viewedKey = showTerminal && selected && sessionSpace(spaces, sessionKey(selected)) === spaces.active
    ? sessionKey(selected) : undefined;
  const watching = useViewedSession(viewedKey);
  const agentCompletions = useAgentCompletions(listings, defaults.agentNotices, watching, new Set(profiles.filter((p) => !agentMachine(p)).map(endpointId)));
  const badge = defaults.agentNotices ? agentCompletions.badgeCount : 0;
  useEffect(() => {
    if (nativeChrome) void getCurrentWindow().setBadgeCount(badge || undefined).catch(() => {});
  }, [badge]);
  const reportBell = useRef(agentCompletions.flag);
  reportBell.current = agentCompletions.flag;
  const discovered: WorkspaceSession[] = topLevelMachines.flatMap((machine) => {
    const machineId = endpointId(machine);
    if (!removalsReady || unreachable.has(machineId) || (machine.syncMac && syncConnection === "offline")) return [];
    return (listings[machineId]?.sessions ?? [])
      .filter(({ id }) => !hiddenKeys.has(sessionKey({ machineId, id })) && !archivedKey(spaces, sessionKey({ machineId, id })))
      .map((session) => ({ ...session, machine, machineId }));
  });
  const discoveredKeys = new Set(discovered.map(sessionKey));
  const pins = Object.values(pinRecords).filter((pin) => pin.pinned && !removedPins.has(sessionKey(pin)))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((pin) => ({ ...pin, machineId: androidClient && !hosted() && pin.machineId === "local" ? syncMacProfileId : pin.machineId }));
  const pinKeys = new Set(pins.map(sessionKey));
  const ties = (spaces.ties ?? []).filter((group) => group.members.every(({ key }) => {
    if (archivedKey(spaces, key)) return false;
    const member = spaces.assignments[key]?.session;
    return !profiles.some((machine) => endpointId(machine) === member?.machineId && !agentMachine(machine));
  }));
  const tiedByKey = new Map(ties.flatMap((group) => group.members.map(({ key }) => [key, group] as const)));
  const spaceSnapshots = Object.values(spaces.assignments).map(({ session }) => session);
  const syncedSessions = Object.values(syncedSessionData.sessionCatalog ?? {}).flat();
  const savedSessions = new Map<string, SessionRecord>();
  for (const item of [...connectionOptions.cached, ...recent, ...syncedSessions, ...sharedMacSessions, ...pins, ...spaceSnapshots]) {
    const key = sessionKey(item);
    savedSessions.set(key, { ...item, agentSessionId: item.agentSessionId || savedSessions.get(key)?.agentSessionId });
  }
  const sessions: WorkspaceSession[] = [...discovered.map((session) => ({
    ...session, agentSessionId: session.agentSessionId || savedSessions.get(sessionKey(session))?.agentSessionId,
  })), ...Array.from(savedSessions.values()).flatMap((item) => {
    const key = sessionKey(item);
    if (!removalsReady || hiddenKeys.has(key) || discoveredKeys.has(key) || archivedKey(spaces, key)) return [];
    const machine = profiles.find((candidate) => endpointId(candidate) === item.machineId);
    if (!machine || !agentMachine(machine)) return [];
    const needsConnection = !listings[item.machineId] || unreachable.has(item.machineId) ||
      Boolean(machine.syncMac && syncConnection === "offline");
    return [{ ...item, machine, attached: false, exited: !needsConnection, needsConnection }];
  })];

  useEffect(() => {
    if (!removedKeys.size) return;
    setRecent((current) => withoutRemovedSessions(current, removedKeys));
    setSharedMacSessions((current) => withoutRemovedSessions(current, removedKeys));
    setDetails((current) => withoutRemovedKeys(current, removedKeys));
    setPinRecords((current) => withoutRemovedKeys(current, removedPins));
    setSyncedSessionData((current) => keepUnchanged(current, cleanSyncedSessions(current, removedPins)));
    setContextFiles((current) => withoutRemovedKeys(current, removedKeys));
    setListings((current) => {
      let next = current;
      for (const [machineId, listing] of Object.entries(current)) {
        const sessions = listing.sessions.filter(({ id }) => !removedKeys.has(sessionKey({ machineId, id })));
        if (sessions.length === listing.sessions.length) continue;
        if (next === current) next = { ...current };
        next[machineId] = { ...listing, sessions };
      }
      return next;
    });
    if (inspector?.session && removedKeys.has(sessionKey(inspector.session))) closeInspector();
    for (const key of removedKeys) {
      terminals.snapshots.delete(key);
      void terminals.discard(key);
      sessionBrowsing.current.delete(key);
      sessionInspectors.current.delete(key);
    }
    agentCompletions.discard(removedKeys);
    for (const key of removedPins) acknowledgedPins.current.delete(key);
    for (const [space, key] of lastSpaceSession.current) if (removedKeys.has(key)) lastSpaceSession.current.delete(space);
    for (const [space, target] of Object.entries(spaceInspectors)) if (target?.session && removedKeys.has(sessionKey(target.session))) setInspector(null, space);
    for (const pane of allPanes) if (pane.active.current?.sessionKey && removedKeys.has(pane.active.current.sessionKey))
      void detachTerminal(false, false, pane).catch(() => {});
  }, [spaces.sessionRemovals, syncMacProfileId]);

  useEffect(() => {
    terminals.prune((key, pane) => sessionSpace(spaces, key) !== pane.homeSpace || archivedKey(spaces, key));
    for (const pane of allPanes) {
      const session = pane.state.current.selected;
      if (session && sessionSpace(spaces, sessionKey(session)) !== pane.homeSpace) void detachTerminal(true, false, pane).catch(() => {});
    }
  }, [spaces.assignments]);

  const pollingMachines = JSON.stringify(profiles.filter(machine => (machine.veryHappy || listings[endpointId(machine)]) &&
    (!machine.syncMac || (syncPaired && syncConnection === "online"))).map(endpointId).sort());
  const lastShared = useRef<ReturnType<typeof stripActiveSpace<typeof spaces>> | null>(null);
  useLayoutEffect(() => {
    writePerWindowActiveSpace(storedSpaces.active);
    const next = stripActiveSpace(storedSpaces), previous = lastShared.current;
    if (previous && Object.keys(next).length === Object.keys(previous).length &&
      (Object.keys(next) as (keyof typeof next)[]).every(key => next[key] === previous[key])) return;
    lastShared.current = next;
    sharedSync.current.writeLocal(spacesKey, JSON.stringify(next));
  }, [storedSpaces]);

  useEffect(() => {
    if (!removalsReady) return;
    const legacyRemovals = new Set((syncedSessionData.pendingLegacyRemovalKeys ?? [])
      .map((key) => remapSessionKey(key, "local", syncMacProfileId || "local")));
    setSpaces((current) => {
      let assignments = current.assignments;
      const removed = new Set(current.sessionRemovals);
      for (const [machineId, listing] of Object.entries(listings)) {
        // The paired Mac publishes native IDs from its own polling loop.
        if (androidClient && machineId === syncMacProfileId) continue;
        for (const live of listing.sessions) {
          const { id, agent } = live;
          const key = sessionKey({ machineId, id });
          if (removed.has(key) || legacyRemovals.has(key) || archivedKey(current, key)) continue;
          const snapshot = assignments[key]?.session;
          if (!snapshot && machineId === "local" && current.updatedAt === 0 && wasRetained(live)) continue;
          const next: SessionRecord = {
            machineId, id, agent,
            agentSessionId: live.agentSessionId || snapshot?.agentSessionId,
            title: live.title || snapshot?.title,
            cwd: live.cwd || snapshot?.cwd || "",
            createdAt: snapshot?.createdAt ?? live.createdAt,
          };
          if (snapshot && next.agentSessionId === snapshot.agentSessionId && next.cwd === snapshot.cwd &&
            next.title === snapshot.title && next.createdAt === snapshot.createdAt) continue;
          if (assignments === current.assignments) assignments = { ...assignments };
          assignments[key] = { space: sessionSpace(current, key), session: next };
        }
      }
      return assignments === current.assignments ? current
        : { ...current, assignments, updatedAt: Math.max(Date.now(), current.updatedAt + 1) };
    });
  }, [listings, removalsReady, syncedSessionData.pendingLegacyRemovalKeys, syncMacProfileId]);
  const profile = profiles.find((candidate) => endpointId(candidate) === endpointId(endpoint));
  useVeryHappy(supportsVeryHappy, machines => {
    terminals.prune((_, __, machine) => !!machine.veryHappy);
    setProfiles(current => [...current.filter(m => !m.veryHappy), ...machines]);
    setListings(current => Object.fromEntries(Object.entries(current).filter(([id]) => !id.startsWith("vh:"))));
    if (!machines.length && connectedMachine?.veryHappy) setConnectedMachine(null);
    for (const machine of machines) void checkMachineConnection(machine);
  });
  const hasSavedLogin = keychain && Boolean(profile?.remembered);
  const usingSavedLogin = hasSavedLogin && useSaved;

  useEffect(() => {
    let running = true;
    if (!mobileClient || hosted()) void invoke<LocalMachine>("local_machine").then(({ host, username, listing }) => {
      if (!running) return;
      setProfiles((previous) => [
        { host, port: "", username, local: true, remembered: false, name: hosted() ? workspaceState().link?.name : previous.find((profile) => profile.local)?.name },
        ...previous.filter((profile) => !profile.local),
      ]);
      updateListing("local", listing);
    }).catch(() => {});
    keychainCheck.current ??= invoke<boolean>("can_remember_credentials").catch(() => false);
    void Promise.all([keychainCheck.current, loadMachineStore()]).then(([available]) => {
      if (!running) return;
      setKeychain(available);
      for (const machine of currentProfiles.current) {
        if (!machine.local && !machine.syncMac) void checkMachineConnection(machine, connectionOptions.autoConnect(endpointId(machine)));
      }
    });
    return () => { running = false; };
  }, []);

  useEffect(() => {
    if (hosted()) return;
    if (mobileClient) {
      let live = true;
      void invoke<PhonePair>("lan_phone_status").then(({ paired, address, displayName }) => {
        if (!live || !paired) return;
        if (address) setSyncAddress(address);
        syncDisplayName.current = displayName ?? "";
        setSyncConnection("checking");
        setSyncPaired(true);
      }).catch(() => {});
      return () => { live = false; };
    }
    void invoke<typeof macStatus>("lan_host_status").then(setMacStatus).catch(() => {});
  }, []);

  function mergeMetadata(incoming: WorkspaceMetadata) {
    mergePairedMetadata(incoming, { sharedSpacesRef, currentMacProfile, setSpaces, setCollapsedGroups, setPinnedGroups,
      acknowledgedPins, setPinRecords, currentMachineRemovals, setMachineRemovals, setProfiles, setRecent });
  }

  useEffect(() => {
    if (hosted() && workspaceState().link?.role !== "owner") return;
    const saved = profiles.filter((profile) => !profile.local && !profile.veryHappy);
    localStorage.setItem(profilesKey, JSON.stringify(saved));
    if (!hosted() && machineStoreReady) void invoke("machine_store_save", { profiles: saved }).catch(() => {});
  }, [profiles, machineStoreReady]);

  /** Rust keeps the machine list and host keys; local storage only speeds up the first paint. */
  async function loadMachineStore() {
    try {
      let store = await invoke<MachineStoreSnapshot>("machine_store_load");
      if (!hosted() && !store.profiles) {
        store = await invoke<MachineStoreSnapshot>("machine_store_import", {
          profiles: currentProfiles.current.filter((profile) => !profile.local && !profile.veryHappy), hostKeys: readLegacyPins(),
        });
      }
      if (hosted()) pinnedHosts.current.clear();
      for (const id of store.pinnedHosts) pinnedHosts.current.add(id);
      const stored = hosted() ? readProfiles() : store.profiles;
      if (stored) {
        const merge = (current: Profile[]) => [...current.filter((profile) => profile.local || profile.veryHappy),
          ...stored.filter((profile) => !profile.local && !removedMachine(currentMachineRemovals.current, profile, endpointId(profile)))];
        if (hosted()) {
          const known = new Set(merge(currentProfiles.current).map(endpointId));
          const removed = new Set(currentProfiles.current.map(endpointId).filter(id => !known.has(id)));
          if (removed.size) {
            terminals.prune((_, __, machine) => removed.has(endpointId(machine)));
            for (const pane of allPanes) {
              const target = pane.active.current?.machine;
              if (target && removed.has(endpointId(target))) void detachTerminal(true, false, pane).catch(() => {});
            }
            setListings(current => Object.fromEntries(Object.entries(current).filter(([id]) => !removed.has(id))));
            setConnectedMachine(current => current && removed.has(endpointId(current)) ? null : current);
          }
        }
        // Auto-connect runs right after this resolves, before React re-renders.
        currentProfiles.current = merge(currentProfiles.current);
        setProfiles(merge);
      }
      setMachineStoreReady(true);
    } catch {
      // Browser builds and older shells have no machine store; keep the local copy.
    }
  }

  useEffect(() => {
    localStorage.setItem(recentSessionsKey, JSON.stringify(recent));
  }, [recent]);

  useEffect(() => {
    localStorage.setItem(machineRemovalsKey, JSON.stringify(machineRemovals));
  }, [machineRemovals]);

  useEffect(() => {
    localStorage.setItem(pinRecordsKey, JSON.stringify(pinRecords));
  }, [pinRecords]);

  useEffect(() => {
    sharedSync.current.writeLocal(sessionDetailsKey, JSON.stringify(details));
  }, [details]);

  useEffect(() => {
    try {
      localStorage.setItem(syncedSessionDataKey, JSON.stringify(syncedSessionData));
    } catch {
      const { details, pendingLegacyRemovalKeys } = syncedSessionData;
      try { localStorage.setItem(syncedSessionDataKey, JSON.stringify({ details, pendingLegacyRemovalKeys })); } catch {}
    }
  }, [syncedSessionData]);

  usePublishPairedSpaces(!hosted() && isTauri() && !mobileClient && removalsReady, sharedSpacesRef.current);
  useEffect(() => {
    if (hosted() || mobileClient || !removalsReady || (nativeChrome && currentWindowLabel() !== "main")) return;
    const local = profiles.find((profile) => profile.local);
    const mac = local && listings.local && {
      name: local.name || local.host,
      username: local.username,
      sessions: (listings.local?.sessions ?? []).filter(({ id, exited }) => !exited && !removedKeys.has(sessionKey({ machineId: "local", id })))
        .slice(0, 64).map(({ id, agentSessionId, title, cwd, agent, createdAt }) => ({
          machineId: "local", id, agentSessionId, title, cwd, agent, createdAt, lastOpenedAt: (createdAt ?? 1) * 1000,
        })),
    };
    const sessionCatalog: Record<string, SessionRecord[]> = {};
    let remainingSessions = 256;
    for (const profile of outgoingMetadata.current.profiles) {
      const machineId = endpointId(profile);
      const listing = listings[machineId];
      if (!listing) continue;
      const active = listing.sessions.filter(({ id, exited }) => !exited && !removedKeys.has(sessionKey({ machineId, id })));
      if (active.length && !remainingSessions) continue;
      sessionCatalog[machineId] = active.slice(0, Math.min(32, remainingSessions))
        .map(({ id, agentSessionId, title, cwd, agent, createdAt }) => ({ machineId, id, agentSessionId, title, cwd, agent, createdAt }));
      remainingSessions -= sessionCatalog[machineId].length;
    }
    void invoke("lan_host_publish", { workspace: { ...outgoingMetadata.current, pins: Object.values(pinRecords), sessionRemovals: spaces.sessionRemovals },
      details, mac: mac ?? null, sessionCatalog }).catch(() => {});
  }, [profiles, recent, details, listings, removalsReady, pinRecords, spaces.sessionRemovals]);

  useEffect(() => {
    localStorage.setItem(syncAddressKey, JSON.stringify(syncAddress));
  }, [syncAddress]);

  useEffect(() => {
    localStorage.setItem(syncMacProfileKey, JSON.stringify(syncMacProfileId));
  }, [syncMacProfileId]);

  useEffect(() => {
    if (androidClient) localStorage.setItem(sharedMacSessionsKey, JSON.stringify(sharedMacSessions));
  }, [sharedMacSessions]);

  useHostWorkspace<WorkspaceMetadata>(!hosted() && isTauri() && !mobileClient, !nativeChrome || currentWindowLabel() === "main", mergeMetadata);

  useEffect(() => {
    const resize = () => setWideLayout(wideWorkbench.matches);
    wideWorkbench.addEventListener("change", resize);
    return () => wideWorkbench.removeEventListener("change", resize);
  }, []);


  const backgroundSync = usePhoneWorkspace<WorkspaceSync>(syncPaired, removalsReady, syncRevision.current,
    sessionRefreshInterval, outgoingWorkspace, (snapshot) => {
      if (!syncing.current) applyWorkspace(snapshot, syncRevision.current, false, true);
    }, syncWorkspace);

  useEffect(() => {
    if (removalsReady && syncPaired && syncConnection === "online" &&
      (spaces.updatedAt > acknowledgedSpaceRevision.current || Object.values(pinRecords).some((pin) =>
        newerPin(pin, acknowledgedPins.current.get(sessionKey(pin)))))) {
      void syncWorkspace().catch(() => {});
    }
  }, [pinRecords, spaces.updatedAt, removalsReady, syncPaired, syncConnection]);

  useEffect(() => {
    if (!isTauri()) return;
    let alive = true;
    void invoke<string[]>("session_removals").then((keys) => {
      if (alive) mergeMetadata({ profiles: [], recent: [], sessionRemovals: keys });
    }).catch((error) => {
      if (alive && (!hosted() || workspaceState().online)) setError(describe(error));
    }).finally(() => {
      if (alive) setRemovalsReady(true);
    });
    return () => { alive = false; };
  }, []);

  function outgoingWorkspace(replaceMac = false) {
    const pins = Object.values(currentPins.current).filter((pin) => (!replaceMac || pin.machineId !== "local") &&
      newerPin(pin, acknowledgedPins.current.get(sessionKey(pin)))).slice(0, 24);
    const sharedSpaces = sharedSpacesRef.current;
    const spacesForHost = androidClient && currentMacProfile.current && !replaceMac
      ? remapSharedSpaceMachine(sharedSpaces, currentMacProfile.current, "local")
      : sharedSpaces;
    const publishedRemovals = (spacesForHost.sessionRemovals ?? []).filter((key) =>
      !replaceMac || !key.startsWith('["local",'));
    return { ...outgoingMetadata.current, pins, spaces: stripActiveSpace(spacesForHost), sessionRemovals: publishedRemovals };
  }

  function applyWorkspace(snapshot: WorkspaceSync, revision: number, replaceMac: boolean, cached: boolean) {
    const reconnecting = macWasOffline.current;
    if (!cached) macWasOffline.current = false;
    if (snapshot.spaces) acknowledgedSpaceRevision.current = snapshot.spaces.updatedAt;
    const sharedMac = snapshot.mac;
    if (androidClient && sharedMac?.address && sharedMac.username && Array.isArray(sharedMac.sessions)) {
      const previousMachine = currentMacProfile.current;
      const previous = !replaceMac ? currentProfiles.current.find((item) => endpointId(item) === previousMachine) : undefined;
      const profile = { host: sharedMac.address, port: previous?.port ?? "22",
        username: sharedMac.username, name: syncDisplayName.current || previous?.name || sharedMac.name, syncMac: true };
      const machineId = endpointId(profile);
      const macSessions = sharedMac.sessions.map((session) => ({ ...session, machineId }));
      if (!replaceMac && previousMachine && previousMachine !== machineId) {
        remapSessionOutputs(previousMachine, machineId);
        setProfiles((current) => current.filter((item) => endpointId(item) !== previousMachine));
        setRecent((current) => {
          const next = new Map<string, RecentSession>();
          for (const item of current) {
            const session = item.machineId === previousMachine ? { ...item, machineId } : item;
            const key = sessionKey(session);
            if (!next.has(key) || (next.get(key)?.lastOpenedAt ?? 0) < session.lastOpenedAt) next.set(key, session);
          }
          return [...next.values()].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
        });
        setDetails((current) => {
          const next = { ...current };
          for (const [key, detail] of Object.entries(current)) {
            const [id, sessionId] = JSON.parse(key) as [string, string];
            if (id !== previousMachine) continue;
            next[sessionKey({ machineId, id: sessionId })] ??= detail;
            delete next[key];
          }
          return next;
        });
        const { collapsedGroups, pinnedGroups, ...localSpaces } =
          remapSharedSpaceMachine(sharedSpacesRef.current, previousMachine, machineId);
        sharedSpacesRef.current = { ...localSpaces, collapsedGroups, pinnedGroups };
        setSpaces(localSpaces);
        setCollapsedGroups(collapsedGroups);
        setPinnedGroups(pinnedGroups);
        localStorage.setItem(collapsedGroupsKey, JSON.stringify(collapsedGroups));
        localStorage.setItem(pinnedGroupsKey, JSON.stringify(pinnedGroups));
        for (const [space, key] of lastSpaceSession.current) {
          const [id, sessionId] = JSON.parse(key) as [string, string];
          if (id === previousMachine) lastSpaceSession.current.set(space, sessionKey({ machineId, id: sessionId }));
        }

      }
      currentMacProfile.current = machineId;
      setSyncMacProfileId(machineId);
      if (!cached) setMacTerminalAccess(Boolean(sharedMac.terminalAccess));
      if (!cached && sharedMac.terminalAccess && (reconnecting || !currentListings.current[machineId] || previousMachine !== machineId)) {
        void macTerminal<SessionListing>("list", { backgroundActivity: true }).then((listing) => {
          if (revision === syncRevision.current && currentMacProfile.current === machineId) updateListing(machineId, listing);
        }).catch(() => {});
      }
      const phoneSpaces = snapshot.spaces ? remapSharedSpaceMachine(snapshot.spaces, "local", machineId) : undefined;
      const sessionRemovals = snapshot.sessionRemovals?.map((key) => remapSessionKey(key, "local", machineId));
      mergeMetadata({ ...snapshot, sessionRemovals, spaces: phoneSpaces, profiles: [...snapshot.profiles, profile] });
      const removed = new Set(sharedSpacesRef.current.sessionRemovals);
      setSharedMacSessions((current) => keepUnchanged(current, withoutRemovedSessions(macSessions, removed)));
    } else {
      const phoneSpaces = snapshot.spaces && androidClient && currentMacProfile.current
        ? remapSharedSpaceMachine(snapshot.spaces, "local", currentMacProfile.current)
        : snapshot.spaces;
      const sessionRemovals = snapshot.sessionRemovals?.flatMap((key) => currentMacProfile.current
        ? [remapSessionKey(key, "local", currentMacProfile.current)] : key.startsWith('["local",') ? [] : [key]);
      mergeMetadata({ ...snapshot, sessionRemovals, spaces: phoneSpaces });
    }
    const removed = new Set((sharedSpacesRef.current.sessionRemovals ?? [])
      .map((key) => remapSessionKey(key, currentMacProfile.current, "local")));
    setSyncedSessionData((current) => keepUnchanged(current, cleanSyncedSessions({
      pendingLegacyRemovalKeys: Array.isArray(snapshot.sessionRemovals) ? undefined : current.pendingLegacyRemovalKeys,
      details: snapshot.details ?? current.details,
      sessionCatalog: snapshot.sessionCatalog ? { ...current.sessionCatalog, ...snapshot.sessionCatalog } : current.sessionCatalog,
    }, removed)));
    if (!cached) setSyncConnection("online");
  }

  function syncWorkspace(replaceMac = false) {
    if (syncing.current) return syncing.current;
    const revision = syncRevision.current;
    const operation = invoke<WorkspaceSync>("lan_phone_call", {
      request: { op: "sync_workspace", args: { workspace: outgoingWorkspace(replaceMac) } },
    }).then((snapshot) => {
      if (revision === syncRevision.current) applyWorkspace(snapshot, revision, replaceMac, false);
    }).catch((error) => {
      if (revision === syncRevision.current) {
        macWasOffline.current = true;
        setSyncConnection("offline");
        if (currentMacProfile.current) markUnreachable(currentMacProfile.current);
      }
      throw error;
    }).finally(() => {
      if (syncing.current === operation) syncing.current = null;
    });
    syncing.current = operation;
    return operation;
  }

  async function pairPhone(code: string, address?: string) {
    if (!syncPaired) setSyncConnection("checking");
    let result: PhonePair;
    try {
      result = await invoke<PhonePair>("lan_phone_pair", { code, address: address ?? null });
    } catch (error) {
      if (!syncPaired && syncUnavailable(error)) {
        if (address) setSyncAddress(address);
        setSyncConnection("offline");
      }
      throw error;
    }
    syncDisplayName.current = result.displayName ?? "";
    setSyncAddress(result.address ?? address ?? "");
    setMacTerminalAccess(undefined);
    const replaceMac = Boolean(syncMacProfileId && result?.sameMac === false);
    if (replaceMac) {
      currentMacProfile.current = "";
      setSyncMacProfileId("");
      setSharedMacSessions([]);
      setSyncedSessionData({});
      localStorage.removeItem(sharedMacSessionsKey);
      setPinRecords((current) => Object.fromEntries(Object.entries(current).filter(([, pin]) => pin.machineId !== "local")));
    }
    syncRevision.current += 1;
    syncing.current = null;
    acknowledgedPins.current.clear();
    acknowledgedSpaceRevision.current = 0;
    setSyncConnection("checking");
    setSyncPaired(true);
    await syncWorkspace(replaceMac).then(() => { setSettingsTab(null); setSyncCandidate(""); }).catch(() => {});
  }

  async function editPairedMac(address: string, displayName: string) {
    const result = await invoke<PhonePair>("lan_phone_edit", { address, displayName });
    syncDisplayName.current = result.displayName ?? "";
    setSyncAddress(result.address ?? "");
    setProfiles((current) => current.map((machine) => machine.syncMac ? { ...machine, name: result.displayName } : machine));
    syncRevision.current += 1;
    syncing.current = null;
    setSyncConnection("checking");
    await syncWorkspace().catch(() => {});
  }

  async function forgetPhone() {
    await invoke("lan_phone_forget");
    syncDisplayName.current = "";
    setSyncAddress("");
    setMacTerminalAccess(undefined);
    syncRevision.current += 1;
    syncing.current = null;
    setSyncedSessionData({});
    setSharedMacSessions([]);
    localStorage.removeItem(sharedMacSessionsKey);
    setSyncConnection("checking");
    setSyncPaired(false);
    if (currentMacProfile.current) markUnreachable(currentMacProfile.current);
    for (const pane of allPanes) if (pane.active.current?.machine.syncMac) await detachTerminal(true, false, pane);
  }

  function changeMobileLayout(next: MobileLayout) {
    setMobileLayout(next);
    localStorage.setItem(mobileLayoutKey, JSON.stringify(next));
  }

  useEffect(() => {
    localStorage.setItem(defaultsKey, JSON.stringify(defaults));
  }, [defaults]);

  function fitTerminal(pane = focusedPaneRef.current) { fitTerminalPane(pane); }

  function terminalLink(text: string, pane: WorkspacePane) {
    const current = pane.active.current;
    if (!current?.ready) return;
    focusTerminalPane(pane.slot);
    const session = pane.state.current.selected;
    if (/^https?:\/\//i.test(text)) {
      openSessionWeb(text, current.machine, session ? sessionKey(session) : undefined);
      return;
    }
    const path = session && terminalFilePath(text, session.cwd);
    if (session && path) {
      fileBrowsing(sessionKey(session)).tab = "link";
      openSessionInspector(session, { path, request: ++fileLinkRequest.current });
    }
  }

  const surfaceOptions = {
    mac: nativeChrome, fontSize, theme: terminalThemes[terminalMode],
    clipboard: () => clipboardEnabled.current, webgl: androidClient && isTauri() && anyTerminal && showTerminal,
    dispose: (pane: WorkspacePane) => { terminals.prune((_, owner) => owner === pane); cacheTerminal(pane); saveTemporaryScreen(pane); const attachment = pane.active.current; pane.active.current = null; if (attachment && attachment.id !== liveTemporary.current?.id) void invoke("detach", { attachmentId: attachment.id }).catch(() => {}); const key = attachment?.sessionKey ?? (pane.state.current.selected ? sessionKey(pane.state.current.selected) : undefined); if (key) ownership.release(pane.address, key); },
    codex: (pane: WorkspacePane) => (pane.state.current.selected?.agent ?? (pane.state.current.temporary && liveTemporary.current?.agent)) === "codex",
    onData: sendKey, browse: browseTerminal, type: typeInTerminal, link: terminalLink,
    bell: (pane: WorkspacePane) => {
      const attachment = pane.active.current;
      if (attachment?.ready && attachment.sessionKey) reportBell.current(attachment.sessionKey, "bell");
    },
  };

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = effectiveTheme;
    root.dataset.spaceColor = spaceColor;
    const palette = getComputedStyle(root);
    for (const { terminal } of panes) if (terminal.current) {
      const theme = terminalThemes[terminalMode];
      const cursor = palette.getPropertyValue(terminalMode === "light" ? "--space-light" : "--space-swatch").trim() || theme.cursor;
      const current = terminal.current.options.theme;
      if (current?.cursor !== cursor || current?.background !== theme.background) terminal.current.options.theme = { ...theme, cursor };
    }
  }, [effectiveTheme, terminalMode, spaceColor, fontSize]);
  useAndroidWindow(spaceSwipePanel, effectiveTheme, previewSpaceColor);
  useEffect(() => {
    const viewport = window.visualViewport;
    const resize = () => document.documentElement.style.setProperty("--window-height", `${viewport?.height ?? window.innerHeight}px`);
    resize();
    viewport?.addEventListener("resize", resize);
    window.addEventListener("resize", resize);
    return () => { viewport?.removeEventListener("resize", resize); window.removeEventListener("resize", resize); };
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(terminalFontKey, String(fontSize));
      localStorage.setItem(terminalFontKey + ".migrated", "1");
    } catch {
      // Font changes still apply to the current window.
    }
  }, [fontSize]);

  function changeTerminalFont(amount: number) {
    setFontSize((size) => Math.min(maxTerminalFont, Math.max(minTerminalFont, size + amount)));
  }


  function run(operation: () => Promise<unknown>, propagate = false) {
    return runWorkspaceOperation(operation, { busy: controlBusy, revision: controlRevision, setBusy,
      report: (error) => setError(error === undefined ? "" : describe(error)) }, propagate);
  }

  async function connectToMachine(target: Endpoint, login: Login | null, remember: boolean, trusted?: string, interactive = false) {
    if (target.veryHappy) return { ...await listMachineSessions(endpointId(target)), remembered: false, warning: null };
    for (const gateway of gatewayChain(target, currentProfiles.current)) {
      if (!currentListings.current[endpointId(gateway)]) {
        const listing = await connectToMachine(gateway, null, false);
        currentListings.current = { ...currentListings.current, [endpointId(gateway)]: listing };
        updateListing(endpointId(gateway), listing);
      }
    }
    const challenges = new Channel<SshChallenge>();
    if (interactive) challenges.onmessage = setSshChallenge;
    return invoke<Connection>("connect", {
      host: target.host,
      port: Number(target.port),
      username: target.username,
      login,
      remember,
      trusted: trusted ?? null,
      proxyJump: nativeChrome || hosted() ? target.proxyJump ?? null : null, gatewayId: target.gatewayId ?? null,
      challenges, interactive,
    });
  }

  function checkMachineConnection(machine: Profile, autoConnect = true) {
    const id = endpointId(machine);
    if (hosted() && !workspaceState().online) return Promise.resolve(undefined);
    const existing = initialLoads.current.get(id);
    if (existing) return existing;
    setMachineChecks((checks) => ({ ...checks, [id]: "checking" }));
    const pending = (async () => {
      if (machine.tailscale && await checkTailnetOffline(machine, nativeChrome)) { setMachineChecks((checks) => ({ ...checks, [id]: "unreachable" })); return; }
      if (hosted() || machine.veryHappy || machine.local || machine.syncMac || currentListings.current[id]) {
        try {
          const listing = await listMachineSessions(id);
          updateListing(id, listing);
          return listing;
        } catch (error) {
          if (shouldMarkMachineUnreachable(id, error)) markUnreachable(id);
          if (viewOnlyWorkspace() || machine.veryHappy || machine.local || machine.syncMac) return;
        }
      }
      if ((hosted() || !currentListings.current[id]) && autoConnect && await keychainCheck.current) {
        try {
          const listing = await connectToMachine(machine, null, false);
          updateListing(id, listing);
          return listing;
        } catch {
          // A reachable endpoint can still require login or host key confirmation.
        }
      }
      try {
        const reachable = await invoke<boolean>(machine.gatewayId ? "probe_gateway_machine" : "probe_machine", { host: machine.host, port: Number(machine.port), gatewayId: machine.gatewayId });
        setMachineChecks((checks) => ({ ...checks, [id]: reachable ? "reachable" : "unreachable" }));
      } catch {
        setMachineChecks(({ [id]: _failed, ...checks }) => checks);
      }
    })().finally(() => {
      initialLoads.current.delete(id);
      setMachineChecks((checks) => {
        if (checks[id] !== "checking") return checks;
        const { [id]: _finished, ...rest } = checks;
        return rest;
      });
    });
    initialLoads.current.set(id, pending);
    return pending;
  }
  function openFleet() {
    setFleetOpen(true);
    if (syncPaired) void syncWorkspace().catch(() => {});
    for (const machine of currentProfiles.current) {
      if (!machine.syncMac || (syncPaired && macTerminalAccess && currentListings.current[endpointId(machine)])) {
        void checkMachineConnection(machine);
      }
    }
  }
  function connectMachine(target: Endpoint, login: Login | null, rememberCredential: boolean, trusted?: string) {
    void run(async () => {
      const machineId = endpointId(target);
      try {
        await initialLoads.current.get(machineId);
        const result = await connectToMachine(target, login, rememberCredential, trusted, true).finally(() => setSshChallenge(null));
        if (!connectedMachine || endpointId(target) !== endpointId(connectedMachine)) setCwd("");
        updateListing(machineId, result);
        if (!hasTerminal) setShowTerminal(Boolean(result.tmuxInstall));
        setConnectedMachine(target);
        setMachineForm(null);
        setPendingKey(null);
        setSecret("");
        setPassphrase("");
        if (trusted) pinnedHosts.current.add(hostId(target));
        const previous = profiles.find((item) => endpointId(item) === endpointId(target));
        const { host, port, username, gatewayId, proxyJump, sshAlias, tailscale, name = previous?.name } = target;
        const updatedAt = previous && previous.gatewayId === gatewayId && previous.proxyJump === proxyJump && previous.sshAlias === sshAlias && previous.tailscale?.nodeId === tailscale?.nodeId && previous.tailscale?.dnsName === tailscale?.dnsName && previous.name === name
          ? previous.updatedAt : Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1, (currentMachineRemovals.current[machineId] ?? 0) + 1);
        const saved = { ...previous, host, port, username, gatewayId, proxyJump, sshAlias, name, tailscale, updatedAt, remembered: result.remembered || Boolean(previous?.remembered) };
        setProfiles((current) => {
          const next = [...current.filter((item) => item.local), saved, ...current.filter((item) => !item.local && endpointId(item) !== machineId)];
          localStorage.setItem(profilesKey, JSON.stringify(next.filter(p => !p.veryHappy)));
          return next;
        });
        localStorage.setItem(endpointKey, JSON.stringify(target));
        if (result.warning) setError(result.warning);
        if (machineForm === "add" && !previous && !tailscale && agentMachine(saved)) void provisionMachine(machineId);
        if (pendingGroupTerminal.current === machineId) {
          pendingGroupTerminal.current = null;
          setInspector(null); setFleetOpen(false);
          await openTerminal(saved);
        }
        const resume = pendingSession.current;
        pendingSession.current = null;
        if (resume?.machineId === machineId) await selectSession({ ...resume, machine: saved }, result);
      } catch (error) {
        if (isHostKey(error)) {
          setVerifiedHost(null);
          setSecret("");
          setPassphrase("");
          setPendingKey(error);
          return;
        }
        throw withTailscaleHint(describe(error), target, mobileClient);
      }
    });
  }
  async function provisionMachine(machineId: string, agentToInstall?: Agent) {
    if (installations.current.has(machineId) || currentProfiles.current.some((machine) => endpointId(machine) === machineId && !agentMachine(machine))) return;
    installations.current.set(machineId, agentToInstall ?? null);
    setInstalling(new Map(installations.current));
    setInstallIssues((previous) => ({ ...previous, [machineId]: [] }));
    try {
      const pairedMac = currentProfiles.current.some((machine) => machine.syncMac && endpointId(machine) === machineId);
      const result = pairedMac && agentToInstall
        ? await macTerminal<ProvisionResult>("installAgent", { agent: agentToInstall })
        : await invoke<ProvisionResult>("install_missing_agents", { machineId, agent: agentToInstall ?? null });
      setListings((previous) => previous[machineId] ? {
        ...previous,
        [machineId]: { ...previous[machineId], agents: result.agents },
      } : previous);
      setInstallIssues((previous) => ({ ...previous, [machineId]: result.issues }));
      if (!agentToInstall) await refreshMachine(machineId);
    } catch (error) {
      setInstallIssues((previous) => ({ ...previous, [machineId]: [describe(error)] }));
    } finally {
      installations.current.delete(machineId);
      setInstalling(new Map(installations.current));
    }
  }

  async function respondSshChallenge(answers: string[] | null) {
    if (!sshChallenge) return;
    try { await invoke("answer_ssh_challenge", { id: sshChallenge.id, answers }); }
    catch (error) { setError(describe(error)); }
  }

  function saveConnection(event?: FormEvent, trusted?: string) {
    event?.preventDefault();
    if (!verifiedHost) {
      if (pendingKey?.changed || (pendingKey && !trusted)) return;
      void run(async () => {
        try {
          for (const gateway of gatewayChain(endpoint, currentProfiles.current)) if (!currentListings.current[endpointId(gateway)]) updateListing(endpointId(gateway), await connectToMachine(gateway, null, false));
          await invoke("verify_ssh_host", { host: endpoint.host, port: Number(endpoint.port), username: endpoint.username,
            trusted: trusted ?? null, proxyJump: nativeChrome || hosted() ? endpoint.proxyJump ?? null : null, gatewayId: endpoint.gatewayId ?? null });
          setPendingKey(null);
          setVerifiedHost({ trusted });
        } catch (error) {
          if (isHostKey(error)) setPendingKey(error);
          else throw withTailscaleHint(describe(error), endpoint, mobileClient);
        }
      });
      return;
    }
    const login = usingSavedLogin ? null : auth === "interactive" ? { method: "interactive" as const } : auth === "password"
      ? { method: "password" as const, password: secret }
      : { method: "key" as const, privateKey: secret, passphrase };
    connectMachine(endpoint, login, auth !== "interactive" && keychain && remember, verifiedHost.trusted);
  }
  function changeEndpoint(next: Endpoint) {
    setVerifiedHost(null);
    setPendingKey(null);
    setUseSaved(true);
    setEndpoint(next);
  }
  function openMachineForm(mode: "add" | "connect", target: Endpoint = emptyEndpoint) {
    if (hosted() && workspaceState().link?.role !== "owner") {
      setError(uiText("请由工作区管理员在主机上管理登录。", "Ask a workspace owner to manage sign-ins on the host."));
      return;
    }
    pendingSession.current = null;
    pendingGroupTerminal.current = null;
    setError("");
    setAuth("password");
    setSecret("");
    setPassphrase("");
    setRemember(defaults.rememberSsh);
    changeEndpoint(target);
    setMachineForm(mode);
  }
  function openGroupTerminal(machine: Profile) {
    const id = endpointId(machine);
    if (!currentListings.current[id] || unreachable.has(id)) {
      openMachineForm("connect", machine);
      pendingGroupTerminal.current = id;
      return;
    }
    setInspector(null); setFleetOpen(false);
    void run(() => openTerminal(machine));
  }
  async function connectForSelection(machine: Profile, session?: WorkspaceSession) {
    if (machine.veryHappy) return refreshMachine(endpointId(machine));
    const id = endpointId(machine);
    if (machine.syncMac) {
      if (!syncPaired || macTerminalAccess === false) {
        setSettingsTab("sync");
        return;
      }
      return refreshMachine(id);
    }
    let failure: unknown;
    const initial = initialLoads.current.get(id);
    if (initial || machine.remembered) {
      try {
        const listing = await initial ?? (machine.remembered ? await connectToMachine(machine, null, false) : undefined);
        if (listing) {
          updateListing(id, listing);
          return listing;
        }
      } catch (error) {
        failure = error;
      }
    }
    openMachineForm("connect", machine);
    pendingSession.current = session ?? null;
    if (isHostKey(failure)) {
      setPendingKey(failure);
    } else if (failure) {
      setUseSaved(false);
      setError(withTailscaleHint(describe(failure), machine, mobileClient));
    }
  }
  function selectMachine(profile: Profile) {
    const id = endpointId(profile);
    const listing = listings[id];
    if (listing && !unreachable.has(id)) {
      setConnectedMachine(profile);
      if (listing.tmuxInstall) {
        void run(async () => {
          if (hasTerminal) await detachTerminal();
          setShowTerminal(true);
        });
      } else {
        void run(() => refreshMachine(id));
      }
      return;
    }
    void run(async () => {
      const connected = await connectForSelection(profile);
      if (!connected) return;
      setConnectedMachine(profile);
      if (connected.tmuxInstall && !hasTerminal) setShowTerminal(true);
    });
  }

  /**
   * Forget a machine everywhere Happiest keeps it: profile, saved login, port forwards, spaces, recent, pins and Tied groups.
   * Sessions and files on the machine are untouched. The removal record syncs so other devices drop it too.
   */
  async function removeMachine(machine: Profile) {
    const id = endpointId(machine);
    if (profiles.some((p) => p.gatewayId === id)) throw Error(uiText("请先移除或更换组内机器的代理入口。", "Remove or reroute group machines before removing their gateway."));
    const onMachine = (key: string) => {
      try { return (JSON.parse(key) as [string, string])[0] === id; } catch { return false; }
    };
    terminals.prune(onMachine);
    for (const pane of allPanes) if (pane.active.current && endpointId(pane.active.current.machine) === id) await detachTerminal(false, false, pane);
    if (connectedMachine && endpointId(connectedMachine) === id) setConnectedMachine(null);
    if (inspector && endpointId(inspector.machine) === id) closeInspector();
    if (machine.remembered) {
      await invoke("forget_credential", { host: machine.host, port: Number(machine.port), username: machine.username }).catch(() => {});
    }
    const forwards = await invoke<{ id: string }[]>("list_port_forwards", { machineId: id }).catch(() => []);
    await Promise.all(forwards.map((forward) => invoke("stop_port_forward", { id: forward.id }).catch(() => {})));
    const removals = { ...currentMachineRemovals.current, [id]: Math.max(Date.now(), (machine.updatedAt ?? 0) + 1) };
    currentMachineRemovals.current = removals;
    setMachineRemovals(removals);
    connectionOptions.remove(id);
    setProfiles((current) => current.filter((profile) => endpointId(profile) !== id));
    setRecent((current) => current.filter((session) => session.machineId !== id));
    setPinRecords((current) => Object.fromEntries(Object.entries(current).filter(([, pin]) => pin.machineId !== id)));
    setDetails((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !onMachine(key))));
    setListings((current) => {
      if (!(id in current)) return current;
      const { [id]: _removed, ...rest } = current;
      return rest;
    });
    setUnreachable((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    updateSpaces((current) => ({
      ...current,
      assignments: Object.fromEntries(Object.entries(current.assignments).filter(([key]) => !onMachine(key))),
      ties: (current.ties ?? []).filter((group) => !group.members.some(({ key }) => onMachine(key))),
    }));
  }

  function forgetLogin() {
    void run(async () => {
      await invoke("forget_credential", {
        host: endpoint.host, port: Number(endpoint.port), username: endpoint.username,
      });
      const next = profiles.map((item) => endpointId(item) === endpointId(endpoint)
        ? { ...item, remembered: false } : item);
      setProfiles(next);
      localStorage.setItem(profilesKey, JSON.stringify(next.filter(p => !p.veryHappy)));
    });
  }

  async function refreshMachine(machineId: string) {
    try {
      const listing = await listMachineSessions(machineId);
      updateListing(machineId, listing);
      return listing;
    } catch (error) {
      if (shouldMarkMachineUnreachable(machineId, error)) markUnreachable(machineId);
      throw error;
    }
  }

  function listMachineSessions(machineId: string) {
    return currentProfiles.current.some((profile) => profile.syncMac && endpointId(profile) === machineId)
      ? macTerminal<SessionListing>("list", { backgroundActivity: true })
      : invoke<SessionListing>("list_sessions", { machineId });
  }

  async function refresh() {
    if (syncPaired) void syncWorkspace().catch(() => {});
    const refreshes = await Promise.allSettled(profiles.map(async (machine) => {
      const id = endpointId(machine);
      const loading = initialLoads.current.get(id);
      if (loading) return loading;
      if (listings[id]) await refreshMachine(id);
      else if (!machine.local && !machine.syncMac) await checkMachineConnection(machine);
    }));
    const failed = profiles.filter((_, index) => refreshes[index]?.status === "rejected");
    if (failed.length) throw new Error(uiText("未能更新会话：", "Could not refresh sessions: ") + failed.map((machine) => machine.host).join("、"));
  }

  function updateListing(id: string, listing: SessionListing) {
    const removed = new Set(sharedSpacesRef.current.sessionRemovals);
    const sessions = listing.sessions.filter((session) => !removed.has(sessionKey({ machineId: id, id: session.id })))
      .map((session) => session.activity && !knownSessionActivity.has(session.activity)
        ? { ...session, activity: "unknown" as const, activitySource: "unavailable" as const } : session);
    listing = { ...listing, sessions };
    connectionOptions.record(id, listing);
    setListings((previous) => keepUnchanged(previous[id], listing) === previous[id]
      ? previous : { ...previous, [id]: listing });
    setUnreachable((previous) => {
      if (!previous.has(id)) return previous;
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
    setMachineChecks((checks) => {
      if (!(id in checks)) return checks;
      const { [id]: _connected, ...rest } = checks;
      return rest;
    });
  }

  function markUnreachable(id: string) {
    if (hosted() && !workspaceState().online) return;
    setUnreachable((previous) => previous.has(id) ? previous : new Set([...previous, id]));
  }

  useSessionPolling(pollingMachines, {
    list: listMachineSessions, onListing: updateListing, onUnreachable: markUnreachable, controlBusy, controlRevision,
  });

  function cacheTerminal(pane = focusedPaneRef.current) {
    terminals.snapshot(pane, sharedSpacesRef.current.sessionRemovals);
  }

  async function openTerminal(
    target: WorkspaceSession | Profile,
    viewOnly = false,
    verify = false,
    ephemeral?: { agent: Agent; cwd: string },
    pane = focusedPaneRef.current,
    forceClaim = true,
    takeControl = false,
  ) {
    if (viewOnlyWorkspace()) viewOnly = true;
    if ("machineId" in target && archivedKey(sharedSpacesRef.current, sessionKey(target))) return;
    const destination = "machineId" in target ? sessionSpace(sharedSpacesRef.current, sessionKey(target)) : pane.homeSpace;
    if (pane.homeSpace !== destination) { focusSpace(destination); pane = paneBank.get(destination).panes[deckLayout.read(destination).focus]; }
    if (!pane.terminal.current) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const { active, terminal, gestures: touchControls, element: terminalElement } = pane;
    const session = "machineId" in target ? target : null;
    const shellMachine = "machineId" in target ? null : target;
    const targetId = "machineId" in target ? target.machineId : endpointId(target);
    if ((session || ephemeral) && currentProfiles.current.some((item) => endpointId(item) === targetId && !agentMachine(item))) return;
    const paneSpace = session ? sessionSpace(sharedSpacesRef.current, sessionKey(session)) : spacesRef.current.active;
    if (session) {
      const duplicate = allPanes.find((other) => other !== pane && other.active.current?.sessionKey === sessionKey(session));
      if (duplicate?.homeSpace === pane.homeSpace) { focusRetainedPane(duplicate); return; }
      if (duplicate) await detachTerminal(true, false, duplicate);
      deckLayout.remember(pane.slot, sessionKey(session), paneSpace);
      if (nativeChrome && !session.machine.syncMac) {
        const owner = await ownership.claim(sessionKey(session), pane.address, forceClaim);
        if (owner.window !== ownership.windowLabel || owner.slot !== pane.address) {
          if (active.current?.managed) {
            cacheTerminal(pane);
            await invoke("detach", { attachmentId: active.current.id }).catch(() => {});
            active.current = null;
          }
          pane.set("space", paneSpace); pane.set("selected", session); pane.set("temporary", null); pane.set("link", "idle");
          setShowTerminal(true, pane.homeSpace);
          return;
        }
      }
    }
    const previousTerminal = terminal.current;
    if (!previousTerminal) return;
    if (session && forceClaim) revealTiedMember(session);
    previousTerminal.blur();
    if (shellMachine && liveTemporary.current) {
      if (ephemeral || liveTemporary.current.agent || endpointId(liveTemporary.current.machine) !== endpointId(shellMachine)) {
        const previous = liveTemporary.current;
        liveTemporary.current = null;
        setTemporaryShell(null);
        const owner = allPanes.find((item) => item.active.current?.id === previous.id);
        if (owner) await detachTerminal(true, false, owner);
        else await invoke("detach", { attachmentId: previous.id }).catch(() => {});
      } else {
        await resumeTemporary(liveTemporary.current, pane);
        return;
      }
    }
    if (shellMachine && active.current) await detachTerminal(true, false, pane);
    if (session && liveTemporary.current && liveTemporary.current.id === active.current?.id) {
      await new Promise<void>((resolve) => previousTerminal.write("", resolve));
      saveTemporaryScreen(pane);
    }
    if (focusedPaneRef.current === pane) restoreSessionInspector(session);
    await touchControls.current?.leave()?.catch(() => {});
    touchControls.current?.reset();
    stopBrowsing(pane);
    function opened() {
      if (session) agentCompletions.review(sessionKey(session));
      if (session && !session.machine.local && !sharedSpacesRef.current.sessionRemovals?.includes(sessionKey(session))) {
        const { machineId, id, agentSessionId, title, cwd, agent, createdAt } = session;
        const entry = { machineId, id, agentSessionId, title, cwd, agent, createdAt, lastOpenedAt: Date.now() };
        setRecent((current) => [entry, ...current.filter((item) => sessionKey(item) !== sessionKey(entry))].slice(0, 64));
      }
    }
    const warm = await terminals.switchTo(pane, nativeChrome && !viewOnly && session && !session.machine.syncMac ? session : null,
      ownership.release, () => cacheTerminal(pane));
    const xterm = terminal.current;
    if (!xterm) return;
    pane.set("space", paneSpace);
    pane.set("selected", session);
    pane.set("temporary", shellMachine);
    pane.set("readOnly", warm ? false : viewOnly);
    setShowTerminal(true, pane.homeSpace);
    if (warm) {
      pane.set("link", "live");
      opened();
      return;
    }
    const cached = session && terminals.snapshots.get(sessionKey(session));
    const reset = "\x1b[?1049l\x1bc";
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
    const shell = shellMachine
      ? { id, machine: shellMachine, space: paneSpace, screen: "", pending: [], pendingSize: 0, agent: ephemeral?.agent, cwd: ephemeral?.cwd || undefined } satisfies TemporaryShell
      : null;
    if (shell) {
      liveTemporary.current = shell;
      setTemporaryShell(shell);
    }
    active.current = { id, machine: ("machineId" in target ? target.machine : target), readOnly: viewOnly, ready: false, painted: false, managed: Boolean(session),
      sessionKey: session ? sessionKey(session) : undefined,
      sharedCols: mobileClient && viewOnly ? session?.windowCols ?? undefined : undefined };
    pane.set("link", "opening");
    xterm.write(reset);
    let showingSnapshot = false;
    if (cached && cached.cols === xterm.cols && cached.rows === xterm.rows) {
      xterm.write(cached.screen);
      showingSnapshot = true;
    }
    if (terminalElement.current?.parentElement) terminalElement.current.parentElement.scrollLeft = 0;

    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    if (active.current?.id !== id || terminal.current !== xterm) return;
    fitTerminal(pane);

    const events = new Channel<TerminalEvent>();
    events.onmessage = terminalStream(terminals, pane, id, session, shell, liveTemporary, showingSnapshot ? reset : "", (id) => {
      if (shell) {
        liveTemporary.current = null;
        setTemporaryShell(null);
      }
      if (active.current?.id !== id) return;
      touchControls.current?.reset();
      active.current = null;
      if (shellMachine) {
        xterm.reset();
        pane.set("temporary", null);
        if (!paneBank.groups.get(pane.homeSpace)?.panes.some((item) => item.active.current)) setShowTerminal(false, pane.homeSpace);
        pane.set("link", "idle");
      } else {
        pane.set("link", "closed");
        if (session) {
          const revision = controlRevision.current;
          void listMachineSessions(session.machineId).then((listing) => {
            if (revision === controlRevision.current) updateListing(session.machineId, listing);
          }).catch(() => {});
        }
      }
    });

    try {
      if (session && verify) {
        type TerminalState = Pick<Session, "attached" | "windowCols"> | null;
        const latest = session.machine.syncMac
          ? await macTerminal<TerminalState>("state", { sessionId: session.id })
          : await invoke<TerminalState>("session_terminal_state", { machineId: session.machineId, sessionId: session.id });
        if (!latest) {
          terminals.snapshots.delete(sessionKey(session));
          throw new Error(uiText("会话已退出或不存在。", "The remote session has exited or no longer exists."));
        }
        if (active.current?.id !== id) return;
        viewOnly = viewOnlyWorkspace() || latest.attached;
        active.current.readOnly = viewOnly;
        active.current.sharedCols = mobileClient && viewOnly ? latest.windowCols ?? undefined : undefined;
        pane.set("readOnly", viewOnly);
        pane.set("selected", { ...session, ...latest });
        fitTerminal(pane);
      }
      const attachment = { slot: pane.address, attachmentId: id, cols: xterm.cols, rows: xterm.rows, events };
      if (session) {
        if (session.machine.syncMac) {
          await invoke("lan_mac_attach", { ...attachment, sessionId: session.id, readOnly: viewOnly });
        } else {
          await invoke("attach", { ...attachment, machineId: session.machineId, sessionId: session.id, readOnly: viewOnly,
            createdAt: session.createdAt, agentSessionId: session.agentSessionId, takeControl });
        }
      } else if (shellMachine) {
        await invoke("open_temporary_terminal", {
          ...attachment,
          machineId: endpointId(shellMachine),
          agent: ephemeral?.agent ?? null,
          cwd: ephemeral?.cwd || null,
        });
      }
      if (active.current?.id === id) {
        active.current.ready = true;
        if (xterm.cols !== attachment.cols || xterm.rows !== attachment.rows) {
          void invoke("terminal_resize", { attachmentId: id, cols: xterm.cols, rows: xterm.rows }).catch(() => {});
        }
        pane.set("link", "live");
        opened();
      }
    } catch (error) {
      if (shell && liveTemporary.current?.id === id) {
        liveTemporary.current = null;
        setTemporaryShell(null);
      }
      if (active.current?.id === id) {
        active.current = null;
        if (shellMachine) {
          pane.set("temporary", null);
          if (!paneBank.groups.get(pane.homeSpace)?.panes.some((item) => item.active.current)) setShowTerminal(false, pane.homeSpace);
        }
        pane.set("link", shellMachine ? "idle" : "closed");
      }
      throw error;
    }
  }

  function saveTemporaryScreen(pane = focusedPaneRef.current) {
    const { active, serializer } = pane;
    const shell = liveTemporary.current;
    if (shell && active.current?.id === shell.id && serializer.current) {
      shell.screen = serializer.current.serialize({ scrollback: 400 });
    }
  }

  async function resumeTemporary(shell: TemporaryShell, pane = focusedPaneRef.current) {
    const { active, terminal } = pane;
    const xterm = terminal.current;
    if (!xterm || liveTemporary.current?.id !== shell.id) return;
    if (active.current?.id === shell.id) return;
    xterm.blur();
    const previous = allPanes.find((item) => item.active.current?.id === shell.id);
    if (previous && previous !== pane) { focusTerminalPane(previous.slot); return; }
    if (active.current) await detachTerminal(true, false, pane);
    if (liveTemporary.current?.id !== shell.id) return;
    restoreSessionInspector(null);
    active.current = { id: shell.id, machine: shell.machine, readOnly: false, ready: true, painted: true, managed: false };
    pane.set("space", shell.space);
    pane.set("temporary", shell.machine);
    pane.set("selected", null);
    pane.set("readOnly", false);
    setShowTerminal(true, pane.homeSpace);
    pane.set("link", "live");
    xterm.write("\x1b[?1049l\x1bc" + shell.screen);
    for (const data of shell.pending) xterm.write(terminalBytes(data));
    shell.pending = [];
    shell.pendingSize = 0;
    requestAnimationFrame(() => {
      if (active.current?.id !== shell.id) return;
      fitTerminal(pane);
      void invoke("terminal_resize", { attachmentId: shell.id, cols: xterm.cols, rows: xterm.rows }).catch(() => {});
    });
  }

  async function selectSession(session: WorkspaceSession, connection?: SessionListing, slot?: Slot, move = false, takeControl = false, forceClaim = true) {
    if (currentProfiles.current.some((machine) => endpointId(machine) === session.machineId && !agentMachine(machine))) return;
    if (session.machine.syncMac && (!syncPaired || macTerminalAccess === false)) {
      setSettingsTab("sync");
      return;
    }
    if (session.machine.syncMac && syncConnection === "offline") {
      throw new Error(uiText("Mac 当前离线，重新连上后可打开此会话。", "This Mac is offline. Reconnect to open this session."));
    }
    const key = sessionKey(session);
    if (archivedKey(sharedSpacesRef.current, key)) return;
    const destination = sessionSpace(sharedSpacesRef.current, key), targetPanes = paneBank.get(destination).panes;
    if (destination !== spacesRef.current.active) { focusSpace(destination); await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); }
    const existing = allPanes.find(({ state }) => state.current.selected && sessionKey(state.current.selected) === key);
    const pane = move && slot !== undefined ? targetPanes[slot] : existing?.homeSpace === destination ? existing : targetPanes[slot ?? deckLayout.read(destination).focus];
    const moved = existing && existing !== pane && (move || existing.homeSpace !== destination) ? existing.state.current.readOnly : undefined;
    if (moved !== undefined && existing) await detachTerminal(true, false, existing);
    if (slot === undefined || move) focusRetainedPane(pane);
    if (sharedSpacesRef.current.sessionRemovals?.includes(key)) return;
    if (!connection && (session.needsConnection || !listings[session.machineId])) {
      connection = session.machine.local ? await refreshMachine(session.machineId)
        : await connectForSelection(session.machine, session);
      if (!connection) return;
    }
    if (connection) {
      const live = connection.sessions.find((item) => item.id === session.id);
      session = {
        ...session, ...live, exited: live?.exited ?? true, attached: live?.attached ?? false,
        agentSessionId: live?.agentSessionId || session.agentSessionId, needsConnection: false,
      };
    }
    agentCompletions.acknowledge(key);
    lastSpaceSession.current.set(sessionSpace(spaces, key), key);
    if (session.exited) {
      if (!canResumeSession(session)) {
        throw new Error(uiText("未保存原生会话 ID，无法继续原对话。", "The original conversation ID is unavailable."));
      }
      const saved = { agentSessionId: session.agentSessionId, cwd: session.cwd };
      if (session.machine.syncMac) await macTerminal("resume", { sessionId: session.id, saved });
      else await invoke("resume_exited_session", { machineId: session.machineId, sessionId: session.id, saved });
      if (pane.active.current?.sessionKey === key) await detachTerminal(false, false, pane);
      terminals.snapshots.delete(key);
      void terminals.discard(key);
      const listing = await refreshMachine(session.machineId);
      const resumed = listing.sessions.find((item) => item.id === session.id);
      if (!resumed || resumed.exited) {
        throw new Error(uiText("CLI 未能继续该会话。请确认 CLI 已登录并且原对话仍在。", "The CLI could not resume this session. Check that it is signed in and the original conversation still exists."));
      }
      setConnectedMachine(session.machine);
      await openTerminal({ ...session, ...resumed, agentSessionId: resumed.agentSessionId || session.agentSessionId }, resumed.attached, true, undefined, pane, forceClaim);
      return;
    }
    if (pane.active.current?.sessionKey === key && pane.active.current.ready && (!takeControl || !pane.active.current.readOnly)) {
      if (forceClaim) revealTiedMember(session);
      restoreSessionInspector(session);
      agentCompletions.review(key);
      return;
    }
    setConnectedMachine(session.machine);
    await openTerminal(session, takeControl ? false : (moved ?? session.attached), !takeControl && moved === undefined, undefined, pane, forceClaim);
  }

  function addCreatedSession(machineId: string, session: Session) {
    setListings(previous => ({
      ...previous,
      [machineId]: { ...previous[machineId], tmuxInstall: null, sessions: [session, ...(previous[machineId]?.sessions ?? []).filter(item => item.id !== session.id)] },
    }));
  }

  const [rotation, setRotation] = useState<WorkspaceSession>();
  function rotateAction(session: WorkspaceSession) {
    if (!session.cwd || session.needsConnection || session.exited) return;
    return () => { setSettingsTab(null); setRotation(session); };
  }

  function registerTiedSession(anchor: WorkspaceSession, created: SessionRecord, tie: SessionTie, tags: string[]) {
    const anchorKey = sessionKey(anchor), member = { key: sessionKey(created), role: tie.role };
    updateSpaces(current => {
      const destination = sessionSpace(current, anchorKey);
      const groups = tie.joinExisting ? current.ties.map(group => group.id !== tie.group ? group : {
        ...group, tags: mergeTiedTags(group.tags, tags), members: [...group.members, member],
        routes: group.routes && tie.routeFrom ? [...group.routes, { from: anchorKey, to: member.key }] : group.routes,
      }) : [...current.ties, { id: tie.group, pinned: pinKeys.has(anchorKey), tags: mergeTiedTags(tagsOf(anchor), tags),
        members: [{ key: anchorKey, role: "" }, member] }];
      return { ...current, ties: groups, assignments: placeSessions(current, tie.joinExisting ? [created] : [anchor, created], destination) };
    });
    lastSpaceSession.current.set(sessionSpace(sharedSpacesRef.current, anchorKey), member.key);
  }

  function createSession(event: FormEvent) {
    event.preventDefault();
    const machine = sessionMachines.find((candidate) => endpointId(candidate) === sessionTarget);
    if (!machine || needsProbe || sessionForm === "agent" && !agentAvailable(agent, listings[sessionTarget]?.agents)) return;
    const machineId = endpointId(machine);
    const anchor = tieAnchor;
    if (sessionForm === "agent" && tieTarget !== null && !anchor) return;
    void run(async () => {
      if (sessionForm === "temporary") {
        await openTerminal(machine);
        setSessionForm(null);
        return;
      }
      if (sessionMode === "ephemeral") {
        if (machine.syncMac) throw new Error(uiText("已配对的 Mac 暂不支持匿名临时会话。", "Anonymous temporary sessions are not supported on a paired Mac yet."));
        await openTerminal(machine, false, false, { agent, cwd: ephemeralCwd.trim() });
        setSessionForm(null);
        return;
      }
      const prepared = await worktreeDraft.prepare();
      const cwd = prepared.cwd;
      const tied = anchor ? { group: joiningTie?.id ?? crypto.randomUUID(), peerId: anchor.id, role: newTieRole.trim(),
        joinExisting: Boolean(joiningTie), monitor: joiningTie ? undefined : newTieMonitor } : undefined;
      const session = await createAgentSession(machine, agent, cwd, listMachineSessions, tied);
      const { id } = session;
      rememberSessionGit(sessionKey({ machineId, id }), prepared.git);
      const tags = parseTags(newSessionTags);
      const name = takeNewSessionName();
      if (tags.length || name) {
        const detailKey = sessionKey({ machineId, id });
        setDetails((previous) => {
          const existing = previous[detailKey];
          return { ...previous, [detailKey]: { name: name || existing?.name || "", tags } };
        });
      }
      const destination = anchor ? sessionSpace(sharedSpacesRef.current, sessionKey(anchor)) : spaces.active;
      flushSync(() => {
        if (anchor && tied) registerTiedSession(anchor, { ...session, machineId }, tied, tags); else assignSession({ ...session, machineId }, destination);
      });
      addCreatedSession(machineId, session);
      setSessionForm(null);
      setConnectedMachine(machine);
      const created = { ...session, machine, machineId };
      await openTerminal(created);
    });
  }

  function resumeLocalHistory(item: HistoryItem) {
    const machine = readyMachines.find((profile) => profile.local);
    if (!machine || sessionTarget !== "local") return;
    if (Object.values(spaces.assignments).some(({ space, session }) => space === archiveSpace && session.machineId === "local"
      && session.agent === agent && (session.agentSessionId === item.id || session.id.endsWith("-" + item.id)))) return;
    void run(async () => {
      const id = await invoke<string>("resume_local_session", { agent, historyId: item.id, cwd: item.cwd });
      if (selected?.machineId === "local" && selected.id === id && active.current?.ready) {
        setSessionForm(null);
        return;
      }
      const listing = await refreshMachine("local");
      const session = listing.sessions.find((candidate) => candidate.id === id);
      if (!session || session.exited) throw new Error(uiText("CLI 未能继续这条对话。请确认历史仍在本机且 CLI 已登录。", "The CLI could not resume this conversation. Check that its history exists locally and the CLI is signed in."));
      const key = sessionKey({ machineId: "local", id });
      const target = spaces.assignments[key] || sessions.some((item) => sessionKey(item) === key) ? sessionSpace(spaces, key) : spaces.active;
      assignSession({ ...session, machineId: "local" }, target);
      if (target !== spaces.active) setSpaces((current) => ({ ...current, active: target }));
      setConnectedMachine(machine);
      await openTerminal({ ...session, title: session.title || item.title, machine, machineId: "local" }, session.attached);
      setSessionForm(null);
    });
  }

  async function detachTerminal(keepSnapshot = true, keepTemporary = false, pane = focusedPaneRef.current) {
    const { terminal, active, gestures: touchControls } = pane;
    terminal.current?.blur();
    await touchControls.current?.leave()?.catch(() => {});
    touchControls.current?.reset();
    if (keepSnapshot) cacheTerminal(pane);
    const id = active.current?.id;
    const releasedKey = active.current?.sessionKey ?? (pane.state.current.selected ? sessionKey(pane.state.current.selected) : undefined);
    if (nativeChrome && releasedKey) ownership.release(pane.address, releasedKey);
    const shell = liveTemporary.current;
    if (shell && shell.id === id) {
      if (keepTemporary) {
        const xterm = terminal.current;
        if (xterm) await new Promise<void>((resolve) => xterm.write("", resolve));
        saveTemporaryScreen(pane);
      }
      else {
        liveTemporary.current = null;
        setTemporaryShell(null);
      }
    }
    active.current = null;
    if (!paneBank.groups.get(pane.homeSpace)?.panes.some((item) => item.active.current)) setShowTerminal(false, pane.homeSpace);
    if (pane.state.current.temporary) terminal.current?.reset();
    pane.set("link", "idle");
    pane.set("selected", null);
    pane.set("temporary", null);
    pane.set("space", undefined);
    pane.set("readOnly", false);
    stopBrowsing(pane);
    if (id && !(keepTemporary && shell?.id === id)) await invoke("detach", { attachmentId: id });
  }

  function closeTerminal() {
    void run(async () => {
      const pane = focusedPaneRef.current;
      const machineId = pane.state.current.selected?.machineId;
      deckLayout.update((layout) => {
        const sessions = [...layout.sessions] as typeof layout.sessions;
        sessions[pane.slot] = null;
        return { ...layout, sessions };
      });
      lastSpaceSession.current.delete(spaces.active);
      await detachTerminal(true, false, pane);
      if (machineId) await refreshMachine(machineId);
    });
  }

  function confirmEndSession(session: WorkspaceSession) {
    setError("");
    setExitForm(session);
  }

  function cancelEndSession() {
    setExitForm(null);
    setError("");
  }

  function endSession(choice: WorktreeRemovalChoice) {
    if (!exitForm) return;
    const { machine, machineId, id: sessionId } = exitForm;
    const key = sessionKey(exitForm);
    void run(async () => {
      const worktree = sessionGit(key)?.worktree;
      if (choice.remove && worktree) await removeWorktree(machineId, worktree, choice.deleteBranch);
      await removeTiedMember(key);
      if (machine.syncMac) await macTerminal("end", { sessionId });
      else await invoke("end_session", { machineId, sessionId });
      await terminals.discard(key);
      for (const pane of allPanes) if (pane.state.current.selected && sessionKey(pane.state.current.selected) === key) await detachTerminal(false, false, pane).catch(() => {});
      updateSpaces((current) => pruneRemovedSessions(current, [key]));
      forgetSessionGit([key]);
      forgetReviews([key]);
      setExitForm(null);
      if (!machine.syncMac) void refreshMachine(machineId).catch(() => {});
    });
  }

  /** Fills text into a session's terminal without submitting it; the user presses Enter. */
  async function stageIntoSession(key: string, text: string, tip = uiText("已填入终端，检查后按回车提交。", "Filled into the terminal. Review it, then press Enter."),
    verify?: () => Promise<void>, receiptText = text) {
    await run(async () => {
      const target = sessions.find((item) => sessionKey(item) === key);
      if (!target || target.exited) throw new Error(uiText("请先恢复目标会话。", "Resume the target session first."));
      await selectSession(target, undefined, undefined, false, !verify, !verify);
      const pane = paneBank.get(sessionSpace(sharedSpacesRef.current, key)).panes.find((item) => item.active.current?.sessionKey === key);
      const original = pane?.active.current;
      if (pane) { if (!verify) typeInTerminal(pane); await pane.inputWait.current; }
      const attachmentId = await track(key, receiptText, "CLI", () => stageAttachedDraft(() =>
        pane?.active.current?.sessionKey === key && !pane.browsing.current &&
          (!verify || (pane === focusedPaneRef.current && pane.active.current === original))
          ? pane.active.current : null, target.id, text, verify));
      setTerminalTip({ attachmentId, text: tip });
    }, true);
  }

  function insertTerminalText(text: string, status: string) {
    const pane = focusedPaneRef.current;
    const current = pane.active.current;
    const xterm = pane.terminal.current;
    if (!current?.ready || current.readOnly || !xterm) return;
    typeInTerminal(pane);
    xterm.paste(text);
    setTerminalTip({ attachmentId: current.id, text: status });
  }
  function updateContextFiles(key: string, update: (current: ContextFiles) => ContextFiles) {
    setContextFiles((previous) => ({ ...previous, [key]: update(previous[key] ?? emptyContextFiles) }));
  }
  function recordSessionFiles(key: string, paths: string[]) {
    if (!paths.length) return;
    updateContextFiles(key, (current) => ({
      ...current,
      paths: [...new Set([...paths, ...current.paths])],
    }));
  }

  async function addSessionFile(session: WorkspaceSession, source: "local" | { dropId: string } | { files: File[]; clipboard: boolean; dropped?: boolean }) {
    const key = sessionKey(session);
    if (fileTransfers.current.has(key)) return;
    const sourcePane = focusedPaneRef.current;
    const attachmentId = sourcePane.active.current?.id;
    fileTransfers.current.add(key);
    updateContextFiles(key, (current) => ({ ...current, uploading: true, error: "" }));
    const paths: string[] = [];
    const errors: string[] = [];
    try {
      const target = { machineId: session.machineId, sessionId: session.id };
      if (source === "local" && androidClient && hosted()) {
        const result = await invoke<{ paths: string[]; errors: string[] }>("add_session_file", { ...target, multiple: true });
        paths.push(...result.paths);
        errors.push(...result.errors);
      } else if (source === "local") {
        const path = await invoke<string | null>("add_session_file", target);
        if (path) paths.push(path);
      } else if ("dropId" in source) {
        const result = await invoke<{ paths: string[]; errors: string[] }>("drop_session_files", { ...target, dropId: source.dropId });
        paths.push(...result.paths);
        errors.push(...result.errors);
      } else {
        if (source.files.length > 64) {
          throw new Error(uiText("每次最多可添加 64 个文件。", "Add up to 64 files at a time."));
        }
        for (const file of source.files) {
          const name = source.clipboard ? clipboardImageName(file) : file.name;
          try {
            if (file.size > 24 * 1024 * 1024) {
              throw new Error(uiText("每个文件不能超过 24 MiB。", "Files must be 24 MiB or smaller."));
            }
            const path = await invoke<string | null>("upload_session_file", { ...target, name, data: await fileData(file) });
            if (path) paths.push(path);
          } catch (error) {
            errors.push(name + " · " + describe(error));
          }
        }
      }
    } catch (error) {
      errors.push(describe(error));
    } finally {
      recordSessionFiles(key, paths);
      const dropped = source !== "local" && ("dropId" in source || source.dropped);
      const attachment = sourcePane.active.current;
      if (focusedPaneRef.current === sourcePane && paths.length && dropped && defaults.insertDroppedPaths && attachment?.id === attachmentId && attachment?.sessionKey === key) {
        insertTerminalText(" " + paths.map(formatDroppedPath).join(" ") + " ",
          uiText("文件路径已填入，可继续编辑。", "File paths inserted. You can continue editing."));
      }
      if (paths.length && !errors.length) setFilePickerKey((current) => current === key ? null : current);
      fileTransfers.current.delete(key);
      updateContextFiles(key, (current) => ({ ...current, uploading: false, error: errors.join("\n") }));
    }
  }

  function chooseContextFile(session: WorkspaceSession) {
    setFilePickerKey(null);
    openSessionInspector(session);
    const request = ++fileLinkRequest.current;
    setInspector((current) => current ? { ...current, chooseFile: request } : current);
  }

  function referenceSessionFile(session: WorkspaceSession, path: string) {
    if (fileReference(path) === null) return false;
    recordSessionFiles(sessionKey(session), [path]);
    if (inspector?.chooseFile) {
      if (!docked) closeInspector();
      else setInspector((current) => current ? { ...current, chooseFile: undefined } : current);
    }
    return true;
  }
  function browseTerminal(pane = focusedPaneRef.current) {
    const { browsing: browsingTerminal, element: terminalElement, terminal } = pane;
    const xterm = terminal.current;
    if (!xterm) return;
    if (!browsingTerminal.current) {
      browsingTerminal.current = true;
      pane.set("terminalBrowsing", true);
      xterm.options.disableStdin = true;
      xterm.blur();
    }
    if (!document.activeElement?.closest("input, select, textarea, [contenteditable], dialog:modal")) {
      terminalElement.current?.focus({ preventScroll: true });
    }
  }
  function stopBrowsing(pane = focusedPaneRef.current) {
    const { terminal, browsing: browsingTerminal } = pane;
    if (!browsingTerminal.current) return;
    browsingTerminal.current = false;
    pane.set("terminalBrowsing", false);
    if (terminal.current) terminal.current.options.disableStdin = false;
  }

  function typeInTerminal(pane = focusedPaneRef.current) {
    const { terminal, active, browsing: browsingTerminal, gestures: touchControls, inputWait: terminalInputWait } = pane;
    const current = active.current;
    const xterm = terminal.current;
    if (!current?.ready || current.readOnly || !xterm || pane.homeSpace !== spacesRef.current.active || !pane.element.current?.getClientRects().length) return false;
    if (browsingTerminal.current) {
      stopBrowsing(pane);
      const restore = touchControls.current?.bottom();
      if (restore) {
        const waiting = restore.catch(() => {}).finally(() => {
          if (terminalInputWait.current === waiting) terminalInputWait.current = null;
        });
        terminalInputWait.current = waiting;
      }
    }
    xterm.focus();
    return true;
  }

  function backToSessions() {
    if (selected) revealTiedMember(selected);
    if (temporary) void run(() => detachTerminal(true, true));
    else if (hasTerminal) closeTerminal();
    else setShowTerminal(false);
  }

  function sendKey(data: string, pane = focusedPaneRef.current) {
    const { active, browsing: browsingTerminal, inputWait: terminalInputWait } = pane;
    const current = active.current;
    if (browsingTerminal.current || current?.readOnly || pane.homeSpace !== spacesRef.current.active) return;
    const dropped = () => setError(uiText("断线期间的输入未发送。接回会话后请重新输入。", "Input while disconnected was not sent. Re-enter it after reconnecting."));
    if (!current?.ready) { dropped(); return; }
    function send() {
      if (!current || active.current?.id !== current.id || !active.current.ready) { dropped(); return; }
      if (browsingTerminal.current) return;
      void invoke("terminal_input", { attachmentId: current.id, data }).catch(() => {
        if (active.current?.id !== current.id && active.current?.ready) return;
        setError(uiText("连接中断，最后的输入可能未送达。请在终端核对后再输入。", "The connection was interrupted. Check the terminal before re-entering the last input."));
      });
    }
    if (terminalInputWait.current) void terminalInputWait.current.then(send);
    else send();
  }

  const terminalStatus = temporary ? (link === "opening" ? uiText("正在连接", "Connecting") : uiText("临时连接", "Temporary connection")) : link === "opening" ? uiText("正在接回", "Reconnecting") : link === "closed" ? uiText("已分离", "Detached") : readOnly ? uiText("只读", "Read-only") : uiText("已连接", "Connected");
  const sessionsBySpace = new Map<string, WorkspaceSession[]>();
  for (const session of sessions) {
    const key = sessionKey(session);
    const id = sessionSpace(spaces, key);
    const entries = sessionsBySpace.get(id) ?? [];
    entries.push(session);
    sessionsBySpace.set(id, entries);
  }
  const activeSessions = sessionsBySpace.get(spaces.active) ?? [];
  const quotaTargets = spaceQuotaTargets(sessionsBySpace.get(sidebarSpaceId) ?? [], (id, pairedMac) => pairedMac
    ? syncPaired && syncConnection === "online" && macTerminalAccess === true
    : Boolean(listings[id]) && !unreachable.has(id));
  const tagsOf = (session: WorkspaceSession) => tiedByKey.get(sessionKey(session))?.tags ?? displayDetails[sessionKey(session)]?.tags ?? [];
  const spaceSettingsTags = spaceSettingsId
    ? [...new Set((sessionsBySpace.get(spaceSettingsId) ?? []).flatMap(tagsOf))].sort((a, b) => a.localeCompare(b))
    : [];
  const titleOf = (session: WorkspaceSession) => displayDetails[sessionKey(session)]?.name || automaticTitle(session);
  const tiedRole = (key: string) => tiedByKey.get(key)?.members.find((member) => member.key === key)?.role.trim();
  const memberDisplayName = (session: WorkspaceSession) => tiedRole(sessionKey(session)) || titleOf(session);
  const groupPreference = (key: string, id = spaces.active) => id === defaultSpace ? key : id + ":" + key;
  const groupRanks = new Map(pinnedGroups.map((key, index) => [key, index]));
  type SessionBlock = { key: string; sessions: WorkspaceSession[]; tied?: TiedGroup };
  type SessionGroup = { key: string; title: string; subtitle?: string; description?: string; blocks: SessionBlock[] };
  function groupsForSpace(id: string, view = spaces.views[id] ?? defaultSpaceView): SessionGroup[] {
    const { group: mode, tag } = view;
    const visible = (sessionsBySpace.get(id) ?? []).filter((session) => !tag || tagsOf(session).includes(tag))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || sessionKey(a).localeCompare(sessionKey(b)));
    const byKey = new Map(visible.map((session) => [sessionKey(session), session]));
    const blocks = new Map<string, SessionBlock>();
    for (const session of visible) {
      const key = sessionKey(session);
      const tied = tiedByKey.get(key);
      const blockKey = tied?.id ?? key;
      if (!blocks.has(blockKey)) blocks.set(blockKey, {
        key: blockKey, tied, sessions: tied ? tied.members.flatMap((member) => byKey.get(member.key) ?? []) : [session],
      });
    }
    const isPinned = (block: SessionBlock) => block.tied?.pinned ?? pinKeys.has(block.key);
    const pinned: SessionGroup = { key: "pinned", title: uiText("已置顶", "Pinned"), blocks: [...blocks.values()].filter(isPinned) };
    const regular = [...blocks.values()].filter((block) => !isPinned(block));
    if (mode === "all") return [pinned, { key: "all", title: "", blocks: regular }].filter((group) => group.blocks.length);
    const grouped = new Map<string, SessionGroup>();
    function add(group: Omit<SessionGroup, "blocks">, block: SessionBlock) {
      const entry = grouped.get(group.key) ?? { ...group, blocks: [] };
      entry.blocks.push(block);
      grouped.set(group.key, entry);
    }
    for (const block of regular) {
      const session = block.sessions[0]!;
      if (mode === "folders") {
        const directory = groupingDirectory(sessionKey(session), session.cwd);
        const path = directory ? directory.replace(/\/+$/, "") || "/" : "";
        const key = "folder:" + JSON.stringify([session.machineId, path]);
        const title = path.split("/").at(-1) || path || uiText("未知目录", "Unknown folder");
        const machine = machineName(session.machine);
        const description = path ? machine + " · " + path : machine;
        add({ key, title, subtitle: path || undefined, description }, block);
      } else {
        const tags = tagsOf(session);
        const placement = block.tied ? [tag || tags[0] || ""] : tags.length ? tags : [""];
        for (const value of placement) add({ key: value ? "tag:" + value : "untagged", title: value || uiText("未标记", "Untagged") }, block);
      }
    }
    const rank = (key: string) => groupRanks.get(groupPreference(key, id)) ?? pinnedGroups.length;
    const ordered = [...grouped.values()].sort((a, b) =>
      rank(a.key) - rank(b.key) || Number(a.key === "untagged") - Number(b.key === "untagged") ||
      a.title.localeCompare(b.title) || (a.description ?? "").localeCompare(b.description ?? ""));
    return pinned.blocks.length ? [pinned, ...ordered] : ordered;
  }
  const activeSpace = spaces.items.find((space) => space.id === sidebarSpaceId) ?? spaces.items[0]!;
  const displaySpaces = spaces.items.map((space) => space.id === archiveSpace ? { ...space, name: uiText("归档", "Archive") } : space.id === defaultSpace && space.name === "默认空间"
    ? { ...space, name: uiText("默认空间", "Default space") } : space);
  const activeSpaceName = previewOverview ? overviewSpace().name : displaySpaces.find((space) => space.id === activeSpace.id)?.name ?? activeSpace.name;
  const spaceSettingsDisabled = previewOverview || Boolean(spacePreview) || spaces.active === archiveSpace;
  const archives = useSessionArchives({ spaces, profiles, details: displayDetails, showBoard: () => setShowTerminal(true), update: updateSpaces, activate: focusSpace, detach: async (keys) => {
    await Promise.all(keys.map(key => terminals.discard(key)));
    for (const pane of allPanes) if (pane.state.current.selected && keys.includes(sessionKey(pane.state.current.selected))) await detachTerminal(false, false, pane).catch(() => {});
  } });
  const archiveSession = (session: WorkspaceSession) => archives.request({ ...session, title: titleOf(session) }, tiedByKey.get(sessionKey(session)));
  const activeGroups = groupsForSpace(sidebarSpaceId);
  const activeTag = spaces.views[sidebarSpaceId]?.tag;
  const spaceSessionState = (session: WorkspaceSession) => {
    if (session.exited) return "exited";
    if (sessionIsLive(session, !unreachable.has(session.machineId)) &&
      session.activitySource === "cli" && session.activity !== "unknown") return session.activity;
  };
  const activeSessionsInSidebar = [...sessionsBySpace.values()].flat().filter((session) => {
    const state = spaceSessionState(session);
    return state === "running" || state === "background" || state === "waiting";
  }).sort((a, b) => Number(b.activity === "waiting") - Number(a.activity === "waiting"));
  const spaceActivity = useSpaceActivity([...sessionsBySpace].flatMap(([space, entries]) => entries.map((session) => ({
    key: sessionKey(session), space, token: session.completionToken, state: spaceSessionState(session),
  }))), spaces.active, spaceIds);
  const activityContext = (session: WorkspaceSession) => [
    displaySpaces.find((space) => space.id === sessionSpace(spaces, sessionKey(session)))?.name,
    machineName(session.machine),
  ].filter(Boolean).join(" · ");
  const noticeItem = (notice: AgentNotice) => {
    const session = sessions.find((item) => sessionKey(item) === notice.key);
    const status = notice.kind === "tied"
      ? uiText(`${notice.roles.target} 已完成 ${notice.roles.sender} 的任务`, `${notice.roles.target} completed a task from ${notice.roles.sender}`)
      : notice.kind === "waiting" ? waitingLabel(notice.reason)
      : notice.kind === "manual" ? uiText("标为未读", "Marked unread")
      : notice.kind === "bell" ? uiText("终端响铃", "Terminal bell")
      : notice.kind === "exited" ? uiText("会话已退出", "Session exited")
      : notice.kind === "completed" ? uiText("回复已完成", "Response complete") : uiText("已回到空闲", "Idle");
    return {
      key: notice.key, notice, status,
      title: session ? memberDisplayName(session) : uiText("会话不可用", "Session unavailable"),
      context: session ? [tiedRole(sessionKey(session)) && titleOf(session), activityContext(session)].filter(Boolean).join(" · ") : "",
      available: Boolean(session),
    };
  };
  const experiments = useExperiments({ mac: nativeChrome || hosted(), phone: androidClient && !hosted(), paired: syncPaired, macId: syncMacProfileId,
    primary: canScheduleLocally() && (!nativeChrome || currentWindowLabel() === "main"), machineIds: ["local", ...profiles.filter((p) => !p.local && !p.syncMac && agentMachine(p)).map(endpointId)],
    space: spaces.active, spaceFor: (key) => sessionSpace(spaces, key) });
  const noticeItems = defaults.agentNotices
    ? agentCompletions.notices.filter((notice) => isUnreadActivityNotice(notice) && !removedKeys.has(notice.key)).map(noticeItem) : [];
  const currentSession = selected && sessionSpace(spaces, sessionKey(selected)) === spaces.active && !profiles.some((machine) => endpointId(machine) === selected.machineId && !agentMachine(machine))
    ? sessions.find((session) => sessionKey(session) === sessionKey(selected)) ?? selected : null;
  const overleafSession = nativeChrome && currentSession?.machineId === "local" && !currentSession.exited && !temporary ? currentSession.id : undefined;
  const overleaf = useOverleaf(nativeChrome, overleafSession);
  const overleafWorkspace = useOverleafWorkspace(overleaf, spaces.active, stageIntoSession, () => focusedPaneRef.current.active.current);
  const overleafMode = Boolean(overleaf.active);
  const visibleSplit = splitTerminals && !overleafMode;
  const highlightedKey = currentSession ? sessionKey(currentSession) : undefined;
  const otherPaneSession = splitTerminals ? panes[focusedSlot === 0 ? 1 : 0].state.current.selected : null;
  const otherPaneKey = otherPaneSession ? sessionKey(otherPaneSession) : undefined;
  const activeTieId = highlightedKey ? tiedByKey.get(highlightedKey)?.id : undefined;
  const tiedClock = useTiedBoardClock(Boolean(activeTieId));
  const terminalRole = currentSession && tiedRole(sessionKey(currentSession));
  useLayoutEffect(() => {
    const key = revealTiedKey.current;
    const row = key && sidebarPanel.current?.querySelector<HTMLElement>(`[data-session-key="${CSS.escape(key)}"]`);
    if (!row || !row.getClientRects().length) return;
    revealTiedKey.current = null;
    row.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [collapsedGroups, currentSession, showTerminal, sidebarSpaceId, spaces.views]);
  useEffect(() => {
    const current = active.current;
    if (!mobileClient || !current?.readOnly) return;
    current.sharedCols = currentSession?.windowCols ?? undefined;
    fitTerminal();
  }, [currentSession?.windowCols]);

  const contextKey = currentSession && sessionKey(currentSession);
  useEffect(() => {
    setFilePickerKey((key) => key === contextKey ? key : null);
  }, [contextKey]);
  const currentFiles = contextKey ? contextFiles[contextKey] ?? emptyContextFiles : emptyContextFiles;
  const canCompose = Boolean(currentSession && link === "live" && !readOnly && !busy && !currentSession.exited);
  const filePickerSession = filePickerKey && filePickerKey === contextKey ? currentSession : undefined;
  const terminalFileOver = useSessionFileDrop(terminalArea,
    Boolean(canCompose && currentSession && !currentSession.machine.syncMac && !currentFiles.uploading),
    (dropId) => { if (currentSession) void addSessionFile(currentSession, { dropId }); });
  const pickerFileOver = useSessionFileDrop(filePickerArea,
    Boolean(filePickerSession && canCompose && !currentFiles.uploading),
    (dropId) => { if (filePickerSession) void addSessionFile(filePickerSession, { dropId }); }, true);
  const currentTip = terminalTip && terminalTip.attachmentId === active.current?.id ? terminalTip.text : "";
  const requestedSession = inspector?.session;
  const inspectedSession = requestedSession && (sessions.find((session) => sessionKey(session) === sessionKey(requestedSession)) ?? requestedSession);
  const canDockInspector = !nativeChrome && !androidClient && wideLayout && (!mobileClient || mobileLayout === "hd");
  const docked = Boolean(inspector && (nativeChrome || (inspectedSession && inspectorDocked && canDockInspector)));
  const councilInfo = (g: TiedGroup) => {
    const entry = spaces.assignments[g.members[0]?.key];
    const machine = profiles.find(p => endpointId(p) === entry?.session.machineId);
    return { title: entry?.session.title, spaceName: displaySpaces.find(s => s.id === entry?.space)?.name, machine: machine && machineName(machine) };
  };
  const roomLookup = { sessions, keyOf: sessionKey, titleOf, place: councilInfo };
  const saveCouncil = (g: TiedGroup) => storeTiedSettings(g, true);
  const roomPanel = useRoomPanel(ties, tiedInboxes, roomLookup, openSidebarActivity, JSON.stringify([spaces.active, highlightedKey]));
  const currentTie = currentSession ? tiedByKey.get(sessionKey(currentSession)) : undefined;
  const memberStrips = visibleMemberStrips(activeSessions, currentTie?.members, highlightedKey, unreachable);
  const roomTie = roomPanel.visible(onOverview ? undefined : highlightedKey, onOverview || (!overleafMode && !webPreview && !docked));
  const withRightPanel = Boolean(webPreview || docked || overleafMode || (roomTie && !mobileClient));
  const nearbyCandidates = nearby.filter((mac) => !profiles.some((machine) => machine.host === mac.host));
  const machineInView = selected?.machine ?? temporary ?? connectedMachine;
  const workspaceMachine = machineInView && (profiles.find((machine) => endpointId(machine) === endpointId(machineInView)) ?? machineInView);
  const inspectedMachine = inspector && (profiles.find((machine) => endpointId(machine) === endpointId(inspector.machine)) ?? inspector.machine);
  const canJoinTie = (session: WorkspaceSession) => !session.exited && !session.needsConnection &&
    !unreachable.has(session.machineId) && !tiedByKey.has(sessionKey(session));
  const tieCandidates = activeSessions.filter((session) => session.machineId === sessionTarget && canJoinTie(session));
  const contextGroup = tieContext ? tiedByKey.get(tieContext) : undefined;
  const contextAnchor = contextGroup && contextGroup.members.length < 24 ? activeSessions.find((session) =>
    sessionKey(session) === tieContext && session.machineId === sessionTarget && !session.needsConnection && !unreachable.has(session.machineId)) : undefined;
  const joiningTie = contextAnchor && tieTarget === tieContext ? contextGroup : undefined;
  const tieAnchor = tieContext !== null && tieTarget === tieContext ? contextAnchor : tieCandidates.find((session) => sessionKey(session) === tieTarget);
  const editedTie = ties.find((group) => group.id === tiedSettingsId);
  const tiedAnchor = editedTie && spaces.assignments[editedTie.members[0]!.key];
  const useMacTiedRelay = mobileClient && syncPaired && macTerminalAccess !== false;
  const { refreshInboxes, roomReads } = useTiedInboxes({ useMacRelay: useMacTiedRelay, ties, assignments: spaces.assignments, connectedProfiles, tiedSettingsId, tiedInboxes, tiedInboxRevision, currentListings, setTiedInboxes });
  const roomCall = useTiedRooms({ ties, assignments: spaces.assignments, profiles, connected: connectedProfiles, useMacRelay: useMacTiedRelay, inboxes: tiedInboxes, setInboxes: setTiedInboxes, revision: tiedInboxRevision, listings, scheduler: nativeChrome && canScheduleLocally() });
  const bridge = useTiedBridge({ coord: {
    info: councilInfo, read: id => roomReads.get(id), todos: () => todos.content?.items ?? [],
    refresh: refreshMachine, inboxes: refreshInboxes,
    remove: group => storeTiedSettings({ ...group, members: [] }, true),
    adopt: (group, members, space) => updateSpaces(current => current.ties?.some(t => t.id === group.id) ? current : {
      ...current, ties: [...(current.ties ?? []), group], assignments: placeSessions(current, members, space),
    }),
  }, groups: ties, inboxes: tiedInboxes, assignments: spaces.assignments, connected: connectedProfiles, profiles, listings,
    enabled: hosted() || nativeChrome || mobileClient && syncPaired, macOffline: !hosted() && mobileClient && syncConnection === "offline", relay: nativeChrome && canScheduleLocally(), phone: mobileClient && !hosted(),
    lookupKey: (key) => mobileClient && syncMacProfileId ? remapSessionKey(key, "local", syncMacProfileId) : key });
  const requestsFor = (group: TiedGroup) => {
    const ids = new Map(group.members.map(({ key }) => [spaces.assignments[key]?.session.id, key]));
    return [...(tiedInboxes[group.id]?.messages ?? []).filter(({ sender, target }) =>
      ids.has(sender) && ids.has(target) && (group.routes === undefined ||
        group.routes.some(({ from, to }) => from === ids.get(sender) && to === ids.get(target)))), ...bridge.pending(group)]
      .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
  };
  useDiaDesign({ enabled: nativeChrome, stage: stageIntoSession, report: setError, machineOf: (key) => sessions.find((item) => sessionKey(item) === key && !item.exited),
    targets: sidebarDesignTargets(displaySpaces, (id) => groupsForSpace(id, { ...(spaces.views[id] ?? defaultSpaceView), tag: "" }), (item, tied) => item.exited ? null : { key: sessionKey(item), title: tied ? memberDisplayName(item) : titleOf(item), detail: machineName(item.machine), focused: sessionKey(item) === viewedKey }) });

  const memberRequests = useTiedMemberRequests({ inbox: (group) => tiedInboxes[group.id], endMember: confirmEndSession,
    stage: (key, text, verify) => stageIntoSession(key, text, undefined, verify), reload: refreshInboxes,
    reveal: id => setTiedSettingsId(current => current === id ? null : current),
    allowed: (id, from, to) => {
      const spaces = sharedSpacesRef.current;
      const group = spaces.ties?.find(tie => tie.id === id);
      return !!group && [from, to].every(key => group.members.some(member => member.key === key) &&
        !archivedKey(spaces, key) && !spaces.sessionRemovals?.includes(key)) &&
        (!group.routes || group.routes.some(route => route.from === from && route.to === to));
    },
    onPolicySaved: (id, spawnPolicy) => { tiedInboxRevision.current++; setTiedInboxes((current) => current[id] ? { ...current, [id]: { ...current[id], spawnPolicy } } : current); },
    member: (group, id) => sessions.find((item) => item.id === id && group.members.some(({ key }) => key === sessionKey(item))),
    refresh: (session) => refreshMachine(session.machineId), agents: (machineId) => listings[machineId]?.agents,
    adopt: (group, created, role, routeFrom) => {
      const first = group.members[0];
      if (!first) return;
      const member = { key: sessionKey(created), role };
      const current = sharedSpacesRef.current;
      if (current.sessionRemovals?.includes(member.key) || archivedKey(current, member.key) ||
        current.ties?.some(tie => tie.members.some(item => item.key === member.key)) ||
        !current.ties?.some(tie => tie.id === group.id)) return;
      flushSync(() => {
        addCreatedSession(created.machineId, created);
        updateSpaces(state => ({ ...state, assignments: placeSessions(state, [created], sessionSpace(state, first.key)),
          ties: (state.ties ?? []).map((item) => item.id !== group.id || item.members.some(m => m.key === member.key) ? item :
            { ...item, members: [...item.members, member], routes: item.routes && routeFrom ?
              [...item.routes, { from: routeFrom, to: member.key }] : item.routes }) }));
      });
    } });
  const tiedQueue = tiedApprovalQueue(ties, requestsFor, memberRequests.list);
  const review = useTiedAuto(canScheduleLocally() && nativeChrome && !tiedSettingsId && !tiedBusy, () => autoCandidates(ties, requestsFor, tiedInboxes),
    ({ group, message }) => resolveTiedRequest(group, message, "approve", undefined, [], true));
  useReviewLease(tiedSettingsId, review.messages);
  const nextTiedRequest = tiedQueue[0];
  const otherTiedInboxes = otherTiedQueues(tiedQueue, tiedSettingsId).map(({ group, count }) => {
    const names = group.members.map(({ key }) => {
      const session = sessions.find((item) => sessionKey(item) === key);
      return session ? titleOf(session) : spaces.assignments[key]?.session.title || uiText("会话暂不可用", "Session unavailable");
    });
    return { id: group.id, label: group.members.map(({ role }, index) => role.trim() || names[index]).join(" · "), title: names.join(" · "), count };
  });
  const sessionMachines = sessionForm === "temporary" ? temporaryMachines : readyMachines;
  const selectedAgents = listings[sessionTarget]?.agents;
  const sessionMachine = sessionMachines.find(machine => endpointId(machine) === sessionTarget);
  const needsProbe = sessionForm === "agent" && !!sessionMachine?.veryHappy &&
    (!listings[sessionTarget] || unreachable.has(sessionTarget) || !!listings[sessionTarget].tmuxInstall);
  useEffect(() => {
    if (!sessionMachine?.veryHappy || sessionForm !== "agent" || needsProbe || !selectedAgents ||
        installing.has(sessionTarget) || agentAvailable(agent, selectedAgents)) return;
    const available = agents.find(choice => agentAvailable(choice, selectedAgents));
    if (available) setAgent(available);
  }, [sessionMachine, sessionForm, needsProbe, selectedAgents, installing, sessionTarget, agent]);
  const showLocalHistory = sessionForm === "agent" && sessionTarget === "local" && sessionMode === "history" && agentAvailable(agent, selectedAgents);
  const fleet = fleetMachines(topLevelMachines, listings, unreachable, machineChecks, installing, installIssues, tailnetOffline);
  const machineStates = new Map(fleet.map((machine) => [machine.id, machine.state]));
  const sessionCounts = new Map<string, number>();
  for (const session of sessions) {
    const key = JSON.stringify([session.machineId, titleOf(session)]);
    sessionCounts.set(key, (sessionCounts.get(key) ?? 0) + 1);
  }

  function openSessionForm(mode: "agent" | "temporary" = "agent", requestedMachine?: string) {
    if (onOverview || spaces.active === archiveSpace) return;
    if (mode === "temporary" && liveTemporary.current) {
      const shell = liveTemporary.current;
      focusSpace(shell.space);
      void run(() => resumeTemporary(shell));
      return;
    }
    const machines = mode === "temporary" ? temporaryMachines : readyMachines;
    const inherited = mode === "agent" && !requestedMachine ? currentSession : null;
    const currentId = inherited ? inherited.machineId : workspaceMachine ? endpointId(workspaceMachine) : connectedId;
    const target = requestedMachine ? machines.find(machine => endpointId(machine) === requestedMachine)
      : machines.find(machine => endpointId(machine) === currentId) ?? machines.find(machine => connectedProfiles.includes(machine)) ?? machines[0];
    if (!target) return;
    const targetId = endpointId(target);
    if (requestedMachine) setSettingsTab(null);
    setError("");
    setTieContext(inherited && tiedByKey.has(sessionKey(inherited)) ? sessionKey(inherited) : null);
    setNewTieRole("");
    setCwd(inherited && inherited.machineId === targetId ? inherited.cwd : "");
    setEphemeralCwd("");
    setNewSessionTags(inherited ? tagsOf(inherited).join("，") : ""); setNewSessionName("");
    chooseSessionTarget(targetId, defaults.defaultAgent, Boolean(inherited && inherited.machineId === targetId));
    setSessionForm(mode);
  }

  function chooseSessionTarget(id: string, preferred: Agent = agent, preferNew = false) {
    const availability = listings[id]?.agents;
    const next = agentAvailable(preferred, availability) ? preferred : agents.find((choice) => agentAvailable(choice, availability)) ?? preferred;
    setSessionTarget(id);
    setTieTarget(null);
    setNewTieMonitor(initialMonitor(availability));
    setSessionMode(!preferNew && id === "local" && agentAvailable(next, availability) ? "history" : "new");
    setAgent(next);
  }
  function showMachineDetails(machine: Profile, initialTab?: "files" | "forwarding") {
    setFleetOpen(false);
    setInspectorDocked(false);
    previews.setActiveKey(null);
    setInspector({ machine, initialTab });
  }

  function startMachineRename(machine: Profile) {
    setMachineDraft(machine.name ?? "");
    setRenamingMachine(machine);
  }

  function saveMachineName(value: string) {
    if (!renamingMachine) return;
    const id = endpointId(renamingMachine);
    const name = value.trim() || undefined;
    const next = profiles.map((machine) => endpointId(machine) === id ? { ...machine, name, updatedAt: Date.now() } : machine);
    localStorage.setItem(profilesKey, JSON.stringify(next.filter(p => !p.veryHappy)));
    setProfiles(next);
    setRenamingMachine(null);
  }

  function inspectorTabs(session: WorkspaceSession, web = false) {
    if (mobileClient || session.machine.syncMac || overleafMode) return null;
    const owner = sessionKey(session);
    const page = spaceWebPreviews.find(p => !p.dormant && p.source.session === owner);
    return <InspectorTabs owner={owner} web={web}
      browse={page ? () => previews.setActiveKey(page.key) : nativeChrome && session === currentSession ? desktop.address : undefined}
      git={() => { if (web) openSessionInspector(session); }}
      files={() => {
        fileBrowsing(owner).tab = "files";
        if (web) openSessionInspector(session);
        const request = ++fileLinkRequest.current;
        setInspector(prev => prev ? { ...prev, showFiles: request } : prev);
      }} />;
  }

  function detailsContent(machine: Profile, close: () => void, target?: NonNullable<typeof inspector>, session?: WorkspaceSession, settings?: { tab?: "files" | "forwarding" }) {
    const id = endpointId(machine);
    const source = { machineId: id, machineName: machineName(machine), session: session && sessionKey(session) };
    return <Suspense fallback={<p className="detail-empty">{uiText("正在打开详情…", "Opening details…")}</p>}>
      {session && target && !target.chooseFile && inspectorTabs(session)}
      {session && !machine.syncMac && <WorktreeStatus machineId={id} sessionKey={sessionKey(session)} />}
      {session && !machine.syncMac && <ReviewHost machineId={id} sessionKey={sessionKey(session)} cwd={session.cwd} stage={stageIntoSession}
        targets={(tiedByKey.get(sessionKey(session))?.members ?? []).flatMap((member) => { const peer = sessions.find((item) => sessionKey(item) === member.key);
          return peer && member.key !== sessionKey(session) ? [{ key: member.key, label: member.role.trim() || titleOf(peer) }] : []; })} />}
      {!session && <MachineGroupSettings key={id} machine={machine} profiles={profiles} fold={mobileClient && !!settings}
        change={(updated) => setProfiles((items) => items.map((p) => endpointId(p) === id ? updated : p))}
        add={(endpoint) => openMachineForm("add", endpoint)} online={(member) => connectedProfiles.some((p) => endpointId(p) === endpointId(member))}
        active={(member) => machineChecks[endpointId(member)] === "checking"}
        terminal={openGroupTerminal} connect={(member) => openMachineForm("connect", member)}
        remove={(member) => { setError(""); setMachineRemoval(member); }} />}
      <RemoteDetails key={(session ? sessionKey(session) : id) + ":" + (target?.file?.request ?? "")}
        browsing={session ? fileBrowsing(sessionKey(session)) : undefined}
        outputs={session ? outputContext(session) : undefined}
        machineId={id} host={machine.host}
        linkedFile={target?.file} pairedMac={machine.syncMac} chooseFile={target?.chooseFile}
        onOpenHtml={machine.syncMac ? undefined : previews.htmlOpener(source, overleafMode ? "window" : "preview", close, (error) => setError(describe(error)))}
        onReferenceFile={session && !machine.syncMac ? (path) => referenceSessionFile(session, path) : undefined}
        onOpenWebLink={nativeChrome ? (url, forward) => previews.openForward(url, { ...source, forward }, target ? undefined : close) : undefined}
        onForwardRenamed={nativeChrome ? (forward) => previews.setDocked((current) => current.map((preview) =>
          preview.source.machineId === id && preview.source.forward?.id === forward.id
            ? { ...preview, source: { ...preview.source, forward } } : preview)) : undefined}
        showFiles={target?.showFiles} initialTab={target?.initialTab ?? settings?.tab}
        allowForwarding={workspaceWritable && (!session || !!machine.veryHappy) && (!machine.local || hosted()) && !machine.syncMac}
        onRenameMachine={() => startMachineRename(machine)}
        onRemoveMachine={machine.veryHappy || machine.local || machine.syncMac ? undefined : () => { setError(""); setMachineRemoval(machine); }}
        machineInfo={fleet.find((item) => item.id === id)}
        sessionStats={session ? undefined : machineSessionStats(id, sessions, Boolean(listings[id]) && !unreachable.has(id))}
        sessionTitles={Object.fromEntries(sessions.filter((item) => item.machineId === id).map((item) => [item.id, titleOf(item)]))}
        onSelectSession={(sessionId) => {
          const selected = sessions.find((item) => item.machineId === id && item.id === sessionId);
          if (!selected) return;
          if (!target || !docked) close();
          if (onOverview) openSidebarActivity(sessionKey(selected));
          else void selectSession(selected);
        }}
        onInstallAgents={machine.syncMac ? undefined : () => void provisionMachine(id)}
        connected={machine.veryHappy ? profiles.includes(machine) : Boolean(listings[id]) && !unreachable.has(id)} session={session}
        onConnect={() => {
          if (target) close();
          selectMachine(machine);
        }} onConnectionOptions={machine.veryHappy || machine.local || machine.syncMac ? undefined : () => {
          if (target) close();
          openMachineForm("connect", machine);
        }} />
    </Suspense>;
  }

  function editSession(session: WorkspaceSession) {
    const saved = displayDetails[sessionKey(session)];
    setDraftName(saved?.name ?? "");
    setDraftTags(tagsOf(session).join("，"));
    setEditing(session);
  }

  function inspectSession(session: WorkspaceSession) {
    openSessionInspector(session);
    if (!session.createdAt) void refreshMachine(session.machineId).catch(() => {});
  }

  function outputContext(session: WorkspaceSession) {
    const key = sessionKey(session);
    const group = tiedByKey.get(key);
    const members = group && new Map(group.members.map(({ key, role }) => {
      const member = sessions.find((item) => sessionKey(item) === key);
      return [key, role.trim() || (member ? titleOf(member) : spaces.assignments[key]?.session.title || uiText("成员", "Member"))];
    }));
    return { session: key, members, openWeb: (output: SessionOutput) => openSessionWeb(output.target, session.machine, output.session) };
  }

  function openSessionWeb(url: string, machine: Profile, session?: string) {
    const link = loopbackLink(url);
    if (link && machine.syncMac) {
      setError(uiText("此链接指向 Mac 本机，可在 Mac 的浏览器打开。", "This link points to localhost on your Mac. Open it in a browser on the Mac."));
    } else if (link && (!machine.local || hosted())) {
      setPortLink({ machine, link, session });
    } else void previews.open(url, "preview", {
      machineId: endpointId(machine), machineName: machineName(machine), session,
    }).then(() => { if (session) rememberOutput(session, { kind: "web", target: url }); })
      .catch((error) => setError(describe(error)));
  }

  function openSessionInspector(session: WorkspaceSession, file?: { path: string; request: number }) {
    previews.setActiveKey(null);
    const key = sessionKey(session);
    const previous = sessionInspectors.current.get(key);
    sessionInspectors.current.set(key, {
      ...previous, session, open: true, docked: previous?.docked ?? dockPreference.current, file: file ?? previous?.file,
    });
    restoreSessionInspector(session);
  }

  function restoreSessionInspector(session: WorkspaceSession | null) {
    const targetSpace = session ? sessionSpace(sharedSpacesRef.current, sessionKey(session)) : spacesRef.current.active;
    const pane = session && sessionInspectors.current.get(sessionKey(session));
    setInspector(pane?.open && session ? { machine: session.machine, session, file: pane.file } : null, targetSpace);
    setInspectorDocked(Boolean(pane?.docked), targetSpace);
    setInspectorWidth(pane?.width, targetSpace);
  }
  function openSidebarActivity(key: string) {
    if (controlBusy.current) return;
    const session = sessions.find((item) => sessionKey(item) === key);
    if (!session) return;
    agentCompletions.acknowledge(key);
    const destination = sessionSpace(spaces, key);
    revealTiedMember(session);
    if (session.exited) {
      if (spaces.active !== destination) { setSpacePreview(null); focusSpace(destination); }
      void run(async () => {
        inspectSession(session);
        agentCompletions.review(key);
      });
      return;
    }
    if (spaces.active !== destination) {
      setSpacePreview(null);
      pendingTodoJump.current = session;
      focusSpace(destination);
    } else void run(() => selectSession(session, undefined, focusedSlot, true));
  }
  function fileBrowsing(key: string) {
    let browsing = sessionBrowsing.current.get(key);
    if (!browsing) {
      browsing = {};
      sessionBrowsing.current.set(key, browsing);
    }
    return browsing;
  }
  function togglePin(session: WorkspaceSession) {
    const group = tiedByKey.get(sessionKey(session));
    if (group) {
      updateTie(group.id, (current) => ({ ...current, pinned: !current.pinned }));
      return;
    }
    const { id, agentSessionId, title, agent, cwd, createdAt } = session;
    const machineId = session.machineId === syncMacProfileId ? "local" : session.machineId;
    const key = sessionKey({ machineId, id });
    setPinRecords((current) => {
      const existing = current[key];
      const pin = { machineId, id, agentSessionId: agentSessionId ?? existing?.agentSessionId, title, agent, cwd, createdAt, pinned: !existing?.pinned,
        updatedAt: Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1) };
      return { ...current, [key]: pin };
    });
  }

  function setGroupCollapse(change: (keys: string[]) => string[]) {
    const previous = sharedSpacesRef.current.collapsedGroups;
    const next = keepUnchanged(previous, change(previous));
    if (next === previous) return;
    sharedSpacesRef.current = { ...sharedSpacesRef.current, collapsedGroups: next };
    setCollapsedGroups(next);
    localStorage.setItem(collapsedGroupsKey, JSON.stringify(next));
    updateSpaces((current) => current);
  }

  function toggleCollapseKey(key: string) {
    setGroupCollapse((keys) => keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key]);
  }

  function toggleGroup(key: string, spaceId = spaces.active) {
    toggleCollapseKey(groupPreference(key, spaceId));
  }

  function revealTiedMember(session: WorkspaceSession) {
    const key = sessionKey(session);
    const group = tiedByKey.get(key);
    if (!group) return;
    revealTiedKey.current = key;
    const space = sessionSpace(spaces, key);
    const view = spaces.views[space] ?? defaultSpaceView;
    const nextView = view.tag && !group.tags.includes(view.tag) ? { ...view, tag: "" } : view;
    if (view !== nextView) updateSpaces((current) => ({ ...current, views: { ...current.views, [space]: nextView } }));
    const parent = groupsForSpace(space, nextView).find(({ blocks }) => blocks.some(({ tied }) => tied?.id === group.id));
    const parentKey = parent ? groupPreference(parent.key, space) : undefined;
    setGroupCollapse((keys) => keys.filter((item) => item !== tiedCollapseKey(group.id) && item !== parentKey));
  }

  function toggleGroupPin(key: string, spaceId = spaces.active) {
    key = groupPreference(key, spaceId);
    const next = pinnedGroups.includes(key) ? pinnedGroups.filter((item) => item !== key) : [key, ...pinnedGroups];
    setPinnedGroups(next);
    localStorage.setItem(pinnedGroupsKey, JSON.stringify(next));
    updateSpaces((current) => current);
  }

  function updateSpaces(change: (current: Spaces<SessionRecord>) => Spaces<SessionRecord>) {
    setSpaces((current) => {
      const changed = change(current);
      const updatedAt = Math.max(Date.now(), current.updatedAt + 1);
      return { ...changed, updatedAt, ...noteTieEdits(current, changed, updatedAt) };
    });
  }
  function placeSessions(current: Spaces<SessionRecord>, members: SessionRecord[], space: string) {
    const assignments = { ...current.assignments };
    for (const { machineId, id, agentSessionId, title, cwd, agent, createdAt } of members) {
      const session = { machineId, id, agentSessionId, title, cwd, agent, createdAt };
      assignments[sessionKey(session)] = { space, session };
    }
    return assignments;
  }
  function assignSession(session: SessionRecord, space: string, remember = true) {
    updateSpaces((current) => ({ ...current, assignments: placeSessions(current, [session], space) }));
    if (remember) lastSpaceSession.current.set(space, sessionKey(session));
  }

  function updateTie(id: string, change: (group: TiedGroup) => TiedGroup) {
    updateSpaces((state) => ({ ...state, ties: (state.ties ?? []).map((group) => group.id === id ? change(group) : group) }));
  }

  function storeTiedSettings(group: TiedGroup, stayOpen = false) {
    const currentGroup = ties.find((item) => item.id === group.id);
    if (!currentGroup) return;
    const leaving = currentGroup.members.filter(({ key }) => !group.members.some((member) => member.key === key));
    if (leaving.length || group.members.length < 2) {
      const independent = group.members.length < 2 ? currentGroup.members : leaving;
      setDetails((current) => {
        const next = { ...current };
        for (const { key } of independent) next[key] = { name: displayDetails[key]?.name ?? "", tags: group.tags };
        return next;
      });
    }
    updateSpaces((current) => ({
      ...current,
      ties: saveCouncilGroup(current.ties ?? [], group, g => current.assignments[g.members[0]?.key]?.space, councilInfo),
      assignments: placeSessions(current, group.members.flatMap(({ key }) =>
        sessions.find((session) => sessionKey(session) === key) ?? []),
        sessionSpace(current, currentGroup.members[0]!.key)),
    }));
    if (group.members.length < 2) setGroupCollapse((keys) => keys.filter((key) => key !== tiedCollapseKey(group.id)));
    if (!stayOpen) setTiedSettingsId(null);
  }

  async function removeTiedMember(key: string) {
    const group = tiedByKey.get(key);
    if (!group) return;
    const next = { ...group, members: group.members.filter((member) => member.key !== key),
      routes: group.routes?.filter(({ from, to }) => from !== key && to !== key) };
    await configureTied(next);
    storeTiedSettings(next);
  }

  const endpointOf = (group: TiedGroup) => tiedEndpoint(group, spaces.assignments, profiles, connectedProfiles, useMacTiedRelay);

  async function configureTied(group: TiedGroup, monitor?: MonitorConfig) {
    const before = ties.find((item) => item.id === group.id);
    if (!before) return;
    const endpoint = endpointOf(before);
    if (!endpoint) throw new Error(uiText("找不到 Tied 组所在的机器。", "The Tied group’s machine is unavailable."));
    if (group.members.length < 2) {
      await tiedSettingsExchange(endpoint.machine, endpoint.machineId, group.id, "disable", {}, endpoint.throughMac);
      tiedInboxRevision.current += 1;
      setTiedInboxes((current) => {
        const { [group.id]: removed, ...remaining } = current;
        return remaining;
      });
      return;
    }
    const registration = tiedRegistration(group, spaces.assignments);
    if (!registration) throw new Error(uiText("找不到 Tied 成员。", "Tied member unavailable."));
    const configured = await tiedSettingsExchange<TiedInbox>(endpoint.machine, endpoint.machineId, group.id, "setup", { ...registration, monitor }, endpoint.throughMac);
    tiedInboxRevision.current += 1;
    setTiedInboxes((current) => ({ ...current, [group.id]: configured }));
  }

  async function saveTiedSettings(group: TiedGroup, monitor?: MonitorConfig) {
    if (tiedBusy) return;
    setTiedBusy(true);
    setTiedError("");
    try {
      const before = ties.find((item) => item.id === group.id);
      const changedMembers = JSON.stringify(group.members) !== JSON.stringify(before?.members);
      const changedRoutes = JSON.stringify(group.routes) !== JSON.stringify(before?.routes);
      if (monitor || changedMembers || changedRoutes) await configureTied(group, monitor);
      storeTiedSettings(group);
    } catch (error) {
      setTiedError(describe(error));
    } finally { setTiedBusy(false); }
  }

  async function editTiedMemory(group: TiedGroup, action: MemoryOperation | "coordinate", payload?: object) {
    if (tiedBusy) return false;
    const endpoint = endpointOf(group);
    if (!endpoint) {
      setTiedError(uiText("找不到 Tied 组所在的机器。", "The Tied group’s machine is unavailable."));
      return false;
    }
    setTiedBusy(true);
    setTiedError("");
    try {
      const result = await tiedSettingsExchange<{ projectMemory: ProjectMemoryState } | Coordination>(endpoint.machine, endpoint.machineId, group.id, action, payload ?? {}, endpoint.throughMac);
      const patch = result && "workflow" in result ? { coordination: result } : result;
      if (!patch || (action === "coordinate" ? !("coordination" in patch) : !("projectMemory" in patch))) throw new Error(uiText("无法读取 Tied 组信息。", "Tied data unavailable."));
      tiedInboxRevision.current += 1;
      setTiedInboxes((current) => current[group.id]
        ? { ...current, [group.id]: { ...current[group.id], ...patch } } : current);
      return true;
    } catch (error) {
      setTiedError(describe(error));
      return false;
    } finally { setTiedBusy(false); }
  }

  async function editTiedHosts(group: TiedGroup, operation: HostOperation, payload: Record<string, unknown> = {}) {
    const endpoint = endpointOf(group);
    if (!endpoint) throw new Error(uiText("找不到 Tied 组所在的机器。", "The Tied group’s machine is unavailable."));
    const result = await tiedSettingsExchange<{ hosts?: TiedHost[]; candidates?: TiedHostCandidate[] }>(endpoint.machine, endpoint.machineId, group.id, operation, operation === "hosts_registered" ? { candidates: registeredHosts(currentProfiles.current, endpoint.machineId) } : payload, endpoint.throughMac);
    if (Array.isArray(result.hosts)) {
      tiedInboxRevision.current += 1;
      setTiedInboxes((current) => current[group.id]
        ? { ...current, [group.id]: { ...current[group.id], hosts: result.hosts } } : current);
    }
    return result;
  }

  function tiedBoardSession(session: WorkspaceSession): TiedBoardSession {
    return { id: session.id, title: titleOf(session), role: tiedRole(sessionKey(session)), instruction: session.instruction,
      activity: session.activitySource === "cli" ? session.activity : undefined, exited: session.exited,
      offline: Boolean(session.needsConnection || unreachable.has(session.machineId)), resumable: canResumeSession(session) };
  }

  function boardMember(group: TiedGroup, id: string) {
    const key = group.members.find(({ key }) => spaces.assignments[key]?.session.id === id)?.key;
    return key ? sessions.find((session) => sessionKey(session) === key) : undefined;
  }

  function openBoardMember(group: TiedGroup, id: string) {
    const session = boardMember(group, id);
    if (!session) return;
    if (session.exited && !canResumeSession(session)) {
      inspectSession(session);
      return;
    }
    void run(() => selectSession(session));
  }

  function openTiedSettings(id: string, tab: TiedSettingsTab = "collaboration") {
    setTiedError("");
    setTiedSettingsTab(tab);
    setTiedSettingsId(id);
  }

  async function resolveTiedRequest(group: TiedGroup, request: TiedMessage, action: "approve" | "reject" | "copy", editedText?: string, files: string[] = [], automatic = false) {
    if (controlBusy.current || tiedBusy || !requestsFor(group).some(({ id }) => id === request.id)) {
      if (!automatic) setTiedError(uiText("会话正在切换或请求已更新，请稍后重试。", "Session busy or request changed. Please retry."));
      return;
    }
    const resolve = async () => {
      if (!automatic) { setTiedBusy(true); setTiedError(""); }
      try {
        const first = group.members[0];
        const anchor = first && spaces.assignments[first.key]?.session;
        const machine = profiles.find((profile) => endpointId(profile) === anchor?.machineId);
        if (!anchor || (!machine && !request.bridge)) throw new Error(uiText("找不到 Tied 组所在的机器。", "The Tied group’s machine is unavailable."));
        const { machineId } = anchor;
        const { id, sender, target: targetId, text } = request;
        const receipt = request.receipt ?? crypto.randomUUID();
        const sendDecision = <T,>(operation: "ack" | "reject" | "release" | "finish", payload: object) => request.bridge
          ? bridge.action<T>(group.id, ("bridge_" + operation) as TiedBridgeOperation, payload)
          : tiedExchange<T>(machine!, machineId, group.id, operation, payload);
        const change = (next?: TiedMessage) => {
          if (request.bridge) { bridge.replace(group.id, request.id, next); return; }
          tiedInboxRevision.current += 1;
          setTiedInboxes((current) => {
            const inbox = current[group.id];
            if (!inbox) return current;
            return { ...current, [group.id]: { ...inbox,
              messages: inbox.messages.flatMap((item) => item.id === id ? next ? [next] : [] : [item]) } };
          });
        };
        if (action === "copy") {
          if (!request.receipt || !request.delivery) return;
          await invoke("terminal_clipboard_write", { text: request.delivery }).catch(() => navigator.clipboard.writeText(request.delivery!));
          await sendDecision("finish", { id, receipt });
          change();
          return;
        }
        if (request.receipt) return;
        if (action === "reject") {
          await sendDecision("reject", { id, sender, target: targetId, text });
          change();
          return;
        }
        const target = sessions.find((session) => request.bridge ? sessionKey(session) === request.bridge.targetKey
          : session.machineId === machineId && session.id === targetId && tiedByKey.get(sessionKey(session))?.id === group.id);
        if (!target || target.id !== targetId || target.exited) {
          throw new Error(uiText("请先打开或恢复目标会话。", "Open or resume the target session first."));
        }
        const key = sessionKey(target);
        const paired = !!target.machine.syncMac;
        if (request.bridge?.blocked) throw new Error(uiText("目标离线，任务保留在收件箱。", "The target is offline. The task remains in the inbox."));
        const listing = await refreshMachine(target.machineId);
        const latest = readyRecipient(target, paired, listing);
        if (automatic && latest.activity !== "idle") return;
        const guardedPaste = (text: string) => invoke<boolean>("terminal_auto_tied",
          { machineId: target.machineId, sessionId: targetId, createdAt: latest.createdAt, agentSessionId: latest.agentSessionId, text });
        let paste: (delivery: string) => Promise<boolean> = guardedPaste;
        const stillEnabled = () => {
          const current = sharedSpacesRef.current.ties ?? [];
          const enabled = (id: string) => current.some((item) => item.id === id && item.autoMode !== false);
          return review.allowed(id) && enabled(group.id) && (!request.bridge || enabled(request.bridge.targetGroup));
        };
        const existing = allPanes.find(pane => pane.active.current?.sessionKey === key);
        // On Mac use the same guarded tmux path as automatic delivery. Opening a
        // cold Space first can resize the composer while its snapshot is checked.
        const direct = (nativeChrome || hosted()) && !paired && !existing?.active.current?.readOnly && !existing?.browsing.current;
        const available = () => bridge.sameRoute(group.id, request) && !archivedKey(sharedSpacesRef.current, key) && !sharedSpacesRef.current.sessionRemovals?.includes(key)
          && sharedSpacesRef.current.ties?.some(tie => tie.id === (request.bridge?.targetGroup ?? group.id) &&
            tie.members.some(member => member.key === key)) === true;
        let recheck = automatic ? stillEnabled : available;
        const notify = () => setAutoFilled(keys => keys.includes(key) ? keys : [...keys, key]);
        const openTarget = async () => {
          await selectSession({ ...target, ...latest }, listing, undefined, false, true);
          const targetPane = paneBank.get(sessionSpace(sharedSpacesRef.current, key)).panes.find(pane => pane.active.current?.sessionKey === key);
          const attachment = targetPane?.active.current;
          if (!targetPane || !attachment?.ready || attachment.readOnly) {
            throw new Error(uiText("请先取得目标终端的输入权限。", "Take control of the target terminal first."));
          }
          return { targetPane, attachment };
        };
        const reveal = ({targetPane, attachment}: Awaited<ReturnType<typeof openTarget>>) => {
          setTiedSettingsId(null);
          setTerminalTip({ attachmentId: attachment.id, text: uiText("Tied 任务已填入，可编辑后按回车提交。", "Tied instruction entered. Edit it or press Enter to submit.") });
          requestAnimationFrame(() => { if (targetPane.active.current?.id === attachment.id) typeInTerminal(targetPane); });
        };
        let showTip: () => void | Promise<void> = notify;
        if (!automatic && direct) {
          await existing?.inputWait.current;
          showTip = async () => {
            try { reveal(await openTarget()); }
            catch (error) {
              notify();
              setTiedSettingsId(null);
              setError(uiText("任务已填入，但未能打开目标终端。", "Draft filled, but the terminal could not open. ") + describe(error));
            }
          };
        } else if (!automatic) {
          const tmuxChecksPaste = nativeChrome || guardedAgyPaste(target, paired, listing);
          const { targetPane, attachment } = await openTarget();
          const { active, terminal, inputWait: terminalInputWait } = targetPane;
          typeInTerminal(targetPane);
          await terminalInputWait.current;
          const deadline = performance.now() + 3500;
          const canPaste = () => active.current?.id === attachment.id && active.current.ready && !active.current.readOnly &&
            (tmuxChecksPaste || (attachment.painted && terminal.current?.modes.bracketedPasteMode));
          while (!nativeChrome && active.current?.id === attachment.id && !canPaste() && performance.now() < deadline) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, 40));
          }
          if (!canPaste() && !nativeChrome) throw new Error(uiText("目标 CLI 未就绪，任务仍在队列中。", "The target CLI is not ready for paste. The task remains in the queue."));
          const sameTerminal = () => active.current?.id === attachment.id && attachment.ready && !attachment.readOnly;
          recheck = () => available() && sameTerminal();
          paste = async (delivery) => {
            await terminalInputWait.current;
            if (!sameTerminal()) return false;
            if (!canPaste()) return false;
            return invoke<boolean>("terminal_stage_tied", { attachmentId: attachment.id, sessionId: targetId, text: delivery });
          };
          showTip = () => reveal({targetPane, attachment});
        }
        if (!recheck()) {
          if (!automatic) throw new Error(uiText("目标终端已切换。", "The target terminal changed."));
          return;
        }
        const approved = await sendDecision<{ delivery: string; header?: string }>("ack",
          { id, sender, target: targetId, text, receipt, editedText });
        if (typeof approved.delivery !== "string" || !approved.delivery) {
          await sendDecision("release", { id, receipt });
          throw new Error(uiText("请更新负责此会话的 Happiest。", "Update the Happiest instance hosting this session."));
        }
        if (editedText !== undefined && (request.bridge ? !approved.delivery.endsWith("\n" + editedText) : approved.delivery.slice(approved.delivery.indexOf("\n") + 1) !== editedText)) {
          await sendDecision("release", { id, receipt });
          throw new Error(uiText("请更新负责此会话的 Happiest，以批准编辑后的任务。", "Update the Happiest instance hosting this session to approve an edited instruction."));
        }
        const keepReceipt = () => change({ ...request, receipt, delivery: approved.delivery });
        const release = async () => {
          try { await sendDecision("release", { id, receipt }); }
          catch (error) { keepReceipt(); throw error; }
          change(request);
        };
        let outcome: Awaited<ReturnType<typeof stageApproval>>;
        try {
          if (files.length) {
            if (automatic || !recheck()) throw new Error(uiText("中转目标已变更。", "Relay target changed."));
            approved.delivery = await bridge.relayFiles(group.id, request, files, receipt, approved.delivery);
          }
          outcome = await stageApproval({ automatic, expected: latest, current: recheck,
            paired, refresh: () => refreshMachine(target.machineId),
            paste: () => paste(approved.delivery) });
        } catch (error) {
          await release();
          throw error;
        }
        if (outcome.status === "uncertain") {
          keepReceipt();
          try { record(key, approved.delivery, "Tied", "uncertain"); } catch { /* Keep the authoritative inbox receipt. */ }
          if (automatic) setError(uiText("无法确认 Tied 投递，请检查目标终端和收件箱。", "Check the target terminal and Tied inbox. Delivery is uncertain."));
          throw new Error(uiText("无法确认任务已填入，请先检查目标终端。已批准的任务仍可从收件箱复制。",
            "Could not verify delivery. Check the target terminal first. You can copy the approved instruction from the inbox."));
        }
        if (outcome.status === "blocked") {
          if (!automatic && !nativeChrome && target.agent === "antigravity") {
            keepReceipt();
            throw new Error(uiText("已批准。请从收件箱复制任务，再粘贴到目标终端。", "Approved. Copy the task from the inbox and paste it into the target terminal."));
          }
          await release();
          throw new Error(uiText("目标终端暂时无法粘贴。请回到输入框后重试，任务仍在收件箱。",
            "The target cannot accept a paste yet. Return to its input and try again. The task is still in the inbox."));
        }
        const stateBeforeDelivery = outcome.session;
        try { record(key, approved.delivery, "Tied", "filled"); } catch { /* The Tied receipt is authoritative. */ }
        const senderKey = sessionKey({ machineId, id: sender });
        const senderSession = sessions.find((session) => sessionKey(session) === senderKey);
        const senderRole = group.members.find((member) => member.key === senderKey)?.role.trim();
        const targetRole = tiedByKey.get(key)?.members.find((member) => member.key === key)?.role.trim();
        agentCompletions.recordDelivery(key, {
          sender: senderRole || (senderSession ? titleOf(senderSession) : sender),
          target: targetRole || titleOf(target),
        }, approved.delivery.split("\n", 1)[0].slice(0, 180), stateBeforeDelivery);
        try {
          await sendDecision("finish", { id, receipt, token: stateBeforeDelivery.completionToken, background: stateBeforeDelivery.activity === "background" });
          if (request.bridge && (!mobileClient || hosted())) void bridge.action(request.bridge.targetGroup, "bridge_receive",
            { id, liaison: targetId, chain: request.bridge.chain }).catch(() => {});
          change();
        } catch {
          keepReceipt();
          setError(uiText("任务已填入，但未能清理收件箱。", "The instruction was entered, but the inbox could not be cleared."));
        }
        await showTip();
      } catch (error) {
        if (!automatic) setTiedError(describe(error));
      } finally {
        if (!automatic) setTiedBusy(false);
      }
    };
    if (automatic) await resolve();
    else await run(resolve);
  }
  function focusSpace(id: string) {
    if (id === overviewId) { terminal.current?.blur(); setOverviewOrigin(storedSpaces.active); return; }
    setOverviewOrigin(undefined);
    if (!spaces.items.some((space) => space.id === id)) return;
    if (id !== spaces.active) terminal.current?.blur();
    setSpaces((current) => current.active === id ? current : { ...current, active: id });
  }

  function focusTerminalPane(slot: Slot, typing = false) { focusRetainedPane(panes[slot], typing); }
  function focusNativePane(address: number, typing = true) { const pane = allPanes.find((pane) => pane.address === address); if (pane) focusRetainedPane(pane, typing); }
  function focusRetainedPane(pane: WorkspacePane, typing = false) {
    if (!sharedSpacesRef.current.items.some(({ id }) => id === pane.homeSpace)) return;
    if (pane.homeSpace !== spacesRef.current.active) focusSpace(pane.homeSpace);
    if (pane !== focusedPaneRef.current) {
      focusedPaneRef.current.terminal.current?.blur(); focusedPaneRef.current = pane;
      deckLayout.update((layout) => layout.focus === pane.slot ? layout : { ...layout, focus: pane.slot }, pane.homeSpace);
      restoreSessionInspector(pane.state.current.selected);
    }
    if (typing) requestAnimationFrame(() => { if (pane.homeSpace === spacesRef.current.active) typeInTerminal(pane); });
  }
  const pendingTodoJump = useRef<WorkspaceSession | undefined>(undefined);
  useRestoreSpaceTerminals({ space: spaces.active, blocked: busy || !removalsReady, panes,
    visible: splitTerminals ? [focusedSlot === 0 ? 1 : 0, focusedSlot] : [focusedSlot], saved: deckLayout.value.sessions,
    fallback: lastSpaceSession.current.get(spaces.active), sessions, pending: pendingTodoJump, keyOf: sessionKey,
    spaceOf: (session) => sessionSpace(spaces, sessionKey(session)), available: (session) => !session.exited && !session.needsConnection && !unreachable.has(session.machineId),
    open: (session, slot, requested) => selectSession(session, undefined, slot, false, requested, requested), run });
  function saveSpace(value: string, id?: string) {
    const name = value.trim();
    if (!name) return false;
    if (spaces.items.some((space) => space.id !== id && space.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setError(uiText("已有同名的空间。", "A space with that name already exists."));
      return false;
    }
    const created = id ?? crypto.randomUUID();
    setError("");
    updateSpaces((current) => ({ ...current, items: id
      ? current.items.map((space) => space.id === id ? { ...space, name } : space)
      : [...current.items, { id: created, name }] }));
    return true;
  }
  function reorderSpace(id: string, destination: string) {
    updateSpaces((current) => {
      const from = current.items.findIndex((space) => space.id === id);
      const to = current.items.findIndex((space) => space.id === destination);
      if (from < 0 || to < 0 || from === to) return current;
      const items = [...current.items];
      const [space] = items.splice(from, 1);
      items.splice(to, 0, space);
      return { ...current, items };
    });
  }

  function removeSpace(id: string) {
    if (id === defaultSpace || id === archiveSpace) return;
    lastSpaceSession.current.delete(id);
    setInspector(null, id); setInspectorDocked(false, id); setInspectorWidth(undefined, id); setShowTerminal(false, id);
    if (liveTemporary.current?.space === id) {
      liveTemporary.current.space = defaultSpace;
      setTemporaryShell({ ...liveTemporary.current });
    }
    updateSpaces((current) => {
      const { [id]: _view, ...views } = current.views;
      const assignments = Object.fromEntries(Object.entries(current.assignments)
        .map(([key, item]) => [key, item.space === id ? { ...item, space: defaultSpace } : item]));
      return { ...current, items: current.items.filter((space) => space.id !== id), assignments, views,
        active: current.active === id ? defaultSpace : current.active };
    });
    if (selected && sessionSpace(spaces, sessionKey(selected)) === id) {
      lastSpaceSession.current.set(defaultSpace, sessionKey(selected));
    }
    setCollapsedGroups((current) => {
      const next = current.filter((key) => !key.startsWith(id + ":"));
      localStorage.setItem(collapsedGroupsKey, JSON.stringify(next));
      return next;
    });
    setPinnedGroups((current) => {
      const next = current.filter((key) => !key.startsWith(id + ":"));
      localStorage.setItem(pinnedGroupsKey, JSON.stringify(next));
      return next;
    });
  }

  function startMove(session: WorkspaceSession) {
    const current = sessionSpace(spaces, sessionKey(session));
    setMoving({ session, destination: spaces.items.find((space) => space.id !== current)?.id ?? "" });
  }

  function moveSession(event: FormEvent) {
    event.preventDefault();
    if (!moving || !spaces.items.some((space) => space.id === moving.destination)) return;
    const key = sessionKey(moving.session);
    const group = tiedByKey.get(key);
    const members = group ? group.members.flatMap(({ key: memberKey }) =>
      sessions.find((session) => sessionKey(session) === memberKey) ?? spaces.assignments[memberKey]?.session ?? []) : [moving.session];
    const previousSpace = sessionSpace(spaces, key);
    const movingKeys = new Set(members.map(sessionKey));
    const currentKey = selected && sessionKey(selected);
    const isOpen = Boolean(currentKey && movingKeys.has(currentKey));
    const previousKey = lastSpaceSession.current.get(previousSpace);
    if (previousKey && movingKeys.has(previousKey)) lastSpaceSession.current.delete(previousSpace);
    if (isOpen && currentKey) lastSpaceSession.current.set(moving.destination, currentKey);
    updateSpaces((current) => ({
      ...current, assignments: placeSessions(current, members, moving.destination),
      active: isOpen ? moving.destination : current.active,
    }));
    setMoving(null);
  }
  function showRoom(id: string, toggle = true, roomId?: string, inPlace = false) {
    if (toggle && roomTie?.id === id) { roomPanel.close(id); return; }
    if (docked) closeInspector();
    previews.setActiveKey(null);
    const group = ties.find(item => item.id === id);
    const endpoint = group && endpointOf(group);
    const room = tiedInboxes[id]?.room;
    const detached = inPlace || !!roomId && (room?.id !== roomId || room.state === "closed") || (toggle || !!roomId) && room && group && activeTieId !== id && (room.state === "closed" || endpoint?.throughMac ||
      !group.members.some(member => sessions.some(s => sessionKey(s) === member.key && !s.needsConnection && !s.exited)));
    if (onOverview && !detached) setOverviewOrigin(undefined);
    roomPanel.show(id, highlightedKey, detached, roomId);
  }
  function closeInspector() {
    const pane = inspector?.session && sessionInspectors.current.get(sessionKey(inspector.session));
    if (pane) pane.open = false;
    setInspector(null);
    setInspectorDocked(false);
  }

  function saveSessionDetails(alias: string, labels: string) {
    if (!editing) return;
    const key = sessionKey(editing);
    const next = { ...details };
    const name = alias.trim();
    const tags = parseTags(labels);
    const group = tiedByKey.get(key);
    if (group) updateTie(group.id, (current) => ({ ...current, tags }));
    if (name || tags.length) next[key] = { name, tags };
    else delete next[key];
    setDetails(next);
    setEditing(null);
  }

  function closeDialog() {
    pendingGroupTerminal.current = null;
    setError("");
    pendingSession.current = null;
    setPendingKey(null);
    setSecret("");
    setPassphrase("");
    setMachineForm(null);
    setSessionForm(null);
    setExitForm(null);
    setEditing(null);
  }

  function resizeSidebar(side: keyof SidebarWidths, width?: number) {
    if (side === "right" && inspector?.session && !webPreview) {
      const pane = sessionInspectors.current.get(sessionKey(inspector.session));
      if (pane) pane.width = width;
      setInspectorWidth(width);
      return;
    }
    setSidebarWidths((previous) => ({ ...previous, [side]: width }));
  }

  useEffect(() => {
    localStorage.setItem(sidebarWidthsKey, JSON.stringify(sidebarWidths));
  }, [sidebarWidths]);

  useEffect(() => {
    localStorage.setItem(sidebarCollapsedKey, JSON.stringify(sidebarCollapsed));
    localStorage.setItem(sidebarNarrowKey, JSON.stringify(sidebarNarrow));
  }, [sidebarCollapsed, sidebarNarrow]);

  const [splitViewport, setSplitViewport] = useState(() =>
    typeof window !== "undefined" && window.matchMedia(mobileClient ? "(min-width: 601px)" : "(min-width: 721px)").matches);

  useEffect(() => {
    const query = window.matchMedia(mobileClient ? "(min-width: 601px)" : "(min-width: 721px)");
    const update = () => setSplitViewport(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const railAllowed = splitViewport && !mobileClient && !androidClient;
  const sidebarHidden = railAllowed && sidebarCollapsed;
  const sidebarReveal = useSidebarReveal(sidebarHidden, keyboardSpacePreview !== null);
  const railMode = railAllowed && sidebarNarrow && !sidebarHidden;
  const railAnimate = defaults.activityAnimation;

  function clearRailTimers() {
    if (railCardTimers.current.open !== undefined) {
      window.clearTimeout(railCardTimers.current.open);
      railCardTimers.current.open = undefined;
    }
    if (railCardTimers.current.close !== undefined) {
      window.clearTimeout(railCardTimers.current.close);
      railCardTimers.current.close = undefined;
    }
  }

  function closeRailCard() {
    clearRailTimers();
    setRailCard(null);
  }

  function scheduleRailHoverOpen(anchor: HTMLElement, data: RailCardData) {
    clearRailTimers();
    railCardTimers.current.open = window.setTimeout(() => {
      railCardTimers.current.open = undefined;
      setRailCard((current) => current?.pinned ? current : { anchor, data, pinned: false });
    }, 220);
  }

  function scheduleRailHoverClose() {
    if (railCardTimers.current.open !== undefined) {
      window.clearTimeout(railCardTimers.current.open);
      railCardTimers.current.open = undefined;
    }
    if (railCardTimers.current.close !== undefined) window.clearTimeout(railCardTimers.current.close);
    railCardTimers.current.close = window.setTimeout(() => {
      railCardTimers.current.close = undefined;
      setRailCard((current) => current?.pinned ? current : null);
    }, 180);
  }

  function keepRailCardOpen() {
    if (railCardTimers.current.close !== undefined) {
      window.clearTimeout(railCardTimers.current.close);
      railCardTimers.current.close = undefined;
    }
  }

  function openPinnedRailCard(anchor: HTMLElement, data: RailCardData) {
    clearRailTimers();
    setRailCard({ anchor, data, pinned: true });
  }

  useEffect(() => {
    if (!railMode) closeRailCard();
  }, [railMode, sidebarSpaceId]);

  useEffect(() => clearRailTimers, []);

  const orderedShortcuts = new Map(activeGroups.flatMap((group) => group.blocks.flatMap((block) =>
    block.sessions.filter((session) => !session.exited || canResumeSession(session)).map((session) => [sessionKey(session), session] as const))));
  const navigationShortcuts = useNavigationShortcuts({
    spaceIds: navigableSpaces.map(({ id }) => id), numberedSpaces: navigableSpaces.slice(1).map(({ id }) => id), space: spaces.active, sessionKeys: [...orderedShortcuts.keys()], current: contextKey || undefined,
    selectSpace: focusSpace, selectSession: (key) => {
      const session = orderedShortcuts.get(key);
      if (!session || controlBusy.current) return false;
      void run(() => selectSession(session));
      return true;
    },
  });
  const toggleTerminalLayout = () => {
    if (!layoutSupported || controlBusy.current) return false;
    deckLayout.update((layout) => ({ ...layout, split: !layout.split }));
  };
  function dropSessionInPane(key: string, slot: Slot) {
    const session = sessions.find((entry) => sessionKey(entry) === key && sessionSpace(spaces, sessionKey(entry)) === spaces.active);
    if (session && !controlBusy.current) void run(() => selectSession(session, undefined, slot, true));
  }
  const [searchingSessions, setSearchingSessions] = useState(false);
  const commandMachine = currentSession?.machine ?? profiles.find(p => workspaceMachine && endpointId(p) === endpointId(workspaceMachine));
  const openRooms = () => { focusSpace(overviewId); requestRooms(); };
  const desktop = useDesktop<WorkspaceSession>({
    native: nativeChrome, appearance, current: currentSession, sessions, machines: profiles, busy,
    spaces: [overviewSpace(), ...displaySpaces], space: focusSpace, machine: showMachineDetails, title: titleOf,
    select: open => openSidebarActivity(sessionKey(open)), jump: () => setSearchingSessions(true),
    create: !onOverview && readyMachines.length && spaces.active !== archiveSpace ? () => openSessionForm() : undefined,
    rotate: currentSession ? rotateAction(currentSession) : undefined, edit: editSession, files: inspectSession, end: confirmEndSession,
    canFocus: !mobileClient && (hasTerminal || onOverview) && !overleafMode, split: layoutSupported && !overleafMode ? toggleTerminalLayout : undefined,
    settings: openSettings, rooms: openRooms, groupRooms: ties.map(tie => ({ title: roomName(tie), open: () => showRoom(tie.id, false) })),
    forward: commandMachine && workspaceWritable && (!commandMachine.local || hosted()) && !commandMachine.syncMac ? () => showMachineDetails(commandMachine, "forwarding") : undefined,
    web: nativeChrome && commandMachine ? url => openSessionWeb(url, commandMachine, highlightedKey) : undefined,
    output: (owner, output) => void run(async () => {
      await selectSession(owner);
      if (output.kind === "web") openSessionWeb(output.target, owner.machine, output.session);
      else openSessionInspector(owner, { path: output.target, request: ++fileLinkRequest.current });
    }),
  });
  const [shortcuts, setShortcuts] = useShortcuts({ ...navigationShortcuts,
    commands: desktop.commands, focusMode: desktop.toggleFocus, appearance: desktop.preferences,
    sessionSearch: () => { if (controlBusy.current) return false; setSearchingSessions(true); },
    layout: toggleTerminalLayout, pane: () => { if (!splitTerminals || controlBusy.current) return false; focusTerminalPane(focusedSlot === 0 ? 1 : 0, true); },
    new: () => { if (controlBusy.current || !readyMachines.length) return false; openSessionForm(); },
    newWindow: () => { if (!nativeChrome) return false; void openNewWorkbenchWindow(storedSpaces.active, deckLayout.read(storedSpaces.active)); },
    sidebar: () => { if (!railAllowed) return false; setSidebarCollapsed((value) => !value); },
    fontMore: () => { if (!hasTerminal) return false; changeTerminalFont(1); },
    fontLess: () => { if (!hasTerminal) return false; changeTerminalFont(-1); },
    fontReset: () => { if (!hasTerminal) return false; setFontSize(defaultTerminalFont); },
  });
  useNativeSpaceKeys(nativeChrome, shortcuts);
  const railShortcut = shortcutText(shortcutBinding(shortcuts, "sidebar"));
  const previewAccelerator = shortcutAccelerator(shortcutBinding(shortcuts, "refresh")), designAccelerator = shortcutAccelerator(shortcutBinding(shortcuts, "previewDesign"));
  function receiveChange(key: string) {
    if (key === spacesKey) sharedSync.current.receiveRemote(spacesKey, serializeSharedSpaces(spacesRef.current), () => setSpaces(cur => {
      const next = readSpaces<SessionRecord>();
      return { ...next, active: next.items.some(i => i.id === cur.active) ? cur.active : defaultSpace };
    }));
    else if (key === sessionDetailsKey) sharedSync.current.receiveRemote(sessionDetailsKey, JSON.stringify(detailsRef.current),
      () => setDetails(readPreference(sessionDetailsKey, {})));
    else if (key === profilesKey) void loadMachineStore().then(() => {
      for (const profile of currentProfiles.current) if (!profile.local && !profile.veryHappy && !currentListings.current[endpointId(profile)]) {
        void checkMachineConnection(profile, connectionOptions.autoConnect(endpointId(profile)));
      }
    });
    else if (key === pinRecordsKey) setPinRecords(readPinRecords());
    else if (key === recentSessionsKey) setRecent(readPreference<RecentSession[]>(recentSessionsKey, []));
    else if (key === machineRemovalsKey) setMachineRemovals(readPreference<MachineRemovals>(machineRemovalsKey, {}));
    else if (key === pinnedGroupsKey) setPinnedGroups(readPreference<string[]>(pinnedGroupsKey, []));
  }
  useWorkspaceSync(receiveChange, async () => {
    const space = spacesRef.current.active;
    const visible = allPanes.filter(p => p.homeSpace === space && p.state.current.selected && p.state.current.link === "closed");
    keychainCheck.current = invoke<boolean>("can_remember_credentials").catch(() => false);
    setKeychain(await keychainCheck.current);
    await loadMachineStore();
    const local = await invoke<LocalMachine>("local_machine");
    setProfiles(current => current.some(p => p.local) ? current : [
      { host: local.host, username: local.username, local: true, port: "", remembered: false, name: workspaceState().link?.name }, ...current]);
    updateListing("local", local.listing);
    await refresh().catch(() => {});
    for (const pane of visible) {
      const previous = pane.state.current.selected;
      if (!previous || pane.active.current || space !== spacesRef.current.active || controlBusy.current) continue;
      const listing = await listMachineSessions(previous.machineId).catch(() => undefined);
      const current = listing?.sessions.find(s => s.id === previous.id && !s.exited && s.createdAt === previous.createdAt);
      if (current && pane.state.current.selected === previous && !pane.active.current && space === spacesRef.current.active && !controlBusy.current) {
        await openTerminal({ ...previous, ...current }, current.attached, true, undefined, pane, false).catch(() => {});
      }
    }
  });
  const ownership = useMultiWindowBridge({
    enabled: nativeChrome, panes: allPanes.map((pane) => ({ ...pane, slot: pane.address })), space: spaces.active, layout: deckLayout.value,
    newWindowAccelerator: shortcutAccelerator(shortcutBinding(shortcuts, "newWindow")), sessionKeyOf: sessionKey,
    onDetachPreempted: (slot, oldId) => { const p = allPanes.find((p) => p.address === slot); if (!p || p.active.current?.id !== oldId) return; cacheTerminal(p); p.active.current = null; p.set("link", "idle"); void invoke("detach", { attachmentId: oldId }).catch(() => {}); },
    onAutoTakeover: (sel, slot) => { const pane = allPanes.find((pane) => pane.address === slot); if (pane && sharedSpacesRef.current.items.some(({ id }) => id === pane.homeSpace) && sessionSpace(sharedSpacesRef.current, sessionKey(sel)) === pane.homeSpace) void run(() => openTerminal(sel, false, true, undefined, pane, true)); },
    onFocusSlot: focusNativePane,
    onSeed: (seed) => {
      if (seed.replacesWindow) {
        const suffix = ":" + seed.replacesWindow;
        deckLayout.restoreFrom(seed.replacesWindow);
        setSidebarWidths(readPreference<SidebarWidths>(sidebarWidthsKey + suffix, {}));
        setSidebarCollapsed(readPreference(sidebarCollapsedKey + suffix, false));
        setSidebarNarrow(readPreference(sidebarNarrowKey + suffix, false));
        previews.setDocked(readSavedWebPreviews(readPreference(webPreviewsKey + suffix, []))
          .map((preview) => ({ ...preview, space: preview.space ?? seed.space ?? spaces.active })));
      }
      if (seed.space) setSpaces((cur) => cur.items.some((i) => i.id === seed.space) ? { ...cur, active: seed.space! } : cur);
      if (seed.layout) deckLayout.update(() => seed.layout!, seed.space || spaces.active);
    },
    onSharedSync: receiveChange,
  });
  const todos = useTodos({ phone: mobileClient && !hosted() ? { paired: syncPaired, online: syncConnection === "online", revision: syncRevision.current } : undefined,
    sessions: sessions.map((s) => ({ key: sessionKey(s), id: s.id, nativeId: s.agentSessionId, machineId: s.machineId,
    machineLabel: machineName(s.machine), paired: Boolean(s.machine.syncMac), title: titleOf(s), tags: tagsOf(s), exited: s.exited, agent: s.agent,
    spaceLabel: spaces.items.find(({ id }) => id === sessionSpace(spaces, sessionKey(s)))?.name,
    online: !s.needsConnection && !unreachable.has(s.machineId),
    ready: s.activitySource === "cli" && (s.activity === "idle" || s.activity === "background") })),
    ties: spaces.ties ?? [], jump: (key, group) => {
      const session = sessions.find((s) => sessionKey(s) === key), destination = sessionSpace(spaces, key);
      if (!session || controlBusy.current) return;
      if (group) revealTiedMember(session);
      if (destination !== spaces.active) { pendingTodoJump.current = session; focusSpace(destination); }
      else void run(() => selectSession(session, undefined, focusedSlot, true)); } });
  useEffect(() => {
    if (nativeChrome) void invoke("set_preview_accelerator", { accelerator: previewAccelerator ?? null, design: designAccelerator ?? null }).catch(() => {});
  }, [previewAccelerator, designAccelerator]);
  const sidebarActivity = [...activeSessionsInSidebar.filter((item) => !overleaf.bindings[item.id]?.pending).map((session) => ({
              key: sessionKey(session), title: memberDisplayName(session), context: [tiedRole(sessionKey(session)) && titleOf(session), activityContext(session)].filter(Boolean).join(" · "),
              waitingReason: session.waitingReason, instruction: session.instruction, state: session.activity === "waiting" || session.activity === "background" ? session.activity : "running" as const,
            })), ...sessions.filter((item) => item.machineId === "local" && overleaf.bindings[item.id]?.pending).map((item) => ({
              key: sessionKey(item), title: titleOf(item), context: overleaf.bindings[item.id]?.binding.name ?? "Overleaf",
              state: "waiting" as const, approvalLabel: uiText("Overleaf 待批准", "Overleaf approval needed"),
            }))];
  const dimensions = {
    "--sidebar-preferred": sidebarWidths.left === undefined ? undefined : sidebarWidths.left + "px",
    "--inspector-preferred": ((roomTie ? roomPanel.width(roomTie.id) : webPreview ? undefined : inspectorWidth) ?? sidebarWidths.right) === undefined
      ? undefined : ((roomTie ? roomPanel.width(roomTie.id) : webPreview ? undefined : inspectorWidth) ?? sidebarWidths.right) + "px",
  } as CSSProperties;
  const visibleSpaces = [overviewSpace(), ...displaySpaces.filter(({ id }) => id !== archiveSpace)];
  const navigation = <SpaceSwitcher menu spaces={visibleSpaces} active={spaces.active} preview={keyboardSpacePreview} activity={spaceActivity}
    trackpadPreview={trackpadSpacePreview} onTrackpadPreview={nativeChrome ? setTrackpadSpacePreview : undefined}
    archiveActive={spaces.active === archiveSpace} openArchive={() => {
      setOverviewOrigin(undefined); if (mobileClient) setShowTerminal(false, archiveSpace);
      if (spaceIds.includes(archiveSpace)) focusSpace(archiveSpace);
      else updateSpaces((current) => ({ ...current, active: archiveSpace, items: [...current.items, { id: archiveSpace, name: "Archive" }] }));
    }}
    onPreview={setSpacePreview} select={focusSpace}
    forwardKey={shortcutBinding(shortcuts, "spacePreview")} reverseKey={shortcutBinding(shortcuts, "spacePreviewPrevious")} />;
  const sidebarVisible = !desktop.focused && (!sidebarHidden || sidebarReveal.open) && (wideLayout || !showTerminal);
  const canCreate = workspaceWritable && !busy && readyMachines.length > 0 && !onOverview && spaces.active !== archiveSpace;
  const canOpenShell = workspaceWritable && !busy && temporaryMachines.length > 0 && !onOverview && spaces.active !== archiveSpace;
  const canType = workspaceWritable && link === "live" && !readOnly;
  const scrollBottom = () => void touchControls.current?.bottom()?.catch(() => {});
  const shortcutKey = (value: string) => { if (!browsingTerminal.current || typeInTerminal()) sendKey(value); };
  const connections = mobileClient && !hosted() ? {
    add: () => openMachineForm("add"), sync: () => setSettingsTab("sync"), update: !!androidUpdate.update,
    workspace: () => setSettingsTab("workspace"),
    account: supportsVeryHappy ? () => setSettingsTab("veryHappy") : undefined,
  } : undefined;
  const sideBySide = mobileLayout === "hd" && splitViewport;
  const inspectorOverlay = Boolean(hdAndroid && sideBySide && !overleafMode && !webPreview && inspectedMachine && agentMachine(inspectedMachine));
  const singleOverview = !desktop.focused && (mobileClient ? !sideBySide : !wideLayout);
  useDeliveryQueue(key => {
    if (!canScheduleLocally()) return;
    const s = sessions.find(s => sessionKey(s) === key && !archivedKey(spaces, key));
    return s && { ...s, paired: !!s.machine.syncMac, idle: !busy && !tiedBusy && !s.exited && !s.needsConnection && s.activitySource === "cli" && s.activity === "idle" };
  });
  const overview = useOverview({ saveCouncil, endpointOf, experiments, writable: workspaceWritable, refreshTarget: refreshMachine, openSpace: focusSpace,
    terminal: key => allPanes.find(p => p.active.current?.sessionKey === key && p.active.current.ready), controls: { reviewing: review.messages, stage: stageIntoSession, requests: requestsFor, resolve: resolveTiedRequest, error: tiedError, busy: tiedBusy,
    save: async (g, payload) => { if (!await editTiedMemory(g, "coordinate", payload)) throw Error(uiText("未保存，请检查连接或刷新后重试。", "Not saved. Check the connection or refresh.")); } }, visible: onOverview || previewOverview, spaces: displaySpaces, ties, inboxes: tiedInboxes, queue: tiedQueue, roomReads, assignments: spaces.assignments,
    sessions: () => sessions.filter(s => !archivedKey(spaces, sessionKey(s))).map(s => ({ ...tiedBoardSession(s), key: sessionKey(s), directory: groupingDirectory(sessionKey(s),s.cwd), cwd: s.cwd, agentSessionId: s.agentSessionId, createdAt: s.createdAt, completionToken: s.completionToken, machineId: s.machineId, paired: !!s.machine.syncMac,
      space: sessionSpace(spaces, sessionKey(s)), machine: machineName(s.machine), agent: s.agent, waitingReason: s.waitingReason, overleaf: s.machineId === "local" ? overleaf.bindings[s.id]?.binding.name : undefined,
      approval: s.machineId === "local" && overleaf.bindings[s.id]?.pending ? overleaf.bindings[s.id]?.binding.name : undefined })),
    resources: { machines: fleet, fleet: openFleet, pairedReady: syncPaired && syncConnection === "online" && macTerminalAccess === true,
      details: id => { const machine = profiles.find(p => endpointId(p) === id); if (machine) showMachineDetails(machine); } },
    focus: !mobileClient && !desktop.focused ? desktop.toggleFocus : undefined, active: onOverview, room: roomCall, openRoom: (id, roomId, inPlace) => showRoom(id, false, roomId, inPlace),
    refresh: async () => { const results = await Promise.allSettled(connectedProfiles.map(machine => refreshMachine(endpointId(machine))));
      return { machines: results.filter(r => r.status === "rejected").length, projects: await refreshInboxes() }; },
    todo: todos, open: openSidebarActivity, group: openTiedSettings, settings: () => setSettingsTab("todos"),
    back: () => focusSpace(storedSpaces.active), rail: railMode, compact: singleOverview || desktop.focused || sidebarHidden || railMode, native: nativeChrome });
  const projectReceipt = overview.receipt?.key === contextKey ? overview.receipt : undefined;
  useMenuBar(nativeChrome, { active: activeSessionsInSidebar, title: titleOf, space: key => spaces.items.find(s => s.id === sessionSpace(spaces,key))?.name ?? "",
    prepareNew: () => { if (!onOverview && spaces.active !== archiveSpace) return false; flushSync(() => focusSpace(storedSpaces.active === archiveSpace ? defaultSpace : storedSpaces.active)); return true; },
    fleet, ties, name: roomName, inboxes: tiedInboxes, queue: tiedQueue, messages: requestsFor, members: memberRequests.list, todos,
    member: key => { const s = sessions.find(s => sessionKey(s) === key); return s && titleOf(s); }, jump: ([action,id="",round="",card]) => {
      if (action === "session") openSidebarActivity(id);
      if (action === "room") { showRoom(id,false,round,true); if (card) revealMenuItem(`[data-menu-card="${CSS.escape(JSON.stringify([id,round,card]))}"]`); }
      if (action === "inbox") { openTiedSettings(id,"inbox"); revealMenuItem(`[data-menu-request="${CSS.escape(round)}"]`); }
      if (action === "attention") { focusSpace(overviewId); overview.attention(); }
      if (action === "todos") { if (onOverview) flushSync(() => setOverviewOrigin(undefined)); openTodos(); }
      if (action === "search") setSearchingSessions(true);
      if (action === "new") { if (readyMachines.length) openSessionForm(); else openMachineForm("add"); }
      if (action === "settings") setSettingsTab(id === "workspace" ? "workspace" : "general");
    } });
  const welcome = connections && !profiles.length && !syncPaired && !syncAddress && <MobileConnections {...connections} welcome />;
  const quotas = <SpaceQuotas desktop={!mobileClient} targets={quotaTargets}
    enabled={!spacePreview && (mobileClient ? sideBySide || !showTerminal : sidebarVisible)} />;
  const sidebarTools = <SidebarTools expand={railMode ? () => setSidebarNarrow(false) : undefined}
    extra={mobileClient && <ExperimentToolbar controller={experiments} />}
    actions={connections && <MobileConnections {...connections} />} update={connections?.update}
    search={mobileClient ? <MobileSearch open={() => setSearchingSessions(true)} /> : desktop.search(shortcutText(shortcutBinding(shortcuts, "commands")))}
    newSession={canCreate ? () => openSessionForm() : undefined}
    temporary={canOpenShell ? () => openSessionForm("temporary") : undefined}
    fleet={profiles.length && !busy ? openFleet : undefined}
    refresh={busy ? undefined : () => void run(refresh)} settings={openSettings} rooms={openRooms} />;
  return (
    <main ref={spaceSwipePanel} style={{ ...dimensions, ...overleafWorkspace.dimensions }} data-space-color={previewSpaceColor} className={"app" + (desktop.focused ? " focus-mode" : "") + (railMode ? " sidebar-rail" : sidebarHidden ? " sidebar-hidden" : "") + (nativeChrome ? " native-chrome" : "") + (fullscreen ? " is-fullscreen" : "") + (showTerminal ? " show-terminal" : "") + (withRightPanel ? " with-inspector" : "") + (overleafMode ? " with-overleaf" : "") + (mobileClient ? " mobile-workbench layout-" + mobileLayout : "") + (androidClient ? " android-client" : "")}>
      <WorkspaceNotice settings={() => setSettingsTab("workspace")} />
      {desktop.overlay}
      {overview.councilPanel}
      {searchingSessions && <SessionSearch sessions={sessions} keyOf={sessionKey} titleOf={titleOf} contextOf={activityContext}
        summaryOf={(session) => [session.instruction, tiedInboxes[tiedByKey.get(sessionKey(session))?.id ?? ""]?.board?.members.find(({ id }) => id === session.id)?.doing]}
        close={() => setSearchingSessions(false)} select={(session) => { revealTiedMember(session); void run(() => selectSession(session)); }}
        attentionOf={(session) => session.activity === "waiting" ? "waiting" : agentCompletions.needsReview(sessionKey(session)) ? "unread" : session.activity === "running" || session.activity === "background" ? "running" : "idle"}
        isCurrent={(session) => sessionKey(session) === viewedKey} scopeOf={(session) => ({ machineId: session.machineId, spaceId: sessionSpace(spaces, sessionKey(session)) })}
        filterOptions={[...profiles.map((machine) => ({ kind: "machine" as const, id: endpointId(machine), label: machineName(machine) })), ...displaySpaces.filter(({ id }) => id !== archiveSpace).map((space) => ({ kind: "space" as const, id: space.id, label: space.name }))]}
        places={jumpPlaces({ spaces: displaySpaces.filter(({ id }) => id !== archiveSpace), ties, machines: profiles, plugins: { experiments: experiments.enabled, todos: todos.settings.enabled, overleaf: Boolean(overleafSession) },
          sessions: sessions.map((session) => ({ key: sessionKey(session), title: titleOf(session), machineId: session.machineId, spaceId: sessionSpace(spaces, sessionKey(session)), machineLabel: machineName(session.machine) })) })}
        create={(name) => { openSessionForm(); setNewSessionName(name); }} openPlace={(place) => {
          const session = sessions.find((item) => sessionKey(item) === (place.kind === "tied" ? ties.find(({ id }) => id === place.key)?.members[0]?.key : place.key));
          if (place.kind === "space") focusSpace(place.key);
          else if ((place.kind === "tied" || place.kind === "worktree") && session) { revealTiedMember(session); void run(() => selectSession(session)); }
          else if (place.kind === "machine") { const machine = profiles.find((item) => endpointId(item) === place.key); if (machine) showMachineDetails(machine); }
          else if (place.kind === "settings") setSettingsTab(place.key as SettingsPage);
          else if (place.key === "experiments") experiments.show();
          else if (place.key === "overleaf") overleaf.open();
          else if (!openTodos()) {
            focusSpace(overviewId);
            requestAnimationFrame(() => document.querySelector(".ov-day")?.scrollIntoView({ block: "start" }));
          }
        }} />}
      {sidebarHidden && <button type="button" className="sidebar-edge-trigger" aria-label={uiText("显示侧栏", "Reveal sidebar")}
        onPointerEnter={sidebarReveal.approach} onPointerLeave={sidebarReveal.leave}
        onClick={() => { sidebarReveal.show(); requestAnimationFrame(() => sidebarPanel.current?.focus()); }} />}
      <aside ref={sidebarPanel} className={"sidebar" + (railMode ? " is-rail" : "")} data-revealed={sidebarReveal.open || undefined}
        data-static-status={!defaults.activityAnimation || undefined}
        tabIndex={sidebarHidden ? -1 : undefined} inert={sidebarHidden && !sidebarReveal.open}
        onPointerEnter={sidebarReveal.show} onPointerLeave={(event) => {
          if (!event.currentTarget.querySelector(":focus-visible")) sidebarReveal.leave();
        }}
        onBlur={(event) => { if (sidebarHidden && !event.currentTarget.contains(event.relatedTarget)) sidebarReveal.leave(); }}
        onKeyDown={(event) => { if (sidebarHidden && event.key === "Escape" && !event.defaultPrevented) sidebarReveal.dismiss(); }}
        aria-label={railMode ? uiText("会话窄栏", "Session rail") : uiText("会话侧栏", "Session sidebar")}>
        <SidebarToolbar native={nativeChrome} rail={railMode} hidden={sidebarHidden} toggleKey={railShortcut}
          toggle={!railAllowed ? undefined : () => {
            if (railMode || sidebarHidden) setSidebarNarrow(false);
            if (!railMode) setSidebarCollapsed(!sidebarHidden);
          }}
          name={activeSpaceName} navigation={navigation} previewing={Boolean(spacePreview)}
          editSpace={!workspaceWritable || spaceSettingsDisabled ? undefined : () => setSpaceSettingsId(spaces.active)}
          tools={sidebarTools} />
        <div className="space-strip">
          <OverviewButton active={onOverview} selected={previewOverview} select={focusSpace} />
          <SpaceDots spaces={visibleSpaces.slice(1)} active={spaces.active} preview={spacePreview} activity={spaceActivity} select={focusSpace} />
          {!previewOverview && quotas}
        </div>

        {previewOverview ? <section className="session-section overview-side">
          {singleOverview ? overview.content : overview.index}
        </section> : <><div className="sidebar-body">
        {mobileClient && !hosted() && (syncPaired || syncAddress) && syncConnection !== "online" && (
          <section className="mobile-sync-entry" aria-label={uiText("同步状态", "Sync status")}>
            <p>{(syncPaired || syncAddress) && syncConnection === "offline"
              ? uiText("Mac 离线", "Mac offline") + (syncAddress ? " · " + syncAddress : "")
              : syncPaired ? uiText("正在同步 Mac…", "Syncing with Mac…") : uiText("同步 SSH 机器和最近会话", "Sync SSH machines and recent sessions")}</p>
            <button type="button" className="primary compact" onClick={() => setSettingsTab("sync")}>
              <QrCode aria-hidden="true" />{syncPaired ? uiText("同步详情", "Sync details") : uiText("扫码配对", "Scan to pair")}
            </button>
          </section>
        )}

          <section className="nav-section session-section" aria-labelledby="sessions-title">
            {!railMode && tmuxInstall && (
              <button className="nav-row setup-row" onClick={() => void run(async () => {
                if (hasTerminal) await detachTerminal();
                setShowTerminal(true);
              })}>
                <CircleAlert aria-hidden="true" /><span>{uiText("安装 tmux", "Install tmux")}</span><ChevronRight className="row-arrow" aria-hidden="true" />
              </button>
            )}
            <div ref={sidebarScroll} className={"space-carousel sidebar-scroll" + (railMode ? " rail-scroll" : "")} aria-label={uiText("空间会话列表", "Sessions in this space")} onScroll={railMode ? () => { if (railCard && !railCard.pinned) closeRailCard(); } : undefined}>
              <SidebarRows space={sidebarSpaceId} rail={railMode} strips={memberStrips}>
                    {sidebarSpaceId === archiveSpace && archives.list}
                    {temporaryShell?.space === sidebarSpaceId && (railMode ? (
                      <RailSessionTile
                        data={{
                          kind: "temporary",
                          key: "temporary:" + temporaryShell.id,
                          title: temporaryShell.agent ? uiText("匿名 ", "Anonymous ") + agentNames[temporaryShell.agent] : uiText("临时终端", "Temporary terminal"),
                          machineLabel: machineName(temporaryShell.machine),
                          agent: temporaryShell.agent,
                          cwd: temporaryShell.cwd ?? (temporaryShell.agent ? uiText("临时空目录 (/tmp)", "Isolated /tmp directory") : undefined),
                          disabled: busy,
                          onSelect: () => void run(() => resumeTemporary(temporaryShell)),
                          onClose: () => void run(async () => {
                            if (active.current?.id === temporaryShell.id) await detachTerminal();
                            else {
                              liveTemporary.current = null;
                              setTemporaryShell(null);
                              await invoke("detach", { attachmentId: temporaryShell.id });
                            }
                          }),
                        }}
                        shortLabel={temporaryShell.agent ? uiText("匿名", "Anon") : uiText("临时", "Shell")}
                        current={Boolean(temporary)}
                        animate={railAnimate}
                        onSelect={() => void run(() => resumeTemporary(temporaryShell))}
                        onHoverOpen={scheduleRailHoverOpen}
                        onHoverClose={scheduleRailHoverClose}
                        onPinOpen={openPinnedRailCard}
                      />
                    ) : <div className="session-item machine-item">
                      <button type="button" className="nav-row session-row" aria-current={Boolean(temporary)} disabled={busy}
                        onClick={() => void run(() => resumeTemporary(temporaryShell))}>
                        <span className="session-status idle" aria-hidden="true" />
                        {temporaryShell.agent ? <span className={"session-agent " + temporaryShell.agent}><AgentLogo agent={temporaryShell.agent} /></span> : <TerminalIcon aria-hidden="true" />}
                        <span className="session-title">{temporaryShell.agent ? uiText("匿名 ", "Anonymous ") + agentNames[temporaryShell.agent] : uiText("临时终端", "Temporary terminal")}</span>
                        <span className="session-meta">{machineName(temporaryShell.machine)}</span>
                      </button>
                      <button type="button" className="icon-button session-more" title={temporaryShell.agent ? uiText("结束匿名会话", "End anonymous session") : uiText("退出临时终端", "Close temporary terminal")} aria-label={temporaryShell.agent ? uiText("结束匿名会话", "End anonymous session") : uiText("退出临时终端", "Close temporary terminal")} disabled={busy}
                        onClick={() => void run(async () => {
                          if (active.current?.id === temporaryShell.id) await detachTerminal();
                          else {
                            liveTemporary.current = null;
                            setTemporaryShell(null);
                            await invoke("detach", { attachmentId: temporaryShell.id });
                          }
                        })}><X /></button>
                    </div>)}
                    {sidebarSpaceId !== archiveSpace && !activeGroups.length && temporaryShell?.space !== sidebarSpaceId && (railMode
                      ? <p className="rail-empty" title={profiles.length ? uiText("此空间还没有会话", "This space has no sessions yet") : uiText("在设置中添加机器后，即可新建会话", "Add a machine in Settings to create a session")}>–</p>
                      : welcome ? sideBySide ? <p className="nav-empty">{uiText("连接机器后，会话会显示在这里。", "Connect a machine to see sessions here.")}</p> : welcome
                      : <p className="nav-empty">{activeTag ? uiText("没有符合标签「", "No sessions match the tag “") + activeTag + uiText("」的会话", "”") : profiles.length
                        ? uiText("此空间还没有会话", "This space has no sessions yet") : uiText("在设置中添加机器后，即可新建会话", "Add a machine in Settings to create a session")}</p>)}
                      {activeGroups.map((group, index) => {
                        const isPinnedSection = (item: SessionGroup) =>
                          item.key === "pinned" || pinnedGroups.includes(groupPreference(item.key, activeSpace.id));
                        const expanded = !group.title || !collapsedGroups.includes(groupPreference(group.key, activeSpace.id));
                        const groupPinned = pinnedGroups.includes(groupPreference(group.key, activeSpace.id));
                        const inPinnedArea = group.key === "pinned" || groupPinned;
                        const divider = index > 0 && isPinnedSection(activeGroups[index - 1]!) && !inPinnedArea;
                        const groupId = "session-group-" + activeSpace.id + "-" + index;
                        const groupCount = group.blocks.reduce((count, block) => count + block.sessions.length, 0);
                        if (railMode) {
                          const groupSessions = group.blocks.flatMap((block) => block.sessions);
                          const statusOrder = ["waiting", "running", "background", "idle", "exited"] as const;
                          const groupTopState = statusOrder.find((status) => groupSessions.some((session) => spaceSessionState(session) === status));
                          const groupRailStatus: RailStatus = groupTopState === "exited" ? "unavailable" : groupTopState ?? "unknown";
                          const groupHasReview = groupSessions.some((session) => agentCompletions.needsReview(sessionKey(session)));
                          const groupHasCurrent = Boolean(currentSession && groupSessions.some((session) => sessionKey(session) === sessionKey(currentSession)));
                          return (
                            <Fragment key={group.key}>
                              {divider && <div className="pinned-divider" role="separator" aria-hidden="true" />}
                              <div className={"rail-group" + (group.title ? " rail-group-titled" : "")}>
                                {group.title && (
                                  <button type="button" data-sidebar-anchor={group.key} className="rail-group-toggle"
                                    data-collapsed={!expanded || undefined}
                                    data-attention={(!expanded && (groupRailStatus === "waiting" || groupHasReview)) || undefined}
                                    aria-expanded={expanded} aria-controls={groupId}
                                    aria-current={!expanded && groupHasCurrent || undefined}
                                    data-pane-open={!expanded && !groupHasCurrent && groupSessions.some((session) => sessionKey(session) === otherPaneKey) || undefined}
                                    aria-label={[
                                      expanded ? uiText("折叠分组", "Collapse group") : uiText("展开分组", "Expand group"),
                                      group.description ?? group.title,
                                      uiText(`${groupCount} 个会话`, `${groupCount} sessions`),
                                      !expanded && groupHasReview && uiText("待检查", "Ready for review"),
                                    ].filter(Boolean).join(" · ")}
                                    title={[group.description ?? group.title, uiText(`${groupCount} 个会话`, `${groupCount} sessions`)].filter(Boolean).join(" · ")}
                                    onClick={() => toggleGroup(group.key, activeSpace.id)}>
                                    {group.key === "pinned" || groupPinned
                                      ? <Pin className="rail-group-pin" aria-hidden="true" />
                                      : expanded
                                        ? <ChevronDown className="rail-group-chevron" aria-hidden="true" />
                                        : <ChevronRight className="rail-group-chevron" aria-hidden="true" />}
                                    <span className="rail-group-name">{group.title}</span>
                                    <span className="rail-group-count">{groupCount}</span>
                                    {!expanded && (groupHasReview
                                      ? <span className="rail-review-badge" aria-hidden="true"><ClipboardCheck /></span>
                                      : <RailStatusIcon status={groupRailStatus} animate={railAnimate} />)}
                                  </button>
                                )}
                                <div className="rail-group-rows" id={groupId} hidden={!expanded}>
                                  {group.blocks.map((block) => {
                                    const tied = block.tied;
                                    const collapseKey = tied && tiedCollapseKey(tied.id);
                                    const folded = Boolean(collapseKey && collapsedGroups.includes(collapseKey));
                                    const membersId = tied && `${groupId}-rail-tied-${tied.id}`;
                                    const statusOrder = ["waiting", "running", "background", "idle", "exited"] as const;
                                    const blockState = statusOrder.find((status) => block.sessions.some((session) => spaceSessionState(session) === status));
                                    const blockRailStatus: RailStatus = blockState === "exited" ? "unavailable" : blockState ?? "unknown";
                                    const blockReview = block.sessions.some((session) => agentCompletions.needsReview(sessionKey(session)));
                                    const blockHasCurrent = Boolean(currentSession && tied && tiedByKey.get(sessionKey(currentSession))?.id === tied.id);
                                    const blockApprovals = tied ? requestsFor(tied).length + memberRequests.count(tied) : 0;
                                    const blockLabel = tied ? block.sessions.map((member) => tiedRole(sessionKey(member)) || titleOf(member)).join(" · ") : "";
                                    const tiedInbox = tied ? tiedInboxes[tied.id] : undefined;
                                    const tiedHosts = tiedInbox?.hosts ?? [];
                                    const tiedReadyHosts = tiedHosts.filter((host) => host.status === "ok").length;
                                    const tiedMainline = tiedInbox?.board?.mainline.line ?? tiedInbox?.board?.mainline.summary;
                                    const blockStateLabel = blockState === "waiting" ? uiText("待确认", "Needs input")
                                      : blockState === "running" ? uiText("运行中", "Running")
                                      : blockState === "background" ? uiText("后台任务运行中", "Background tasks running")
                                      : blockState === "idle" ? uiText("空闲", "Idle")
                                      : blockState === "exited" ? uiText("已退出", "Exited") : uiText("状态未知", "Unknown status");
                                    const railTiedInfo: RailTiedInfo | undefined = tied ? {
                                      id: tied.id,
                                      mode: tied.routes ? "directed" : "open",
                                      machineLabel: machineName(block.sessions[0]!.machine),
                                      tags: tied.tags,
                                      members: block.sessions.map((member) => {
                                        const memberKey = sessionKey(member);
                                        const memberUnavailable = member.exited || member.needsConnection || unreachable.has(member.machineId);
                                        const memberStatus: RailStatus = memberUnavailable ? "unavailable"
                                          : member.activitySource === "cli" ? (member.activity as RailStatus ?? "unknown") : "unknown";
                                        return {
                                          key: memberKey,
                                          label: tiedRole(memberKey) || titleOf(member),
                                          agent: member.agent,
                                          status: memberStatus,
                                        };
                                      }),
                                      hostsTotal: tiedHosts.length,
                                      hostsReady: tiedReadyHosts,
                                      approvals: blockApprovals,
                                      mainline: tiedMainline?.trim() || undefined,
                                      onOpenSettings: () => openTiedSettings(tied.id),
                                      onOpenInbox: blockApprovals > 0 ? () => openTiedSettings(tied.id, "inbox") : undefined,
                                    } : undefined;
                                    const foldedTiedCard: RailCardData | undefined = tied && railTiedInfo ? {
                                      kind: "tied-group",
                                      key: `tied:${tied.id}`,
                                      title: tiedMainline?.trim() || blockLabel || uiText("Tied 组", "Tied group"),
                                      status: blockRailStatus,
                                      statusLabel: blockStateLabel,
                                      needsReview: blockReview,
                                      tiedInfo: railTiedInfo,
                                      onExpand: () => { if (collapseKey) toggleCollapseKey(collapseKey); },
                                    } : undefined;
                                    return (
                                      <div key={block.key} className={tied ? "rail-tied-block" : undefined} data-folded={folded || undefined}>
                                        {tied && collapseKey && (folded ? (
                                          <button type="button" data-sidebar-anchor={tied.id} className="rail-tile rail-tied-folded"
                                            data-status={blockRailStatus}
                                            data-review={blockReview || undefined}
                                            data-attention={(blockRailStatus === "waiting" || blockReview || blockApprovals > 0) || undefined}
                                            aria-expanded={false} aria-controls={membersId}
                                            aria-current={blockHasCurrent || undefined}
                                            data-pane-open={!blockHasCurrent && block.sessions.some((session) => sessionKey(session) === otherPaneKey) || undefined}
                                            aria-label={[uiText("展开 Tied 组", "Expand Tied group"), blockLabel, uiText(`${block.sessions.length} 名成员`, `${block.sessions.length} members`), blockReview && uiText("待检查", "Ready for review")].filter(Boolean).join(" · ")}
                                            onClick={() => toggleCollapseKey(collapseKey)}
                                            onPointerEnter={(event) => {
                                              if (event.pointerType === "mouse" && foldedTiedCard) scheduleRailHoverOpen(event.currentTarget, foldedTiedCard);
                                            }}
                                            onPointerLeave={(event) => {
                                              if (event.pointerType === "mouse") scheduleRailHoverClose();
                                            }}
                                            onContextMenu={(event) => {
                                              if (!foldedTiedCard) return;
                                              event.preventDefault();
                                              openPinnedRailCard(event.currentTarget, foldedTiedCard);
                                            }}>
                                            <span className="rail-tile-status" aria-hidden="true">
                                              <RailStatusIcon status={blockRailStatus} animate={railAnimate} />
                                            </span>
                                            {blockReview && <span className="rail-tile-badge" aria-hidden="true"><span className="rail-review-badge"><ClipboardCheck /></span></span>}
                                            <Link2 className="rail-tied-icon" aria-hidden="true" />
                                            <span className="rail-tied-logos" aria-hidden="true">
                                              {block.sessions.slice(0, 3).map((member) => <AgentLogo key={sessionKey(member)} agent={member.agent} />)}
                                              {block.sessions.length > 3 && <span>+{block.sessions.length - 3}</span>}
                                            </span>
                                          </button>
                                        ) : (
                                          <div className="rail-tied-header">
                                            <button type="button" className="icon-button rail-tied-settings"
                                              aria-label={uiText("Tied 设置", "Tied settings")} title={uiText("Tied 设置", "Tied settings")}
                                              onClick={() => openTiedSettings(tied.id)}>
                                              <Link2 aria-hidden="true" />
                                              {blockApprovals > 0 && <span className="rail-mini-badge">{blockApprovals}</span>}
                                            </button>
                                            <button type="button" className="icon-button rail-tied-fold"
                                              aria-expanded={true} aria-controls={membersId}
                                              aria-label={uiText("收起 Tied 组", "Collapse Tied group")} title={uiText("收起 Tied 组", "Collapse Tied group")}
                                              onClick={() => toggleCollapseKey(collapseKey)}><ChevronDown aria-hidden="true" /></button>
                                          </div>
                                        ))}
                                        <div className={tied ? "rail-tied-members" : undefined} id={membersId} hidden={folded}>
                                          {block.sessions.map((session) => {
                                            const key = sessionKey(session);
                                            const title = titleOf(session);
                                            const showId = (sessionCounts.get(JSON.stringify([session.machineId, title])) ?? 0) > 1;
                                            const machineTag = profiles.some((machine) => machine.host === session.machine.host && endpointId(machine) !== session.machineId)
                                              ? machineAddress(session.machine)
                                              : session.machine.host;
                                            const machineTagLabel = session.machine.name || machineTag;
                                            const tags = tagsOf(session);
                                            const resumable = canResumeSession(session);
                                            const unavailable = session.exited || session.needsConnection || unreachable.has(session.machineId);
                                            const status: RailStatus = unavailable ? "unavailable"
                                              : session.activitySource === "cli" ? (session.activity as RailStatus ?? "unknown") : "unknown";
                                            const statusLabel = resumable ? uiText("已退出，可继续会话", "Exited, can resume") : session.exited ? uiText("已退出", "Exited") : session.needsConnection
                                              ? session.machine.syncMac ? uiText("连接 Mac 后可打开", "Connect to the Mac to open") : (listings[session.machineId] ? uiText("连接 SSH 后可打开", "Connect over SSH to open") : uiText("缓存会话 · 等待连接", "Cached session · Awaiting connection"))
                                              : unavailable ? uiText("机器离线", "Machine offline") :
                                              status === "running" ? uiText("运行中", "Running") :
                                              status === "background" ? uiText("后台任务运行中", "Background tasks running") :
                                              status === "waiting" ? waitingLabel(session.waitingReason) :
                                              status === "idle" ? uiText("空闲，等待新指令", "Idle, ready for instructions") :
                                              uiText("尚未收到 Agent 状态", "Awaiting agent status");
                                            const role = tiedRole(key);
                                            const shortLabel = role || title;
                                            const disambig = !role && showId ? session.id.slice(-3) : undefined;
                                            const tileData: RailCardData = {
                                              kind: "session",
                                              key,
                                              title,
                                              role,
                                              agent: session.agent,
                                              agentSessionId: session.agentSessionId,
                                              machineLabel: machineTagLabel,
                                              machineAddress: machineTag,
                                              cwd: session.cwd,
                                              tags,
                                              status,
                                              statusLabel,
                                              waitingReason: session.waitingReason,
                                              muted: agentCompletions.isMuted(key),
                                              onMute: () => agentCompletions.toggleMute(key),
                                              onUnread: () => agentCompletions.flag(key, "manual"),
                                              needsReview: agentCompletions.needsReview(key),
                                              pinned: block.tied?.pinned ?? pinKeys.has(key),
                                              tied: Boolean(block.tied),
                                              tiedInfo: railTiedInfo,
                                              resumable,
                                              disabled: busy || (session.exited && !resumable),
                                              onSelect: () => void run(() => selectSession(session)),
                                              onPin: () => togglePin(session),
                                              onEdit: () => editSession(session), onRotate: rotateAction(session),
                                              onMove: () => startMove(session),
                                              onEnd: () => confirmEndSession(session), onArchive: () => archiveSession(session),
                                            };
                                            return (
                                              <RailSessionTile
                                                key={key}
                                                data={tileData}
                                                shortLabel={shortLabel}
                                                disambig={disambig}
                                                current={highlightedKey === key} paneOpen={otherPaneKey === key}
                                                animate={railAnimate}
                                                onSelect={tileData.onSelect}
                                                onHoverOpen={scheduleRailHoverOpen}
                                                onHoverClose={scheduleRailHoverClose}
                                                onPinOpen={openPinnedRailCard}
                                              />
                                            );
                                          })}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </Fragment>
                          );
                        }
                        return (
                          <Fragment key={group.key}>
                            {divider && <div className="pinned-divider" role="separator" aria-hidden="true" />}
                            <div className={"session-group" + (group.title ? " session-group-card" : "")}>
                            {group.title && <div className="session-group-heading"><h3><button type="button" data-sidebar-anchor={group.key} className="group-toggle"
                              title={group.description} aria-expanded={expanded} aria-controls={groupId} onClick={() => toggleGroup(group.key, activeSpace.id)}>
                              <ChevronDown aria-hidden="true" /><span className="group-label">
                                <span className="group-title">{group.key === "pinned" && <Pin aria-hidden="true" />}{group.title}</span>
                                {group.subtitle && <DirectoryLabel path={group.subtitle} />}
                              </span><small aria-hidden="true">{group.blocks.reduce((count, block) => count + block.sessions.length, 0)}</small>
                            </button></h3>{group.key !== "pinned" && <button type="button" className="icon-button group-pin"
                              aria-pressed={groupPinned} aria-label={(groupPinned ? uiText("取消置顶分组 ", "Unpin group ") : uiText("置顶分组 ", "Pin group ")) + (group.description ?? group.title)}
                              title={groupPinned ? uiText("取消置顶分组", "Unpin group") : uiText("置顶分组", "Pin group")} onClick={() => toggleGroupPin(group.key, activeSpace.id)}>
                              <Pin aria-hidden="true" />
                            </button>}</div>}
                            <div className="session-group-rows" id={groupId} hidden={!expanded}>
                              {group.blocks.map((block) => {
                                const tied = block.tied;
                                const collapseKey = tied && tiedCollapseKey(tied.id);
                                const activeTie = Boolean(tied && tied.id === activeTieId);
                                const tiedInbox = tied && tiedInboxes[tied.id];
                                const monitorEnabled = Boolean(tiedInbox?.monitor?.enabled);
                                const board = tiedInbox?.board;
                                const mainline = board?.mainline.line ?? board?.mainline.summary;
                                const folded = Boolean(collapseKey && collapsedGroups.includes(collapseKey));
                                const tiedSessions = tied ? block.sessions.map(tiedBoardSession) : [];
                                const summaryProps = tied && {
                                  board, sessions: tiedSessions, approvals: requestsFor(tied).length + memberRequests.count(tied), bridge: bridge.counts[tied.id],
                                  openMember: (id: string) => openBoardMember(tied, id),
                                  openInbox: () => openTiedSettings(tied.id, "inbox"),
                                };
                                const membersId = tied && `${groupId}-tied-${tied.id}`;
                                const label = tied ? block.sessions.map((member) => tiedRole(sessionKey(member)) || titleOf(member)).join(" · ") : "";
                                const foldedTitle = tied && folded ? mainline?.trim() || titleOf(block.sessions[0]!) : "";
                                const foldedRoles = tied && folded ? block.sessions.map((member) => tiedRole(sessionKey(member))).filter(Boolean).join(" · ") : "";
                                const machineLabel = tied ? machineName(block.sessions[0]!.machine) : "";
                                const groupHosts = tied ? tiedInboxes[tied.id]?.hosts ?? [] : [];
                                const readyHosts = groupHosts.filter((host) => host.status === "ok").length;
                                const hostSummary = groupHosts.map((host) => host.name + " · " + (host.status === "ok" ? uiText("可用", "ready") : uiText("需处理", "needs attention"))).join("\n");
                                const machineTags = tied && <>
                                  <span className="tied-group-machine">{machineLabel}</span>
                                  {tied.tags.length > 0 && <>
                                    <span className="tied-group-separator" aria-hidden="true">·</span>
                                    <span className="tied-group-tags">{tied.tags.join(" · ")}</span>
                                  </>}
                                  {groupHosts.length > 0 && <span className="tied-host-mark" data-issue={readyHosts < groupHosts.length || undefined}
                                    title={uiText("远程主机", "Remote hosts") + "\n" + hostSummary}
                                    aria-label={uiText(`${readyHosts} 台远程主机可用`, `${readyHosts} remote hosts ready`)}><Server aria-hidden="true" />{readyHosts}</span>}
                                </>;
                                const statusOrder = ["waiting", "running", "background", "idle", "exited"] as const;
                                const state = statusOrder.find((status) => block.sessions.some((session) => spaceSessionState(session) === status));
                                const stateLabel = state === "waiting" ? uiText("待确认", "Needs input")
                                  : state === "running" ? uiText("运行中", "Running")
                                    : state === "background" ? uiText("后台任务运行中", "Background tasks running")
                                    : state === "idle" ? uiText("空闲", "Idle")
                                      : state === "exited" ? uiText("已退出", "Exited") : uiText("状态未知", "Unknown status");
                                const review = folded && block.sessions.some((session) => agentCompletions.needsReview(sessionKey(session)));
                                return <div key={block.key} className={tied ? "tied-session-block" : undefined} data-folded={folded || undefined} data-active-tie={activeTie || undefined}>
                              {tied && collapseKey && <div className={folded ? "tied-group-footer tied-folded-footer machine-item session-item" : "tied-group-footer"}>
                                <button type="button" data-sidebar-anchor={folded ? tied.id : undefined} className={folded ? "nav-row session-row tied-folded-row" : "tied-group-meta"}
                                aria-expanded={!folded} aria-controls={membersId}
                                aria-current={folded && Boolean(currentSession && tiedByKey.get(sessionKey(currentSession))?.id === tied.id) || undefined}
                                data-pane-open={folded && !activeTie && block.sessions.some((session) => sessionKey(session) === otherPaneKey) || undefined}
                                aria-label={[folded ? uiText("展开 Tied 组", "Expand Tied group") : uiText("收起 Tied 组", "Collapse Tied group"),
                                  foldedTitle, label, machineLabel, folded && stateLabel, review && uiText("待检查", "Ready for review")].filter(Boolean).join(" · ")}
                                title={[foldedTitle, label, machineLabel, ...tied.tags, folded && stateLabel].filter(Boolean).join(" · ")}
                                onClick={() => toggleCollapseKey(collapseKey)}>
                                {folded ? <>
                                  <span className={"session-status " + (state === "exited" ? "unavailable" : state ?? "unknown")} aria-hidden="true" />
                                  <span className="tied-folded-link" aria-hidden="true"><Link2 /></span>
                                  <span className="session-title-line">
                                    <span className="tied-folded-logos" aria-hidden="true">
                                      {block.sessions.slice(0, 3).map((member) => <AgentLogo key={sessionKey(member)} agent={member.agent} />)}
                                      {block.sessions.length > 3 && <span>+{block.sessions.length - 3}</span>}
                                    </span>
                                    <span className="session-title">{foldedTitle}</span>
                                    {review && <span className="tied-review-mark" aria-hidden="true"><ClipboardCheck /></span>}
                                    <ChevronRight className="tied-fold-chevron" aria-hidden="true" />
                                  </span>
                                  <span className="session-meta tied-folded-meta">
                                    {machineTags}
                                    {foldedRoles && <span className="tied-folded-roles tied-ellipsis" title={foldedRoles}>{foldedRoles}</span>}
                                  </span>
                                </> : <>
                                  {machineTags}
                                  {activeTie && monitorEnabled && <TiedMonitorTime board={board} now={tiedClock} />}
                                  <ChevronDown className="tied-fold-chevron" aria-hidden="true" />
                                </>}
                                </button>
                                {!folded && <RoomButton room={tiedInboxes[tied.id]?.room} active={roomTie?.id === tied.id} toggle={() => showRoom(tied.id)} />}
                                {(!activeTie || folded) && summaryProps && <TiedMonitorSummary {...summaryProps} />}
                              </div>}
                              {summaryProps && mainline && <div className="tied-mainline-track" aria-hidden={!activeTie || folded || undefined} inert={!activeTie || folded || undefined}>
                                <div className="tied-member-strip-inner"><TiedMonitorSummary {...summaryProps} mainline={mainline} hidden={!activeTie || folded} /></div>
                              </div>}
                              {tied && <div className="tied-connector">
                                <TiedBranches members={block.sessions.map(sessionKey)} folded={folded} />
                                <button type="button" aria-label={uiText("Tied 设置", "Tied settings")} title={uiText("Tied 设置", "Tied settings")}
                                  onClick={() => openTiedSettings(tied.id)}><Link2 aria-hidden="true" /></button>
                              </div>}
                              <div className={tied ? "tied-session-members" : undefined} id={membersId} hidden={folded}>
                              {block.sessions.map((session, index) => {
                                const key = sessionKey(session);
                                const title = titleOf(session);
                                const showId = (sessionCounts.get(JSON.stringify([session.machineId, title])) ?? 0) > 1;
                                const machineTag = profiles.some((machine) => machine.host === session.machine.host && endpointId(machine) !== session.machineId)
                                  ? machineAddress(session.machine)
                                  : session.machine.host;
                                const machineTagLabel = session.machine.name || machineTag;
                                const tags = tagsOf(session);
                                const resumable = canResumeSession(session);
                                const unavailable = session.exited || session.needsConnection || unreachable.has(session.machineId);
                                const status = unavailable ? "unavailable"
                                  : session.activitySource === "cli" ? session.activity ?? "unknown" : "unknown";
                                const statusLabel = resumable ? uiText("已退出，可继续会话", "Exited, can resume") : session.exited ? uiText("已退出", "Exited") : session.needsConnection
                                  ? session.machine.syncMac ? uiText("连接 Mac 后可打开", "Connect to the Mac to open") : (listings[session.machineId] ? uiText("连接 SSH 后可打开", "Connect over SSH to open") : uiText("缓存会话 · 等待连接", "Cached session · Awaiting connection"))
                                  : unavailable ? uiText("机器离线", "Machine offline") :
                                  status === "running" ? uiText("运行中", "Running") :
                                  status === "background" ? uiText("后台任务运行中", "Background tasks running") :
                                  status === "waiting" ? waitingLabel(session.waitingReason) :
                                  status === "idle" ? uiText("空闲，等待新指令", "Idle, ready for instructions") :
                                  uiText("尚未收到 Agent 状态", "Awaiting agent status");
                                const role = tiedRole(key);
                                const roleLabel = role ? uiText("角色", "Role") + " · " + role : undefined;
                                const WaitGlyph = waitingIcon(session.waitingReason);
                                const description = [title, machineTagLabel, machineTag === machineTagLabel ? "" : machineTag, session.cwd, ...tags]
                                  .filter(Boolean).join(" · ");
                                const tooltip = roleLabel ? [roleLabel, description].join("\n") : description;
                                return (
                                  <div className="machine-item session-item" key={key} title={roleLabel ? tooltip : undefined}>
                                    <button className="nav-row session-row" data-unread={agentCompletions.needsReview(key) || undefined} data-session-key={key} data-pane-open={otherPaneKey === key || undefined}
                                      onContextMenu={(event) => { const actions = event.currentTarget.parentElement?.querySelector(".session-more"); if (actions instanceof HTMLElement && !busy) { event.preventDefault(); if (nativeChrome) nativeContext(actions); else actions.click(); } }} aria-current={highlightedKey === key} draggable={splitTerminals}
                                      onDragStart={(event) => { event.dataTransfer.setData(sessionDragType, key); event.dataTransfer.effectAllowed = "move"; }}
                                      disabled={busy || (session.exited && !resumable)} onClick={() => void run(() => selectSession(session))} title={tooltip}>
                                      {status === "waiting" ? <WaitGlyph className="session-wait-glyph" role="img" aria-label={statusLabel}><title>{statusLabel}</title></WaitGlyph>
                                        : <span className={"session-status " + status} title={statusLabel} role="img" aria-label={statusLabel} />}
                                      <span className={"session-agent " + session.agent}><AgentLogo agent={session.agent} /></span>
                                      <span className="session-title-line">
                                        <span className="session-title">{title}{showId && <small className="session-id"> · {session.id.slice(-6)}</small>}</span>
                                        {ownership.isOwnedInOtherWindow(key) && <span className="session-other-window-badge">{uiText("其他窗口", "Other window")}</span>}
                                        {agentCompletions.needsReview(key) &&
                                          <span className="tied-review-mark" role="img" aria-label={uiText("未读活动", "Unread activity")}
                                            title={uiText("未读活动", "Unread activity")}><ClipboardCheck aria-hidden="true" /></span>}
                                      </span>
                                      {role && role !== title && <span className="tied-member-role" title={role}>{role}</span>}
                                      {!block.tied && <span className="session-meta">
                                        {resumable && <span className="session-tag">{uiText("继续会话", "Resume")}</span>}
                                        <span className="machine-tag" title={machineTag}>{machineTagLabel}</span>
                                        <WorktreeTag sessionKey={key} />
                                        {tags.length > 0 && <span className="session-tag" title={tags.join("、")}>{tags[0]}</span>}
                                        {tags.length > 1 && <span className="tag-overflow" title={tags.join("、")}>+{tags.length - 1}</span>}
                                      </span>}
                                    </button>
                                    <SessionActions title={title} cwd={session.cwd} agent={session.agent} agentSessionId={session.agentSessionId} pinned={block.tied?.pinned ?? pinKeys.has(key)} tied={Boolean(block.tied)} disabled={busy} onPin={() => togglePin(session)}
                                      muted={agentCompletions.isMuted(key)} onMute={() => agentCompletions.toggleMute(key)} onUnread={() => agentCompletions.flag(key, "manual")}
                                      onEnd={() => confirmEndSession(session)} onArchive={() => archiveSession(session)} onMove={() => startMove(session)}
                                      onEdit={() => editSession(session)} onRotate={rotateAction(session)} onRoom={tied ? () => showRoom(tied.id, false) : undefined} />
                                    {tied && memberStrips.has(key) && tiedSessions[index] && <TiedMemberStrip board={board} session={tiedSessions[index]} monitor={monitorEnabled}
                                      now={tiedClock} hidden={!activeTie || folded} openMember={() => openBoardMember(tied, session.id)} />}
                                  </div>
                                );
                              })}
                              </div>
                              </div>;
                              })}
                            </div>
                          </div>
                          </Fragment>
                        );
                      })}
              </SidebarRows>
            </div>
          </section>
        {!machineForm && !sessionForm && !exitForm && error && <p className="mobile nav-alert" role="alert">{error}</p>}
        </div>
        {railMode ? (
          <div className="rail-footer">
            {nextTiedRequest && <button type="button" className="rail-inbox-button"
              aria-label={uiText(`Tied 收件箱 · ${tiedQueue.length} 项待批准`, `Tied inbox · ${tiedQueue.length} pending`)}
              title={uiText("Tied 收件箱", "Tied inbox")}
              onClick={() => openTiedSettings(nextTiedRequest.group.id, "inbox")}>
              <Link2 aria-hidden="true" /><span>{tiedQueue.length}</span>
            </button>}
            <TodosPopover todo={todos} meeting={overview.openCouncilSource} placement="side" /><RailActivityPopover
              active={sidebarActivity}
              finished={noticeItems}
              viewedKey={viewedKey}
              busy={busy}
              animate={railAnimate}
              onSelect={openSidebarActivity}
              markRead={agentCompletions.acknowledgeAll}
            />
            {sidebarTools}
          </div>
        ) : <>
          {nativeChrome && <WebPreviewShelf items={listedWebPreviews}
            onRestore={(key) => previews.manage(key, "restore")}
            onClose={(key) => previews.manage(key, "close")} />}
          {autoFilled.map((key) => {
            const target = sessions.find((item) => sessionKey(item) === key && !item.exited);
            return target && <button key={key} type="button" disabled={busy} className="tied-approval-entry"
              onClick={() => void run(async () => {
                await selectSession(target);
                setAutoFilled((keys) => keys.filter((entry) => entry !== key));
              })}>
              <Link2 aria-hidden="true" />{uiText("已填入 · ", "Filled · ")}{titleOf(target)}
            </button>;
          })}
          {nextTiedRequest && <button type="button" className="tied-approval-entry" onClick={() => openTiedSettings(nextTiedRequest.group.id, "inbox")}>
            <Link2 aria-hidden="true" />{uiText("Tied 收件箱", "Tied inbox")}
            <span>{tiedQueue.length}</span>
          </button>}
          <SidebarTodos todo={todos} meeting={overview.openCouncilSource} /><SidebarActivity key={defaults.activityLayout} defaultExpanded={defaults.activityLayout === "expanded"}
            animateStatus={defaults.activityAnimation} viewedKey={viewedKey} busy={busy} finished={noticeItems}
            active={sidebarActivity}
            onSelect={openSidebarActivity} markRead={agentCompletions.acknowledgeAll} />
        </>}</>}
      </aside>
      {railMode && railCard && (
        <RailHoverCard
          card={railCard}
          animate={railAnimate}
          onClose={closeRailCard}
          onKeepOpen={keepRailCardOpen}
          onScheduleClose={scheduleRailHoverClose}
        />
      )}

      <RetainedSpaceViews space={spaces.active} spaces={onOverview ? spaceIds : spaceIds.slice(1)}>
      {onOverview ? <section ref={workspacePanel} className="workspace overview-workspace" inert={inspectorOverlay}>{!singleOverview && overview.content}</section> :
      <section ref={workspacePanel} className="workspace" inert={inspectorOverlay} aria-label={uiText("终端", "Terminal")}>
        {!sidebarHidden && <PanelResize side="left" panel={sidebarPanel} collapsed={railMode}
          onCollapseChange={railAllowed ? setSidebarNarrow : undefined}
          onResize={(width) => resizeSidebar("left", width)} />}
        {overleafMode && <OverleafDivider model={overleafWorkspace} axis="pdf" />}
        <header className="terminal-header" data-tauri-drag-region={windowDrag}>
          <div className="terminal-title">
            <button className="icon-button mobile back" aria-label={uiText("返回会话列表", "Back to sessions")} title={uiText("返回", "Back")}
              disabled={busy} onClick={backToSessions}><ArrowLeft /></button>
            {sidebarHidden && <div className="collapsed-title-controls">
              <TodosPopover todo={todos} meeting={overview.openCouncilSource} placement="below" /><RailActivityPopover active={sidebarActivity} finished={noticeItems} viewedKey={viewedKey}
                busy={busy} animate={railAnimate} onSelect={openSidebarActivity} markRead={agentCompletions.acknowledgeAll} placement="below" />
            </div>}
            {hasTerminal && <span data-live={link === "live" && !readOnly && !terminalBrowsing && !currentSession?.exited} title={terminalStatus} className={"nav-icon terminal-agent " + (currentSession?.agent ?? temporaryShell?.agent ?? "")}>
              {currentSession ? <AgentLogo agent={currentSession.agent} /> : temporaryShell?.agent ? <AgentLogo agent={temporaryShell.agent} /> : <TerminalIcon aria-hidden="true" />}
            </span>}
            <div className="workspace-heading" {...desktop.title}>
              <div className="workspace-title-line">
                <h2 title={currentSession ? titleOf(currentSession) : undefined}>{currentSession ? titleOf(currentSession) : temporary ? (temporaryShell?.agent ? uiText("匿名 ", "Anonymous ") + agentNames[temporaryShell.agent] : uiText("临时终端", "Temporary terminal")) : spaces.active === archiveSpace ? uiText("归档", "Archive") : uiText("终端", "Terminal")}</h2>
                {desktop.caret}{terminalRole && currentSession && terminalRole !== titleOf(currentSession) && <span className="tied-member-role" title={terminalRole}>{terminalRole}</span>}
              </div>
              {workspaceMachine && (
                <div className="workspace-context" title={[workspaceMachine.host, currentSession?.cwd ?? temporaryShell?.cwd ?? (temporaryShell?.agent ? uiText("临时空目录 (/tmp)", "Isolated /tmp directory") : undefined)].filter(Boolean).join(" · ")}>
                  <span>{viewOnlyWorkspace() ? uiText("只读 · ", "View only · ") : ""}{hosted() && !workspaceMachine.local ? workspaceState().link?.name + " › " : ""}{machineName(workspaceMachine)}</span>
                  {(currentSession?.cwd ?? temporaryShell?.cwd)
                    ? <small className="project-path" title={currentSession?.cwd ?? temporaryShell?.cwd}>{compactDirectory((currentSession?.cwd ?? temporaryShell?.cwd)!)}</small>
                    : temporaryShell?.agent && <small className="project-path">{uiText("临时空目录", "Isolated /tmp")}</small>}
                </div>
              )}
            </div>
          </div>
          <div className="terminal-actions">
            {currentSession && !mobileClient && !overleafMode && !currentSession.machine.syncMac && <ReviewButton key={sessionKey(currentSession)} machineId={currentSession.machineId}
              sessionKey={sessionKey(currentSession)} cwd={currentSession.cwd} onOpen={() => openSessionInspector(currentSession)} />}
            <ExperimentToolbar key={currentSession?.id} controller={experiments} session={currentSession && !currentSession.exited ? currentSession : undefined} />
            {currentTie && !overleafMode && <RoomButton header room={tiedInboxes[currentTie.id]?.room} active={roomTie?.id === currentTie.id} toggle={() => showRoom(currentTie.id)} />}
            {overleafSession && <button className="icon-button overleaf-action" type="button" aria-label="Overleaf" aria-pressed={overleafMode}
              title={overleaf.active ? overleaf.active.name + " · " + (overleaf.connected && !overleafWorkspace.project?.error ? uiText("已连接", "Connected") : uiText("检查连接", "Check connection")) : "Overleaf"}
              onClick={overleaf.open}><OverleafIcon /></button>}
            {layoutSupported && !overleafMode && <button type="button" className="icon-button" aria-pressed={deckLayout.value.split}
              aria-label={uiText("上下两个会话", "Two stacked sessions")} title={uiText("切换终端排布", "Toggle terminal layout")}
              onClick={toggleTerminalLayout}><PanelsTopLeft aria-hidden="true" /></button>}
            {hasTerminal && <>
              <span className="terminal-status" title={terminalStatus} data-browsing={terminalBrowsing || currentSession?.exited || false} data-link={link === "live" && readOnly ? "read-only" : link}>
                {terminalBrowsing ? uiText("浏览中", "Browsing") : currentSession?.exited ? uiText("已退出", "Exited") : terminalStatus}
              </span>
              <button type="button" className="icon-button terminal-browse-button" aria-pressed={terminalBrowsing}
                aria-label={terminalBrowsing
                  ? readOnly || link !== "live" ? uiText("退出浏览", "Exit browsing") : uiText("继续输入", "Resume typing")
                  : uiText("浏览终端历史", "Browse terminal history")}
                title={terminalBrowsing ? uiText("退出浏览并回到底部", "Exit browsing and return to the bottom") : uiText("浏览终端历史", "Browse terminal history")}
                onClick={terminalBrowsing
                  ? readOnly || link !== "live" ? () => { stopBrowsing(); terminal.current?.scrollToBottom(); } : () => typeInTerminal()
                  : () => browseTerminal()}>{terminalBrowsing ? <Keyboard /> : <BookOpen />}</button>
              {currentSession && canResumeSession(currentSession) ? (
                <button className="primary compact terminal-reconnect" disabled={busy}
                  aria-label={uiText("继续会话", "Resume session")} title={uiText("继续会话", "Resume session")}
                  onClick={() => void run(() => selectSession(currentSession))}>
                  <RefreshCw aria-hidden="true" /><span>{uiText("继续会话", "Resume")}</span>
                </button>
              ) : selected && !currentSession?.exited && ((readOnly && !viewOnlyWorkspace()) || link === "closed") &&
                <button className="primary compact terminal-reconnect" disabled={busy}
                  aria-label={link === "closed" ? uiText("重新接回", "Reconnect") : uiText("接管终端", "Take control")} title={link === "closed" ? uiText("重新接回", "Reconnect") : uiText("接管终端", "Take control")}
                  onClick={() => void run(() => link === "closed" ? selectSession(currentSession ?? selected) : openTerminal(selected, false, false, undefined, focusedPaneRef.current, true, true))}>
                  {link === "closed" ? <RefreshCw aria-hidden="true" /> : <TerminalIcon aria-hidden="true" />}
                  <span>{link === "closed" ? uiText("重新接回", "Reconnect") : uiText("接管终端", "Take control")}</span>
                </button>}
              {selected && !selected.machine.syncMac && <AddContextFile disabled={!canCompose} uploading={currentFiles.uploading}
                onOpen={() => {
                  if (!contextKey) return;
                  updateContextFiles(contextKey, (current) => ({ ...current, error: "" }));
                  setFilePickerKey(contextKey);
                }} />}
              {mobileClient ? <MobileTerminalMenu key={contextKey} busy={busy} settings={openSettings}
                details={selected && !overleafMode ? () => inspectSession(currentSession ?? selected) : undefined}
                end={selected ? () => confirmEndSession(currentSession ?? selected) : undefined}
                close={temporary ? closeTerminal : undefined} /> : selected && <>
                {!overleafMode && <button className="icon-button" aria-label={uiText("打开当前会话详情", "Open current session details")} title={uiText("当前会话详情", "Current session details")}
                  disabled={busy} onClick={() => inspectSession(currentSession ?? selected)}><Info /></button>}
                {desktop.more}<button className="session-exit compact" aria-label={uiText("结束并移除会话", "End and remove session")}
                  title={uiText("结束并移除会话", "End and remove session")} disabled={busy}
                  onClick={() => confirmEndSession(currentSession ?? selected)}>
                  <LogOut /><span>{uiText("结束", "End")}</span></button>
              </>}
              {!mobileClient && temporary && (
                <button type="button" className="session-exit compact" aria-label={uiText("退出临时终端", "Close temporary terminal")} title={uiText("退出临时终端", "Close temporary terminal")}
                  disabled={busy} onClick={closeTerminal}><LogOut aria-hidden="true" /><span>{uiText("退出", "Exit")}</span></button>
              )}
            </>}
          </div>
        </header>

        {!machineForm && !sessionForm && !exitForm && error && (
          <div className="workspace-alert" role="alert">
            <CircleAlert aria-hidden="true" /><span>{error}</span>
            <button className="icon-button" aria-label={uiText("关闭提示", "Dismiss notice")} onClick={() => setError("")}><X /></button>
          </div>
        )}

        {hasTerminal && !readOnly && (link === "closed" || link === "opening") && (
          <p className="terminal-readonly-notice" role="status">{uiText("连接恢复前，输入不会发送。", "Input is unavailable until the terminal reconnects.")}</p>
        )}
        {(currentTip || projectReceipt) && (
          <div className="terminal-tip" role={projectReceipt?.error ? "alert" : "status"}>
            <span>{projectReceipt?.text || currentTip}</span>
            {projectReceipt && <button className="text-button" onClick={() => { overview.dismiss(); setTerminalTip(null); focusSpace(overviewId); }}>{uiText("返回画布", "Back to canvas")}</button>}
            <button type="button" className="icon-button" aria-label={uiText("关闭终端提示", "Dismiss terminal notice")} onClick={() => { overview.dismiss(); setTerminalTip(null); }}><X /></button>
          </div>
        )}
        {contextKey && <ContextFileList key={contextKey} files={currentFiles} canInsert={canCompose}
          onInsert={(text) => insertTerminalText(text, uiText("文件路径已插入，可继续编辑消息。", "File path inserted. You can continue editing the message."))}
          onRemove={(path) => updateContextFiles(contextKey, (current) => ({ ...current, paths: current.paths.filter((saved) => saved !== path) }))}
          onClearError={() => updateContextFiles(contextKey, (current) => ({ ...current, error: "" }))} />}

        {mobileClient && link === "live" && readOnly && currentSession && (currentSession.windowCols || focusedPane.active.current?.mirror) && (
          <MirrorSize key={sessionKey(currentSession)} pane={focusedPane} />
        )}
        {spaces.active === archiveSpace ? archives.board : <TerminalDeck split={visibleSplit} focus={focusedSlot} ratio={deckLayout.value.ratio}
          onResize={(ratio) => deckLayout.update((layout) => ({ ...layout, ratio }))}
          top={<TerminalPaneView surfaceOptions={surfaceOptions} pane={panes[0]} visible={visibleSplit || focusedSlot === 0} split={visibleSplit}
            title={panes[0].state.current.selected ? titleOf(panes[0].state.current.selected!) : ""} focus={focusTerminalPane} onSessionDrop={dropSessionInPane}>
          <PaneTakenOverlay selected={panes[0].state.current.selected} slot={panes[0].address} sessionKeyOf={sessionKey} ownership={ownership}
            onTakeHere={(sel) => void run(() => openTerminal(sel, false, true, undefined, panes[0], true))} onFocusSlot={focusNativePane} />
          {focusedSlot === 0 && terminalFileOver && <div className="terminal-file-drop" role="status">
            <Folder aria-hidden="true" />{uiText("松开以上传到会话目录", "Drop to upload to the session directory")}
          </div>}
          {!panes[0].state.current.selected && !panes[0].state.current.temporary && (
            <div className="workspace-empty">
              {nativeChrome && !(tmuxInstall && connectedMachine) && (sessions.length > 0 || readyMachines.length > 0) &&
                <SessionCloudBackground animated={defaults.animatedClouds === true} />}
              {tmuxInstall && connectedMachine ? (
                <TmuxInstallPanel machineName={machineName(workspaceMachine ?? connectedMachine)} command={tmuxInstall.command} busy={busy}
                  onRefresh={() => void run(() => refreshMachine(endpointId(connectedMachine)))} />
              ) : welcome && sideBySide ? welcome : (
                !workspaceWritable ? <section className="empty-state workspace-recovery">
                  <h2>{hostOffline ? uiText("远程工作区已断开", "Workspace disconnected") : uiText("只读工作区", "View-only workspace")}</h2>
                  <p>{hostOffline ? uiText("可查看上次同步的会话。重连后不会补发输入。", "Cached sessions remain available. Input is never replayed.") : uiText("从侧栏选择会话进行查看。", "Select a session in the sidebar.")}</p>
                  <button className="compact" onClick={() => setSettingsTab("workspace")}>{uiText("工作区设置", "Workspace settings")}</button>
                </section> : <section className="empty-state">
                  <img className="empty-logo" src="/happiest.svg" alt="" />
                  <h2>{activeSessions.length ? uiText("选择一个会话", "Select a session") : readyMachines.length ? uiText("开启第一个会话", "Start your first session") : uiText("连接机器", "Connect to a machine")}</h2>
                  {!readyMachines.length && <p>{uiText("连接机器后即可运行", "Connect to a machine to continue")} {agents.map((agent) => agentNames[agent]).join("、")}。</p>}
                  {readyMachines.length ? (
                    <button className="primary" disabled={busy} onClick={() => openSessionForm()}>
                      <Plus aria-hidden="true" /> {uiText("新建会话", "New session")}
                    </button>
                  ) : profiles.length ? (
                    <button className="primary" disabled={busy} onClick={() => selectMachine(profiles[0])}>
                      {uiText("连接", "Connection")} {machineName(profiles[0])} <ArrowRight aria-hidden="true" />
                    </button>
                  ) : (
                    <button className="primary" disabled={busy} onClick={() => openMachineForm("add")}>
                      <Plus aria-hidden="true" /> {uiText("新增机器", "Add machine")}
                    </button>
                  )}
                </section>
              )}
            </div>
          )}
          </TerminalPaneView>}
          bottom={<TerminalPaneView surfaceOptions={surfaceOptions} pane={panes[1]} visible={visibleSplit || focusedSlot === 1} split={visibleSplit}
            title={panes[1].state.current.selected ? titleOf(panes[1].state.current.selected!) : ""} focus={focusTerminalPane} onSessionDrop={dropSessionInPane}>
            <PaneTakenOverlay selected={panes[1].state.current.selected} slot={panes[1].address} sessionKeyOf={sessionKey} ownership={ownership}
              onTakeHere={(sel) => void run(() => openTerminal(sel, false, true, undefined, panes[1], true))} onFocusSlot={focusNativePane} />
            {!panes[1].state.current.selected && !panes[1].state.current.temporary && <div className="workspace-empty pane-empty">
              {uiText("选择或拖入一个会话", "Select or drop a session")}
            </div>}
            {focusedSlot === 1 && terminalFileOver && <div className="terminal-file-drop" role="status">
              <Folder aria-hidden="true" />{uiText("松开以上传到会话目录", "Drop to upload to the session directory")}
            </div>}
          </TerminalPaneView>} />}
        {overleaf.active && <OverleafEditor model={overleafWorkspace} dark={effectiveTheme === "dark"} name={overleaf.active.name} />}
        {panes.map((pane) => <TerminalContextMenu key={pane.slot} surface={pane.area} terminal={pane.terminal}
          enabled={Boolean(pane.state.current.selected || pane.state.current.temporary)}
          session={pane.state.current.selected ? titleOf(pane.state.current.selected) : uiText("临时终端", "Temporary terminal")}
          machine={pane.active.current?.machine ? machineName(pane.active.current.machine) : ""} />)}
        {hasTerminal && <MobileKeys writable={canType} type={() => typeInTerminal()} bottom={scrollBottom} send={shortcutKey} />}
      </section>}
        {!onOverview && !overleafMode && webPreview && <PanelResize side="right" panel={previewPanel} onResize={(width) => resizeSidebar("right", width)} />}
        {!onOverview && !overleafMode && !webPreview && docked && <PanelResize key={inspectedSession ? sessionKey(inspectedSession) : undefined} side="right" panel={inspectorPanel} onResize={(width) => resizeSidebar("right", width)} />}
        {roomTie && !mobileClient && <PanelResize key={roomTie.id} side="right" panel={roomPanel.ref} onResize={(width) => roomPanel.resize(roomTie.id, width)} />}
      </RetainedSpaceViews>

      {filePickerSession && (
        <Dialog title={uiText("添加文件", "Add files")} busy={currentFiles.uploading} close={() => setFilePickerKey(null)}>
          <ContextFilePicker area={filePickerArea} nativeOver={pickerFileOver} disabled={!canCompose || currentFiles.uploading}
            uploading={currentFiles.uploading} error={currentFiles.error}
            onPickLocal={() => void addSessionFile(filePickerSession, "local")}
            onBrowse={() => chooseContextFile(filePickerSession)}
            onFiles={(files, clipboard = false, dropped) => void addSessionFile(filePickerSession, { files, clipboard, dropped })} />
        </Dialog>
      )}

      {settingsTab && (
        <SettingsDialog page={pluginsOpen ? "plugins" : hosted() && settingsTab === "sync" ? "workspace" : settingsTab} machines={profiles} update={!!androidUpdate.update}
          summary={{ theme, font: fontSize, sessions: sessions.length, machines: topLevelMachines.length, paired: syncPaired, background: backgroundSync?.enabled, veryHappy: supportsVeryHappy, hd: hdAndroid }}
          select={page => { if (page === "sessions") setError(""); if (page !== "sync") setSyncCandidate(""); setSettingsTab(page); }}
          close={() => { setSettingsTab(null); setSyncCandidate(""); setError(""); }}
          details={(machine, close, tab) => detailsContent(machine, close, undefined, undefined, { tab })}>
          {inspect => settingsTab === "general" || settingsTab === "index"
            ? <WorkbenchSettings appearance={appearance} theme={theme} setTheme={setTheme} font={fontSize} setFont={setFontSize} language={language} setLanguage={changeLanguage}
                minFont={minTerminalFont} maxFont={maxTerminalFont} defaultFont={defaultTerminalFont}
                layout={mobileClient ? mobileLayout : undefined} setLayout={changeMobileLayout}
                interfaceScale={hdAndroid ? hdInterfaceScale : undefined} setInterfaceScale={setHdInterfaceScale}
                preferences={defaults} setPreferences={setDefaults} allowDockDetails={!nativeChrome && !androidClient} />
            : settingsTab === "workspace" || (hosted() && settingsTab === "sync") ? <WorkspaceSettings />
            : settingsTab === "sessions" ? <SessionManagement spaces={displaySpaces.filter(({ id }) => id !== archiveSpace)}
                rows={sessions.map((session) => {
                  const key = sessionKey(session);
                  const title = titleOf(session);
                  const label = memberDisplayName(session);
                  const space = sessionSpace(spaces, key);
                  const scope = spaces.items.find((item) => item.id === space)?.name;
                  return { key, space, searchable: [label, title, session.cwd, machineName(session.machine), ...tagsOf(session)].join(" "),
                    content: <>
                      <AgentLogo agent={session.agent} />
                      <span title={[title, session.cwd].filter(Boolean).join(" · ")}><strong>{label}</strong><small>{scope} · {machineName(session.machine)}
                        {session.cwd && " · " + compactDirectory(session.cwd, 26)}</small></span>
                      <SessionActions title={title} cwd={session.cwd} agent={session.agent} agentSessionId={session.agentSessionId} pinned={pinKeys.has(key)} disabled={busy}
                        onPin={() => togglePin(session)} onEdit={() => editSession(session)} onRotate={rotateAction(session)} onEnd={() => confirmEndSession(session)} onArchive={() => archiveSession(session)}
                        onMove={() => startMove(session)} />
                    </> };
                })}
                error={error} saveSpace={saveSpace} removeSpace={removeSpace} reorderSpace={reorderSpace} />
            : settingsTab === "machines" ? <MachineSettings topLevelMachines={topLevelMachines} nearbyCandidates={nearbyCandidates}
                connectedId={temporary ? endpointId(temporary) : connectedId} macOffline={syncPaired && syncConnection === "offline"}
                machineStates={machineStates} installing={installing} busy={busy} canOpenTerminal={temporaryMachines.length > 0}
                connectionOptions={connectionOptions} agentCompletions={agentCompletions} openFleet={openFleet} selectMachine={selectMachine}
                add={() => openMachineForm("add")} inspect={inspect} createGroup={updated => {
                  setProfiles(items => items.map(p => endpointId(p) === endpointId(updated) ? updated : p)); inspect(updated);
                }} pair={host => { setSyncCandidate(host); setSettingsTab("sync"); }}
                terminal={() => { setSettingsTab(null); openSessionForm("temporary"); }} />
            : pluginsOpen ? <PluginsSettings key={settingsTab} startWithTodos={settingsTab === "todos"} startWithAccount={settingsTab === "veryHappy"} veryHappy={supportsVeryHappy} inspect={(id, tab) => {
                const machine = profiles.find(item => item.veryHappy === id);
                if (machine) inspect(machine, tab);
              }} newAgent={onOverview || spaces.active === archiveSpace || busy ? undefined : id => openSessionForm("agent", id)} todo={todos} dia={nativeChrome} experiments={nativeChrome || androidClient ? experiments : undefined} openSync={() => setSettingsTab("sync")} />
            : settingsTab === "shortcuts" ? <ShortcutSettings settings={shortcuts} change={setShortcuts} split={layoutSupported} />
            : settingsTab === "about" ? <AboutSettings />
            : mobileClient
              ? <PhoneSync background={backgroundSync} key={syncCandidate} initialAddress={syncCandidate} paired={syncPaired} state={syncConnection} savedAddress={syncAddress} displayName={syncDisplayName.current} edit={editPairedMac} terminalAccess={macTerminalAccess} manualAddress={androidClient} pair={pairPhone} forget={forgetPhone} refresh={syncWorkspace} android={androidUpdate} />
              : <MacSync initial={macStatus} onStatus={setMacStatus} />}
        </SettingsDialog>
      )}

      {portLink && (
        <Dialog title={uiText("打开机器上的本地服务", "Open a localhost service on the machine")} busy={openingPortLink} close={() => setPortLink(null)}>
          <PortLinkPrompt machineId={endpointId(portLink.machine)} machineName={machineName(portLink.machine)} link={portLink.link}
            onBusy={setOpeningPortLink} close={() => setPortLink(null)} onOpen={nativeChrome ? (url, destination, source) =>
              previews.open(url, destination, { ...source, session: portLink.session }) : undefined}
            onOpened={url => { if (portLink.session) rememberOutput(portLink.session, { kind: "web", target: url }); }} />
        </Dialog>
      )}

      {machineForm && (
        <MachineConnectionForm machineForm={machineForm} busy={busy} endpoint={endpoint} profile={profile}
          auth={auth} setAuth={setAuth} secret={secret} setSecret={setSecret} passphrase={passphrase} setPassphrase={setPassphrase}
          remember={remember} setRemember={setRemember} keychain={keychain} usingSavedLogin={usingSavedLogin} pendingKey={pendingKey}
          error={error} nativeChrome={nativeChrome} profiles={profiles} removed={machineRemovals}
          challenge={sshChallenge} respondChallenge={respondSshChallenge} closeDialog={closeDialog} changeEndpoint={changeEndpoint}
          saveConnection={saveConnection} onEnterLogin={() => setUseSaved(false)} forgetLogin={forgetLogin} verified={Boolean(verifiedHost)} />
      )}

      {spaceBeingEdited && (
        <Dialog title={uiText("空间设置", "Space settings")} busy={false} close={() => setSpaceSettingsId(undefined)}>
          <SpaceSettings key={spaceBeingEdited.id} space={displaySpaces.find((space) => space.id === spaceBeingEdited.id) ?? spaceBeingEdited}
            view={spaces.views[spaceBeingEdited.id] ?? defaultSpaceView} tags={spaceSettingsTags}
            close={() => setSpaceSettingsId(undefined)}
            save={({ name, color, appearance, view }) => {
              const { id } = spaceBeingEdited;
              if (!name || displaySpaces.some((space) => space.id !== id && space.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
                return uiText("请使用唯一的空间名称。", "Enter a unique space name.");
              }
              const storedName = id === defaultSpace && name === uiText("默认空间", "Default space") ? "默认空间" : name;
              updateSpaces((current) => {
                const items = current.items.map((space) => space.id === id ? { id, name: storedName, color, appearance } : space);
                return { ...current, items, views: { ...current.views, [id]: view } };
              });
              setSpaceSettingsId(undefined);
            }} />
        </Dialog>
      )}

      {sessionForm && (
        <Dialog title={sessionForm === "temporary" ? uiText("打开临时终端", "Open temporary terminal") : sessionTarget === "local" ? uiText("选择会话", "Select session") : uiText("新建会话", "New session")} busy={busy} close={closeDialog}>
          <form onSubmit={showLocalHistory ? (event) => event.preventDefault() : createSession}>
            <fieldset disabled={busy}>
              <div className="form-field">{uiText("机器", "Machine")}
                <SelectField icon={Server} label={uiText("机器", "Machine")} value={sessionTarget} disabled={busy}
                  search={sessionMachines.length > 6 ? uiText("搜索机器", "Search machines") : undefined}
                  onChange={(nextId) => {
                    setCwd(currentSession?.machineId === nextId ? currentSession.cwd : "");
                    chooseSessionTarget(nextId, agent, Boolean(currentSession));
                  }} options={sessionMachines.map((machine) => ({ value: endpointId(machine), label: machineName(machine),
                    description: machineAddress(machine), keywords: machineAddress(machine),
                  }))} />
              </div>
              {needsProbe ? <VeryHappyProbe key={sessionTarget} machine={machineName(sessionMachine!)}
                refresh={() => refreshMachine(sessionTarget)} /> : sessionForm === "temporary" ? (
                <p className="form-hint temporary-hint">
                  {uiText("使用这台机器的默认登录 shell。切换会话后，可从原空间的会话列表回到此终端。点击退出会结束连接。",
                    "Uses the machine’s default login shell. Return to it from its space after switching sessions. Close the terminal to end the connection.")}
                </p>
              ) : <>
                <SessionAgentChoices agent={agent} selectedAgents={selectedAgents} choose={setAgent}
                  installing={installing.get(sessionTarget)} issues={installIssues[sessionTarget]}
                  install={choice => { setSessionMode("new"); void provisionMachine(sessionTarget, choice); }} />
                {(sessionTarget === "local" || !sessionMachines.find((machine) => endpointId(machine) === sessionTarget)?.syncMac) && (
                  <div className={"session-mode-switch" + (sessionTarget === "local" ? "" : " session-mode-remote")} role="group" aria-label={uiText("会话方式", "Session mode")}>
                    {sessionTarget === "local" && (
                      <button type="button" aria-pressed={sessionMode === "history"} disabled={!agentAvailable(agent, selectedAgents)}
                        onClick={() => { setTieTarget(null); setSessionMode("history"); }}>{uiText("继续已有会话", "Resume existing session")}</button>
                    )}
                    <button type="button" aria-pressed={sessionMode === "new"} onClick={() => setSessionMode("new")}>{uiText("新建会话", "New session")}</button>
                    <button type="button" className="session-mode-ephemeral" aria-pressed={sessionMode === "ephemeral"}
                      disabled={!agentAvailable(agent, selectedAgents)}
                      aria-label={uiText("匿名临时会话", "Anonymous temporary session")}
                      title={uiText("匿名临时会话（不保留记录，关闭即结束）", "Anonymous temporary session (not saved, ends when closed)")}
                      onClick={() => {
                        setTieTarget(null);
                        setSessionMode((mode) => mode === "ephemeral" ? "new" : "ephemeral");
                      }}>
                      <Ghost aria-hidden="true" />
                    </button>
                  </div>
                )}
                {showLocalHistory ? (
                  <SessionHistory key={agent} agent={agent} disabled={busy} onResume={resumeLocalHistory} />
                ) : (
                  <>
                    {sessionMode === "ephemeral" && <EphemeralSessionHint agent={agent} />}
                    {sessionMode === "new" && <SessionTiedFields target={tieTarget} role={newTieRole} setRole={setNewTieRole}
                      group={contextAnchor && { key: sessionKey(contextAnchor), label: titleOf(contextAnchor) }}
                      candidates={tieCandidates.map((session) => ({ key: sessionKey(session), label: titleOf(session) + " · " + agentNames[session.agent] }))}
                      choose={(key) => {
                        setTieTarget(key);
                        const anchor = key === tieContext ? contextAnchor : tieCandidates.find((session) => sessionKey(session) === key);
                        if (anchor) setCwd(anchor.cwd);
                      }} monitor={newTieMonitor} setMonitor={setNewTieMonitor} agents={selectedAgents} />}
                    {sessionMode === "new" && <SessionNameField />}
                    <label>{uiText("项目目录", "Project directory")}
                      <span className="path-field"><Folder aria-hidden="true" /><input
                        placeholder={sessionMode === "ephemeral"
                          ? uiText("留空使用隔离的空临时目录（/tmp）", "Leave blank for an isolated empty /tmp directory")
                          : uiText("如 ~/项目，留空使用主目录", "e.g. ~/project, or leave blank for home")}
                        autoCapitalize="none" spellCheck={false}
                        value={sessionMode === "ephemeral" ? ephemeralCwd : cwd}
                        onChange={(event) => sessionMode === "ephemeral" ? setEphemeralCwd(event.target.value) : setCwd(event.target.value)} /></span>
                    </label>
                    {sessionMode === "new" && worktreeDraft.fields}
                    {sessionMode !== "ephemeral" && <label>{uiText("标签", "Tags")}
                      <span className="path-field"><Tag aria-hidden="true" /><input
                        maxLength={500} placeholder={uiText("可选，用逗号分隔多个标签", "Optional, separate tags with commas")}
                        value={newSessionTags} onChange={(event) => setNewSessionTags(event.target.value)} /></span>
                    </label>}
                  </>
                )}
              </>}
            </fieldset>
            {error && <p className="form-error" role="alert">{error}</p>}
            <footer className="dialog-actions">
              <button type="button" disabled={busy} onClick={closeDialog}>{uiText("取消", "Cancel")}</button>
              {showLocalHistory ? (busy && <span className="history-empty" role="status">{uiText("正在继续会话…", "Resuming session…")}</span>) : (
                <PendingButton className="primary" pending={busy}
                  disabled={!sessionMachine || needsProbe || sessionForm === "agent" && (!agentAvailable(agent, selectedAgents) || sessionMode === "new" && tieTarget !== null && !tieAnchor)}
                  label={sessionForm === "temporary" ? uiText("打开终端", "Open terminal") : (sessionMode === "ephemeral" ? uiText("启动匿名 ", "Start anonymous ") : uiText("启动 ", "Start ")) + agentNames[agent]}
                  pendingLabel={worktreeDraft.creating ? uiText("正在创建 worktree", "Creating worktree") : uiText("正在启动", "Starting")} />
              )}
            </footer>
          </form>
        </Dialog>
      )}

      {editedTie && tiedAnchor && (
        <TiedSettings key={editedTie.id} group={editedTie} councilOptions={{ saveCouncil, groups: ties, spaces: displaySpaces, space: tiedAnchor.space, info: councilInfo }}
          agents={listings[tiedAnchor.session.machineId]?.agents} initialTab={tiedSettingsTab} inbox={tiedInboxes[editedTie.id]} pending={requestsFor(editedTie)} busy={tiedBusy} error={tiedError}
          peers={ties.flatMap((group) => group.id !== editedTie.id ? bridgePeer(group) ?? [] : [])}
          groupNames={ties.filter(({ id }) => id !== editedTie.id).flatMap(({ external }) => external?.name.toLowerCase() || [])}
          otherInboxes={otherTiedInboxes} openInbox={(id) => openTiedSettings(id, "inbox")}
          onMemory={(action, payload) => editTiedMemory(editedTie, action, payload)} onOrganize={(kind) => editTiedMemory(editedTie, "coordinate", { kind })}
          onHosts={(operation, payload) => editTiedHosts(editedTie, operation, payload)}
          onResolve={(request, action, text, files) => void resolveTiedRequest(editedTie, request, action, text, files)} memberRequests={memberRequests.sections(editedTie)}
          members={editedTie.members.map(({ key }) => {
            const session = sessions.find((item) => sessionKey(item) === key);
            return { key, title: session ? titleOf(session) : spaces.assignments[key]?.session.title || uiText("会话暂不可用", "Session unavailable"), agent: session?.agent ?? spaces.assignments[key]?.session.agent, sessionId: session?.id ?? spaces.assignments[key]?.session.id, tags: [] };
          })}
          candidates={(sessionsBySpace.get(tiedAnchor.space) ?? []).filter((session) =>
            canJoinTie(session) && session.machineId === tiedAnchor.session.machineId).map((session) => ({
              key: sessionKey(session), title: titleOf(session), agent: session.agent, tags: tagsOf(session),
            }))}
          close={() => setTiedSettingsId(null)} save={saveTiedSettings} />
      )}

      {moving && (
        <Dialog title={uiText("移到空间", "Move to space")} busy={false} close={() => setMoving(null)}>
          <form onSubmit={moveSession}>
            <p>{tiedByKey.has(sessionKey(moving.session)) ? uiText("所有关联会话会一起移动。", "All tied sessions will move together.") : titleOf(moving.session)}</p>
            {moving.destination ? <div className="form-field">{uiText("目标空间", "Destination space")}
              <SelectField label={uiText("目标空间", "Destination space")} value={moving.destination}
                onChange={(destination) => setMoving({ ...moving, destination })}
                options={spaces.items.filter((space) => space.id !== archiveSpace && space.id !== sessionSpace(spaces, sessionKey(moving.session))).map(
                  (space) => ({ value: space.id, label: space.name }))} />
            </div> : <p className="form-hint">{uiText("先在设置中创建另一个空间。", "Create another space in Settings first.")}</p>}
            <footer className="dialog-actions">
              <button type="button" onClick={() => setMoving(null)}>{uiText("取消", "Cancel")}</button>
              {moving.destination ? <button className="primary">{tiedByKey.has(sessionKey(moving.session)) ? uiText("移动 Tied 组", "Move tied group") : uiText("移动会话", "Move session")}</button>
                : <button type="button" className="primary" onClick={() => { setMoving(null); setError(""); setSettingsTab("sessions"); }}>{uiText("管理空间", "Manage spaces")}</button>}
            </footer>
          </form>
        </Dialog>
      )}

      {rotation && <SessionRotation source={rotation} title={memberDisplayName(rotation)} group={tiedByKey.get(sessionKey(rotation))} availability={listings[rotation.machineId]?.agents}
        list={listMachineSessions} run={run} describe={describe} close={() => setRotation(undefined)}
        register={(target, tie) => flushSync(() => {
          registerTiedSession(rotation, target, tie, []);
          setDetails(current => ({ ...current, [sessionKey(target)]: { name: tie.role, tags: [] } }));
          addCreatedSession(target.machineId, target);
          setConnectedMachine(target.machine);
        })} open={target => openTerminal(target)} captureFocus={() => {
          const pane = focusedPaneRef.current, attachment = pane.active.current;
          return () => {
            if (focusedPaneRef.current === pane && pane.active.current === attachment && !pane.browsing.current) typeInTerminal(pane);
          };
        }} attached={target => {
          const attachment = focusedPaneRef.current.active.current;
          return !!attachment?.ready && !attachment.readOnly && attachment.sessionKey === sessionKey(target);
        }} />}
      {editing && <SessionEditDialog key={sessionKey(editing)} name={draftName} setName={setDraftName} tags={draftTags} setTags={setDraftTags} placeholder={automaticTitle(editing)}
        tied={tiedByKey.has(sessionKey(editing))} save={saveSessionDetails} close={closeDialog} />}

      {fleetOpen && <MachineOverviewDialog machines={fleet} close={() => setFleetOpen(false)}
        onInstall={(id) => void provisionMachine(id)} renderDetails={(id) => {
          const machine = profiles.find((profile) => endpointId(profile) === id);
          return machine && detailsContent(machine, () => setFleetOpen(false));
        }} />}

      {archives.dialog}
      <ExperimentBoard controller={experiments} actions={{ jump: openSidebarActivity,
        machineName: (id) => { const p = profiles.find((machine) => endpointId(machine) === (id === "local" && syncMacProfileId || id)); return p ? machineName(p) : id; },
        sessionName: (key) => { const session = sessions.find((item) => sessionKey(item) === key); return session ? titleOf(session) : ""; },
        related: (key) => { const group = tiedByKey.get(key); return [...(group ? [group.external?.name || "Tied", ...group.tags] : []), ...[...todos.matches.values()].filter((match) => [...match.exact, ...match.inferred].some((item) => item.key === key || group && item.group?.id === group.id)).slice(0, 3).map((match) => "Todos · " + match.text)]; },
        tell: (key, text) => stageIntoSession(key, text, experimentStagedMessage()) }} />
      {overleaf.chooser && <OverleafChooser key={overleaf.chooser} controller={overleaf} openSettings={() => { overleaf.close(); setSettingsTab("plugins"); }} />}
      <RetainedSpaceViews space={spaces.active} spaces={spaceIds}>{overleafMode && <OverleafPdf model={overleafWorkspace} />}</RetainedSpaceViews>
      <RoomPanels groups={ties} rounds={roomPanel.rounds} active={roomTie?.id} lookup={roomLookup} inboxes={tiedInboxes} call={roomCall} current={currentSession && sessionKey(currentSession)} openRoom={(id, roomId) => showRoom(id, false, roomId)}
        artifactSource={group => roomArtifactSource(endpointOf(group))}
        open={openSidebarActivity} close={roomPanel.close} panelRef={roomPanel.ref} />
      {previews.docked.filter(({ dormant }) => !dormant).map((preview) => {
        const { url, key, source } = preview;
        const active = !overleafMode && preview.space === spaces.active && key === previews.activeKey;
        return <aside key={key} ref={active ? previewPanel : undefined} hidden={!active} className="detail-docked web-preview-docked">
          {currentSession && source.session === sessionKey(currentSession) && inspectorTabs(currentSession, true)}
          <WebPreview url={url} source={source} storageKey={key} activation={active ? previews.activation : undefined} close={() => previews.close(key)}
            onPopOut={(window) => previews.popOut(key, window)}
            minimize={() => previews.setActiveKey((current) => current === key ? null : current)}
            onTitle={(address, title) => previews.updateTitle(source, address, title)}
            onNavigate={(address) => previews.navigate(preview, address)} />
        </aside>;
      })}
      <RetainedSpaceViews space={spaces.active} spaces={spaceIds}>
      {!overleafMode && !webPreview && inspector && inspectedMachine && agentMachine(inspectedMachine) && (
        <Dialog key={inspectedSession ? sessionKey(inspectedSession) : endpointId(inspectedMachine)}
          title={inspectedSession ? uiText("会话详情 · ", "Session details · ") + titleOf(inspectedSession) : uiText("机器详情 · ", "Machine details · ") + machineName(inspectedMachine)}
          wide docked={docked} drawer={Boolean(inspectedSession && !docked && !canDockInspector && !androidClient)} terminalOverlay={inspectorOverlay} sessionPopup={androidClient && !inspectorOverlay} busy={false} close={closeInspector} elementRef={inspectorPanel}
          headerAction={inspectedSession && <>
            {inspectedSession.agentSessionId && <SessionIdCopy key={inspectedSession.agentSessionId}
              id={inspectedSession.agentSessionId} agent={inspectedSession.agent} iconOnly />}
            {canDockInspector && <button type="button" className="icon-button detail-pin"
              aria-label={docked ? uiText("取消固定", "Undock") : uiText("固定到右侧", "Dock on the right")} title={docked ? uiText("取消固定", "Undock") : uiText("固定到右侧", "Dock on the right")}
              onClick={() => {
                const pane = sessionInspectors.current.get(sessionKey(inspectedSession));
                if (pane) pane.docked = !docked;
                setInspectorDocked(!docked);
              }}>
              {docked ? <PanelRightClose /> : <PanelRightOpen />}
            </button>}
          </>}>
          <TerminalReturn.Provider value={hdAndroid && inspectedSession && showTerminal ? closeInspector : undefined}>
            {detailsContent(inspectedMachine, closeInspector, inspector, inspectedSession)}
          </TerminalReturn.Provider>
        </Dialog>
      )}
      </RetainedSpaceViews>

      {renamingMachine && <MachineRenameDialog key={endpointId(renamingMachine)} host={renamingMachine.host} draft={machineDraft} setDraft={setMachineDraft}
        save={saveMachineName} close={() => setRenamingMachine(null)} />}

      {machineRemoval && <MachineRemovalDialog name={machineName(machineRemoval)} address={machineAddress(machineRemoval)} busy={busy} error={error}
        sessions={sessions.filter((session) => session.machineId === endpointId(machineRemoval)).length} close={() => setMachineRemoval(null)}
        remove={() => void run(async () => { await removeMachine(machineRemoval); setMachineRemoval(null); })} />}
      {exitForm && <SessionExitDialog key={sessionKey(exitForm)} session={exitForm} sessionKey={sessionKey(exitForm)} title={titleOf(exitForm)}
        machineLabel={machineName(exitForm.machine)} busy={busy} error={error} cancel={cancelEndSession} end={endSession}
        running={["running", "waiting", "background"].includes((sessions.find((session) => sessionKey(session) === sessionKey(exitForm)) ?? exitForm).activity ?? "")} />}
    </main>
  );
}

const previewParams = new URLSearchParams(location.search);
const windowPreviewUrl = nativeChrome ? previewParams.get("web-preview") : null;
const root = createRoot(document.getElementById("root")!);
if (nativeChrome && previewParams.has("preview-note")) {
  document.documentElement.classList.add("preview-note-window");
  root.render(<AnnotationEditor />);
} else if (windowPreviewUrl) {
  setUiLanguage(previewParams.get("preview-language") === "en" ? "en" : "zh");
  const theme = readPreference<"system" | "dark" | "light">(themeKey, "system");
  document.documentElement.dataset.theme = theme === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme;
  root.render(<WebPreview url={windowPreviewUrl} storageKey={previewParams.get("preview-draft") ?? undefined} standalone />);
} else {
  root.render(<App initialPreview={nativeChrome ? initialDockedPreview(previewParams) : undefined} />);
}
