import type {
  PluginButtonBehavior,
  PluginButtonIconProps,
  PluginButtonRegistration,
  PluginClientContext,
  PluginSubscriptionHandle,
} from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { type AgentSummary, type WorkspaceSummariesPayload, watchWorkspaceSummariesSub } from "../shared/contracts";
import { createLiveZhPillSheet } from "./pill-sheet";

type PaseoAgentListResult = Awaited<ReturnType<PluginClientContext["paseo"]["agents"]["list"]>>;

export const PANEL_ID = "live-zh";

export interface FocusedAgentEntry {
  agentId: string;
  seq: number;
}

const focusedByWorkspace = new Map<string, FocusedAgentEntry>();
let focusSeq = 0;
const focusListeners = new Set<() => void>();

export function focusPanelAgent(workspaceId: string, agentId: string): void {
  focusSeq += 1;
  focusedByWorkspace.set(workspaceId, { agentId, seq: focusSeq });
  for (const listener of focusListeners) listener();
}

export function subscribeFocusedAgent(listener: () => void): () => void {
  focusListeners.add(listener);
  return () => {
    focusListeners.delete(listener);
  };
}

export function getFocusedAgent(workspaceId: string): FocusedAgentEntry | null {
  return focusedByWorkspace.get(workspaceId) ?? null;
}

interface TrackedAgent {
  id: string;
  workspaceId: string | null;
  background?: boolean;
}

interface PillState {
  workspaceId: string;
  label: string;
  title: string;
  pill: PluginButtonRegistration;
}

type AgentUpdateEvent =
  | { kind: "remove"; agentId: string }
  | {
      kind: "upsert";
      agent: {
        id: string;
        workspaceId?: string | null;
        background?: boolean;
      };
    };

const MAX_AGENT_PAGES = 20;
const AGENT_PAGE_LIMIT = 100;

export function contributePills(client: PluginClientContext, settingsId = "settings"): () => void {
  let stopped = false;
  let generation = 0;
  let syncingSnapshot = false;
  let bufferedUpdates: AgentUpdateEvent[] = [];
  let agents: TrackedAgent[] = [];
  const summariesByAgent = new Map<string, AgentSummary>();
  const workspaceMeta = new Map<string, { paused: boolean; configured: boolean; enabled: boolean }>();
  const workspaceSubs = new Map<string, PluginSubscriptionHandle>();
  const pills = new Map<string, PillState>();
  const iconListeners = new Set<() => void>();

  const isMobileNative = Platform.OS !== "web";
  const LiveZhPillSheet = createLiveZhPillSheet(() => client.openSettings(settingsId));

  const notifyIcons = () => {
    for (const listener of iconListeners) listener();
  };

  function PillIcon(props: PluginButtonIconProps) {
    const agentId = props.context === "agent" ? props.agentId : "";
    const state = useSyncExternalStore(
      (listener) => {
        iconListeners.add(listener);
        return () => {
          iconListeners.delete(listener);
        };
      },
      () => {
        const s = summariesByAgent.get(agentId);
        if (!s) return "idle";
        if (s.needsAttention) return "attention";
        if (s.state === "summarizing") return "summarizing";
        if (s.state === "error") return "error";
        if (s.agentStatus === "running") return "running";
        return "ready";
      },
    );

    if (state === "attention") {
      return <Icon name="AlertTriangle" size={props.size} color={props.theme.colors.statusWarning} />;
    }
    if (state === "error") {
      return <Icon name="CircleAlert" size={props.size} color={props.theme.colors.statusDanger} />;
    }
    if (state === "summarizing" || state === "running") {
      return <Icon name="Sparkles" size={props.size} color={props.theme.colors.accent} />;
    }
    return <Icon name="Languages" size={props.size} color={props.color} />;
  }

  const labelFor = (agentId: string, workspaceId: string): { label: string; title: string } => {
    const meta = workspaceMeta.get(workspaceId);
    const summary = summariesByAgent.get(agentId);
    if (meta && !meta.enabled) return { label: "中文解说(关)", title: "打开实时中文解说" };
    if (meta?.paused) return { label: "解说已暂停", title: "打开实时中文解说" };
    if (meta && !meta.configured) return { label: "配置中文解说", title: "请先在设置中配置兼容 API" };
    if (!summary) return { label: "中文解说", title: "打开实时中文解说" };
    if (summary.needsAttention) {
      const short = summary.needsAttention.length > 18 ? `${summary.needsAttention.slice(0, 17)}…` : summary.needsAttention;
      return { label: short, title: summary.needsAttention };
    }
    if (summary.state === "summarizing" && !summary.updatedAt) {
      return { label: "正在翻译进展…", title: "实时中文解说正在生成总结" };
    }
    if (summary.headline) {
      const suffix = summary.state === "summarizing" ? "…" : "";
      return { label: `${summary.headline}${suffix}`, title: summary.currentAction || summary.headline };
    }
    return { label: "中文解说", title: "打开实时中文解说" };
  };

  const publishPills = () => {
    if (stopped) return;
    const seen = new Set<string>();

    for (const agent of agents) {
      if (agent.background || !agent.workspaceId) continue;
      const workspaceId = agent.workspaceId;
      seen.add(agent.id);
      const { label, title } = labelFor(agent.id, workspaceId);
      const existing = pills.get(agent.id);

      if (existing && existing.workspaceId !== workspaceId) {
        existing.pill.remove();
        pills.delete(agent.id);
      }

      const current = pills.get(agent.id);
      if (!current) {
        const behavior: PluginButtonBehavior = isMobileNative
          ? {
              kind: "popover",
              Content: LiveZhPillSheet,
            }
          : {
              kind: "action",
              onPress: () => {
                focusPanelAgent(workspaceId, agent.id);
                client.openPanel(PANEL_ID, { workspaceId, location: "explorer" });
              },
            };

        const pill = client.addComposerPill({
          id: "live-zh-status",
          workspaceId,
          agentId: agent.id,
          button: {
            title,
            label,
            icon: PillIcon,
            behavior,
          },
        });
        pills.set(agent.id, { workspaceId, label, title, pill });
      } else if (current.label !== label || current.title !== title) {
        current.pill.update({ label, title });
        current.label = label;
        current.title = title;
      }
    }

    for (const [agentId, entry] of pills.entries()) {
      if (!seen.has(agentId)) {
        entry.pill.remove();
        pills.delete(agentId);
      }
    }
  };

  const applyWorkspacePayload = (payload: WorkspaceSummariesPayload) => {
    if (stopped) return;
    workspaceMeta.set(payload.workspaceId, {
      paused: payload.paused,
      configured: payload.configured,
      enabled: payload.enabled,
    });
    const present = new Set<string>();
    for (const agent of payload.agents) {
      present.add(agent.agentId);
      summariesByAgent.set(agent.agentId, agent);
    }
    for (const [id, summary] of summariesByAgent.entries()) {
      if (summary.workspaceId === payload.workspaceId && !present.has(id)) {
        summariesByAgent.delete(id);
      }
    }
    notifyIcons();
    publishPills();
  };

  const reconcileWorkspaceSubscriptions = () => {
    if (stopped) return;
    const needed = new Set<string>();
    for (const agent of agents) {
      if (!agent.background && agent.workspaceId) needed.add(agent.workspaceId);
    }

    for (const workspaceId of needed) {
      if (workspaceSubs.has(workspaceId)) continue;
      const handle = client.subscribe(
        watchWorkspaceSummariesSub,
        { workspaceId },
        (payload) => applyWorkspacePayload(payload),
        { onClosed: () => workspaceSubs.delete(workspaceId) },
      );
      workspaceSubs.set(workspaceId, handle);
    }

    for (const [workspaceId, handle] of workspaceSubs.entries()) {
      if (!needed.has(workspaceId)) {
        handle();
        workspaceSubs.delete(workspaceId);
      }
    }
  };

  const applyAgentUpdateToList = (list: TrackedAgent[], update: AgentUpdateEvent): TrackedAgent[] => {
    const id = update.kind === "remove" ? update.agentId : update.agent.id;
    const next = list.filter((item) => item.id !== id);
    if (update.kind !== "remove") {
      next.push({
        id: update.agent.id,
        workspaceId: update.agent.workspaceId ?? null,
        background: update.agent.background,
      });
    }
    return next;
  };

  const hydrateFromFirstPage = async (firstPage: PaseoAgentListResult, expectedGen: number) => {
    syncingSnapshot = true;
    bufferedUpdates = [];

    const byId = new Map<string, TrackedAgent>();
    const addEntries = (entries: PaseoAgentListResult["entries"]) => {
      for (const { agent } of entries) {
        byId.set(agent.id, {
          id: agent.id,
          workspaceId: agent.workspaceId ?? null,
          background: agent.background,
        });
      }
    };

    addEntries(firstPage.entries);

    const seenCursors = new Set<string>();
    let hasMore = Boolean(firstPage.pageInfo?.hasMore);
    let cursor = firstPage.pageInfo?.nextCursor ?? undefined;
    let pageCount = 1;
    let complete = !hasMore;

    while (hasMore && cursor && pageCount < MAX_AGENT_PAGES) {
      if (seenCursors.has(cursor)) {
        complete = false;
        break;
      }
      seenCursors.add(cursor);

      let nextPage: PaseoAgentListResult;
      try {
        nextPage = await client.paseo.agents.list({
          filter: { includeArchived: false },
          page: { limit: AGENT_PAGE_LIMIT, cursor },
        });
      } catch {
        if (!stopped && expectedGen === generation) {
          syncingSnapshot = false;
          bufferedUpdates = [];
          scheduleRetry();
        }
        return;
      }

      if (stopped || expectedGen !== generation) return;
      pageCount += 1;
      addEntries(nextPage.entries);
      hasMore = Boolean(nextPage.pageInfo?.hasMore);
      cursor = nextPage.pageInfo?.nextCursor ?? undefined;
      if (!hasMore) {
        complete = true;
      }
    }

    if (stopped || expectedGen !== generation) return;

    let merged: TrackedAgent[];
    if (complete) {
      merged = Array.from(byId.values());
    } else {
      // 未拉全（达到分页上限或游标异常）时，保留既有列表中的其余条目，避免误删尾页胶囊
      const combined = new Map<string, TrackedAgent>();
      for (const existing of agents) {
        combined.set(existing.id, existing);
      }
      for (const [id, item] of byId.entries()) {
        combined.set(id, item);
      }
      merged = Array.from(combined.values());
    }

    for (const update of bufferedUpdates) {
      merged = applyAgentUpdateToList(merged, update);
    }
    bufferedUpdates = [];
    syncingSnapshot = false;
    agents = merged;
    reconcileWorkspaceSubscriptions();
    publishPills();
  };

  let releaseAgentSub: (() => void) | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleRetry = () => {
    if (stopped) return;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void startWatchingAgents();
    }, 3_000);
  };

  const startWatchingAgents = async () => {
    if (stopped) return;
    releaseAgentSub?.();
    releaseAgentSub = undefined;

    const myGen = ++generation;
    try {
      const result = await client.paseo.agents.list({
        subscribe: {},
        filter: { includeArchived: false },
        page: { limit: AGENT_PAGE_LIMIT },
      });
      if (stopped || myGen !== generation) {
        void result.subscription?.release().catch(() => undefined);
        return;
      }

      let receivedSnapshot = false;
      const sub = result.subscription;
      if (sub) {
        const unsub = sub.subscribe({
          snapshot: (snap) => {
            if (stopped) return;
            receivedSnapshot = true;
            const snapGen = ++generation;
            void hydrateFromFirstPage(snap, snapGen);
          },
          update: (message) => {
            if (stopped || message.type !== "agent_update") return;
            const update = message.payload as AgentUpdateEvent;
            if (syncingSnapshot) {
              bufferedUpdates.push(update);
              return;
            }
            agents = applyAgentUpdateToList(agents, update);
            reconcileWorkspaceSubscriptions();
            publishPills();
          },
          error: () => {
            scheduleRetry();
          },
        });
        releaseAgentSub = () => {
          unsub();
          void sub.release().catch(() => undefined);
        };
      }

      if (!receivedSnapshot) {
        await hydrateFromFirstPage(result, myGen);
      }
    } catch {
      scheduleRetry();
    }
  };

  void startWatchingAgents();

  return () => {
    stopped = true;
    generation += 1;
    syncingSnapshot = false;
    bufferedUpdates = [];
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = undefined;
    }
    releaseAgentSub?.();
    releaseAgentSub = undefined;
    for (const handle of workspaceSubs.values()) handle();
    workspaceSubs.clear();
    for (const entry of pills.values()) entry.pill.remove();
    pills.clear();
    summariesByAgent.clear();
    workspaceMeta.clear();
    iconListeners.clear();
  };
}
