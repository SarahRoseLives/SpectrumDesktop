import createMeshCoreTrxModule from '../meshcore-trx-app/meshcore_trx_core.mjs';

const core = await createMeshCoreTrxModule();
const seed = new Uint8Array(32);
for (let i = 0; i < seed.length; i += 1) seed[i] = i;
const seedPtr = core._malloc(seed.length);
core.HEAPU8.set(seed, seedPtr);
const name = new TextEncoder().encode('MeshCoreTRX');
const namePtr = core._malloc(name.length + 1);
core.HEAPU8.set(name, namePtr);
core.HEAPU8[namePtr + name.length] = 0;
if (!core._mcx_init(seedPtr, seed.length, namePtr, 0, 0, 0, 0, 7, 62500, 8, 3)) {
	throw new Error(core.UTF8ToString(core._mcx_error()));
}
if (typeof core._mcx_configure !== 'function' || typeof core._mcx_clear_tx !== 'function') {
	throw new Error('MeshCoreTRX core exports are incomplete');
}
const pub = core.UTF8ToString(core._mcx_pub());
if (!/^[0-9a-f]{64}$/.test(pub)) throw new Error(`invalid public key: ${pub}`);
const text = new TextEncoder().encode('check');
const textPtr = core._malloc(text.length + 1);
core.HEAPU8.set(text, textPtr);
core.HEAPU8[textPtr + text.length] = 0;
core._mcx_send_group(0, textPtr);
core._mcx_poll_tx();
if (core._mcx_tx_len() <= 0) throw new Error('no TX IQ generated');
const state = JSON.parse(core.UTF8ToString(core._mcx_state()));
if (!Array.isArray(state.messages) || state.messages.length === 0) throw new Error('no outgoing message state');
core._mcx_clear_tx();
if (core._mcx_tx_len() !== 0) throw new Error('TX buffer was not cleared');
if (!core._mcx_configure(7, 62500, 8, 3)) throw new Error('configure failed');
if (!core._mcx_set_role(1) || !core._mcx_set_role(0)) throw new Error('role switch failed');
console.log(`MeshCoreTRX core ok: ${pub.slice(0, 12)}…, tx=${core._mcx_tx_len()} bytes`);
core._free(textPtr);
core._free(namePtr);
core._free(seedPtr);
