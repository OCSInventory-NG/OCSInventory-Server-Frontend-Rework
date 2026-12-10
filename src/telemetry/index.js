// Eager part of the console telemetry: never import @opentelemetry/* here, it lives in the lazy ./otel chunk
const SETTINGS_PATH = "config/telemetry-settings/"
const TOKEN_KEY = "token_authentication"
const MAX_INSTANCE_LENGTH = 64

const WAITING_LOGIN = "waitingLogin"
const LOADING = "loading"
const ACTIVE = "active"
const OFF = "off"

// closed lists of the telemetry signals contract 1.2.0, each action type with the targets it takes
const MODALS = [
	"accountinfo", "action_list", "action_rule", "asset_group", "asset_options", "automation", "category",
	"column_layout", "column_layout_delete", "compliance_rule", "compliance_type", "dashboard_delete", "dashboard_form",
	"delete_item", "do_all_actions_item", "duplicate", "eol_mapping", "exclusion", "export", "export_template",
	"extension", "field", "general_confirm", "group", "identity_decision", "identity_reference_table_form",
	"import_template", "ldap", "mapping", "mass_processing", "mass_processing_empty_selection", "netdevice", "network",
	"network_group", "note", "package", "package_result", "package_result_empty_selection", "rule", "save_search",
	"save_search_use", "section", "sections_activation", "snmp", "snmp_scanner", "snmp_template", "software_mapping",
	"template", "template_create_version", "template_history", "template_history_rollback", "template_version_diff",
	"template_version_preview", "user", "user_group_assignments", "virtual_col", "windows_build_mapping",
]
const ACTION_TARGETS = {
	search: ["datatable", "multisearch"],
	export_csv: ["selection", "page", "all"],
	modal_open: MODALS,
	modal_cancel: MODALS,
	dashboard_customize: [],
	dashboard_add_chart: [],
	dashboard_save: [],
	dashboard_customize_cancel: [],
	dashboard_layout_save: ["create", "edit"],
	dashboard_layout_delete: [],
	detail_reload: [],
	detail_tab_open: [],
}
const RESULTS = ["success", "error"]
const CANCEL_TRIGGERS = ["cancel", "close", "esc", "backdrop"]

// replaced by setupTelemetry, actions are dropped until a collector is configured
let recordAction = () => {}

export function installTelemetry({ router, api, config }) {
	try {
		const collector = readCollector(config)
		if (!collector) return

		setupTelemetry({
			router,
			collector,
			window,
			crypto: window.crypto,
			random: Math.random,
			fetchSettings: async () => (await api.http.get(SETTINGS_PATH)).data,
			loadSdk: () => import("./otel"),
		})
	} catch (e) {
		console.error("Telemetry:", e)
	}
}

export function trackAction(type, options = {}) {
	guard(() => {
		const { result = "success", target } = options ?? {}
		if (!isValidAction(type, result, target)) {
			if (import.meta.env.DEV) {
				console.warn("Telemetry: action dropped, not in the signals contract:", type, target, result)
			}
			return
		}
		recordAction({ type, result, target })
	})
}

// bound as @shown and @hide on a <b-modal>, a hide by code or by ok is not a cancel
export function modalTelemetry(name) {
	return {
		onShown: () => trackAction("modal_open", { target: name }),
		onHide: (event) =>
			guard(() => {
				if (CANCEL_TRIGGERS.includes(event?.trigger)) trackAction("modal_cancel", { target: name })
			}),
	}
}

// TELEMETRY block of config.json, null when it names no http or https collector
export function readCollector(config) {
	const { endpoint, instance } = config?.TELEMETRY ?? {}
	if (typeof endpoint !== "string") return null

	let url
	try {
		url = new URL(endpoint)
	} catch {
		return null
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return null

	const validInstance = typeof instance === "string" && instance.length > 0 && instance.length <= MAX_INSTANCE_LENGTH
	return { endpoint, instance: validInstance ? instance : undefined }
}

export function setupTelemetry({ router, collector, window, crypto, random, fetchSettings, loadSdk }) {
	let state = WAITING_LOGIN
	// route template and start time of the page on screen
	let current = null
	let sdk = null

	const now = () => window.performance.now()

	function turnOff(reason) {
		state = OFF
		console.warn(`Telemetry: ${reason}, off for this load`)
	}

	async function startSession() {
		state = LOADING

		let settings
		try {
			settings = await fetchSettings()
		} catch (e) {
			if (e?.response?.status === 401) {
				state = WAITING_LOGIN
				return
			}
			return turnOff("the settings could not be read")
		}
		if (!isEnabled(settings)) return turnOff("disabled or invalid in the server settings")

		if (!(random() * 100 < settings.sample_rate)) {
			state = OFF
			return
		}

		let otel
		try {
			otel = await loadSdk()
		} catch {
			return turnOff("the OpenTelemetry module could not be loaded")
		}

		sdk = otel.start({ ...collector, sessionId: newSessionId(crypto) })
		state = ACTIVE
		if (current) sdk.beginPage(current.route, current.start)
	}

	function onNavigation(to, from, failure) {
		if (failure || state === OFF) return

		const token = window.localStorage.getItem(TOKEN_KEY)
		// once started, a new page reached without a token (after a 401, the router has no auth guard) counts as the login page
		if (to.name === "Login" || (!token && state !== WAITING_LOGIN && to.path !== from.path)) {
			current = null
			if (state === ACTIVE) sdk.endPage(now())
			return
		}

		// query only changes (pagination, filters) keep the page
		if (to.path !== from.path) {
			const route = to.matched[to.matched.length - 1]?.path
			current = route ? { route, start: now() } : null
			if (state === ACTIVE) {
				if (current) sdk.beginPage(current.route, current.start)
				else sdk.endPage(now())
			}
		}

		if (state === WAITING_LOGIN && token) {
			startSession().catch((e) => {
				state = OFF
				console.error("Telemetry:", e)
			})
		}
	}

	function onPageHide() {
		if (state !== ACTIVE) return
		sdk.endPage(now())
		sdk.flush()
	}

	function onAction(action) {
		if (state !== ACTIVE || !current) return
		sdk.recordAction(action, now())
	}

	router.afterEach((to, from, failure) => guard(() => onNavigation(to, from, failure)))
	window.addEventListener("pagehide", () => guard(onPageHide))
	recordAction = onAction
}

function guard(listener) {
	try {
		listener()
	} catch (e) {
		console.error("Telemetry:", e)
	}
}

function isValidAction(type, result, target) {
	const targets = ACTION_TARGETS[type]
	if (!Array.isArray(targets) || !RESULTS.includes(result)) return false
	return targets.length ? targets.includes(target) : target === undefined
}

function isEnabled(settings) {
	const rate = settings?.sample_rate
	return settings?.enabled === true && typeof rate === "number" && rate >= 0 && rate <= 100
}

// crypto.randomUUID does not exist on consoles served over plain HTTP
function newSessionId(crypto) {
	const bytes = crypto.getRandomValues(new Uint8Array(16))
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}
