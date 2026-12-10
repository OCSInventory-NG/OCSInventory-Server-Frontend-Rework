<template>
	<div 
		:id="id" 
		class="datatable-custom"
	>
		<!-- Header datatable -->
		<div class="header-table ocs-toolbar">
			<!-- Search and actions on the selection -->
			<div class="toolbar-group toolbar-start">
				<div
					v-if="cansearch"
					class="input-icon toolbar-search"
				>
					<b-form-input 
						id="filter-input" 
						v-model="filter"
						:placeholder="$t('generic.search')"
						type="search"
						class="form-control"
					/>
					<span class="input-icon-addon">
						<font-awesome-icon 
							:icon="['fas', 'magnifying-glass']"
						/>
					</span>
				</div>

				<!-- Reload datatable -->
				<button 
					v-if="canrefresh"
					:title="$t('generic.reload')"
					class="form-control btn datatable-btn"
					@click="reloadDatatable"
				>
					<font-awesome-icon 
						:icon="['fas', 'arrows-rotate']"
						:class="{ 'loading': isReloading }"
					/>
				</button>

				<!-- Export Excel -->
				<ExportModal
					v-if="canexport"
					:server-side="serverSide"
					:total-rows="totalRows"
					:page-length="pageRows.length"
					:selection-length="selectionLength"
					@confirm="onExportConfirm"
				/>

				<!-- Import template -->
				<ImportTemplateModal
					v-if="importtemplate"
					@reload-datatable="reloadDatatable"
				/>

				<!-- Export template -->
				<ExportTemplateModal
					v-if="exporttemplate"
					:ids="selectedids"
				/>

				<!-- Duplicate item -->
				<DuplicateModal
					v-if="duplicateitem"
					:route="title"
					:title="titlevalue"
					@reload-datatable="reloadDatatable"
				/>

				<!-- Attribute package -->
				<PackageResultModal
					v-if="candeploy"
					:items="(multisearch && selected.length == 0) ? rowdata : selected"
				/>

				<!-- Mass processing -->
				<MassProcessingModal
					v-if="canmassprocessing"
					:items="(multisearch && selected.length == 0) ? rowdata : selected"
					:type="(title == 'netdevice') ? 'IPDISCOVER' : 'ASSET'"
					@reload-datatable="reloadDatatable"
				/>

				<!-- Scheduler history -->
				<router-link 
					v-if="viewautomationhistory"
					:to="'/configurations/automations/history'"
					:title="$t('scheduler.see_history')"
					class="btn datatable-btn datatable-btn-icon"
				>
					<font-awesome-icon 
						:icon="['far', 'file-lines']"
					/>
				</router-link>

				<!-- Filters of the page, next to the search -->
				<slot name="toolbar" />

				<AssetGroupModal
					v-if="title == 'asset/bases' && !multisearch"
					:assetrow="selected"
					:search="[]"
					:datatable="true"
					cssclass="datatable-btn"
				/>
			</div>

			<!-- Total row number, inline when compact -->
			<p
				v-if="compactheader"
				class="toolbar-count mb-0"
			>
				{{ totalRows }} {{ $t('generic.result') }}
			</p>

			<!-- How the table is displayed -->
			<div class="toolbar-group toolbar-end">
				<ColumnLayoutModal
					v-if="canuselayout"
					:target="layouttarget"
					:columns="layoutColumns"
					@apply-layout="applyLayout"
				/>

				<!-- Show/Hide columns -->
				<b-button-group v-if="canshowhide || canaddvirtualcol">
					<!-- stays open on a click inside, several columns are often changed in a row -->
					<b-dropdown
						v-if="canshowhide"
						variant="bg-light"
						auto-close="outside"
						menu-class="columns-menu"
						:class="['datatable-btn', { 'has-secondary-action': canaddvirtualcol }]"
					>
						<template #button-content>
							<font-awesome-icon
								:icon="['fas', 'table-columns']"
								class="me-1"
							/>
							{{ $t('generic.show_hide') }}
						</template>

						<div class="columns-menu-header">
							<span class="columns-menu-count">
								{{ $t('columns.shown', { shown: shownColumnsCount, total: orderableFields.length }) }}
							</span>
							<button
								type="button"
								class="btn btn-link btn-sm"
								:disabled="shownColumnsCount === orderableFields.length"
								@click="showAllFields()"
							>
								{{ $t('columns.showall') }}
							</button>
							<button
								type="button"
								class="btn btn-link btn-sm"
								:title="layoutcolumns ? $t('columns.resetlayout') : $t('columns.resetdefault')"
								@click="resetFields()"
							>
								{{ $t('columns.reset') }}
							</button>
						</div>

						<VueDraggable
							v-model="orderableFields"
							item-key="key"
							tag="ul"
							handle=".columns-menu-handle"
							class="columns-menu-list"
							ghost-class="columns-menu-ghost"
							:animation="150"
						>
							<template #item="{ element: field }">
								<li :class="['columns-menu-item', { 'is-hidden': !field.visible }]">
									<span
										class="columns-menu-handle"
										:title="$t('columns.move')"
									>
										<font-awesome-icon :icon="['fas', 'grip-vertical']" />
									</span>
									<label class="form-check mb-0">
										<input
											type="checkbox"
											class="form-check-input"
											:checked="field.visible"
											:disabled="field.disabled || field.key === 'name'"
											@change="toggleFieldVisibility(field)"
										>
										<span class="form-check-label">{{ fieldLabel(field.key) }}</span>
									</label>
								</li>
							</template>
						</VueDraggable>
					</b-dropdown>

					<VirtualColModal
						v-if="canaddvirtualcol"
						:target="virtualcoltarget"
						@reload-datatable="reloadDatatable"
					/>
				</b-button-group>

				<!-- Number per page-->
				<v-select
					id="per-page-select"
					v-model="perPage"
					:options="pageOptions"
					:reduce="text => text.value"
					:clearable="false"
					label="text"
					class="datatable-btn"
					@option:selected="updateRowPage()"
				/>
			</div>
		</div>

		<!-- What the page tells about the rows, under the header -->
		<slot name="subheader" />

		<!-- Total row number -->
		<div
			v-if="!compactheader"
			align="center"
		>
			<p>{{ totalRows }} {{ $t('generic.result') }}</p>
		</div>

		<!-- Datatable -->
		<div
			ref="tableWrapper"
			class="datatable-table-wrapper"
			:class="{ 'sticky-table': isSticky }"
			@scroll="syncStickyHeaderScroll"
		>
			<b-table
				id="data-list"  
				ref="selectableTable"
				v-model:sort-by="sortByLocal"
				v-model:sort-desc="sortDescLocal"
				v-model:selected-items="selected"
				:responsive="!isSticky"
				striped
				hover
				bordered
				:selectable="showCheckbox"
				:select-mode="selectMode"
				:items="rowdata"
				:fields="visibleFields"
				:per-page="serverSide ? 0 : perPage"
				:current-page="serverSide ? 1 : currentPage"
				:filter="serverSide ? '' : filter"
				:no-local-sorting="serverSide"
				:no-local-filtering="serverSide"
				:busy="isbusy"
				primary-key="id"
				style="white-space: pre-line;"
				class="table-vcenter"
				show-empty
				@filtered="onFiltered"
				@row-selected="onRowSelected"
				@row-unselected="onRowUnselected"
			>
				<!-- No data available -->
				<template #empty="">
					{{ $t('generic.no_data') }}
				</template>

				<template #table-busy>
					<div class="text-center my-3">
						<b-spinner
							small
							class="me-2"
						/>
						<span>{{ $t('generic.loading_data') }}</span>
					</div>
				</template>

				<template #cell()="row">
					<template v-if="$slots['cell(' + row.field.key + ')']">
						<slot
							:name="'cell(' + row.field.key + ')'"
							:row="row"
						/>
					</template>
					<template v-else-if="getCellLink(row)">
						<span>{{ getCellLink(row).prefix }}</span>
						<a
							:href="getCellLink(row).href"
							class="ocs-link"
							target="_blank"
							rel="noopener noreferrer"
						>
							{{ getCellLink(row).label }}
						</a>
					</template>
					<template v-else-if="clickablecells.includes(row.field.key)">
						<a
							href="#"
							class="ocs-link"
							@click.prevent="$emit('cell-click', { field: row.field.key, item: row.item })"
						>
							{{ row.value }}
						</a>
					</template>
					<template v-else-if="badgecells.includes(row.field.key)">
						<span
							class="badge text-white"
							:class="'bg-' + (row.item['__' + row.field.key + '_variant'] || 'secondary')"
						>
							{{ row.value }}
						</span>
					</template>
					<template v-else-if="coloredcells.includes(row.field.key)">
						<span
							:style="{
								color: row.item['__' + row.field.key + '_color'],
								fontWeight: 'bold',
							}"
						>
							{{ row.value }}
						</span>
					</template>
					<template v-else>
						{{ row.value }}
					</template>
				</template>

				<!-- Selected row -->
				<template #head(selected)="">
					<b-form-group>
						<input 
							v-model="isChecked"
							type="checkbox"
						>
					</b-form-group>
				</template>

				<template #cell(selected)="row">
					<input
						type="checkbox"
						:checked="selected.findIndex(v => v.id === row.item.id) != -1"
						@click.stop="toggleRowSelected(row)"
					>
				</template>

				<!-- Network redirection -->
				<template 
					#cell(network)="row"
				>
					<a
						v-if="canaccesschild"
						href="#"
						class="ocs-link"
						@click.prevent="filterByNetwork(row.item.network_id)"
					>
						{{ row.item.network }}
					</a>
				</template>

				<!-- Netdevice redirection -->
				<template 
					v-if="canaccesschild"
					#cell(netdevices)="row"
				>
					<router-link 
						:to="'/inventory/netdevices/'+row.item.id"
						class="ocs-link"
					>
						{{ row.item.netdevices }}
					</router-link>
				</template>

				<!-- Assets redirection -->
				<template 
					v-if="canaccessdetails || canedittemplate"
					#cell(name)="row"
				>
					<router-link
						v-if="canaccessdetails"
						:to="'/inventory/'+redirectto+'/'+row.item.id"
						class="ocs-link"
					>
						{{ row.item.name }}
					</router-link>
					<router-link
						v-if="canedittemplate" 
						:to="'/configurations/templates/'+row.item.id"
						class="ocs-link"
					>
						{{ row.item.name }}
					</router-link>
				</template>
				
				<!-- Assets redirection -->
				<template 
					v-if="canaccessdetails || canaccesspackagedetails"
					#cell(asset)="row"
				>
					<router-link  
						:to="'/inventory/'+redirectto+'/'+row.item.asset.id"
						class="ocs-link"
					>
						{{ row.item.asset.name }}
					</router-link>
				</template>

				<!-- Netdevices redirection -->
				<template 
					v-if="canaccessdetails"
					#cell(ip)="row"
				>
					<router-link  
						:to="'/inventory/'+redirectto+'/'+row.item.id"
						class="ocs-link"
					>
						{{ row.item.ip }}
					</router-link>
				</template>

				<!-- Saved search redirection -->
				<template 
					v-if="title == 'usesavesearch'"
					#cell(searchname)="row"
				>
					<a
						class="ocs-link"
						@click="useSaveSearch(row.item.id)"
					>
						{{ row.item.searchname }}
					</a>
				</template>

				<!-- Scanner assets redirection -->
				<template
					v-if="title == 'snmp/scanner'"
					#cell(assets)="row"
				>
					<a
						class="ocs-link"
						@click="assetsSearch(row.item.name)"
					>
						{{ row.item.assets }}
					</a>
				</template>

				<!-- Software search redirection -->
				<template
					v-if="redirectToSearch"
					#cell(installation_number)="row"
				>
					<a
						class="ocs-link"
						@click="assetsSearch(
							row.item.name,
							row.item.publisher,
							row.item.version
						)"
					>
						{{ row.item.installation_number }}
					</a>
				</template>

				<!-- Asset group redirection -->
				<template
					v-if="canaccesspackagedetails"
					#cell(group)="row"
				>
					<router-link
						v-if="row.item.group"
						:to="'/inventory/assetgroups/'+row.item.group.id"
						class="ocs-link"
					>
						{{ row.item.group.name }}
					</router-link>

					<span v-else>
						N/A
					</span>
				</template>

				<template #cell(error)="row">
					<span style="color:#ff0000">
						{{ row.item.error }}
					</span>
				</template>

				<template #cell(waiting)="row">
					<span style="color:#c8d3e1">
						{{ row.item.waiting }}
					</span>
				</template>

				<template #cell(success)="row">
					<span style="color:#2fb344">
						{{ row.item.success }}
					</span>
				</template>

				<!-- Edit row for configuration -->
				<template #cell(value)="row">
					<div 
						v-for="(value, key) in row.item.value"
						:key="key"
					>
						<b-form-input 
							:id="row.item.name"
							v-model="row.item.value[key]"
							class="config-button"
						/>
					</div>
				</template>
				<!-- Last update -->
				<template #cell(last_update)="row">
					{{ row.item.last_update_formatted }}
				</template>
				<template #cell(last_updated)="row">
					{{ row.item.last_update_formatted }}
				</template>
				<template #cell(timestamp)="row">
					{{ row.item.last_update_formatted }}
				</template>
				<template #cell(date_created)="row">
					{{ row.item.last_update_formatted }}
				</template>
				<template #cell(date)="row">
					{{ row.item.last_update_formatted }}
				</template>
				<template #cell(updated_at)="row">
					{{ row.item.last_update_formatted }}
				</template>
				<template #cell(created_at)="row">
					{{ new Date(row.item.created_at).toLocaleString($i18n.locale) }}
				</template>
				<template #cell(last_seen)="row">
					{{ row.item.last_update_formatted }}
				</template>

				<!-- Actions buttons -->
				<template #cell(actions)="row">
					<b-button-toolbar>
						<div class="d-flex flex-row flex-nowrap align-items-center gap-1 mx-1">	
							<slot
								name="cell(firstActions)"
								:row="row"
							/>
							<button 
								v-if="canedittemplate"
								:title="$t('template.edittemplate')"
								class="btn btn-ghost-dark"
								@click="goToEditTemplate(row.item.id)"
							>
								<font-awesome-icon 
									:icon="['fas', 'pencil']"
								/>
							</button>
							<button 
								v-if="caneditsnmptemplate"
								:title="$t('template.edittemplate')"
								class="btn btn-ghost-dark"
								@click="goToEditSnmpTemplate(row.item.id)"
							>
								<font-awesome-icon 
									:icon="['fas', 'pencil']"
								/>
							</button>
							<button 
								v-if="canviewaction"
								:title="$t('deployment.manageaction')"
								class="btn btn-ghost-orange"
								@click="goToEditPackage(row.item.id)"
							>
								<font-awesome-icon 
									:icon="['fas', 'gear']"
									size="1x"
								/>
							</button>
							<button 
								v-if="canviewruleaction"
								:title="$t('rule.managerule')"
								class="btn btn-ghost-orange"
								@click="goToEditRule(row.item.id)"
							>
								<font-awesome-icon 
									:icon="['fas', 'gear']"
									size="1x"
								/>
							</button>
							<button 
								v-if="canviewhistory"
								:title="$t('deployment.viewhistory')"
								class="btn btn-ghost-info"
								@click="goToPackageHistory(row.item.id)"
							>
								<font-awesome-icon 
									:icon="['fas', 'chart-simple']"
								/>
							</button>
							<!-- Do all actions button -->
							<DoAllActionsItemModal
								v-if="canaddvalue && datatypes.includes(row.item.datatype)"
								:id="row.item.id"
								:route="adddvalueroute"
								:titlevalue="titlevalue"
								:reconciliationname="reconciliationname"
								:translationkey="translationkey"
								@reload-datatable="reloadDatatable"
							/>
							<!-- Edit button -->
							<component
								:is="editcomponent"
								v-if="canedit"
								v-bind="{ 
									id: row.item.id || row.item.identifier,
									update: true,
									object_slug: row.item.object_slug,
									object_id: row.item.object_id,
									contentType: row.item.content_type
								}"
								:update="true"
								@reload-datatable="reloadDatatable"
							/>
							<router-link
								v-if="detailroute"
								:to="detailroute + '/' + row.item.id"
								:title="$t('generic.edit')"
								class="btn btn-ghost-dark"
							>
								<font-awesome-icon
									:icon="['far', 'file-lines']"
								/>
							</router-link>
							<router-link
								v-if="viewautomationhistory"
								:to="'/configurations/automations/history/'+row.item.id"
								:title="$t('scheduler.see_history')"
								class="btn btn-ghost-dark"
							>
								<font-awesome-icon 
									:icon="['far', 'file-lines']"
								/>
							</router-link>
							<!-- Delete button -->
							<DeleteItemModal
								v-if="candelete && !row.item.is_protected"
								:id="row.item.id || row.item.identifier"
								:ids="(deletemultiple) ? deleteids[row.item.id] : []"
								:name="row.item.name 
									|| row.item.username 
									|| row.item.identifier 
									|| $t('generic.removeselection')"
								:parameter="deleterte"
								:multiple="deletemultiple"
								:removefromgroup="removefromgroup"
								:assetgroupid="assetgroupid"
								:assets="assets"
								@reload-datatable="reloadDatatable"
							/>
						</div>
					</b-button-toolbar>
				</template>
			</b-table>
		</div>

		<div
			v-if="isSticky"
			ref="stickyHeaderPortal"
			class="datatable-sticky-header"
			:class="{ 'is-active': stickyHeaderActive }"
			aria-hidden="true"
		/>

		<!-- Pagination -->
		<b-row class="pagination-align">
			<b-col>
				<b-pagination
					v-model="currentPage"
					:total-rows="totalRows"
					:per-page="perPage"
					align="right"
					size="sm"
				/>
			</b-col>
			<b-col align="right">
				<!-- Delete button -->
				<DeleteItemModal
					v-if="candelete && !selected.some(item => item.is_protected) && candeletemultiple"
					:ids="deletemultiple && !Array.isArray(deleteids)
						? selected.flatMap(item => deleteids[item.id] || [item.id])
						: selectedids"
					:name="$t('generic.removeselection')"
					:parameter="deleterte"
					:multiple="true"
					:removefromgroup="removefromgroup"
					:assetgroupid="assetgroupid"
					:assets="assets"
					@reload-datatable="reloadDatatable"
				/>
			</b-col>
		</b-row>
	</div>
</template>

<script>
import { trackAction } from "@/telemetry"
import { hasPermission } from "@/utils/permissions"
// "draggable" would resolve to the rules table of components/Draggable
import VueDraggable from "vuedraggable"

export default {
	name: 'Datatable',
	components: { VueDraggable },
	props: {
		title: { type: String, default: '' },
		rowdata: { type: [Array, Object], default: () => [] },
		rowheader: { type: [Array, Object], default: () => [] },
		id: { type: String, default: '' },
		editcomponent: { type: String, default: '' },
		canrefresh: { type: Boolean, default: true },
		canedit: { type: Boolean, default: false },
		candelete: { type: Boolean, default: false },
		usecheckbox: { type: Boolean, default: null },
		canexport: { type: Boolean, default: true },
		canedittemplate: { type: Boolean, default: false },
		caneditsnmptemplate: { type: Boolean, default: false },
		importtemplate: { type: Boolean, default: false },
		exporttemplate: { type: Boolean, default: false },
		duplicateitem: { type: Boolean, default: false },
		caneditpackage: { type: Boolean, default: false },
		canaddvalue: { type: Boolean, default: false },
		canviewaction: { type: Boolean, default: false },
		canaccesschild: { type: Boolean, default: false },
		canaccessdetails: { type: Boolean, default: false },
		canaccesspackagedetails: { type: Boolean, default: false },
		titlevalue: { type: String, default: '' },
		adddvalueroute: { type: String, default: '' },
		reconciliationname: { type: String, default: '' },
		translationkey: { type: String, default: '' },
		canviewhistory: { type: Boolean, default: false },
		canviewruleaction: { type: Boolean, default: false },
		ruleactionroute: { type: String, default: '/configurations/rules' },
		clickablecells: { type: Array, default: () => [] },
		badgecells: { type: Array, default: () => [] },
		coloredcells: { type: Array, default: () => [] },
		canshowhide: { type: Boolean, default: true },
		candeploy: { type: Boolean, default: false },
		multisearch: { type: Boolean, default: false },
		deletemultiple: { type: Boolean, default: false },
		deleteids: { type: [Array, Object], default: () => [] },
		candeletemultiple: { type: Boolean, default: true },
		canmassprocessing: { type: Boolean, default: false },
		hascustomactions: { type: Boolean, default: false },
		// Sort datatable parameters
		sortby: { type: String, default: null },
		sortdesc: { type: String, default: null },
		templateid: { type: Number, default: 0 },
		hiddenfields: { type: [Array, Object], default: () => [] },
		// columns the server cannot order on
		nonsortablefields: { type: [Array, Object], default: () => [] },
		// fold the result count into the header line, for tables in a modal
		compactheader: { type: Boolean, default: false },
		// table listed here, when it accepts virtual columns
		virtualcoltarget: { type: String, default: null },
		// table listed here, when its show/hide choices can be saved as layouts
		layouttarget: { type: String, default: null },
		// false when the route behind the table cannot search
		cansearch: { type: Boolean, default: true },
		// labels of the columns whose key is no translation key
		fieldlabels: { type: Object, default: () => ({}) },
		// Remove assets from group
		removefromgroup: { type: Boolean, default: false },
		assetgroupid: { type: [String, Number], default: null },
		assets: { type: [Array, Object], default: () => [] },
		viewautomationhistory: { type: Boolean, default: false },
		detailroute: { type: String, default: null },
		// Server side pagination
		serverSide: { type: Boolean, default: false },
		serverTotalRows: { type: Number, default: 0 },
		// Bumped by the parent to go back to the first page
		pageResetKey: { type: [Number, String], default: 0 },
		isbusy: { type: Boolean, default: false },
		// Multisearch
		redirectToSearch: { type: Boolean, default: false },
		// Table format
		isSticky: { type: Boolean, default: false },
	},
	emits: ['cell-click', 'reloadDatatable', 'change-query', 'export', 'export-all', 'attributePackage', 'useSaveSearch', 'assetsSearch', 'filter-by-network'],
	data() {
		return {
			// Pagination parameters
			perPage: 5,
			currentPage: 1,
			pageOptions: [
				{ value: 5, text: "5" },
				{ value: 10, text: "10" },
				{ value: 25, text: "25" },
				{ value: 100, text: "100" },
				{ value: 250, text: "250" },
				{ value: 500, text: "500" },
				{ value: 1000, text: "1000" },
			],
			totalRows: 1,
			sortByLocal: this.sortby,
			sortDescLocal: this.sortdesc,
			// Datatable datas
			fields: [],
			// Search parameter
			filter: null,
			searchTimer: null,
			// Select row parameter
			selectMode: 'multi',
			selected: [],
			selectedids: [],
			isChecked: false,
			// Export parameters
			json_fields: {},
			json_data: [],
			redirectto: null,
			deleterte: null,
			json_meta: [
				[
					{
						key: "charset",
						value: "utf-8",
					},
				],
			],
			datatypes: [
				'SELECT',
				'CHECKBOX'
			],
			// Reload parameter
			isReloading: false,
			// columns of the active layout, null for the user's own choices
			layoutcolumns: null,
			stickyHeaderActive: false,
			stickyHeaderRaf: null,
		};
	},
	computed: {
		showCheckbox() {
			if (this.usecheckbox !== null) {
				return this.usecheckbox
			}
			return (
				this.candelete ||
				this.canmassprocessing
			)
		},

		// Initialize visible fields
		visibleFields() {
			return this.fields.filter(field => field.visible)
		},
		pageRows() {
			if (this.serverSide) {
				return Array.isArray(this.rowdata) ? this.rowdata : []
			}
			const source = (this.json_data && this.json_data.length)
				? this.json_data
				: (this.rowdata || [])
			const start = (this.currentPage - 1) * this.perPage
			const end = start + this.perPage
			return source.slice(start, end)
		},

		selectionLength() {
			return Array.isArray(this.selected) ? this.selected.length : 0
		},
		shouldShowActions() {
			return (
				this.canedit ||
				this.candelete ||
				this.canviewhistory ||
				this.canviewruleaction ||
				this.canviewaction ||
				this.canedittemplate ||
				this.hascustomactions
			)
		},

		// permissions are stored as "<app label>_<codename>" at login
		canaddvirtualcol() {
			if (!this.virtualcoltarget) {
				return false
			}
			return hasPermission("virtualcolumn_add_virtualcol")
		},
		canuselayout() {
			if (!this.layouttarget || !this.canshowhide) {
				return false
			}
			return hasPermission("virtualcolumn_view_columnlayout")
		},
		// the columns the user can move and hide, the checkbox and actions stay put
		orderableFields: {
			get() {
				return this.fields.filter(field => field.key !== 'selected' && field.key !== 'actions')
			},
			set(list) {
				this.fields = [
					...this.fields.filter(field => field.key === 'selected'),
					...list,
					...this.fields.filter(field => field.key === 'actions'),
				]
				this.storeFields()
			},
		},
		shownColumnsCount() {
			return this.orderableFields.filter(field => field.visible).length
		},
		layoutColumns() {
			return this.fields
				.filter(field => field.key !== 'selected' && field.key !== 'actions')
				.map(field => ({ key: field.key, label: field.label, visible: field.visible }))
		},
	},
	watch: {
		rowdata: function () {
			if (!this.serverSide && Array.isArray(this.rowdata)) {
				this.totalRows = this.rowdata.length
				// Re-sync the export data when the parent replaces the dataset
				// in place (e.g. EOL tile filtering, same instance); otherwise
				// json_data stays on the initial set and "export all" ignores
				// the active filter.
				this.json_data = this.rowdata
			}
			this.refreshStickyHeader()
		},
		isChecked: function () {
			if (this.isChecked) {
				if (this.serverSide) {
					this.selected = [...this.rowdata]
				} else {
					const perPage = this.perPage
					const currentPage = this.currentPage

					const start = (currentPage - 1) * perPage
					const end   = Math.min(start + perPage, this.rowdata.length)

					this.selected = this.rowdata.slice(start, end)
				}
				this.selectedids = this.selected.map(item => item.id)
			} else {
				this.selected = []
				this.selectedids = []
			}
			this.attributePackage()
		},
		'$root.$i18n.locale': function() {
			this.updateColumnLabels(),
			this.updateDateFormat()
		},
		isbusy: function() {
			this.updateDateFormat()
		},
		serverTotalRows(val) {
			if (this.serverSide) {
				this.totalRows = val
			}
		},
		pageResetKey() {
			this.currentPage = 1
		},
		currentPage() {
			this.isChecked = false
			if (this.serverSide) {
				this.emitQueryChange()
			}
			this.refreshStickyHeader()
		},
		perPage() {
			this.updateRowPage()
			this.currentPage = 1
			if (this.serverSide) {
				this.emitQueryChange()
			}
		},
		filter() {
			this.currentPage = 1
			if (this.serverSide) {
				this.emitQueryChangeDebounced()
			}
			// a search is counted once the term has settled, the term itself is never sent
			clearTimeout(this.searchTimer)
			this.searchTimer = setTimeout(() => {
				if (this.filter) trackAction("search", { target: "datatable" })
			}, 400)
		},
		sortByLocal() {
			if (this.serverSide) {
				this.currentPage = 1
				this.emitQueryChangeDebounced();
			}
		},
		sortDescLocal() {
			if (this.serverSide) {
				this.currentPage = 1
				this.emitQueryChangeDebounced();
			}
		},
		showCheckbox(val) {
			this.fields = this.fields.filter(field => field.key !== 'selected')

			if (val) {
				this.fields.unshift({
					key: "selected",
					label: this.$t('generic.selected'),
					sortable: false,
					visible: true,
					disabled: true
				})
			}
		},
		shouldShowActions() {
			this.syncActionsField()
		},
		visibleFields() {
			this.refreshStickyHeader()
		},
		// rebuild in place, recreating the component would close the modal
		// hosted in the header
		rowheader() {
			this.buildFields()
			this.syncActionsField()
			// a column added meanwhile is shown, unless the layout lists it
			if (this.layoutcolumns) {
				this.applyLayout(this.layoutcolumns)
			}
		},
		// a renamed virtual column keeps its key
		fieldlabels() {
			this.updateColumnLabels()
		}
	},
	created() {
		if(this.title == "asset/bases" || this.canaccesspackagedetails) {
			this.redirectto = "asset"
		}
		else if(this.title == "inventory_logs" || this.title == "compliance_results" || this.title == "compliance_eol") {
			this.redirectto = "asset"
		} else {
			this.redirectto = this.title
		}

		if(this.title == "assetgroups") {
			this.deleterte = "asset/groups"
		} else {
			this.deleterte = this.title
		}
		if(this.title == "netdevice") {
			this.deleterte = "netdevices"
		}

		if(this.showCheckbox) {
			this.fields.push({
				key: "selected", 
				label: this.$t('generic.selected'), 
				sortable: false ,
				visible: true,
				disabled: true
			})
		}

		this.buildFields()

		this.syncActionsField()

		if(localStorage.getItem("perPage") != null && localStorage.getItem("perPage") != "") {
			this.perPage = localStorage.getItem("perPage")
		}
	},
	mounted() {
		// Set the initial number of items
		if (this.serverSide) {
			this.totalRows = this.serverTotalRows
		} else {
			this.totalRows = Array.isArray(this.rowdata) ? this.rowdata.length : 0
		}
		// Initialize data to export
		this.json_data = this.rowdata

		this.rowdata.forEach(row => {
			const dateFields = ['last_update', 'last_updated', 'timestamp',
				'date_created','date','last_seen','updated_at','created_at'];
			const dateValue = dateFields.find(field => row[field]);
			if (dateValue) {
				row.last_update_formatted = new Date(row[dateValue]).toLocaleString(this.$i18n.locale);
			}
		});

		this.setupStickyHeader()
	},
	beforeUnmount() {
		this.teardownStickyHeader()
		clearTimeout(this.searchTimer)
	},
	methods: {
		// Build the columns from rowheader, keeping the user's show/hide choices
		buildFields() {
			var key = this.title + "_" + this.templateid

			if(localStorage.getItem(key) != null && localStorage.getItem(key) != "") {
				JSON.parse(localStorage.getItem(key)).forEach( visible => {
					if(visible.key != "selected" && visible.key != "actions") {
						var arrayVisible = visible
						// Initialize CSV export header
						this.json_fields[visible.key] = visible.key
						// Initialize datatable header
						var index = this.fields.findIndex(x => x.key == visible.key);
						if (index === -1) {
							// Translate label
							visible.label = this.fieldLabel(visible.key);
							this.fields.push(arrayVisible);
						}
					}
				})

				// Remove old fields
				this.fields = this.fields.filter(field =>
					field.key === 'selected' ||
					field.key === 'actions' ||
					this.rowheader.includes(field.key)
				)

				// Add new fields
				this.rowheader.forEach(data => {
					if (!this.fields.some(field => field.key === data)) {
						var visible = true
						if (this.hiddenfields && this.hiddenfields.includes(data)) {
							visible = false
						}
						var array = {
							key: data,
							label: this.fieldLabel(data),
							sortable: !(this.nonsortablefields && this.nonsortablefields.includes(data)),
							visible: visible,
							disabled: false
						}
						this.json_fields[data] = data
						this.fields.push(array)
					}
				})

				// Order fields
				const orderedFields = []
				const orderedJsonFields = {}

				const specialFields = this.fields.filter(field => field.key === 'selected' || field.key === 'actions')
				orderedFields.push(...specialFields)

				// the order chosen by the user, the new columns at the end
				const stored = JSON.parse(localStorage.getItem(key)).map(field => field.key)
				this.orderKeys(stored).forEach(key => {
					const field = this.fields.find(f => f.key === key)
					if (field) {
						orderedFields.push(field)
						orderedJsonFields[key] = this.json_fields[key]
					}
				})

				this.fields = orderedFields
				this.json_fields = orderedJsonFields

				// Update local storage key, unless the fields carry a layout
				if (!this.layoutcolumns) {
					localStorage.removeItem(key)
					localStorage.setItem(key, JSON.stringify(this.fields))
				}
			} else {
				Object.values(this.rowheader).forEach( data => {
					var visible = true

					if (this.hiddenfields && this.hiddenfields.includes(data)) {
						visible = false
					}

					var array = {
						key: data,
						label: this.fieldLabel(data),
						sortable: !(this.nonsortablefields && this.nonsortablefields.includes(data)),
						visible: visible,
						disabled: false
					}
				
					// Initialize CSV export header
					this.json_fields[data] = data
				
					// Initialize datatable header
					var index = this.fields.findIndex(x => x.key==data);
					index === -1 ? this.fields.push(array) : null
				})

				this.fields = [
					...this.fields.filter(field => field.key === 'selected'),
					...this.rowheader.map(name => this.fields.find(f => f.key === name)).filter(Boolean),
					...this.fields.filter(field => field.key === 'actions'),
				]
			}

			// local storage only carries visibility, the rest is recomputed
			this.fields.forEach(field => {
				if (field.key === 'selected' || field.key === 'actions') return
				field.sortable = !(this.nonsortablefields && this.nonsortablefields.includes(field.key))
				field.label = this.fieldLabel(field.key)
			})
		},

		fieldLabel(key) {
			if (this.fieldlabels[key]) return this.fieldlabels[key]
			if (this.$te(this.translationkey+key)) return this.$t(this.translationkey+key)
			return (this.$te('generic.'+key)) ? this.$t('generic.'+key) : key
		},

		toggleFieldVisibility(field) {
			if (field.key === "name") return

			field.visible = !field.visible
			this.storeFields()
		},

		// a change made on a layout waits for its save button
		storeFields() {
			if (this.layoutcolumns) return
			localStorage.setItem(
				this.title + "_" + this.templateid,
				JSON.stringify(this.fields)
			)
		},

		showAllFields() {
			this.orderableFields.forEach(field => {
				field.visible = true
			})
			this.storeFields()
		},

		// on a layout, drop the unsaved changes; otherwise back to the table defaults
		resetFields() {
			if (this.layoutcolumns) {
				this.applyLayout(this.layoutcolumns)
				return
			}
			localStorage.removeItem(this.title + "_" + this.templateid)
			this.applyLayout(null)
		},

		// keys still in rowheader keep their stored order, the new ones follow
		orderKeys(stored) {
			const kept = stored.filter(key => this.rowheader.includes(key))
			return [...kept, ...this.rowheader.filter(key => !kept.includes(key))]
		},

		// null goes back to the show/hide choices kept in local storage, a key
		// matching no column (removed, or a virtual column not shared) is skipped
		applyLayout(columns) {
			this.layoutcolumns = columns

			let stored = []
			if (!columns) {
				const saved = localStorage.getItem(this.title + "_" + this.templateid)
				stored = saved ? JSON.parse(saved) : []
			}

			// the layout columns first in their saved order, then the hidden ones
			const order = this.orderKeys(columns || stored.map(item => item.key))
			this.fields = [
				...this.fields.filter(field => field.key === 'selected'),
				...order.map(key => this.fields.find(field => field.key === key)).filter(Boolean),
				...this.fields.filter(field => field.key === 'actions'),
			]

			this.fields.forEach(field => {
				if (field.disabled || field.key === 'name') return
				if (columns) {
					field.visible = columns.includes(field.key)
					return
				}
				const previous = stored.find(item => item.key === field.key)
				field.visible = previous
					? previous.visible
					: !(this.hiddenfields && this.hiddenfields.includes(field.key))
			})
		},
		syncActionsField() {
			this.fields = this.fields.filter(field => field.key !== 'actions')

			if (!this.shouldShowActions) {
				return
			}

			this.fields.push({
				key: "actions",
				label: this.$t('generic.actions'),
				sortable: false,
				visible: true,
				disabled: true,
				thClass: 'sticky-col right actions-col',
				tdClass: 'sticky-col right actions-col'
			})
		},
		setupStickyHeader() {
			if (!this.isSticky) {
				return
			}

			window.addEventListener('scroll', this.handleStickyHeader, { passive: true })
			window.addEventListener('resize', this.handleStickyHeader, { passive: true })
			this.$nextTick(() => {
				this.handleStickyHeader()
			})
		},
		teardownStickyHeader() {
			window.removeEventListener('scroll', this.handleStickyHeader)
			window.removeEventListener('resize', this.handleStickyHeader)
			if (this.stickyHeaderRaf) {
				cancelAnimationFrame(this.stickyHeaderRaf)
				this.stickyHeaderRaf = null
			}
		},
		refreshStickyHeader() {
			if (!this.isSticky) {
				return
			}
			this.$nextTick(() => {
				this.handleStickyHeader()
			})
		},
		getTableElement() {
			const tableRef = this.$refs.selectableTable
			if (!tableRef) {
				return null
			}

			const root = tableRef.$el || tableRef
			if (root?.tagName === 'TABLE') {
				return root
			}
			return root?.querySelector?.('table') || null
		},
		getStickyTopOffset() {
			const header = document.querySelector('header.navbar')
			if (!header) {
				return 0
			}

			const style = window.getComputedStyle(header)
			const isFixedLike = ['fixed', 'sticky'].includes(style.position)
			if (!isFixedLike) {
				return 0
			}

			const rect = header.getBoundingClientRect()
			return rect.bottom > 0 ? rect.bottom : 0
		},
		handleStickyHeader() {
			if (!this.isSticky) {
				return
			}

			if (this.stickyHeaderRaf) {
				cancelAnimationFrame(this.stickyHeaderRaf)
			}

			this.stickyHeaderRaf = requestAnimationFrame(() => {
				this.stickyHeaderRaf = null

				const table = this.getTableElement()
				const thead = table?.querySelector('thead')
				const wrapper = this.$refs.tableWrapper
				const portal = this.$refs.stickyHeaderPortal

				if (!table || !thead || !wrapper || !portal) {
					this.stickyHeaderActive = false
					return
				}

				const tableRect = table.getBoundingClientRect()
				const wrapperRect = wrapper.getBoundingClientRect()
				const headerRect = thead.getBoundingClientRect()
				const topOffset = this.getStickyTopOffset()
				const headerHeight = headerRect.height || 0
				const shouldStick =
					tableRect.top <= topOffset &&
					tableRect.bottom > (topOffset + headerHeight)

				this.stickyHeaderActive = shouldStick

				if (!shouldStick) {
					portal.innerHTML = ''
					return
				}

				this.renderStickyHeader({
					table,
					thead,
					wrapperRect,
					topOffset,
					headerHeight,
				})
			})
		},
		renderStickyHeader({ table, thead, wrapperRect, topOffset, headerHeight }) {
			const portal = this.$refs.stickyHeaderPortal
			const wrapper = this.$refs.tableWrapper
			if (!portal || !wrapper) {
				return
			}

			let cloneTable = portal.querySelector('table')
			if (!cloneTable) {
				cloneTable = document.createElement('table')
				cloneTable.className = table.className
				cloneTable.setAttribute('aria-hidden', 'true')
				portal.innerHTML = ''
				portal.appendChild(cloneTable)
			}

			const cloneHead = thead.cloneNode(true)
			cloneTable.innerHTML = ''
			cloneTable.appendChild(cloneHead)

			const sourceHeaders = Array.from(thead.querySelectorAll('th'))
			const cloneHeaders = Array.from(cloneHead.querySelectorAll('th'))

			sourceHeaders.forEach((header, index) => {
				const width = header.getBoundingClientRect().width
				if (!cloneHeaders[index]) {
					return
				}
				cloneHeaders[index].style.width = `${width}px`
				cloneHeaders[index].style.minWidth = `${width}px`
				cloneHeaders[index].style.maxWidth = `${width}px`
			})

			cloneTable.style.width = `${table.getBoundingClientRect().width}px`
			portal.style.top = `${topOffset}px`
			portal.style.left = `${wrapperRect.left}px`
			portal.style.width = `${wrapperRect.width}px`
			portal.style.height = `${headerHeight}px`

			this.syncStickyHeaderScroll()
		},
		syncStickyHeaderScroll() {
			if (!this.isSticky || !this.stickyHeaderActive) {
				return
			}

			const portal = this.$refs.stickyHeaderPortal
			const wrapper = this.$refs.tableWrapper
			const cloneTable = portal?.querySelector('table')

			if (!portal || !wrapper || !cloneTable) {
				return
			}

			const wrapperRect = wrapper.getBoundingClientRect()
			portal.style.left = `${wrapperRect.left}px`
			portal.style.width = `${wrapperRect.width}px`
			cloneTable.style.transform = `translateX(${-wrapper.scrollLeft}px)`
		},
		// Trigger pagination to update the number of buttons/pages due to filtering
		onFiltered(filteredItems) {
			if (this.serverSide) {
				return
			}
			this.totalRows = filteredItems.length
			this.json_data = filteredItems
			this.currentPage = 1
		},
		toggleRowSelected(row) {
			const index = this.selected.findIndex(v => v.id === row.item.id)
			if (index !== -1) {
				this.onRowUnselected(row.item)
			} else {
				this.onRowSelected(row.item)
			}
		},
		onRowSelected(item) {
			this.selected.push(item)
			this.selectedids.push(item.id)
			this.attributePackage()
		},
		onRowUnselected(item) {
			this.selected.splice(
				this.selected.findIndex(
					v => v.id === item.id
				),
				1
			)
			this.selectedids.splice(
				this.selectedids.indexOf(item.id),
				1
			)
			this.attributePackage()
		},
		reloadDatatable() {
			this.isReloading = true;
			this.selected = []
			this.selectedids = []
			this.isChecked = false
			this.$emit('reloadDatatable')

			setTimeout(() => {
				this.isReloading = false;
			}, 1000);
		},
		getOrdering() {
			if (!this.sortByLocal) return null
			return this.sortDescLocal ? `-${this.sortByLocal}` : this.sortByLocal
		},
		emitQueryChange() {
			if (!this.serverSide) return

			const limit = Number(this.perPage) || 10
			const offset = (Number(this.currentPage) - 1) * limit

			const query = {
				limit,
				offset,
				search: this.filter && this.filter.length ? this.filter : null,
			}

			const ordering = this.getOrdering()
			query.ordering = ordering

			this.$emit('change-query', query)
		},
		emitQueryChangeDebounced: (function () {
			let timeout = null
			return function () {
				if (!this.serverSide) return
				clearTimeout(timeout)
				timeout = setTimeout(() => {
					this.emitQueryChange()
				}, 400)
			}
		})(),
		onSortChanged(ctx) {
			this.sortByLocal = ctx.sortBy
			this.sortDescLocal = ctx.sortDesc
			this.currentPage = 1
			if (this.serverSide) {
				this.emitQueryChange()
			}
		},
		onExportConfirm(mode) {
			if (!this.serverSide) {
				let rows = []

				if (mode === 'selection') {
					rows = this.selected || []
					this.exportRowsLocal(rows, 'selection')
					return
				}

				if (mode === 'current') {
					rows = this.pageRows
					this.exportRowsLocal(rows, 'page')
					return
				}

				rows = (this.json_data && this.json_data.length)
					? this.json_data
					: (this.rowdata || [])
				this.exportRowsLocal(rows, 'all')
				return
			}

			if (mode === 'selection') {
				const rows = this.selected || []
				this.$emit('export', { scope: 'selection', rows })
				return
			}

			if (mode === 'current') {
				const rows = this.pageRows
				this.$emit('export', { scope: 'page', rows })
				return
			}

			this.$emit('export-all', {
				scope: 'all',
				total: this.totalRows,
				filter: this.filter || null,
				ordering: this.getOrdering(),
			})
		},
		exportRowsLocal(rows, scope) {
			if (!rows || !rows.length) {
				return
			}

			const headers = Object.keys(rows[0]).filter((key) => !key.startsWith("__"))
			const csvRows = []

			csvRows.push(headers.join(';'))

			rows.forEach(row => {
				const values = headers.map(h => {
					const val = row[h]
					const v = val != null
						? (typeof val === 'object' ? (val.name ?? val.id ?? '') : String(val))
						: ''
					return `"${v.replace(/"/g, '""')}"`
				})
				csvRows.push(values.join(';'))
			})

			const csv = csvRows.join('\n')
			const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
			const url = URL.createObjectURL(blob)
			const link = document.createElement('a')
			link.href = url
			link.setAttribute('download', `${this.title}_export_${scope}.csv`)
			document.body.appendChild(link)
			link.click()
			link.remove()
			URL.revokeObjectURL(url)
			trackAction("export_csv", { target: scope })
		},
		attributePackage() {
			this.$emit('attributePackage', this.selected)
		},
		onSave() {
			this.$emit('reloadDatatable', this.rowdata)
		},
		goToEditTemplate(id){
			this.$router.push('/configurations/templates/'+id); 
		},
		goToEditSnmpTemplate(id){
			this.$router.push('/configurations/snmp/'+id); 
		},
		goToEditPackage(id){
			this.$router.push('/deployment/packages/'+id); 
		},
		goToNetdevices(id) {
			this.$router.push('/inventory/netdevice/'+id); 
		},
		goToPackageHistory(id){
			this.$router.push('/deployment/history/'+id); 
		},
		goToEditRule(id){
			this.$router.push(this.ruleactionroute+'/'+id);
		},
		useSaveSearch(id) {
			this.$emit('useSaveSearch', id)
		},
		assetsSearch(value1, value2 = null, value3 = null) {
			this.$emit('assetsSearch', [value1, value2, value3])
		},
		updateColumnLabels() {
			this.fields.forEach(field => {
				if (field.key !== 'selected' && field.key !== 'actions') {
					field.label = this.fieldLabel(field.key)
				}
			})
		},
		updateRowPage() {
			localStorage.removeItem("perPage")
			localStorage.setItem("perPage", this.perPage)
			this.refreshStickyHeader()
		},
		updateDateFormat() {
			this.rowdata.forEach(row => {
				const dateFields = ['last_update', 'last_updated', 'timestamp', 
					'date_created', 'date', 'updated_at','last_seen','created_at'];
				const dateValue = dateFields.find(field => row[field]);
				if (dateValue) {
					row.last_update_formatted = new Date(row[dateValue]).toLocaleString(this.$i18n.locale);
				}
			});
		},
		getCellLink(row) {
			const fieldKey = row?.field?.key
			if (!fieldKey) {
				return null
			}

			const link = row?.item?.__cellLinks?.[fieldKey]
			if (!link?.href) {
				return null
			}

			return link
		},
		filterByNetwork(networkId) {
			this.$emit('filter-by-network', networkId);
		},
	}
}
</script>
