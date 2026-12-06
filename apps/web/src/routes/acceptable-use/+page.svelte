<script lang="ts">
	import LegalLayout from '../../lib/components/LegalLayout.svelte';
</script>

<svelte:head>
	<title>Acceptable Use · SpectrumDesktop</title>
</svelte:head>

<LegalLayout title="Acceptable Use">
	<p>
		SpectrumDesktop is for lawful radio, signal, and technical work. You are responsible for
		ensuring that you have the right to receive, decode, store, or share any signal or data you
		access with your hardware.
	</p>
	<h2>Do not use SpectrumDesktop to</h2>
	<ul>
		<li>
			Intercept communications without authorization or otherwise violate radio, wiretap, privacy,
			or spectrum laws.
		</li>
		<li>
			Transmit, distribute, or store malware, unlawful content, or data you do not have permission
			to handle.
		</li>
		<li>
			Attack, overload, scrape, or attempt to bypass authentication, rate limits, entitlements, or
			another account's isolation.
		</li>
		<li>Resell, sublicense, or provide the service to third parties without written permission.</li>
		<li>Interfere with another user's workspace, devices, sessions, or app data.</li>
	</ul>
	<h2>Hardware and entitlements</h2>
	<p>
		Device access is permissioned through the browser. Do not attempt to bypass device ownership,
		account entitlements, or server-side access checks. App code may be inspected, but paid access
		is enforced by the service.
	</p>
	<h2>Enforcement</h2>
	<p>
		We may suspend or terminate accounts that violate this policy and may preserve relevant audit
		records. Report abuse or security issues to
		<a href="mailto:support@spectrumdesktop.com">support@spectrumdesktop.com</a>.
	</p>
</LegalLayout>
