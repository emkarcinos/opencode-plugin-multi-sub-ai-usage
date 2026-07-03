import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement, insert, setProp } from "@opentui/solid"

const id = "ai-usage.tui"
const statePath = process.env.OPENCODE_AI_USAGE_STATE || join(process.env.HOME || ".", ".config", "opencode", "ai-usage.json")

function readState() {
  try {
    return JSON.parse(readFileSync(statePath, "utf8"))
  } catch {
    return { providers: {} }
  }
}

function usageLines() {
  const state = readState()
  const copilot = state.providers?.copilot || {}
  const codex = state.providers?.codex || {}
  const codexLimits = codex.limits || {}
  const monthlyCost = Number(copilot.cost || 0).toFixed(2)
  const weekly = codexLimits.weekly?.leftPercent ?? "?"
  const fiveHour = codexLimits["5h"]?.leftPercent ?? "?"

  return [
    "Copilot:",
    `  m: $${monthlyCost}`,
    "ChatGPT:",
    `  w: ${weekly}% 5h: ${fiveHour}%`,
  ]
}

function textNode(value, color) {
  const node = createElement("text")
  if (color) setProp(node, "fg", color)
  insert(node, value)
  return node
}

function boxNode(...children) {
  const node = createElement("box")
  setProp(node, "flexDirection", "column")
  setProp(node, "paddingTop", 1)
  for (const child of children) insert(node, child)
  return node
}

function SidebarUsage(props) {
  return boxNode(...usageLines().map((line, index) => textNode(line, index % 2 === 0 ? props.theme.text : props.theme.textMuted)))
}

const tui = async (api) => {
  const timers = []
  api.slots.register({
    id,
    order: 95,
    slots: {
      sidebar_content: (ctx) => SidebarUsage({ theme: ctx.theme.current }),
    },
  })
  timers.push(setInterval(() => api.renderer?.requestRender?.(), 30_000))
  api.lifecycle.onDispose(() => timers.forEach(clearInterval))
}

export default { id, tui }
