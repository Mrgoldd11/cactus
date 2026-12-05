Tag: v1.1.0
Title: Cactus v1.1.0
Attach: Cactus-1.1.0-win-x64.zip (out/beta/ in the editor folder)

---

**Cactus v1.1.0 — Spanish interface, a dependency check for the load order, and real character faces.**

Download `Cactus-1.1.0-win-x64.zip`, unzip to a simple folder (e.g. `C:\Cactus`), run `Cactus.exe`. Nothing to install. Windows x64, needs an installed copy of Kenshi (Steam/GOG).

## What's new

### Español
- **The whole editor is available in Spanish**, next to English, Russian and Chinese. Switch it in the language menu; the choice is remembered.
- Record names, descriptions and dialogue texts follow the game's official `es_ES` translation.
- The Spanish dictionary is complete: menus, panels, record cards, diagnostics, history steps, merge, translation, Workshop publishing and core error messages.

### A dependency check that speaks plainly
- **Check dependencies** in the Mods panel: a dependency that is missing, disabled, or loaded after the mod that needs it is listed in words, not codes.
- **Cycles** (`A → B → A`), a mod enabled without its file, and a Workshop/local duplicate are reported too.
- **Arrange by dependencies** sorts the draft load order with a before/after preview. It only changes the draft; `mods.cfg` is still written by the usual button, with its confirmation, backup and closed-game check.
- Vanilla files (`gamedata.base`, `Newwworld.mod`, `Dialogue.mod`, `rebirth.mod`) are ignored, and only declared dependencies are treated as errors.

### Faces, not body textures
- Characters now use their **separate HEAD texture**, as the game's character shader does: the body atlas no longer paints random patches on the face.
- Cannibals, Sheks, Scorchlanders, hives, skeletons, fishmen and animals show their real faces and skin.
- Skin and fur use a **matte material**; they no longer look wet or metallic. Weapons, armour and buildings keep their normal PBR material.
- Body normal maps are not used yet: the first version keeps the preview clean instead of guessing the channel layout.

## Smaller improvements
- Version 1.1.0; the archive readme now includes a Spanish quick start.
- README and the Workshop description list Spanish.
- The packaged smoke test covers the Spanish language switch.

## Known limitations
- Windows x64 only; zip, no installer; **not code-signed** — SmartScreen will warn ("More info" → "Run anyway").
- GOG detection was **not tested**; the release was checked with Steam Kenshi 1.0.65.
- Hair, beards and eyes are separate layers and are not shown in the model preview yet.
- FCS field names stay in English, as in the Russian and Chinese interface; the labels and descriptions are translated.
- Workshop publishing still needs a running Steam client and an account that owns Kenshi. Do a Private test item before the first real upload.
- World editing and the inside view are in the editor but some of it has not been checked in the running game.
- AI integration (MCP) is standard stdio MCP; verified with Claude only.

## Upgrading from 1.0
- Unzip into a new folder, or replace the old one. Nothing is installed, so there is nothing to uninstall.
- Settings, autosaves and backups stay in `%APPDATA%\Cactus` (`KEDIT_USER_DATA` still overrides it).
- If you connected an AI client (MCP) and moved the folder, copy the command again from Help → Connect AI (MCP)… — it contains the path to `Cactus.exe`.

**Back up your `.mod` files and work on copies.**

SHA-256 (`Cactus-1.1.0-win-x64.zip`): `DF14B152C668511644E47BB158179C73EFFAA534EB82A6AC19E297A11AF332BC`
VirusTotal: **0 / 61** detections — https://www.virustotal.com/gui/file/DF14B152C668511644E47BB158179C73EFFAA534EB82A6AC19E297A11AF332BC

Cactus is free and open source under the GNU GPLv3 (see LICENSE). Bugs, ideas and compatibility problems: [Issues](https://github.com/Mrgoldd11/Cactus/issues/new/choose).
