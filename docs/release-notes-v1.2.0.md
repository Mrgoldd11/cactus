# Cactus 1.2.0 — Interactive world and project recovery

[Download the Windows x64 release](https://github.com/Mrgoldd11/Cactus/releases/tag/v1.2.0) · [Report an issue](https://github.com/Mrgoldd11/Cactus/issues/new/choose)

## Explore a town

Open **World → Scene tree**. The town search above the map moves the camera to a town or coordinates. The scene tree searches individual objects by town, building, faction, squad or NPC. Filter for traders, residents or buildings with a named interior.

Try `The Hub Barman` with English game data. Select the bar to fly there and open its record. Reopen the tree to return to your search.

- Inspect the owner and assigned squads. Open a character's dialogue directly from the building.
- Search a vendor's lists for an item. The number beside **Vendor lists** counts lists. Expand a list to see its entries.
- Review workstation products. Open a named interior and select a particular table, counter or item point from the building card.
- Check which layers changed the placed object and which changed the building type.

The card uses data from the loaded mods. The actual residents and stock in a save can differ. If the game chooses the interior or Cactus cannot match a named layout, the card leaves its contents unspecified. **Editing a shared layout can affect several buildings.**

## Recover a project

Autosaves and backups include the mod file, world and interior changes in `leveldata`, and merge decisions. Cactus refreshes the recovery snapshot when you close a project with unsaved changes, even when the periodic timer is off. Check **Mod backups** to restore an earlier copy.

Cactus checks for external changes to the open `.mod` before overwriting it. The editor, CLI and MCP server prepare and verify the files before replacing them. If a file replacement fails, Cactus attempts to restore the previous files. Keep independent copies of your mod folder, including any custom assets.

## Install or upgrade

1. Extract `Cactus-1.2.0-win-x64.zip` into a new folder and run `Cactus.exe`.
2. Settings and backups stay in `%APPDATA%\Cactus` unless you set `KEDIT_USER_DATA`.
3. If you moved the app and use MCP, update the path in your client using **Help → Connect AI (MCP)**.

Windows x64 only. The executable is unsigned. Tested in the editor with Steam Kenshi data. GOG was not tested. The new scene workflow was checked in Cactus, not in a running Kenshi session.

Cactus is free and open source under the GNU GPLv3.
