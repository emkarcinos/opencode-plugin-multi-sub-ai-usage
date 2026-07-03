import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"

export const codexIntervalMs = Number(process.env.OPENCODE_AI_USAGE_CODEX_INTERVAL_MS || 300_000)
export const copilotIntervalMs = Number(process.env.OPENCODE_AI_USAGE_COPILOT_INTERVAL_MS || 30_000)

const configDir = path.join(os.homedir(), ".config", "opencode")
const statePath = process.env.OPENCODE_AI_USAGE_STATE || path.join(configDir, "ai-usage.json")
const dbPath = process.env.OPENCODE_DB || path.join(os.homedir(), ".local", "share", "opencode", "opencode.db")

const codexStatusScript = `
set timeout 2
spawn codex --no-alt-screen
after 5000
send "/status\\r"
after 5000
send "/quit\\r"
after 1000
send "\\003"
expect eof
`

function month() {
  return new Date().toISOString().slice(0, 7)
}

function emptyState() {
  return {
    month: month(),
    updated: null,
    providers: {
      copilot: { cost: 0, input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, calls: 0 },
      codex: { note: "waiting for background /status refresh" },
    },
    messages: {},
  }
}

export function readState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"))
    delete parsed.providers?.claude
    delete parsed.providers?.openai
    if (parsed.messages) {
      parsed.messages = Object.fromEntries(Object.entries(parsed.messages).filter(([, message]) => message?.provider === "copilot"))
    }
    if (parsed.month === month()) return parsed
  } catch {}
  return emptyState()
}

function writeState(state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true })
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`)
}

export function addUsage(messageID, provider, _cost, tokens = {}) {
  if (provider !== "github-copilot" && provider !== "copilot") return

  const state = readState()
  state.messages ||= {}
  if (state.messages[messageID]) return
  state.messages[messageID] = { provider: "copilot", at: new Date().toISOString() }

  const current = state.providers.copilot || { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }
  current.input = Number(current.input || 0) + Number(tokens.input || 0)
  current.output = Number(current.output || 0) + Number(tokens.output || 0)
  current.reasoning = Number(current.reasoning || 0) + Number(tokens.reasoning || 0)
  current.cacheRead = Number(current.cacheRead || 0) + Number(tokens.cache?.read || 0)
  current.cacheWrite = Number(current.cacheWrite || 0) + Number(tokens.cache?.write || 0)
  current.calls = Number(current.calls || 0) + 1
  state.providers.copilot = current
  state.updated = new Date().toISOString()
  writeState(state)
}

function stripAnsi(value) {
  return value
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[()][A-Za-z0-9]/g, "")
    .replace(/[\u2800-\u28ff]/g, "")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function parseCodexStatus(raw) {
  const text = stripAnsi(raw)
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean)
  const usageLines = lines
    .map((line) => line.replace(/[│╭╮╰╯─]/g, "").trim())
    .filter((line) => /^(5h|weekly) limit:/i.test(line))
  const limits = {}

  for (const line of usageLines) {
    const match = line.match(/^(5h|weekly) limit:\s*\[[^\]]*\]\s*(\d+(?:\.\d+)?)% left \(resets (.+)\)$/i)
    if (!match) continue
    const key = match[1].toLowerCase() === "weekly" ? "weekly" : "5h"
    limits[key] = {
      leftPercent: Number(match[2]),
      resets: match[3],
      text: line,
    }
  }

  return {
    refreshed: new Date().toISOString(),
    summary: usageLines.join(" | ") || lines.slice(0, 4).join(" | "),
    limits,
    raw: text.slice(0, 4000),
  }
}

function run(command, args, timeout = 20_000) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    const timer = setTimeout(() => child.kill("SIGTERM"), timeout)

    child.stdout.on("data", (chunk) => { stdout += chunk })
    child.stderr.on("data", (chunk) => { stderr += chunk })
    child.on("error", (error) => {
      clearTimeout(timer)
      resolve({ ok: false, output: error.message })
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({ ok: code === 0, output: stripAnsi(`${stdout}\n${stderr}`.trim()), code })
    })
  })
}

export async function refreshCodexStatus() {
  const result = await run("expect", ["-c", codexStatusScript], 30_000)
  const parsed = parseCodexStatus(result.output)
  const state = readState()
  const hasStatus = Boolean(parsed.limits["5h"] || parsed.limits.weekly)

  if (!hasStatus) {
    state.providers.codex = {
      ...state.providers.codex,
      ok: false,
      refreshed: new Date().toISOString(),
      error: "Codex /status output not detected",
      raw: result.output.slice(0, 4000),
    }
    state.updated = new Date().toISOString()
    writeState(state)
    return
  }

  state.providers.codex = {
    ...state.providers.codex,
    ...parsed,
    ok: result.ok,
    error: result.ok ? undefined : `expect exited ${result.code ?? "unknown"}`,
  }
  state.updated = new Date().toISOString()
  writeState(state)
}

export async function refreshCopilotUsage() {
  const monthStartMs = Date.parse(`${month()}-01T00:00:00.000Z`)
  const sql = `select json_extract(data,'$.cost'), json_extract(data,'$.tokens.input'), json_extract(data,'$.tokens.output'), json_extract(data,'$.tokens.reasoning'), json_extract(data,'$.tokens.cache.read'), json_extract(data,'$.tokens.cache.write') from message where time_created >= ${monthStartMs} and json_extract(data,'$.role') = 'assistant' and json_extract(data,'$.providerID') in ('github-copilot','copilot');`
  const result = await run("sqlite3", [dbPath, sql], 10_000)
  if (!result.ok) return

  const totals = { cost: 0, input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }
  for (const line of result.output.split("\n")) {
    if (!line.trim()) continue
    const [cost, input, output, reasoning, cacheRead, cacheWrite] = line.split("|")
    totals.cost += Number(cost || 0)
    totals.input += Number(input || 0)
    totals.output += Number(output || 0)
    totals.reasoning += Number(reasoning || 0)
    totals.cacheRead += Number(cacheRead || 0)
    totals.cacheWrite += Number(cacheWrite || 0)
    totals.calls += 1
  }

  const state = readState()
  state.providers.copilot = {
    ...totals,
    cost: Number(totals.cost.toFixed(6)),
    refreshed: new Date().toISOString(),
  }
  state.updated = new Date().toISOString()
  writeState(state)
}
