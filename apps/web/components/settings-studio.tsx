"use client";

import { ProviderConfig } from "@qa-suite/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ReactNode, useEffect, useState } from "react";
import { api } from "../lib/api";

const providerDefaults: ProviderConfig[] = [
  {
    providerId: "openai",
    model: "gpt-5.5",
    endpoint: "https://api.openai.com/v1",
    keyAlias: "openai-default",
    configured: false
  },
  {
    providerId: "anthropic",
    model: "claude-sonnet-4-20250514",
    endpoint: "https://api.anthropic.com",
    keyAlias: "anthropic-default",
    configured: false
  },
  {
    providerId: "ollama",
    model: "llama3.1",
    endpoint: "http://localhost:11434/",
    keyAlias: "ollama-default",
    configured: false
  }
];

function mergeProviders(providers?: ProviderConfig[]) {
  const incoming = new Map((providers ?? []).map((provider) => [provider.providerId, provider]));
  return Object.fromEntries(
    providerDefaults.map((provider) => [
      provider.providerId,
      {
        ...provider,
        ...(incoming.get(provider.providerId) ?? {})
      }
    ])
  );
}

function SettingsCard({
  title,
  children,
  className
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`min-h-0 overflow-hidden rounded-[24px] border border-white/90 bg-white p-4 shadow-soft ${className ?? ""}`}
    >
      <h2 className="text-lg font-semibold text-slate">{title}</h2>
      <div className="mt-3 min-h-0">{children}</div>
    </section>
  );
}

export function SettingsStudio() {
  const queryClient = useQueryClient();
  const [workspaceInput, setWorkspaceInput] = useState("");
  const [providerState, setProviderState] = useState<Record<string, ProviderConfig>>(
    mergeProviders()
  );
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [providerModels, setProviderModels] = useState<Record<string, string[]>>({});
  const [flashMessage, setFlashMessage] = useState("");

  const workspaceQuery = useQuery({
    queryKey: ["workspace"],
    queryFn: api.getWorkspace
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: api.getSettings
  });

  useEffect(() => {
    if (workspaceQuery.data?.workspacePath) {
      setWorkspaceInput(workspaceQuery.data.workspacePath);
    }
  }, [workspaceQuery.data?.workspacePath]);

  useEffect(() => {
    if (settingsQuery.data) {
      setProviderState((current) => ({
        ...current,
        ...mergeProviders(settingsQuery.data)
      }));
    }
  }, [settingsQuery.data]);

  const workspaceMutation = useMutation({
    mutationFn: api.setWorkspace,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace"] });
      setFlashMessage("Workspace saved.");
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });
  const workspacePickerMutation = useMutation({
    mutationFn: api.pickWorkspace,
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["workspace"] });
      setWorkspaceInput(result.workspacePath);
      setFlashMessage("Workspace selected from Finder.");
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });

  const providerMutation = useMutation({
    mutationFn: (providerId: string) =>
      api.saveProvider(providerState[providerId]!, apiKeys[providerId]),
    onSuccess: (providers) => {
      queryClient.setQueryData(["settings"], providers);
      setProviderState((current) => ({
        ...current,
        ...mergeProviders(providers)
      }));
      queryClient.invalidateQueries({ queryKey: ["settings"] });
      setFlashMessage("Provider settings saved.");
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });
  const providerModelsMutation = useMutation({
    mutationFn: async (providerId: string) => {
      const response = await api.fetchProviderModels(
        providerState[providerId]!,
        apiKeys[providerId]
      );
      return { providerId, models: response.models };
    },
    onSuccess: ({ providerId, models }) => {
      setProviderModels((current) => ({ ...current, [providerId]: models }));
      setProviderState((current) => {
        const provider = current[providerId];
        if (!provider) {
          return current;
        }

        return {
          ...current,
          [providerId]: {
            ...provider,
            model: models.includes(provider.model) ? provider.model : models[0] ?? provider.model
          }
        };
      });
      setFlashMessage(
        models.length > 0
          ? `${providerId} models loaded from endpoint.`
          : `No models were returned by the ${providerId} endpoint.`
      );
    },
    onError: (error: Error) => setFlashMessage(error.message)
  });

  return (
    <main className="flex h-full min-h-0 flex-col overflow-hidden bg-[linear-gradient(180deg,#f6f8fc_0%,#eef2f8_100%)] p-4">
      <header className="mb-4 rounded-[26px] border border-[#d8e6f2] bg-white p-4 shadow-[0_0_0_1px_rgba(216,230,242,0.95),0_18px_42px_rgba(216,230,242,0.45)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-slate/48">
          Settings
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate">
          Environment & Provider Configuration
        </h1>
        <div className="mt-3 rounded-[18px] border border-[#d7ead8] bg-white px-4 py-2.5 text-sm text-slate/72 shadow-[0_0_0_1px_rgba(215,234,216,0.95),0_12px_28px_rgba(215,234,216,0.35)]">
          {flashMessage || ""}
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[0.78fr_1.22fr] gap-4">
        <SettingsCard
          title="Workspace"
          className="border-[#d8e6f2] shadow-[0_0_0_1px_rgba(216,230,242,0.95),0_18px_42px_rgba(216,230,242,0.45)]"
        >
          <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-4">
            <div>
              <label className="block space-y-2">
                <span className="text-sm font-medium text-slate">Workspace path</span>
                <input
                  className="w-full rounded-[20px] border border-white/80 bg-white/85 px-4 py-3 text-sm text-slate outline-none transition focus:border-[#b9d6ea] focus:bg-white"
                  value={workspaceInput}
                  readOnly
                  placeholder="/absolute/path/to/project"
                />
              </label>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  className="rounded-2xl border border-[#9fc5ff] bg-[#7fb3ff] px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-white transition hover:bg-[#6ea8fb] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={workspacePickerMutation.isPending}
                  onClick={() => workspacePickerMutation.mutate()}
                >
                  {workspacePickerMutation.isPending ? "Opening" : "Browse Folder"}
                </button>
                <button
                  className="rounded-2xl border border-[#c9dcff] bg-[#eef5ff] px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#3569b8] transition hover:bg-[#e0ecff] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!workspaceInput || workspaceMutation.isPending}
                  onClick={() => workspaceMutation.mutate(workspaceInput)}
                >
                  Save Workspace
                </button>
              </div>
            </div>

            <div className="min-h-0 rounded-[22px] border border-[#d7ead8] bg-white p-4 shadow-[0_0_0_1px_rgba(215,234,216,0.95),0_16px_34px_rgba(215,234,216,0.38)]">
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate/48">
                Recent workspaces
              </p>
              <div className="mt-3 grid content-start gap-2">
                {(workspaceQuery.data?.recentWorkspaces ?? []).map((workspace) => (
                  <button
                    key={workspace}
                    className="block w-full rounded-2xl border border-white/80 bg-white/88 px-3 py-2 text-left text-[10px] font-semibold tracking-[0.01em] text-slate/76 transition hover:border-[#b9d6ea] hover:bg-white"
                    onClick={() => setWorkspaceInput(workspace)}
                  >
                    {workspace}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </SettingsCard>

          <SettingsCard
          title="LLM Providers"
          className="border-[#f0dfc6] shadow-[0_0_0_1px_rgba(240,223,198,0.95),0_18px_42px_rgba(240,223,198,0.45)]"
        >
          <div className="grid h-full min-h-0 grid-cols-3 gap-3">
            {providerDefaults
              .map((provider) => providerState[provider.providerId] ?? provider)
              .map((provider) => (
              <div
                key={provider.providerId}
                className="flex min-h-0 flex-col rounded-[22px] border border-[#f0dfc6] bg-white p-4 shadow-[0_0_0_1px_rgba(240,223,198,0.85),0_14px_30px_rgba(240,223,198,0.28)]"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold capitalize text-slate">
                      {provider.providerId}
                    </h3>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] ${
                      provider.configured
                        ? "border border-[#9fc5ff] bg-[#7fb3ff] text-white"
                        : "border border-[#c9dcff] bg-[#eef5ff] text-[#3569b8]"
                    }`}
                  >
                    {provider.configured ? "Active" : "Inactive"}
                  </span>
                </div>

                <div className="grid gap-3">
                  <label className="block space-y-2">
                    <span className="text-[12px] font-medium text-slate">Model</span>
                    {(providerModels[provider.providerId] ?? []).length > 0 ? (
                      <select
                        className="w-full rounded-2xl border border-white/80 bg-white px-3 py-2.5 text-sm text-slate outline-none transition focus:border-[#f2c696]"
                        value={provider.model}
                        onChange={(event) =>
                          setProviderState((current) => ({
                            ...current,
                            [provider.providerId]: {
                              ...provider,
                              model: event.target.value
                            }
                          }))
                        }
                      >
                        {(providerModels[provider.providerId] ?? []).map((model) => (
                          <option key={model} value={model}>
                            {model}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="w-full rounded-2xl border border-white/80 bg-white px-3 py-2.5 text-sm text-slate outline-none transition focus:border-[#f2c696]"
                        value={provider.model}
                        onChange={(event) =>
                          setProviderState((current) => ({
                            ...current,
                            [provider.providerId]: {
                              ...provider,
                              model: event.target.value
                            }
                          }))
                        }
                      />
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-slate/56">
                        {(providerModels[provider.providerId] ?? []).length > 0
                          ? `${providerModels[provider.providerId]!.length} endpoint models available`
                          : "Load models from the provider endpoint"}
                      </p>
                      <button
                        type="button"
                        className="rounded-2xl border border-[#9fc5ff] bg-[#7fb3ff] px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-white transition hover:bg-[#6ea8fb] disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={
                          providerModelsMutation.isPending &&
                          providerModelsMutation.variables === provider.providerId
                        }
                        onClick={() => providerModelsMutation.mutate(provider.providerId)}
                      >
                        {providerModelsMutation.isPending &&
                        providerModelsMutation.variables === provider.providerId
                          ? "Loading"
                          : "Load Models"}
                      </button>
                    </div>
                  </label>

                  <label className="block space-y-2">
                    <span className="text-[12px] font-medium text-slate">Endpoint</span>
                    <input
                      className="w-full rounded-2xl border border-white/80 bg-white px-3 py-2.5 text-sm text-slate outline-none transition focus:border-[#f2c696]"
                      value={provider.endpoint ?? ""}
                      onChange={(event) =>
                        setProviderState((current) => ({
                          ...current,
                          [provider.providerId]: {
                            ...provider,
                            endpoint: event.target.value
                          }
                        }))
                      }
                    />
                  </label>

                  {provider.providerId === "ollama" ? (
                    <div className="rounded-2xl border border-[#d7ead8] bg-white px-3 py-3 text-[12px] text-[#2f7a46] shadow-[0_0_0_1px_rgba(215,234,216,0.85),0_10px_24px_rgba(215,234,216,0.26)]">
                      Local Ollama endpoints do not require an API key.
                    </div>
                  ) : (
                    <label className="block space-y-2">
                      <span className="text-[12px] font-medium text-slate">API key</span>
                      <input
                        type="password"
                        className="w-full rounded-2xl border border-white/80 bg-white px-3 py-2.5 text-sm text-slate outline-none transition focus:border-[#f2c696]"
                        value={apiKeys[provider.providerId] ?? ""}
                        onChange={(event) =>
                          setApiKeys((current) => ({
                            ...current,
                            [provider.providerId]: event.target.value
                          }))
                        }
                      />
                    </label>
                  )}
                </div>

                <div className="mt-auto flex flex-col gap-3 pt-3">
                  <label className="flex items-center gap-2 text-[12px] text-slate/68">
                    <input
                      type="checkbox"
                      checked={provider.configured}
                      onChange={(event) =>
                        setProviderState((current) => ({
                          ...current,
                          [provider.providerId]: {
                            ...provider,
                            configured: event.target.checked
                          }
                        }))
                      }
                    />
                    Mark provider as configured
                  </label>
                  <button
                    className="rounded-2xl border border-[#9fc5ff] bg-[#7fb3ff] px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-white transition hover:bg-[#6ea8fb]"
                    onClick={() => providerMutation.mutate(provider.providerId)}
                  >
                    Save {provider.providerId}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </SettingsCard>
      </div>
    </main>
  );
}
