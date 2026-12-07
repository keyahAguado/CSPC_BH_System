<script setup>
import { ref, computed, onMounted } from 'vue';
import axios from 'axios';
import TablePager from '../../components/management/TablePager.vue';
import OwnerNav from '../../components/partials/OwnerNav.vue';
import '../../styles/management.css';
import '../../styles/admin-theme.css';
import '../../styles/owner-pages.css';
const result = ref(null), busy = ref(false), error = ref('');
const showDetails = ref(false);
const property = ref('all'), status = ref('all'), from = ref(''), to = ref('');
const money = n => n == null ? 'Unavailable' : new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(n);
const day = seconds => seconds ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(seconds * 1000)) : '';
const dateLabel = seconds => seconds ? new Date(seconds * 1000).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) : '—';
const invalidRange = computed(() => from.value && to.value && from.value > to.value);
const filtered = computed(() => invalidRange.value ? [] : (result.value?.payments || []).filter(p => {
  const date = day(p.paidAt || p.createdAt);
  if ((from.value || to.value) && !date) return false;
  return (property.value === 'all' || (property.value === 'unmatched' ? !p.houseId : String(p.houseId) === property.value)) &&
    (status.value === 'all' || p.status === status.value) && (!from.value || date >= from.value) && (!to.value || date <= to.value);
}));
const page = ref(1), pageSize = ref(5);
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize.value)));
const currentPage = computed(() => Math.min(page.value, pages.value));
const rows = computed(() => filtered.value.slice((currentPage.value - 1) * pageSize.value, currentPage.value * pageSize.value));
const unlinkedCount = computed(() => filtered.value.filter(p => !p.houseId).length);
const statusLabel = s => ({ paid: 'Paid', recorded_verified: 'Previously verified', failed: 'Failed', pending: 'Pending' }[s] || s);
const paid = computed(() => filtered.value.filter(p => p.status === 'paid'));
const total = field => (!result.value?.providerAvailable || filtered.value.some(p => p.source === 'system')) ? null : paid.value.some(p => p[field] == null) ? null : paid.value.reduce((sum, p) => sum + p[field], 0);
async function load() {
  if (busy.value) return;
  busy.value = true; error.value = ''; result.value = null;
  try { const { data } = await axios.get('/api/owner/direct-payments/history', { headers: { Authorization: 'Bearer ' + sessionStorage.getItem('cspc_token') } }); result.value = data; page.value = 1; }
  catch (e) { error.value = e.response?.data?.message || 'Could not load payment history. Please try again.'; }
  finally { busy.value = false; }
}
onMounted(load);
</script>

<template>
  <div class="management-page owner-page"><OwnerNav />
    <main id="management-content" class="management-content ph-page">
      <header><div><h1>Payment history</h1><p>PayMongo transactions and previously verified system payment records.</p></div><button type="button" :disabled="busy" @click="load">{{ busy ? 'Loading…' : 'Refresh payments' }}</button></header>
      <p v-if="error" role="alert" class="ph-warning">{{ error }}</p>
      <p v-if="busy" role="status">Retrieving payment records…</p>
      <template v-if="result">
        <p class="ph-note"><strong>{{ result.mode === 'test' ? 'TEST MODE — no real money' : 'LIVE MODE' }}</strong><span v-if="result.fetchedAt"> · Updated {{ new Date(result.fetchedAt).toLocaleString('en-PH') }}</span></p>
        <p v-if="!result.connected" class="ph-warning">No merchant connection in this payment mode. <router-link to="/owner/payments">Open Online payments</router-link>.</p>
        <p v-if="result.warning" role="status" class="ph-warning">{{ result.warning }}</p><p v-if="result.providerAvailable && !result.complete" role="status" class="ph-warning">Only part of the merchant history was retrieved. Totals below cover the retrieved records, not the entire account history.</p>
        <aside v-if="unlinkedCount" class="ph-context"><i class="fa-solid fa-circle-info" aria-hidden="true"></i><div><strong>{{ unlinkedCount }} payments not linked to a local booking</strong><p>These transactions exist in the connected PayMongo account, but their payment IDs are not saved against a booking in this database. Older sandbox tests or payments outside this system may appear here. They are included in account totals, but excluded when a specific property is selected.</p></div></aside><div class="ph-filters">
          <label>Boarding house<select v-model="property" @change="page = 1"><option value="all">All properties & account payments</option><option v-for="h in result.properties" :key="h.id" :value="String(h.id)">{{ h.name }}</option><option value="unmatched">Not linked to a booking</option></select></label>
          <label>Status<select v-model="status" @change="page = 1"><option value="all">All statuses</option><option v-for="s in [...new Set(result.payments.map(p => p.status))]" :key="s" :value="s">{{ statusLabel(s) }}</option></select></label>
          <label>From (PHT)<input v-model="from" type="date" @change="page = 1"></label><label>To (PHT)<input v-model="to" type="date" @change="page = 1"></label>
        </div>
        <p v-if="invalidRange" role="alert" class="ph-warning">From must be on or before To.</p>
        <div class="ph-summary"><section><h2>Payments in this view</h2><strong>{{ filtered.length }}</strong><small>{{ paid.length }} provider-paid transactions</small></section><section><h2>Gross collected</h2><strong>{{ money(total('amount')) }}</strong></section><section><h2>PayMongo fees</h2><strong>{{ money(total('fee')) }}</strong></section><section><h2>Provider net amount</h2><strong>{{ money(total('netAmount')) }}</strong></section></div>
        <details class="ph-explanation"><summary>How to read these totals and records</summary><p class="ph-note">System-recorded verified payments prove previous verification, not current refund status. Their actual amounts, fees and payment dates were not retained; these stay unavailable. Date filters exclude records with unknown dates. Totals are unavailable when system-only records are included. Provider totals follow the filters and include paid transactions only. Net amount is PayMongo’s reported value, not rental profit or confirmation of a payout. Collections may include refundable deposits. Refunds are listed separately. Unmatched payments cannot be assigned to a property automatically. Date filters use payment date, or creation date when unpaid.</p></details>
        <div class="ph-record-heading"><div><h2>Transactions</h2><span>{{ filtered.length }} records in this view</span></div><label><input v-model="showDetails" type="checkbox"> Show accounting details</label></div><TablePager :page="currentPage" :total-pages="pages" :start="filtered.length ? (currentPage - 1) * pageSize + 1 : 0" :end="Math.min(currentPage * pageSize, filtered.length)" :total="filtered.length" :per-page="pageSize" :options="[5, 10, 25, 50]" noun="transactions" position="top" @update:page="page = $event" @update:per-page="pageSize = $event; page = 1" /><div class="ph-table" tabindex="0" role="region" aria-label="Payment transactions, scroll horizontally for more columns">
          <table>
            <caption class="ph-caption">{{ result.mode === 'test' ? 'Sandbox transactions — no real money' : 'Merchant payment transactions' }}</caption>
            <thead><tr><th scope="col">Transaction date <small>PHT</small></th><th scope="col">Rental &amp; resident</th><th scope="col">Booking / payment reference</th><th scope="col">Status</th><th scope="col">Collected</th><th v-if="showDetails" scope="col">Agreed upfront</th><th v-if="showDetails" scope="col">Fee</th><th scope="col">Provider net</th><th v-if="showDetails" scope="col">Refunded</th></tr></thead>
            <tbody>
              <tr v-for="p in rows" :key="p.id">
                <td class="ph-date-cell"><span>{{ dateLabel(p.paidAt || p.createdAt) }}</span><small>{{ p.paidAt ? 'Payment date' : p.createdAt ? 'Creation date' : 'Date not retained' }}</small></td>
                <td class="ph-rental-cell"><strong>{{ p.property || 'Account payment' }}</strong><span v-if="p.student">{{ p.student }}<small v-if="p.room"> · Room {{ p.room }}</small></span><span v-else class="ph-unlinked">No linked booking in this database</span></td>
                <td class="ph-reference-cell"><strong>{{ p.reference || 'No booking reference' }}</strong><details class="ph-payment-id"><summary :title="p.id">{{ p.id.length > 22 ? p.id.slice(0, 12) + '…' + p.id.slice(-6) : p.id }} <span>View ID</span></summary><code>{{ p.id }}</code></details></td>
                <td><span class="ph-status" :class="{ 'is-paid': p.status === 'paid' }"><i v-if="p.status === 'paid'" class="fa-solid fa-check" aria-hidden="true"></i> {{ statusLabel(p.status) }}</span><small class="ph-source">{{ p.source === 'system' ? 'Saved verification record' : 'PayMongo record' }}</small></td>
                <td class="ph-amount-cell">{{ money(p.amount) }}</td><td v-if="showDetails">{{ money(p.agreedAmount) }}</td><td v-if="showDetails">{{ money(p.fee) }}</td><td class="ph-net-cell">{{ money(p.netAmount) }}</td><td v-if="showDetails">{{ money(p.refundedAmount) }}</td>
              </tr>
              <tr v-if="!rows.length"><td :colspan="showDetails ? 9 : 6" class="ph-empty"><i class="fa-regular fa-file-lines" aria-hidden="true"></i><strong>No transactions in this view</strong><span>Choose another property or widen the date and status filters.</span></td></tr>
            </tbody>
          </table>
        </div>
        <TablePager :page="currentPage" :total-pages="pages" :start="filtered.length ? (currentPage - 1) * pageSize + 1 : 0" :end="Math.min(currentPage * pageSize, filtered.length)" :total="filtered.length" :per-page="pageSize" :options="[5, 10, 25, 50]" noun="transactions" position="bottom" @update:page="page = $event" @update:per-page="pageSize = $event; page = 1" />
      </template>
    </main>
  </div>
</template>

<style scoped>
.ph-page{padding:24px;min-width:0}.ph-page header,.ph-pagination{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}.ph-page h1{font-size:28px;font-weight:750;color:#193b63}.ph-page p{line-height:1.7;margin:12px 0}.ph-filters,.ph-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:20px 0}.ph-filters label{display:grid;gap:6px;font-size:13px}.ph-page select,.ph-page input,.ph-page button{border:1px solid #cad8e8;border-radius:9px;padding:10px;background:white;color:#193b63;font:inherit}.ph-page button{cursor:pointer}.ph-page button:disabled{opacity:.5;cursor:default}.ph-page :focus-visible{outline:3px solid #60a5fa;outline-offset:2px}.ph-summary section{background:white;border:1px solid #dce6f3;padding:18px;border-radius:12px}.ph-summary h2{font-size:12px;color:#526b89}.ph-summary strong{display:block;font-size:22px;margin-top:8px}.ph-note{font-size:12px;color:#526b89}.ph-warning{padding:12px;background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;border-radius:8px}.ph-table{overflow:auto;background:white;border:1px solid #dce6f3;border-radius:10px}.ph-table table{width:100%;border-collapse:collapse;text-align:left;font-size:13px}.ph-table th,.ph-table td{padding:12px;border-bottom:1px solid #e5edf7;vertical-align:top}.ph-table th{background:#f4f7fc;white-space:nowrap}.ph-table small{overflow-wrap:anywhere}.ph-pagination{margin-top:16px}@media(max-width:900px){.ph-filters,.ph-summary{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:480px){.ph-page{padding:14px}.ph-filters,.ph-summary{grid-template-columns:1fr}}
.ph-record-heading{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin:24px 0 12px}.ph-record-heading h2{font-size:16px;font-weight:700;color:#193b63}.ph-record-heading span{font-size:12px;color:#617690}.ph-record-heading label{display:flex;align-items:center;gap:8px;font-size:12px;color:#526b89}.ph-record-heading input{width:16px;height:16px;accent-color:#215bcc}.ph-table td{font-size:12px}.ph-table th:nth-child(n+5){text-align:right}@media(max-width:900px){.ph-summary section{padding:14px 18px}.ph-summary section:nth-child(2){border-right:0}}@media(max-width:480px){.ph-summary section{border-right:0;border-bottom:1px solid #e5edf7}.ph-summary section:last-child{border-bottom:0}}
</style>

<style scoped>
.ph-page{max-width:1600px;margin:0 auto;padding:30px 28px 60px}.ph-page header{padding-bottom:22px;border-bottom:1px solid #dce6f3;margin-bottom:18px}.ph-page header button{background:#215bcc;color:#fff;border-color:#215bcc;font-size:13px;font-weight:650;padding:12px 18px}.ph-page header button:hover:not(:disabled){background:#17479f}.ph-page header p{margin-bottom:0;color:#526b89}.ph-context{display:flex;align-items:flex-start;gap:12px;background:transparent;border:0;border-left:2px solid #a9bdd7;border-radius:0;padding:6px 14px;margin:18px 0;color:#294e7e;font-size:13px}.ph-context>i{margin-top:3px;font-size:17px}.ph-context p{margin:5px 0 0;font-size:12px;line-height:1.7}.ph-filters{padding:18px;background:#fff;border:1px solid #dce6f3;border-radius:12px;align-items:end}.ph-filters label{font-size:12px;font-weight:600}.ph-filters select,.ph-filters input{min-height:44px;width:100%;min-width:0;box-sizing:border-box;font-size:13px}.ph-summary{gap:0;background:#fff;border:1px solid #dce6f3;border-radius:8px;padding:20px 0}.ph-summary section{border:0;border-right:1px solid #e5edf7;border-radius:0;padding:0 22px;background:transparent;box-shadow:none}.ph-summary section:last-child{border-right:0}.ph-summary strong{font-size:clamp(18px,1.8vw,27px);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.ph-summary small{display:block;margin-top:6px;color:#617690;font-size:11px}.ph-explanation{border:1px solid #dce6f3;border-radius:10px;background:#fff;padding:12px 16px;margin-bottom:20px}.ph-explanation summary{cursor:pointer;color:#365b8b;font-size:12px;font-weight:650}.ph-table th{font-size:11px;letter-spacing:.02em;color:#526b89;padding:15px 14px}.ph-table td{padding:16px 14px;line-height:1.7}.ph-table tbody tr:hover{background:#f8faff}.ph-table td:nth-child(n+5){text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.ph-table td:nth-child(3) small{font-family:monospace;font-size:10px;color:#617690}.ph-status{display:inline-block;padding:0;border:0;background:transparent;border-radius:0;font-size:11px;font-weight:650;white-space:nowrap}.ph-status.is-paid{background:transparent;color:#17643d}.ph-source{display:block;color:#617690;font-size:10px;margin-top:4px}.ph-pagination{font-size:12px;color:#526b89}.ph-pagination span{margin-right:auto}.ph-pagination button{font-size:12px;min-height:40px}@media(max-width:640px){.ph-page{padding:20px 14px 90px}.ph-page header{align-items:flex-start}.ph-page h1{font-size:25px}.ph-context{padding:14px}.ph-filters{padding:14px}.ph-summary strong{font-size:23px}}

.ph-table{border-radius:8px}.ph-table table{min-width:850px}.ph-caption{text-align:left;padding:12px 16px;border-bottom:1px solid #e5edf7;font-size:11px;color:#617690;background:#fff}.ph-table th{font-weight:650;background:#f7f9fc;padding:13px 16px}.ph-table th small{font-size:10px;margin-left:4px;font-weight:400}.ph-table td{padding:18px 16px;vertical-align:middle}.ph-table tbody tr:last-child td{border-bottom:0}.ph-date-cell{min-width:145px}.ph-date-cell>span{display:block;font-size:12px;color:#29425f}.ph-date-cell>small{display:block;font-size:10px;color:#7a899b;margin-top:4px}.ph-rental-cell{min-width:185px}.ph-rental-cell>strong,.ph-reference-cell>strong{display:block;color:#29425f;font-size:12px;font-weight:650}.ph-rental-cell>span{display:block;font-size:12px;margin-top:4px}.ph-rental-cell .ph-unlinked{color:#738296;font-size:11px;max-width:190px}.ph-reference-cell{min-width:190px}.ph-payment-id{margin-top:6px}.ph-payment-id summary{cursor:pointer;font-family:monospace;font-size:10px;color:#617690;list-style:none}.ph-payment-id summary span{font-family:Arial,sans-serif;margin-left:5px;text-decoration:underline;text-underline-offset:3px}.ph-payment-id code{display:block;max-width:220px;overflow-wrap:anywhere;white-space:normal;padding:8px;background:#f4f7fb;border:1px solid #e1e8f0;border-radius:5px;margin-top:6px;font-size:10px;user-select:all}.ph-status{font-size:11px;font-weight:650}.ph-status i{font-size:10px;margin-right:3px}.ph-source{white-space:nowrap}.ph-amount-cell{font-weight:700;color:#213b59}.ph-net-cell{font-weight:600}.ph-table td.ph-empty{text-align:center!important;padding:45px 20px;white-space:normal}.ph-empty>i,.ph-empty>strong,.ph-empty>span{display:block}.ph-empty>i{font-size:24px;color:#9badc4;margin-bottom:12px}.ph-empty>strong{font-size:14px;color:#36516f}.ph-empty>span{font-size:12px;color:#738296;margin-top:6px}@media(max-width:640px){.ph-table td{padding:14px 12px}.ph-table th{padding:12px}.ph-caption{font-size:10px}}

.ph-table{padding-inline:12px;box-sizing:border-box}.ph-table th:last-child,.ph-table td:last-child{padding-right:30px}.ph-table th:first-child,.ph-table td:first-child{padding-left:18px}.ph-page :deep(.tp-bar){background:#fff;padding:14px 18px;gap:14px;border:1px solid #dce6f3;flex-wrap:wrap}.ph-page :deep(.tp-bar.is-top){border-radius:8px 8px 0 0;border-bottom:0}.ph-page :deep(.tp-bar.is-bottom){border-radius:0 0 8px 8px;border-top:0;margin-bottom:24px}.ph-table{border-radius:0}.ph-page :deep(.tp-pages){flex-wrap:wrap}.ph-page :deep(.tp-info){flex-wrap:wrap}@media(max-width:640px){.ph-table{padding-inline:6px}.ph-table th:last-child,.ph-table td:last-child{padding-right:24px}.ph-page :deep(.tp-bar){padding:12px}}
</style>
