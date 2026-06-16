"use client";

import {
  HealingSuggestion,
  ProviderConfig,
  RunnerInputField
} from "@qa-suite/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { api, ToolWithInputs } from "../lib/api";

function Panel({
  title,
  children,
  className
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx("rounded-[28px] border border-white/70 bg-white/80 p-5 shadow-panel backdrop-blur", className)}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-[0.24em] text-forest/80">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

function Field({
  field,
  value,
  onChange
}: {
  field: RunnerInputField;
  value: string;
  onChange: (value: string) => void;
}) {
  if (field.type === "select") {
    return (
      <label className="block space-y-2">
        <span className="text-sm font-medium text-slate">{field.label}</span>
        <select
          className="w-full rounded-2xl border border-fog bg-sand/60 px-4 py-3 text-sm"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          {(field.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {field.warning ? <p className="text-xs text-ember">{field.warning}</p> : null}
      </label>
    );
  }

  return (
    <label className="block space-y-2">
      <span className="text-sm font-medium text-slate">{field.label}</span>
      <input
        className="w-full rounded-2xl border border-fog bg-sand/60 px-4 py-3 text-sm"
        placeholder={field.placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {field.description ? <p className="text-xs text-slate/70">{field.description}</p> : null}
      {field.warning ? <p className="text-xs text-ember">{field.warning}</p> : null}
    </label>
  );
}

export function Dashboard() {
  const queryClient = useQueryClient();
  const [workspaceInput, setWorkspaceInput] = useState("");
  const [selectedToolId, setSelectedToolId] = useState("playwright-web");
  const [runId, setRunId] = useState("");
  const [consoleLines, setConsoleLines] = useState("");
  const [inputState, setInputState] = useState<Record<string, string>>({});
  const [providerState, setProviderState] = useState<Record<string, ProviderConfig>>({});
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [selectedProviderId, setSelectedProviderId] = useState("openai");
  const [healing, setHealing] = useState<HealingSuggestion | null>(null);
  const [healingInstructions, setHealingInstructions] = useState("");
  const [flashMessage, setFlashMessage] = useState("");

  const toolsQuery = useQuery({
    queryKey: ["tools"],
    queryFn: api.getTools
  });
  const workspaceQuery = useQuery({
    queryKey: ["workspace"],
    queryFn: api.getWorkspace
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: api.getSettings
  });
  const runQuery = useQuery({
    queryKey: ["run", runId],
    queryFn: () => api.getRun(runId),
    enabled: Boolean(runId)
  });

  useEffect(() => {
    if (workspaceQuery.data?.workspacePath) {
      setWorkspaceInput(workspaceQuery.data.workspacePath);
    }
  }, [workspaceQuery.data?.workspacePath]);

  useEffect(() => {
    if (settingsQuery.data) {
      setProviderState(
        Object.fromEntries(settingsQuery.data.map((provider) => [provider.providerId, provider]))
      );
    }
  }, [settingsQuery.data]);

  const selectedTool = useMemo<ToolWithInputs | undefined>(
    () => toolsQuery.data?.find((tool) => tool.id === selectedToolId),
    [selectedToolId, toolsQuery.data]
  );

  useEffect(() => {
    if (!selectedTool) {
      return;
    }
    setInputState((current) => {
      const next = { ...current };
      for (const field of selectedTool.requiredInputs) {
        if (!(field.key in next)) {
          next[field.key] = field.defaultValue ?? "";
        }
      }
      return next;
    });
  }, [selectedTool]);

  useEffect(() => {
    if (!runId) {
      return;
    }

    const source = new EventSource(`${api.apiUrl}/runs/${runId}/stream`);
    source.onmessage = (event) => {
      const payload = JSON.parse(event.data) as {
        type: string;
        payload: { chunk?: string; report?: unknown; status?: string };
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

  const workspaceMutation = useMutation({
    mutationFn: api.setWorkspace,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace"] });
      setFlashMessage("Workspace saved.");
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });

  const providerMutation = useMutation({
    mutationFn: (providerId: string) =>
      api.saveProvider(providerState[providerId]!, apiKeys[providerId]),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["settings"] });
      setFlashMessage("Provider settings saved.");
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });

  const runMutation = useMutation({
    mutationFn: () =>
      api.startRun({
        toolId: selectedToolId,
        workspacePath: workspaceInput,
        inputs: inputState
      }),
    onSuccess: (result) => {
      setConsoleLines("");
      setHealing(null);
      setRunId(result.runId);
      setFlashMessage("Playwright run started.");
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });

  const healingMutation = useMutation({
    mutationFn: () =>
      api.generateHealing(
        runId,
        providerState[selectedProviderId]!,
        healingInstructions || undefined
      ),
    onSuccess: (result) => {
      setHealing(result);
      setFlashMessage("AI healing suggestion generated.");
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });

  const applyMutation = useMutation({
    mutationFn: () => api.applyHealing(healing!.id, runId),
    onSuccess: () => {
      setFlashMessage("Patch applied. Re-run the test to validate the fix.");
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });

  const rerunMutation = useMutation({
    mutationFn: () => api.rerun(runId),
    onSuccess: (result) => {
      setConsoleLines("");
      setHealing(null);
      setRunId(result.runId);
      setFlashMessage("Rerun started with the last validated configuration.");
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });

  const activeProvider = providerState[selectedProviderId];
  const activeRun = runQuery.data?.result;
  const report = runQuery.data?.report;
  const findings = report?.findings ?? [];

  return (
    <main className="mx-auto grid min-h-screen max-w-[1600px] grid-cols-1 gap-6 p-6 xl:grid-cols-[320px_1fr]">
      <aside className="space-y-6">
        <Panel title="Workspace">
          <div className="space-y-3">
            <input
              className="w-full rounded-2xl border border-fog bg-sand/60 px-4 py-3 text-sm"
              value={workspaceInput}
              onChange={(event) => setWorkspaceInput(event.target.value)}
              placeholder="/absolute/path/to/project"
            />
            <button
              className="w-full rounded-2xl bg-forest px-4 py-3 text-sm font-semibold text-white"
              onClick={() => workspaceMutation.mutate(workspaceInput)}
            >
              Save Workspace
            </button>
            <div className="space-y-2">
              <p className="text-xs uppercase tracking-[0.22em] text-slate/60">Recent</p>
              {(workspaceQuery.data?.recentWorkspaces ?? []).map((workspace) => (
                <button
                  key={workspace}
                  className="block w-full rounded-2xl border border-fog px-3 py-2 text-left text-xs text-slate/80"
                  onClick={() => setWorkspaceInput(workspace)}
                >
                  {workspace}
                </button>
              ))}
            </div>
          </div>
        </Panel>

        <Panel title="LLM Provider">
          <div className="space-y-4">
            <select
              className="w-full rounded-2xl border border-fog bg-sand/60 px-4 py-3 text-sm"
              value={selectedProviderId}
              onChange={(event) => setSelectedProviderId(event.target.value)}
            >
              {Object.values(providerState).map((provider) => (
                <option key={provider.providerId} value={provider.providerId}>
                  {provider.providerId}
                </option>
              ))}
            </select>
            {activeProvider ? (
              <>
                <input
                  className="w-full rounded-2xl border border-fog bg-sand/60 px-4 py-3 text-sm"
                  value={activeProvider.model}
                  onChange={(event) =>
                    setProviderState((current) => ({
                      ...current,
                      [selectedProviderId]: {
                        ...activeProvider,
                        model: event.target.value
                      }
                    }))
                  }
                  placeholder="Model"
                />
                <input
                  className="w-full rounded-2xl border border-fog bg-sand/60 px-4 py-3 text-sm"
                  value={activeProvider.endpoint ?? ""}
                  onChange={(event) =>
                    setProviderState((current) => ({
                      ...current,
                      [selectedProviderId]: {
                        ...activeProvider,
                        endpoint: event.target.value
                      }
                    }))
                  }
                  placeholder="Endpoint"
                />
                <input
                  className="w-full rounded-2xl border border-fog bg-sand/60 px-4 py-3 text-sm"
                  type="password"
                  value={apiKeys[selectedProviderId] ?? ""}
                  onChange={(event) =>
                    setApiKeys((current) => ({
                      ...current,
                      [selectedProviderId]: event.target.value
                    }))
                  }
                  placeholder="API key"
                />
                <label className="flex items-center gap-2 text-xs text-slate/70">
                  <input
                    type="checkbox"
                    checked={activeProvider.configured}
                    onChange={(event) =>
                      setProviderState((current) => ({
                        ...current,
                        [selectedProviderId]: {
                          ...activeProvider,
                          configured: event.target.checked
                        }
                      }))
                    }
                  />
                  Mark provider as configured
                </label>
                <button
                  className="w-full rounded-2xl bg-ember px-4 py-3 text-sm font-semibold text-white"
                  onClick={() => providerMutation.mutate(selectedProviderId)}
                >
                  Save Provider Settings
                </button>
              </>
            ) : null}
          </div>
        </Panel>
      </aside>

      <section className="space-y-6">
        <header className="rounded-[30px] border border-white/70 bg-slate p-6 text-white shadow-panel">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.24em] text-white/60">
                Unified QA Cockpit
              </p>
              <h1 className="mt-2 text-3xl font-semibold">Phase 1 Test Bench & Self-Healing Suite</h1>
            </div>
            <div className="max-w-xl rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/80">
              {flashMessage ||
                "Playwright is live. Upcoming tools stay visible so the plugin surface is clear from the start."}
            </div>
          </div>
        </header>

        <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
          <Panel title="Tools">
            <div className="space-y-3">
              {(toolsQuery.data ?? []).map((tool) => (
                <button
                  key={tool.id}
                  className={clsx(
                    "w-full rounded-[24px] border p-4 text-left transition",
                    selectedToolId === tool.id
                      ? "border-forest bg-forest text-white"
                      : "border-fog bg-sand/50 text-slate",
                    tool.status === "coming-soon" && "opacity-65"
                  )}
                  onClick={() => setSelectedToolId(tool.id)}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold">{tool.label}</h3>
                    <span className="rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.18em]">
                      {tool.status === "available" ? "Active" : "Coming Soon"}
                    </span>
                  </div>
                  <p className="mt-2 text-sm opacity-90">{tool.description}</p>
                  <div className="mt-3 space-y-2 text-xs">
                    {tool.limitations.map((limitation) => (
                      <p key={limitation} className="rounded-2xl bg-white/10 px-3 py-2">
                        Warning: {limitation}
                      </p>
                    ))}
                  </div>
                </button>
              ))}
            </div>
          </Panel>

          <Panel title="Runner Configuration">
            {selectedTool ? (
              <div className="space-y-5">
                <div className="rounded-3xl border border-ember/20 bg-ember/10 p-4 text-sm text-slate">
                  <p className="font-semibold text-ember">Explicit runner constraints</p>
                  <ul className="mt-2 space-y-2 text-sm">
                    {selectedTool.limitations.map((limitation) => (
                      <li key={limitation}>{limitation}</li>
                    ))}
                  </ul>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  {selectedTool.requiredInputs.map((field) => (
                    <Field
                      key={field.key}
                      field={field}
                      value={inputState[field.key] ?? ""}
                      onChange={(value) =>
                        setInputState((current) => ({ ...current, [field.key]: value }))
                      }
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    className="rounded-2xl bg-forest px-5 py-3 text-sm font-semibold text-white"
                    disabled={selectedTool.status !== "available"}
                    onClick={() => runMutation.mutate()}
                  >
                    Run Test
                  </button>
                  <button
                    className="rounded-2xl border border-forest px-5 py-3 text-sm font-semibold text-forest"
                    disabled={!runId}
                    onClick={() => rerunMutation.mutate()}
                  >
                    Re-run Test
                  </button>
                </div>
              </div>
            ) : null}
          </Panel>
        </div>

        <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <Panel title="Console Stream">
            <div className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="rounded-2xl bg-sand/70 p-3 text-sm">
                  <p className="text-xs uppercase tracking-[0.18em] text-slate/60">Status</p>
                  <p className="mt-1 font-semibold">{activeRun?.status ?? "Idle"}</p>
                </div>
                <div className="rounded-2xl bg-sand/70 p-3 text-sm">
                  <p className="text-xs uppercase tracking-[0.18em] text-slate/60">Run ID</p>
                  <p className="mt-1 font-semibold">{runId || "Not started"}</p>
                </div>
                <div className="rounded-2xl bg-sand/70 p-3 text-sm">
                  <p className="text-xs uppercase tracking-[0.18em] text-slate/60">Failures</p>
                  <p className="mt-1 font-semibold">{report?.summary.failed ?? 0}</p>
                </div>
                <div className="rounded-2xl bg-sand/70 p-3 text-sm">
                  <p className="text-xs uppercase tracking-[0.18em] text-slate/60">Artifacts</p>
                  <p className="mt-1 font-semibold">{activeRun?.artifacts.length ?? 0}</p>
                </div>
              </div>
              <div className="h-[340px] overflow-auto rounded-[26px] bg-slate p-4 text-sm text-white">
                <pre>{consoleLines || runQuery.data?.rawLogs || "Run output will stream here."}</pre>
              </div>
              <div className="rounded-2xl border border-fog bg-sand/50 p-4 text-sm">
                <p className="font-semibold text-slate">Localized failure summary</p>
                {findings.length ? (
                  <div className="mt-3 space-y-3">
                    {findings.map((finding) => (
                      <div key={finding.id} className="rounded-2xl border border-fog p-3">
                        <p className="font-medium">{finding.title}</p>
                        <p className="mt-1 text-xs text-ember">{finding.errorMessage}</p>
                        <p className="mt-2 text-xs text-slate/70">
                          Touched files: {finding.sourceFiles.join(", ") || "No source files inferred"}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-slate/70">
                    Failed findings will appear here after Playwright parsing completes.
                  </p>
                )}
              </div>
            </div>
          </Panel>

          <Panel title="AI Suggested Fix">
            <div className="space-y-4">
              <textarea
                className="min-h-24 w-full rounded-3xl border border-fog bg-sand/60 px-4 py-3 text-sm"
                placeholder="Optional instructions for the healing agent"
                value={healingInstructions}
                onChange={(event) => setHealingInstructions(event.target.value)}
              />
              <div className="flex flex-wrap gap-3">
                <button
                  className="rounded-2xl bg-ember px-5 py-3 text-sm font-semibold text-white"
                  disabled={!runId || !activeProvider?.configured}
                  onClick={() => healingMutation.mutate()}
                >
                  Generate Healing Suggestion
                </button>
                <button
                  className="rounded-2xl border border-ember px-5 py-3 text-sm font-semibold text-ember"
                  disabled={!healing}
                  onClick={() => applyMutation.mutate()}
                >
                  Apply Approved Patch
                </button>
              </div>
              <div className="rounded-3xl border border-ember/20 bg-ember/10 p-4 text-sm">
                <p className="font-semibold text-ember">Safe apply policy</p>
                <p className="mt-2 text-slate">
                  Patches are never auto-applied. The backend rejects binary edits, path-escaping,
                  and changes outside the selected workspace.
                </p>
              </div>
              {healing ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-fog bg-sand/50 p-4 text-sm">
                    <p className="font-semibold text-slate">Diagnosis</p>
                    <p className="mt-2">{healing.diagnosis}</p>
                    <p className="mt-3 text-xs text-slate/70">
                      Confidence: {Math.round(healing.confidence * 100)}%
                    </p>
                    <p className="mt-3 text-xs text-slate/70">
                      Files: {healing.touchedFiles.join(", ") || "None provided"}
                    </p>
                  </div>
                  <div className="h-[320px] overflow-auto rounded-[26px] bg-slate p-4 text-sm text-white">
                    <pre>{healing.unifiedDiff}</pre>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-fog p-6 text-sm text-slate/70">
                  Error logs stay on the left, and the AI patch preview appears here after a failed
                  run and an approved provider configuration.
                </div>
              )}
            </div>
          </Panel>
        </div>
      </section>
    </main>
  );
}
