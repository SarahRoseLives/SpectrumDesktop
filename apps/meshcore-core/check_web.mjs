import createMeshCoreModule from '../meshcore-app/meshcore_core.mjs';

const core = await createMeshCoreModule();
if (!core._mc_init(7, 62500, 250000, 3)) {
	throw new Error(`init failed: ${core.UTF8ToString(core._mc_error())}`);
}
const publicKey = Uint8Array.from([
	0x8b, 0x33, 0x87, 0xe9, 0xc5, 0xcd, 0xea, 0x6a, 0xc9, 0xe5, 0xed, 0xba, 0xa1, 0x15,
	0xcd, 0x72
]);
const label = new TextEncoder().encode('Public');
const labelPtr = core._malloc(label.length + 1);
const keyPtr = core._malloc(publicKey.length);
core.HEAPU8.set(label, labelPtr);
core.HEAPU8[labelPtr + label.length] = 0;
core.HEAPU8.set(publicKey, keyPtr);
const hash = core._mc_add_key(labelPtr, keyPtr, publicKey.length);
core._free(labelPtr);
core._free(keyPtr);
if (hash !== 0x11) throw new Error(`public channel hash was 0x${hash.toString(16)}, expected 0x11`);

const samples = 250000;
const iq = core._malloc(samples * 2);
if (!iq) throw new Error('could not allocate IQ buffer');
for (let i = 0; i < samples; i += 1) {
	core.HEAPU8[iq + i * 2] = 127;
	core.HEAPU8[iq + i * 2 + 1] = 127;
}
core._mc_feed(iq, samples * 2);
core._free(iq);
const stats = JSON.parse(core.UTF8ToString(core._mc_stats()));
if (stats.packets !== 0 || stats.captures !== 0) throw new Error('silence produced packets');
console.log(`meshcore core ok: public=0x${hash.toString(16)} stats=${JSON.stringify(stats)}`);
