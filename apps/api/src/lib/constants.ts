import path from "node:path";

export const appRoot = path.resolve(process.cwd(), "..", "..");
export const dataDir = path.join(appRoot, "data");
export const sqlitePath = path.join(dataDir, "qa-suite.sqlite");
export const artifactRoot = path.join(dataDir, "artifacts");
