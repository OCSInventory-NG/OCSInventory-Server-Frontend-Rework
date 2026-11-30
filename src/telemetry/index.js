// Eager part of the console telemetry: never import @opentelemetry/* here, it lives in the lazy ./otel chunk
const SETTINGS_PATH = "config/telemetry-settings/"
const TOKEN_KEY = "token_authentication"
const MAX_INSTANCE_LENGTH = 64

const WAITING_LOGIN = "waitingLogin"
const LOADING = "loading"
const ACTIVE = "active"
const OFF = "off"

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

	router.afterEach((to, from, failure) => guard(() => onNavigation(to, from, failure)))
	window.addEventListener("pagehide", () => guard(onPageHide))
}

function guard(listener) {
	try {
		listener()
	} catch (e) {
		console.error("Telemetry:", e)
	}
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
