import { SpanKind, trace } from "@opentelemetry/api"
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace"
import { describe, expect, it, vi } from "vitest"
import { start } from "./otel"

const SESSION_ID = "0123456789abcdef0123456789abcdef"

function startInMemory(options = {}) {
	const exporter = new InMemorySpanExporter()
	const telemetry = start({
		endpoint: "http://localhost:4318/v1/traces",
		instance: "dev",
		sessionId: SESSION_ID,
		spanProcessor: new SimpleSpanProcessor({ exporter }),
		...options,
	})
	return { exporter, telemetry }
}

const milliseconds = ([seconds, nanos]) => seconds * 1000 + nanos / 1e6

// performance.now() based times, all in the past as the console passes them
function pastTimes(count) {
	const now = performance.now()
	return Array.from({ length: count }, (_, i) => (now * (i + 1)) / (count + 1))
}

describe("lazy telemetry module", () => {
	it("sends each page view as a root span with chained routes", () => {
		const { exporter, telemetry } = startInMemory()
		const [t1, t2, t3, t4] = pastTimes(4)

		telemetry.beginPage("/dashboard", t1)
		telemetry.beginPage("/inventory/assets", t2)
		telemetry.beginPage("/inventory/:type/:id", t3)
		telemetry.endPage(t4)

		const spans = exporter.getFinishedSpans()
		expect(spans.map((span) => span.name)).toEqual(["page_view", "page_view", "page_view"])
		expect(spans.every((span) => span.kind === SpanKind.INTERNAL && !span.parentSpanContext)).toBe(true)
		expect(new Set(spans.map((span) => span.spanContext().traceId)).size).toBe(3)
		expect(spans.map((span) => span.attributes)).toEqual([
			{ "session.id": SESSION_ID, "ocs.page.route": "/dashboard" },
			{ "session.id": SESSION_ID, "ocs.page.route": "/inventory/assets", "ocs.page.previous_route": "/dashboard" },
			{
				"session.id": SESSION_ID,
				"ocs.page.route": "/inventory/:type/:id",
				"ocs.page.previous_route": "/inventory/assets",
			},
		])
		expect(spans.map((span) => span.events.length)).toEqual([0, 0, 0])
	})

	it("lasts the time spent on each page", () => {
		const { exporter, telemetry } = startInMemory()
		const [t1, t2, t3] = pastTimes(3)

		telemetry.beginPage("/dashboard", t1)
		telemetry.beginPage("/inventory/assets", t2)
		telemetry.endPage(t3)

		const [dashboard, assets] = exporter.getFinishedSpans()
		expect(milliseconds(dashboard.duration)).toBeCloseTo(t2 - t1, 3)
		expect(milliseconds(assets.duration)).toBeCloseTo(t3 - t2, 3)
	})

	it("skips the login page in the previous route", () => {
		const { exporter, telemetry } = startInMemory()
		const [t1, t2, t3, t4] = pastTimes(4)

		telemetry.beginPage("/dashboard", t1)
		telemetry.endPage(t2)
		telemetry.endPage(t3)
		telemetry.beginPage("/inventory/assets", t3)
		telemetry.endPage(t4)

		const spans = exporter.getFinishedSpans()
		expect(spans).toHaveLength(2)
		expect(spans[1].attributes["ocs.page.previous_route"]).toBe("/dashboard")
	})

	it("describes the console in the resource only", () => {
		const { exporter, telemetry } = startInMemory()
		telemetry.beginPage("/dashboard", pastTimes(1)[0])
		telemetry.endPage()

		expect(exporter.getFinishedSpans()[0].resource.attributes).toEqual({
			"service.name": "ocs-console",
			"service.version": __APP_VERSION__,
			"ocs.instance": "dev",
		})
	})

	it("leaves the instance out when it is not set", () => {
		const { exporter, telemetry } = startInMemory({ instance: undefined })
		telemetry.beginPage("/dashboard", pastTimes(1)[0])
		telemetry.endPage()

		expect(exporter.getFinishedSpans()[0].resource.attributes).not.toHaveProperty("ocs.instance")
	})

	it("exposes the open page as the active context", () => {
		const { telemetry } = startInMemory()
		const [t1, t2] = pastTimes(2)

		expect(telemetry.activePageContext()).toBeUndefined()
		telemetry.beginPage("/dashboard", t1)
		expect(trace.getSpan(telemetry.activePageContext()).attributes["ocs.page.route"]).toBe("/dashboard")
		telemetry.endPage(t2)
		expect(telemetry.activePageContext()).toBeUndefined()
	})

	it("registers no global provider", () => {
		const { telemetry } = startInMemory()
		telemetry.beginPage("/dashboard", pastTimes(1)[0])

		expect(trace.getTracer("other").startSpan("other").isRecording()).toBe(false)
		expect(trace.getActiveSpan()).toBeUndefined()
	})

	it("stays silent when the collector is down", async () => {
		const exporter = {
			export: (_, done) => done({ code: 1, error: new Error("connection refused") }),
			shutdown: async () => {},
		}
		const warn = vi.spyOn(console, "warn")
		const error = vi.spyOn(console, "error")
		const { telemetry } = startInMemory({ spanProcessor: new SimpleSpanProcessor({ exporter }) })

		telemetry.beginPage("/dashboard", pastTimes(1)[0])
		telemetry.endPage()
		await expect(telemetry.flush()).resolves.toBeUndefined()

		expect(warn).not.toHaveBeenCalled()
		expect(error).not.toHaveBeenCalled()
		vi.restoreAllMocks()
	})
})
