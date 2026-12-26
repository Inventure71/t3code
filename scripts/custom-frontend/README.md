# T3 Code Custom Frontend

The refresh script records the stock Nightly this branch is based on.
The installed app provides the backend, desktop permissions, connections and
T3 Connect sign-in. See [Custom frontends on desktop](../../docs/user/custom-frontends.md).

## Portable desktop build (Windows, Linux and macOS)

Use a checkout matching the installed T3 Nightly. With the repository's Node and Vite+ tools installed, run these commands at the repository root:

```sh
vp i --frozen-lockfile
vp run build:custom
```

Open **View → Use Custom Frontend…** in T3 Code (press Alt to reveal the menu on Windows or Linux). Select the printed folder, `.t3/desktop-frontend`, and choose **Trust and Use**. Save drafts before switching. Each desktop remembers its own choice. **View → Restore Bundled Frontend** switches back.

To update, use the matching revision of the fork and repeat the two commands. T3 watches the same folder. The build stages the new files before replacing the previous portable build. Each desktop keeps its own preferences and builds Forecast history from observations. The portable build skips Gloss and excludes the private Mac history snapshot and Gloss credentials. Never distribute a private Mac build.

Use Ctrl+Alt+F for Focus and Ctrl+Alt+J for Needs you on Windows and Linux. The shortcuts below use Mac notation. Connecting to a remote environment leaves the interface on the viewing device unchanged.

## Private Mac build with optional Gloss

```sh
scripts/custom-frontend/refresh
```

Open **View → Use Custom Frontend…** in stock T3 Code, paste the absolute
`apps/web/dist` folder printed by the command, and choose **Trust and Use**.
Use **View → Restore Bundled Frontend** to switch back. Save unsent drafts
before switching frontends.

Select **Ripple Live** in **Settings → Appearance**. Saved Ripple Through
the Grain selections open as Ripple Live. The animation is built into the
frontend and honors Reduce Motion.

In **Settings → Custom → Ripple**, browse Water, Nature, Abstract and Art.
Choosing a category filters the gallery. **Rotation library** changes which
scenes cycle automatically. Skips and favorites apply within that library.

The four libraries contain ten scenes each. Art includes five original
scenes and five paintings. The three original painting fields are described in
`scripts/custom-frontend/art-fields.swift`. The two additional 256 × 224 fields
encode [The Scream](https://commons.wikimedia.org/wiki/File:The_Scream_by_Edvard_Munch,_1893_-_Nasjonalgalleriet.png)
and [Composition VIII](https://commons.wikimedia.org/wiki/File:Wassily_Kandinsky_Composition_VIII.jpg)
as six-bit glyph densities. The same renderer draws every scene from its grid and palette.

**Enable events** is on by default. Each scene has its own occasional effect.
For example, Tesseract creates mirror cubes and Hanging Falls gets a cloudburst.
Choose **Normal** (2–8 minutes), **Demo** (12–22 seconds) or **Rare**
(10–20 minutes). Each delay counts visible playback time. Changing the scene
or frequency restarts the countdown. Turning events off leaves the ordinary
scene motion and input reactions in place.

**Scroll response** controls how strongly the scene reacts to the trackpad or
mouse wheel. Choose Off, Subtle, Normal or Strong. Scroll gestures still reach
the app. Zoom gestures do not drive the scene.

Choose a scene in the gallery or the menu. With
**Auto-switch scenes** on, a manual choice lasts until the displayed switch
time. With it off, the scene stays selected. **Edit schedule** expands the
eight daily switch times, and **Reset times** restores the default schedule.
Use **Favorite** and **Skip in rotation** to curate the rotation. **Rotate
favorites only** becomes available once you have a favorite. You can still
select an excluded scene manually.

Try a scene directly in the preview. Its typing field always reacts and
acts as a solid surface. The interaction switches below control the chat.
Set **Intensity** to zero to pause rendering. Choose a **Normal** speed
and a slower **Reduced motion** speed (24 and 10 fps by default). Both
battery saving and inactivity use the same reduced speed. When both apply,
the scene stays at that speed until both conditions clear. The macOS
Reduce Motion accessibility setting still makes the background static.

**Battery saver** defaults to **When unplugged**. Choose **Low battery** to
slow down only when unplugged at or below your chosen percentage (20% by
default). **Always** and **Never** override the battery trigger. **When idle**
works independently. Set the delay from 1 to 120 seconds. Typing, scrolling
or clicking ends idle time.

Try clicking to feed the fish in **Koi Pond**, plant a flower in **Night Garden**
or scatter sparks in **Meteor Shower**. Drag across **Dunes** to move the sand,
or follow the glowing paths in **Circuit Board** to send a pulse along them.

Click to add warm wax in **Lava Lamp** and drag to draw it out. Guide **Moon
Jellies** with a drag, or move the black hole in **Event Horizon**. In
**Snowfall**, brush snow off the tops of messages. In **Fireworks**, click
to set off a burst or drag to leave a trail of sparks.

**Pointer ripples** offers **Off**, **Click & drag**, and **Hover, click & drag**.
**Typing ripples** adds small, scene-specific effects along the top of the composer.
**Reflect off messages and previews** makes them, the composer and the thread
details card act as solid surfaces: waves, air, sparks and wax hit them and go
around them instead of passing through. An open right panel ends the scene at
its edge. Solid replies use the entire card. On transparent replies, Ripple follows
the rendered lines. Clicking a covered part of the scene sends the pulse
to the nearest visible edge.

## Gloss

Open **Settings → Custom → Gloss** to choose text colors, highlights or off
separately for replies and prompts. Reduce **Highlight density** for fewer
marks. Hold ⌘⌥⇧ for 300 ms to see the original formatting. Release a key
or press another key to restore Gloss. Use **Hold to hide Gloss** to
change the shortcut or turn it off. Hover over a mark to see its category.
Choose **exp-sol** under **T3 presets** for light emphasis and color on
outcomes, facts, and selected terms and subjects. Expand **Customize style** to tune the
preset’s colors and confidence settings. Choose an example or an excerpt from
the last completed exchange you viewed in this window. Select
**Compare** to see it with the saved and draft styles. **Save style**
applies the draft to your chats. The frontend requests Gloss's **latest**
model with the original Markdown, including code and link syntax. T3 uses the
returned label offsets to color rendered prose. Gloss saves its API requests
in its local history. When Gloss reports a different model name or digest, T3
refreshes visible formatting and examples. Turning off **Warm recent replies**
stops history observation.

For a finished assistant reply, select text and choose **Correct highlights**. Inside the editor, click a mark to select it. The highlighter beside the reply actions opens the same editor for a whole-reply comment. Select another phrase in the preview to widen a correction. Use **Text** and **Highlight** to change ink and background separately. **Clear** removes the selected color layer. Toggle bold, italic, strikethrough, dimming and softer tints independently. With focus in the preview, use ⌘B or ⌘I for bold or italic. **Line style** and the indent buttons change supported prose lines. Checkbox styles are visual only. Code and interactive tasks retain their original content. Choose **Save feedback** to submit. **Undo saved feedback** withdraws the last submission for this revision. Gloss keeps withdrawn records for retry safety.

The editor needs Gloss reader feedback v1 and enabled reply formatting. Older color-only services retain the original single color control. It uses T3’s local dictation when configured, with cleanup disabled. Only an explicit save sends the original Markdown, visible marks, edited ranges, changed line structure and optional text comment to local Gloss. T3 keeps a source fingerprint, receipt IDs and sparse visual changes on this device. If a selection can’t be matched to the source, only whole-reply comments are available.

Gloss must provide its browser API at `127.0.0.1:46252`. The build reads the
private browser capability from `GET /v1/browser-access` on Gloss's Unix
socket. It stages that capability in the local build, so keep the folder
private. The frontend renders standard Markdown while Gloss is unavailable.
After enabling Gloss browser access, run the refresh command again.

## Devices and agents

In **Settings → Custom → Devices**, pick a color for each machine.
Short names are assigned automatically and stay with the same device
when its name changes. Switch off **Use device nicknames** to see full
names while keeping your colors.

Open **Agent map** beside sidebar search or from the command palette.
Solid lines show delegated work, including work on another machine.
Dashed lines show an independent thread when its launch message identifies
the sender. Filters keep parent threads visible for context. Click a node to
open its thread. A provider task without a separate thread opens its parent.

Use **Connections** to hide a link or restore it. This changes only the
map. **Relevant** separates launches from inactive parents after 24 hours
by default. A message observed between those threads restarts the clock.
**All connections** reveals the original links. **Delegations only** hides
launches. A start date means no later message has been observed locally.

Hover over a progress ring to see its checklist. A dashed track marked
**Previous run** shows the last unfinished list while the new run has none. The ring
counts completed steps. It can change when an agent revises its plan.
An activity icon means the agent is working without an available checklist.
**Waiting for parent** means the coordinating agent can answer the question.

**Stop** interrupts the selected agent and leaves T3-delegated children running.
Use **Lineage → … → Stop entire tree** to stop the open thread and its
descendants, even after the parent has stopped. A provider can still stop
its own native subagents with their parent.

In the **Lineage** menu choose **Open subagents in panel** to switch
between **Tree** and **Status**, or choose **Legacy** for the original rows.

## Usage

Open **Usage → Forecast** to see how long each subscription window may
last. Use the date menu or arrows on a quota chart to browse reset periods.
Hover or drag to inspect a value, click to pin it, and press Escape to return
to the latest reading. The arrow keys step between readings. Choose **24h**
to zoom in on the last day of observations.

Weekly estimates use average consumption since reset when the provider
reports the period bounds. Short windows favor recent consumption. A missing
estimate never hides recorded data. Refresh to request a new reading.
The date range above Forecast controls the cost breakdown.
Choose **Providers** to combine comparable accounts using T3's Limits
weights. Select an account row to inspect its own pace and reset, or use
**Accounts** for separate cards. Hover over a spending bar for a
provider breakdown by day or hour. Click the bar to keep the breakdown open.

Choose **Thread** and **Direct only** to switch between a thread's own cost
and its total with delegated work.

The frontend stores quota readings, observed message times and completed
turn counts locally for up to 91 days, without message text. Thread, agent
and project costs estimate shares of T3's cost totals from matching turns.
**Unattributed** includes work the frontend hasn't seen or couldn't match.
Subscription limits use the provider's reported percentages.

For a private Mac build, run
`T3_FORECAST_HISTORY=1 scripts/custom-frontend/refresh` to include up to
90 days of local completed turns. This reads the local database read-only.
The ignored desktop bundle contains identifiers, model names, timestamps
and token counts in `forecast-history.json`. Keep that bundle private.
Run the command again to refresh the snapshot. A new build without the
flag uses only observations stored by the frontend.

To recover older Codex weeks, run `python3 scripts/custom-frontend/quota-history.py`
before a private history build. This optional, one-time scan uses ripgrep to
read local token counters and saves only timestamps, reset times and usage
percentages in `.t3/forecast-quota.json`. The private refresh command includes
that snapshot when present. Run the scan again to update it. These counters
lack account IDs, so the weekly archive stays separate from live estimates.

## Sidebar, attention, and stashes

Use a group’s **chevron** to expand or collapse it. Click its **name or count**
to toggle Smart view across all sections. Active and Pinned share their
collapse state. Other sections collapse independently.

Collapsed groups with Smart view show unread results, pending decisions and
threads that woke from snooze and have yet to be visited. A green outline
marks unread results. With **Keep last visited thread in Smart view** enabled,
Active and Pinned also keep the last idle thread you opened. If there is no
local group history and the group would be empty, Smart view uses the most
recent recorded visit to an eligible thread.

Turn on **Group color background** in **Settings → Labs** to use T3’s native
group tint. Choose a color in **Edit group**. Groups with emoji icons or no
icon have no tint.

**Needs you** shows questions, secure inputs, approvals, failed runs and
usage limits above the thread list. Press ⌘⌥J to jump to the next request.
Questions and approvals stay until resolved. You can dismiss a failure or
usage limit for the session. Turn the section off in **Settings → Custom →
Sidebar & Composer**. Hover over an unread thread for a reply preview.

Press ⌘⌥F to enter or leave **Focus**. By default the sidebar shows the
**Current project**. **Needs you** stays visible across projects, and
opening a request there keeps your original project in the sidebar.
In **Settings → Custom → Focus**, choose **Current thread** for a single
conversation or **All active work** to include running threads across
projects. You can also turn off sidebar filtering, dim Ripple, hide
successful tool calls and emphasize replies and the composer.

Right-click the Focus button or press Shift+F10 with it selected. Choose
**Focus** for a filtered sidebar or **Lockdown** to stay in this thread.
Lockdown turns off global search, the command palette, Agent map, side
chats and new threads. You can still answer **Needs you** requests.
Use **Locked thread** to return.

Choose **Use without timer** for either mode, or choose a duration to
prevent leaving or changing the mode until time runs out. Right-click
again to extend it. A timer survives restarts. By default the selected
mode stays on after expiry, and you can turn it off with ⌘⌥F.
If you enabled emergency unlock before starting, hold its button for
15 seconds. Both modes keep your prompt visible in the title bar and
respect your conversation visibility setting.

When your message scrolls out of view, click its preview in the title bar
to jump back. In narrow windows, hover over the return arrow to read the
preview. Agent updates and tool calls leave your message pinned.

Hover over a timeline mark or focus the timeline and use the arrow keys to see
the turn summary. Only bookmarks and failed runs have dots. A red dot means
the run itself failed. Individual tool errors and retries leave no marker.

Select text in a reply and choose **Bookmark** to save that passage.
For your own prompts or selections over 8,000 characters, choose
**Bookmark message** to save the whole message.
The bookmark count in the title bar opens the list for that thread.
Bookmarks are local to this frontend on this device.

The composer defaults to project stashes. Use the stash header to browse
**Thread stashes**, **Group stashes**, **Project stashes**, or **All stashes**.
Thread scope matches the original composer on that environment exactly.
Older stashes without a source thread remain available in All. For a thread
without a group, group scope falls back to its project. Set the default
scope in **Settings → Custom → Sidebar & Composer**. Resetting custom
preferences keeps stashes and drafts.

## Refreshing the private Mac build after a stock update

**Settings → Custom** shows whether the loaded frontend matches the installed
Nightly. T3 shows a toast when it first sees a version pair. A match confirms
the build version. It cannot verify feature behavior, and the notice requires
the custom frontend to load.

Run `scripts/custom-frontend/refresh --dry-run` to resolve the exact
installed Nightly and check that the patch series replays. It compares the
candidate with the local bundle receipt and prints the command to review the
replayed custom commits. If the only conflicts are in web translation catalogs,
the script merges independent keys in a temporary Git index and checks the final
catalogs against both sets of changes. This step uses the workspace dependencies
from `vp i --frozen-lockfile`. Conflicting edits to the same key, an edit against a
deletion, or an unexpected catalog layout stop the replay. For source conflicts
the script stops at the first failing commit,
names the files, and prints commands to inspect the custom changes and the
target-side changes for those files. The default stock bundle is
`/Applications/T3 Code (Nightly).app`. Override it with `T3_STOCK_APP` if needed.

Run `scripts/custom-frontend/refresh --stage-only` to test and build a
candidate in `.t3` while the installed frontend keeps running.
Before updating the desktop app, use `scripts/custom-frontend/refresh --stage-base`
to test the Nightly pinned by the current branch. It leaves the watched folder
untouched. After the app update, run `scripts/custom-frontend/refresh` to
build and activate against the installed version.

The regular command tests and builds before replacing `apps/web/dist`. A
conflict, failed test, or failed build leaves the current frontend in place.
The stock app reloads the watched folder after replacement. The previous
bundle is removed after the replacement succeeds. To roll back a custom
change, revert its commit on the custom branch and rerun the refresh. Keep
the app pointed at `apps/web/dist`.

### Maintaining the patch series

Keep the series linear and give each feature a descriptive commit. Start a
Nightly update with `--dry-run`, and use the printed commands to inspect any
conflict before changing source. After a successful replay, a maintainer can
continue in the main checkout from the candidate SHA printed by `--dry-run`.
With a clean tree, create the next local `custom/frontend-<build>` branch at
that SHA and update `base` and `base_commit` in `refresh` to the printed
Nightly tag and stock commit. Commit the new base before running the build.
The previous branch remains available for rollback.

`refresh` builds from a clean main checkout whose HEAD matches the candidate.
The existing bundle keeps loading from `apps/web/dist` while branches change.
If the new Nightly changes dependencies, run `vp i --frozen-lockfile` in the
main checkout before building.

The main integration points are [Lineage](../../apps/web/src/components/chat/ThreadRelationshipsControl.tsx)
and the [sidebar](../../apps/web/src/components/Sidebar.tsx). Keep Lineage layout and
row selection in the adjacent `ThreadLineagePills.tsx` and
`threadLineagePills.logic.ts` modules. Keep the desktop version check in
`CustomFrontendHealth.tsx` and use the existing desktop update bridge.

The command does not switch frontends, approve trust, start a server, or
install a schedule.
