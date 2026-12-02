import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import {
  type AgentSummary,
  type WorkspaceSummariesPayload,
  getAgentSummaryRpc,
  listWorkspaceSummariesRpc,
  refreshAgentSummaryRpc,
  togglePausedRpc,
  watchWorkspaceSummariesSub,
} from "../shared/contracts";
import { getFocusedAgent, subscribeFocusedAgent } from "./pills";
import { LiveZhSummaryView } from "./summary-view";

interface LiveZhPanelProps extends PluginWorkspacePanelProps {
  openSettings: () => void;
}

type SelectedAgentStatus = "idle" | "loading" | "missing" | "error";

export function LiveZhPanel({ workspaceId, theme, layout, openSettings }: LiveZhPanelProps) {
  const { colors } = theme;
  const compact = layout.compact;
  const toast = useToast();
  const listWorkspace = useRpc(listWorkspaceSummariesRpc);
  const getAgentSummary = useRpc(getAgentSummaryRpc);
  const refreshAgent = useRpc(refreshAgentSummaryRpc);
  const togglePaused = useRpc(togglePausedRpc);

  const [payload, setPayload] = useState<WorkspaceSummariesPayload | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(
    () => getFocusedAgent(workspaceId)?.agentId ?? null,
  );
  const [fallbackAgent, setFallbackAgent] = useState<AgentSummary | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [selectedAgentStatus, setSelectedAgentStatus] = useState<SelectedAgentStatus>("idle");
  const [retryNonce, setRetryNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const lastFocusSeqRef = useRef<number>(getFocusedAgent(workspaceId)?.seq ?? 0);
  const latestSelectionRef = useRef({ workspaceId, selectedAgentId });
  latestSelectionRef.current = { workspaceId, selectedAgentId };

  const getWorkspaceFocus = useCallback(() => getFocusedAgent(workspaceId), [workspaceId]);
  const focusedFromPill = useSyncExternalStore(subscribeFocusedAgent, getWorkspaceFocus);

  useSubscription(watchWorkspaceSummariesSub, { workspaceId }, (event) => {
    if (event.workspaceId !== workspaceId) return;
    setPayload(event);
    setLoadingWorkspace(false);
  });

  // 切换 workspaceId 时立即重置选中态与兜底态，避免跨工作区串台
  useEffect(() => {
    let active = true;
    const initialFocus = getFocusedAgent(workspaceId);
    lastFocusSeqRef.current = initialFocus?.seq ?? 0;
    setSelectedAgentId(initialFocus?.agentId ?? null);
    setFallbackAgent(null);
    setSelectedAgentStatus("idle");
    setLoadingWorkspace(true);

    void listWorkspace({ workspaceId })
      .then((res) => {
        if (!active || res.workspaceId !== workspaceId) return;
        setPayload((prev) => (prev && prev.workspaceId === workspaceId ? prev : res));
        setLoadingWorkspace(false);
      })
      .catch(() => {
        if (active) setLoadingWorkspace(false);
      });

    return () => {
      active = false;
    };
  }, [workspaceId, listWorkspace]);

  // 仅响应当前 workspaceId 的新焦点事件
  useEffect(() => {
    if (!focusedFromPill) return;
    if (focusedFromPill.seq !== lastFocusSeqRef.current) {
      lastFocusSeqRef.current = focusedFromPill.seq;
      setSelectedAgentId(focusedFromPill.agentId);
      setFallbackAgent((prev) =>
        prev &&
        prev.agentId === focusedFromPill.agentId &&
        (prev.workspaceId === workspaceId || prev.workspaceId === null)
          ? prev
          : null,
      );
      setSelectedAgentStatus("idle");
    }
  }, [focusedFromPill, workspaceId]);

  const currentPayload = payload?.workspaceId === workspaceId ? payload : null;
  const agents = currentPayload?.agents ?? [];

  const selectedInList = useMemo(
    () => (selectedAgentId ? agents.find((a) => a.agentId === selectedAgentId) ?? null : null),
    [agents, selectedAgentId],
  );

  const validFallbackAgent = useMemo(() => {
    if (!selectedAgentId || !fallbackAgent) return null;
    if (fallbackAgent.agentId !== selectedAgentId) return null;
    if (fallbackAgent.workspaceId !== workspaceId && fallbackAgent.workspaceId !== null) return null;
    return fallbackAgent;
  }, [fallbackAgent, selectedAgentId, workspaceId]);

  // 若选中的 Agent 尚未出现在工作区列表中，主动拉取单 Agent 触发服务端同步；
  // 返回 null 或报错时绝不清空 selectedAgentId，也不自动回退到旧对话
  useEffect(() => {
    if (!selectedAgentId || selectedInList) {
      setSelectedAgentStatus("idle");
      return;
    }

    let active = true;
    setSelectedAgentStatus("loading");
    void getAgentSummary({ agentId: selectedAgentId })
      .then((res) => {
        if (!active) return;
        if (res && res.agentId === selectedAgentId && (res.workspaceId === workspaceId || res.workspaceId === null)) {
          setFallbackAgent(res);
          setSelectedAgentStatus("idle");
        } else {
          setFallbackAgent(null);
          setSelectedAgentStatus("missing");
        }
      })
      .catch(() => {
        if (!active) return;
        setFallbackAgent(null);
        setSelectedAgentStatus("error");
      });

    return () => {
      active = false;
    };
  }, [selectedAgentId, selectedInList, workspaceId, getAgentSummary, retryNonce]);

  const activeAgent = useMemo(() => {
    if (selectedAgentId) {
      if (selectedInList) return selectedInList;
      if (validFallbackAgent) return validFallbackAgent;
      // 指定目标会话不存在、出错或加载中时，绝不静默回退到其他旧对话
      return null;
    }
    if (agents.length === 0) return null;
    return agents.find((a) => a.agentStatus === "running") ?? agents[0];
  }, [agents, selectedAgentId, selectedInList, validFallbackAgent]);

  const targetAgentId = activeAgent
    ? activeAgent.agentId
    : selectedAgentId && selectedAgentStatus === "error"
      ? selectedAgentId
      : null;

  const handleRefresh = async () => {
    if (!targetAgentId || refreshing) return;
    const reqWorkspaceId = workspaceId;
    const reqAgentId = targetAgentId;
    setRefreshing(true);
    try {
      const updated = await refreshAgent({ agentId: reqAgentId, force: true });
      const latest = latestSelectionRef.current;
      if (
        latest.workspaceId === reqWorkspaceId &&
        latest.selectedAgentId === reqAgentId &&
        updated.agentId === reqAgentId &&
        (updated.workspaceId === reqWorkspaceId || updated.workspaceId === null)
      ) {
        setFallbackAgent(updated);
        setSelectedAgentStatus("idle");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "刷新失败");
    } finally {
      setRefreshing(false);
    }
  };

  const handleTogglePause = async () => {
    try {
      const res = await togglePaused({});
      toast.show(res.paused ? "已暂停实时中文追更" : "已恢复实时中文追更", { variant: "info" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "切换暂停状态失败");
    }
  };

  const handleSwitchToOtherActive = () => {
    setSelectedAgentId(null);
    setFallbackAgent(null);
    setSelectedAgentStatus("idle");
  };

  const showMissingOrErrorActions =
    Boolean(selectedAgentId) &&
    !activeAgent &&
    (selectedAgentStatus === "missing" || selectedAgentStatus === "error");

  const emptyTitle =
    selectedAgentId && selectedAgentStatus === "missing"
      ? "当前指定的会话暂不可用或已归档"
      : selectedAgentId && selectedAgentStatus === "error"
        ? "当前会话解说加载失败"
        : "当前工作区暂无活跃 Agent";

  const emptyDescription =
    selectedAgentId && selectedAgentStatus === "missing"
      ? "该会话可能已归档、关闭或不属于当前工作区。你可以手动切换到其他活跃会话。"
      : selectedAgentId && selectedAgentStatus === "error"
        ? "同步当前会话解说时出错，请点击下方重试，或切换到其他活跃会话。"
        : "在左侧发起对话后，这里会自动实时翻译并总结 Agent 最近几步的工作内容。";

  const showAgentChips = agents.length > 1 || (Boolean(selectedAgentId) && !selectedInList && agents.length > 0);

  const renderAgentChips = () =>
    agents.map((agent) => {
      const selected = activeAgent?.agentId === agent.agentId;
      return (
        <Pressable
          key={agent.agentId}
          accessibilityRole="button"
          hitSlop={4}
          onPress={() => {
            setSelectedAgentId(agent.agentId);
            setFallbackAgent(null);
            setSelectedAgentStatus("idle");
          }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: compact ? 10 : 9,
            paddingVertical: compact ? 7 : 5,
            minHeight: compact ? 34 : undefined,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: selected ? colors.accent : colors.border,
            backgroundColor: selected ? colors.surface2 : colors.surface1,
            maxWidth: compact ? 170 : 190,
          }}
        >
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 3,
              backgroundColor: agent.needsAttention
                ? colors.statusWarning
                : agent.agentStatus === "running"
                  ? colors.statusSuccess
                  : colors.foregroundMuted,
            }}
          />
          <Text
            style={{
              color: selected ? colors.foreground : colors.foregroundMuted,
              fontSize: 12,
              fontWeight: selected ? "600" : "400",
            }}
            numberOfLines={1}
          >
            {agent.agentTitle}
          </Text>
        </Pressable>
      );
    });

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingHorizontal: compact ? 10 : 14,
          paddingVertical: compact ? 8 : 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          backgroundColor: colors.surface1,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: compact ? 6 : 8, flexShrink: 1, minWidth: 0 }}>
          <Icon name="Languages" size={16} color={colors.accent} />
          <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600", flexShrink: 1 }} numberOfLines={1}>
            实时中文解说
          </Text>
          {currentPayload?.paused ? (
            <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.surface2 }}>
              <Text style={{ color: colors.statusWarning, fontSize: 11, fontWeight: "500" }}>已暂停</Text>
            </View>
          ) : currentPayload?.liveFollow ? (
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor:
                  currentPayload.configured && currentPayload.enabled ? colors.statusSuccess : colors.statusWarning,
              }}
            />
          ) : null}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="立即刷新中文总结"
            hitSlop={4}
            onPress={() => void handleRefresh()}
            disabled={!targetAgentId || refreshing}
            style={{
              paddingHorizontal: compact ? 10 : 8,
              paddingVertical: compact ? 6 : 5,
              minHeight: compact ? 34 : undefined,
              borderRadius: 6,
              backgroundColor: colors.surface2,
              opacity: !targetAgentId || refreshing ? 0.5 : 1,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 4,
            }}
          >
            <Icon name="RefreshCw" size={13} color={colors.foreground} />
            <Text style={{ color: colors.foreground, fontSize: 12 }}>{refreshing ? "更新中" : "刷新"}</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={currentPayload?.paused ? "恢复追更" : "暂停追更"}
            hitSlop={4}
            onPress={() => void handleTogglePause()}
            style={{
              padding: compact ? 8 : 6,
              minWidth: compact ? 34 : undefined,
              minHeight: compact ? 34 : undefined,
              borderRadius: 6,
              backgroundColor: colors.surface2,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon
              name={currentPayload?.paused ? "Play" : "Pause"}
              size={13}
              color={currentPayload?.paused ? colors.statusWarning : colors.foregroundMuted}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="打开设置"
            hitSlop={4}
            onPress={openSettings}
            style={{
              padding: compact ? 8 : 6,
              minWidth: compact ? 34 : undefined,
              minHeight: compact ? 34 : undefined,
              borderRadius: 6,
              backgroundColor: colors.surface2,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="Settings" size={13} color={colors.foregroundMuted} />
          </Pressable>
        </View>
      </View>

      {showAgentChips ? (
        compact ? (
          <View style={{ paddingTop: 8, paddingBottom: 4 }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 10, gap: 6, alignItems: "center" }}
            >
              {renderAgentChips()}
            </ScrollView>
          </View>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 }}>
            {renderAgentChips()}
          </View>
        )
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: compact ? 10 : 12, paddingBottom: 28, gap: 12 }}
      >
        <LiveZhSummaryView
          summary={activeAgent}
          theme={theme}
          compact={compact}
          configured={currentPayload?.configured ?? true}
          enabled={currentPayload?.enabled ?? true}
          model={currentPayload?.model}
          loading={loadingWorkspace || selectedAgentStatus === "loading"}
          emptyTitle={emptyTitle}
          emptyDescription={emptyDescription}
          surface="panel"
          onOpenSettings={openSettings}
        />

        {showMissingOrErrorActions ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={selectedAgentStatus === "error" ? "重试加载当前会话解说" : "重新检查当前会话状态"}
              hitSlop={6}
              onPress={() => setRetryNonce((n) => n + 1)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                minHeight: compact ? 36 : undefined,
                borderRadius: 8,
                backgroundColor: colors.accent,
                justifyContent: "center",
              }}
            >
              <Text style={{ color: colors.accentForeground, fontSize: 12, fontWeight: "600" }}>
                {selectedAgentStatus === "error" ? "重试加载" : "重新检查"}
              </Text>
            </Pressable>
            {agents.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="切换到其他活跃会话"
                hitSlop={6}
                onPress={handleSwitchToOtherActive}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  minHeight: compact ? 36 : undefined,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface1,
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>切换到其他活跃会话</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
