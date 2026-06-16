"use client";

import { HealingSuggestion } from "@qa-suite/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { api, ToolWithInputs } from "../lib/api";

type CenterView = "setup" | "console" | "healing";
type ToolFilter = "auth" | "web" | "security" | "backend" | "mobile" | "database" | "load";
type FlashTone = "info" | "success" | "error";

const centerViews: Array<{ id: CenterView; label: string }> = [
  { id: "setup", label: "Setup" },
  { id: "console", label: "Console" },
  { id: "healing", label: "Healing" }
];

function getTerminalTail(output: string, maxLines = 28) {
  const normalized = output.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length <= maxLines) {
    return normalized;
  }
  return lines.slice(-maxLines).join("\n");
}

function getPreferredTerminalOutput(...sources: Array<string | undefined>) {
  return sources
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => right.length - left.length)[0] ?? "";
}

const toolFilters: Array<{
  id: ToolFilter;
  label: string;
  groupLabel: string;
  tint: string;
  surfaceClass: string;
}> = [
  {
    id: "auth",
    label: "Auth",
    groupLabel: "Auth",
    tint: "bg-[#eef8f0] text-[#2f7a46]",
    surfaceClass:
      "border-[#d7ead8] bg-white shadow-[0_0_0_1px_rgba(215,234,216,0.95),0_16px_34px_rgba(215,234,216,0.4)]"
  },
  {
    id: "web",
    label: "Web",
    groupLabel: "Web",
    tint: "bg-[#eef6ff] text-[#2d6ca3]",
    surfaceClass:
      "border-[#d8e6f2] bg-white shadow-[0_0_0_1px_rgba(216,230,242,0.95),0_16px_34px_rgba(216,230,242,0.4)]"
  },
  {
    id: "security",
    label: "Sec",
    groupLabel: "Security",
    tint: "bg-[#fff4ea] text-[#9a5a0b]",
    surfaceClass:
      "border-[#f0dfc6] bg-white shadow-[0_0_0_1px_rgba(240,223,198,0.95),0_16px_34px_rgba(240,223,198,0.4)]"
  },
  {
    id: "backend",
    label: "API",
    groupLabel: "Backend (API)",
    tint: "bg-[#f3efff] text-[#6750a4]",
    surfaceClass:
      "border-[#e1d9f6] bg-white shadow-[0_0_0_1px_rgba(225,217,246,0.95),0_16px_34px_rgba(225,217,246,0.4)]"
  },
  {
    id: "mobile",
    label: "Mobile",
    groupLabel: "Mobile",
    tint: "bg-[#fff0f4] text-[#ae4768]",
    surfaceClass:
      "border-[#f2d8e1] bg-white shadow-[0_0_0_1px_rgba(242,216,225,0.95),0_16px_34px_rgba(242,216,225,0.4)]"
  },
  {
    id: "database",
    label: "DB",
    groupLabel: "Database",
    tint: "bg-[#f4f2eb] text-[#73603a]",
    surfaceClass:
      "border-[#e7e1cf] bg-white shadow-[0_0_0_1px_rgba(231,225,207,0.95),0_16px_34px_rgba(231,225,207,0.4)]"
  },
  {
    id: "load",
    label: "Load",
    groupLabel: "Load & Perf",
    tint: "bg-[#edf7f7] text-[#2d7676]",
    surfaceClass:
      "border-[#d3ecec] bg-white shadow-[0_0_0_1px_rgba(211,236,236,0.95),0_16px_34px_rgba(211,236,236,0.4)]"
  }
];

function getToolFilter(category: string): ToolFilter {
  const normalized = category.toLowerCase();
  if (normalized.includes("auth")) {
    return "auth";
  }
  if (normalized.includes("web")) {
    return "web";
  }
  if (normalized.includes("security")) {
    return "security";
  }
  if (normalized.includes("backend") || normalized.includes("api")) {
    return "backend";
  }
  if (normalized.includes("mobile")) {
    return "mobile";
  }
  if (normalized.includes("database") || normalized.includes("db")) {
    return "database";
  }
  if (normalized.includes("load") || normalized.includes("performance")) {
    return "load";
  }
  return "web";
}

function Pane({
  title,
  children,
  className
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={clsx(
        "flex h-full min-h-0 flex-col rounded-[28px] border border-white/80 bg-white/84 p-4 shadow-soft",
        className
      )}
    >
      {title ? (
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate">{title}</h2>
        </div>
      ) : null}
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

function Segments<T extends string>({
  items,
  value,
  onChange
}: {
  items: Array<{ id: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex rounded-2xl border border-border bg-surface p-1">
      {items.map((item) => (
        <button
          key={item.id}
          className={clsx(
            "rounded-xl px-3 py-2 text-[10px] font-semibold tracking-[0.01em] transition",
            value === item.id ? "bg-white text-slate shadow-soft" : "text-slate/56"
          )}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function CompactField({
  label,
  value,
  onChange,
  placeholder,
  options,
  warning,
  suggestions
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  options?: Array<{ label: string; value: string }>;
  warning?: string;
  suggestions?: string[];
}) {
  const className =
    "w-full rounded-2xl border border-border bg-surface px-3.5 py-2 text-sm text-slate outline-none transition focus:border-slate/20 focus:bg-white";
  const showSuggestions = Boolean(suggestions && suggestions.length > 0);

  return (
    <label className="block space-y-1">
      <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate/52">
        {label}
      </span>
      {options ? (
        <select className={className} value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          className={className}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {showSuggestions ? (
        <select
          className="w-full rounded-2xl border border-[#d8deea] bg-white/90 px-3.5 py-1.5 text-[12px] text-slate outline-none transition focus:border-slate/20"
          value=""
          onChange={(event) => {
            if (event.target.value) {
              onChange(event.target.value);
            }
          }}
        >
          <option value="">Suggested commands</option>
          {suggestions?.map((suggestion) => (
            <option key={suggestion} value={suggestion}>
              {suggestion}
            </option>
          ))}
        </select>
      ) : null}
      {warning ? <p className="text-[10px] leading-4 text-ember">{warning}</p> : null}
    </label>
  );
}

function SectionCard({
  title,
  subtitle,
  children,
  className
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        "min-h-0 overflow-hidden rounded-[24px] border border-white/90 bg-white p-3.5 shadow-soft",
        className
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate/46">
            {title}
          </p>
          {subtitle ? <p className="mt-1 text-xs text-slate/56">{subtitle}</p> : null}
        </div>
      </div>
      {children}
    </div>
  );
}

function CheckRow({
  label,
  detail,
  tone,
  compact = false
}: {
  label: string;
  detail: string;
  tone: "ready" | "warning" | "neutral";
  compact?: boolean;
}) {
  return (
    <div
      className={clsx(
        "flex items-start gap-2 rounded-2xl border text-xs",
        compact ? "px-3 py-1.5" : "px-3 py-2",
        tone === "ready" &&
          "border-[#cfe5d5] bg-white text-[#1f6c39] shadow-[0_0_0_1px_rgba(207,229,213,0.85),0_10px_24px_rgba(207,229,213,0.22)]",
        tone === "warning" && "border-amber-200 bg-[#fff7ea] text-[#9a5a0b]",
        tone === "neutral" && "border-[#d8deea] bg-surface text-slate/70"
      )}
    >
      <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-current/70" />
      <div className="min-w-0">
        <p className={clsx("font-semibold", compact ? "leading-4" : "leading-5")}>{label}</p>
        <p
          className={clsx(
            "mt-0.5 text-[11px] opacity-80",
            compact ? "line-clamp-1 leading-3.5" : "line-clamp-2 leading-4"
          )}
        >
          {detail}
        </p>
      </div>
    </div>
  );
}

function sortToolsAlphabetically(tools: ToolWithInputs[]) {
  return [...tools].sort((left, right) => left.label.localeCompare(right.label));
}

export function HomeWorkbench() {
  const queryClient = useQueryClient();
  const [selectedToolId, setSelectedToolId] = useState("playwright-web");
  const [runId, setRunId] = useState("");
  const [installSessionId, setInstallSessionId] = useState("");
  const [activeTerminalToolId, setActiveTerminalToolId] = useState("");
  const [consoleLines, setConsoleLines] = useState("");
  const [inputState, setInputState] = useState<Record<string, string>>({});
  const [healing, setHealing] = useState<HealingSuggestion | null>(null);
  const [healingError, setHealingError] = useState("");
  const [healingInstructions, setHealingInstructions] = useState("");
  const [flashMessage, setFlashMessage] = useState("");
  const [flashTone, setFlashTone] = useState<FlashTone>("info");
  const [centerView, setCenterView] = useState<CenterView>("setup");

  const toolsQuery = useQuery({
    queryKey: ["tools"],
    queryFn: api.getTools
  });
  const setupAuditQuery = useQuery({
    queryKey: ["setup-audit"],
    queryFn: api.getSetupAudit
  });
  const toolPreflightQuery = useQuery({
    queryKey: ["tool-preflight", selectedToolId],
    queryFn: () => api.getToolPreflight(selectedToolId),
    enabled: Boolean(selectedToolId)
  });
  const workspaceQuery = useQuery({
    queryKey: ["workspace"],
    queryFn: api.getWorkspace
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: api.getSettings
  });
  const toolCommandsQuery = useQuery({
    queryKey: ["tool-commands", selectedToolId],
    queryFn: () => api.getToolCommands(selectedToolId),
    enabled: Boolean(selectedToolId)
  });
  const runQuery = useQuery({
    queryKey: ["run", runId],
    queryFn: () => api.getRun(runId),
    enabled: Boolean(runId),
    refetchInterval: ({ state }) => {
      const status = state.data?.result?.status;
      return status === "queued" || status === "running" ? 1000 : false;
    },
    refetchIntervalInBackground: true
  });
  const installQuery = useQuery({
    queryKey: ["install", installSessionId],
    queryFn: () => api.getInstall(installSessionId),
    enabled: Boolean(installSessionId),
    refetchInterval: ({ state }) => {
      const status = state.data?.status;
      return status === "queued" || status === "running" ? 1000 : false;
    },
    refetchIntervalInBackground: true
  });

  const selectedTool = useMemo<ToolWithInputs | undefined>(
    () => toolsQuery.data?.find((tool) => tool.id === selectedToolId),
    [selectedToolId, toolsQuery.data]
  );

  const filterCounts = useMemo(() => {
    const counts: Record<ToolFilter, number> = {
      auth: 0,
      web: 0,
      security: 0,
      backend: 0,
      mobile: 0,
      database: 0,
      load: 0
    };

    for (const tool of toolsQuery.data ?? []) {
      counts[getToolFilter(tool.category)] += 1;
    }

    return counts;
  }, [toolsQuery.data]);

  const visibleTools = useMemo(
    () => sortToolsAlphabetically(toolsQuery.data ?? []),
    [toolsQuery.data]
  );

  const groupedVisibleTools = useMemo(() => {
    const groups = new Map<ToolFilter, ToolWithInputs[]>();
    for (const filter of toolFilters) {
      groups.set(filter.id, []);
    }

    for (const tool of visibleTools) {
      const group = getToolFilter(tool.category);
      groups.get(group)?.push(tool);
    }

    return toolFilters
      .map((filter) => ({
        filter,
        tools: sortToolsAlphabetically(groups.get(filter.id) ?? [])
      }))
      .filter((group) => group.tools.length > 0);
  }, [visibleTools]);

  const configuredProviders = useMemo(
    () => (settingsQuery.data ?? []).filter((provider) => provider.configured),
    [settingsQuery.data]
  );
  const activeProvider = configuredProviders[0];
  const installStatus = installQuery.data?.status;
  const commandSuggestions = toolCommandsQuery.data?.suggestions ?? [];
  const setFlash = (message: string, tone: FlashTone) => {
    setFlashMessage(message);
    setFlashTone(tone);
  };

  useEffect(() => {
    if (!selectedTool) {
      return;
    }
    setInputState((current) => {
      const next = { ...current };
      for (const field of selectedTool.requiredInputs) {
        const defaultValue = field.defaultValue ?? "";
        if (field.key === "command") {
          next[field.key] = defaultValue;
          continue;
        }
        if (!(field.key in next) || !next[field.key]) {
          next[field.key] = defaultValue;
        }
      }
      return next;
    });
  }, [selectedTool]);

  useEffect(() => {
    if (!selectedTool) {
      return;
    }
    const suggestedCommand = commandSuggestions[0] ?? "";
    if (!suggestedCommand) {
      return;
    }
    setInputState((current) => {
      const commandField = selectedTool.requiredInputs.find((field) => field.key === "command");
      if (!commandField) {
        return current;
      }
      if (
        current.command === suggestedCommand ||
        (current.command && current.command !== (commandField.defaultValue ?? ""))
      ) {
        return current;
      }
      return {
        ...current,
        command: suggestedCommand
      };
    });
  }, [commandSuggestions, selectedToolId, selectedTool]);

  useEffect(() => {
    if (!runId) {
      return;
    }

    const source = new EventSource(`${api.apiUrl}/runs/${runId}/stream`);
    source.onmessage = (event) => {
      const payload = JSON.parse(event.data) as {
        type: string;
        payload: { chunk?: string };
      };
      if (payload.type === "stdout" || payload.type === "stderr") {
        setConsoleLines((current) => current + (payload.payload.chunk ?? ""));
      }
      if (payload.type === "report-ready" || payload.type === "run-status") {
        queryClient.invalidateQueries({ queryKey: ["run", runId] });
      }
    };

    return () => source.close();
  }, [queryClient, runId]);

  useEffect(() => {
    if (!installSessionId) {
      return;
    }

    const source = new EventSource(`${api.apiUrl}/tool-installs/${installSessionId}/stream`);
    source.onmessage = (event) => {
      const payload = JSON.parse(event.data) as {
        type: string;
        payload: { chunk?: string; status?: string; toolId?: string };
      };

      if (payload.type === "install-stdout" || payload.type === "install-stderr") {
        setConsoleLines((current) => current + (payload.payload.chunk ?? ""));
      }

      if (payload.type === "install-status") {
        const toolId = payload.payload.toolId;
        const status = payload.payload.status;
        if (toolId && toolId !== "system-bootstrap" && toolId !== "install-all" && status) {
          queryClient.setQueryData<ToolWithInputs[] | undefined>(["tools"], (current) =>
            current?.map((tool) => {
              if (tool.id !== toolId) {
                return tool;
              }

              const installState =
                status === "installed"
                  ? "installed"
                  : status === "failed"
                    ? "failed"
                    : status === "queued" || status === "running"
                      ? "installing"
                      : tool.installState;

              return {
                ...tool,
                installState,
                selectable: tool.runnerAvailable && installState === "installed"
              };
            })
          );
        }

        queryClient.invalidateQueries({ queryKey: ["install", installSessionId] });
        queryClient.invalidateQueries({ queryKey: ["tools"] });
        queryClient.invalidateQueries({ queryKey: ["setup-audit"] });
        void toolsQuery.refetch();
        void setupAuditQuery.refetch();
        if (payload.payload.toolId && payload.payload.toolId === selectedToolId) {
          void toolPreflightQuery.refetch();
        }
      }
    };

    return () => source.close();
  }, [installSessionId, queryClient, selectedToolId, setupAuditQuery, toolPreflightQuery, toolsQuery]);

  useEffect(() => {
    const status = installQuery.data?.status;
    if (!installSessionId || !status || (status !== "installed" && status !== "failed")) {
      return;
    }

    void toolsQuery.refetch();
    void setupAuditQuery.refetch();
    void toolPreflightQuery.refetch();
  }, [installQuery.data?.status, installSessionId, setupAuditQuery, toolPreflightQuery, toolsQuery]);

  const runMutation = useMutation({
    mutationFn: () =>
      api.startRun({
        toolId: selectedToolId,
        workspacePath: workspaceQuery.data?.workspacePath ?? "",
        inputs: inputState
      }),
    onSuccess: (result) => {
      setConsoleLines("");
      setHealing(null);
      setHealingError("");
      setInstallSessionId("");
      setActiveTerminalToolId(selectedToolId);
      setRunId(result.runId);
      setCenterView("console");
      setFlash("Run started.", "success");
    },
    onError: (error: Error) => setFlash(error.message, "error")
  });

  const healingMutation = useMutation({
    mutationFn: () =>
      api.generateHealing(runId, activeProvider!, healingInstructions || undefined),
    onSuccess: (result) => {
      setHealing(result);
      setHealingError("");
      setCenterView("healing");
      setFlash("Healing suggestion generated.", "success");
    },
    onError: (error: Error) => {
      setHealing(null);
      setHealingError(error.message);
      setCenterView("healing");
      setFlash(error.message, "error");
    }
  });

  const applyMutation = useMutation({
    mutationFn: () => api.applyHealing(healing!.id, runId),
    onSuccess: () => {
      setHealingError("");
      setFlash("Patch applied. Re-run to validate.", "success");
    },
    onError: (error: Error) => {
      setHealingError(error.message);
      setFlash(error.message, "error");
    }
  });

  const rerunMutation = useMutation({
    mutationFn: () => api.rerun(runId),
    onSuccess: (result) => {
      setConsoleLines("");
      setHealing(null);
      setInstallSessionId("");
      setActiveTerminalToolId(selectedToolId);
      setRunId(result.runId);
      setCenterView("console");
      setFlash("Rerun started.", "success");
    },
    onError: (error: Error) => setFlash(error.message, "error")
  });

  const installMutation = useMutation({
    mutationFn: (tool: ToolWithInputs) =>
      api.installTool(tool.id, workspaceQuery.data?.workspacePath ?? ""),
    onSuccess: (session) => {
      setConsoleLines("");
      setRunId("");
      setHealing(null);
      setInstallSessionId(session.id);
      setActiveTerminalToolId(session.toolId);
      setCenterView("console");
      setFlash("Installation started.", "success");
      queryClient.invalidateQueries({ queryKey: ["tools"] });
    },
    onError: (error: Error) => setFlash(error.message, "error")
  });

  const installAllMutation = useMutation({
    mutationFn: () => api.installAllTools(workspaceQuery.data?.workspacePath ?? ""),
    onSuccess: (session) => {
      setConsoleLines("");
      setRunId("");
      setHealing(null);
      setInstallSessionId(session.id);
      setActiveTerminalToolId(session.toolId);
      setCenterView("console");
      setFlash("Bulk installation started.", "success");
      queryClient.invalidateQueries({ queryKey: ["tools"] });
    },
    onError: (error: Error) => setFlash(error.message, "error")
  });

  const setupBootstrapMutation = useMutation({
    mutationFn: () => api.startSetupBootstrap(workspaceQuery.data?.workspacePath ?? ""),
    onSuccess: (session) => {
      setConsoleLines("");
      setRunId("");
      setHealing(null);
      setInstallSessionId(session.id);
      setActiveTerminalToolId(session.toolId);
      setCenterView("console");
      setFlash("System setup started.", "success");
      queryClient.invalidateQueries({ queryKey: ["setup-audit"] });
      queryClient.invalidateQueries({ queryKey: ["tools"] });
    },
    onError: (error: Error) => setFlash(error.message, "error")
  });

  const activeRun = runQuery.data?.result;
  const report = runQuery.data?.report;
  const findings = report?.findings ?? [];
  const workspaceMissing = !workspaceQuery.data?.workspacePath;
  const setupAudit = setupAuditQuery.data;
  const toolPreflight = toolPreflightQuery.data;
  const setupBlockingChecks = (setupAudit?.checks ?? []).filter((check) => check.status !== "ready");
  const toolMissingAutoFixes =
    toolPreflight?.checks.filter((check) => check.status === "missing" && check.autoFixAvailable) ?? [];
  const terminalTool =
    toolsQuery.data?.find((tool) => tool.id === activeTerminalToolId) ?? selectedTool;
  const installableToolsRemaining =
    toolsQuery.data?.filter(
      (tool) => tool.supportsInstall && tool.installState !== "installed" && tool.installState !== "installing"
    ).length ?? 0;
  const terminalSource = getPreferredTerminalOutput(
    consoleLines,
    installQuery.data?.rawLogs,
    runQuery.data?.rawLogs
  );
  const terminalOutput = useMemo(() => {
    if (!terminalSource && installSessionId) {
      return "Waiting for terminal output...";
    }
    return getTerminalTail(terminalSource);
  }, [installSessionId, terminalSource]);
  const latestOutputPreview = useMemo(() => {
    if (!terminalSource) {
      return "No test or install output yet.";
    }
    return getTerminalTail(terminalSource, 10);
  }, [terminalSource]);
  const primaryStatus = installSessionId ? installStatus ?? "running" : activeRun?.status ?? "Idle";
  const primaryId = installSessionId || runId || "None";

  return (
    <main className="grid h-full min-h-0 grid-cols-[228px_minmax(0,1fr)_280px] gap-4 p-4">
      <Pane
        title="Tools"
      >
        <div className="flex h-full min-h-0 flex-col gap-1.5">
          <button
            type="button"
            disabled={workspaceMissing || installAllMutation.isPending || installableToolsRemaining === 0}
            className="inline-flex h-9 items-center justify-center rounded-[18px] border border-[#d7ead8] bg-white px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#1f6c39] shadow-[0_0_0_1px_rgba(215,234,216,0.9),0_12px_28px_rgba(215,234,216,0.24)] transition hover:bg-[#f8fdf9] disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => installAllMutation.mutate()}
          >
            Install All
          </button>

          <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
            {groupedVisibleTools.map(({ filter, tools }) => (
              <div
                key={filter.id}
                className={clsx("flex min-h-0 flex-col rounded-[16px] border px-2 py-1.5", filter.surfaceClass)}
                style={{ flexGrow: Math.max(tools.length, 1), flexBasis: 0 }}
              >
                <div className="mb-1 flex items-center justify-between px-0.5">
                  <p className={clsx("truncate text-[9px] font-semibold uppercase tracking-[0.12em]", filter.tint.split(" ").at(-1))}>
                    {filter.groupLabel}
                  </p>
                  <span className="rounded-full bg-surface px-1.5 py-0.5 text-[7px] font-semibold leading-none text-slate/60">
                    {tools.length}
                  </span>
                </div>
                <div className="grid min-h-0 flex-1 auto-rows-fr gap-1">
                  {tools.map((tool) => {
              const categoryTextClass = filter.tint.split(" ").at(-1);
              const categoryBorderClass =
                filter.id === "auth"
                  ? "border-[#d7ead8]"
                  : filter.id === "web"
                    ? "border-[#d8e6f2]"
                    : filter.id === "security"
                      ? "border-[#f0dfc6]"
                      : filter.id === "backend"
                        ? "border-[#e1d9f6]"
                        : filter.id === "mobile"
                          ? "border-[#f2d8e1]"
                          : filter.id === "database"
                            ? "border-[#e7e1cf]"
                            : "border-[#d3ecec]";
              const active = tool.id === selectedToolId;
              const selectable = tool.selectable;
              const installed = tool.installState === "installed";
              const failed = tool.installState === "failed";
              const canSelect = selectable || installed;
              const statusLabel =
                installed ? "READY" : failed ? "REPAIR" : "INSTALL";
              const installing =
                installMutation.isPending && installMutation.variables?.id === tool.id
                  ? true
                  : tool.installState === "installing";
              const showInstall = !installed && tool.supportsInstall;
              const installLabel =
                installed
                  ? statusLabel
                  : installing
                    ? "Installing"
                    : failed
                      ? "REPAIR"
                      : "INSTALL";
              return (
                <div
                  key={tool.id}
                  className={clsx(
                    "flex min-h-0 items-center gap-1.5 rounded-[12px] border px-1.5 py-1.5 transition",
                    active
                      ? "border-[#7fb3ff] bg-white shadow-[0_0_0_1px_rgba(127,179,255,0.9),0_12px_24px_rgba(127,179,255,0.28)]"
                      : canSelect
                        ? `${categoryBorderClass} bg-white hover:bg-[#fbfdff]`
                        : failed
                          ? "border-[#f4c9a8] bg-white"
                          : "border-[#cfd6df] bg-[#edf1f5] text-slate/72"
                  )}
                >
                  <button
                    type="button"
                    disabled={!canSelect}
                    className="min-w-0 flex-1 text-left disabled:cursor-not-allowed"
                    onClick={() => {
                      if (!canSelect) {
                        return;
                      }
                      setSelectedToolId(tool.id);
                    }}
                  >
                    <h3
                      className={clsx(
                        "truncate text-[9px] font-semibold leading-tight",
                        canSelect ? categoryTextClass : showInstall ? "text-slate/72" : "text-slate/55"
                      )}
                    >
                      {tool.label}
                    </h3>
                  </button>
                  {showInstall ? (
                  <button
                      type="button"
                      disabled={workspaceMissing || installing || tool.installState === "installed"}
                      className={clsx(
                        "shrink-0 w-[76px] rounded-full border px-2 py-1 text-center text-[8px] font-semibold uppercase tracking-[0.1em] transition",
                        installing
                          ? "border-[#c9dcff] bg-[#eef5ff] text-[#3569b8]"
                          : failed
                            ? "border-[#f4c9a8] bg-white text-[#c25b12] hover:bg-[#fffaf5]"
                            : "border-[#f2b7b7] bg-white text-[#b42318] hover:bg-[#fff7f7]",
                        (workspaceMissing || installing || tool.installState === "installed") &&
                          "cursor-not-allowed opacity-60"
                      )}
                      onClick={() => installMutation.mutate(tool)}
                    >
                      {installLabel}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!canSelect}
                      className={clsx(
                        "shrink-0 w-[76px] rounded-full border border-[#bde5c8] bg-white px-2 py-1 text-center text-[8px] font-semibold uppercase tracking-[0.1em] text-[#1f6c39] disabled:cursor-not-allowed"
                      )}
                      onClick={() => {
                        if (!canSelect) {
                          return;
                        }
                        setSelectedToolId(tool.id);
                      }}
                    >
                      {statusLabel}
                    </button>
                  )}
                </div>
              );
            })}
                </div>
              </div>
            ))}
            {visibleTools.length === 0 ? (
              <div className="flex items-center justify-center rounded-[22px] border border-dashed border-border bg-white/50 px-4 text-center text-sm text-slate/52">
                No tools
              </div>
            ) : null}
          </div>
        </div>
      </Pane>

      <Pane
        title={selectedTool?.label ?? "Workbench"}
      >
        <div className="flex h-full min-h-0 flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <Segments items={centerViews} value={centerView} onChange={setCenterView} />
            <div
              className={clsx(
                "rounded-2xl border px-3.5 py-2 text-sm font-medium",
                centerView === "healing" && healingError && "hidden",
                flashTone === "error" &&
                  "border-[#f2b7b7] bg-[#fff1f1] text-[#b42318] shadow-[0_0_0_1px_rgba(180,35,24,0.05)]",
                flashTone === "success" && "border-[#cfe5d5] bg-[#eef8f0] text-[#1f6c39]",
                flashTone === "info" && "border-white/80 bg-surface text-slate/70"
              )}
            >
              {flashMessage || ""}
            </div>
          </div>

          {centerView !== "setup" ? (
            <div className="grid grid-cols-4 gap-3">
              <div className="rounded-[22px] bg-surface p-3">
                <p className="text-[11px] uppercase tracking-[0.16em] text-slate/48">Status</p>
                <p className="mt-1 text-sm font-semibold text-slate">{primaryStatus}</p>
              </div>
              <div className="rounded-[22px] bg-surface p-3">
                <p className="text-[11px] uppercase tracking-[0.16em] text-slate/48">
                  {installSessionId ? "Install ID" : "Run ID"}
                </p>
                <p className="mt-1 truncate text-sm font-semibold text-slate">{primaryId}</p>
              </div>
              <div className="rounded-[22px] bg-surface p-3">
                <p className="text-[11px] uppercase tracking-[0.16em] text-slate/48">Findings</p>
                <p className="mt-1 text-sm font-semibold text-slate">{report?.summary.failed ?? 0}</p>
              </div>
              <div className="rounded-[22px] bg-surface p-3">
                <p className="text-[11px] uppercase tracking-[0.16em] text-slate/48">Provider</p>
                <p className="mt-1 truncate text-sm font-semibold text-slate">
                  {activeProvider ? activeProvider.providerId : "Not set"}
                </p>
              </div>
            </div>
          ) : null}

          <div className="min-h-0 flex-1">
{centerView === "setup" ? (
              <div className="grid h-full min-h-0 grid-rows-[176px_304px_minmax(0,1fr)] gap-4">
                  <SectionCard
                    title="Project Data"
                    subtitle="Current target project and active session context."
                    className="border-[#d8e6f2] shadow-[0_0_0_1px_rgba(216,230,242,0.95),0_18px_42px_rgba(216,230,242,0.45)]"
                  >
                    <div className="grid grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,0.8fr))] gap-3">
                      <div className="rounded-[20px] border border-white/80 bg-surface p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate/46">
                          Workspace
                        </p>
                        <p className="mt-2 line-clamp-3 text-sm font-medium text-slate">
                          {workspaceQuery.data?.workspacePath || "Missing"}
                        </p>
                      </div>
                      <div className="rounded-[20px] border border-white/80 bg-surface p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate/46">
                          Status
                        </p>
                        <p className="mt-2 text-sm font-semibold text-slate">{primaryStatus}</p>
                      </div>
                      <div className="rounded-[20px] border border-white/80 bg-surface p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate/46">
                          Run ID
                        </p>
                        <p className="mt-2 truncate text-sm font-semibold text-slate">{primaryId}</p>
                      </div>
                      <div className="rounded-[20px] border border-white/80 bg-surface p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate/46">
                          Provider
                        </p>
                        <p className="mt-2 truncate text-sm font-semibold text-slate">
                          {activeProvider ? activeProvider.providerId : "Not set"}
                        </p>
                      </div>
                    </div>
                  </SectionCard>

                  <SectionCard
                    title="Tool Parameters"
                    subtitle="Inputs and prerequisites for the selected runner."
                    className="border-[#d7ead8] shadow-[0_0_0_1px_rgba(215,234,216,0.95),0_18px_42px_rgba(215,234,216,0.45)]"
                  >
                    <div className="grid grid-cols-2 gap-2.5">
                      {(selectedTool?.requiredInputs ?? []).slice(0, 4).map((field) => (
                        <CompactField
                          key={field.key}
                          label={field.label}
                          value={inputState[field.key] ?? ""}
                          onChange={(value) =>
                            setInputState((current) => ({ ...current, [field.key]: value }))
                          }
                          placeholder={field.placeholder}
                          warning={field.warning}
                          options={field.options}
                          suggestions={
                            field.key === "command" ? commandSuggestions : undefined
                          }
                        />
                      ))}
                    </div>
                  </SectionCard>

                  <SectionCard
                    title="Tool Output"
                    subtitle="Latest install, run, or preflight output for the selected tool."
                    className="border-[#f0dfc6] shadow-[0_0_0_1px_rgba(240,223,198,0.95),0_18px_42px_rgba(240,223,198,0.45)]"
                  >
                    <div className="h-full min-h-0">
                      <div className="rounded-[20px] border border-[#e3e8f1] bg-white p-4 text-sm text-slate shadow-soft">
                        <pre className="h-full overflow-hidden text-[12px] leading-5">
                          {latestOutputPreview}
                        </pre>
                      </div>
                    </div>
                  </SectionCard>
              </div>
            ) : null}

            {centerView === "console" ? (
              <div className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_110px] gap-4">
                <div className="rounded-[24px] border border-[#e3e8f1] bg-white p-4 text-sm text-slate shadow-soft">
                  <pre className="h-full overflow-hidden text-[12px] leading-5">
                    {terminalOutput}
                  </pre>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {installSessionId ? (
                    <>
                      <div className="rounded-[22px] border border-white/80 bg-surface p-3">
                        <p className="text-sm font-semibold text-slate">Install Target</p>
                        <p className="mt-2 line-clamp-2 text-xs text-slate/62">
                          {activeTerminalToolId === "system-bootstrap"
                            ? "System setup"
                            : terminalTool?.label ?? activeTerminalToolId}
                        </p>
                      </div>
                      <div className="rounded-[22px] border border-white/80 bg-surface p-3">
                        <p className="text-sm font-semibold text-slate">Session</p>
                        <p className="mt-2 line-clamp-2 text-xs text-slate/62">
                          {installSessionId}
                        </p>
                      </div>
                      <div className="rounded-[22px] border border-white/80 bg-surface p-3">
                        <p className="text-sm font-semibold text-slate">Status</p>
                        <p className="mt-2 line-clamp-2 text-xs text-ember">
                          {installStatus ?? "running"}
                        </p>
                      </div>
                    </>
                  ) : (
                    findings.slice(0, 3).map((finding) => (
                      <div key={finding.id} className="rounded-[22px] border border-white/80 bg-surface p-3">
                        <p className="line-clamp-1 text-sm font-semibold text-slate">{finding.title}</p>
                        <p className="mt-2 line-clamp-2 text-xs text-ember">{finding.errorMessage}</p>
                      </div>
                    ))
                  )}
                  {findings.length === 0 && !installSessionId ? (
                    <div className="col-span-3 flex items-center justify-center rounded-[22px] border border-dashed border-border bg-surface text-sm text-slate/52">
                      No findings
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {centerView === "healing" ? (
              <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-4">
                <div className="grid grid-cols-[minmax(0,1fr)_170px] gap-4">
                  <textarea
                    className="min-h-[104px] rounded-[24px] border border-[#c9dcff] bg-[linear-gradient(180deg,rgba(244,248,255,0.96),rgba(235,242,255,0.92))] px-4 py-3 text-sm text-slate outline-none transition focus:border-[#7fb3ff] focus:bg-white"
                    placeholder="Optional repair instructions"
                    value={healingInstructions}
                    onChange={(event) => setHealingInstructions(event.target.value)}
                  />
                  <div className="flex flex-col gap-2">
                    <button
                      className="rounded-2xl border border-[#9fc5ff] bg-[#7fb3ff] px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-white transition hover:bg-[#6ea8fb] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={!runId || !activeProvider}
                      onClick={() => healingMutation.mutate()}
                    >
                      Generate
                    </button>
                    <button
                      className="rounded-2xl border border-[#c9dcff] bg-[#eef5ff] px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#3569b8] transition hover:bg-[#e0ecff] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={!healing}
                      onClick={() => applyMutation.mutate()}
                    >
                      Apply
                    </button>
                  </div>
                </div>

                {healingError ? (
                  <div className="grid grid-cols-[260px_minmax(0,1fr)] gap-4">
                    <div className="rounded-[24px] border border-[#f2b7b7] bg-[#fff1f1] p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#b42318]">
                        Healing Error
                      </p>
                      <p className="mt-3 text-sm leading-6 text-[#b42318]">{healingError}</p>
                    </div>
                    <div className="rounded-[24px] border border-[#f0dfc6] bg-white p-4 text-sm text-slate/72 shadow-[0_0_0_1px_rgba(240,223,198,0.95),0_18px_42px_rgba(240,223,198,0.45)]">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate/48">
                        Healing Notes
                      </p>
                      <p className="mt-3 leading-6">
                        Verify the selected provider endpoint and model, then generate again. If the
                        provider returned a missing route or model error, reload the model list in
                        Settings before retrying.
                      </p>
                    </div>
                  </div>
                ) : healing ? (
                  <div className="grid h-full min-h-0 grid-cols-[220px_minmax(0,1fr)] gap-4">
                    <div className="rounded-[24px] border border-[#d8e6f2] bg-white p-4 shadow-[0_0_0_1px_rgba(216,230,242,0.95),0_18px_42px_rgba(216,230,242,0.45)]">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate/48">
                        Diagnosis
                      </p>
                      <p className="mt-2 line-clamp-[12] text-sm text-slate/74">{healing.diagnosis}</p>
                      <p className="mt-3 text-xs text-slate/56">
                        Confidence: {Math.round(healing.confidence * 100)}%
                      </p>
                    </div>
                    <div className="rounded-[24px] bg-[#0f172a] p-4 text-sm text-white shadow-soft">
                      <pre className="h-full overflow-hidden">{healing.unifiedDiff}</pre>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center rounded-[24px] border border-dashed border-[#d8e6f2] bg-[linear-gradient(180deg,rgba(239,247,255,0.55),rgba(228,239,249,0.42))] text-sm text-slate/56">
                    No suggestion
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </Pane>

      <Pane
        className="bg-[linear-gradient(180deg,rgba(244,246,250,0.96),rgba(236,240,246,0.92))] p-3"
      >
        <div className="flex h-full min-h-0 flex-col gap-3">
          <SectionCard
            title="Target Project"
            subtitle={workspaceMissing ? "Workspace selection required." : "Current testing target."}
            className="border-[#d8e6f2] shadow-[0_0_0_1px_rgba(216,230,242,0.95),0_18px_42px_rgba(216,230,242,0.45)]"
          >
            <p className="line-clamp-5 text-xs font-medium leading-5 text-[#3569b8]">
              {workspaceQuery.data?.workspacePath || "Missing"}
            </p>
          </SectionCard>

          <SectionCard
            title="Selected Tool"
            subtitle="Current runner context."
            className="border-[#f0dfc6] shadow-[0_0_0_1px_rgba(240,223,198,0.95),0_18px_42px_rgba(240,223,198,0.45)]"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#c25b12]">
              {selectedTool?.category ?? "No category"}
            </p>
            <p className="mt-2 text-sm font-semibold text-[#8a4f12]">
              {selectedTool?.label ?? "No tool selected"}
            </p>
            <p className="mt-2 text-xs text-[#8b5e2d]">
              {activeProvider
                ? `Provider: ${activeProvider.providerId} · ${activeProvider.model}`
                : "Provider not set"}
            </p>
            <p className="mt-2 text-xs text-[#7a6240]">
              {selectedTool?.runnerAvailable ? "Runner can execute in-suite." : "Catalog entry only."}
            </p>
          </SectionCard>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex min-h-[116px] flex-col rounded-[20px] border border-[#d7ead8] bg-white p-3 shadow-[0_0_0_1px_rgba(215,234,216,0.95),0_14px_32px_rgba(215,234,216,0.4)]">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#2f7a46]">
                Ready Checks
              </p>
              <p className="mt-auto text-lg font-semibold leading-none text-[#1f6c39]">
                {toolPreflight?.readyCount ?? 0}
              </p>
            </div>
            <div className="flex min-h-[116px] flex-col rounded-[20px] border border-[#f0dfc6] bg-white p-3 shadow-[0_0_0_1px_rgba(240,223,198,0.95),0_14px_32px_rgba(240,223,198,0.4)]">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#c25b12]">
                Blocking
              </p>
              <p className="mt-auto text-lg font-semibold leading-none text-[#9a5a0b]">
                {(toolPreflight?.missingCount ?? 0) + (toolPreflight?.actionRequiredCount ?? 0)}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <button
              className="w-full rounded-2xl border border-[#9fc5ff] bg-[#7fb3ff] px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-white transition hover:bg-[#6ea8fb] disabled:cursor-not-allowed disabled:border-[#d7e7ff] disabled:bg-[#eef5ff] disabled:text-[#9ab5d8]"
              disabled={!selectedTool?.runnerAvailable || workspaceMissing}
              onClick={() => runMutation.mutate()}
            >
              Run Test
            </button>
            <button
              className="w-full rounded-2xl border border-[#c9dcff] bg-[#eef5ff] px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#3569b8] transition hover:bg-[#e0ecff] disabled:cursor-not-allowed disabled:border-[#dce8fb] disabled:bg-[#f5f9ff] disabled:text-[#a4b6d2]"
              disabled={!runId}
              onClick={() => rerunMutation.mutate()}
            >
              Re-run
            </button>
          </div>

          <SectionCard
            title="System Readiness"
            subtitle="Machine-level checks shared across tools."
            className="mt-auto border-[#d7ead8] shadow-[0_0_0_1px_rgba(215,234,216,0.95),0_18px_42px_rgba(215,234,216,0.45)]"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_104px] items-center gap-2">
              <div className="text-sm leading-6 font-medium text-[#3c8a58]">
                <p>{setupAudit?.readyCount ?? 0} ready</p>
                <p>{setupAudit?.missingCount ?? 0} missing</p>
              </div>
              <button
                type="button"
                disabled={workspaceMissing || setupBootstrapMutation.isPending}
                className="inline-flex h-9 min-w-[104px] items-center justify-center rounded-full border border-[#9fc5ff] bg-[#7fb3ff] px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-white transition hover:bg-[#6ea8fb] disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => setupBootstrapMutation.mutate()}
              >
                Prepare
              </button>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {setupBlockingChecks.length > 0 ? (
                setupBlockingChecks.slice(0, 1).map((check) => (
                  <CheckRow
                    key={check.id}
                    label={check.label}
                    detail={check.detail}
                    tone={check.status === "action-required" ? "warning" : "ready"}
                  />
                ))
              ) : (
                <CheckRow
                  label="System ready"
                  detail="Shared machine checks are currently satisfied."
                  tone="ready"
                />
              )}
            </div>
          </SectionCard>

          <SectionCard
            title="Tool Preflight"
            subtitle="Selected runner prerequisites before install or run."
            className="border-[#d8deea] shadow-[0_0_0_1px_rgba(216,222,234,0.95),0_18px_42px_rgba(216,222,234,0.45)]"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_104px] items-center gap-2">
              <div className="text-sm leading-6 font-medium text-slate/80">
                <p>{toolPreflight?.readyCount ?? 0} ready</p>
                <p>{toolPreflight?.missingCount ?? 0} missing</p>
              </div>
              <button
                type="button"
                className="inline-flex h-9 min-w-[104px] items-center justify-center rounded-full border border-[#9fc5ff] bg-[#7fb3ff] px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-white transition hover:bg-[#6ea8fb]"
                onClick={() => toolPreflightQuery.refetch()}
              >
                Run
              </button>
            </div>
            <div className="mt-3 space-y-1.5">
              {toolPreflight ? (
                toolPreflight.checks.slice(0, 2).map((check) => (
                  <CheckRow
                    key={check.id}
                    label={check.label}
                    detail={check.detail}
                    compact
                    tone={
                      check.status === "ready"
                        ? "ready"
                        : check.status === "action-required"
                          ? "warning"
                          : "neutral"
                    }
                  />
                ))
              ) : (
                <CheckRow
                  label="Preflight unavailable"
                  detail="Run the check again to load selected tool prerequisites."
                  compact
                  tone="neutral"
                />
              )}
            </div>
          </SectionCard>
        </div>
      </Pane>

    </main>
  );
}
