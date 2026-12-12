import { readFile } from "node:fs/promises"
import { totalmem } from "node:os"
import { posix as path } from "node:path"

async function readText(file: string): Promise<string> {
  return readFile(file, "utf8").catch(() => "")
}

function limitFiles(root: string, group: string, file: string): string[] {
  const files = [path.join(root, file)]
  // A private cgroup namespace may expose the container at the mount root.
  for (let dir = path.resolve("/", group); dir !== "/"; dir = path.dirname(dir)) {
    files.push(path.join(root, dir, file))
  }
  return files
}

export async function getDockerMemoryGB(): Promise<number | null> {
  if (process.platform !== "linux") return null

  const groups = (await readText("/proc/self/cgroup")).split("\n")
  const v2 = groups.find((group) => group.startsWith("0::"))?.slice(3) ?? "/"
  const v1 = groups.map((group) => /^\d+:([^:]+):(.*)$/.exec(group))
    .find((group) => group?.[1].split(",").includes("memory"))?.[2] ?? "/"
  const limits = await Promise.all([
    ...limitFiles("/sys/fs/cgroup", v2, "memory.max"),
    ...limitFiles("/sys/fs/cgroup/memory", v1, "memory.limit_in_bytes"),
    "/sys/fs/cgroup/memory.limit_in_bytes",
  ].map(readText))
  // Ignoring large v1 unlimited sentinels by capping at the available Linux host/VM RAM.
  const bytes = limits.reduce((limit, content) => {
    const value = Number(content.trim())
    return Number.isFinite(value) && value > 0 ? Math.min(limit, value) : limit
  }, totalmem())
  return bytes > 0 ? Math.round(bytes / 2 ** 30 * 100) / 100 : null
}
