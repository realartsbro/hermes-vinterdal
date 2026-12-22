<div align="center">

  # Vinterdal

  **A small house on a frozen lake, and someone's still up.**

  A pixel-art winter theme for Hermes Desktop, light and dark.
  The lamps, the fire and the northern lights show what Hermes and your machine are doing,
  and snow settles on the message box.

  <sub>FOR <a href="https://github.com/NousResearch/hermes-agent">HERMES DESKTOP</a> &nbsp;·&nbsp; COMMUNITY THEME &nbsp;·&nbsp; VERSION 0.1.0</sub>

</div>

![Night: a log house with lit windows on a frozen lake, lamps along the jetty, a camp fire, a sleeping fox, northern lights and a full moon behind the Hermes window](media/night.png)

## Try it in a minute

You need Hermes Desktop 1.0.6 or later.

**1. Install.** In Hermes Desktop, open **Hermes Market → Plugins**, click **Install from Git** and paste this address:

```text
https://github.com/realartsbro/hermes-vinterdal
```

**2. Check the switch.** **Vinterdal** now appears in the list of plugins. Make sure it is on.

**3. Pick the theme.** Type this in the message box and press Enter:

```text
/skin vinterdal
```

`/skin nous` switches to the stock look.

## Night and day

Vinterdal follows your Hermes light/dark setting, and the sky follows your clock.

| [![Evening in the dark mode, big slow flakes](media/evening.png)](media/evening.png) | [![Noon in the light mode](media/noon.png)](media/noon.png) |
|:---:|:---:|
| **Evening** (dark mode) | **Noon** (light mode) |
| [![A conversation in the dark mode, the scene dimmed behind it](media/chat.png)](media/chat.png) | [![Late afternoon in the light mode](media/afternoon.png)](media/afternoon.png) |
| **With a conversation open**, the scene steps back | **Late afternoon** (light mode) |

## What it shows

| In the picture | In Hermes |
|---|---|
| Lamps on the cord | subagents at work |
| Northern lights | how busy the processor is |
| The fire by the lake | how busy the graphics card is (NVIDIA only) |
| Brighter windows | Hermes is answering |
| Footprints on the jetty | messages you sent |

## The snow

![The message box with a drift along its top edge and a path pushed clear by the pointer](media/snow.png)

- **It settles** on the message box and grows into drifts, no two alike.
- **Push it** slowly and it heaps up in front of the pointer. Sweep it and it flies.
- **Press and hold** for a snowball. Let go to throw it.

The weather changes every few minutes, and a few neighbours come and go in their own time.

## Good to know

- **Easy on the machine.** The scene is drawn by a background worker, usually at 30 pictures a second. It comes to rest after four quiet minutes, 25 seconds after you switch to another window, and while the window is hidden.
- **Calm when you ask for it.** With your system's reduced-motion setting on, the picture stands still.
- **No third-party services.** Vinterdal only asks the Hermes it runs in how busy things are.
- **More to try.** Press <kbd>Ctrl</kbd> <kbd>K</kbd> and type `vinterdal`: snowfall on or off, change the weather, watch a day go by.
- **Needs WebGL 2.** Without it you get the colours, but not the lake.
- **Tried on** Windows 11. Not yet on macOS or Linux.

## Thanks

To [Adolanium](https://github.com/Adolanium), from the heart, for [hermes-snowdrift](https://github.com/Adolanium/hermes-snowdrift). The drift on the message box comes from there, and it is what started all this.

## Licence

[MIT](LICENSE). The notice of hermes-snowdrift is in [LICENSE-snowdrift](LICENSE-snowdrift).

<sub>Vinterdal is an independent community theme, not affiliated with Nous Research.</sub>
