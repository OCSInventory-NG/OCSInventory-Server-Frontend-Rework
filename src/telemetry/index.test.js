import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { installTelemetry, modalTelemetry, readCollector, setupTelemetry, trackAction } from "./index"

const ENDPOINT = "http://localhost:4318/v1/traces"
const COLLECTOR = { endpoint: ENDPOINT, instance: "dev" }
const ON = { enabled: true, sample_rate: 100 }

const START = { path: "/", fullPath: "/", matched: [], params: {}, query: {} }
const LOGIN = page("/login", "/login", "Login")
const DASHBOARD = page("/dashboard")
const ASSETS = page("/inventory/assets")
const ASSETS_PAGE_2 = { ...ASSETS, fullPath: "/inventory/assets?page=2", query: { page: "2" } }
const ASSET_42 = {
	...page("/inventory/asset/42", "/inventory/:type/:id", "Detail"),
	params: { type: "asset", id: "42" },
}

function page(path, template = path, name = undefined) {
	return { path, name, fullPath: path, matched: [{ path: template }], params: {}, query: {} }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function deferred() {
	let resolve
	const promise = new Promise((done) => (resolve = done))
	return { promise, resolve }
}

function createTab({ settings = ON, draw = 0, token = "token", loadSdk } = {}) {
	const hooks = []
	const listeners = {}
	const clock = { time: 0 }
	const storage = { token }
	const sdk = { beginPage: vi.fn(), endPage: vi.fn(), flush: vi.fn(), recordAction: vi.fn() }
	const otel = { start: vi.fn(() => sdk) }
	const deps = {
		router: { afterEach: (hook) => hooks.push(hook) },
		collector: COLLECTOR,
		window: {
			localStorage: { getItem: (key) => (key === "token_authentication" ? storage.token : null) },
			performance: { now: () => clock.time },
			addEventListener: (type, listener) => (listeners[type] = listener),
		},
		crypto: { getRandomValues: (bytes) => bytes.map((_, i) => i * 17) },
		random: vi.fn(() => draw),
		fetchSettings: vi.fn(typeof settings === "function" ? settings : async () => settings),
		loadSdk: loadSdk ?? vi.fn(async () => otel),
	}
	setupTelemetry(deps)

	let location = START
	async function navigate(to, { at = clock.time, failure } = {}) {
		clock.time = at
		const from = location
		if (!failure) location = to
		hooks.forEach((hook) => hook(to, from, failure))
		await tick()
	}

	return { deps, sdk, otel, storage, listeners, clock, navigate }
}

let warn
let error

beforeEach(() => {
	warn = vi.spyOn(console, "warn").mockImplementation(() => {})
	error = vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllGlobals()
	vi.unstubAllEnvs()
})

describe("readCollector", () => {
	it.each([
		["no TELEMETRY block", {}],
		["a null block", { TELEMETRY: null }],
		["no endpoint", { TELEMETRY: { instance: "dev" } }],
		["an endpoint that is not a string", { TELEMETRY: { endpoint: 4318 } }],
		["a relative endpoint", { TELEMETRY: { endpoint: "/v1/traces" } }],
		["an endpoint without scheme", { TELEMETRY: { endpoint: "localhost:4318/v1/traces" } }],
		["an ftp endpoint", { TELEMETRY: { endpoint: "ftp://localhost/v1/traces" } }],
	])("is null with %s", (_, config) => {
		expect(readCollector(config)).toBeNull()
	})

	it("accepts http and https endpoints and ignores enabled and sampleRate", () => {
		const block = { endpoint: "https://otel.example.org/v1/traces", instance: "paris", enabled: false, sampleRate: 0 }

		expect(readCollector({ TELEMETRY: block })).toEqual({ endpoint: block.endpoint, instance: "paris" })
		expect(readCollector({ TELEMETRY: { endpoint: ENDPOINT } })).toEqual({ endpoint: ENDPOINT, instance: undefined })
	})

	it.each([["x".repeat(65)], [""], [42], [{ name: "dev" }]])("leaves out the instance %j", (instance) => {
		expect(readCollector({ TELEMETRY: { endpoint: ENDPOINT, instance } }).instance).toBeUndefined()
	})
})

describe("installTelemetry", () => {
	it("does nothing without a collector", () => {
		const router = { afterEach: vi.fn() }
		const api = { http: { get: vi.fn() } }

		installTelemetry({ router, api, config: { BACKEND_API_ROUTE: "http://127.0.0.1/" } })

		expect(router.afterEach).not.toHaveBeenCalled()
		expect(error).not.toHaveBeenCalled()
	})

	it("never throws", () => {
		expect(() => installTelemetry({ router: null, api: null, config: { TELEMETRY: { endpoint: ENDPOINT } } })).not.toThrow()
		expect(error).toHaveBeenCalledWith("Telemetry:", expect.any(Error))
	})

	it("reads the settings through the API client once logged in", async () => {
		const hooks = []
		const api = { http: { get: vi.fn(async () => ({ data: { enabled: false, sample_rate: 0 } })) } }
		vi.stubGlobal("window", {
			crypto: globalThis.crypto,
			localStorage: { getItem: () => "token" },
			performance: { now: () => 0 },
			addEventListener: vi.fn(),
		})

		installTelemetry({ router: { afterEach: (hook) => hooks.push(hook) }, api, config: { TELEMETRY: { endpoint: ENDPOINT } } })
		hooks.forEach((hook) => hook(DASHBOARD, START))
		await tick()

		expect(api.http.get).toHaveBeenCalledExactlyOnceWith("config/telemetry-settings/")
		expect(window.addEventListener).toHaveBeenCalledWith("pagehide", expect.any(Function))
		expect(warn).toHaveBeenCalledOnce()
	})
})

describe("waiting for login", () => {
	it("reads nothing without a token or on the login page", async () => {
		const tab = createTab({ token: null })

		await tab.navigate(DASHBOARD)
		tab.storage.token = "token"
		await tab.navigate(LOGIN)

		expect(tab.deps.fetchSettings).not.toHaveBeenCalled()
	})

	it("ignores failed navigations", async () => {
		const tab = createTab()

		await tab.navigate(DASHBOARD, { failure: new Error("aborted") })

		expect(tab.deps.fetchSettings).not.toHaveBeenCalled()
	})

	it("starts when a token appears on the same page and keeps the page start", async () => {
		const tab = createTab({ token: null })

		await tab.navigate(DASHBOARD, { at: 5 })
		tab.storage.token = "token"
		await tab.navigate(DASHBOARD, { at: 9 })

		expect(tab.sdk.beginPage).toHaveBeenCalledExactlyOnceWith("/dashboard", 5)
	})

	it("reads the settings once and starts the module with a new session", async () => {
		const tab = createTab()

		await tab.navigate(DASHBOARD, { at: 3 })
		await tab.navigate(ASSETS, { at: 8 })

		expect(tab.deps.fetchSettings).toHaveBeenCalledOnce()
		expect(tab.deps.random).toHaveBeenCalledOnce()
		expect(tab.otel.start).toHaveBeenCalledExactlyOnceWith({
			endpoint: ENDPOINT,
			instance: "dev",
			sessionId: "00112233445566778899aabbccddeeff",
		})
		expect(tab.sdk.beginPage.mock.calls).toEqual([
			["/dashboard", 3],
			["/inventory/assets", 8],
		])
		expect(warn).not.toHaveBeenCalled()
	})

	it("waits for login again after a 401", async () => {
		let reads = 0
		const tab = createTab({
			settings: async () => {
				if (reads++ === 0) throw { response: { status: 401 } }
				return ON
			},
		})

		await tab.navigate(DASHBOARD)
		expect(tab.deps.loadSdk).not.toHaveBeenCalled()

		await tab.navigate(LOGIN)
		await tab.navigate(DASHBOARD, { at: 20 })

		expect(tab.deps.fetchSettings).toHaveBeenCalledTimes(2)
		expect(tab.sdk.beginPage).toHaveBeenCalledExactlyOnceWith("/dashboard", 20)
		expect(warn).not.toHaveBeenCalled()
	})
})

describe("sampling", () => {
	it.each([
		[0, 0, false],
		[100, 0.9999, true],
		[50, 0.4999, true],
		[50, 0.5, false],
	])("at rate %i a draw of %f emits: %s", async (rate, draw, emits) => {
		const tab = createTab({ settings: { enabled: true, sample_rate: rate }, draw })

		await tab.navigate(DASHBOARD)
		await tab.navigate(ASSETS)
		await tab.navigate(ASSET_42)

		expect(tab.deps.random).toHaveBeenCalledOnce()
		expect(tab.deps.loadSdk).toHaveBeenCalledTimes(emits ? 1 : 0)
		expect(tab.sdk.beginPage).toHaveBeenCalledTimes(emits ? 3 : 0)
		expect(warn).not.toHaveBeenCalled()
	})
})

describe("off for this load", () => {
	it.each([
		["a network error", () => Promise.reject(new Error("Network Error"))],
		["a server error", () => Promise.reject({ response: { status: 500 } })],
		["an empty body", null],
		["a text body", "ok"],
		["a string switch", { enabled: "true", sample_rate: 50 }],
		["a string rate", { enabled: true, sample_rate: "50" }],
		["a rate above 100", { enabled: true, sample_rate: 150 }],
		["a negative rate", { enabled: true, sample_rate: -1 }],
		["a missing rate", { enabled: true }],
		["telemetry switched off", { enabled: false, sample_rate: 100 }],
	])("after %s", async (_, settings) => {
		const tab = createTab({ settings })

		await tab.navigate(DASHBOARD)
		await tab.navigate(ASSETS)
		await tab.navigate(LOGIN)
		await tab.navigate(DASHBOARD)

		expect(tab.deps.fetchSettings).toHaveBeenCalledOnce()
		expect(tab.deps.loadSdk).not.toHaveBeenCalled()
		expect(warn).toHaveBeenCalledOnce()
		expect(warn.mock.calls[0][0]).toMatch(/^Telemetry: /)
	})

	it("when the module cannot be loaded", async () => {
		const loadSdk = vi.fn(() => Promise.reject(new Error("Failed to fetch dynamically imported module")))
		const tab = createTab({ loadSdk })

		await tab.navigate(DASHBOARD)
		await tab.navigate(ASSETS)

		expect(loadSdk).toHaveBeenCalledOnce()
		expect(warn).toHaveBeenCalledOnce()
		expect(warn.mock.calls[0][0]).toMatch(/^Telemetry: /)
	})
})

describe("page views", () => {
	it("opens one per new path, from route templates only", async () => {
		const tab = createTab()

		await tab.navigate(DASHBOARD, { at: 0 })
		await tab.navigate(ASSETS, { at: 10 })
		await tab.navigate(ASSETS_PAGE_2, { at: 20 })
		await tab.navigate(ASSET_42, { at: 30 })

		expect(tab.sdk.beginPage.mock.calls).toEqual([
			["/dashboard", 0],
			["/inventory/assets", 10],
			["/inventory/:type/:id", 30],
		])
		const sent = JSON.stringify([tab.otel.start.mock.calls, tab.sdk.beginPage.mock.calls])
		expect(sent).not.toMatch(/42|page=|asset\//)
	})

	it("ends the page on the login page and opens none", async () => {
		const tab = createTab()

		await tab.navigate(DASHBOARD, { at: 0 })
		await tab.navigate(LOGIN, { at: 15 })

		expect(tab.sdk.endPage).toHaveBeenCalledExactlyOnceWith(15)
		expect(tab.sdk.beginPage).toHaveBeenCalledOnce()

		await tab.navigate(DASHBOARD, { at: 40 })
		expect(tab.sdk.beginPage).toHaveBeenLastCalledWith("/dashboard", 40)
	})

	it("opens none for a page reached back after a 401", async () => {
		const tab = createTab()

		await tab.navigate(DASHBOARD, { at: 0 })
		await tab.navigate(ASSETS, { at: 10 })
		tab.storage.token = null
		await tab.navigate(LOGIN, { at: 20 })
		await tab.navigate(DASHBOARD, { at: 30 })

		expect(tab.sdk.beginPage.mock.calls).toEqual([
			["/dashboard", 0],
			["/inventory/assets", 10],
		])
		expect(tab.sdk.endPage).toHaveBeenLastCalledWith(30)
	})

	it("gives no span to a page left while loading", async () => {
		const settings = deferred()
		const tab = createTab({ settings: () => settings.promise })

		await tab.navigate(DASHBOARD, { at: 0 })
		await tab.navigate(ASSETS, { at: 5 })
		settings.resolve(ON)
		await tick()

		expect(tab.sdk.beginPage).toHaveBeenCalledExactlyOnceWith("/inventory/assets", 5)
	})

	it("gives no span to the login page reached while loading", async () => {
		const settings = deferred()
		const tab = createTab({ settings: () => settings.promise })

		await tab.navigate(DASHBOARD)
		await tab.navigate(LOGIN)
		settings.resolve(ON)
		await tick()

		expect(tab.otel.start).toHaveBeenCalledOnce()
		expect(tab.sdk.beginPage).not.toHaveBeenCalled()
	})

	it("ends the page and flushes on pagehide", async () => {
		const tab = createTab()

		await tab.navigate(DASHBOARD, { at: 0 })
		tab.clock.time = 50
		tab.listeners.pagehide()

		expect(tab.sdk.endPage).toHaveBeenCalledExactlyOnceWith(50)
		expect(tab.sdk.flush).toHaveBeenCalledOnce()
	})

	it("keeps errors inside the telemetry", async () => {
		const tab = createTab()
		await tab.navigate(DASHBOARD)
		tab.sdk.beginPage.mockImplementation(() => {
			throw new Error("broken")
		})
		tab.sdk.endPage.mockImplementation(() => {
			throw new Error("broken")
		})

		await tab.navigate(ASSETS)
		tab.listeners.pagehide()

		expect(error).toHaveBeenCalledTimes(2)
		expect(error).toHaveBeenCalledWith("Telemetry:", expect.any(Error))
	})
})

describe("actions", () => {
	it("records a valid one under the open page, with the page clock", async () => {
		const tab = createTab()
		await tab.navigate(ASSETS, { at: 0 })
		tab.clock.time = 12

		trackAction("search", { target: "datatable" })
		trackAction("export_csv", { target: "all", result: "error" })
		trackAction("detail_reload")

		expect(tab.sdk.recordAction.mock.calls).toEqual([
			[{ type: "search", result: "success", target: "datatable" }, 12],
			[{ type: "export_csv", result: "error", target: "all" }, 12],
			[{ type: "detail_reload", result: "success", target: undefined }, 12],
		])
		expect(warn).not.toHaveBeenCalled()
	})

	it("passes on nothing but the type, result and target", async () => {
		const tab = createTab()
		await tab.navigate(ASSETS)

		trackAction("search", { target: "datatable", search: "secret-test", id: 42 })

		expect(tab.sdk.recordAction).toHaveBeenCalledExactlyOnceWith(
			{ type: "search", result: "success", target: "datatable" },
			expect.any(Number)
		)
	})

	it("drops them before login, without loading the module", async () => {
		const tab = createTab({ token: null })
		await tab.navigate(DASHBOARD)

		trackAction("dashboard_customize")

		expect(tab.deps.loadSdk).not.toHaveBeenCalled()
		expect(tab.sdk.recordAction).not.toHaveBeenCalled()
	})

	it("drops them while the settings are read", async () => {
		const settings = deferred()
		const tab = createTab({ settings: () => settings.promise })
		await tab.navigate(DASHBOARD)

		trackAction("dashboard_customize")
		settings.resolve(ON)
		await tick()

		expect(tab.sdk.beginPage).toHaveBeenCalledOnce()
		expect(tab.sdk.recordAction).not.toHaveBeenCalled()
	})

	it.each([
		["switched off", { settings: { enabled: false, sample_rate: 100 } }],
		["not sampled", { settings: { enabled: true, sample_rate: 50 }, draw: 0.5 }],
	])("drops them when the session is %s, without loading the module", async (_, options) => {
		const tab = createTab(options)
		await tab.navigate(DASHBOARD)

		trackAction("dashboard_customize")

		expect(tab.deps.loadSdk).not.toHaveBeenCalled()
		expect(tab.sdk.recordAction).not.toHaveBeenCalled()
	})

	it("drops them on the login page", async () => {
		const tab = createTab()
		await tab.navigate(DASHBOARD)
		await tab.navigate(LOGIN)

		trackAction("dashboard_customize")
		expect(tab.sdk.recordAction).not.toHaveBeenCalled()

		await tab.navigate(DASHBOARD)
		trackAction("dashboard_customize")
		expect(tab.sdk.recordAction).toHaveBeenCalledOnce()
	})

	it.each([
		["an unknown type", "delete_all", {}],
		["an inherited key as type", "constructor", {}],
		["an unknown target", "search", { target: "x" }],
		["a search term as target", "search", { target: "secret-test" }],
		["a missing target", "export_csv", {}],
		["a target on a type that takes none", "detail_reload", { target: "rule" }],
		["a modal outside the contract", "modal_open", { target: "column_layout" }],
		["a bad result", "dashboard_save", { result: "maybe" }],
	])("drops %s with a warning", async (_, type, options) => {
		const tab = createTab()
		await tab.navigate(DASHBOARD)

		trackAction(type, options)

		expect(tab.sdk.recordAction).not.toHaveBeenCalled()
		expect(warn).toHaveBeenCalledOnce()
		expect(warn.mock.calls[0][0]).toMatch(/^Telemetry: /)
	})

	it("warns in development builds only", async () => {
		vi.stubEnv("DEV", false)
		const tab = createTab()
		await tab.navigate(DASHBOARD)

		trackAction("delete_all")

		expect(tab.sdk.recordAction).not.toHaveBeenCalled()
		expect(warn).not.toHaveBeenCalled()
	})

	it("never throws", async () => {
		const tab = createTab()
		await tab.navigate(DASHBOARD)
		tab.sdk.recordAction.mockImplementation(() => {
			throw new Error("broken")
		})

		expect(() => trackAction("dashboard_customize")).not.toThrow()
		expect(() => trackAction("search", null)).not.toThrow()
		expect(error).toHaveBeenCalledExactlyOnceWith("Telemetry:", expect.any(Error))
	})
})

describe("modalTelemetry", () => {
	it("counts an open and every user cancel", async () => {
		const tab = createTab()
		await tab.navigate(DASHBOARD)
		const { onShown, onHide } = modalTelemetry("rule")

		onShown({ trigger: null })
		for (const trigger of ["cancel", "close", "esc", "backdrop"]) onHide({ trigger })

		expect(tab.sdk.recordAction.mock.calls.map(([action]) => action)).toEqual([
			{ type: "modal_open", result: "success", target: "rule" },
			...Array(4).fill({ type: "modal_cancel", result: "success", target: "rule" }),
		])
	})

	it("ignores a hide by ok or by code", async () => {
		const tab = createTab()
		await tab.navigate(DASHBOARD)
		const { onHide } = modalTelemetry("rule")

		for (const event of [{ trigger: "ok" }, { trigger: "" }, { trigger: null }, undefined]) onHide(event)

		expect(tab.sdk.recordAction).not.toHaveBeenCalled()
		expect(error).not.toHaveBeenCalled()
	})

	it("drops a modal outside the contract", async () => {
		const tab = createTab()
		await tab.navigate(DASHBOARD)
		const { onShown, onHide } = modalTelemetry("column_layout")

		onShown()
		onHide({ trigger: "close" })

		expect(tab.sdk.recordAction).not.toHaveBeenCalled()
		expect(warn).toHaveBeenCalledTimes(2)
	})
})
