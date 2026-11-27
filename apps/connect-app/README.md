# Connect dynamic app

Group-centered community app for SpectrumDesktop.

## Features

- My Groups, Discover Groups, Group Conversations, Group Activity, and My Profile.
- Public group discovery and immediate joins.
- Private groups with single-use invitation redemption.
- Group text chat with unread state, live SSE updates, and polling fallback.
- Owner/moderator roles, invites, ownership transfer, member removal, and group settings.
- Profile callsign, Maidenhead grid, bio, avatar, and private-by-default activity preferences.
- Activity previews explain exactly what each category shares.
- Reports, blocking, and admin moderation through the Admin app.

## Runtime

- Uses the shell-provided API origin and the account session cookie.
- Requires verified email for writes.
- App-local state is limited to UI state; profiles, groups, messages, and activity live in Postgres.
- Avatars are stored under the API media directory and backed up with apps.

## Publish

```sh
pnpm app:publish apps/connect-app --visibility admin --rollout 0
```

The app has no runtime build step.
