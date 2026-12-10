import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"
import { modalTelemetry, setupTelemetry } from "./index"

const SRC = fileURLToPath(new URL("..", import.meta.url))
const WINDOWS = 57

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

// opening tag of each <b-modal>, up to the first > outside an attribute value
function modalTags(source) {
	const tags = []
	for (const match of source.matchAll(/<b-modal\b/g)) {
		let quoted = false
		let end = match.index
		while (end < source.length && (quoted || source[end] !== ">")) {
			if (source[end] === '"') quoted = !quoted
			end++
		}
		tags.push(source.slice(match.index, end + 1))
	}
	return tags
}

function readWindows() {
	const files = readdirSync(SRC, { recursive: true }).filter((file) => file.endsWith(".vue"))
	const problems = []
	const names = new Map()
	let tagCount = 0

	for (const file of files) {
		const source = readFileSync(join(SRC, file), "utf8")
		const keys = new Map(Array.from(source.matchAll(/^\s*(\w+): modalTelemetry\("([^"]*)"\),?$/gm), ([, key, name]) => [key, name]))
		const calls = source.match(/modalTelemetry\(/g)?.length ?? 0
		if (calls !== keys.size) problems.push(`${file}: modalTelemetry( outside a "key: modalTelemetry("name")" data entry`)

		const bound = new Set()
		for (const tag of modalTags(source)) {
			tagCount++
			const shown = tag.match(/@shown="(\w+)\.onShown"/)?.[1]
			const hide = tag.match(/@hide="(\w+)\.onHide"/)?.[1]
			if (!shown || shown !== hide || !keys.has(shown)) {
				problems.push(`${file}: a <b-modal> without @shown and @hide on one modalTelemetry key`)
			} else {
				bound.add(shown)
			}
		}

		for (const [key, name] of keys) {
			if (!bound.has(key)) problems.push(`${file}: ${key} is bound to no <b-modal>`)
			names.set(name, [...(names.get(name) ?? []), file])
		}
	}
	return { problems, names, tagCount }
}

async function activeSession() {
	const hooks = []
	const sdk = { beginPage: vi.fn(), endPage: vi.fn(), flush: vi.fn(), recordAction: vi.fn() }
	setupTelemetry({
		router: { afterEach: (hook) => hooks.push(hook) },
		collector: { endpoint: "http://localhost:4318/v1/traces" },
		window: {
			localStorage: { getItem: () => "token" },
			performance: { now: () => 0 },
			addEventListener: () => {},
		},
		crypto: { getRandomValues: (bytes) => bytes },
		random: () => 0,
		fetchSettings: async () => ({ enabled: true, sample_rate: 100 }),
		loadSdk: async () => ({ start: () => sdk }),
	})
	const dashboard = { path: "/dashboard", matched: [{ path: "/dashboard" }] }
	hooks.forEach((hook) => hook(dashboard, { path: "/", matched: [] }))
	await tick()
	return sdk
}

afterEach(() => {
	vi.restoreAllMocks()
})

describe("modal windows of the console", () => {
	const { problems, names, tagCount } = readWindows()

	it("binds every <b-modal> to a modalTelemetry key of its file", () => {
		expect(tagCount).toBeGreaterThan(0)
		expect(problems).toEqual([])
	})

	it("names each window once, in one file", () => {
		const shared = [...names].filter(([, files]) => files.length > 1)

		expect(shared).toEqual([])
		expect(names.size).toBe(WINDOWS)
	})

	it("sends every name as a modal_open and modal_cancel target", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
		const sdk = await activeSession()

		for (const name of names.keys()) {
			const { onShown, onHide } = modalTelemetry(name)
			onShown()
			onHide({ trigger: "cancel" })
		}

		expect(sdk.recordAction.mock.calls.map(([action]) => action)).toEqual(
			[...names.keys()].flatMap((target) => [
				{ type: "modal_open", result: "success", target },
				{ type: "modal_cancel", result: "success", target },
			])
		)
		expect(warn).not.toHaveBeenCalled()
	})
})
