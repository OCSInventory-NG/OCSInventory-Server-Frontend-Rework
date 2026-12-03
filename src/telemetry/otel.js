import { ROOT_CONTEXT, trace } from "@opentelemetry/api"
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http"
import { resourceFromAttributes } from "@opentelemetry/resources"
import { AlwaysOnSampler, BatchSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace"

// the provider stays local to this module, it is never registered as the global OpenTelemetry provider
export function start({ endpoint, instance, sessionId, spanProcessor }) {
	const resource = { "service.name": "ocs-console", "service.version": __APP_VERSION__ }
	if (instance) resource["ocs.instance"] = instance

	const provider = new TracerProvider({
		resource: resourceFromAttributes(resource),
		sampler: new AlwaysOnSampler(),
		spanProcessors: [spanProcessor ?? new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url: endpoint }) })],
	})
	const tracer = provider.getTracer("ocs-console")

	let page = null
	let previousRoute

	function endPage(time) {
		if (!page) return
		page.end(time)
		page = null
	}

	function beginPage(route, time) {
		endPage(time)
		const attributes = { "session.id": sessionId, "ocs.page.route": route }
		if (previousRoute) attributes["ocs.page.previous_route"] = previousRoute
		page = tracer.startSpan("page_view", { root: true, startTime: time, attributes })
		previousRoute = route
	}

	const activePageContext = () => (page ? trace.setSpan(ROOT_CONTEXT, page) : undefined)

	// a zero-length child of the open page, counted by Tempo where a span event would not be
	function recordAction({ type, result, target }, time) {
		if (!page) return
		const attributes = { "ocs.action.type": type, "ocs.action.result": result }
		if (target) attributes["ocs.action.target"] = target
		attributes["session.id"] = page.attributes["session.id"]
		attributes["ocs.page.route"] = page.attributes["ocs.page.route"]
		tracer.startSpan("ocs.action", { startTime: time, attributes }, activePageContext()).end(time)
	}

	return {
		beginPage,
		endPage,
		recordAction,
		// export failures stay silent, the collector may be down
		flush: () => provider.forceFlush().catch(() => {}),
		activePageContext,
	}
}
