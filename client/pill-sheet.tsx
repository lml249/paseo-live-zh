import type { PluginButtonContentProps } from "@getpaseo/plugin/client";
import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { type ComponentType, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  type AgentSummary,
  type AgentSummaryPayload,
  getAgentSummaryRpc,
  refreshAgentSummaryRpc,
  togglePausedRpc,
  watchAgentSummarySub,
} from "../shared/contracts";
import { LiveZhSummaryView } from "./summary-view";

interface LiveZhPillSheetInnerProps {
  agentId: string;
  theme: PluginButtonContentProps["theme"];
  layout: PluginButtonContentProps["layout"];
  close: () => void;
  openSettings: () => void;
}

function LiveZhPillSheetInner({
  agentId,
  theme,
  layout,
  close,
  openSettings,
}: LiveZhPillSheetInnerProps) {
  const { colors } = theme;
  const compact = layout.compact;
  const toast = useToast();
  const getAgentSummary = useRpc(getAgentSummaryRpc);
  const refreshAgent = useRpc(refreshAgentSummaryRpc);
  const togglePaused = useRpc(togglePausedRpc);

  const [payload, setPayload] = useState<AgentSummaryPayload | null>(null);
  const [fallbackSummary, setFallbackSummary] = useState<AgentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useSubscription(watchAgentSummarySub, { agentId }, (event) => {
    if (event.agentId !== agentId) return;
    setPayload(event);
    setLoading(false);
  });

  useEffect(() => {
    let active = true;
    setPayload(null);
    setFallbackSummary(null);
    setLoading(true);
    void getAgentSummary({ agentId })
      .then((res) => {
        if (!active) return;
        if (res && res.agentId === agentId) {
          setFallbackSummary(res);
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [agentId, getAgentSummary]);

  const currentPayload = payload?.agentId === agentId ? payload : null;
  const summary = currentPayload
    ? currentPayload.agent
    : fallbackSummary?.agentId === agentId
      ? fallbackSummary
      : null;

  const paused = currentPayload?.paused ?? false;
  const configured = currentPayload?.configured ?? true;
  const enabled = currentPayload?.enabled ?? true;
  const liveFollow = currentPayload?.liveFollow ?? false;

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const updated = await refreshAgent({ agentId, force: true });
      if (updated.agentId === agentId) {
        setFallbackSummary(updated);
        setPayload((prev) => (prev && prev.agentId === agentId ? { ...prev, agent: updated } : prev));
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

  const handleOpenSettings = () => {
    close();
    openSettings();
  };

  const header = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
        <Icon name="Languages" size={16} color={colors.accent} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>
            {summary?.agentTitle || "实时中文解说"}
          </Text>
        </View>
        {paused ? (
          <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.surface2 }}>
            <Text style={{ color: colors.statusWarning, fontSize: 11, fontWeight: "500" }}>已暂停</Text>
          </View>
        ) : liveFollow ? (
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: configured && enabled ? colors.statusSuccess : colors.statusWarning,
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
          disabled={refreshing}
          style={{
            paddingHorizontal: 10,
            paddingVertical: 6,
            minHeight: 36,
            borderRadius: 8,
            backgroundColor: colors.surface2,
            opacity: refreshing ? 0.5 : 1,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 4,
          }}
        >
          <Icon name="RefreshCw" size={13} color={colors.foreground} />
          <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>
            {refreshing ? "更新中" : "刷新"}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={paused ? "恢复追更" : "暂停追更"}
          hitSlop={4}
          onPress={() => void handleTogglePause()}
          style={{
            minWidth: 36,
            minHeight: 36,
            borderRadius: 8,
            backgroundColor: colors.surface2,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon
            name={paused ? "Play" : "Pause"}
            size={14}
            color={paused ? colors.statusWarning : colors.foregroundMuted}
          />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="打开设置"
          hitSlop={4}
          onPress={handleOpenSettings}
          style={{
            minWidth: 36,
            minHeight: 36,
            borderRadius: 8,
            backgroundColor: colors.surface2,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="Settings" size={14} color={colors.foregroundMuted} />
        </Pressable>
      </View>
    </View>
  );

  const body = (
    <LiveZhSummaryView
      summary={summary}
      theme={theme}
      compact={compact}
      configured={configured}
      enabled={enabled}
      model={currentPayload?.model}
      loading={loading && !summary}
      emptyTitle="当前会话暂无中文解说"
      emptyDescription="点击右上角「刷新」可立即分析当前对话进展。"
      surface="sheet"
      onOpenSettings={handleOpenSettings}
    />
  );

  // Paseo 手机端（layout.compact）宿主 Bottom Sheet 本身可滚动，严禁在内部再嵌套 ScrollView
  if (compact) {
    return (
      <View style={{ paddingHorizontal: 14, paddingTop: 4, paddingBottom: 16, gap: 12 }}>
        {header}
        {body}
      </View>
    );
  }

  return (
    <View style={{ width: 380, maxWidth: "100%", padding: 12, gap: 10 }}>
      {header}
      <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ paddingBottom: 8 }}>
        {body}
      </ScrollView>
    </View>
  );
}

export function createLiveZhPillSheet(openSettings: () => void): ComponentType<PluginButtonContentProps> {
  return function LiveZhPillSheet(props: PluginButtonContentProps) {
    if (props.context !== "agent") {
      return (
        <View style={{ padding: 16 }}>
          <Text style={{ color: props.theme.colors.foregroundMuted, fontSize: 13 }}>
            请在对话界面打开实时中文解说。
          </Text>
        </View>
      );
    }

    return (
      <LiveZhPillSheetInner
        agentId={props.agentId}
        theme={props.theme}
        layout={props.layout}
        close={props.close}
        openSettings={openSettings}
      />
    );
  };
}
