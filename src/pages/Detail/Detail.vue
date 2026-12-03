<template>
	<div 
		id="detail" 
		class="container-xl"
	>
		<div>
			<PageHeader 
				v-if="device.name"
				:page-title="device.name"
			/>

			<PageHeader 
				v-if="device.netname || device.ip"
				:page-title="(device.netname) ? device.netname : device.ip"
			/>

			<div class="page-body">
				<div class="card">
					<div class="card-body">
						<section v-if="errored">
							<Alert 
								:message="errormsg"
								:cols="true"
								variant="danger"
							/>
						</section>

						<div 
							v-if="loading"
							class="ocs-loader"
						>
							<Loader />
						</div>

						<div v-else>
							<div v-if="type == 'ASSET'">
								<b-row class="asset-btn responsive">
									<div class="col-auto">
										<div
											class="detail-toolbar"
											role="toolbar"
											:aria-label="$t('generic.actions')"
										>
											<button
												:title="$t('generic.reload')"
												:aria-label="$t('generic.reload')"
												class="btn datatable-btn"
												@click="reloadFromToolbar()"
											>
												<font-awesome-icon
													:icon="['fas', 'arrows-rotate']"
												/>
											</button>

											<PackageResultModal
												v-if="hasAgent"
												:items="deployment"
												@reload-deployment="reloadDeployment"
											/>

											<AssetOptionsModal
												:item="deployment"
												@reload-inventory="reloadInventory"
											/>

											<router-link
												v-if="hasAgent"
												:to="'/inventory/inventory_logs/'+$route.params.id"
												:title="$t('inventory.see_logs')"
												:aria-label="$t('inventory.see_logs')"
												class="btn datatable-btn"
											>
												<font-awesome-icon
													:icon="['far', 'file-lines']"
												/>
											</router-link>
										</div>
									</div>
								</b-row>
								<b-tabs
									v-model="activetab"
									content-class="col-10 sticky-tabs"
									pills
									card
									vertical
								>
									<template
										v-for="category in categories"
										:key="category.id"
									>
										<b-tab
											:title="$te('category.'+category.name)
												? $t('category.'+category.name)
												: category.name"
											title-item-class="ocs-menu-tab"
											@click="onTabClick()"
										>
											<div v-if="category.id == 1">
												<section class="detail-section">
													<div class="detail-section-header">
														<h2 class="detail-section-title">
															{{ $t("generic.information") }}
														</h2>
													</div>
													<div class="datagrid">
														<template
															v-for="(value,key) in device"
															:key="key"
														>
															<div
																v-if="!['templateid', 'matched'].includes(key)"
																class="datagrid-item"
															>
																<div class="datagrid-title">
																	{{ $t(translationkey+key) }}
																</div>
																<div
																	class="datagrid-content"
																	:class="valueClass(value)"
																>
																	{{ formatDate(value, key) }}
																</div>
															</div>
															<div
																v-if="key === 'is_template_forced' && complianceStatus"
																class="datagrid-item"
															>
																<div class="datagrid-title">
																	{{ $t('inventory.compliance') }}
																</div>
																<div class="datagrid-content">
																	<span
																		:class="complianceStatus === 'compliant'
																			? 'badge bg-success-lt'
																			: complianceStatus === 'non_compliant'
																				? 'badge bg-danger-lt'
																				: 'badge bg-secondary-lt'"
																	>
																		{{ $t('compliance.' + complianceStatus) }}
																	</span>
																</div>
															</div>
															<div
																v-if="key === 'is_template_forced'"
																class="datagrid-item"
															>
																<div class="datagrid-title">
																	{{ $t('inventory.eol') }}
																</div>
																<div class="datagrid-content">
																	<span
																		v-if="eolStatus && eolStatus.product"
																		:class="eolStatus.is_eol
																			? 'badge bg-danger-lt'
																			: 'badge bg-success-lt'"
																	>
																		{{ eolStatus.is_eol
																			? $t('compliance.eol_expired')
																			: $t('compliance.eol_active') }}
																	</span>
																	<span
																		v-else
																		class="badge bg-secondary-lt"
																	>
																		{{ $t('compliance.eol_unknown') }}
																	</span>
																</div>
															</div>
														</template>
													</div>
												</section>

												<Accountinfo
													:id="device.id"
													:type="type"
													:slug="slug"
												/>

												<Notes
													:id="device.id"
													:type="type"
													:slug="slug"
												/>

												<ExtensionSlot
													name="inventory.asset.detail.afterAccountInfo"
													:context="{ assetId: device?.id }"
												/>
											</div>
											<div v-if="category.id == 2 && hasAgent">
												<section class="detail-section">
													<div class="detail-section-header">
														<h2 class="detail-section-title">
															{{ $t("title.deployment") }}
														</h2>
													</div>

													<ResultDetail
														:id="$route.params.id"
														:reload="reload"
														@end-reload-deployment="endReloadDeployment"
													/>
												</section>
											</div>
											<div
												v-if="category.inventory_sections
													&& category.inventory_sections.some(
														section => section.template == device.templateid
													)"
											>
												<div
													v-for="section in category.inventory_sections"
													:key="section.id"
												>
													<Inventory
														v-if="section.template == device.templateid"
														:section="section"
														:base="device.id"
													/>
												</div>
											</div>
											<div v-else>
												<Alert
													:message="$t('message.no_inventory')"
													:cols="true"
													variant="info"
												/>
											</div>
										</b-tab>
										<b-tab
											v-if="category.id === 1"
											:title="$t('compliance.title')"
											title-item-class="ocs-menu-tab"
											@click="onTabClick()"
										>
											<ComplianceDetail :asset-id="device.id" />
										</b-tab>
										<b-tab
											v-if="category.id === 1 && canviewvulnerabilities"
											:title="$t('security.tab_title')"
											title-item-class="ocs-menu-tab"
											lazy
											@click="onTabClick()"
										>
											<AssetVulnerabilities
												:asset-id="device.id"
												:asset-name="device.name"
											/>
										</b-tab>
									</template>
								</b-tabs>
							</div>
							<div v-else>
								<section class="detail-section">
									<div class="detail-section-header">
										<h2 class="detail-section-title">
											{{ $t("generic.information") }}
										</h2>
									</div>
									<div class="datagrid">
										<div
											v-for="(value,key) in device"
											:key="key"
											class="datagrid-item"
										>
											<div class="datagrid-title">
												{{ $t(translationkey+key) }}
											</div>
											<div
												class="datagrid-content"
												:class="valueClass(value)"
											>
												{{ formatDate(value, key) }}
											</div>
										</div>
									</div>
								</section>
								<Accountinfo
									:id="device.id"
									:type="type"
									:slug="slug"
								/>
								<Notes
									:id="device.id"
									:type="type"
									:slug="slug"
								/>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script>
import { trackAction } from "@/telemetry"
import { hasPermission } from "@/utils/permissions"

export default {
	name: 'Detail',
	data() {
		return {
			errored: false,
			errormsg: null,

			type: null,
			slug: null,
			translationkey: null,
			reload: false,
			deployment: [],
			device: {},
			categories: [],
			activetab: 0,
			canviewvulnerabilities: hasPermission("security_view_vulnerability"),

			loading: true,
			complianceStatus: null,
			eolStatus: null,
		}
	},
	computed: {
		// An asset only has a real OCS agent if it is not SNMP or inventoried
		// through the Proxmox API.
		hasAgent() {
			if (this.device?.osname === 'SNMP') return false
			if (String(this.device?.agent ?? '').startsWith('Proxmox API')) return false
			return true
		},
	},
	watch: {
		// The same page instance shows another machine when only the id changes
		async "$route.params.id"(id, previous) {
			if (id && id !== previous) {
				this.device = {}
				this.categories = []
				this.activetab = 0
				await this.load()
			}
		},
	},
	async mounted() {
		await this.load()
	},

	methods: {
		async load() {
			const { type } = this.$route.params || {}

			if (type === "asset") {
				this.type = "ASSET"
				this.slug = "inventory_base.inventorybase"
				this.translationkey = "inventory."

				// Get inventory base
				await this.getInventoryBase()
				this.getComplianceStatus()
				this.getEolStatus()
				// Get categories
				await this.getCategories()

				// Open the compliance tab directly when requested via query param.
				// The compliance tab is rendered right after the category id 1.
				if (this.$route.query.tab === "compliance") {
					const idx = this.categories.findIndex((c) => c.id === 1)
					if (idx !== -1) this.activetab = idx + 1
				}
				return
			}

			if (type === "netdevice") {
				this.type = "IPDISCOVER"
				this.slug = "netdevice.netdevice"
				this.translationkey = "network."

				// Get netdevices
				await this.getNetdevice()
			}
		},
		async getNetdevice() {
			try {
				this.loading = true

				const data = await this.$api.generic.get(
					`netdevices/${this.$route.params.id}/`,
					{},
					{ expand: "network" }
				)

				this.device = {
					...data,
					network: data?.network?.name ?? data?.network,
				}

				this.errormsg = null
				this.errored = false
			} catch (e) {
				this.errormsg = (e.response?.data?.error) ? e.response.data.error : e.message
				this.errored = true
			} finally {
				this.loading = false
			}
		},

		async getInventoryBase() {
			try {
				const data = await this.$api.generic.get(`asset/bases/${this.$route.params.id}/`)

				let templateName = this.$t("generic.none")
				if (data?.template) {
					const tpl = await this.$api.generic.get(`templates/${data.template}/`)
					templateName = tpl?.name ?? templateName
				}

				const device = {
					...data,
					templateid: data?.template,
					template: templateName,
				}

				this.device = device
				this.deployment = [device]

				this.errormsg = null
				this.errored = false
				return true
			} catch (e) {
				this.errormsg = (e.response?.data?.error) ? e.response.data.error : e.message
				this.errored = true
				return false
			}
		},

		async getCategories() {
			try {
				const data = await this.$api.generic.get(
					"categories/",
					{},
					{ expand: "inventory_sections" }
				)

				const categories = (Array.isArray(data) ? data : (data?.results || []))
					.slice()
					.sort((a, b) => (a?.id ?? 0) - (b?.id ?? 0))

				const templateId = this.device?.templateid

				this.categories = categories.filter((category) => {
					if (category?.is_protected) return true

					const sections = Array.isArray(category?.inventory_sections)
						? category.inventory_sections
						: Object.values(category?.inventory_sections || {})

					return sections.some((s) => s?.template === templateId)
				})

				this.errormsg = null
				this.errored = false
				return true
			} catch (e) {
				this.errormsg = (e.response?.data?.error) ? e.response.data.error : e.message
				this.errored = true
				return false
			} finally {
				this.loading = false
			}
		},

		async getEolStatus() {
			try {
				const data = await this.$api.generic.get(
					"compliance/eol-status/",
					{},
					{ asset: this.device.id }
				)
				const results = Array.isArray(data) ? data : (data?.results || [])
				this.eolStatus = results[0] ?? null
			} catch {
				// non-blocking
			}
		},

		async getComplianceStatus() {
			try {
				const data = await this.$api.generic.get(
					"compliance/results/asset-summary/",
					{},
					{ asset__in: this.device.id }
				)
				const results = Array.isArray(data) ? data : (data?.results || [])
				const entry = results.find(r => r.asset == this.device.id)
				this.complianceStatus = entry?.global_status ?? 'not_applicable'
			} catch {
				// non-blocking
			}
		},

		reloadDeployment() {
			this.reload = true
		},

		async reloadInventory() {
			const currentTab = this.activetab
			this.loading = true

			const base = await this.getInventoryBase()
			const categories = await this.getCategories()

			this.$nextTick(() => {
				this.activetab = currentTab
			})
			return base && categories
		},

		async reloadFromToolbar() {
			const reloaded = await this.reloadInventory()
			trackAction("detail_reload", { result: reloaded ? "success" : "error" })
		},

		onTabClick() {
			this.scrollToTop()
			trackAction("detail_tab_open")
		},

		endReloadDeployment() {
			this.reload = false
		},

		scrollToTop() {
			this.$nextTick(() => {
				const scrollContainer = this.$el.querySelector('.tab-content.col-10.sticky-tabs')
				if (scrollContainer) scrollContainer.scrollTop = 0
			})
		},

		formatDate(value, key) {
			const dateFields = ['last_update', 'last_updated', 'timestamp', 'date_created', 'last_seen']
			if (key === "id") return value
			if (this.$te('inventory.' + value)) return this.$t('inventory.' + value)
			if (dateFields.includes(key)) {
				return new Date(value).toLocaleString(this.$i18n.locale)
			}
			return value
		},

		valueClass(value) {
			return {
				'detail-value-empty': value === null || value === '' || value === 'Empty',
			}
		},
	}
}
</script>