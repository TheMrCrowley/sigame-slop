import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

function readEnvFile(root: string) {
  try {
    return parseEnv(readFileSync(resolve(root, ".env"), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

export function readConfig(root: string, env: NodeJS.ProcessEnv = process.env) {
  const file: NodeJS.ProcessEnv = readEnvFile(root);
  const value = (key: string) => (env[key] ?? file[key])?.trim();
  // Existing environment paths are relative to the caller's working directory.
  function directory(key: string, fallback: string) {
    const path = value(key);
    if (!path) return resolve(root, fallback);
    return env[key] === undefined ? resolve(root, path) : resolve(path);
  }

  const port = value("PORT") || "3210";
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
    throw Error("PORT должен быть целым числом от 1 до 65535");
  const lan = value("QUIZ_LIBRARY_LAN") || "0";
  if (lan !== "0" && lan !== "1")
    throw Error("QUIZ_LIBRARY_LAN должен быть 0 или 1");

  return {
    port: Number(port),
    dataDir: directory("QUIZ_DATA", "data"),
    libraryDir: directory("QUIZ_LIBRARY", "../паки"),
    libraryLan: lan === "1",
  };
}
