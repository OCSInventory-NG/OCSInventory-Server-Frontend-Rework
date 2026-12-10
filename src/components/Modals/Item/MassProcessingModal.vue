<template>
	<div id="mass-processing-modal">
		<div 
			class="col-auto ms-auto"
		>
			<button 
				:title="$t('accountinfo.massprocessing')"
				class="form-control btn datatable-btn"
				@click="
					(items.length > 0) ? massprocessingmodal = true : emptyselection = !emptyselection,
					loadData()
				"
			>
				<font-awesome-icon 
					:icon="['fas', 'tag']"
				/>
			</button>
		</div>
		<b-modal 
			v-model="massprocessingmodal"
			:title="$t('accountinfo.massprocessing')"
			hide-footer
			modal-class="custom-modal"
			size="xl"
			@shown="telemetry.onShown"
			@hide="telemetry.onHide"
		>
			<template #header="{ close }">
				<h5 class="modal-title">
					{{ $t('accountinfo.massprocessing') }}
				</h5>
				<b-button
					size="sm"
					variant="outline-danger"
					@click="close()"
				>
					<font-awesome-icon
						:icon="['fas', 'xmark']"
						size="1x"
					/>
				</b-button>
			</template>
			<Accountinfo
				:canedit="true"
				:massprocessing="true"
				:slug="(type == 'ASSET') ? 'inventory_base.inventorybase' : 'netdevice.netdevice'"
				:items="items"
				:type="type"
				@reload-datatable="reloadDatatable"
			/>
		</b-modal>
		<b-modal 
			v-model="emptyselection"
			:title="$t('accountinfo.massprocessing')"
			hide-footer
			modal-class="custom-modal"
			size="lg"
			@shown="emptySelectionTelemetry.onShown"
			@hide="emptySelectionTelemetry.onHide"
		>
			<template #header="{ close }">
				<h5 class="modal-title">
					{{ $t('accountinfo.massprocessing') }}
				</h5>
				<b-button 
					size="sm" 
					variant="outline-danger" 
					@click="close()"
				>
					<font-awesome-icon 
						:icon="['fas', 'xmark']"
						size="1x"
					/>
				</b-button>
			</template>
			<div>
				<Alert 
					:message="$t('message.no_selection')" 
					variant="warning"
				/>
			</div>
		</b-modal>
	</div>
</template>

<script>
import { modalTelemetry } from "@/telemetry"

export default {
	name: "MassProcessingModal",
	props: {
		items: { type: Array, default: () => [] },
		type: {type: String, default: "ASSET"}
	},
	emits: ["reloadDatatable"],
	data() {
		return {
			errored: false,
			errormsg: null,

			successed: false,

			emptyselection: false,
			massprocessingmodal: false,
			
			loadingcreate: false,
			telemetry: modalTelemetry("mass_processing"),
			emptySelectionTelemetry: modalTelemetry("mass_processing_empty_selection"),
		}
	},
	watch: {
		successed: function() {
			setTimeout(() => {
				this.massprocessingmodal = false
				this.successed = false
				this.$emit('reloadDatatable')
			}, 100)
		}
	},
	methods: {
		loadData() {
			this.errormsg = null
			this.errored = false
		},
		reloadDatatable() {
			this.successed = true
		} 
	}
}
</script>