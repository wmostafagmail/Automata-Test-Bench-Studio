import { applyPatch } from "diff";
import parseDiff from "parse-diff";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { HealingOrchestrator } from "./healing-orchestrator.js";

function splitUnifiedDiff(diffText: string) {
  const sections = diffText
    .split(/^diff --git /m)
    .map((section, index) => (index === 0 ? section : `diff --git ${section}`))
    .filter((section) => section.trim());

  if (sections.length > 0) {
    return sections;
  }

  return diffText
    .split(/^--- /m)
    .map((section, index) => (index === 0 ? section : `--- ${section}`))
    .filter((section) => section.trim());
}

export class PatchService {
  constructor(private readonly healingOrchestrator: HealingOrchestrator) {}

  async applySuggestion(healingId: string, workspacePath: string) {
    const suggestion = this.healingOrchestrator.getSuggestion(healingId);
    if (!suggestion) {
      throw new Error("Healing suggestion not found.");
    }

    const files = parseDiff(suggestion.unifiedDiff);
    if (files.length === 0) {
      throw new Error("Unified diff did not contain any file changes.");
    }

    const rollback: Record<string, string> = {};
    const patchSections = splitUnifiedDiff(suggestion.unifiedDiff);

    for (const file of files) {
      if (!file.to) {
        throw new Error("Patch must target a concrete file path.");
      }
      const relativePath = file.to.replace(/^b\//, "").replace(/^a\//, "");
      const absolutePath = path.resolve(workspacePath, relativePath);
      if (!absolutePath.startsWith(path.resolve(workspacePath))) {
        throw new Error("Patch attempted to write outside the selected workspace.");
      }
    }

    for (const section of patchSections) {
      const parsed = parseDiff(section)[0];
      if (!parsed?.to) {
        continue;
      }
      const relativePath = parsed.to.replace(/^b\//, "").replace(/^a\//, "");
      const absolutePath = path.resolve(workspacePath, relativePath);
      const existing = await readFile(absolutePath, "utf8");
      rollback[relativePath] = existing;
      const updated = applyPatch(existing, section);
      if (updated === false) {
        throw new Error(`Patch could not be applied cleanly to ${relativePath}.`);
      }
      await writeFile(absolutePath, updated, "utf8");
    }

    await this.healingOrchestrator.markApplied(healingId, JSON.stringify(rollback));

    return {
      changedFiles: Object.keys(rollback),
      rollback
    };
  }
}

