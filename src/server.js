import { addUsage, codexIntervalMs, copilotIntervalMs, refreshCodexStatus, refreshCopilotUsage } from "./lib.js"

const id = "ai-usage"

async function server() {
  const timers = []

  const refresh = () => {
    refreshCopilotUsage().catch(() => {})
    refreshCodexStatus().catch(() => {})
  }

  refresh()
  timers.push(setInterval(() => refreshCopilotUsage().catch(() => {}), copilotIntervalMs))
  timers.push(setInterval(() => refreshCodexStatus().catch(() => {}), codexIntervalMs))

  return {
    dispose: async () => timers.forEach(clearInterval),
    event: async ({ event }) => {
      const info = event.properties?.info
      if (!info || info.role !== "assistant") return
      addUsage(info.id, info.providerID, info.cost, info.tokens)
      refreshCopilotUsage().catch(() => {})
    },
  }
}

export { id, server }
export default { id, server }
