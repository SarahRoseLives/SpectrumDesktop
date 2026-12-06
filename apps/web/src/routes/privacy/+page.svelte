<script lang="ts">
	import LegalLayout from '../../lib/components/LegalLayout.svelte';
</script>

<svelte:head>
	<title>Privacy Policy · SpectrumDesktop</title>
</svelte:head>

<LegalLayout title="Privacy Policy">
	<p>
		This policy describes the information SpectrumDesktop processes to provide accounts, billing,
		device access, and the desktop service.
	</p>
	<h2>Information we collect</h2>
	<ul>
		<li>Account name, email address, password hash, and account preferences.</li>
		<li>
			Session records, approximate connection metadata, browser user agent, and security audits.
		</li>
		<li>
			Stripe customer and subscription identifiers and billing status. Card details are handled by
			Stripe, not our servers.
		</li>
		<li>Desktop layouts, catalog selections, and app settings tied to your account.</li>
		<li>
			Account activity needed for operations and product analytics: app identifiers, workspace
			numbers, timestamps, session duration, and a coarse device class. We do not record window
			titles, file contents, frequencies, keystrokes, or app content.
		</li>
		<li>Premium-app preview usage, requested plan state, and billing status.</li>
		<li>Operational logs, request IDs, error information, and rate-limit records.</li>
	</ul>
	<h2>How we use it</h2>
	<p>
		We use this information to authenticate you, provide and restore your workspace, enforce free
		and premium access, track premium-app previews, process billing, prevent abuse, troubleshoot
		failures, send account emails such as verification and password reset, and understand aggregate
		product usage and reliability.
	</p>
	<h2>Service providers</h2>
	<p>
		Stripe processes payments. Resend delivers transactional email. The hosting provider supplies
		the server infrastructure and backups. These providers receive only the information needed for
		their function.
	</p>
	<h2>Retention and security</h2>
	<p>
		We retain account information while your account is active and for a reasonable period afterward
		for backups, security, and legal obligations. Passwords are hashed with Argon2id, session tokens
		are stored as hashes, and billing and email credentials are encrypted at rest.
	</p>
	<h2>Your choices</h2>
	<p>
		You can update your password and revoke sessions in Settings. To request account export,
		correction, or deletion, contact <a href="mailto:support@spectrumdesktop.com">
			support@spectrumdesktop.com
		</a>.
	</p>
	<h2>Cookies</h2>
	<p>
		SpectrumDesktop uses a first-party, HTTP-only session cookie for authentication. Stripe may set
		cookies during checkout or billing-portal flows.
	</p>
</LegalLayout>
