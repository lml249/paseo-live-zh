import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { AgentSummary, SummaryStepIcon } from "../shared/contracts";

export interface LiveZhSummaryViewProps {
  summary: AgentSummary | null;
  theme: PluginTheme;
  compact: boolean;
  configured: boolean;
  enabled: boolean;
  model?: string;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  /** 桌面 Popover 宿主背景为 surface1（卡片用 surface0）；Panel 与手机端 Bottom Sheet 宿主背景为 surface0（卡片用 surface1） */
  surface?: "panel" | "sheet";
  onOpenSettings: () => void;
}

function iconForStep(kind: SummaryStepIcon): string {
  switch (kind) {
    case "read":
      return "FileText";
    case "edit":
      return "Pencil";
    case "shell":
      return "Terminal";
    case "search":
      return "Search";
    case "think":
      return "Brain";
    case "reply":
      return "MessageSquare";
    case "warn":
      return "AlertTriangle";
    default:
      return "Sparkles";
  }
}

function formatRelativeTime(iso: string | null, nowMs: number): string {
  if (!iso) return "尚未更新";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "刚刚";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 5) return "刚刚";
  if (diffSec < 60) return `${diffSec}秒前`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}分钟前`;
  return `${Math.floor(mins / 60)}小时前`;
}

function statusBadge(summary: AgentSummary): {
  text: string;
  tone: "accent" | "success" | "warning" | "danger" | "muted";
} {
  if (summary.needsAttention) return { text: "需要关注", tone: "warning" };
  if (summary.state === "summarizing") return { text: "总结中…", tone: "accent" };
  if (summary.state === "error") return { text: "请求失败", tone: "danger" };
  if (summary.agentStatus === "running") return { text: "运行追更中", tone: "accent" };
  if (summary.agentStatus === "error") return { text: "Agent 报错", tone: "danger" };
  if (summary.state === "ready") return { text: "本轮已完成", tone: "success" };
  return { text: "待机", tone: "muted" };
}

export function LiveZhSummaryView({
  summary,
  theme,
  compact,
  configured,
  enabled,
  model,
  loading = false,
  emptyTitle = "当前工作区暂无活跃 Agent",
  emptyDescription = "在左侧发起对话后，这里会自动实时翻译并总结 Agent 最近几步的工作内容。",
  surface = "panel",
  onOpenSettings,
}: LiveZhSummaryViewProps) {
  const { colors } = theme;
  const toast = useToast();
  const [showHistory, setShowHistory] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setShowHistory(false);
  }, [summary?.agentId]);

  const handleCopySummary = async () => {
    if (!summary) return;
    const lines = [
      `【${summary.headline}】`,
      summary.currentAction,
      ...summary.steps.map((s, i) => `${i + 1}. ${s.text}`),
      summary.takeaway ? `结论：${summary.takeaway}` : "",
      summary.needsAttention ? `需关注：${summary.needsAttention}` : "",
    ].filter(Boolean);
    try {
      await copyText(lines.join("\n"));
      toast.show("已复制中文摘要", { variant: "success" });
    } catch {
      toast.error("复制失败");
    }
  };

  const toneColor = (tone: "accent" | "success" | "warning" | "danger" | "muted") => {
    if (tone === "accent") return colors.accent;
    if (tone === "success") return colors.statusSuccess;
    if (tone === "warning") return colors.statusWarning;
    if (tone === "danger") return colors.statusDanger;
    return colors.foregroundMuted;
  };

  const isDesktopPopover = surface === "sheet" && !compact;
  const cardBackground = isDesktopPopover ? colors.surface0 : colors.surface1;
  const chipBackground = isDesktopPopover ? colors.surface1 : colors.surface2;

  const cardStyle = {
    padding: compact ? 14 : 13,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: cardBackground,
    gap: 8,
  } as const;

  const badge = summary ? statusBadge(summary) : null;

  return (
    <View style={{ gap: 12 }}>
      {!configured || !enabled ? (
        <View style={cardStyle}>
          <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
            {!enabled ? "实时中文解说已关闭" : "还没有配置兼容 API"}
          </Text>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
            {!enabled
              ? "你可以在插件设置中重新开启自动追更。"
              : "请打开插件设置填写 OpenAI 兼容 API 地址、API Key 和模型名。"}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="前往设置"
            hitSlop={6}
            onPress={onOpenSettings}
            style={{
              alignSelf: "flex-start",
              paddingHorizontal: compact ? 14 : 10,
              paddingVertical: compact ? 8 : 6,
              minHeight: compact ? 36 : undefined,
              justifyContent: "center",
              borderRadius: 6,
              backgroundColor: colors.accent,
            }}
          >
            <Text style={{ color: colors.accentForeground, fontSize: 12, fontWeight: "600" }}>前往设置</Text>
          </Pressable>
        </View>
      ) : null}

      {!summary ? (
        <View style={{ ...cardStyle, padding: 20, alignItems: "center" }}>
          <Icon name={loading ? "Sparkles" : "Languages"} size={24} color={loading ? colors.accent : colors.foregroundMuted} />
          <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600", textAlign: "center" }}>
            {loading ? "正在加载当前会话解说…" : emptyTitle}
          </Text>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, textAlign: "center", lineHeight: 18 }}>
            {loading ? "正在同步该对话的最新进展，请稍候。" : emptyDescription}
          </Text>
        </View>
      ) : (
        <>
          {summary.needsAttention ? (
            <View style={{ ...cardStyle, borderColor: colors.statusWarning }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Icon name="AlertTriangle" size={14} color={colors.statusWarning} />
                <Text style={{ color: colors.statusWarning, fontSize: 12, fontWeight: "600" }}>需要你关注 / 确认</Text>
              </View>
              <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }}>{summary.needsAttention}</Text>
            </View>
          ) : null}

          <View style={cardStyle}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
                {badge ? (
                  <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: chipBackground }}>
                    <Text style={{ color: toneColor(badge.tone), fontSize: 11, fontWeight: "600" }}>
                      {badge.text}
                    </Text>
                  </View>
                ) : null}
                <Text style={{ color: colors.foregroundMuted, fontSize: 11, flexShrink: 1 }} numberOfLines={1}>
                  {summary.provider}
                </Text>
              </View>
              <Text style={{ color: colors.foregroundMuted, fontSize: 11, flexShrink: 0 }}>
                {formatRelativeTime(summary.updatedAt, nowMs)}
                {summary.latencyMs ? ` · ${(summary.latencyMs / 1000).toFixed(1)}s` : ""}
              </Text>
            </View>

            <Text style={{ color: colors.foreground, fontSize: compact ? 15 : 16, fontWeight: "700", lineHeight: 22 }}>
              {summary.headline}
            </Text>

            {summary.currentAction ? (
              <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 20 }}>
                {summary.currentAction}
              </Text>
            ) : null}

            {summary.error ? (
              <View style={{ padding: 8, borderRadius: 6, backgroundColor: chipBackground }}>
                <Text style={{ color: colors.statusDanger, fontSize: 12, lineHeight: 17 }}>错误：{summary.error}</Text>
              </View>
            ) : null}
          </View>

          <View style={{ ...cardStyle, gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>最近几步（中文大白话）</Text>
              <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                {summary.steps.length > 0 ? `共 ${summary.steps.length} 步` : "暂无"}
              </Text>
            </View>

            {summary.steps.length === 0 ? (
              <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
                还没有可展示的步骤。点击右上角「刷新」可立即分析当前对话。
              </Text>
            ) : (
              <View style={{ gap: 9 }}>
                {summary.steps.map((step, idx) => {
                  const stepColor =
                    step.status === "failed"
                      ? colors.statusDanger
                      : step.status === "running"
                        ? colors.accent
                        : colors.statusSuccess;
                  return (
                    <View key={`${idx}-${step.text.slice(0, 16)}`} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                      <View
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: 6,
                          backgroundColor: chipBackground,
                          alignItems: "center",
                          justifyContent: "center",
                          marginTop: 1,
                        }}
                      >
                        <Icon name={iconForStep(step.icon)} size={12} color={stepColor} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }}>{step.text}</Text>
                        {step.status === "running" ? (
                          <Text style={{ color: colors.accent, fontSize: 11 }}>正在执行…</Text>
                        ) : step.status === "failed" ? (
                          <Text style={{ color: colors.statusDanger, fontSize: 11 }}>该步出错</Text>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>

          {summary.takeaway ? (
            <View style={cardStyle}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ color: colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>阶段进展 / 结论</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="复制中文摘要"
                  hitSlop={8}
                  onPress={() => void handleCopySummary()}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    paddingVertical: compact ? 6 : 2,
                    paddingHorizontal: compact ? 10 : 6,
                    minHeight: compact ? 32 : undefined,
                    borderRadius: 6,
                    backgroundColor: compact ? chipBackground : undefined,
                  }}
                >
                  <Icon name="Copy" size={12} color={colors.foregroundMuted} />
                  <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>复制</Text>
                </Pressable>
              </View>
              <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 20 }}>{summary.takeaway}</Text>
            </View>
          ) : null}

          {summary.history.length > 0 ? (
            <View style={cardStyle}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showHistory ? "收起历史回合小结" : "展开历史回合小结"}
                hitSlop={6}
                onPress={() => setShowHistory((v) => !v)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  minHeight: compact ? 36 : undefined,
                }}
              >
                <Text style={{ color: colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>
                  历史回合小结（最近 {summary.history.length} 条）
                </Text>
                <Icon name={showHistory ? "ChevronUp" : "ChevronDown"} size={14} color={colors.foregroundMuted} />
              </Pressable>
              {showHistory ? (
                <View style={{ gap: 10, marginTop: 2 }}>
                  {summary.history.map((item, idx) => (
                    <View
                      key={`${item.updatedAt}-${idx}`}
                      style={{
                        paddingTop: idx === 0 ? 0 : 8,
                        borderTopWidth: idx === 0 ? 0 : 1,
                        borderTopColor: colors.border,
                        gap: 3,
                      }}
                    >
                      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                        <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "600", flex: 1 }}>
                          {item.headline}
                        </Text>
                        <Text style={{ color: colors.foregroundMuted, fontSize: 11, flexShrink: 0 }}>
                          {formatRelativeTime(item.updatedAt, nowMs)}
                        </Text>
                      </View>
                      <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{item.takeaway}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {model ? (
            <Text style={{ color: colors.foregroundMuted, fontSize: 11, textAlign: "center", marginTop: 2 }}>
              当前解说模型：{model}
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}
